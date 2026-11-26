export interface Category {
  id: number;
  docId?: string;
  name: string;
  image: string;
}

export interface ProductVariantGroup {
  label: string;
  options: string[];
}

export interface Product {
  id: number;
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
  created_at: string;
  sellerId?: string;
  sellerEmail?: string;
  sellerName?: string;
  warehouseStock?: Record<string, number>;
  primaryWarehouseId?: string;
}

export interface WarehouseHub {
  id: string;
  name: string;
  pincode: string;
  city: string;
  address: string;
  isDefault: boolean;
  active: boolean;
  created_at: string;
}

export const DEFAULT_WAREHOUSE_HUB_ID = 'wh_bawana_110039';

export const DEFAULT_WAREHOUSES: WarehouseHub[] = [
  {
    id: DEFAULT_WAREHOUSE_HUB_ID,
    name: 'Bawana Main Hub - 110039',
    pincode: '110039',
    city: 'New Delhi',
    address: 'JJ Colony, Bawana, New Delhi - 110039',
    isDefault: true,
    active: true,
    created_at: '2025-01-01T00:00:00.000Z',
  },
];

export function normalizeWarehouseStockMap(
  raw: unknown,
  fallbackTotalStock?: number,
  primaryWarehouseId?: string
): Record<string, number> {
  const result: Record<string, number> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    Object.entries(raw as Record<string, unknown>).forEach(([hubId, val]) => {
      const cleanId = hubId.trim();
      if (!cleanId) return;
      const n = Math.max(0, Math.floor(Number(val) || 0));
      result[cleanId] = n;
    });
  }
  if (Object.keys(result).length === 0 && typeof fallbackTotalStock === 'number') {
    const hubKey = (primaryWarehouseId || DEFAULT_WAREHOUSE_HUB_ID).trim() || DEFAULT_WAREHOUSE_HUB_ID;
    result[hubKey] = Math.max(0, Math.floor(fallbackTotalStock));
  }
  return result;
}

export function normalizeProductVariants(raw: unknown): ProductVariantGroup[] {
  if (!Array.isArray(raw)) return [];
  const result: ProductVariantGroup[] = [];
  raw.forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const label = String(obj.label || '').trim();
    const rawOptions = Array.isArray(obj.options)
      ? obj.options.map((o) => String(o || '').trim()).filter(Boolean)
      : [];
    const uniqueOptions = Array.from(new Set(rawOptions));
    if (label && uniqueOptions.length > 0) {
      result.push({ label, options: uniqueOptions });
    }
  });
  return result;
}

export function parseVariantSpecString(spec: string): ProductVariantGroup[] {
  const lines = (spec || '')
    .split(/\n|;/)
    .map((line) => line.trim())
    .filter(Boolean);
  const groups: ProductVariantGroup[] = [];
  lines.forEach((line) => {
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) return;
    const label = line.slice(0, colonIdx).trim();
    const options = Array.from(
      new Set(
        line
          .slice(colonIdx + 1)
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean)
      )
    );
    if (label && options.length > 0) {
      groups.push({ label, options });
    }
  });
  return groups;
}

export function formatVariantSpecString(variants?: ProductVariantGroup[]): string {
  if (!Array.isArray(variants) || variants.length === 0) return '';
  return variants.map((v) => `${v.label}: ${v.options.join(', ')}`).join('\n');
}

export type CatalogSortOption = 'relevance' | 'price_asc' | 'price_desc' | 'top_rated';

export type PriceRangeBucket = 'under_500' | '500_2000' | 'above_2000';

export interface CatalogFilterState {
  priceRanges: PriceRangeBucket[];
  categoryIds: number[];
  inStockOnly: boolean;
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
}

export const EMPTY_CATALOG_FILTERS: CatalogFilterState = {
  priceRanges: [],
  categoryIds: [],
  inStockOnly: false,
  minPrice: undefined,
  maxPrice: undefined,
  minRating: 0,
};

export interface PincodeDeliveryEstimate {
  isValid: boolean;
  isExpress: boolean;
  headline: string;
  subtext: string;
  pincode: string;
}

export function getPincodeDeliveryEstimate(rawPincode: string): PincodeDeliveryEstimate {
  const clean = (rawPincode || '').replace(/\D/g, '').slice(0, 6);
  if (!/^[1-9]\d{5}$/.test(clean)) {
    return {
      isValid: false,
      isExpress: false,
      headline: 'Enter a valid 6-digit pincode',
      subtext: 'Check delivery date & COD availability',
      pincode: clean,
    };
  }

  const formatShortDate = (daysAhead: number) =>
    new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000).toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });

  // Express next-day delivery for local Delhi / NCR pincodes (e.g. 110039)
  const isDelhiLocal = clean.startsWith('110') || clean.startsWith('122') || clean.startsWith('201');
  if (isDelhiLocal) {
    return {
      isValid: true,
      isExpress: true,
      headline: 'Delivery by Tomorrow, 6 PM',
      subtext: `${formatShortDate(1)} · Express Local Dispatch`,
      pincode: clean,
    };
  }

  return {
    isValid: true,
    isExpress: false,
    headline: 'Delivery in 2–4 Days',
    subtext: `Expected ${formatShortDate(2)} – ${formatShortDate(4)}`,
    pincode: clean,
  };
}

export function getProductGalleryImages(product: Product, fallbackPool: string[] = []): string[] {
  const unique: string[] = [];
  const pushUnique = (url?: string) => {
    const clean = (url || '').trim();
    if (!clean) return;
    if (!unique.includes(clean) && unique.length < 4) {
      unique.push(clean);
    }
  };

  pushUnique(product.image);
  if (Array.isArray(product.images)) {
    product.images.forEach(pushUnique);
  }
  if (unique.length < 3) {
    fallbackPool.forEach(pushUnique);
  }
  return unique.length > 0 ? unique : [product.image];
}

export interface User {
  id: number;
  uid?: string;
  docId?: string;
  name: string;
  phone: string;
  phoneNumber?: string;
  email: string;
  address: string;
  status: 'active' | 'blocked';
  created_at: string;
  role?: 'customer' | 'seller' | 'admin' | 'rider' | 'delivery';
  isSeller?: boolean;
  sellerStoreName?: string;
  twoFactorEnabled?: boolean;
  preferredLanguage?: 'en' | 'hi';
  preferredTheme?: 'light' | 'dark';
  smartCoinsBalance?: number;
  referralCode?: string;
  referredBy?: string;
  referredByUid?: string;
  referredByName?: string;
  referralRewardCredited?: boolean;
  referralRewardOrderId?: number;
  referralRewardedAt?: string;
  referralCount?: number;
  referralCoinsEarned?: number;
  recentlyViewedIds?: number[];
}

export type RiderKycStatus = 'pending_kyc' | 'approved' | 'rejected';

export const DEFAULT_RIDER_PER_ORDER_PAYOUT = 40;

export interface RiderCashSettlement {
  id: string;
  amount: number;
  settledAt: string;
  note?: string;
}

export interface DeliveryBoy {
  id: string;
  uid?: string;
  docId?: string;
  riderId: string;
  name: string;
  phone: string;
  email: string;
  password: string;
  vehicleType?: string;
  vehicleNumber?: string;
  areaPincode?: string;
  vehicleArea: string;
  aadhaarNumber?: string;
  aadhaarPhoto?: string;
  drivingLicensePhoto?: string;
  selfiePhoto?: string;
  kycStatus: RiderKycStatus;
  kycSubmittedAt?: string;
  kycReviewedAt?: string;
  kycRejectionReason?: string;
  codCashInHand: number;
  totalCodSettled?: number;
  lastCashSettledAt?: string;
  cashSettlementHistory?: RiderCashSettlement[];
  perOrderPayout?: number;
  isOnline?: boolean;
  dutyUpdatedAt?: string;
  status: 'active' | 'inactive';
  created_at: string;
}

export type AddressLabel = 'Home' | 'Work' | 'Other';

export interface SavedAddress {
  id: string;
  label: AddressLabel;
  name: string;
  phone: string;
  houseStreet: string;
  area?: string;
  city: string;
  state?: string;
  pincode: string;
  isDefault?: boolean;
  updatedAt?: string;
}

export interface DeliverySettings {
  freeDeliveryThreshold: number;
  deliveryCharge: number;
  platformFee: number;
  updatedAt?: string;
}

export const DEFAULT_DELIVERY_SETTINGS: DeliverySettings = {
  freeDeliveryThreshold: 499,
  deliveryCharge: 40,
  platformFee: 10,
};

export interface PromoBannerItem {
  id: string;
  title: string;
  subtitle?: string;
  imageUrl: string;
  badge?: string;
  active: boolean;
  createdAt: string;
}

export interface StoreBannerSettings {
  title: string;
  subtitle?: string;
  imageUrl: string;
  active?: boolean;
  banners?: PromoBannerItem[];
  updatedAt?: string;
}

export function normalizePromoBanners(
  rawBanners: unknown,
  legacy?: { title?: string; subtitle?: string; imageUrl?: string; active?: boolean; updatedAt?: string }
): PromoBannerItem[] {
  const list: PromoBannerItem[] = [];
  if (Array.isArray(rawBanners)) {
    rawBanners.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const obj = item as Record<string, unknown>;
      const title = typeof obj.title === 'string' ? obj.title.trim() : '';
      const subtitle = typeof obj.subtitle === 'string' ? obj.subtitle.trim() : '';
      const imageUrl = typeof obj.imageUrl === 'string' ? obj.imageUrl.trim() : '';
      const badge = typeof obj.badge === 'string' ? obj.badge.trim() : '';
      if (!title && !imageUrl) return;
      list.push({
        id:
          typeof obj.id === 'string' && obj.id.trim()
            ? obj.id.trim()
            : `banner_${idx + 1}`,
        title,
        subtitle: subtitle || undefined,
        imageUrl,
        badge: badge || undefined,
        active: obj.active !== false,
        createdAt:
          typeof obj.createdAt === 'string' && obj.createdAt
            ? obj.createdAt
            : new Date().toISOString(),
      });
    });
  }

  if (list.length === 0 && legacy) {
    const title = (legacy.title || '').trim();
    const subtitle = (legacy.subtitle || '').trim();
    const imageUrl = (legacy.imageUrl || '').trim();
    if (title || imageUrl) {
      list.push({
        id: 'banner_primary',
        title,
        subtitle: subtitle || undefined,
        imageUrl,
        active: legacy.active !== false,
        createdAt: legacy.updatedAt || new Date().toISOString(),
      });
    }
  }

  return list;
}

export function getActiveHomeBanners(settings: StoreBannerSettings | null): PromoBannerItem[] {
  if (!settings) return [];
  const list = normalizePromoBanners(settings.banners, {
    title: settings.title,
    subtitle: settings.subtitle,
    imageUrl: settings.imageUrl,
    active: settings.active,
    updatedAt: settings.updatedAt,
  });
  return list.filter((b) => b.active && (b.title.trim() || b.imageUrl.trim()));
}

export interface StoreSettings {
  storeName: string;
  supportEmail: string;
  supportPhone: string;
  gstin: string;
  businessAddress: string;
  defaultSellerCommissionPercent?: number;
  updatedAt?: string;
}

export const DEFAULT_SELLER_COMMISSION_PERCENT = 0;

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'Smart Basket',
  supportEmail: 'sabreensheikh545@gmail.com',
  supportPhone: '+91 9876543210',
  gstin: '',
  businessAddress: 'JJ Colony, Bawana, New Delhi - 110039, India',
  defaultSellerCommissionPercent: DEFAULT_SELLER_COMMISSION_PERCENT,
};

export interface SecuritySettings {
  blockedPincodes: string[];
  requireAdmin2FA: boolean;
  requireSellerPayout2FA: boolean;
  updatedAt?: string;
}

export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  blockedPincodes: [],
  requireAdmin2FA: false,
  requireSellerPayout2FA: true,
};

export type AdminAuditCategory =
  | 'seller'
  | 'payout'
  | 'order'
  | 'settings'
  | 'promo'
  | 'security';

export type AdminAuditAction =
  | 'seller_approved'
  | 'seller_rejected'
  | 'seller_suspended'
  | 'seller_reactivated'
  | 'payout_approved'
  | 'payout_rejected'
  | 'order_cancelled'
  | 'order_refunded'
  | 'store_settings_updated'
  | 'promo_code_created'
  | 'promo_code_updated'
  | 'promo_code_deleted'
  | 'admin_role_updated'
  | 'security_updated'
  | 'banner_updated'
  | 'broadcast_sent';

export interface AdminAuditLog {
  id: string;
  docId?: string;
  action: AdminAuditAction;
  category: AdminAuditCategory;
  adminEmail: string;
  adminUid?: string;
  summary: string;
  targetId?: string;
  timestamp: string;
}

export const LOW_STOCK_THRESHOLD = 5;

export type AppNotificationType =
  | 'order_placed'
  | 'out_for_delivery'
  | 'delivered'
  | 'order_update'
  | 'low_stock'
  | 'seller_status'
  | 'promo'
  | 'security'
  | 'chat';

export interface AppNotification {
  id: string;
  docId?: string;
  userId: string; // uid or 'broadcast'
  title: string;
  body: string;
  type: AppNotificationType;
  orderId?: number;
  read: boolean;
  created_at: string;
}

export interface SupportChatMessage {
  id: string;
  senderRole: 'customer' | 'admin';
  senderName: string;
  text: string;
  created_at: string;
}

export interface SupportChatThread {
  id: string;
  docId?: string;
  userId: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  orderId?: number;
  lastMessage: string;
  lastSenderRole: 'customer' | 'admin';
  unreadByAdmin: number;
  unreadByCustomer: number;
  messages: SupportChatMessage[];
  updatedAt: string;
  created_at: string;
}

export type FraudReviewStatus = 'cleared' | 'under_review' | 'blocked';

export type AdminPermissionRole = 'full_admin' | 'orders_only' | 'inventory_only';

export type WalletTransactionType =
  | 'order_reward'
  | 'referral_bonus'
  | 'checkout_redemption'
  | 'refund_credit';

export interface WalletTransaction {
  id: string;
  docId?: string;
  userId: string;
  type: WalletTransactionType;
  coins: number; // positive = earned, negative = redeemed
  orderId?: number;
  description: string;
  created_at: string;
}

export interface PriceDropAlert {
  id: string;
  docId?: string;
  userId: string;
  productId: number;
  productDocId?: string;
  productName: string;
  subscribedPrice: number;
  lastNotifiedPrice?: number;
  active: boolean;
  created_at: string;
  updatedAt?: string;
}

export const REFERRAL_BONUS_COINS = 50;
export const SMART_BASKET_PLUS_REQUIRED_ORDERS = 3;

export function normalizeReferralCode(raw?: string | null): string {
  const cleaned = (raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('SB-')) {
    const body = cleaned.slice(3).replace(/-/g, '').slice(0, 10);
    return body ? `SB-${body}` : '';
  }
  if (cleaned.startsWith('SB') && cleaned.length > 2) {
    const body = cleaned.slice(2).replace(/-/g, '').slice(0, 10);
    return body ? `SB-${body}` : '';
  }
  const plain = cleaned.replace(/-/g, '').slice(0, 10);
  return plain ? `SB-${plain}` : '';
}

export function generateUserReferralCode(user?: Pick<User, 'uid' | 'id' | 'name'> | null): string {
  const seed = (user?.uid || String(user?.id || 'SB')).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const prefix = (user?.name || 'SB')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .slice(0, 3)
    .padEnd(2, 'S');
  const suffix = (seed.slice(-4) || '1001').padStart(4, '7');
  return `SB-${prefix}${suffix}`;
}

export function calculateOrderSmartCoinsReward(orderTotal: number): number {
  const clean = Math.max(0, Number(orderTotal) || 0);
  if (clean < 100) return 2;
  return Math.min(250, Math.max(5, Math.floor(clean * 0.02)));
}

export interface AdminRecord {
  uid: string;
  docId?: string;
  email: string;
  name?: string;
  role: 'admin';
  permissionRole?: AdminPermissionRole;
  active: boolean;
  addedBy?: string;
  created_at: string;
  updatedAt?: string;
}

export type PaymentStatus = 'PAID' | 'PENDING' | 'COD' | 'FAILED' | 'REFUNDED';

export type PaymentRefundStatus = 'none' | 'requested' | 'processing' | 'refunded' | 'rejected';

export type PaymentLedgerStatus = 'PAID' | 'VERIFIED' | 'FAILED' | 'CANCELLED' | 'COD' | 'REFUNDED';

export interface PaymentLedgerRecord {
  id: string;
  docId?: string;
  userId: string;
  userEmail?: string;
  orderId?: number;
  orderDocId?: string;
  razorpay_payment_id?: string;
  razorpay_order_id?: string;
  razorpay_signature?: string;
  amount: number;
  currency: string;
  method: string;
  status: PaymentLedgerStatus;
  verificationMode?: 'server_hmac' | 'direct_live_spark' | 'cod';
  idempotencyKey?: string;
  failureReason?: string;
  refundStatus?: PaymentRefundStatus;
  refundRequestedAt?: string;
  refundReason?: string;
  refundedAt?: string;
  razorpay_refund_id?: string;
  timestamp: string;
  updatedAt?: string;
}

export interface PaymentAuditLog {
  id: string;
  docId?: string;
  orderId?: number;
  orderDocId?: string;
  userId: string;
  userEmail?: string;
  amount: number;
  currency: string;
  provider: 'razorpay' | 'cod';
  razorpayPaymentId?: string;
  razorpayOrderId?: string;
  razorpaySignature?: string;
  verificationStatus: 'VERIFIED' | 'FAILED' | 'UNVERIFIED' | 'COD_PENDING';
  verificationMessage?: string;
  verifiedAt?: string;
  created_at: string;
}

export interface PromoCode {
  id: string;
  docId?: string;
  code: string;
  discountType: 'flat' | 'percent';
  discountValue: number;
  maxDiscount?: number;
  minOrderValue: number;
  description?: string;
  active: boolean;
  usedCount?: number;
  created_at: string;
}

export interface ProductReview {
  id: string;
  docId?: string;
  productId: number;
  productDocId?: string;
  orderId: number;
  orderDocId?: string;
  userId: string;
  userName: string;
  rating: number;
  title: string;
  comment: string;
  photoUrl?: string;
  verifiedPurchase: boolean;
  created_at: string;
}

export interface ProductQuestion {
  id: string;
  docId?: string;
  productId: number;
  productDocId?: string;
  productName?: string;
  userId: string;
  userName: string;
  question: string;
  answer?: string;
  answeredBy?: string;
  answeredRole?: 'Seller' | 'Admin';
  answeredAt?: string;
  created_at: string;
}

export const SUPPORT_TICKET_CATEGORIES = [
  'Delivery Delay',
  'Damaged / Wrong Item',
  'Refund / Payment Issue',
  'Return / Replacement Help',
  'Order Cancellation',
  'Other Inquiry',
] as const;

export type SupportTicketCategory = (typeof SUPPORT_TICKET_CATEGORIES)[number];
export type SupportTicketStatus = 'Open' | 'In Progress' | 'Resolved';

export interface SupportTicket {
  id: string;
  docId?: string;
  ticketNumber: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  orderId?: number;
  orderDocId?: string;
  category: SupportTicketCategory;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  adminReply?: string;
  resolvedAt?: string;
  created_at: string;
  updatedAt?: string;
}

export function calculatePromoDiscount(subtotal: number, promo?: PromoCode | null): number {
  if (!promo || !promo.active) return 0;
  const cleanSubtotal = Math.max(0, Number(subtotal) || 0);
  if (cleanSubtotal <= 0 || cleanSubtotal < Number(promo.minOrderValue || 0)) return 0;
  if (promo.discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, Number(promo.discountValue) || 0));
    const raw = Math.round((cleanSubtotal * pct) / 100);
    const cap = promo.maxDiscount && promo.maxDiscount > 0 ? Math.min(raw, promo.maxDiscount) : raw;
    return Math.min(cleanSubtotal, Math.max(0, cap));
  }
  const flat = Math.max(0, Number(promo.discountValue) || 0);
  return Math.min(cleanSubtotal, Math.round(flat));
}

export function formatSavedAddressLine(addr: Pick<SavedAddress, 'houseStreet' | 'area' | 'city' | 'state' | 'pincode'>): string {
  const parts = [addr.houseStreet, addr.area, addr.city, addr.state].filter(Boolean);
  return `${parts.join(', ')}${addr.pincode ? ` - ${addr.pincode}` : ''}`;
}

export const SELLER_PLATFORM_COMMISSION_RATE = DEFAULT_SELLER_COMMISSION_PERCENT / 100;

export function sanitizeCommissionPercent(raw: unknown, fallback = DEFAULT_SELLER_COMMISSION_PERCENT): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(50, Math.max(0, Math.round(num * 100) / 100));
}

export function resolveSellerCommissionPercent(
  seller?: Pick<SellerProfile, 'commissionPercent'> | null,
  globalCommissionPercent: number = DEFAULT_SELLER_COMMISSION_PERCENT
): { percent: number; isCustom: boolean } {
  if (
    seller &&
    typeof seller.commissionPercent === 'number' &&
    Number.isFinite(seller.commissionPercent) &&
    seller.commissionPercent >= 0 &&
    seller.commissionPercent <= 50
  ) {
    return {
      percent: Math.round(seller.commissionPercent * 100) / 100,
      isCustom: true,
    };
  }
  return {
    percent: sanitizeCommissionPercent(globalCommissionPercent, DEFAULT_SELLER_COMMISSION_PERCENT),
    isCustom: false,
  };
}

export interface SellerPayoutRecord {
  id: string;
  amount: number;
  payoutAccount: string;
  status: 'requested' | 'paid' | 'rejected';
  requestedAt: string;
  paidAt?: string;
  rejectedAt?: string;
  rejectionReason?: string;
  utrNumber?: string;
  note?: string;
}

export interface PayoutRequest {
  id: string;
  docId?: string;
  sellerId: string;
  sellerEmail: string;
  storeName: string;
  ownerName: string;
  phone?: string;
  payoutAccount: string;
  amount: number;
  status: 'pending' | 'paid' | 'rejected';
  utrNumber?: string;
  paidBy?: string;
  rejectionReason?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  requestedAt: string;
  paidAt?: string;
}

export type SellerStatus = 'approved' | 'pending' | 'rejected' | 'suspended';

export interface SellerProfile {
  id: string;
  uid?: string;
  docId?: string;
  email: string;
  storeName: string;
  ownerName: string;
  phone: string;
  gstOrPan?: string;
  idProofPhoto?: string;
  idProofLabel?: string;
  rejectionReason?: string;
  pickupAddress: string;
  pickupPincode?: string;
  payoutAccount?: string;
  commissionPercent?: number | null;
  totalPaidOut?: number;
  pendingPayoutAmount?: number;
  payoutStatus?: 'none' | 'requested' | 'paid';
  payoutRequestedAt?: string;
  lastPayoutPaidAt?: string;
  payoutHistory?: SellerPayoutRecord[];
  status: SellerStatus | 'blocked' | 'active';
  created_at: string;
}

export function calculateSellerEarnings(
  deliveredSales: number,
  seller?: Pick<SellerProfile, 'totalPaidOut' | 'pendingPayoutAmount' | 'commissionPercent'> | null,
  globalCommissionPercent: number = DEFAULT_SELLER_COMMISSION_PERCENT
) {
  const { percent: commissionPercent, isCustom: hasCustomCommission } =
    resolveSellerCommissionPercent(seller, globalCommissionPercent);
  const grossDelivered = Math.max(0, Math.round(Number(deliveredSales || 0) * 100) / 100);
  const platformFee = Math.round(grossDelivered * (commissionPercent / 100) * 100) / 100;
  const netEarnings = Math.max(0, Math.round((grossDelivered - platformFee) * 100) / 100);
  const totalPaidOut = Math.max(0, Math.round(Number(seller?.totalPaidOut || 0) * 100) / 100);
  const pendingPayout = Math.max(0, Math.round(Number(seller?.pendingPayoutAmount || 0) * 100) / 100);
  const withdrawableBalance = Math.max(
    0,
    Math.round((netEarnings - totalPaidOut - pendingPayout) * 100) / 100
  );
  return {
    grossDelivered,
    commissionPercent,
    hasCustomCommission,
    platformFee,
    netEarnings,
    totalPaidOut,
    pendingPayout,
    withdrawableBalance,
  };
}

export interface OrderItem {
  id: number;
  order_id: number;
  product_id: number;
  product_doc_id?: string;
  product_name: string;
  product_image: string;
  selectedVariant?: string;
  quantity: number;
  price: number;
  sellerId?: string;
  sellerEmail?: string;
  sellerName?: string;
}

export type OrderStatus =
  | 'Pending'
  | 'Placed'
  | 'Confirmed'
  | 'Processing'
  | 'Packed'
  | 'Shipped'
  | 'Dispatched'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Return Requested'
  | 'Return Approved'
  | 'Refunded'
  | 'Cancelled';

export const COURIER_PARTNERS = [
  'Shiprocket',
  'Porter',
  'Delhivery',
  'Borzo',
  'BlueDart',
  'India Post',
  'Local Rider',
] as const;

export const RETURN_REASONS = [
  'Wrong/damaged item',
  'Ordered by mistake',
  'Delivery taking too long',
  'Change delivery address',
  'Quality issue / Defective',
  'Missing parts / accessories',
] as const;

export const CANCEL_REASONS = [
  'Ordered by mistake',
  'Delivery taking too long',
  'Change delivery address',
  'Wrong/damaged item',
  'Found better price',
  'Other reason',
] as const;

export const FAILED_DELIVERY_REASONS = [
  'Customer Unreachable',
  'Door Locked',
  'Customer Refused',
  'Reschedule Requested',
] as const;

export type FailedDeliveryReason = (typeof FAILED_DELIVERY_REASONS)[number];

export interface DeliveryAttemptLog {
  attemptNumber: number;
  reason: FailedDeliveryReason;
  note?: string;
  attemptedAt: string;
  riderId?: string;
  riderName?: string;
  lat?: number;
  lng?: number;
}

export interface ReturnRequest {
  id: string;
  docId?: string;
  orderId: number;
  orderDocId?: string;
  userId?: string;
  customerName: string;
  customerPhone: string;
  resolution: 'Return' | 'Replace';
  reason: string;
  proofPhoto?: string;
  status: 'Pending' | 'Approved' | 'Refunded' | 'Rejected';
  sellerIds?: string[];
  sellerEmails?: string[];
  items: OrderItem[];
  totalAmount: number;
  created_at: string;
  updatedAt?: string;
}

export const ORDER_STATUS_OPTIONS: { value: OrderStatus; label: string }[] = [
  { value: 'Pending', label: 'Pending' },
  { value: 'Confirmed', label: 'Confirmed' },
  { value: 'Processing', label: 'Processing' },
  { value: 'Packed', label: 'Packed' },
  { value: 'Shipped', label: 'Shipped' },
  { value: 'Out for Delivery', label: 'Out for Delivery' },
  { value: 'Delivered', label: 'Delivered' },
  { value: 'Return Requested', label: 'Return Requested' },
  { value: 'Return Approved', label: 'Return Approved' },
  { value: 'Refunded', label: 'Refunded' },
  { value: 'Cancelled', label: 'Cancelled' },
];

export interface Order {
  id: number;
  docId?: string;
  user_id: number;
  raw_user_id?: string | number;
  userId?: string;
  name: string;
  phone: string;
  email?: string;
  customerEmail?: string;
  address: string;
  total_amount: number;
  total?: number;
  subtotal?: number;
  deliveryFee?: number;
  platformFee?: number;
  couponCode?: string;
  couponDiscount?: number;
  smartCoinsUsed?: number;
  smartCoinsDiscount?: number;
  smartCoinsEarned?: number;
  coinsAwarded?: boolean;
  stockDeducted?: boolean;
  stockRestored?: boolean;
  paymentMethod?: string;
  paymentStatus?: PaymentStatus;
  paymentVerified?: boolean;
  razorpayPaymentId?: string;
  razorpayOrderId?: string;
  razorpaySignature?: string;
  razorpay_payment_id?: string;
  razorpay_order_id?: string;
  idempotencyKey?: string;
  paymentVerifiedAt?: string;
  refundStatus?: PaymentRefundStatus;
  refundRequestedAt?: string;
  refundReason?: string;
  status: OrderStatus;
  courierName?: string;
  trackingId?: string;
  trackingUrl?: string;
  trackingNote?: string;
  returnReason?: string;
  returnResolution?: 'Return' | 'Replace';
  returnRequestedAt?: string;
  returnProofPhoto?: string;
  returnRequestId?: string;
  returnApprovedAt?: string;
  refundedAt?: string;
  cancelReason?: string;
  cancelledAt?: string;
  confirmedAt?: string;
  processingAt?: string;
  packedAt?: string;
  shippedAt?: string;
  created_at: string;
  createdAt?: string;
  items: OrderItem[];
  sellerIds?: string[];
  sellerEmails?: string[];
  pincode?: string;
  dispatchMode?: 'rider' | 'courier';
  deliveryBoyId?: string;
  deliveryBoyName?: string;
  deliveryBoyPhone?: string;
  deliveryBoyEmail?: string;
  deliveryBoyVehicle?: string;
  deliveryAssignedAt?: string;
  deliveryOutForDeliveryAt?: string;
  deliveredAt?: string;
  deliveryOtp?: string;
  deliveryOtpVerified?: boolean;
  codCashCollected?: boolean;
  riderPayoutAmount?: number;
  failedOtpAttempts?: number;
  fraudReviewStatus?: FraudReviewStatus;
  fraudReviewNote?: string;
  fraudReviewedAt?: string;
  riderLiveLat?: number;
  riderLiveLng?: number;
  riderLocationUpdatedAt?: string;
  fulfilledWarehouseId?: string;
  fulfilledWarehouseName?: string;
  pickupScannedAt?: string;
  pickupScannedCode?: string;
  doorstepScannedAt?: string;
  codCollectionMode?: 'Cash' | 'UPI';
  deliveryAttempts?: DeliveryAttemptLog[];
  lastFailedAttemptReason?: string;
  lastFailedAttemptAt?: string;
  otpAlertSentAt?: string;
}

export function getOrderParcelCode(order: Pick<Order, 'id'>): string {
  return `SB-ORDER-${order.id}`;
}

export function matchesOrderParcelCode(
  rawInput: string,
  order: Pick<Order, 'id' | 'docId'>
): boolean {
  const cleaned = (rawInput || '').trim().toUpperCase();
  if (!cleaned) return false;
  const expected = getOrderParcelCode(order).toUpperCase();
  if (cleaned === expected) return true;
  if (cleaned === String(order.id) || cleaned === `#${order.id}`) return true;
  if (order.docId && cleaned === order.docId.trim().toUpperCase()) return true;
  // Also tolerate scanned strings containing the exact parcel code token
  if (cleaned.includes(expected)) return true;
  return false;
}

export interface CartEntry {
  product: Product;
  quantity: number;
  selectedVariant?: string;
}

export function getCartEntryKey(productId: number, selectedVariant?: string): string {
  const cleanVariant = (selectedVariant || '').trim();
  return cleanVariant ? `${productId}__${cleanVariant}` : String(productId);
}

export function normalizeSellerStatus(status?: string): SellerStatus {
  const s = (status || '').toLowerCase();
  if (s === 'approved' || s === 'active') return 'approved';
  if (s === 'rejected') return 'rejected';
  if (s === 'blocked' || s === 'suspended') return 'suspended';
  return 'pending';
}

export function normalizeOrderStatus(status?: string): OrderStatus {
  if (status === 'Placed') return 'Confirmed';
  if (status === 'Dispatched') return 'Shipped';
  const allowed: OrderStatus[] = [
    'Pending',
    'Confirmed',
    'Processing',
    'Packed',
    'Shipped',
    'Out for Delivery',
    'Delivered',
    'Return Requested',
    'Return Approved',
    'Refunded',
    'Cancelled',
  ];
  return allowed.includes(status as OrderStatus) ? (status as OrderStatus) : 'Confirmed';
}

export function getOrderStepIndex(status: OrderStatus): number {
  switch (status) {
    case 'Delivered':
    case 'Return Requested':
    case 'Return Approved':
    case 'Refunded':
      return 7;
    case 'Out for Delivery':
      return 6;
    case 'Shipped':
    case 'Dispatched':
      return 5;
    case 'Packed':
      return 4;
    case 'Processing':
      return 3;
    case 'Confirmed':
    case 'Placed':
      return 2;
    case 'Pending':
      return 1;
    case 'Cancelled':
      return 0;
    default:
      return 2;
  }
}

export function getOrderStatusLabel(status: OrderStatus): string {
  if (status === 'Placed') return 'Confirmed';
  if (status === 'Dispatched') return 'Shipped';
  return status;
}

export function getCourierTrackingUrl(
  courierName?: string,
  trackingId?: string,
  trackingUrl?: string
): string {
  const custom = (trackingUrl || '').trim();
  if (custom) {
    return /^https?:\/\//i.test(custom) ? custom : `https://${custom}`;
  }
  const awb = (trackingId || '').trim();
  const courier = (courierName || '').trim().toLowerCase();
  if (!awb) return '';
  const encodedAwb = encodeURIComponent(awb);
  if (courier.includes('delhivery')) {
    return `https://www.delhivery.com/track-v2/package/${encodedAwb}`;
  }
  if (courier.includes('shiprocket')) {
    return `https://www.shiprocket.in/shipment-tracking/?awb=${encodedAwb}`;
  }
  if (courier.includes('bluedart') || courier.includes('blue dart')) {
    return `https://www.bluedart.com/tracking?trackFor=0&trackNo=${encodedAwb}`;
  }
  if (courier.includes('india post') || courier.includes('indiapost')) {
    return `https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx`;
  }
  if (courier.includes('porter')) {
    return `https://porter.in/track?order_id=${encodedAwb}`;
  }
  if (courier.includes('borzo')) {
    return `https://borzodelivery.com/in/track/${encodedAwb}`;
  }
  return `https://www.google.com/search?q=${encodeURIComponent(`${courierName || 'courier'} tracking ${awb}`)}`;
}

export function formatINR(amount: number): string {
  const num = Number(amount || 0);
  const hasDecimals = Math.round(num * 100) % 100 !== 0;
  return (
    '₹' +
    num.toLocaleString('en-IN', {
      minimumFractionDigits: hasDecimals ? 2 : 0,
      maximumFractionDigits: hasDecimals ? 2 : 0,
    })
  );
}

export function getDiscountPercent(price: number, mrp?: number): number {
  const original = Number(mrp || 0);
  if (!original || original <= price) return 0;
  return Math.round(((original - price) / original) * 100);
}

export function getEffectiveMrp(price: number, mrp?: number): number {
  const original = Number(mrp || 0);
  return original > price ? original : price;
}

export function generateDeliveryOtp(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export function extractPincodeFromAddress(address?: string, explicitPincode?: string): string {
  const cleanExplicit = (explicitPincode || '').replace(/\D/g, '').slice(0, 6);
  if (cleanExplicit.length === 6) return cleanExplicit;
  const match = (address || '').match(/\b([1-9]\d{5})\b/);
  return match ? match[1] : '';
}

export function isOnlinePaidOrder(
  order: Pick<
    Order,
    'paymentMethod' | 'paymentStatus' | 'paymentVerified' | 'razorpayPaymentId' | 'razorpay_payment_id'
  >
): boolean {
  if (order.paymentStatus === 'FAILED' || order.paymentStatus === 'PENDING') return false;
  if (order.paymentStatus === 'PAID' || order.paymentVerified === true) return true;
  if ((order.razorpayPaymentId || order.razorpay_payment_id) && order.paymentVerified !== false) return true;
  const pm = (order.paymentMethod || '').trim().toLowerCase();
  if (!pm) return false;
  if (pm.includes('cash on delivery') || pm === 'cod' || pm.includes('(cod)')) return false;
  return (
    pm.includes('razorpay') ||
    pm.includes('online') ||
    pm.includes('prepaid') ||
    pm.includes('paid') ||
    pm.includes('upi') ||
    pm.includes('card') ||
    pm.includes('netbanking')
  );
}

export function getOrderDeliveryStage(order: Order): 'Assigned' | 'Out for Delivery' | 'Delivered' | null {
  if (!order.deliveryBoyId && !order.deliveryBoyName) return null;
  if (
    order.status === 'Delivered' ||
    order.status === 'Return Requested' ||
    order.status === 'Return Approved' ||
    order.status === 'Refunded'
  ) {
    return 'Delivered';
  }
  if (order.status === 'Out for Delivery') {
    return 'Out for Delivery';
  }
  if (order.status === 'Cancelled') {
    return null;
  }
  return 'Assigned';
}

export function isOrderCancellable(order: Pick<Order, 'status'>): boolean {
  return (
    order.status === 'Pending' ||
    order.status === 'Placed' ||
    order.status === 'Confirmed' ||
    order.status === 'Processing' ||
    order.status === 'Packed'
  );
}

export const RETURN_WINDOW_DAYS = 7;

export function getReturnWindowInfo(
  order: Pick<Order, 'status' | 'deliveredAt' | 'created_at'>
): { eligible: boolean; daysLeft: number; expiresAt: Date | null } {
  if (order.status !== 'Delivered') {
    return { eligible: false, daysLeft: 0, expiresAt: null };
  }
  const baseStr = order.deliveredAt || order.created_at;
  const baseDate = new Date(baseStr);
  if (Number.isNaN(baseDate.getTime())) {
    return { eligible: true, daysLeft: RETURN_WINDOW_DAYS, expiresAt: null };
  }
  const expiresAt = new Date(baseDate.getTime() + RETURN_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const diffMs = expiresAt.getTime() - Date.now();
  if (diffMs <= 0) {
    return { eligible: false, daysLeft: 0, expiresAt };
  }
  const daysLeft = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
  return { eligible: true, daysLeft, expiresAt };
}

export function buildWhatsAppOrderShareUrl(order: Order, recipientPhone?: string): string {
  const itemsSubtotal =
    typeof order.subtotal === 'number'
      ? order.subtotal
      : order.items.reduce((sum, it) => sum + Number(it.price) * Number(it.quantity), 0);
  const couponDiscount = Math.max(0, Number(order.couponDiscount || 0));
  const deliveryFee = Math.max(0, Number(order.deliveryFee || 0));
  const platformFee = Math.max(0, Number(order.platformFee || 0));
  const grandTotal = Number(order.total_amount ?? order.total ?? 0);

  const lines: string[] = [
    `*Smart Basket — Order & Invoice Summary*`,
    `Order ID: #${order.id}`,
    `Invoice No: INV-SB-${order.id}`,
    `Status: ${getOrderStatusLabel(order.status)}`,
    `Placed On: ${new Date(order.created_at).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })}`,
    ``,
    `*Items Ordered:*`,
    ...order.items.map(
      (it, idx) =>
        `${idx + 1}. ${it.product_name} × ${it.quantity} — ${formatINR(it.price * it.quantity)}`
    ),
    ``,
    `*Bill Summary:*`,
    `Items Subtotal: ${formatINR(itemsSubtotal)}`,
  ];

  if (couponDiscount > 0) {
    lines.push(
      `Promo (${order.couponCode || 'DISCOUNT'}): -${formatINR(couponDiscount)}`
    );
  }
  const smartCoinsDiscount = Math.max(0, Number(order.smartCoinsDiscount || 0));
  if (smartCoinsDiscount > 0) {
    lines.push(`Smart Coins Redeemed: -${formatINR(smartCoinsDiscount)}`);
  }
  lines.push(`Delivery Charge: ${deliveryFee > 0 ? formatINR(deliveryFee) : 'FREE'}`);
  if (platformFee > 0) {
    lines.push(`Platform Fee: ${formatINR(platformFee)}`);
  }
  lines.push(`*Total Payable: ${formatINR(grandTotal)}*`);
  lines.push(`Payment: ${order.paymentMethod || 'Cash on Delivery'}`);

  if (order.deliveryBoyName) {
    lines.push(
      `Delivery Partner: ${order.deliveryBoyName}${
        order.deliveryBoyPhone ? ` (${order.deliveryBoyPhone})` : ''
      }`
    );
  } else if (order.courierName || order.trackingId) {
    lines.push(
      `Courier: ${order.courierName || 'Partner'}${
        order.trackingId ? ` · AWB: ${order.trackingId}` : ''
      }`
    );
  }

  lines.push(``, `*Deliver To:*`, `${order.name} (${order.phone})`, `${order.address}`);

  const text = encodeURIComponent(lines.join('\n'));
  const cleanPhone = (recipientPhone || '').replace(/\D/g, '');
  if (cleanPhone.length === 10) {
    return `https://wa.me/91${cleanPhone}?text=${text}`;
  }
  if (cleanPhone.length > 10) {
    return `https://wa.me/${cleanPhone}?text=${text}`;
  }
  return `https://wa.me/?text=${text}`;
}


