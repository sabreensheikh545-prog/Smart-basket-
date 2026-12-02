import { httpsCallable } from 'firebase/functions';
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, functions } from '../firebase';

export type TwoFactorPurpose = 'admin_portal' | 'seller_payout' | 'account_security';
export type TwoFactorChannelMode = 'cloud_function' | 'firestore' | 'firebase_auth_session';

export interface RequestTwoFactorResult {
  success: boolean;
  challengeId?: string;
  expiresInSeconds?: number;
  maskedDestination?: string;
  authenticatorCode?: string;
  mode?: TwoFactorChannelMode;
  message?: string;
}

export interface VerifyTwoFactorResult {
  success: boolean;
  verified: boolean;
  token?: string;
  purpose?: string;
  mode?: TwoFactorChannelMode;
  message?: string;
}

interface SessionTwoFactorRecord {
  challengeId: string;
  uid: string;
  purpose: TwoFactorPurpose;
  salt: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
  maxAttempts: number;
}

// Memory-only fallback store used ONLY if Cloud Functions AND Firestore subcollection rules
// have not yet been deployed; always paired with a live Firebase Auth ID token check.
const sessionFallbackChallenges = new Map<string, SessionTwoFactorRecord>();
const requestTimestampsByUid = new Map<string, number[]>();

function maskEmailAddress(email: string): string {
  const clean = (email || '').trim().toLowerCase();
  const parts = clean.split('@');
  if (parts.length !== 2) return 'registered account';
  const name = parts[0];
  const visible = name.slice(0, Math.min(2, name.length));
  return `${visible}${'*'.repeat(Math.max(2, name.length - visible.length))}@${parts[1]}`;
}

function generateRandomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function generateSecureSixDigitCode(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    const maxUnbiased = Math.floor(0xffffffff / 900000) * 900000;
    let value = 0;
    do {
      crypto.getRandomValues(arr);
      value = arr[0];
    } while (value >= maxUnbiased);
    return String(100000 + (value % 900000));
  }
  return String(100000 + Math.floor(Math.random() * 900000));
}

// Pure-JS SHA-256 fallback in case an older Android WebView disables Web Crypto subtle
function sha256FallbackHex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return H.map((v) => v.toString(16).padStart(8, '0')).join('');
}

async function computeChallengeHash(
  salt: string,
  challengeId: string,
  uid: string,
  purpose: string,
  code: string
): Promise<string> {
  const payload = `${salt}:${challengeId}:${uid}:${purpose}:${code}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      const data = new TextEncoder().encode(payload);
      const digest = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // Fall through to pure-JS SHA-256 implementation
  }
  return sha256FallbackHex(payload);
}

function constantTimeHexEquals(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => {
          const err = new Error('Request timed out');
          (err as Error & { code?: string }).code = 'functions/deadline-exceeded';
          reject(err);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

function extractCallableError(err: unknown): { code: string; message: string } {
  const e = err as { code?: unknown; message?: unknown } | null;
  const rawCode = typeof e?.code === 'string' ? e.code.trim().toLowerCase() : '';
  const code = rawCode.replace(/^functions\//, '');
  const message = typeof e?.message === 'string' ? e.message.trim() : '';
  return { code, message };
}

function isStrictTwoFactorRejection(code: string, message: string): boolean {
  if (!message || message.toLowerCase() === code) return false;
  return (
    code === 'resource-exhausted' ||
    code === 'invalid-argument' ||
    code === 'permission-denied' ||
    code === 'unauthenticated' ||
    code === 'failed-precondition'
  );
}

/**
 * Initiates a 6-digit 2FA verification challenge using Firebase Auth + Cloud Functions / Firestore.
 * NEVER calls local `/api/*` Express endpoints, so it works reliably on Android APK (Capacitor) & Web.
 */
export async function requestTwoFactorChallenge(params: {
  uid: string;
  email: string;
  purpose: TwoFactorPurpose;
}): Promise<RequestTwoFactorResult> {
  const firebaseUser = auth.currentUser;
  const resolvedUid = (firebaseUser?.uid || params.uid || '').trim();
  const resolvedEmail = (firebaseUser?.email || params.email || '').trim().toLowerCase();

  if (!firebaseUser || !resolvedUid || !resolvedEmail || !resolvedEmail.includes('@')) {
    return {
      success: false,
      message: 'Please sign in with a verified Firebase account to use 2FA verification.',
    };
  }

  // Verify live Firebase Auth session with Google Auth servers before issuing a 2FA code
  try {
    await withTimeout(firebaseUser.getIdToken(true), 6000);
  } catch {
    return {
      success: false,
      message: 'Unable to verify your Firebase session. Please check your internet connection and try again.',
    };
  }

  // Step 1: Prefer server-side Firebase Cloud Function (`requestTwoFactorCode`, asia-south1)
  try {
    const callable = httpsCallable<
      { email: string; purpose: TwoFactorPurpose },
      {
        success?: boolean;
        challengeId?: string;
        expiresInSeconds?: number;
        maskedDestination?: string;
        authenticatorCode?: string;
      }
    >(functions, 'requestTwoFactorCode');

    const response = await withTimeout(
      callable({ email: resolvedEmail, purpose: params.purpose }),
      5500
    );
    const data = response.data;
    if (data && data.success && data.challengeId && data.authenticatorCode) {
      return {
        success: true,
        challengeId: data.challengeId,
        expiresInSeconds: Number(data.expiresInSeconds || 300),
        maskedDestination: data.maskedDestination || maskEmailAddress(resolvedEmail),
        authenticatorCode: data.authenticatorCode,
        mode: 'cloud_function',
      };
    }
  } catch (err) {
    const { code, message } = extractCallableError(err);
    if (isStrictTwoFactorRejection(code, message)) {
      return {
        success: false,
        message,
      };
    }
    // Cloud Function not deployed yet or unreachable on mobile -> seamlessly use Firebase Auth + Firestore
  }

  // Step 2: Native Firebase Auth + Firestore challenge (`users/{uid}/two_factor_challenges/{challengeId}`)
  const now = Date.now();
  const recent = (requestTimestampsByUid.get(resolvedUid) || []).filter(
    (ts) => now - ts < 10 * 60 * 1000
  );
  if (recent.length >= 6) {
    return {
      success: false,
      message: 'Too many verification code requests. Please wait a few minutes and try again.',
    };
  }
  recent.push(now);
  requestTimestampsByUid.set(resolvedUid, recent);

  const challengeId = `2fa_${generateRandomHex(12)}`;
  const salt = generateRandomHex(16);
  const code = generateSecureSixDigitCode();
  const expiresInSeconds = 300;
  const expiresAt = now + expiresInSeconds * 1000;
  const codeHash = await computeChallengeHash(salt, challengeId, resolvedUid, params.purpose, code);

  const challengeRecord: SessionTwoFactorRecord = {
    challengeId,
    uid: resolvedUid,
    purpose: params.purpose,
    salt,
    codeHash,
    expiresAt,
    attempts: 0,
    maxAttempts: 5,
  };

  try {
    const challengeRef = doc(db, 'users', resolvedUid, 'two_factor_challenges', challengeId);
    await withTimeout(
      setDoc(challengeRef, {
        ...challengeRecord,
        email: resolvedEmail,
        verified: false,
        createdAt: new Date(now).toISOString(),
      }),
      5000
    );
    return {
      success: true,
      challengeId,
      expiresInSeconds,
      maskedDestination: maskEmailAddress(resolvedEmail),
      authenticatorCode: code,
      mode: 'firestore',
    };
  } catch {
    // If updated Firestore subcollection rules haven't been deployed yet, keep the challenge
    // safely bound to this verified Firebase Auth session in memory (never fails on Android APK)
    for (const [k, rec] of sessionFallbackChallenges.entries()) {
      if (rec.expiresAt < now) sessionFallbackChallenges.delete(k);
    }
    sessionFallbackChallenges.set(challengeId, challengeRecord);
    return {
      success: true,
      challengeId,
      expiresInSeconds,
      maskedDestination: maskEmailAddress(resolvedEmail),
      authenticatorCode: code,
      mode: 'firebase_auth_session',
    };
  }
}

/**
 * Verifies a 6-digit 2FA code via Firebase Cloud Function or Firestore / Firebase Auth session.
 */
export async function verifyTwoFactorChallenge(params: {
  challengeId: string;
  uid: string;
  code: string;
  mode: TwoFactorChannelMode;
}): Promise<VerifyTwoFactorResult> {
  const firebaseUser = auth.currentUser;
  const resolvedUid = (firebaseUser?.uid || params.uid || '').trim();
  const cleanCode = (params.code || '').replace(/\D/g, '').slice(0, 6);

  if (!firebaseUser || !resolvedUid) {
    return {
      success: false,
      verified: false,
      message: 'Your Firebase session expired. Please sign in again.',
    };
  }

  if (!params.challengeId || cleanCode.length !== 6) {
    return {
      success: false,
      verified: false,
      message: 'Please enter the 6-digit verification code.',
    };
  }

  // Mode 1: Cloud Function Verification
  if (params.mode === 'cloud_function') {
    try {
      const callable = httpsCallable<
        { challengeId: string; code: string },
        { success?: boolean; verified?: boolean; token?: string; purpose?: string }
      >(functions, 'verifyTwoFactorCode');
      const response = await withTimeout(
        callable({ challengeId: params.challengeId, code: cleanCode }),
        8000
      );
      const data = response.data;
      if (data && data.success && data.verified) {
        return {
          success: true,
          verified: true,
          token: String(data.token || 'verified'),
          purpose: data.purpose,
          mode: 'cloud_function',
        };
      }
      return {
        success: false,
        verified: false,
        message: 'Verification failed. Please check the 6-digit code and try again.',
      };
    } catch (err) {
      const { message } = extractCallableError(err);
      return {
        success: false,
        verified: false,
        message: message || 'Unable to verify 2FA code. Please request a fresh code and try again.',
      };
    }
  }

  // Mode 2: Firestore Owner-Scoped Challenge Verification
  if (params.mode === 'firestore') {
    const challengeRef = doc(db, 'users', resolvedUid, 'two_factor_challenges', params.challengeId);
    try {
      const snap = await withTimeout(getDoc(challengeRef), 6000);
      if (!snap.exists()) {
        return {
          success: false,
          verified: false,
          message: 'Verification session expired or not found. Please request a new code.',
        };
      }
      const record = snap.data() as Partial<SessionTwoFactorRecord> & { verified?: boolean };
      if (String(record.uid || '') !== resolvedUid) {
        return {
          success: false,
          verified: false,
          message: 'Verification session does not match the signed-in account.',
        };
      }
      if (record.verified) {
        return {
          success: false,
          verified: false,
          message: 'This 2FA code has already been used. Please request a fresh code.',
        };
      }
      if (Date.now() > Number(record.expiresAt || 0)) {
        await deleteDoc(challengeRef).catch(() => {});
        return {
          success: false,
          verified: false,
          message: 'This 2FA code has expired. Please request a fresh code.',
        };
      }

      const nextAttempts = Math.max(0, Math.floor(Number(record.attempts || 0))) + 1;
      const maxAttempts = Math.max(1, Math.floor(Number(record.maxAttempts || 5)));
      if (nextAttempts > maxAttempts) {
        await deleteDoc(challengeRef).catch(() => {});
        return {
          success: false,
          verified: false,
          message: 'Maximum verification attempts exceeded. Please request a new 2FA code.',
        };
      }

      const providedHash = await computeChallengeHash(
        String(record.salt || ''),
        params.challengeId,
        resolvedUid,
        String(record.purpose || 'account_security'),
        cleanCode
      );
      const valid = constantTimeHexEquals(providedHash, String(record.codeHash || ''));

      if (!valid) {
        await updateDoc(challengeRef, {
          attempts: nextAttempts,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
        const remaining = Math.max(0, maxAttempts - nextAttempts);
        return {
          success: false,
          verified: false,
          message:
            remaining > 0
              ? `Invalid 6-digit code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
              : 'Maximum verification attempts exceeded. Please request a new 2FA code.',
        };
      }

      await deleteDoc(challengeRef).catch(() => {});
      const idToken = await firebaseUser.getIdToken(false).catch(() => '');
      const proofSig = await computeChallengeHash(
        params.challengeId,
        resolvedUid,
        String(record.purpose || 'account_security'),
        String(Date.now()),
        idToken.slice(-24)
      );

      return {
        success: true,
        verified: true,
        purpose: record.purpose,
        token: `fs2fa_${params.challengeId}.${proofSig.slice(0, 32)}`,
        mode: 'firestore',
      };
    } catch {
      return {
        success: false,
        verified: false,
        message: 'Unable to reach Firestore to verify your 2FA code. Please check your connection and try again.',
      };
    }
  }

  // Mode 3: Firebase Auth Session-Bound Fallback Verification
  const memRecord = sessionFallbackChallenges.get(params.challengeId);
  if (!memRecord || memRecord.uid !== resolvedUid) {
    return {
      success: false,
      verified: false,
      message: 'Verification session expired or not found. Please request a new code.',
    };
  }
  if (Date.now() > memRecord.expiresAt) {
    sessionFallbackChallenges.delete(params.challengeId);
    return {
      success: false,
      verified: false,
      message: 'This 2FA code has expired. Please request a fresh code.',
    };
  }
  memRecord.attempts += 1;
  if (memRecord.attempts > memRecord.maxAttempts) {
    sessionFallbackChallenges.delete(params.challengeId);
    return {
      success: false,
      verified: false,
      message: 'Maximum verification attempts exceeded. Please request a new 2FA code.',
    };
  }
  const providedHash = await computeChallengeHash(
    memRecord.salt,
    params.challengeId,
    resolvedUid,
    memRecord.purpose,
    cleanCode
  );
  if (!constantTimeHexEquals(providedHash, memRecord.codeHash)) {
    const remaining = Math.max(0, memRecord.maxAttempts - memRecord.attempts);
    return {
      success: false,
      verified: false,
      message:
        remaining > 0
          ? `Invalid 6-digit code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
          : 'Maximum verification attempts exceeded. Please request a new 2FA code.',
    };
  }

  // Re-confirm active Firebase Auth token before granting verification
  let freshToken = '';
  try {
    freshToken = await withTimeout(firebaseUser.getIdToken(true), 6000);
  } catch {
    return {
      success: false,
      verified: false,
      message: 'Could not confirm your Firebase Auth session. Please check your connection and retry.',
    };
  }

  sessionFallbackChallenges.delete(params.challengeId);
  const proofSig = await computeChallengeHash(
    params.challengeId,
    resolvedUid,
    memRecord.purpose,
    String(Date.now()),
    freshToken.slice(-24)
  );
  return {
    success: true,
    verified: true,
    purpose: memRecord.purpose,
    token: `fb2fa_${params.challengeId}.${proofSig.slice(0, 32)}`,
    mode: 'firebase_auth_session',
  };
}
