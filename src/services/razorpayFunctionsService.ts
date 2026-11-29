import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '../firebase';

export interface CreateRazorpayOrderItemInput {
  product_doc_id?: string;
  product_id: number;
  product_name: string;
  quantity: number;
  selectedVariant?: string;
}

export interface CreateRazorpayOrderInput {
  idempotencyKey: string;
  name: string;
  phone: string;
  address: string;
  pincode: string;
  couponCode?: string;
  smartCoinsUsed?: number;
  items: CreateRazorpayOrderItemInput[];
}

export interface CreateRazorpayOrderOutput {
  success: boolean;
  idempotentReplay: boolean;
  orderDocId: string;
  orderId: number;
  razorpayOrderId: string;
  amount: number;
  amountInr: number;
  currency: string;
  receipt?: string;
  keyId: string;
  paymentStatus: 'PENDING' | 'PAID' | string;
  idempotencyKey: string;
  breakdown?: {
    subtotal: number;
    deliveryFee: number;
    platformFee: number;
    couponCode: string | null;
    couponDiscount: number;
    smartCoinsUsed: number;
    smartCoinsDiscount: number;
    total: number;
  };
}

export type CreateRazorpayOrderCallResult =
  | { status: 'ok'; data: CreateRazorpayOrderOutput }
  | { status: 'business_error'; code: string; message: string }
  | { status: 'unavailable'; reason: string };

export interface VerifyRazorpayPaymentInput {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
  orderDocId?: string;
}

export interface VerifyRazorpayPaymentOutput {
  success: boolean;
  verified: boolean;
  alreadyVerified: boolean;
  paymentStatus: 'PAID' | string;
  orderDocId: string;
  orderId: number | null;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  amount: number;
  verifiedAt: string;
}

export type VerifyRazorpayPaymentCallResult =
  | { status: 'verified'; data: VerifyRazorpayPaymentOutput }
  | { status: 'rejected'; code: string; message: string }
  | { status: 'network_error'; message: string };

function extractFunctionsError(err: unknown): { code: string; message: string } {
  const e = err as { code?: unknown; message?: unknown } | null;
  const rawCode = typeof e?.code === 'string' ? e.code.trim().toLowerCase() : '';
  const code = rawCode.replace(/^functions\//, '');
  const message = typeof e?.message === 'string' ? e.message.trim() : '';
  return { code, message };
}

function isBusinessValidationError(code: string, message: string): boolean {
  if (code === 'invalid-argument' || code === 'failed-precondition' || code === 'permission-denied') {
    // Ignore empty/generic transport errors that lack server-provided business messages
    if (!message || message.toLowerCase() === code) return false;
    return true;
  }
  // Product missing from Firestore catalog (`Product "..." is no longer available.`)
  // vs. HTTP 404 when Cloud Functions are not deployed yet (`not-found`)
  if (code === 'not-found' && /^product\s+"/i.test(message)) {
    return true;
  }
  return false;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => {
          const timeoutErr = new Error(`${label} timed out after ${timeoutMs}ms`);
          (timeoutErr as Error & { code?: string }).code = 'functions/deadline-exceeded';
          reject(timeoutErr);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      window.clearTimeout(timer);
    }
  }
}

/**
 * Calls the `createRazorpayOrder` Firebase Cloud Function (asia-south1).
 * - Never touches or exposes any Razorpay secret keys on the client.
 * - Returns `{ status: 'ok', data }` when the Cloud Function created/replayed an idempotent PENDING/PAID order.
 * - Returns `{ status: 'business_error' }` for genuine server validation blocks (stock, blocked pincode, suspended account).
 * - Returns `{ status: 'unavailable' }` when Cloud Functions are not deployed/reachable (Spark plan / offline / local preview)
 *   so checkout can fall back smoothly to direct public Razorpay Checkout (`rzp_live_U1t08rrhb6TEXG`).
 */
export async function callCreateRazorpayOrderCloudFunction(
  input: CreateRazorpayOrderInput,
  timeoutMs = 8000
): Promise<CreateRazorpayOrderCallResult> {
  if (!auth.currentUser) {
    return { status: 'unavailable', reason: 'Firebase Auth session not active.' };
  }

  try {
    const callable = httpsCallable<CreateRazorpayOrderInput, CreateRazorpayOrderOutput>(
      functions,
      'createRazorpayOrder'
    );
    const response = await withTimeout(
      callable(input),
      timeoutMs,
      'createRazorpayOrder'
    );
    const data = response.data;
    if (data && data.success && data.razorpayOrderId && data.orderDocId) {
      return { status: 'ok', data };
    }
    return {
      status: 'unavailable',
      reason: 'Unexpected response payload from createRazorpayOrder.',
    };
  } catch (err) {
    const { code, message } = extractFunctionsError(err);
    if (isBusinessValidationError(code, message)) {
      return {
        status: 'business_error',
        code,
        message,
      };
    }
    return {
      status: 'unavailable',
      reason: message || code || 'Cloud Function unavailable',
    };
  }
}

/**
 * Calls the `verifyRazorpayPayment` Firebase Cloud Function (asia-south1).
 * Performs HMAC-SHA256 verification on the server and atomically transitions the
 * existing Firestore order from `PENDING` -> `PAID` (with idempotent stock/coin deduction).
 * Includes one automatic retry on transient network drops since the server endpoint is idempotent.
 */
export async function callVerifyRazorpayPaymentCloudFunction(
  input: VerifyRazorpayPaymentInput,
  timeoutMs = 15000
): Promise<VerifyRazorpayPaymentCallResult> {
  const callable = httpsCallable<VerifyRazorpayPaymentInput, VerifyRazorpayPaymentOutput>(
    functions,
    'verifyRazorpayPayment'
  );

  const attemptVerify = async (): Promise<VerifyRazorpayPaymentCallResult> => {
    try {
      const response = await withTimeout(
        callable(input),
        timeoutMs,
        'verifyRazorpayPayment'
      );
      const data = response.data;
      if (data && data.success && data.verified) {
        return { status: 'verified', data };
      }
      return {
        status: 'rejected',
        code: 'verification-failed',
        message: 'Razorpay payment signature could not be verified by the server.',
      };
    } catch (err) {
      const { code, message } = extractFunctionsError(err);
      if (
        code === 'permission-denied' ||
        code === 'invalid-argument' ||
        code === 'not-found' ||
        code === 'failed-precondition' ||
        code === 'unauthenticated'
      ) {
        return {
          status: 'rejected',
          code,
          message:
            message || 'Razorpay payment signature verification was rejected by the server.',
        };
      }
      return {
        status: 'network_error',
        message:
          message || 'Temporary network interruption while verifying Razorpay payment.',
      };
    }
  };

  const firstAttempt = await attemptVerify();
  if (firstAttempt.status !== 'network_error') {
    return firstAttempt;
  }

  // Wait briefly and retry once automatically (verifyRazorpayPayment is strictly idempotent)
  await new Promise((resolve) => window.setTimeout(resolve, 1200));
  return attemptVerify();
}
