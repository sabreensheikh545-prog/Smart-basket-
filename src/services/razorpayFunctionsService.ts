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
 * - Returns `{ status: 'ok', data }` when the Cloud Function created/replayed an idempotent PENDING_PAYMENT/PAID order.
 * - Returns `{ status: 'business_error' }` for genuine server validation blocks (stock, blocked pincode, unconfigured gateway, suspended account).
 * - Returns `{ status: 'unavailable' }` when Cloud Functions are not deployed/reachable.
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

export interface PaymentGatewayStatusResult {
  configured: boolean;
  mode: 'live' | 'test' | 'unconfigured' | 'unavailable';
  reason?: string;
}

/**
 * Checks whether Razorpay credentials (`RAZORPAY_KEY_ID` & `RAZORPAY_KEY_SECRET`)
 * are configured on Firebase Cloud Functions without ever exposing secrets to the client.
 */
export async function callGetPaymentGatewayStatus(
  timeoutMs = 5000
): Promise<PaymentGatewayStatusResult> {
  try {
    const callable = httpsCallable<
      Record<string, never>,
      { razorpayConfigured?: boolean; mode?: 'live' | 'test' | 'unconfigured' }
    >(functions, 'getPaymentGatewayStatus');
    const response = await withTimeout(callable({}), timeoutMs, 'getPaymentGatewayStatus');
    const data = response.data;
    if (data && data.razorpayConfigured === true) {
      return {
        configured: true,
        mode: data.mode === 'test' ? 'test' : 'live',
      };
    }
    return {
      configured: false,
      mode: 'unconfigured',
      reason: 'Razorpay server credentials are not configured yet.',
    };
  } catch (err) {
    const { message } = extractFunctionsError(err);
    return {
      configured: false,
      mode: 'unavailable',
      reason:
        message ||
        'Secure Razorpay payment service is not reachable yet. Cash on Delivery remains available.',
    };
  }
}

export interface RetryOrderPaymentOutput {
  success: boolean;
  alreadyPaid: boolean;
  orderDocId: string;
  orderId: number | null;
  orderNumber?: string | null;
  razorpayOrderId: string;
  amount: number;
  amountInr: number;
  currency: string;
  keyId: string;
  paymentStatus: 'PENDING_PAYMENT' | 'PAID' | string;
  retryAttempt: number;
}

export type RetryOrderPaymentCallResult =
  | { status: 'ok'; data: RetryOrderPaymentOutput }
  | { status: 'business_error'; code: string; message: string }
  | { status: 'unavailable'; reason: string };

/**
 * Safely generates a fresh Razorpay Order ID attached to an EXISTING unpaid Firestore order
 * (`orders/{orderDocId}`) so retrying a FAILED or PENDING_PAYMENT order NEVER creates duplicates.
 */
export async function callRetryOrderPayment(
  orderDocId: string,
  timeoutMs = 10000
): Promise<RetryOrderPaymentCallResult> {
  if (!auth.currentUser) {
    return {
      status: 'business_error',
      code: 'unauthenticated',
      message: 'Please sign in to retry payment for this order.',
    };
  }

  try {
    const callable = httpsCallable<{ orderDocId: string }, RetryOrderPaymentOutput>(
      functions,
      'retryOrderPayment'
    );
    const response = await withTimeout(
      callable({ orderDocId }),
      timeoutMs,
      'retryOrderPayment'
    );
    const data = response.data;
    if (data && data.success && (data.alreadyPaid || (data.razorpayOrderId && data.keyId))) {
      return { status: 'ok', data };
    }
    return {
      status: 'unavailable',
      reason: 'Unexpected response from payment retry service.',
    };
  } catch (err) {
    const { code, message } = extractFunctionsError(err);
    if (isBusinessValidationError(code, message) || code === 'not-found') {
      return {
        status: 'business_error',
        code,
        message: message || 'Unable to retry payment for this order.',
      };
    }
    return {
      status: 'unavailable',
      reason: message || code || 'Payment retry service is currently unavailable.',
    };
  }
}

export interface ProcessRazorpayRefundInput {
  razorpay_payment_id: string;
  amount: number;
  reason: string;
  returnRequestId: string;
  orderDocId?: string;
  idempotencyKey: string;
  allowAdminOverride?: boolean;
  overrideReason?: string;
}

export interface ProcessRazorpayRefundOutput {
  success: boolean;
  idempotentReplay?: boolean;
  refundId: string;
  status: string;
  amountInr: number;
  refundedAt: string;
}

export type ProcessRazorpayRefundCallResult =
  | { status: 'ok'; data: ProcessRazorpayRefundOutput }
  | { status: 'business_error'; code: string; message: string }
  | { status: 'unavailable'; reason: string };

/**
 * Invokes the Admin-only `processRazorpayRefund` Cloud Function (asia-south1).
 * - Enforces server-side Admin RBAC, verification gate (`Picked Up & Verified` or explicit override),
 *   strict idempotency lock (`refund_locks/{idempotencyKey}`), and real Razorpay Refunds API call.
 * - Never fabricates a successful refund when credentials or gateway are unavailable.
 */
export async function callProcessRazorpayRefundCloudFunction(
  input: ProcessRazorpayRefundInput,
  timeoutMs = 15000
): Promise<ProcessRazorpayRefundCallResult> {
  if (!auth.currentUser) {
    return {
      status: 'business_error',
      code: 'unauthenticated',
      message: 'Verified admin authentication is required to issue payment gateway refunds.',
    };
  }

  try {
    const callable = httpsCallable<ProcessRazorpayRefundInput, ProcessRazorpayRefundOutput>(
      functions,
      'processRazorpayRefund'
    );
    const response = await withTimeout(
      callable(input),
      timeoutMs,
      'processRazorpayRefund'
    );
    const data = response.data;
    if (data && data.success && data.refundId) {
      return { status: 'ok', data };
    }
    return {
      status: 'unavailable',
      reason: 'Unexpected response from payment gateway refund service.',
    };
  } catch (err) {
    const { code, message } = extractFunctionsError(err);
    if (
      isBusinessValidationError(code, message) ||
      code === 'already-exists' ||
      code === 'not-found' ||
      code === 'unauthenticated'
    ) {
      return {
        status: 'business_error',
        code,
        message: message || 'Payment gateway refund rejected by server guardrails.',
      };
    }
    return {
      status: 'unavailable',
      reason:
        message ||
        code ||
        'Razorpay refund service is not reachable. Refund was NOT marked completed.',
    };
  }
}


