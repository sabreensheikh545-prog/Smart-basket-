export type ReturnPolicyType =
  | 'NON_RETURNABLE'
  | 'RETURN_AND_REFUND'
  | 'REPLACEMENT_ONLY'
  | 'RETURN_AND_REPLACEMENT';

export interface GlobalReturnPolicyConfig {
  defaultPolicyType: ReturnPolicyType;
  defaultWindowDays: number;
  groceryWindowDays: number;
  autoCreateReversePickupOnApproval: boolean;
  allowCustomerDisputeOnSellerReject: boolean;
  requireVerificationBeforeRefund: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_GLOBAL_RETURN_POLICY: GlobalReturnPolicyConfig = {
  defaultPolicyType: 'RETURN_AND_REPLACEMENT',
  defaultWindowDays: 7,
  groceryWindowDays: 2,
  autoCreateReversePickupOnApproval: true,
  allowCustomerDisputeOnSellerReject: true,
  requireVerificationBeforeRefund: true,
};

export interface Category {
  id: number;
  docId?: string;
  name: string;
  image: string;
  parentCategoryId?: number | null;
  isActive?: boolean;
  returnPolicyType?: ReturnPolicyType;
  returnWindowDays?: number;
}

export type ProductApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface ProductModerationEntry {
  status: ProductApprovalStatus;
  reason?: string;
  actor: string;
  timestamp: string;
}

export interface ProductVariantGroup {
  label: string;
  options: string[];
}

export interface Product {
  id: number;
  docId?: string;
  cat_id: number;
  category?: string;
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
  brand?: string;
  sku?: string;
  subcategory?: string;
  orderCount?: number;
  serviceablePincodes?: string[];
  warranty?: string;
  returnPolicy?: string;
  returnPolicyType?: ReturnPolicyType;
  returnWindowDays?: number;
  isFeatured?: boolean;
  isVisible?: boolean;
  warehouseStock?: Record<string, number>;
  primaryWarehouseId?: string;
  approvalStatus?: ProductApprovalStatus;
  moderationReason?: string;
  moderatedAt?: string;
  moderatedBy?: string;
  moderationHistory?: ProductModerationEntry[];
}

export interface BrandItem {
  id: string;
  docId?: string;
  name: string;
  slug: string;
  active: boolean;
  created_at: string;
  updatedAt?: string;
}

export function getEffectiveProductApprovalStatus(
  product?: Pick<Product, 'approvalStatus'> | null
): ProductApprovalStatus {
  const raw = typeof product?.approvalStatus === 'string'
    ? product.approvalStatus.trim().toLowerCase()
    : '';
  if (!raw) return 'approved';
  if (raw === 'pending' || raw === 'rejected') {
    return raw;
  }
  return 'approved';
}

export function isProductStorefrontVisible(
  product?: Pick<Product, 'approvalStatus' | 'isVisible'> | null
): boolean {
  return getEffectiveProductApprovalStatus(product) === 'approved' && product?.isVisible !== false;
}

export function isCategoryActive(category?: Pick<Category, 'isActive'> | null): boolean {
  return category?.isActive !== false;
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
    name: 'Main Fulfillment Hub',
    pincode: '100001',
    city: 'Your City',
    address: 'Main Fulfillment Hub, City/Local Store Address',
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

export type CatalogSortOption =
  | 'relevance'
  | 'popularity'
  | 'price_asc'
  | 'price_desc'
  | 'top_rated'
  | 'newest'
  | 'best_discount';

export type PriceRangeBucket = 'under_500' | '500_2000' | 'above_2000';

export interface CatalogFilterState {
  priceRanges: PriceRangeBucket[];
  categoryIds: number[];
  discoveryCategories?: string[];
  subcategories?: string[];
  brands?: string[];
  inStockOnly: boolean;
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  minDiscount?: number;
  deliveryPincode?: string;
}

export const EMPTY_CATALOG_FILTERS: CatalogFilterState = {
  priceRanges: [],
  categoryIds: [],
  discoveryCategories: [],
  subcategories: [],
  brands: [],
  inStockOnly: false,
  minPrice: undefined,
  maxPrice: undefined,
  minRating: 0,
  minDiscount: 0,
  deliveryPincode: '',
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

export type UserAccountStatus = 'active' | 'blocked' | 'suspended';

export interface UserStatusHistoryEntry {
  status: UserAccountStatus;
  reason: string;
  actor: string;
  timestamp: string;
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
  status: UserAccountStatus;
  suspensionReason?: string;
  suspendedAt?: string;
  suspendedBy?: string;
  reactivatedAt?: string;
  reactivationReason?: string;
  statusHistory?: UserStatusHistoryEntry[];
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
  recentSearches?: string[];
  termsAcceptedAt?: string;
  deletionRequested?: boolean;
  deletionRequestedAt?: string;
  deletionReason?: string;
  deletionStatus?: 'none' | 'requested' | 'processed';
}

export function isUserAccountSuspended(user?: Pick<User, 'status'> | null): boolean {
  return user?.status === 'blocked' || user?.status === 'suspended';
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
  landmark?: string;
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

export interface DeliveryMethodOption {
  id: string;
  label: string;
  description?: string;
  charge: number;
  freeAbove?: number;
  estimatedWindow: string;
  active: boolean;
}

export interface CheckoutAdminSettings {
  codEnabled: boolean;
  upiEnabled: boolean;
  cardNetbankingEnabled: boolean;
  taxRatePercent: number;
  taxInclusive: boolean;
  minOrderValue: number;
  maxOrderValue: number;
  maxCodOrderValue: number;
  maxItemsPerOrder: number;
  perSellerDeliveryEnabled: boolean;
  deliveryMethods: DeliveryMethodOption[];
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_CHECKOUT_ADMIN_SETTINGS: CheckoutAdminSettings = {
  codEnabled: true,
  upiEnabled: true,
  cardNetbankingEnabled: true,
  taxRatePercent: 0,
  taxInclusive: true,
  minOrderValue: 0,
  maxOrderValue: 250000,
  maxCodOrderValue: 50000,
  maxItemsPerOrder: 50,
  perSellerDeliveryEnabled: false,
  deliveryMethods: [
    {
      id: 'standard',
      label: 'Standard Delivery',
      description: 'Configured storefront delivery dispatch',
      charge: 40,
      freeAbove: 499,
      estimatedWindow: 'Configured by hub',
      active: true,
    },
  ],
};

export interface SellerDeliveryBreakdownItem {
  sellerId: string;
  sellerName: string;
  sellerEmail?: string;
  itemCount: number;
  subtotal: number;
  deliveryCharge: number;
}

export interface OrderAddressSnapshot {
  label?: AddressLabel;
  name: string;
  phone: string;
  fullAddress: string;
  pincode: string;
}

export interface OrderSuborder {
  id: string;
  docId?: string;
  parentOrderDocId: string;
  parentOrderId: number;
  parentOrderNumber: string;
  userId: string;
  sellerId: string;
  sellerName: string;
  sellerEmail?: string;
  items: OrderItem[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  deliveryCharge: number;
  totalAmount: number;
  deliveryMethodId?: string;
  deliveryMethodLabel?: string;
  estimatedDeliveryWindow?: string;
  deliveryAddressSnapshot: {
    name: string;
    phone: string;
    address: string;
    pincode: string;
    label?: string;
  };
  paymentMethod: string;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  courierName?: string;
  trackingId?: string;
  trackingUrl?: string;
  trackingNote?: string;
  createdAt: string;
  updatedAt: string;
}

export type FailedCheckoutStage =
  | 'validation'
  | 'stock'
  | 'coupon'
  | 'payment'
  | 'gateway'
  | 'transaction';

export interface FailedCheckoutLog {
  id: string;
  docId?: string;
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
  createdAt: string;
}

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
  categoryCommissions?: Record<string, number>;
  updatedAt?: string;
}

export const DEFAULT_SELLER_COMMISSION_PERCENT = 0;

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'Smart Basket',
  supportEmail: 'sabreensheikh545@gmail.com',
  supportPhone: '+91 9876543210',
  gstin: '',
  businessAddress: 'Main Fulfillment Hub · Your City & Local Delivery Zones',
  defaultSellerCommissionPercent: DEFAULT_SELLER_COMMISSION_PERCENT,
  categoryCommissions: {},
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
  | 'product_approved'
  | 'product_rejected'
  | 'category_updated'
  | 'user_suspended'
  | 'user_reactivated'
  | 'payout_approved'
  | 'payout_rejected'
  | 'order_cancelled'
  | 'order_refunded'
  | 'dispute_investigated'
  | 'commission_updated'
  | 'store_settings_updated'
  | 'promo_code_created'
  | 'promo_code_updated'
  | 'promo_code_deleted'
  | 'admin_role_updated'
  | 'security_updated'
  | 'banner_updated'
  | 'broadcast_sent'
  | 'delivery_booked'
  | 'delivery_failed_logged'
  | 'delivery_reattempt_arranged'
  | 'logistics_provider_updated'
  | 'support_ticket_updated'
  | 'product_featured_updated'
  | 'product_visibility_updated'
  | 'brand_updated'
  | 'checkout_settings_updated';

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

export type NotificationRecipientRole = 'customer' | 'seller' | 'rider' | 'admin' | 'all';

export type BroadcastAudience = 'all' | 'customers' | 'sellers' | 'riders' | 'specific_user';

export type BroadcastCategory = 'Promo' | 'System Update' | 'Policy' | 'Offer';

export type NotificationCategory =
  | 'orders'
  | 'payments'
  | 'returns'
  | 'offers'
  | 'security'
  | 'seller'
  | 'delivery'
  | 'admin'
  | 'policy'
  | 'system';

export type NotificationDeepLinkRoute =
  | 'home'
  | 'order'
  | 'payment_retry'
  | 'returns'
  | 'coupons'
  | 'products'
  | 'profile'
  | 'security'
  | 'notification_settings'
  | 'seller_orders'
  | 'seller_returns'
  | 'seller_products'
  | 'seller_earnings'
  | 'seller_verification'
  | 'rider_active'
  | 'rider_pickups'
  | 'rider_earnings'
  | 'admin_orders'
  | 'admin_returns'
  | 'admin_sellers'
  | 'admin_riders'
  | 'admin_finance'
  | 'admin_products'
  | 'admin_announcements'
  | 'support';

export interface NotificationDeepLink {
  route: NotificationDeepLinkRoute;
  targetId?: string | number;
  label?: string;
}

export interface NotificationPreferences {
  orderUpdates: boolean;
  returnRefundAlerts: boolean;
  paymentsPayouts: boolean;
  promotionsAndOffers: boolean;
  inAppSoundVibration: boolean;
  urgentDeliveryAlerts: boolean;
  accountAndSecurity: true; // Always enabled for account safety & critical security alerts
  updatedAt?: string;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  orderUpdates: true,
  returnRefundAlerts: true,
  paymentsPayouts: true,
  promotionsAndOffers: true,
  inAppSoundVibration: true,
  urgentDeliveryAlerts: true,
  accountAndSecurity: true,
};

export interface FcmTokenRecord {
  id: string;
  token: string;
  platform: 'android' | 'ios' | 'web';
  role: NotificationRecipientRole;
  deviceLabel?: string;
  userId?: string;
  riderId?: string;
  createdAt: string;
  updatedAt: string;
}

export type AppNotificationType =
  | 'welcome'
  | 'order_placed'
  | 'payment_success'
  | 'payment_failed'
  | 'order_confirmed'
  | 'order_packed'
  | 'order_shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'order_update'
  | 'order_cancelled'
  | 'return_update'
  | 'refund_update'
  | 'low_stock'
  | 'seller_status'
  | 'seller_order'
  | 'seller_payout'
  | 'seller_return'
  | 'product_moderation'
  | 'delivery_assigned'
  | 'ready_for_pickup'
  | 'address_updated'
  | 'return_pickup'
  | 'rider_payout'
  | 'cod_reminder'
  | 'admin_seller_kyc'
  | 'admin_rider_kyc'
  | 'admin_high_value_order'
  | 'admin_payment_issue'
  | 'admin_return_escalation'
  | 'admin_low_stock'
  | 'admin_announcement'
  | 'system_update'
  | 'policy'
  | 'offer'
  | 'promo'
  | 'security'
  | 'chat';

export interface AppNotification {
  id: string;
  notificationId?: string;
  docId?: string;
  userId: string; // recipient uid, riderId, 'broadcast', 'broadcast_customers', 'broadcast_sellers', 'broadcast_riders', or 'admin_inbox'
  recipientId?: string;
  recipientRole?: NotificationRecipientRole;
  category?: NotificationCategory;
  audience?: BroadcastAudience;
  broadcastCategory?: BroadcastCategory;
  targetUserId?: string;
  title: string;
  body: string;
  type: AppNotificationType;
  orderId?: number;
  returnRequestId?: string;
  pickupTaskId?: string;
  productId?: number;
  deepLink?: NotificationDeepLink;
  urgent?: boolean;
  scheduledFor?: string;
  sentCount?: number;
  readCount?: number;
  readBy?: string[];
  read: boolean;
  isRead?: boolean;
  readAt?: string;
  idempotencyKey?: string;
  created_at: string;
  createdAt?: string;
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

export type AdminRole = 'super_admin' | 'admin';

export interface AdminRecord {
  uid: string;
  docId?: string;
  email: string;
  name?: string;
  role: AdminRole;
  permissionRole?: AdminPermissionRole;
  active: boolean;
  addedBy?: string;
  created_at: string;
  updatedAt?: string;
}

export function isSuperAdminRecord(
  rec?: Pick<AdminRecord, 'role' | 'email' | 'active'> | null,
  masterEmail = 'sabreensheikh545@gmail.com'
): boolean {
  if (!rec) return false;
  const cleanEmail = (rec.email || '').trim().toLowerCase();
  if (cleanEmail && cleanEmail === masterEmail.trim().toLowerCase()) return true;
  return rec.active !== false && rec.role === 'super_admin';
}

export type PaymentStatus = 'PAID' | 'PENDING' | 'PENDING_PAYMENT' | 'COD' | 'FAILED' | 'REFUNDED';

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
  discountTypeCanonical?: 'FIXED' | 'PERCENTAGE';
  discountValue: number;
  maxDiscount?: number;
  minOrderValue: number;
  categoryIds?: number[]; // empty/undefined = valid across all categories
  sellerIds?: string[]; // empty/undefined = valid across all sellers
  startsAt?: string; // ISO timestamp or YYYY-MM-DD start date
  expiresAt?: string; // ISO timestamp (end-of-day or exact expiry)
  maxTotalUses?: number; // global redemption limit
  maxUsesPerUser?: number; // per-customer redemption limit
  combinable?: boolean; // false = non-stackable with Smart Coins / other offers
  usageByUser?: Record<string, number>; // uid -> redemption count
  description?: string;
  active: boolean;
  usedCount?: number;
  created_at: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type CouponAuditEventType =
  | 'CREATED'
  | 'UPDATED'
  | 'ACTIVATED'
  | 'DEACTIVATED'
  | 'DELETED'
  | 'REDEEMED'
  | 'RESTORED'
  | 'REJECTED';

export interface CouponAuditLog {
  id: string;
  docId?: string;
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
  createdAt: string;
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

export const SMART_BASKET_SUPPORT_PHONE = '+91 8383892635';
export const SMART_BASKET_SUPPORT_PHONE_RAW = '918383892635';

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
  repliedBy?: string;
  repliedAt?: string;
  resolvedAt?: string;
  created_at: string;
  updatedAt?: string;
}

export function isPromoNotStarted(
  promo?: Pick<PromoCode, 'startsAt'> | null,
  nowMs: number = Date.now()
): boolean {
  if (!promo?.startsAt) return false;
  const raw = promo.startsAt.trim();
  if (!raw) return false;
  // Treat YYYY-MM-DD start dates as valid starting 00:00:00.000 local time
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00.000`)
    : new Date(raw);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.getTime() > nowMs;
}

export function isPromoExpired(
  promo?: Pick<PromoCode, 'expiresAt'> | null,
  nowMs: number = Date.now()
): boolean {
  if (!promo?.expiresAt) return false;
  const raw = promo.expiresAt.trim();
  if (!raw) return false;
  // Treat YYYY-MM-DD dates as valid through the end of that day (23:59:59.999 local)
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T23:59:59.999`)
    : new Date(raw);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.getTime() < nowMs;
}

export function sanitizePromoUsageKey(uid?: string | null): string {
  return (uid || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function getPromoUserUsageCount(
  promo?: Pick<PromoCode, 'code' | 'usageByUser'> | null,
  userId?: string | null,
  userOrders?: Order[]
): number {
  if (!promo) return 0;
  const cleanUid = (userId || '').trim();
  const safeKey = sanitizePromoUsageKey(cleanUid);
  const mapCount =
    cleanUid && promo.usageByUser
      ? Math.max(
          0,
          Math.floor(Number(promo.usageByUser[cleanUid] ?? promo.usageByUser[safeKey] ?? 0))
        )
      : 0;
  const cleanCode = (promo.code || '').trim().toUpperCase();
  const orderCount =
    cleanCode && Array.isArray(userOrders)
      ? userOrders.filter((ord) => {
          const st = normalizeOrderStatus(ord.status);
          if (st === 'Cancelled' || st === 'Refunded') return false;
          if (ord.paymentStatus === 'FAILED') return false;
          return (ord.couponCode || '').trim().toUpperCase() === cleanCode;
        }).length
      : 0;
  return Math.max(mapCount, orderCount);
}

export function calculatePromoDiscount(subtotal: number, promo?: PromoCode | null): number {
  if (!promo || !promo.active || isPromoNotStarted(promo) || isPromoExpired(promo)) return 0;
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

export interface PromoEligibilityResult {
  eligible: boolean;
  discount: number;
  eligibleSubtotal: number;
  userUsedCount: number;
  reason?: string;
}

export function evaluatePromoForCart(params: {
  promo?: PromoCode | null;
  cartEntries: CartEntry[];
  subtotal?: number;
  categories?: Category[];
  userId?: string | null;
  userOrders?: Order[];
}): PromoEligibilityResult {
  const { promo, cartEntries, categories = [], userId, userOrders } = params;
  if (!promo || !promo.active) {
    return {
      eligible: false,
      discount: 0,
      eligibleSubtotal: 0,
      userUsedCount: 0,
      reason: 'This promo code is currently inactive.',
    };
  }

  if (isPromoNotStarted(promo)) {
    return {
      eligible: false,
      discount: 0,
      eligibleSubtotal: 0,
      userUsedCount: 0,
      reason: `Coupon ${promo.code} is not active yet (starts ${promo.startsAt?.slice(0, 10)}).`,
    };
  }

  if (isPromoExpired(promo)) {
    return {
      eligible: false,
      discount: 0,
      eligibleSubtotal: 0,
      userUsedCount: 0,
      reason: `Coupon ${promo.code} has expired.`,
    };
  }

  const maxTotal =
    typeof promo.maxTotalUses === 'number' && promo.maxTotalUses > 0
      ? Math.floor(promo.maxTotalUses)
      : 0;
  const totalUsed = Math.max(0, Math.floor(Number(promo.usedCount || 0)));
  if (maxTotal > 0 && totalUsed >= maxTotal) {
    return {
      eligible: false,
      discount: 0,
      eligibleSubtotal: 0,
      userUsedCount: 0,
      reason: `Coupon ${promo.code} has reached its maximum redemption limit.`,
    };
  }

  const userUsedCount = getPromoUserUsageCount(promo, userId, userOrders);
  const maxPerUser =
    typeof promo.maxUsesPerUser === 'number' && promo.maxUsesPerUser > 0
      ? Math.floor(promo.maxUsesPerUser)
      : 0;
  if (maxPerUser > 0 && userUsedCount >= maxPerUser) {
    return {
      eligible: false,
      discount: 0,
      eligibleSubtotal: 0,
      userUsedCount,
      reason: `You have already reached the per-user limit (${maxPerUser} use${
        maxPerUser === 1 ? '' : 's'
      }) for ${promo.code}.`,
    };
  }

  const restrictedCatIds = Array.isArray(promo.categoryIds)
    ? promo.categoryIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
    : [];
  const restrictedSellerIds = Array.isArray(promo.sellerIds)
    ? promo.sellerIds.map((s) => String(s).trim()).filter(Boolean)
    : [];

  let eligibleSubtotal = 0;
  if (restrictedCatIds.length > 0 || restrictedSellerIds.length > 0) {
    const allowedSet = new Set<number>(restrictedCatIds);
    // Include child subcategories of any allowed parent category
    categories.forEach((cat) => {
      if (cat.parentCategoryId && allowedSet.has(cat.parentCategoryId)) {
        allowedSet.add(cat.id);
      }
    });
    eligibleSubtotal = cartEntries.reduce((sum, entry) => {
      const catId = Number(entry.product.cat_id || 0);
      const catOk = restrictedCatIds.length === 0 || allowedSet.has(catId);
      const sellerOk =
        restrictedSellerIds.length === 0 ||
        Boolean(entry.product.sellerId && restrictedSellerIds.includes(entry.product.sellerId));
      if (catOk && sellerOk) {
        return sum + Math.max(0, Number(entry.product.price) || 0) * Math.max(1, Number(entry.quantity) || 1);
      }
      return sum;
    }, 0);

    if (eligibleSubtotal <= 0) {
      const catNames = restrictedCatIds
        .map((id) => categories.find((c) => c.id === id)?.name)
        .filter((name): name is string => Boolean(name));
      return {
        eligible: false,
        discount: 0,
        eligibleSubtotal: 0,
        userUsedCount,
        reason:
          catNames.length > 0
            ? `${promo.code} applies only to: ${catNames.join(', ')}.`
            : `${promo.code} does not apply to the items in your cart.`,
      };
    }
  } else {
    eligibleSubtotal =
      params.subtotal !== undefined
        ? Math.max(0, Number(params.subtotal) || 0)
        : cartEntries.reduce(
            (sum, entry) =>
              sum + Math.max(0, Number(entry.product.price) || 0) * Math.max(1, Number(entry.quantity) || 1),
            0
          );
  }

  const minOrder = Math.max(0, Number(promo.minOrderValue || 0));
  if (eligibleSubtotal < minOrder) {
    const shortfall = Math.max(1, Math.ceil(minOrder - eligibleSubtotal));
    return {
      eligible: false,
      discount: 0,
      eligibleSubtotal,
      userUsedCount,
      reason:
        restrictedCatIds.length > 0
          ? `Add ${formatINR(shortfall)} more in eligible category items (min ${formatINR(minOrder)}) for ${promo.code}.`
          : `Add ${formatINR(shortfall)} more to use ${promo.code} (min order ${formatINR(minOrder)}).`,
    };
  }

  const discount = calculatePromoDiscount(eligibleSubtotal, promo);
  if (discount <= 0) {
    return {
      eligible: false,
      discount: 0,
      eligibleSubtotal,
      userUsedCount,
      reason: `${promo.code} is not applicable to this cart.`,
    };
  }

  return {
    eligible: true,
    discount,
    eligibleSubtotal,
    userUsedCount,
  };
}

export function formatSavedAddressLine(
  addr: Pick<SavedAddress, 'houseStreet' | 'landmark' | 'area' | 'city' | 'state' | 'pincode'>
): string {
  const landmarkPart = addr.landmark?.trim() ? `Near ${addr.landmark.trim()}` : '';
  const parts = [addr.houseStreet, landmarkPart, addr.area, addr.city, addr.state].filter(Boolean);
  return `${parts.join(', ')}${addr.pincode ? ` - ${addr.pincode}` : ''}`;
}

export const SMART_BASKET_SERVICEABLE_PINCODES: Record<
  string,
  { zoneLabel: string; estimatedDelivery: string }
> = {
  '100001': { zoneLabel: 'Primary Local Delivery Zone (Express)', estimatedDelivery: 'Same-Day / Next-Day Delivery' },
  '110039': { zoneLabel: 'Local Express Hub Zone', estimatedDelivery: 'Same-Day / Next-Day Delivery' },
  '110040': { zoneLabel: 'Extended Local Delivery Zone', estimatedDelivery: '1–2 Business Days' },
  '110042': { zoneLabel: 'Samaypur Badli / Libaspur', estimatedDelivery: '1–2 Business Days' },
  '110036': { zoneLabel: 'Alipur & Bakhtawarpur', estimatedDelivery: '1–2 Business Days' },
  '110081': { zoneLabel: 'Kanjhawala & Karala', estimatedDelivery: '1–2 Business Days' },
  '110082': { zoneLabel: 'Khera Kalan & Shahbad Dairy', estimatedDelivery: '1–2 Business Days' },
  '110084': { zoneLabel: 'Burari & Sant Nagar', estimatedDelivery: '1–2 Business Days' },
  '110085': { zoneLabel: 'Rohini Sectors 1–18', estimatedDelivery: '1–2 Business Days' },
  '110086': { zoneLabel: 'Sultanpuri & Mangolpuri', estimatedDelivery: '1–2 Business Days' },
  '110088': { zoneLabel: 'Shalimar Bagh', estimatedDelivery: '1–2 Business Days' },
  '110089': { zoneLabel: 'Rohini Sectors 16–24', estimatedDelivery: '1–2 Business Days' },
  '110033': { zoneLabel: 'Jahangirpuri & Azadpur', estimatedDelivery: '1–2 Business Days' },
  '110034': { zoneLabel: 'Pitampura & Shakurpur', estimatedDelivery: '1–2 Business Days' },
  '110052': { zoneLabel: 'Ashok Vihar', estimatedDelivery: '1–2 Business Days' },
  '110009': { zoneLabel: 'Model Town & GTB Nagar', estimatedDelivery: '1–2 Business Days' },
};

export interface PincodeServiceabilityResult {
  pincode: string;
  validFormat: boolean;
  serviceable: boolean;
  blocked: boolean;
  zoneLabel?: string;
  estimatedDelivery?: string;
  warning?: string;
}

export function checkPincodeServiceability(
  rawPincode: string,
  options?: {
    extraServiceablePincodes?: string[];
    blockedPincodes?: string[];
  }
): PincodeServiceabilityResult {
  const pincode = String(rawPincode || '').replace(/\D/g, '').slice(0, 6);
  const validFormat = /^[1-9][0-9]{5}$/.test(pincode);
  if (!validFormat) {
    return {
      pincode,
      validFormat: false,
      serviceable: false,
      blocked: false,
      warning: pincode.length === 6 ? 'Enter a valid 6-digit Indian PIN code.' : undefined,
    };
  }

  const blockedSet = new Set(
    (options?.blockedPincodes || []).map((p) => String(p || '').replace(/\D/g, '').slice(0, 6))
  );
  if (blockedSet.has(pincode)) {
    return {
      pincode,
      validFormat: true,
      serviceable: false,
      blocked: true,
      warning: `Delivery is currently suspended for PIN code ${pincode}. Please choose an alternate delivery address.`,
    };
  }

  const builtIn = SMART_BASKET_SERVICEABLE_PINCODES[pincode];
  if (builtIn) {
    return {
      pincode,
      validFormat: true,
      serviceable: true,
      blocked: false,
      zoneLabel: builtIn.zoneLabel,
      estimatedDelivery: builtIn.estimatedDelivery,
    };
  }

  const extraSet = new Set(
    (options?.extraServiceablePincodes || []).map((p) => String(p || '').replace(/\D/g, '').slice(0, 6))
  );
  if (extraSet.has(pincode)) {
    return {
      pincode,
      validFormat: true,
      serviceable: true,
      blocked: false,
      zoneLabel: 'Smart Basket Partner Hub Zone',
      estimatedDelivery: '1–3 Business Days',
    };
  }

  return {
    pincode,
    validFormat: true,
    serviceable: false,
    blocked: false,
    warning: `PIN code ${pincode} is currently outside Smart Basket's active local delivery zones. You can still save this address, but delivery is unavailable here right now.`,
  };
}

export interface ProfileCompletionSummary {
  percent: number;
  completedCount: number;
  totalCount: number;
  missingItems: string[];
}

export function calculateProfileCompletion(
  user: User | null | undefined,
  savedAddresses: SavedAddress[] = []
): ProfileCompletionSummary {
  if (!user) {
    return {
      percent: 0,
      completedCount: 0,
      totalCount: 5,
      missingItems: ['Full Name', 'Mobile Number', 'Email Address', 'Saved Address', 'Default Delivery PIN'],
    };
  }

  const checks: { ok: boolean; label: string }[] = [
    {
      ok: Boolean(user.name && user.name.trim().length >= 2 && user.name.trim() !== 'Customer' && user.name.trim() !== 'Smart Basket Customer'),
      label: 'Full Name',
    },
    {
      ok: /^[6-9][0-9]{9}$/.test(String(user.phone || '').replace(/\D/g, '').slice(-10)),
      label: '10-digit Mobile Number',
    },
    {
      ok: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(user.email || '').trim()),
      label: 'Email Address',
    },
    {
      ok: savedAddresses.length > 0 || Boolean(user.address && user.address.trim().length >= 8),
      label: 'Delivery Address',
    },
    {
      ok:
        savedAddresses.some((a) => a.isDefault && /^[1-9][0-9]{5}$/.test(a.pincode)) ||
        /\b[1-9][0-9]{5}\b/.test(String(user.address || '')),
      label: 'Verified Default PIN Code',
    },
  ];

  const completedCount = checks.filter((c) => c.ok).length;
  const totalCount = checks.length;
  const percent = Math.round((completedCount / totalCount) * 100);
  const missingItems = checks.filter((c) => !c.ok).map((c) => c.label);

  return { percent, completedCount, totalCount, missingItems };
}

export const SELLER_PLATFORM_COMMISSION_RATE = DEFAULT_SELLER_COMMISSION_PERCENT / 100;

export function sanitizeCommissionPercent(raw: unknown, fallback = DEFAULT_SELLER_COMMISSION_PERCENT): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(50, Math.max(0, Math.round(num * 100) / 100));
}

export function sanitizeCategoryCommissions(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, number> = {};
  Object.entries(raw as Record<string, unknown>).forEach(([key, val]) => {
    const cleanKey = String(key || '').trim();
    if (!cleanKey || cleanKey.length > 80) return;
    if (val === null || val === undefined || val === '') return;
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0 || num > 50) return;
    result[cleanKey] = Math.round(num * 100) / 100;
  });
  return result;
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

export function resolveItemCommissionPercent(params: {
  categoryId?: number | string | null;
  categoryName?: string | null;
  seller?: Pick<SellerProfile, 'commissionPercent'> | null;
  globalCommissionPercent?: number;
  categoryCommissions?: Record<string, number> | null;
}): { percent: number; source: 'seller' | 'category' | 'global'; categoryLabel?: string } {
  const sellerResolved = resolveSellerCommissionPercent(
    params.seller,
    params.globalCommissionPercent ?? DEFAULT_SELLER_COMMISSION_PERCENT
  );
  if (sellerResolved.isCustom) {
    return {
      percent: sellerResolved.percent,
      source: 'seller',
      categoryLabel: params.categoryName || undefined,
    };
  }

  const catMap = params.categoryCommissions || {};
  const catIdKey =
    params.categoryId !== undefined && params.categoryId !== null
      ? String(params.categoryId).trim()
      : '';
  const catNameKey = (params.categoryName || '').trim();

  if (catIdKey && typeof catMap[catIdKey] === 'number' && Number.isFinite(catMap[catIdKey])) {
    return {
      percent: sanitizeCommissionPercent(catMap[catIdKey], sellerResolved.percent),
      source: 'category',
      categoryLabel: catNameKey || `Category #${catIdKey}`,
    };
  }
  if (catNameKey) {
    if (typeof catMap[catNameKey] === 'number' && Number.isFinite(catMap[catNameKey])) {
      return {
        percent: sanitizeCommissionPercent(catMap[catNameKey], sellerResolved.percent),
        source: 'category',
        categoryLabel: catNameKey,
      };
    }
    const lowerTarget = catNameKey.toLowerCase();
    const matchedEntry = Object.entries(catMap).find(
      ([k, v]) => k.trim().toLowerCase() === lowerTarget && typeof v === 'number' && Number.isFinite(v)
    );
    if (matchedEntry) {
      return {
        percent: sanitizeCommissionPercent(matchedEntry[1], sellerResolved.percent),
        source: 'category',
        categoryLabel: catNameKey,
      };
    }
  }

  return {
    percent: sellerResolved.percent,
    source: 'global',
    categoryLabel: catNameKey || undefined,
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
  applicationId?: string;
  email: string;
  businessEmail?: string;
  storeName: string;
  ownerName: string;
  phone: string;
  whatsappNumber?: string;
  gstOrPan?: string;
  idProofPhoto?: string;
  idProofLabel?: string;
  rejectionReason?: string;
  pickupAddress: string;
  city?: string;
  pickupPincode?: string;
  productCategories?: string[];
  productDescription?: string;
  shopLogo?: string;
  shopLogoLabel?: string;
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
  updatedAt?: string;
}

const SELLER_APP_ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateSellerApplicationId(): string {
  let suffix = '';
  const randomBytes =
    typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
      ? crypto.getRandomValues(new Uint8Array(6))
      : null;
  for (let i = 0; i < 6; i++) {
    const idx = randomBytes
      ? randomBytes[i] % SELLER_APP_ID_CHARS.length
      : Math.floor(Math.random() * SELLER_APP_ID_CHARS.length);
    suffix += SELLER_APP_ID_CHARS[idx];
  }
  return `SB-APP-${suffix}`;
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

export interface SellerOrderCommissionBreakdown {
  sellingPrice: number;
  commissionAmount: number;
  effectiveCommissionPercent: number;
  netEarnings: number;
  rateSources: Array<'seller' | 'category' | 'global'>;
  categoryNames: string[];
}

export function calculateSellerOrderCommission(
  order: Pick<Order, 'items' | 'total_amount'>,
  context: {
    products?: Product[];
    categories?: Category[];
    seller?: Pick<SellerProfile, 'commissionPercent'> | null;
    globalCommissionPercent?: number;
    categoryCommissions?: Record<string, number> | null;
  }
): SellerOrderCommissionBreakdown {
  const productById = new Map<number, Product>();
  const productByDocId = new Map<string, Product>();
  (context.products || []).forEach((p) => {
    productById.set(p.id, p);
    if (p.docId) productByDocId.set(p.docId, p);
  });
  const categoryNameById = new Map<number, string>();
  (context.categories || []).forEach((c) => {
    categoryNameById.set(c.id, c.name);
  });

  const items = Array.isArray(order.items) ? order.items : [];
  if (items.length === 0) {
    const gross = Math.max(0, Math.round(Number(order.total_amount || 0) * 100) / 100);
    const resolved = resolveItemCommissionPercent({
      seller: context.seller,
      globalCommissionPercent: context.globalCommissionPercent,
      categoryCommissions: context.categoryCommissions,
    });
    const fee = Math.round(gross * (resolved.percent / 100) * 100) / 100;
    return {
      sellingPrice: gross,
      commissionAmount: fee,
      effectiveCommissionPercent: resolved.percent,
      netEarnings: Math.max(0, Math.round((gross - fee) * 100) / 100),
      rateSources: [resolved.source],
      categoryNames: [],
    };
  }

  let grossSum = 0;
  let commissionSum = 0;
  const sourceSet = new Set<'seller' | 'category' | 'global'>();
  const catNames = new Set<string>();

  items.forEach((it) => {
    const lineGross = Math.max(
      0,
      Math.round(Number(it.price || 0) * Math.max(1, Number(it.quantity || 1)) * 100) / 100
    );
    grossSum += lineGross;
    const prod =
      productById.get(it.product_id) ||
      (it.product_doc_id ? productByDocId.get(it.product_doc_id) : undefined);
    const catId = prod?.cat_id;
    const catName = catId !== undefined ? categoryNameById.get(catId) : undefined;
    if (catName) catNames.add(catName);

    const resolved = resolveItemCommissionPercent({
      categoryId: catId,
      categoryName: catName,
      seller: context.seller,
      globalCommissionPercent: context.globalCommissionPercent,
      categoryCommissions: context.categoryCommissions,
    });
    sourceSet.add(resolved.source);
    commissionSum += lineGross * (resolved.percent / 100);
  });

  const sellingPrice = Math.round(grossSum * 100) / 100;
  const commissionAmount = Math.round(commissionSum * 100) / 100;
  const effectiveCommissionPercent =
    sellingPrice > 0
      ? Math.round((commissionAmount / sellingPrice) * 10000) / 100
      : resolveSellerCommissionPercent(
          context.seller,
          context.globalCommissionPercent ?? DEFAULT_SELLER_COMMISSION_PERCENT
        ).percent;
  const netEarnings = Math.max(0, Math.round((sellingPrice - commissionAmount) * 100) / 100);

  return {
    sellingPrice,
    commissionAmount,
    effectiveCommissionPercent,
    netEarnings,
    rateSources: Array.from(sourceSet),
    categoryNames: Array.from(catNames),
  };
}

export interface SellerFinanceLedgerOrderRow {
  orderKey: string;
  orderId: number;
  date: string;
  customerName: string;
  status: OrderStatus;
  entryType: 'delivered_credit' | 'refund_adjustment' | 'in_progress';
  itemsSummary: string;
  categoriesSummary: string;
  grossAmount: number;
  commissionPercent: number;
  commissionDeducted: number;
  adjustmentDeducted: number;
  netImpact: number;
  note: string;
}

export interface SellerFinanceLedgerPayoutRow {
  id: string;
  date: string;
  payoutAccount: string;
  amount: number;
  status: 'pending' | 'paid' | 'rejected';
  utrNumber?: string;
  rejectionReason?: string;
}

export interface SellerFinanceLedger {
  totalSales: number;
  totalOrderCount: number;
  grossDeliveredEarnings: number;
  deliveredOrderCount: number;
  inProgressSales: number;
  inProgressOrderCount: number;
  platformCommissionDeducted: number;
  effectiveCommissionPercent: number;
  hasCustomSellerCommission: boolean;
  usesCategoryCommissions: boolean;
  refundCancellationAdjustments: number;
  adjustmentOrderCount: number;
  cancelledOrderCount: number;
  refundedOrderCount: number;
  netDeliveredEarnings: number;
  completedSettlements: number;
  pendingRequestedSettlement: number;
  availableForSettlement: number;
  pendingSettlementTotal: number;
  orderRows: SellerFinanceLedgerOrderRow[];
  payoutRows: SellerFinanceLedgerPayoutRow[];
}

export function calculateSellerFinanceLedger(params: {
  orders: Order[];
  products: Product[];
  categories: Category[];
  seller?: SellerProfile | null;
  storeSettings?: StoreSettings | null;
  payoutRequests?: PayoutRequest[];
}): SellerFinanceLedger {
  const globalCommissionPercent = sanitizeCommissionPercent(
    params.storeSettings?.defaultSellerCommissionPercent,
    DEFAULT_SELLER_COMMISSION_PERCENT
  );
  const categoryCommissions = sanitizeCategoryCommissions(
    params.storeSettings?.categoryCommissions
  );
  const sellerCommMeta = resolveSellerCommissionPercent(params.seller, globalCommissionPercent);

  const seenOrderKeys = new Set<string>();
  const seenAdjustmentKeys = new Set<string>();

  let totalSales = 0;
  let totalOrderCount = 0;
  let grossDeliveredEarnings = 0;
  let deliveredOrderCount = 0;
  let inProgressSales = 0;
  let inProgressOrderCount = 0;
  let platformCommissionDeducted = 0;
  let refundCancellationAdjustments = 0;
  let adjustmentOrderCount = 0;
  let cancelledOrderCount = 0;
  let refundedOrderCount = 0;
  let usesCategoryCommissions = false;

  const orderRows: SellerFinanceLedgerOrderRow[] = [];

  params.orders.forEach((ord) => {
    const orderKey = String(ord.docId || ord.id);
    // Strict deduplication: prevents duplicate counting of any order or refund deduction
    if (seenOrderKeys.has(orderKey)) return;
    seenOrderKeys.add(orderKey);

    const breakdown = calculateSellerOrderCommission(ord, {
      products: params.products,
      categories: params.categories,
      seller: params.seller,
      globalCommissionPercent,
      categoryCommissions,
    });
    if (breakdown.rateSources.includes('category')) {
      usesCategoryCommissions = true;
    }

    const normStatus = normalizeOrderStatus(ord.status);
    const isRefundOrCancelled =
      normStatus === 'Cancelled' ||
      normStatus === 'Refunded' ||
      normStatus === 'Return Approved' ||
      ord.refundStatus === 'refunded';
    const isDelivered = normStatus === 'Delivered' && !isRefundOrCancelled;

    totalSales += breakdown.sellingPrice;
    totalOrderCount += 1;

    const itemsSummary = (ord.items || [])
      .map((it) => `${it.product_name} x${it.quantity}`)
      .join(' | ');
    const categoriesSummary =
      breakdown.categoryNames.length > 0 ? breakdown.categoryNames.join(', ') : 'General';

    if (isDelivered) {
      grossDeliveredEarnings += breakdown.sellingPrice;
      deliveredOrderCount += 1;
      platformCommissionDeducted += breakdown.commissionAmount;
      orderRows.push({
        orderKey,
        orderId: ord.id,
        date: ord.deliveredAt || ord.created_at,
        customerName: ord.name || 'Customer',
        status: normStatus,
        entryType: 'delivered_credit',
        itemsSummary,
        categoriesSummary,
        grossAmount: breakdown.sellingPrice,
        commissionPercent: breakdown.effectiveCommissionPercent,
        commissionDeducted: breakdown.commissionAmount,
        adjustmentDeducted: 0,
        netImpact: breakdown.netEarnings,
        note: 'Delivered — eligible for settlement',
      });
    } else if (isRefundOrCancelled) {
      // Idempotent guard: never deduct the same cancelled/refunded order twice
      if (!seenAdjustmentKeys.has(orderKey)) {
        seenAdjustmentKeys.add(orderKey);
        refundCancellationAdjustments += breakdown.sellingPrice;
        adjustmentOrderCount += 1;
        if (normStatus === 'Cancelled') {
          cancelledOrderCount += 1;
        } else {
          refundedOrderCount += 1;
        }
      }
      orderRows.push({
        orderKey,
        orderId: ord.id,
        date: ord.refundedAt || ord.cancelledAt || ord.returnApprovedAt || ord.created_at,
        customerName: ord.name || 'Customer',
        status: normStatus,
        entryType: 'refund_adjustment',
        itemsSummary,
        categoriesSummary,
        grossAmount: breakdown.sellingPrice,
        commissionPercent: 0,
        commissionDeducted: 0,
        adjustmentDeducted: breakdown.sellingPrice,
        netImpact: 0,
        note:
          normStatus === 'Cancelled'
            ? ord.rejectedBySeller
              ? `Rejected by Seller${ord.cancelReason ? `: ${ord.cancelReason}` : ''}`
              : `Cancelled${ord.cancelReason ? `: ${ord.cancelReason}` : ''}`
            : `Refund / Return Adjustment${ord.returnReason ? `: ${ord.returnReason}` : ''}`,
      });
    } else {
      inProgressSales += breakdown.sellingPrice;
      inProgressOrderCount += 1;
      orderRows.push({
        orderKey,
        orderId: ord.id,
        date: ord.created_at,
        customerName: ord.name || 'Customer',
        status: normStatus,
        entryType: 'in_progress',
        itemsSummary,
        categoriesSummary,
        grossAmount: breakdown.sellingPrice,
        commissionPercent: breakdown.effectiveCommissionPercent,
        commissionDeducted: 0,
        adjustmentDeducted: 0,
        netImpact: 0,
        note: `${getOrderStatusLabel(normStatus)} — settles after delivery`,
      });
    }
  });

  // Deduplicate payout history records across live payout_requests + legacy seller.payoutHistory
  const seenPayoutIds = new Set<string>();
  const payoutRows: SellerFinanceLedgerPayoutRow[] = [];
  (params.payoutRequests || []).forEach((req) => {
    seenPayoutIds.add(req.id);
    payoutRows.push({
      id: req.id,
      date: req.paidAt || req.rejectedAt || req.requestedAt,
      payoutAccount: req.payoutAccount || params.seller?.payoutAccount || 'UPI/Bank',
      amount: Math.max(0, Math.round(Number(req.amount || 0) * 100) / 100),
      status: req.status,
      utrNumber: req.utrNumber,
      rejectionReason: req.rejectionReason,
    });
  });
  (params.seller?.payoutHistory || []).forEach((rec) => {
    if (seenPayoutIds.has(rec.id)) return;
    seenPayoutIds.add(rec.id);
    payoutRows.push({
      id: rec.id,
      date: rec.paidAt || rec.rejectedAt || rec.requestedAt,
      payoutAccount: rec.payoutAccount || params.seller?.payoutAccount || 'UPI/Bank',
      amount: Math.max(0, Math.round(Number(rec.amount || 0) * 100) / 100),
      status:
        rec.status === 'paid'
          ? 'paid'
          : rec.status === 'rejected'
          ? 'rejected'
          : 'pending',
      utrNumber: rec.utrNumber,
      rejectionReason: rec.rejectionReason,
    });
  });
  payoutRows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  orderRows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  totalSales = Math.round(totalSales * 100) / 100;
  grossDeliveredEarnings = Math.round(grossDeliveredEarnings * 100) / 100;
  inProgressSales = Math.round(inProgressSales * 100) / 100;
  platformCommissionDeducted = Math.round(platformCommissionDeducted * 100) / 100;
  refundCancellationAdjustments = Math.round(refundCancellationAdjustments * 100) / 100;

  const netDeliveredEarnings = Math.max(
    0,
    Math.round((grossDeliveredEarnings - platformCommissionDeducted) * 100) / 100
  );
  const completedSettlements = Math.max(
    0,
    Math.round(Number(params.seller?.totalPaidOut || 0) * 100) / 100
  );
  const pendingRequestedSettlement = Math.max(
    0,
    Math.round(Number(params.seller?.pendingPayoutAmount || 0) * 100) / 100
  );
  const availableForSettlement = Math.max(
    0,
    Math.round((netDeliveredEarnings - completedSettlements - pendingRequestedSettlement) * 100) / 100
  );
  const pendingSettlementTotal = Math.max(
    0,
    Math.round((netDeliveredEarnings - completedSettlements) * 100) / 100
  );
  const effectiveCommissionPercent =
    grossDeliveredEarnings > 0
      ? Math.round((platformCommissionDeducted / grossDeliveredEarnings) * 10000) / 100
      : sellerCommMeta.percent;

  return {
    totalSales,
    totalOrderCount,
    grossDeliveredEarnings,
    deliveredOrderCount,
    inProgressSales,
    inProgressOrderCount,
    platformCommissionDeducted,
    effectiveCommissionPercent,
    hasCustomSellerCommission: sellerCommMeta.isCustom,
    usesCategoryCommissions,
    refundCancellationAdjustments,
    adjustmentOrderCount,
    cancelledOrderCount,
    refundedOrderCount,
    netDeliveredEarnings,
    completedSettlements,
    pendingRequestedSettlement,
    availableForSettlement,
    pendingSettlementTotal,
    orderRows,
    payoutRows,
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

export const STRUCTURED_RETURN_REASONS = [
  'Damaged / Defective',
  'Wrong Item Delivered',
  'Missing Parts',
  'Expired / Quality Issue',
  'Size / Fit Issue',
  'Other',
] as const;

export type StructuredReturnReason = (typeof STRUCTURED_RETURN_REASONS)[number];

export const RETURN_REASONS = STRUCTURED_RETURN_REASONS;

export const CANCEL_REASONS = [
  'Ordered by mistake',
  'Delivery taking too long',
  'Change delivery address',
  'Wrong/damaged item',
  'Found better price',
  'Other reason',
] as const;

export type DeliveryProviderKey = 'in_house' | 'shiprocket' | 'delhivery' | 'porter' | 'custom';

export type DeliveryProviderMode = 'in_house_qr_otp' | 'manual_booking' | 'api_configured';

export interface DeliveryProviderConfig {
  id: DeliveryProviderKey;
  name: string;
  enabled: boolean;
  isDefault: boolean;
  mode: DeliveryProviderMode;
  apiConfigured: boolean;
  apiEndpoint?: string;
  defaultCharge: number;
  pickupHubPincode: string;
  notes?: string;
}

export interface LogisticsProvidersConfig {
  defaultProvider: DeliveryProviderKey;
  providers: DeliveryProviderConfig[];
  updatedAt?: string;
  updatedBy?: string;
}

export const STRUCTURED_DELIVERY_FAILURE_STATUSES = [
  'Customer Unavailable',
  'Incorrect Address',
  'Provider Cancelled',
] as const;

export type DeliveryFailureStatus = (typeof STRUCTURED_DELIVERY_FAILURE_STATUSES)[number];

export const FAILED_DELIVERY_REASONS = [
  'Customer Unavailable',
  'Incorrect Address',
  'Provider Cancelled',
  'Customer Unreachable',
  'Door Locked',
  'Customer Refused',
  'Reschedule Requested',
] as const;

export type FailedDeliveryReason = (typeof FAILED_DELIVERY_REASONS)[number];

export const SELLER_REJECT_ORDER_REASONS = [
  'Item currently out of stock',
  'Unable to prepare within delivery timeline',
  'Item damaged during quality inspection',
  'Pricing or catalog listing discrepancy',
  'Store temporarily closed / local pickup unavailable',
] as const;

export interface OrderActivityEntry {
  status: string;
  label: string;
  previousStatus?: string;
  timestamp: string;
  actor: string;
  actorRole: 'seller' | 'admin' | 'customer' | 'rider' | 'system';
  note?: string;
}

export type DeliveryActivityEventType =
  | 'assigned'
  | 'booked'
  | 'picked_up'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'failed'
  | 'reattempt_scheduled'
  | 'status_updated';

export interface DeliveryActivityEntry {
  event: DeliveryActivityEventType;
  label: string;
  timestamp: string;
  actor: string;
  actorRole: 'admin' | 'rider' | 'seller' | 'system';
  providerName?: string;
  bookingId?: string;
  trackingId?: string;
  note?: string;
}

export type DeliveryReportStatus =
  | 'Assigned'
  | 'Picked Up'
  | 'In Transit'
  | 'Delivered'
  | 'Failed';

export interface DeliveryAttemptLog {
  attemptNumber: number;
  reason: FailedDeliveryReason;
  note?: string;
  attemptedAt: string;
  riderId?: string;
  riderName?: string;
  providerName?: string;
  bookingId?: string;
  loggedByRole?: 'rider' | 'admin';
  reattemptAction?: string;
  lat?: number;
  lng?: number;
}

export type ReturnLifecycleStatus =
  | 'Requested'
  | 'Under Review'
  | 'Approved'
  | 'Rejected'
  | 'Pickup Scheduled'
  | 'Picked Up & Verified'
  | 'Replacement Dispatched'
  | 'Refund Initiated'
  | 'Completed';

export type LegacyReturnStatus = 'Pending' | 'Approved' | 'Refunded' | 'Rejected';

export type CodRefundMethod = 'upi' | 'bank_transfer' | 'wallet';

export interface CodRefundPayoutDetails {
  method: CodRefundMethod;
  upiId?: string;
  accountHolderName?: string;
  accountNumber?: string;
  ifscCode?: string;
  bankName?: string;
}

export interface ReturnRequestItem {
  productId: number;
  productDocId?: string;
  productName: string;
  productImage: string;
  selectedVariant?: string;
  sellerId?: string;
  sellerEmail?: string;
  sellerName?: string;
  unitPrice: number;
  orderedQuantity: number;
  returnQuantity: number;
  lineAmount: number;
  policyType: ReturnPolicyType;
  windowDays: number;
}

export interface ReturnTimelineEvent {
  status: ReturnLifecycleStatus;
  timestamp: string;
  actor?: string;
  actorRole?: 'customer' | 'seller' | 'rider' | 'admin' | 'system';
  note?: string;
}

export interface ReturnAuditLogEntry {
  id: string;
  returnRequestId: string;
  orderId: number;
  actor: string;
  actorRole: 'customer' | 'seller' | 'rider' | 'admin' | 'system';
  action: string;
  oldStatus: ReturnLifecycleStatus | 'None';
  newStatus: ReturnLifecycleStatus;
  timestamp: string;
  notes?: string;
}

export type ReversePickupStatus =
  | 'Scheduled'
  | 'Picked Up'
  | 'Returned to Seller/Hub'
  | 'Cancelled';

export interface ReversePickupTask {
  id: string;
  docId?: string;
  returnRequestId: string;
  orderId: number;
  orderDocId?: string;
  userId?: string;
  customerName: string;
  customerPhone: string;
  pickupAddress: string;
  pincode?: string;
  sellerIds?: string[];
  sellerEmails?: string[];
  sellerNames?: string[];
  items: ReturnRequestItem[];
  resolutionType: 'Refund' | 'Replacement';
  returnReason: string;
  status: ReversePickupStatus;
  riderId?: string;
  riderName?: string;
  riderPhone?: string;
  riderEmail?: string;
  scheduledAt: string;
  pickedUpAt?: string;
  pickupVerificationNote?: string;
  pickupProofPhoto?: string;
  returnedToHubAt?: string;
  hubHandoverNote?: string;
  createdBy?: string;
  updatedAt?: string;
}

export interface ReturnRequest {
  id: string;
  docId?: string;
  orderId: number;
  orderDocId?: string;
  orderNumber?: string;
  userId?: string;
  customerEmail?: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  customerPincode?: string;
  /** Legacy resolution field ('Return' | 'Replace') kept synced for backward compatibility */
  resolution: 'Return' | 'Replace';
  /** Canonical resolution type for Policy Engine & Part 2 workflows */
  resolutionType: 'Refund' | 'Replacement';
  /** Structured reason category */
  reasonCategory: StructuredReturnReason | string;
  /** Combined human-readable reason string */
  reason: string;
  /** Detailed customer explanation */
  description?: string;
  /** Legacy primary photo URL kept synced with evidenceImages[0] */
  proofPhoto?: string;
  /** Supporting evidence photos uploaded by the customer */
  evidenceImages?: string[];
  /** Canonical real-time status (also accepts legacy values when reading older records) */
  status: ReturnLifecycleStatus | LegacyReturnStatus;
  rejectionReason?: string;
  isCodOrder?: boolean;
  paymentMethod?: string;
  razorpayPaymentId?: string;
  codRefundDetails?: CodRefundPayoutDetails;
  sellerIds?: string[];
  sellerEmails?: string[];
  /** Legacy full order items array for backward compatibility */
  items: OrderItem[];
  /** Structured selected items with per-item return quantities */
  selectedItems?: ReturnRequestItem[];
  totalAmount: number;
  deliveredAt?: string;
  timeline?: ReturnTimelineEvent[];
  auditLog?: ReturnAuditLogEntry[];
  // Part 2 Seller, Reverse Pickup, Inventory QC, Replacement & Refund fields
  sellerDecision?: 'pending' | 'approved' | 'rejected';
  sellerNote?: string;
  sellerCounterEvidenceImages?: string[];
  sellerDecidedAt?: string;
  sellerDecidedBy?: string;
  pickupTaskId?: string;
  pickupRiderId?: string;
  pickupRiderName?: string;
  pickupRiderPhone?: string;
  pickupScheduledAt?: string;
  pickedUpAt?: string;
  pickupVerificationNote?: string;
  pickupProofPhoto?: string;
  hubHandoverAt?: string;
  hubHandoverNote?: string;
  qcStatus?: 'pending' | 'passed' | 'failed';
  qcVerifiedAt?: string;
  qcNote?: string;
  inventoryCondition?: 'pending' | 'restockable' | 'damaged';
  inventoryRestockedAt?: string;
  replacementOrderId?: string;
  replacementOrderNumericId?: number;
  replacementDispatchedAt?: string;
  replacementCompletedAt?: string;
  refundGatewayId?: string;
  refundMethodUsed?: string;
  refundIdempotencyKey?: string;
  refundPayoutReference?: string;
  refundDeductionAmount?: number;
  refundDeductionReason?: string;
  refundNetAmount?: number;
  refundAdminOverride?: boolean;
  refundAdminOverrideReason?: string;
  refundInitiatedAt?: string;
  refundCompletedAt?: string;
  disputeStatus?: 'none' | 'open' | 'resolved';
  disputeReason?: string;
  disputeRaisedAt?: string;
  disputeResolvedAt?: string;
  disputeResolvedBy?: string;
  adminResolutionNote?: string;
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
  orderNumber?: string;
  user_id: number;
  raw_user_id?: string | number;
  userId?: string;
  name: string;
  phone: string;
  email?: string;
  customerEmail?: string;
  address: string;
  addressSnapshot?: OrderAddressSnapshot;
  total_amount: number;
  total?: number;
  subtotal?: number;
  mrpTotal?: number;
  productDiscount?: number;
  taxAmount?: number;
  taxRatePercent?: number;
  taxInclusive?: boolean;
  taxLabel?: string;
  deliveryFee?: number;
  deliveryMethodId?: string;
  deliveryMethodLabel?: string;
  deliveryMethodName?: string;
  estimatedDeliveryWindow?: string;
  deliveryEstimatedWindow?: string;
  sellerDeliveryBreakdown?: SellerDeliveryBreakdownItem[];
  platformFee?: number;
  couponCode?: string;
  couponDiscount?: number;
  couponValidatedByServer?: boolean;
  smartCoinsUsed?: number;
  smartCoinsDiscount?: number;
  smartCoinsEarned?: number;
  suborderIds?: string[];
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
  paymentErrorDescription?: string;
  paymentRetryCount?: number;
  refundStatus?: PaymentRefundStatus;
  refundedAmount?: number;
  refundRequestedAt?: string;
  refundReason?: string;
  isReplacementOrder?: boolean;
  replacementForOrderId?: number;
  replacementForReturnId?: string;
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
  providerName?: string;
  providerKey?: DeliveryProviderKey;
  bookingId?: string;
  deliveryCharge?: number;
  deliveryBooked?: boolean;
  deliveryBookedAt?: string;
  deliveryBookingMode?: 'in_house' | 'manual_external';
  deliveryFailureStatus?: DeliveryFailureStatus;
  deliveryFailureNote?: string;
  deliveryAttemptState?: 'none' | 'failed' | 'reattempt_scheduled';
  reattemptScheduledAt?: string;
  reattemptNote?: string;
  sellerAcceptedAt?: string;
  readyForPickupAt?: string;
  rejectedBySeller?: boolean;
  rejectedBy?: string;
  activityHistory?: OrderActivityEntry[];
  deliveryActivityHistory?: DeliveryActivityEntry[];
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

export function isVerifiedRazorpayOrder(
  order: Pick<
    Order,
    'paymentMethod' | 'paymentStatus' | 'paymentVerified' | 'razorpayPaymentId' | 'razorpay_payment_id'
  >
): boolean {
  if (order.paymentStatus === 'FAILED' || order.paymentStatus === 'PENDING' || order.paymentStatus === 'COD') {
    return false;
  }
  const rzpId = (order.razorpayPaymentId || order.razorpay_payment_id || '').trim();
  const hasValidRazorpayId = /^pay_[a-zA-Z0-9]+$/.test(rzpId);
  if (order.paymentVerified === true && hasValidRazorpayId) return true;
  if (order.paymentStatus === 'PAID' && hasValidRazorpayId) return true;
  return false;
}

export function isOnlinePaidOrder(
  order: Pick<
    Order,
    'paymentMethod' | 'paymentStatus' | 'paymentVerified' | 'razorpayPaymentId' | 'razorpay_payment_id'
  >
): boolean {
  if (
    order.paymentStatus === 'FAILED' ||
    order.paymentStatus === 'PENDING' ||
    order.paymentStatus === 'PENDING_PAYMENT'
  ) {
    return false;
  }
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

export function getOrderDeliveryReportStatus(order: Order): DeliveryReportStatus | null {
  if (order.status === 'Cancelled' || order.status === 'Refunded') {
    return null;
  }
  if (
    order.status === 'Delivered' ||
    order.status === 'Return Requested' ||
    order.status === 'Return Approved'
  ) {
    return 'Delivered';
  }
  if (
    order.deliveryAttemptState === 'failed' ||
    Boolean(order.deliveryFailureStatus)
  ) {
    return 'Failed';
  }
  if (order.status === 'Out for Delivery' || order.status === 'Shipped' || order.status === 'Dispatched') {
    if (
      order.pickupScannedAt &&
      order.status !== 'Out for Delivery' &&
      order.dispatchMode !== 'courier'
    ) {
      return 'Picked Up';
    }
    return 'In Transit';
  }
  if (order.pickupScannedAt || order.readyForPickupAt || order.status === 'Packed') {
    if (order.pickupScannedAt || order.deliveryBooked || order.deliveryBoyId) {
      return 'Picked Up';
    }
  }
  if (
    order.deliveryBooked ||
    order.deliveryBoyId ||
    order.deliveryBoyName ||
    order.providerName ||
    order.courierName ||
    order.bookingId
  ) {
    return 'Assigned';
  }
  return null;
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
  order: Pick<Order, 'status' | 'deliveredAt' | 'created_at'>,
  windowDays: number = RETURN_WINDOW_DAYS,
  nowMs: number = Date.now()
): { eligible: boolean; daysLeft: number; hoursLeft: number; expiresAt: Date | null } {
  if (order.status !== 'Delivered' || windowDays <= 0) {
    return { eligible: false, daysLeft: 0, hoursLeft: 0, expiresAt: null };
  }
  // Strictly evaluate from actual deliveredAt timestamp (never order creation date)
  if (!order.deliveredAt) {
    return { eligible: false, daysLeft: 0, hoursLeft: 0, expiresAt: null };
  }
  const baseDate = new Date(order.deliveredAt);
  if (Number.isNaN(baseDate.getTime())) {
    return { eligible: false, daysLeft: 0, hoursLeft: 0, expiresAt: null };
  }
  const expiresAt = new Date(baseDate.getTime() + windowDays * 24 * 60 * 60 * 1000);
  const diffMs = expiresAt.getTime() - nowMs;
  if (diffMs <= 0) {
    return { eligible: false, daysLeft: 0, hoursLeft: 0, expiresAt };
  }
  const hoursLeft = Math.max(1, Math.ceil(diffMs / (60 * 60 * 1000)));
  const daysLeft = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
  return { eligible: true, daysLeft, hoursLeft, expiresAt };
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


