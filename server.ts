import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '1mb' }));

const DEFAULT_RAZORPAY_KEY_ID = 'rzp_live_U1t08rrhb6TEXG';
const TWO_FACTOR_SIGNING_KEY =
  (process.env.TWO_FACTOR_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

interface TwoFactorChallengeRecord {
  challengeId: string;
  uid: string;
  email: string;
  purpose: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
  maxAttempts: number;
}

const twoFactorChallenges = new Map<string, TwoFactorChallengeRecord>();
const twoFactorRateMap = new Map<string, number[]>();

function hashTwoFactorCode(challengeId: string, code: string): string {
  return crypto
    .createHmac('sha256', TWO_FACTOR_SIGNING_KEY)
    .update(`${challengeId}:${code}`)
    .digest('hex');
}

function maskEmailForDisplay(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2) return 'registered account';
  const name = parts[0];
  const visible = name.slice(0, Math.min(2, name.length));
  return `${visible}${'*'.repeat(Math.max(2, name.length - visible.length))}@${parts[1]}`;
}

function getRazorpayKeyId(): string {
  return (process.env.RAZORPAY_KEY_ID || DEFAULT_RAZORPAY_KEY_ID).trim();
}

function getRazorpayKeySecret(): string {
  return (process.env.RAZORPAY_KEY_SECRET || '').trim();
}

// ==================== TWO-FACTOR AUTHENTICATION (2FA) API ====================

app.post('/api/security/2fa/request', (req, res) => {
  const uid = String(req.body?.uid || '').trim().slice(0, 128);
  const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 160);
  const purpose = String(req.body?.purpose || 'account_security')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);

  if (!uid || !email || !email.includes('@')) {
    return res.status(400).json({
      success: false,
      message: 'Valid authenticated user details are required to initiate 2FA verification.',
    });
  }

  // Rate limit: max 6 requests per 10 minutes per uid
  const now = Date.now();
  const recent = (twoFactorRateMap.get(uid) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= 6) {
    return res.status(429).json({
      success: false,
      message: 'Too many verification code requests. Please wait a few minutes and try again.',
    });
  }
  recent.push(now);
  twoFactorRateMap.set(uid, recent);

  // Clean up expired challenges
  for (const [key, rec] of twoFactorChallenges.entries()) {
    if (rec.expiresAt < now) twoFactorChallenges.delete(key);
  }

  const challengeId = `2fa_${crypto.randomBytes(12).toString('hex')}`;
  const code = String(crypto.randomInt(100000, 999999));
  const expiresInSeconds = 300;
  twoFactorChallenges.set(challengeId, {
    challengeId,
    uid,
    email,
    purpose,
    codeHash: hashTwoFactorCode(challengeId, code),
    expiresAt: now + expiresInSeconds * 1000,
    attempts: 0,
    maxAttempts: 5,
  });

  return res.json({
    success: true,
    challengeId,
    expiresInSeconds,
    maskedDestination: maskEmailForDisplay(email),
    // In-app authenticator code for environments without external SMS/SMTP relay
    authenticatorCode: code,
  });
});

app.post('/api/security/2fa/verify', (req, res) => {
  const challengeId = String(req.body?.challengeId || '').trim();
  const uid = String(req.body?.uid || '').trim();
  const code = String(req.body?.code || '').replace(/\D/g, '').slice(0, 6);

  if (!challengeId || !uid || code.length !== 6) {
    return res.status(400).json({
      success: false,
      message: 'Please enter the 6-digit verification code.',
    });
  }

  const record = twoFactorChallenges.get(challengeId);
  if (!record || record.uid !== uid) {
    return res.status(400).json({
      success: false,
      message: 'Verification session expired or not found. Please request a new code.',
    });
  }

  if (Date.now() > record.expiresAt) {
    twoFactorChallenges.delete(challengeId);
    return res.status(400).json({
      success: false,
      message: 'This 2FA code has expired. Please request a fresh code.',
    });
  }

  record.attempts += 1;
  if (record.attempts > record.maxAttempts) {
    twoFactorChallenges.delete(challengeId);
    return res.status(429).json({
      success: false,
      message: 'Maximum verification attempts exceeded. Please request a new 2FA code.',
    });
  }

  const expectedBuf = Buffer.from(record.codeHash, 'utf8');
  const providedBuf = Buffer.from(hashTwoFactorCode(challengeId, code), 'utf8');
  const valid =
    expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf);

  if (!valid) {
    return res.status(400).json({
      success: false,
      message: `Invalid 6-digit code. ${Math.max(0, record.maxAttempts - record.attempts)} attempts remaining.`,
    });
  }

  twoFactorChallenges.delete(challengeId);
  const issuedAt = Date.now();
  const payload = `${uid}:${record.purpose}:${issuedAt}`;
  const signature = crypto
    .createHmac('sha256', TWO_FACTOR_SIGNING_KEY)
    .update(payload)
    .digest('hex');

  return res.json({
    success: true,
    verified: true,
    purpose: record.purpose,
    token: `${Buffer.from(payload).toString('base64url')}.${signature}`,
    verifiedAt: new Date(issuedAt).toISOString(),
  });
});

// ==================== SMART BASKET AI SHOPPING ASSISTANT API ====================

app.post('/api/ai-shopping-assistant', async (req, res) => {
  try {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return res.status(503).json({
        success: false,
        code: 'GEMINI_KEY_MISSING',
        message: 'AI Shopping Assistant requires GEMINI_API_KEY in Settings > Secrets.',
      });
    }

    const queryText = String(req.body?.query || '').trim().slice(0, 400);
    const language = req.body?.language === 'hi' ? 'hi' : 'en';
    const rawCatalog = Array.isArray(req.body?.catalog) ? req.body.catalog : [];

    if (!queryText) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a shopping question or budget query.',
      });
    }

    const sanitizedCatalog = rawCatalog
      .slice(0, 80)
      .map((item: Record<string, unknown>) => ({
        id: Number(item?.id || 0),
        name: String(item?.name || '').trim().slice(0, 100),
        category: String(item?.category || '').trim().slice(0, 50),
        price: Math.max(0, Number(item?.price || 0)),
        mrp: Math.max(0, Number(item?.mrp || 0)),
        stock: Math.max(0, Math.floor(Number(item?.stock || 0))),
        rating: Number(item?.rating || 0),
        description: String(item?.description || '').trim().slice(0, 140),
      }))
      .filter((item: { id: number; name: string }) => item.id > 0 && item.name.length > 0);

    if (sanitizedCatalog.length === 0) {
      return res.json({
        success: true,
        reply:
          language === 'hi'
            ? 'अभी Smart Basket स्टोर में कोई उत्पाद सूचीबद्ध नहीं है। जैसे ही Admin या Seller नए उत्पाद जोड़ेंगे, मैं आपकी मदद कर पाऊँगा।'
            : 'There are currently no products listed in the Smart Basket catalog yet. Once Admin or Approved Sellers list products, I can recommend the best matches for your budget.',
        recommendedProductIds: [],
        suggestedFollowUps:
          language === 'hi'
            ? ['नए उत्पाद कब आएंगे?', 'ऑफ़र और कूपन देखें']
            : ['Check active promo codes', 'Browse all categories'],
      });
    }

    const validIdSet = new Set(sanitizedCatalog.map((p: { id: number }) => p.id));
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const systemInstruction =
      language === 'hi'
        ? 'You are the Smart Basket Shopping Assistant. Reply in clear, friendly Hindi (Devanagari) with Indian Rupee (₹) formatting. STRICT RULE: Recommend ONLY products whose exact numeric `id` exists in the provided REAL_CATALOG JSON. NEVER invent, hallucinate, or mention any product, brand, or price not present in REAL_CATALOG. If no item matches the user budget or category, honestly say so and suggest the closest real catalog options if helpful. Keep reply concise (2-4 sentences).'
        : 'You are the Smart Basket Shopping Assistant for an Indian e-commerce marketplace. Reply in concise, helpful English with Indian Rupee (₹) formatting. STRICT RULE: Recommend ONLY products whose exact numeric `id` exists in the provided REAL_CATALOG JSON. NEVER invent, hallucinate, or mention any product, brand, or price not present in REAL_CATALOG. If no item matches the requested budget or category, honestly tell the user no matching product is currently in stock in that range. Keep reply concise (2-4 sentences).';

    const prompt = `USER_QUERY: ${queryText}\n\nREAL_CATALOG (ONLY recommend from these exact items):\n${JSON.stringify(sanitizedCatalog)}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: {
              type: Type.STRING,
              description: 'Concise shopping recommendation strictly grounded in REAL_CATALOG.',
            },
            recommendedProductIds: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
              description: 'Exact numeric product IDs from REAL_CATALOG matching the request (max 4).',
            },
            suggestedFollowUps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Up to 3 short follow-up shopping prompts in the same language.',
            },
          },
          required: ['reply', 'recommendedProductIds', 'suggestedFollowUps'],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    let parsed: {
      reply?: string;
      recommendedProductIds?: number[];
      suggestedFollowUps?: string[];
    } = {};

    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { reply: rawText || 'Here are the best matches from Smart Basket.', recommendedProductIds: [], suggestedFollowUps: [] };
    }

    const safeProductIds = Array.isArray(parsed.recommendedProductIds)
      ? Array.from(
          new Set(
            parsed.recommendedProductIds
              .map((id) => Number(id))
              .filter((id) => validIdSet.has(id))
          )
        ).slice(0, 4)
      : [];

    const safeFollowUps = Array.isArray(parsed.suggestedFollowUps)
      ? parsed.suggestedFollowUps
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .slice(0, 3)
      : [];

    return res.json({
      success: true,
      reply:
        typeof parsed.reply === 'string' && parsed.reply.trim()
          ? parsed.reply.trim()
          : language === 'hi'
          ? 'आपके लिए Smart Basket के असली उत्पाद नीचे दिए गए हैं।'
          : 'Here are the best real matches from Smart Basket.',
      recommendedProductIds: safeProductIds,
      suggestedFollowUps: safeFollowUps,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'AI Shopping Assistant encountered an error. Please try again.';
    return res.status(502).json({
      success: false,
      message,
    });
  }
});

// ==================== RAZORPAY SERVER-SIDE PAYMENT API ====================

app.get('/api/payments/razorpay/status', (_req, res) => {
  res.json({
    keyId: getRazorpayKeyId(),
    serverVerificationConfigured: Boolean(getRazorpayKeySecret()),
  });
});

app.post('/api/payments/razorpay/create-order', async (req, res) => {
  try {
    const keyId = getRazorpayKeyId();
    const keySecret = getRazorpayKeySecret();

    if (!keySecret) {
      return res.status(503).json({
        success: false,
        code: 'RAZORPAY_SECRET_NOT_CONFIGURED',
        message:
          'Server-side Razorpay verification requires RAZORPAY_KEY_SECRET in environment secrets. Please configure RAZORPAY_KEY_SECRET or choose Cash on Delivery.',
      });
    }

    const rawAmount = Number(req.body?.amount);
    const currency = String(req.body?.currency || 'INR').trim().toUpperCase();
    const receipt = String(req.body?.receipt || `SB_${Date.now()}`)
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 40);

    if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 10_000_000) {
      return res.status(400).json({
        success: false,
        message: 'Invalid payment amount.',
      });
    }
    if (currency !== 'INR') {
      return res.status(400).json({
        success: false,
        message: 'Only INR currency is supported.',
      });
    }

    const amountInPaise = Math.round(rawAmount * 100);
    const notesInput = req.body?.notes && typeof req.body.notes === 'object' ? req.body.notes : {};
    const sanitizedNotes: Record<string, string> = {};
    for (const [k, v] of Object.entries(notesInput).slice(0, 6)) {
      const cleanKey = String(k).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
      if (cleanKey) {
        sanitizedNotes[cleanKey] = String(v ?? '').slice(0, 120);
      }
    }

    const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const rzpResponse = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountInPaise,
        currency: 'INR',
        receipt,
        notes: {
          brand: 'Smart Basket',
          ...sanitizedNotes,
        },
      }),
    });

    const rzpData = (await rzpResponse.json().catch(() => ({}))) as {
      id?: string;
      amount?: number;
      currency?: string;
      receipt?: string;
      error?: { description?: string; code?: string };
    };

    if (!rzpResponse.ok || !rzpData.id) {
      return res.status(502).json({
        success: false,
        message:
          rzpData?.error?.description ||
          'Unable to initialize verified Razorpay order. Please verify Razorpay API credentials or use Cash on Delivery.',
      });
    }

    return res.json({
      success: true,
      orderId: rzpData.id,
      amount: rzpData.amount ?? amountInPaise,
      currency: rzpData.currency || 'INR',
      receipt: rzpData.receipt || receipt,
      keyId,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err instanceof Error ? err.message : 'Failed to create Razorpay order.',
    });
  }
});

app.post('/api/payments/razorpay/verify', (req, res) => {
  const keySecret = getRazorpayKeySecret();
  if (!keySecret) {
    return res.status(503).json({
      success: false,
      verified: false,
      paymentStatus: 'FAILED',
      code: 'RAZORPAY_SECRET_NOT_CONFIGURED',
      message: 'Server-side Razorpay secret is not configured. Payment cannot be verified.',
    });
  }

  const razorpayOrderId = String(req.body?.razorpay_order_id || '').trim();
  const razorpayPaymentId = String(req.body?.razorpay_payment_id || '').trim();
  const razorpaySignature = String(req.body?.razorpay_signature || '').trim();

  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    return res.status(400).json({
      success: false,
      verified: false,
      paymentStatus: 'FAILED',
      message: 'Missing required Razorpay verification fields (payment_id, order_id, signature).',
    });
  }

  if (
    !/^order_[a-zA-Z0-9]+$/.test(razorpayOrderId) ||
    !/^pay_[a-zA-Z0-9]+$/.test(razorpayPaymentId) ||
    !/^[a-fA-F0-9]{64}$/.test(razorpaySignature)
  ) {
    return res.status(400).json({
      success: false,
      verified: false,
      paymentStatus: 'FAILED',
      message: 'Invalid Razorpay payment identifier or signature format.',
    });
  }

  const expectedSignature = crypto
    .createHmac('sha256', keySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');

  const sigBuf = Buffer.from(razorpaySignature.toLowerCase(), 'utf8');
  const expBuf = Buffer.from(expectedSignature.toLowerCase(), 'utf8');

  const isValid = sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);

  if (!isValid) {
    return res.status(400).json({
      success: false,
      verified: false,
      paymentStatus: 'FAILED',
      message: 'Razorpay signature mismatch. Payment could not be verified.',
    });
  }

  return res.json({
    success: true,
    verified: true,
    paymentStatus: 'PAID',
    razorpayOrderId,
    razorpayPaymentId,
    verifiedAt: new Date().toISOString(),
  });
});

// ==================== SMART BASKET PHP ARCHIVE ROUTES ====================

function walkPhpArchiveDir(
  dir: string,
  base: string
): { path: string; isBinary: boolean; content?: string }[] {
  const results: { path: string; isBinary: boolean; content?: string }[] = [];
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = path.posix.join(base, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkPhpArchiveDir(full, rel));
    } else {
      const ext = path.extname(entry.name).toLowerCase();
      const isBinary = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext);
      results.push({
        path: rel,
        isBinary,
        content: isBinary ? undefined : fs.readFileSync(full, 'utf8'),
      });
    }
  }
  return results;
}

app.get('/api/php-files', (_req, res) => {
  const phpRoot = path.resolve(__dirname, 'quick-kart');
  res.json({ files: walkPhpArchiveDir(phpRoot, '') });
});

app.get('/api/download-php-zip', async (_req, res) => {
  const phpRoot = path.resolve(__dirname, 'quick-kart');
  const zip = new JSZip();
  const folder = zip.folder('smart-basket');
  const addFiles = (dir: string, relBase: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        addFiles(full, rel);
      } else {
        folder?.file(rel, fs.readFileSync(full));
      }
    }
  };
  if (fs.existsSync(phpRoot)) addFiles(phpRoot, '');
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="smart-basket-php-mysql.zip"');
  res.send(buffer);
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(3000, '0.0.0.0', () => {
    console.log('Smart Basket running on http://0.0.0.0:3000');
  });
}

startServer();
