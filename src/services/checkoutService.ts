import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions } from '../firebase';
import {
  CheckoutAdminSettings,
  DEFAULT_CHECKOUT_ADMIN_SETTINGS,
  DeliveryMethodOption,
  FailedCheckoutLog,
  FailedCheckoutStage,
  OrderSuborder,
  SellerDeliveryBreakdownItem,
} from '../types';
import { logAdminActivityFirestore } from './firestoreService';

const LOCAL_CHECKOUT_SETTINGS_KEY = 'sb_checkout_admin_settings_v1';

function readLocalCheckoutSettings(): CheckoutAdminSettings {
  try {
    const raw = window.localStorage.getItem(LOCAL_CHECKOUT_SETTINGS_KEY);
    if (!raw) return DEFAULT_CHECKOUT_ADMIN_SETTINGS;
    return mapCheckoutAdminSettingsDoc(JSON.parse(raw) as Record<string, unknown>);
  } catch {
    return DEFAULT_CHECKOUT_ADMIN_SETTINGS;
  }
}

function writeLocalCheckoutSettings(settings: CheckoutAdminSettings): void {
  try {
    window.localStorage.setItem(LOCAL_CHECKOUT_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

function sanitizeDeliveryMethods(raw: unknown): DeliveryMethodOption[] {
  if (!Array.isArray(raw)) return DEFAULT_CHECKOUT_ADMIN_SETTINGS.deliveryMethods;
  const cleaned: DeliveryMethodOption[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const d = item as Record<string, unknown>;
    const label = typeof d.label === 'string' ? d.label.trim().slice(0, 80) : '';
    if (!label) return;
    const idRaw = typeof d.id === 'string' && d.id.trim() ? d.id.trim() : `method_${idx + 1}`;
    const id = idRaw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
    const charge = Math.max(0, Math.round(Number(d.charge ?? 0)));
    const freeAbove =
      d.freeAbove !== undefined && d.freeAbove !== null && d.freeAbove !== ''
        ? Math.max(0, Math.round(Number(d.freeAbove)))
        : undefined;
    const estimatedWindow =
      typeof d.estimatedWindow === 'string' && d.estimatedWindow.trim()
        ? d.estimatedWindow.trim().slice(0, 80)
        : 'Configured by hub';
    const description =
      typeof d.description === 'string' && d.description.trim()
        ? d.description.trim().slice(0, 140)
        : undefined;
    cleaned.push({
      id,
      label,
      description,
      charge,
      freeAbove,
      estimatedWindow,
      active: d.active !== false,
    });
  });
  return cleaned.length > 0 ? cleaned : DEFAULT_CHECKOUT_ADMIN_SETTINGS.deliveryMethods;
}

export function mapCheckoutAdminSettingsDoc(data?: Record<string, unknown> | null): CheckoutAdminSettings {
  if (!data) return DEFAULT_CHECKOUT_ADMIN_SETTINGS;
  const taxRate = Number(data.taxRatePercent);
  const minOrder = Number(data.minOrderValue);
  const maxOrder = Number(data.maxOrderValue);
  const maxCod = Number(data.maxCodOrderValue);
  const maxItems = Number(data.maxItemsPerOrder);
  return {
    codEnabled: data.codEnabled !== false,
    upiEnabled: data.upiEnabled !== false,
    cardNetbankingEnabled: data.cardNetbankingEnabled !== false,
    taxRatePercent: Number.isFinite(taxRate) ? Math.min(28, Math.max(0, taxRate)) : 0,
    taxInclusive: data.taxInclusive !== false,
    minOrderValue: Number.isFinite(minOrder) ? Math.max(0, Math.round(minOrder)) : 0,
    maxOrderValue: Number.isFinite(maxOrder) && maxOrder > 0 ? Math.round(maxOrder) : 250000,
    maxCodOrderValue: Number.isFinite(maxCod) && maxCod > 0 ? Math.round(maxCod) : 50000,
    maxItemsPerOrder: Number.isFinite(maxItems) && maxItems > 0 ? Math.min(100, Math.round(maxItems)) : 50,
    perSellerDeliveryEnabled: Boolean(data.perSellerDeliveryEnabled),
    deliveryMethods: sanitizeDeliveryMethods(data.deliveryMethods),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
  };
}

export function subscribeCheckoutAdminSettingsFirestore(
  onData: (settings: CheckoutAdminSettings) => void
): () => void {
  const ref = doc(db, 'adminSettings', 'checkout');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const mapped = mapCheckoutAdminSettingsDoc(snap.data() as Record<string, unknown>);
        writeLocalCheckoutSettings(mapped);
        onData(mapped);
      } else {
        onData(readLocalCheckoutSettings());
      }
    },
    () => {
      onData(readLocalCheckoutSettings());
    }
  );
}

export async function saveCheckoutAdminSettingsFirestore(
  settings: CheckoutAdminSettings,
  adminEmail?: string,
  adminUid?: string
): Promise<{ success: boolean; message: string; settings?: CheckoutAdminSettings }> {
  const nowIso = new Date().toISOString();
  const cleanMethods = sanitizeDeliveryMethods(settings.deliveryMethods);
  if (!settings.codEnabled && !settings.upiEnabled && !settings.cardNetbankingEnabled) {
    return {
      success: false,
      message: 'At least one payment method (COD, UPI, or Card/NetBanking) must remain enabled.',
    };
  }
  const normalized: CheckoutAdminSettings = {
    codEnabled: Boolean(settings.codEnabled),
    upiEnabled: Boolean(settings.upiEnabled),
    cardNetbankingEnabled: Boolean(settings.cardNetbankingEnabled),
    taxRatePercent: Math.min(28, Math.max(0, Number(settings.taxRatePercent) || 0)),
    taxInclusive: settings.taxInclusive !== false,
    minOrderValue: Math.max(0, Math.round(Number(settings.minOrderValue) || 0)),
    maxOrderValue: Math.max(100, Math.round(Number(settings.maxOrderValue) || 250000)),
    maxCodOrderValue: Math.max(0, Math.round(Number(settings.maxCodOrderValue) || 50000)),
    maxItemsPerOrder: Math.min(100, Math.max(1, Math.round(Number(settings.maxItemsPerOrder) || 50))),
    perSellerDeliveryEnabled: Boolean(settings.perSellerDeliveryEnabled),
    deliveryMethods: cleanMethods,
    updatedAt: nowIso,
    updatedBy: (adminEmail || auth.currentUser?.email || '').trim().toLowerCase() || undefined,
  };

  try {
    await setDoc(doc(db, 'adminSettings', 'checkout'), normalized, { merge: true });
    writeLocalCheckoutSettings(normalized);
    // Keep legacy settings/delivery primary threshold & charge aligned with first active delivery method
    const primaryMethod = cleanMethods.find((m) => m.active) || cleanMethods[0];
    if (primaryMethod) {
      await setDoc(
        doc(db, 'settings', 'delivery'),
        {
          deliveryCharge: primaryMethod.charge,
          freeDeliveryThreshold: primaryMethod.freeAbove ?? 499,
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});
    }
    void logAdminActivityFirestore({
      action: 'checkout_settings_updated',
      category: 'settings',
      adminEmail: adminEmail || auth.currentUser?.email || 'admin',
      summary: `Updated Checkout Controls (COD: ${normalized.codEnabled ? 'ON' : 'OFF'}, Tax: ${normalized.taxRatePercent}%, Methods: ${cleanMethods.length})`,
      targetId: 'adminSettings/checkout',
    });
    return {
      success: true,
      message: 'Checkout settings saved to Firestore (adminSettings/checkout).',
      settings: normalized,
    };
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Failed to save checkout settings.',
    };
  }
}

// ==================== FAILED CHECKOUT LOGS ====================

export async function logFailedCheckoutFirestore(entry: {
  userId: string;
  userEmail?: string;
  customerName?: string;
  stage: FailedCheckoutStage;
  paymentMethod: string;
  reason: string;
  amount: number;
  pincode?: string;
  idempotencyKey?: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  itemCount: number;
}): Promise<void> {
  if (!entry.userId) return;
  const nowIso = new Date().toISOString();
  const logId = `fchk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const docPayload: FailedCheckoutLog = {
    id: logId,
    userId: entry.userId,
    userEmail: entry.userEmail?.trim().toLowerCase() || undefined,
    customerName: entry.customerName?.trim().slice(0, 120) || undefined,
    stage: entry.stage,
    paymentMethod: entry.paymentMethod.slice(0, 80),
    reason: entry.reason.slice(0, 400),
    amount: Math.max(0, Number(entry.amount) || 0),
    pincode: entry.pincode?.replace(/\D/g, '').slice(0, 6) || undefined,
    idempotencyKey: entry.idempotencyKey?.slice(0, 64) || undefined,
    razorpayOrderId: entry.razorpayOrderId?.slice(0, 64) || undefined,
    razorpayPaymentId: entry.razorpayPaymentId?.slice(0, 64) || undefined,
    itemCount: Math.max(0, Math.floor(Number(entry.itemCount) || 0)),
    createdAt: nowIso,
  };
  try {
    await setDoc(doc(db, 'failed_checkouts', logId), docPayload);
  } catch {
    // Non-blocking audit log write
  }
}

export function subscribeFailedCheckoutsFirestore(
  onData: (logs: FailedCheckoutLog[]) => void
): () => void {
  const q = query(collection(db, 'failed_checkouts'), orderBy('createdAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list: FailedCheckoutLog[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: typeof data.id === 'string' ? data.id : d.id,
          docId: d.id,
          userId: String(data.userId || ''),
          userEmail: typeof data.userEmail === 'string' ? data.userEmail : undefined,
          customerName: typeof data.customerName === 'string' ? data.customerName : undefined,
          stage: (typeof data.stage === 'string' ? data.stage : 'validation') as FailedCheckoutStage,
          paymentMethod: String(data.paymentMethod || 'Unknown'),
          reason: String(data.reason || 'Checkout failed'),
          amount: Number(data.amount || 0),
          pincode: typeof data.pincode === 'string' ? data.pincode : undefined,
          idempotencyKey: typeof data.idempotencyKey === 'string' ? data.idempotencyKey : undefined,
          razorpayOrderId: typeof data.razorpayOrderId === 'string' ? data.razorpayOrderId : undefined,
          razorpayPaymentId: typeof data.razorpayPaymentId === 'string' ? data.razorpayPaymentId : undefined,
          itemCount: Number(data.itemCount || 0),
          createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
        };
      });
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

// ==================== SUBORDERS ====================

export function subscribeOrderSubordersFirestore(
  parentOrderDocId: string | undefined,
  onData: (suborders: OrderSuborder[]) => void
): () => void {
  if (!parentOrderDocId) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'suborders'),
    where('parentOrderDocId', '==', parentOrderDocId)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => ({
          ...(d.data() as OrderSuborder),
          id: d.id,
          docId: d.id,
        }))
      );
    },
    () => onData([])
  );
}

export function subscribeSellerSubordersFirestore(
  sellerId: string | undefined,
  onData: (suborders: OrderSuborder[]) => void
): () => void {
  if (!sellerId) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'suborders'),
    where('sellerId', '==', sellerId)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        ...(d.data() as OrderSuborder),
        id: d.id,
        docId: d.id,
      }));
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onData(list);
    },
    () => onData([])
  );
}

// ==================== TRUSTED CLOUD FUNCTIONS CALLABLES ====================

export interface ValidateCouponCallableInput {
  couponCode: string;
  items: {
    product_doc_id?: string;
    product_id: number;
    quantity: number;
    selectedVariant?: string;
  }[];
}

export interface ValidateCouponCallableOutput {
  valid: boolean;
  code: string;
  discount: number;
  eligibleSubtotal: number;
  subtotal: number;
  message: string;
}

export type ValidateCouponCallResult =
  | { status: 'ok'; data: ValidateCouponCallableOutput }
  | { status: 'rejected'; message: string }
  | { status: 'unavailable'; reason: string };

export interface CreateCheckoutOrderInput {
  idempotencyKey: string;
  paymentMethodType: 'COD' | 'UPI' | 'CARD_NETBANKING';
  deliveryMethodId?: string;
  name: string;
  phone: string;
  address: string;
  addressLabel?: string;
  pincode: string;
  couponCode?: string;
  smartCoinsUsed?: number;
  items: {
    product_doc_id?: string;
    product_id: number;
    product_name: string;
    quantity: number;
    selectedVariant?: string;
  }[];
}

export interface CreateCheckoutOrderOutput {
  success: boolean;
  idempotentReplay: boolean;
  orderDocId: string;
  orderId: number;
  orderNumber: string;
  suborderIds: string[];
  paymentMethodType: 'COD' | 'UPI' | 'CARD_NETBANKING';
  paymentStatus: 'COD' | 'PENDING_PAYMENT' | 'PAID' | string;
  status: string;
  razorpayOrderId?: string;
  amount: number;
  amountInr: number;
  currency: string;
  keyId?: string;
  idempotencyKey: string;
  breakdown: {
    mrpTotal: number;
    subtotal: number;
    productDiscount: number;
    couponCode: string | null;
    couponDiscount: number;
    smartCoinsUsed: number;
    smartCoinsDiscount: number;
    taxRatePercent: number;
    taxInclusive: boolean;
    taxAmount: number;
    deliveryFee: number;
    deliveryMethodId: string;
    deliveryMethodLabel: string;
    estimatedDeliveryWindow: string;
    platformFee: number;
    total: number;
    sellerDeliveryBreakdown: SellerDeliveryBreakdownItem[];
  };
}

export type CreateCheckoutOrderCallResult =
  | { status: 'ok'; data: CreateCheckoutOrderOutput }
  | { status: 'business_error'; code: string; message: string }
  | { status: 'unavailable'; reason: string };

function extractFnError(err: unknown): { code: string; message: string } {
  const e = err as { code?: unknown; message?: unknown } | null;
  const rawCode = typeof e?.code === 'string' ? e.code.trim().toLowerCase() : '';
  const code = rawCode.replace(/^functions\//, '');
  const message = typeof e?.message === 'string' ? e.message.trim() : '';
  return { code, message };
}

async function withCallableTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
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
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

export async function callValidateCheckoutCoupon(
  input: ValidateCouponCallableInput,
  timeoutMs = 7000
): Promise<ValidateCouponCallResult> {
  if (!auth.currentUser) {
    return { status: 'unavailable', reason: 'Firebase Auth session not active.' };
  }
  try {
    const callable = httpsCallable<ValidateCouponCallableInput, ValidateCouponCallableOutput>(
      functions,
      'validateCheckoutCoupon'
    );
    const res = await withCallableTimeout(callable(input), timeoutMs, 'validateCheckoutCoupon');
    if (res.data?.valid) {
      return { status: 'ok', data: res.data };
    }
    return {
      status: 'rejected',
      message: res.data?.message || 'Promo code is not eligible for your cart.',
    };
  } catch (err) {
    const { code, message } = extractFnError(err);
    if (
      (code === 'invalid-argument' || code === 'failed-precondition' || code === 'permission-denied') &&
      message &&
      message.toLowerCase() !== code
    ) {
      return { status: 'rejected', message };
    }
    return { status: 'unavailable', reason: message || code || 'Cloud Function unavailable' };
  }
}

export async function callCreateCheckoutOrder(
  input: CreateCheckoutOrderInput,
  timeoutMs = 10000
): Promise<CreateCheckoutOrderCallResult> {
  if (!auth.currentUser) {
    return { status: 'unavailable', reason: 'Firebase Auth session not active.' };
  }
  try {
    const callable = httpsCallable<CreateCheckoutOrderInput, CreateCheckoutOrderOutput>(
      functions,
      'createCheckoutOrder'
    );
    const res = await withCallableTimeout(callable(input), timeoutMs, 'createCheckoutOrder');
    if (res.data?.success && res.data.orderDocId) {
      return { status: 'ok', data: res.data };
    }
    return { status: 'unavailable', reason: 'Unexpected response payload from createCheckoutOrder.' };
  } catch (err) {
    const { code, message } = extractFnError(err);
    const isBusiness =
      ((code === 'invalid-argument' || code === 'failed-precondition' || code === 'permission-denied') &&
        Boolean(message) &&
        message.toLowerCase() !== code) ||
      (code === 'not-found' && /^product\s+"/i.test(message));
    if (isBusiness) {
      return { status: 'business_error', code, message };
    }
    return { status: 'unavailable', reason: message || code || 'Cloud Function unavailable' };
  }
}

export async function callRestoreOrderCouponUsage(
  input: {
    orderDocId: string;
    reason?: string;
    markPaymentFailed?: boolean;
  },
  timeoutMs = 7000
): Promise<{ success: boolean; restored?: boolean; reason?: string }> {
  if (!auth.currentUser || !input.orderDocId) {
    return { success: false, reason: 'No authenticated session or order ID.' };
  }
  try {
    const callable = httpsCallable<
      { orderDocId: string; reason?: string; markPaymentFailed?: boolean },
      { success: boolean; restored?: boolean; reason?: string }
    >(functions, 'restoreOrderCouponUsage');
    const res = await withCallableTimeout(callable(input), timeoutMs, 'restoreOrderCouponUsage');
    return res.data || { success: true };
  } catch {
    return { success: false, reason: 'Cloud Function unavailable' };
  }
}

