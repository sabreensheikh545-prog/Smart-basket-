import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  Category,
  DEFAULT_GLOBAL_RETURN_POLICY,
  GlobalReturnPolicyConfig,
  Order,
  OrderItem,
  Product,
  ReturnLifecycleStatus,
  ReturnPolicyType,
  ReturnRequest,
} from '../types';

const GLOBAL_RETURN_POLICY_KEY = 'sb_global_return_policy_v1';

export function getGlobalReturnPolicyLocal(): GlobalReturnPolicyConfig {
  if (typeof window === 'undefined') return DEFAULT_GLOBAL_RETURN_POLICY;
  try {
    const raw = window.localStorage.getItem(GLOBAL_RETURN_POLICY_KEY);
    if (!raw) return DEFAULT_GLOBAL_RETURN_POLICY;
    const parsed = JSON.parse(raw) as Partial<GlobalReturnPolicyConfig>;
    return {
      defaultPolicyType:
        normalizeReturnPolicyType(parsed.defaultPolicyType) ||
        DEFAULT_GLOBAL_RETURN_POLICY.defaultPolicyType,
      defaultWindowDays:
        normalizeReturnWindowDays(parsed.defaultWindowDays) ??
        DEFAULT_GLOBAL_RETURN_POLICY.defaultWindowDays,
      groceryWindowDays:
        normalizeReturnWindowDays(parsed.groceryWindowDays) ??
        DEFAULT_GLOBAL_RETURN_POLICY.groceryWindowDays,
      autoCreateReversePickupOnApproval:
        parsed.autoCreateReversePickupOnApproval !== false,
      allowCustomerDisputeOnSellerReject:
        parsed.allowCustomerDisputeOnSellerReject !== false,
      requireVerificationBeforeRefund:
        parsed.requireVerificationBeforeRefund !== false,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
      updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : undefined,
    };
  } catch {
    return DEFAULT_GLOBAL_RETURN_POLICY;
  }
}

export function saveGlobalReturnPolicyLocal(config: GlobalReturnPolicyConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GLOBAL_RETURN_POLICY_KEY, JSON.stringify(config));
  } catch {
    // Ignore quota errors
  }
}

export function subscribeGlobalReturnPolicy(
  onUpdate: (config: GlobalReturnPolicyConfig) => void
): () => void {
  onUpdate(getGlobalReturnPolicyLocal());
  try {
    return onSnapshot(
      doc(db, 'adminSettings', 'return_policy'),
      (snap) => {
        if (!snap.exists()) {
          onUpdate(getGlobalReturnPolicyLocal());
          return;
        }
        const data = snap.data() as Record<string, unknown>;
        const next: GlobalReturnPolicyConfig = {
          defaultPolicyType:
            normalizeReturnPolicyType(data.defaultPolicyType) ||
            DEFAULT_GLOBAL_RETURN_POLICY.defaultPolicyType,
          defaultWindowDays:
            normalizeReturnWindowDays(data.defaultWindowDays) ??
            DEFAULT_GLOBAL_RETURN_POLICY.defaultWindowDays,
          groceryWindowDays:
            normalizeReturnWindowDays(data.groceryWindowDays) ??
            DEFAULT_GLOBAL_RETURN_POLICY.groceryWindowDays,
          autoCreateReversePickupOnApproval:
            data.autoCreateReversePickupOnApproval !== false,
          allowCustomerDisputeOnSellerReject:
            data.allowCustomerDisputeOnSellerReject !== false,
          requireVerificationBeforeRefund:
            data.requireVerificationBeforeRefund !== false,
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
          updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
        };
        saveGlobalReturnPolicyLocal(next);
        onUpdate(next);
      },
      () => {
        onUpdate(getGlobalReturnPolicyLocal());
      }
    );
  } catch {
    return () => {};
  }
}

export async function saveGlobalReturnPolicyFirestore(
  config: Omit<GlobalReturnPolicyConfig, 'updatedAt'>,
  updatedBy: string
): Promise<{ success: boolean; message: string; config: GlobalReturnPolicyConfig }> {
  const nowIso = new Date().toISOString();
  const normalized: GlobalReturnPolicyConfig = {
    defaultPolicyType:
      normalizeReturnPolicyType(config.defaultPolicyType) || 'RETURN_AND_REPLACEMENT',
    defaultWindowDays:
      config.defaultPolicyType === 'NON_RETURNABLE'
        ? 0
        : normalizeReturnWindowDays(config.defaultWindowDays) ?? 7,
    groceryWindowDays: normalizeReturnWindowDays(config.groceryWindowDays) ?? 2,
    autoCreateReversePickupOnApproval: config.autoCreateReversePickupOnApproval !== false,
    allowCustomerDisputeOnSellerReject: config.allowCustomerDisputeOnSellerReject !== false,
    requireVerificationBeforeRefund: config.requireVerificationBeforeRefund !== false,
    updatedAt: nowIso,
    updatedBy,
  };
  saveGlobalReturnPolicyLocal(normalized);
  try {
    await setDoc(doc(db, 'adminSettings', 'return_policy'), normalized, { merge: true });
    return {
      success: true,
      message: 'Global return & replacement policy updated across storefront.',
      config: normalized,
    };
  } catch (err) {
    return {
      success: true,
      message: `Global return policy saved locally (${err instanceof Error ? err.message : 'offline'}).`,
      config: normalized,
    };
  }
}

export interface ResolvedReturnPolicy {
  policyType: ReturnPolicyType;
  windowDays: number;
  allowsRefund: boolean;
  allowsReplacement: boolean;
  isReturnable: boolean;
  source: 'product' | 'category' | 'category_default';
  badgeLabel: string;
  badgeLabelHi: string;
  shortLabel: string;
  description: string;
  descriptionHi: string;
}

export type ItemEligibilityBlockReason =
  | 'NONE'
  | 'ORDER_CANCELLED'
  | 'ORDER_NOT_DELIVERED'
  | 'MISSING_DELIVERED_AT'
  | 'NON_RETURNABLE'
  | 'WINDOW_EXPIRED'
  | 'DUPLICATE_REQUEST';

export interface ItemReturnEligibility {
  itemKey: string;
  item: OrderItem;
  product: Product | null;
  policy: ResolvedReturnPolicy;
  eligible: boolean;
  blockReason: ItemEligibilityBlockReason;
  blockMessage: string;
  daysLeft: number;
  hoursLeft: number;
  remainingMs: number;
  expiresAt: Date | null;
  countdownLabel: string;
  canRefund: boolean;
  canReplace: boolean;
  replacementBlockedReason?: string;
  liveStock: number;
  alreadyRequestedQty: number;
  remainingReturnableQty: number;
  existingRequest: ReturnRequest | null;
}

export interface OrderReturnEligibilitySummary {
  orderEligible: boolean;
  hasAnyEligibleItem: boolean;
  eligibleItemCount: number;
  totalItemCount: number;
  /** Shortest active remaining window across eligible items for urgency countdown */
  minRemainingMs: number;
  /** Longest active remaining window across eligible items */
  maxDaysLeft: number;
  countdownLabel: string;
  summaryMessage: string;
  items: ItemReturnEligibility[];
  activeRequests: ReturnRequest[];
}

export const RETURN_POLICY_OPTIONS: {
  value: ReturnPolicyType;
  label: string;
  shortDescription: string;
  defaultDays: number;
}[] = [
  {
    value: 'RETURN_AND_REPLACEMENT',
    label: 'Return & Replacement',
    shortDescription: 'Customer can request either a refund or a stock-backed replacement',
    defaultDays: 7,
  },
  {
    value: 'RETURN_AND_REFUND',
    label: 'Return & Refund',
    shortDescription: 'Customer can return eligible items for a refund',
    defaultDays: 7,
  },
  {
    value: 'REPLACEMENT_ONLY',
    label: 'Replacement Only',
    shortDescription: 'Eligible for replacement only (no cash/gateway refund)',
    defaultDays: 7,
  },
  {
    value: 'NON_RETURNABLE',
    label: 'Non-Returnable',
    shortDescription: 'Cannot be returned or replaced after delivery (0 days)',
    defaultDays: 0,
  },
];

export function normalizeReturnPolicyType(value: unknown): ReturnPolicyType | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (cleaned === 'NON_RETURNABLE' || cleaned === 'NO_RETURN' || cleaned === 'NOT_RETURNABLE') {
    return 'NON_RETURNABLE';
  }
  if (cleaned === 'REPLACEMENT_ONLY' || cleaned === 'REPLACE_ONLY') {
    return 'REPLACEMENT_ONLY';
  }
  if (cleaned === 'RETURN_AND_REFUND' || cleaned === 'REFUND_ONLY' || cleaned === 'RETURN_REFUND') {
    return 'RETURN_AND_REFUND';
  }
  if (
    cleaned === 'RETURN_AND_REPLACEMENT' ||
    cleaned === 'RETURN_OR_REPLACEMENT' ||
    cleaned === 'RETURN_REPLACE'
  ) {
    return 'RETURN_AND_REPLACEMENT';
  }
  return undefined;
}

export function normalizeReturnWindowDays(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.min(30, Math.floor(value)));
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) {
      return Math.max(0, Math.min(30, Math.floor(parsed)));
    }
  }
  return undefined;
}

export function normalizeReturnLifecycleStatus(status?: string | null): ReturnLifecycleStatus {
  const raw = String(status || '').trim();
  switch (raw) {
    case 'Pending':
    case 'Requested':
      return 'Requested';
    case 'Under Review':
      return 'Under Review';
    case 'Approved':
      return 'Approved';
    case 'Rejected':
      return 'Rejected';
    case 'Pickup Scheduled':
      return 'Pickup Scheduled';
    case 'Picked Up & Verified':
      return 'Picked Up & Verified';
    case 'Replacement Dispatched':
      return 'Replacement Dispatched';
    case 'Refund Initiated':
      return 'Refund Initiated';
    case 'Refunded':
    case 'Completed':
      return 'Completed';
    default:
      return 'Requested';
  }
}

export function getOrderItemKey(item: Pick<OrderItem, 'product_id' | 'selectedVariant'>): string {
  const variantPart = (item.selectedVariant || '').trim().toLowerCase();
  return `${item.product_id}::${variantPart}`;
}

export function getReturnRequestItemKey(item: {
  productId: number;
  selectedVariant?: string;
}): string {
  const variantPart = (item.selectedVariant || '').trim().toLowerCase();
  return `${item.productId}::${variantPart}`;
}

/**
 * Infers a sensible domain-appropriate category default when no explicit policy
 * has been configured yet on the Category or Product document.
 */
export function inferCategoryDefaultPolicy(
  categoryName?: string | null,
  globalConfig?: GlobalReturnPolicyConfig
): {
  policyType: ReturnPolicyType;
  windowDays: number;
} {
  const cfg = globalConfig || getGlobalReturnPolicyLocal();
  const name = (categoryName || '').trim().toLowerCase();

  // Perishables, groceries, dairy, fresh produce -> global grocery window (default 2 days)
  if (
    /(grocer|staple|fresh|vegetab|fruit|dairy|milk|bakery|bread|snack|food|beverage|meat|fish|organic|perish)/.test(
      name
    )
  ) {
    const gDays = Math.max(0, Math.min(30, cfg.groceryWindowDays));
    return {
      policyType: gDays === 0 ? 'NON_RETURNABLE' : 'RETURN_AND_REFUND',
      windowDays: gDays,
    };
  }

  // Hygiene, personal consumables, innerwear, medicine, digital -> Non-Returnable (0 days)
  if (
    /(innerwear|lingerie|hygiene|medicine|pharma|health care|cosmetic|skincare|beauty|personal care|gift card|digital|voucher|perfume)/.test(
      name
    )
  ) {
    return { policyType: 'NON_RETURNABLE', windowDays: 0 };
  }

  // Electronics, mobiles, computers, appliances & general merchandise -> Global default
  return {
    policyType: cfg.defaultWindowDays === 0 ? 'NON_RETURNABLE' : cfg.defaultPolicyType,
    windowDays: cfg.defaultPolicyType === 'NON_RETURNABLE' ? 0 : cfg.defaultWindowDays,
  };
}

/**
 * Parses legacy free-text `product.returnPolicy` strings (if any) when structured
 * `returnPolicyType` / `returnWindowDays` fields are not yet saved.
 */
function parseLegacyReturnPolicyText(
  rawText?: string
): { policyType?: ReturnPolicyType; windowDays?: number } | null {
  const text = (rawText || '').trim().toLowerCase();
  if (!text) return null;

  if (/(non[-\s]?returnable|no\s+return|not\s+returnable|final\s+sale)/.test(text)) {
    return { policyType: 'NON_RETURNABLE', windowDays: 0 };
  }

  const dayMatch = text.match(/(\d{1,2})\s*[-\s]?\s*day/);
  const parsedDays = dayMatch ? Math.max(0, Math.min(30, Number(dayMatch[1]))) : undefined;

  if (/replacement\s*only|replace\s*only/.test(text)) {
    return { policyType: 'REPLACEMENT_ONLY', windowDays: parsedDays ?? 7 };
  }

  const mentionsReplace = /replace/.test(text);
  const mentionsReturnOrRefund = /return|refund/.test(text);
  if (mentionsReplace && mentionsReturnOrRefund) {
    return { policyType: 'RETURN_AND_REPLACEMENT', windowDays: parsedDays ?? 7 };
  }
  if (mentionsReplace) {
    return { policyType: 'REPLACEMENT_ONLY', windowDays: parsedDays ?? 7 };
  }
  if (mentionsReturnOrRefund) {
    return { policyType: 'RETURN_AND_REFUND', windowDays: parsedDays ?? 7 };
  }
  if (parsedDays !== undefined) {
    return {
      policyType: parsedDays === 0 ? 'NON_RETURNABLE' : 'RETURN_AND_REPLACEMENT',
      windowDays: parsedDays,
    };
  }
  return null;
}

function buildResolvedPolicy(
  rawPolicyType: ReturnPolicyType,
  rawWindowDays: number,
  source: ResolvedReturnPolicy['source'],
  customNote?: string
): ResolvedReturnPolicy {
  const safeDays = Math.max(0, Math.min(30, Math.floor(rawWindowDays)));
  const policyType: ReturnPolicyType = safeDays === 0 ? 'NON_RETURNABLE' : rawPolicyType;
  const windowDays = policyType === 'NON_RETURNABLE' ? 0 : Math.max(1, safeDays);

  if (policyType === 'NON_RETURNABLE') {
    return {
      policyType,
      windowDays: 0,
      allowsRefund: false,
      allowsReplacement: false,
      isReturnable: false,
      source,
      badgeLabel: 'Non-Returnable',
      badgeLabelHi: 'नॉन-रिटर्नेबल (रिटर्न उपलब्ध नहीं)',
      shortLabel: 'Non-Returnable',
      description:
        customNote?.trim() ||
        'This item is non-returnable due to hygiene, perishable, or consumable category rules.',
      descriptionHi:
        'हाइजीन या कैटेगरी नियमों के कारण यह आइटम डिलीवरी के बाद रिटर्न या रिफंड के योग्य नहीं है।',
    };
  }

  if (policyType === 'REPLACEMENT_ONLY') {
    return {
      policyType,
      windowDays,
      allowsRefund: false,
      allowsReplacement: true,
      isReturnable: true,
      source,
      badgeLabel: `${windowDays}-Day Replacement Only`,
      badgeLabelHi: `${windowDays}-दिन केवल रिप्लेसमेंट`,
      shortLabel: `${windowDays}d Replacement`,
      description:
        customNote?.trim() ||
        `Eligible for free replacement within ${windowDays} day${windowDays === 1 ? '' : 's'} of delivery for damaged, defective, or wrong items (subject to stock).`,
      descriptionHi: `क्षतिग्रस्त, दोषपूर्ण या गलत आइटम पर डिलीवरी के ${windowDays} दिनों के भीतर रिप्लेसमेंट उपलब्ध है।`,
    };
  }

  if (policyType === 'RETURN_AND_REFUND') {
    return {
      policyType,
      windowDays,
      allowsRefund: true,
      allowsReplacement: false,
      isReturnable: true,
      source,
      badgeLabel: `${windowDays}-Day Return & Refund`,
      badgeLabelHi: `${windowDays}-दिन रिटर्न और रिफंड`,
      shortLabel: `${windowDays}d Return & Refund`,
      description:
        customNote?.trim() ||
        `Eligible for return and refund within ${windowDays} day${windowDays === 1 ? '' : 's'} from delivery date for damaged, expired, wrong, or quality-issue items.`,
      descriptionHi: `डिलीवरी की तारीख से ${windowDays} दिनों के भीतर रिटर्न और रिफंड के लिए योग्य।`,
    };
  }

  // RETURN_AND_REPLACEMENT
  return {
    policyType: 'RETURN_AND_REPLACEMENT',
    windowDays,
    allowsRefund: true,
    allowsReplacement: true,
    isReturnable: true,
    source,
    badgeLabel: `${windowDays}-Day Return & Replacement`,
    badgeLabelHi: `${windowDays}-दिन रिटर्न और रिप्लेसमेंट`,
    shortLabel: `${windowDays}d Return / Replace`,
    description:
      customNote?.trim() ||
      `Eligible for return (refund) or replacement within ${windowDays} day${windowDays === 1 ? '' : 's'} from delivery date.`,
    descriptionHi: `डिलीवरी की तारीख से ${windowDays} दिनों के भीतर आसान रिटर्न (रिफंड) या रिप्लेसमेंट।`,
  };
}

/**
 * Resolves the effective Return & Replacement policy for a product.
 * Precedence:
 *   1. Explicit Product-level structured rule (`product.returnPolicyType` / `product.returnWindowDays`)
 *   2. Legacy Product-level `product.returnPolicy` text override (if parseable)
 *   3. Category-level structured rule (`category.returnPolicyType` / `category.returnWindowDays`)
 *   4. Smart Category default (e.g. 2 days groceries, 7 days electronics/general, 0 days hygiene)
 */
export function resolveProductReturnPolicy(
  product?: Pick<Product, 'cat_id' | 'returnPolicy' | 'returnPolicyType' | 'returnWindowDays'> | null,
  categories: Category[] = []
): ResolvedReturnPolicy {
  const category = product ? categories.find((c) => c.id === product.cat_id) || null : null;
  const parentCategory =
    category?.parentCategoryId != null
      ? categories.find((c) => c.id === category.parentCategoryId) || null
      : null;

  const catDefault = inferCategoryDefaultPolicy(category?.name || parentCategory?.name);

  // Category-level rule (child category overrides parent category)
  const catType =
    normalizeReturnPolicyType(category?.returnPolicyType) ??
    normalizeReturnPolicyType(parentCategory?.returnPolicyType);
  const catDays =
    normalizeReturnWindowDays(category?.returnWindowDays) ??
    normalizeReturnWindowDays(parentCategory?.returnWindowDays);

  const hasCategoryRule = catType !== undefined || catDays !== undefined;
  const effectiveCatType = catType ?? (catDays === 0 ? 'NON_RETURNABLE' : catDefault.policyType);
  const effectiveCatDays =
    catDays !== undefined
      ? catDays
      : effectiveCatType === 'NON_RETURNABLE'
      ? 0
      : catDefault.windowDays;

  if (!product) {
    return buildResolvedPolicy(
      effectiveCatType,
      effectiveCatDays,
      hasCategoryRule ? 'category' : 'category_default'
    );
  }

  // 1. Product-level structured override
  const prodType = normalizeReturnPolicyType(product.returnPolicyType);
  const prodDays = normalizeReturnWindowDays(product.returnWindowDays);
  if (prodType !== undefined || prodDays !== undefined) {
    const finalType = prodType ?? (prodDays === 0 ? 'NON_RETURNABLE' : effectiveCatType);
    const finalDays =
      prodDays !== undefined
        ? prodDays
        : finalType === 'NON_RETURNABLE'
        ? 0
        : effectiveCatDays;
    return buildResolvedPolicy(finalType, finalDays, 'product', product.returnPolicy);
  }

  // 2. Legacy free-text product.returnPolicy override
  const legacyParsed = parseLegacyReturnPolicyText(product.returnPolicy);
  if (legacyParsed && (legacyParsed.policyType !== undefined || legacyParsed.windowDays !== undefined)) {
    const finalType =
      legacyParsed.policyType ?? (legacyParsed.windowDays === 0 ? 'NON_RETURNABLE' : effectiveCatType);
    const finalDays =
      legacyParsed.windowDays !== undefined
        ? legacyParsed.windowDays
        : finalType === 'NON_RETURNABLE'
        ? 0
        : effectiveCatDays;
    return buildResolvedPolicy(finalType, finalDays, 'product', product.returnPolicy);
  }

  // 3. Category-level rule or domain default
  return buildResolvedPolicy(
    effectiveCatType,
    effectiveCatDays,
    hasCategoryRule ? 'category' : 'category_default',
    product.returnPolicy
  );
}

export function formatReturnCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return 'Expired';
  const totalMinutes = Math.max(1, Math.floor(remainingMs / (60 * 1000)));
  const totalHours = Math.floor(totalMinutes / 60);
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (days >= 2) {
    return remHours > 0 ? `${days}d ${remHours}h left` : `${days} days left`;
  }
  if (days === 1) {
    return remHours > 0 ? `1d ${remHours}h left` : '1 day left';
  }
  if (totalHours >= 1) {
    return `${totalHours}h left`;
  }
  return `${totalMinutes}m left`;
}

export function isCodPaymentOrder(order: Pick<Order, 'paymentMethod' | 'paymentStatus'>): boolean {
  const pm = (order.paymentMethod || '').trim().toUpperCase();
  const ps = (order.paymentStatus || '').trim().toUpperCase();
  if (ps === 'COD' || ps === 'CASH_ON_DELIVERY') return true;
  if (pm === 'COD' || pm.includes('CASH ON DELIVERY')) return true;
  return false;
}

/**
 * Checks if a return request blocks duplicate requests for the same order item.
 * Any active or completed return request (everything except 'Rejected') blocks duplicate claims.
 */
export function isBlockingReturnStatus(status?: string | null): boolean {
  const normalized = normalizeReturnLifecycleStatus(status);
  return normalized !== 'Rejected';
}

function getAlreadyRequestedItemInfo(
  orderId: number,
  itemKey: string,
  item: OrderItem,
  existingRequests: ReturnRequest[]
): { requestedQty: number; blockingRequest: ReturnRequest | null } {
  let requestedQty = 0;
  let blockingRequest: ReturnRequest | null = null;

  for (const req of existingRequests) {
    if (req.orderId !== orderId) continue;
    if (!isBlockingReturnStatus(req.status)) continue;

    if (Array.isArray(req.selectedItems) && req.selectedItems.length > 0) {
      const matched = req.selectedItems.find((si) => getReturnRequestItemKey(si) === itemKey);
      if (matched) {
        requestedQty += Math.max(1, Number(matched.returnQuantity || 1));
        if (!blockingRequest) blockingRequest = req;
      }
    } else if (Array.isArray(req.items) && req.items.length > 0) {
      // Legacy whole-order return request
      const matchedLegacy = req.items.find((li) => getOrderItemKey(li) === itemKey);
      if (matchedLegacy) {
        requestedQty += Math.max(1, Number(matchedLegacy.quantity || item.quantity || 1));
        if (!blockingRequest) blockingRequest = req;
      }
    }
  }

  return { requestedQty, blockingRequest };
}

/**
 * Evaluates strict return/replacement eligibility for a single item within an order.
 * Strictly computes the return window from `order.deliveredAt` (never `created_at`).
 */
export function evaluateItemReturnEligibility(
  order: Order,
  item: OrderItem,
  products: Product[],
  categories: Category[],
  existingRequests: ReturnRequest[] = [],
  nowMs: number = Date.now()
): ItemReturnEligibility {
  const itemKey = getOrderItemKey(item);
  const matchedProduct =
    products.find((p) => p.id === item.product_id || (item.product_doc_id && p.docId === item.product_doc_id)) ||
    null;
  const policy = resolveProductReturnPolicy(matchedProduct, categories);
  const liveStock = matchedProduct ? Math.max(0, Math.floor(Number(matchedProduct.stock || 0))) : 0;
  const orderedQty = Math.max(1, Math.floor(Number(item.quantity || 1)));

  const { requestedQty, blockingRequest } = getAlreadyRequestedItemInfo(
    order.id,
    itemKey,
    item,
    existingRequests
  );

  // Also check legacy order-level returnRequestId when no structured return_requests doc is loaded yet
  const legacyOrderReturnBlocks =
    !blockingRequest &&
    (order.status === 'Return Requested' ||
      order.status === 'Return Approved' ||
      order.status === 'Refunded') &&
    existingRequests.filter((r) => r.orderId === order.id).length === 0;

  const effectiveRequestedQty = legacyOrderReturnBlocks ? orderedQty : requestedQty;
  const remainingReturnableQty = Math.max(0, orderedQty - effectiveRequestedQty);

  const baseResult: Omit<
    ItemReturnEligibility,
    'eligible' | 'blockReason' | 'blockMessage' | 'daysLeft' | 'hoursLeft' | 'remainingMs' | 'expiresAt' | 'countdownLabel' | 'canRefund' | 'canReplace' | 'replacementBlockedReason'
  > = {
    itemKey,
    item,
    product: matchedProduct,
    policy,
    liveStock,
    alreadyRequestedQty: effectiveRequestedQty,
    remainingReturnableQty,
    existingRequest: blockingRequest,
  };

  // 1. Block Cancelled orders
  if (order.status === 'Cancelled') {
    return {
      ...baseResult,
      eligible: false,
      blockReason: 'ORDER_CANCELLED',
      blockMessage: 'Cancelled orders are not eligible for return or replacement.',
      daysLeft: 0,
      hoursLeft: 0,
      remainingMs: 0,
      expiresAt: null,
      countdownLabel: 'Cancelled',
      canRefund: false,
      canReplace: false,
    };
  }

  // 2. Block orders not in Delivered state (allow partial multi-item returns only if order was already Delivered and has deliveredAt)
  const isDeliveredOrPartialReturn =
    order.status === 'Delivered' ||
    (order.status === 'Return Requested' && Boolean(order.deliveredAt));
  if (!isDeliveredOrPartialReturn) {
    return {
      ...baseResult,
      eligible: false,
      blockReason: 'ORDER_NOT_DELIVERED',
      blockMessage: 'Returns and replacements open only after order delivery.',
      daysLeft: 0,
      hoursLeft: 0,
      remainingMs: 0,
      expiresAt: null,
      countdownLabel: 'Not delivered yet',
      canRefund: false,
      canReplace: false,
    };
  }

  // 3. Strictly require actual `deliveredAt` timestamp (NEVER fall back to `created_at`)
  if (!order.deliveredAt) {
    return {
      ...baseResult,
      eligible: false,
      blockReason: 'MISSING_DELIVERED_AT',
      blockMessage: 'Delivery timestamp is missing; return window cannot be verified.',
      daysLeft: 0,
      hoursLeft: 0,
      remainingMs: 0,
      expiresAt: null,
      countdownLabel: 'Pending delivery timestamp',
      canRefund: false,
      canReplace: false,
    };
  }

  const deliveredMs = Date.parse(order.deliveredAt);
  if (Number.isNaN(deliveredMs)) {
    return {
      ...baseResult,
      eligible: false,
      blockReason: 'MISSING_DELIVERED_AT',
      blockMessage: 'Invalid delivery timestamp recorded on this order.',
      daysLeft: 0,
      hoursLeft: 0,
      remainingMs: 0,
      expiresAt: null,
      countdownLabel: 'Unavailable',
      canRefund: false,
      canReplace: false,
    };
  }

  // 4. Prevent duplicate active or completed return/replacement requests for the same order item
  if (blockingRequest || legacyOrderReturnBlocks || remainingReturnableQty <= 0) {
    const statusText = blockingRequest
      ? normalizeReturnLifecycleStatus(blockingRequest.status)
      : order.status;
    return {
      ...baseResult,
      eligible: false,
      blockReason: 'DUPLICATE_REQUEST',
      blockMessage: `A return/replacement request (${statusText}) already exists for this item.`,
      daysLeft: 0,
      hoursLeft: 0,
      remainingMs: 0,
      expiresAt: null,
      countdownLabel: statusText,
      canRefund: false,
      canReplace: false,
    };
  }

  // 5. Non-Returnable policy check
  if (!policy.isReturnable || policy.windowDays <= 0) {
    return {
      ...baseResult,
      eligible: false,
      blockReason: 'NON_RETURNABLE',
      blockMessage: 'This item is marked Non-Returnable.',
      daysLeft: 0,
      hoursLeft: 0,
      remainingMs: 0,
      expiresAt: null,
      countdownLabel: 'Non-Returnable',
      canRefund: false,
      canReplace: false,
    };
  }

  // 6. Strict delivery window expiry check
  const expiresAtMs = deliveredMs + policy.windowDays * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(expiresAtMs);
  const remainingMs = expiresAtMs - nowMs;

  if (remainingMs <= 0) {
    return {
      ...baseResult,
      eligible: false,
      blockReason: 'WINDOW_EXPIRED',
      blockMessage: `${policy.windowDays}-day return window expired on ${expiresAt.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })}.`,
      daysLeft: 0,
      hoursLeft: 0,
      remainingMs: 0,
      expiresAt,
      countdownLabel: 'Window expired',
      canRefund: false,
      canReplace: false,
    };
  }

  const hoursLeft = Math.max(1, Math.ceil(remainingMs / (60 * 60 * 1000)));
  const daysLeft = Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
  const countdownLabel = formatReturnCountdown(remainingMs);

  const canRefund = policy.allowsRefund;
  const canReplace = policy.allowsReplacement && liveStock > 0;
  const replacementBlockedReason =
    policy.allowsReplacement && liveStock <= 0
      ? 'Currently out of stock for replacement'
      : !policy.allowsReplacement
      ? 'Item policy allows Refund only'
      : undefined;

  // If policy is Replacement Only and stock is 0, customer still sees clear reason
  if (!canRefund && !canReplace) {
    return {
      ...baseResult,
      eligible: false,
      blockReason: 'NON_RETURNABLE',
      blockMessage: 'Replacement is currently unavailable because this item is out of stock.',
      daysLeft,
      hoursLeft,
      remainingMs,
      expiresAt,
      countdownLabel,
      canRefund: false,
      canReplace: false,
      replacementBlockedReason,
    };
  }

  return {
    ...baseResult,
    eligible: true,
    blockReason: 'NONE',
    blockMessage: '',
    daysLeft,
    hoursLeft,
    remainingMs,
    expiresAt,
    countdownLabel,
    canRefund,
    canReplace,
    replacementBlockedReason,
  };
}

/**
 * Evaluates return/replacement eligibility across all items in an Order.
 */
export function evaluateOrderReturnEligibility(
  order: Order,
  products: Product[],
  categories: Category[],
  existingRequests: ReturnRequest[] = [],
  nowMs: number = Date.now()
): OrderReturnEligibilitySummary {
  const orderRequests = existingRequests.filter((r) => r.orderId === order.id);
  const items = (order.items || []).map((item) =>
    evaluateItemReturnEligibility(order, item, products, categories, orderRequests, nowMs)
  );
  const eligibleItems = items.filter((i) => i.eligible);
  const hasAnyEligibleItem = eligibleItems.length > 0;

  const minRemainingMs = hasAnyEligibleItem
    ? Math.min(...eligibleItems.map((i) => i.remainingMs))
    : 0;
  const maxDaysLeft = hasAnyEligibleItem
    ? Math.max(...eligibleItems.map((i) => i.daysLeft))
    : 0;

  let summaryMessage = '';
  if (hasAnyEligibleItem) {
    summaryMessage = `Return window open · ${formatReturnCountdown(minRemainingMs)}`;
  } else if (order.status === 'Cancelled') {
    summaryMessage = 'Order cancelled';
  } else if (order.status !== 'Delivered' && order.status !== 'Return Requested') {
    summaryMessage = 'Available after delivery';
  } else if (!order.deliveredAt) {
    summaryMessage = 'Delivery timestamp pending';
  } else if (items.every((i) => i.blockReason === 'DUPLICATE_REQUEST')) {
    summaryMessage = 'Return / replacement already requested';
  } else if (items.every((i) => i.blockReason === 'NON_RETURNABLE')) {
    summaryMessage = 'Non-returnable items';
  } else if (items.some((i) => i.blockReason === 'WINDOW_EXPIRED')) {
    summaryMessage = 'Return window expired';
  } else {
    summaryMessage = 'Not eligible for return';
  }

  return {
    orderEligible: hasAnyEligibleItem,
    hasAnyEligibleItem,
    eligibleItemCount: eligibleItems.length,
    totalItemCount: items.length,
    minRemainingMs,
    maxDaysLeft,
    countdownLabel: hasAnyEligibleItem ? formatReturnCountdown(minRemainingMs) : '',
    summaryMessage,
    items,
    activeRequests: orderRequests,
  };
}
