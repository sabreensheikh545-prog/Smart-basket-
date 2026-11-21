import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '1mb' }));

const DEFAULT_RAZORPAY_KEY_ID = 'rzp_live_U1t08rrhb6TEXG';

function getRazorpayKeyId(): string {
  return (process.env.RAZORPAY_KEY_ID || DEFAULT_RAZORPAY_KEY_ID).trim();
}

function getRazorpayKeySecret(): string {
  return (process.env.RAZORPAY_KEY_SECRET || '').trim();
}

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
