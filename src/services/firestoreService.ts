import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, getFirestoreErrorMessage } from '../firebase';
import {
  DEFAULT_CATEGORIES,
  assignOrderRiderLocal,
  authenticateDeliveryBoyLocal,
  cacheCategoriesLocal,
  cacheDeliveryBoysLocal,
  cacheOrdersLocal,
  cacheProductsLocal,
  cacheSellersLocal,
  cacheUsersLocal,
  deductProductStockLocal,
  deleteDeliveryBoyLocal,
  getCartLocal,
  getDeliverySettingsLocal,
  getPaymentAuditLogsLocal,
  getPayoutRequestsLocal,
  getProductQuestionsLocal,
  getPromoCodesLocal,
  getReviewsLocal,
  getSavedAddressesLocal,
  getSavedForLaterLocal,
  getSellerByEmailOrUidLocal,
  getStoreSettingsLocal,
  getStoredDeliveryBoysLocal,
  getStoredOrdersLocal,
  getStoredSellersLocal,
  getStoredUsersLocal,
  getStoreBannerLocal,
  getSupportTicketsLocal,
  getWishlistIdsLocal,
  isUserBlockedLocal,
  markOrderOutForDeliveryLocal,
  markSellerPayoutPaidLocal,
  recordRiderCodCollectionLocal,
  rejectSellerPayoutLocal,
  requestOrderReturnLocal,
  requestSellerPayoutLocal,
  resolveAssetImage,
  restoreProductStockLocal,
  reviewRiderKycLocal,
  saveAddressesLocal,
  saveCart,
  saveDeliveryBoyLocal,
  saveDeliverySettingsLocal,
  savePaymentAuditLogsLocal,
  savePayoutRequestsLocal,
  saveProductQuestionsLocal,
  savePromoCodesLocal,
  saveReviewsLocal,
  saveSavedForLaterLocal,
  saveSellerProfileLocal,
  saveStoreBannerLocal,
  saveStoreSettingsLocal,
  saveSupportTicketsLocal,
  saveWishlistIdsLocal,
  setStoredCurrentRider,
  settleRiderCodCashLocal,
  shipOrderViaCourierLocal,
  submitRiderKycApplicationLocal,
  toggleDeliveryBoyStatusLocal,
  toggleUserBlockByIdentityLocal,
  updateOrderRiderLocationLocal,
  updateOrderStatusLocal,
  updateOrderTrackingLocal,
  updateRiderDutyStatusLocal,
  updateSellerCommissionLocal,
  updateSellerStatusLocal,
  verifyAndDeliverOrderLocal,
} from '../store/localStore';
import {
  AdminAuditAction,
  AdminAuditCategory,
  AdminAuditLog,
  AdminPermissionRole,
  AdminRecord,
  AdminRole,
  AppNotification,
  AppNotificationType,
  BrandItem,
  CartEntry,
  Category,
  CouponAuditEventType,
  CouponAuditLog,
  DEFAULT_DELIVERY_SETTINGS,
  DEFAULT_RIDER_PER_ORDER_PAYOUT,
  DEFAULT_SECURITY_SETTINGS,
  DEFAULT_SELLER_COMMISSION_PERCENT,
  DEFAULT_STORE_SETTINGS,
  DEFAULT_WAREHOUSES,
  DEFAULT_WAREHOUSE_HUB_ID,
  DeliveryActivityEntry,
  DeliveryActivityEventType,
  DeliveryAttemptLog,
  DeliveryBoy,
  DeliveryFailureStatus,
  DeliveryProviderKey,
  DeliverySettings,
  FailedDeliveryReason,
  FraudReviewStatus,
  LOW_STOCK_THRESHOLD,
  NotificationDeepLink,
  NotificationRecipientRole,
  Order,
  OrderActivityEntry,
  OrderAddressSnapshot,
  OrderItem,
  OrderStatus,
  OrderSuborder,
  SellerDeliveryBreakdownItem,
  STRUCTURED_DELIVERY_FAILURE_STATUSES,
  PaymentAuditLog,
  PaymentLedgerRecord,
  PaymentLedgerStatus,
  PaymentRefundStatus,
  PaymentStatus,
  PayoutRequest,
  PriceDropAlert,
  Product,
  ProductApprovalStatus,
  ProductModerationEntry,
  generateSellerApplicationId,
  getOrderStatusLabel,
  ProductQuestion,
  ProductReview,
  ProductVariantGroup,
  UserAccountStatus,
  UserStatusHistoryEntry,
  PromoBannerItem,
  PromoCode,
  sanitizePromoUsageKey,
  RiderCashSettlement,
  RiderKycStatus,
  SavedAddress,
  SecuritySettings,
  SellerPayoutRecord,
  SellerProfile,
  SellerStatus,
  StoreBannerSettings,
  StoreSettings,
  SupportChatMessage,
  SupportChatThread,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketStatus,
  User,
  WalletTransaction,
  WalletTransactionType,
  WarehouseHub,
  REFERRAL_BONUS_COINS,
  calculateOrderSmartCoinsReward,
  extractPincodeFromAddress,
  generateDeliveryOtp,
  generateUserReferralCode,
  normalizeReferralCode,
  normalizeWarehouseStockMap,
  getReturnWindowInfo,
  isOnlinePaidOrder,
  isOrderCancellable,
  normalizeProductVariants,
  normalizePromoBanners,
  normalizeSellerStatus,
  sanitizeCategoryCommissions,
  sanitizeCommissionPercent,
  ReturnPolicyType,
} from '../types';
import {
  normalizeReturnPolicyType,
  normalizeReturnWindowDays,
} from './returnPolicyService';
import {
  isValidIndianMobile,
  isValidIndianPincodeFormat,
} from '../utils/indianKycValidation';

export const PRIMARY_STORE_OWNER_EMAIL = 'sabreensheikh545@gmail.com';

let categoriesSeedAttempted = false;

function stableNumericId(str: string): number {
  const numeric = Number(str);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.floor(numeric);
  }
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) % 900000000;
  }
  return Math.abs(hash) + 100000;
}

function mapCategoryDoc(id: string, data: Record<string, unknown>): Category {
  const numericId = typeof data.id === 'number' ? data.id : stableNumericId(id);
  const rawParent = data.parentCategoryId;
  const parsedParent =
    typeof rawParent === 'number' && Number.isFinite(rawParent) && rawParent > 0 && rawParent !== numericId
      ? rawParent
      : null;
  return {
    id: numericId,
    docId: id,
    name: String(data.name || ''),
    image: resolveAssetImage(typeof data.image === 'string' ? data.image : ''),
    parentCategoryId: parsedParent,
    isActive: data.isActive === false ? false : true,
    returnPolicyType: normalizeReturnPolicyType(data.returnPolicyType),
    returnWindowDays: normalizeReturnWindowDays(data.returnWindowDays),
  };
}

function mapProductDoc(id: string, data: Record<string, unknown>): Product {
  const price = Number(data.price || 0);
  const mrpRaw = data.mrp !== undefined && data.mrp !== null ? Number(data.mrp) : undefined;
  const primaryImage = resolveAssetImage(typeof data.image === 'string' ? data.image : '');
  const rawImages = Array.isArray(data.images)
    ? data.images
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => resolveAssetImage(item))
    : [];
  const mergedImages = Array.from(new Set([primaryImage, ...rawImages].filter(Boolean))).slice(0, 4);

  const rawVariants = normalizeProductVariants(data.variants);
  const resolvedVariants = rawVariants.length > 0 ? rawVariants : undefined;
  const rawHighlights = Array.isArray(data.highlights)
    ? data.highlights.filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
    : undefined;

  const stockVal = Math.max(0, Math.floor(Number(data.stock ?? 0)));
  const primaryWhId =
    typeof data.primaryWarehouseId === 'string' && data.primaryWarehouseId.trim()
      ? data.primaryWarehouseId.trim()
      : DEFAULT_WAREHOUSE_HUB_ID;
  const warehouseStock = normalizeWarehouseStockMap(data.warehouseStock, stockVal, primaryWhId);

  const rawApproval = typeof data.approvalStatus === 'string' ? data.approvalStatus.toLowerCase() : '';
  const approvalStatus: ProductApprovalStatus =
    rawApproval === 'pending' || rawApproval === 'rejected' || rawApproval === 'approved'
      ? rawApproval
      : 'approved';
  const moderationHistory: ProductModerationEntry[] | undefined = Array.isArray(data.moderationHistory)
    ? data.moderationHistory
        .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
        .map((entry) => {
          const st = String(entry.status || 'approved').toLowerCase();
          return {
            status: (st === 'pending' || st === 'rejected' ? st : 'approved') as ProductApprovalStatus,
            reason: typeof entry.reason === 'string' && entry.reason.trim() ? entry.reason.trim() : undefined,
            actor: String(entry.actor || 'Master Admin'),
            timestamp: String(entry.timestamp || new Date().toISOString()),
          };
        })
    : undefined;

  const rawCategoryStr =
    typeof data.category === 'string' && data.category.trim()
      ? data.category.trim()
      : typeof data.categoryName === 'string' && data.categoryName.trim()
      ? data.categoryName.trim()
      : undefined;

  return {
    id: typeof data.id === 'number' ? data.id : stableNumericId(id),
    docId: id,
    cat_id: Number(data.cat_id || 1),
    ...(rawCategoryStr ? { category: rawCategoryStr } : {}),
    name: String(data.name || ''),
    description: String(data.description || ''),
    price,
    mrp: mrpRaw && mrpRaw > price ? mrpRaw : undefined,
    rating: data.rating !== undefined && Number(data.reviews || 0) > 0 ? Number(data.rating) : 0,
    reviews: data.reviews !== undefined ? Math.max(0, Number(data.reviews)) : 0,
    stock: stockVal,
    image: primaryImage,
    images: mergedImages.length > 0 ? mergedImages : [primaryImage],
    variants: resolvedVariants,
    highlights: rawHighlights && rawHighlights.length > 0 ? rawHighlights : undefined,
    created_at: String(data.created_at || data.createdAt || new Date().toISOString()),
    sellerId: typeof data.sellerId === 'string' ? data.sellerId : undefined,
    sellerEmail: typeof data.sellerEmail === 'string' ? data.sellerEmail.trim().toLowerCase() : undefined,
    sellerName: typeof data.sellerName === 'string' ? data.sellerName : undefined,
    brand: typeof data.brand === 'string' && data.brand.trim() ? data.brand.trim() : undefined,
    sku: typeof data.sku === 'string' && data.sku.trim() ? data.sku.trim() : undefined,
    subcategory:
      typeof data.subcategory === 'string' && data.subcategory.trim()
        ? data.subcategory.trim()
        : undefined,
    orderCount:
      typeof data.orderCount === 'number' && Number.isFinite(data.orderCount)
        ? Math.max(0, Math.floor(data.orderCount))
        : undefined,
    serviceablePincodes: Array.isArray(data.serviceablePincodes)
      ? data.serviceablePincodes
          .map((p) => String(p || '').replace(/\D/g, '').slice(0, 6))
          .filter((p) => /^[1-9][0-9]{5}$/.test(p))
      : undefined,
    warranty:
      typeof data.warranty === 'string' && data.warranty.trim()
        ? data.warranty.trim()
        : undefined,
    returnPolicy:
      typeof data.returnPolicy === 'string' && data.returnPolicy.trim()
        ? data.returnPolicy.trim()
        : undefined,
    returnPolicyType: normalizeReturnPolicyType(data.returnPolicyType),
    returnWindowDays: normalizeReturnWindowDays(data.returnWindowDays),
    isFeatured: data.isFeatured === true,
    isVisible: data.isVisible === false ? false : true,
    warehouseStock,
    primaryWarehouseId: primaryWhId,
    approvalStatus,
    moderationReason:
      typeof data.moderationReason === 'string' && data.moderationReason.trim()
        ? data.moderationReason.trim()
        : undefined,
    moderatedAt: typeof data.moderatedAt === 'string' ? data.moderatedAt : undefined,
    moderatedBy: typeof data.moderatedBy === 'string' ? data.moderatedBy : undefined,
    moderationHistory: moderationHistory && moderationHistory.length > 0 ? moderationHistory : undefined,
  };
}

function toIsoTimestampString(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed) return trimmed;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (value && typeof value === 'object') {
    const ts = value as { toDate?: () => Date; seconds?: number; nanoseconds?: number };
    if (typeof ts.toDate === 'function') {
      try {
        const d = ts.toDate();
        if (d && !Number.isNaN(d.getTime())) return d.toISOString();
      } catch {
        // ignore invalid Timestamp
      }
    }
    if (typeof ts.seconds === 'number' && Number.isFinite(ts.seconds)) {
      const ms = ts.seconds * 1000 + Math.floor(Number(ts.nanoseconds || 0) / 1e6);
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
  }
  return new Date().toISOString();
}

export function getOrderCreatedTimeMs(order: Pick<Order, 'createdAt' | 'created_at'>): number {
  const raw = order.createdAt || order.created_at;
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizePhoneTail(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export interface CustomerOrderMatcher {
  uid?: string | null;
  numericId?: number | null;
  email?: string | null;
  phoneNumber?: string | null;
  phone?: string | null;
}

export function doesOrderMatchUser(order: Order, user: CustomerOrderMatcher): boolean {
  const uid = String(user.uid || '').trim();
  const numericId = typeof user.numericId === 'number' && Number.isFinite(user.numericId) ? user.numericId : null;
  const userEmail = String(user.email || '').trim().toLowerCase();
  const userPhones = Array.from(
    new Set(
      [user.phoneNumber, user.phone]
        .map((p) => String(p || '').trim())
        .filter(Boolean)
    )
  );
  const userPhoneTails = Array.from(
    new Set(userPhones.map((p) => normalizePhoneTail(p)).filter((d) => d.length >= 10))
  );

  const orderUserId = String(order.userId || '').trim();
  const orderRawUserId =
    order.raw_user_id !== undefined && order.raw_user_id !== null
      ? String(order.raw_user_id).trim()
      : String(order.user_id ?? '').trim();

  if (uid) {
    if (orderUserId === uid || orderRawUserId === uid) {
      return true;
    }
  }

  if (numericId !== null) {
    if (
      order.user_id === numericId ||
      orderUserId === String(numericId) ||
      orderRawUserId === String(numericId)
    ) {
      return true;
    }
  }

  if (userEmail) {
    const orderCustomerEmail = String(order.customerEmail || '').trim().toLowerCase();
    const orderEmail = String(order.email || '').trim().toLowerCase();
    if (
      (orderCustomerEmail && orderCustomerEmail === userEmail) ||
      (orderEmail && orderEmail === userEmail)
    ) {
      return true;
    }
  }

  const orderPhone = String(order.phone || '').trim();
  if (orderPhone && userPhones.length > 0) {
    if (userPhones.includes(orderPhone)) {
      return true;
    }
    const orderPhoneTail = normalizePhoneTail(orderPhone);
    if (orderPhoneTail.length >= 10 && userPhoneTails.includes(orderPhoneTail)) {
      return true;
    }
  }

  return false;
}

function mapOrderDoc(id: string, data: Record<string, unknown>): Order {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const orderNumericId = typeof data.id === 'number' ? data.id : stableNumericId(id);
  const items: OrderItem[] = rawItems.map((raw, idx) => {
    const it = (raw || {}) as Record<string, unknown>;
    return {
      id: typeof it.id === 'number' ? it.id : idx + 1,
      order_id: typeof it.order_id === 'number' ? it.order_id : orderNumericId,
      product_id: Number(it.product_id || it.productId || 0),
      product_doc_id: typeof it.product_doc_id === 'string' ? it.product_doc_id : undefined,
      product_name: String(it.product_name || it.name || 'Product'),
      product_image: resolveAssetImage(typeof it.product_image === 'string' ? it.product_image : ''),
      selectedVariant:
        typeof it.selectedVariant === 'string' && it.selectedVariant.trim()
          ? it.selectedVariant.trim()
          : undefined,
      quantity: Number(it.quantity || 1),
      price: Number(it.price || 0),
      sellerId: typeof it.sellerId === 'string' ? it.sellerId : undefined,
      sellerEmail: typeof it.sellerEmail === 'string' ? it.sellerEmail.trim().toLowerCase() : undefined,
      sellerName: typeof it.sellerName === 'string' ? it.sellerName : undefined,
    };
  });

  const totalAmount = Number(data.total_amount ?? data.total ?? 0);
  const rawStatus = String(data.status || 'Confirmed').trim();
  const validStatuses: OrderStatus[] = [
    'Pending',
    'Placed',
    'Confirmed',
    'Processing',
    'Packed',
    'Shipped',
    'Dispatched',
    'Out for Delivery',
    'Delivered',
    'Return Requested',
    'Return Approved',
    'Refunded',
    'Cancelled',
  ];
  const lowerRawStatus = rawStatus.toLowerCase();
  const matchedStatus =
    lowerRawStatus === 'canceled'
      ? 'Cancelled'
      : validStatuses.find((s) => s.toLowerCase() === lowerRawStatus);
  const validStatus: OrderStatus = matchedStatus || 'Confirmed';

  const sellerIds = Array.isArray(data.sellerIds)
    ? data.sellerIds.filter((v): v is string => typeof v === 'string')
    : undefined;
  const sellerEmails = Array.isArray(data.sellerEmails)
    ? data.sellerEmails.filter((v): v is string => typeof v === 'string').map((e) => e.trim().toLowerCase())
    : undefined;

  const rawUserIdField =
    typeof data.user_id === 'string' || typeof data.user_id === 'number' ? data.user_id : undefined;
  const stringUserId =
    typeof data.userId === 'string' && data.userId.trim()
      ? data.userId.trim()
      : typeof data.user_id === 'string' && data.user_id.trim()
      ? data.user_id.trim()
      : undefined;
  const rawCustomerEmail =
    typeof data.customerEmail === 'string' && data.customerEmail.trim()
      ? data.customerEmail.trim().toLowerCase()
      : undefined;
  const rawEmail =
    typeof data.email === 'string' && data.email.trim()
      ? data.email.trim().toLowerCase()
      : rawCustomerEmail;
  const resolvedCreatedIso = toIsoTimestampString(data.createdAt ?? data.created_at);

  return {
    id: orderNumericId,
    docId: id,
    orderNumber: typeof data.orderNumber === 'string' && data.orderNumber.trim() ? data.orderNumber.trim() : `SB-${orderNumericId}`,
    user_id: typeof data.user_id === 'number' ? data.user_id : stableNumericId(String(stringUserId || '1')),
    raw_user_id: rawUserIdField,
    userId: stringUserId,
    name: String(data.name || data.customerName || 'Customer'),
    phone: String(data.phone || data.customerPhone || data.phoneNumber || ''),
    email: rawEmail,
    customerEmail: rawCustomerEmail || rawEmail,
    address: String(data.address || ''),
    addressSnapshot:
      data.addressSnapshot && typeof data.addressSnapshot === 'object'
        ? (data.addressSnapshot as OrderAddressSnapshot)
        : undefined,
    total_amount: totalAmount,
    total: totalAmount,
    subtotal: data.subtotal !== undefined ? Number(data.subtotal) : undefined,
    mrpTotal: data.mrpTotal !== undefined ? Number(data.mrpTotal) : undefined,
    productDiscount: data.productDiscount !== undefined ? Number(data.productDiscount) : undefined,
    taxAmount: data.taxAmount !== undefined ? Number(data.taxAmount) : undefined,
    taxRatePercent: data.taxRatePercent !== undefined ? Number(data.taxRatePercent) : undefined,
    taxInclusive: typeof data.taxInclusive === 'boolean' ? data.taxInclusive : undefined,
    deliveryFee: data.deliveryFee !== undefined ? Number(data.deliveryFee) : undefined,
    deliveryMethodId: typeof data.deliveryMethodId === 'string' ? data.deliveryMethodId : undefined,
    deliveryMethodLabel:
      typeof data.deliveryMethodLabel === 'string'
        ? data.deliveryMethodLabel
        : typeof data.deliveryMethodName === 'string'
        ? data.deliveryMethodName
        : undefined,
    estimatedDeliveryWindow:
      typeof data.estimatedDeliveryWindow === 'string'
        ? data.estimatedDeliveryWindow
        : typeof data.deliveryEstimatedWindow === 'string'
        ? data.deliveryEstimatedWindow
        : undefined,
    sellerDeliveryBreakdown: Array.isArray(data.sellerDeliveryBreakdown)
      ? (data.sellerDeliveryBreakdown as SellerDeliveryBreakdownItem[])
      : undefined,
    suborderIds: Array.isArray(data.suborderIds)
      ? data.suborderIds.filter((v): v is string => typeof v === 'string')
      : undefined,
    platformFee: data.platformFee !== undefined ? Number(data.platformFee) : undefined,
    couponCode: typeof data.couponCode === 'string' ? data.couponCode : undefined,
    couponDiscount: data.couponDiscount !== undefined ? Number(data.couponDiscount) : undefined,
    smartCoinsUsed: data.smartCoinsUsed !== undefined ? Number(data.smartCoinsUsed) : undefined,
    smartCoinsDiscount:
      data.smartCoinsDiscount !== undefined ? Number(data.smartCoinsDiscount) : undefined,
    smartCoinsEarned:
      data.smartCoinsEarned !== undefined ? Number(data.smartCoinsEarned) : undefined,
    coinsAwarded: data.coinsAwarded === true,
    stockDeducted: data.stockDeducted === true,
    stockRestored: data.stockRestored === true,
    paymentMethod: String(data.paymentMethod || 'Cash on Delivery'),
    paymentStatus:
      data.paymentStatus === 'PAID' ||
      data.paymentStatus === 'PENDING' ||
      data.paymentStatus === 'PENDING_PAYMENT' ||
      data.paymentStatus === 'COD' ||
      data.paymentStatus === 'FAILED' ||
      data.paymentStatus === 'REFUNDED'
        ? (data.paymentStatus as PaymentStatus)
        : undefined,
    paymentVerified: data.paymentVerified === true,
    razorpayPaymentId:
      typeof data.razorpayPaymentId === 'string' && data.razorpayPaymentId.trim()
        ? data.razorpayPaymentId.trim()
        : typeof data.razorpay_payment_id === 'string' && data.razorpay_payment_id.trim()
        ? data.razorpay_payment_id.trim()
        : undefined,
    razorpayOrderId:
      typeof data.razorpayOrderId === 'string' && data.razorpayOrderId.trim()
        ? data.razorpayOrderId.trim()
        : typeof data.razorpay_order_id === 'string' && data.razorpay_order_id.trim()
        ? data.razorpay_order_id.trim()
        : undefined,
    razorpaySignature:
      typeof data.razorpaySignature === 'string' && data.razorpaySignature.trim()
        ? data.razorpaySignature.trim()
        : undefined,
    razorpay_payment_id:
      typeof data.razorpay_payment_id === 'string' && data.razorpay_payment_id.trim()
        ? data.razorpay_payment_id.trim()
        : typeof data.razorpayPaymentId === 'string' && data.razorpayPaymentId.trim()
        ? data.razorpayPaymentId.trim()
        : undefined,
    razorpay_order_id:
      typeof data.razorpay_order_id === 'string' && data.razorpay_order_id.trim()
        ? data.razorpay_order_id.trim()
        : typeof data.razorpayOrderId === 'string' && data.razorpayOrderId.trim()
        ? data.razorpayOrderId.trim()
        : undefined,
    idempotencyKey:
      typeof data.idempotencyKey === 'string' && data.idempotencyKey.trim()
        ? data.idempotencyKey.trim()
        : undefined,
    paymentVerifiedAt:
      typeof data.paymentVerifiedAt === 'string' ? data.paymentVerifiedAt : undefined,
    paymentErrorDescription:
      typeof data.paymentErrorDescription === 'string' && data.paymentErrorDescription.trim()
        ? data.paymentErrorDescription.trim()
        : undefined,
    paymentRetryCount:
      typeof data.paymentRetryCount === 'number' && Number.isFinite(data.paymentRetryCount)
        ? Math.max(0, Math.floor(data.paymentRetryCount))
        : undefined,
    refundStatus:
      data.refundStatus === 'none' ||
      data.refundStatus === 'requested' ||
      data.refundStatus === 'processing' ||
      data.refundStatus === 'refunded' ||
      data.refundStatus === 'rejected'
        ? (data.refundStatus as PaymentRefundStatus)
        : undefined,
    refundRequestedAt:
      typeof data.refundRequestedAt === 'string' ? data.refundRequestedAt : undefined,
    refundReason:
      typeof data.refundReason === 'string' && data.refundReason.trim()
        ? data.refundReason.trim()
        : undefined,
    status: validStatus,
    courierName: typeof data.courierName === 'string' && data.courierName.trim() ? data.courierName.trim() : undefined,
    trackingId: typeof data.trackingId === 'string' && data.trackingId.trim() ? data.trackingId.trim() : undefined,
    trackingUrl: typeof data.trackingUrl === 'string' && data.trackingUrl.trim() ? data.trackingUrl.trim() : undefined,
    trackingNote: typeof data.trackingNote === 'string' && data.trackingNote.trim() ? data.trackingNote.trim() : undefined,
    returnReason: typeof data.returnReason === 'string' && data.returnReason.trim() ? data.returnReason.trim() : undefined,
    returnResolution: data.returnResolution === 'Replace' ? 'Replace' : data.returnResolution === 'Return' ? 'Return' : undefined,
    returnRequestedAt: typeof data.returnRequestedAt === 'string' ? data.returnRequestedAt : undefined,
    returnProofPhoto: typeof data.returnProofPhoto === 'string' && data.returnProofPhoto.trim() ? data.returnProofPhoto : undefined,
    returnRequestId: typeof data.returnRequestId === 'string' && data.returnRequestId.trim() ? data.returnRequestId : undefined,
    returnApprovedAt: typeof data.returnApprovedAt === 'string' ? data.returnApprovedAt : undefined,
    refundedAt: typeof data.refundedAt === 'string' ? data.refundedAt : undefined,
    cancelReason: typeof data.cancelReason === 'string' && data.cancelReason.trim() ? data.cancelReason.trim() : undefined,
    cancelledAt: typeof data.cancelledAt === 'string' ? data.cancelledAt : undefined,
    confirmedAt: typeof data.confirmedAt === 'string' ? data.confirmedAt : undefined,
    processingAt: typeof data.processingAt === 'string' ? data.processingAt : undefined,
    packedAt: typeof data.packedAt === 'string' ? data.packedAt : undefined,
    shippedAt: typeof data.shippedAt === 'string' ? data.shippedAt : undefined,
    created_at: resolvedCreatedIso,
    createdAt: resolvedCreatedIso,
    items,
    sellerIds,
    sellerEmails,
    pincode: extractPincodeFromAddress(
      String(data.address || ''),
      typeof data.pincode === 'string' ? data.pincode : undefined
    ),
    dispatchMode:
      data.dispatchMode === 'courier'
        ? 'courier'
        : data.dispatchMode === 'rider'
        ? 'rider'
        : typeof data.deliveryBoyId === 'string' && data.deliveryBoyId.trim()
        ? 'rider'
        : typeof data.trackingId === 'string' && data.trackingId.trim()
        ? 'courier'
        : undefined,
    deliveryBoyId: typeof data.deliveryBoyId === 'string' && data.deliveryBoyId.trim() ? data.deliveryBoyId.trim() : undefined,
    deliveryBoyName: typeof data.deliveryBoyName === 'string' && data.deliveryBoyName.trim() ? data.deliveryBoyName.trim() : undefined,
    deliveryBoyPhone: typeof data.deliveryBoyPhone === 'string' && data.deliveryBoyPhone.trim() ? data.deliveryBoyPhone.trim() : undefined,
    deliveryBoyEmail: typeof data.deliveryBoyEmail === 'string' && data.deliveryBoyEmail.trim() ? data.deliveryBoyEmail.trim().toLowerCase() : undefined,
    deliveryBoyVehicle: typeof data.deliveryBoyVehicle === 'string' && data.deliveryBoyVehicle.trim() ? data.deliveryBoyVehicle.trim() : undefined,
    deliveryAssignedAt: typeof data.deliveryAssignedAt === 'string' ? data.deliveryAssignedAt : undefined,
    deliveryOutForDeliveryAt: typeof data.deliveryOutForDeliveryAt === 'string' ? data.deliveryOutForDeliveryAt : undefined,
    deliveredAt: typeof data.deliveredAt === 'string' ? data.deliveredAt : undefined,
    deliveryOtp: typeof data.deliveryOtp === 'string' && data.deliveryOtp.trim() ? data.deliveryOtp.trim() : undefined,
    deliveryOtpVerified: Boolean(data.deliveryOtpVerified),
    codCashCollected: Boolean(data.codCashCollected),
    riderPayoutAmount:
      typeof data.riderPayoutAmount === 'number' && Number.isFinite(data.riderPayoutAmount)
        ? data.riderPayoutAmount
        : undefined,
    failedOtpAttempts:
      typeof data.failedOtpAttempts === 'number' && Number.isFinite(data.failedOtpAttempts)
        ? Math.max(0, Math.floor(data.failedOtpAttempts))
        : 0,
    fraudReviewStatus:
      data.fraudReviewStatus === 'cleared' ||
      data.fraudReviewStatus === 'under_review' ||
      data.fraudReviewStatus === 'blocked'
        ? (data.fraudReviewStatus as FraudReviewStatus)
        : undefined,
    fraudReviewNote:
      typeof data.fraudReviewNote === 'string' && data.fraudReviewNote.trim()
        ? data.fraudReviewNote.trim()
        : undefined,
    fraudReviewedAt: typeof data.fraudReviewedAt === 'string' ? data.fraudReviewedAt : undefined,
    riderLiveLat: typeof data.riderLiveLat === 'number' && Number.isFinite(data.riderLiveLat) ? data.riderLiveLat : undefined,
    riderLiveLng: typeof data.riderLiveLng === 'number' && Number.isFinite(data.riderLiveLng) ? data.riderLiveLng : undefined,
    riderLocationUpdatedAt: typeof data.riderLocationUpdatedAt === 'string' ? data.riderLocationUpdatedAt : undefined,
    fulfilledWarehouseId:
      typeof data.fulfilledWarehouseId === 'string' && data.fulfilledWarehouseId.trim()
        ? data.fulfilledWarehouseId.trim()
        : undefined,
    fulfilledWarehouseName:
      typeof data.fulfilledWarehouseName === 'string' && data.fulfilledWarehouseName.trim()
        ? data.fulfilledWarehouseName.trim()
        : undefined,
    pickupScannedAt: typeof data.pickupScannedAt === 'string' ? data.pickupScannedAt : undefined,
    pickupScannedCode:
      typeof data.pickupScannedCode === 'string' && data.pickupScannedCode.trim()
        ? data.pickupScannedCode.trim()
        : undefined,
    doorstepScannedAt: typeof data.doorstepScannedAt === 'string' ? data.doorstepScannedAt : undefined,
    codCollectionMode:
      data.codCollectionMode === 'Cash' || data.codCollectionMode === 'UPI'
        ? data.codCollectionMode
        : undefined,
    deliveryAttempts: Array.isArray(data.deliveryAttempts)
      ? (data.deliveryAttempts as Record<string, unknown>[])
          .filter((a) => a && typeof a === 'object' && typeof a.reason === 'string')
          .map((a, idx) => ({
            attemptNumber:
              typeof a.attemptNumber === 'number' && Number.isFinite(a.attemptNumber)
                ? a.attemptNumber
                : idx + 1,
            reason: String(a.reason) as FailedDeliveryReason,
            note: typeof a.note === 'string' && a.note.trim() ? a.note.trim() : undefined,
            riderId: typeof a.riderId === 'string' ? a.riderId : undefined,
            riderName: typeof a.riderName === 'string' ? a.riderName : undefined,
            providerName: typeof a.providerName === 'string' ? a.providerName : undefined,
            bookingId: typeof a.bookingId === 'string' ? a.bookingId : undefined,
            loggedByRole:
              a.loggedByRole === 'admin' || a.loggedByRole === 'rider'
                ? a.loggedByRole
                : undefined,
            reattemptAction:
              typeof a.reattemptAction === 'string' ? a.reattemptAction : undefined,
            attemptedAt:
              typeof a.attemptedAt === 'string'
                ? a.attemptedAt
                : typeof a.timestamp === 'string'
                ? a.timestamp
                : new Date().toISOString(),
            lat: typeof a.lat === 'number' && Number.isFinite(a.lat) ? a.lat : undefined,
            lng: typeof a.lng === 'number' && Number.isFinite(a.lng) ? a.lng : undefined,
          }))
      : undefined,
    lastFailedAttemptReason:
      typeof data.lastFailedAttemptReason === 'string' && data.lastFailedAttemptReason.trim()
        ? data.lastFailedAttemptReason.trim()
        : undefined,
    lastFailedAttemptAt:
      typeof data.lastFailedAttemptAt === 'string' ? data.lastFailedAttemptAt : undefined,
    otpAlertSentAt: typeof data.otpAlertSentAt === 'string' ? data.otpAlertSentAt : undefined,
    providerName:
      typeof data.providerName === 'string' && data.providerName.trim()
        ? data.providerName.trim()
        : undefined,
    providerKey:
      data.providerKey === 'in_house' ||
      data.providerKey === 'shiprocket' ||
      data.providerKey === 'delhivery' ||
      data.providerKey === 'porter' ||
      data.providerKey === 'custom'
        ? (data.providerKey as DeliveryProviderKey)
        : undefined,
    bookingId:
      typeof data.bookingId === 'string' && data.bookingId.trim()
        ? data.bookingId.trim()
        : undefined,
    deliveryCharge:
      typeof data.deliveryCharge === 'number' && Number.isFinite(data.deliveryCharge)
        ? Math.max(0, Math.round(data.deliveryCharge))
        : undefined,
    deliveryBooked: Boolean(data.deliveryBooked),
    deliveryBookedAt:
      typeof data.deliveryBookedAt === 'string' && data.deliveryBookedAt.trim()
        ? data.deliveryBookedAt
        : undefined,
    deliveryBookingMode:
      data.deliveryBookingMode === 'in_house' || data.deliveryBookingMode === 'manual_external'
        ? data.deliveryBookingMode
        : undefined,
    deliveryFailureStatus:
      typeof data.deliveryFailureStatus === 'string' &&
      (STRUCTURED_DELIVERY_FAILURE_STATUSES as readonly string[]).includes(
        data.deliveryFailureStatus
      )
        ? (data.deliveryFailureStatus as DeliveryFailureStatus)
        : undefined,
    deliveryFailureNote:
      typeof data.deliveryFailureNote === 'string' && data.deliveryFailureNote.trim()
        ? data.deliveryFailureNote.trim()
        : undefined,
    deliveryAttemptState:
      data.deliveryAttemptState === 'failed' ||
      data.deliveryAttemptState === 'reattempt_scheduled' ||
      data.deliveryAttemptState === 'none'
        ? data.deliveryAttemptState
        : undefined,
    reattemptScheduledAt:
      typeof data.reattemptScheduledAt === 'string' && data.reattemptScheduledAt.trim()
        ? data.reattemptScheduledAt
        : undefined,
    reattemptNote:
      typeof data.reattemptNote === 'string' && data.reattemptNote.trim()
        ? data.reattemptNote.trim()
        : undefined,
    sellerAcceptedAt:
      typeof data.sellerAcceptedAt === 'string' ? data.sellerAcceptedAt : undefined,
    readyForPickupAt:
      typeof data.readyForPickupAt === 'string' ? data.readyForPickupAt : undefined,
    rejectedBySeller: Boolean(data.rejectedBySeller),
    rejectedBy:
      typeof data.rejectedBy === 'string' && data.rejectedBy.trim()
        ? data.rejectedBy.trim()
        : undefined,
    activityHistory: Array.isArray(data.activityHistory)
      ? (data.activityHistory as Record<string, unknown>[])
          .filter((entry) => entry && typeof entry === 'object' && typeof entry.status === 'string')
          .map((entry) => {
            const roleVal =
              entry.actorRole === 'seller' ||
              entry.actorRole === 'admin' ||
              entry.actorRole === 'customer' ||
              entry.actorRole === 'rider' ||
              entry.actorRole === 'system'
                ? entry.actorRole
                : 'system';
            return {
              status: String(entry.status) as OrderStatus,
              label:
                typeof entry.label === 'string' && entry.label.trim()
                  ? entry.label.trim()
                  : getOrderStatusLabel(String(entry.status) as OrderStatus),
              previousStatus:
                typeof entry.previousStatus === 'string'
                  ? (String(entry.previousStatus) as OrderStatus)
                  : undefined,
              timestamp:
                typeof entry.timestamp === 'string' && entry.timestamp.trim()
                  ? entry.timestamp
                  : new Date().toISOString(),
              actor:
                typeof entry.actor === 'string' && entry.actor.trim()
                  ? entry.actor.trim()
                  : 'Smart Basket',
              actorRole: roleVal,
              note:
                typeof entry.note === 'string' && entry.note.trim()
                  ? entry.note.trim()
                  : undefined,
            } as OrderActivityEntry;
          })
          .slice(-50)
      : undefined,
    deliveryActivityHistory: Array.isArray(data.deliveryActivityHistory)
      ? (data.deliveryActivityHistory as Record<string, unknown>[])
          .filter((entry) => entry && typeof entry === 'object' && typeof entry.label === 'string')
          .map((entry) => {
            const roleVal =
              entry.actorRole === 'admin' ||
              entry.actorRole === 'rider' ||
              entry.actorRole === 'seller' ||
              entry.actorRole === 'system'
                ? entry.actorRole
                : 'system';
            const eventVal: DeliveryActivityEventType =
              entry.event === 'assigned' ||
              entry.event === 'booked' ||
              entry.event === 'picked_up' ||
              entry.event === 'in_transit' ||
              entry.event === 'out_for_delivery' ||
              entry.event === 'delivered' ||
              entry.event === 'failed' ||
              entry.event === 'reattempt_scheduled' ||
              entry.event === 'status_updated'
                ? entry.event
                : 'status_updated';
            return {
              event: eventVal,
              label: String(entry.label).trim(),
              timestamp:
                typeof entry.timestamp === 'string' && entry.timestamp.trim()
                  ? entry.timestamp
                  : new Date().toISOString(),
              actor:
                typeof entry.actor === 'string' && entry.actor.trim()
                  ? entry.actor.trim()
                  : 'Smart Basket',
              actorRole: roleVal,
              providerName:
                typeof entry.providerName === 'string' && entry.providerName.trim()
                  ? entry.providerName.trim()
                  : undefined,
              bookingId:
                typeof entry.bookingId === 'string' && entry.bookingId.trim()
                  ? entry.bookingId.trim()
                  : undefined,
              trackingId:
                typeof entry.trackingId === 'string' && entry.trackingId.trim()
                  ? entry.trackingId.trim()
                  : undefined,
              note:
                typeof entry.note === 'string' && entry.note.trim()
                  ? entry.note.trim()
                  : undefined,
            } as DeliveryActivityEntry;
          })
          .slice(-50)
      : undefined,
  };
}

function buildAppendedDeliveryActivity(
  order: Order,
  entries: DeliveryActivityEntry | DeliveryActivityEntry[]
): DeliveryActivityEntry[] {
  const existing = Array.isArray(order.deliveryActivityHistory)
    ? order.deliveryActivityHistory
    : [];
  const nextList = Array.isArray(entries) ? entries : [entries];
  return [...existing, ...nextList].slice(-50);
}

export async function fetchOrderByDocIdFirestore(orderDocId: string): Promise<Order | null> {
  const cleanId = String(orderDocId || '').trim();
  if (!cleanId) return null;
  try {
    const snap = await getDoc(doc(db, 'orders', cleanId));
    if (!snap.exists()) return null;
    return mapOrderDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

function mapUserDoc(id: string, data: Record<string, unknown>): User {
  const roleVal =
    data.role === 'admin' ||
    data.role === 'seller' ||
    data.role === 'customer' ||
    data.role === 'delivery' ||
    data.role === 'rider'
      ? data.role
      : undefined;
  const mappedStatus: UserAccountStatus =
    data.status === 'suspended'
      ? 'suspended'
      : data.status === 'blocked'
      ? 'blocked'
      : 'active';
  const statusHistory: UserStatusHistoryEntry[] | undefined = Array.isArray(data.statusHistory)
    ? data.statusHistory
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
        .map((e) => ({
          status: (e.status === 'suspended' || e.status === 'blocked' ? e.status : 'active') as UserAccountStatus,
          reason: String(e.reason || ''),
          actor: String(e.actor || 'Admin'),
          timestamp: String(e.timestamp || new Date().toISOString()),
        }))
    : undefined;

  return {
    id: typeof data.id === 'number' ? data.id : stableNumericId(id),
    uid: typeof data.uid === 'string' ? data.uid : id,
    docId: id,
    name: String(data.name || 'Customer'),
    phone: String(data.phone || ''),
    email: String(data.email || ''),
    address: String(data.address || ''),
    status: mappedStatus,
    suspensionReason:
      typeof data.suspensionReason === 'string' && data.suspensionReason.trim()
        ? data.suspensionReason.trim()
        : undefined,
    suspendedAt: typeof data.suspendedAt === 'string' ? data.suspendedAt : undefined,
    suspendedBy: typeof data.suspendedBy === 'string' ? data.suspendedBy : undefined,
    reactivatedAt: typeof data.reactivatedAt === 'string' ? data.reactivatedAt : undefined,
    reactivationReason:
      typeof data.reactivationReason === 'string' && data.reactivationReason.trim()
        ? data.reactivationReason.trim()
        : undefined,
    statusHistory: statusHistory && statusHistory.length > 0 ? statusHistory : undefined,
    created_at: String(data.created_at || data.createdAt || new Date().toISOString()),
    role: roleVal,
    isSeller: Boolean(data.isSeller || roleVal === 'seller'),
    sellerStoreName: typeof data.sellerStoreName === 'string' ? data.sellerStoreName : undefined,
    twoFactorEnabled: Boolean(data.twoFactorEnabled),
    termsAcceptedAt: typeof data.termsAcceptedAt === 'string' ? data.termsAcceptedAt : undefined,
    deletionRequested: Boolean(data.deletionRequested),
    deletionRequestedAt: typeof data.deletionRequestedAt === 'string' ? data.deletionRequestedAt : undefined,
    deletionReason:
      typeof data.deletionReason === 'string' && data.deletionReason.trim()
        ? data.deletionReason.trim()
        : undefined,
    deletionStatus:
      data.deletionStatus === 'requested' || data.deletionStatus === 'processed'
        ? data.deletionStatus
        : data.deletionRequested
        ? 'requested'
        : 'none',
    preferredLanguage: data.preferredLanguage === 'hi' ? 'hi' : 'en',
    preferredTheme: data.preferredTheme === 'dark' ? 'dark' : 'light',
    smartCoinsBalance:
      typeof data.smartCoinsBalance === 'number' && Number.isFinite(data.smartCoinsBalance)
        ? Math.max(0, Math.floor(data.smartCoinsBalance))
        : 0,
    referralCode:
      typeof data.referralCode === 'string' && data.referralCode.trim()
        ? normalizeReferralCode(data.referralCode)
        : undefined,
    referredBy:
      typeof data.referredBy === 'string' && data.referredBy.trim()
        ? normalizeReferralCode(data.referredBy)
        : undefined,
    referredByUid:
      typeof data.referredByUid === 'string' && data.referredByUid.trim()
        ? data.referredByUid.trim()
        : undefined,
    referredByName:
      typeof data.referredByName === 'string' && data.referredByName.trim()
        ? data.referredByName.trim()
        : undefined,
    referralRewardCredited:
      typeof data.referralRewardCredited === 'boolean'
        ? data.referralRewardCredited
        : undefined,
    referralRewardOrderId:
      typeof data.referralRewardOrderId === 'number' && Number.isFinite(data.referralRewardOrderId)
        ? data.referralRewardOrderId
        : undefined,
    referralRewardedAt:
      typeof data.referralRewardedAt === 'string' ? data.referralRewardedAt : undefined,
    referralCount:
      typeof data.referralCount === 'number' && Number.isFinite(data.referralCount)
        ? Math.max(0, Math.floor(data.referralCount))
        : 0,
    referralCoinsEarned:
      typeof data.referralCoinsEarned === 'number' && Number.isFinite(data.referralCoinsEarned)
        ? Math.max(0, Math.floor(data.referralCoinsEarned))
        : 0,
    recentlyViewedIds: Array.isArray(data.recentlyViewedIds)
      ? data.recentlyViewedIds
          .map((v) => Number(v))
          .filter((v) => Number.isFinite(v) && v > 0)
          .slice(0, 12)
      : undefined,
    recentSearches: Array.isArray(data.recentSearches)
      ? data.recentSearches
          .filter((s): s is string => typeof s === 'string' && s.trim().length >= 2)
          .map((s) => s.trim().slice(0, 80))
          .slice(0, 10)
      : undefined,
  };
}

function mapSellerDoc(id: string, data: Record<string, unknown>): SellerProfile {
  const status = normalizeSellerStatus(typeof data.status === 'string' ? data.status : 'pending');
  const rawHistory = Array.isArray(data.payoutHistory) ? data.payoutHistory : [];
  const payoutHistory: SellerPayoutRecord[] = rawHistory
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: typeof item.id === 'string' ? item.id : `po_${idx}`,
      amount: Number(item.amount || 0),
      payoutAccount: String(item.payoutAccount || ''),
      status:
        item.status === 'paid'
          ? 'paid'
          : item.status === 'rejected'
          ? 'rejected'
          : 'requested',
      requestedAt: String(item.requestedAt || new Date().toISOString()),
      paidAt: typeof item.paidAt === 'string' ? item.paidAt : undefined,
      rejectedAt: typeof item.rejectedAt === 'string' ? item.rejectedAt : undefined,
      rejectionReason:
        typeof item.rejectionReason === 'string' && item.rejectionReason.trim()
          ? item.rejectionReason.trim()
          : undefined,
      utrNumber: typeof item.utrNumber === 'string' && item.utrNumber.trim() ? item.utrNumber.trim() : undefined,
      note: typeof item.note === 'string' ? item.note : undefined,
    }));

  const rawPayoutStatus = String(data.payoutStatus || 'none');
  const payoutStatus: SellerProfile['payoutStatus'] =
    rawPayoutStatus === 'requested' || rawPayoutStatus === 'paid' ? rawPayoutStatus : 'none';

  const commissionPercent =
    typeof data.commissionPercent === 'number' &&
    Number.isFinite(data.commissionPercent) &&
    data.commissionPercent >= 0 &&
    data.commissionPercent <= 50
      ? Math.round(data.commissionPercent * 100) / 100
      : null;

  return {
    id: typeof data.id === 'string' ? data.id : id,
    uid: typeof data.uid === 'string' ? data.uid : id,
    docId: id,
    applicationId:
      typeof data.applicationId === 'string' && data.applicationId.trim()
        ? data.applicationId.trim().toUpperCase()
        : undefined,
    email: String(data.email || '').trim().toLowerCase(),
    businessEmail:
      typeof data.businessEmail === 'string' && data.businessEmail.trim()
        ? data.businessEmail.trim().toLowerCase()
        : undefined,
    storeName: String(data.storeName || 'Seller Store'),
    ownerName: String(data.ownerName || 'Seller'),
    phone: String(data.phone || ''),
    whatsappNumber:
      typeof data.whatsappNumber === 'string' && data.whatsappNumber.trim()
        ? data.whatsappNumber.trim()
        : undefined,
    gstOrPan: typeof data.gstOrPan === 'string' ? data.gstOrPan : '',
    idProofPhoto:
      typeof data.idProofPhoto === 'string' && data.idProofPhoto.trim()
        ? data.idProofPhoto.trim()
        : undefined,
    idProofLabel:
      typeof data.idProofLabel === 'string' && data.idProofLabel.trim()
        ? data.idProofLabel.trim()
        : undefined,
    rejectionReason:
      typeof data.rejectionReason === 'string' && data.rejectionReason.trim()
        ? data.rejectionReason.trim()
        : undefined,
    pickupAddress: String(data.pickupAddress || ''),
    city: typeof data.city === 'string' && data.city.trim() ? data.city.trim() : 'Delhi',
    pickupPincode: typeof data.pickupPincode === 'string' ? data.pickupPincode : '',
    productCategories: Array.isArray(data.productCategories)
      ? data.productCategories
          .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
          .map((c) => c.trim())
      : [],
    productDescription:
      typeof data.productDescription === 'string' && data.productDescription.trim()
        ? data.productDescription.trim()
        : undefined,
    shopLogo:
      typeof data.shopLogo === 'string' && data.shopLogo.trim()
        ? data.shopLogo.trim()
        : undefined,
    shopLogoLabel:
      typeof data.shopLogoLabel === 'string' && data.shopLogoLabel.trim()
        ? data.shopLogoLabel.trim()
        : undefined,
    payoutAccount: typeof data.payoutAccount === 'string' ? data.payoutAccount : '',
    commissionPercent,
    totalPaidOut: Number(data.totalPaidOut || 0),
    pendingPayoutAmount: Number(data.pendingPayoutAmount || 0),
    payoutStatus,
    payoutRequestedAt: typeof data.payoutRequestedAt === 'string' ? data.payoutRequestedAt : undefined,
    lastPayoutPaidAt: typeof data.lastPayoutPaidAt === 'string' ? data.lastPayoutPaidAt : undefined,
    payoutHistory,
    status,
    created_at: String(data.created_at || data.createdAt || new Date().toISOString()),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

async function seedDefaultCategories(): Promise<void> {
  if (categoriesSeedAttempted) return;
  categoriesSeedAttempted = true;
  try {
    const batch = writeBatch(db);
    DEFAULT_CATEGORIES.forEach((cat) => {
      const ref = doc(db, 'categories', String(cat.id));
      batch.set(ref, {
        id: cat.id,
        name: cat.name,
        image: cat.image,
      });
    });
    await batch.commit();
  } catch {
    // Ignore if security rules block initial unauthenticated seeding
  }
}

export function subscribeCategoriesFirestore(
  onData: (categories: Category[]) => void,
  onError?: (message: string) => void
): () => void {
  return onSnapshot(
    collection(db, 'categories'),
    (snapshot) => {
      if (snapshot.empty) {
        void seedDefaultCategories();
        return;
      }
      const list = snapshot.docs
        .map((d) => mapCategoryDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => a.id - b.id);
      cacheCategoriesLocal(list);
      onData(list);
    },
    (err) => {
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

const backfilledLegacyProductIds = new Set<string>();

export function subscribeProductsFirestore(
  onData: (products: Product[]) => void,
  onError?: (message: string) => void,
  options?: { includeUnapproved?: boolean; sellerUid?: string }
): () => void {
  const includeUnapproved = Boolean(options?.includeUnapproved);
  const sellerUid = (options?.sellerUid || '').trim();

  if (includeUnapproved) {
    return onSnapshot(
      collection(db, 'products'),
      (snapshot) => {
        if (snapshot.empty) {
          cacheProductsLocal([]);
          onData([]);
          return;
        }
        const list = snapshot.docs
          .map((d) => {
            const raw = d.data() as Record<string, unknown>;
            // Silently normalize legacy docs missing approvalStatus / isVisible so public approved queries work seamlessly
            if (
              !backfilledLegacyProductIds.has(d.id) &&
              (typeof raw.approvalStatus !== 'string' || !raw.approvalStatus.trim() || raw.isVisible === undefined)
            ) {
              backfilledLegacyProductIds.add(d.id);
              const patch: Record<string, unknown> = {};
              if (typeof raw.approvalStatus !== 'string' || !raw.approvalStatus.trim()) {
                patch.approvalStatus = 'approved';
              }
              if (raw.isVisible === undefined) {
                patch.isVisible = true;
              }
              setDoc(doc(db, 'products', d.id), patch, { merge: true }).catch(() => {});
            }
            return mapProductDoc(d.id, raw);
          })
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        cacheProductsLocal(list);
        onData(list);
      },
      (err) => {
        onError?.(getFirestoreErrorMessage(err));
      }
    );
  }

  // Public / customer / seller storefront query: strictly query approved products so unapproved/rejected seller items are never queried publicly
  let approvedList: Product[] = [];
  let sellerOwnedList: Product[] = [];
  let approvedReady = false;

  const emitMerged = () => {
    const mergedMap = new Map<string, Product>();
    approvedList.forEach((p) => mergedMap.set(p.docId || String(p.id), p));
    sellerOwnedList.forEach((p) => mergedMap.set(p.docId || String(p.id), p));
    const merged = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    cacheProductsLocal(merged);
    onData(merged);
  };

  const approvedQuery = query(
    collection(db, 'products'),
    where('approvalStatus', '==', 'approved')
  );

  const unsubApproved = onSnapshot(
    approvedQuery,
    (snapshot) => {
      approvedReady = true;
      approvedList = snapshot.docs.map((d) =>
        mapProductDoc(d.id, d.data() as Record<string, unknown>)
      );
      emitMerged();
    },
    (err) => {
      onError?.(getFirestoreErrorMessage(err));
    }
  );

  let unsubSellerOwn: (() => void) | null = null;
  if (sellerUid) {
    const sellerQuery = query(
      collection(db, 'products'),
      where('sellerId', '==', sellerUid)
    );
    unsubSellerOwn = onSnapshot(
      sellerQuery,
      (snapshot) => {
        sellerOwnedList = snapshot.docs.map((d) =>
          mapProductDoc(d.id, d.data() as Record<string, unknown>)
        );
        if (approvedReady || sellerOwnedList.length > 0) {
          emitMerged();
        }
      },
      () => {
        // Ignore seller-own query failure for non-seller users
      }
    );
  }

  return () => {
    unsubApproved();
    unsubSellerOwn?.();
  };
}

export async function saveCategoryFirestore(payload: {
  id?: number;
  docId?: string;
  name: string;
  image: string;
  parentCategoryId?: number | null;
  isActive?: boolean;
  returnPolicyType?: ReturnPolicyType;
  returnWindowDays?: number;
}): Promise<{ success: boolean; message: string }> {
  const cleanName = payload.name.trim();
  if (cleanName.length < 2) {
    return { success: false, message: 'Category name is required.' };
  }
  const cleanImage = payload.image.trim();
  if (!cleanImage) {
    return { success: false, message: 'Category image URL is required.' };
  }
  try {
    const isEdit = Boolean(payload.docId || (payload.id && payload.id > 0));
    const numericId = payload.id && payload.id > 0 ? payload.id : Date.now();
    const docId = payload.docId || String(numericId);
    const safeParentId =
      typeof payload.parentCategoryId === 'number' &&
      Number.isFinite(payload.parentCategoryId) &&
      payload.parentCategoryId > 0 &&
      payload.parentCategoryId !== numericId
        ? payload.parentCategoryId
        : null;
    const activeFlag = payload.isActive === false ? false : true;
    const nowIso = new Date().toISOString();
    const catDocPayload: Record<string, unknown> = {
      id: numericId,
      name: cleanName,
      image: cleanImage,
      parentCategoryId: safeParentId,
      isActive: activeFlag,
      updatedAt: nowIso,
    };
    const normalizedPolicy = normalizeReturnPolicyType(payload.returnPolicyType);
    const normalizedDays = normalizeReturnWindowDays(payload.returnWindowDays);
    if (normalizedPolicy !== undefined) {
      catDocPayload.returnPolicyType = normalizedPolicy;
    }
    if (normalizedDays !== undefined) {
      catDocPayload.returnWindowDays = normalizedPolicy === 'NON_RETURNABLE' ? 0 : normalizedDays;
    }
    await setDoc(doc(db, 'categories', docId), catDocPayload, { merge: true });
    logAdminActivityFirestore({
      action: 'category_updated',
      category: 'settings',
      summary: `${isEdit ? 'Updated' : 'Created'} ${safeParentId ? 'subcategory' : 'category'} "${cleanName}" (${activeFlag ? 'Active' : 'Inactive'})`,
      targetId: docId,
    }).catch(() => {});
    return {
      success: true,
      message: isEdit
        ? `${safeParentId ? 'Subcategory' : 'Category'} updated.`
        : `${safeParentId ? 'Subcategory' : 'Category'} added.`,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function toggleCategoryActiveFirestore(
  cat: Category,
  nextActive: boolean
): Promise<{ success: boolean; message: string }> {
  const docId = cat.docId || String(cat.id);
  try {
    await setDoc(
      doc(db, 'categories', docId),
      {
        id: cat.id,
        name: cat.name,
        image: cat.image,
        parentCategoryId: cat.parentCategoryId ?? null,
        isActive: nextActive,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    logAdminActivityFirestore({
      action: 'category_updated',
      category: 'settings',
      summary: `Set category "${cat.name}" to ${nextActive ? 'Active' : 'Inactive'}`,
      targetId: docId,
    }).catch(() => {});
    return {
      success: true,
      message: `"${cat.name}" is now ${nextActive ? 'Active' : 'Inactive'}.`,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function deleteCategoryFirestore(
  cat: Category,
  linkedProducts: Product[]
): Promise<{ success: boolean; message: string }> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'categories', cat.docId || String(cat.id)));
    linkedProducts
      .filter((p) => p.cat_id === cat.id)
      .forEach((p) => {
        batch.delete(doc(db, 'products', p.docId || String(p.id)));
      });
    await batch.commit();
    return { success: true, message: 'Category deleted.' };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function saveProductFirestore(payload: {
  id?: number;
  docId?: string;
  cat_id: number;
  name: string;
  description: string;
  price: number;
  mrp?: number;
  rating?: number;
  reviews?: number;
  stock: number;
  image: string;
  images?: string[];
  variants?: ProductVariantGroup[];
  highlights?: string[];
  created_at?: string;
  sellerId?: string;
  sellerEmail?: string;
  sellerName?: string;
  brand?: string;
  sku?: string;
  subcategory?: string;
  warranty?: string;
  returnPolicy?: string;
  returnPolicyType?: ReturnPolicyType | '';
  returnWindowDays?: number | null;
  isFeatured?: boolean;
  isVisible?: boolean;
  warehouseStock?: Record<string, number>;
  primaryWarehouseId?: string;
  enforceSellerOwnership?: boolean;
}): Promise<{ success: boolean; message: string }> {
  const cleanName = payload.name.trim();
  const cleanPrice = Number(payload.price);
  const cleanStock = Number(payload.stock);
  if (!cleanName || !Number.isFinite(cleanPrice) || cleanPrice <= 0) {
    return { success: false, message: 'Valid product name and positive price required.' };
  }
  if (!Number.isFinite(cleanStock) || cleanStock < 0) {
    return { success: false, message: 'Product stock cannot be negative.' };
  }
  if (payload.mrp !== undefined && (!Number.isFinite(Number(payload.mrp)) || Number(payload.mrp) < 0)) {
    return { success: false, message: 'Product MRP cannot be negative.' };
  }
  try {
    const isEdit = Boolean(payload.docId || (payload.id && payload.id > 0));
    const numericId = payload.id && payload.id > 0 ? payload.id : Date.now();
    const docId = payload.docId || String(numericId);
    const mrpValue =
      payload.mrp && payload.mrp > cleanPrice ? payload.mrp : null;
    const nowIso = new Date().toISOString();
    const galleryImages = Array.from(
      new Set(
        [payload.image, ...(Array.isArray(payload.images) ? payload.images : [])]
          .map((u) => (u || '').trim())
          .filter(Boolean)
      )
    ).slice(0, 4);
    const cleanVariants =
      payload.variants !== undefined ? normalizeProductVariants(payload.variants) : undefined;
    const cleanHighlights =
      payload.highlights !== undefined
        ? payload.highlights.map((h) => h.trim()).filter(Boolean)
        : undefined;

    const primaryWhId =
      (payload.primaryWarehouseId || '').trim() || DEFAULT_WAREHOUSE_HUB_ID;
    let resolvedStock = Math.max(0, Math.floor(cleanStock));
    let normalizedWhStock: Record<string, number>;
    if (payload.warehouseStock && Object.keys(payload.warehouseStock).length > 0) {
      normalizedWhStock = normalizeWarehouseStockMap(payload.warehouseStock, undefined, primaryWhId);
      const whSum = Object.values(normalizedWhStock).reduce((sum, n) => sum + n, 0);
      resolvedStock = whSum;
    } else {
      normalizedWhStock = { [primaryWhId]: resolvedStock };
    }

    let previousPrice: number | null = null;
    let previousStock: number | null = null;

    // Enforce Master Admin seller approval before allowing active seller product listing
    if (payload.enforceSellerOwnership) {
      const verifiedSellerId = (auth.currentUser?.uid || payload.sellerId || '').trim();
      if (!verifiedSellerId) {
        return { success: false, message: 'Access denied: Authenticated seller session required.' };
      }
      try {
        const sellerSnap = await getDoc(doc(db, 'sellers', verifiedSellerId));
        if (!sellerSnap.exists()) {
          return {
            success: false,
            message: 'Access denied: Seller profile not found. Please complete seller onboarding first.',
          };
        }
        const liveSellerStatus = normalizeSellerStatus(
          String((sellerSnap.data() as Record<string, unknown>).status || 'pending')
        );
        if (liveSellerStatus !== 'approved') {
          return {
            success: false,
            message:
              liveSellerStatus === 'suspended'
                ? 'Access denied: Your seller account is suspended. Product listing is disabled until reactivated by Master Admin.'
                : liveSellerStatus === 'rejected'
                ? 'Access denied: Your seller application was rejected. Update your store KYC and await Master Admin approval.'
                : 'Access denied: Product listing is locked until Master Admin approves your seller account.',
          };
        }
      } catch {
        // Firestore rules also strictly enforce isApprovedSeller() on write
      }
    }

    let existingApprovalStatus: ProductApprovalStatus | null = null;
    let existingModerationHistory: ProductModerationEntry[] = [];
    let existingIsFeatured = false;
    let existingIsVisible = true;

    if (isEdit) {
      try {
        const existingSnap = await getDoc(doc(db, 'products', docId));
        if (existingSnap.exists()) {
          const existingData = existingSnap.data() as Record<string, unknown>;
          if (payload.enforceSellerOwnership) {
            const callerUid = (auth.currentUser?.uid || payload.sellerId || '').trim();
            const callerEmail = (auth.currentUser?.email || payload.sellerEmail || '').trim().toLowerCase();
            const existingSellerId = String(existingData.sellerId || '').trim();
            const existingSellerEmail = String(existingData.sellerEmail || '').trim().toLowerCase();
            const matchesOwner =
              (Boolean(callerUid) && existingSellerId === callerUid) ||
              (Boolean(callerEmail) && existingSellerEmail === callerEmail);
            if (!matchesOwner) {
              return {
                success: false,
                message: 'Access denied: Sellers can only edit their own listed products.',
              };
            }
          }
          const rawApp = String(existingData.approvalStatus || '').toLowerCase();
          if (rawApp === 'pending' || rawApp === 'approved' || rawApp === 'rejected') {
            existingApprovalStatus = rawApp;
          }
          existingIsFeatured = existingData.isFeatured === true;
          existingIsVisible = existingData.isVisible === false ? false : true;
          if (Array.isArray(existingData.moderationHistory)) {
            existingModerationHistory = existingData.moderationHistory
              .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
              .map((e) => ({
                status: (e.status === 'pending' || e.status === 'rejected'
                  ? e.status
                  : 'approved') as ProductApprovalStatus,
                reason: typeof e.reason === 'string' && e.reason.trim() ? e.reason.trim() : undefined,
                actor: String(e.actor || 'Master Admin'),
                timestamp: String(e.timestamp || nowIso),
              }));
          }
          const prev = Number(existingData.price || 0);
          if (Number.isFinite(prev) && prev > 0) {
            previousPrice = prev;
          }
          const prevStk = Number(existingData.stock);
          if (Number.isFinite(prevStk)) {
            previousStock = prevStk;
          }
        }
      } catch {
        // ignore price check error
      }
    }

    const callerEmailLower = (auth.currentUser?.email || '').trim().toLowerCase();
    const isMasterAdminCaller = callerEmailLower === PRIMARY_STORE_OWNER_EMAIL;
    const isExternalSellerSubmission = Boolean(payload.enforceSellerOwnership && !isMasterAdminCaller);

    const resolvedIsFeatured = isExternalSellerSubmission
      ? existingIsFeatured
      : payload.isFeatured !== undefined
      ? Boolean(payload.isFeatured)
      : existingIsFeatured;
    const resolvedIsVisible = isExternalSellerSubmission
      ? existingIsVisible
      : payload.isVisible !== undefined
      ? payload.isVisible !== false
      : existingIsVisible;

    const docPayload: Record<string, unknown> = {
      id: numericId,
      cat_id: payload.cat_id,
      name: cleanName,
      description: payload.description.trim(),
      price: cleanPrice,
      mrp: mrpValue,
      rating: payload.rating ?? 0,
      reviews: payload.reviews ?? 0,
      stock: resolvedStock,
      warehouseStock: normalizedWhStock,
      primaryWarehouseId: primaryWhId,
      image: payload.image,
      images: galleryImages.length > 0 ? galleryImages : [payload.image],
      isFeatured: resolvedIsFeatured,
      isVisible: resolvedIsVisible,
      created_at: payload.created_at || nowIso,
      createdAt: payload.created_at || nowIso,
      updatedAt: nowIso,
    };

    if (payload.brand !== undefined) {
      docPayload.brand = payload.brand.trim();
    }
    if (payload.sku !== undefined) {
      docPayload.sku = payload.sku.trim().toUpperCase();
    }
    if (payload.subcategory !== undefined) {
      docPayload.subcategory = payload.subcategory.trim();
    }
    if (payload.warranty !== undefined) {
      docPayload.warranty = payload.warranty.trim();
    }
    if (payload.returnPolicy !== undefined) {
      docPayload.returnPolicy = payload.returnPolicy.trim();
    }
    if (payload.returnPolicyType !== undefined) {
      const normType = normalizeReturnPolicyType(payload.returnPolicyType);
      docPayload.returnPolicyType = normType ?? null;
    }
    if (payload.returnWindowDays !== undefined) {
      const normDays = normalizeReturnWindowDays(payload.returnWindowDays);
      docPayload.returnWindowDays =
        docPayload.returnPolicyType === 'NON_RETURNABLE' ? 0 : normDays ?? null;
    }
    if (cleanVariants !== undefined) docPayload.variants = cleanVariants;
    if (cleanHighlights !== undefined) docPayload.highlights = cleanHighlights;
    if (payload.enforceSellerOwnership) {
      const verifiedSellerId = (auth.currentUser?.uid || payload.sellerId || '').trim();
      if (!verifiedSellerId) {
        return { success: false, message: 'Access denied: Authenticated seller session required.' };
      }
      docPayload.sellerId = verifiedSellerId;
    } else if (payload.sellerId) {
      docPayload.sellerId = payload.sellerId;
    }
    if (payload.sellerEmail) docPayload.sellerEmail = payload.sellerEmail.trim().toLowerCase();
    if (payload.sellerName) docPayload.sellerName = payload.sellerName.trim();

    if (isExternalSellerSubmission) {
      const sellerActor =
        (auth.currentUser?.email || payload.sellerEmail || payload.sellerName || 'Seller').trim();
      if (!isEdit) {
        docPayload.approvalStatus = 'pending';
        docPayload.moderationHistory = [
          {
            status: 'pending',
            reason: 'Submitted by seller — awaiting Master Admin review',
            actor: sellerActor,
            timestamp: nowIso,
          },
        ];
      } else if (existingApprovalStatus === 'rejected') {
        docPayload.approvalStatus = 'pending';
        docPayload.moderationHistory = [
          ...existingModerationHistory,
          {
            status: 'pending',
            reason: 'Resubmitted by seller after revision',
            actor: sellerActor,
            timestamp: nowIso,
          },
        ].slice(-30);
      } else if (existingApprovalStatus) {
        docPayload.approvalStatus = existingApprovalStatus;
      }
    } else if (isMasterAdminCaller || !payload.enforceSellerOwnership) {
      // Master Admin (sabreensheikh545@gmail.com) products are auto-approved immediately
      const shouldAutoApprove = !isEdit || isMasterAdminCaller || !existingApprovalStatus;
      if (shouldAutoApprove) {
        const actorEmail = callerEmailLower || PRIMARY_STORE_OWNER_EMAIL;
        docPayload.approvalStatus = 'approved';
        docPayload.moderationReason = '';
        docPayload.moderatedAt = nowIso;
        docPayload.moderatedBy = actorEmail;
        if (!isEdit || existingApprovalStatus !== 'approved') {
          docPayload.moderationHistory = [
            ...existingModerationHistory,
            {
              status: 'approved',
              reason: isMasterAdminCaller
                ? 'Auto-approved by Master Admin'
                : 'Approved via Admin Catalog',
              actor: actorEmail,
              timestamp: nowIso,
            },
          ].slice(-30);
        }
      }
    }

    await setDoc(doc(db, 'products', docId), docPayload, { merge: true });

    // Notify Price Drop Alert subscribers in real time whenever price is reduced
    if (previousPrice !== null && cleanPrice < previousPrice) {
      notifyPriceDropSubscribersFirestore(numericId, cleanName, previousPrice, cleanPrice).catch(
        () => {}
      );
    }

    // Send automatic Low Stock Alert in-app notification to seller whenever stock drops below 5 units
    const notifSellerUid = String(docPayload.sellerId || '').trim();
    const crossedIntoLowStock =
      resolvedStock < LOW_STOCK_THRESHOLD &&
      (previousStock === null || previousStock >= LOW_STOCK_THRESHOLD || resolvedStock < previousStock);
    if (notifSellerUid && crossedIntoLowStock) {
      createNotificationFirestore({
        userId: notifSellerUid,
        type: 'low_stock',
        title:
          resolvedStock === 0
            ? `Out of Stock Alert: ${cleanName}`
            : `Low Stock Alert: ${cleanName}`,
        body:
          resolvedStock === 0
            ? `"${cleanName}" now has 0 units left. Restock immediately to keep receiving Smart Basket orders.`
            : `"${cleanName}" has dropped to ${resolvedStock} unit${resolvedStock === 1 ? '' : 's'} (below ${LOW_STOCK_THRESHOLD}). Restock soon to avoid missing orders.`,
      }).catch(() => {});
    }

    return {
      success: true,
      message: isExternalSellerSubmission
        ? isEdit
          ? existingApprovalStatus === 'rejected'
            ? 'Product updated and re-submitted for Master Admin approval.'
            : 'Product updated.'
          : 'Product submitted! It will go live on Smart Basket once approved by Master Admin.'
        : isEdit
        ? 'Product updated.'
        : 'Product added and auto-approved.',
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function moderateProductFirestore(
  prod: Product,
  nextStatus: 'approved' | 'rejected',
  reason?: string
): Promise<{ success: boolean; message: string }> {
  const actorEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  if (actorEmail !== PRIMARY_STORE_OWNER_EMAIL) {
    return {
      success: false,
      message: `Access denied: Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can approve or reject products.`,
    };
  }
  const cleanReason = (reason || '').trim();
  if (nextStatus === 'rejected' && cleanReason.length < 3) {
    return {
      success: false,
      message: 'Please enter a rejection reason (at least 3 characters) for the moderation log.',
    };
  }
  const docId = prod.docId || String(prod.id);
  const nowIso = new Date().toISOString();
  const nextEntry: ProductModerationEntry = {
    status: nextStatus,
    reason:
      cleanReason ||
      (nextStatus === 'approved' ? 'Approved by Master Admin for storefront listing' : undefined),
    actor: actorEmail,
    timestamp: nowIso,
  };
  const updatedHistory = [...(prod.moderationHistory || []), nextEntry].slice(-30);

  try {
    await setDoc(
      doc(db, 'products', docId),
      {
        approvalStatus: nextStatus,
        moderationReason: nextStatus === 'rejected' ? cleanReason : '',
        moderatedAt: nowIso,
        moderatedBy: actorEmail,
        moderationHistory: updatedHistory,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    if (prod.sellerId) {
      createNotificationFirestore({
        userId: prod.sellerId,
        type: 'seller_status',
        title:
          nextStatus === 'approved'
            ? `Product Approved: ${prod.name}`
            : `Product Rejected: ${prod.name}`,
        body:
          nextStatus === 'approved'
            ? `Your product "${prod.name}" has been approved by Smart Basket Master Admin and is now live on the storefront.`
            : `Your product "${prod.name}" was rejected during moderation. Reason: ${cleanReason}`,
      }).catch(() => {});
    }

    logAdminActivityFirestore({
      action: nextStatus === 'approved' ? 'product_approved' : 'product_rejected',
      category: 'seller',
      summary: `${nextStatus === 'approved' ? 'Approved' : 'Rejected'} product "${prod.name}"${
        prod.sellerName ? ` (${prod.sellerName})` : ''
      }${cleanReason ? ` — ${cleanReason}` : ''}`,
      targetId: docId,
    }).catch(() => {});

    return {
      success: true,
      message:
        nextStatus === 'approved'
          ? `"${prod.name}" approved and published to storefront.`
          : `"${prod.name}" rejected and hidden from storefront.`,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function updateProductDiscoveryFlagsFirestore(
  prod: Product,
  updates: { isFeatured?: boolean; isVisible?: boolean }
): Promise<{ success: boolean; message: string }> {
  const actorEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  if (!actorEmail) {
    return { success: false, message: 'Admin authentication required.' };
  }
  const docId = prod.docId || String(prod.id);
  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = { updatedAt: nowIso };
  if (updates.isFeatured !== undefined) {
    patch.isFeatured = Boolean(updates.isFeatured);
  }
  if (updates.isVisible !== undefined) {
    patch.isVisible = Boolean(updates.isVisible);
  }
  try {
    await setDoc(doc(db, 'products', docId), patch, { merge: true });

    if (updates.isFeatured !== undefined) {
      logAdminActivityFirestore({
        action: 'product_featured_updated',
        category: 'settings',
        summary: `${updates.isFeatured ? 'Marked as Featured' : 'Removed from Featured'}: "${prod.name}"`,
        targetId: docId,
      }).catch(() => {});
    }
    if (updates.isVisible !== undefined) {
      logAdminActivityFirestore({
        action: 'product_visibility_updated',
        category: 'settings',
        summary: `${updates.isVisible ? 'Made visible on storefront' : 'Hidden from storefront'}: "${prod.name}"`,
        targetId: docId,
      }).catch(() => {});
    }

    return {
      success: true,
      message:
        updates.isFeatured !== undefined
          ? updates.isFeatured
            ? `"${prod.name}" marked as Featured.`
            : `"${prod.name}" removed from Featured.`
          : updates.isVisible
          ? `"${prod.name}" is now visible on the storefront.`
          : `"${prod.name}" is now hidden from the storefront.`,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

function mapBrandDoc(id: string, data: Record<string, unknown>): BrandItem {
  const name = String(data.name || '').trim();
  const slug =
    typeof data.slug === 'string' && data.slug.trim()
      ? data.slug.trim().toLowerCase()
      : name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || id;
  return {
    id,
    docId: id,
    name,
    slug,
    active: data.active === false ? false : true,
    created_at: toIsoTimestampString(data.created_at || data.createdAt),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

export function subscribeBrandsFirestore(
  onData: (brands: BrandItem[]) => void,
  onError?: (message: string) => void
): () => void {
  return onSnapshot(
    collection(db, 'brands'),
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapBrandDoc(d.id, d.data() as Record<string, unknown>))
        .filter((b) => Boolean(b.name))
        .sort((a, b) => a.name.localeCompare(b.name));
      onData(list);
    },
    (err) => {
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

export async function saveBrandFirestore(payload: {
  id?: string;
  docId?: string;
  name: string;
  active?: boolean;
}): Promise<{ success: boolean; message: string; brand?: BrandItem }> {
  const cleanName = payload.name.trim().replace(/\s+/g, ' ');
  if (cleanName.length < 2 || cleanName.length > 60) {
    return { success: false, message: 'Brand name must be between 2 and 60 characters.' };
  }
  const slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (!slug) {
    return { success: false, message: 'Enter a valid brand name.' };
  }
  const docId = payload.docId || payload.id || `brand_${slug}`;
  const nowIso = new Date().toISOString();
  const active = payload.active === false ? false : true;
  try {
    await setDoc(
      doc(db, 'brands', docId),
      {
        id: docId,
        name: cleanName,
        slug,
        active,
        created_at: nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    logAdminActivityFirestore({
      action: 'brand_updated',
      category: 'settings',
      summary: `${payload.docId || payload.id ? 'Updated' : 'Added'} brand "${cleanName}" (${active ? 'Active' : 'Inactive'})`,
      targetId: docId,
    }).catch(() => {});
    return {
      success: true,
      message: `Brand "${cleanName}" saved.`,
      brand: {
        id: docId,
        docId,
        name: cleanName,
        slug,
        active,
        created_at: nowIso,
        updatedAt: nowIso,
      },
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function deleteBrandFirestore(
  brand: BrandItem
): Promise<{ success: boolean; message: string }> {
  const docId = brand.docId || brand.id;
  if (!docId) {
    return { success: false, message: 'Invalid brand reference.' };
  }
  try {
    await deleteDoc(doc(db, 'brands', docId));
    logAdminActivityFirestore({
      action: 'brand_updated',
      category: 'settings',
      summary: `Removed brand "${brand.name}" from Brand directory`,
      targetId: docId,
    }).catch(() => {});
    return { success: true, message: `Brand "${brand.name}" removed.` };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function deleteProductFirestore(
  prod: Product,
  sellerGuard?: { uid?: string; email?: string }
): Promise<{ success: boolean; message: string }> {
  try {
    if (sellerGuard) {
      const callerUid = (auth.currentUser?.uid || sellerGuard.uid || '').trim();
      const callerEmail = (auth.currentUser?.email || sellerGuard.email || '').trim().toLowerCase();
      const ownerId = (prod.sellerId || '').trim();
      const ownerEmail = (prod.sellerEmail || '').trim().toLowerCase();
      const ownsProduct =
        (Boolean(callerUid) && ownerId === callerUid) ||
        (Boolean(callerEmail) && ownerEmail === callerEmail);
      if (!ownsProduct) {
        return {
          success: false,
          message: 'Access denied: Sellers can only delete their own products.',
        };
      }
    }
    await deleteDoc(doc(db, 'products', prod.docId || String(prod.id)));
    return { success: true, message: 'Product deleted.' };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function syncUserProfileFirestore(payload: {
  uid: string;
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  termsAcceptedAt?: string;
}): Promise<{ success: boolean; message: string; user?: User }> {
  const cleanEmail = (payload.email || '').trim().toLowerCase();
  const cleanPhone = payload.phone ? payload.phone.replace(/\D/g, '').slice(-10) : '';
  if (!cleanEmail && !cleanPhone) {
    return { success: false, message: 'Valid email address or mobile number is required.' };
  }

  try {
    const userRef = doc(db, 'users', payload.uid);
    const existingSnap = await getDoc(userRef);
    const existingData = existingSnap.exists() ? (existingSnap.data() as Record<string, unknown>) : null;

    if (existingData?.status === 'blocked' || existingData?.status === 'suspended') {
      return { success: false, message: 'Your account has been suspended.' };
    }

    const existingEmail = typeof existingData?.email === 'string' ? existingData.email.trim().toLowerCase() : '';
    const finalEmail = cleanEmail || existingEmail;

    const cleanName = payload.name?.trim() || '';
    const existingName = typeof existingData?.name === 'string' ? existingData.name.trim() : '';
    const finalName =
      cleanName && (!existingName || existingName === 'Smart Basket Customer' || existingName === 'Customer')
        ? cleanName
        : existingName || cleanName || (finalEmail ? finalEmail.split('@')[0] : '') || (cleanPhone ? `Customer ${cleanPhone.slice(-4)}` : 'Customer');

    const existingPhone = typeof existingData?.phone === 'string' ? existingData.phone.trim() : '';
    const finalPhone = cleanPhone || existingPhone;

    const cleanAddress = payload.address?.trim() || '';
    const existingAddress = typeof existingData?.address === 'string' ? existingData.address.trim() : '';
    const finalAddress = cleanAddress || existingAddress;

    const numericId =
      typeof existingData?.id === 'number' ? existingData.id : stableNumericId(payload.uid);
    const createdAt =
      typeof existingData?.created_at === 'string'
        ? existingData.created_at
        : typeof existingData?.createdAt === 'string'
        ? existingData.createdAt
        : new Date().toISOString();
    const nowIso = new Date().toISOString();

    const existingRole =
      existingData?.role === 'admin' || existingData?.role === 'seller' || existingData?.role === 'customer'
        ? existingData.role
        : undefined;
    const existingIsSeller = Boolean(existingData?.isSeller || existingRole === 'seller');
    const existingStoreName =
      typeof existingData?.sellerStoreName === 'string' ? existingData.sellerStoreName : undefined;
    const existingTermsAcceptedAt =
      typeof existingData?.termsAcceptedAt === 'string'
        ? existingData.termsAcceptedAt
        : payload.termsAcceptedAt;
    const existingDeletionRequested = Boolean(existingData?.deletionRequested);
    const existingDeletionRequestedAt =
      typeof existingData?.deletionRequestedAt === 'string' ? existingData.deletionRequestedAt : undefined;
    const existingDeletionReason =
      typeof existingData?.deletionReason === 'string' ? existingData.deletionReason : undefined;
    const existingDeletionStatus: User['deletionStatus'] =
      existingData?.deletionStatus === 'requested' || existingData?.deletionStatus === 'processed'
        ? existingData.deletionStatus
        : existingDeletionRequested
        ? 'requested'
        : 'none';

    const docData: Record<string, unknown> = {
      id: numericId,
      uid: payload.uid,
      name: finalName,
      email: finalEmail,
      phone: finalPhone,
      address: finalAddress,
      status: 'active' as const,
      created_at: createdAt,
      createdAt,
      updatedAt: nowIso,
    };
    if (existingRole) docData.role = existingRole;
    if (existingIsSeller) docData.isSeller = true;
    if (existingStoreName) docData.sellerStoreName = existingStoreName;
    if (existingTermsAcceptedAt) docData.termsAcceptedAt = existingTermsAcceptedAt;

    await setDoc(userRef, docData, { merge: true });

    const user: User = {
      id: numericId,
      uid: payload.uid,
      docId: payload.uid,
      name: finalName,
      email: finalEmail,
      phone: finalPhone,
      address: finalAddress,
      status: 'active',
      created_at: createdAt,
      role: existingRole,
      isSeller: existingIsSeller,
      sellerStoreName: existingStoreName,
      termsAcceptedAt: existingTermsAcceptedAt,
      deletionRequested: existingDeletionRequested,
      deletionRequestedAt: existingDeletionRequestedAt,
      deletionReason: existingDeletionReason,
      deletionStatus: existingDeletionStatus,
    };

    return { success: true, message: 'Profile synced.', user };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function updateUserProfileFirestore(payload: {
  uid?: string;
  docId?: string;
  id: number;
  name: string;
  phone: string;
  email: string;
  address: string;
}): Promise<{ success: boolean; message: string }> {
  const docId = payload.docId || payload.uid;
  if (!docId) {
    return { success: true, message: 'Profile saved locally.' };
  }
  const signedInUid = auth.currentUser?.uid;
  if (signedInUid && docId !== signedInUid) {
    return { success: false, message: 'Access denied: You can only update your own profile.' };
  }
  try {
    const cleanPhone = payload.phone.replace(/\D/g, '').slice(-10) || payload.phone.trim();
    await setDoc(
      doc(db, 'users', docId),
      {
        id: payload.id,
        uid: signedInUid || payload.uid || docId,
        name: payload.name.trim(),
        phone: cleanPhone,
        email: payload.email.trim().toLowerCase(),
        address: payload.address.trim(),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return { success: true, message: 'Profile updated successfully.' };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function requestAccountDeletionFirestore(payload: {
  user: User;
  reason?: string;
}): Promise<{ success: boolean; message: string; requestedAt?: string }> {
  const cleanEmail = (payload.user.email || auth.currentUser?.email || '').trim().toLowerCase();
  if (cleanEmail === PRIMARY_STORE_OWNER_EMAIL) {
    return {
      success: false,
      message: `Master Admin account (${PRIMARY_STORE_OWNER_EMAIL}) is protected and cannot be scheduled for deletion.`,
    };
  }

  const uid = auth.currentUser?.uid || payload.user.uid || payload.user.docId;
  if (!uid) {
    return { success: false, message: 'Please sign in again to submit an account deletion request.' };
  }

  const nowIso = new Date().toISOString();
  const cleanReason = (payload.reason || '').trim().slice(0, 400);

  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        deletionRequested: true,
        deletionRequestedAt: nowIso,
        deletionReason: cleanReason || 'Customer requested account closure',
        deletionStatus: 'requested',
        updatedAt: nowIso,
      },
      { merge: true }
    );

    // Best-effort compliance log in account_deletion_requests/{uid}
    await setDoc(
      doc(db, 'account_deletion_requests', uid),
      {
        userId: uid,
        email: cleanEmail,
        phone: payload.user.phone || '',
        name: payload.user.name || '',
        reason: cleanReason || 'Customer requested account closure',
        status: 'requested',
        financialRecordsRetainedForCompliance: true,
        requestedAt: nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    ).catch(() => {});

    return {
      success: true,
      requestedAt: nowIso,
      message:
        'Your account deletion request has been recorded. Personal profile data will be removed after review, while completed orders and GST/tax invoices are retained strictly for legal and tax compliance.',
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function cancelAccountDeletionRequestFirestore(
  user: User
): Promise<{ success: boolean; message: string }> {
  const uid = auth.currentUser?.uid || user.uid || user.docId;
  if (!uid) {
    return { success: false, message: 'Please sign in again to update your request.' };
  }
  const nowIso = new Date().toISOString();
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        deletionRequested: false,
        deletionStatus: 'none',
        updatedAt: nowIso,
      },
      { merge: true }
    );
    await setDoc(
      doc(db, 'account_deletion_requests', uid),
      {
        userId: uid,
        status: 'cancelled',
        cancelledAt: nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    ).catch(() => {});
    return { success: true, message: 'Your account deletion request has been cancelled.' };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export function subscribeAllUsersFirestore(
  onData: (users: User[]) => void,
  onError?: (message: string) => void
): () => void {
  const localInitial = getStoredUsersLocal();
  if (localInitial.length > 0) {
    onData(localInitial);
  }
  return onSnapshot(
    collection(db, 'users'),
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapUserDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      cacheUsersLocal(list);
      onData(list);
    },
    (err) => {
      const fallback = getStoredUsersLocal();
      if (fallback.length > 0) {
        onData(fallback);
      } else {
        onError?.(getFirestoreErrorMessage(err));
      }
    }
  );
}

export function subscribeSingleUserFirestore(
  uid: string,
  onData: (user: User | null) => void
): () => void {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return () => {};
  return onSnapshot(
    doc(db, 'users', cleanUid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapUserDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    () => {
      // ignore permission errors on listener; checkout still verifies locally
    }
  );
}

export async function checkUserBlockedFirestore(uid?: string, email?: string): Promise<boolean> {
  if (isUserBlockedLocal(uid, email)) return true;
  const cleanUid = (uid || '').trim();
  if (cleanUid) {
    try {
      const snap = await getDoc(doc(db, 'users', cleanUid));
      if (snap.exists()) {
        const st = (snap.data() as Record<string, unknown>).status;
        if (st === 'blocked' || st === 'suspended') return true;
      }
    } catch {
      // fall through
    }
  }
  const cleanEmail = (email || '').trim().toLowerCase();
  if (cleanEmail) {
    try {
      const q = query(collection(db, 'users'), where('email', '==', cleanEmail));
      const snap = await getDocs(q);
      if (
        snap.docs.some((d) => {
          const st = (d.data() as Record<string, unknown>).status;
          return st === 'blocked' || st === 'suspended';
        })
      ) {
        return true;
      }
    } catch {
      // fall through
    }
  }
  return false;
}

export async function toggleUserBlockFirestore(
  user: User,
  status: UserAccountStatus,
  reason?: string
): Promise<{ success: boolean; message: string; updatedUser?: User }> {
  const cleanReason = (reason || '').trim();
  if (cleanReason.length < 3) {
    return {
      success: false,
      message: 'Please provide a mandatory reason (at least 3 characters) before updating account status.',
    };
  }
  const isSuspending = status === 'blocked' || status === 'suspended';
  const normalizedStatus: UserAccountStatus = isSuspending ? 'suspended' : 'active';
  const nowIso = new Date().toISOString();
  const actorEmail = (auth.currentUser?.email || PRIMARY_STORE_OWNER_EMAIL).trim().toLowerCase();
  const nextHistoryEntry: UserStatusHistoryEntry = {
    status: normalizedStatus,
    reason: cleanReason,
    actor: actorEmail,
    timestamp: nowIso,
  };
  const nextStatusHistory = [...(user.statusHistory || []), nextHistoryEntry].slice(-25);

  toggleUserBlockByIdentityLocal(user, normalizedStatus, {
    reason: cleanReason,
    actor: actorEmail,
    timestamp: nowIso,
  });

  const updatedUser: User = {
    ...user,
    status: normalizedStatus,
    suspensionReason: isSuspending ? cleanReason : undefined,
    suspendedAt: isSuspending ? nowIso : user.suspendedAt,
    suspendedBy: isSuspending ? actorEmail : user.suspendedBy,
    reactivatedAt: isSuspending ? user.reactivatedAt : nowIso,
    reactivationReason: isSuspending ? user.reactivationReason : cleanReason,
    statusHistory: nextStatusHistory,
  };

  const docId = user.docId || user.uid;
  if (!docId) {
    logAdminActivityFirestore({
      action: isSuspending ? 'user_suspended' : 'user_reactivated',
      category: 'security',
      summary: `${isSuspending ? 'Suspended' : 'Reactivated'} customer ${user.name} (${user.email || user.phone}) — Reason: ${cleanReason}`,
      targetId: String(user.id),
    }).catch(() => {});
    return {
      success: true,
      message: `${user.name} is now ${isSuspending ? 'Suspended' : 'Active'}.`,
      updatedUser,
    };
  }
  try {
    await setDoc(
      doc(db, 'users', docId),
      {
        id: user.id,
        uid: user.uid || docId,
        name: user.name,
        email: (user.email || '').trim().toLowerCase(),
        phone: user.phone || '',
        address: user.address || '',
        status: normalizedStatus,
        suspensionReason: isSuspending ? cleanReason : '',
        suspendedAt: isSuspending ? nowIso : user.suspendedAt || '',
        suspendedBy: isSuspending ? actorEmail : user.suspendedBy || '',
        reactivatedAt: isSuspending ? user.reactivatedAt || '' : nowIso,
        reactivationReason: isSuspending ? user.reactivationReason || '' : cleanReason,
        statusHistory: nextStatusHistory,
        created_at: user.created_at || nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    logAdminActivityFirestore({
      action: isSuspending ? 'user_suspended' : 'user_reactivated',
      category: 'security',
      summary: `${isSuspending ? 'Suspended' : 'Reactivated'} customer ${user.name} (${user.email || user.phone}) — Reason: ${cleanReason}`,
      targetId: docId,
    }).catch(() => {});
    return {
      success: true,
      message: `${user.name} is now ${isSuspending ? 'Suspended' : 'Active'}.`,
      updatedUser,
    };
  } catch {
    return {
      success: true,
      message: `${user.name} marked ${isSuspending ? 'Suspended' : 'Active'} (synced locally).`,
      updatedUser,
    };
  }
}

export async function deleteUserFirestore(user: User): Promise<{ success: boolean; message: string }> {
  const docId = user.docId || user.uid;
  if (!docId) return { success: false, message: 'User record ID missing.' };
  try {
    await deleteDoc(doc(db, 'users', docId));
    return { success: true, message: 'User deleted.' };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

const STOCK_RESTORE_STATUSES: OrderStatus[] = ['Cancelled', 'Return Approved', 'Refunded'];

function shouldRestoreStockOnTransition(prevStatus: OrderStatus, nextStatus: OrderStatus, alreadyRestored?: boolean): boolean {
  if (alreadyRestored) return false;
  if (STOCK_RESTORE_STATUSES.includes(prevStatus)) return false;
  return STOCK_RESTORE_STATUSES.includes(nextStatus);
}

export async function restoreOrderStockFirestore(
  order: Order
): Promise<{ restored: boolean; message?: string }> {
  if (!order.items || order.items.length === 0) return { restored: false };
  if (order.stockRestored) return { restored: false };

  const nowIso = new Date().toISOString();
  const qtyByDocId = new Map<string, { product_id: number; quantity: number }>();
  order.items.forEach((it) => {
    const docKey = it.product_doc_id || String(it.product_id);
    const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
    const prev = qtyByDocId.get(docKey);
    qtyByDocId.set(docKey, {
      product_id: it.product_id,
      quantity: (prev?.quantity || 0) + qty,
    });
  });

  // Always restore local cache immediately
  restoreProductStockLocal(
    Array.from(qtyByDocId.values()).map((v) => ({
      product_id: v.product_id,
      quantity: v.quantity,
    }))
  );

  if (!order.docId) {
    return { restored: true };
  }

  try {
    const restoredInTx = await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', order.docId!);
      const orderSnap = await tx.get(orderRef);
      if (orderSnap.exists()) {
        const orderData = orderSnap.data() as Record<string, unknown>;
        if (orderData.stockRestored === true) {
          return false;
        }
      }

      const entries = Array.from(qtyByDocId.entries());
      const prodSnaps = await Promise.all(
        entries.map(([prodDocId]) => tx.get(doc(db, 'products', prodDocId)))
      );

      entries.forEach(([prodDocId, info], idx) => {
        const snap = prodSnaps[idx];
        const prodRef = doc(db, 'products', prodDocId);
        if (snap.exists()) {
          const data = snap.data() as Record<string, unknown>;
          const currentStock = Math.max(0, Math.floor(Number(data.stock ?? 0)));
          const primaryWhId =
            (order.fulfilledWarehouseId ||
              (typeof data.primaryWarehouseId === 'string' && data.primaryWarehouseId.trim()) ||
              DEFAULT_WAREHOUSE_HUB_ID) as string;
          const nextWhStock = normalizeWarehouseStockMap(data.warehouseStock, currentStock, primaryWhId);
          nextWhStock[primaryWhId] = (nextWhStock[primaryWhId] || 0) + info.quantity;
          tx.update(prodRef, {
            stock: currentStock + info.quantity,
            warehouseStock: nextWhStock,
            updatedAt: nowIso,
          });
        }
      });

      if (orderSnap.exists()) {
        tx.update(orderRef, {
          stockRestored: true,
          stockRestoredAt: nowIso,
          updatedAt: nowIso,
        });
      }
      return true;
    });
    return { restored: restoredInTx };
  } catch {
    // Fallback atomic increment if transaction is restricted
    await Promise.allSettled(
      Array.from(qtyByDocId.entries()).map(([prodDocId, info]) =>
        updateDoc(doc(db, 'products', prodDocId), {
          stock: increment(info.quantity),
          updatedAt: nowIso,
        })
      )
    );
    await updateDoc(doc(db, 'orders', order.docId), {
      stockRestored: true,
      stockRestoredAt: nowIso,
      updatedAt: nowIso,
    }).catch(() => {});
    return { restored: true };
  }
}

const RAZORPAY_PAYMENT_ID_REGEX = /^pay_[a-zA-Z0-9]+$/;
const RAZORPAY_ORDER_ID_REGEX = /^order_[a-zA-Z0-9]+$/;
const RAZORPAY_SIGNATURE_REGEX = /^[a-fA-F0-9]{64}$/;

const inFlightOrderIdempotencyKeys = new Set<string>();
const completedOrderIdempotencyMap = new Map<string, Order>();

export async function placeOrderFirestore(payload: {
  userId: string;
  numericUserId: number;
  name: string;
  phone: string;
  email: string;
  address: string;
  paymentMethod?: string;
  paymentStatus?: PaymentStatus;
  paymentVerified?: boolean;
  razorpayPaymentId?: string;
  razorpayOrderId?: string;
  razorpaySignature?: string;
  razorpay_payment_id?: string;
  razorpay_order_id?: string;
  paymentVerifiedAt?: string;
  idempotencyKey?: string;
  verificationMode?: 'server_hmac' | 'direct_live_spark' | 'cod';
  deliveryFee?: number;
  platformFee?: number;
  taxAmount?: number;
  taxRatePercent?: number;
  taxInclusive?: boolean;
  deliveryMethodId?: string;
  deliveryMethodLabel?: string;
  estimatedDeliveryWindow?: string;
  addressSnapshot?: OrderAddressSnapshot;
  sellerDeliveryBreakdown?: SellerDeliveryBreakdownItem[];
  couponCode?: string;
  couponDiscount?: number;
  smartCoinsUsed?: number;
  smartCoinsDiscount?: number;
  items: { product: Product; quantity: number; selectedVariant?: string }[];
}): Promise<{ success: boolean; message: string; order?: Order; duplicate?: boolean }> {
  const cleanRazorpayPaymentId = (payload.razorpay_payment_id || payload.razorpayPaymentId || '').trim();
  const cleanRazorpayOrderId = (payload.razorpay_order_id || payload.razorpayOrderId || '').trim();
  const cleanRazorpaySignature = (payload.razorpaySignature || '').trim();
  const dedupeKey = (payload.idempotencyKey || cleanRazorpayPaymentId || '').trim();

  if (dedupeKey) {
    const existingCompleted = completedOrderIdempotencyMap.get(dedupeKey);
    if (existingCompleted) {
      return {
        success: true,
        duplicate: true,
        message: `Order #${existingCompleted.id} is already confirmed.`,
        order: existingCompleted,
      };
    }
    if (inFlightOrderIdempotencyKeys.has(dedupeKey)) {
      return {
        success: false,
        message: 'Your order is already being processed. Please wait a moment without clicking again.',
      };
    }
  }
  if (cleanRazorpayPaymentId) {
    const existingByPayId = completedOrderIdempotencyMap.get(cleanRazorpayPaymentId);
    if (existingByPayId) {
      return {
        success: true,
        duplicate: true,
        message: `Payment ${cleanRazorpayPaymentId} is already linked to Order #${existingByPayId.id}.`,
        order: existingByPayId,
      };
    }
  }

  const cleanName = payload.name.trim();
  const cleanPhoneDigits = payload.phone.replace(/\D/g, '').slice(-10);
  const cleanAddress = payload.address.trim();
  const extractedPincode = extractPincodeFromAddress(cleanAddress);

  if (!cleanName || cleanName.length < 2 || !cleanAddress || payload.items.length === 0) {
    return { success: false, message: 'Please provide complete delivery details and cart items.' };
  }
  const isSuspendedCustomer = await checkUserBlockedFirestore(
    payload.userId || auth.currentUser?.uid,
    payload.email || auth.currentUser?.email || ''
  );
  if (isSuspendedCustomer) {
    return {
      success: false,
      message:
        'Your account is currently suspended by the administrator and cannot place new orders. Please contact support.',
    };
  }
  if (!isValidIndianMobile(cleanPhoneDigits)) {
    return {
      success: false,
      message: 'Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.',
    };
  }
  if (!isValidIndianPincodeFormat(extractedPincode)) {
    return {
      success: false,
      message:
        'Please include a valid 6-digit pincode in your delivery address (e.g., 100001).',
    };
  }

  const signedInUid = auth.currentUser?.uid;
  if (signedInUid && payload.userId !== signedInUid) {
    return {
      success: false,
      message: 'Order ownership mismatch. Please refresh your session and try again.',
    };
  }

  const rawDeliveryFee = Number(payload.deliveryFee ?? 0);
  const rawPlatformFee = Number(payload.platformFee ?? 10);
  const rawCouponDiscount = Number(payload.couponDiscount ?? 0);
  const rawCoinsDiscount = Number(payload.smartCoinsDiscount ?? payload.smartCoinsUsed ?? 0);
  if (
    !Number.isFinite(rawDeliveryFee) ||
    rawDeliveryFee < 0 ||
    !Number.isFinite(rawPlatformFee) ||
    rawPlatformFee < 0 ||
    !Number.isFinite(rawCouponDiscount) ||
    rawCouponDiscount < 0 ||
    !Number.isFinite(rawCoinsDiscount) ||
    rawCoinsDiscount < 0
  ) {
    return { success: false, message: 'Invalid checkout pricing values detected.' };
  }

  const isCodOrder = (payload.paymentMethod || 'Cash on Delivery').toLowerCase().includes('cash on delivery');
  const hasServerVerifiedProof =
    payload.paymentVerified === true &&
    payload.paymentStatus === 'PAID' &&
    RAZORPAY_PAYMENT_ID_REGEX.test(cleanRazorpayPaymentId) &&
    RAZORPAY_ORDER_ID_REGEX.test(cleanRazorpayOrderId) &&
    RAZORPAY_SIGNATURE_REGEX.test(cleanRazorpaySignature);
  const hasDirectLiveRazorpayProof =
    payload.paymentStatus === 'PAID' &&
    RAZORPAY_PAYMENT_ID_REGEX.test(cleanRazorpayPaymentId);

  if (!isCodOrder && !hasServerVerifiedProof && !hasDirectLiveRazorpayProof) {
    return {
      success: false,
      message:
        'Online payment was not completed or is missing a valid Razorpay Payment ID. Order cannot be marked PAID.',
    };
  }

  const isBlocked = await checkUserBlockedFirestore(payload.userId, payload.email);
  if (isBlocked) {
    return {
      success: false,
      message: 'Your account has been blocked by the administrator and cannot place orders.',
    };
  }

  for (const entry of payload.items) {
    const itemQty = Number(entry.quantity);
    const itemPrice = Number(entry.product.price);
    if (!Number.isFinite(itemQty) || itemQty <= 0 || !Number.isInteger(itemQty)) {
      return {
        success: false,
        message: `Invalid quantity selected for ${entry.product.name}. Quantity must be at least 1.`,
      };
    }
    if (!Number.isFinite(itemPrice) || itemPrice < 0) {
      return {
        success: false,
        message: `Invalid price detected for ${entry.product.name}.`,
      };
    }
    if (entry.product.stock <= 0 || entry.product.stock < itemQty) {
      return {
        success: false,
        message:
          entry.product.stock <= 0
            ? `${entry.product.name} is Out of Stock.`
            : `Only ${entry.product.stock} unit(s) left for ${entry.product.name}.`,
      };
    }
  }

  if (dedupeKey) inFlightOrderIdempotencyKeys.add(dedupeKey);
  if (cleanRazorpayPaymentId) inFlightOrderIdempotencyKeys.add(cleanRazorpayPaymentId);

  try {
    const orderNumber = Math.floor(100000 + (Date.now() % 900000));
    const nowIso = new Date().toISOString();
    let subtotal = 0;

    let mrpTotal = 0;
    const orderItems: OrderItem[] = payload.items.map((entry, idx) => {
      const qty = Math.max(1, Math.floor(Number(entry.quantity) || 1));
      const unitPrice = Math.max(0, Number(entry.product.price) || 0);
      const unitMrp = Math.max(unitPrice, Number(entry.product.mrp || unitPrice));
      subtotal += unitPrice * qty;
      mrpTotal += unitMrp * qty;
      const item: OrderItem = {
        id: idx + 1,
        order_id: orderNumber,
        product_id: entry.product.id,
        product_doc_id: entry.product.docId || String(entry.product.id),
        product_name: entry.product.name,
        product_image: entry.product.image,
        quantity: qty,
        price: unitPrice,
      };
      if (entry.selectedVariant && entry.selectedVariant.trim()) {
        item.selectedVariant = entry.selectedVariant.trim();
      }
      if (entry.product.sellerId) item.sellerId = entry.product.sellerId;
      if (entry.product.sellerEmail) item.sellerEmail = entry.product.sellerEmail.trim().toLowerCase();
      if (entry.product.sellerName) item.sellerName = entry.product.sellerName;
      return item;
    });

    const productDiscount = Math.max(0, mrpTotal - subtotal);
    const deliveryFee = Math.max(0, rawDeliveryFee);
    const platformFee = Math.max(0, rawPlatformFee);
    const couponDiscount = Math.max(0, Math.min(subtotal, rawCouponDiscount));
    const remainingAfterCoupon = Math.max(0, subtotal - couponDiscount);
    const smartCoinsDiscount = Math.max(
      0,
      Math.min(remainingAfterCoupon, Math.floor(rawCoinsDiscount))
    );
    const smartCoinsUsed = smartCoinsDiscount;
    const taxRatePercent = Math.min(28, Math.max(0, Number(payload.taxRatePercent ?? 0) || 0));
    const taxInclusive = payload.taxInclusive !== false;
    const taxAmount = Math.max(0, Math.round(Number(payload.taxAmount ?? 0) || 0));
    const exclusiveTaxAdd = !taxInclusive ? taxAmount : 0;
    const total = Math.max(
      0,
      subtotal - couponDiscount - smartCoinsDiscount + exclusiveTaxAdd + deliveryFee + platformFee
    );

    const sellerIds = Array.from(
      new Set(orderItems.map((it) => it.sellerId).filter((v): v is string => Boolean(v)))
    );
    const sellerEmails = Array.from(
      new Set(orderItems.map((it) => it.sellerEmail?.trim().toLowerCase()).filter((v): v is string => Boolean(v)))
    );

    const paymentMethod = payload.paymentMethod || 'Cash on Delivery';
    const resolvedPaymentStatus: PaymentStatus = isCodOrder
      ? 'COD'
      : hasServerVerifiedProof || hasDirectLiveRazorpayProof
      ? 'PAID'
      : 'PENDING';
    const orderDocRef = doc(collection(db, 'orders'));
    const formattedOrderNumber = `SB-${orderNumber}`;
    const deliveryOtp = generateDeliveryOtp();
    const pincode = extractedPincode;

    const warehouses = getCachedWarehousesLocal();
    const matchedHub =
      warehouses.find((w) => w.active && w.pincode === pincode) ||
      warehouses.find((w) => w.active && w.isDefault) ||
      warehouses[0] ||
      DEFAULT_WAREHOUSES[0];

    const resolvedUid = signedInUid || payload.userId;
    const addressSnapshot: OrderAddressSnapshot = payload.addressSnapshot || {
      name: cleanName,
      phone: cleanPhoneDigits,
      fullAddress: cleanAddress,
      pincode,
    };

    // Group items by seller for multi-seller suborders (1 suborder per seller)
    const sellerGroupsMap = new Map<
      string,
      { sellerId: string; sellerName: string; sellerEmail?: string; items: OrderItem[]; subtotal: number }
    >();
    orderItems.forEach((it) => {
      const sKey = (it.sellerId || 'smart-basket-store').trim();
      const existingGroup = sellerGroupsMap.get(sKey);
      const lineTotal = it.price * it.quantity;
      if (existingGroup) {
        existingGroup.items.push(it);
        existingGroup.subtotal += lineTotal;
      } else {
        sellerGroupsMap.set(sKey, {
          sellerId: sKey,
          sellerName: it.sellerName || 'Smart Basket Store',
          sellerEmail: it.sellerEmail,
          items: [it],
          subtotal: lineTotal,
        });
      }
    });

    const sellerDeliveryMap = new Map<string, number>();
    if (Array.isArray(payload.sellerDeliveryBreakdown)) {
      payload.sellerDeliveryBreakdown.forEach((b) => {
        sellerDeliveryMap.set(b.sellerId, Math.max(0, Number(b.deliveryCharge || 0)));
      });
    }

    const totalDiscountPool = couponDiscount + smartCoinsDiscount;
    const sellerGroups = Array.from(sellerGroupsMap.values());
    const subordersToCreate: OrderSuborder[] = sellerGroups.map((grp, grpIdx) => {
      const shareRatio = subtotal > 0 ? grp.subtotal / subtotal : 1 / Math.max(1, sellerGroups.length);
      const sellerDiscountShare = Math.round(totalDiscountPool * shareRatio);
      const sellerTaxShare = Math.round(taxAmount * shareRatio);
      const sellerDeliveryCharge = sellerDeliveryMap.has(grp.sellerId)
        ? sellerDeliveryMap.get(grp.sellerId)!
        : grpIdx === 0
        ? deliveryFee
        : 0;
      const sellerTotal = Math.max(
        0,
        grp.subtotal - sellerDiscountShare + (!taxInclusive ? sellerTaxShare : 0) + sellerDeliveryCharge
      );
      const subId = `sub_${orderDocRef.id}_${grpIdx + 1}`;
      return {
        id: subId,
        docId: subId,
        parentOrderDocId: orderDocRef.id,
        parentOrderId: orderNumber,
        parentOrderNumber: formattedOrderNumber,
        userId: resolvedUid,
        sellerId: grp.sellerId,
        sellerName: grp.sellerName,
        ...(grp.sellerEmail ? { sellerEmail: grp.sellerEmail } : {}),
        items: grp.items,
        subtotal: grp.subtotal,
        discountAmount: sellerDiscountShare,
        taxAmount: sellerTaxShare,
        deliveryCharge: sellerDeliveryCharge,
        totalAmount: sellerTotal,
        ...(payload.deliveryMethodId ? { deliveryMethodId: payload.deliveryMethodId } : {}),
        ...(payload.deliveryMethodLabel ? { deliveryMethodLabel: payload.deliveryMethodLabel } : {}),
        ...(payload.estimatedDeliveryWindow ? { estimatedDeliveryWindow: payload.estimatedDeliveryWindow } : {}),
        deliveryAddressSnapshot: {
          name: addressSnapshot.name,
          phone: addressSnapshot.phone,
          address: addressSnapshot.fullAddress,
          pincode: addressSnapshot.pincode,
          ...(addressSnapshot.label ? { label: addressSnapshot.label } : {}),
        },
        paymentMethod,
        paymentStatus: resolvedPaymentStatus,
        status: 'Confirmed' as const,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    });
    const suborderIds = subordersToCreate.map((s) => s.id);

    const orderPayload = {
      id: orderNumber,
      orderNumber: formattedOrderNumber,
      userId: resolvedUid,
      user_id: payload.numericUserId,
      name: cleanName,
      customerName: cleanName,
      phone: cleanPhoneDigits,
      email: payload.email.trim().toLowerCase(),
      customerEmail: payload.email.trim().toLowerCase(),
      address: cleanAddress,
      addressSnapshot,
      pincode,
      fulfilledWarehouseId: matchedHub.id,
      fulfilledWarehouseName: matchedHub.name,
      items: orderItems,
      sellerIds,
      sellerEmails,
      suborderIds,
      mrpTotal,
      productDiscount,
      subtotal,
      taxAmount,
      taxRatePercent,
      taxInclusive,
      deliveryFee,
      ...(payload.deliveryMethodId ? { deliveryMethodId: payload.deliveryMethodId } : {}),
      ...(payload.deliveryMethodLabel ? { deliveryMethodLabel: payload.deliveryMethodLabel } : {}),
      ...(payload.estimatedDeliveryWindow ? { estimatedDeliveryWindow: payload.estimatedDeliveryWindow } : {}),
      ...(Array.isArray(payload.sellerDeliveryBreakdown) && payload.sellerDeliveryBreakdown.length > 0
        ? { sellerDeliveryBreakdown: payload.sellerDeliveryBreakdown }
        : {}),
      platformFee,
      couponCode: (payload.couponCode || '').trim().toUpperCase(),
      couponDiscount,
      smartCoinsUsed,
      smartCoinsDiscount,
      coinsAwarded: false,
      total,
      total_amount: total,
      amount: total,
      method: paymentMethod,
      paymentMethod,
      paymentStatus: resolvedPaymentStatus,
      paymentVerified: !isCodOrder && hasServerVerifiedProof,
      ...(cleanRazorpayPaymentId
        ? {
            razorpayPaymentId: cleanRazorpayPaymentId,
            razorpay_payment_id: cleanRazorpayPaymentId,
          }
        : {}),
      ...(cleanRazorpayOrderId
        ? {
            razorpayOrderId: cleanRazorpayOrderId,
            razorpay_order_id: cleanRazorpayOrderId,
          }
        : {}),
      ...(cleanRazorpaySignature ? { razorpaySignature: cleanRazorpaySignature } : {}),
      ...(payload.paymentVerifiedAt ? { paymentVerifiedAt: payload.paymentVerifiedAt } : {}),
      ...(dedupeKey ? { idempotencyKey: dedupeKey } : {}),
      refundStatus: 'none' as PaymentRefundStatus,
      status: 'Confirmed' as const,
      confirmedAt: nowIso,
      stockDeducted: true,
      stockRestored: false,
      deliveryOtp,
      deliveryOtpVerified: false,
      timestamp: nowIso,
      createdAt: nowIso,
      created_at: nowIso,
    };

    // Aggregate requested quantities per Firestore product document
    const qtyByDocId = new Map<string, { product: Product; quantity: number }>();
    payload.items.forEach((entry) => {
      const docId = entry.product.docId || String(entry.product.id);
      const qty = Math.max(1, Math.floor(Number(entry.quantity) || 1));
      const existing = qtyByDocId.get(docId);
      qtyByDocId.set(docId, {
        product: entry.product,
        quantity: (existing?.quantity || 0) + qty,
      });
    });

    // Track products whose stock drops below LOW_STOCK_THRESHOLD (5) for seller in-app notifications
    let lowStockNotificationsToSend: {
      sellerId: string;
      productName: string;
      remainingStock: number;
    }[] = [];

    // Atomic Firestore Transaction: verify live inventory, lock & deduct stock + warehouseStock, and create order together
    await runTransaction(db, async (tx) => {
      lowStockNotificationsToSend = [];
      const entries = Array.from(qtyByDocId.entries());
      const snapshots = await Promise.all(
        entries.map(([prodDocId]) => tx.get(doc(db, 'products', prodDocId)))
      );

      // Verify exact real-time stock before performing any writes
      const nextStocks: {
        ref: ReturnType<typeof doc>;
        exists: boolean;
        nextStock: number;
        nextWhStock: Record<string, number>;
        product: Product;
      }[] = [];
      entries.forEach(([prodDocId, info], idx) => {
        const snap = snapshots[idx];
        const prodRef = doc(db, 'products', prodDocId);
        let liveStock = Math.max(0, Math.floor(Number(info.product.stock ?? 0)));
        let rawWh: unknown = info.product.warehouseStock;
        let prodPrimaryWh = info.product.primaryWarehouseId || DEFAULT_WAREHOUSE_HUB_ID;
        let liveSellerId = (info.product.sellerId || '').trim();
        if (snap.exists()) {
          const d = snap.data() as Record<string, unknown>;
          if (typeof d.stock === 'number' && Number.isFinite(d.stock)) {
            liveStock = Math.max(0, Math.floor(d.stock));
          }
          if (d.warehouseStock) rawWh = d.warehouseStock;
          if (typeof d.primaryWarehouseId === 'string' && d.primaryWarehouseId.trim()) {
            prodPrimaryWh = d.primaryWarehouseId.trim();
          }
          if (typeof d.sellerId === 'string' && d.sellerId.trim()) {
            liveSellerId = d.sellerId.trim();
          }
        }
        if (liveStock <= 0) {
          throw new Error(`INSUFFICIENT_STOCK:${info.product.name} just went Out of Stock.`);
        }
        if (liveStock < info.quantity) {
          throw new Error(
            `INSUFFICIENT_STOCK:Only ${liveStock} unit(s) of ${info.product.name} left in stock. Please reduce quantity.`
          );
        }

        // Reconcile per-warehouse stock deduction prioritizing matched hub, then primary hub, then any stocked hub
        const nextWhStock = normalizeWarehouseStockMap(rawWh, liveStock, prodPrimaryWh);
        let remainingToDeduct = info.quantity;
        const hubPriority = Array.from(
          new Set([matchedHub.id, prodPrimaryWh, DEFAULT_WAREHOUSE_HUB_ID, ...Object.keys(nextWhStock)])
        );
        for (const hubId of hubPriority) {
          if (remainingToDeduct <= 0) break;
          const avail = Math.max(0, Math.floor(Number(nextWhStock[hubId] || 0)));
          if (avail > 0) {
            const take = Math.min(avail, remainingToDeduct);
            nextWhStock[hubId] = avail - take;
            remainingToDeduct -= take;
          }
        }

        const computedNextStock = Math.max(0, liveStock - info.quantity);
        if (liveSellerId && computedNextStock < LOW_STOCK_THRESHOLD) {
          lowStockNotificationsToSend.push({
            sellerId: liveSellerId,
            productName: info.product.name,
            remainingStock: computedNextStock,
          });
        }

        nextStocks.push({
          ref: prodRef,
          exists: snap.exists(),
          nextStock: computedNextStock,
          nextWhStock,
          product: info.product,
        });
      });

      // Perform atomic stock + warehouseStock deductions + order creation inside same transaction
      nextStocks.forEach(({ ref, exists, nextStock, nextWhStock, product }) => {
        if (exists) {
          tx.update(ref, {
            stock: nextStock,
            warehouseStock: nextWhStock,
            updatedAt: nowIso,
          });
        } else {
          tx.set(
            ref,
            {
              id: product.id,
              cat_id: product.cat_id,
              name: product.name,
              description: product.description,
              price: product.price,
              mrp: product.mrp ?? null,
              stock: nextStock,
              warehouseStock: nextWhStock,
              primaryWarehouseId: product.primaryWarehouseId || DEFAULT_WAREHOUSE_HUB_ID,
              image: product.image,
              created_at: product.created_at,
              updatedAt: nowIso,
            },
            { merge: true }
          );
        }
      });

      tx.set(orderDocRef, orderPayload);
      subordersToCreate.forEach((suborder) => {
        tx.set(doc(db, 'suborders', suborder.id), suborder);
      });
    });

    // Clear both canonical carts/{uid} and legacy user_carts/{uid}
    if (resolvedUid) {
      const clearCartPayload = { items: [], abandoned: false, updatedAt: nowIso };
      setDoc(doc(db, 'carts', resolvedUid), clearCartPayload, { merge: true }).catch(() => {});
      setDoc(doc(db, 'user_carts', resolvedUid), clearCartPayload, { merge: true }).catch(() => {});
    }

    // Send automatic Low Stock Alert notifications to sellers whose items dropped below 5 units
    if (lowStockNotificationsToSend.length > 0) {
      lowStockNotificationsToSend.forEach((alert) => {
        createNotificationFirestore({
          userId: alert.sellerId,
          type: 'low_stock',
          title:
            alert.remainingStock === 0
              ? `Out of Stock Alert: ${alert.productName}`
              : `Low Stock Alert: ${alert.productName}`,
          body:
            alert.remainingStock === 0
              ? `Order #${orderNumber} exhausted "${alert.productName}" (0 units left). Please restock soon.`
              : `After Order #${orderNumber}, "${alert.productName}" has only ${alert.remainingStock} unit${alert.remainingStock === 1 ? '' : 's'} left (below ${LOW_STOCK_THRESHOLD}).`,
          orderId: orderNumber,
        }).catch(() => {});
      });
    }

    // Sync local cache immediately
    deductProductStockLocal(
      payload.items.map((entry) => ({
        product_id: entry.product.id,
        quantity: Math.max(1, Math.floor(Number(entry.quantity) || 1)),
      }))
    );

    // Track coupon usage count asynchronously across `coupons` and legacy `promo_codes`
    if (orderPayload.couponCode && couponDiscount > 0) {
      incrementPromoCodeUsageFirestore(orderPayload.couponCode, payload.userId).catch(() => {});
    }

    // Track real product order count asynchronously for Popularity sorting
    qtyByDocId.forEach((info, prodDocId) => {
      updateDoc(doc(db, 'products', prodDocId), {
        orderCount: increment(Math.max(1, info.quantity)),
        updatedAt: nowIso,
      }).catch(() => {});
    });

    // Deduct redeemed Smart Coins into Firestore wallet_transactions ledger
    if (smartCoinsUsed > 0 && payload.userId) {
      redeemSmartCoinsFirestore(payload.userId, smartCoinsUsed, orderNumber).catch(() => {});
    }

    if (payload.userId) {
      await setDoc(
        doc(db, 'users', payload.userId),
        {
          address: payload.address.trim(),
          phone: payload.phone.replace(/\D/g, '').slice(-10) || payload.phone.trim(),
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});
    }

    const createdOrder: Order = {
      ...orderPayload,
      docId: orderDocRef.id,
    };

    if (dedupeKey) completedOrderIdempotencyMap.set(dedupeKey, createdOrder);
    if (cleanRazorpayPaymentId) completedOrderIdempotencyMap.set(cleanRazorpayPaymentId, createdOrder);

    // Record customer-facing payment transaction in payments/{paymentId}
    await recordPaymentLedgerFirestore({
      paymentId: cleanRazorpayPaymentId || `cod_${orderNumber}_${orderDocRef.id.slice(0, 6)}`,
      userId: resolvedUid,
      userEmail: payload.email.trim().toLowerCase(),
      orderId: createdOrder.id,
      orderDocId: orderDocRef.id,
      razorpay_payment_id: cleanRazorpayPaymentId || undefined,
      razorpay_order_id: cleanRazorpayOrderId || undefined,
      razorpay_signature: cleanRazorpaySignature || undefined,
      amount: total,
      currency: 'INR',
      method: paymentMethod,
      status: isCodOrder ? 'COD' : hasServerVerifiedProof ? 'VERIFIED' : 'PAID',
      verificationMode: isCodOrder
        ? 'cod'
        : payload.verificationMode || (hasServerVerifiedProof ? 'server_hmac' : 'direct_live_spark'),
      idempotencyKey: dedupeKey || undefined,
      refundStatus: 'none',
      timestamp: nowIso,
    }).catch(() => {});

    if (payload.userId) {
      createNotificationFirestore({
        userId: payload.userId,
        type: 'order_placed',
        title: `Order #${createdOrder.id} Placed`,
        body: `Your Smart Basket order of ₹${createdOrder.total_amount.toLocaleString('en-IN')} is confirmed. Delivery OTP: ${createdOrder.deliveryOtp || ''}.`,
        orderId: createdOrder.id,
      }).catch(() => {});
    }

    return {
      success: true,
      message: `Order #${orderNumber} placed successfully!`,
      order: createdOrder,
    };
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('INSUFFICIENT_STOCK:')) {
      return {
        success: false,
        message: err.message.replace('INSUFFICIENT_STOCK:', '').trim(),
      };
    }
    return { success: false, message: getFirestoreErrorMessage(err) };
  } finally {
    if (dedupeKey) inFlightOrderIdempotencyKeys.delete(dedupeKey);
    if (cleanRazorpayPaymentId) inFlightOrderIdempotencyKeys.delete(cleanRazorpayPaymentId);
  }
}

export function subscribeCustomerOrdersFirestore(
  userMatcher: string | CustomerOrderMatcher,
  onData: (orders: Order[]) => void,
  onError?: (message: string) => void
): () => void {
  const matcher: CustomerOrderMatcher =
    typeof userMatcher === 'string' ? { uid: userMatcher } : userMatcher;

  const effectiveUid = String(auth.currentUser?.uid || matcher.uid || '').trim();
  if (!effectiveUid) {
    onData([]);
    return () => {};
  }

  // Strictly scoped to userId == request.auth.uid (never scans other users' orders)
  const scopedQuery = query(collection(db, 'orders'), where('userId', '==', effectiveUid));

  return onSnapshot(
    scopedQuery,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapOrderDoc(d.id, d.data() as Record<string, unknown>))
        .filter((order) => order.userId === effectiveUid)
        .sort((a, b) => getOrderCreatedTimeMs(b) - getOrderCreatedTimeMs(a));
      onData(list);
    },
    (err) => {
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

export function subscribeAllOrdersFirestore(
  onData: (orders: Order[]) => void,
  onError?: (message: string) => void
): () => void {
  return onSnapshot(
    collection(db, 'orders'),
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapOrderDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => getOrderCreatedTimeMs(b) - getOrderCreatedTimeMs(a));
      cacheOrdersLocal(list);
      onData(list);
    },
    (err) => {
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

function buildOrderStatusTimestampPatch(
  order: Order,
  status: Order['status'],
  nowIso: string
): Record<string, unknown> {
  const patch: Record<string, unknown> = {
    status,
    updatedAt: nowIso,
  };
  if (status === 'Confirmed' && !order.confirmedAt) patch.confirmedAt = nowIso;
  if (status === 'Processing' && !order.processingAt) patch.processingAt = nowIso;
  if (status === 'Packed' && !order.packedAt) patch.packedAt = nowIso;
  if ((status === 'Shipped' || status === 'Dispatched') && !order.shippedAt) patch.shippedAt = nowIso;
  if (status === 'Out for Delivery' && !order.deliveryOutForDeliveryAt) {
    patch.deliveryOutForDeliveryAt = nowIso;
  }
  if (status === 'Delivered' && !order.deliveredAt) patch.deliveredAt = nowIso;
  if (status === 'Return Approved' && !order.returnApprovedAt) patch.returnApprovedAt = nowIso;
  if (status === 'Refunded' && !order.refundedAt) patch.refundedAt = nowIso;
  if (status === 'Cancelled' && !order.cancelledAt) patch.cancelledAt = nowIso;
  return patch;
}

function notifyOrderStatusChangeFirestore(
  order: Order,
  status: OrderStatus,
  extra?: { trackingInfo?: string; cancelReason?: string; returnResolution?: 'Return' | 'Replace' }
): void {
  if (order.userId) {
    const notifType: AppNotificationType =
      status === 'Out for Delivery'
        ? 'out_for_delivery'
        : status === 'Delivered'
        ? 'delivered'
        : 'order_update';

    let body = `Order #${order.id} status updated to ${status}.`;
    switch (status) {
      case 'Pending':
        body = `Order #${order.id} is pending confirmation from Smart Basket.`;
        break;
      case 'Confirmed':
        body = `Order #${order.id} has been confirmed and queued for fulfillment.`;
        break;
      case 'Processing':
        body = `Seller is preparing and verifying items for Order #${order.id}.`;
        break;
      case 'Packed':
        body = `Order #${order.id} has been packed and is ready for dispatch from our Main Fulfillment Hub.`;
        break;
      case 'Shipped':
      case 'Dispatched':
        body = extra?.trackingInfo
          ? `Order #${order.id} has been shipped (${extra.trackingInfo}).`
          : `Order #${order.id} has been shipped and is on its way to your area.`;
        break;
      case 'Out for Delivery':
        body = `Your order #${order.id} is Out for Delivery! Keep your 4-digit OTP (${order.deliveryOtp || ''}) ready for doorstep handover.`;
        break;
      case 'Delivered':
        body = `Your order #${order.id} has been delivered. Smart Coins have been credited to your wallet!`;
        break;
      case 'Cancelled':
        body = extra?.cancelReason
          ? `Order #${order.id} was cancelled (${extra.cancelReason}).`
          : `Order #${order.id} has been cancelled.`;
        break;
      case 'Return Requested':
        body = `${extra?.returnResolution || 'Return'} request submitted for Order #${order.id}. Our team will review it within 24 hours.`;
        break;
      case 'Return Approved':
        body = `Your return/replacement for Order #${order.id} has been approved.`;
        break;
      case 'Refunded':
        body = `Refund for Order #${order.id} has been completed to your original payment source.`;
        break;
      default:
        break;
    }

    createNotificationFirestore({
      userId: order.userId,
      type: notifType,
      title: `Order #${order.id} — ${status}`,
      body,
      orderId: order.id,
    }).catch(() => {});
  }

  // Notify assigned Delivery Partner for Ready for Pickup and Order Cancelled
  const assignedRiderId = (order.deliveryBoyId || '').trim();
  if (assignedRiderId) {
    if (status === 'Packed') {
      createNotificationFirestore({
        userId: assignedRiderId,
        recipientId: assignedRiderId,
        recipientRole: 'rider',
        type: 'ready_for_pickup',
        title: `Order Ready for Pickup — #${order.id}`,
        body: `Order #${order.id} (${order.name}) is packed and ready for pickup. Tap to open Active Deliveries.`,
        orderId: order.id,
        urgent: true,
        deepLink: {
          route: 'rider_active',
          targetId: order.id,
          label: 'Open Active Delivery',
        },
        deterministicId: `rider_ready_pickup_${order.id}_${assignedRiderId}`,
      }).catch(() => {});
    } else if (status === 'Cancelled') {
      createNotificationFirestore({
        userId: assignedRiderId,
        recipientId: assignedRiderId,
        recipientRole: 'rider',
        type: 'order_cancelled',
        title: `Order Cancelled — #${order.id}`,
        body: extra?.cancelReason
          ? `Order #${order.id} (${order.name}) was cancelled (${extra.cancelReason}). Do not attempt delivery.`
          : `Order #${order.id} (${order.name}) has been cancelled. Do not attempt delivery.`,
        orderId: order.id,
        urgent: true,
        deepLink: {
          route: 'rider_active',
          targetId: order.id,
          label: 'Open Active Deliveries',
        },
        deterministicId: `rider_cancelled_${order.id}_${assignedRiderId}`,
      }).catch(() => {});
    }
  }
}

function buildAppendedOrderActivity(
  order: Order,
  entry: OrderActivityEntry
): OrderActivityEntry[] {
  const existing = Array.isArray(order.activityHistory) ? order.activityHistory : [];
  const cleanEntry: OrderActivityEntry = {
    status: entry.status,
    label: entry.label,
    timestamp: entry.timestamp,
    actor: entry.actor,
    actorRole: entry.actorRole,
    ...(entry.previousStatus ? { previousStatus: entry.previousStatus } : {}),
    ...(entry.note ? { note: entry.note } : {}),
  };
  return [...existing, cleanEntry].slice(-50);
}

export async function updateOrderStatusFirestore(
  order: Order,
  status: Order['status'],
  extra?: {
    cancelReason?: string;
    isAdminAction?: boolean;
    actor?: string;
    actorRole?: OrderActivityEntry['actorRole'];
    activityLabel?: string;
    activityNote?: string;
    markSellerAccepted?: boolean;
    rejectedBySeller?: boolean;
  }
): Promise<{ success: boolean; message: string; activityEntry?: OrderActivityEntry }> {
  const prevStatus = order.status;
  const nowIso = new Date().toISOString();
  const resolvedActorRole: OrderActivityEntry['actorRole'] =
    extra?.actorRole || (extra?.isAdminAction ? 'admin' : 'system');
  const resolvedActor =
    (extra?.actor || auth.currentUser?.email || (extra?.isAdminAction ? 'Master Admin' : 'Smart Basket')).trim();
  const resolvedLabel =
    extra?.activityLabel ||
    (extra?.markSellerAccepted && status === 'Confirmed'
      ? 'Accepted'
      : extra?.rejectedBySeller && status === 'Cancelled'
      ? 'Rejected by Seller'
      : status === 'Packed'
      ? 'Ready for Pickup'
      : getOrderStatusLabel(status));
  const resolvedNote = (extra?.activityNote || extra?.cancelReason || '').trim() || undefined;

  const activityEntry: OrderActivityEntry = {
    status,
    label: resolvedLabel,
    previousStatus: prevStatus,
    timestamp: nowIso,
    actor: resolvedActor,
    actorRole: resolvedActorRole,
    ...(resolvedNote ? { note: resolvedNote } : {}),
  };

  // Always sync localStore immediately as well
  updateOrderStatusLocal(order.id, status, {
    cancelReason: extra?.cancelReason,
    markSellerAccepted: extra?.markSellerAccepted,
    rejectedBySeller: extra?.rejectedBySeller,
    rejectedBy: extra?.rejectedBySeller ? resolvedActor : undefined,
    activityEntry,
  });

  const willRestoreStock = shouldRestoreStockOnTransition(prevStatus, status, order.stockRestored);

  const docId = order.docId;
  if (!docId) {
    if (willRestoreStock) {
      await restoreOrderStockFirestore(order);
    }
    if (extra?.isAdminAction && (status === 'Cancelled' || status === 'Refunded')) {
      logAdminActivityFirestore({
        action: status === 'Cancelled' ? 'order_cancelled' : 'order_refunded',
        category: 'order',
        targetId: String(order.id),
        summary:
          status === 'Cancelled'
            ? `Order #${order.id} (${order.name}, ₹${order.total_amount}) cancelled by admin${extra?.cancelReason ? ` — ${extra.cancelReason}` : ''}.`
            : `Order #${order.id} (${order.name}, ₹${order.total_amount}) marked Refunded by admin.`,
      }).catch(() => {});
    }
    return {
      success: true,
      message: `Order #${order.id} updated to ${resolvedLabel}.`,
      activityEntry,
    };
  }
  try {
    const patch = buildOrderStatusTimestampPatch(order, status, nowIso);
    patch.activityHistory = buildAppendedOrderActivity(order, activityEntry);
    if (extra?.markSellerAccepted && !order.sellerAcceptedAt) {
      patch.sellerAcceptedAt = nowIso;
    }
    if (status === 'Processing' && !order.sellerAcceptedAt) {
      patch.sellerAcceptedAt = nowIso;
    }
    if (status === 'Packed') {
      if (!order.sellerAcceptedAt) patch.sellerAcceptedAt = nowIso;
      if (!order.readyForPickupAt) patch.readyForPickupAt = nowIso;
    }
    if (status === 'Cancelled') {
      if (extra?.cancelReason) patch.cancelReason = extra.cancelReason.trim();
      if (extra?.rejectedBySeller) {
        patch.rejectedBySeller = true;
        patch.rejectedBy = resolvedActor;
      }
    }
    if (
      (resolvedActorRole === 'admin' || resolvedActorRole === 'rider') &&
      (status === 'Shipped' || status === 'Out for Delivery' || status === 'Delivered')
    ) {
      const dlvEvent: DeliveryActivityEventType =
        status === 'Delivered'
          ? 'delivered'
          : status === 'Out for Delivery'
          ? 'out_for_delivery'
          : 'in_transit';
      patch.deliveryActivityHistory = buildAppendedDeliveryActivity(order, {
        event: dlvEvent,
        label:
          status === 'Delivered'
            ? 'Order Delivered'
            : status === 'Out for Delivery'
            ? 'Out for Delivery'
            : 'In Transit / Shipped',
        timestamp: nowIso,
        actor: resolvedActor,
        actorRole: resolvedActorRole,
        ...(order.providerName || order.courierName
          ? { providerName: order.providerName || order.courierName }
          : {}),
        ...(order.bookingId ? { bookingId: order.bookingId } : {}),
        ...(order.trackingId ? { trackingId: order.trackingId } : {}),
        ...(resolvedNote ? { note: resolvedNote } : {}),
      });
    }
    await updateDoc(doc(db, 'orders', docId), patch);

    // Sync linked structured return_requests document if present
    if (order.returnRequestId && (status === 'Return Approved' || status === 'Refunded')) {
      setDoc(
        doc(db, 'return_requests', order.returnRequestId),
        {
          status: status === 'Refunded' ? 'Refunded' : 'Approved',
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});
    }

    if (willRestoreStock) {
      await restoreOrderStockFirestore(order);
    }

    if (status === 'Delivered' && !order.coinsAwarded && order.userId) {
      awardOrderSmartCoinsFirestore(order).catch(() => {});
    }

    notifyOrderStatusChangeFirestore(order, status, { cancelReason: extra?.cancelReason });

    if (extra?.isAdminAction && (status === 'Cancelled' || status === 'Refunded')) {
      logAdminActivityFirestore({
        action: status === 'Cancelled' ? 'order_cancelled' : 'order_refunded',
        category: 'order',
        targetId: String(order.id),
        summary:
          status === 'Cancelled'
            ? `Order #${order.id} (${order.name}, ₹${order.total_amount}) cancelled by admin${extra?.cancelReason ? ` — ${extra.cancelReason}` : ''}.`
            : `Order #${order.id} (${order.name}, ₹${order.total_amount}) marked Refunded by admin.`,
      }).catch(() => {});
    }

    return {
      success: true,
      message: willRestoreStock
        ? `Order #${order.id} updated to ${resolvedLabel} and inventory restored automatically.`
        : `Order #${order.id} updated to ${resolvedLabel}.`,
      activityEntry,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function updateOrderTrackingFirestore(
  order: Order,
  payload: {
    status: OrderStatus;
    courierName?: string;
    trackingId?: string;
    trackingUrl?: string;
    trackingNote?: string;
    isAdminAction?: boolean;
    actor?: string;
    actorRole?: OrderActivityEntry['actorRole'];
  }
): Promise<{ success: boolean; message: string; activityEntry?: OrderActivityEntry }> {
  const prevStatus = order.status;
  const nowIso = new Date().toISOString();
  const cleanCourier = (payload.courierName || '').trim();
  const cleanTrackingId = (payload.trackingId || '').trim();
  const cleanTrackingUrl = (payload.trackingUrl || '').trim();
  const cleanTrackingNote = (payload.trackingNote || '').trim();
  const willRestoreStock = shouldRestoreStockOnTransition(prevStatus, payload.status, order.stockRestored);

  const resolvedActorRole: OrderActivityEntry['actorRole'] =
    payload.actorRole || (payload.isAdminAction ? 'admin' : 'seller');
  const resolvedActor =
    (payload.actor || auth.currentUser?.email || (payload.isAdminAction ? 'Master Admin' : 'Seller')).trim();
  const trackingSummary = [
    cleanCourier,
    cleanTrackingId ? `AWB ${cleanTrackingId}` : '',
    cleanTrackingNote,
  ]
    .filter(Boolean)
    .join(' · ');
  const activityEntry: OrderActivityEntry = {
    status: payload.status,
    label:
      payload.status === 'Packed'
        ? 'Ready for Pickup'
        : payload.status === 'Confirmed'
        ? 'Accepted'
        : getOrderStatusLabel(payload.status),
    previousStatus: prevStatus,
    timestamp: nowIso,
    actor: resolvedActor,
    actorRole: resolvedActorRole,
    ...(trackingSummary ? { note: trackingSummary } : {}),
  };

  // Always sync localStore immediately
  updateOrderTrackingLocal(order.id, {
    status: payload.status,
    courierName: cleanCourier,
    trackingId: cleanTrackingId,
    trackingUrl: cleanTrackingUrl,
    trackingNote: cleanTrackingNote,
    activityEntry,
  });

  const docId = order.docId;
  if (!docId) {
    if (willRestoreStock) {
      await restoreOrderStockFirestore(order);
    }
    if (payload.isAdminAction && (payload.status === 'Cancelled' || payload.status === 'Refunded')) {
      logAdminActivityFirestore({
        action: payload.status === 'Cancelled' ? 'order_cancelled' : 'order_refunded',
        category: 'order',
        targetId: String(order.id),
        summary:
          payload.status === 'Cancelled'
            ? `Order #${order.id} (${order.name}, ₹${order.total_amount}) cancelled via tracking update.`
            : `Order #${order.id} (${order.name}, ₹${order.total_amount}) marked Refunded via tracking update.`,
      }).catch(() => {});
    }
    return { success: true, message: `Live tracking updated for Order #${order.id}.`, activityEntry };
  }
  try {
    const patch = buildOrderStatusTimestampPatch(order, payload.status, nowIso);
    patch.activityHistory = buildAppendedOrderActivity(order, activityEntry);
    if (payload.status === 'Packed' && !order.readyForPickupAt) {
      patch.readyForPickupAt = nowIso;
    }
    await updateDoc(doc(db, 'orders', docId), {
      ...patch,
      courierName: cleanCourier,
      trackingId: cleanTrackingId,
      trackingUrl: cleanTrackingUrl,
      trackingNote: cleanTrackingNote,
    });
    if (order.returnRequestId && (payload.status === 'Return Approved' || payload.status === 'Refunded')) {
      setDoc(
        doc(db, 'return_requests', order.returnRequestId),
        {
          status: payload.status === 'Refunded' ? 'Refunded' : 'Approved',
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});
    }
    if (willRestoreStock) {
      await restoreOrderStockFirestore(order);
    }
    if (payload.status === 'Delivered' && !order.coinsAwarded && order.userId) {
      awardOrderSmartCoinsFirestore(order).catch(() => {});
    }
    if (prevStatus !== payload.status || cleanTrackingId) {
      const trackingInfo = [cleanCourier, cleanTrackingId ? `AWB ${cleanTrackingId}` : '']
        .filter(Boolean)
        .join(' · ');
      notifyOrderStatusChangeFirestore(order, payload.status, { trackingInfo });
    }
    if (payload.isAdminAction && (payload.status === 'Cancelled' || payload.status === 'Refunded')) {
      logAdminActivityFirestore({
        action: payload.status === 'Cancelled' ? 'order_cancelled' : 'order_refunded',
        category: 'order',
        targetId: String(order.id),
        summary:
          payload.status === 'Cancelled'
            ? `Order #${order.id} (${order.name}, ₹${order.total_amount}) cancelled via tracking update.`
            : `Order #${order.id} (${order.name}, ₹${order.total_amount}) marked Refunded via tracking update.`,
      }).catch(() => {});
    }
    return {
      success: true,
      message: willRestoreStock
        ? `Order #${order.id} updated to ${payload.status} and inventory restored.`
        : `Live tracking updated for Order #${order.id}.`,
      activityEntry,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function requestOrderReturnFirestore(
  order: Order,
  payload: {
    returnReason: string;
    returnResolution?: 'Return' | 'Replace';
    returnProofPhoto?: string;
  }
): Promise<{ success: boolean; message: string; returnRequestId?: string }> {
  const cleanReason = payload.returnReason.trim();
  if (!cleanReason) {
    return { success: false, message: 'Please select a reason for your return or replacement request.' };
  }
  const win = getReturnWindowInfo(order);
  if (!win.eligible) {
    return {
      success: false,
      message: 'This order is outside the 7-day post-delivery return window.',
    };
  }
  const resolution = payload.returnResolution || 'Return';
  const nowIso = new Date().toISOString();
  const returnRequestId = `RET-${order.id}-${Date.now().toString(36).toUpperCase()}`;
  const cleanPhoto = (payload.returnProofPhoto || '').trim();

  // Always update localStore immediately
  requestOrderReturnLocal(order.id, {
    returnReason: cleanReason,
    returnResolution: resolution,
    returnProofPhoto: cleanPhoto || undefined,
    returnRequestId,
  });

  const docId = order.docId;
  if (!docId) {
    return {
      success: true,
      returnRequestId,
      message: `${resolution} request submitted for Order #${order.id}. Admin/Seller will review it within 24 hours.`,
    };
  }
  try {
    const orderPatch: Record<string, unknown> = {
      status: 'Return Requested',
      returnReason: cleanReason,
      returnResolution: resolution,
      returnRequestedAt: nowIso,
      returnRequestId,
      updatedAt: nowIso,
    };
    if (cleanPhoto) {
      orderPatch.returnProofPhoto = cleanPhoto;
    }

    await updateDoc(doc(db, 'orders', docId), orderPatch);

    // Restore item inventory cleanly (idempotent via stockRestored flag)
    await restoreOrderStockFirestore(order).catch(() => {});

    // Create structured return request record in Firestore `return_requests` collection
    await setDoc(doc(db, 'return_requests', returnRequestId), {
      id: returnRequestId,
      orderId: order.id,
      orderDocId: docId,
      userId: order.userId || String(order.user_id),
      customerName: order.name,
      customerPhone: order.phone,
      resolution,
      reason: cleanReason,
      proofPhoto: cleanPhoto || null,
      status: 'Pending',
      sellerIds: order.sellerIds || [],
      sellerEmails: order.sellerEmails || [],
      items: order.items,
      totalAmount: Number(order.total_amount ?? order.total ?? 0),
      created_at: nowIso,
      updatedAt: nowIso,
    }).catch(() => {});

    notifyOrderStatusChangeFirestore(order, 'Return Requested', { returnResolution: resolution });

    return {
      success: true,
      returnRequestId,
      message: `${resolution} request #${returnRequestId} submitted for Order #${order.id} and item stock restored. Admin/Seller will review it within 24 hours.`,
    };
  } catch (err) {
    return {
      success: true,
      returnRequestId,
      message: `${resolution} request saved locally for Order #${order.id} (${getFirestoreErrorMessage(err)}).`,
    };
  }
}

export async function cancelOrderFirestore(
  order: Order,
  cancelReason?: string
): Promise<{ success: boolean; message: string }> {
  if (!isOrderCancellable(order)) {
    return {
      success: false,
      message: 'Orders that have already been Shipped, Out for Delivery, or Delivered cannot be cancelled.',
    };
  }
  const cleanReason = (cancelReason || '').trim() || 'Cancelled by customer';
  const res = await updateOrderStatusFirestore(order, 'Cancelled', { cancelReason: cleanReason });
  if (!res.success) return res;
  return {
    success: true,
    message: `Order #${order.id} cancelled (${cleanReason}) and item stock restored.`,
  };
}

export interface PublicSellerDirectoryItem {
  id: string;
  uid?: string;
  docId?: string;
  storeName: string;
  city?: string;
  shopLogo?: string;
  productCategories?: string[];
  status: SellerStatus;
  updatedAt?: string;
}

export function subscribePublicSellersFirestore(
  onData: (sellers: PublicSellerDirectoryItem[]) => void
): () => void {
  return onSnapshot(
    collection(db, 'public_sellers'),
    (snapshot) => {
      const list: PublicSellerDirectoryItem[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: typeof data.id === 'string' && data.id.trim() ? data.id.trim() : d.id,
          uid: typeof data.uid === 'string' && data.uid.trim() ? data.uid.trim() : d.id,
          docId: d.id,
          storeName: String(data.storeName || 'Seller Store'),
          city: typeof data.city === 'string' ? data.city : undefined,
          shopLogo: typeof data.shopLogo === 'string' ? data.shopLogo : undefined,
          productCategories: Array.isArray(data.productCategories)
            ? data.productCategories.map((c) => String(c || '').trim()).filter(Boolean)
            : [],
          status: normalizeSellerStatus(typeof data.status === 'string' ? data.status : 'approved'),
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
        };
      });
      onData(list);
    },
    () => {
      // Fall back silently to local cached sellers if public_sellers hasn't been initialized yet
      const localFallback: PublicSellerDirectoryItem[] = getStoredSellersLocal().map((s) => ({
        id: s.id,
        uid: s.uid,
        docId: s.docId || s.uid || s.id,
        storeName: s.storeName,
        city: s.city,
        shopLogo: s.shopLogo,
        productCategories: s.productCategories,
        status: normalizeSellerStatus(s.status),
        updatedAt: s.updatedAt,
      }));
      onData(localFallback);
    }
  );
}

export function subscribeAllSellersFirestore(
  onData: (sellers: SellerProfile[]) => void,
  onError?: (message: string) => void
): () => void {
  // Firestore is authoritative; localStorage is only used as offline fallback
  return onSnapshot(
    collection(db, 'sellers'),
    (snapshot) => {
      const fsList = snapshot.docs
        .map((d) => mapSellerDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      cacheSellersLocal(fsList);
      onData(fsList);
    },
    (err) => {
      const fallback = getStoredSellersLocal();
      if (fallback.length > 0) {
        onData(fallback);
      }
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

export async function updateSellerStatusFirestore(
  seller: SellerProfile,
  status: SellerStatus,
  options?: { rejectionReason?: string; isReactivate?: boolean }
): Promise<{ success: boolean; message: string }> {
  const callerEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  if (!callerEmail || callerEmail !== PRIMARY_STORE_OWNER_EMAIL) {
    return {
      success: false,
      message: `Access denied: Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can approve, reject, suspend, or reactivate sellers.`,
    };
  }

  const cleanReason = (options?.rejectionReason || '').trim();
  const identifier = seller.docId || seller.uid || seller.id || seller.email;
  const docId = seller.docId || seller.uid || seller.id;
  const nowIso = new Date().toISOString();

  const statusLabel =
    status === 'approved'
      ? options?.isReactivate
        ? 'Reactivated & Approved'
        : 'Approved'
      : status === 'rejected'
      ? 'Rejected'
      : status === 'suspended'
      ? 'Suspended'
      : 'Pending';

  if (!docId) {
    updateSellerStatusLocal(identifier, status, cleanReason);
    return { success: true, message: `${seller.storeName} marked as ${statusLabel}.` };
  }

  try {
    const patch: Record<string, unknown> = {
      status,
      updatedAt: nowIso,
      reviewedBy: callerEmail,
      reviewedAt: nowIso,
      statusUpdatedBy: callerEmail,
      statusUpdatedAt: nowIso,
    };
    if (status === 'rejected') {
      patch.rejectionReason = cleanReason;
    } else if (status === 'approved') {
      patch.rejectionReason = '';
      patch.approvedAt = nowIso;
    } else if (status === 'suspended') {
      patch.suspendedAt = nowIso;
      if (cleanReason) patch.rejectionReason = cleanReason;
    }

    await setDoc(doc(db, 'sellers', docId), patch, { merge: true });
    // Keep privacy-safe public_sellers storefront directory synced (contains ZERO private contact details)
    await setDoc(
      doc(db, 'public_sellers', docId),
      {
        id: docId,
        uid: seller.uid || docId,
        storeName: seller.storeName,
        city: seller.city || 'Delhi',
        shopLogo: seller.shopLogo || '',
        productCategories: Array.isArray(seller.productCategories) ? seller.productCategories : [],
        status,
        updatedAt: nowIso,
      },
      { merge: true }
    ).catch(() => {});
    updateSellerStatusLocal(identifier, status, cleanReason);

    const appIdRef = seller.applicationId ? ` [${seller.applicationId}]` : '';
    const auditAction: AdminAuditAction =
      status === 'approved'
        ? options?.isReactivate
          ? 'seller_reactivated'
          : 'seller_approved'
        : status === 'rejected'
        ? 'seller_rejected'
        : status === 'suspended'
        ? 'seller_suspended'
        : 'seller_approved';
    logAdminActivityFirestore({
      action: auditAction,
      category: 'seller',
      targetId: docId,
      summary: `Seller "${seller.storeName}"${appIdRef} (${seller.email}) marked ${statusLabel}${
        cleanReason ? ` — ${cleanReason}` : ''
      }.`,
    }).catch(() => {});

    // Send real-time in-app notification (`notifications` collection) to the seller
    const targetSellerUid = (seller.uid || seller.docId || seller.id || '').trim();
    if (targetSellerUid) {
      const notifBody =
        status === 'approved'
          ? options?.isReactivate
            ? `Your store "${seller.storeName}"${appIdRef} has been reactivated by Smart Basket Master Admin. Your products are live again.`
            : `Congratulations! Your seller application "${seller.storeName}"${appIdRef} has been approved by Smart Basket Master Admin. Your Seller Dashboard and Product Upload are now unlocked.`
          : status === 'rejected'
          ? `Your seller application "${seller.storeName}"${appIdRef} was rejected.${cleanReason ? ` Reason: ${cleanReason}` : ''} Update your store details and resubmit for review.`
          : status === 'suspended'
          ? `Your store "${seller.storeName}"${appIdRef} has been suspended by Master Admin.${cleanReason ? ` Note: ${cleanReason}` : ''} Active product listing is paused until reactivated.`
          : `Your store "${seller.storeName}"${appIdRef} status has been set to Pending Approval.`;

      await createNotificationFirestore({
        userId: targetSellerUid,
        type: 'seller_status',
        title: `Seller Application ${statusLabel}`,
        body: notifBody,
      }).catch(() => {});
    }

    if (status !== 'pending') {
      void markNotificationReadFirestore(buildAdminSellerVerificationAlertId(docId));
    }

    return {
      success: true,
      message: `${seller.storeName}${appIdRef} is now ${statusLabel}, and an in-app notification has been sent to the seller.`,
    };
  } catch (err) {
    return {
      success: false,
      message: getFirestoreErrorMessage(err),
    };
  }
}

export async function updateSellerCommissionFirestore(
  seller: SellerProfile,
  commissionPercent: number | null
): Promise<{ success: boolean; message: string; seller?: SellerProfile }> {
  const callerEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  if (callerEmail && callerEmail !== PRIMARY_STORE_OWNER_EMAIL) {
    return {
      success: false,
      message: `Access denied: Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can change seller commission rates.`,
    };
  }

  const cleanPct =
    commissionPercent === null ? null : sanitizeCommissionPercent(commissionPercent, 0);
  const identifier = seller.docId || seller.uid || seller.id || seller.email;
  const docId = seller.docId || seller.uid || seller.id;
  const nowIso = new Date().toISOString();

  const localRes = updateSellerCommissionLocal(identifier, cleanPct);
  const updatedSeller: SellerProfile = localRes.seller || {
    ...seller,
    commissionPercent: cleanPct,
  };

  if (docId) {
    try {
      await setDoc(
        doc(db, 'sellers', docId),
        {
          commissionPercent: cleanPct,
          commissionUpdatedBy: callerEmail || PRIMARY_STORE_OWNER_EMAIL,
          commissionUpdatedAt: nowIso,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    } catch (err) {
      return {
        success: false,
        message: getFirestoreErrorMessage(err),
      };
    }
  }

  const targetSellerUid = (seller.uid || seller.docId || seller.id || '').trim();
  if (targetSellerUid) {
    createNotificationFirestore({
      userId: targetSellerUid,
      type: 'seller_status',
      title: 'Platform Commission Updated',
      body:
        cleanPct === null
          ? `Your store "${seller.storeName}" now uses Smart Basket's global platform commission rate.`
          : `Master Admin updated "${seller.storeName}" platform commission rate to ${cleanPct}% on delivered orders.`,
    }).catch(() => {});
  }

  logAdminActivityFirestore({
    action: 'commission_updated',
    category: 'seller',
    targetId: docId || seller.email,
    summary:
      cleanPct === null
        ? `Cleared custom commission override for "${seller.storeName}" (reverted to category/global rate).`
        : `Set custom seller commission for "${seller.storeName}" to ${cleanPct}%.`,
  }).catch(() => {});

  return {
    success: true,
    seller: updatedSeller,
    message:
      cleanPct === null
        ? `${seller.storeName} reverted to category/global platform commission %.`
        : `${seller.storeName} commission set to ${cleanPct}%.`,
  };
}

export async function saveGlobalCommissionFirestore(
  commissionPercent: number
): Promise<{ success: boolean; message: string; settings: StoreSettings }> {
  const callerEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  const current = getStoreSettingsLocal();
  if (callerEmail && callerEmail !== PRIMARY_STORE_OWNER_EMAIL) {
    return {
      success: false,
      settings: current,
      message: `Access denied: Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can update the global platform commission %.`,
    };
  }

  const cleanPct = sanitizeCommissionPercent(commissionPercent, DEFAULT_SELLER_COMMISSION_PERCENT);
  const nowIso = new Date().toISOString();
  const nextSettings: StoreSettings = {
    ...current,
    defaultSellerCommissionPercent: cleanPct,
    updatedAt: nowIso,
  };
  saveStoreSettingsLocal(nextSettings);

  try {
    await setDoc(
      doc(db, 'settings', 'store'),
      {
        defaultSellerCommissionPercent: cleanPct,
        commissionUpdatedBy: callerEmail || PRIMARY_STORE_OWNER_EMAIL,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    logAdminActivityFirestore({
      action: 'commission_updated',
      category: 'settings',
      targetId: 'settings/store',
      summary: `Global seller platform commission updated to ${cleanPct}%.`,
    }).catch(() => {});
    return {
      success: true,
      settings: nextSettings,
      message: `Global platform commission updated to ${cleanPct}% across all sellers using default rate.`,
    };
  } catch (err) {
    return {
      success: false,
      settings: nextSettings,
      message: getFirestoreErrorMessage(err),
    };
  }
}

export async function saveCategoryCommissionsFirestore(
  categoryCommissions: Record<string, number>,
  categories: Category[] = []
): Promise<{ success: boolean; message: string; settings: StoreSettings }> {
  const callerEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  const current = getStoreSettingsLocal();
  if (callerEmail && callerEmail !== PRIMARY_STORE_OWNER_EMAIL) {
    return {
      success: false,
      settings: current,
      message: `Access denied: Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can update category-wise commission rates.`,
    };
  }

  const cleanMap = sanitizeCategoryCommissions(categoryCommissions);
  const nowIso = new Date().toISOString();
  const nextSettings: StoreSettings = {
    ...current,
    categoryCommissions: cleanMap,
    updatedAt: nowIso,
  };
  saveStoreSettingsLocal(nextSettings);

  const catNameById = new Map(categories.map((c) => [String(c.id), c.name]));
  const summaryParts = Object.entries(cleanMap).map(
    ([key, pct]) => `${catNameById.get(key) || key}: ${pct}%`
  );
  const ratesSummary =
    summaryParts.length > 0
      ? summaryParts.slice(0, 8).join(', ') +
        (summaryParts.length > 8 ? ` (+${summaryParts.length - 8} more)` : '')
      : 'Cleared all category overrides (inheriting global default)';

  try {
    await setDoc(
      doc(db, 'settings', 'store'),
      {
        categoryCommissions: cleanMap,
        commissionUpdatedBy: callerEmail || PRIMARY_STORE_OWNER_EMAIL,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    logAdminActivityFirestore({
      action: 'commission_updated',
      category: 'settings',
      targetId: 'settings/store',
      summary: `Updated category-wise commission rates — ${ratesSummary}.`,
    }).catch(() => {});
    return {
      success: true,
      settings: nextSettings,
      message:
        summaryParts.length > 0
          ? `Saved ${summaryParts.length} category-wise commission rate${summaryParts.length === 1 ? '' : 's'} to Firestore.`
          : 'Cleared category-wise overrides. All categories now inherit the global commission rate.',
    };
  } catch (err) {
    return {
      success: false,
      settings: nextSettings,
      message: getFirestoreErrorMessage(err),
    };
  }
}

export async function recordAdminDisputeInvestigationFirestore(params: {
  order: Order;
  resolutionNote: string;
  actionTaken: 'note_logged' | 'approve_return' | 'mark_refunded' | 'cancel_order' | 'resolve_dispute';
  adminActor?: string;
}): Promise<{ success: boolean; message: string; activityEntry?: OrderActivityEntry }> {
  const cleanNote = params.resolutionNote.trim();
  if (cleanNote.length < 4) {
    return {
      success: false,
      message: 'Please enter an investigation note (at least 4 characters).',
    };
  }

  const actor = (
    params.adminActor ||
    auth.currentUser?.email ||
    PRIMARY_STORE_OWNER_EMAIL
  ).trim();
  const nowIso = new Date().toISOString();

  if (params.actionTaken === 'approve_return') {
    const res = await updateOrderStatusFirestore(params.order, 'Return Approved', {
      isAdminAction: true,
      actor,
      actorRole: 'admin',
      activityLabel: 'Dispute Investigated — Return Approved',
      activityNote: cleanNote,
    });
    logAdminActivityFirestore({
      action: 'dispute_investigated',
      category: 'order',
      targetId: String(params.order.id),
      summary: `Dispute investigated on Order #${params.order.id} (${params.order.name}) — Return Approved. Note: ${cleanNote}`,
    }).catch(() => {});
    return res;
  }

  if (params.actionTaken === 'mark_refunded') {
    const res = await updateOrderStatusFirestore(params.order, 'Refunded', {
      isAdminAction: true,
      actor,
      actorRole: 'admin',
      activityLabel: 'Dispute Investigated — Refunded',
      activityNote: cleanNote,
    });
    logAdminActivityFirestore({
      action: 'dispute_investigated',
      category: 'order',
      targetId: String(params.order.id),
      summary: `Dispute investigated on Order #${params.order.id} (${params.order.name}) — Marked Refunded. Note: ${cleanNote}`,
    }).catch(() => {});
    return res;
  }

  if (params.actionTaken === 'cancel_order') {
    const res = await updateOrderStatusFirestore(params.order, 'Cancelled', {
      isAdminAction: true,
      cancelReason: cleanNote,
      actor,
      actorRole: 'admin',
      activityLabel: 'Dispute Investigated — Order Cancelled',
      activityNote: cleanNote,
    });
    logAdminActivityFirestore({
      action: 'dispute_investigated',
      category: 'order',
      targetId: String(params.order.id),
      summary: `Dispute investigated on Order #${params.order.id} (${params.order.name}) — Order Cancelled. Note: ${cleanNote}`,
    }).catch(() => {});
    return res;
  }

  // Note-only / dispute resolution without altering current fulfillment status
  const label =
    params.actionTaken === 'resolve_dispute'
      ? 'Dispute Resolved by Admin'
      : 'Admin Dispute Investigation Note';
  const entry: OrderActivityEntry = {
    status: params.order.status,
    label,
    previousStatus: params.order.status,
    timestamp: nowIso,
    actor,
    actorRole: 'admin',
    note: cleanNote,
  };

  updateOrderStatusLocal(params.order.id, params.order.status, {
    activityEntry: entry,
  });

  if (params.order.docId) {
    try {
      await updateDoc(doc(db, 'orders', params.order.docId), {
        activityHistory: buildAppendedOrderActivity(params.order, entry),
        updatedAt: nowIso,
      });
    } catch (err) {
      return { success: false, message: getFirestoreErrorMessage(err) };
    }
  }

  logAdminActivityFirestore({
    action: 'dispute_investigated',
    category: 'order',
    targetId: String(params.order.id),
    summary: `${label} on Order #${params.order.id} (${params.order.name}): ${cleanNote}`,
  }).catch(() => {});

  return {
    success: true,
    message: `Dispute investigation logged to Order #${params.order.id} and admin_logs.`,
    activityEntry: entry,
  };
}

export async function getSellerProfileFirestore(
  uid?: string,
  email?: string
): Promise<SellerProfile | null> {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanUid = (uid || '').trim();
  if (!cleanUid && !cleanEmail) return null;

  try {
    if (cleanUid) {
      const snap = await getDoc(doc(db, 'sellers', cleanUid));
      if (snap.exists()) {
        const mapped = mapSellerDoc(snap.id, snap.data() as Record<string, unknown>);
        saveSellerProfileLocal(mapped);
        return mapped;
      }
    }
    if (cleanEmail) {
      const q = query(collection(db, 'sellers'), where('email', '==', cleanEmail));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const first = snap.docs[0];
        const mapped = mapSellerDoc(first.id, first.data() as Record<string, unknown>);
        saveSellerProfileLocal(mapped);
        return mapped;
      }
    }
  } catch {
    // Gracefully fall back to localStore if Firestore rules restrict sellers collection
  }

  return getSellerByEmailOrUidLocal(cleanEmail, cleanUid);
}

export function subscribeSellerProfileFirestore(
  uid: string | undefined,
  email: string | undefined,
  onData: (seller: SellerProfile | null) => void
): () => void {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanUid = (uid || '').trim();
  if (!cleanUid && !cleanEmail) {
    onData(null);
    return () => {};
  }

  const localInitial = getSellerByEmailOrUidLocal(cleanEmail, cleanUid);
  if (localInitial) {
    onData(localInitial);
  }

  if (cleanUid) {
    return onSnapshot(
      doc(db, 'sellers', cleanUid),
      (snap) => {
        if (snap.exists()) {
          const mapped = mapSellerDoc(snap.id, snap.data() as Record<string, unknown>);
          saveSellerProfileLocal(mapped);
          onData(mapped);
        } else {
          onData(getSellerByEmailOrUidLocal(cleanEmail, cleanUid));
        }
      },
      () => {
        onData(getSellerByEmailOrUidLocal(cleanEmail, cleanUid));
      }
    );
  }

  const q = query(collection(db, 'sellers'), where('email', '==', cleanEmail));
  return onSnapshot(
    q,
    (snap) => {
      if (!snap.empty) {
        const first = snap.docs[0];
        const mapped = mapSellerDoc(first.id, first.data() as Record<string, unknown>);
        saveSellerProfileLocal(mapped);
        onData(mapped);
      } else {
        onData(getSellerByEmailOrUidLocal(cleanEmail, cleanUid));
      }
    },
    () => {
      onData(getSellerByEmailOrUidLocal(cleanEmail, cleanUid));
    }
  );
}

export async function checkDuplicateMobileFirestore(
  rawPhone: string,
  options?: {
    excludeSellerEmail?: string;
    excludeSellerUid?: string;
    excludeRiderEmail?: string;
    excludeRiderId?: string;
  }
): Promise<{ available: boolean; reason?: string }> {
  const cleanPhone = rawPhone.replace(/\D/g, '').slice(-10);
  if (!isValidIndianMobile(cleanPhone)) {
    return {
      available: false,
      reason: 'Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.',
    };
  }

  const exSellerEmail = (options?.excludeSellerEmail || '').trim().toLowerCase();
  const exSellerUid = (options?.excludeSellerUid || '').trim();
  const exRiderEmail = (options?.excludeRiderEmail || '').trim().toLowerCase();
  const exRiderId = (options?.excludeRiderId || '').trim();

  const matchesExcludedSeller = (rec: { email?: unknown; uid?: unknown; id?: unknown; docId?: unknown }) => {
    const email = String(rec.email || '').trim().toLowerCase();
    const uid = String(rec.uid || rec.id || rec.docId || '').trim();
    if (exSellerEmail && email && email === exSellerEmail) return true;
    if (exSellerUid && uid && uid === exSellerUid) return true;
    return false;
  };

  const matchesExcludedRider = (rec: { email?: unknown; id?: unknown; docId?: unknown; riderId?: unknown }) => {
    const email = String(rec.email || '').trim().toLowerCase();
    const rid = String(rec.id || rec.docId || rec.riderId || '').trim();
    if (exRiderEmail && email && email === exRiderEmail) return true;
    if (exRiderId && rid && rid === exRiderId) return true;
    return false;
  };

  // 1. Check local cache first for immediate feedback
  const localSellerDup = getStoredSellersLocal().find(
    (s) => s.phone.replace(/\D/g, '').slice(-10) === cleanPhone && !matchesExcludedSeller(s)
  );
  if (localSellerDup) {
    return {
      available: false,
      reason: 'This mobile number is already registered with an existing Seller account.',
    };
  }

  const localRiderDup = getStoredDeliveryBoysLocal().find(
    (r) =>
      r.phone.replace(/\D/g, '').slice(-10) === cleanPhone &&
      r.kycStatus !== 'rejected' &&
      !matchesExcludedRider(r)
  );
  if (localRiderDup) {
    return {
      available: false,
      reason: 'This mobile number is already registered with an existing Delivery Partner account.',
    };
  }

  // 2. Check Firestore live across privacy-safe seller_phone_index, sellers (admin), deliveryBoys, and riders
  try {
    const [phoneIdxSnap, sellersSnap, deliveryBoysSnap, ridersSnap] = await Promise.all([
      getDoc(doc(db, 'seller_phone_index', cleanPhone)).catch(() => null),
      getDocs(query(collection(db, 'sellers'), where('phone', '==', cleanPhone))).catch(() => null),
      getDocs(query(collection(db, 'deliveryBoys'), where('phone', '==', cleanPhone))).catch(() => null),
      getDocs(query(collection(db, 'riders'), where('phone', '==', cleanPhone))).catch(() => null),
    ]);

    if (phoneIdxSnap && phoneIdxSnap.exists()) {
      const idxData = phoneIdxSnap.data() as Record<string, unknown>;
      const ownerUid = String(idxData.ownerUid || '').trim();
      if (!exSellerUid || (ownerUid && ownerUid !== exSellerUid)) {
        return {
          available: false,
          reason: 'This mobile number is already registered with an existing Seller account.',
        };
      }
    }

    if (sellersSnap && !sellersSnap.empty) {
      const conflict = sellersSnap.docs.some((d) => {
        const data = d.data() as Record<string, unknown>;
        return !matchesExcludedSeller({ ...data, id: d.id, docId: d.id });
      });
      if (conflict) {
        return {
          available: false,
          reason: 'This mobile number is already registered with an existing Seller account.',
        };
      }
    }

    const riderDocs = [
      ...(deliveryBoysSnap ? deliveryBoysSnap.docs : []),
      ...(ridersSnap ? ridersSnap.docs : []),
    ];
    if (riderDocs.length > 0) {
      const conflict = riderDocs.some((d) => {
        const data = d.data() as Record<string, unknown>;
        const kycStatus = String(data.kycStatus || 'approved').toLowerCase();
        if (kycStatus === 'rejected') return false;
        return !matchesExcludedRider({ ...data, id: d.id, docId: d.id });
      });
      if (conflict) {
        return {
          available: false,
          reason: 'This mobile number is already registered with an existing Delivery Partner account.',
        };
      }
    }
  } catch {
    // Allow graceful fallback if Firestore is temporarily unreachable
  }

  return { available: true };
}

export function isValidShopImageSource(src: string): boolean {
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (/^https?:\/\/.+/i.test(trimmed)) return trimmed.length <= 1200;
  if (/^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/i.test(trimmed)) {
    return trimmed.length <= 450_000;
  }
  return false;
}

export async function checkDuplicateSellerApplicationFirestore(options: {
  uid?: string;
  email?: string;
  phone: string;
  allowExistingOwnProfile?: boolean;
}): Promise<{
  duplicate: boolean;
  conflictType?: 'uid' | 'phone';
  message?: string;
  existingSeller?: SellerProfile;
}> {
  const cleanUid = (options.uid || '').trim();
  const cleanEmail = (options.email || '').trim().toLowerCase();
  const cleanPhone = options.phone.replace(/\D/g, '').slice(-10);

  if (!isValidIndianMobile(cleanPhone)) {
    return {
      duplicate: true,
      conflictType: 'phone',
      message: 'Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.',
    };
  }

  // 1. Check Firestore `sellers/{uid}` for duplicate application with same User UID
  if (cleanUid && !options.allowExistingOwnProfile) {
    try {
      const ownSnap = await getDoc(doc(db, 'sellers', cleanUid));
      if (ownSnap.exists()) {
        const mapped = mapSellerDoc(ownSnap.id, ownSnap.data() as Record<string, unknown>);
        const ownStatus = normalizeSellerStatus(mapped.status);
        if (ownStatus !== 'rejected') {
          saveSellerProfileLocal(mapped);
          return {
            duplicate: true,
            conflictType: 'uid',
            existingSeller: mapped,
            message:
              ownStatus === 'approved'
                ? 'Your account is already an approved Smart Basket seller.'
                : ownStatus === 'suspended'
                ? 'A seller account already exists for your User ID and is currently suspended.'
                : 'You have already submitted a seller application for this account. Track its live status below.',
          };
        }
      }
    } catch {
      // Fall through to local cache check if Firestore is temporarily unreachable
    }

    const localOwn = getSellerByEmailOrUidLocal(cleanEmail, cleanUid);
    if (localOwn && normalizeSellerStatus(localOwn.status) !== 'rejected') {
      return {
        duplicate: true,
        conflictType: 'uid',
        existingSeller: localOwn,
        message: 'A seller application already exists for your account. Opening your status tracker.',
      };
    }
  }

  // 2. Query Firestore `sellers` by 10-digit Mobile Number to block duplicate applications
  const matchesSelf = (rec: { id?: unknown; docId?: unknown; uid?: unknown; email?: unknown }) => {
    if (!options.allowExistingOwnProfile) return false;
    const rUid = String(rec.uid || rec.id || rec.docId || '').trim();
    const rEmail = String(rec.email || '').trim().toLowerCase();
    if (cleanUid && rUid && rUid === cleanUid) return true;
    if (cleanEmail && rEmail && rEmail === cleanEmail) return true;
    return false;
  };

  // 2. Check privacy-safe `seller_phone_index/{phone}` first (works without exposing other sellers' private contact details)
  try {
    const phoneIdxSnap = await getDoc(doc(db, 'seller_phone_index', cleanPhone));
    if (phoneIdxSnap.exists()) {
      const idxData = phoneIdxSnap.data() as Record<string, unknown>;
      const ownerUid = String(idxData.ownerUid || '').trim();
      const isSelf = Boolean(options.allowExistingOwnProfile && cleanUid && ownerUid === cleanUid);
      if (!isSelf) {
        return {
          duplicate: true,
          conflictType: 'phone',
          message:
            'This 10-digit mobile number is already used by an existing seller application. Duplicate applications with the same mobile number are not allowed.',
        };
      }
    }
  } catch {
    // Fall through to sellers query (for admin sessions) and local cache check
  }

  try {
    const phoneSnap = await getDocs(
      query(collection(db, 'sellers'), where('phone', '==', cleanPhone))
    );
    if (!phoneSnap.empty) {
      const conflictDoc = phoneSnap.docs.find((d) => {
        const data = d.data() as Record<string, unknown>;
        return !matchesSelf({ ...data, id: d.id, docId: d.id });
      });
      if (conflictDoc) {
        return {
          duplicate: true,
          conflictType: 'phone',
          message:
            'This 10-digit mobile number is already used by an existing seller application. Duplicate applications with the same mobile number are not allowed.',
        };
      }
    }
  } catch {
    // Expected for non-admin users once `sellers` collection read is restricted to owner + admins
  }

  const localPhoneDup = getStoredSellersLocal().find(
    (s) => s.phone.replace(/\D/g, '').slice(-10) === cleanPhone && !matchesSelf(s)
  );
  if (localPhoneDup) {
    return {
      duplicate: true,
      conflictType: 'phone',
      message:
        'This 10-digit mobile number is already registered with another Smart Basket seller application.',
    };
  }

  return { duplicate: false };
}

async function generateUniqueSellerApplicationIdFirestore(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generateSellerApplicationId();
    try {
      const snap = await getDocs(
        query(collection(db, 'sellers'), where('applicationId', '==', candidate), limit(1))
      );
      if (snap.empty) {
        return candidate;
      }
    } catch {
      return candidate;
    }
  }
  return generateSellerApplicationId();
}

export async function registerOrUpdateSellerFirestore(payload: {
  uid?: string;
  email: string;
  businessEmail?: string;
  storeName: string;
  ownerName: string;
  phone: string;
  whatsappNumber?: string;
  gstOrPan?: string;
  idProofPhoto?: string;
  idProofLabel?: string;
  pickupAddress: string;
  city?: string;
  pickupPincode?: string;
  productCategories?: string[];
  productDescription?: string;
  shopLogo?: string;
  shopLogoLabel?: string;
  payoutAccount?: string;
  isNewRegistration?: boolean;
}): Promise<{
  success: boolean;
  message: string;
  seller?: SellerProfile;
  existingSeller?: SellerProfile;
}> {
  const cleanEmail = payload.email.trim().toLowerCase();
  const rawBusinessEmail =
    payload.businessEmail !== undefined ? payload.businessEmail.trim().toLowerCase() : undefined;
  const cleanStore = payload.storeName.trim();
  const cleanOwner = payload.ownerName.trim();
  const cleanPhone = payload.phone.replace(/\D/g, '').slice(-10) || payload.phone.trim();
  const rawWhatsapp =
    payload.whatsappNumber !== undefined
      ? payload.whatsappNumber.replace(/\D/g, '').slice(-10)
      : undefined;
  const cleanAddress = payload.pickupAddress.trim();
  const cleanCity = (payload.city || '').trim() || 'Delhi';
  const cleanPincode = (payload.pickupPincode || '').replace(/\D/g, '').slice(0, 6);
  const cleanCategories = Array.isArray(payload.productCategories)
    ? Array.from(
        new Set(
          payload.productCategories
            .map((c) => String(c || '').trim())
            .filter(Boolean)
        )
      ).slice(0, 15)
    : undefined;
  const cleanProductDesc =
    payload.productDescription !== undefined ? payload.productDescription.trim() : undefined;
  const cleanShopLogo =
    payload.shopLogo !== undefined ? payload.shopLogo.trim() : undefined;
  const cleanShopLogoLabel =
    payload.shopLogoLabel !== undefined ? payload.shopLogoLabel.trim() : undefined;
  const cleanPayoutAccount = (payload.payoutAccount || '').trim();
  const cleanIdProofPhoto = payload.idProofPhoto !== undefined ? payload.idProofPhoto.trim() : undefined;
  const cleanIdProofLabel = payload.idProofLabel !== undefined ? payload.idProofLabel.trim() : undefined;

  if (!cleanEmail || cleanStore.length < 2 || cleanStore.length > 120) {
    return { success: false, message: 'Please enter a valid Shop Name (2–120 characters) and email.' };
  }
  if (cleanOwner.length < 2 || cleanOwner.length > 100) {
    return { success: false, message: 'Please enter your Full Name (2–100 characters).' };
  }
  if (!isValidIndianMobile(cleanPhone)) {
    return {
      success: false,
      message: 'Please enter a valid 10-digit Indian Mobile Number starting with 6, 7, 8, or 9.',
    };
  }
  if (rawWhatsapp && !isValidIndianMobile(rawWhatsapp)) {
    return {
      success: false,
      message: 'WhatsApp Number must be a valid 10-digit Indian mobile number (or leave it blank).',
    };
  }
  if (rawBusinessEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawBusinessEmail)) {
    return {
      success: false,
      message: 'Please enter a valid Business Email address (or leave it blank).',
    };
  }
  if (cleanAddress.length < 5 || cleanAddress.length > 400) {
    return { success: false, message: 'Please enter your complete Shop Address (at least 5 characters).' };
  }
  if (cleanCity.length < 2 || cleanCity.length > 80) {
    return { success: false, message: 'Please enter a valid City name.' };
  }
  if (!isValidIndianPincodeFormat(cleanPincode)) {
    return {
      success: false,
      message: 'Please enter a valid 6-digit Pincode (e.g., 100001).',
    };
  }
  if (payload.isNewRegistration) {
    if (!cleanCategories || cleanCategories.length === 0) {
      return {
        success: false,
        message: 'Please select at least one Product Category you plan to sell.',
      };
    }
    if (!cleanProductDesc || cleanProductDesc.length < 15) {
      return {
        success: false,
        message: 'Please enter a Product Description (at least 15 characters) about what your shop sells.',
      };
    }
    if (cleanProductDesc.length > 600) {
      return {
        success: false,
        message: 'Product Description must be 600 characters or fewer.',
      };
    }
  }
  if (cleanShopLogo && !isValidShopImageSource(cleanShopLogo)) {
    return {
      success: false,
      message: 'Please enter a valid https:// Shop Logo image URL or upload an image file.',
    };
  }

  // Strict duplicate check against Firestore `sellers` (blocks duplicate UID and duplicate Mobile Number)
  const sellerDupCheck = await checkDuplicateSellerApplicationFirestore({
    uid: payload.uid,
    email: cleanEmail,
    phone: cleanPhone,
    allowExistingOwnProfile: !payload.isNewRegistration,
  });
  if (sellerDupCheck.duplicate) {
    return {
      success: false,
      message:
        sellerDupCheck.message ||
        'A duplicate seller application with this account or mobile number already exists.',
      existingSeller: sellerDupCheck.existingSeller,
    };
  }

  const docId = payload.uid || cleanEmail.replace(/[^a-z0-9]/g, '_');
  const nowIso = new Date().toISOString();

  // Check existing Firestore record to preserve approval status and existing Application ID
  const existingSnap = await getDoc(doc(db, 'sellers', docId)).catch(() => null);
  const existingFsData =
    existingSnap && existingSnap.exists()
      ? (existingSnap.data() as Record<string, unknown>)
      : null;

  const existingLocal = getSellerByEmailOrUidLocal(cleanEmail, payload.uid);
  const prevLocalStatus = existingLocal ? normalizeSellerStatus(existingLocal.status) : 'pending';
  const resolvedStatus: SellerStatus =
    payload.isNewRegistration || prevLocalStatus === 'rejected' ? 'pending' : prevLocalStatus;

  const existingAppId =
    (typeof existingFsData?.applicationId === 'string' && existingFsData.applicationId.trim()) ||
    existingLocal?.applicationId ||
    '';
  const resolvedApplicationId = existingAppId
    ? existingAppId.toUpperCase()
    : await generateUniqueSellerApplicationIdFirestore();

  // Always save locally first so seller onboarding works offline or under strict Firestore rules
  const localRes = saveSellerProfileLocal({
    id: docId,
    uid: payload.uid,
    docId,
    applicationId: resolvedApplicationId,
    email: cleanEmail,
    businessEmail: rawBusinessEmail,
    storeName: cleanStore,
    ownerName: cleanOwner,
    phone: cleanPhone,
    whatsappNumber: rawWhatsapp,
    gstOrPan: payload.gstOrPan?.trim() || '',
    idProofPhoto: cleanIdProofPhoto,
    idProofLabel: cleanIdProofLabel,
    rejectionReason: prevLocalStatus === 'rejected' ? '' : existingLocal?.rejectionReason,
    pickupAddress: cleanAddress,
    city: cleanCity,
    pickupPincode: cleanPincode,
    productCategories: cleanCategories,
    productDescription: cleanProductDesc,
    shopLogo: cleanShopLogo,
    shopLogoLabel: cleanShopLogoLabel,
    payoutAccount: cleanPayoutAccount,
    status: resolvedStatus,
    updatedAt: nowIso,
  });

  try {
    const existingFsStatus = existingFsData
      ? normalizeSellerStatus(String(existingFsData.status || resolvedStatus))
      : 'pending';
    const fsStatus: SellerStatus =
      existingFsStatus === 'rejected'
        ? 'pending'
        : existingFsData
        ? existingFsStatus
        : 'pending';

    const sellerDocPayload: Record<string, unknown> = {
      id: docId,
      uid: payload.uid || docId,
      applicationId: resolvedApplicationId,
      email: cleanEmail,
      storeName: cleanStore,
      ownerName: cleanOwner,
      phone: cleanPhone,
      gstOrPan: payload.gstOrPan?.trim() || '',
      pickupAddress: cleanAddress,
      city: cleanCity,
      pickupPincode: cleanPincode,
      payoutAccount: cleanPayoutAccount || localRes.seller?.payoutAccount || '',
      status: fsStatus,
      updatedAt: nowIso,
    };
    if (!existingFsData) {
      sellerDocPayload.totalPaidOut = 0;
      sellerDocPayload.pendingPayoutAmount = 0;
      sellerDocPayload.payoutStatus = 'none';
      sellerDocPayload.payoutHistory = [];
      sellerDocPayload.created_at = localRes.seller?.created_at || nowIso;
      sellerDocPayload.createdAt = localRes.seller?.created_at || nowIso;
    }
    if (rawWhatsapp !== undefined) {
      sellerDocPayload.whatsappNumber = rawWhatsapp;
    }
    if (rawBusinessEmail !== undefined) {
      sellerDocPayload.businessEmail = rawBusinessEmail;
    }
    if (cleanCategories !== undefined) {
      sellerDocPayload.productCategories = cleanCategories;
    }
    if (cleanProductDesc !== undefined) {
      sellerDocPayload.productDescription = cleanProductDesc;
    }
    if (cleanShopLogo !== undefined) {
      sellerDocPayload.shopLogo = cleanShopLogo;
    }
    if (cleanShopLogoLabel !== undefined) {
      sellerDocPayload.shopLogoLabel = cleanShopLogoLabel;
    }
    if (cleanIdProofPhoto !== undefined) {
      sellerDocPayload.idProofPhoto = cleanIdProofPhoto;
    }
    if (cleanIdProofLabel !== undefined) {
      sellerDocPayload.idProofLabel = cleanIdProofLabel;
    }
    if (existingFsStatus === 'rejected') {
      sellerDocPayload.rejectionReason = '';
    }

    await setDoc(doc(db, 'sellers', docId), sellerDocPayload, { merge: true });

    // Reserve 10-digit phone in privacy-safe index (stores ONLY ownerUid, zero PII)
    if (isValidIndianMobile(cleanPhone)) {
      await setDoc(
        doc(db, 'seller_phone_index', cleanPhone),
        {
          ownerUid: payload.uid || docId,
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});
    }

    // Sync non-PII public storefront directory record (zero contact/KYC/payout fields)
    await setDoc(
      doc(db, 'public_sellers', docId),
      {
        id: docId,
        uid: payload.uid || docId,
        storeName: cleanStore,
        city: cleanCity,
        shopLogo: cleanShopLogo || '',
        productCategories: cleanCategories || [],
        status: fsStatus,
        updatedAt: nowIso,
      },
      { merge: true }
    ).catch(() => {});

    if (localRes.seller && localRes.seller.status !== fsStatus) {
      updateSellerStatusLocal(docId, fsStatus);
      localRes.seller = { ...localRes.seller, status: fsStatus };
    }

    if (payload.uid) {
      await setDoc(
        doc(db, 'users', payload.uid),
        {
          isSeller: true,
          role: 'seller',
          sellerStoreName: cleanStore,
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});
    }

    if (fsStatus === 'pending') {
      void notifyAdminSellerVerificationFirestore({
        sellerId: docId,
        storeName: cleanStore,
        ownerName: cleanOwner,
        city: cleanCity,
        email: cleanEmail,
        phone: cleanPhone,
        applicationId: resolvedApplicationId,
        isResubmission: existingFsStatus === 'rejected',
        createdAt: nowIso,
      });
    }
  } catch {
    // Already persisted in localStore; keep UX seamless
  }

  return localRes;
}

function mapPayoutRequestDoc(id: string, data: Record<string, unknown>): PayoutRequest {
  const rawStatus = String(data.status || 'pending').toLowerCase();
  const status: PayoutRequest['status'] =
    rawStatus === 'paid' || rawStatus === 'approved'
      ? 'paid'
      : rawStatus === 'rejected'
      ? 'rejected'
      : 'pending';

  return {
    id: typeof data.id === 'string' && data.id.trim() ? data.id.trim() : id,
    docId: id,
    sellerId: String(data.sellerId || ''),
    sellerEmail: String(data.sellerEmail || '').trim().toLowerCase(),
    storeName: String(data.storeName || 'Seller Store'),
    ownerName: String(data.ownerName || 'Seller'),
    phone: typeof data.phone === 'string' ? data.phone : undefined,
    payoutAccount: String(data.payoutAccount || ''),
    amount: Math.max(0, Math.round(Number(data.amount || 0) * 100) / 100),
    status,
    utrNumber: typeof data.utrNumber === 'string' && data.utrNumber.trim() ? data.utrNumber.trim() : undefined,
    paidBy: typeof data.paidBy === 'string' ? data.paidBy : undefined,
    rejectionReason:
      typeof data.rejectionReason === 'string' && data.rejectionReason.trim()
        ? data.rejectionReason.trim()
        : undefined,
    rejectedBy: typeof data.rejectedBy === 'string' ? data.rejectedBy : undefined,
    rejectedAt: typeof data.rejectedAt === 'string' ? data.rejectedAt : undefined,
    requestedAt: String(data.requestedAt || data.created_at || new Date().toISOString()),
    paidAt: typeof data.paidAt === 'string' ? data.paidAt : undefined,
  };
}

export function subscribePayoutRequestsFirestore(
  onData: (requests: PayoutRequest[]) => void,
  onError?: (message: string) => void
): () => void {
  const initialLocal = getPayoutRequestsLocal();
  if (initialLocal.length > 0) {
    onData(initialLocal);
  }

  return onSnapshot(
    collection(db, 'payout_requests'),
    (snapshot) => {
      const fsList = snapshot.docs.map((d) =>
        mapPayoutRequestDoc(d.id, d.data() as Record<string, unknown>)
      );
      const localList = getPayoutRequestsLocal();
      const byId = new Map<string, PayoutRequest>();
      localList.forEach((r) => byId.set(r.id, r));
      fsList.forEach((r) => byId.set(r.id, r));
      const merged = Array.from(byId.values()).sort(
        (a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime()
      );
      savePayoutRequestsLocal(merged);
      onData(merged);
    },
    (err) => {
      onData(getPayoutRequestsLocal());
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

export function subscribeSellerPayoutRequestsFirestore(
  sellerId: string,
  sellerEmail: string,
  onData: (requests: PayoutRequest[]) => void,
  onError?: (message: string) => void
): () => void {
  const cleanSellerId = sellerId.trim();
  const cleanEmail = sellerEmail.trim().toLowerCase();

  const filterLocal = () =>
    getPayoutRequestsLocal()
      .filter(
        (r) =>
          (cleanSellerId && r.sellerId === cleanSellerId) ||
          (cleanEmail && r.sellerEmail.trim().toLowerCase() === cleanEmail)
      )
      .sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime());

  const initial = filterLocal();
  if (initial.length > 0) {
    onData(initial);
  }

  if (!cleanSellerId) {
    onData(initial);
    return () => {};
  }

  const q = query(collection(db, 'payout_requests'), where('sellerId', '==', cleanSellerId));
  return onSnapshot(
    q,
    (snapshot) => {
      const fsList = snapshot.docs.map((d) =>
        mapPayoutRequestDoc(d.id, d.data() as Record<string, unknown>)
      );
      const byId = new Map<string, PayoutRequest>();
      filterLocal().forEach((r) => byId.set(r.id, r));
      fsList.forEach((r) => byId.set(r.id, r));
      const merged = Array.from(byId.values()).sort(
        (a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime()
      );
      onData(merged);
    },
    (err) => {
      onData(filterLocal());
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

export async function requestSellerPayoutFirestore(
  seller: SellerProfile,
  amount: number,
  payoutAccount: string
): Promise<{ success: boolean; message: string; seller?: SellerProfile; payoutRequest?: PayoutRequest }> {
  const identifier = seller.docId || seller.uid || seller.id || seller.email;
  const localRes = requestSellerPayoutLocal(identifier, amount, payoutAccount);
  if (!localRes.success || !localRes.seller) {
    return localRes;
  }

  const nowIso = new Date().toISOString();
  const docId = seller.docId || seller.uid || seller.id;
  const authUid = auth.currentUser?.uid || docId || localRes.payoutRequest?.sellerId || '';

  try {
    if (localRes.payoutRequest) {
      const syncedReq: PayoutRequest = {
        ...localRes.payoutRequest,
        sellerId: authUid || localRes.payoutRequest.sellerId,
      };
      await setDoc(
        doc(db, 'payout_requests', syncedReq.id),
        {
          id: syncedReq.id,
          sellerId: syncedReq.sellerId,
          sellerEmail: syncedReq.sellerEmail,
          storeName: syncedReq.storeName,
          ownerName: syncedReq.ownerName,
          phone: syncedReq.phone || '',
          payoutAccount: syncedReq.payoutAccount,
          amount: syncedReq.amount,
          status: 'pending',
          requestedAt: syncedReq.requestedAt,
          updatedAt: nowIso,
        },
        { merge: true }
      );
      localRes.payoutRequest = syncedReq;
    }

    if (docId && localRes.seller.payoutAccount) {
      await setDoc(
        doc(db, 'sellers', docId),
        {
          payoutAccount: localRes.seller.payoutAccount,
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});
    }
  } catch {
    // Already persisted in localStore; keep UX seamless
  }

  return localRes;
}

export async function markSellerPayoutPaidFirestore(
  seller: SellerProfile,
  amountOverride?: number,
  options?: { utrNumber?: string; requestId?: string; paidBy?: string }
): Promise<{ success: boolean; message: string; seller?: SellerProfile; paidAmount?: number; utrNumber?: string }> {
  const callerEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  if (callerEmail && callerEmail !== PRIMARY_STORE_OWNER_EMAIL) {
    return {
      success: false,
      message: `Access denied: Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can approve & settle seller payouts.`,
    };
  }

  const identifier = seller.docId || seller.uid || seller.id || seller.email;
  const localRes = markSellerPayoutPaidLocal(identifier, amountOverride, options);
  if (!localRes.success || !localRes.seller) {
    return localRes;
  }

  const nowIso = new Date().toISOString();
  const docId = seller.docId || seller.uid || seller.id;
  const cleanUtr = (options?.utrNumber || '').trim();
  const paidAmt = localRes.paidAmount ?? amountOverride ?? 0;

  try {
    if (docId) {
      await setDoc(
        doc(db, 'sellers', docId),
        {
          totalPaidOut: localRes.seller.totalPaidOut ?? 0,
          pendingPayoutAmount: localRes.seller.pendingPayoutAmount ?? 0,
          payoutStatus: localRes.seller.payoutStatus || 'paid',
          lastPayoutPaidAt: localRes.seller.lastPayoutPaidAt || nowIso,
          payoutHistory: localRes.seller.payoutHistory ?? [],
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    if (options?.requestId) {
      await setDoc(
        doc(db, 'payout_requests', options.requestId),
        {
          id: options.requestId,
          sellerId: docId || seller.id,
          sellerEmail: seller.email,
          storeName: seller.storeName,
          ownerName: seller.ownerName,
          payoutAccount: seller.payoutAccount || '',
          amount: paidAmt,
          status: 'paid',
          utrNumber: cleanUtr || null,
          paidBy: options.paidBy || PRIMARY_STORE_OWNER_EMAIL,
          paidAt: nowIso,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    } else {
      // Mark any pending payout_requests for this seller as paid in Firestore
      const pendingQuery = query(
        collection(db, 'payout_requests'),
        where('sellerEmail', '==', seller.email.trim().toLowerCase())
      );
      const snap = await getDocs(pendingQuery);
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => {
          const dData = d.data() as Record<string, unknown>;
          if (dData.status === 'pending') {
            batch.set(
              d.ref,
              {
                status: 'paid',
                utrNumber: cleanUtr || null,
                paidBy: options?.paidBy || PRIMARY_STORE_OWNER_EMAIL,
                paidAt: nowIso,
                updatedAt: nowIso,
              },
              { merge: true }
            );
          }
        });
        await batch.commit();
      } else {
        // Also log a direct settlement record into payout_requests for complete audit trail
        const directId = `PO-${Date.now().toString(36).toUpperCase()}`;
        await setDoc(
          doc(db, 'payout_requests', directId),
          {
            id: directId,
            sellerId: docId || seller.id,
            sellerEmail: seller.email.trim().toLowerCase(),
            storeName: seller.storeName,
            ownerName: seller.ownerName,
            phone: seller.phone || '',
            payoutAccount: seller.payoutAccount || 'Registered UPI/Bank',
            amount: paidAmt,
            status: 'paid',
            utrNumber: cleanUtr || null,
            paidBy: options?.paidBy || PRIMARY_STORE_OWNER_EMAIL,
            requestedAt: nowIso,
            paidAt: nowIso,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      }
    }

    const targetSellerUid = (seller.uid || seller.docId || seller.id || '').trim();
    if (targetSellerUid) {
      createNotificationFirestore({
        userId: targetSellerUid,
        type: 'seller_status',
        title: 'Payout Approved & Paid',
        body: `Your payout of ₹${paidAmt.toLocaleString('en-IN')} to ${
          seller.payoutAccount || 'your UPI/Bank'
        } has been approved and settled${cleanUtr ? ` (UTR: ${cleanUtr})` : ''}.`,
      }).catch(() => {});
    }
    logAdminActivityFirestore({
      action: 'payout_approved',
      category: 'payout',
      targetId: options?.requestId || docId || seller.id,
      summary: `Approved & settled payout of ₹${paidAmt.toLocaleString('en-IN')} to "${seller.storeName}" (${
        seller.payoutAccount || seller.email
      })${cleanUtr ? ` · UTR ${cleanUtr}` : ''}.`,
    }).catch(() => {});
  } catch {
    // Already persisted in localStore; keep UX seamless
  }

  return localRes;
}

export async function rejectSellerPayoutFirestore(
  seller: SellerProfile,
  request: PayoutRequest,
  rejectionReason: string,
  rejectedBy?: string
): Promise<{ success: boolean; message: string; seller?: SellerProfile }> {
  const callerEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  if (callerEmail && callerEmail !== PRIMARY_STORE_OWNER_EMAIL) {
    return {
      success: false,
      message: `Access denied: Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can reject seller payouts.`,
    };
  }

  const cleanReason =
    (rejectionReason || '').trim() || 'Payout UPI/Bank details require verification.';
  const identifier = seller.docId || seller.uid || seller.id || seller.email;
  const localRes = rejectSellerPayoutLocal(identifier, request.id, request.amount, {
    rejectionReason: cleanReason,
    rejectedBy: rejectedBy || PRIMARY_STORE_OWNER_EMAIL,
  });
  if (!localRes.success || !localRes.seller) {
    return localRes;
  }

  const nowIso = new Date().toISOString();
  const docId = seller.docId || seller.uid || seller.id;

  try {
    if (docId) {
      await setDoc(
        doc(db, 'sellers', docId),
        {
          pendingPayoutAmount: localRes.seller.pendingPayoutAmount ?? 0,
          payoutStatus: localRes.seller.payoutStatus || 'none',
          payoutHistory: localRes.seller.payoutHistory ?? [],
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    if (request.id && !request.id.startsWith('LEGACY-')) {
      await setDoc(
        doc(db, 'payout_requests', request.id),
        {
          id: request.id,
          sellerId: docId || request.sellerId || seller.id,
          sellerEmail: seller.email.trim().toLowerCase(),
          storeName: seller.storeName,
          ownerName: seller.ownerName,
          payoutAccount: request.payoutAccount || seller.payoutAccount || '',
          amount: request.amount,
          status: 'rejected',
          rejectionReason: cleanReason,
          rejectedBy: rejectedBy || PRIMARY_STORE_OWNER_EMAIL,
          rejectedAt: nowIso,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    const targetSellerUid = (seller.uid || seller.docId || seller.id || '').trim();
    if (targetSellerUid) {
      createNotificationFirestore({
        userId: targetSellerUid,
        type: 'seller_status',
        title: 'Payout Request Rejected',
        body: `Your payout request ${request.id} for ₹${request.amount.toLocaleString(
          'en-IN'
        )} was rejected. Reason: ${cleanReason}. The amount has been returned to your available balance.`,
      }).catch(() => {});
    }

    logAdminActivityFirestore({
      action: 'payout_rejected',
      category: 'payout',
      targetId: request.id,
      summary: `Rejected payout request ${request.id} (₹${request.amount.toLocaleString('en-IN')}) for "${
        seller.storeName
      }" — ${cleanReason}.`,
    }).catch(() => {});
  } catch (err) {
    return {
      success: false,
      message: getFirestoreErrorMessage(err),
    };
  }

  return localRes;
}

export function filterOrderForSeller(
  ord: Order,
  sellerId: string,
  sellerEmail: string,
  sellerProductIds: Set<number>
): Order | null {
  const cleanEmail = sellerEmail.trim().toLowerCase();
  const cleanId = sellerId.trim();

  const ownItems = ord.items.filter((it) => {
    if (it.sellerEmail && cleanEmail && it.sellerEmail.trim().toLowerCase() === cleanEmail) return true;
    if (it.sellerId && cleanId && it.sellerId === cleanId) return true;
    if (sellerProductIds.has(it.product_id)) return true;
    return false;
  });

  if (ownItems.length === 0) return null;

  const sellerTotal = Math.round(
    ownItems.reduce((sum, it) => sum + Number(it.price || 0) * Number(it.quantity || 0), 0) * 100
  ) / 100;
  const prepaid = isOnlinePaidOrder(ord);

  // Privacy & PCI hygiene: strip sensitive customer payment tokens, signatures, emails, and delivery OTP
  return {
    ...ord,
    email: undefined,
    customerEmail: undefined,
    razorpayPaymentId: undefined,
    razorpay_payment_id: undefined,
    razorpayOrderId: undefined,
    razorpay_order_id: undefined,
    razorpaySignature: undefined,
    idempotencyKey: undefined,
    deliveryOtp: undefined,
    paymentMethod: prepaid ? 'Prepaid Online (Token Masked)' : 'Cash on Delivery (COD)',
    paymentStatus: ord.paymentStatus || (prepaid ? 'PAID' : 'COD'),
    items: ownItems,
    subtotal: sellerTotal,
    total_amount: sellerTotal,
    total: sellerTotal,
  };
}

export function subscribeSellerOrdersFirestore(
  sellerId: string,
  sellerEmail: string,
  sellerProductIds: number[],
  onData: (orders: Order[]) => void,
  onError?: (message: string) => void
): () => void {
  const cleanSellerId = sellerId.trim();
  const cleanEmail = sellerEmail.trim().toLowerCase();
  const prodIdSet = new Set(sellerProductIds);

  if (!cleanSellerId && !cleanEmail) {
    onData([]);
    return () => {};
  }

  // Strictly scope seller order queries to orders containing this seller's items (never scan full orders collection)
  const ordersQuery = cleanSellerId
    ? query(collection(db, 'orders'), where('sellerIds', 'array-contains', cleanSellerId))
    : query(collection(db, 'orders'), where('sellerEmails', 'array-contains', cleanEmail));

  return onSnapshot(
    ordersQuery,
    (snapshot) => {
      const scopedOrders: Order[] = [];
      snapshot.docs.forEach((d) => {
        const mapped = mapOrderDoc(d.id, d.data() as Record<string, unknown>);
        const filtered = filterOrderForSeller(mapped, cleanSellerId, cleanEmail, prodIdSet);
        if (filtered) scopedOrders.push(filtered);
      });
      scopedOrders.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      onData(scopedOrders);
    },
    (err) => {
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

// =============================================================================
// HYBRID LOGISTICS: DELIVERY BOYS, KYC, COD CASH LEDGER, COURIER & LIVE GPS
// =============================================================================

function mapDeliveryBoyDoc(id: string, data: Record<string, unknown>): DeliveryBoy {
  const kycRaw = String(data.kycStatus || 'approved').toLowerCase();
  const kycStatus: RiderKycStatus =
    kycRaw === 'pending_kyc' || kycRaw === 'pending'
      ? 'pending_kyc'
      : kycRaw === 'rejected'
      ? 'rejected'
      : 'approved';

  const rawHistory = Array.isArray(data.cashSettlementHistory) ? data.cashSettlementHistory : [];
  const cashSettlementHistory: RiderCashSettlement[] = rawHistory
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: typeof item.id === 'string' ? item.id : `cod_${idx}`,
      amount: Math.max(0, Number(item.amount || 0)),
      settledAt: typeof item.settledAt === 'string' ? item.settledAt : new Date().toISOString(),
      note: typeof item.note === 'string' ? item.note : undefined,
    }));

  const vehicleType = typeof data.vehicleType === 'string' ? data.vehicleType : undefined;
  const vehicleNumber = typeof data.vehicleNumber === 'string' ? data.vehicleNumber : undefined;
  const areaPincode = typeof data.areaPincode === 'string' ? data.areaPincode : undefined;
  const fallbackVehicleArea = [vehicleType, vehicleNumber, areaPincode].filter(Boolean).join(' • ');

  return {
    id: typeof data.id === 'string' && data.id ? data.id : id,
    uid: typeof data.uid === 'string' && data.uid.trim() ? data.uid.trim() : undefined,
    docId: id,
    riderId: String(data.riderId || `RDR-${id.slice(-4).toUpperCase()}`).trim().toUpperCase(),
    name: String(data.name || 'Delivery Partner').trim(),
    phone: String(data.phone || '').trim(),
    email: String(data.email || '').trim().toLowerCase(),
    password: String(data.password || ''),
    vehicleType,
    vehicleNumber,
    areaPincode,
    vehicleArea: String(data.vehicleArea || fallbackVehicleArea || 'Local Delivery Zone').trim(),
    aadhaarNumber: typeof data.aadhaarNumber === 'string' ? data.aadhaarNumber : undefined,
    aadhaarPhoto: typeof data.aadhaarPhoto === 'string' ? data.aadhaarPhoto : undefined,
    drivingLicensePhoto: typeof data.drivingLicensePhoto === 'string' ? data.drivingLicensePhoto : undefined,
    selfiePhoto: typeof data.selfiePhoto === 'string' ? data.selfiePhoto : undefined,
    kycStatus,
    kycSubmittedAt: typeof data.kycSubmittedAt === 'string' ? data.kycSubmittedAt : undefined,
    kycReviewedAt: typeof data.kycReviewedAt === 'string' ? data.kycReviewedAt : undefined,
    kycRejectionReason: typeof data.kycRejectionReason === 'string' ? data.kycRejectionReason : undefined,
    codCashInHand: Math.max(0, Math.round(Number(data.codCashInHand || 0) * 100) / 100),
    totalCodSettled: Math.max(0, Math.round(Number(data.totalCodSettled || 0) * 100) / 100),
    lastCashSettledAt: typeof data.lastCashSettledAt === 'string' ? data.lastCashSettledAt : undefined,
    cashSettlementHistory,
    perOrderPayout:
      typeof data.perOrderPayout === 'number' && Number.isFinite(data.perOrderPayout) && data.perOrderPayout > 0
        ? Math.round(data.perOrderPayout)
        : DEFAULT_RIDER_PER_ORDER_PAYOUT,
    isOnline: data.isOnline === undefined ? data.status !== 'inactive' : Boolean(data.isOnline),
    dutyUpdatedAt: typeof data.dutyUpdatedAt === 'string' ? data.dutyUpdatedAt : undefined,
    status: data.status === 'inactive' ? 'inactive' : 'active',
    created_at: String(data.created_at || data.createdAt || new Date().toISOString()),
  };
}

export function subscribeDeliveryBoysFirestore(
  onData: (riders: DeliveryBoy[]) => void,
  onError?: (message: string) => void
): () => void {
  const localInitial = getStoredDeliveryBoysLocal();
  if (localInitial.length > 0) {
    onData(localInitial);
  }

  return onSnapshot(
    collection(db, 'deliveryBoys'),
    (snapshot) => {
      const remoteList = snapshot.docs.map((d) =>
        mapDeliveryBoyDoc(d.id, d.data() as Record<string, unknown>)
      );
      if (remoteList.length > 0) {
        cacheDeliveryBoysLocal(remoteList);
      }
      const merged = getStoredDeliveryBoysLocal();
      onData(merged.length > 0 ? merged : remoteList);
    },
    (err) => {
      onData(getStoredDeliveryBoysLocal());
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

export async function saveDeliveryBoyFirestore(payload: {
  id?: string;
  docId?: string;
  riderId?: string;
  name: string;
  phone: string;
  email?: string;
  password: string;
  vehicleType?: string;
  vehicleNumber?: string;
  areaPincode?: string;
  vehicleArea: string;
  aadhaarNumber?: string;
  aadhaarPhoto?: string;
  drivingLicensePhoto?: string;
  selfiePhoto?: string;
  kycStatus?: RiderKycStatus;
  status?: 'active' | 'inactive';
}): Promise<{ success: boolean; message: string; rider?: DeliveryBoy }> {
  const localRes = saveDeliveryBoyLocal(payload);
  if (!localRes.success || !localRes.rider) {
    return localRes;
  }

  const rider = localRes.rider;
  const docId = rider.docId || rider.id;
  const riderPayload = {
    id: rider.id,
    uid: rider.uid || '',
    riderId: rider.riderId,
    name: rider.name,
    phone: rider.phone,
    email: rider.email,
    vehicleType: rider.vehicleType || '',
    vehicleNumber: rider.vehicleNumber || '',
    areaPincode: rider.areaPincode || '',
    vehicleArea: rider.vehicleArea,
    aadhaarNumber: rider.aadhaarNumber || '',
    aadhaarPhoto: rider.aadhaarPhoto || '',
    drivingLicensePhoto: rider.drivingLicensePhoto || '',
    selfiePhoto: rider.selfiePhoto || '',
    kycStatus: rider.kycStatus,
    kycSubmittedAt: rider.kycSubmittedAt || rider.created_at,
    kycReviewedAt: rider.kycReviewedAt || '',
    codCashInHand: rider.codCashInHand ?? 0,
    totalCodSettled: rider.totalCodSettled ?? 0,
    cashSettlementHistory: rider.cashSettlementHistory ?? [],
    perOrderPayout: rider.perOrderPayout ?? DEFAULT_RIDER_PER_ORDER_PAYOUT,
    isOnline: rider.isOnline ?? rider.status === 'active',
    dutyStatus: (rider.isOnline ?? rider.status === 'active') ? 'online' : 'offline',
    status: rider.status,
    created_at: rider.created_at,
    createdAt: rider.created_at,
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'deliveryBoys', docId), riderPayload, { merge: true });
    await setDoc(doc(db, 'riders', docId), riderPayload, { merge: true });
  } catch {
    // Persisted locally; keep UI seamless
  }

  return localRes;
}

export async function submitRiderKycApplicationFirestore(payload: {
  name: string;
  phone: string;
  email?: string;
  areaPincode: string;
  vehicleType: string;
  vehicleNumber: string;
  aadhaarNumber: string;
  aadhaarPhoto: string;
  drivingLicensePhoto: string;
  selfiePhoto: string;
  loginPin: string;
}): Promise<{ success: boolean; message: string; rider?: DeliveryBoy }> {
  const dupCheck = await checkDuplicateMobileFirestore(payload.phone);
  if (!dupCheck.available) {
    return {
      success: false,
      message: dupCheck.reason || 'This mobile number is already registered.',
    };
  }

  const localRes = submitRiderKycApplicationLocal(payload);
  if (!localRes.success || !localRes.rider) {
    return localRes;
  }

  const rider = localRes.rider;
  const docId = rider.docId || rider.id;
  try {
    await setDoc(
      doc(db, 'deliveryBoys', docId),
      {
        id: rider.id,
        riderId: rider.riderId,
        name: rider.name,
        phone: rider.phone,
        email: rider.email,
        vehicleType: rider.vehicleType || '',
        vehicleNumber: rider.vehicleNumber || '',
        areaPincode: rider.areaPincode || '',
        vehicleArea: rider.vehicleArea,
        aadhaarNumber: rider.aadhaarNumber || '',
        aadhaarPhoto: rider.aadhaarPhoto || '',
        drivingLicensePhoto: rider.drivingLicensePhoto || '',
        selfiePhoto: rider.selfiePhoto || '',
        kycStatus: 'pending_kyc',
        kycSubmittedAt: rider.kycSubmittedAt || rider.created_at,
        codCashInHand: 0,
        totalCodSettled: 0,
        cashSettlementHistory: [],
        status: 'inactive',
        created_at: rider.created_at,
        createdAt: rider.created_at,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Persisted locally; keep UI seamless
  }

  void notifyAdminDeliveryVerificationFirestore({
    riderId: docId,
    name: rider.name,
    phone: rider.phone,
    vehicleType: rider.vehicleType,
    areaPincode: rider.areaPincode,
    vehicleArea: rider.vehicleArea,
    createdAt: rider.kycSubmittedAt || rider.created_at,
  });

  return localRes;
}

export async function reviewRiderKycFirestore(
  rider: DeliveryBoy,
  decision: 'approved' | 'rejected',
  reason?: string
): Promise<{ success: boolean; message: string; rider?: DeliveryBoy }> {
  const docId = rider.docId || rider.id;
  const localRes = reviewRiderKycLocal(docId, decision, reason);
  const nowIso = new Date().toISOString();
  const patch = {
    kycStatus: decision,
    kycReviewedAt: nowIso,
    kycRejectionReason: decision === 'rejected' ? (reason || 'KYC documents did not pass verification.').trim() : '',
    status: decision === 'approved' ? 'active' : 'inactive',
    isOnline: decision === 'approved',
    dutyStatus: decision === 'approved' ? 'online' : 'offline',
    updatedAt: nowIso,
  };
  try {
    await setDoc(doc(db, 'deliveryBoys', docId), patch, { merge: true });
    await setDoc(doc(db, 'riders', docId), { ...patch, name: rider.name, email: rider.email, phone: rider.phone, riderId: rider.riderId }, { merge: true });
    if (decision === 'approved' && rider.uid) {
      await setDoc(doc(db, 'riders', rider.uid), { ...patch, uid: rider.uid, name: rider.name, email: rider.email, phone: rider.phone, riderId: rider.riderId }, { merge: true });
      await setDoc(doc(db, 'users', rider.uid), { role: 'delivery', updatedAt: nowIso }, { merge: true });
    }
  } catch {
    // Local fallback already applied
  }
  void markNotificationReadFirestore(buildAdminDeliveryVerificationAlertId(docId));
  return localRes;
}

export async function toggleDeliveryBoyStatusFirestore(
  rider: DeliveryBoy,
  status: 'active' | 'inactive'
): Promise<{ success: boolean; message: string }> {
  const docId = rider.docId || rider.id;
  const localRes = toggleDeliveryBoyStatusLocal(docId, status);
  const patch = {
    status,
    isOnline: status === 'active' ? (rider.isOnline ?? true) : false,
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'deliveryBoys', docId), patch, { merge: true });
    await setDoc(doc(db, 'riders', docId), patch, { merge: true });
    if (rider.uid && rider.uid !== docId) {
      await setDoc(doc(db, 'riders', rider.uid), patch, { merge: true });
    }
  } catch {
    // Local fallback already applied
  }
  return localRes;
}

export async function updateRiderDutyStatusFirestore(
  rider: DeliveryBoy,
  isOnline: boolean
): Promise<{ success: boolean; message: string; rider?: DeliveryBoy }> {
  const docId = rider.docId || rider.id;
  const localRes = updateRiderDutyStatusLocal(docId, isOnline);
  const nowIso = new Date().toISOString();
  const patch = {
    isOnline,
    dutyStatus: isOnline ? 'online' : 'offline',
    dutyUpdatedAt: nowIso,
    updatedAt: nowIso,
  };
  try {
    await setDoc(doc(db, 'deliveryBoys', docId), patch, { merge: true });
    await setDoc(doc(db, 'riders', docId), patch, { merge: true });
    if (rider.uid && rider.uid !== docId) {
      await setDoc(doc(db, 'riders', rider.uid), patch, { merge: true });
    }
  } catch {
    // Local cache updated
  }
  const updatedRider: DeliveryBoy = localRes.rider || {
    ...rider,
    isOnline,
    dutyUpdatedAt: nowIso,
  };
  setStoredCurrentRider(updatedRider);
  return {
    success: true,
    rider: updatedRider,
    message: isOnline
      ? 'You are now ONLINE and visible for new deliveries.'
      : 'You are now OFFLINE (Off Duty).',
  };
}

export async function deleteDeliveryBoyFirestore(rider: DeliveryBoy): Promise<{ success: boolean; message: string }> {
  const docId = rider.docId || rider.id;
  deleteDeliveryBoyLocal(docId);
  try {
    await deleteDoc(doc(db, 'deliveryBoys', docId));
    await deleteDoc(doc(db, 'riders', docId));
  } catch {
    // Local fallback already applied
  }
  return { success: true, message: `${rider.name} removed.` };
}

export async function authenticateDeliveryBoyFirestore(
  identifier: string,
  password: string
): Promise<{ success: boolean; message: string; rider?: DeliveryBoy; pendingKyc?: boolean }> {
  let remoteList: DeliveryBoy[] = [];
  try {
    const snap = await getDocs(collection(db, 'deliveryBoys'));
    remoteList = snap.docs.map((d) => mapDeliveryBoyDoc(d.id, d.data() as Record<string, unknown>));
    if (remoteList.length > 0) {
      cacheDeliveryBoysLocal(remoteList);
    }
  } catch {
    // Fallback to local cache
  }
  const merged = getStoredDeliveryBoysLocal();
  return authenticateDeliveryBoyLocal(identifier, password, merged.length > 0 ? merged : remoteList);
}

export async function authenticateRiderWithFirebaseFirestore(params: {
  uid: string;
  email: string;
  displayName?: string;
}): Promise<{ success: boolean; message: string; rider?: DeliveryBoy; pendingKyc?: boolean }> {
  const uid = params.uid.trim();
  const cleanEmail = params.email.trim().toLowerCase();
  if (!uid || !cleanEmail) {
    return { success: false, message: 'Sign in with a valid Firebase account to continue.' };
  }

  let matched: DeliveryBoy | null = null;

  // 1. Direct lookup in `riders/{uid}` and `deliveryBoys/{uid}`
  try {
    const [riderUidSnap, boyUidSnap] = await Promise.all([
      getDoc(doc(db, 'riders', uid)),
      getDoc(doc(db, 'deliveryBoys', uid)),
    ]);
    if (boyUidSnap.exists()) {
      matched = mapDeliveryBoyDoc(boyUidSnap.id, boyUidSnap.data() as Record<string, unknown>);
    } else if (riderUidSnap.exists()) {
      matched = mapDeliveryBoyDoc(riderUidSnap.id, riderUidSnap.data() as Record<string, unknown>);
    }
  } catch {
    // continue fallback queries
  }

  // 2. Query `deliveryBoys` and `riders` by email or uid
  if (!matched) {
    try {
      const [boySnap, riderSnap] = await Promise.all([
        getDocs(query(collection(db, 'deliveryBoys'), where('email', '==', cleanEmail))),
        getDocs(query(collection(db, 'riders'), where('email', '==', cleanEmail))),
      ]);
      const allRemote: DeliveryBoy[] = [
        ...boySnap.docs.map((d) => mapDeliveryBoyDoc(d.id, d.data() as Record<string, unknown>)),
        ...riderSnap.docs.map((d) => mapDeliveryBoyDoc(d.id, d.data() as Record<string, unknown>)),
      ];
      if (allRemote.length > 0) {
        cacheDeliveryBoysLocal(allRemote);
      }
      matched =
        allRemote.find(
          (r) =>
            (r.uid && r.uid === uid) ||
            (r.email && r.email.toLowerCase() === cleanEmail)
        ) || null;
    } catch {
      // Fallback to local cache below
    }
  }

  if (!matched) {
    const localList = getStoredDeliveryBoysLocal();
    matched =
      localList.find(
        (r) =>
          (r.uid && r.uid === uid) ||
          (r.email && r.email.toLowerCase() === cleanEmail)
      ) || null;
  }

  // 3. Check `users/{uid}` for explicit role === 'delivery' | 'rider'
  let userHasDeliveryRole = false;
  let userDocData: Record<string, unknown> | null = null;
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (userSnap.exists()) {
      userDocData = userSnap.data() as Record<string, unknown>;
      const roleStr = String(userDocData.role || '').toLowerCase();
      const statusStr = String(userDocData.status || 'active').toLowerCase();
      if ((roleStr === 'delivery' || roleStr === 'rider') && statusStr !== 'blocked') {
        userHasDeliveryRole = true;
      }
    }
  } catch {
    // ignore
  }

  if (matched) {
    if (matched.kycStatus === 'pending_kyc') {
      return {
        success: false,
        pendingKyc: true,
        message: 'KYC Verification Pending from Admin. You can sign in once your documents are approved.',
      };
    }
    if (matched.kycStatus === 'rejected') {
      return {
        success: false,
        message: `KYC Application Rejected${matched.kycRejectionReason ? `: ${matched.kycRejectionReason}` : '. Please contact Smart Basket Admin.'}`,
      };
    }
    if (matched.status !== 'active') {
      return {
        success: false,
        message: 'Your Delivery Partner account is currently Inactive. Please contact Smart Basket Admin.',
      };
    }

    const syncedRider: DeliveryBoy = {
      ...matched,
      uid,
      email: matched.email || cleanEmail,
      isOnline: matched.isOnline ?? true,
      perOrderPayout: matched.perOrderPayout ?? DEFAULT_RIDER_PER_ORDER_PAYOUT,
    };
    cacheDeliveryBoysLocal([syncedRider]);
    setStoredCurrentRider(syncedRider);

    // Sync uid link back to Firestore silently
    try {
      const nowIso = new Date().toISOString();
      const docId = syncedRider.docId || syncedRider.id;
      await setDoc(doc(db, 'deliveryBoys', docId), { uid, email: syncedRider.email, updatedAt: nowIso }, { merge: true });
      await setDoc(doc(db, 'riders', uid), {
        id: syncedRider.id,
        uid,
        riderId: syncedRider.riderId,
        name: syncedRider.name,
        phone: syncedRider.phone,
        email: syncedRider.email,
        vehicleArea: syncedRider.vehicleArea,
        kycStatus: 'approved',
        status: 'active',
        isOnline: syncedRider.isOnline,
        perOrderPayout: syncedRider.perOrderPayout,
        codCashInHand: syncedRider.codCashInHand,
        totalCodSettled: syncedRider.totalCodSettled ?? 0,
        updatedAt: nowIso,
      }, { merge: true });
    } catch {
      // non-blocking
    }

    return {
      success: true,
      rider: syncedRider,
      message: `Welcome back, ${syncedRider.name}! Verified via Firebase Auth.`,
    };
  }

  // 4. If user has Firestore role === 'delivery' (set by Admin in users/{uid})
  if (userHasDeliveryRole) {
    const nowIso = new Date().toISOString();
    const riderName =
      (typeof userDocData?.name === 'string' && userDocData.name.trim()) ||
      params.displayName?.trim() ||
      cleanEmail.split('@')[0];
    const riderPhone = typeof userDocData?.phone === 'string' ? userDocData.phone.trim() : '';
    const autoRider: DeliveryBoy = {
      id: uid,
      uid,
      docId: uid,
      riderId: `RDR-${uid.slice(0, 5).toUpperCase()}`,
      name: riderName,
      phone: riderPhone,
      email: cleanEmail,
      password: '',
      vehicleArea: 'Smart Basket Delivery Zone',
      kycStatus: 'approved',
      codCashInHand: 0,
      totalCodSettled: 0,
      cashSettlementHistory: [],
      perOrderPayout: DEFAULT_RIDER_PER_ORDER_PAYOUT,
      isOnline: true,
      dutyUpdatedAt: nowIso,
      status: 'active',
      created_at: nowIso,
    };
    cacheDeliveryBoysLocal([autoRider]);
    setStoredCurrentRider(autoRider);
    try {
      const { password: _omittedPassword, ...firestoreAutoRider } = autoRider;
      void _omittedPassword;
      await setDoc(doc(db, 'deliveryBoys', uid), { ...firestoreAutoRider, updatedAt: nowIso }, { merge: true });
      await setDoc(doc(db, 'riders', uid), { ...firestoreAutoRider, updatedAt: nowIso }, { merge: true });
    } catch {
      // non-blocking
    }
    return {
      success: true,
      rider: autoRider,
      message: `Signed in as Delivery Partner ${autoRider.name}.`,
    };
  }

  return {
    success: false,
    message:
      'No approved Delivery Partner account found for this Firebase email. Apply via "Join as Delivery Partner" or ask Admin to approve your account with role "delivery".',
  };
}

export async function settleRiderCodCashFirestore(
  rider: DeliveryBoy,
  note?: string
): Promise<{ success: boolean; message: string; settledAmount?: number; rider?: DeliveryBoy }> {
  const docId = rider.docId || rider.id;
  const localRes = settleRiderCodCashLocal(docId, note);
  if (!localRes.success || !localRes.rider) {
    return localRes;
  }
  try {
    await setDoc(
      doc(db, 'deliveryBoys', docId),
      {
        codCashInHand: 0,
        totalCodSettled: localRes.rider.totalCodSettled ?? 0,
        lastCashSettledAt: localRes.rider.lastCashSettledAt || new Date().toISOString(),
        cashSettlementHistory: localRes.rider.cashSettlementHistory ?? [],
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Local fallback already applied
  }
  return localRes;
}

export async function assignOrderRiderFirestore(
  order: Order,
  rider: DeliveryBoy | null
): Promise<{ success: boolean; message: string; otp?: string }> {
  const otpToUse = order.deliveryOtp || generateDeliveryOtp();
  const localRes = assignOrderRiderLocal(order.id, rider, otpToUse);
  const nowIso = new Date().toISOString();

  if (!order.docId) {
    return localRes;
  }

  try {
    if (!rider) {
      await updateDoc(doc(db, 'orders', order.docId), {
        dispatchMode: order.trackingId ? 'courier' : '',
        deliveryBoyId: '',
        deliveryBoyName: '',
        deliveryBoyPhone: '',
        deliveryBoyEmail: '',
        deliveryBoyVehicle: '',
        deliveryAssignedAt: '',
        riderLiveLat: null,
        riderLiveLng: null,
        riderLocationUpdatedAt: '',
        ...(order.trackingId && order.dispatchMode === 'courier'
          ? {}
          : {
              deliveryBooked: false,
              bookingId: '',
              providerName: '',
              providerKey: '',
              deliveryBookingMode: '',
            }),
        updatedAt: nowIso,
      });
      return { success: true, message: `Rider unassigned from Order #${order.id}.`, otp: otpToUse };
    }

    const bookingId =
      order.bookingId ||
      `SB-IH-${order.id}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const assignActor = (auth.currentUser?.email || PRIMARY_STORE_OWNER_EMAIL).trim().toLowerCase();
    const updatedDeliveryHistory = buildAppendedDeliveryActivity(order, {
      event: 'assigned',
      label: `Delivery Partner Assigned (${rider.name})`,
      timestamp: nowIso,
      actor: assignActor,
      actorRole: 'admin',
      providerName: 'In-House Delivery Partners',
      bookingId,
      trackingId: `SB-ORDER-${order.id}`,
      note: `Assigned to ${rider.name} (${rider.vehicleArea}) · QR + 4-digit OTP active`,
    });

    await updateDoc(doc(db, 'orders', order.docId), {
      dispatchMode: 'rider',
      deliveryBoyId: rider.docId || rider.id,
      deliveryBoyName: rider.name,
      deliveryBoyPhone: rider.phone,
      deliveryBoyEmail: rider.email || '',
      deliveryBoyVehicle: rider.vehicleArea,
      deliveryAssignedAt: nowIso,
      deliveryOtp: otpToUse,
      deliveryOtpVerified: false,
      pincode: extractPincodeFromAddress(order.address, order.pincode),
      courierName: 'Smart Basket Rider',
      providerKey: 'in_house',
      providerName: 'In-House Delivery Partners',
      bookingId,
      trackingId: `SB-ORDER-${order.id}`,
      deliveryCharge:
        typeof order.deliveryCharge === 'number'
          ? order.deliveryCharge
          : Math.max(0, Number(order.deliveryFee || 0)),
      deliveryBooked: true,
      deliveryBookedAt: nowIso,
      deliveryBookingMode: 'in_house',
      trackingNote: `Assigned to Delivery Partner ${rider.name} (Booking ${bookingId})`,
      deliveryActivityHistory: updatedDeliveryHistory,
      updatedAt: nowIso,
    });

    const riderTargetId = (rider.uid || rider.docId || rider.id).trim();
    if (riderTargetId) {
      createNotificationFirestore({
        userId: riderTargetId,
        recipientId: rider.docId || rider.id,
        recipientRole: 'rider',
        type: 'delivery_assigned',
        title: `New Delivery Task Assigned — #${order.id}`,
        body: `Order #${order.id} for ${order.name} (${order.address}) has been assigned to you.${
          order.status === 'Packed' ? ' Ready for pickup now.' : ''
        }`,
        orderId: order.id,
        urgent: true,
        deepLink: {
          route: 'rider_active',
          targetId: order.id,
          label: 'Open Active Delivery',
        },
        deterministicId: `rider_assigned_${order.id}_${riderTargetId}`,
      }).catch(() => {});

      if (order.status === 'Packed') {
        createNotificationFirestore({
          userId: riderTargetId,
          recipientId: rider.docId || rider.id,
          recipientRole: 'rider',
          type: 'ready_for_pickup',
          title: `Order Ready for Pickup — #${order.id}`,
          body: `Order #${order.id} (${order.name}) is packed and ready for pickup. Tap to open Active Deliveries.`,
          orderId: order.id,
          urgent: true,
          deepLink: {
            route: 'rider_active',
            targetId: order.id,
            label: 'Open Active Delivery',
          },
          deterministicId: `rider_ready_pickup_${order.id}_${riderTargetId}`,
        }).catch(() => {});
      }
    }

    return {
      success: true,
      message: `Order #${order.id} assigned to ${rider.name}. Delivery OTP: ${otpToUse}`,
      otp: otpToUse,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function shipOrderViaCourierFirestore(
  order: Order,
  payload: {
    courierName: string;
    trackingId: string;
    trackingUrl?: string;
    trackingNote?: string;
    deliveryCharge?: number;
    providerKey?: DeliveryProviderKey;
  }
): Promise<{ success: boolean; message: string }> {
  const cleanCourier = payload.courierName.trim();
  const cleanAwb = payload.trackingId.trim();
  if (!cleanCourier || !cleanAwb) {
    return { success: false, message: 'Courier Partner Name and AWB Tracking Number are required.' };
  }

  const localRes = shipOrderViaCourierLocal(order.id, payload);
  if (!order.docId) {
    return localRes;
  }

  const nowIso = new Date().toISOString();
  const inferredKey: DeliveryProviderKey =
    payload.providerKey ||
    (cleanCourier.toLowerCase().includes('shiprocket')
      ? 'shiprocket'
      : cleanCourier.toLowerCase().includes('delhivery')
      ? 'delhivery'
      : cleanCourier.toLowerCase().includes('porter')
      ? 'porter'
      : 'custom');
  const bookingId =
    order.bookingId ||
    `SB-${inferredKey.slice(0, 2).toUpperCase()}-${order.id}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;
  const resolvedCharge =
    typeof payload.deliveryCharge === 'number' && Number.isFinite(payload.deliveryCharge)
      ? Math.max(0, Math.round(payload.deliveryCharge))
      : Math.max(0, Number(order.deliveryCharge ?? order.deliveryFee ?? 0));

  try {
    const courierActor = (auth.currentUser?.email || PRIMARY_STORE_OWNER_EMAIL).trim().toLowerCase();
    const updatedDeliveryHistory = buildAppendedDeliveryActivity(order, {
      event: 'in_transit',
      label: `In Transit via ${cleanCourier}`,
      timestamp: nowIso,
      actor: courierActor,
      actorRole: 'admin',
      providerName: cleanCourier,
      bookingId,
      trackingId: cleanAwb,
      note: (payload.trackingNote || '').trim() || `Manual Booking · AWB ${cleanAwb}`,
    });

    await updateDoc(doc(db, 'orders', order.docId), {
      dispatchMode: 'courier',
      status: 'Shipped',
      shippedAt: order.shippedAt || nowIso,
      courierName: cleanCourier,
      providerKey: inferredKey,
      providerName: cleanCourier,
      bookingId,
      trackingId: cleanAwb,
      trackingUrl: (payload.trackingUrl || '').trim(),
      deliveryCharge: resolvedCharge,
      deliveryBooked: true,
      deliveryBookedAt: nowIso,
      deliveryBookingMode: 'manual_external',
      trackingNote:
        (payload.trackingNote || '').trim() ||
        `Dispatched via ${cleanCourier} (Manual Booking · Ref ${bookingId})`,
      deliveryBoyId: '',
      deliveryBoyName: '',
      deliveryBoyPhone: '',
      deliveryBoyEmail: '',
      deliveryBoyVehicle: '',
      riderLiveLat: null,
      riderLiveLng: null,
      riderLocationUpdatedAt: '',
      deliveryActivityHistory: updatedDeliveryHistory,
      updatedAt: nowIso,
    });
    return {
      success: true,
      message: `Order #${order.id} dispatched via ${cleanCourier} (Booking: ${bookingId}, AWB: ${cleanAwb}).`,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function bookOrderLogisticsFirestore(params: {
  order: Order;
  booking: {
    providerKey: DeliveryProviderKey;
    providerName: string;
    bookingId: string;
    trackingId: string;
    trackingUrl: string;
    deliveryCharge: number;
    bookingMode: 'in_house' | 'manual_external';
    trackingNote: string;
  };
  rider?: DeliveryBoy | null;
  allowReassign?: boolean;
  adminEmail?: string;
}): Promise<{ success: boolean; message: string; otp?: string; bookingId?: string }> {
  const { order, booking, rider, allowReassign, adminEmail } = params;

  if (order.deliveryBooked && !allowReassign) {
    return {
      success: false,
      message: `Duplicate booking blocked: Order #${order.id} is already booked (${order.bookingId || order.providerName || 'Booked'}). Use Reassign / Re-Attempt to update.`,
    };
  }

  const nowIso = new Date().toISOString();
  const signedInEmail = (auth.currentUser?.email || adminEmail || PRIMARY_STORE_OWNER_EMAIL)
    .trim()
    .toLowerCase();
  const existingHistory = Array.isArray(order.activityHistory) ? order.activityHistory : [];
  const nextStatus: OrderStatus =
    booking.bookingMode === 'manual_external'
      ? 'Shipped'
      : order.status === 'Pending' || order.status === 'Placed'
      ? 'Confirmed'
      : order.status;

  const historyEntry: OrderActivityEntry = {
    status: nextStatus,
    label: allowReassign
      ? `Delivery Reassigned (${booking.providerName})`
      : `Delivery Booked (${booking.providerName})`,
    previousStatus: order.status,
    timestamp: nowIso,
    actor: signedInEmail,
    actorRole: 'admin',
    note: `${booking.bookingMode === 'in_house' ? 'In-House QR+OTP' : 'Manual External'} · Booking ${booking.bookingId} · Charge ₹${booking.deliveryCharge}`,
  };
  const updatedHistory = [...existingHistory, historyEntry].slice(-40);

  if (booking.bookingMode === 'in_house') {
    if (!rider) {
      return {
        success: false,
        message: 'Select an active approved In-House Delivery Partner.',
      };
    }
    const otpToUse = order.deliveryOtp || generateDeliveryOtp();
    assignOrderRiderLocal(order.id, rider, otpToUse);
    if (!order.docId) {
      return {
        success: true,
        otp: otpToUse,
        bookingId: booking.bookingId,
        message: `Order #${order.id} booked with ${rider.name} (${booking.bookingId}). Delivery OTP: ${otpToUse}`,
      };
    }
    try {
      await updateDoc(doc(db, 'orders', order.docId), {
        status: nextStatus,
        dispatchMode: 'rider',
        providerKey: 'in_house',
        providerName: booking.providerName,
        bookingId: booking.bookingId,
        trackingId: booking.trackingId || `SB-ORDER-${order.id}`,
        trackingUrl: '',
        deliveryCharge: Math.max(0, Math.round(booking.deliveryCharge)),
        deliveryBooked: true,
        deliveryBookedAt: nowIso,
        deliveryBookingMode: 'in_house',
        deliveryBoyId: rider.docId || rider.id,
        deliveryBoyName: rider.name,
        deliveryBoyPhone: rider.phone,
        deliveryBoyEmail: rider.email || '',
        deliveryBoyVehicle: rider.vehicleArea,
        deliveryAssignedAt: nowIso,
        deliveryOtp: otpToUse,
        deliveryOtpVerified: false,
        pincode: extractPincodeFromAddress(order.address, order.pincode),
        courierName: 'Smart Basket Rider',
        trackingNote: booking.trackingNote,
        activityHistory: updatedHistory,
        deliveryActivityHistory: buildAppendedDeliveryActivity(order, {
          event: 'assigned',
          label: allowReassign
            ? `Reassigned to ${rider.name} (${booking.providerName})`
            : `Booked & Assigned to ${rider.name}`,
          timestamp: nowIso,
          actor: signedInEmail,
          actorRole: 'admin',
          providerName: booking.providerName,
          bookingId: booking.bookingId,
          trackingId: booking.trackingId || `SB-ORDER-${order.id}`,
          note: `In-House QR + 4-digit OTP · Charge ₹${Math.max(0, Math.round(booking.deliveryCharge))}`,
        }),
        updatedAt: nowIso,
      });

      logAdminActivityFirestore({
        action: 'delivery_booked',
        category: 'order',
        summary: `Order #${order.id} booked via ${booking.providerName} (${rider.name} · ${booking.bookingId} · ₹${booking.deliveryCharge})`,
        targetId: String(order.id),
        adminEmail: signedInEmail,
      }).catch(() => {});

      return {
        success: true,
        otp: otpToUse,
        bookingId: booking.bookingId,
        message: `Order #${order.id} booked with ${rider.name} (${booking.bookingId}). 4-Digit OTP: ${otpToUse}`,
      };
    } catch (err) {
      return { success: false, message: getFirestoreErrorMessage(err) };
    }
  }

  // Manual External Provider Booking (Shiprocket, Delhivery, Porter, etc.)
  shipOrderViaCourierLocal(order.id, {
    courierName: booking.providerName,
    trackingId: booking.trackingId,
    trackingUrl: booking.trackingUrl,
    trackingNote: booking.trackingNote,
  });

  if (!order.docId) {
    return {
      success: true,
      bookingId: booking.bookingId,
      message: `Order #${order.id} booked via ${booking.providerName} (${booking.bookingId}).`,
    };
  }

  try {
    await updateDoc(doc(db, 'orders', order.docId), {
      status: 'Shipped',
      shippedAt: order.shippedAt || nowIso,
      dispatchMode: 'courier',
      providerKey: booking.providerKey,
      providerName: booking.providerName,
      bookingId: booking.bookingId,
      courierName: booking.providerName,
      trackingId: booking.trackingId,
      trackingUrl: booking.trackingUrl || '',
      deliveryCharge: Math.max(0, Math.round(booking.deliveryCharge)),
      deliveryBooked: true,
      deliveryBookedAt: nowIso,
      deliveryBookingMode: 'manual_external',
      trackingNote: booking.trackingNote,
      deliveryBoyId: '',
      deliveryBoyName: '',
      deliveryBoyPhone: '',
      deliveryBoyEmail: '',
      deliveryBoyVehicle: '',
      riderLiveLat: null,
      riderLiveLng: null,
      riderLocationUpdatedAt: '',
      activityHistory: updatedHistory,
      deliveryActivityHistory: buildAppendedDeliveryActivity(order, {
        event: 'in_transit',
        label: allowReassign
          ? `Rebooked & In Transit via ${booking.providerName}`
          : `Booked & In Transit via ${booking.providerName}`,
        timestamp: nowIso,
        actor: signedInEmail,
        actorRole: 'admin',
        providerName: booking.providerName,
        bookingId: booking.bookingId,
        trackingId: booking.trackingId,
        note: `Manual External Booking · AWB ${booking.trackingId} · Charge ₹${Math.max(0, Math.round(booking.deliveryCharge))}`,
      }),
      updatedAt: nowIso,
    });

    logAdminActivityFirestore({
      action: 'delivery_booked',
      category: 'order',
      summary: `Order #${order.id} booked via ${booking.providerName} (Manual Booking ${booking.bookingId} · AWB ${booking.trackingId} · ₹${booking.deliveryCharge})`,
      targetId: String(order.id),
      adminEmail: signedInEmail,
    }).catch(() => {});

    return {
      success: true,
      bookingId: booking.bookingId,
      message: `Order #${order.id} booked via ${booking.providerName} (Booking ${booking.bookingId} · AWB ${booking.trackingId}).`,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export function subscribeRiderOrdersFirestore(
  rider: DeliveryBoy,
  onData: (orders: Order[]) => void,
  onError?: (message: string) => void
): () => void {
  const riderUid = (auth.currentUser?.uid || rider.uid || rider.docId || rider.id || '').trim();
  const cleanEmail = (auth.currentUser?.email || rider.email || '').trim().toLowerCase();
  const riderKeys = new Set(
    [riderUid, rider.docId, rider.id, rider.uid, rider.riderId].filter(
      (v): v is string => Boolean(v && v.trim())
    )
  );
  const cleanPhone = rider.phone.replace(/\D/g, '').slice(-10);

  const matchesRider = (ord: Order): boolean => {
    if (ord.deliveryBoyId && riderKeys.has(ord.deliveryBoyId)) return true;
    if (
      cleanEmail &&
      ord.deliveryBoyEmail &&
      ord.deliveryBoyEmail.trim().toLowerCase() === cleanEmail
    ) {
      return true;
    }
    if (
      cleanPhone.length >= 10 &&
      ord.deliveryBoyPhone &&
      ord.deliveryBoyPhone.replace(/\D/g, '').slice(-10) === cleanPhone
    ) {
      return true;
    }
    return false;
  };

  const localMatches = getStoredOrdersLocal()
    .filter(matchesRider)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  if (localMatches.length > 0) {
    onData(localMatches);
  }

  // Strictly scope rider queries to orders assigned to this delivery partner (matches isAssignedRider rule)
  const scopedQueries: Array<{ key: string; q: ReturnType<typeof query> }> = [];
  if (riderUid) {
    scopedQueries.push({
      key: 'deliveryBoyId',
      q: query(collection(db, 'orders'), where('deliveryBoyId', '==', riderUid)),
    });
  }
  if (cleanEmail) {
    scopedQueries.push({
      key: 'deliveryBoyEmail',
      q: query(collection(db, 'orders'), where('deliveryBoyEmail', '==', cleanEmail)),
    });
  }

  if (scopedQueries.length === 0) {
    onData([]);
    return () => {};
  }

  const buckets = new Map<string, Order[]>();
  let disposed = false;

  const flush = () => {
    if (disposed) return;
    const deduped = new Map<string, Order>();
    buckets.forEach((items) => {
      items.forEach((ord) => deduped.set(ord.docId || String(ord.id), ord));
    });
    const list = Array.from(deduped.values())
      .filter(matchesRider)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    onData(list);
  };

  const unsubs = scopedQueries.map(({ key, q }) =>
    onSnapshot(
      q,
      (snapshot) => {
        if (disposed) return;
        buckets.set(
          key,
          snapshot.docs.map((d) => mapOrderDoc(d.id, d.data() as Record<string, unknown>))
        );
        flush();
      },
      (err) => {
        if (disposed) return;
        const fallback = getStoredOrdersLocal()
          .filter(matchesRider)
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        if (fallback.length > 0) onData(fallback);
        onError?.(getFirestoreErrorMessage(err));
      }
    )
  );

  return () => {
    disposed = true;
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // ignore unsubscribe cleanup errors
      }
    });
  };
}

export async function markOrderOutForDeliveryFirestore(
  order: Order,
  coords?: { lat: number; lng: number } | null,
  options?: { pickupScannedCode?: string }
): Promise<{ success: boolean; message: string }> {
  const localRes = markOrderOutForDeliveryLocal(order.id, coords);
  if (!order.docId) return localRes;

  const nowIso = new Date().toISOString();
  const ensuredOtp = (order.deliveryOtp || '').trim() || generateDeliveryOtp();
  const riderActor = order.deliveryBoyName || auth.currentUser?.email || 'Delivery Partner';
  const dlvEvents: DeliveryActivityEntry[] = [];
  if (options?.pickupScannedCode) {
    dlvEvents.push({
      event: 'picked_up',
      label: `Parcel Picked Up (QR Verified: ${options.pickupScannedCode})`,
      timestamp: nowIso,
      actor: riderActor,
      actorRole: 'rider',
      providerName: order.providerName || 'In-House Delivery Partners',
      ...(order.bookingId ? { bookingId: order.bookingId } : {}),
      trackingId: options.pickupScannedCode,
      note: 'Hub handover verified via parcel QR scan',
    });
  }
  dlvEvents.push({
    event: 'out_for_delivery',
    label: `Out for Delivery (${riderActor})`,
    timestamp: nowIso,
    actor: riderActor,
    actorRole: 'rider',
    providerName: order.providerName || 'In-House Delivery Partners',
    ...(order.bookingId ? { bookingId: order.bookingId } : {}),
    ...(order.trackingId ? { trackingId: order.trackingId } : {}),
    note: '4-digit Delivery OTP active for doorstep handover',
  });

  const updatePayload: Record<string, unknown> = {
    status: 'Out for Delivery',
    deliveryOutForDeliveryAt: nowIso,
    deliveryOtp: ensuredOtp,
    trackingNote: order.deliveryBoyName
      ? `Picked up from Bawana Hub & Out for Delivery with ${order.deliveryBoyName}`
      : 'Picked up & Out for Delivery',
    deliveryActivityHistory: buildAppendedDeliveryActivity(order, dlvEvents),
    updatedAt: nowIso,
  };
  if (options?.pickupScannedCode) {
    updatePayload.pickupScannedAt = nowIso;
    updatePayload.pickupScannedCode = options.pickupScannedCode;
  }
  if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
    updatePayload.riderLiveLat = coords.lat;
    updatePayload.riderLiveLng = coords.lng;
    updatePayload.riderLocationUpdatedAt = nowIso;
  }

  try {
    await updateDoc(doc(db, 'orders', order.docId), updatePayload);
    if (order.userId) {
      createNotificationFirestore({
        userId: order.userId,
        type: 'out_for_delivery',
        title: `Order #${order.id} Out for Delivery`,
        body: `${order.deliveryBoyName || 'Your delivery partner'} picked up your parcel and is on the way! Share OTP ${ensuredOtp} at your doorstep.`,
        orderId: order.id,
      }).catch(() => {});
    }
    return {
      success: true,
      message: options?.pickupScannedCode
        ? `Parcel ${options.pickupScannedCode} scanned! Order #${order.id} is now Out for Delivery.`
        : coords
        ? `Order #${order.id} marked Out for Delivery with Live GPS tracking active!`
        : `Order #${order.id} marked Out for Delivery.`,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function updateOrderRiderLocationFirestore(
  order: Order,
  lat: number,
  lng: number
): Promise<{ success: boolean; message: string }> {
  updateOrderRiderLocationLocal(order.id, lat, lng);
  if (!order.docId) {
    return { success: true, message: 'Live GPS location shared with customer.' };
  }
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'orders', order.docId), {
      riderLiveLat: lat,
      riderLiveLng: lng,
      riderLocationUpdatedAt: nowIso,
      updatedAt: nowIso,
    });
    return { success: true, message: 'Live GPS coordinates updated for customer!' };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function verifyAndDeliverOrderFirestore(
  order: Order,
  enteredOtp: string,
  rider?: DeliveryBoy | null,
  options?: {
    codConfirmed?: boolean;
    codCollectionMode?: 'Cash' | 'UPI';
    doorstepScannedAt?: string;
  }
): Promise<{ success: boolean; message: string; codCollected?: number }> {
  const cleanEntered = enteredOtp.replace(/\D/g, '').slice(0, 4);
  if (cleanEntered.length !== 4) {
    return { success: false, message: 'Please enter the 4-digit Delivery OTP provided by the customer.' };
  }
  const expectedOtp = (order.deliveryOtp || '').trim();
  if (expectedOtp && cleanEntered !== expectedOtp) {
    // Log failed Delivery OTP attempt in Firestore for automated Fraud Detection
    if (order.docId) {
      updateDoc(doc(db, 'orders', order.docId), {
        failedOtpAttempts: increment(1),
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
    }
    return { success: false, message: 'Incorrect Delivery OTP. Please verify the 4-digit code with the customer.' };
  }

  const wasAlreadyDelivered = order.status === 'Delivered';
  const isCod = !isOnlinePaidOrder(order);
  const collectionMode: 'Cash' | 'UPI' | undefined = isCod
    ? options?.codCollectionMode === 'UPI'
      ? 'UPI'
      : 'Cash'
    : undefined;

  if (isCod && options?.codConfirmed === false) {
    return {
      success: false,
      message: 'Please confirm COD Cash or Store UPI payment collection before marking Delivered.',
    };
  }

  const totalCodAmount = !wasAlreadyDelivered && isCod ? Math.max(0, Number(order.total_amount ?? order.total ?? 0)) : 0;
  // Only physical cash goes into rider's COD Cash-in-Hand ledger; Store UPI goes directly to merchant account
  const cashInHandAmount = collectionMode === 'Cash' ? totalCodAmount : 0;
  const riderDocId = rider?.docId || rider?.id || order.deliveryBoyId;
  const payoutAmount = rider?.perOrderPayout || order.riderPayoutAmount || DEFAULT_RIDER_PER_ORDER_PAYOUT;

  const localRes = verifyAndDeliverOrderLocal(
    order.id,
    cleanEntered,
    expectedOtp,
    riderDocId,
    cashInHandAmount
  );
  if (!localRes.success) return localRes;

  const nowIso = new Date().toISOString();

  if (order.docId) {
    try {
      const deliveryActor = rider?.name || order.deliveryBoyName || auth.currentUser?.email || 'Delivery Partner';
      const orderPatch: Record<string, unknown> = {
        status: 'Delivered',
        deliveryOtpVerified: true,
        codCashCollected: isCod,
        riderPayoutAmount: payoutAmount,
        deliveredAt: nowIso,
        trackingNote: order.deliveryBoyName
          ? `Delivered by ${order.deliveryBoyName} (Parcel Scan + OTP Verified${
              collectionMode === 'UPI' ? ' · Paid via Store UPI' : ''
            })`
          : 'Delivered (OTP Verified)',
        deliveryActivityHistory: buildAppendedDeliveryActivity(order, {
          event: 'delivered',
          label: 'Delivered (4-Digit OTP Verified)',
          timestamp: nowIso,
          actor: deliveryActor,
          actorRole: 'rider',
          providerName: order.providerName || 'In-House Delivery Partners',
          ...(order.bookingId ? { bookingId: order.bookingId } : {}),
          ...(order.trackingId ? { trackingId: order.trackingId } : {}),
          note: `Handover confirmed via QR scan & 4-digit OTP${
            collectionMode ? ` · COD collected via ${collectionMode}` : ''
          }`,
        }),
        updatedAt: nowIso,
      };
      if (options?.doorstepScannedAt) {
        orderPatch.doorstepScannedAt = options.doorstepScannedAt;
      }
      if (collectionMode) {
        orderPatch.codCollectionMode = collectionMode;
        if (collectionMode === 'UPI') {
          orderPatch.paymentStatus = 'PAID';
          orderPatch.paymentVerified = true;
        }
      }
      await updateDoc(doc(db, 'orders', order.docId), orderPatch);
      if (!wasAlreadyDelivered && !order.coinsAwarded && order.userId) {
        awardOrderSmartCoinsFirestore(order).catch(() => {});
      }
      if (order.userId) {
        createNotificationFirestore({
          userId: order.userId,
          type: 'delivered',
          title: `Order #${order.id} Delivered`,
          body: `Your order #${order.id} was delivered and verified via parcel scan & 4-digit OTP. Smart Coins credited to your wallet!`,
          orderId: order.id,
        }).catch(() => {});
      }
    } catch (err) {
      return { success: false, message: getFirestoreErrorMessage(err) };
    }
  }

  // Auto-increment rider's COD Cash in Hand in Firestore when physical Cash COD order is delivered
  if (cashInHandAmount > 0 && riderDocId) {
    try {
      const riderRef = doc(db, 'deliveryBoys', riderDocId);
      let currentCash = Number(rider?.codCashInHand || 0);
      try {
        const snap = await getDoc(riderRef);
        if (snap.exists()) {
          const d = snap.data() as Record<string, unknown>;
          if (typeof d.codCashInHand === 'number' && Number.isFinite(d.codCashInHand)) {
            currentCash = d.codCashInHand;
          }
        }
      } catch {
        // use local/known balance
      }
      const nextCash = Math.round((currentCash + cashInHandAmount) * 100) / 100;
      const cashPatch = {
        codCashInHand: nextCash,
        updatedAt: nowIso,
      };
      await setDoc(riderRef, cashPatch, { merge: true });
      await setDoc(doc(db, 'riders', riderDocId), cashPatch, { merge: true });
      if (rider?.uid && rider.uid !== riderDocId) {
        await setDoc(doc(db, 'riders', rider.uid), cashPatch, { merge: true });
      }
      if (!localRes.codCollected) {
        recordRiderCodCollectionLocal(riderDocId, cashInHandAmount);
      }
    } catch {
      // Local store already updated
    }
  }

  return {
    success: true,
    codCollected: totalCodAmount,
    message:
      totalCodAmount > 0
        ? collectionMode === 'UPI'
          ? `Order #${order.id} delivered! ₹${totalCodAmount.toLocaleString('en-IN')} received via Store UPI & ₹${payoutAmount} payout earned.`
          : `Order #${order.id} delivered! ₹${totalCodAmount.toLocaleString('en-IN')} COD cash collected & ₹${payoutAmount} payout earned.`
        : `Order #${order.id} verified & marked Delivered! ₹${payoutAmount} delivery payout earned.`,
  };
}

export async function sendDeliveryOtpAlertFirestore(
  order: Order
): Promise<{ success: boolean; otp?: string; message: string }> {
  const nowIso = new Date().toISOString();
  const otp = (order.deliveryOtp || '').trim() || generateDeliveryOtp();
  try {
    if (order.docId) {
      await updateDoc(doc(db, 'orders', order.docId), {
        deliveryOtp: otp,
        otpAlertSentAt: nowIso,
        updatedAt: nowIso,
      });
    }
    if (order.userId) {
      await createNotificationFirestore({
        userId: order.userId,
        type: 'out_for_delivery',
        title: `Doorstep Delivery OTP for Order #${order.id}`,
        body: `Your delivery partner is at your doorstep. Share 4-digit Delivery OTP: ${otp} (also visible in My Orders).`,
        orderId: order.id,
      }).catch(() => {});
    }
    return {
      success: true,
      otp,
      message: `OTP alert sent to ${order.name}. Ask customer to check My Orders or Notifications.`,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

function collectUniqueSellerUidsForOrder(order: Order): string[] {
  const set = new Set<string>();
  if (Array.isArray(order.sellerIds)) {
    order.sellerIds.forEach((uid) => {
      const cleaned = typeof uid === 'string' ? uid.trim() : '';
      if (cleaned) set.add(cleaned);
    });
  }
  if (Array.isArray(order.items)) {
    order.items.forEach((item) => {
      const cleaned = typeof item.sellerId === 'string' ? item.sellerId.trim() : '';
      if (cleaned) set.add(cleaned);
    });
  }
  return Array.from(set);
}

function normalizeStructuredFailureStatus(reason: FailedDeliveryReason): DeliveryFailureStatus {
  if (
    reason === 'Customer Unavailable' ||
    reason === 'Incorrect Address' ||
    reason === 'Provider Cancelled'
  ) {
    return reason;
  }
  return 'Customer Unavailable';
}

function sanitizeDeterministicNotifId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 120);
}

export async function logFailedDeliveryAttemptFirestore(
  order: Order,
  payload: {
    reason: FailedDeliveryReason;
    note?: string;
    rider?: DeliveryBoy | null;
    coords?: { lat: number; lng: number } | null;
    actorRole?: 'rider' | 'admin';
    actorName?: string;
  }
): Promise<{
  success: boolean;
  attemptCount: number;
  notifiedCustomer: boolean;
  notifiedSellerCount: number;
  message: string;
}> {
  const nowIso = new Date().toISOString();
  const existing = Array.isArray(order.deliveryAttempts) ? order.deliveryAttempts : [];
  const nextAttemptNumber = existing.length + 1;
  const structuredStatus = normalizeStructuredFailureStatus(payload.reason);
  const role: 'rider' | 'admin' = payload.actorRole || 'rider';
  const cleanNoteText = (payload.note || '').trim();
  const providerLabel =
    order.providerName ||
    order.courierName ||
    (order.deliveryBoyName ? 'In-House Delivery Partners' : 'Smart Basket Logistics');

  const newAttempt: DeliveryAttemptLog = {
    attemptNumber: nextAttemptNumber,
    reason: payload.reason,
    ...(cleanNoteText ? { note: cleanNoteText } : {}),
    ...(payload.rider?.riderId ? { riderId: payload.rider.riderId } : {}),
    ...(payload.rider?.name
      ? { riderName: payload.rider.name }
      : order.deliveryBoyName
      ? { riderName: order.deliveryBoyName }
      : {}),
    providerName: providerLabel,
    ...(order.bookingId ? { bookingId: order.bookingId } : {}),
    loggedByRole: role,
    attemptedAt: nowIso,
    ...(payload.coords && Number.isFinite(payload.coords.lat) && Number.isFinite(payload.coords.lng)
      ? { lat: payload.coords.lat, lng: payload.coords.lng }
      : {}),
  };

  const updatedAttempts = [...existing, newAttempt];
  const cleanNoteSuffix = cleanNoteText ? ` — ${cleanNoteText}` : '';
  const trackingNote = `Delivery Failed (Attempt #${nextAttemptNumber}): ${structuredStatus}${cleanNoteSuffix}`;

  const existingHistory = Array.isArray(order.activityHistory) ? order.activityHistory : [];
  const actorLabel =
    payload.actorName ||
    payload.rider?.name ||
    auth.currentUser?.email ||
    (role === 'admin' ? PRIMARY_STORE_OWNER_EMAIL : 'Delivery Partner');

  const historyEntry: OrderActivityEntry = {
    status: order.status,
    label: `Delivery Failed: ${structuredStatus} (Attempt #${nextAttemptNumber})`,
    previousStatus: order.status,
    timestamp: nowIso,
    actor: actorLabel,
    actorRole: role,
    note: cleanNoteText || `Reason: ${payload.reason}`,
  };
  const updatedHistory = [...existingHistory, historyEntry].slice(-40);

  try {
    if (order.docId) {
      await updateDoc(doc(db, 'orders', order.docId), {
        deliveryAttempts: updatedAttempts,
        deliveryFailureStatus: structuredStatus,
        deliveryFailureNote: cleanNoteText,
        deliveryAttemptState: 'failed',
        lastFailedAttemptReason: payload.reason,
        lastFailedAttemptAt: nowIso,
        trackingNote,
        activityHistory: updatedHistory,
        deliveryActivityHistory: buildAppendedDeliveryActivity(order, {
          event: 'failed',
          label: `Delivery Failed: ${structuredStatus} (Attempt #${nextAttemptNumber})`,
          timestamp: nowIso,
          actor: actorLabel,
          actorRole: role,
          providerName: providerLabel,
          ...(order.bookingId ? { bookingId: order.bookingId } : {}),
          ...(order.trackingId ? { trackingId: order.trackingId } : {}),
          note: cleanNoteText || `Reason: ${payload.reason}`,
        }),
        updatedAt: nowIso,
      });
    }

    // Deduplicated notifications to BOTH Customer and Seller(s) using deterministic doc IDs
    const notifiedUids = new Set<string>();
    let notifiedCustomer = false;
    let notifiedSellerCount = 0;

    if (order.userId && order.userId.trim()) {
      const custUid = order.userId.trim();
      notifiedUids.add(custUid);
      const custRes = await createNotificationFirestore({
        deterministicId: sanitizeDeterministicNotifId(
          `dlv_fail_${order.id}_att${nextAttemptNumber}_cust_${custUid}`
        ),
        userId: custUid,
        type: 'order_update',
        title: `Delivery Unsuccessful — ${structuredStatus} (Order #${order.id})`,
        body: `Attempt #${nextAttemptNumber} failed (${payload.reason}).${cleanNoteText ? ` Note: ${cleanNoteText}.` : ''} Smart Basket Bawana Hub will coordinate a re-attempt shortly.`,
        orderId: order.id,
      }).catch(() => ({ success: false }));
      if (custRes.success) notifiedCustomer = true;
    }

    const sellerUids = collectUniqueSellerUidsForOrder(order);
    for (const sUid of sellerUids) {
      if (notifiedUids.has(sUid)) continue;
      notifiedUids.add(sUid);
      const slrRes = await createNotificationFirestore({
        deterministicId: sanitizeDeterministicNotifId(
          `dlv_fail_${order.id}_att${nextAttemptNumber}_slr_${sUid}`
        ),
        userId: sUid,
        type: 'order_update',
        title: `Delivery Failure Logged — Order #${order.id} (${structuredStatus})`,
        body: `Attempt #${nextAttemptNumber} via ${providerLabel} failed (${payload.reason}).${cleanNoteText ? ` Note: ${cleanNoteText}.` : ''} Master Admin has been alerted to arrange a re-attempt or reassignment.`,
        orderId: order.id,
      }).catch(() => ({ success: false }));
      if (slrRes.success) notifiedSellerCount += 1;
    }

    if (role === 'admin') {
      logAdminActivityFirestore({
        action: 'delivery_failed_logged',
        category: 'order',
        summary: `Order #${order.id} marked failed (${structuredStatus} · Attempt #${nextAttemptNumber})${cleanNoteSuffix}`,
        targetId: String(order.id),
        adminEmail: auth.currentUser?.email || PRIMARY_STORE_OWNER_EMAIL,
      }).catch(() => {});
    }

    return {
      success: true,
      attemptCount: nextAttemptNumber,
      notifiedCustomer,
      notifiedSellerCount,
      message: `Delivery failure logged (${structuredStatus} · Attempt #${nextAttemptNumber}). Customer${
        notifiedSellerCount > 0 ? ` & ${notifiedSellerCount} seller(s)` : ''
      } notified without duplicates.`,
    };
  } catch (err) {
    return {
      success: false,
      attemptCount: existing.length,
      notifiedCustomer: false,
      notifiedSellerCount: 0,
      message: getFirestoreErrorMessage(err),
    };
  }
}

export async function arrangeDeliveryReattemptFirestore(params: {
  order: Order;
  actionType: 'reattempt_same' | 'reassign_rider' | 'reassign_provider';
  newRider?: DeliveryBoy | null;
  newBooking?: {
    providerKey: DeliveryProviderKey;
    providerName: string;
    bookingId: string;
    trackingId: string;
    trackingUrl: string;
    deliveryCharge: number;
    bookingMode: 'in_house' | 'manual_external';
    trackingNote: string;
  };
  note: string;
}): Promise<{ success: boolean; message: string; otp?: string }> {
  const signedInEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  if (signedInEmail !== PRIMARY_STORE_OWNER_EMAIL) {
    return {
      success: false,
      message: `Access denied: Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can arrange re-attempts or reassign failed deliveries.`,
    };
  }

  const { order, actionType, newRider, newBooking, note } = params;
  const cleanNote = note.trim();
  if (cleanNote.length < 3) {
    return {
      success: false,
      message: 'Please enter a short re-attempt or reassignment instruction note.',
    };
  }

  const nowIso = new Date().toISOString();
  const attempts = Array.isArray(order.deliveryAttempts) ? order.deliveryAttempts : [];
  const attemptMarker = attempts.length || 1;
  const existingHistory = Array.isArray(order.activityHistory) ? order.activityHistory : [];

  let updatePayload: Record<string, unknown> = {
    deliveryAttemptState: 'reattempt_scheduled',
    deliveryFailureStatus: '',
    deliveryFailureNote: '',
    reattemptScheduledAt: nowIso,
    reattemptNote: cleanNote,
    updatedAt: nowIso,
  };

  let summaryText = '';
  let customerBody = '';
  let otpResult: string | undefined = order.deliveryOtp;

  if (actionType === 'reassign_rider') {
    if (!newRider) {
      return { success: false, message: 'Select an active approved Delivery Partner to reassign.' };
    }
    const otpToUse = order.deliveryOtp || generateDeliveryOtp();
    otpResult = otpToUse;
    const bookingId =
      newBooking?.bookingId ||
      `SB-IH-${order.id}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const charge =
      typeof newBooking?.deliveryCharge === 'number'
        ? Math.max(0, Math.round(newBooking.deliveryCharge))
        : Math.max(0, Number(order.deliveryCharge ?? order.deliveryFee ?? 0));

    assignOrderRiderLocal(order.id, newRider, otpToUse);
    updatePayload = {
      ...updatePayload,
      status: 'Out for Delivery',
      dispatchMode: 'rider',
      providerKey: 'in_house',
      providerName: 'In-House Delivery Partners',
      bookingId,
      trackingId: `SB-ORDER-${order.id}`,
      trackingUrl: '',
      deliveryCharge: charge,
      deliveryBooked: true,
      deliveryBookedAt: nowIso,
      deliveryBookingMode: 'in_house',
      deliveryBoyId: newRider.docId || newRider.id,
      deliveryBoyName: newRider.name,
      deliveryBoyPhone: newRider.phone,
      deliveryBoyEmail: newRider.email || '',
      deliveryBoyVehicle: newRider.vehicleArea,
      deliveryAssignedAt: nowIso,
      deliveryOutForDeliveryAt: nowIso,
      deliveryOtp: otpToUse,
      deliveryOtpVerified: false,
      courierName: 'Smart Basket Rider',
      trackingNote: `Reassigned to ${newRider.name} for re-attempt (${bookingId}) — ${cleanNote}`,
    };
    summaryText = `Order #${order.id} reassigned to In-House Rider ${newRider.name} (${bookingId}) — ${cleanNote}`;
    customerBody = `Your order has been reassigned to Delivery Partner ${newRider.name} (${newRider.phone}) for a fresh delivery attempt. Use your 4-digit OTP at doorstep. Note: ${cleanNote}`;
  } else if (actionType === 'reassign_provider') {
    if (!newBooking || !newBooking.trackingId.trim()) {
      return {
        success: false,
        message: 'Provide the external courier provider and AWB / Tracking Reference to rebook.',
      };
    }
    shipOrderViaCourierLocal(order.id, {
      courierName: newBooking.providerName,
      trackingId: newBooking.trackingId,
      trackingUrl: newBooking.trackingUrl,
      trackingNote: `Rebooked via ${newBooking.providerName} (${newBooking.bookingId}) — ${cleanNote}`,
    });
    updatePayload = {
      ...updatePayload,
      status: 'Shipped',
      shippedAt: nowIso,
      dispatchMode: 'courier',
      providerKey: newBooking.providerKey,
      providerName: newBooking.providerName,
      bookingId: newBooking.bookingId,
      courierName: newBooking.providerName,
      trackingId: newBooking.trackingId,
      trackingUrl: newBooking.trackingUrl || '',
      deliveryCharge: Math.max(0, Math.round(newBooking.deliveryCharge)),
      deliveryBooked: true,
      deliveryBookedAt: nowIso,
      deliveryBookingMode: 'manual_external',
      deliveryBoyId: '',
      deliveryBoyName: '',
      deliveryBoyPhone: '',
      deliveryBoyEmail: '',
      deliveryBoyVehicle: '',
      riderLiveLat: null,
      riderLiveLng: null,
      riderLocationUpdatedAt: '',
      trackingNote: `Rebooked via ${newBooking.providerName} (Manual Booking ${newBooking.bookingId} · AWB ${newBooking.trackingId}) — ${cleanNote}`,
    };
    summaryText = `Order #${order.id} rebooked via ${newBooking.providerName} (${newBooking.bookingId} · AWB ${newBooking.trackingId}) — ${cleanNote}`;
    customerBody = `Your order has been rebooked via ${newBooking.providerName} (AWB: ${newBooking.trackingId}) for re-delivery. Note: ${cleanNote}`;
  } else {
    // reattempt_same
    const nextStatus: OrderStatus =
      order.dispatchMode === 'courier' ? 'Shipped' : 'Out for Delivery';
    updatePayload = {
      ...updatePayload,
      status: nextStatus,
      trackingNote: `Re-attempt scheduled with ${order.deliveryBoyName || order.providerName || order.courierName || 'Delivery Partner'} — ${cleanNote}`,
    };
    summaryText = `Re-attempt arranged for Order #${order.id} with existing partner — ${cleanNote}`;
    customerBody = `A fresh delivery re-attempt has been scheduled for your order. Instruction: ${cleanNote}`;
  }

  const historyEntry: OrderActivityEntry = {
    status: String(updatePayload.status || order.status),
    label:
      actionType === 'reassign_rider'
        ? `Re-Attempt: Reassigned to ${newRider?.name}`
        : actionType === 'reassign_provider'
        ? `Re-Attempt: Rebooked via ${newBooking?.providerName}`
        : 'Delivery Re-Attempt Scheduled',
    previousStatus: order.status,
    timestamp: nowIso,
    actor: signedInEmail,
    actorRole: 'admin',
    note: cleanNote,
  };
  updatePayload.activityHistory = [...existingHistory, historyEntry].slice(-40);
  updatePayload.deliveryActivityHistory = buildAppendedDeliveryActivity(order, {
    event: 'reattempt_scheduled',
    label:
      actionType === 'reassign_rider'
        ? `Re-Attempt: Reassigned to ${newRider?.name}`
        : actionType === 'reassign_provider'
        ? `Re-Attempt: Rebooked via ${newBooking?.providerName}`
        : 'Delivery Re-Attempt Scheduled',
    timestamp: nowIso,
    actor: signedInEmail,
    actorRole: 'admin',
    providerName:
      actionType === 'reassign_rider'
        ? 'In-House Delivery Partners'
        : actionType === 'reassign_provider'
        ? newBooking?.providerName
        : order.providerName || order.courierName || 'In-House Delivery Partners',
    ...(typeof updatePayload.bookingId === 'string' && updatePayload.bookingId
      ? { bookingId: updatePayload.bookingId }
      : order.bookingId
      ? { bookingId: order.bookingId }
      : {}),
    ...(typeof updatePayload.trackingId === 'string' && updatePayload.trackingId
      ? { trackingId: updatePayload.trackingId }
      : order.trackingId
      ? { trackingId: order.trackingId }
      : {}),
    note: cleanNote,
  });

  try {
    if (order.docId) {
      await updateDoc(doc(db, 'orders', order.docId), updatePayload);
    }

    // Deduplicated notifications to Customer + Seller(s)
    const notifiedUids = new Set<string>();
    if (order.userId && order.userId.trim()) {
      const custUid = order.userId.trim();
      notifiedUids.add(custUid);
      createNotificationFirestore({
        deterministicId: sanitizeDeterministicNotifId(
          `dlv_reatt_${order.id}_att${attemptMarker}_${actionType}_cust_${custUid}`
        ),
        userId: custUid,
        type: 'out_for_delivery',
        title: `Delivery Re-Attempt Arranged (Order #${order.id})`,
        body: customerBody,
        orderId: order.id,
      }).catch(() => {});
    }

    for (const sUid of collectUniqueSellerUidsForOrder(order)) {
      if (notifiedUids.has(sUid)) continue;
      notifiedUids.add(sUid);
      createNotificationFirestore({
        deterministicId: sanitizeDeterministicNotifId(
          `dlv_reatt_${order.id}_att${attemptMarker}_${actionType}_slr_${sUid}`
        ),
        userId: sUid,
        type: 'order_update',
        title: `Delivery Re-Attempt Arranged — Order #${order.id}`,
        body: summaryText,
        orderId: order.id,
      }).catch(() => {});
    }

    logAdminActivityFirestore({
      action: 'delivery_reattempt_arranged',
      category: 'order',
      summary: summaryText,
      targetId: String(order.id),
      adminEmail: signedInEmail,
    }).catch(() => {});

    return {
      success: true,
      otp: otpResult,
      message: summaryText,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

// ==================== DELIVERY SETTINGS (settings/delivery) ====================

function mapDeliverySettingsDoc(data?: Record<string, unknown> | null): DeliverySettings {
  if (!data) return DEFAULT_DELIVERY_SETTINGS;
  const freeDeliveryThreshold =
    typeof data.freeDeliveryThreshold === 'number' && Number.isFinite(data.freeDeliveryThreshold)
      ? Math.max(0, Math.round(data.freeDeliveryThreshold))
      : DEFAULT_DELIVERY_SETTINGS.freeDeliveryThreshold;
  const deliveryCharge =
    typeof data.deliveryCharge === 'number' && Number.isFinite(data.deliveryCharge)
      ? Math.max(0, Math.round(data.deliveryCharge))
      : DEFAULT_DELIVERY_SETTINGS.deliveryCharge;
  const platformFee =
    typeof data.platformFee === 'number' && Number.isFinite(data.platformFee)
      ? Math.max(0, Math.round(data.platformFee))
      : DEFAULT_DELIVERY_SETTINGS.platformFee;
  return {
    freeDeliveryThreshold,
    deliveryCharge,
    platformFee,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

export function subscribeDeliverySettingsFirestore(
  onData: (settings: DeliverySettings) => void,
  onError?: (message: string) => void
): () => void {
  onData(getDeliverySettingsLocal());
  const ref = doc(db, 'settings', 'delivery');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const mapped = mapDeliverySettingsDoc(snap.data() as Record<string, unknown>);
        saveDeliverySettingsLocal(mapped);
        onData(mapped);
      } else {
        const fallback = getDeliverySettingsLocal();
        onData(fallback);
      }
    },
    (err) => {
      onData(getDeliverySettingsLocal());
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

export async function saveDeliverySettingsFirestore(
  settings: DeliverySettings
): Promise<{ success: boolean; message: string; settings: DeliverySettings }> {
  const clean: DeliverySettings = {
    freeDeliveryThreshold: Math.max(0, Math.round(Number(settings.freeDeliveryThreshold) || 0)),
    deliveryCharge: Math.max(0, Math.round(Number(settings.deliveryCharge) || 0)),
    platformFee: Math.max(0, Math.round(Number(settings.platformFee) || 0)),
    updatedAt: new Date().toISOString(),
  };
  saveDeliverySettingsLocal(clean);
  try {
    await setDoc(doc(db, 'settings', 'delivery'), clean, { merge: true });
    return {
      success: true,
      settings: clean,
      message: `Delivery settings saved! Free delivery above ₹${clean.freeDeliveryThreshold.toLocaleString('en-IN')}.`,
    };
  } catch (err) {
    return {
      success: true,
      settings: clean,
      message: `Saved locally (${getFirestoreErrorMessage(err)})`,
    };
  }
}

// ==================== ADMIN-CONTROLLED STORE BANNER (settings/banner) ====================

function mapStoreBannerDoc(data: Record<string, unknown>): StoreBannerSettings | null {
  const title = typeof data.title === 'string' ? data.title.trim() : '';
  const subtitle = typeof data.subtitle === 'string' ? data.subtitle.trim() : '';
  const imageUrl = typeof data.imageUrl === 'string' ? data.imageUrl.trim() : '';
  const active = data.active !== false;
  const updatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : undefined;
  const banners = normalizePromoBanners(data.banners, {
    title,
    subtitle,
    imageUrl,
    active,
    updatedAt,
  });
  if (banners.length === 0 && !title && !imageUrl) return null;
  const firstActive = banners.find((b) => b.active) || null;
  return {
    title: firstActive ? firstActive.title : active ? title : '',
    subtitle: firstActive ? firstActive.subtitle : active ? subtitle || undefined : undefined,
    imageUrl: firstActive ? firstActive.imageUrl : active ? imageUrl : '',
    active: Boolean(firstActive),
    banners,
    updatedAt,
  };
}

export function subscribeStoreBannerFirestore(
  onData: (banner: StoreBannerSettings | null) => void,
  onError?: (message: string) => void
): () => void {
  const ref = doc(db, 'settings', 'banner');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const mapped = mapStoreBannerDoc(snap.data() as Record<string, unknown>);
        saveStoreBannerLocal(mapped);
        onData(mapped);
      } else {
        saveStoreBannerLocal(null);
        onData(null);
      }
    },
    (err) => {
      onData(getStoreBannerLocal());
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

export async function saveStoreBannerFirestore(
  banner: {
    title?: string;
    subtitle?: string;
    imageUrl?: string;
    active?: boolean;
    banners?: PromoBannerItem[];
  } | null
): Promise<{ success: boolean; message: string; banner: StoreBannerSettings | null }> {
  const signedInEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  if (signedInEmail !== PRIMARY_STORE_OWNER_EMAIL) {
    return {
      success: false,
      banner: getStoreBannerLocal(),
      message: `Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can publish or toggle homepage banners.`,
    };
  }

  const nowIso = new Date().toISOString();
  const normalizedBanners: PromoBannerItem[] = banner
    ? Array.isArray(banner.banners)
      ? normalizePromoBanners(banner.banners)
      : normalizePromoBanners(undefined, {
          title: banner.title,
          subtitle: banner.subtitle,
          imageUrl: banner.imageUrl,
          active: banner.active,
          updatedAt: nowIso,
        })
    : [];

  if (normalizedBanners.length === 0) {
    saveStoreBannerLocal(null);
    try {
      await setDoc(
        doc(db, 'settings', 'banner'),
        { title: '', subtitle: '', imageUrl: '', active: false, banners: [], updatedAt: nowIso },
        { merge: true }
      );
      logAdminActivityFirestore({
        action: 'banner_updated',
        category: 'settings',
        targetId: 'settings/banner',
        summary: 'Cleared all promotional Homepage banners.',
      }).catch(() => {});
      return { success: true, banner: null, message: 'All promotional banners removed from Home Screen.' };
    } catch (err) {
      return {
        success: true,
        banner: null,
        message: `Banner cleared locally (${getFirestoreErrorMessage(err)})`,
      };
    }
  }

  const firstActive = normalizedBanners.find((b) => b.active) || null;
  const cleanBannersForDoc = normalizedBanners.map((b) => ({
    id: b.id,
    title: b.title.trim(),
    subtitle: (b.subtitle || '').trim(),
    imageUrl: b.imageUrl.trim(),
    badge: (b.badge || '').trim(),
    active: Boolean(b.active),
    createdAt: b.createdAt || nowIso,
  }));

  const nextBanner: StoreBannerSettings = {
    title: firstActive ? firstActive.title : '',
    subtitle: firstActive?.subtitle,
    imageUrl: firstActive ? firstActive.imageUrl : '',
    active: Boolean(firstActive),
    banners: normalizedBanners,
    updatedAt: nowIso,
  };
  saveStoreBannerLocal(nextBanner);
  try {
    await setDoc(
      doc(db, 'settings', 'banner'),
      {
        title: firstActive ? firstActive.title : '',
        subtitle: firstActive?.subtitle || '',
        imageUrl: firstActive ? firstActive.imageUrl : '',
        active: Boolean(firstActive),
        banners: cleanBannersForDoc,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    const activeCount = normalizedBanners.filter((b) => b.active).length;
    logAdminActivityFirestore({
      action: 'banner_updated',
      category: 'settings',
      targetId: 'settings/banner',
      summary: `Updated Homepage banners (${activeCount} active of ${normalizedBanners.length} total).`,
    }).catch(() => {});
    return {
      success: true,
      banner: nextBanner,
      message:
        activeCount > 0
          ? `${activeCount} promotional banner${activeCount === 1 ? '' : 's'} synced live to Home Screen!`
          : 'Banners saved (all currently toggled off from Home Screen).',
    };
  } catch (err) {
    return {
      success: true,
      banner: nextBanner,
      message: `Banner saved locally (${getFirestoreErrorMessage(err)})`,
    };
  }
}

// ==================== COUPONS & PROMO CODES (coupons + legacy promo_codes) ====================

function parseFirestoreExpiryValue(raw: unknown): string | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (typeof raw === 'object' && raw !== null && 'toDate' in raw && typeof (raw as { toDate?: unknown }).toDate === 'function') {
    try {
      return (raw as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function mapPromoCodeDoc(docId: string, data: Record<string, unknown>): PromoCode {
  const code = String(data.code || docId).trim().toUpperCase();
  const rawType = String(
    data.discountTypeCanonical || data.discountType || data.type || 'FIXED'
  )
    .trim()
    .toLowerCase();
  const discountType: 'flat' | 'percent' =
    rawType === 'percent' || rawType === 'percentage' ? 'percent' : 'flat';
  const rawCategoryIds = Array.isArray(data.categoryIds)
    ? Array.from(
        new Set(
          data.categoryIds
            .map((v) => Math.floor(Number(v)))
            .filter((v) => Number.isFinite(v) && v > 0)
        )
      )
    : [];
  const rawSellerIds = Array.isArray(data.sellerIds)
    ? Array.from(new Set(data.sellerIds.map((v) => String(v || '').trim()).filter(Boolean)))
    : [];
  const rawUsageByUser: Record<string, number> = {};
  if (data.usageByUser && typeof data.usageByUser === 'object' && !Array.isArray(data.usageByUser)) {
    Object.entries(data.usageByUser as Record<string, unknown>).forEach(([k, v]) => {
      const n = Math.max(0, Math.floor(Number(v) || 0));
      if (k.trim() && n > 0) {
        rawUsageByUser[k.trim()] = n;
      }
    });
  }
  const startsAt =
    parseFirestoreExpiryValue(data.startsAt) ||
    parseFirestoreExpiryValue(data.startDate) ||
    parseFirestoreExpiryValue(data.validFrom);
  const expiresAt =
    parseFirestoreExpiryValue(data.expiresAt) ||
    parseFirestoreExpiryValue(data.expiryDate) ||
    parseFirestoreExpiryValue(data.validUntil);
  const rawMaxUsesPerUser = data.maxUsesPerUser ?? data.perUserLimit;
  const maxUsesPerUser =
    rawMaxUsesPerUser !== undefined &&
    rawMaxUsesPerUser !== null &&
    Number(rawMaxUsesPerUser) > 0
      ? Math.floor(Number(rawMaxUsesPerUser))
      : undefined;
  const rawMaxTotalUses = data.maxTotalUses ?? data.usageLimit;
  const maxTotalUses =
    rawMaxTotalUses !== undefined &&
    rawMaxTotalUses !== null &&
    Number(rawMaxTotalUses) > 0
      ? Math.floor(Number(rawMaxTotalUses))
      : undefined;
  const rawMaxDiscount = data.maxDiscount ?? data.maxDiscountAmount;
  const rawDiscountValue = data.discountValue ?? data.value ?? data.amount ?? 0;
  const rawMinOrder = data.minOrderValue ?? data.minOrderAmount ?? data.minOrder ?? 0;
  const activeFlag =
    data.active !== undefined
      ? data.active !== false
      : data.isActive !== undefined
      ? data.isActive !== false
      : true;
  const combinableFlag =
    typeof data.combinable === 'boolean'
      ? data.combinable
      : typeof data.stackable === 'boolean'
      ? data.stackable
      : true;
  const createdRaw =
    parseFirestoreExpiryValue(data.created_at) ||
    parseFirestoreExpiryValue(data.createdAt) ||
    new Date().toISOString();

  return {
    id: String(data.id || docId),
    docId,
    code,
    discountType,
    discountTypeCanonical: discountType === 'percent' ? 'PERCENTAGE' : 'FIXED',
    discountValue: Math.max(0, Number(rawDiscountValue) || 0),
    maxDiscount:
      rawMaxDiscount !== undefined && rawMaxDiscount !== null && Number(rawMaxDiscount) > 0
        ? Number(rawMaxDiscount)
        : undefined,
    minOrderValue: Math.max(0, Number(rawMinOrder) || 0),
    ...(rawCategoryIds.length > 0 ? { categoryIds: rawCategoryIds } : {}),
    ...(rawSellerIds.length > 0 ? { sellerIds: rawSellerIds } : {}),
    ...(startsAt ? { startsAt } : {}),
    ...(expiresAt ? { expiresAt } : {}),
    ...(maxTotalUses ? { maxTotalUses } : {}),
    ...(maxUsesPerUser ? { maxUsesPerUser } : {}),
    combinable: combinableFlag,
    ...(Object.keys(rawUsageByUser).length > 0 ? { usageByUser: rawUsageByUser } : {}),
    description:
      typeof data.description === 'string' && data.description.trim()
        ? data.description.trim()
        : typeof data.title === 'string' && data.title.trim()
        ? data.title.trim()
        : undefined,
    active: activeFlag,
    usedCount: Math.max(0, Number(data.usedCount ?? 0)),
    created_at: createdRaw,
    updatedAt: parseFirestoreExpiryValue(data.updatedAt),
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
  };
}

export async function writeCouponAuditLogFirestore(entry: {
  couponCode: string;
  couponId?: string;
  eventType: CouponAuditEventType;
  actorId?: string;
  actorEmail?: string;
  actorRole?: 'admin' | 'customer' | 'system';
  orderId?: number;
  orderDocId?: string;
  orderNumber?: string;
  discountAmount?: number;
  orderSubtotal?: number;
  orderTotal?: number;
  reason?: string;
  summary: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const cleanCode = entry.couponCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'COUPON';
  const logId = `cal_${Date.now()}_${cleanCode}_${Math.random().toString(36).slice(2, 7)}`.slice(0, 120);
  const payload: CouponAuditLog = {
    id: logId,
    couponCode: cleanCode,
    couponId: entry.couponId || cleanCode,
    eventType: entry.eventType,
    actorId: entry.actorId || auth.currentUser?.uid || undefined,
    actorEmail: (entry.actorEmail || auth.currentUser?.email || '').trim().toLowerCase() || undefined,
    actorRole: entry.actorRole || 'admin',
    ...(entry.orderId !== undefined ? { orderId: entry.orderId } : {}),
    ...(entry.orderDocId ? { orderDocId: entry.orderDocId } : {}),
    ...(entry.orderNumber ? { orderNumber: entry.orderNumber } : {}),
    ...(entry.discountAmount !== undefined ? { discountAmount: entry.discountAmount } : {}),
    ...(entry.orderSubtotal !== undefined ? { orderSubtotal: entry.orderSubtotal } : {}),
    ...(entry.orderTotal !== undefined ? { orderTotal: entry.orderTotal } : {}),
    ...(entry.reason ? { reason: entry.reason.slice(0, 300) } : {}),
    summary: entry.summary.slice(0, 400),
    createdAt: nowIso,
  };
  try {
    await setDoc(doc(db, 'couponAuditLogs', logId), payload);
  } catch {
    // Non-blocking audit log write
  }
}

export function subscribeCouponAuditLogsFirestore(
  onData: (logs: CouponAuditLog[]) => void,
  onError?: (message: string) => void
): () => void {
  const q = query(collection(db, 'couponAuditLogs'), orderBy('createdAt', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: CouponAuditLog[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: typeof data.id === 'string' && data.id ? data.id : d.id,
          docId: d.id,
          couponCode: String(data.couponCode || '').toUpperCase(),
          couponId: typeof data.couponId === 'string' ? data.couponId : undefined,
          eventType: (typeof data.eventType === 'string'
            ? data.eventType.toUpperCase()
            : 'UPDATED') as CouponAuditEventType,
          actorId: typeof data.actorId === 'string' ? data.actorId : undefined,
          actorEmail: typeof data.actorEmail === 'string' ? data.actorEmail : undefined,
          actorRole:
            data.actorRole === 'admin' || data.actorRole === 'customer' || data.actorRole === 'system'
              ? data.actorRole
              : 'system',
          orderId: typeof data.orderId === 'number' ? data.orderId : undefined,
          orderDocId: typeof data.orderDocId === 'string' ? data.orderDocId : undefined,
          orderNumber: typeof data.orderNumber === 'string' ? data.orderNumber : undefined,
          discountAmount:
            typeof data.discountAmount === 'number' ? data.discountAmount : undefined,
          orderSubtotal:
            typeof data.orderSubtotal === 'number' ? data.orderSubtotal : undefined,
          orderTotal: typeof data.orderTotal === 'number' ? data.orderTotal : undefined,
          reason: typeof data.reason === 'string' ? data.reason : undefined,
          summary: String(data.summary || ''),
          createdAt:
            parseFirestoreExpiryValue(data.createdAt) || new Date().toISOString(),
        };
      });
      onData(list);
    },
    (err) => {
      onData([]);
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

export function subscribePromoCodesFirestore(
  onData: (promos: PromoCode[]) => void,
  onError?: (message: string) => void
): () => void {
  const couponsByCode = new Map<string, PromoCode>();
  const legacyByCode = new Map<string, PromoCode>();
  let couponsReady = false;
  let legacyReady = false;

  const emitMerged = () => {
    const merged = new Map<string, PromoCode>();
    legacyByCode.forEach((p, code) => merged.set(code, p));
    // Canonical `coupons` collection takes precedence over legacy `promo_codes`
    couponsByCode.forEach((p, code) => merged.set(code, p));
    const list = Array.from(merged.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    if (couponsReady || legacyReady) {
      savePromoCodesLocal(list);
      onData(list);
    }
  };

  const unsubCoupons = onSnapshot(
    collection(db, 'coupons'),
    (snapshot) => {
      couponsByCode.clear();
      snapshot.docs.forEach((d) => {
        const mapped = mapPromoCodeDoc(d.id, d.data() as Record<string, unknown>);
        if (mapped.code) couponsByCode.set(mapped.code, mapped);
      });
      couponsReady = true;
      emitMerged();
    },
    (err) => {
      couponsReady = true;
      emitMerged();
      onError?.(getFirestoreErrorMessage(err));
    }
  );

  const unsubLegacy = onSnapshot(
    collection(db, 'promo_codes'),
    (snapshot) => {
      legacyByCode.clear();
      snapshot.docs.forEach((d) => {
        const mapped = mapPromoCodeDoc(d.id, d.data() as Record<string, unknown>);
        if (mapped.code) legacyByCode.set(mapped.code, mapped);
      });
      legacyReady = true;
      emitMerged();
    },
    () => {
      legacyReady = true;
      emitMerged();
    }
  );

  return () => {
    unsubCoupons();
    unsubLegacy();
  };
}

export async function savePromoCodeFirestore(input: {
  id?: string;
  docId?: string;
  code: string;
  discountType: 'flat' | 'percent';
  discountValue: number;
  maxDiscount?: number;
  minOrderValue: number;
  categoryIds?: number[];
  sellerIds?: string[];
  startsAt?: string;
  expiresAt?: string;
  maxTotalUses?: number;
  maxUsesPerUser?: number;
  combinable?: boolean;
  description?: string;
  active: boolean;
}): Promise<{ success: boolean; message: string; promo?: PromoCode }> {
  const cleanCode = input.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (cleanCode.length < 3 || cleanCode.length > 32) {
    return { success: false, message: 'Coupon code must be 3 to 32 alphanumeric characters.' };
  }
  const discountVal = Math.round(Number(input.discountValue) || 0);
  if (discountVal <= 0) {
    return { success: false, message: 'Discount value must be greater than 0.' };
  }
  if (input.discountType === 'percent' && discountVal > 100) {
    return { success: false, message: 'Percentage discount cannot exceed 100%.' };
  }
  const minOrder = Math.max(0, Math.round(Number(input.minOrderValue) || 0));
  const maxDisc =
    input.discountType === 'percent' && input.maxDiscount && Number(input.maxDiscount) > 0
      ? Math.round(Number(input.maxDiscount))
      : undefined;

  const cleanCategoryIds = Array.isArray(input.categoryIds)
    ? Array.from(
        new Set(
          input.categoryIds
            .map((id) => Math.floor(Number(id)))
            .filter((id) => Number.isFinite(id) && id > 0)
        )
      )
    : [];

  const cleanSellerIds = Array.isArray(input.sellerIds)
    ? Array.from(new Set(input.sellerIds.map((s) => String(s || '').trim()).filter(Boolean)))
    : [];

  let cleanStartsAt: string | undefined = undefined;
  let parsedStartMs: number | null = null;
  if (input.startsAt && input.startsAt.trim()) {
    const rawStart = input.startsAt.trim();
    const parsedStart = /^\d{4}-\d{2}-\d{2}$/.test(rawStart)
      ? new Date(`${rawStart}T00:00:00.000`)
      : new Date(rawStart);
    if (Number.isNaN(parsedStart.getTime())) {
      return { success: false, message: 'Please enter a valid coupon start date.' };
    }
    parsedStartMs = parsedStart.getTime();
    cleanStartsAt = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : parsedStart.toISOString();
  }

  let cleanExpiresAt: string | undefined = undefined;
  let parsedExpMs: number | null = null;
  if (input.expiresAt && input.expiresAt.trim()) {
    const rawExp = input.expiresAt.trim();
    const parsedExp = /^\d{4}-\d{2}-\d{2}$/.test(rawExp)
      ? new Date(`${rawExp}T23:59:59.999`)
      : new Date(rawExp);
    if (Number.isNaN(parsedExp.getTime())) {
      return { success: false, message: 'Please enter a valid coupon expiry date.' };
    }
    parsedExpMs = parsedExp.getTime();
    cleanExpiresAt = /^\d{4}-\d{2}-\d{2}$/.test(rawExp) ? rawExp : parsedExp.toISOString();
  }

  if (parsedStartMs !== null && parsedExpMs !== null && parsedExpMs < parsedStartMs) {
    return { success: false, message: 'Expiry date must be on or after the start date.' };
  }

  let cleanMaxTotalUses: number | undefined = undefined;
  if (input.maxTotalUses !== undefined && input.maxTotalUses !== null && Number(input.maxTotalUses) !== 0) {
    const numTotal = Math.floor(Number(input.maxTotalUses));
    if (!Number.isFinite(numTotal) || numTotal < 1 || numTotal > 1_000_000) {
      return {
        success: false,
        message: 'Total usage limit must be between 1 and 1,000,000 (or blank for unlimited).',
      };
    }
    cleanMaxTotalUses = numTotal;
  }

  let cleanMaxUsesPerUser: number | undefined = undefined;
  if (input.maxUsesPerUser !== undefined && input.maxUsesPerUser !== null && Number(input.maxUsesPerUser) !== 0) {
    const numLimit = Math.floor(Number(input.maxUsesPerUser));
    if (!Number.isFinite(numLimit) || numLimit < 1 || numLimit > 1000) {
      return {
        success: false,
        message: 'Per-customer usage limit must be between 1 and 1000 (or blank for unlimited).',
      };
    }
    cleanMaxUsesPerUser = numLimit;
  }

  if (cleanMaxTotalUses && cleanMaxUsesPerUser && cleanMaxUsesPerUser > cleanMaxTotalUses) {
    return {
      success: false,
      message: 'Per-customer limit cannot exceed the global total usage limit.',
    };
  }

  const combinable = input.combinable !== false;
  const existingList = getPromoCodesLocal();
  const existing = existingList.find(
    (p) => p.code.toUpperCase() === cleanCode || (input.docId && p.docId === input.docId)
  );
  const nowIso = new Date().toISOString();
  const docId = input.docId || cleanCode;
  const adminEmail = (auth.currentUser?.email || '').trim().toLowerCase() || undefined;
  const discountTypeCanonical: 'PERCENTAGE' | 'FIXED' =
    input.discountType === 'percent' ? 'PERCENTAGE' : 'FIXED';

  const promo: PromoCode = {
    id: existing?.id || docId,
    docId,
    code: cleanCode,
    discountType: input.discountType,
    discountTypeCanonical,
    discountValue: discountVal,
    maxDiscount: maxDisc,
    minOrderValue: minOrder,
    ...(cleanCategoryIds.length > 0 ? { categoryIds: cleanCategoryIds } : {}),
    ...(cleanSellerIds.length > 0 ? { sellerIds: cleanSellerIds } : {}),
    ...(cleanStartsAt ? { startsAt: cleanStartsAt } : {}),
    ...(cleanExpiresAt ? { expiresAt: cleanExpiresAt } : {}),
    ...(cleanMaxTotalUses ? { maxTotalUses: cleanMaxTotalUses } : {}),
    ...(cleanMaxUsesPerUser ? { maxUsesPerUser: cleanMaxUsesPerUser } : {}),
    combinable,
    ...(existing?.usageByUser ? { usageByUser: existing.usageByUser } : {}),
    description:
      input.description?.trim() ||
      (input.discountType === 'percent'
        ? `${discountVal}% OFF${maxDisc ? ` up to ₹${maxDisc}` : ''} on orders above ₹${minOrder}`
        : `Flat ₹${discountVal} OFF on orders above ₹${minOrder}`),
    active: input.active,
    usedCount: existing?.usedCount || 0,
    created_at: existing?.created_at || nowIso,
    updatedAt: nowIso,
    updatedBy: adminEmail,
  };

  try {
    const payload: Record<string, unknown> = {
      id: promo.id,
      code: promo.code,
      discountType: promo.discountType,
      discountTypeCanonical,
      discountValue: promo.discountValue,
      minOrderValue: promo.minOrderValue,
      combinable,
      description: promo.description || '',
      active: promo.active,
      isActive: promo.active,
      usedCount: promo.usedCount || 0,
      created_at: promo.created_at,
      updatedAt: nowIso,
      ...(adminEmail ? { updatedBy: adminEmail } : {}),
      maxDiscount: maxDisc ?? deleteField(),
      categoryIds: cleanCategoryIds.length > 0 ? cleanCategoryIds : deleteField(),
      sellerIds: cleanSellerIds.length > 0 ? cleanSellerIds : deleteField(),
      startsAt: cleanStartsAt ?? deleteField(),
      expiresAt: cleanExpiresAt ?? deleteField(),
      maxTotalUses: cleanMaxTotalUses ?? deleteField(),
      maxUsesPerUser: cleanMaxUsesPerUser ?? deleteField(),
    };
    await setDoc(doc(db, 'coupons', docId), payload, { merge: true });
    await setDoc(doc(db, 'promo_codes', docId), payload, { merge: true }).catch(() => {});

    const nextLocal = [
      promo,
      ...existingList.filter((p) => p.docId !== docId && p.code.toUpperCase() !== cleanCode),
    ];
    savePromoCodesLocal(nextLocal);

    const isUpdate = Boolean(existing || input.docId);
    const summaryText = `${isUpdate ? 'Updated' : 'Created'} coupon ${cleanCode} (${
      promo.discountType === 'percent'
        ? `${promo.discountValue}%${maxDisc ? ` cap ₹${maxDisc}` : ''}`
        : `Fixed ₹${promo.discountValue}`
    }, min ₹${promo.minOrderValue}${cleanStartsAt ? `, starts ${cleanStartsAt}` : ''}${
      cleanExpiresAt ? `, expires ${cleanExpiresAt}` : ''
    }${cleanMaxTotalUses ? `, global limit ${cleanMaxTotalUses}` : ''}${
      cleanMaxUsesPerUser ? `, ${cleanMaxUsesPerUser}/customer` : ''
    }, ${combinable ? 'stackable' : 'non-stackable'}${
      cleanCategoryIds.length > 0 ? `, ${cleanCategoryIds.length} categories` : ''
    }${cleanSellerIds.length > 0 ? `, ${cleanSellerIds.length} sellers` : ''}).`;

    void writeCouponAuditLogFirestore({
      couponCode: cleanCode,
      couponId: docId,
      eventType: isUpdate ? 'UPDATED' : 'CREATED',
      actorRole: 'admin',
      summary: summaryText,
    });
    logAdminActivityFirestore({
      action: isUpdate ? 'promo_code_updated' : 'promo_code_created',
      category: 'promo',
      targetId: cleanCode,
      summary: summaryText,
    }).catch(() => {});
    return { success: true, promo, message: `Coupon ${cleanCode} saved to Firestore (coupons/${docId}).` };
  } catch (err) {
    return {
      success: false,
      message: `Unable to save coupon ${cleanCode}: ${getFirestoreErrorMessage(err)}`,
    };
  }
}

export async function togglePromoCodeActiveFirestore(
  promo: PromoCode
): Promise<{ success: boolean; message: string }> {
  const nextActive = !promo.active;
  const docId = promo.docId || promo.code;
  const nowIso = new Date().toISOString();
  const adminEmail = (auth.currentUser?.email || '').trim().toLowerCase() || undefined;

  const patch: Record<string, unknown> = {
    active: nextActive,
    isActive: nextActive,
    updatedAt: nowIso,
    ...(adminEmail ? { updatedBy: adminEmail } : {}),
  };
  try {
    await updateDoc(doc(db, 'coupons', docId), patch).catch(async () => {
      // If coupon only existed in legacy `promo_codes`, migrate it into `coupons` on toggle
      await setDoc(
        doc(db, 'coupons', docId),
        {
          id: promo.id || docId,
          code: promo.code,
          discountType: promo.discountType,
          discountTypeCanonical: promo.discountType === 'percent' ? 'PERCENTAGE' : 'FIXED',
          discountValue: promo.discountValue,
          minOrderValue: promo.minOrderValue,
          combinable: promo.combinable !== false,
          description: promo.description || '',
          usedCount: promo.usedCount || 0,
          created_at: promo.created_at,
          ...patch,
        },
        { merge: true }
      );
    });
    await updateDoc(doc(db, 'promo_codes', docId), patch).catch(() => {});

    const list = getPromoCodesLocal().map((p) =>
      p.code === promo.code || p.docId === docId ? { ...p, active: nextActive } : p
    );
    savePromoCodesLocal(list);

    void writeCouponAuditLogFirestore({
      couponCode: promo.code,
      couponId: docId,
      eventType: nextActive ? 'ACTIVATED' : 'DEACTIVATED',
      actorRole: 'admin',
      summary: `Admin ${nextActive ? 'activated' : 'deactivated'} coupon ${promo.code}.`,
    });

    return {
      success: true,
      message: `Coupon ${promo.code} ${nextActive ? 'activated' : 'deactivated'}.`,
    };
  } catch (err) {
    return {
      success: false,
      message: `Failed to update coupon status: ${getFirestoreErrorMessage(err)}`,
    };
  }
}

export async function deletePromoCodeFirestore(
  promo: PromoCode
): Promise<{ success: boolean; message: string }> {
  const docId = promo.docId || promo.code;
  try {
    await Promise.allSettled([
      deleteDoc(doc(db, 'coupons', docId)),
      deleteDoc(doc(db, 'promo_codes', docId)),
    ]);
    const list = getPromoCodesLocal().filter((p) => p.code !== promo.code && p.docId !== docId);
    savePromoCodesLocal(list);

    void writeCouponAuditLogFirestore({
      couponCode: promo.code,
      couponId: docId,
      eventType: 'DELETED',
      actorRole: 'admin',
      summary: `Admin deleted coupon ${promo.code}.`,
    });
    logAdminActivityFirestore({
      action: 'promo_code_deleted',
      category: 'promo',
      targetId: promo.code,
      summary: `Deleted coupon ${promo.code}.`,
    }).catch(() => {});
    return { success: true, message: `Coupon ${promo.code} deleted.` };
  } catch (err) {
    return {
      success: false,
      message: `Failed to delete coupon: ${getFirestoreErrorMessage(err)}`,
    };
  }
}

export async function incrementPromoCodeUsageFirestore(
  promoCode?: string,
  userId?: string
): Promise<void> {
  const cleanCode = (promoCode || '').trim().toUpperCase();
  if (!cleanCode) return;
  const safeUserKey = sanitizePromoUsageKey(userId || auth.currentUser?.uid);
  const list = getPromoCodesLocal().map((p) => {
    if (p.code.toUpperCase() !== cleanCode) return p;
    const nextUsageByUser = { ...(p.usageByUser || {}) };
    if (safeUserKey) {
      nextUsageByUser[safeUserKey] = (nextUsageByUser[safeUserKey] || 0) + 1;
    }
    return {
      ...p,
      usedCount: (p.usedCount || 0) + 1,
      ...(Object.keys(nextUsageByUser).length > 0 ? { usageByUser: nextUsageByUser } : {}),
    };
  });
  savePromoCodesLocal(list);
  const matched = list.find((p) => p.code.toUpperCase() === cleanCode);
  const docId = matched?.docId || cleanCode;
  try {
    const patch: Record<string, unknown> = {
      usedCount: increment(1),
      updatedAt: new Date().toISOString(),
    };
    if (safeUserKey) {
      patch[`usageByUser.${safeUserKey}`] = increment(1);
    }
    await Promise.allSettled([
      updateDoc(doc(db, 'coupons', docId), patch),
      updateDoc(doc(db, 'promo_codes', docId), patch),
    ]);
  } catch {
    // non-fatal
  }
}

// ==================== WISHLISTS (users/{uid}/wishlist + legacy mirror) ====================

export function subscribeUserWishlistFirestore(
  uid: string | undefined,
  onData: (productIds: number[]) => void
): () => void {
  const localIds = getWishlistIdsLocal();
  onData(localIds);
  if (!uid) {
    return () => {};
  }
  const subColRef = collection(db, 'users', uid, 'wishlist');
  let migratedLegacy = false;

  return onSnapshot(
    subColRef,
    (snapshot) => {
      if (!snapshot.empty) {
        const docsWithTs = snapshot.docs
          .map((d) => {
            const data = d.data() as Record<string, unknown>;
            const pid = Number(data.productId ?? d.id);
            const ts = typeof data.addedAt === 'string' ? Date.parse(data.addedAt) : 0;
            return { pid, ts: Number.isFinite(ts) ? ts : 0 };
          })
          .filter((item) => Number.isFinite(item.pid) && item.pid > 0)
          .sort((a, b) => b.ts - a.ts);
        const clean = Array.from(new Set(docsWithTs.map((item) => item.pid)));
        saveWishlistIdsLocal(clean);
        onData(clean);
      } else if (!migratedLegacy) {
        migratedLegacy = true;
        // Hydrate gracefully from legacy wishlists/{uid} doc or offline cache if present
        getDoc(doc(db, 'wishlists', uid))
          .then((legacySnap) => {
            const legacyRaw =
              legacySnap.exists() && Array.isArray((legacySnap.data() as Record<string, unknown>).productIds)
                ? ((legacySnap.data() as Record<string, unknown>).productIds as unknown[])
                : [];
            const legacyIds = legacyRaw
              .map((id) => Number(id))
              .filter((id) => Number.isFinite(id) && id > 0);
            const fallbackIds = legacyIds.length > 0 ? legacyIds : getWishlistIdsLocal();
            if (fallbackIds.length > 0) {
              void setUserWishlistFirestore(uid, fallbackIds);
              onData(fallbackIds);
            } else {
              saveWishlistIdsLocal([]);
              onData([]);
            }
          })
          .catch(() => {
            onData(getWishlistIdsLocal());
          });
      } else {
        saveWishlistIdsLocal([]);
        onData([]);
      }
    },
    () => {
      onData(getWishlistIdsLocal());
    }
  );
}

export async function setUserWishlistFirestore(
  uid: string | undefined,
  productIds: number[]
): Promise<{ success: boolean; ids: number[] }> {
  const clean = Array.from(
    new Set(productIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))
  );
  saveWishlistIdsLocal(clean);
  if (!uid) {
    return { success: true, ids: clean };
  }
  const nowIso = new Date().toISOString();
  try {
    const subColRef = collection(db, 'users', uid, 'wishlist');
    const existingSnap = await getDocs(subColRef);
    const batch = writeBatch(db);
    const desiredSet = new Set(clean.map((id) => String(id)));

    existingSnap.docs.forEach((d) => {
      if (!desiredSet.has(d.id)) {
        batch.delete(d.ref);
      }
    });

    clean.forEach((pid, idx) => {
      batch.set(
        doc(db, 'users', uid, 'wishlist', String(pid)),
        {
          userId: uid,
          productId: pid,
          addedAt: new Date(Date.now() - idx * 10).toISOString(),
          updatedAt: nowIso,
        },
        { merge: true }
      );
    });

    // Mirror compact array to legacy wishlists/{uid} for backwards compatibility
    batch.set(
      doc(db, 'wishlists', uid),
      {
        userId: uid,
        productIds: clean,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    await batch.commit();
    return { success: true, ids: clean };
  } catch {
    return { success: true, ids: clean };
  }
}

export async function toggleWishlistItemFirestore(
  uid: string | undefined,
  currentIds: number[],
  productId: number
): Promise<{ added: boolean; ids: number[] }> {
  const exists = currentIds.includes(productId);
  const nextIds = exists
    ? currentIds.filter((id) => id !== productId)
    : [productId, ...currentIds];
  saveWishlistIdsLocal(nextIds);

  if (uid) {
    const nowIso = new Date().toISOString();
    try {
      const itemRef = doc(db, 'users', uid, 'wishlist', String(productId));
      if (exists) {
        await deleteDoc(itemRef);
      } else {
        await setDoc(
          itemRef,
          {
            userId: uid,
            productId,
            addedAt: nowIso,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      }
      await setDoc(
        doc(db, 'wishlists', uid),
        {
          userId: uid,
          productIds: nextIds,
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});
    } catch {
      // Fallback to batch sync if needed
    }
  }

  return { added: !exists, ids: nextIds };
}

// ==================== MULTIPLE SAVED ADDRESSES (users/{uid}) ====================

function sanitizeAddressesList(raw: unknown): SavedAddress[] {
  if (!Array.isArray(raw)) return [];
  const valid: SavedAddress[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const houseStreet = String(obj.houseStreet || '').trim();
    const pincode = String(obj.pincode || '').replace(/\D/g, '').slice(0, 6);
    if (!houseStreet && !pincode) return;
    const labelRaw = String(obj.label || 'Home');
    const label: 'Home' | 'Work' | 'Other' =
      labelRaw === 'Work' || labelRaw === 'Other' ? labelRaw : 'Home';
    valid.push({
      id: String(obj.id || `addr_${Date.now()}_${idx}`),
      label,
      name: String(obj.name || '').trim(),
      phone: String(obj.phone || '').trim(),
      houseStreet,
      landmark: typeof obj.landmark === 'string' && obj.landmark.trim() ? obj.landmark.trim() : undefined,
      area: typeof obj.area === 'string' && obj.area.trim() ? obj.area.trim() : undefined,
      city: String(obj.city || 'New Delhi').trim(),
      state: typeof obj.state === 'string' && obj.state.trim() ? obj.state.trim() : undefined,
      pincode: pincode || '110039',
      isDefault: Boolean(obj.isDefault),
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
    });
  });
  if (valid.length > 0 && !valid.some((a) => a.isDefault)) {
    valid[0].isDefault = true;
  }
  return valid;
}

export function subscribeUserAddressesFirestore(
  uid: string | undefined,
  onData: (addresses: SavedAddress[]) => void
): () => void {
  onData(getSavedAddressesLocal());
  if (!uid) return () => {};
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Record<string, unknown>;
        if (Array.isArray(data.savedAddresses)) {
          const parsed = sanitizeAddressesList(data.savedAddresses);
          saveAddressesLocal(parsed);
          onData(parsed);
        }
      }
    },
    () => {
      onData(getSavedAddressesLocal());
    }
  );
}

export async function saveUserAddressesFirestore(
  uid: string | undefined,
  addresses: SavedAddress[]
): Promise<{ success: boolean; addresses: SavedAddress[]; message: string }> {
  const clean = sanitizeAddressesList(addresses);
  saveAddressesLocal(clean);
  if (!uid) {
    return { success: true, addresses: clean, message: 'Address saved on this device.' };
  }
  const defaultAddr = clean.find((a) => a.isDefault) || clean[0];
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        savedAddresses: clean.map((a) => ({
          id: a.id,
          label: a.label,
          name: a.name,
          phone: a.phone,
          houseStreet: a.houseStreet,
          landmark: a.landmark || '',
          area: a.area || '',
          city: a.city,
          state: a.state || '',
          pincode: a.pincode,
          isDefault: Boolean(a.isDefault),
          updatedAt: a.updatedAt || new Date().toISOString(),
        })),
        ...(defaultAddr
          ? {
              address: `${defaultAddr.houseStreet}${defaultAddr.landmark ? `, Near ${defaultAddr.landmark}` : ''}${defaultAddr.area ? `, ${defaultAddr.area}` : ''}, ${defaultAddr.city}${defaultAddr.state ? `, ${defaultAddr.state}` : ''} - ${defaultAddr.pincode}`,
            }
          : {}),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return { success: true, addresses: clean, message: 'Saved addresses synced to your account.' };
  } catch (err) {
    return {
      success: true,
      addresses: clean,
      message: `Address saved locally (${getFirestoreErrorMessage(err)})`,
    };
  }
}

// ==================== VERIFIED PURCHASE REVIEWS (reviews) ====================

function mapReviewDoc(docId: string, data: Record<string, unknown>): ProductReview {
  return {
    id: String(data.id || docId),
    docId,
    productId: Number(data.productId || 0),
    productDocId: typeof data.productDocId === 'string' ? data.productDocId : undefined,
    orderId: Number(data.orderId || 0),
    orderDocId: typeof data.orderDocId === 'string' ? data.orderDocId : undefined,
    userId: String(data.userId || ''),
    userName: String(data.userName || 'Verified Buyer'),
    rating: Math.min(5, Math.max(1, Math.round(Number(data.rating || 5)))),
    title: String(data.title || '').trim(),
    comment: String(data.comment || '').trim(),
    photoUrl:
      typeof data.photoUrl === 'string' && data.photoUrl.trim() ? data.photoUrl.trim() : undefined,
    verifiedPurchase: data.verifiedPurchase !== false,
    created_at: typeof data.created_at === 'string' ? data.created_at : new Date().toISOString(),
  };
}

export function subscribeProductReviewsFirestore(
  onData: (reviews: ProductReview[]) => void
): () => void {
  onData(getReviewsLocal());
  return onSnapshot(
    collection(db, 'reviews'),
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapReviewDoc(d.id, d.data() as Record<string, unknown>))
        .filter((r) => r.verifiedPurchase && r.productId > 0)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      saveReviewsLocal(list);
      onData(list);
    },
    () => {
      onData(getReviewsLocal());
    }
  );
}

export async function submitProductReviewFirestore(input: {
  product: Product;
  order: Order;
  user: User;
  rating: number;
  title: string;
  comment: string;
  photoUrl?: string;
  existingReviews: ProductReview[];
}): Promise<{ success: boolean; message: string; review?: ProductReview }> {
  if (input.order.status !== 'Delivered') {
    return {
      success: false,
      message: 'Verified purchase reviews can only be submitted after your order is Delivered.',
    };
  }

  const containsProduct = (input.order.items || []).some(
    (it) =>
      Number(it.product_id) === Number(input.product.id) ||
      (it.product_doc_id && input.product.docId && it.product_doc_id === input.product.docId)
  );
  if (!containsProduct) {
    return {
      success: false,
      message: 'This product was not found in your delivered order.',
    };
  }

  const cleanRating = Math.min(5, Math.max(1, Math.round(Number(input.rating) || 0)));
  if (cleanRating < 1 || cleanRating > 5) {
    return { success: false, message: 'Please select a star rating between 1 and 5.' };
  }
  const cleanComment = input.comment.trim();
  if (cleanComment.length < 5) {
    return { success: false, message: 'Please write at least 5 characters in your review.' };
  }
  const cleanPhotoUrl =
    typeof input.photoUrl === 'string' && input.photoUrl.trim().length > 0 && input.photoUrl.length <= 220000
      ? input.photoUrl.trim()
      : undefined;

  const uid = input.user.uid || String(input.user.id);
  const reviewDocId = `rev_${input.product.id}_${uid}`;
  const nowIso = new Date().toISOString();

  const review: ProductReview = {
    id: reviewDocId,
    docId: reviewDocId,
    productId: input.product.id,
    productDocId: input.product.docId || String(input.product.id),
    orderId: input.order.id,
    orderDocId: input.order.docId,
    userId: uid,
    userName: input.user.name || 'Verified Buyer',
    rating: cleanRating,
    title:
      input.title.trim() ||
      (cleanRating >= 4 ? 'Great product!' : cleanRating === 3 ? 'Decent quality' : 'Could be better'),
    comment: cleanComment,
    ...(cleanPhotoUrl ? { photoUrl: cleanPhotoUrl } : {}),
    verifiedPurchase: true,
    created_at: nowIso,
  };

  const mergedReviews = [
    review,
    ...input.existingReviews.filter(
      (r) => !(r.productId === input.product.id && r.userId === uid)
    ),
  ];
  saveReviewsLocal(mergedReviews);

  // Compute exact average rating for this product from verified reviews
  const productReviews = mergedReviews.filter((r) => r.productId === input.product.id);
  const avgRating =
    productReviews.length > 0
      ? Math.round(
          (productReviews.reduce((sum, r) => sum + r.rating, 0) / productReviews.length) * 10
        ) / 10
      : cleanRating;

  try {
    await setDoc(
      doc(db, 'reviews', reviewDocId),
      {
        id: review.id,
        productId: review.productId,
        productDocId: review.productDocId || '',
        orderId: review.orderId,
        orderDocId: review.orderDocId || '',
        userId: review.userId,
        userName: review.userName,
        rating: review.rating,
        title: review.title,
        comment: review.comment,
        photoUrl: cleanPhotoUrl || '',
        verifiedPurchase: true,
        created_at: review.created_at,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    if (input.product.docId) {
      await updateDoc(doc(db, 'products', input.product.docId), {
        rating: avgRating,
        reviews: productReviews.length,
        updatedAt: nowIso,
      }).catch(() => {});
    }

    return {
      success: true,
      review,
      message: 'Thank you! Your Verified Purchase review is now live.',
    };
  } catch (err) {
    return {
      success: true,
      review,
      message: `Review saved (${getFirestoreErrorMessage(err)})`,
    };
  }
}

// ==================== PRODUCT QUESTIONS & ANSWERS (product_questions) ====================

function mapProductQuestionDoc(docId: string, data: Record<string, unknown>): ProductQuestion {
  return {
    id: String(data.id || docId),
    docId,
    productId: Number(data.productId || 0),
    productDocId: typeof data.productDocId === 'string' ? data.productDocId : undefined,
    productName: typeof data.productName === 'string' ? data.productName : undefined,
    userId: String(data.userId || ''),
    userName: String(data.userName || 'Smart Basket Shopper'),
    question: String(data.question || '').trim(),
    answer: typeof data.answer === 'string' && data.answer.trim() ? data.answer.trim() : undefined,
    answeredBy: typeof data.answeredBy === 'string' && data.answeredBy.trim() ? data.answeredBy.trim() : undefined,
    answeredRole: data.answeredRole === 'Admin' ? 'Admin' : data.answeredRole === 'Seller' ? 'Seller' : undefined,
    answeredAt: typeof data.answeredAt === 'string' ? data.answeredAt : undefined,
    created_at: typeof data.created_at === 'string' ? data.created_at : new Date().toISOString(),
  };
}

export function subscribeProductQuestionsFirestore(
  onData: (questions: ProductQuestion[]) => void
): () => void {
  onData(getProductQuestionsLocal());
  return onSnapshot(
    collection(db, 'product_questions'),
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapProductQuestionDoc(d.id, d.data() as Record<string, unknown>))
        .filter((q) => q.productId > 0 && q.question.length > 0)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      saveProductQuestionsLocal(list);
      onData(list);
    },
    () => {
      onData(getProductQuestionsLocal());
    }
  );
}

export async function submitProductQuestionFirestore(input: {
  product: Product;
  user: User;
  question: string;
}): Promise<{ success: boolean; message: string; item?: ProductQuestion }> {
  const cleanQuestion = input.question.trim();
  if (cleanQuestion.length < 6) {
    return { success: false, message: 'Please enter a clear question (at least 6 characters).' };
  }
  const nowIso = new Date().toISOString();
  const docId = `qa_${input.product.id}_${Date.now()}`;
  const uid = input.user.uid || String(input.user.id);

  const item: ProductQuestion = {
    id: docId,
    docId,
    productId: input.product.id,
    productDocId: input.product.docId || String(input.product.id),
    productName: input.product.name,
    userId: uid,
    userName: input.user.name || 'Customer',
    question: cleanQuestion,
    created_at: nowIso,
  };

  const merged = [item, ...getProductQuestionsLocal().filter((q) => q.id !== item.id)];
  saveProductQuestionsLocal(merged);

  try {
    await setDoc(doc(db, 'product_questions', docId), {
      id: item.id,
      productId: item.productId,
      productDocId: item.productDocId || '',
      productName: item.productName || '',
      userId: item.userId,
      userName: item.userName,
      question: item.question,
      created_at: item.created_at,
      updatedAt: nowIso,
    });
    return { success: true, item, message: 'Your question has been posted! Seller/Admin will reply soon.' };
  } catch (err) {
    return {
      success: true,
      item,
      message: `Question posted (${getFirestoreErrorMessage(err)})`,
    };
  }
}

export async function answerProductQuestionFirestore(input: {
  question: ProductQuestion;
  answer: string;
  answeredBy: string;
  answeredRole: 'Seller' | 'Admin';
}): Promise<{ success: boolean; message: string; item?: ProductQuestion }> {
  const cleanAnswer = input.answer.trim();
  if (cleanAnswer.length < 3) {
    return { success: false, message: 'Please enter a helpful answer.' };
  }
  const nowIso = new Date().toISOString();
  const docId = input.question.docId || input.question.id;
  const updated: ProductQuestion = {
    ...input.question,
    answer: cleanAnswer,
    answeredBy: input.answeredBy.trim() || input.answeredRole,
    answeredRole: input.answeredRole,
    answeredAt: nowIso,
  };

  const localList = getProductQuestionsLocal();
  const nextLocal = localList.some((q) => (q.docId || q.id) === docId)
    ? localList.map((q) => ((q.docId || q.id) === docId ? updated : q))
    : [updated, ...localList];
  saveProductQuestionsLocal(nextLocal);

  try {
    await setDoc(
      doc(db, 'product_questions', docId),
      {
        answer: updated.answer,
        answeredBy: updated.answeredBy,
        answeredRole: updated.answeredRole,
        answeredAt: nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    return { success: true, item: updated, message: 'Answer published live.' };
  } catch (err) {
    return {
      success: true,
      item: updated,
      message: `Answer saved (${getFirestoreErrorMessage(err)})`,
    };
  }
}

// ==================== CUSTOMER SUPPORT TICKETS (support_tickets) ====================

function generateSupportTicketNumber(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `SB-TKT-${suffix}`;
}

function mapSupportTicketDoc(docId: string, data: Record<string, unknown>): SupportTicket {
  const rawStatus = String(data.status || 'Open');
  const status: SupportTicketStatus =
    rawStatus === 'Resolved' ? 'Resolved' : rawStatus === 'In Progress' ? 'In Progress' : 'Open';
  return {
    id: String(data.id || docId),
    docId,
    ticketNumber: String(data.ticketNumber || `SB-TKT-${docId.slice(-6).toUpperCase()}`),
    userId: String(data.userId || ''),
    customerName: String(data.customerName || 'Customer'),
    customerEmail: String(data.customerEmail || ''),
    customerPhone: String(data.customerPhone || ''),
    orderId: data.orderId !== undefined && data.orderId !== null && Number(data.orderId) > 0 ? Number(data.orderId) : undefined,
    orderDocId: typeof data.orderDocId === 'string' && data.orderDocId.trim() ? data.orderDocId.trim() : undefined,
    category: (typeof data.category === 'string' ? data.category : 'Other Inquiry') as SupportTicketCategory,
    subject: String(data.subject || '').trim(),
    message: String(data.message || '').trim(),
    status,
    adminReply: typeof data.adminReply === 'string' && data.adminReply.trim() ? data.adminReply.trim() : undefined,
    repliedBy: typeof data.repliedBy === 'string' && data.repliedBy.trim() ? data.repliedBy.trim() : undefined,
    repliedAt: typeof data.repliedAt === 'string' ? data.repliedAt : undefined,
    resolvedAt: typeof data.resolvedAt === 'string' ? data.resolvedAt : undefined,
    created_at: typeof data.created_at === 'string' ? data.created_at : new Date().toISOString(),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

export function subscribeAllSupportTicketsFirestore(
  onData: (tickets: SupportTicket[]) => void
): () => void {
  onData(getSupportTicketsLocal());
  return onSnapshot(
    collection(db, 'support_tickets'),
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapSupportTicketDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      saveSupportTicketsLocal(list);
      onData(list);
    },
    () => {
      onData(getSupportTicketsLocal());
    }
  );
}

export function subscribeCustomerSupportTicketsFirestore(
  userId: string,
  onData: (tickets: SupportTicket[]) => void
): () => void {
  const cleanUid = (userId || '').trim();
  const filterLocal = () =>
    getSupportTicketsLocal().filter((t) => !cleanUid || t.userId === cleanUid);

  if (!cleanUid) {
    onData([]);
    return () => {};
  }
  onData(filterLocal());

  const q = query(collection(db, 'support_tickets'), where('userId', '==', cleanUid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapSupportTicketDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      onData(list);
    },
    () => {
      onData(filterLocal());
    }
  );
}

export async function submitSupportTicketFirestore(input: {
  user: User;
  order?: Order | null;
  category: SupportTicketCategory;
  subject: string;
  message: string;
}): Promise<{ success: boolean; message: string; ticket?: SupportTicket }> {
  const cleanSubject = input.subject.trim().slice(0, 160);
  const cleanMessage = input.message.trim().slice(0, 1500);
  if (cleanSubject.length < 4) {
    return { success: false, message: 'Please enter a brief subject (at least 4 characters).' };
  }
  if (cleanMessage.length < 10) {
    return { success: false, message: 'Please describe your issue in at least 10 characters.' };
  }

  const uid = (auth.currentUser?.uid || input.user.uid || '').trim();
  if (!uid) {
    return {
      success: false,
      message: 'Please sign in with your Smart Basket account before raising a support ticket.',
    };
  }

  const nowIso = new Date().toISOString();
  const ticketNumber = generateSupportTicketNumber();
  const docId = `tkt_${Date.now()}_${ticketNumber.slice(-6).toLowerCase()}`;

  const ticket: SupportTicket = {
    id: docId,
    docId,
    ticketNumber,
    userId: uid,
    customerName: (input.user.name || auth.currentUser?.displayName || 'Customer').trim().slice(0, 120),
    customerEmail: (input.user.email || auth.currentUser?.email || '').trim().toLowerCase().slice(0, 200),
    customerPhone: (input.user.phone || '').replace(/\D/g, '').slice(-10),
    orderId: input.order?.id,
    orderDocId: input.order?.docId,
    category: input.category,
    subject: cleanSubject,
    message: cleanMessage,
    status: 'Open',
    created_at: nowIso,
    updatedAt: nowIso,
  };

  try {
    await setDoc(doc(db, 'support_tickets', docId), {
      id: ticket.id,
      ticketNumber: ticket.ticketNumber,
      userId: ticket.userId,
      customerName: ticket.customerName,
      customerEmail: ticket.customerEmail,
      customerPhone: ticket.customerPhone,
      orderId: ticket.orderId ?? null,
      orderDocId: ticket.orderDocId ?? '',
      category: ticket.category,
      subject: ticket.subject,
      message: ticket.message,
      status: 'Open',
      created_at: nowIso,
      updatedAt: nowIso,
    });
    const merged = [ticket, ...getSupportTicketsLocal().filter((t) => t.id !== ticket.id)];
    saveSupportTicketsLocal(merged);
    return {
      success: true,
      ticket,
      message: `Complaint ${ticketNumber} submitted! You can track live updates below.`,
    };
  } catch (err) {
    return {
      success: false,
      message: `Unable to submit complaint right now (${getFirestoreErrorMessage(err)})`,
    };
  }
}

export async function updateSupportTicketFirestore(input: {
  ticket: SupportTicket;
  status: SupportTicketStatus;
  adminReply?: string;
  repliedBy?: string;
}): Promise<{ success: boolean; message: string; ticket?: SupportTicket }> {
  const nowIso = new Date().toISOString();
  const docId = input.ticket.docId || input.ticket.id;
  const cleanReply = (input.adminReply ?? input.ticket.adminReply ?? '').trim().slice(0, 1500);
  const actor = (
    input.repliedBy ||
    auth.currentUser?.email ||
    PRIMARY_STORE_OWNER_EMAIL
  )
    .trim()
    .slice(0, 160);

  const updated: SupportTicket = {
    ...input.ticket,
    status: input.status,
    adminReply: cleanReply || undefined,
    repliedBy: cleanReply ? actor : input.ticket.repliedBy,
    repliedAt: cleanReply ? nowIso : input.ticket.repliedAt,
    resolvedAt: input.status === 'Resolved' ? nowIso : undefined,
    updatedAt: nowIso,
  };

  try {
    await setDoc(
      doc(db, 'support_tickets', docId),
      {
        status: updated.status,
        adminReply: cleanReply,
        repliedBy: updated.repliedBy || '',
        repliedAt: updated.repliedAt || '',
        resolvedAt: updated.resolvedAt || '',
        updatedAt: nowIso,
      },
      { merge: true }
    );

    const localList = getSupportTicketsLocal();
    const nextLocal = localList.some((t) => (t.docId || t.id) === docId)
      ? localList.map((t) => ((t.docId || t.id) === docId ? updated : t))
      : [updated, ...localList];
    saveSupportTicketsLocal(nextLocal);

    // Notify customer in real time when Master Admin replies or updates ticket status
    if (updated.userId) {
      void createNotificationFirestore({
        userId: updated.userId,
        type: 'chat',
        orderId: updated.orderId,
        title: `Support Ticket ${updated.ticketNumber}: ${updated.status}`,
        body: cleanReply
          ? cleanReply.slice(0, 180)
          : `Your complaint (${updated.subject}) is now marked as ${updated.status}.`,
      }).catch(() => {});
    }

    // Record immutable admin audit trail
    void logAdminActivityFirestore({
      action: 'support_ticket_updated',
      category: 'order',
      targetId: updated.ticketNumber,
      summary: `Support ticket ${updated.ticketNumber} (${updated.customerName}) updated to ${updated.status}${cleanReply ? ' with admin reply' : ''}.`,
    }).catch(() => {});

    return {
      success: true,
      ticket: updated,
      message: `Ticket ${updated.ticketNumber} marked as ${updated.status}.`,
    };
  } catch (err) {
    return {
      success: false,
      message: `Failed to update ticket (${getFirestoreErrorMessage(err)})`,
    };
  }
}

// ==================== SECURE FIREBASE ADMIN VERIFICATION (admins & users/{uid}) ====================

function mapAdminDoc(docId: string, data: Record<string, unknown>): AdminRecord {
  const cleanEmail = String(data.email || '').trim().toLowerCase();
  const isOwner = cleanEmail === PRIMARY_STORE_OWNER_EMAIL;
  const resolvedRole: AdminRole =
    isOwner || data.role === 'super_admin' || data.isMasterAdmin === true ? 'super_admin' : 'admin';
  const permVal: AdminPermissionRole =
    isOwner || resolvedRole === 'super_admin'
      ? 'full_admin'
      : data.permissionRole === 'orders_only' || data.permissionRole === 'inventory_only'
      ? data.permissionRole
      : 'full_admin';
  return {
    uid: typeof data.uid === 'string' && data.uid.trim() ? data.uid.trim() : docId,
    docId,
    email: cleanEmail,
    name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : undefined,
    role: resolvedRole,
    permissionRole: permVal,
    active: data.active !== false,
    addedBy: typeof data.addedBy === 'string' ? data.addedBy : undefined,
    created_at:
      typeof data.created_at === 'string'
        ? data.created_at
        : typeof data.createdAt === 'string'
        ? data.createdAt
        : new Date().toISOString(),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

export async function verifyAdminAccessFirestore(payload: {
  uid: string;
  email?: string | null;
  displayName?: string | null;
}): Promise<{ isAdmin: boolean; adminRecord?: AdminRecord; reason?: string }> {
  const cleanUid = (payload.uid || '').trim();
  const cleanEmail = (payload.email || '').trim().toLowerCase();
  if (!cleanUid) {
    return { isAdmin: false, reason: 'Please sign in with Firebase Authentication first.' };
  }

  try {
    // 1. Master Store Owner check (strictly locked to PRIMARY_STORE_OWNER_EMAIL)
    if (cleanEmail === PRIMARY_STORE_OWNER_EMAIL) {
      const adminByUidSnap = await getDoc(doc(db, 'admins', cleanUid)).catch(() => null);
      if (adminByUidSnap?.exists()) {
        const rec = mapAdminDoc(adminByUidSnap.id, adminByUidSnap.data() as Record<string, unknown>);
        return {
          isAdmin: true,
          adminRecord: { ...rec, role: 'super_admin', active: true, permissionRole: 'full_admin' },
        };
      }
      const nowIso = new Date().toISOString();
      const ownerRecord: AdminRecord = {
        uid: cleanUid,
        docId: cleanUid,
        email: cleanEmail,
        name: (payload.displayName || '').trim() || 'Smart Basket Master Admin',
        role: 'super_admin',
        permissionRole: 'full_admin',
        active: true,
        addedBy: 'master-owner',
        created_at: nowIso,
        updatedAt: nowIso,
      };
      // Ensure Master Admin document exists in Firestore `admins` collection
      await setDoc(
        doc(db, 'admins', cleanUid),
        { ...ownerRecord, isMasterAdmin: true },
        { merge: true }
      ).catch(() => {});
      return { isAdmin: true, adminRecord: ownerRecord };
    }

    // 2. Active record in Firestore `admins/{uid}` collection
    const adminByUidSnap = await getDoc(doc(db, 'admins', cleanUid));
    if (adminByUidSnap.exists()) {
      const rec = mapAdminDoc(adminByUidSnap.id, adminByUidSnap.data() as Record<string, unknown>);
      if (rec.active) {
        return { isAdmin: true, adminRecord: rec };
      }
    }

    // 3. Active pre-authorized team admin record in Firestore `admins` collection by verified email
    if (cleanEmail) {
      const q = query(collection(db, 'admins'), where('email', '==', cleanEmail));
      const snap = await getDocs(q);
      const matched = snap.docs
        .map((d) => mapAdminDoc(d.id, d.data() as Record<string, unknown>))
        .find((a) => a.active);
      if (matched) {
        return { isAdmin: true, adminRecord: { ...matched, uid: cleanUid } };
      }
    }

    return {
      isAdmin: false,
      reason:
        'Admin access is restricted strictly to the Master Store Owner and active records in the Firestore admins collection.',
    };
  } catch (err) {
    return {
      isAdmin: false,
      reason: getFirestoreErrorMessage(err),
    };
  }
}

export async function checkHasAnyAdminFirestore(): Promise<{
  hasAnyAdmin: boolean;
  count: number;
  error?: string;
}> {
  try {
    const snap = await getDocs(collection(db, 'admins'));
    const activeAdmins = snap.docs
      .map((d) => mapAdminDoc(d.id, d.data() as Record<string, unknown>))
      .filter((a) => a.active);
    return { hasAnyAdmin: activeAdmins.length > 0, count: activeAdmins.length };
  } catch (err) {
    return {
      hasAnyAdmin: true,
      count: 0,
      error: getFirestoreErrorMessage(err),
    };
  }
}

export async function claimMasterAdminFirestore(payload: {
  uid: string;
  email?: string | null;
  displayName?: string | null;
}): Promise<{ success: boolean; message: string; adminRecord?: AdminRecord }> {
  const cleanUid = (payload.uid || '').trim();
  const cleanEmail = (payload.email || '').trim().toLowerCase();
  if (!cleanUid || !cleanEmail) {
    return {
      success: false,
      message: 'Please sign in with a valid Firebase account before claiming Master Admin.',
    };
  }

  // Strictly lock Master Admin claim exclusively to PRIMARY_STORE_OWNER_EMAIL
  if (cleanEmail !== PRIMARY_STORE_OWNER_EMAIL) {
    return {
      success: false,
      message: `Master Admin setup is strictly locked to the store owner (${PRIMARY_STORE_OWNER_EMAIL}).`,
    };
  }

  try {
    const nowIso = new Date().toISOString();
    const displayName =
      (payload.displayName || '').trim() || cleanEmail.split('@')[0] || 'Master Admin';

    const masterRecord: AdminRecord = {
      uid: cleanUid,
      docId: cleanUid,
      email: cleanEmail,
      name: displayName,
      role: 'super_admin',
      permissionRole: 'full_admin',
      active: true,
      addedBy: 'master-owner-claim',
      created_at: nowIso,
      updatedAt: nowIso,
    };

    await setDoc(
      doc(db, 'admins', cleanUid),
      {
        ...masterRecord,
        isMasterAdmin: true,
      },
      { merge: true }
    );

    await setDoc(
      doc(db, 'users', cleanUid),
      {
        uid: cleanUid,
        email: cleanEmail,
        name: displayName,
        role: 'admin',
        updatedAt: nowIso,
      },
      { merge: true }
    ).catch(() => {});

    return {
      success: true,
      adminRecord: masterRecord,
      message: `Super Admin role activated for ${cleanEmail} and synced in Firestore.`,
    };
  } catch (err) {
    return {
      success: false,
      message: getFirestoreErrorMessage(err),
    };
  }
}

export function subscribeAdminStatusFirestore(
  uid: string | undefined,
  email: string | undefined,
  onStatus: (isAdmin: boolean, record: AdminRecord | null) => void
): () => void {
  const cleanUid = (uid || '').trim();
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanUid) {
    onStatus(false, null);
    return () => {};
  }

  const isMasterEmail = cleanEmail === PRIMARY_STORE_OWNER_EMAIL;
  let adminDocActive = false;
  let adminDocRecord: AdminRecord | null = null;
  let emailDocActive = false;
  let emailDocRecord: AdminRecord | null = null;

  const emit = () => {
    if (adminDocActive && adminDocRecord) {
      onStatus(true, isMasterEmail ? { ...adminDocRecord, role: 'super_admin', permissionRole: 'full_admin' } : adminDocRecord);
    } else if (emailDocActive && emailDocRecord) {
      onStatus(true, isMasterEmail ? { ...emailDocRecord, role: 'super_admin', permissionRole: 'full_admin' } : emailDocRecord);
    } else if (isMasterEmail) {
      onStatus(true, {
        uid: cleanUid,
        docId: cleanUid,
        email: cleanEmail,
        name: 'Smart Basket Master Admin',
        role: 'super_admin',
        permissionRole: 'full_admin',
        active: true,
        created_at: new Date().toISOString(),
      });
    } else {
      onStatus(false, null);
    }
  };

  const unsubAdmin = onSnapshot(
    doc(db, 'admins', cleanUid),
    (snap) => {
      if (snap.exists()) {
        const mapped = mapAdminDoc(snap.id, snap.data() as Record<string, unknown>);
        adminDocActive = mapped.active;
        adminDocRecord = mapped.active ? mapped : null;
      } else {
        adminDocActive = false;
        adminDocRecord = null;
      }
      emit();
    },
    () => {
      adminDocActive = false;
      adminDocRecord = null;
      emit();
    }
  );

  let unsubEmail: () => void = () => {};
  if (cleanEmail) {
    const q = query(collection(db, 'admins'), where('email', '==', cleanEmail));
    unsubEmail = onSnapshot(
      q,
      (snap) => {
        const matched = snap.docs
          .map((d) => mapAdminDoc(d.id, d.data() as Record<string, unknown>))
          .find((a) => a.active);
        emailDocActive = Boolean(matched);
        emailDocRecord = matched || null;
        emit();
      },
      () => {
        emailDocActive = false;
        emailDocRecord = null;
        emit();
      }
    );
  }

  emit();

  return () => {
    unsubAdmin();
    unsubEmail();
  };
}

export function subscribeAllAdminsFirestore(
  onData: (admins: AdminRecord[]) => void,
  onError?: (message: string) => void
): () => void {
  return onSnapshot(
    collection(db, 'admins'),
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapAdminDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      onData(list);
    },
    (err) => {
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

async function isCallerSuperAdmin(): Promise<boolean> {
  const current = auth.currentUser;
  if (!current) return false;
  const email = (current.email || '').trim().toLowerCase();
  if (email === PRIMARY_STORE_OWNER_EMAIL) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', current.uid));
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      if (data.active !== false && data.role === 'super_admin') return true;
    }
  } catch {
    // ignore lookup error
  }
  return false;
}

export async function grantAdminRoleFirestore(input: {
  uid?: string;
  email: string;
  name?: string;
  addedBy?: string;
  role?: AdminRole;
  permissionRole?: AdminPermissionRole;
}): Promise<{ success: boolean; message: string }> {
  const cleanEmail = input.email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { success: false, message: 'Please enter a valid admin email address.' };
  }
  const canManageAdmins = await isCallerSuperAdmin();
  if (!canManageAdmins) {
    return {
      success: false,
      message: `Only Super Admin (${PRIMARY_STORE_OWNER_EMAIL}) can grant or modify admin access.`,
    };
  }
  const nowIso = new Date().toISOString();
  const docId = (input.uid || '').trim() || `email_${cleanEmail.replace(/[^a-z0-9]/g, '_')}`;
  const resolvedRole: AdminRole =
    cleanEmail === PRIMARY_STORE_OWNER_EMAIL || input.role === 'super_admin'
      ? 'super_admin'
      : 'admin';
  const permRole: AdminPermissionRole =
    resolvedRole === 'super_admin'
      ? 'full_admin'
      : input.permissionRole === 'orders_only' || input.permissionRole === 'inventory_only'
      ? input.permissionRole
      : 'full_admin';

  try {
    await setDoc(
      doc(db, 'admins', docId),
      {
        uid: (input.uid || '').trim() || docId,
        email: cleanEmail,
        name: (input.name || cleanEmail.split('@')[0] || 'Admin').trim(),
        role: resolvedRole,
        permissionRole: permRole,
        active: true,
        addedBy: input.addedBy || auth.currentUser?.email || PRIMARY_STORE_OWNER_EMAIL,
        created_at: nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    if (input.uid?.trim()) {
      await setDoc(
        doc(db, 'users', input.uid.trim()),
        { role: 'admin', updatedAt: nowIso },
        { merge: true }
      ).catch(() => {});
    }
    const roleLabel =
      resolvedRole === 'super_admin'
        ? 'Super Admin'
        : permRole === 'orders_only'
        ? 'Admin (Orders & Dispatch Only)'
        : permRole === 'inventory_only'
        ? 'Admin (Inventory & Catalog Only)'
        : 'Admin (Full Scope)';

    logAdminActivityFirestore({
      action: 'admin_role_updated',
      category: 'security',
      targetId: cleanEmail,
      summary: `Granted ${roleLabel} access to ${cleanEmail}.`,
    }).catch(() => {});

    return { success: true, message: `${roleLabel} access granted to ${cleanEmail}.` };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function updateAdminPermissionRoleFirestore(
  admin: AdminRecord,
  permissionRole: AdminPermissionRole,
  nextRole?: AdminRole
): Promise<{ success: boolean; message: string }> {
  const canManageAdmins = await isCallerSuperAdmin();
  if (!canManageAdmins) {
    return {
      success: false,
      message: `Only Super Admin (${PRIMARY_STORE_OWNER_EMAIL}) can update admin roles.`,
    };
  }
  const targetEmail = admin.email.trim().toLowerCase();
  if (targetEmail === PRIMARY_STORE_OWNER_EMAIL && (permissionRole !== 'full_admin' || nextRole === 'admin')) {
    return {
      success: false,
      message: 'Primary store owner always retains Super Admin (Full Admin) permissions.',
    };
  }
  const resolvedRole: AdminRole =
    targetEmail === PRIMARY_STORE_OWNER_EMAIL
      ? 'super_admin'
      : nextRole || admin.role || 'admin';
  const resolvedPerm: AdminPermissionRole =
    resolvedRole === 'super_admin' ? 'full_admin' : permissionRole;
  const docId = admin.docId || admin.uid;
  try {
    await setDoc(
      doc(db, 'admins', docId),
      {
        role: resolvedRole,
        permissionRole: resolvedPerm,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    logAdminActivityFirestore({
      action: 'admin_role_updated',
      category: 'security',
      targetId: targetEmail,
      summary: `Updated admin role for ${targetEmail} to ${resolvedRole} (${resolvedPerm}).`,
    }).catch(() => {});
    return { success: true, message: `Updated role for ${admin.email} to ${resolvedRole} (${resolvedPerm}).` };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function revokeAdminRoleFirestore(
  admin: AdminRecord
): Promise<{ success: boolean; message: string }> {
  const canManageAdmins = await isCallerSuperAdmin();
  if (!canManageAdmins) {
    return {
      success: false,
      message: `Only Super Admin (${PRIMARY_STORE_OWNER_EMAIL}) can revoke admin access.`,
    };
  }
  const targetEmail = admin.email.trim().toLowerCase();
  if (targetEmail === PRIMARY_STORE_OWNER_EMAIL) {
    return { success: false, message: 'Primary store owner Super Admin access cannot be revoked.' };
  }
  const docId = admin.docId || admin.uid;
  try {
    await deleteDoc(doc(db, 'admins', docId));
    if (admin.uid && !admin.uid.startsWith('email_')) {
      await setDoc(
        doc(db, 'users', admin.uid),
        { role: 'customer', updatedAt: new Date().toISOString() },
        { merge: true }
      ).catch(() => {});
    }
    logAdminActivityFirestore({
      action: 'admin_role_updated',
      category: 'security',
      targetId: targetEmail,
      summary: `Revoked admin privileges for ${targetEmail}.`,
    }).catch(() => {});
    return { success: true, message: `Admin privileges revoked for ${admin.email}.` };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

// ==================== REAL-TIME USER CART & SAVED-FOR-LATER SYNC (user_carts/{uid}) ====================

function sanitizeCartEntries(raw: unknown): CartEntry[] {
  if (!Array.isArray(raw)) return [];
  const clean: CartEntry[] = [];
  raw.forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const prod = obj.product as Record<string, unknown> | undefined;
    if (!prod || typeof prod !== 'object' || !prod.id) return;
    const mappedProd = mapProductDoc(
      typeof prod.docId === 'string' ? prod.docId : String(prod.id),
      prod
    );
    const qty = Math.max(1, Math.floor(Number(obj.quantity || 1)));
    const selectedVariant =
      typeof obj.selectedVariant === 'string' && obj.selectedVariant.trim()
        ? obj.selectedVariant.trim()
        : undefined;
    clean.push({
      product: mappedProd,
      quantity: qty,
      ...(selectedVariant ? { selectedVariant } : {}),
    });
  });
  return clean;
}

function serializeCartEntriesForFirestore(entries: CartEntry[]): Record<string, unknown>[] {
  return entries.slice(0, 60).map((entry) => ({
    quantity: Math.max(1, Math.floor(Number(entry.quantity) || 1)),
    ...(entry.selectedVariant ? { selectedVariant: entry.selectedVariant } : {}),
    product: {
      id: entry.product.id,
      ...(entry.product.docId ? { docId: entry.product.docId } : {}),
      cat_id: entry.product.cat_id,
      name: entry.product.name,
      description: entry.product.description || '',
      price: entry.product.price,
      ...(entry.product.mrp ? { mrp: entry.product.mrp } : {}),
      stock: entry.product.stock,
      image: entry.product.image,
      created_at: entry.product.created_at || new Date().toISOString(),
      ...(entry.product.sellerId ? { sellerId: entry.product.sellerId } : {}),
      ...(entry.product.sellerEmail ? { sellerEmail: entry.product.sellerEmail } : {}),
      ...(entry.product.sellerName ? { sellerName: entry.product.sellerName } : {}),
    },
  }));
}

const GUEST_CART_DIRTY_KEY = 'sb_guest_cart_dirty_v1';

function readGuestCartDirty(): boolean {
  try {
    return window.localStorage.getItem(GUEST_CART_DIRTY_KEY) === '1';
  } catch {
    return false;
  }
}

function setGuestCartDirty(dirty: boolean): void {
  try {
    if (dirty) {
      window.localStorage.setItem(GUEST_CART_DIRTY_KEY, '1');
    } else {
      window.localStorage.removeItem(GUEST_CART_DIRTY_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function mergeCartEntriesList(base: CartEntry[], incoming: CartEntry[]): CartEntry[] {
  const byKey = new Map<string, CartEntry>();
  const upsert = (entry: CartEntry) => {
    const cleanVariant = (entry.selectedVariant || '').trim();
    const key = cleanVariant ? `${entry.product.id}__${cleanVariant}` : String(entry.product.id);
    const maxStock = Math.max(1, Math.floor(Number(entry.product.stock) || 99));
    const existing = byKey.get(key);
    if (existing) {
      const combined = Math.min(maxStock, existing.quantity + Math.max(1, Math.floor(Number(entry.quantity) || 1)));
      byKey.set(key, {
        ...existing,
        product: entry.product,
        quantity: combined,
      });
    } else {
      byKey.set(key, {
        product: entry.product,
        quantity: Math.min(maxStock, Math.max(1, Math.floor(Number(entry.quantity) || 1))),
        ...(cleanVariant ? { selectedVariant: cleanVariant } : {}),
      });
    }
  };
  base.forEach(upsert);
  incoming.forEach(upsert);
  return Array.from(byKey.values());
}

export function subscribeUserCartFirestore(
  uid: string | undefined,
  onData: (payload: { cart: CartEntry[]; savedForLater: CartEntry[]; updatedAt?: string }) => void
): () => void {
  if (!uid) {
    onData({ cart: getCartLocal(), savedForLater: getSavedForLaterLocal() });
    return () => {};
  }
  const canonicalRef = doc(db, 'carts', uid);
  const legacyRef = doc(db, 'user_carts', uid);
  let migratedOrMergedOnce = false;

  return onSnapshot(
    canonicalRef,
    async (snap) => {
      let cloudCart: CartEntry[] = [];
      let cloudSaved: CartEntry[] = [];
      let updatedAt: string | undefined;

      if (snap.exists()) {
        const data = snap.data() as Record<string, unknown>;
        cloudCart = sanitizeCartEntries(data.items);
        cloudSaved = sanitizeCartEntries(data.savedForLater);
        updatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : undefined;
      } else if (!migratedOrMergedOnce) {
        // Migrate existing user_carts/{uid} if present so no existing customer loses cart items
        try {
          const legacySnap = await getDoc(legacyRef);
          if (legacySnap.exists()) {
            const legacyData = legacySnap.data() as Record<string, unknown>;
            cloudCart = sanitizeCartEntries(legacyData.items);
            cloudSaved = sanitizeCartEntries(legacyData.savedForLater);
            updatedAt = typeof legacyData.updatedAt === 'string' ? legacyData.updatedAt : undefined;
          }
        } catch {
          // ignore legacy read errors
        }
      }

      // Seamlessly merge Guest Cart into Firestore Cart upon login (respecting available stock)
      if (!migratedOrMergedOnce) {
        migratedOrMergedOnce = true;
        const guestDirty = readGuestCartDirty();
        const localGuestCart = getCartLocal();
        const localGuestSaved = getSavedForLaterLocal();
        if (guestDirty && (localGuestCart.length > 0 || localGuestSaved.length > 0)) {
          const mergedCart = mergeCartEntriesList(cloudCart, localGuestCart);
          const mergedSaved = mergeCartEntriesList(cloudSaved, localGuestSaved);
          setGuestCartDirty(false);
          saveCart(mergedCart);
          saveSavedForLaterLocal(mergedSaved);
          void saveUserCartFirestore(uid, mergedCart, mergedSaved);
          onData({ cart: mergedCart, savedForLater: mergedSaved, updatedAt: new Date().toISOString() });
          return;
        }
        if (!snap.exists() && (cloudCart.length > 0 || cloudSaved.length > 0)) {
          void saveUserCartFirestore(uid, cloudCart, cloudSaved);
        }
        setGuestCartDirty(false);
      }

      saveCart(cloudCart);
      saveSavedForLaterLocal(cloudSaved);
      onData({ cart: cloudCart, savedForLater: cloudSaved, updatedAt });
    },
    () => {
      onData({ cart: getCartLocal(), savedForLater: getSavedForLaterLocal() });
    }
  );
}

export async function saveUserCartFirestore(
  uid: string | undefined,
  cart: CartEntry[],
  savedForLater?: CartEntry[]
): Promise<void> {
  saveCart(cart);
  if (savedForLater !== undefined) {
    saveSavedForLaterLocal(savedForLater);
  }
  if (!uid) {
    // Mark guest cart as having local additions so it merges cleanly upon login
    setGuestCartDirty(cart.length > 0 || (savedForLater ? savedForLater.length > 0 : false));
    return;
  }
  setGuestCartDirty(false);
  try {
    const payload: Record<string, unknown> = {
      userId: uid,
      items: serializeCartEntriesForFirestore(cart),
      abandoned: cart.length > 0,
      updatedAt: new Date().toISOString(),
    };
    if (savedForLater !== undefined) {
      payload.savedForLater = serializeCartEntriesForFirestore(savedForLater);
    }
    await Promise.allSettled([
      setDoc(doc(db, 'carts', uid), payload, { merge: true }),
      setDoc(doc(db, 'user_carts', uid), payload, { merge: true }),
    ]);
  } catch {
    // Offline fallback already saved in localStorage
  }
}

// ==================== STORE SETTINGS (settings/store) ====================

function mapStoreSettingsDoc(data: Record<string, unknown>): StoreSettings {
  return {
    storeName:
      typeof data.storeName === 'string' && data.storeName.trim()
        ? data.storeName.trim()
        : DEFAULT_STORE_SETTINGS.storeName,
    supportEmail:
      typeof data.supportEmail === 'string' && data.supportEmail.trim()
        ? data.supportEmail.trim()
        : DEFAULT_STORE_SETTINGS.supportEmail,
    supportPhone:
      typeof data.supportPhone === 'string' && data.supportPhone.trim()
        ? data.supportPhone.trim()
        : DEFAULT_STORE_SETTINGS.supportPhone,
    gstin:
      typeof data.gstin === 'string' && data.gstin.trim()
        ? data.gstin.trim().toUpperCase()
        : '',
    businessAddress:
      typeof data.businessAddress === 'string' && data.businessAddress.trim()
        ? data.businessAddress.trim()
        : DEFAULT_STORE_SETTINGS.businessAddress,
    defaultSellerCommissionPercent: sanitizeCommissionPercent(
      data.defaultSellerCommissionPercent,
      DEFAULT_SELLER_COMMISSION_PERCENT
    ),
    categoryCommissions: sanitizeCategoryCommissions(data.categoryCommissions),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

export function subscribeStoreSettingsFirestore(
  onData: (settings: StoreSettings) => void,
  onError?: (message: string) => void
): () => void {
  const ref = doc(db, 'settings', 'store');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const mapped = mapStoreSettingsDoc(snap.data() as Record<string, unknown>);
        saveStoreSettingsLocal(mapped);
        onData(mapped);
      } else {
        onData(getStoreSettingsLocal());
      }
    },
    (err) => {
      onData(getStoreSettingsLocal());
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

export async function saveStoreSettingsFirestore(
  settings: StoreSettings
): Promise<{ success: boolean; message: string; settings: StoreSettings }> {
  const existing = getStoreSettingsLocal();
  const clean: StoreSettings = {
    storeName: settings.storeName.trim() || DEFAULT_STORE_SETTINGS.storeName,
    supportEmail: settings.supportEmail.trim() || DEFAULT_STORE_SETTINGS.supportEmail,
    supportPhone: settings.supportPhone.trim() || DEFAULT_STORE_SETTINGS.supportPhone,
    gstin: (settings.gstin || '').trim().toUpperCase(),
    businessAddress: settings.businessAddress.trim() || DEFAULT_STORE_SETTINGS.businessAddress,
    defaultSellerCommissionPercent: sanitizeCommissionPercent(
      settings.defaultSellerCommissionPercent ?? existing.defaultSellerCommissionPercent,
      DEFAULT_SELLER_COMMISSION_PERCENT
    ),
    categoryCommissions: sanitizeCategoryCommissions(
      settings.categoryCommissions ?? existing.categoryCommissions
    ),
    updatedAt: new Date().toISOString(),
  };
  saveStoreSettingsLocal(clean);
  try {
    await setDoc(doc(db, 'settings', 'store'), clean, { merge: true });
    logAdminActivityFirestore({
      action: 'store_settings_updated',
      category: 'settings',
      targetId: 'settings/store',
      summary: `Updated store settings for "${clean.storeName}" (Support: ${clean.supportEmail}, GSTIN: ${
        clean.gstin || 'Not Set'
      }).`,
    }).catch(() => {});
    return {
      success: true,
      settings: clean,
      message: 'Store settings saved and synced to Firestore.',
    };
  } catch (err) {
    return {
      success: false,
      settings: clean,
      message: getFirestoreErrorMessage(err),
    };
  }
}

// ==================== RAZORPAY PAYMENT AUDIT LOGS (payment_audit_logs) ====================

function mapPaymentAuditLogDoc(docId: string, data: Record<string, unknown>): PaymentAuditLog {
  const rawStatus = String(data.verificationStatus || 'UNVERIFIED');
  const verificationStatus: PaymentAuditLog['verificationStatus'] =
    rawStatus === 'VERIFIED' ||
    rawStatus === 'FAILED' ||
    rawStatus === 'COD_PENDING' ||
    rawStatus === 'UNVERIFIED'
      ? rawStatus
      : 'UNVERIFIED';

  return {
    id: String(data.id || docId),
    docId,
    orderId: typeof data.orderId === 'number' ? data.orderId : undefined,
    orderDocId: typeof data.orderDocId === 'string' ? data.orderDocId : undefined,
    userId: String(data.userId || ''),
    userEmail: typeof data.userEmail === 'string' ? data.userEmail : undefined,
    amount: Number(data.amount || 0),
    currency: String(data.currency || 'INR'),
    provider: data.provider === 'cod' ? 'cod' : 'razorpay',
    razorpayPaymentId:
      typeof data.razorpayPaymentId === 'string' ? data.razorpayPaymentId : undefined,
    razorpayOrderId: typeof data.razorpayOrderId === 'string' ? data.razorpayOrderId : undefined,
    razorpaySignature:
      typeof data.razorpaySignature === 'string' ? data.razorpaySignature : undefined,
    verificationStatus,
    verificationMessage:
      typeof data.verificationMessage === 'string' ? data.verificationMessage : undefined,
    verifiedAt: typeof data.verifiedAt === 'string' ? data.verifiedAt : undefined,
    created_at:
      typeof data.created_at === 'string'
        ? data.created_at
        : typeof data.createdAt === 'string'
        ? data.createdAt
        : new Date().toISOString(),
  };
}

export async function recordPaymentAuditLogFirestore(
  input: Omit<PaymentAuditLog, 'id' | 'docId' | 'created_at'> & { id?: string }
): Promise<{ success: boolean; log: PaymentAuditLog }> {
  const nowIso = new Date().toISOString();
  const docId =
    (input.id || '').trim() ||
    (input.razorpayPaymentId || '').trim() ||
    `paylog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const log: PaymentAuditLog = {
    id: docId,
    docId,
    orderId: input.orderId,
    orderDocId: input.orderDocId,
    userId: input.userId,
    userEmail: input.userEmail,
    amount: Math.max(0, Number(input.amount) || 0),
    currency: input.currency || 'INR',
    provider: input.provider,
    razorpayPaymentId: input.razorpayPaymentId,
    razorpayOrderId: input.razorpayOrderId,
    razorpaySignature: input.razorpaySignature,
    verificationStatus: input.verificationStatus,
    verificationMessage: input.verificationMessage,
    verifiedAt: input.verifiedAt,
    created_at: nowIso,
  };

  const existing = getPaymentAuditLogsLocal();
  savePaymentAuditLogsLocal([log, ...existing.filter((l) => l.id !== docId)].slice(0, 200));

  try {
    const cleanDoc: Record<string, unknown> = {
      id: log.id,
      userId: log.userId,
      amount: log.amount,
      currency: log.currency,
      provider: log.provider,
      verificationStatus: log.verificationStatus,
      created_at: nowIso,
      createdAt: nowIso,
    };
    if (log.orderId !== undefined) cleanDoc.orderId = log.orderId;
    if (log.orderDocId) cleanDoc.orderDocId = log.orderDocId;
    if (log.userEmail) cleanDoc.userEmail = log.userEmail;
    if (log.razorpayPaymentId) cleanDoc.razorpayPaymentId = log.razorpayPaymentId;
    if (log.razorpayOrderId) cleanDoc.razorpayOrderId = log.razorpayOrderId;
    if (log.razorpaySignature) cleanDoc.razorpaySignature = log.razorpaySignature;
    if (log.verificationMessage) cleanDoc.verificationMessage = log.verificationMessage;
    if (log.verifiedAt) cleanDoc.verifiedAt = log.verifiedAt;

    await setDoc(doc(db, 'payment_audit_logs', docId), cleanDoc, { merge: true });
    if (log.verificationStatus === 'FAILED') {
      void notifyAdminFailedPaymentFirestore({
        paymentKey: resolveFailedPaymentAlertKey({
          razorpayPaymentId: log.razorpayPaymentId,
          razorpayOrderId: log.razorpayOrderId,
          orderDocId: log.orderDocId,
          orderId: log.orderId,
          fallbackId: docId,
        }),
        orderId: log.orderId,
        amount: log.amount,
        customerLabel: log.userEmail || log.userId,
        reason: log.verificationMessage,
        createdAt: log.created_at,
      });
    }
    return { success: true, log };
  } catch {
    return { success: false, log };
  }
}

export function subscribePaymentAuditLogsFirestore(
  onData: (logs: PaymentAuditLog[]) => void,
  onError?: (message: string) => void
): () => void {
  return onSnapshot(
    collection(db, 'payment_audit_logs'),
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapPaymentAuditLogDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      savePaymentAuditLogsLocal(list);
      onData(list);
    },
    (err) => {
      const fallback = getPaymentAuditLogsLocal();
      if (fallback.length > 0) onData(fallback);
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

// ==================== ADMIN ACTIVITY AUDIT LOGS (admin_logs) ====================

const ADMIN_LOGS_CACHE_KEY = 'sb_admin_logs_cache_v1';

function getAdminAuditLogsLocal(): AdminAuditLog[] {
  try {
    const raw = localStorage.getItem(ADMIN_LOGS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AdminAuditLog[]) : [];
  } catch {
    return [];
  }
}

function saveAdminAuditLogsLocal(logs: AdminAuditLog[]): void {
  try {
    localStorage.setItem(ADMIN_LOGS_CACHE_KEY, JSON.stringify(logs.slice(0, 250)));
  } catch {
    // ignore storage quota errors
  }
}

function mapAdminAuditLogDoc(docId: string, data: Record<string, unknown>): AdminAuditLog {
  const validCategories: AdminAuditCategory[] = [
    'seller',
    'payout',
    'order',
    'settings',
    'promo',
    'security',
  ];
  const rawCat = String(data.category || 'settings') as AdminAuditCategory;
  const category: AdminAuditCategory = validCategories.includes(rawCat) ? rawCat : 'settings';
  const ts =
    typeof data.timestamp === 'string' && data.timestamp
      ? data.timestamp
      : typeof data.created_at === 'string' && data.created_at
      ? data.created_at
      : new Date().toISOString();

  return {
    id: String(data.id || docId),
    docId,
    action: String(data.action || 'store_settings_updated') as AdminAuditAction,
    category,
    adminEmail: String(data.adminEmail || PRIMARY_STORE_OWNER_EMAIL),
    adminUid: typeof data.adminUid === 'string' ? data.adminUid : undefined,
    summary: String(data.summary || 'Admin action recorded'),
    targetId: typeof data.targetId === 'string' ? data.targetId : undefined,
    timestamp: ts,
  };
}

export async function logAdminActivityFirestore(input: {
  action: AdminAuditAction;
  category: AdminAuditCategory;
  summary: string;
  targetId?: string;
  adminEmail?: string;
}): Promise<{ success: boolean; log: AdminAuditLog }> {
  const nowIso = new Date().toISOString();
  const signedInEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  const resolvedEmail = (input.adminEmail || signedInEmail || PRIMARY_STORE_OWNER_EMAIL)
    .trim()
    .toLowerCase()
    .slice(0, 200);
  const cleanSummary = input.summary.trim().slice(0, 500) || 'Admin action recorded.';
  const docId = `adm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const log: AdminAuditLog = {
    id: docId,
    docId,
    action: input.action,
    category: input.category,
    adminEmail: resolvedEmail,
    adminUid: auth.currentUser?.uid || undefined,
    summary: cleanSummary,
    targetId: input.targetId ? String(input.targetId).slice(0, 128) : undefined,
    timestamp: nowIso,
  };

  const cached = [log, ...getAdminAuditLogsLocal().filter((l) => l.id !== docId)].slice(0, 250);
  saveAdminAuditLogsLocal(cached);

  try {
    const payload: Record<string, unknown> = {
      id: log.id,
      action: log.action,
      category: log.category,
      adminEmail: log.adminEmail,
      summary: log.summary,
      timestamp: log.timestamp,
    };
    if (log.adminUid) payload.adminUid = log.adminUid;
    if (log.targetId) payload.targetId = log.targetId;
    await setDoc(doc(db, 'admin_logs', docId), payload);
    return { success: true, log };
  } catch {
    return { success: false, log };
  }
}

export function subscribeAdminAuditLogsFirestore(
  onData: (logs: AdminAuditLog[]) => void,
  onError?: (message: string) => void
): () => void {
  const cached = getAdminAuditLogsLocal();
  if (cached.length > 0) {
    onData(cached);
  }
  return onSnapshot(
    collection(db, 'admin_logs'),
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapAdminAuditLogDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
        .slice(0, 250);
      saveAdminAuditLogsLocal(list);
      onData(list);
    },
    (err) => {
      const fallback = getAdminAuditLogsLocal();
      if (fallback.length > 0) onData(fallback);
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

// ==================== CUSTOMER PAYMENT LEDGER (payments/{paymentId}) ====================

function mapPaymentLedgerDoc(docId: string, data: Record<string, unknown>): PaymentLedgerRecord {
  const rawStatus = String(data.status || 'PAID').toUpperCase();
  const status: PaymentLedgerStatus =
    rawStatus === 'PAID' ||
    rawStatus === 'VERIFIED' ||
    rawStatus === 'FAILED' ||
    rawStatus === 'CANCELLED' ||
    rawStatus === 'COD' ||
    rawStatus === 'REFUNDED'
      ? (rawStatus as PaymentLedgerStatus)
      : 'PAID';

  const rawRefund = String(data.refundStatus || 'none').toLowerCase();
  const refundStatus: PaymentRefundStatus =
    rawRefund === 'none' ||
    rawRefund === 'requested' ||
    rawRefund === 'processing' ||
    rawRefund === 'refunded' ||
    rawRefund === 'rejected'
      ? (rawRefund as PaymentRefundStatus)
      : 'none';

  return {
    id: String(data.id || docId),
    docId,
    userId: String(data.userId || ''),
    userEmail: typeof data.userEmail === 'string' ? data.userEmail : undefined,
    orderId: typeof data.orderId === 'number' ? data.orderId : undefined,
    orderDocId: typeof data.orderDocId === 'string' ? data.orderDocId : undefined,
    razorpay_payment_id:
      typeof data.razorpay_payment_id === 'string' && data.razorpay_payment_id.trim()
        ? data.razorpay_payment_id.trim()
        : undefined,
    razorpay_order_id:
      typeof data.razorpay_order_id === 'string' && data.razorpay_order_id.trim()
        ? data.razorpay_order_id.trim()
        : undefined,
    razorpay_signature:
      typeof data.razorpay_signature === 'string' && data.razorpay_signature.trim()
        ? data.razorpay_signature.trim()
        : undefined,
    amount: Math.max(0, Number(data.amount || 0)),
    currency: String(data.currency || 'INR'),
    method: String(data.method || 'Razorpay'),
    status,
    verificationMode:
      data.verificationMode === 'server_hmac' ||
      data.verificationMode === 'direct_live_spark' ||
      data.verificationMode === 'cod'
        ? data.verificationMode
        : undefined,
    idempotencyKey:
      typeof data.idempotencyKey === 'string' ? data.idempotencyKey : undefined,
    failureReason:
      typeof data.failureReason === 'string' ? data.failureReason : undefined,
    refundStatus,
    refundRequestedAt:
      typeof data.refundRequestedAt === 'string' ? data.refundRequestedAt : undefined,
    refundReason:
      typeof data.refundReason === 'string' ? data.refundReason : undefined,
    refundedAt:
      typeof data.refundedAt === 'string' ? data.refundedAt : undefined,
    razorpay_refund_id:
      typeof data.razorpay_refund_id === 'string' ? data.razorpay_refund_id : undefined,
    timestamp:
      typeof data.timestamp === 'string'
        ? data.timestamp
        : typeof data.createdAt === 'string'
        ? data.createdAt
        : new Date().toISOString(),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

export async function recordPaymentLedgerFirestore(input: {
  paymentId?: string;
  userId: string;
  userEmail?: string;
  orderId?: number;
  orderDocId?: string;
  razorpay_payment_id?: string;
  razorpay_order_id?: string;
  razorpay_signature?: string;
  amount: number;
  currency?: string;
  method: string;
  status: PaymentLedgerStatus;
  verificationMode?: 'server_hmac' | 'direct_live_spark' | 'cod';
  idempotencyKey?: string;
  failureReason?: string;
  refundStatus?: PaymentRefundStatus;
  timestamp?: string;
}): Promise<{ success: boolean; record: PaymentLedgerRecord }> {
  const nowIso = input.timestamp || new Date().toISOString();
  const resolvedUid = auth.currentUser?.uid || input.userId;
  const rawDocId =
    (input.paymentId || '').trim() ||
    (input.razorpay_payment_id || '').trim() ||
    `pay_${input.status.toLowerCase()}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const docId = rawDocId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);

  const record: PaymentLedgerRecord = {
    id: docId,
    docId,
    userId: resolvedUid,
    userEmail: input.userEmail?.trim().toLowerCase(),
    orderId: input.orderId,
    orderDocId: input.orderDocId,
    razorpay_payment_id: input.razorpay_payment_id?.trim() || undefined,
    razorpay_order_id: input.razorpay_order_id?.trim() || undefined,
    razorpay_signature: input.razorpay_signature?.trim() || undefined,
    amount: Math.max(0, Number(input.amount) || 0),
    currency: input.currency || 'INR',
    method: input.method || 'Razorpay',
    status: input.status,
    verificationMode: input.verificationMode,
    idempotencyKey: input.idempotencyKey,
    failureReason: input.failureReason,
    refundStatus: input.refundStatus || 'none',
    timestamp: nowIso,
    updatedAt: nowIso,
  };

  try {
    const cleanDoc: Record<string, unknown> = {
      id: record.id,
      userId: record.userId,
      amount: record.amount,
      currency: record.currency,
      method: record.method,
      status: record.status,
      refundStatus: record.refundStatus || 'none',
      timestamp: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (record.userEmail) cleanDoc.userEmail = record.userEmail;
    if (record.orderId !== undefined) cleanDoc.orderId = record.orderId;
    if (record.orderDocId) cleanDoc.orderDocId = record.orderDocId;
    if (record.razorpay_payment_id) cleanDoc.razorpay_payment_id = record.razorpay_payment_id;
    if (record.razorpay_order_id) cleanDoc.razorpay_order_id = record.razorpay_order_id;
    if (record.razorpay_signature) cleanDoc.razorpay_signature = record.razorpay_signature;
    if (record.verificationMode) cleanDoc.verificationMode = record.verificationMode;
    if (record.idempotencyKey) cleanDoc.idempotencyKey = record.idempotencyKey;
    if (record.failureReason) cleanDoc.failureReason = record.failureReason;

    await setDoc(doc(db, 'payments', docId), cleanDoc);
    if (record.status === 'FAILED') {
      void notifyAdminFailedPaymentFirestore({
        paymentKey: resolveFailedPaymentAlertKey({
          razorpayPaymentId: record.razorpay_payment_id,
          razorpayOrderId: record.razorpay_order_id,
          orderDocId: record.orderDocId,
          orderId: record.orderId,
          fallbackId: docId,
        }),
        orderId: record.orderId,
        amount: record.amount,
        customerLabel: record.userEmail || record.userId,
        reason: record.failureReason,
        createdAt: record.timestamp,
      });
    }
    return { success: true, record };
  } catch {
    return { success: false, record };
  }
}

export function subscribeUserPaymentsFirestore(
  userId: string,
  onData: (payments: PaymentLedgerRecord[]) => void,
  onError?: (message: string) => void
): () => void {
  const cleanUid = (userId || '').trim();
  if (!cleanUid) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'payments'), where('userId', '==', cleanUid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapPaymentLedgerDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      onData(list);
    },
    (err) => {
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

export async function requestPaymentRefundFirestore(input: {
  user: User;
  order: Order;
  payment?: PaymentLedgerRecord;
  reason: string;
}): Promise<{ success: boolean; message: string }> {
  const { user, order, payment } = input;
  if (!isOnlinePaidOrder(order)) {
    return {
      success: false,
      message: 'Refund requests apply only to prepaid online Razorpay orders.',
    };
  }
  if (
    order.status !== 'Cancelled' &&
    order.status !== 'Return Requested' &&
    order.status !== 'Return Approved'
  ) {
    return {
      success: false,
      message: 'Order must be Cancelled or have an active Return Request before requesting a prepaid refund.',
    };
  }
  if (
    order.refundStatus === 'requested' ||
    order.refundStatus === 'processing' ||
    order.refundStatus === 'refunded' ||
    payment?.refundStatus === 'requested' ||
    payment?.refundStatus === 'processing' ||
    payment?.refundStatus === 'refunded'
  ) {
    return {
      success: false,
      message: 'A refund request is already active or completed for this order.',
    };
  }

  const nowIso = new Date().toISOString();
  const cleanReason =
    input.reason.trim().slice(0, 300) ||
    `Refund requested for ${order.status} prepaid order #${order.id}`;
  const uid = auth.currentUser?.uid || user.uid || String(user.id);
  const rzpPaymentId = (
    payment?.razorpay_payment_id ||
    order.razorpay_payment_id ||
    order.razorpayPaymentId ||
    ''
  ).trim();

  try {
    // 1. Update orders/{orderDocId} with allowlisted refund-request fields
    if (order.docId) {
      await updateDoc(doc(db, 'orders', order.docId), {
        refundStatus: 'requested',
        refundRequestedAt: nowIso,
        refundReason: cleanReason,
        updatedAt: nowIso,
      });
    }

    // 2. Update payments/{paymentId} if it exists, or create ledger record for legacy prepaid orders
    const targetPaymentDocId = (payment?.docId || payment?.id || rzpPaymentId || '').trim();
    if (targetPaymentDocId) {
      if (payment?.docId) {
        await updateDoc(doc(db, 'payments', targetPaymentDocId), {
          refundStatus: 'requested',
          refundRequestedAt: nowIso,
          refundReason: cleanReason,
          updatedAt: nowIso,
        }).catch(() => {});
      } else {
        await setDoc(doc(db, 'payments', targetPaymentDocId), {
          id: targetPaymentDocId,
          userId: uid,
          userEmail: (user.email || order.email || '').trim().toLowerCase(),
          orderId: order.id,
          ...(order.docId ? { orderDocId: order.docId } : {}),
          ...(rzpPaymentId ? { razorpay_payment_id: rzpPaymentId } : {}),
          ...(order.razorpay_order_id || order.razorpayOrderId
            ? { razorpay_order_id: order.razorpay_order_id || order.razorpayOrderId }
            : {}),
          amount: Number(order.total_amount ?? order.total ?? 0),
          currency: 'INR',
          method: order.paymentMethod || 'Razorpay Online',
          status: 'PAID',
          refundStatus: 'requested',
          refundRequestedAt: nowIso,
          refundReason: cleanReason,
          timestamp: order.created_at || nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        }).catch(() => {});
      }
    }

    // 3. Open linked Support Ticket for Admin Refund Processing
    await submitSupportTicketFirestore({
      user,
      order,
      category: 'Refund / Payment Issue',
      subject: `Prepaid Refund Request — Order #${order.id}`,
      message: `Customer requested a Razorpay refund of ₹${Number(
        order.total_amount ?? order.total ?? 0
      ).toLocaleString('en-IN')} for Order #${order.id} (Status: ${order.status}). Payment ID: ${
        rzpPaymentId || 'N/A'
      }. Reason: ${cleanReason}`,
    }).catch(() => {});

    // 4. Notify Customer
    await createNotificationFirestore({
      userId: uid,
      type: 'order_update',
      title: `Refund Requested — Order #${order.id}`,
      body: `Your prepaid refund request for ₹${Number(
        order.total_amount ?? order.total ?? 0
      ).toLocaleString('en-IN')} has been logged. Refunds settle to your original payment source in 5–7 business days.`,
      orderId: order.id,
    }).catch(() => {});

    return {
      success: true,
      message: `Refund request submitted for Order #${order.id}. Our finance team will process it to your original Razorpay payment source within 5–7 business days.`,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

// ==================== NOTIFICATIONS (notifications) ====================

function mapNotificationDoc(id: string, data: Record<string, unknown>): AppNotification {
  const rawType = String(data.type || 'order_update');
  const validTypes: AppNotificationType[] = [
    'order_placed',
    'out_for_delivery',
    'delivered',
    'order_update',
    'order_cancelled',
    'delivery_assigned',
    'ready_for_pickup',
    'return_pickup',
    'low_stock',
    'seller_status',
    'promo',
    'security',
    'chat',
  ];
  const rawDeepLink =
    data.deepLink && typeof data.deepLink === 'object'
      ? (data.deepLink as NotificationDeepLink)
      : undefined;
  return {
    id: typeof data.id === 'string' && data.id ? data.id : id,
    docId: id,
    userId: String(data.userId || 'broadcast'),
    recipientId: typeof data.recipientId === 'string' ? data.recipientId : undefined,
    recipientRole: typeof data.recipientRole === 'string'
      ? (data.recipientRole as NotificationRecipientRole)
      : undefined,
    title: String(data.title || 'Smart Basket Update'),
    body: String(data.body || data.message || ''),
    type: validTypes.includes(rawType as AppNotificationType)
      ? (rawType as AppNotificationType)
      : 'order_update',
    orderId: typeof data.orderId === 'number' ? data.orderId : undefined,
    returnRequestId: typeof data.returnRequestId === 'string' ? data.returnRequestId : undefined,
    pickupTaskId: typeof data.pickupTaskId === 'string' ? data.pickupTaskId : undefined,
    deepLink: rawDeepLink,
    urgent: typeof data.urgent === 'boolean' ? data.urgent : undefined,
    read: Boolean(data.read),
    created_at: String(data.created_at || data.createdAt || new Date().toISOString()),
  };
}

export async function createNotificationFirestore(input: {
  userId: string;
  recipientId?: string;
  recipientRole?: NotificationRecipientRole;
  title: string;
  body: string;
  type: AppNotificationType;
  orderId?: number;
  returnRequestId?: string;
  pickupTaskId?: string;
  deepLink?: NotificationDeepLink;
  urgent?: boolean;
  deterministicId?: string;
  createdAt?: string;
}): Promise<{ success: boolean; notification?: AppNotification }> {
  const nowIso =
    typeof input.createdAt === 'string' && input.createdAt.trim()
      ? input.createdAt.trim()
      : new Date().toISOString();
  const cleanDeterministic = (input.deterministicId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .slice(0, 120);
  const docId =
    cleanDeterministic || `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const record: AppNotification = {
    id: docId,
    docId,
    userId: input.userId,
    recipientId: input.recipientId,
    recipientRole: input.recipientRole,
    title: input.title.trim(),
    body: input.body.trim(),
    type: input.type,
    orderId: input.orderId,
    returnRequestId: input.returnRequestId,
    pickupTaskId: input.pickupTaskId,
    deepLink: input.deepLink,
    urgent: input.urgent,
    read: false,
    created_at: nowIso,
  };
  try {
    const clean: Record<string, unknown> = {
      id: record.id,
      userId: record.userId,
      title: record.title,
      body: record.body,
      type: record.type,
      read: false,
      created_at: nowIso,
      createdAt: nowIso,
    };
    if (record.recipientId !== undefined) clean.recipientId = record.recipientId;
    if (record.recipientRole !== undefined) clean.recipientRole = record.recipientRole;
    if (record.orderId !== undefined) clean.orderId = record.orderId;
    if (record.returnRequestId !== undefined) clean.returnRequestId = record.returnRequestId;
    if (record.pickupTaskId !== undefined) clean.pickupTaskId = record.pickupTaskId;
    if (record.deepLink !== undefined) clean.deepLink = record.deepLink;
    if (record.urgent !== undefined) clean.urgent = record.urgent;
    await setDoc(doc(db, 'notifications', docId), clean);
    return { success: true, notification: record };
  } catch {
    return { success: false, notification: record };
  }
}

export function subscribeUserNotificationsFirestore(
  userId: string,
  onData: (items: AppNotification[]) => void
): () => void {
  const q = userId
    ? query(collection(db, 'notifications'), where('userId', 'in', [userId, 'broadcast']))
    : query(collection(db, 'notifications'), where('userId', '==', 'broadcast'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapNotificationDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 40);
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export function subscribeRiderNotificationsFirestore(
  rider: DeliveryBoy,
  onData: (items: AppNotification[]) => void
): () => void {
  const riderUid = (auth.currentUser?.uid || rider.uid || '').trim();
  const riderKeys = new Set(
    [riderUid, rider.uid, rider.docId, rider.id, rider.riderId]
      .filter((v): v is string => Boolean(v && v.trim()))
      .map((v) => v.trim())
  );

  if (riderKeys.size === 0 || !auth.currentUser) {
    onData([]);
    return () => {};
  }

  const buckets = new Map<string, AppNotification[]>();
  let disposed = false;

  const flush = () => {
    if (disposed) return;
    const deduped = new Map<string, AppNotification>();
    buckets.forEach((items) => {
      items.forEach((n) => {
        const matchesThisRider =
          riderKeys.has(n.userId) ||
          (n.recipientId ? riderKeys.has(n.recipientId) : false);
        if (!matchesThisRider) return;
        const key = n.docId || n.id;
        if (!deduped.has(key)) {
          deduped.set(key, n);
        }
      });
    });
    const merged = Array.from(deduped.values())
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 40);
    onData(merged);
  };

  const unsubs: Array<() => void> = [];

  if (riderUid) {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('userId', '==', riderUid)),
        (snapshot) => {
          buckets.set(
            'uid',
            snapshot.docs.map((d) => mapNotificationDoc(d.id, d.data() as Record<string, unknown>))
          );
          flush();
        },
        () => {
          buckets.set('uid', []);
          flush();
        }
      )
    );
  }

  unsubs.push(
    onSnapshot(
      query(collection(db, 'notifications'), where('recipientRole', '==', 'rider')),
      (snapshot) => {
        buckets.set(
          'riderRole',
          snapshot.docs.map((d) => mapNotificationDoc(d.id, d.data() as Record<string, unknown>))
        );
        flush();
      },
      () => {
        buckets.set('riderRole', []);
        flush();
      }
    )
  );

  return () => {
    disposed = true;
    unsubs.forEach((fn) => fn());
  };
}

export function subscribeBroadcastNotificationsFirestore(
  onData: (items: AppNotification[]) => void
): () => void {
  const q = query(collection(db, 'notifications'), where('userId', '==', 'broadcast'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapNotificationDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 40);
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export async function sendBroadcastNotificationFirestore(input: {
  title: string;
  body: string;
  type?: AppNotificationType;
}): Promise<{ success: boolean; message: string; notification?: AppNotification }> {
  const signedInEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  if (signedInEmail !== PRIMARY_STORE_OWNER_EMAIL) {
    return {
      success: false,
      message: `Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can send app-wide broadcast notifications.`,
    };
  }
  if (!input.title.trim() || !input.body.trim()) {
    return { success: false, message: 'Title and message are required to send a broadcast.' };
  }
  const res = await createNotificationFirestore({
    userId: 'broadcast',
    title: input.title.trim(),
    body: input.body.trim(),
    type: input.type || 'promo',
  });
  if (res.success) {
    logAdminActivityFirestore({
      action: 'broadcast_sent',
      category: 'promo',
      targetId: res.notification?.docId || 'broadcast',
      summary: `Sent app-wide broadcast notification: "${input.title.trim()}".`,
    }).catch(() => {});
  }
  return {
    success: res.success,
    message: res.success
      ? 'Offer broadcast pushed live to all Smart Basket shoppers!'
      : 'Unable to publish broadcast. Check Admin permissions.',
    notification: res.notification,
  };
}

export async function deleteNotificationFirestore(docId: string): Promise<{ success: boolean }> {
  if (!docId) return { success: false };
  const signedInEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  if (signedInEmail !== PRIMARY_STORE_OWNER_EMAIL) {
    return { success: false };
  }
  try {
    await deleteDoc(doc(db, 'notifications', docId));
    return { success: true };
  } catch {
    return { success: false };
  }
}

export async function markNotificationReadFirestore(docId: string): Promise<void> {
  if (!docId) return;
  if (docId.startsWith(ADMIN_ALERT_DOC_PREFIX)) {
    markLocallyReadAdminAlertIds([docId]);
  }
  try {
    await updateDoc(doc(db, 'notifications', docId), {
      read: true,
      readAt: new Date().toISOString(),
    });
  } catch {
    // ignore
  }
}

export async function markAllNotificationsReadFirestore(items: AppNotification[]): Promise<void> {
  const unread = items.filter((n) => !n.read && n.docId && n.userId !== 'broadcast');
  if (unread.length === 0) return;

  const adminUnread = unread.filter((n) => Boolean(n.docId?.startsWith(ADMIN_ALERT_DOC_PREFIX)));
  const regularUnread = unread.filter((n) => !n.docId?.startsWith(ADMIN_ALERT_DOC_PREFIX));
  const nowIso = new Date().toISOString();

  if (adminUnread.length > 0) {
    const adminIds = adminUnread
      .map((n) => n.docId)
      .filter((id): id is string => Boolean(id));
    markLocallyReadAdminAlertIds(adminIds);
    await Promise.all(
      adminIds.slice(0, 40).map((id) =>
        updateDoc(doc(db, 'notifications', id), { read: true, readAt: nowIso }).catch(() => {})
      )
    );
  }

  if (regularUnread.length === 0) return;
  try {
    const batch = writeBatch(db);
    regularUnread.slice(0, 40).forEach((n) => {
      if (n.docId) {
        batch.update(doc(db, 'notifications', n.docId), { read: true, readAt: nowIso });
      }
    });
    await batch.commit();
  } catch {
    // ignore
  }
}

// ==================== ADMIN ALERTS (Verification Requests, Failed Payments, Escalated Returns) ====================

const ADMIN_ALERTS_USER_ID = 'admin_alerts';
const ADMIN_ALERT_DOC_PREFIX = 'admin_alert_';
const ADMIN_ALERTS_READ_STORAGE_KEY = 'sb_admin_alerts_read_v1';
const adminAlertReadListeners = new Set<() => void>();

function sanitizeAdminAlertKey(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .slice(0, 80);
}

function buildAdminSellerVerificationAlertId(sellerId: string): string {
  return `${ADMIN_ALERT_DOC_PREFIX}seller_verify_${sanitizeAdminAlertKey(sellerId)}`;
}

function buildAdminDeliveryVerificationAlertId(riderId: string): string {
  return `${ADMIN_ALERT_DOC_PREFIX}delivery_verify_${sanitizeAdminAlertKey(riderId)}`;
}

function resolveFailedPaymentAlertKey(input: {
  razorpayPaymentId?: string;
  razorpayOrderId?: string;
  orderDocId?: string;
  orderId?: number;
  fallbackId?: string;
}): string {
  const cleanPayId = String(input.razorpayPaymentId || '').trim();
  if (cleanPayId) return cleanPayId.replace(/_failed$/i, '');
  const cleanRzpOrd = String(input.razorpayOrderId || '').trim();
  if (cleanRzpOrd) return cleanRzpOrd;
  const cleanOrderDoc = String(input.orderDocId || '').trim();
  if (cleanOrderDoc) return `ord_${cleanOrderDoc}`;
  if (typeof input.orderId === 'number' && Number.isFinite(input.orderId) && input.orderId > 0) {
    return `ord_${input.orderId}`;
  }
  return String(input.fallbackId || `fail_${Date.now()}`).trim().replace(/_failed$/i, '');
}

function buildAdminFailedPaymentAlertId(paymentKey: string): string {
  return `${ADMIN_ALERT_DOC_PREFIX}failed_payment_${sanitizeAdminAlertKey(paymentKey)}`;
}

function buildAdminEscalatedReturnAlertId(returnRequestId: string): string {
  return `${ADMIN_ALERT_DOC_PREFIX}escalated_return_${sanitizeAdminAlertKey(returnRequestId)}`;
}

function getLocallyReadAdminAlertIds(): Set<string> {
  try {
    const raw = localStorage.getItem(ADMIN_ALERTS_READ_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

function markLocallyReadAdminAlertIds(ids: string[]): void {
  if (ids.length === 0) return;
  try {
    const current = getLocallyReadAdminAlertIds();
    let changed = false;
    ids.forEach((id) => {
      if (id && !current.has(id)) {
        current.add(id);
        changed = true;
      }
    });
    if (changed) {
      const trimmed = Array.from(current).slice(-300);
      localStorage.setItem(ADMIN_ALERTS_READ_STORAGE_KEY, JSON.stringify(trimmed));
      adminAlertReadListeners.forEach((cb) => cb());
    }
  } catch {
    // ignore storage quota errors
  }
}

function unmarkLocallyReadAdminAlertId(id: string): void {
  if (!id) return;
  try {
    const current = getLocallyReadAdminAlertIds();
    if (current.delete(id)) {
      localStorage.setItem(ADMIN_ALERTS_READ_STORAGE_KEY, JSON.stringify(Array.from(current)));
      adminAlertReadListeners.forEach((cb) => cb());
    }
  } catch {
    // ignore
  }
}

export async function notifyAdminSellerVerificationFirestore(input: {
  sellerId: string;
  storeName: string;
  ownerName?: string;
  city?: string;
  email?: string;
  phone?: string;
  applicationId?: string;
  isResubmission?: boolean;
  createdAt?: string;
}): Promise<void> {
  const alertId = buildAdminSellerVerificationAlertId(input.sellerId);
  if (input.isResubmission) {
    unmarkLocallyReadAdminAlertId(alertId);
  }
  const ownerRef = input.ownerName || input.email || input.phone || 'Seller';
  const appRef = input.applicationId ? ` [${input.applicationId}]` : '';
  const cityRef = input.city ? ` · ${input.city}` : '';
  await createNotificationFirestore({
    userId: ADMIN_ALERTS_USER_ID,
    type: 'seller_status',
    title: input.isResubmission
      ? 'Resubmitted Seller Verification Request'
      : 'New Seller Verification Request',
    body: `${input.storeName}${appRef} (${ownerRef}${cityRef}) is awaiting Admin KYC verification.`,
    urgent: true,
    deterministicId: alertId,
    createdAt: input.createdAt,
  }).catch(() => {});
}

export async function notifyAdminDeliveryVerificationFirestore(input: {
  riderId: string;
  name: string;
  phone?: string;
  vehicleType?: string;
  areaPincode?: string;
  vehicleArea?: string;
  createdAt?: string;
}): Promise<void> {
  const alertId = buildAdminDeliveryVerificationAlertId(input.riderId);
  const details = [input.vehicleType, input.areaPincode || input.vehicleArea]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(' · ');
  await createNotificationFirestore({
    userId: ADMIN_ALERTS_USER_ID,
    type: 'delivery_assigned',
    title: 'New Delivery Verification Request',
    body: `${input.name}${input.phone ? ` (${input.phone})` : ''} submitted delivery partner KYC${
      details ? ` (${details})` : ''
    } for Admin approval.`,
    urgent: true,
    deterministicId: alertId,
    createdAt: input.createdAt,
  }).catch(() => {});
}

export async function notifyAdminFailedPaymentFirestore(input: {
  paymentKey: string;
  orderId?: number;
  orderNumber?: string;
  amount: number;
  customerLabel?: string;
  reason?: string;
  createdAt?: string;
}): Promise<void> {
  const alertId = buildAdminFailedPaymentAlertId(input.paymentKey);
  const orderLabel = input.orderNumber
    ? input.orderNumber
    : input.orderId
    ? `#${input.orderId}`
    : '';
  const amountLabel = `₹${Math.max(0, Math.round(Number(input.amount) || 0)).toLocaleString('en-IN')}`;
  const cleanReason = (input.reason || '').trim().slice(0, 140);
  await createNotificationFirestore({
    userId: ADMIN_ALERTS_USER_ID,
    type: 'security',
    title: `Failed Payment Alert${orderLabel ? ` — ${orderLabel}` : ''}`,
    body: `${amountLabel} payment failed${input.customerLabel ? ` for ${input.customerLabel}` : ''}${
      cleanReason ? `: ${cleanReason}` : '.'
    }`,
    orderId: typeof input.orderId === 'number' && Number.isFinite(input.orderId) ? input.orderId : undefined,
    urgent: true,
    deterministicId: alertId,
    createdAt: input.createdAt,
  }).catch(() => {});
}

export async function notifyAdminEscalatedReturnFirestore(input: {
  returnRequestId: string;
  orderId?: number;
  customerName?: string;
  reason?: string;
  createdAt?: string;
}): Promise<void> {
  const alertId = buildAdminEscalatedReturnAlertId(input.returnRequestId);
  const cleanReason = (input.reason || '').trim().slice(0, 150);
  const orderLabel =
    typeof input.orderId === 'number' && Number.isFinite(input.orderId) ? ` — Order #${input.orderId}` : '';
  await createNotificationFirestore({
    userId: ADMIN_ALERTS_USER_ID,
    type: 'return_pickup',
    title: `Escalated Return Alert${orderLabel}`,
    body: `${input.customerName || 'Customer'} escalated return ${input.returnRequestId}${
      cleanReason ? `: "${cleanReason}"` : ' for Admin review.'
    }`,
    orderId: typeof input.orderId === 'number' && Number.isFinite(input.orderId) ? input.orderId : undefined,
    returnRequestId: input.returnRequestId,
    urgent: true,
    deterministicId: alertId,
    createdAt: input.createdAt,
  }).catch(() => {});
}

function isEscalatedReturnRequestData(data: Record<string, unknown>): boolean {
  const statusLower = String(data.status || '').trim().toLowerCase();
  const disputeStatusLower = String(data.disputeStatus || '').trim().toLowerCase();

  const isResolved =
    Boolean(data.disputeResolvedAt) ||
    disputeStatusLower === 'resolved' ||
    disputeStatusLower === 'closed' ||
    statusLower === 'refunded' ||
    statusLower === 'completed' ||
    statusLower === 'closed' ||
    statusLower === 'resolved';
  if (isResolved) return false;

  return (
    data.disputeRaised === true ||
    data.isDisputed === true ||
    data.escalated === true ||
    data.escalatedToAdmin === true ||
    statusLower.includes('escalat') ||
    statusLower.includes('disput') ||
    statusLower === 'admin_review' ||
    (disputeStatusLower.length > 0 &&
      disputeStatusLower !== 'none' &&
      disputeStatusLower !== 'resolved' &&
      disputeStatusLower !== 'closed') ||
    (typeof data.disputeReason === 'string' && data.disputeReason.trim().length > 0) ||
    (typeof data.disputeRaisedAt === 'string' && data.disputeRaisedAt.trim().length > 0)
  );
}

export function subscribeAdminAlertsFirestore(
  onData: (items: AppNotification[]) => void
): () => void {
  if (!auth.currentUser) {
    onData([]);
    return () => {};
  }

  let disposed = false;
  let persistedLoaded = false;
  const persistedMap = new Map<string, AppNotification>();
  const seededIds = new Set<string>();
  const liveBuckets: Record<
    'sellers' | 'delivery' | 'payments' | 'paymentLogs' | 'failedOrders' | 'returns',
    AppNotification[]
  > = {
    sellers: [],
    delivery: [],
    payments: [],
    paymentLogs: [],
    failedOrders: [],
    returns: [],
  };

  const flush = () => {
    if (disposed) return;
    const locallyRead = getLocallyReadAdminAlertIds();
    const merged = new Map<string, AppNotification>();

    // Live operational items first
    (
      [
        ...liveBuckets.sellers,
        ...liveBuckets.delivery,
        ...liveBuckets.payments,
        ...liveBuckets.paymentLogs,
        ...liveBuckets.failedOrders,
        ...liveBuckets.returns,
      ] as AppNotification[]
    ).forEach((item) => {
      const key = item.docId || item.id;
      if (!merged.has(key)) {
        merged.set(key, {
          ...item,
          read: item.read || locallyRead.has(key),
        });
      }
      // Persist missing live alerts once initial persisted notifications snapshot has arrived
      if (persistedLoaded && !persistedMap.has(key) && !seededIds.has(key)) {
        seededIds.add(key);
        void createNotificationFirestore({
          userId: ADMIN_ALERTS_USER_ID,
          type: item.type,
          title: item.title,
          body: item.body,
          orderId: item.orderId,
          returnRequestId: item.returnRequestId,
          urgent: true,
          deterministicId: key,
          createdAt: item.created_at,
        });
      }
    });

    // Persisted Firestore admin_alerts take precedence so Firestore `read` state is authoritative
    persistedMap.forEach((docItem, key) => {
      merged.set(key, {
        ...docItem,
        read: docItem.read || locallyRead.has(key),
      });
    });

    const sorted = Array.from(merged.values())
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 50);

    onData(sorted);
  };

  adminAlertReadListeners.add(flush);

  const unsubs: Array<() => void> = [];

  // 1. Persisted admin_alerts notifications
  unsubs.push(
    onSnapshot(
      query(collection(db, 'notifications'), where('userId', '==', ADMIN_ALERTS_USER_ID)),
      (snapshot) => {
        persistedMap.clear();
        snapshot.docs.forEach((d) => {
          const mapped = mapNotificationDoc(d.id, d.data() as Record<string, unknown>);
          persistedMap.set(mapped.docId || mapped.id, mapped);
        });
        persistedLoaded = true;
        flush();
      },
      () => {
        persistedLoaded = true;
        flush();
      }
    )
  );

  // 2. Pending Seller verification requests
  unsubs.push(
    onSnapshot(
      collection(db, 'sellers'),
      (snapshot) => {
        liveBuckets.sellers = snapshot.docs
          .map((d) => mapSellerDoc(d.id, d.data() as Record<string, unknown>))
          .filter((seller) => normalizeSellerStatus(seller.status) === 'pending')
          .map((seller) => {
            const alertId = buildAdminSellerVerificationAlertId(seller.docId || seller.id);
            const appRef = seller.applicationId ? ` [${seller.applicationId}]` : '';
            const ownerRef = seller.ownerName || seller.email || seller.phone || 'Seller';
            const cityRef = seller.city ? ` · ${seller.city}` : '';
            return {
              id: alertId,
              docId: alertId,
              userId: ADMIN_ALERTS_USER_ID,
              title: 'New Seller Verification Request',
              body: `${seller.storeName}${appRef} (${ownerRef}${cityRef}) is awaiting Admin KYC verification.`,
              type: 'seller_status' as AppNotificationType,
              urgent: true,
              read: false,
              created_at: seller.updatedAt || seller.created_at || new Date().toISOString(),
            };
          });
        flush();
      },
      () => {
        liveBuckets.sellers = [];
        flush();
      }
    )
  );

  // 3. Pending Delivery partner KYC verification requests
  unsubs.push(
    onSnapshot(
      collection(db, 'deliveryBoys'),
      (snapshot) => {
        liveBuckets.delivery = snapshot.docs
          .map((d) => mapDeliveryBoyDoc(d.id, d.data() as Record<string, unknown>))
          .filter((rider) => rider.kycStatus === 'pending_kyc')
          .map((rider) => {
            const alertId = buildAdminDeliveryVerificationAlertId(rider.docId || rider.id);
            const details = [rider.vehicleType, rider.areaPincode || rider.vehicleArea]
              .filter((v): v is string => Boolean(v && v.trim()))
              .join(' · ');
            return {
              id: alertId,
              docId: alertId,
              userId: ADMIN_ALERTS_USER_ID,
              title: 'New Delivery Verification Request',
              body: `${rider.name}${rider.phone ? ` (${rider.phone})` : ''} submitted delivery partner KYC${
                details ? ` (${details})` : ''
              } for Admin approval.`,
              type: 'delivery_assigned' as AppNotificationType,
              urgent: true,
              read: false,
              created_at: rider.kycSubmittedAt || rider.created_at || new Date().toISOString(),
            };
          });
        flush();
      },
      () => {
        liveBuckets.delivery = [];
        flush();
      }
    )
  );

  // 4. Failed Payments (payments ledger)
  unsubs.push(
    onSnapshot(
      query(collection(db, 'payments'), where('status', '==', 'FAILED')),
      (snapshot) => {
        liveBuckets.payments = snapshot.docs.map((d) => {
          const rec = mapPaymentLedgerDoc(d.id, d.data() as Record<string, unknown>);
          const key = resolveFailedPaymentAlertKey({
            razorpayPaymentId: rec.razorpay_payment_id,
            razorpayOrderId: rec.razorpay_order_id,
            orderDocId: rec.orderDocId,
            orderId: rec.orderId,
            fallbackId: d.id,
          });
          const alertId = buildAdminFailedPaymentAlertId(key);
          const orderLabel = rec.orderId ? ` — #${rec.orderId}` : '';
          const amountLabel = `₹${Math.max(0, Math.round(rec.amount)).toLocaleString('en-IN')}`;
          const reason = (rec.failureReason || '').trim().slice(0, 140);
          return {
            id: alertId,
            docId: alertId,
            userId: ADMIN_ALERTS_USER_ID,
            title: `Failed Payment Alert${orderLabel}`,
            body: `${amountLabel} payment failed${rec.userEmail ? ` for ${rec.userEmail}` : ''}${
              reason ? `: ${reason}` : '.'
            }`,
            type: 'security' as AppNotificationType,
            orderId: rec.orderId,
            urgent: true,
            read: false,
            created_at: rec.timestamp || new Date().toISOString(),
          };
        });
        flush();
      },
      () => {
        liveBuckets.payments = [];
        flush();
      }
    )
  );

  // 5. Failed Payments (payment_audit_logs)
  unsubs.push(
    onSnapshot(
      query(collection(db, 'payment_audit_logs'), where('verificationStatus', '==', 'FAILED')),
      (snapshot) => {
        liveBuckets.paymentLogs = snapshot.docs.map((d) => {
          const log = mapPaymentAuditLogDoc(d.id, d.data() as Record<string, unknown>);
          const key = resolveFailedPaymentAlertKey({
            razorpayPaymentId: log.razorpayPaymentId,
            razorpayOrderId: log.razorpayOrderId,
            orderDocId: log.orderDocId,
            orderId: log.orderId,
            fallbackId: d.id,
          });
          const alertId = buildAdminFailedPaymentAlertId(key);
          const orderLabel = log.orderId ? ` — #${log.orderId}` : '';
          const amountLabel = `₹${Math.max(0, Math.round(log.amount)).toLocaleString('en-IN')}`;
          const reason = (log.verificationMessage || '').trim().slice(0, 140);
          return {
            id: alertId,
            docId: alertId,
            userId: ADMIN_ALERTS_USER_ID,
            title: `Failed Payment Alert${orderLabel}`,
            body: `${amountLabel} payment failed${log.userEmail ? ` for ${log.userEmail}` : ''}${
              reason ? `: ${reason}` : '.'
            }`,
            type: 'security' as AppNotificationType,
            orderId: log.orderId,
            urgent: true,
            read: false,
            created_at: log.created_at || new Date().toISOString(),
          };
        });
        flush();
      },
      () => {
        liveBuckets.paymentLogs = [];
        flush();
      }
    )
  );

  // 6. Failed Payments (orders with paymentStatus === 'FAILED')
  unsubs.push(
    onSnapshot(
      query(collection(db, 'orders'), where('paymentStatus', '==', 'FAILED')),
      (snapshot) => {
        liveBuckets.failedOrders = snapshot.docs.map((d) => {
          const ord = mapOrderDoc(d.id, d.data() as Record<string, unknown>);
          const key = resolveFailedPaymentAlertKey({
            razorpayPaymentId: ord.razorpayPaymentId,
            razorpayOrderId: ord.razorpayOrderId,
            orderDocId: ord.docId,
            orderId: ord.id,
            fallbackId: d.id,
          });
          const alertId = buildAdminFailedPaymentAlertId(key);
          const orderLabel = ord.orderNumber ? ` — ${ord.orderNumber}` : ` — #${ord.id}`;
          const amountLabel = `₹${Math.max(0, Math.round(Number(ord.total_amount ?? ord.total ?? 0))).toLocaleString('en-IN')}`;
          const reason = (ord.paymentErrorDescription || '').trim().slice(0, 140);
          return {
            id: alertId,
            docId: alertId,
            userId: ADMIN_ALERTS_USER_ID,
            title: `Failed Payment Alert${orderLabel}`,
            body: `${amountLabel} payment failed for ${ord.name || ord.email || 'Customer'}${
              reason ? `: ${reason}` : '.'
            }`,
            type: 'security' as AppNotificationType,
            orderId: ord.id,
            urgent: true,
            read: false,
            created_at: ord.createdAt || ord.created_at || new Date().toISOString(),
          };
        });
        flush();
      },
      () => {
        liveBuckets.failedOrders = [];
        flush();
      }
    )
  );

  // 7. Escalated Return Disputes (return_requests)
  unsubs.push(
    onSnapshot(
      collection(db, 'return_requests'),
      (snapshot) => {
        liveBuckets.returns = snapshot.docs
          .map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }))
          .filter(({ data }) => isEscalatedReturnRequestData(data))
          .map(({ id, data }) => {
            const reqId = typeof data.id === 'string' && data.id.trim() ? data.id.trim() : id;
            const alertId = buildAdminEscalatedReturnAlertId(reqId);
            const rawOrderId = Number(data.orderId);
            const numericOrderId =
              Number.isFinite(rawOrderId) && rawOrderId > 0 ? Math.floor(rawOrderId) : undefined;
            const customerName =
              typeof data.customerName === 'string' && data.customerName.trim()
                ? data.customerName.trim()
                : 'Customer';
            const reason = String(
              data.disputeReason || data.escalationReason || data.reason || ''
            )
              .trim()
              .slice(0, 150);
            const timestamp = toIsoTimestampString(
              data.disputeRaisedAt ?? data.escalatedAt ?? data.updatedAt ?? data.created_at ?? data.createdAt
            );
            return {
              id: alertId,
              docId: alertId,
              userId: ADMIN_ALERTS_USER_ID,
              title: `Escalated Return Alert${numericOrderId ? ` — Order #${numericOrderId}` : ''}`,
              body: `${customerName} escalated return ${reqId}${
                reason ? `: "${reason}"` : ' for Admin review.'
              }`,
              type: 'return_pickup' as AppNotificationType,
              orderId: numericOrderId,
              returnRequestId: reqId,
              urgent: true,
              read: false,
              created_at: timestamp,
            };
          });
        flush();
      },
      () => {
        liveBuckets.returns = [];
        flush();
      }
    )
  );

  return () => {
    disposed = true;
    adminAlertReadListeners.delete(flush);
    unsubs.forEach((fn) => fn());
  };
}

// ==================== LIVE CUSTOMER-ADMIN SUPPORT CHAT (support_chats) ====================

function mapSupportChatThreadDoc(id: string, data: Record<string, unknown>): SupportChatThread {
  const rawMsgs = Array.isArray(data.messages) ? data.messages : [];
  const messages: SupportChatMessage[] = rawMsgs
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
    .map((m, idx) => ({
      id: typeof m.id === 'string' ? m.id : `msg_${idx}`,
      senderRole: m.senderRole === 'admin' ? 'admin' : 'customer',
      senderName: String(m.senderName || (m.senderRole === 'admin' ? 'Smart Basket Support' : 'Customer')),
      text: String(m.text || ''),
      created_at: String(m.created_at || new Date().toISOString()),
    }));

  return {
    id: typeof data.id === 'string' && data.id ? data.id : id,
    docId: id,
    userId: String(data.userId || id),
    customerName: String(data.customerName || 'Customer'),
    customerEmail: typeof data.customerEmail === 'string' ? data.customerEmail : undefined,
    customerPhone: typeof data.customerPhone === 'string' ? data.customerPhone : undefined,
    orderId: typeof data.orderId === 'number' ? data.orderId : undefined,
    lastMessage: String(data.lastMessage || messages[messages.length - 1]?.text || ''),
    lastSenderRole: data.lastSenderRole === 'admin' ? 'admin' : 'customer',
    unreadByAdmin: Math.max(0, Number(data.unreadByAdmin || 0)),
    unreadByCustomer: Math.max(0, Number(data.unreadByCustomer || 0)),
    messages,
    updatedAt: String(data.updatedAt || data.created_at || new Date().toISOString()),
    created_at: String(data.created_at || new Date().toISOString()),
  };
}

export function subscribeCustomerSupportChatFirestore(
  userId: string,
  onData: (thread: SupportChatThread | null) => void
): () => void {
  if (!userId) {
    onData(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'support_chats', userId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapSupportChatThreadDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    () => onData(null)
  );
}

export function subscribeAllSupportChatsFirestore(
  onData: (threads: SupportChatThread[]) => void,
  onError?: (message: string) => void
): () => void {
  return onSnapshot(
    collection(db, 'support_chats'),
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapSupportChatThreadDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      onData(list);
    },
    (err) => {
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

export async function sendSupportChatMessageFirestore(params: {
  threadUserId: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  orderId?: number;
  senderRole: 'customer' | 'admin';
  senderName: string;
  text: string;
}): Promise<{ success: boolean; message: string }> {
  const cleanText = params.text.trim().slice(0, 1000);
  if (!params.threadUserId || !cleanText) {
    return { success: false, message: 'Message cannot be empty.' };
  }
  const nowIso = new Date().toISOString();
  const threadRef = doc(db, 'support_chats', params.threadUserId);
  try {
    const snap = await getDoc(threadRef);
    const existing = snap.exists()
      ? mapSupportChatThreadDoc(snap.id, snap.data() as Record<string, unknown>)
      : null;
    const newMsg: SupportChatMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      senderRole: params.senderRole,
      senderName: params.senderName.trim() || (params.senderRole === 'admin' ? 'Smart Basket Support' : 'Customer'),
      text: cleanText,
      created_at: nowIso,
    };
    const nextMessages = [...(existing?.messages || []), newMsg].slice(-80);
    const payload: Record<string, unknown> = {
      id: params.threadUserId,
      userId: params.threadUserId,
      customerName: params.customerName || existing?.customerName || 'Customer',
      customerEmail: params.customerEmail || existing?.customerEmail || '',
      customerPhone: params.customerPhone || existing?.customerPhone || '',
      lastMessage: cleanText,
      lastSenderRole: params.senderRole,
      unreadByAdmin: params.senderRole === 'customer' ? (existing?.unreadByAdmin || 0) + 1 : 0,
      unreadByCustomer: params.senderRole === 'admin' ? (existing?.unreadByCustomer || 0) + 1 : 0,
      messages: nextMessages,
      updatedAt: nowIso,
      created_at: existing?.created_at || nowIso,
    };
    if (params.orderId !== undefined) {
      payload.orderId = params.orderId;
    } else if (existing?.orderId !== undefined) {
      payload.orderId = existing.orderId;
    }
    await setDoc(threadRef, payload, { merge: true });

    if (params.senderRole === 'admin') {
      createNotificationFirestore({
        userId: params.threadUserId,
        type: 'chat',
        title: 'New reply from Smart Basket Support',
        body: cleanText.slice(0, 120),
        orderId: params.orderId ?? existing?.orderId,
      }).catch(() => {});
    }

    return { success: true, message: 'Sent' };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function markSupportChatReadFirestore(
  threadUserId: string,
  readerRole: 'customer' | 'admin'
): Promise<void> {
  if (!threadUserId) return;
  try {
    await updateDoc(doc(db, 'support_chats', threadUserId), {
      ...(readerRole === 'admin' ? { unreadByAdmin: 0 } : { unreadByCustomer: 0 }),
    });
  } catch {
    // ignore
  }
}

// ==================== SECURITY SETTINGS & FRAUD REVIEW ====================

function mapSecuritySettingsDoc(data?: Record<string, unknown> | null): SecuritySettings {
  if (!data) return DEFAULT_SECURITY_SETTINGS;
  const blockedPincodes = Array.isArray(data.blockedPincodes)
    ? data.blockedPincodes
        .map((p) => String(p || '').replace(/\D/g, '').slice(0, 6))
        .filter((p) => p.length === 6)
    : [];
  return {
    blockedPincodes: Array.from(new Set(blockedPincodes)),
    // Never force extra 2FA lockouts on Google Sign-In Admin Portal access
    requireAdmin2FA: false,
    requireSellerPayout2FA: data.requireSellerPayout2FA !== false,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

export function subscribeSecuritySettingsFirestore(
  onData: (settings: SecuritySettings) => void
): () => void {
  return onSnapshot(
    doc(db, 'settings', 'security'),
    (snap) => {
      onData(mapSecuritySettingsDoc(snap.exists() ? (snap.data() as Record<string, unknown>) : null));
    },
    () => onData(DEFAULT_SECURITY_SETTINGS)
  );
}

export async function saveSecuritySettingsFirestore(
  settings: SecuritySettings
): Promise<{ success: boolean; message: string; settings: SecuritySettings }> {
  const clean: SecuritySettings = {
    blockedPincodes: Array.from(
      new Set(
        settings.blockedPincodes
          .map((p) => p.replace(/\D/g, '').slice(0, 6))
          .filter((p) => p.length === 6)
      )
    ),
    requireAdmin2FA: false,
    requireSellerPayout2FA: settings.requireSellerPayout2FA !== false,
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'settings', 'security'), clean, { merge: true });
    logAdminActivityFirestore({
      action: 'security_updated',
      category: 'security',
      targetId: 'settings/security',
      summary: `Updated security rules (${clean.blockedPincodes.length} blocked pincodes, Seller Payout 2FA ${
        clean.requireSellerPayout2FA ? 'enabled' : 'disabled'
      }).`,
    }).catch(() => {});
    return { success: true, message: 'Security & fraud protection settings saved.', settings: clean };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err), settings: clean };
  }
}

export async function updateOrderFraudReviewFirestore(
  order: Order,
  decision: FraudReviewStatus,
  note?: string
): Promise<{ success: boolean; message: string }> {
  const nowIso = new Date().toISOString();
  const cleanNote = (note || '').trim();
  if (!order.docId) {
    return { success: true, message: `Order #${order.id} marked ${decision}.` };
  }
  try {
    const patch: Record<string, unknown> = {
      fraudReviewStatus: decision,
      fraudReviewNote: cleanNote,
      fraudReviewedAt: nowIso,
      updatedAt: nowIso,
    };
    if (decision === 'blocked') {
      patch.status = 'Cancelled';
      patch.cancelReason = cleanNote || 'Cancelled by Admin Fraud Protection';
      patch.cancelledAt = nowIso;
    }
    await updateDoc(doc(db, 'orders', order.docId), patch);
    if (decision === 'blocked') {
      await restoreOrderStockFirestore(order).catch(() => {});
      logAdminActivityFirestore({
        action: 'order_cancelled',
        category: 'order',
        targetId: String(order.id),
        summary: `Order #${order.id} (${order.name}, ₹${order.total_amount}) cancelled & blocked via Fraud Protection${
          cleanNote ? ` — ${cleanNote}` : ''
        }.`,
      }).catch(() => {});
    }
    return {
      success: true,
      message:
        decision === 'cleared'
          ? `Order #${order.id} approved and cleared as Safe.`
          : decision === 'blocked'
          ? `Order #${order.id} cancelled and flagged as Blocked Fraud.`
          : `Order #${order.id} placed Under Fraud Review.`,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function updateUserSecurityPreferencesFirestore(
  uid: string,
  prefs: {
    twoFactorEnabled?: boolean;
    preferredLanguage?: 'en' | 'hi';
    preferredTheme?: 'light' | 'dark';
  }
): Promise<{ success: boolean; message: string }> {
  if (!uid) return { success: false, message: 'Sign in required.' };
  const patch: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
  };
  if (prefs.twoFactorEnabled !== undefined) patch.twoFactorEnabled = prefs.twoFactorEnabled;
  if (prefs.preferredLanguage !== undefined) patch.preferredLanguage = prefs.preferredLanguage;
  if (prefs.preferredTheme !== undefined) patch.preferredTheme = prefs.preferredTheme;
  try {
    await setDoc(doc(db, 'users', uid), patch, { merge: true });
    return { success: true, message: 'Preferences updated.' };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

// ==================== RECENTLY VIEWED SYNC (users/{uid}.recentlyViewedIds) ====================

export async function recordUserRecentlyViewedFirestore(
  uid: string,
  productId: number,
  currentIds: number[] = []
): Promise<number[]> {
  const next = [productId, ...currentIds.filter((id) => id !== productId)].slice(0, 12);
  if (!uid) return next;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        recentlyViewedIds: next,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Non-blocking sync
  }
  return next;
}

export async function saveUserRecentSearchesFirestore(
  uid: string,
  searches: string[]
): Promise<string[]> {
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const raw of searches) {
    const clean = (raw || '').trim().slice(0, 80);
    if (clean.length < 2) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(clean);
    if (cleaned.length >= 10) break;
  }
  if (!uid) return cleaned;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        recentSearches: cleaned,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Non-blocking sync; local cache remains active
  }
  return cleaned;
}

// ==================== SMART COINS WALLET & REFERRAL PROGRAM ====================

function mapWalletTransactionDoc(
  docId: string,
  data: Record<string, unknown>
): WalletTransaction {
  const typeVal: WalletTransactionType =
    data.type === 'referral_bonus' ||
    data.type === 'checkout_redemption' ||
    data.type === 'refund_credit'
      ? data.type
      : 'order_reward';
  return {
    id: typeof data.id === 'string' ? data.id : docId,
    docId,
    userId: String(data.userId || ''),
    type: typeVal,
    coins: Math.round(Number(data.coins || 0)),
    orderId: typeof data.orderId === 'number' ? data.orderId : undefined,
    description: String(data.description || 'Smart Coins Activity'),
    created_at: String(data.created_at || data.createdAt || new Date().toISOString()),
  };
}

export async function ensureUserReferralCodeFirestore(user: User): Promise<string> {
  const uid = (user.uid || '').trim();
  const code = normalizeReferralCode(user.referralCode || generateUserReferralCode(user));
  if (!uid || !code) return code || generateUserReferralCode(user);
  try {
    const nowIso = new Date().toISOString();
    if (!user.referralCode || user.referralCode !== code) {
      await setDoc(
        doc(db, 'users', uid),
        { referralCode: code, updatedAt: nowIso },
        { merge: true }
      ).catch(() => {});
    }
    await setDoc(
      doc(db, 'referral_codes', code),
      {
        code,
        userId: uid,
        ownerName: user.name || 'Smart Basket Member',
        updatedAt: nowIso,
      },
      { merge: true }
    ).catch(() => {});
  } catch {
    // fallback silently
  }
  return code;
}

export function subscribeUserWalletTransactionsFirestore(
  uid: string | undefined,
  onData: (txs: WalletTransaction[]) => void
): () => void {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'wallet_transactions'), where('userId', '==', cleanUid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapWalletTransactionDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export async function redeemSmartCoinsFirestore(
  uid: string,
  coins: number,
  orderId: number
): Promise<{ success: boolean; message: string }> {
  const cleanCoins = Math.max(0, Math.floor(Number(coins) || 0));
  if (!uid || cleanCoins <= 0) {
    return { success: false, message: 'No Smart Coins to redeem.' };
  }
  const nowIso = new Date().toISOString();
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    const currentBal = snap.exists()
      ? Math.max(0, Math.floor(Number((snap.data() as Record<string, unknown>).smartCoinsBalance || 0)))
      : 0;
    const deducted = Math.min(currentBal, cleanCoins);
    if (deducted <= 0) return { success: false, message: 'Insufficient Smart Coins.' };

    await setDoc(
      userRef,
      {
        smartCoinsBalance: Math.max(0, currentBal - deducted),
        updatedAt: nowIso,
      },
      { merge: true }
    );

    const txRef = doc(collection(db, 'wallet_transactions'));
    await setDoc(txRef, {
      id: txRef.id,
      userId: uid,
      type: 'checkout_redemption',
      coins: -deducted,
      orderId,
      description: `Redeemed ${deducted} Smart Coins on Order #${orderId}`,
      created_at: nowIso,
    });

    return { success: true, message: `Redeemed ${deducted} Smart Coins.` };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

export async function awardOrderSmartCoinsFirestore(
  order: Order
): Promise<{ success: boolean; coinsAwarded: number }> {
  const uid = (order.userId || '').trim();
  const orderDocId = order.docId;
  if (!uid || !orderDocId || order.coinsAwarded) {
    return { success: false, coinsAwarded: 0 };
  }
  const coins = calculateOrderSmartCoinsReward(Number(order.total_amount ?? order.total ?? 0));
  if (coins <= 0) return { success: false, coinsAwarded: 0 };

  const nowIso = new Date().toISOString();
  try {
    // Check live order doc so we never double-award
    const orderRef = doc(db, 'orders', orderDocId);
    const orderSnap = await getDoc(orderRef);
    if (orderSnap.exists() && (orderSnap.data() as Record<string, unknown>).coinsAwarded === true) {
      return { success: false, coinsAwarded: 0 };
    }

    await updateDoc(orderRef, {
      coinsAwarded: true,
      smartCoinsEarned: coins,
      updatedAt: nowIso,
    });

    await setDoc(
      doc(db, 'users', uid),
      {
        smartCoinsBalance: increment(coins),
        updatedAt: nowIso,
      },
      { merge: true }
    );

    const txRef = doc(collection(db, 'wallet_transactions'));
    await setDoc(txRef, {
      id: txRef.id,
      userId: uid,
      type: 'order_reward',
      coins,
      orderId: order.id,
      description: `Earned ${coins} Smart Coins for delivered Order #${order.id}`,
      created_at: nowIso,
    });

    // Trigger pending referral Smart Coins reward on the friend's first delivered order
    await creditReferralRewardOnFirstDeliveredOrderFirestore(order).catch(() => {});

    return { success: true, coinsAwarded: coins };
  } catch {
    return { success: false, coinsAwarded: 0 };
  }
}

/**
 * Credits Smart Coins to both the referred friend and the referrer when the friend's
 * FIRST order is marked Delivered. Idempotent via user.referralRewardCredited + deterministic tx IDs.
 */
export async function creditReferralRewardOnFirstDeliveredOrderFirestore(
  order: Order
): Promise<{ success: boolean; credited: boolean; bonusCoins: number }> {
  const friendUid = (order.userId || '').trim();
  if (!friendUid) {
    return { success: false, credited: false, bonusCoins: 0 };
  }

  try {
    const friendRef = doc(db, 'users', friendUid);
    const friendSnap = await getDoc(friendRef);
    if (!friendSnap.exists()) {
      return { success: false, credited: false, bonusCoins: 0 };
    }
    const friendData = friendSnap.data() as Record<string, unknown>;
    const rawReferredBy = typeof friendData.referredBy === 'string' ? friendData.referredBy.trim() : '';
    if (!rawReferredBy) {
      return { success: true, credited: false, bonusCoins: 0 };
    }

    // Legacy accounts that already got instant rewards won't have referralRewardCredited === false
    if (friendData.referralRewardCredited === true) {
      return { success: true, credited: false, bonusCoins: 0 };
    }

    const referralCode = normalizeReferralCode(rawReferredBy);
    let referrerUid =
      typeof friendData.referredByUid === 'string' ? friendData.referredByUid.trim() : '';
    let referrerName =
      typeof friendData.referredByName === 'string' && friendData.referredByName.trim()
        ? friendData.referredByName.trim()
        : 'Friend';

    if (!referrerUid) {
      const codeSnap = await getDoc(doc(db, 'referral_codes', referralCode));
      if (codeSnap.exists()) {
        const refData = codeSnap.data() as Record<string, unknown>;
        referrerUid = String(refData.userId || '').trim();
        if (typeof refData.ownerName === 'string' && refData.ownerName.trim()) {
          referrerName = refData.ownerName.trim();
        }
      }
    }

    if (!referrerUid || referrerUid === friendUid) {
      return { success: false, credited: false, bonusCoins: 0 };
    }

    const bonusCoins = REFERRAL_BONUS_COINS;
    const nowIso = new Date().toISOString();
    const friendName = String(friendData.name || order.name || 'Your friend').trim();

    // Mark friend's referral reward credited & add Smart Coins
    await setDoc(
      friendRef,
      {
        referralRewardCredited: true,
        referralRewardOrderId: order.id,
        referralRewardedAt: nowIso,
        smartCoinsBalance: increment(bonusCoins),
        updatedAt: nowIso,
      },
      { merge: true }
    );

    const friendTxId = `ref_friend_${friendUid}`;
    await setDoc(
      doc(db, 'wallet_transactions', friendTxId),
      {
        id: friendTxId,
        userId: friendUid,
        type: 'referral_bonus',
        coins: bonusCoins,
        orderId: order.id,
        description: `First delivered order referral bonus (${referralCode})`,
        created_at: nowIso,
      },
      { merge: true }
    ).catch(() => {});

    createNotificationFirestore({
      userId: friendUid,
      type: 'promo',
      title: `+${bonusCoins} Smart Coins Referral Reward Unlocked!`,
      body: `Your first order #${order.id} was delivered! +${bonusCoins} Smart Coins from ${referrerName}'s code (${referralCode}) are now in your wallet.`,
      orderId: order.id,
    }).catch(() => {});

    // Credit referrer's wallet + stats
    await setDoc(
      doc(db, 'users', referrerUid),
      {
        smartCoinsBalance: increment(bonusCoins),
        referralCount: increment(1),
        referralCoinsEarned: increment(bonusCoins),
        updatedAt: nowIso,
      },
      { merge: true }
    ).catch(() => {});

    const referrerTxId = `ref_referrer_${friendUid}`;
    await setDoc(
      doc(db, 'wallet_transactions', referrerTxId),
      {
        id: referrerTxId,
        userId: referrerUid,
        type: 'referral_bonus',
        coins: bonusCoins,
        orderId: order.id,
        description: `Referral reward — ${friendName}'s first order #${order.id} delivered (${referralCode})`,
        created_at: nowIso,
      },
      { merge: true }
    ).catch(() => {});

    createNotificationFirestore({
      userId: referrerUid,
      type: 'promo',
      title: `+${bonusCoins} Smart Coins Referral Bonus!`,
      body: `${friendName}'s first order (#${order.id}) was delivered using your code ${referralCode}. You earned ${bonusCoins} Smart Coins!`,
      orderId: order.id,
    }).catch(() => {});

    return { success: true, credited: true, bonusCoins };
  } catch {
    return { success: false, credited: false, bonusCoins: 0 };
  }
}

/**
 * Fallback claimer run from the signed-in friend's session if a non-admin rider delivered
 * their first order and could not update the customer's /users doc directly.
 */
export async function claimPendingReferralRewardForUserFirestore(
  currentUser: User,
  firstDeliveredOrder: Order
): Promise<{ success: boolean; credited: boolean; bonusCoins: number }> {
  const uid = (currentUser.uid || '').trim();
  if (!uid || !currentUser.referredBy || currentUser.referralRewardCredited === true) {
    return { success: true, credited: false, bonusCoins: 0 };
  }
  return creditReferralRewardOnFirstDeliveredOrderFirestore({
    ...firstDeliveredOrder,
    userId: uid,
    name: firstDeliveredOrder.name || currentUser.name,
  });
}

export async function applyReferralCodeFirestore(
  currentUser: User,
  rawCode: string,
  deliveredOrdersCount = 0
): Promise<{ success: boolean; message: string; bonusCoins?: number }> {
  const uid = (currentUser.uid || '').trim();
  const cleanCode = normalizeReferralCode(rawCode);
  if (!uid) {
    return { success: false, message: 'Please sign in to apply a referral code.' };
  }
  if (!cleanCode || cleanCode.length < 6) {
    return {
      success: false,
      message: 'Please enter a valid Smart Basket referral code (e.g. SB-RAJ1029).',
    };
  }
  const ownCode = normalizeReferralCode(
    currentUser.referralCode || generateUserReferralCode(currentUser)
  );
  if (cleanCode === ownCode) {
    return { success: false, message: 'You cannot apply your own referral code.' };
  }
  if (currentUser.referredBy) {
    return {
      success: false,
      message: `Referral code ${currentUser.referredBy} is already linked to your account.`,
    };
  }
  if (deliveredOrdersCount > 0) {
    return {
      success: false,
      message:
        'Referral codes can only be applied before your first delivered order. Share your own SB- code to earn Smart Coins!',
    };
  }

  try {
    let codeSnap = await getDoc(doc(db, 'referral_codes', cleanCode));
    if (!codeSnap.exists()) {
      // Backwards compatibility for legacy non-hyphenated codes (SBXXXX)
      const legacyKey = cleanCode.replace(/-/g, '');
      codeSnap = await getDoc(doc(db, 'referral_codes', legacyKey));
    }
    if (!codeSnap.exists()) {
      return {
        success: false,
        message: 'Referral code not found. Please double-check the SB- code with your friend.',
      };
    }
    const refData = codeSnap.data() as Record<string, unknown>;
    const referrerUid = String(refData.userId || '').trim();
    const referrerName = String(refData.ownerName || 'Friend').trim();
    const canonicalCode = normalizeReferralCode(String(refData.code || cleanCode));
    if (!referrerUid || referrerUid === uid) {
      return { success: false, message: 'You cannot apply your own referral code.' };
    }

    const bonusCoins = REFERRAL_BONUS_COINS;
    const nowIso = new Date().toISOString();

    await setDoc(
      doc(db, 'users', uid),
      {
        referredBy: canonicalCode,
        referredByUid: referrerUid,
        referredByName: referrerName,
        referralRewardCredited: false,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    createNotificationFirestore({
      userId: referrerUid,
      type: 'promo',
      title: `Friend Joined With ${canonicalCode}!`,
      body: `${currentUser.name} linked your referral code ${canonicalCode}. You'll both earn +${bonusCoins} Smart Coins as soon as their first order is delivered!`,
    }).catch(() => {});

    return {
      success: true,
      bonusCoins,
      message: `Code ${canonicalCode} linked! +${bonusCoins} Smart Coins will be credited to both you and ${referrerName} once your first order is delivered.`,
    };
  } catch (err) {
    return { success: false, message: getFirestoreErrorMessage(err) };
  }
}

// ==================== PRICE DROP ALERTS (price_alerts) ====================

function mapPriceDropAlertDoc(docId: string, data: Record<string, unknown>): PriceDropAlert {
  return {
    id: typeof data.id === 'string' ? data.id : docId,
    docId,
    userId: String(data.userId || ''),
    productId: Number(data.productId || 0),
    productDocId: typeof data.productDocId === 'string' ? data.productDocId : undefined,
    productName: String(data.productName || 'Product'),
    subscribedPrice: Number(data.subscribedPrice || 0),
    lastNotifiedPrice:
      typeof data.lastNotifiedPrice === 'number' ? data.lastNotifiedPrice : undefined,
    active: data.active !== false,
    created_at: String(data.created_at || new Date().toISOString()),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

export function subscribeUserPriceAlertsFirestore(
  uid: string | undefined,
  onData: (alerts: PriceDropAlert[]) => void
): () => void {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'price_alerts'), where('userId', '==', cleanUid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapPriceDropAlertDoc(d.id, d.data() as Record<string, unknown>))
        .filter((a) => a.active);
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export async function togglePriceDropAlertFirestore(
  uid: string,
  product: Product
): Promise<{ success: boolean; subscribed: boolean; message: string }> {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) {
    return {
      success: false,
      subscribed: false,
      message: 'Please sign in to enable Price Drop Alerts.',
    };
  }
  const alertId = `${cleanUid}_${product.id}`;
  const alertRef = doc(db, 'price_alerts', alertId);
  try {
    const existing = await getDoc(alertRef);
    if (existing.exists() && (existing.data() as Record<string, unknown>).active !== false) {
      await deleteDoc(alertRef);
      return {
        success: true,
        subscribed: false,
        message: `Price Drop Alert removed for ${product.name}.`,
      };
    }
    const nowIso = new Date().toISOString();
    await setDoc(alertRef, {
      id: alertId,
      userId: cleanUid,
      productId: product.id,
      productDocId: product.docId || String(product.id),
      sellerId: product.sellerId || '',
      productName: product.name,
      subscribedPrice: product.price,
      active: true,
      created_at: nowIso,
      updatedAt: nowIso,
    });
    return {
      success: true,
      subscribed: true,
      message: `Price Drop Alert active! We'll notify you if ${product.name} drops below ₹${product.price.toLocaleString('en-IN')}.`,
    };
  } catch (err) {
    return { success: false, subscribed: false, message: getFirestoreErrorMessage(err) };
  }
}

async function notifyPriceDropSubscribersFirestore(
  productId: number,
  productName: string,
  oldPrice: number,
  newPrice: number
): Promise<void> {
  if (newPrice >= oldPrice) return;
  const q = query(collection(db, 'price_alerts'), where('productId', '==', productId));
  const snap = await getDocs(q);
  const nowIso = new Date().toISOString();
  const savings = Math.round(oldPrice - newPrice);

  await Promise.all(
    snap.docs.map(async (d) => {
      const alert = mapPriceDropAlertDoc(d.id, d.data() as Record<string, unknown>);
      if (!alert.active || !alert.userId) return;
      if (alert.subscribedPrice <= newPrice) return;
      if (alert.lastNotifiedPrice === newPrice) return;

      await createNotificationFirestore({
        userId: alert.userId,
        type: 'promo',
        title: `Price Drop Alert: Save ₹${savings.toLocaleString('en-IN')}!`,
        body: `${productName} dropped from ₹${oldPrice.toLocaleString('en-IN')} to ₹${newPrice.toLocaleString('en-IN')}. Grab it now on Smart Basket!`,
      }).catch(() => {});

      await setDoc(
        doc(db, 'price_alerts', d.id),
        {
          lastNotifiedPrice: newPrice,
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});
    })
  );
}

// ==================== MULTI-WAREHOUSE HUBS (settings/warehouses) ====================

const WAREHOUSES_CACHE_KEY = 'sb_warehouses_cache_v1';

function getCachedWarehousesLocal(): WarehouseHub[] {
  try {
    const raw = localStorage.getItem(WAREHOUSES_CACHE_KEY);
    if (!raw) return DEFAULT_WAREHOUSES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // ignore
  }
  return DEFAULT_WAREHOUSES;
}

function saveCachedWarehousesLocal(hubs: WarehouseHub[]) {
  try {
    localStorage.setItem(WAREHOUSES_CACHE_KEY, JSON.stringify(hubs));
  } catch {
    // ignore
  }
}

function normalizeWarehouseHubList(raw: unknown): WarehouseHub[] {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_WAREHOUSES;
  const cleaned: WarehouseHub[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const name = String(obj.name || '').trim();
    if (!name) return;
    const pincode = String(obj.pincode || '110039').replace(/\D/g, '').slice(0, 6) || '110039';
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : `wh_${pincode}_${idx}`;
    cleaned.push({
      id,
      name,
      pincode,
      city: String(obj.city || 'New Delhi').trim() || 'New Delhi',
      address: String(obj.address || `${name}, ${pincode}`).trim(),
      isDefault: Boolean(obj.isDefault),
      active: obj.active !== false,
      created_at: String(obj.created_at || new Date().toISOString()),
    });
  });
  if (cleaned.length === 0) return DEFAULT_WAREHOUSES;
  if (!cleaned.some((w) => w.isDefault)) {
    cleaned[0].isDefault = true;
  }
  return cleaned;
}

export function subscribeWarehousesFirestore(
  onData: (warehouses: WarehouseHub[]) => void
): () => void {
  onData(getCachedWarehousesLocal());
  const ref = doc(db, 'settings', 'warehouses');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Record<string, unknown>;
        const list = normalizeWarehouseHubList(data.hubs);
        saveCachedWarehousesLocal(list);
        onData(list);
      } else {
        saveCachedWarehousesLocal(DEFAULT_WAREHOUSES);
        onData(DEFAULT_WAREHOUSES);
      }
    },
    () => {
      onData(getCachedWarehousesLocal());
    }
  );
}

export async function saveWarehousesFirestore(
  warehouses: WarehouseHub[]
): Promise<{ success: boolean; message: string; warehouses: WarehouseHub[] }> {
  const normalized = normalizeWarehouseHubList(warehouses);
  saveCachedWarehousesLocal(normalized);
  try {
    await setDoc(
      doc(db, 'settings', 'warehouses'),
      {
        hubs: normalized,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return {
      success: true,
      message: 'Warehouse hubs updated in Firestore!',
      warehouses: normalized,
    };
  } catch (err) {
    return {
      success: false,
      message: getFirestoreErrorMessage(err),
      warehouses: normalized,
    };
  }
}






