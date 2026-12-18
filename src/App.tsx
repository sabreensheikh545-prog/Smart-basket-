import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applySystemBarsAppearance, initMobileSafeArea } from './utils/safeArea';
import {
  ConfirmationResult,
  EmailAuthProvider,
  RecaptchaVerifier,
  createUserWithEmailAndPassword,
  fetchSignInMethodsForEmail,
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { AddressBookModal } from './components/AddressBookModal';
import { AdminView } from './components/AdminView';
import { AiShoppingAssistant } from './components/AiShoppingAssistant';
import { CancelOrderModal } from './components/CancelOrderModal';
import { CategoriesView } from './components/CategoriesView';
import { CompareProductsModal } from './components/CompareProductsModal';
import {
  CouponsOffersCard,
  formatCouponDiscountBadge,
  formatCouponExpiryLabel,
} from './components/CouponsOffersCard';
import { FirstLaunchAuthScreen } from './components/FirstLaunchAuthScreen';
import { UserPrivacyDeletionCard } from './components/FraudAndPrivacyModule';
import { HelpCenterModal } from './components/HelpCenterModal';
import { LiveSupportChatModal, buildSupportWhatsAppUrl } from './components/LiveSupportChatModal';
import { NotificationBell } from './components/NotificationBell';
import { OrderConfirmedView } from './components/OrderConfirmedView';
import { OrderDetailsView } from './components/OrderDetailsView';
import { PaymentHistoryCard } from './components/PaymentHistoryCard';
import { ProductDetailsView } from './components/ProductDetailsView';
import { ReferAndEarnCard } from './components/ReferAndEarnCard';
import {
  CustomerReturnSubmitData,
  ReturnRequestModal,
} from './components/ReturnRequestModal';
import { ReturnStatusTracker } from './components/ReturnStatusTracker';
import { RiderView } from './components/RiderView';
import { SellerView } from './components/SellerView';
import { ShopSortFilterBar, applyCatalogFiltersAndSort } from './components/ShopSortFilterBar';
import { SmartBasketPlusBadge, SmartBasketPlusCard } from './components/SmartBasketPlusCard';
import { SmartCoinsWalletCard } from './components/SmartCoinsWalletCard';
import { SmartSearchBar } from './components/SmartSearchBar';
import { CustomerInvoiceModal, InvoiceModule } from './components/InvoiceModule';
import { SellerPayoutModule } from './components/SellerPayoutModule';
import { SupportTicketModule } from './components/SupportTicketModule';
import { TwoFactorModal } from './components/TwoFactorModal';
import { VerifiedReviewModal } from './components/VerifiedReviewModal';
import { auth, db, getFirebaseAuthErrorMessage, getFirestoreErrorMessage, googleProvider } from './firebase';
import {
  PRIMARY_STORE_OWNER_EMAIL,
  answerProductQuestionFirestore,
  applyReferralCodeFirestore,
  authenticateDeliveryBoyFirestore,
  cancelAccountDeletionRequestFirestore,
  cancelOrderFirestore,
  checkUserBlockedFirestore,
  claimPendingReferralRewardForUserFirestore,
  doesOrderMatchUser,
  ensureUserReferralCodeFirestore,
  fetchOrderByDocIdFirestore,
  getOrderCreatedTimeMs,
  incrementPromoCodeUsageFirestore,
  notifyAdminEscalatedReturnFirestore,
  notifyAdminFailedPaymentFirestore,
  placeOrderFirestore,
  recordPaymentAuditLogFirestore,
  recordPaymentLedgerFirestore,
  recordUserRecentlyViewedFirestore,
  requestAccountDeletionFirestore,
  requestOrderReturnFirestore,
  requestPaymentRefundFirestore,
  saveUserAddressesFirestore,
  saveUserCartFirestore,
  saveUserRecentSearchesFirestore,
  submitProductQuestionFirestore,
  submitProductReviewFirestore,
  subscribeAdminAlertsFirestore,
  subscribeAdminStatusFirestore,
  PublicSellerDirectoryItem,
  subscribePublicSellersFirestore,
  subscribeCategoriesFirestore,
  subscribeCustomerOrdersFirestore,
  subscribeCustomerSupportTicketsFirestore,
  subscribeDeliverySettingsFirestore,
  subscribeProductQuestionsFirestore,
  subscribeProductReviewsFirestore,
  subscribeProductsFirestore,
  subscribePromoCodesFirestore,
  subscribeSecuritySettingsFirestore,
  subscribeSingleUserFirestore,
  subscribeStoreBannerFirestore,
  subscribeStoreSettingsFirestore,
  subscribeUserAddressesFirestore,
  subscribeUserCartFirestore,
  subscribeUserNotificationsFirestore,
  subscribeUserPaymentsFirestore,
  subscribeUserPriceAlertsFirestore,
  subscribeUserWalletTransactionsFirestore,
  subscribeUserWishlistFirestore,
  subscribeWarehousesFirestore,
  syncUserProfileFirestore,
  togglePriceDropAlertFirestore,
  toggleWishlistItemFirestore,
  updateUserProfileFirestore,
  updateUserSecurityPreferencesFirestore,
} from './services/firestoreService';
import {
  callCreateRazorpayOrderCloudFunction,
  callGetPaymentGatewayStatus,
  callRetryOrderPayment,
  callVerifyRazorpayPaymentCloudFunction,
} from './services/razorpayFunctionsService';
import {
  callCreateCheckoutOrder,
  callRestoreOrderCouponUsage,
  callValidateCheckoutCoupon,
  logFailedCheckoutFirestore,
  subscribeCheckoutAdminSettingsFirestore,
} from './services/checkoutService';
import {
  notifyOrderPlacedAndSeedStatus,
  processCustomerOrderStatusNotifications,
  registerNotificationTapHandler,
  requestNotificationPermission,
} from './services/notificationService';
import {
  addRecentSearchLocal,
  clearRecentSearchesLocal,
  clearRecentlyViewedLocal,
  getBootstrapData,
  getDeliverySettingsLocal,
  getProductQuestionsLocal,
  getRecentSearchesLocal,
  getRecentlyViewedIdsLocal,
  getReviewsLocal,
  getSavedAddressLocal,
  getSavedAddressesLocal,
  getSavedForLaterLocal,
  getStoreBannerLocal,
  getStoreSettingsLocal,
  getStoredCurrentRider,
  getStoredSellersLocal,
  getSupportTicketsLocal,
  getWishlistIdsLocal,
  recordRecentlyViewedLocal,
  removeRecentSearchLocal,
  saveRecentSearchesLocal,
  saveStructuredAddressLocal,
  setStoredCurrentRider,
  setStoredCurrentUser,
  syncFirebaseCustomerLocal,
  updateProfileLocal,
  changePasswordLocal,
} from './store/localStore';
import {
  evaluateOrderReturnEligibility,
  subscribeGlobalReturnPolicy,
} from './services/returnPolicyService';
import {
  raiseCustomerReturnDispute,
  submitCustomerReturnRequest,
  subscribeCustomerReturnRequests,
} from './services/returnRequestService';
import {
  AdminRecord,
  AppNotification,
  CartEntry,
  CatalogFilterState,
  CatalogSortOption,
  Category,
  CheckoutAdminSettings,
  DEFAULT_CHECKOUT_ADMIN_SETTINGS,
  DEFAULT_DELIVERY_SETTINGS,
  DEFAULT_SECURITY_SETTINGS,
  DEFAULT_STORE_SETTINGS,
  DeliveryBoy,
  DeliverySettings,
  EMPTY_CATALOG_FILTERS,
  Order,
  OrderAddressSnapshot,
  PaymentLedgerRecord,
  PaymentStatus,
  PriceDropAlert,
  Product,
  ProductQuestion,
  ProductReview,
  PromoCode,
  ReturnRequest,
  SMART_BASKET_PLUS_REQUIRED_ORDERS,
  SavedAddress,
  SecuritySettings,
  SellerDeliveryBreakdownItem,
  SellerProfile,
  StoreBannerSettings,
  StoreSettings,
  SupportTicket,
  User,
  WalletTransaction,
  WarehouseHub,
  buildWhatsAppOrderShareUrl,
  calculateProfileCompletion,
  calculatePromoDiscount,
  checkPincodeServiceability,
  evaluatePromoForCart,
  extractPincodeFromAddress,
  formatINR,
  formatSavedAddressLine,
  isPromoExpired,
  isPromoNotStarted,
  getActiveHomeBanners,
  getCartEntryKey,
  getCourierTrackingUrl,
  getDiscountPercent,
  getEffectiveMrp,
  getOrderDeliveryStage,
  getOrderStatusLabel,
  getOrderStepIndex,
  getReturnWindowInfo,
  isCategoryActive,
  isOrderCancellable,
  isProductStorefrontVisible,
  isUserAccountSuspended,
  normalizeSellerStatus,
} from './types';
import {
  isValidIndianMobile,
  isValidIndianPincodeFormat,
} from './utils/indianKycValidation';
import {
  AppLanguage,
  AppTheme,
  getLocalizedAddressLabel,
  getLocalizedCategoryName,
  getLocalizedOrderStatus,
  getStoredLanguage,
  getStoredTheme,
  saveStoredLanguage,
  saveStoredTheme,
  t,
} from './utils/i18n';
import { getRecommendedForYouProducts } from './utils/recommendations';
import {
  computeRealProductOrderCounts,
  findDidYouMeanSuggestion,
} from './utils/productSearch';

const SHOP_PAGE_SIZE = 12;

type BroadcastTargetValue = 'All Users' | 'Customers' | 'Sellers' | 'Delivery Partners';

interface AdminBroadcastRecord {
  id: string;
  title: string;
  message: string;
  target: BroadcastTargetValue;
  sentBy: string;
  createdAtLabel: string;
  createdAtMs: number;
}

const BROADCAST_TARGET_OPTIONS: ReadonlyArray<{
  label: BroadcastTargetValue;
  userId: string;
  role: string;
  badgeClass: string;
}> = [
  {
    label: 'All Users',
    userId: 'broadcast',
    role: 'all',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    label: 'Customers',
    userId: 'broadcast_customers',
    role: 'customer',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    label: 'Sellers',
    userId: 'broadcast_sellers',
    role: 'seller',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  {
    label: 'Delivery Partners',
    userId: 'broadcast_riders',
    role: 'rider',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
];

const BROADCAST_USER_IDS = BROADCAST_TARGET_OPTIONS.map((opt) => opt.userId);

function resolveBroadcastTargetLabel(
  userId?: unknown,
  targetAudience?: unknown
): BroadcastTargetValue {
  if (
    targetAudience === 'All Users' ||
    targetAudience === 'Customers' ||
    targetAudience === 'Sellers' ||
    targetAudience === 'Delivery Partners'
  ) {
    return targetAudience;
  }
  const matched = BROADCAST_TARGET_OPTIONS.find((opt) => opt.userId === userId);
  return matched ? matched.label : 'All Users';
}

function getBroadcastTimestampMs(data: Record<string, unknown>): number {
  if (typeof data.createdAtMs === 'number' && Number.isFinite(data.createdAtMs)) {
    return data.createdAtMs;
  }
  const ts = data.createdAt as { toMillis?: () => number } | null | undefined;
  if (ts && typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  if (typeof data.created_at === 'string') {
    const parsed = Date.parse(data.created_at);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

const AdminBroadcastComposer: React.FC<{ adminName?: string }> = ({ adminName }) => {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [target, setTarget] = useState<BroadcastTargetValue>('All Users');
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [broadcasts, setBroadcasts] = useState<AdminBroadcastRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setLoadingList(true);
    const q = query(
      collection(db, 'notifications'),
      where('userId', 'in', BROADCAST_USER_IDS)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: AdminBroadcastRecord[] = snapshot.docs
          .map((snap) => {
            const data = snap.data() as Record<string, unknown>;
            const createdAtMs = getBroadcastTimestampMs(data);
            return {
              id: snap.id,
              title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : 'Announcement',
              message: typeof data.message === 'string' ? data.message : '',
              target: resolveBroadcastTargetLabel(data.userId, data.targetAudience),
              sentBy:
                typeof data.sentBy === 'string' && data.sentBy.trim()
                  ? data.sentBy.trim()
                  : 'Admin',
              createdAtMs,
              createdAtLabel: createdAtMs
                ? new Date(createdAtMs).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'Just now',
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);

        setBroadcasts(items);
        setLoadingList(false);
      },
      (err) => {
        setLoadingList(false);
        setStatusMessage({
          type: 'error',
          text: getFirestoreErrorMessage(err),
        });
      }
    );

    return () => unsubscribe();
  }, []);

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanMessage = message.trim();

    if (!cleanTitle || !cleanMessage) {
      setStatusMessage({
        type: 'error',
        text: 'Please enter both a broadcast title and message.',
      });
      return;
    }

    const selectedTarget =
      BROADCAST_TARGET_OPTIONS.find((opt) => opt.label === target) ||
      BROADCAST_TARGET_OPTIONS[0];

    setSending(true);
    setStatusMessage(null);
    try {
      const nowMs = Date.now();
      await addDoc(collection(db, 'notifications'), {
        userId: selectedTarget.userId,
        title: cleanTitle.slice(0, 120),
        message: cleanMessage.slice(0, 1000),
        type: 'broadcast',
        category: 'broadcast',
        targetAudience: selectedTarget.label,
        targetRole: selectedTarget.role,
        recipientRole: selectedTarget.role,
        sentBy: adminName?.trim() || 'Smart Basket Admin',
        sentByEmail: auth.currentUser?.email || '',
        read: false,
        isRead: false,
        readCount: 0,
        created_at: new Date(nowMs).toISOString(),
        createdAt: serverTimestamp(),
        createdAtMs: nowMs,
      });

      setTitle('');
      setMessage('');
      setTarget('All Users');
      setStatusMessage({
        type: 'success',
        text: `Broadcast sent to ${selectedTarget.label}.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: getFirestoreErrorMessage(err),
      });
    } finally {
      setSending(false);
    }
  };

  const handleDeleteBroadcast = async (broadcastId: string) => {
    setDeletingId(broadcastId);
    setStatusMessage(null);
    try {
      await deleteDoc(doc(db, 'notifications', broadcastId));
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: getFirestoreErrorMessage(err),
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section
      aria-label="Broadcast Composer"
      className="max-w-6xl mx-auto px-4 sm:px-6 pb-10 pt-2 select-text"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
              Broadcast Composer
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Publish announcements to Firestore for customers, sellers, delivery partners, or everyone.
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg">
            {broadcasts.length} Sent
          </span>
        </div>

        <form onSubmit={handleSendBroadcast} className="p-5 space-y-4">
          {statusMessage && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold border ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border-rose-200'
              }`}
            >
              {statusMessage.text}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label
                htmlFor="admin-broadcast-title"
                className="block text-xs font-bold text-slate-700 mb-1.5"
              >
                Title
              </label>
              <input
                id="admin-broadcast-title"
                type="text"
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Enter announcement title"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                required
              />
            </div>

            <div>
              <label
                htmlFor="admin-broadcast-target"
                className="block text-xs font-bold text-slate-700 mb-1.5"
              >
                Target Audience
              </label>
              <select
                id="admin-broadcast-target"
                value={target}
                onChange={(e) => setTarget(e.target.value as BroadcastTargetValue)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                {BROADCAST_TARGET_OPTIONS.map((opt) => (
                  <option key={opt.userId} value={opt.label}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="admin-broadcast-message"
                className="block text-xs font-bold text-slate-700"
              >
                Message
              </label>
              <span className="text-[11px] text-slate-400">{message.length}/1000</span>
            </div>
            <textarea
              id="admin-broadcast-message"
              rows={3}
              maxLength={1000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your announcement message..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100 resize-y"
              required
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sending || !title.trim() || !message.trim()}
              className="inline-flex items-center justify-center rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {sending ? 'Sending...' : 'Send Broadcast'}
            </button>
          </div>
        </form>

        <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-4">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-3">
            Sent Broadcasts
          </h3>

          {loadingList ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              Loading sent broadcasts...
            </p>
          ) : broadcasts.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              No broadcasts sent yet.
            </p>
          ) : (
            <div className="space-y-3">
              {broadcasts.map((item) => {
                const targetStyle =
                  BROADCAST_TARGET_OPTIONS.find((opt) => opt.label === item.target)?.badgeClass ||
                  'bg-slate-100 text-slate-700 border-slate-200';
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-slate-900 break-words">
                            {item.title}
                          </h4>
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${targetStyle}`}
                          >
                            {item.target}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs sm:text-sm text-slate-700 whitespace-pre-wrap break-words">
                          {item.message}
                        </p>
                        <p className="mt-2 text-[11px] text-slate-400">
                          Sent by {item.sentBy} · {item.createdAtLabel}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => handleDeleteBroadcast(item.id)}
                        className="text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2.5 py-1 rounded-lg disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {deletingId === item.id ? 'Removing...' : 'Delete'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

type LegalPolicyKey = 'privacy' | 'terms' | 'refund' | 'contact';

// Razorpay publishable keyId is provided exclusively by backend Cloud Functions (`createCheckoutOrder` / `retryOrderPayment`).
// Secret keys (`RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET`) are NEVER stored or accessed on the client.
const ONBOARDED_STORAGE_KEY = 'smart_basket_onboarded';
const DEFAULT_DELIVERY_PINCODE = '100001';
const DEFAULT_DELIVERY_LABEL = 'Your City & Local Delivery Zones';

interface RazorpayCheckoutInstance {
  open: () => void;
  on?: (event: string, cb: (payload: Record<string, unknown>) => void) => void;
}

type RazorpayCheckoutConstructor = new (opts: Record<string, unknown>) => RazorpayCheckoutInstance;

function getWindowRazorpay(): RazorpayCheckoutConstructor | null {
  const ctor = (window as unknown as { Razorpay?: RazorpayCheckoutConstructor }).Razorpay;
  return typeof ctor === 'function' ? ctor : null;
}

async function ensureRazorpaySdkLoaded(): Promise<RazorpayCheckoutConstructor | null> {
  const existing = getWindowRazorpay();
  if (existing) return existing;

  return new Promise((resolve) => {
    const scriptId = 'smart-basket-razorpay-sdk';
    const existingScript = document.getElementById(scriptId) as HTMLScriptElement | null;
    let settled = false;
    const finish = (ctor: RazorpayCheckoutConstructor | null) => {
      if (settled) return;
      settled = true;
      resolve(ctor);
    };

    const timer = window.setTimeout(() => {
      finish(getWindowRazorpay());
    }, 8000);

    if (existingScript) {
      existingScript.addEventListener('load', () => {
        window.clearTimeout(timer);
        finish(getWindowRazorpay());
      });
      existingScript.addEventListener('error', () => {
        window.clearTimeout(timer);
        finish(null);
      });
      return;
    }

    const script = document.createElement('script');
    script.id = scriptId;
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => {
      window.clearTimeout(timer);
      finish(getWindowRazorpay());
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      finish(null);
    };
    document.head.appendChild(script);
  });
}

function generateCheckoutIdempotencyKey(uid: string): string {
  const cleanUid = (uid || 'guest').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'guest';
  const rand = Math.random().toString(36).slice(2, 8);
  return `sb_idem_${cleanUid}_${Date.now()}_${rand}`;
}

type UserPage = 'home' | 'categories' | 'shop' | 'detail' | 'wishlist' | 'cart' | 'checkout' | 'order_confirmed' | 'orders' | 'order_detail' | 'profile' | 'login';

const HOME_CATEGORY_STRIP_ITEMS: {
  key: string;
  label: string;
  icon: string;
  tileBg: string;
  activeBg: string;
  iconColor: string;
  matchKeywords: string[];
  fallbackCatIds: number[];
}[] = [
  {
    key: 'all',
    label: 'All',
    icon: 'fa-border-all',
    tileBg: 'bg-blue-50/90 border-blue-200/70',
    activeBg: 'bg-[#2874F0] border-[#2874F0]',
    iconColor: 'text-[#2874F0]',
    matchKeywords: [],
    fallbackCatIds: [],
  },
  {
    key: 'grocery',
    label: 'Grocery',
    icon: 'fa-basket-shopping',
    tileBg: 'bg-emerald-50/90 border-emerald-200/70',
    activeBg: 'bg-[#2874F0] border-[#2874F0]',
    iconColor: 'text-[#2E7D32]',
    matchKeywords: ['grocery', 'food', 'pantry', 'staple'],
    fallbackCatIds: [6],
  },
  {
    key: 'mobiles',
    label: 'Mobiles',
    icon: 'fa-mobile-screen-button',
    tileBg: 'bg-sky-50/90 border-sky-200/70',
    activeBg: 'bg-[#2874F0] border-[#2874F0]',
    iconColor: 'text-[#2874F0]',
    matchKeywords: ['mobile', 'phone', 'smartphone'],
    fallbackCatIds: [1],
  },
  {
    key: 'fashion',
    label: 'Fashion',
    icon: 'fa-shirt',
    tileBg: 'bg-pink-50/90 border-pink-200/70',
    activeBg: 'bg-[#2874F0] border-[#2874F0]',
    iconColor: 'text-pink-600',
    matchKeywords: ['fashion', 'clothing', 'apparel', 'shoes', 'footwear'],
    fallbackCatIds: [2],
  },
  {
    key: 'electronics',
    label: 'Electronics',
    icon: 'fa-laptop',
    tileBg: 'bg-indigo-50/90 border-indigo-200/70',
    activeBg: 'bg-[#2874F0] border-[#2874F0]',
    iconColor: 'text-indigo-600',
    matchKeywords: ['electronic', 'audio', 'laptop', 'tech', 'gadget'],
    fallbackCatIds: [3],
  },
  {
    key: 'home',
    label: 'Home',
    icon: 'fa-couch',
    tileBg: 'bg-amber-50/90 border-amber-200/70',
    activeBg: 'bg-[#2874F0] border-[#2874F0]',
    iconColor: 'text-amber-700',
    matchKeywords: ['home', 'kitchen', 'appliance', 'living', 'furniture'],
    fallbackCatIds: [4],
  },
  {
    key: 'beauty',
    label: 'Beauty',
    icon: 'fa-spray-can-sparkles',
    tileBg: 'bg-purple-50/90 border-purple-200/70',
    activeBg: 'bg-[#2874F0] border-[#2874F0]',
    iconColor: 'text-purple-600',
    matchKeywords: ['beauty', 'skincare', 'care', 'cosmetic'],
    fallbackCatIds: [5],
  },
];

interface ModalConfig {
  open: boolean;
  title: string;
  message: string;
  type: 'info' | 'success' | 'error';
  confirmText: string;
  onConfirm?: () => void;
}

export default function App() {
  const [mode, setMode] = useState<'user' | 'admin' | 'seller' | 'rider'>('user');
  const [riderInitialView, setRiderInitialView] = useState<'login' | 'register'>('login');
  const [currentRider, setCurrentRider] = useState<DeliveryBoy | null>(() => getStoredCurrentRider());
  const [riderToast, setRiderToast] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [page, setPage] = useState<UserPage>('home');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Verified Firebase Admin status (live from Firestore admins collection or users/{uid}.role === 'admin')
  const [isVerifiedAdmin, setIsVerifiedAdmin] = useState(false);
  const [verifiedAdminRecord, setVerifiedAdminRecord] = useState<AdminRecord | null>(null);
  const logoTapTimestampsRef = useRef<number[]>([]);

  // Real-time Firestore data (localStorage used strictly as temporary offline fallback cache)
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [publicSellers, setPublicSellers] = useState<PublicSellerDirectoryItem[]>(() =>
    getStoredSellersLocal().map((s) => ({
      id: s.id,
      uid: s.uid,
      docId: s.docId || s.uid || s.id,
      storeName: s.storeName,
      city: s.city,
      shopLogo: s.shopLogo,
      productCategories: s.productCategories,
      status: normalizeSellerStatus(s.status),
      updatedAt: s.updatedAt,
    }))
  );
  const [orders, setOrders] = useState<Order[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(() => getStoreSettingsLocal() || DEFAULT_STORE_SETTINGS);

  // Bilingual Language (EN/HI), Dark/Light Theme, Live Notifications, Live Chat, AI Assistant & Account 2FA
  const [lang, setLang] = useState<AppLanguage>(() => getStoredLanguage());
  const [theme, setTheme] = useState<AppTheme>(() => getStoredTheme());
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [adminAlerts, setAdminAlerts] = useState<AppNotification[]>([]);
  const [liveChatOpen, setLiveChatOpen] = useState<boolean>(false);
  const [aiAssistantOpen, setAiAssistantOpen] = useState<boolean>(false);
  const [helpSheetOpen, setHelpSheetOpen] = useState<boolean>(false);
  const [supportModuleOpen, setSupportModuleOpen] = useState<boolean>(false);
  const [twoFactorPrompt, setTwoFactorPrompt] = useState<{
    title: string;
    subtitle?: string;
    onVerified: () => void;
  } | null>(null);

  // Apply Dark/Light theme class on document root
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark');
    }
  }, [theme]);

  // Sync per-user persisted language & theme preferences when signed-in user changes
  useEffect(() => {
    const userKey = currentUser?.uid || currentUser?.docId || (currentUser ? String(currentUser.id) : undefined);
    const resolvedLang = currentUser?.preferredLanguage || getStoredLanguage(userKey);
    const resolvedTheme = currentUser?.preferredTheme || getStoredTheme(userKey);
    setLang(resolvedLang);
    setTheme(resolvedTheme);
    saveStoredLanguage(resolvedLang, userKey);
    saveStoredTheme(resolvedTheme, userKey);
  }, [currentUser?.uid, currentUser?.preferredLanguage, currentUser?.preferredTheme]);

  const handleChangeLanguage = (nextLang: AppLanguage) => {
    const userKey = currentUser?.uid || currentUser?.docId || (currentUser ? String(currentUser.id) : undefined);
    setLang(nextLang);
    saveStoredLanguage(nextLang, userKey);
    if (currentUser?.uid) {
      void updateUserSecurityPreferencesFirestore(currentUser.uid, { preferredLanguage: nextLang });
    }
  };

  const handleChangeTheme = (nextTheme: AppTheme) => {
    const userKey = currentUser?.uid || currentUser?.docId || (currentUser ? String(currentUser.id) : undefined);
    setTheme(nextTheme);
    saveStoredTheme(nextTheme, userKey);
    if (currentUser?.uid) {
      void updateUserSecurityPreferencesFirestore(currentUser.uid, { preferredTheme: nextTheme });
    }
  };

  const handleToggleAccount2FA = () => {
    if (!currentUser) return;
    const uid = currentUser.uid || auth.currentUser?.uid || '';
    const email = currentUser.email || auth.currentUser?.email || '';
    if (!uid || !email) {
      showRiderToast('Sign in with a verified Firebase account to manage 2FA.', 'info');
      return;
    }
    const nextEnabled = !Boolean(currentUser.twoFactorEnabled);
    setTwoFactorPrompt({
      title: nextEnabled ? 'Enable Two-Factor Auth (2FA)' : 'Disable Two-Factor Auth (2FA)',
      subtitle: nextEnabled
        ? 'Verify your 6-digit code to protect password changes and sensitive account actions.'
        : 'Confirm your 6-digit code before turning off Two-Factor Authentication.',
      onVerified: async () => {
        const res = await updateUserSecurityPreferencesFirestore(uid, {
          twoFactorEnabled: nextEnabled,
        });
        if (res.success) {
          setCurrentUser((prev) => (prev ? { ...prev, twoFactorEnabled: nextEnabled } : prev));
          showRiderToast(
            nextEnabled ? 'Two-Factor Authentication (2FA) enabled.' : 'Two-Factor Authentication (2FA) turned off.',
            'success'
          );
        } else {
          showRiderToast(res.message, 'error');
        }
      },
    });
  };

  // Admin-Controlled Store Banner (Firestore settings/banner) & Home Category Filter
  const [storeBanner, setStoreBanner] = useState<StoreBannerSettings | null>(() => getStoreBannerLocal());
  const [activeBannerIdx, setActiveBannerIdx] = useState(0);
  const [failedBannerIds, setFailedBannerIds] = useState<Record<string, boolean>>({});
  const [homeCategoryKey, setHomeCategoryKey] = useState<string>('all');
  const [productsLoaded, setProductsLoaded] = useState(false);

  const activeHomeBanners = useMemo(() => getActiveHomeBanners(storeBanner), [storeBanner]);

  useEffect(() => {
    setActiveBannerIdx(0);
    setFailedBannerIds({});
  }, [storeBanner?.updatedAt, activeHomeBanners.length]);

  useEffect(() => {
    if (activeHomeBanners.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveBannerIdx((prev) => (prev + 1) % activeHomeBanners.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [activeHomeBanners.length]);

  // Catalog Filters & Live Search
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCatId, setFilterCatId] = useState<number>(0);
  const [maxPrice, setMaxPrice] = useState<number>(0);
  const [sortBy, setSortBy] = useState<CatalogSortOption>('relevance');
  const [catalogFilters, setCatalogFilters] = useState<CatalogFilterState>(EMPTY_CATALOG_FILTERS);
  const [shopVisibleCount, setShopVisibleCount] = useState<number>(SHOP_PAGE_SIZE);

  // Per-User Recent Search History (users/{uid} + localStorage)
  const activeSearchUserScope = currentUser?.uid || currentUser?.docId || '';
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    getRecentSearchesLocal(currentUser?.uid || currentUser?.docId || '')
  );

  // Product Detail, Wishlist & Pincode Estimator
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null);
  const [wishlistIds, setWishlistIds] = useState<number[]>(() => getWishlistIdsLocal());
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<number[]>(() => getRecentlyViewedIdsLocal());
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [walletTransactions, setWalletTransactions] = useState<WalletTransaction[]>([]);
  const [userPayments, setUserPayments] = useState<PaymentLedgerRecord[]>([]);
  const [priceAlerts, setPriceAlerts] = useState<PriceDropAlert[]>([]);
  const [useSmartCoins, setUseSmartCoins] = useState(false);
  const [deliveryPincode, setDeliveryPincode] = useState<string>(() => {
    const saved = getSavedAddressLocal();
    return saved?.pincode || DEFAULT_DELIVERY_PINCODE;
  });
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ONBOARDED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [firebaseAuthResolved, setFirebaseAuthResolved] = useState<boolean>(() =>
    Boolean(auth.currentUser || currentUser)
  );

  // Cart, Saved for Later, Abandoned Cart Reminder, Delivery Rules, Real Promo Codes, Multiple Saved Addresses, Verified Reviews, Q&A & Support
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [savedForLater, setSavedForLater] = useState<CartEntry[]>(() => getSavedForLaterLocal());
  const [showAbandonedCartBanner, setShowAbandonedCartBanner] = useState(false);
  const [abandonedCartDismissed, setAbandonedCartDismissed] = useState(false);
  const cartSessionHydratedRef = useRef(false);
  const previousPageRef = useRef<UserPage>('home');
  const [cartTab, setCartTab] = useState<'smart-basket' | 'grocery'>('smart-basket');
  const [discountsExpanded, setDiscountsExpanded] = useState(true);
  const [deliverySettings, setDeliverySettings] = useState<DeliverySettings>(() =>
    getDeliverySettingsLocal() || DEFAULT_DELIVERY_SETTINGS
  );
  const [checkoutAdminSettings, setCheckoutAdminSettings] = useState<CheckoutAdminSettings>(
    DEFAULT_CHECKOUT_ADMIN_SETTINGS
  );
  const [selectedDeliveryMethodId, setSelectedDeliveryMethodId] = useState<string>(
    DEFAULT_CHECKOUT_ADMIN_SETTINGS.deliveryMethods[0]?.id || 'standard'
  );
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
  const [allReviews, setAllReviews] = useState<ProductReview[]>(() => getReviewsLocal());
  const [productQuestions, setProductQuestions] = useState<ProductQuestion[]>(() =>
    getProductQuestionsLocal()
  );
  const [customerTickets, setCustomerTickets] = useState<SupportTicket[]>(() =>
    getSupportTicketsLocal()
  );
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [helpCenterOpen, setHelpCenterOpen] = useState(false);
  const [helpCenterOrderId, setHelpCenterOrderId] = useState<number | null>(null);
  const [appliedCouponCode, setAppliedCouponCode] = useState('');
  const [couponModalOpen, setCouponModalOpen] = useState(false);
  const [couponDraft, setCouponDraft] = useState('');
  const [couponError, setCouponError] = useState('');

  // Multi-Address Book
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>(() => getSavedAddressesLocal());
  const [selectedAddressId, setSelectedAddressId] = useState<string>(
    () => getSavedAddressLocal()?.id || ''
  );
  const [addressBookOpen, setAddressBookOpen] = useState(false);
  const [addressBookMode, setAddressBookMode] = useState<'manage' | 'select'>('select');
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [savedAddress, setSavedAddress] = useState<SavedAddress | null>(() => getSavedAddressLocal());
  const [addrName, setAddrName] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrHouseStreet, setAddrHouseStreet] = useState('');
  const [addrArea, setAddrArea] = useState('');
  const [addrCity, setAddrCity] = useState('');
  const [addrState, setAddrState] = useState('');
  const [addrPincode, setAddrPincode] = useState('');
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [gpsSuccess, setGpsSuccess] = useState('');

  // Verified Review & Tax Invoice Modals
  const [reviewModalTarget, setReviewModalTarget] = useState<{
    product: Product;
    order: Order;
    existing?: ProductReview | null;
  } | null>(null);
  const [invoiceModalOrder, setInvoiceModalOrder] = useState<Order | null>(null);

  // Customer Email/Password, Phone OTP & Google Auth
  const [authTab, setAuthTab] = useState<'login' | 'signup'>('login');
  const [loginMethod, setLoginMethod] = useState<'email' | 'phone'>('email');
  const [authName, setAuthName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [acceptedSignupTerms, setAcceptedSignupTerms] = useState(false);
  const [duplicateAccountNotice, setDuplicateAccountNotice] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const isAuthActionInFlightRef = useRef(false);

  // Forgot Password (Real Firebase sendPasswordResetEmail)
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [forgotPasswordEmail, setForgotPasswordEmail] = useState('');
  const [forgotPasswordBusy, setForgotPasswordBusy] = useState(false);
  const [forgotPasswordFeedback, setForgotPasswordFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Real Firebase Phone OTP Login (only when enabled in Firebase Auth; never simulated)
  const [phoneOtpNumber, setPhoneOtpNumber] = useState('');
  const [phoneOtpCode, setPhoneOtpCode] = useState('');
  const [phoneOtpStep, setPhoneOtpStep] = useState<'phone' | 'verify'>('phone');
  const [phoneOtpCooldown, setPhoneOtpCooldown] = useState(0);
  const [phoneOtpInfo, setPhoneOtpInfo] = useState('');
  const phoneConfirmationRef = useRef<ConfirmationResult | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

  // Security Settings & Warehouse Hubs (for real PIN code serviceability & blocked pincodes)
  const [securitySettings, setSecuritySettings] = useState<SecuritySettings>(DEFAULT_SECURITY_SETTINGS);
  const [warehouses, setWarehouses] = useState<WarehouseHub[]>([]);

  // Account Deletion Compliance Request Modal
  const [deleteAccountModalOpen, setDeleteAccountModalOpen] = useState(false);
  const [deleteAccountReason, setDeleteAccountReason] = useState('');
  const [deleteAccountConfirmed, setDeleteAccountConfirmed] = useState(false);
  const [deleteAccountBusy, setDeleteAccountBusy] = useState(false);

  // Checkout Form
  const [checkoutName, setCheckoutName] = useState(() => getSavedAddressLocal()?.name || '');
  const [checkoutPhone, setCheckoutPhone] = useState(() => getSavedAddressLocal()?.phone || '');
  const [checkoutAddress, setCheckoutAddress] = useState(() => {
    const saved = getSavedAddressLocal();
    if (!saved) return '';
    return formatSavedAddressLine(saved);
  });
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'Card / NetBanking' | 'Cash on Delivery'>('Cash on Delivery');
  const [isCheckoutProcessing, setIsCheckoutProcessing] = useState(false);
  const [isRetryingExistingOrder, setIsRetryingExistingOrder] = useState(false);
  const checkoutLockRef = useRef(false);
  const customerActionLockRef = useRef(false);
  const [sellerDashboardReady, setSellerDashboardReady] = useState(false);
  const activeIdempotencyKeyRef = useRef<string | null>(null);
  const activeCheckoutFingerprintRef = useRef<string | null>(null);
  const [razorpayGatewayStatus, setRazorpayGatewayStatus] = useState<{
    checked: boolean;
    checking: boolean;
    configured: boolean;
    mode: 'live' | 'test' | 'unconfigured' | 'unavailable';
    reason?: string;
  }>({
    checked: false,
    checking: false,
    configured: false,
    mode: 'unconfigured',
  });
  const [pendingRetryOrder, setPendingRetryOrder] = useState<{
    fingerprint: string;
    orderDocId: string;
    orderNumericId?: number;
    orderNumber?: string;
    razorpayOrderId: string;
    amount: number;
    amountInr: number;
    currency: string;
    keyId: string;
    paymentMethod: 'UPI' | 'Card / NetBanking';
    status: 'PENDING_PAYMENT' | 'FAILED';
    lastError?: string;
    lastFailedPaymentId?: string;
  } | null>(null);
  const [checkoutPaymentBanner, setCheckoutPaymentBanner] = useState<{
    type: 'success' | 'failed' | 'cancelled';
    title: string;
    message: string;
    paymentId?: string;
    orderDocId?: string;
    orderNumericId?: number;
    orderNumber?: string;
    canRetry?: boolean;
  } | null>(null);
  
  // Orders View, Order Details, Cancel & 7-Day Return Request Modals
  const [orderTab, setOrderTab] = useState<'active' | 'history'>('active');
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [expandedOrderIds, setExpandedOrderIds] = useState<number[]>([]);
  const [copiedTrackingOrderId, setCopiedTrackingOrderId] = useState<number | null>(null);
  const [copiedOtpOrderId, setCopiedOtpOrderId] = useState<number | null>(null);
  const [cancelModalOrder, setCancelModalOrder] = useState<Order | null>(null);
  const [returnModalOrder, setReturnModalOrder] = useState<Order | null>(null);
  const [customerReturnRequests, setCustomerReturnRequests] = useState<ReturnRequest[]>([]);
  const [activeLegalPolicy, setActiveLegalPolicy] = useState<LegalPolicyKey | null>(null);
  const [supportEmailCopied, setSupportEmailCopied] = useState(false);

  // Profile Forms
  const [profName, setProfName] = useState('');
  const [profPhone, setProfPhone] = useState('');
  const [profEmail, setProfEmail] = useState('');
  const [profAddress, setProfAddress] = useState('');
  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');

  // Loader & Modal
  const [loader, setLoader] = useState<{ open: boolean; text: string }>({ open: false, text: 'Please wait...' });
  const [modal, setModal] = useState<ModalConfig>({
    open: false,
    title: 'Notice',
    message: '',
    type: 'info',
    confirmText: 'OK',
  });

  const showLoader = useCallback((text = 'Please wait...') => setLoader({ open: true, text }), []);
  const hideLoader = useCallback(() => setLoader((prev) => ({ ...prev, open: false })), []);
  const showModal = useCallback(
    (opts: { title: string; message: string; type?: 'info' | 'success' | 'error'; onConfirm?: () => void; confirmText?: string }) => {
      setModal({
        open: true,
        title: opts.title,
        message: opts.message,
        type: opts.type || 'info',
        confirmText: opts.confirmText || 'OK',
        onConfirm: opts.onConfirm,
      });
    },
    []
  );

  const showRiderToast = useCallback((text: string, type: 'success' | 'error' | 'info' = 'info') => {
    setRiderToast({ text, type });
    window.setTimeout(() => {
      setRiderToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  const openRiderPortal = useCallback((view: 'login' | 'register') => {
    setRiderInitialView(view);
    if (view === 'register') {
      setCurrentRider(null);
      setStoredCurrentRider(null);
    }
    setSidebarOpen(false);
    setMode('rider');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleCopyDeliveryOtp = useCallback((orderId: number, otp: string) => {
    if (!otp) return;
    navigator.clipboard?.writeText(otp).catch(() => {});
    setCopiedOtpOrderId(orderId);
    window.setTimeout(() => {
      setCopiedOtpOrderId((prev) => (prev === orderId ? null : prev));
    }, 2000);
  }, []);

  const refreshLocalSession = useCallback(() => {
    const data = getBootstrapData();
    setPublicSellers(
      getStoredSellersLocal().map((s) => ({
        id: s.id,
        uid: s.uid,
        docId: s.docId || s.uid || s.id,
        storeName: s.storeName,
        city: s.city,
        shopLogo: s.shopLogo,
        productCategories: s.productCategories,
        status: normalizeSellerStatus(s.status),
        updatedAt: s.updatedAt,
      }))
    );
    setCart(data.cart);
    setCurrentUser(data.currentUser);
  }, []);

  const canAccessAdminPortal = useMemo(() => {
    const fbUser = auth.currentUser;
    const fbUid = (fbUser?.uid || '').trim();
    const fbEmail = (fbUser?.email || '').trim().toLowerCase();
    // Require an active Firebase Authentication session (never trust unauthenticated local cache)
    if (!fbUid) return false;
    if (fbEmail === PRIMARY_STORE_OWNER_EMAIL) return true;
    return Boolean(isVerifiedAdmin && verifiedAdminRecord?.active !== false);
  }, [currentUser?.uid, currentUser?.email, isVerifiedAdmin, verifiedAdminRecord]);

  const requestAdminAccess = useCallback(() => {
    if (!canAccessAdminPortal) return;
    setSidebarOpen(false);
    setMode('admin');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [canAccessAdminPortal]);

  const loadBootstrap = useCallback(() => {
    const data = getBootstrapData();
    setCategories(data.categories);
    // Strict live catalog rule: products hydrate exclusively from Firebase Firestore
    setProducts([]);
    setOrders([]);
    setUsers(data.users);
    setCart(data.cart);
    if (data.cart.length > 0) {
      setShowAbandonedCartBanner(true);
    }
    setCurrentUser(data.currentUser);
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  // Show abandoned cart reminder when returning to Home after leaving cart/checkout without completing purchase
  useEffect(() => {
    const prev = previousPageRef.current;
    if (page === 'home' && (prev === 'cart' || prev === 'checkout') && cart.length > 0) {
      setShowAbandonedCartBanner(true);
    }
    previousPageRef.current = page;
  }, [page, cart.length]);

  // Real-time Firestore sync for categories, sellers, delivery, banner, store settings, promos, reviews & Q&A
  useEffect(() => {
    const unsubCategories = subscribeCategoriesFirestore((list) => {
      setCategories(list);
    });
    const unsubSellers = subscribePublicSellersFirestore((list) => {
      setPublicSellers(list);
    });
    const unsubDelivery = subscribeDeliverySettingsFirestore((settings) => {
      setDeliverySettings(settings);
    });
    const unsubCheckoutAdmin = subscribeCheckoutAdminSettingsFirestore((settings) => {
      setCheckoutAdminSettings(settings);
    });
    const unsubBanner = subscribeStoreBannerFirestore((banner) => {
      setStoreBanner(banner);
      setFailedBannerIds({});
    });
    const unsubStoreSettings = subscribeStoreSettingsFirestore((settings) => {
      setStoreSettings(settings);
    });
    const unsubPromos = subscribePromoCodesFirestore((promos) => {
      setPromoCodes(promos);
    });
    const unsubReviews = subscribeProductReviewsFirestore((reviews) => {
      setAllReviews(reviews);
    });
    const unsubQuestions = subscribeProductQuestionsFirestore((questions) => {
      setProductQuestions(questions);
    });
    const unsubSecurity = subscribeSecuritySettingsFirestore((settings) => {
      setSecuritySettings(settings);
    });
    const unsubWarehouses = subscribeWarehousesFirestore((list) => {
      setWarehouses(list);
    });
    return () => {
      unsubCategories();
      unsubSellers();
      unsubDelivery();
      unsubCheckoutAdmin();
      unsubBanner();
      unsubStoreSettings();
      unsubPromos();
      unsubReviews();
      unsubQuestions();
      unsubSecurity();
      unsubWarehouses();
    };
  }, []);

  // Role-scoped real-time products sync: public storefront queries strictly approved products; admins see all; sellers also see their own
  useEffect(() => {
    const unsubProducts = subscribeProductsFirestore(
      (list) => {
        setProducts(list);
        setProductsLoaded(true);
      },
      (errMsg) => {
        setProductsLoaded(true);
        showModal({ title: 'Catalog Sync Notice', message: errMsg, type: 'error' });
      },
      {
        includeUnapproved: isVerifiedAdmin,
        sellerUid: currentUser?.uid || undefined,
      }
    );
    return () => {
      unsubProducts();
    };
  }, [isVerifiedAdmin, currentUser?.uid, showModal]);

  const extraServiceablePincodes = useMemo(
    () =>
      warehouses
        .filter((w) => w.active !== false && w.pincode)
        .map((w) => String(w.pincode).replace(/\D/g, '').slice(0, 6))
        .filter((p) => p.length === 6),
    [warehouses]
  );

  const profileCompletion = useMemo(
    () => calculateProfileCompletion(currentUser, savedAddresses),
    [currentUser, savedAddresses]
  );

  const checkoutPincodeServiceability = useMemo(() => {
    const activePin =
      savedAddress?.pincode ||
      extractPincodeFromAddress(checkoutAddress) ||
      deliveryPincode;
    return checkPincodeServiceability(activePin, {
      extraServiceablePincodes,
      blockedPincodes: securitySettings.blockedPincodes,
    });
  }, [savedAddress?.pincode, checkoutAddress, deliveryPincode, extraServiceablePincodes, securitySettings.blockedPincodes]);

  // Real-time Firestore sync for signed-in customer's cart, wishlist, saved addresses, orders, tickets & Admin RBAC role
  const activeCustomerUid = currentUser?.uid || auth.currentUser?.uid || '';
  const activeCustomerEmail = currentUser?.email || auth.currentUser?.email || '';
  const activeCustomerPhoneNumber =
    auth.currentUser?.phoneNumber || currentUser?.phoneNumber || currentUser?.phone || '';
  const activeCustomerPhone = currentUser?.phone || auth.currentUser?.phoneNumber || '';
  const activeCustomerNumericId = currentUser?.id ?? null;

  useEffect(() => {
    const unsubAdminRole = subscribeAdminStatusFirestore(
      activeCustomerUid || undefined,
      activeCustomerEmail || undefined,
      (isAdmin, rec) => {
        setIsVerifiedAdmin(isAdmin);
        setVerifiedAdminRecord(rec);
      }
    );
    const unsubCart = subscribeUserCartFirestore(
      activeCustomerUid || undefined,
      ({ cart: syncedCart, savedForLater: syncedSaved }) => {
        setCart(syncedCart);
        setSavedForLater(syncedSaved);
        if (syncedCart.length === 0) {
          setShowAbandonedCartBanner(false);
        } else if (!cartSessionHydratedRef.current) {
          setShowAbandonedCartBanner(true);
        }
        cartSessionHydratedRef.current = true;
      }
    );
    const unsubWishlist = subscribeUserWishlistFirestore(activeCustomerUid || undefined, (ids) => {
      setWishlistIds(ids);
    });
    const unsubAddresses = subscribeUserAddressesFirestore(activeCustomerUid || undefined, (addrs) => {
      setSavedAddresses(addrs);
      if (addrs.length > 0) {
        const active =
          addrs.find((a) => a.id === selectedAddressId) ||
          addrs.find((a) => a.isDefault) ||
          addrs[0];
        if (active) {
          setSelectedAddressId(active.id);
          setSavedAddress(active);
          if (active.pincode) setDeliveryPincode(active.pincode);
        }
      }
    });

    const unsubNotifications = subscribeUserNotificationsFirestore(activeCustomerUid, (notifs) => {
      setNotifications(notifs);
    });

    const hasUserIdentity = Boolean(
      activeCustomerUid || activeCustomerEmail || activeCustomerPhoneNumber || activeCustomerPhone
    );

    const customerNotifKey =
      activeCustomerUid ||
      activeCustomerEmail ||
      activeCustomerPhoneNumber ||
      (activeCustomerNumericId ? String(activeCustomerNumericId) : '');

    const unsubOrders = hasUserIdentity
      ? subscribeCustomerOrdersFirestore(
          {
            uid: activeCustomerUid,
            numericId: activeCustomerNumericId,
            email: activeCustomerEmail,
            phoneNumber: activeCustomerPhoneNumber,
            phone: activeCustomerPhone,
          },
          (list) => {
            setOrders(list);
            if (customerNotifKey) {
              void processCustomerOrderStatusNotifications(customerNotifKey, list, {
                uid: activeCustomerUid || undefined,
                email: activeCustomerEmail || undefined,
                numericId: activeCustomerNumericId ?? undefined,
              });
            }
          },
          (errMsg) => {
            showModal({ title: 'Orders Sync Notice', message: errMsg, type: 'error' });
          }
        )
      : (() => {
          setOrders([]);
          return () => {};
        })();

    const unsubGlobalReturnPolicy = subscribeGlobalReturnPolicy(() => {});

    const unsubReturnRequests = hasUserIdentity
      ? subscribeCustomerReturnRequests(
          {
            uid: activeCustomerUid,
            numericId: activeCustomerNumericId,
            email: activeCustomerEmail,
            phone: activeCustomerPhone,
          },
          (list) => {
            setCustomerReturnRequests(list);
          }
        )
      : (() => {
          setCustomerReturnRequests([]);
          return () => {};
        })();

    if (!activeCustomerUid) {
      setCustomerTickets([]);
      setWalletTransactions([]);
      setUserPayments([]);
      setPriceAlerts([]);
      return () => {
        unsubAdminRole();
        unsubCart();
        unsubOrders();
        unsubGlobalReturnPolicy();
        unsubReturnRequests();
        unsubWishlist();
        unsubAddresses();
        unsubNotifications();
      };
    }

    const unsubTickets = subscribeCustomerSupportTicketsFirestore(activeCustomerUid, (tickets) => {
      setCustomerTickets(tickets);
    });
    const unsubWallet = subscribeUserWalletTransactionsFirestore(activeCustomerUid, (txs) => {
      setWalletTransactions(txs);
    });
    const unsubPayments = subscribeUserPaymentsFirestore(activeCustomerUid, (list) => {
      setUserPayments(list);
    });
    const unsubPriceAlerts = subscribeUserPriceAlertsFirestore(activeCustomerUid, (alerts) => {
      setPriceAlerts(alerts);
    });
    return () => {
      unsubAdminRole();
      unsubCart();
      unsubOrders();
      unsubGlobalReturnPolicy();
      unsubReturnRequests();
      unsubTickets();
      unsubNotifications();
      unsubWallet();
      unsubPayments();
      unsubPriceAlerts();
      unsubWishlist();
      unsubAddresses();
    };
  }, [
    activeCustomerUid,
    activeCustomerEmail,
    activeCustomerPhoneNumber,
    activeCustomerPhone,
    activeCustomerNumericId,
    showModal,
  ]);

  // Real-time Admin alerts (Seller/Delivery verification requests, failed payments, escalated returns)
  useEffect(() => {
    if (!canAccessAdminPortal) {
      setAdminAlerts([]);
      return;
    }
    const unsubAdminAlerts = subscribeAdminAlertsFirestore((alerts) => {
      setAdminAlerts(alerts);
    });
    return () => {
      unsubAdminAlerts();
    };
  }, [canAccessAdminPortal]);

  const bellNotifications = useMemo(() => {
    if (!canAccessAdminPortal || adminAlerts.length === 0) {
      return notifications;
    }
    const merged = new Map<string, AppNotification>();
    notifications.forEach((n) => {
      merged.set(n.docId || n.id, n);
    });
    adminAlerts.forEach((a) => {
      merged.set(a.docId || a.id, a);
    });
    return Array.from(merged.values())
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 60);
  }, [canAccessAdminPortal, adminAlerts, notifications]);

  // Live Firestore products & Admin-controlled banner sync handle Home Screen state (no fake auto-sliding ads)

  // Handle Google redirect completion & Firebase auth state synchronization
  useEffect(() => {
    let active = true;

    const syncSignedInUser = async (fbUser: NonNullable<typeof auth.currentUser>) => {
      if (!fbUser.email && !fbUser.phoneNumber) return null;
      const fsSync = await syncUserProfileFirestore({
        uid: fbUser.uid,
        name: fbUser.displayName || undefined,
        email: fbUser.email || undefined,
        phone: fbUser.phoneNumber || undefined,
      });
      if (fsSync.success && fsSync.user) {
        const localSync = syncFirebaseCustomerLocal({
          uid: fbUser.uid,
          docId: fbUser.uid,
          name: fsSync.user.name,
          email: fsSync.user.email,
          phone: fsSync.user.phone,
          address: fsSync.user.address,
          status: fsSync.user.status,
          role: fsSync.user.role,
          isSeller: fsSync.user.isSeller,
          sellerStoreName: fsSync.user.sellerStoreName,
          termsAcceptedAt: fsSync.user.termsAcceptedAt,
          deletionRequested: fsSync.user.deletionRequested,
          deletionRequestedAt: fsSync.user.deletionRequestedAt,
          deletionReason: fsSync.user.deletionReason,
          deletionStatus: fsSync.user.deletionStatus,
        });
        return localSync.user || fsSync.user;
      }
      if (!fsSync.success && fsSync.message.includes('suspended')) {
        setAuthError(fsSync.message);
        return null;
      }
      const fallback = syncFirebaseCustomerLocal({
        uid: fbUser.uid,
        docId: fbUser.uid,
        name: fbUser.displayName || undefined,
        email: fbUser.email || undefined,
        phone: fbUser.phoneNumber || undefined,
      });
      return fallback.user || null;
    };

    getRedirectResult(auth)
      .then(async (result) => {
        if (!active || (!result?.user?.email && !result?.user?.phoneNumber)) return;
        const user = await syncSignedInUser(result.user);
        if (active && user) {
          refreshLocalSession();
          setCurrentUser(user);
          setPage((prev) => (prev === 'login' ? 'home' : prev));
        }
      })
      .catch((err) => {
        if (!active) return;
        setAuthError(getFirebaseAuthErrorMessage(err));
      });

    const markOnboarded = () => {
      try {
        localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
      } catch {
        // ignore storage errors
      }
      setHasCompletedOnboarding(true);
    };

    const authFallbackTimer = window.setTimeout(() => {
      if (active) setFirebaseAuthResolved(true);
    }, 1200);

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (isAuthActionInFlightRef.current) {
        setFirebaseAuthResolved(true);
        return;
      }
      if (fbUser && (fbUser.email || fbUser.phoneNumber)) {
        const user = await syncSignedInUser(fbUser);
        if (active && user) {
          setCurrentUser(user);
          markOnboarded();
          void requestNotificationPermission({ silentIfPromptedBefore: true });
        }
      }
      if (active) {
        setFirebaseAuthResolved(true);
      }
    });

    return () => {
      active = false;
      window.clearTimeout(authFallbackTimer);
      unsubscribe();
    };
  }, [refreshLocalSession]);

  // Open My Orders directly when user taps a Smart Basket Android/Web order notification
  useEffect(() => {
    const unregisterTap = registerNotificationTapHandler(() => {
      setMode('user');
      setOrderTab('active');
      setPage('orders');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    return () => {
      unregisterTap();
    };
  }, []);

  // Countdown timer for Firebase Phone OTP resend cooldown
  useEffect(() => {
    if (phoneOtpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setPhoneOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phoneOtpCooldown]);

  // Cleanup reCAPTCHA verifier on unmount
  useEffect(() => {
    return () => {
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore cleanup errors
        }
        recaptchaVerifierRef.current = null;
      }
    };
  }, []);

  // Mobile UX restrictions: disable right-click, text selection, and zoom
  useEffect(() => {
    const preventContext = (e: MouseEvent) => e.preventDefault();
    const preventSelect = (e: Event) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
        e.preventDefault();
      }
    };
    const preventZoomKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0'].includes(e.key)) {
        e.preventDefault();
      }
    };
    const preventWheelZoom = (e: WheelEvent) => {
      if (e.ctrlKey) e.preventDefault();
    };
    const preventPinch = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault();
    };

    document.addEventListener('contextmenu', preventContext);
    document.addEventListener('selectstart', preventSelect);
    document.addEventListener('keydown', preventZoomKey);
    document.addEventListener('wheel', preventWheelZoom, { passive: false });
    document.addEventListener('touchmove', preventPinch, { passive: false });

    return () => {
      document.removeEventListener('contextmenu', preventContext);
      document.removeEventListener('selectstart', preventSelect);
      document.removeEventListener('keydown', preventZoomKey);
      document.removeEventListener('wheel', preventWheelZoom);
      document.removeEventListener('touchmove', preventPinch);
    };
  }, []);

  // Sync profile & checkout fields when currentUser changes
  useEffect(() => {
    if (currentUser) {
      setProfName(currentUser.name);
      setProfPhone(currentUser.phone);
      setProfEmail(currentUser.email);
      setProfAddress(currentUser.address || '');
      if (!savedAddress) {
        setCheckoutName((prev) => prev || currentUser.name);
        setCheckoutPhone((prev) => prev || currentUser.phone);
        setCheckoutAddress((prev) => prev || currentUser.address || '');
        const pinMatch = (currentUser.address || '').match(/\b\d{6}\b/);
        if (pinMatch) setDeliveryPincode(pinMatch[0]);
      }
    }
  }, [currentUser, savedAddress]);

  // Live listener on current customer's Firestore profile (status, Smart Coins, referral & recently viewed)
  useEffect(() => {
    const uid = currentUser?.uid || currentUser?.docId;
    if (!uid) return;
    const unsub = subscribeSingleUserFirestore(uid, (liveDoc) => {
      if (!liveDoc) return;
      if (Array.isArray(liveDoc.recentlyViewedIds) && liveDoc.recentlyViewedIds.length > 0) {
        setRecentlyViewedIds((prev) => {
          const merged = Array.from(new Set([...liveDoc.recentlyViewedIds!, ...prev])).slice(0, 12);
          return merged;
        });
      }
      if (Array.isArray(liveDoc.recentSearches)) {
        const synced = saveRecentSearchesLocal(liveDoc.recentSearches, uid);
        setRecentSearches(synced);
      }
      setCurrentUser((prev) => {
        if (!prev) return prev;
        const nextCoins = liveDoc.smartCoinsBalance ?? prev.smartCoinsBalance ?? 0;
        const nextReferralCode = liveDoc.referralCode || prev.referralCode;
        const nextReferredBy = liveDoc.referredBy || prev.referredBy;
        const nextReferredByUid = liveDoc.referredByUid || prev.referredByUid;
        const nextReferredByName = liveDoc.referredByName || prev.referredByName;
        const nextRewardCredited =
          liveDoc.referralRewardCredited !== undefined
            ? liveDoc.referralRewardCredited
            : prev.referralRewardCredited;
        const nextRewardOrderId = liveDoc.referralRewardOrderId ?? prev.referralRewardOrderId;
        const nextRewardedAt = liveDoc.referralRewardedAt || prev.referralRewardedAt;
        const nextReferralCount = liveDoc.referralCount ?? prev.referralCount ?? 0;
        const nextReferralCoinsEarned =
          liveDoc.referralCoinsEarned ?? prev.referralCoinsEarned ?? 0;
        if (
          prev.status === liveDoc.status &&
          prev.suspensionReason === liveDoc.suspensionReason &&
          prev.smartCoinsBalance === nextCoins &&
          prev.referralCode === nextReferralCode &&
          prev.referredBy === nextReferredBy &&
          prev.referredByUid === nextReferredByUid &&
          prev.referredByName === nextReferredByName &&
          prev.referralRewardCredited === nextRewardCredited &&
          prev.referralRewardOrderId === nextRewardOrderId &&
          prev.referralCount === nextReferralCount &&
          prev.referralCoinsEarned === nextReferralCoinsEarned
        ) {
          return prev;
        }
        const updated: User = {
          ...prev,
          status: liveDoc.status,
          suspensionReason: liveDoc.suspensionReason,
          suspendedAt: liveDoc.suspendedAt,
          suspendedBy: liveDoc.suspendedBy,
          statusHistory: liveDoc.statusHistory || prev.statusHistory,
          smartCoinsBalance: nextCoins,
          referralCode: nextReferralCode,
          referredBy: nextReferredBy,
          referredByUid: nextReferredByUid,
          referredByName: nextReferredByName,
          referralRewardCredited: nextRewardCredited,
          referralRewardOrderId: nextRewardOrderId,
          referralRewardedAt: nextRewardedAt,
          referralCount: nextReferralCount,
          referralCoinsEarned: nextReferralCoinsEarned,
          recentlyViewedIds: liveDoc.recentlyViewedIds || prev.recentlyViewedIds,
          recentSearches: liveDoc.recentSearches ?? prev.recentSearches,
        };
        setStoredCurrentUser(updated);
        return updated;
      });
    });
    return () => unsub();
  }, [currentUser?.uid, currentUser?.docId]);

  useEffect(() => {
    setRecentSearches(getRecentSearchesLocal(activeSearchUserScope));
  }, [activeSearchUserScope]);

  const handleAddRecentSearch = useCallback(
    (term: string) => {
      const next = addRecentSearchLocal(term, activeSearchUserScope);
      setRecentSearches(next);
      if (activeSearchUserScope) {
        saveUserRecentSearchesFirestore(activeSearchUserScope, next).catch(() => {});
      }
    },
    [activeSearchUserScope]
  );

  const handleRemoveRecentSearch = useCallback(
    (term: string) => {
      const next = removeRecentSearchLocal(term, activeSearchUserScope);
      setRecentSearches(next);
      if (activeSearchUserScope) {
        saveUserRecentSearchesFirestore(activeSearchUserScope, next).catch(() => {});
      }
    },
    [activeSearchUserScope]
  );

  const handleClearRecentSearches = useCallback(() => {
    clearRecentSearchesLocal(activeSearchUserScope);
    setRecentSearches([]);
    if (activeSearchUserScope) {
      saveUserRecentSearchesFirestore(activeSearchUserScope, []).catch(() => {});
    }
  }, [activeSearchUserScope]);

  useEffect(() => {
    return initMobileSafeArea();
  }, []);

  useEffect(() => {
    if (mode === 'rider') {
      applySystemBarsAppearance('dark-bg', '#0F172A');
    } else if (
      mode === 'user' &&
      (page === 'cart' || (!hasCompletedOnboarding && !currentUser && !currentRider))
    ) {
      applySystemBarsAppearance('light-bg', '#FFFFFF');
    } else {
      applySystemBarsAppearance('dark-bg', '#2874F0');
    }
  }, [mode, page, hasCompletedOnboarding, currentUser, currentRider]);

  useEffect(() => {
    if (currentUser?.uid) {
      ensureUserReferralCodeFirestore(currentUser).catch(() => {});
    }
  }, [currentUser?.uid, currentUser?.referralCode]);

  const activeCategories = useMemo(
    () => categories.filter((c) => isCategoryActive(c)),
    [categories]
  );

  // Storefront visibility rule: show Admin/platform products + ONLY approved products from Approved sellers in Active categories
  const publicProducts = useMemo(() => {
    return products.filter((prod) => {
      if (!isProductStorefrontVisible(prod)) return false;
      const matchedCat = categories.find((c) => c.id === prod.cat_id);
      if (matchedCat && !isCategoryActive(matchedCat)) return false;
      const sEmail = prod.sellerEmail?.trim().toLowerCase() || '';
      const sId = prod.sellerId?.trim() || '';
      if (!sEmail && !sId) return true; // Admin / platform catalog product
      if (sEmail === PRIMARY_STORE_OWNER_EMAIL) return true; // Store owner catalog product
      const matchedPublicSeller = publicSellers.find(
        (s) => Boolean(sId) && (s.uid === sId || s.id === sId || s.docId === sId)
      );
      if (matchedPublicSeller) {
        return normalizeSellerStatus(matchedPublicSeller.status) === 'approved';
      }
      // Firestore rules enforce isApprovedSeller() for product creation; hide if local cache explicitly marks non-approved
      const localMatch = getStoredSellersLocal().find(
        (s) =>
          (sEmail && s.email.trim().toLowerCase() === sEmail) ||
          (sId && (s.uid === sId || s.id === sId || s.docId === sId))
      );
      if (localMatch) {
        return normalizeSellerStatus(localMatch.status) === 'approved';
      }
      return true;
    });
  }, [products, publicSellers, categories]);

  // Home Screen category filtering (strictly real Firestore products)
  const homeActiveCategoryLabel = useMemo(() => {
    if (homeCategoryKey === 'all') return getLocalizedCategoryName('All', lang);
    const builtIn = HOME_CATEGORY_STRIP_ITEMS.find((item) => item.key === homeCategoryKey);
    if (builtIn) return getLocalizedCategoryName(builtIn.label, lang);
    if (homeCategoryKey.startsWith('cat-')) {
      const catId = Number(homeCategoryKey.replace('cat-', ''));
      const raw = categories.find((c) => c.id === catId)?.name || 'Category';
      return getLocalizedCategoryName(raw, lang);
    }
    return getLocalizedCategoryName('All', lang);
  }, [homeCategoryKey, categories, lang]);

  const homeFilteredProducts = useMemo(() => {
    if (homeCategoryKey === 'all') return publicProducts;
    if (homeCategoryKey.startsWith('cat-')) {
      const targetId = Number(homeCategoryKey.replace('cat-', ''));
      const childIds = new Set<number>([
        targetId,
        ...activeCategories
          .filter((c) => c.parentCategoryId === targetId)
          .map((c) => c.id),
      ]);
      return publicProducts.filter((p) => childIds.has(p.cat_id));
    }
    const tile = HOME_CATEGORY_STRIP_ITEMS.find((t) => t.key === homeCategoryKey);
    if (!tile) return publicProducts;
    const matchedCatIds = new Set<number>(tile.fallbackCatIds);
    activeCategories.forEach((c) => {
      if (tile.matchKeywords.some((kw) => c.name.toLowerCase().includes(kw))) {
        matchedCatIds.add(c.id);
        activeCategories
          .filter((sub) => sub.parentCategoryId === c.id)
          .forEach((sub) => matchedCatIds.add(sub.id));
      }
    });
    return publicProducts.filter((p) => matchedCatIds.has(p.cat_id));
  }, [publicProducts, homeCategoryKey, activeCategories]);

  // Deals of the Day: ONLY real discounted Firestore products (mrp > price)
  const homeDiscountedDeals = useMemo(() => {
    return homeFilteredProducts
      .filter((prod) => getDiscountPercent(prod.price, getEffectiveMrp(prod.price, prod.mrp)) > 0)
      .sort((a, b) => {
        const discA = getDiscountPercent(a.price, getEffectiveMrp(a.price, a.mrp));
        const discB = getDiscountPercent(b.price, getEffectiveMrp(b.price, b.mrp));
        return discB - discA;
      });
  }, [homeFilteredProducts]);

  // Newly Added: real Firestore products sorted newest first
  const homeNewlyAddedProducts = useMemo(() => {
    return [...homeFilteredProducts].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [homeFilteredProducts]);

  // Real verified product rating stats computed strictly from Firestore reviews (zero fake ratings)
  const productReviewStats = useMemo(() => {
    const map = new Map<number, { avg: number; count: number; items: ProductReview[] }>();
    allReviews.forEach((rev) => {
      const existing = map.get(rev.productId);
      if (existing) {
        existing.items.push(rev);
      } else {
        map.set(rev.productId, { avg: 0, count: 0, items: [rev] });
      }
    });
    map.forEach((entry) => {
      entry.count = entry.items.length;
      const sum = entry.items.reduce((acc, r) => acc + r.rating, 0);
      entry.avg = entry.count > 0 ? Math.round((sum / entry.count) * 10) / 10 : 0;
    });
    return map;
  }, [allReviews]);

  const activePromoCodes = useMemo(
    () => promoCodes.filter((p) => p.active && !isPromoNotStarted(p) && !isPromoExpired(p)),
    [promoCodes]
  );

  // Normalize cart entries against live catalog so price, mrp, variant, and quantity math are always exact
  const normalizedCart = useMemo<CartEntry[]>(() => {
    const productById = new Map(products.map((p) => [p.id, p]));
    return cart
      .map((entry) => {
        const liveProd = productById.get(entry.product.id) || entry.product;
        const safeQty = Math.max(1, Math.floor(Number(entry.quantity) || 1));
        return {
          product: {
            ...liveProd,
            price: Number(liveProd.price) || 0,
            mrp: liveProd.mrp !== undefined ? Number(liveProd.mrp) : undefined,
          },
          quantity: safeQty,
          selectedVariant: entry.selectedVariant,
        };
      })
      .filter((entry) => entry.quantity > 0);
  }, [cart, products]);

  const normalizedSavedForLater = useMemo<CartEntry[]>(() => {
    const productById = new Map(products.map((p) => [p.id, p]));
    return savedForLater
      .map((entry) => {
        const liveProd = productById.get(entry.product.id) || entry.product;
        return {
          product: {
            ...liveProd,
            price: Number(liveProd.price) || 0,
            mrp: liveProd.mrp !== undefined ? Number(liveProd.mrp) : undefined,
          },
          quantity: Math.max(1, Math.floor(Number(entry.quantity) || 1)),
          selectedVariant: entry.selectedVariant,
        };
      })
      .filter((entry) => Boolean(entry.product));
  }, [savedForLater, products]);

  const cartCount = useMemo(
    () => normalizedCart.reduce((acc, item) => acc + item.quantity, 0),
    [normalizedCart]
  );
  const cartTotal = useMemo(
    () => normalizedCart.reduce((acc, item) => acc + item.product.price * item.quantity, 0),
    [normalizedCart]
  );

  const groceryCartEntries = useMemo(
    () => normalizedCart.filter((c) => c.product.cat_id === 6),
    [normalizedCart]
  );
  const groceryCartCount = useMemo(
    () => groceryCartEntries.reduce((acc, item) => acc + item.quantity, 0),
    [groceryCartEntries]
  );
  const displayedCartEntries = useMemo(
    () => (cartTab === 'grocery' ? groceryCartEntries : normalizedCart),
    [cartTab, groceryCartEntries, normalizedCart]
  );
  const displayedCartCount = useMemo(
    () => displayedCartEntries.reduce((acc, item) => acc + item.quantity, 0),
    [displayedCartEntries]
  );
  const displayedCartSubtotal = useMemo(
    () => displayedCartEntries.reduce((acc, item) => acc + Number(item.product.price) * Number(item.quantity), 0),
    [displayedCartEntries]
  );
  const displayedCartMrpTotal = useMemo(
    () =>
      displayedCartEntries.reduce(
        (acc, item) => acc + getEffectiveMrp(Number(item.product.price), item.product.mrp) * Number(item.quantity),
        0
      ),
    [displayedCartEntries]
  );
  const mrpDiscountAmount = useMemo(
    () => Math.max(0, displayedCartMrpTotal - displayedCartSubtotal),
    [displayedCartMrpTotal, displayedCartSubtotal]
  );

  const appliedPromoObj = useMemo(() => {
    const clean = appliedCouponCode.trim().toUpperCase();
    if (!clean) return null;
    return activePromoCodes.find((p) => p.code.toUpperCase() === clean) || null;
  }, [appliedCouponCode, activePromoCodes]);

  const cartPromoEval = useMemo(
    () =>
      evaluatePromoForCart({
        promo: appliedPromoObj,
        cartEntries: displayedCartEntries,
        subtotal: displayedCartSubtotal,
        categories,
        userId: activeCustomerUid || auth.currentUser?.uid || currentUser?.uid,
        userOrders: orders,
      }),
    [appliedPromoObj, displayedCartEntries, displayedCartSubtotal, categories, activeCustomerUid, currentUser?.uid, orders]
  );

  const couponDiscountAmount = cartPromoEval.eligible ? cartPromoEval.discount : 0;

  // Active delivery methods from Firestore adminSettings/checkout (synced with settings/delivery)
  const activeDeliveryMethods = useMemo(() => {
    const active = (checkoutAdminSettings.deliveryMethods || []).filter((m) => m.active);
    if (active.length > 0) return active;
    return [
      {
        id: 'standard',
        label: 'Standard Delivery',
        description: 'Regular Main Hub dispatch',
        charge: Math.max(0, Number(deliverySettings.deliveryCharge ?? 40)),
        freeAbove: Math.max(0, Number(deliverySettings.freeDeliveryThreshold ?? 499)),
        estimatedWindow: '2-4 business days',
        active: true,
      },
    ];
  }, [checkoutAdminSettings.deliveryMethods, deliverySettings.deliveryCharge, deliverySettings.freeDeliveryThreshold]);

  const activeDeliveryMethod = useMemo(
    () =>
      activeDeliveryMethods.find((m) => m.id === selectedDeliveryMethodId) ||
      activeDeliveryMethods[0],
    [activeDeliveryMethods, selectedDeliveryMethodId]
  );

  // Keep selectedDeliveryMethodId synced with active options
  useEffect(() => {
    if (activeDeliveryMethod && activeDeliveryMethod.id !== selectedDeliveryMethodId) {
      setSelectedDeliveryMethodId(activeDeliveryMethod.id);
    }
  }, [activeDeliveryMethod, selectedDeliveryMethodId]);

  const freeDeliveryThreshold = Math.max(
    0,
    Number(activeDeliveryMethod?.freeAbove ?? deliverySettings.freeDeliveryThreshold ?? 499)
  );
  const baseDeliveryCharge = Math.max(
    0,
    Number(activeDeliveryMethod?.charge ?? deliverySettings.deliveryCharge ?? 40)
  );
  const configuredPlatformFee = Math.max(0, Number(deliverySettings.platformFee ?? 10));

  // Multi-seller grouping helper (distinct seller sections + per-seller dispatch charges)
  const buildSellerGroups = useCallback(
    (entries: CartEntry[], methodCharge: number, methodFreeAbove: number, perSeller: boolean) => {
      const grouped = new Map<
        string,
        { sellerId: string; sellerName: string; entries: CartEntry[]; itemCount: number; subtotal: number }
      >();
      entries.forEach((entry) => {
        const sid = (entry.product.sellerId || 'smart-basket-store').trim() || 'smart-basket-store';
        const sname =
          (entry.product.sellerName || '').trim() ||
          (sid === 'smart-basket-store' ? 'Smart Basket Official' : 'Verified Seller');
        const existing = grouped.get(sid);
        const lineTotal = Number(entry.product.price) * Number(entry.quantity);
        if (existing) {
          existing.entries.push(entry);
          existing.itemCount += Number(entry.quantity);
          existing.subtotal += lineTotal;
        } else {
          grouped.set(sid, {
            sellerId: sid,
            sellerName: sname,
            entries: [entry],
            itemCount: Number(entry.quantity),
            subtotal: lineTotal,
          });
        }
      });
      const list = Array.from(grouped.values());
      const combinedSubtotal = list.reduce((sum, g) => sum + g.subtotal, 0);
      const combinedCharge =
        list.length === 0
          ? 0
          : methodFreeAbove > 0 && combinedSubtotal >= methodFreeAbove
          ? 0
          : methodCharge;

      return list.map((g, idx) => {
        let deliveryCharge = 0;
        if (perSeller) {
          deliveryCharge =
            methodFreeAbove > 0 && g.subtotal >= methodFreeAbove ? 0 : methodCharge;
        } else {
          deliveryCharge = idx === 0 ? combinedCharge : 0;
        }
        return {
          ...g,
          deliveryCharge,
        };
      });
    },
    []
  );

  const cartSellerGroups = useMemo(
    () =>
      buildSellerGroups(
        displayedCartEntries,
        baseDeliveryCharge,
        freeDeliveryThreshold,
        checkoutAdminSettings.perSellerDeliveryEnabled
      ),
    [
      buildSellerGroups,
      displayedCartEntries,
      baseDeliveryCharge,
      freeDeliveryThreshold,
      checkoutAdminSettings.perSellerDeliveryEnabled,
    ]
  );

  const checkoutSellerGroups = useMemo(
    () =>
      buildSellerGroups(
        normalizedCart,
        baseDeliveryCharge,
        freeDeliveryThreshold,
        checkoutAdminSettings.perSellerDeliveryEnabled
      ),
    [
      buildSellerGroups,
      normalizedCart,
      baseDeliveryCharge,
      freeDeliveryThreshold,
      checkoutAdminSettings.perSellerDeliveryEnabled,
    ]
  );

  const checkoutSellerDeliveryBreakdown = useMemo<SellerDeliveryBreakdownItem[]>(
    () =>
      checkoutSellerGroups.map((g) => ({
        sellerId: g.sellerId,
        sellerName: g.sellerName,
        itemCount: g.itemCount,
        subtotal: g.subtotal,
        deliveryCharge: g.deliveryCharge,
      })),
    [checkoutSellerGroups]
  );

  const cartDeliveryFee = useMemo(
    () => cartSellerGroups.reduce((sum, g) => sum + g.deliveryCharge, 0),
    [cartSellerGroups]
  );

  const amountForFreeDelivery = useMemo(() => {
    if (freeDeliveryThreshold <= 0) return 0;
    return Math.max(0, freeDeliveryThreshold - displayedCartSubtotal);
  }, [freeDeliveryThreshold, displayedCartSubtotal]);

  const freeDeliveryProgressPct = useMemo(() => {
    if (freeDeliveryThreshold <= 0) return 100;
    return Math.min(100, Math.round((displayedCartSubtotal / freeDeliveryThreshold) * 100));
  }, [freeDeliveryThreshold, displayedCartSubtotal]);

  const taxRatePercent = Math.min(28, Math.max(0, Number(checkoutAdminSettings.taxRatePercent || 0)));
  const taxInclusive = checkoutAdminSettings.taxInclusive !== false;

  const cartTaxableBase = Math.max(0, displayedCartSubtotal - couponDiscountAmount);
  const cartTaxAmount = useMemo(() => {
    if (displayedCartEntries.length === 0 || taxRatePercent <= 0) return 0;
    return taxInclusive
      ? Math.round((cartTaxableBase * taxRatePercent) / (100 + taxRatePercent))
      : Math.round((cartTaxableBase * taxRatePercent) / 100);
  }, [displayedCartEntries.length, cartTaxableBase, taxRatePercent, taxInclusive]);

  const activePlatformFee = displayedCartEntries.length > 0 ? configuredPlatformFee : 0;
  const finalCartPayable = useMemo(
    () =>
      displayedCartEntries.length > 0
        ? Math.max(
            0,
            displayedCartSubtotal -
              couponDiscountAmount +
              (taxInclusive ? 0 : cartTaxAmount) +
              cartDeliveryFee +
              activePlatformFee
          )
        : 0,
    [
      displayedCartEntries.length,
      displayedCartSubtotal,
      couponDiscountAmount,
      taxInclusive,
      cartTaxAmount,
      cartDeliveryFee,
      activePlatformFee,
    ]
  );
  const totalCartSavings = useMemo(
    () =>
      Math.max(
        0,
        mrpDiscountAmount +
          couponDiscountAmount +
          (cartDeliveryFee === 0 && displayedCartEntries.length > 0 ? baseDeliveryCharge : 0)
      ),
    [mrpDiscountAmount, couponDiscountAmount, cartDeliveryFee, displayedCartEntries.length, baseDeliveryCharge]
  );

  // Full cart checkout totals (exact sync across Razorpay, COD, Firestore Order, and Tax Invoice)
  const checkoutPromoEval = useMemo(
    () =>
      evaluatePromoForCart({
        promo: appliedPromoObj,
        cartEntries: normalizedCart,
        subtotal: cartTotal,
        categories,
        userId: activeCustomerUid || auth.currentUser?.uid || currentUser?.uid,
        userOrders: orders,
      }),
    [appliedPromoObj, normalizedCart, cartTotal, categories, activeCustomerUid, currentUser?.uid, orders]
  );
  const checkoutCouponDiscount = checkoutPromoEval.eligible ? checkoutPromoEval.discount : 0;
  const isCouponBlockingSmartCoins = Boolean(
    checkoutCouponDiscount > 0 && appliedPromoObj?.combinable === false
  );
  const availableSmartCoins = Math.max(0, Math.floor(Number(currentUser?.smartCoinsBalance || 0)));
  const maxRedeemableSmartCoins = useMemo(() => {
    if (isCouponBlockingSmartCoins) return 0;
    const afterCoupon = Math.max(0, cartTotal - checkoutCouponDiscount);
    return Math.min(availableSmartCoins, Math.floor(afterCoupon * 0.2));
  }, [availableSmartCoins, cartTotal, checkoutCouponDiscount, isCouponBlockingSmartCoins]);
  const checkoutSmartCoinsDiscount = useMemo(
    () =>
      useSmartCoins && !isCouponBlockingSmartCoins && normalizedCart.length > 0
        ? maxRedeemableSmartCoins
        : 0,
    [useSmartCoins, isCouponBlockingSmartCoins, normalizedCart.length, maxRedeemableSmartCoins]
  );
  const checkoutDeliveryFee = useMemo(
    () => checkoutSellerGroups.reduce((sum, g) => sum + g.deliveryCharge, 0),
    [checkoutSellerGroups]
  );
  const checkoutTaxableBase = Math.max(0, cartTotal - checkoutCouponDiscount - checkoutSmartCoinsDiscount);
  const checkoutTaxAmount = useMemo(() => {
    if (normalizedCart.length === 0 || taxRatePercent <= 0) return 0;
    return taxInclusive
      ? Math.round((checkoutTaxableBase * taxRatePercent) / (100 + taxRatePercent))
      : Math.round((checkoutTaxableBase * taxRatePercent) / 100);
  }, [normalizedCart.length, checkoutTaxableBase, taxRatePercent, taxInclusive]);

  const checkoutPlatformFee = normalizedCart.length > 0 ? configuredPlatformFee : 0;
  const checkoutPayableTotal = useMemo(
    () =>
      normalizedCart.length > 0
        ? Math.max(
            0,
            cartTotal -
              checkoutCouponDiscount -
              checkoutSmartCoinsDiscount +
              (taxInclusive ? 0 : checkoutTaxAmount) +
              checkoutDeliveryFee +
              checkoutPlatformFee
          )
        : 0,
    [
      normalizedCart.length,
      cartTotal,
      checkoutCouponDiscount,
      checkoutSmartCoinsDiscount,
      taxInclusive,
      checkoutTaxAmount,
      checkoutDeliveryFee,
      checkoutPlatformFee,
    ]
  );

  // Live stock & admin checkout order constraint guards
  const cartStockIssues = useMemo(
    () =>
      normalizedCart.filter(
        (c) => Number(c.product.stock) <= 0 || Number(c.quantity) > Number(c.product.stock)
      ),
    [normalizedCart]
  );
  const checkoutExceedsMaxItems = cartCount > checkoutAdminSettings.maxItemsPerOrder;
  const checkoutBelowMinOrder =
    normalizedCart.length > 0 &&
    checkoutAdminSettings.minOrderValue > 0 &&
    cartTotal < checkoutAdminSettings.minOrderValue;
  const checkoutExceedsMaxOrder =
    normalizedCart.length > 0 &&
    checkoutAdminSettings.maxOrderValue > 0 &&
    checkoutPayableTotal > checkoutAdminSettings.maxOrderValue;
  const checkoutExceedsCodLimit =
    checkoutAdminSettings.maxCodOrderValue > 0 &&
    checkoutPayableTotal > checkoutAdminSettings.maxCodOrderValue;
  const isCodAvailableForOrder = checkoutAdminSettings.codEnabled && !checkoutExceedsCodLimit;
  const isOnlineGatewayReady = razorpayGatewayStatus.checked && razorpayGatewayStatus.configured;
  const isUpiAvailableForOrder = checkoutAdminSettings.upiEnabled && isOnlineGatewayReady;
  const isCardNetbankingAvailableForOrder =
    checkoutAdminSettings.cardNetbankingEnabled && isOnlineGatewayReady;

  // Check backend Razorpay configuration status cleanly whenever customer enters Checkout
  useEffect(() => {
    if (page !== 'checkout') return;
    let cancelled = false;
    setRazorpayGatewayStatus((prev) => ({ ...prev, checking: true }));
    void callGetPaymentGatewayStatus().then((res) => {
      if (cancelled) return;
      setRazorpayGatewayStatus({
        checked: true,
        checking: false,
        configured: res.configured,
        mode: res.mode,
        reason: res.reason,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [page]);

  // Automatically switch selected payment method if Admin disabled it, Razorpay is unconfigured, or COD cap is exceeded
  useEffect(() => {
    const isCurrentAllowed =
      (paymentMethod === 'UPI' && isUpiAvailableForOrder) ||
      (paymentMethod === 'Card / NetBanking' && isCardNetbankingAvailableForOrder) ||
      (paymentMethod === 'Cash on Delivery' && isCodAvailableForOrder);
    if (!isCurrentAllowed) {
      if (isUpiAvailableForOrder) {
        setPaymentMethod('UPI');
      } else if (isCardNetbankingAvailableForOrder) {
        setPaymentMethod('Card / NetBanking');
      } else if (isCodAvailableForOrder) {
        setPaymentMethod('Cash on Delivery');
      }
    }
  }, [
    paymentMethod,
    isUpiAvailableForOrder,
    isCardNetbankingAvailableForOrder,
    isCodAvailableForOrder,
  ]);

  const displayAddressSummary = useMemo(() => {
    if (savedAddress && (savedAddress.houseStreet || savedAddress.area || savedAddress.city)) {
      const parts = [savedAddress.houseStreet, savedAddress.area, savedAddress.city, savedAddress.state].filter(Boolean);
      const pinSuffix = savedAddress.pincode ? ` - ${savedAddress.pincode}` : '';
      return `${savedAddress.name ? `${savedAddress.name} · ` : ''}${parts.join(', ')}${pinSuffix}`;
    }
    return checkoutAddress || currentUser?.address || '';
  }, [savedAddress, checkoutAddress, currentUser]);

  const compactDeliverToLabel = useMemo(() => {
    if (savedAddress && (savedAddress.area || savedAddress.city || savedAddress.houseStreet)) {
      const shortParts = [savedAddress.area || savedAddress.houseStreet, savedAddress.city].filter(Boolean);
      const pin = savedAddress.pincode ? ` - ${savedAddress.pincode}` : '';
      return `${shortParts.join(', ')}${pin}`;
    }
    if (checkoutAddress) return checkoutAddress;
    if (currentUser?.address) return currentUser.address;
    if (deliveryPincode) {
      return deliveryPincode === DEFAULT_DELIVERY_PINCODE ? DEFAULT_DELIVERY_LABEL : deliveryPincode;
    }
    return DEFAULT_DELIVERY_LABEL;
  }, [savedAddress, checkoutAddress, currentUser, deliveryPincode]);

  const openAddressModal = useCallback(() => {
    const existingRaw = checkoutAddress || currentUser?.address || '';
    const extractedPin = savedAddress?.pincode || existingRaw.match(/\b\d{6}\b/)?.[0] || '';
    setGpsError('');
    setGpsSuccess('');
    setAddrName(savedAddress?.name || checkoutName || currentUser?.name || '');
    setAddrPhone(savedAddress?.phone || checkoutPhone || currentUser?.phone || '');
    if (savedAddress) {
      setAddrHouseStreet(savedAddress.houseStreet || '');
      setAddrArea(savedAddress.area || '');
      setAddrCity(savedAddress.city || '');
      setAddrState(savedAddress.state || '');
      setAddrPincode(savedAddress.pincode || '');
    } else if (existingRaw) {
      const parts = existingRaw.split(',').map((s) => s.trim()).filter(Boolean);
      setAddrHouseStreet(parts[0] || '');
      setAddrArea(parts.length >= 3 ? parts[1] : '');
      const lastPart = (parts[parts.length - 1] || '').replace(/\b\d{6}\b/g, '').replace(/-/g, '').trim();
      setAddrCity(parts.length >= 4 ? parts[2] : lastPart);
      setAddrState(parts.length >= 4 ? lastPart : '');
      setAddrPincode(extractedPin);
    } else {
      setAddrHouseStreet('');
      setAddrArea('');
      setAddrCity('');
      setAddrState('');
      setAddrPincode('');
    }
    setAddressModalOpen(true);
  }, [savedAddress, checkoutAddress, checkoutName, checkoutPhone, currentUser]);

  const handleUseCurrentLocation = useCallback(() => {
    setGpsError('');
    setGpsSuccess('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Live GPS is not supported on this browser. Please enter your address manually below.');
      return;
    }

    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const { latitude, longitude } = position.coords;
          const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(
            latitude
          )}&lon=${encodeURIComponent(longitude)}&addressdetails=1`;
          const response = await fetch(url, {
            headers: {
              Accept: 'application/json',
            },
          });
          if (!response.ok) {
            throw new Error('Geocoding service returned an error.');
          }
          const data = await response.json();
          const addr = data?.address || {};

          const detectedStreet = [addr.house_number, addr.road].filter(Boolean).join(', ').trim();
          const detectedArea =
            addr.suburb ||
            addr.neighbourhood ||
            addr.residential ||
            addr.quarter ||
            addr.city_district ||
            addr.village ||
            addr.hamlet ||
            addr.town ||
            '';
          const detectedCity =
            addr.city ||
            addr.town ||
            addr.state_district ||
            addr.county ||
            addr.village ||
            '';
          const detectedState = addr.state || '';
          const detectedPin = String(addr.postcode || '')
            .replace(/\D/g, '')
            .slice(0, 6);

          if (detectedStreet) {
            setAddrHouseStreet((prev) => prev.trim() || detectedStreet);
          }
          if (detectedArea) setAddrArea(detectedArea);
          if (detectedCity) setAddrCity(detectedCity);
          if (detectedState) setAddrState(detectedState);
          if (detectedPin) {
            setAddrPincode(detectedPin);
            if (detectedPin.length === 6) setDeliveryPincode(detectedPin);
          }

          const detectedSummary = [detectedArea, detectedCity, detectedState].filter(Boolean).join(', ');
          setGpsSuccess(
            detectedSummary || detectedPin
              ? `Location detected: ${detectedSummary}${detectedPin ? ` - ${detectedPin}` : ''}. Verify and tap Save.`
              : 'GPS coordinates fetched! Please verify your address fields below and tap Save.'
          );
        } catch {
          setGpsError(
            'Could not look up your street address automatically right now. Please enter your address manually below.'
          );
        } finally {
          setGpsLoading(false);
        }
      },
      (err) => {
        setGpsLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError(
            'Location permission was denied. Please allow GPS access in your browser settings or enter your address manually below.'
          );
        } else if (err.code === err.TIMEOUT) {
          setGpsError('GPS request timed out. Please try again or enter your address manually below.');
        } else {
          setGpsError('Unable to detect your current location right now. Please enter your address manually below.');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  }, []);

  const openAddressBook = useCallback((modeType: 'manage' | 'select' = 'select') => {
    setAddressBookMode(modeType);
    setAddressBookOpen(true);
  }, []);

  const applySelectedSavedAddress = useCallback((addr: SavedAddress) => {
    setSelectedAddressId(addr.id);
    setSavedAddress(addr);
    saveStructuredAddressLocal(addr);
    if (addr.pincode) setDeliveryPincode(addr.pincode);
    setCheckoutName(addr.name);
    setCheckoutPhone(addr.phone);
    setCheckoutAddress(formatSavedAddressLine(addr));
  }, []);

  const handleSaveAddressBook = useCallback(
    async (next: SavedAddress[], nextSelectedId?: string) => {
      const res = await saveUserAddressesFirestore(activeCustomerUid || undefined, next);
      setSavedAddresses(res.addresses);
      const chosen =
        res.addresses.find((a) => a.id === nextSelectedId) ||
        res.addresses.find((a) => a.isDefault) ||
        res.addresses[0] ||
        null;
      if (chosen) {
        applySelectedSavedAddress(chosen);
      } else {
        setSelectedAddressId('');
        setSavedAddress(null);
      }
    },
    [activeCustomerUid, applySelectedSavedAddress]
  );

  const handleApplyCouponCode = async (rawCode: string, targetSubtotal?: number) => {
    const code = rawCode.trim().toUpperCase();
    const checkEntries =
      page === 'cart' && displayedCartEntries.length > 0
        ? displayedCartEntries
        : normalizedCart.length > 0
        ? normalizedCart
        : displayedCartEntries;
    const checkSubtotal =
      targetSubtotal !== undefined
        ? targetSubtotal
        : page === 'cart'
        ? displayedCartSubtotal
        : Math.max(cartTotal, displayedCartSubtotal);
    setCouponError('');
    if (!code) {
      setCouponError(
        lang === 'hi' ? 'कृपया कूपन कोड दर्ज करें।' : 'Please enter a coupon code.'
      );
      return;
    }

    const uid = activeCustomerUid || auth.currentUser?.uid || currentUser?.uid || '';
    const email = auth.currentUser?.email || currentUser?.email || '';

    // 1. Prefer server-side validation via Cloud Function `validateCheckoutCoupon` when authenticated
    if (auth.currentUser && checkEntries.length > 0) {
      if (customerActionLockRef.current) return;
      customerActionLockRef.current = true;
      showLoader(lang === 'hi' ? 'कूपन कोड की जाँच हो रही है...' : 'Validating coupon code...');
      let serverRes: Awaited<ReturnType<typeof callValidateCheckoutCoupon>>;
      try {
        serverRes = await callValidateCheckoutCoupon({
          couponCode: code,
          items: checkEntries.map((c) => ({
            product_doc_id: c.product.docId,
            product_id: c.product.id,
            quantity: c.quantity,
            selectedVariant: c.selectedVariant,
          })),
        });
      } finally {
        hideLoader();
        customerActionLockRef.current = false;
      }

      if (serverRes.status === 'ok') {
        setAppliedCouponCode(serverRes.data.code);
        setCouponDraft('');
        setCouponModalOpen(false);
        showModal({
          title: lang === 'hi' ? 'कूपन लागू हो गया' : 'Coupon Applied',
          message:
            lang === 'hi'
              ? `${serverRes.data.code} लागू हो गया! इस ऑर्डर पर आपकी ${formatINR(serverRes.data.discount)} की बचत होगी।`
              : `${serverRes.data.code} applied! You save ${formatINR(serverRes.data.discount)} on this order.`,
          type: 'success',
        });
        return;
      }

      if (serverRes.status === 'rejected') {
        setCouponError(serverRes.message);
        if (uid) {
          void logFailedCheckoutFirestore({
            userId: uid,
            userEmail: email,
            customerName: currentUser?.name,
            stage: 'coupon',
            paymentMethod,
            reason: `Coupon ${code}: ${serverRes.message}`,
            amount: checkSubtotal,
            pincode: savedAddress?.pincode || deliveryPincode,
            itemCount: checkEntries.reduce((s, it) => s + it.quantity, 0),
          });
        }
        return;
      }
    }

    // 2. Live Firestore `coupons` validation (Spark-plan / guest / offline fallback)
    const foundAny = promoCodes.find((c) => c.code.toUpperCase() === code);
    if (!foundAny) {
      setCouponError(
        lang === 'hi'
          ? `अमान्य कूपन कोड "${code}"। कृपया सही कोड जांच कर पुनः प्रयास करें।`
          : `Invalid coupon code "${code}". Please check the spelling and try again.`
      );
      return;
    }
    if (!foundAny.active) {
      setCouponError(
        lang === 'hi'
          ? `कूपन ${foundAny.code} वर्तमान में निष्क्रिय है और लागू नहीं किया जा सकता।`
          : `Coupon ${foundAny.code} is currently inactive and cannot be applied.`
      );
      return;
    }
    if (isPromoNotStarted(foundAny)) {
      setCouponError(
        lang === 'hi'
          ? `कूपन ${foundAny.code} अभी शुरू नहीं हुआ है (प्रारंभ तिथि: ${foundAny.startsAt?.slice(0, 10)})।`
          : `Coupon ${foundAny.code} is not active yet (valid from ${foundAny.startsAt?.slice(0, 10)}).`
      );
      return;
    }
    if (isPromoExpired(foundAny)) {
      const expText = formatCouponExpiryLabel(foundAny.expiresAt, lang);
      setCouponError(
        lang === 'hi'
          ? `कूपन ${foundAny.code} की समय-सीमा समाप्त हो गई है (${expText})।`
          : `Coupon ${foundAny.code} has expired (${expText}) and is no longer valid.`
      );
      return;
    }

    const evaluation = evaluatePromoForCart({
      promo: foundAny,
      cartEntries: checkEntries,
      subtotal: checkSubtotal,
      categories,
      userId: uid,
      userOrders: orders,
    });
    if (!evaluation.eligible) {
      const reason =
        evaluation.reason ||
        (lang === 'hi'
          ? `कूपन ${foundAny.code} इस कार्ट के लिए योग्य नहीं है।`
          : `Coupon ${foundAny.code} is not eligible for this cart.`);
      setCouponError(reason);
      if (uid) {
        void logFailedCheckoutFirestore({
          userId: uid,
          userEmail: email,
          customerName: currentUser?.name,
          stage: 'coupon',
          paymentMethod,
          reason: `Coupon ${foundAny.code}: ${reason}`,
          amount: checkSubtotal,
          pincode: savedAddress?.pincode || deliveryPincode,
          itemCount: checkEntries.reduce((s, it) => s + it.quantity, 0),
        });
      }
      return;
    }
    setAppliedCouponCode(foundAny.code);
    setCouponDraft('');
    setCouponModalOpen(false);
    showModal({
      title: lang === 'hi' ? 'कूपन लागू हो गया' : 'Coupon Applied',
      message:
        lang === 'hi'
          ? `${foundAny.code} लागू हो गया! इस ऑर्डर पर आपकी ${formatINR(evaluation.discount)} की बचत होगी।`
          : `${foundAny.code} applied! You save ${formatINR(evaluation.discount)} on this order.`,
      type: 'success',
    });
  };

  const handleSaveCartAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = addrName.trim();
    const cleanPhone = addrPhone.replace(/\D/g, '').slice(-10);
    const cleanHouse = addrHouseStreet.trim();
    const cleanArea = addrArea.trim();
    const cleanCity = addrCity.trim();
    const cleanState = addrState.trim();
    const cleanPin = addrPincode.replace(/\D/g, '').slice(0, 6);

    if (cleanName.length < 2) {
      showModal({ title: 'Name Required', message: 'Please enter the recipient full name.', type: 'error' });
      return;
    }
    if (cleanPhone.length !== 10) {
      showModal({ title: 'Valid Phone Required', message: 'Please enter a valid 10-digit mobile number.', type: 'error' });
      return;
    }
    if ((cleanHouse.length < 3 && cleanArea.length < 2) || cleanCity.length < 2) {
      showModal({ title: 'Address Required', message: 'Please enter House/Street, Area, and City details.', type: 'error' });
      return;
    }
    if (cleanPin.length !== 6) {
      showModal({ title: 'Valid Pincode Required', message: 'Please enter a valid 6-digit Indian pincode.', type: 'error' });
      return;
    }

    const structured: SavedAddress = {
      id: savedAddress?.id || `addr_${Date.now()}`,
      label: savedAddress?.label || 'Home',
      name: cleanName,
      phone: cleanPhone,
      houseStreet: cleanHouse || cleanArea,
      area: cleanArea,
      city: cleanCity,
      state: cleanState,
      pincode: cleanPin,
      isDefault: true,
      updatedAt: new Date().toISOString(),
    };
    const formattedAddress = formatSavedAddressLine(structured);

    const merged = [
      structured,
      ...savedAddresses.filter((a) => a.id !== structured.id).map((a) => ({ ...a, isDefault: false })),
    ];
    await handleSaveAddressBook(merged, structured.id);
    setProfAddress(formattedAddress);

    if (currentUser) {
      if (customerActionLockRef.current) return;
      customerActionLockRef.current = true;
      showLoader('Saving delivery location...');
      try {
        const localRes = updateProfileLocal({
          id: currentUser.id,
          name: currentUser.name || cleanName,
          phone: currentUser.phone || cleanPhone,
          email: currentUser.email,
          address: formattedAddress,
        });
        await updateUserProfileFirestore({
          uid: currentUser.uid || auth.currentUser?.uid,
          docId: currentUser.docId || currentUser.uid || auth.currentUser?.uid,
          id: currentUser.id,
          name: currentUser.name || cleanName,
          phone: currentUser.phone || cleanPhone,
          email: currentUser.email,
          address: formattedAddress,
        });
        if (localRes.success && localRes.user) {
          setCurrentUser(localRes.user);
        }
      } finally {
        hideLoader();
        customerActionLockRef.current = false;
      }
    }
    setAddressModalOpen(false);
  };

  const toggleWishlist = async (productId: number) => {
    const res = await toggleWishlistItemFirestore(activeCustomerUid || undefined, wishlistIds, productId);
    setWishlistIds(res.ids);
  };

  const handleSaveForLater = (entry: CartEntry) => {
    const key = getCartEntryKey(entry.product.id, entry.selectedVariant);
    const nextSaved = savedForLater.some(
      (item) => getCartEntryKey(item.product.id, item.selectedVariant) === key
    )
      ? savedForLater.map((item) =>
          getCartEntryKey(item.product.id, item.selectedVariant) === key
            ? { ...item, product: entry.product, quantity: entry.quantity }
            : item
        )
      : [entry, ...savedForLater];
    const nextCart = cart.filter(
      (c) => getCartEntryKey(c.product.id, c.selectedVariant) !== key
    );
    setSavedForLater(nextSaved);
    setCart(nextCart);
    void saveUserCartFirestore(activeCustomerUid || undefined, nextCart, nextSaved);
    if (!wishlistIds.includes(entry.product.id)) {
      void toggleWishlistItemFirestore(activeCustomerUid || undefined, wishlistIds, entry.product.id).then(
        (res) => setWishlistIds(res.ids)
      );
    }
    showRiderToast(
      lang === 'hi'
        ? `${entry.product.name} विशलिस्ट और सेव्ड आइटम्स में जोड़ा गया।`
        : `${entry.product.name} moved to Saved for Later & Wishlist.`,
      'info'
    );
  };

  const handleMoveSavedToCart = (entry: CartEntry) => {
    if (entry.product.stock <= 0) {
      showModal({
        title: 'Out of Stock',
        message: `${entry.product.name} is currently Out of Stock.`,
        type: 'error',
      });
      return;
    }
    const key = getCartEntryKey(entry.product.id, entry.selectedVariant);
    const nextSaved = savedForLater.filter(
      (item) => getCartEntryKey(item.product.id, item.selectedVariant) !== key
    );
    setSavedForLater(nextSaved);
    void saveUserCartFirestore(activeCustomerUid || undefined, cart, nextSaved);
    addToCart(entry.product, entry.quantity, false, entry.selectedVariant);
  };

  const handleRemoveSavedForLater = (entry: CartEntry) => {
    const key = getCartEntryKey(entry.product.id, entry.selectedVariant);
    const nextSaved = savedForLater.filter(
      (item) => getCartEntryKey(item.product.id, item.selectedVariant) !== key
    );
    setSavedForLater(nextSaved);
    void saveUserCartFirestore(activeCustomerUid || undefined, cart, nextSaved);
    showRiderToast(`Removed ${entry.product.name} from Saved for Later.`, 'info');
  };

  const handleMoveWishlistToCart = async (prod: Product) => {
    if (prod.stock <= 0) {
      showModal({ title: 'Out of Stock', message: `${prod.name} is currently Out of Stock.`, type: 'error' });
      return;
    }
    addToCart(prod, 1, false);
    if (wishlistIds.includes(prod.id)) {
      const res = await toggleWishlistItemFirestore(activeCustomerUid || undefined, wishlistIds, prod.id);
      setWishlistIds(res.ids);
    }
  };

  const openHelpCenter = (orderId?: number | null) => {
    setHelpCenterOrderId(orderId ?? null);
    setHelpCenterOpen(true);
  };

  const handleSubmitProductQuestion = async (prod: Product, questionText: string) => {
    if (!currentUser) {
      showModal({
        title: 'Login Required',
        message: 'Please sign in to post a product question.',
        confirmText: 'Login Now',
        onConfirm: () => setPage('login'),
      });
      return;
    }
    const res = await submitProductQuestionFirestore({
      product: prod,
      user: currentUser,
      question: questionText,
    });
    if (res.success && res.item) {
      setProductQuestions((prev) => [res.item!, ...prev.filter((q) => q.id !== res.item!.id)]);
      showRiderToast('Question posted! Seller/Admin will reply soon.', 'success');
    } else {
      showModal({ title: 'Question Error', message: res.message, type: 'error' });
    }
  };

  const handleAnswerProductQuestion = async (question: ProductQuestion, answerText: string) => {
    const role: 'Admin' | 'Seller' = isVerifiedAdmin ? 'Admin' : 'Seller';
    const name = isVerifiedAdmin
      ? verifiedAdminRecord?.name || 'Smart Basket Admin'
      : currentUser?.sellerStoreName || currentUser?.name || 'Verified Seller';
    const res = await answerProductQuestionFirestore({
      question,
      answer: answerText,
      answeredBy: name,
      answeredRole: role,
    });
    if (res.success && res.item) {
      setProductQuestions((prev) => prev.map((q) => (q.id === res.item!.id ? res.item! : q)));
      showRiderToast('Reply published to product Q&A.', 'success');
    } else {
      showModal({ title: 'Reply Failed', message: res.message, type: 'error' });
    }
  };

  const wishlistProducts = useMemo(
    () =>
      wishlistIds
        .map((id) => publicProducts.find((p) => p.id === id) || products.find((p) => p.id === id))
        .filter((p): p is Product => Boolean(p)),
    [wishlistIds, publicProducts, products]
  );

  const handleSubmitVerifiedReview = async (payload: {
    rating: number;
    title: string;
    comment: string;
    photoUrl?: string;
  }) => {
    if (!reviewModalTarget || !currentUser || customerActionLockRef.current) return;
    customerActionLockRef.current = true;
    showLoader('Publishing verified review...');
    try {
      const res = await submitProductReviewFirestore({
        product: reviewModalTarget.product,
        order: reviewModalTarget.order,
        user: currentUser,
        rating: payload.rating,
        title: payload.title,
        comment: payload.comment,
        photoUrl: payload.photoUrl,
        existingReviews: allReviews,
      });
      if (res.success && res.review) {
        setAllReviews((prev) => [
          res.review!,
          ...prev.filter((r) => !(r.productId === res.review!.productId && r.userId === res.review!.userId)),
        ]);
        setReviewModalTarget(null);
        showModal({ title: 'Verified Review Published', message: res.message, type: 'success' });
      } else {
        showModal({ title: 'Review Not Allowed', message: res.message, type: 'error' });
      }
    } finally {
      hideLoader();
      customerActionLockRef.current = false;
    }
  };

  const handleShareProduct = async (prod: Product) => {
    const shareText = `Check out ${prod.name} at ${formatINR(prod.price)} on Smart Basket!`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: prod.name,
          text: shareText,
          url: window.location.href,
        });
        return;
      }
    } catch {
      // User dismissed or share unavailable
    }
    try {
      await navigator.clipboard.writeText(`${shareText} ${window.location.href}`);
      showModal({ title: 'Link Copied', message: 'Product link copied to clipboard. Ready to share!', type: 'success' });
    } catch {
      showModal({ title: 'Share Product', message: shareText, type: 'info' });
    }
  };

  const productOrderCounts = useMemo(
    () => computeRealProductOrderCounts(publicProducts, orders),
    [publicProducts, orders]
  );

  const effectiveCatalogFilters = useMemo<CatalogFilterState>(
    () => ({
      ...catalogFilters,
      categoryIds:
        catalogFilters.categoryIds.length > 0
          ? catalogFilters.categoryIds
          : filterCatId > 0
          ? [filterCatId]
          : [],
    }),
    [catalogFilters, filterCatId]
  );

  const filteredProducts = useMemo(
    () =>
      applyCatalogFiltersAndSort({
        products: publicProducts,
        categories,
        searchQuery,
        filters: effectiveCatalogFilters,
        maxPrice,
        sortBy,
        reviewStats: productReviewStats,
        orderCounts: productOrderCounts,
        extraServiceablePincodes,
        blockedPincodes: securitySettings.blockedPincodes,
      }),
    [
      publicProducts,
      categories,
      searchQuery,
      effectiveCatalogFilters,
      maxPrice,
      sortBy,
      productReviewStats,
      productOrderCounts,
      extraServiceablePincodes,
      securitySettings.blockedPincodes,
    ]
  );

  useEffect(() => {
    setShopVisibleCount(SHOP_PAGE_SIZE);
  }, [searchQuery, effectiveCatalogFilters, maxPrice, sortBy]);

  const paginatedShopProducts = useMemo(
    () => filteredProducts.slice(0, shopVisibleCount),
    [filteredProducts, shopVisibleCount]
  );

  const shopDidYouMean = useMemo(() => {
    if (!searchQuery.trim() || filteredProducts.length > 0) return null;
    return findDidYouMeanSuggestion(searchQuery, publicProducts, activeCategories);
  }, [searchQuery, filteredProducts.length, publicProducts, activeCategories]);

  const selectedProduct = useMemo(
    () => publicProducts.find((p) => p.id === selectedProductId) || products.find((p) => p.id === selectedProductId) || null,
    [publicProducts, products, selectedProductId]
  );

  const userOrders = useMemo(() => {
    if (!currentUser && !auth.currentUser) return [];
    const matcher = {
      uid: currentUser?.uid || auth.currentUser?.uid || '',
      numericId: currentUser?.id ?? null,
      email: currentUser?.email || auth.currentUser?.email || '',
      phoneNumber:
        auth.currentUser?.phoneNumber || currentUser?.phoneNumber || currentUser?.phone || '',
      phone: currentUser?.phone || auth.currentUser?.phoneNumber || '',
    };
    return orders
      .filter((o) => doesOrderMatchUser(o, matcher))
      .sort((a, b) => getOrderCreatedTimeMs(b) - getOrderCreatedTimeMs(a));
  }, [orders, currentUser]);

  const findDeliveredOrderForProduct = useCallback(
    (productId: number): Order | null => {
      return (
        userOrders.find(
          (ord) =>
            ord.status === 'Delivered' &&
            (ord.items || []).some((it) => Number(it.product_id) === Number(productId))
        ) || null
      );
    },
    [userOrders]
  );

  const isHistoryOrderStatus = (status?: string) => {
    const normalized = String(status || '').trim().toLowerCase();
    return normalized === 'delivered' || normalized === 'cancelled' || normalized === 'canceled';
  };

  const activeOrders = useMemo(
    () => userOrders.filter((o) => !isHistoryOrderStatus(o.status)),
    [userOrders]
  );
  const historyOrders = useMemo(
    () => userOrders.filter((o) => isHistoryOrderStatus(o.status)),
    [userOrders]
  );

  const deliveredUserOrders = useMemo(
    () => userOrders.filter((o) => o.status === 'Delivered'),
    [userOrders]
  );
  const deliveredOrdersCount = deliveredUserOrders.length;
  const isSmartBasketPlus = deliveredOrdersCount >= SMART_BASKET_PLUS_REQUIRED_ORDERS;

  // Fallback referral payout check when the friend's first delivered order is synced on their session
  useEffect(() => {
    if (
      !currentUser?.uid ||
      !currentUser.referredBy ||
      currentUser.referralRewardCredited !== false ||
      deliveredUserOrders.length === 0
    ) {
      return;
    }
    const firstDelivered = deliveredUserOrders[deliveredUserOrders.length - 1];
    claimPendingReferralRewardForUserFirestore(currentUser, firstDelivered).catch(() => {});
  }, [
    currentUser?.uid,
    currentUser?.referredBy,
    currentUser?.referralRewardCredited,
    deliveredUserOrders,
  ]);

  const selectedOrder = useMemo(
    () =>
      userOrders.find((o) => o.id === selectedOrderId) ||
      orders.find((o) => o.id === selectedOrderId) ||
      null,
    [userOrders, orders, selectedOrderId]
  );

  // Sync confirmedOrder with live Firestore `orders` subscription so payment status updates in real time
  const liveConfirmedOrder = useMemo(() => {
    if (!confirmedOrder) return null;
    return (
      userOrders.find(
        (o) =>
          (confirmedOrder.docId && o.docId === confirmedOrder.docId) ||
          o.id === confirmedOrder.id
      ) ||
      orders.find(
        (o) =>
          (confirmedOrder.docId && o.docId === confirmedOrder.docId) ||
          o.id === confirmedOrder.id
      ) ||
      confirmedOrder
    );
  }, [confirmedOrder, userOrders, orders]);

  const recentlyViewedProducts = useMemo(
    () =>
      recentlyViewedIds
        .map((id) => publicProducts.find((p) => p.id === id))
        .filter((p): p is Product => Boolean(p)),
    [recentlyViewedIds, publicProducts]
  );

  // Recommended For You: live Firestore catalog products ranked by user signals, ratings, discounts & freshness
  const homeRecommendedResult = useMemo(
    () =>
      getRecommendedForYouProducts({
        candidates: homeFilteredProducts,
        allProducts: publicProducts,
        recentlyViewedIds,
        wishlistIds,
        cartEntries: normalizedCart,
        userOrders,
        reviewStats: productReviewStats,
        limit: 8,
        avoidRepeatingRecentlyViewed:
          homeCategoryKey === 'all' && recentlyViewedProducts.length > 0,
      }),
    [
      homeFilteredProducts,
      publicProducts,
      recentlyViewedIds,
      recentlyViewedProducts.length,
      homeCategoryKey,
      wishlistIds,
      normalizedCart,
      userOrders,
      productReviewStats,
    ]
  );
  const homeRecommendedProducts = homeRecommendedResult.products;

  const compareProducts = useMemo(
    () =>
      compareIds
        .map((id) => publicProducts.find((p) => p.id === id))
        .filter((p): p is Product => Boolean(p)),
    [compareIds, publicProducts]
  );

  const toggleCompareProduct = (prod: Product) => {
    setCompareIds((prev) => {
      if (prev.includes(prod.id)) {
        return prev.filter((id) => id !== prod.id);
      }
      if (prev.length >= 4) {
        showRiderToast('You can compare up to 4 products side by side.', 'info');
        return prev;
      }
      showRiderToast(`${prod.name} added to Compare.`, 'success');
      return [...prev, prod.id];
    });
  };

  const handleTogglePriceDropAlert = async (prod: Product) => {
    if (!activeCustomerUid) {
      showModal({
        title: 'Sign In Required',
        message: 'Please sign in to activate real-time Price Drop Alerts for this product.',
        type: 'info',
        confirmText: 'Go to Login',
        onConfirm: () => setPage('login'),
      });
      return;
    }
    const res = await togglePriceDropAlertFirestore(activeCustomerUid, prod);
    showRiderToast(res.message, res.success ? 'success' : 'info');
  };

  const openOrderDetail = (ord: Order) => {
    setSelectedOrderId(ord.id);
    setPage('order_detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openProductDetail = (prod: Product) => {
    setSelectedProductId(prod.id);
    const nextViewed = recordRecentlyViewedLocal(prod.id);
    setRecentlyViewedIds(nextViewed);
    if (activeCustomerUid) {
      recordUserRecentlyViewedFirestore(activeCustomerUid, prod.id, nextViewed).catch(() => {});
    }
    setPage('detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBuyAgain = (ord: Order) => {
    const addedNames: string[] = [];
    const skippedNames: string[] = [];

    setCart((prev) => {
      let nextCart = [...prev];
      ord.items.forEach((it) => {
        const liveProd =
          publicProducts.find((p) => p.id === it.product_id) ||
          products.find((p) => p.id === it.product_id);
        if (!liveProd || liveProd.stock <= 0) {
          skippedNames.push(it.product_name);
          return;
        }
        const desiredQty = Math.max(1, Math.min(liveProd.stock, Math.floor(Number(it.quantity) || 1)));
        const entryKey = getCartEntryKey(liveProd.id, it.selectedVariant);
        const existingIdx = nextCart.findIndex(
          (c) => getCartEntryKey(c.product.id, c.selectedVariant) === entryKey
        );
        if (existingIdx !== -1) {
          const mergedQty = Math.min(liveProd.stock, nextCart[existingIdx].quantity + desiredQty);
          nextCart[existingIdx] = {
            product: liveProd,
            quantity: mergedQty,
            selectedVariant: it.selectedVariant,
          };
        } else {
          nextCart.push({
            product: liveProd,
            quantity: desiredQty,
            selectedVariant: it.selectedVariant,
          });
        }
        addedNames.push(liveProd.name);
      });
      if (addedNames.length > 0) {
        void saveUserCartFirestore(activeCustomerUid || undefined, nextCart);
      }
      return nextCart;
    });

    if (addedNames.length === 0) {
      showModal({
        title: 'Items Out of Stock',
        message: 'None of the items from this order are currently in stock.',
        type: 'error',
      });
      return;
    }

    setPage('cart');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (skippedNames.length > 0) {
      showModal({
        title: 'Added Available Items to Cart',
        message: `${addedNames.length} in-stock item(s) added to your Cart. Out of stock & skipped: ${skippedNames.join(', ')}.`,
        type: 'info',
      });
    }
  };

  const addToCart = (prod: Product, qty = 1, buyNow = false, selectedVariant?: string) => {
    if (prod.stock <= 0) {
      showModal({ title: 'Out of Stock', message: 'This item is currently unavailable.', type: 'error' });
      return;
    }
    const safeAddQty = Math.max(1, Math.floor(Number(qty) || 1));
    const resolvedVariant =
      selectedVariant ||
      (prod.variants && prod.variants.length > 0
        ? prod.variants
            .map((g) => (g.options[0] ? `${g.label}: ${g.options[0]}` : ''))
            .filter(Boolean)
            .join(' · ')
        : undefined);
    const targetKey = getCartEntryKey(prod.id, resolvedVariant);

    showLoader(buyNow ? 'Preparing checkout...' : 'Adding to cart...');
    window.setTimeout(() => {
      setCart((prev) => {
        const existing = prev.find(
          (c) => getCartEntryKey(c.product.id, c.selectedVariant) === targetKey
        );
        const maxStock = Math.max(1, Number(prod.stock) || 99);
        const nextCart = existing
          ? prev.map((c) =>
              getCartEntryKey(c.product.id, c.selectedVariant) === targetKey
                ? {
                    ...c,
                    product: prod,
                    quantity: Math.min(maxStock, Number(c.quantity) + safeAddQty),
                    selectedVariant: resolvedVariant,
                  }
                : c
            )
          : [
              ...prev,
              {
                product: prod,
                quantity: Math.min(maxStock, safeAddQty),
                selectedVariant: resolvedVariant,
              },
            ];
        void saveUserCartFirestore(activeCustomerUid || undefined, nextCart);
        return nextCart;
      });
      hideLoader();
      if (buyNow) {
        setPage('checkout');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        showRiderToast(
          `${prod.name}${resolvedVariant ? ` (${resolvedVariant})` : ''} added to Cart`,
          'success'
        );
      }
    }, 120);
  };

  const updateCartQty = (productId: number, qty: number, selectedVariant?: string) => {
    const liveProd = products.find((p) => p.id === productId);
    const matchEntry = (c: CartEntry) =>
      selectedVariant !== undefined
        ? getCartEntryKey(c.product.id, c.selectedVariant) ===
          getCartEntryKey(productId, selectedVariant)
        : c.product.id === productId;

    setCart((prev) => {
      const nextCart =
        qty <= 0
          ? prev.filter((c) => !matchEntry(c))
          : prev.map((c) => {
              if (!matchEntry(c)) return c;
              const maxStock = Math.max(1, Number(liveProd?.stock ?? c.product.stock) || 99);
              return {
                ...c,
                product: liveProd || c.product,
                quantity: Math.min(maxStock, Math.floor(Number(qty) || 1)),
              };
            });
      void saveUserCartFirestore(activeCustomerUid || undefined, nextCart);
      return nextCart;
    });
  };

  const markOnboardingComplete = useCallback(() => {
    try {
      localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
    } catch {
      // ignore storage errors
    }
    setHasCompletedOnboarding(true);
  }, []);

  const completeCustomerLogin = (user: User) => {
    markOnboardingComplete();
    refreshLocalSession();
    setCurrentUser(user);
    setAuthError('');
    setAuthPassword('');
    setPage('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void requestNotificationPermission({ silentIfPromptedBefore: true });
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authBusy) return;
    const email = authEmail.trim();
    if (!email || !authPassword) {
      setAuthError('Please enter your email address and password.');
      return;
    }

    setAuthError('');
    setAuthBusy(true);
    isAuthActionInFlightRef.current = true;
    showLoader('Signing in...');

    try {
      // Auto-detect Delivery Partner credentials first (by email / phone / Rider ID + PIN)
      const riderCheck = await authenticateDeliveryBoyFirestore(email, authPassword);
      if (riderCheck.success && riderCheck.rider) {
        setCurrentRider(riderCheck.rider);
        setAuthPassword('');
        setMode('rider');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (riderCheck.pendingKyc) {
        setAuthError(riderCheck.message);
        return;
      }

      const cred = await signInWithEmailAndPassword(auth, email, authPassword);
      const fsRes = await syncUserProfileFirestore({
        uid: cred.user.uid,
        name: cred.user.displayName || undefined,
        email: cred.user.email || email,
        phone: cred.user.phoneNumber || undefined,
      });
      if (!fsRes.success && fsRes.message.includes('suspended')) {
        setAuthError(fsRes.message);
        return;
      }
      const res = syncFirebaseCustomerLocal({
        uid: cred.user.uid,
        docId: cred.user.uid,
        name: fsRes.user?.name || cred.user.displayName || undefined,
        email: cred.user.email || email,
        phone: fsRes.user?.phone || cred.user.phoneNumber || undefined,
        address: fsRes.user?.address,
        role: fsRes.user?.role,
        isSeller: fsRes.user?.isSeller,
        sellerStoreName: fsRes.user?.sellerStoreName,
      });
      if (!res.success || !res.user) {
        setAuthError(res.message || 'Unable to sign in.');
        return;
      }
      completeCustomerLogin(res.user);
    } catch (error) {
      setAuthError(getFirebaseAuthErrorMessage(error));
    } finally {
      isAuthActionInFlightRef.current = false;
      hideLoader();
      setAuthBusy(false);
    }
  };

  const handleEmailSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authBusy) return;
    const name = authName.trim();
    const cleanDigits = authPhone.replace(/\D/g, '').slice(-10);
    const email = authEmail.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    setDuplicateAccountNotice(false);

    if (!name || name.length < 2) {
      setAuthError('Please enter your full name.');
      return;
    }
    if (!isValidIndianMobile(cleanDigits)) {
      setAuthError('Please enter a valid 10-digit Indian mobile number (starting with 6–9).');
      return;
    }
    if (!email || !emailRegex.test(email)) {
      setAuthError('Please enter a valid email address.');
      return;
    }
    if (authPassword.length < 6) {
      setAuthError('Password must be at least 6 characters long.');
      return;
    }
    if (!acceptedSignupTerms) {
      setAuthError('Please accept the Terms & Conditions and Privacy Policy to create your account.');
      return;
    }

    setAuthError('');
    setAuthBusy(true);
    isAuthActionInFlightRef.current = true;
    showLoader('Checking account & creating profile...');

    try {
      // Duplicate account pre-check via Firebase Auth (best-effort when Email Enumeration Protection allows)
      try {
        const methods = await fetchSignInMethodsForEmail(auth, email);
        if (methods && methods.length > 0) {
          setDuplicateAccountNotice(true);
          setAuthError('An account with this email already exists. Please sign in or reset your password.');
          return;
        }
      } catch {
        // Proceed to Firebase Auth createUserWithEmailAndPassword which enforces uniqueness authoritatively
      }

      const termsAcceptedAt = new Date().toISOString();
      const cred = await createUserWithEmailAndPassword(auth, email, authPassword);
      await updateProfile(cred.user, { displayName: name }).catch(() => {});
      const fsRes = await syncUserProfileFirestore({
        uid: cred.user.uid,
        name,
        email: cred.user.email || email,
        phone: cleanDigits,
        termsAcceptedAt,
      });
      const res = syncFirebaseCustomerLocal({
        uid: cred.user.uid,
        docId: cred.user.uid,
        name: fsRes.user?.name || name,
        email: cred.user.email || email,
        phone: fsRes.user?.phone || cleanDigits,
        address: fsRes.user?.address,
        role: fsRes.user?.role,
        isSeller: fsRes.user?.isSeller,
        sellerStoreName: fsRes.user?.sellerStoreName,
        termsAcceptedAt,
      });
      if (!res.success || !res.user) {
        setAuthError(res.message || 'Unable to create account.');
        return;
      }
      setAcceptedSignupTerms(false);
      completeCustomerLogin(res.user);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code || '';
      if (code === 'auth/email-already-in-use') {
        setDuplicateAccountNotice(true);
      }
      setAuthError(getFirebaseAuthErrorMessage(error));
    } finally {
      isAuthActionInFlightRef.current = false;
      hideLoader();
      setAuthBusy(false);
    }
  };

  const handleSendPasswordReset = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (forgotPasswordBusy) return;
    const cleanEmail = (forgotPasswordEmail || authEmail).trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setForgotPasswordFeedback({
        type: 'error',
        message: 'Please enter a valid email address to receive a password reset link.',
      });
      return;
    }

    setForgotPasswordBusy(true);
    setForgotPasswordFeedback(null);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setForgotPasswordFeedback({
        type: 'success',
        message: `Password reset email sent to ${cleanEmail}. Check your inbox and spam folder to set a new password.`,
      });
    } catch (error) {
      const code = (error as { code?: string } | null)?.code || '';
      setForgotPasswordFeedback({
        type: 'error',
        message:
          code === 'auth/user-not-found'
            ? 'No account was found with this email address.'
            : getFirebaseAuthErrorMessage(error),
      });
    } finally {
      setForgotPasswordBusy(false);
    }
  };

  const resetRecaptchaVerifier = () => {
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // ignore clear error
      }
      recaptchaVerifierRef.current = null;
    }
  };

  const handleSendPhoneOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (authBusy || phoneOtpCooldown > 0) return;

    const cleanDigits = phoneOtpNumber.replace(/\D/g, '').slice(-10);
    if (!isValidIndianMobile(cleanDigits)) {
      setAuthError('Please enter a valid 10-digit Indian mobile number (starting with 6–9).');
      return;
    }

    setAuthError('');
    setPhoneOtpInfo('');
    setAuthBusy(true);
    showLoader('Requesting Firebase SMS OTP...');

    try {
      resetRecaptchaVerifier();
      const container = document.getElementById('sb-phone-recaptcha-container');
      if (!container) {
        setAuthError('Verification container is not ready. Please reload and try again.');
        return;
      }
      const verifier = new RecaptchaVerifier(auth, 'sb-phone-recaptcha-container', {
        size: 'invisible',
      });
      recaptchaVerifierRef.current = verifier;

      const confirmation = await signInWithPhoneNumber(auth, `+91${cleanDigits}`, verifier);
      phoneConfirmationRef.current = confirmation;
      setPhoneOtpStep('verify');
      setPhoneOtpCode('');
      setPhoneOtpCooldown(60);
      setPhoneOtpInfo(`6-digit SMS OTP sent to +91 ${cleanDigits}.`);
    } catch (error) {
      resetRecaptchaVerifier();
      setAuthError(getFirebaseAuthErrorMessage(error));
    } finally {
      hideLoader();
      setAuthBusy(false);
    }
  };

  const handleVerifyPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authBusy) return;
    const cleanCode = phoneOtpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setAuthError('Please enter the 6-digit OTP sent via SMS.');
      return;
    }
    if (!phoneConfirmationRef.current) {
      setAuthError('OTP session expired. Please request a fresh OTP.');
      setPhoneOtpStep('phone');
      return;
    }

    setAuthError('');
    setAuthBusy(true);
    isAuthActionInFlightRef.current = true;
    showLoader('Verifying OTP...');

    try {
      const cred = await phoneConfirmationRef.current.confirm(cleanCode);
      const cleanPhone = (cred.user.phoneNumber || phoneOtpNumber).replace(/\D/g, '').slice(-10);
      const fsRes = await syncUserProfileFirestore({
        uid: cred.user.uid,
        name: cred.user.displayName || undefined,
        email: cred.user.email || undefined,
        phone: cleanPhone,
      });
      if (!fsRes.success && fsRes.message.includes('suspended')) {
        setAuthError(fsRes.message);
        return;
      }
      const res = syncFirebaseCustomerLocal({
        uid: cred.user.uid,
        docId: cred.user.uid,
        name: fsRes.user?.name || cred.user.displayName || undefined,
        email: fsRes.user?.email || cred.user.email || '',
        phone: fsRes.user?.phone || cleanPhone,
        address: fsRes.user?.address,
        role: fsRes.user?.role,
        isSeller: fsRes.user?.isSeller,
        sellerStoreName: fsRes.user?.sellerStoreName,
        deletionRequested: fsRes.user?.deletionRequested,
        deletionRequestedAt: fsRes.user?.deletionRequestedAt,
        deletionReason: fsRes.user?.deletionReason,
        deletionStatus: fsRes.user?.deletionStatus,
      });
      if (!res.success || !res.user) {
        setAuthError(res.message || 'Unable to verify mobile OTP.');
        return;
      }
      phoneConfirmationRef.current = null;
      resetRecaptchaVerifier();
      setPhoneOtpStep('phone');
      setPhoneOtpCode('');
      setPhoneOtpCooldown(0);
      setPhoneOtpInfo('');
      completeCustomerLogin(res.user);
    } catch (error) {
      setAuthError(getFirebaseAuthErrorMessage(error));
    } finally {
      isAuthActionInFlightRef.current = false;
      hideLoader();
      setAuthBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (authBusy) return;
    setAuthError('');
    setDuplicateAccountNotice(false);
    setAuthBusy(true);
    isAuthActionInFlightRef.current = true;
    showLoader('Connecting with Google...');

    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const email = cred.user.email;
      if (!email) {
        setAuthError('Google account did not return an email address.');
        return;
      }
      const fsRes = await syncUserProfileFirestore({
        uid: cred.user.uid,
        name: cred.user.displayName || undefined,
        email,
        phone: cred.user.phoneNumber || undefined,
      });
      if (!fsRes.success && fsRes.message.includes('suspended')) {
        setAuthError(fsRes.message);
        return;
      }
      const res = syncFirebaseCustomerLocal({
        uid: cred.user.uid,
        docId: cred.user.uid,
        name: fsRes.user?.name || cred.user.displayName || undefined,
        email,
        phone: fsRes.user?.phone || cred.user.phoneNumber || undefined,
        address: fsRes.user?.address,
        role: fsRes.user?.role,
        isSeller: fsRes.user?.isSeller,
        sellerStoreName: fsRes.user?.sellerStoreName,
        deletionRequested: fsRes.user?.deletionRequested,
        deletionRequestedAt: fsRes.user?.deletionRequestedAt,
        deletionReason: fsRes.user?.deletionReason,
        deletionStatus: fsRes.user?.deletionStatus,
      });
      if (!res.success || !res.user) {
        setAuthError(res.message || 'Unable to sign in with Google.');
        return;
      }
      completeCustomerLogin(res.user);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/cancelled-popup-request'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectError) {
          setAuthError(getFirebaseAuthErrorMessage(redirectError));
        }
      } else {
        setAuthError(getFirebaseAuthErrorMessage(error));
      }
    } finally {
      isAuthActionInFlightRef.current = false;
      hideLoader();
      setAuthBusy(false);
    }
  };

  const handleCustomerLogout = () => {
    setStoredCurrentUser(null);
    setCurrentUser(null);
    setOrders([]);
    setSavedAddresses([]);
    setSelectedAddressId('');
    setSavedAddress(null);
    setCart([]);
    setWishlistIds([]);
    setAppliedCouponCode('');
    setAuthError('');
    setAuthPassword('');
    setDuplicateAccountNotice(false);
    setForgotPasswordOpen(false);
    setForgotPasswordFeedback(null);
    setPhoneOtpStep('phone');
    setPhoneOtpCode('');
    setPhoneOtpCooldown(0);
    setPhoneOtpInfo('');
    phoneConfirmationRef.current = null;
    resetRecaptchaVerifier();
    setIsVerifiedAdmin(false);
    setVerifiedAdminRecord(null);
    setMode('user');
    signOut(auth).catch(() => {});
    setSidebarOpen(false);
    setPage('login');
  };

  const handlePlaceOrder = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (checkoutLockRef.current || isCheckoutProcessing) {
      return;
    }
    if (!currentUser) {
      showModal({
        title: 'Sign In Required',
        message: 'Please sign in or create an account to confirm your order.',
        type: 'info',
        confirmText: 'Go to Login',
        onConfirm: () => setPage('login'),
      });
      return;
    }

    const blockedAccount =
      isUserAccountSuspended(currentUser) ||
      (await checkUserBlockedFirestore(
        currentUser.uid || auth.currentUser?.uid || String(currentUser.id),
        currentUser.email || auth.currentUser?.email || ''
      ));
    if (blockedAccount) {
      if (!isUserAccountSuspended(currentUser)) {
        const blockedUser: User = { ...currentUser, status: 'suspended' };
        setCurrentUser(blockedUser);
        setStoredCurrentUser(blockedUser);
      }
      showModal({
        title: 'Account Suspended',
        message: currentUser.suspensionReason
          ? `Your account has been suspended by the administrator and cannot place new orders. Reason: ${currentUser.suspensionReason}`
          : 'Your account has been suspended by the administrator and cannot place new orders. Please contact support for assistance.',
        type: 'error',
      });
      return;
    }

    const cleanCheckoutName = checkoutName.trim();
    const cleanCheckoutPhone = checkoutPhone.replace(/\D/g, '').slice(-10);
    const cleanCheckoutAddress = checkoutAddress.trim();
    const checkoutPincode = extractPincodeFromAddress(cleanCheckoutAddress);

    if (cleanCheckoutName.length < 2) {
      showModal({
        title: 'Valid Name Required',
        message: 'Please enter the recipient full name (at least 2 characters).',
        type: 'error',
      });
      return;
    }
    if (!isValidIndianMobile(cleanCheckoutPhone)) {
      showModal({
        title: 'Invalid Phone Number',
        message: 'Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.',
        type: 'error',
      });
      return;
    }
    const buyerUid = auth.currentUser?.uid || currentUser.uid || String(currentUser.id);
    const buyerEmail = auth.currentUser?.email || currentUser.email || '';

    const logCheckoutFailure = (
      stage: 'validation' | 'stock' | 'coupon' | 'payment' | 'gateway' | 'transaction',
      reason: string,
      extra?: { idempotencyKey?: string; razorpayOrderId?: string; razorpayPaymentId?: string }
    ) => {
      void logFailedCheckoutFirestore({
        userId: buyerUid,
        userEmail: buyerEmail,
        customerName: cleanCheckoutName,
        stage,
        paymentMethod,
        reason,
        amount: checkoutPayableTotal,
        pincode: checkoutPincode,
        itemCount: cartCount,
        ...extra,
      });
    };

    if (!isValidIndianPincodeFormat(checkoutPincode)) {
      const msg =
        'Please include a valid 6-digit pincode in your delivery address (for example, 100001).';
      logCheckoutFailure('validation', msg);
      showModal({ title: 'Valid 6-Digit Pincode Required', message: msg, type: 'error' });
      return;
    }

    const livePinCheck = checkPincodeServiceability(checkoutPincode, {
      extraServiceablePincodes,
      blockedPincodes: securitySettings.blockedPincodes,
    });
    if (!livePinCheck.serviceable) {
      const msg =
        livePinCheck.warning ||
        `Delivery is currently not available for PIN code ${checkoutPincode}. Please select a serviceable address.`;
      logCheckoutFailure('validation', msg);
      showModal({ title: 'Unserviceable PIN Code', message: msg, type: 'error' });
      return;
    }

    if (normalizedCart.length === 0) {
      showModal({
        title: 'Cart Empty',
        message: 'Add at least one item to your cart before placing an order.',
        type: 'error',
      });
      return;
    }

    if (checkoutExceedsMaxItems) {
      const msg = `Maximum ${checkoutAdminSettings.maxItemsPerOrder} items allowed per order. Please reduce cart quantity.`;
      logCheckoutFailure('validation', msg);
      showModal({ title: 'Item Limit Exceeded', message: msg, type: 'error' });
      return;
    }
    if (checkoutBelowMinOrder) {
      const msg = `Minimum order subtotal is ${formatINR(checkoutAdminSettings.minOrderValue)}. Please add more items to proceed.`;
      logCheckoutFailure('validation', msg);
      showModal({ title: 'Minimum Order Not Met', message: msg, type: 'error' });
      return;
    }
    if (checkoutExceedsMaxOrder) {
      const msg = `Maximum single order value is ${formatINR(checkoutAdminSettings.maxOrderValue)}. Please split your order.`;
      logCheckoutFailure('validation', msg);
      showModal({ title: 'Order Value Limit Exceeded', message: msg, type: 'error' });
      return;
    }

    if (
      (paymentMethod === 'UPI' && !checkoutAdminSettings.upiEnabled) ||
      (paymentMethod === 'Card / NetBanking' && !checkoutAdminSettings.cardNetbankingEnabled) ||
      (paymentMethod === 'Cash on Delivery' && !isCodAvailableForOrder)
    ) {
      const msg =
        paymentMethod === 'Cash on Delivery' && checkoutExceedsCodLimit
          ? `Cash on Delivery is limited to orders up to ${formatINR(checkoutAdminSettings.maxCodOrderValue)}. Please select UPI or Card/NetBanking.`
          : `${paymentMethod} is currently disabled by store administration. Please choose another payment method.`;
      logCheckoutFailure('validation', msg);
      showModal({ title: 'Payment Method Unavailable', message: msg, type: 'error' });
      return;
    }

    const invalidCartEntry = normalizedCart.find(
      (c) =>
        !Number.isFinite(Number(c.quantity)) ||
        !Number.isInteger(Number(c.quantity)) ||
        Number(c.quantity) <= 0 ||
        !Number.isFinite(Number(c.product.price)) ||
        Number(c.product.price) < 0
    );
    if (invalidCartEntry || !Number.isFinite(checkoutPayableTotal) || checkoutPayableTotal < 0) {
      const msg = 'Every cart item must have a quantity greater than 0 and a valid non-negative price.';
      logCheckoutFailure('validation', msg);
      showModal({ title: 'Invalid Cart Values', message: msg, type: 'error' });
      return;
    }

    const outOfStockItem = normalizedCart.find(
      (c) => c.product.stock <= 0 || c.quantity > c.product.stock
    );
    if (outOfStockItem) {
      const msg =
        outOfStockItem.product.stock <= 0
          ? `${outOfStockItem.product.name} is currently Out of Stock. Please remove it from your cart to continue.`
          : `Only ${outOfStockItem.product.stock} unit(s) of ${outOfStockItem.product.name} left in stock.`;
      logCheckoutFailure('stock', msg);
      showModal({ title: 'Insufficient Stock', message: msg, type: 'error' });
      return;
    }

    const orderedQuantities = normalizedCart.map((c) => ({
      productId: c.product.id,
      quantity: Math.max(1, Math.floor(Number(c.quantity) || 1)),
    }));

    const addressSnapshot: OrderAddressSnapshot = {
      label: savedAddress?.label || 'Home',
      name: cleanCheckoutName,
      phone: cleanCheckoutPhone,
      fullAddress: cleanCheckoutAddress,
      pincode: checkoutPincode,
    };

    // Re-validate applied coupon right before checkout (expiry, category scope, min order, per-user limit)
    if (appliedCouponCode.trim()) {
      const latestPromo = promoCodes.find(
        (p) => p.code.toUpperCase() === appliedCouponCode.trim().toUpperCase()
      );
      const liveEval = evaluatePromoForCart({
        promo: latestPromo,
        cartEntries: normalizedCart,
        subtotal: cartTotal,
        categories,
        userId: buyerUid,
        userOrders: orders,
      });
      if (!liveEval.eligible) {
        const msg =
          liveEval.reason ||
          `Promo code ${appliedCouponCode} is no longer valid for this order and has been removed. Please review your total and confirm again.`;
        logCheckoutFailure('coupon', msg);
        setAppliedCouponCode('');
        showModal({
          title: 'Coupon No Longer Eligible',
          message: msg,
          type: 'error',
        });
        return;
      }
    }

    // Acquire duplicate-submission lock
    checkoutLockRef.current = true;
    setIsCheckoutProcessing(true);
    setCheckoutPaymentBanner(null);

    const checkoutFingerprint = JSON.stringify({
      uid: buyerUid,
      phone: cleanCheckoutPhone,
      pincode: checkoutPincode,
      address: cleanCheckoutAddress,
      coupon: checkoutCouponDiscount > 0 ? appliedCouponCode : '',
      coins: checkoutSmartCoinsDiscount,
      total: checkoutPayableTotal,
      items: normalizedCart.map(
        (c) => `${c.product.docId || c.product.id}:${c.quantity}:${c.selectedVariant || ''}`
      ),
    });

    // For online checkout, reuse the active idempotency key when the exact same cart/address is retried
    // so Cloud Function `createRazorpayOrder` replays the existing PENDING order instead of creating duplicates.
    // For COD, always generate an independent fresh key so COD never collides with an online payment attempt.
    let idempotencyKey: string;
    if (paymentMethod === 'Cash on Delivery') {
      idempotencyKey = generateCheckoutIdempotencyKey(buyerUid);
      activeIdempotencyKeyRef.current = null;
      activeCheckoutFingerprintRef.current = null;
      setPendingRetryOrder(null);
    } else if (
      activeIdempotencyKeyRef.current &&
      activeCheckoutFingerprintRef.current === checkoutFingerprint
    ) {
      idempotencyKey = activeIdempotencyKeyRef.current;
    } else {
      idempotencyKey = generateCheckoutIdempotencyKey(buyerUid);
      activeIdempotencyKeyRef.current = idempotencyKey;
      activeCheckoutFingerprintRef.current = checkoutFingerprint;
      if (pendingRetryOrder && pendingRetryOrder.fingerprint !== checkoutFingerprint) {
        setPendingRetryOrder(null);
      }
    }

    const releaseCheckoutLock = () => {
      checkoutLockRef.current = false;
      setIsCheckoutProcessing(false);
    };

    const clearCheckoutIdempotencyState = () => {
      activeIdempotencyKeyRef.current = null;
      activeCheckoutFingerprintRef.current = null;
      setPendingRetryOrder(null);
    };

    const applyLocalPostOrderState = (placedOrder: Order, bannerPaymentId?: string) => {
      clearCheckoutIdempotencyState();
      if (checkoutCouponDiscount > 0 && appliedCouponCode) {
        incrementPromoCodeUsageFirestore(appliedCouponCode, buyerUid).catch(() => {});
      }
      const qtyByProductId = new Map<number, number>();
      orderedQuantities.forEach((item) => {
        qtyByProductId.set(item.productId, (qtyByProductId.get(item.productId) || 0) + item.quantity);
      });
      setProducts((prev) =>
        prev.map((p) => {
          const deduct = qtyByProductId.get(p.id);
          if (!deduct) return p;
          return { ...p, stock: Math.max(0, Math.floor(Number(p.stock) - deduct)) };
        })
      );
      void saveUserCartFirestore(activeCustomerUid || undefined, []);
      setCart([]);
      setAppliedCouponCode('');
      setUseSmartCoins(false);
      setOrderTab('active');
      setOrders((prev) => {
        const exists = prev.some(
          (o) =>
            (placedOrder.docId && o.docId === placedOrder.docId) ||
            o.id === placedOrder.id
        );
        return exists
          ? prev.map((o) =>
              (placedOrder.docId && o.docId === placedOrder.docId) || o.id === placedOrder.id
                ? placedOrder
                : o
            )
          : [placedOrder, ...prev];
      });
      setShowAbandonedCartBanner(false);
      setAbandonedCartDismissed(false);
      setCheckoutPaymentBanner({
        type: 'success',
        title: 'Payment Successful',
        message: `Order #${placedOrder.id} confirmed!`,
        paymentId: bannerPaymentId,
      });
      setConfirmedOrder(placedOrder);
      setPage('order_confirmed');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      const placedUserKey = activeCustomerUid || buyerEmail || String(currentUser.id);
      void notifyOrderPlacedAndSeedStatus(placedUserKey, placedOrder);
    };

    // Completes UI sync for an order already created (`PENDING`) & verified (`PAID`) or confirmed (`COD`) by Firebase Cloud Functions.
    // NEVER calls `placeOrderFirestore` so duplicate Firestore orders can never occur.
    const completeCloudVerifiedOrder = async (params: {
      orderDocId: string;
      orderNumericId: number;
      orderNumber?: string;
      razorpayPaymentId?: string;
      razorpayOrderId?: string;
      methodLabel: string;
      paymentStatus?: PaymentStatus;
      paymentVerified?: boolean;
      amountInr: number;
      verifiedAt?: string;
    }) => {
      try {
        const fetchedOrder = await fetchOrderByDocIdFirestore(params.orderDocId);
        const nowIso = params.verifiedAt || new Date().toISOString();
        const resolvedPaymentStatus: PaymentStatus = params.paymentStatus || 'PAID';
        const resolvedVerified =
          params.paymentVerified !== undefined
            ? params.paymentVerified
            : resolvedPaymentStatus === 'PAID';
        const confirmedOrderObj: Order = fetchedOrder || {
          id: params.orderNumericId,
          orderNumber: params.orderNumber || `SB-${params.orderNumericId}`,
          docId: params.orderDocId,
          user_id: currentUser.id,
          userId: buyerUid,
          name: cleanCheckoutName,
          phone: cleanCheckoutPhone,
          email: buyerEmail,
          customerEmail: buyerEmail,
          address: cleanCheckoutAddress,
          pincode: checkoutPincode,
          addressSnapshot,
          total_amount: params.amountInr,
          total: params.amountInr,
          taxAmount: checkoutTaxAmount,
          taxRatePercent,
          taxInclusive,
          deliveryFee: checkoutDeliveryFee,
          deliveryMethodId: activeDeliveryMethod?.id,
          deliveryMethodLabel: activeDeliveryMethod?.label,
          estimatedDeliveryWindow: activeDeliveryMethod?.estimatedWindow,
          sellerDeliveryBreakdown: checkoutSellerDeliveryBreakdown,
          platformFee: checkoutPlatformFee,
          couponCode: checkoutCouponDiscount > 0 ? appliedCouponCode : undefined,
          couponDiscount: checkoutCouponDiscount,
          smartCoinsUsed: checkoutSmartCoinsDiscount,
          smartCoinsDiscount: checkoutSmartCoinsDiscount,
          paymentMethod: params.methodLabel,
          paymentStatus: resolvedPaymentStatus,
          paymentVerified: resolvedVerified,
          razorpayPaymentId: params.razorpayPaymentId,
          razorpayOrderId: params.razorpayOrderId,
          paymentVerifiedAt: resolvedVerified ? nowIso : undefined,
          status: 'Confirmed',
          stockDeducted: true,
          created_at: nowIso,
          createdAt: nowIso,
          items: normalizedCart.map((c, idx) => ({
            id: idx + 1,
            order_id: params.orderNumericId,
            product_id: c.product.id,
            product_doc_id: c.product.docId,
            product_name: c.product.name,
            product_image: c.product.image,
            selectedVariant: c.selectedVariant,
            quantity: c.quantity,
            price: c.product.price,
            sellerId: c.product.sellerId,
            sellerEmail: c.product.sellerEmail,
            sellerName: c.product.sellerName,
          })),
        };
        applyLocalPostOrderState(confirmedOrderObj, params.razorpayPaymentId);
      } finally {
        hideLoader();
        releaseCheckoutLock();
      }
    };

    const finalizeOrder = async (paymentMeta: {
      methodLabel: string;
      paymentStatus: PaymentStatus;
      paymentVerified: boolean;
      verificationMode: 'server_hmac' | 'direct_live_spark' | 'cod';
      razorpayPaymentId?: string;
      razorpayOrderId?: string;
      razorpaySignature?: string;
      paymentVerifiedAt?: string;
    }) => {
      showLoader('Locking inventory & placing order...');
      try {
        const res = await placeOrderFirestore({
          userId: buyerUid,
          numericUserId: currentUser.id,
          name: cleanCheckoutName,
          phone: cleanCheckoutPhone,
          email: buyerEmail,
          address: cleanCheckoutAddress,
          paymentMethod: paymentMeta.methodLabel,
          paymentStatus: paymentMeta.paymentStatus,
          paymentVerified: paymentMeta.paymentVerified,
          verificationMode: paymentMeta.verificationMode,
          razorpayPaymentId: paymentMeta.razorpayPaymentId,
          razorpayOrderId: paymentMeta.razorpayOrderId,
          razorpay_payment_id: paymentMeta.razorpayPaymentId,
          razorpay_order_id: paymentMeta.razorpayOrderId,
          razorpaySignature: paymentMeta.razorpaySignature,
          paymentVerifiedAt: paymentMeta.paymentVerifiedAt,
          idempotencyKey,
          deliveryFee: checkoutDeliveryFee,
          platformFee: checkoutPlatformFee,
          taxAmount: checkoutTaxAmount,
          taxRatePercent,
          taxInclusive,
          deliveryMethodId: activeDeliveryMethod?.id,
          deliveryMethodLabel: activeDeliveryMethod?.label,
          estimatedDeliveryWindow: activeDeliveryMethod?.estimatedWindow,
          addressSnapshot,
          sellerDeliveryBreakdown: checkoutSellerDeliveryBreakdown,
          couponCode: checkoutCouponDiscount > 0 ? appliedCouponCode : '',
          couponDiscount: checkoutCouponDiscount,
          smartCoinsUsed: checkoutSmartCoinsDiscount,
          smartCoinsDiscount: checkoutSmartCoinsDiscount,
          items: normalizedCart.map((c) => ({
            product: c.product,
            quantity: c.quantity,
            selectedVariant: c.selectedVariant,
          })),
        });
        hideLoader();
        if (res.success) {
          if (res.order) {
            if (paymentMeta.razorpayPaymentId) {
              void recordPaymentAuditLogFirestore({
                id: paymentMeta.razorpayPaymentId,
                orderId: res.order.id,
                orderDocId: res.order.docId,
                userId: buyerUid,
                userEmail: buyerEmail,
                amount: checkoutPayableTotal,
                currency: 'INR',
                provider: 'razorpay',
                razorpayPaymentId: paymentMeta.razorpayPaymentId,
                razorpayOrderId: paymentMeta.razorpayOrderId,
                razorpaySignature: paymentMeta.razorpaySignature,
                verificationStatus: paymentMeta.paymentVerified ? 'VERIFIED' : 'UNVERIFIED',
                verificationMessage: paymentMeta.paymentVerified
                  ? 'Server HMAC-SHA256 verified and linked to order.'
                  : 'Razorpay Live Checkout payment captured and linked to order.',
                verifiedAt: paymentMeta.paymentVerifiedAt,
              });
            } else {
              void recordPaymentAuditLogFirestore({
                orderId: res.order.id,
                orderDocId: res.order.docId,
                userId: buyerUid,
                userEmail: buyerEmail,
                amount: checkoutPayableTotal,
                currency: 'INR',
                provider: 'cod',
                verificationStatus: 'COD_PENDING',
                verificationMessage: 'Cash on Delivery order confirmed.',
              });
            }
            applyLocalPostOrderState(res.order, paymentMeta.razorpayPaymentId);
          } else {
            clearCheckoutIdempotencyState();
            setPage('orders');
            showModal({ title: 'Order Confirmed', message: res.message, type: 'success' });
          }
        } else {
          logCheckoutFailure('transaction', res.message, {
            idempotencyKey,
            razorpayOrderId: paymentMeta.razorpayOrderId,
            razorpayPaymentId: paymentMeta.razorpayPaymentId,
          });
          setCheckoutPaymentBanner({
            type: 'failed',
            title: 'Order Recording Failed',
            message: res.message,
            paymentId: paymentMeta.razorpayPaymentId,
          });
          showModal({ title: 'Checkout Error', message: res.message, type: 'error' });
        }
      } finally {
        hideLoader();
        releaseCheckoutLock();
      }
    };

    // Cash on Delivery (COD): prefer server-validated `createCheckoutOrder` Cloud Function, with seamless Spark-plan atomic transaction fallback
    if (paymentMethod === 'Cash on Delivery') {
      if (auth.currentUser) {
        showLoader('Confirming Cash on Delivery order...');
        const cfCodRes = await callCreateCheckoutOrder({
          idempotencyKey,
          paymentMethodType: 'COD',
          deliveryMethodId: activeDeliveryMethod?.id,
          name: cleanCheckoutName,
          phone: cleanCheckoutPhone,
          address: cleanCheckoutAddress,
          addressLabel: savedAddress?.label || 'Home',
          pincode: checkoutPincode,
          couponCode: checkoutCouponDiscount > 0 ? appliedCouponCode : undefined,
          smartCoinsUsed: checkoutSmartCoinsDiscount,
          items: normalizedCart.map((c) => ({
            product_doc_id: c.product.docId,
            product_id: c.product.id,
            product_name: c.product.name,
            quantity: c.quantity,
            selectedVariant: c.selectedVariant,
          })),
        });
        if (cfCodRes.status === 'ok') {
          await completeCloudVerifiedOrder({
            orderDocId: cfCodRes.data.orderDocId,
            orderNumericId: cfCodRes.data.orderId,
            orderNumber: cfCodRes.data.orderNumber,
            methodLabel: 'Cash on Delivery',
            paymentStatus: 'COD',
            paymentVerified: false,
            amountInr: Number(cfCodRes.data.amountInr || checkoutPayableTotal),
          });
          return;
        }
        if (cfCodRes.status === 'business_error') {
          hideLoader();
          releaseCheckoutLock();
          logCheckoutFailure(
            cfCodRes.message.toLowerCase().includes('stock') ? 'stock' : 'validation',
            cfCodRes.message,
            { idempotencyKey }
          );
          setCheckoutPaymentBanner({
            type: 'failed',
            title: 'Unable to Confirm COD Order',
            message: cfCodRes.message,
          });
          showModal({
            title: 'Checkout Validation',
            message: cfCodRes.message,
            type: 'error',
          });
          return;
        }
      }

      await finalizeOrder({
        methodLabel: 'Cash on Delivery',
        paymentStatus: 'COD',
        paymentVerified: false,
        verificationMode: 'cod',
      });
      return;
    }

    // Online Razorpay payments MUST use backend-generated `razorpayOrderId` & server HMAC verification.
    // Block cleanly if Razorpay credentials are not configured yet on Firebase Functions (NEVER simulate or fake PAID).
    if (!auth.currentUser) {
      releaseCheckoutLock();
      setCheckoutPaymentBanner({
        type: 'failed',
        title: 'Sign In Required for Online Payment',
        message: 'Please sign in with your Smart Basket account to pay securely via Razorpay, or select Cash on Delivery.',
        canRetry: false,
      });
      return;
    }

    if (razorpayGatewayStatus.checked && !razorpayGatewayStatus.configured) {
      releaseCheckoutLock();
      const unavailableMsg =
        razorpayGatewayStatus.reason ||
        'Online Razorpay payments are currently unavailable because gateway credentials are not yet configured on the server. Please select Cash on Delivery.';
      setCheckoutPaymentBanner({
        type: 'failed',
        title: 'Online Payment Currently Unavailable',
        message: unavailableMsg,
        canRetry: false,
      });
      return;
    }

    // Load official Razorpay Checkout SDK dynamically (Web + Android Capacitor WebView compatible)
    showLoader('Initializing Razorpay Checkout...');
    const RazorpayConstructor = await ensureRazorpaySdkLoaded();
    if (!RazorpayConstructor) {
      hideLoader();
      releaseCheckoutLock();
      const msg =
        'Razorpay Checkout SDK could not load. Please check your internet connection and retry, or select Cash on Delivery.';
      logCheckoutFailure('gateway', msg, { idempotencyKey });
      setCheckoutPaymentBanner({
        type: 'failed',
        title: 'Payment Gateway Unavailable',
        message: msg,
        canRetry: true,
      });
      return;
    }

    type ServerCreatedRazorpayOrder = {
      orderId: string;
      orderDocId: string;
      orderNumericId?: number;
      orderNumber?: string;
      amount: number;
      amountInr: number;
      currency: string;
      keyId: string;
    };

    let serverOrder: ServerCreatedRazorpayOrder | null = null;
    const isCredentialsMissingMessage = (msg: string) =>
      /razorpay.*(credential|key_id|key_secret|not configured)/i.test(msg);

    // Step 1A: Safe Same-Order Retry — if we already have an unpaid order for this exact cart & address,
    // reuse THAT SAME `orderDocId` without ever creating a duplicate Firestore order!
    const existingPendingMatch =
      pendingRetryOrder &&
      pendingRetryOrder.fingerprint === checkoutFingerprint &&
      pendingRetryOrder.orderDocId
        ? pendingRetryOrder
        : null;

    if (existingPendingMatch) {
      if (
        existingPendingMatch.status === 'PENDING_PAYMENT' &&
        existingPendingMatch.razorpayOrderId &&
        existingPendingMatch.keyId
      ) {
        serverOrder = {
          orderId: existingPendingMatch.razorpayOrderId,
          orderDocId: existingPendingMatch.orderDocId,
          orderNumericId: existingPendingMatch.orderNumericId,
          orderNumber: existingPendingMatch.orderNumber,
          amount: existingPendingMatch.amount,
          amountInr: existingPendingMatch.amountInr,
          currency: existingPendingMatch.currency,
          keyId: existingPendingMatch.keyId,
        };
      } else {
        showLoader('Preparing safe payment retry for your order...');
        const retryRes = await callRetryOrderPayment(existingPendingMatch.orderDocId);
        if (retryRes.status === 'ok') {
          const rData = retryRes.data;
          if (rData.alreadyPaid || rData.paymentStatus === 'PAID') {
            await completeCloudVerifiedOrder({
              orderDocId: rData.orderDocId,
              orderNumericId: rData.orderId || existingPendingMatch.orderNumericId || Date.now(),
              orderNumber: rData.orderNumber || existingPendingMatch.orderNumber,
              razorpayOrderId: rData.razorpayOrderId,
              methodLabel:
                paymentMethod === 'UPI'
                  ? 'Online Paid — UPI (Razorpay)'
                  : 'Online Paid — Card/NetBanking (Razorpay)',
              amountInr: Number(rData.amountInr || existingPendingMatch.amountInr),
            });
            return;
          }
          serverOrder = {
            orderId: rData.razorpayOrderId,
            orderDocId: rData.orderDocId,
            orderNumericId: rData.orderId || existingPendingMatch.orderNumericId,
            orderNumber: rData.orderNumber || existingPendingMatch.orderNumber,
            amount: Number(rData.amount || existingPendingMatch.amount),
            amountInr: Number(rData.amountInr || existingPendingMatch.amountInr),
            currency: rData.currency || 'INR',
            keyId: rData.keyId,
          };
        } else if (retryRes.status === 'business_error') {
          hideLoader();
          releaseCheckoutLock();
          if (isCredentialsMissingMessage(retryRes.message)) {
            setRazorpayGatewayStatus({
              checked: true,
              checking: false,
              configured: false,
              mode: 'unconfigured',
              reason: retryRes.message,
            });
          }
          setCheckoutPaymentBanner({
            type: 'failed',
            title: 'Unable to Retry Payment',
            message: retryRes.message,
            orderDocId: existingPendingMatch.orderDocId,
            orderNumericId: existingPendingMatch.orderNumericId,
            orderNumber: existingPendingMatch.orderNumber,
            canRetry: !isCredentialsMissingMessage(retryRes.message),
          });
          return;
        } else {
          hideLoader();
          releaseCheckoutLock();
          setCheckoutPaymentBanner({
            type: 'failed',
            title: 'Payment Retry Service Unavailable',
            message:
              retryRes.reason ||
              'Unable to reach the payment server to retry your unpaid order. Please check your connection and try again.',
            orderDocId: existingPendingMatch.orderDocId,
            orderNumericId: existingPendingMatch.orderNumericId,
            orderNumber: existingPendingMatch.orderNumber,
            canRetry: true,
          });
          return;
        }
      }
    }

    // Step 1B: Create a brand-new server-validated PENDING_PAYMENT order via `createCheckoutOrder` (with legacy `createRazorpayOrder` fallback)
    if (!serverOrder) {
      showLoader('Preparing secure Razorpay order...');
      const onlineMethodType = paymentMethod === 'UPI' ? 'UPI' : 'CARD_NETBANKING';
      const unifiedRes = await callCreateCheckoutOrder({
        idempotencyKey,
        paymentMethodType: onlineMethodType,
        deliveryMethodId: activeDeliveryMethod?.id,
        name: cleanCheckoutName,
        phone: cleanCheckoutPhone,
        address: cleanCheckoutAddress,
        addressLabel: savedAddress?.label || 'Home',
        pincode: checkoutPincode,
        couponCode: checkoutCouponDiscount > 0 ? appliedCouponCode : undefined,
        smartCoinsUsed: checkoutSmartCoinsDiscount,
        items: normalizedCart.map((c) => ({
          product_doc_id: c.product.docId,
          product_id: c.product.id,
          product_name: c.product.name,
          quantity: c.quantity,
          selectedVariant: c.selectedVariant,
        })),
      });

      if (unifiedRes.status === 'business_error') {
        hideLoader();
        releaseCheckoutLock();
        if (isCredentialsMissingMessage(unifiedRes.message)) {
          setRazorpayGatewayStatus({
            checked: true,
            checking: false,
            configured: false,
            mode: 'unconfigured',
            reason:
              'Online Razorpay payments are disabled because backend Razorpay credentials are not configured yet. Please use Cash on Delivery.',
          });
        }
        logCheckoutFailure(
          unifiedRes.message.toLowerCase().includes('stock') ? 'stock' : 'validation',
          unifiedRes.message,
          { idempotencyKey }
        );
        setCheckoutPaymentBanner({
          type: 'failed',
          title: isCredentialsMissingMessage(unifiedRes.message)
            ? 'Online Payment Not Configured'
            : 'Unable to Create Order',
          message: unifiedRes.message,
          canRetry: !isCredentialsMissingMessage(unifiedRes.message),
        });
        showModal({
          title: 'Checkout Validation',
          message: unifiedRes.message,
          type: 'error',
        });
        return;
      }

      if (unifiedRes.status === 'ok' && unifiedRes.data.razorpayOrderId && unifiedRes.data.keyId) {
        const cfData = unifiedRes.data;
        if (cfData.paymentStatus === 'PAID') {
          await completeCloudVerifiedOrder({
            orderDocId: cfData.orderDocId,
            orderNumericId: cfData.orderId,
            orderNumber: cfData.orderNumber,
            razorpayOrderId: cfData.razorpayOrderId,
            methodLabel:
              paymentMethod === 'UPI'
                ? 'Online Paid — UPI (Razorpay)'
                : 'Online Paid — Card/NetBanking (Razorpay)',
            amountInr: Number(cfData.amountInr || checkoutPayableTotal),
          });
          return;
        }
        serverOrder = {
          orderId: String(cfData.razorpayOrderId || ''),
          orderDocId: cfData.orderDocId,
          orderNumericId: cfData.orderId,
          orderNumber: cfData.orderNumber,
          amount: Number(cfData.amount || Math.round(checkoutPayableTotal * 100)),
          amountInr: Number(cfData.amountInr || checkoutPayableTotal),
          currency: cfData.currency || 'INR',
          keyId: String(cfData.keyId || ''),
        };
      }

      if (!serverOrder) {
        const cfCreateResult = await callCreateRazorpayOrderCloudFunction({
          idempotencyKey,
          name: cleanCheckoutName,
          phone: cleanCheckoutPhone,
          address: cleanCheckoutAddress,
          pincode: checkoutPincode,
          couponCode: checkoutCouponDiscount > 0 ? appliedCouponCode : undefined,
          smartCoinsUsed: checkoutSmartCoinsDiscount,
          items: normalizedCart.map((c) => ({
            product_doc_id: c.product.docId,
            product_id: c.product.id,
            product_name: c.product.name,
            quantity: c.quantity,
            selectedVariant: c.selectedVariant,
          })),
        });

        if (cfCreateResult.status === 'business_error') {
          hideLoader();
          releaseCheckoutLock();
          if (isCredentialsMissingMessage(cfCreateResult.message)) {
            setRazorpayGatewayStatus({
              checked: true,
              checking: false,
              configured: false,
              mode: 'unconfigured',
              reason:
                'Online Razorpay payments are disabled because backend Razorpay credentials are not configured yet. Please use Cash on Delivery.',
            });
          }
          logCheckoutFailure('validation', cfCreateResult.message, { idempotencyKey });
          setCheckoutPaymentBanner({
            type: 'failed',
            title: isCredentialsMissingMessage(cfCreateResult.message)
              ? 'Online Payment Not Configured'
              : 'Unable to Create Order',
            message: cfCreateResult.message,
            canRetry: !isCredentialsMissingMessage(cfCreateResult.message),
          });
          showModal({
            title: 'Checkout Validation',
            message: cfCreateResult.message,
            type: 'error',
          });
          return;
        }

        if (cfCreateResult.status === 'ok' && cfCreateResult.data.razorpayOrderId && cfCreateResult.data.keyId) {
          const cfData = cfCreateResult.data;
          if (cfData.paymentStatus === 'PAID') {
            await completeCloudVerifiedOrder({
              orderDocId: cfData.orderDocId,
              orderNumericId: cfData.orderId,
              razorpayOrderId: cfData.razorpayOrderId,
              methodLabel:
                paymentMethod === 'UPI'
                  ? 'Online Paid — UPI (Razorpay)'
                  : 'Online Paid — Card/NetBanking (Razorpay)',
              amountInr: Number(cfData.amountInr || checkoutPayableTotal),
            });
            return;
          }

          serverOrder = {
            orderId: cfData.razorpayOrderId,
            orderDocId: cfData.orderDocId,
            orderNumericId: cfData.orderId,
            amount: Number(cfData.amount || Math.round(checkoutPayableTotal * 100)),
            amountInr: Number(cfData.amountInr || checkoutPayableTotal),
            currency: cfData.currency || 'INR',
            keyId: cfData.keyId,
          };
        }
      }
    }
    hideLoader();

    // STRICT MODULE 12 GUARD: Never open unverified frontend-only checkout or simulate payment if backend did not generate a Razorpay Order ID
    if (!serverOrder || !serverOrder.orderId || !serverOrder.orderDocId || !serverOrder.keyId) {
      releaseCheckoutLock();
      setRazorpayGatewayStatus({
        checked: true,
        checking: false,
        configured: false,
        mode: 'unavailable',
        reason:
          'Online Razorpay checkout requires configured backend payment credentials. Cash on Delivery remains available.',
      });
      setCheckoutPaymentBanner({
        type: 'failed',
        title: 'Online Payment Currently Unavailable',
        message:
          'Secure Razorpay order creation is unavailable because backend payment credentials are not configured yet. No order was marked paid. You can switch to Cash on Delivery.',
        canRetry: false,
      });
      return;
    }

    // Track this unpaid order cleanly so Cancelled/Failed retries ALWAYS reuse this exact orderDocId
    const activeOnlineMethod: 'UPI' | 'Card / NetBanking' =
      paymentMethod === 'Card / NetBanking' ? 'Card / NetBanking' : 'UPI';
    const currentServerOrder = serverOrder;
    setPendingRetryOrder({
      fingerprint: checkoutFingerprint,
      orderDocId: currentServerOrder.orderDocId,
      orderNumericId: currentServerOrder.orderNumericId,
      orderNumber: currentServerOrder.orderNumber,
      razorpayOrderId: currentServerOrder.orderId,
      amount: currentServerOrder.amount,
      amountInr: currentServerOrder.amountInr,
      currency: currentServerOrder.currency,
      keyId: currentServerOrder.keyId,
      paymentMethod: activeOnlineMethod,
      status: 'PENDING_PAYMENT',
    });

    const amountPaise = currentServerOrder.amount;
    const checkoutKey = currentServerOrder.keyId;
    let paymentSettled = false;

    const rzpOptions: Record<string, unknown> = {
      key: checkoutKey,
      order_id: currentServerOrder.orderId,
      amount: amountPaise,
      currency: currentServerOrder.currency || 'INR',
      name: storeSettings.storeName || 'Smart Basket',
      description: `Smart Basket Order ${
        currentServerOrder.orderNumber || (currentServerOrder.orderNumericId ? `#${currentServerOrder.orderNumericId}` : '')
      }`.trim(),
      prefill: {
        name: cleanCheckoutName,
        contact: cleanCheckoutPhone,
        email: buyerEmail,
      },
      notes: {
        userId: buyerUid,
        idempotencyKey,
        paymentOption: activeOnlineMethod,
        orderDocId: currentServerOrder.orderDocId,
      },
      retry: {
        enabled: true,
        max_count: 3,
      },
      theme: { color: '#2874F0' },
      config: {
        display: {
          blocks: {
            upi: {
              name: 'UPI (GPay / PhonePe / Paytm)',
              instruments: [
                {
                  method: 'upi',
                  flows: ['intent', 'collect', 'qr'],
                },
              ],
            },
            cardsAndBank: {
              name: 'Cards & NetBanking',
              instruments: [{ method: 'card' }, { method: 'netbanking' }],
            },
          },
          sequence:
            activeOnlineMethod === 'Card / NetBanking'
              ? ['block.cardsAndBank', 'block.upi', 'block.wallet']
              : ['block.upi', 'block.cardsAndBank', 'block.wallet'],
          preferences: { show_default_blocks: true },
        },
      },
      modal: {
        backdropclose: false,
        confirm_close: true,
        escape: true,
        // OUTCOME 3: Payment Cancelled / Dismissed -> Keep order cleanly in PENDING_PAYMENT state (no duplicate on resume)
        ondismiss: () => {
          if (paymentSettled) return;
          paymentSettled = true;
          releaseCheckoutLock();
          setPendingRetryOrder((prev) =>
            prev && prev.orderDocId === currentServerOrder.orderDocId
              ? { ...prev, status: 'PENDING_PAYMENT' }
              : prev
          );
          void recordPaymentLedgerFirestore({
            userId: buyerUid,
            userEmail: buyerEmail,
            orderId: currentServerOrder.orderNumericId,
            orderDocId: currentServerOrder.orderDocId,
            razorpay_order_id: currentServerOrder.orderId,
            amount: currentServerOrder.amountInr,
            currency: 'INR',
            method:
              activeOnlineMethod === 'UPI' ? 'UPI (Razorpay)' : 'Card / NetBanking (Razorpay)',
            status: 'CANCELLED',
            verificationMode: 'server_hmac',
            idempotencyKey,
            failureReason: 'Customer dismissed Razorpay Checkout before completing payment.',
          });
          const orderLabel =
            currentServerOrder.orderNumber ||
            (currentServerOrder.orderNumericId ? `#${currentServerOrder.orderNumericId}` : '');
          setCheckoutPaymentBanner({
            type: 'cancelled',
            title: 'Payment Cancelled — Saved as Pending',
            message:
              `You closed the Razorpay window before completing payment. Order ${orderLabel} remains safely in PENDING_PAYMENT state. ` +
              'Tap Resume Payment to complete the same order without creating duplicates, or switch to Cash on Delivery.',
            orderDocId: currentServerOrder.orderDocId,
            orderNumericId: currentServerOrder.orderNumericId,
            orderNumber: currentServerOrder.orderNumber,
            canRetry: true,
          });
        },
      },
      // OUTCOME 1: Success Callback -> Strictly send order_id, payment_id & signature to backend for verification (NEVER mark PAID on frontend alone)
      handler: async (response: {
        razorpay_payment_id?: string;
        razorpay_order_id?: string;
        razorpay_signature?: string;
      }) => {
        if (paymentSettled) return;
        paymentSettled = true;

        const paymentId = (response?.razorpay_payment_id || '').trim();
        const rzpOrderId = (response?.razorpay_order_id || currentServerOrder.orderId).trim();
        const signature = (response?.razorpay_signature || '').trim();
        const paidMethodLabel =
          activeOnlineMethod === 'UPI'
            ? `Online Paid — UPI (${paymentId})`
            : `Online Paid — Card/NetBanking (${paymentId})`;

        if (!/^pay_[a-zA-Z0-9]+$/.test(paymentId) || !rzpOrderId || !signature) {
          releaseCheckoutLock();
          setPendingRetryOrder((prev) =>
            prev && prev.orderDocId === currentServerOrder.orderDocId
              ? { ...prev, status: 'FAILED', lastFailedPaymentId: paymentId || undefined }
              : prev
          );
          void recordPaymentLedgerFirestore({
            userId: buyerUid,
            userEmail: buyerEmail,
            orderId: currentServerOrder.orderNumericId,
            orderDocId: currentServerOrder.orderDocId,
            razorpay_payment_id: paymentId || undefined,
            razorpay_order_id: rzpOrderId || undefined,
            amount: currentServerOrder.amountInr,
            currency: 'INR',
            method:
              activeOnlineMethod === 'UPI' ? 'UPI (Razorpay)' : 'Card / NetBanking (Razorpay)',
            status: 'FAILED',
            verificationMode: 'server_hmac',
            idempotencyKey,
            failureReason: 'Incomplete Razorpay callback payload (missing payment ID or signature).',
          });
          setCheckoutPaymentBanner({
            type: 'failed',
            title: 'Payment Verification Incomplete',
            message:
              'Razorpay did not return a complete verification signature, so the order was NOT marked Paid. Please retry payment safely or contact support if debited.',
            paymentId: paymentId || undefined,
            orderDocId: currentServerOrder.orderDocId,
            orderNumericId: currentServerOrder.orderNumericId,
            orderNumber: currentServerOrder.orderNumber,
            canRetry: true,
          });
          return;
        }

        showLoader('Verifying Razorpay payment signature with server...');
        const cfVerifyResult = await callVerifyRazorpayPaymentCloudFunction({
          razorpay_order_id: rzpOrderId,
          razorpay_payment_id: paymentId,
          razorpay_signature: signature,
          orderDocId: currentServerOrder.orderDocId,
        });

        if (cfVerifyResult.status === 'verified') {
          await completeCloudVerifiedOrder({
            orderDocId: cfVerifyResult.data.orderDocId || currentServerOrder.orderDocId,
            orderNumericId:
              cfVerifyResult.data.orderId || currentServerOrder.orderNumericId || Date.now(),
            orderNumber: currentServerOrder.orderNumber,
            razorpayPaymentId: paymentId,
            razorpayOrderId: rzpOrderId,
            methodLabel: paidMethodLabel,
            paymentStatus: 'PAID',
            paymentVerified: true,
            amountInr: Number(cfVerifyResult.data.amount || currentServerOrder.amountInr),
            verifiedAt: cfVerifyResult.data.verifiedAt,
          });
          return;
        }

        hideLoader();
        releaseCheckoutLock();

        if (cfVerifyResult.status === 'rejected') {
          void notifyAdminFailedPaymentFirestore({
            paymentKey: paymentId || rzpOrderId || currentServerOrder.orderDocId,
            orderId: currentServerOrder.orderNumericId,
            orderNumber: currentServerOrder.orderNumber,
            amount: currentServerOrder.amountInr,
            customerLabel: buyerEmail || buyerUid,
            reason: cfVerifyResult.message,
          });
          setPendingRetryOrder((prev) =>
            prev && prev.orderDocId === currentServerOrder.orderDocId
              ? {
                  ...prev,
                  status: 'FAILED',
                  lastError: cfVerifyResult.message,
                  lastFailedPaymentId: paymentId,
                }
              : prev
          );
          setCheckoutPaymentBanner({
            type: 'failed',
            title: 'Payment Verification Failed',
            message:
              `${cfVerifyResult.message} Order was NOT marked Paid. ` +
              `If amount was debited, keep Payment ID ${paymentId} and contact support.`,
            paymentId,
            orderDocId: currentServerOrder.orderDocId,
            orderNumericId: currentServerOrder.orderNumericId,
            orderNumber: currentServerOrder.orderNumber,
            canRetry: true,
          });
          return;
        }

        // Transient network error while verifying: NEVER mark PAID locally.
        // Order remains in PENDING_PAYMENT and updates in real time once server/webhook confirms it.
        const orderLabel =
          currentServerOrder.orderNumber ||
          (currentServerOrder.orderNumericId ? `#${currentServerOrder.orderNumericId}` : '');
        setCheckoutPaymentBanner({
          type: 'cancelled',
          title: 'Payment Received — Verifying With Server',
          message:
            `Your payment (${paymentId}) was received, and Order ${orderLabel} is syncing with our server in real time. ` +
            'Do not pay again — open Order Details to watch live verification status.',
          paymentId,
          orderDocId: currentServerOrder.orderDocId,
          orderNumericId: currentServerOrder.orderNumericId,
          orderNumber: currentServerOrder.orderNumber,
          canRetry: false,
        });
      },
    };

    try {
      const rzp = new RazorpayConstructor(rzpOptions);

      // OUTCOME 2: Payment Failed -> Keep orderDocId & idempotency state intact so "Retry Payment" safely retries THE SAME ORDER (no duplicates)
      if (typeof rzp.on === 'function') {
        rzp.on('payment.failed', (failureResp: Record<string, unknown>) => {
          if (paymentSettled) return;
          paymentSettled = true;
          releaseCheckoutLock();

          const errObj = (failureResp?.error as Record<string, unknown> | undefined) || {};
          const desc = String(
            errObj.description || errObj.reason || 'Payment could not be completed.'
          );
          const meta = (errObj.metadata as Record<string, unknown> | undefined) || {};
          const failedPayId = typeof meta.payment_id === 'string' ? meta.payment_id : undefined;
          const failedOrdId =
            typeof meta.order_id === 'string' ? meta.order_id : currentServerOrder.orderId;

          setPendingRetryOrder((prev) =>
            prev && prev.orderDocId === currentServerOrder.orderDocId
              ? {
                  ...prev,
                  status: 'FAILED',
                  lastError: desc,
                  lastFailedPaymentId: failedPayId,
                }
              : prev
          );

          void recordPaymentLedgerFirestore({
            paymentId: failedPayId
              ? `${failedPayId}_failed`
              : `pay_failed_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            userId: buyerUid,
            userEmail: buyerEmail,
            orderId: currentServerOrder.orderNumericId,
            orderDocId: currentServerOrder.orderDocId,
            razorpay_payment_id: failedPayId,
            razorpay_order_id: failedOrdId,
            amount: currentServerOrder.amountInr,
            currency: 'INR',
            method:
              activeOnlineMethod === 'UPI' ? 'UPI (Razorpay)' : 'Card / NetBanking (Razorpay)',
            status: 'FAILED',
            verificationMode: 'server_hmac',
            idempotencyKey,
            failureReason: desc,
          });

          void recordPaymentAuditLogFirestore({
            userId: buyerUid,
            userEmail: buyerEmail,
            orderId: currentServerOrder.orderNumericId,
            orderDocId: currentServerOrder.orderDocId,
            amount: currentServerOrder.amountInr,
            currency: 'INR',
            provider: 'razorpay',
            razorpayPaymentId: failedPayId,
            razorpayOrderId: failedOrdId,
            verificationStatus: 'FAILED',
            verificationMessage: desc,
          });

          logCheckoutFailure('payment', desc, {
            idempotencyKey,
            razorpayOrderId: failedOrdId,
            razorpayPaymentId: failedPayId,
          });

          // Mark order FAILED on server & restore coupon usage until customer retries and completes payment
          void callRestoreOrderCouponUsage({
            orderDocId: currentServerOrder.orderDocId,
            reason: `Payment failed: ${desc}`,
            markPaymentFailed: true,
          });

          const orderLabel =
            currentServerOrder.orderNumber ||
            (currentServerOrder.orderNumericId ? `#${currentServerOrder.orderNumericId}` : '');
          setCheckoutPaymentBanner({
            type: 'failed',
            title: 'Payment Failed',
            message: `${desc} Order ${orderLabel} was NOT marked Paid. Tap Retry Payment to pay for this same order without creating duplicates, or switch to Cash on Delivery.`,
            paymentId: failedPayId,
            orderDocId: currentServerOrder.orderDocId,
            orderNumericId: currentServerOrder.orderNumericId,
            orderNumber: currentServerOrder.orderNumber,
            canRetry: true,
          });
        });
      }

      rzp.open();
    } catch {
      paymentSettled = true;
      releaseCheckoutLock();
      setCheckoutPaymentBanner({
        type: 'failed',
        title: 'Unable to Open Razorpay',
        message: 'Could not open Razorpay Checkout window. Please retry payment or choose Cash on Delivery.',
        orderDocId: currentServerOrder.orderDocId,
        orderNumericId: currentServerOrder.orderNumericId,
        orderNumber: currentServerOrder.orderNumber,
        canRetry: true,
      });
    }
  };

  /**
   * Safe Payment Retry for any existing unpaid order (`PENDING_PAYMENT` or `FAILED`)
   * invoked directly from Order Details or Order Confirmation without creating duplicate orders.
   */
  const handleRetryExistingOrder = async (targetOrder: Order) => {
    if (!currentUser || !auth.currentUser) {
      showModal({
        title: 'Sign In Required',
        message: 'Please sign in to retry payment for this order.',
        type: 'error',
      });
      return;
    }
    if (!targetOrder.docId) {
      showModal({
        title: 'Cannot Retry Payment',
        message: 'This order cannot be retried online. Please contact Smart Basket support.',
        type: 'error',
      });
      return;
    }
    if (isRetryingExistingOrder || checkoutLockRef.current) return;

    setIsRetryingExistingOrder(true);
    showLoader('Preparing safe Razorpay retry...');

    try {
      const RazorpayConstructor = await ensureRazorpaySdkLoaded();
      if (!RazorpayConstructor) {
        hideLoader();
        setIsRetryingExistingOrder(false);
        showModal({
          title: 'Payment Gateway Unavailable',
          message: 'Razorpay Checkout SDK could not load. Please check your internet connection and try again.',
          type: 'error',
        });
        return;
      }

      const retryRes = await callRetryOrderPayment(targetOrder.docId);
      hideLoader();

      if (retryRes.status === 'business_error') {
        setIsRetryingExistingOrder(false);
        showModal({
          title: 'Unable to Retry Payment',
          message: retryRes.message,
          type: 'error',
        });
        return;
      }

      if (retryRes.status === 'unavailable') {
        setIsRetryingExistingOrder(false);
        showModal({
          title: 'Online Payment Unavailable',
          message:
            retryRes.reason ||
            'Razorpay payment service is currently unavailable. Please try again shortly.',
          type: 'error',
        });
        return;
      }

      const retryData = retryRes.data;
      if (retryData.alreadyPaid || retryData.paymentStatus === 'PAID') {
        setIsRetryingExistingOrder(false);
        const latest = await fetchOrderByDocIdFirestore(targetOrder.docId);
        if (latest) {
          setConfirmedOrder(latest);
          setOrders((prev) =>
            prev.map((o) =>
              (latest.docId && o.docId === latest.docId) || o.id === latest.id ? latest : o
            )
          );
        }
        showModal({
          title: 'Already Paid',
          message: `Order ${targetOrder.orderNumber || `#${targetOrder.id}`} is already verified and paid.`,
          type: 'success',
        });
        return;
      }

      const buyerUid = auth.currentUser.uid;
      const buyerEmail = (currentUser.email || auth.currentUser.email || '').trim().toLowerCase();
      let retrySettled = false;

      const rzp = new RazorpayConstructor({
        key: retryData.keyId,
        order_id: retryData.razorpayOrderId,
        amount: retryData.amount,
        currency: retryData.currency || 'INR',
        name: storeSettings.storeName || 'Smart Basket',
        description: `Retry Payment for Order ${targetOrder.orderNumber || `#${targetOrder.id}`}`,
        prefill: {
          name: targetOrder.name || currentUser.name,
          contact: targetOrder.phone || currentUser.phone,
          email: buyerEmail,
        },
        notes: {
          userId: buyerUid,
          orderDocId: targetOrder.docId,
          retryAttempt: String(retryData.retryAttempt || 1),
        },
        retry: { enabled: true, max_count: 3 },
        theme: { color: '#2874F0' },
        modal: {
          backdropclose: false,
          confirm_close: true,
          escape: true,
          ondismiss: () => {
            if (retrySettled) return;
            retrySettled = true;
            setIsRetryingExistingOrder(false);
            showModal({
              title: 'Payment Still Pending',
              message: `You closed Razorpay before paying. Order ${
                targetOrder.orderNumber || `#${targetOrder.id}`
              } remains safely in PENDING_PAYMENT state.`,
              type: 'info',
            });
          },
        },
        handler: async (response: {
          razorpay_payment_id?: string;
          razorpay_order_id?: string;
          razorpay_signature?: string;
        }) => {
          if (retrySettled) return;
          retrySettled = true;

          const paymentId = (response?.razorpay_payment_id || '').trim();
          const rzpOrderId = (response?.razorpay_order_id || retryData.razorpayOrderId).trim();
          const signature = (response?.razorpay_signature || '').trim();

          if (!/^pay_[a-zA-Z0-9]+$/.test(paymentId) || !rzpOrderId || !signature) {
            setIsRetryingExistingOrder(false);
            showModal({
              title: 'Payment Verification Incomplete',
              message:
                'Missing Razorpay signature in response. Order was NOT marked Paid. Please retry or contact support.',
              type: 'error',
            });
            return;
          }

          showLoader('Verifying Razorpay payment with server...');
          const verifyRes = await callVerifyRazorpayPaymentCloudFunction({
            razorpay_order_id: rzpOrderId,
            razorpay_payment_id: paymentId,
            razorpay_signature: signature,
            orderDocId: targetOrder.docId,
          });
          hideLoader();
          setIsRetryingExistingOrder(false);

          if (verifyRes.status === 'verified') {
            const refreshed = await fetchOrderByDocIdFirestore(targetOrder.docId!);
            if (refreshed) {
              setOrders((prev) =>
                prev.map((o) =>
                  (refreshed.docId && o.docId === refreshed.docId) || o.id === refreshed.id
                    ? refreshed
                    : o
                )
              );
              setConfirmedOrder(refreshed);
            }
            if (pendingRetryOrder?.orderDocId === targetOrder.docId) {
              setPendingRetryOrder(null);
              activeIdempotencyKeyRef.current = null;
              activeCheckoutFingerprintRef.current = null;
            }
            showModal({
              title: 'Payment Verified & Paid!',
              message: `Order ${
                targetOrder.orderNumber || `#${targetOrder.id}`
              } has been verified via Razorpay (Payment ID: ${paymentId}).`,
              type: 'success',
            });
            return;
          }

          if (verifyRes.status === 'rejected') {
            showModal({
              title: 'Payment Verification Failed',
              message: `${verifyRes.message} Keep Payment ID ${paymentId} if amount was debited.`,
              type: 'error',
            });
            return;
          }

          showModal({
            title: 'Payment Received — Verifying',
            message: `Payment ${paymentId} was captured and is syncing automatically with our server. Do not pay again.`,
            type: 'info',
          });
        },
      });

      if (typeof rzp.on === 'function') {
        rzp.on('payment.failed', (failureResp: Record<string, unknown>) => {
          if (retrySettled) return;
          retrySettled = true;
          setIsRetryingExistingOrder(false);

          const errObj = (failureResp?.error as Record<string, unknown> | undefined) || {};
          const desc = String(
            errObj.description || errObj.reason || 'Payment could not be completed.'
          );
          const meta = (errObj.metadata as Record<string, unknown> | undefined) || {};
          const failedPayId = typeof meta.payment_id === 'string' ? meta.payment_id : undefined;

          void callRestoreOrderCouponUsage({
            orderDocId: targetOrder.docId!,
            reason: `Retry payment failed: ${desc}`,
            markPaymentFailed: true,
          });

          showModal({
            title: 'Payment Failed',
            message: `${desc}${failedPayId ? ` (Ref: ${failedPayId})` : ''}. You can safely retry payment again on this same order.`,
            type: 'error',
          });
        });
      }

      rzp.open();
    } catch {
      hideLoader();
      setIsRetryingExistingOrder(false);
      showModal({
        title: 'Unable to Open Razorpay',
        message: 'Could not open Razorpay Checkout window. Please try again.',
        type: 'error',
      });
    }
  };
  
  const handleCancelOrder = (ord: Order) => {
    if (!isOrderCancellable(ord)) {
      showModal({
        title: 'Cannot Cancel Order',
        message: 'Orders that have already been Shipped, Out for Delivery, or Delivered cannot be cancelled.',
        type: 'error',
      });
      return;
    }
    setCancelModalOrder(ord);
  };

  const handleConfirmCancelOrder = async (ord: Order, reason: string) => {
    if (customerActionLockRef.current) return;
    customerActionLockRef.current = true;
    showLoader('Cancelling order & restoring stock...');
    try {
      const res = await cancelOrderFirestore(ord, reason);
      if (res.success && ord.docId && ord.couponCode) {
        void callRestoreOrderCouponUsage({
          orderDocId: ord.docId,
          reason: `Order cancelled by customer: ${reason}`,
        });
      }
      if (res.success) {
        const nowIso = new Date().toISOString();
        setOrders((prev) =>
          prev.map((o) =>
            o.id === ord.id
              ? {
                  ...o,
                  status: 'Cancelled',
                  cancelReason: reason,
                  cancelledAt: nowIso,
                  stockRestored: true,
                }
              : o
          )
        );
        setCancelModalOrder(null);
        refreshLocalSession();
        showModal({
          title: `Order #${ord.id} Cancelled`,
          message: res.message,
          type: 'success',
        });
      } else {
        showModal({ title: 'Notice', message: res.message, type: 'error' });
      }
    } finally {
      hideLoader();
      customerActionLockRef.current = false;
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || customerActionLockRef.current) return;
    const cleanName = profName.trim();
    const cleanPhone = profPhone.replace(/\D/g, '').slice(-10);
    const cleanEmail = profEmail.trim().toLowerCase();

    if (cleanName.length < 2) {
      showModal({ title: 'Validation Error', message: 'Please enter your full name (at least 2 characters).', type: 'error' });
      return;
    }
    if (profPhone.trim() && !isValidIndianMobile(cleanPhone)) {
      showModal({ title: 'Invalid Mobile Number', message: 'Please enter a valid 10-digit Indian mobile number (starting with 6–9).', type: 'error' });
      return;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      showModal({ title: 'Invalid Email Address', message: 'Please enter a valid email address.', type: 'error' });
      return;
    }

    customerActionLockRef.current = true;
    showLoader('Saving profile...');
    try {
      const res = updateProfileLocal({
        id: currentUser.id,
        name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        address: profAddress,
      });
      const fsRes = await updateUserProfileFirestore({
        uid: currentUser.uid || auth.currentUser?.uid,
        docId: currentUser.docId || currentUser.uid || auth.currentUser?.uid,
        id: currentUser.id,
        name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        address: profAddress,
      });
      if (res.success && auth.currentUser && cleanName) {
        await updateProfile(auth.currentUser, { displayName: cleanName }).catch(() => {});
      }
      if (res.success && res.user) {
        refreshLocalSession();
        setCurrentUser({ ...currentUser, ...res.user });
      }
      const finalOk = res.success && fsRes.success;
      const authEmailLower = (auth.currentUser?.email || '').trim().toLowerCase();
      const contactEmailNote =
        finalOk && authEmailLower && cleanEmail && cleanEmail !== authEmailLower
          ? ` Note: Your contact email is updated on your Smart Basket profile, while your login email remains ${authEmailLower}.`
          : '';
      showModal({
        title: finalOk ? 'Profile Updated' : 'Error',
        message: `${!fsRes.success ? fsRes.message : res.message}${contactEmailNote}`,
        type: finalOk ? 'success' : 'error',
      });
    } finally {
      hideLoader();
      customerActionLockRef.current = false;
    }
  };

  const handleRequestAccountDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || deleteAccountBusy) return;
    if (!deleteAccountConfirmed) {
      showModal({
        title: 'Confirmation Required',
        message: 'Please acknowledge the legal and tax record retention notice before submitting.',
        type: 'info',
      });
      return;
    }
    setDeleteAccountBusy(true);
    const res = await requestAccountDeletionFirestore({
      user: currentUser,
      reason: deleteAccountReason,
    });
    setDeleteAccountBusy(false);
    if (res.success) {
      const updated: User = {
        ...currentUser,
        deletionRequested: true,
        deletionRequestedAt: res.requestedAt || new Date().toISOString(),
        deletionReason: deleteAccountReason.trim() || 'Customer requested account closure',
        deletionStatus: 'requested',
      };
      setCurrentUser(updated);
      setStoredCurrentUser(updated);
      setDeleteAccountModalOpen(false);
      setDeleteAccountReason('');
      setDeleteAccountConfirmed(false);
      showModal({
        title: 'Deletion Request Submitted',
        message: res.message,
        type: 'success',
      });
    } else {
      showModal({
        title: 'Unable to Submit Request',
        message: res.message,
        type: 'error',
      });
    }
  };

  const handleCancelAccountDeletion = async () => {
    if (!currentUser || deleteAccountBusy) return;
    setDeleteAccountBusy(true);
    const res = await cancelAccountDeletionRequestFirestore(currentUser);
    setDeleteAccountBusy(false);
    if (res.success) {
      const updated: User = {
        ...currentUser,
        deletionRequested: false,
        deletionStatus: 'none',
      };
      setCurrentUser(updated);
      setStoredCurrentUser(updated);
      showModal({
        title: 'Request Cancelled',
        message: res.message,
        type: 'success',
      });
    } else {
      showModal({ title: 'Error', message: res.message, type: 'error' });
    }
  };

  const executePasswordChange = async () => {
    if (!currentUser || customerActionLockRef.current) return;
    customerActionLockRef.current = true;
    showLoader('Updating password...');
    try {
      const fbUser = auth.currentUser;
      const usesPasswordProvider = fbUser?.providerData?.some((p) => p.providerId === 'password');
      if (fbUser && fbUser.email && usesPasswordProvider) {
        try {
          const credential = EmailAuthProvider.credential(fbUser.email, currPass);
          await reauthenticateWithCredential(fbUser, credential);
          await updatePassword(fbUser, newPass);
          setCurrPass('');
          setNewPass('');
          showModal({ title: 'Updated', message: 'Password updated successfully.', type: 'success' });
        } catch (err) {
          showModal({ title: 'Error', message: getFirebaseAuthErrorMessage(err), type: 'error' });
        }
        return;
      }

      const res = changePasswordLocal(currentUser.id, currPass, newPass);
      if (res.success) {
        setCurrPass('');
        setNewPass('');
      }
      showModal({ title: res.success ? 'Updated' : 'Error', message: res.message, type: res.success ? 'success' : 'error' });
    } finally {
      hideLoader();
      customerActionLockRef.current = false;
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    if (currentUser.twoFactorEnabled && (currentUser.uid || auth.currentUser?.uid)) {
      setTwoFactorPrompt({
        title: 'Verify Password Change (2FA)',
        subtitle: 'Complete 6-digit Two-Factor Authentication before updating your account password.',
        onVerified: () => {
          void executePasswordChange();
        },
      });
      return;
    }
    await executePasswordChange();
  };

  const renderFlipkartProductCard = (prod: Product) => {
    const mrp = getEffectiveMrp(prod.price, prod.mrp);
    const discount = getDiscountPercent(prod.price, mrp);
    const stats = productReviewStats.get(prod.id);
    const realRatingCount = stats?.count || 0;
    const realRatingAvg = stats?.avg || 0;
    const isOutOfStock = prod.stock <= 0;
    const isWishlisted = wishlistIds.includes(prod.id);
    const isCompared = compareIds.includes(prod.id);

    return (
      <div
        key={prod.docId || prod.id}
        onClick={() => openProductDetail(prod)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openProductDetail(prod);
          }
        }}
        className="group bg-white rounded-xl border border-slate-200/80 overflow-hidden flex flex-col hover:shadow-md transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2874F0]"
      >
        <div className="relative aspect-[4/5] bg-[#F8FAFC] overflow-hidden">
          {prod.image ? (
            <img
              src={prod.image}
              alt={prod.name}
              referrerPolicy="no-referrer"
              className={`w-full h-full object-cover group-hover:scale-105 transition duration-300 ${
                isOutOfStock ? 'opacity-55 grayscale-[30%]' : ''
              }`}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-slate-300 gap-1">
              <i className="fa-solid fa-image text-2xl"></i>
            </div>
          )}
          {isOutOfStock && (
            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold uppercase tracking-wide shadow-xs">
              {t(lang, 'outOfStock')}
            </span>
          )}
          <div className="absolute top-1.5 right-1.5 flex flex-col gap-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleWishlist(prod.id);
              }}
              aria-label={isWishlisted ? 'Remove from Wishlist' : 'Save to Wishlist'}
              className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-white/90 border border-slate-200/70 shadow-xs flex items-center justify-center transition active:scale-90 ${
                isWishlisted ? 'text-[#E53935]' : 'text-slate-400 hover:text-[#E53935]'
              }`}
            >
              <i className={`${isWishlisted ? 'fa-solid' : 'fa-regular'} fa-heart text-[10px] sm:text-[11px]`}></i>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleCompareProduct(prod);
              }}
              aria-label={isCompared ? 'Remove from Compare' : 'Compare product'}
              title={isCompared ? 'Remove from Compare' : t(lang, 'compare')}
              className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full border shadow-xs flex items-center justify-center transition active:scale-90 ${
                isCompared
                  ? 'bg-[#2874F0] border-[#2874F0] text-white'
                  : 'bg-white/90 border-slate-200/70 text-slate-500 hover:text-[#2874F0]'
              }`}
            >
              <i className="fa-solid fa-code-compare text-[9px] sm:text-[10px]"></i>
            </button>
          </div>
        </div>

        <div className="px-2 py-1.5 sm:p-2.5 flex-1 flex flex-col">
          <h3 className="text-left text-xs sm:text-[13px] font-medium text-slate-800 truncate leading-snug group-hover:text-[#2874F0] transition">
            {prod.name}
          </h3>

          <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <span className="text-[15px] sm:text-base font-extrabold text-slate-900 font-mono tabular-nums">
              {formatINR(prod.price)}
            </span>
            {mrp > prod.price && (
              <span className="text-[10px] sm:text-[11px] text-slate-400 line-through font-mono tabular-nums">
                {formatINR(mrp)}
              </span>
            )}
            {discount > 0 && (
              <span className="text-[11px] font-bold text-[#038D63] tabular-nums">
                {discount}% {t(lang, 'offLabel')}
              </span>
            )}
          </div>

          {realRatingCount > 0 && (
            <div className="mt-1 flex items-center gap-1">
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#038D63] text-white text-[10px] font-bold leading-none tabular-nums">
                <span>{realRatingAvg.toFixed(1)}</span>
                <i className="fa-solid fa-star text-[8px]"></i>
              </span>
              <span className="text-[10px] text-slate-400 tabular-nums">
                ({realRatingCount.toLocaleString('en-IN')})
              </span>
            </div>
          )}
        </div>
      </div>
    );
  };

  const handleCopyTrackingId = async (orderId: number, awb: string) => {
    try {
      if (navigator.clipboard && awb) {
        await navigator.clipboard.writeText(awb);
      }
      setCopiedTrackingOrderId(orderId);
      window.setTimeout(() => {
        setCopiedTrackingOrderId((prev) => (prev === orderId ? null : prev));
      }, 2000);
    } catch {
      setCopiedTrackingOrderId(orderId);
    }
  };

  const openReturnModal = (ord: Order) => {
    const orderReturnReqs = customerReturnRequests.filter((r) => r.orderId === ord.id);
    const eligibility = evaluateOrderReturnEligibility(ord, products, categories, orderReturnReqs);
    if (!eligibility.hasAnyEligibleItem) {
      showModal({
        title: 'Return / Replacement Unavailable',
        message:
          eligibility.summaryMessage ||
          'No eligible items in this order are within their post-delivery return window.',
        type: 'error',
      });
      return;
    }
    setReturnModalOrder(ord);
  };

  const handleRaiseReturnDispute = async (
    request: ReturnRequest,
    disputeReason: string
  ) => {
    if (customerActionLockRef.current) return;
    customerActionLockRef.current = true;
    showLoader('Escalating dispute to Smart Basket Admin...');
    try {
      const res = await raiseCustomerReturnDispute({
        request,
        disputeReason,
        customerActor: currentUser?.name || request.customerName || 'Customer',
      });
      if (res.success && res.updatedRequest) {
        const updated = res.updatedRequest;
        void notifyAdminEscalatedReturnFirestore({
          returnRequestId: updated.id,
          orderId: updated.orderId,
          customerName: updated.customerName || currentUser?.name || request.customerName || 'Customer',
          reason: disputeReason,
        });
        setCustomerReturnRequests((prev) =>
          prev.map((r) => (r.id === updated.id ? updated : r))
        );
        showModal({
          title: 'Dispute Escalated to Admin',
          message: res.message,
          type: 'success',
        });
      } else {
        showModal({
          title: 'Unable to Raise Dispute',
          message: res.message,
          type: 'error',
        });
      }
    } finally {
      hideLoader();
      customerActionLockRef.current = false;
    }
  };

  const handleSubmitReturnRequest = async (ord: Order, payload: CustomerReturnSubmitData) => {
    if (customerActionLockRef.current) return;
    customerActionLockRef.current = true;
    showLoader(`Submitting ${payload.resolutionType.toLowerCase()} request...`);
    try {
      const res = await submitCustomerReturnRequest({
        order: ord,
        products,
        categories,
        existingReturnRequests: customerReturnRequests,
        selectedItems: payload.selectedItems,
        resolutionType: payload.resolutionType,
        reasonCategory: payload.reasonCategory,
        description: payload.description,
        evidenceImages: payload.evidenceImages,
        codRefundDetails: payload.codRefundDetails,
      });
      if (res.success && res.returnRequest) {
        const createdReq = res.returnRequest;
        const nowIso = createdReq.created_at;
        setCustomerReturnRequests((prev) => [
          createdReq,
          ...prev.filter((r) => r.id !== createdReq.id),
        ]);
        setOrders((prev) =>
          prev.map((o) =>
            o.id === ord.id
              ? {
                  ...o,
                  status: 'Return Requested',
                  returnReason: createdReq.reason,
                  returnResolution: createdReq.resolution,
                  returnProofPhoto: createdReq.proofPhoto || o.returnProofPhoto,
                  returnRequestId: createdReq.id,
                  returnRequestedAt: nowIso,
                }
              : o
          )
        );
        setReturnModalOrder(null);
        refreshLocalSession();
        showModal({
          title: `${payload.resolutionType} Request Submitted`,
          message: res.message,
          type: 'success',
        });
      } else {
        showModal({ title: 'Unable to Submit Request', message: res.message, type: 'error' });
      }
    } finally {
      hideLoader();
      customerActionLockRef.current = false;
    }
  };

  const renderOrderCard = (ord: Order) => {
    const firstItem = ord.items[0];
    const extraCount = Math.max(0, ord.items.length - 1);
    const stepIdx = getOrderStepIndex(ord.status);
    const isCancelled = ord.status === 'Cancelled';
    const isReturnState =
      ord.status === 'Return Requested' ||
      ord.status === 'Return Approved' ||
      ord.status === 'Refunded';
    const isExpanded = expandedOrderIds.includes(ord.id);
    const canCancel = isOrderCancellable(ord);
    const orderReturnRequests = customerReturnRequests.filter((r) => r.orderId === ord.id);
    const returnEligibility = evaluateOrderReturnEligibility(
      ord,
      products,
      categories,
      orderReturnRequests
    );
    const canRequestReturn = returnEligibility.hasAnyEligibleItem;
    const isDelivered = ord.status === 'Delivered';
    const liveTrackUrl = getCourierTrackingUrl(ord.courierName, ord.trackingId, ord.trackingUrl);
    const hasCourierInfo = Boolean(ord.courierName || ord.trackingId || ord.trackingNote || liveTrackUrl);
    const whatsappShareUrl = buildWhatsAppOrderShareUrl(ord);

    const isPreparingDone =
      !isCancelled &&
      (stepIdx >= 3 || Boolean(ord.processingAt || ord.sellerAcceptedAt || ord.packedAt));
    const isPickedUpDone =
      !isCancelled &&
      (stepIdx >= 5 ||
        Boolean(ord.pickupScannedAt || ord.readyForPickupAt) ||
        (stepIdx >= 4 && Boolean(ord.deliveryBooked || ord.deliveryBoyId)));
    const isInTransitDone =
      !isCancelled && (stepIdx >= 5 || Boolean(ord.shippedAt || ord.deliveryOutForDeliveryAt));
    const isOutForDeliveryDone =
      !isCancelled && (stepIdx >= 6 || Boolean(ord.deliveryOutForDeliveryAt));
    const isDeliveredDone = !isCancelled && stepIdx >= 7;

    const completedMilestoneCount = [
      true,
      isPreparingDone,
      isPickedUpDone,
      isInTransitDone,
      isOutForDeliveryDone,
      isDeliveredDone,
    ].filter(Boolean).length;
    const progressPercent = `${Math.max(0, Math.min(100, ((completedMilestoneCount - 1) / 5) * 100))}%`;

    const trackingSteps = [
      { step: 1, label: 'Confirmed', icon: 'fa-check', done: true, ts: ord.confirmedAt || ord.created_at },
      { step: 2, label: 'Preparing', icon: 'fa-gears', done: isPreparingDone, ts: ord.packedAt || ord.processingAt || ord.sellerAcceptedAt },
      { step: 3, label: 'Picked Up', icon: 'fa-box-open', done: isPickedUpDone, ts: ord.pickupScannedAt || ord.readyForPickupAt || ord.deliveryAssignedAt },
      { step: 4, label: 'In Transit', icon: 'fa-truck-fast', done: isInTransitDone, ts: ord.shippedAt || ord.deliveryBookedAt },
      { step: 5, label: 'Out for Delivery', icon: 'fa-motorcycle', done: isOutForDeliveryDone, ts: ord.deliveryOutForDeliveryAt },
      { step: 6, label: 'Delivered', icon: 'fa-house-circle-check', done: isDeliveredDone, ts: ord.deliveredAt },
    ];
    const hasFailureOrReattempt =
      ord.deliveryAttemptState === 'failed' ||
      ord.deliveryAttemptState === 'reattempt_scheduled' ||
      Boolean(ord.deliveryFailureStatus);

    return (
      <div key={ord.docId || ord.id} className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
        <button
          type="button"
          onClick={() => openOrderDetail(ord)}
          className="w-full p-4 flex items-center gap-3.5 text-left hover:bg-slate-50/70 transition group"
        >
          {firstItem?.product_image ? (
            <img
              src={firstItem.product_image}
              alt={firstItem?.product_name || 'Order'}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-lg bg-slate-100 object-cover shrink-0"
            />
          ) : (
            <div className="w-16 h-16 rounded-lg bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">
              <i className="fa-solid fa-box text-xl"></i>
            </div>
          )}
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-mono font-semibold text-slate-500">
                {lang === 'hi' ? `ऑर्डर #${ord.id}` : `Order #${ord.id}`}
              </span>
              <span
                className={`text-xs font-bold inline-flex items-center gap-1 ${
                  isCancelled
                    ? 'text-rose-600'
                    : ord.status === 'Return Requested'
                    ? 'text-amber-700'
                    : ord.status === 'Return Approved'
                    ? 'text-[#2874F0]'
                    : ord.status === 'Pending'
                    ? 'text-amber-600'
                    : 'text-[#2E7D32]'
                }`}
              >
                <i
                  className={`fa-solid ${
                    isCancelled
                      ? 'fa-circle-xmark'
                      : ord.status === 'Return Requested' || ord.status === 'Return Approved'
                      ? 'fa-rotate-left'
                      : ord.status === 'Refunded'
                      ? 'fa-wallet'
                      : stepIdx >= 7
                      ? 'fa-circle-check'
                      : stepIdx === 6
                      ? 'fa-motorcycle'
                      : stepIdx === 5
                      ? 'fa-truck-fast'
                      : stepIdx === 4
                      ? 'fa-box'
                      : stepIdx === 3
                      ? 'fa-gears'
                      : stepIdx === 1
                      ? 'fa-clock'
                      : 'fa-circle-check'
                  }`}
                ></i>
                <span>{getLocalizedOrderStatus(ord.status, lang)}</span>
              </span>
            </div>
            <h3 className="mt-0.5 text-sm font-bold text-slate-900 truncate group-hover:text-[#2874F0] transition">
              {firstItem?.product_name || 'Smart Basket Order'}
              {extraCount > 0 ? ` + ${extraCount} more` : ''}
            </h3>
            <div className="mt-1 flex items-center justify-between">
              <span className="text-sm font-extrabold text-slate-900 font-mono tabular-nums">
                {formatINR(ord.total_amount)}
              </span>
              <span className="text-[11px] text-slate-500 inline-flex items-center gap-1.5">
                <span>
                  {new Date(ord.created_at).toLocaleDateString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}
                </span>
                <i className="fa-solid fa-chevron-right text-[10px] text-slate-400 group-hover:text-[#2874F0]"></i>
              </span>
            </div>
          </div>
        </button>

        {/* Royal Blue 6-Stage Visual Progress Tracker (Confirmed -> Delivered + Failed/Re-attempt Notice) */}
        {!isCancelled ? (
          <div className="px-2 sm:px-4 pt-3 pb-3.5 border-t border-slate-100 bg-slate-50/60 space-y-2.5 overflow-x-auto">
            <div className="relative grid grid-cols-6 items-start min-w-[400px]">
              <div className="absolute left-[8%] right-[8%] top-3 h-1 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isDeliveredDone ? 'bg-[#2E7D32]' : 'bg-[#2874F0]'
                  }`}
                  style={{ width: progressPercent }}
                />
              </div>
              {trackingSteps.map((st) => {
                const reached = st.done;
                const isCurrent = st.step === completedMilestoneCount;
                const shortTime =
                  reached && st.ts
                    ? new Date(st.ts).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                      })
                    : '';
                return (
                  <div key={st.step} className="relative z-10 flex flex-col items-center text-center px-0.5">
                    <div
                      className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-[9px] sm:text-[10px] transition ${
                        reached
                          ? st.step === 6
                            ? 'bg-[#2E7D32] text-white'
                            : 'bg-[#2874F0] text-white'
                          : 'bg-slate-200 text-slate-500'
                      } ${isCurrent ? (st.step === 6 ? 'ring-4 ring-emerald-100' : 'ring-4 ring-blue-100') : ''}`}
                    >
                      <i className={`fa-solid ${st.icon}`}></i>
                    </div>
                    <span
                      className={`mt-1 text-[9px] sm:text-[10px] leading-tight font-bold ${
                        reached
                          ? st.step === 6
                            ? 'text-[#1B5E20]'
                            : 'text-[#2874F0]'
                          : 'text-slate-400'
                      }`}
                    >
                      {st.label}
                    </span>
                    {shortTime && (
                      <span className="text-[8px] sm:text-[9px] font-mono text-slate-400 tabular-nums mt-0.5">
                        {shortTime}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {hasFailureOrReattempt && !isDeliveredDone && (
              <div
                className={`rounded-lg border px-3 py-2 text-[11px] font-semibold flex flex-wrap items-center justify-between gap-2 ${
                  ord.deliveryAttemptState === 'reattempt_scheduled'
                    ? 'bg-blue-50 border-blue-200 text-[#2874F0]'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <i
                    className={`fa-solid ${
                      ord.deliveryAttemptState === 'reattempt_scheduled'
                        ? 'fa-rotate-right'
                        : 'fa-triangle-exclamation'
                    }`}
                  ></i>
                  <span>
                    {ord.deliveryAttemptState === 'reattempt_scheduled'
                      ? `Delivery Re-Attempt Scheduled${ord.reattemptNote ? ` — ${ord.reattemptNote}` : ''}`
                      : `Delivery Failed: ${ord.deliveryFailureStatus || ord.lastFailedAttemptReason || 'Unsuccessful Attempt'}`}
                  </span>
                </span>
                {ord.lastFailedAttemptAt && (
                  <span className="font-mono text-[10px] opacity-80 tabular-nums">
                    {new Date(ord.lastFailedAttemptAt).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                    })}
                  </span>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="px-4 py-2.5 border-t border-rose-100 bg-rose-50/70 text-xs font-semibold text-rose-700 flex items-center gap-2">
            <i className="fa-solid fa-circle-xmark"></i>
            <span>{t(lang, 'orderCancelledNote')}</span>
          </div>
        )}

        {/* In-House Delivery Partner Info + 4-Digit Delivery OTP */}
        {!isCancelled && (ord.deliveryBoyName || ord.deliveryOtp) && ord.dispatchMode !== 'courier' && (
          <div className="px-4 py-3.5 border-t border-slate-100 bg-gradient-to-r from-blue-50/70 to-indigo-50/50 space-y-3">
            {ord.deliveryBoyName && (() => {
              const deliveryStage = getOrderDeliveryStage(ord);
              const riderPhoneClean = (ord.deliveryBoyPhone || '').replace(/[^\d+]/g, '');

              return (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-[#2874F0] text-white flex items-center justify-center shrink-0 shadow-xs">
                        <i className="fa-solid fa-motorcycle text-sm"></i>
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
                            {t(lang, 'deliveryPartnerLabel')}
                          </span>
                          {deliveryStage && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                                deliveryStage === 'Delivered'
                                  ? 'bg-emerald-100 text-[#2E7D32]'
                                  : deliveryStage === 'Out for Delivery'
                                  ? 'bg-orange-100 text-orange-800'
                                  : 'bg-blue-100 text-[#2874F0]'
                              }`}
                            >
                              {deliveryStage}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-extrabold text-slate-900 truncate">
                          {ord.deliveryBoyName}
                        </p>
                        {ord.deliveryBoyPhone && (
                          <p className="text-xs text-slate-600 font-mono">{ord.deliveryBoyPhone}</p>
                        )}
                      </div>
                    </div>

                    {riderPhoneClean && (
                      <a
                        href={`tel:${riderPhoneClean}`}
                        className="px-3 py-1.5 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-2xs transition shrink-0"
                      >
                        <i className="fa-solid fa-phone text-[11px]"></i>
                        <span>{t(lang, 'callRider')}</span>
                      </a>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* 4-Digit Delivery Verification OTP Box (Elevated Royal Blue when Out for Delivery) */}
            {ord.deliveryOtp && ord.status !== 'Delivered' && !isReturnState && (
              <div
                className={`rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                  ord.status === 'Out for Delivery'
                    ? 'bg-[#2874F0] text-white'
                    : 'bg-amber-50 border border-amber-300'
                }`}
              >
                <div>
                  <p
                    className={`text-[10px] font-extrabold uppercase tracking-wider ${
                      ord.status === 'Out for Delivery' ? 'text-blue-100' : 'text-amber-800'
                    }`}
                  >
                    {ord.status === 'Out for Delivery'
                      ? 'Out for Delivery · 4-Digit Verification OTP'
                      : t(lang, 'deliveryOtpTitle')}
                  </p>
                  <p
                    className={`text-[11px] ${
                      ord.status === 'Out for Delivery' ? 'text-white/90' : 'text-amber-900'
                    }`}
                  >
                    {t(lang, 'deliveryOtpHint')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-3 py-1 rounded-lg font-mono text-base font-extrabold tracking-[0.25em] tabular-nums select-text ${
                      ord.status === 'Out for Delivery'
                        ? 'bg-white text-[#2874F0]'
                        : 'bg-white border border-amber-300 text-amber-950'
                    }`}
                  >
                    {ord.deliveryOtp}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyDeliveryOtp(ord.id, ord.deliveryOtp || '')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition ${
                      ord.status === 'Out for Delivery'
                        ? 'bg-[#FFE500] hover:bg-amber-300 text-slate-950'
                        : 'bg-amber-600 hover:bg-amber-700 text-white'
                    }`}
                  >
                    {copiedOtpOrderId === ord.id ? `${t(lang, 'copied')} ✓` : t(lang, 'copy')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Third-Party Courier & Shipment Tracking Box */}
        {hasCourierInfo && !isCancelled && (!ord.deliveryBoyName || ord.dispatchMode === 'courier') && (
          <div className="px-4 py-3 border-t border-slate-100 bg-blue-50/40 space-y-2.5">
            {ord.trackingNote && (
              <div className="flex items-start gap-2 text-xs">
                <i className="fa-solid fa-circle-info text-[#2874F0] mt-0.5 shrink-0"></i>
                <p className="font-semibold text-slate-800 leading-snug">
                  <span className="text-[11px] uppercase tracking-wide font-extrabold text-[#2874F0] mr-1.5">
                    Partner Update:
                  </span>
                  {ord.trackingNote}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {ord.courierName && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-slate-200 font-bold text-slate-800">
                    <i className="fa-solid fa-truck-fast text-[#2874F0] text-[11px]"></i>
                    <span>{ord.courierName}</span>
                  </span>
                )}
                {ord.trackingId && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-slate-200">
                    <span className="text-[10px] font-bold uppercase text-slate-400">AWB</span>
                    <span className="font-mono font-bold text-slate-900 select-text">{ord.trackingId}</span>
                    <button
                      type="button"
                      onClick={() => handleCopyTrackingId(ord.id, ord.trackingId || '')}
                      className="ml-1 px-1.5 py-0.5 rounded bg-blue-50 text-[#2874F0] hover:bg-blue-100 text-[10px] font-extrabold transition"
                    >
                      {copiedTrackingOrderId === ord.id ? (
                        <>
                          <i className="fa-solid fa-check mr-0.5"></i>Copied
                        </>
                      ) : (
                        <>
                          <i className="fa-regular fa-copy mr-0.5"></i>Copy
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {liveTrackUrl && (
                <a
                  href={liveTrackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-1.5 rounded-lg bg-[#2874F0] text-white text-xs font-extrabold hover:bg-[#1e60d5] transition inline-flex items-center gap-1.5 shrink-0"
                >
                  <i className="fa-solid fa-arrow-up-right-from-square text-[10px]"></i>
                  <span>Track Live Shipment</span>
                </a>
              )}
            </div>
          </div>
        )}

        {/* Real-Time Return / Replacement Status Tracker(s) */}
        {orderReturnRequests.length > 0 ? (
          <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/50 space-y-2.5">
            {orderReturnRequests.map((req) => (
              <ReturnStatusTracker
                key={req.id}
                request={req}
                compact
                onRaiseDispute={handleRaiseReturnDispute}
              />
            ))}
          </div>
        ) : isReturnState ? (
          <div
            className={`px-4 py-3 border-t text-xs flex items-start gap-2.5 ${
              ord.status === 'Refunded'
                ? 'border-emerald-100 bg-emerald-50/70 text-emerald-900'
                : ord.status === 'Return Approved'
                ? 'border-blue-100 bg-blue-50/70 text-blue-900'
                : 'border-amber-200 bg-amber-50/80 text-amber-950'
            }`}
          >
            <i
              className={`fa-solid mt-0.5 shrink-0 ${
                ord.status === 'Refunded'
                  ? 'fa-circle-check text-[#2E7D32]'
                  : ord.status === 'Return Approved'
                  ? 'fa-truck-pickup text-[#2874F0]'
                  : 'fa-rotate-left text-amber-600'
              }`}
            ></i>
            <div className="space-y-0.5">
              <p className="font-extrabold">
                {ord.status === 'Refunded'
                  ? 'Refund Completed — Credited to original payment method (5–7 business days)'
                  : ord.status === 'Return Approved'
                  ? `${ord.returnResolution || 'Return'} Approved — Pickup & refund/replacement scheduled`
                  : `${ord.returnResolution || 'Return'} Requested — Under Smart Basket Support review`}
              </p>
              {ord.returnReason && (
                <p className="text-[11px] opacity-90">
                  <strong>Reason:</strong> {ord.returnReason}
                </p>
              )}
            </div>
          </div>
        ) : null}

        <div className="px-4 py-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-white">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => openOrderDetail(ord)}
              className="text-xs font-extrabold text-[#2874F0] hover:underline flex items-center gap-1"
            >
              <i className="fa-solid fa-route text-[11px]"></i>
              <span>{t(lang, 'trackAndDetails')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setExpandedOrderIds((prev) =>
                  prev.includes(ord.id) ? prev.filter((x) => x !== ord.id) : [...prev, ord.id]
                )
              }
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1"
            >
              <span>{t(lang, 'summary')}</span>
              <i className={`fa-solid fa-chevron-down text-[9px] transition-transform ${isExpanded ? 'rotate-180' : ''}`}></i>
            </button>
            <button
              type="button"
              onClick={() => setInvoiceModalOrder(ord)}
              className="text-xs font-bold text-slate-600 hover:text-[#2874F0] inline-flex items-center gap-1"
            >
              <i className="fa-solid fa-file-invoice text-[11px]"></i>
              <span>{(storeSettings.gstin || '').trim() ? t(lang, 'gstInvoice') : t(lang, 'viewPrintInvoice')}</span>
            </button>
            <a
              href={whatsappShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-bold text-[#128C7E] hover:text-[#075E54] inline-flex items-center gap-1"
            >
              <i className="fa-brands fa-whatsapp text-sm"></i>
              <span>{t(lang, 'whatsappUpdate')}</span>
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isDelivered && (
              <button
                type="button"
                onClick={() => handleBuyAgain(ord)}
                className="px-3 py-1.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold transition inline-flex items-center gap-1.5"
              >
                <i className="fa-solid fa-cart-plus text-[11px]"></i>
                <span>{t(lang, 'buyAgain')}</span>
              </button>
            )}
            {canRequestReturn && (
              <button
                type="button"
                onClick={() => openReturnModal(ord)}
                className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-xs font-extrabold hover:bg-amber-100 transition inline-flex items-center gap-1.5"
              >
                <i className="fa-solid fa-rotate-left text-[11px]"></i>
                <span>
                  {t(lang, 'returnOrder')} ({returnEligibility.countdownLabel})
                </span>
              </button>
            )}
            {isDelivered && !canRequestReturn && orderReturnRequests.length === 0 && (
              <span className="text-[11px] font-semibold text-slate-400">
                {returnEligibility.summaryMessage}
              </span>
            )}
            {canCancel && (
              <button
                type="button"
                onClick={() => handleCancelOrder(ord)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 transition"
              >
                {t(lang, 'cancelOrder')}
              </button>
            )}
          </div>
        </div>

        {/* Verified Purchase Review Strip (only unlocked when Order Status === Delivered) */}
        {ord.status === 'Delivered' && currentUser && (
          <div className="px-4 py-2.5 border-t border-emerald-100 bg-emerald-50/40 space-y-2">
            <p className="text-[11px] font-extrabold text-emerald-900 flex items-center gap-1.5">
              <i className="fa-solid fa-star text-amber-500"></i>
              <span>
                {lang === 'hi'
                  ? 'सत्यापित खरीद · डिलीवर प्रोडक्ट्स को रेट और रिव्यू करें'
                  : 'Verified Purchase · Rate & Review Delivered Items'}
              </span>
            </p>
            <div className="space-y-1.5">
              {ord.items.map((it) => {
                const matchedProduct =
                  products.find((p) => p.id === it.product_id) || {
                    id: it.product_id,
                    docId: it.product_doc_id,
                    cat_id: 1,
                    name: it.product_name,
                    description: '',
                    price: it.price,
                    stock: 0,
                    image: it.product_image,
                    created_at: ord.created_at,
                  };
                const uid = currentUser.uid || String(currentUser.id);
                const myExisting = allReviews.find(
                  (r) => r.productId === it.product_id && r.userId === uid
                );
                return (
                  <div
                    key={it.id}
                    className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-emerald-200/80"
                  >
                    <span className="text-xs font-semibold text-slate-800 truncate">
                      {it.product_name}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setReviewModalTarget({
                          product: matchedProduct,
                          order: ord,
                          existing: myExisting || null,
                        })
                      }
                      className="px-2.5 py-1 rounded-md bg-[#2874F0] hover:bg-[#1e60d5] text-white text-[11px] font-bold shrink-0 inline-flex items-center gap-1"
                    >
                      <i className="fa-solid fa-star text-[9px] text-[#FFE500]"></i>
                      <span>{myExisting ? `Rated ${myExisting.rating}★ (Edit)` : 'Write Review'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {isExpanded && (
          <div className="px-4 pb-4 pt-2 border-t border-slate-100 bg-slate-50 space-y-3">
            <div className="space-y-2">
              {ord.items.map((it) => (
                <div key={it.id} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold text-slate-800 truncate">{it.product_name}</span>
                    <span className="text-slate-500 shrink-0">× {it.quantity}</span>
                  </div>
                  <span className="font-mono font-semibold text-slate-800 tabular-nums shrink-0">
                    {formatINR(it.price * it.quantity)}
                  </span>
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-slate-200/70 text-xs text-slate-600 space-y-1">
              {Number(ord.couponDiscount || 0) > 0 && (
                <p className="text-emerald-700 font-semibold">
                  <strong>Promo ({ord.couponCode}):</strong> -{formatINR(Number(ord.couponDiscount || 0))}
                </p>
              )}
              <p>
                <strong className="text-slate-800">Delivery Charge:</strong>{' '}
                {Number(ord.deliveryFee || 0) > 0 ? formatINR(Number(ord.deliveryFee || 0)) : 'FREE'}
              </p>
              <p><strong className="text-slate-800">Recipient:</strong> {ord.name} · {ord.phone}</p>
              <p><strong className="text-slate-800">Delivery Address:</strong> {ord.address}</p>
              <p><strong className="text-slate-800">Payment:</strong> {ord.paymentMethod || 'Cash on Delivery'}</p>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F1F3F6] text-slate-900 font-sans select-none overflow-x-clip">
      {mode === 'admin' ? (
        <>
          <AdminView
            categories={categories}
            products={products}
            orders={orders}
            users={users}
            adminUsername={verifiedAdminRecord?.name || currentUser?.name}
            onRefresh={refreshLocalSession}
            onExitAdmin={() => setMode('user')}
            showLoader={showLoader}
            hideLoader={hideLoader}
            showModal={showModal}
          />
          {isVerifiedAdmin && (
            <>
              <AdminBroadcastComposer
                adminName={verifiedAdminRecord?.name || currentUser?.name}
              />
              <SellerPayoutModule
                role="admin"
                currentUser={currentUser}
                orders={orders}
                products={products}
                categories={categories}
                storeSettings={storeSettings}
                securitySettings={securitySettings}
                isVerifiedAdmin={isVerifiedAdmin}
                adminName={verifiedAdminRecord?.name || currentUser?.name}
              />
              <InvoiceModule
                role="admin"
                currentUser={currentUser}
                orders={orders}
                products={products}
                categories={categories}
                storeSettings={storeSettings}
                publicSellers={publicSellers}
                isVerifiedAdmin={isVerifiedAdmin}
              />
              <SupportTicketModule
                role="admin"
                currentUser={currentUser}
                orders={orders}
                storeSettings={storeSettings}
                isVerifiedAdmin={isVerifiedAdmin}
                adminName={verifiedAdminRecord?.name || currentUser?.name}
                onNotify={showRiderToast}
              />
            </>
          )}
        </>
      ) : mode === 'seller' ? (
        <>
          <SellerView
            currentUser={currentUser}
            categories={categories}
            products={products}
            allReviews={allReviews}
            onUserSignedIn={(user) => {
              refreshLocalSession();
              setCurrentUser(user);
            }}
            onRefresh={refreshLocalSession}
            onExitSeller={() => setMode('user')}
            onSellerDashboardReady={setSellerDashboardReady}
            showLoader={showLoader}
            hideLoader={hideLoader}
            showModal={showModal}
          />
          {currentUser && sellerDashboardReady && (
            <>
              <SellerPayoutModule
                role="seller"
                currentUser={currentUser}
                products={products}
                categories={categories}
                storeSettings={storeSettings}
                securitySettings={securitySettings}
              />
              <InvoiceModule
                role="seller"
                currentUser={currentUser}
                orders={orders}
                products={products}
                categories={categories}
                storeSettings={storeSettings}
                publicSellers={publicSellers}
              />
              <SupportTicketModule
                role="seller"
                currentUser={currentUser}
                orders={orders}
                storeSettings={storeSettings}
                onNotify={showRiderToast}
              />
            </>
          )}
        </>
      ) : mode === 'rider' ? (
        <>
          <RiderView
            rider={currentRider}
            initialView={riderInitialView}
            storeSettings={storeSettings}
            onRiderAuthenticated={(r) => setCurrentRider(r)}
            onRiderLogout={() => {
              setCurrentRider(null);
              setStoredCurrentRider(null);
            }}
            onExit={() => setMode('user')}
            showToast={showRiderToast}
          />
          {riderToast && (
            <div
              className={`fixed bottom-[calc(1.25rem+var(--sb-safe-bottom))] left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl shadow-xl text-xs font-bold text-white max-w-[90vw] text-center ${
                riderToast.type === 'error'
                  ? 'bg-rose-600'
                  : riderToast.type === 'success'
                  ? 'bg-emerald-600'
                  : 'bg-[#0F172A]'
              }`}
            >
              {riderToast.text}
            </div>
          )}
        </>
      ) : !hasCompletedOnboarding && !currentUser && !currentRider ? (
        !firebaseAuthResolved ? (
          <div className="min-h-screen bg-white flex flex-col items-center justify-center gap-3 px-6">
            <div className="w-12 h-12 rounded-2xl bg-[#2874F0] flex items-center justify-center shadow-xs">
              <i className="fa-solid fa-basket-shopping text-xl text-white"></i>
            </div>
            <p className="text-sm font-bold text-slate-700">Smart Basket ⚡</p>
          </div>
        ) : (
          <FirstLaunchAuthScreen
            onLogin={() => {
              markOnboardingComplete();
              setAuthTab('login');
              setAuthError('');
              setPage('login');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSignUp={() => {
              markOnboardingComplete();
              setAuthTab('signup');
              setAuthError('');
              setPage('login');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSkip={() => {
              markOnboardingComplete();
              setPage('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenTerms={() => setActiveLegalPolicy('terms')}
            onOpenPrivacy={() => setActiveLegalPolicy('privacy')}
          />
        )
      ) : (
        <div
          className={
            page === 'categories'
              ? 'pb-0'
              : page === 'cart'
              ? 'pb-[calc(9.5rem+var(--sb-safe-bottom))] md:pb-28'
              : page === 'detail'
              ? 'pb-[calc(5rem+var(--sb-safe-bottom))] md:pb-10'
              : 'pb-[calc(4.5rem+var(--sb-safe-bottom))] md:pb-10'
          }
        >
          {/* Flipkart Royal Blue Header (#2874F0) — hidden on Split-Screen All Categories & Flipkart-style Cart which render their own clean white sticky headers */}
          {page !== 'categories' && page !== 'cart' && (
          <header className="sticky top-0 z-50 bg-[#2874F0] text-white shadow-sm pt-safe">
            <div className="max-w-7xl mx-auto px-3 sm:px-4 h-12 sm:h-14 flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  aria-label="Open menu"
                  className="w-10 h-10 -ml-1 rounded-lg flex items-center justify-center text-white hover:bg-white/10 active:scale-95 transition"
                >
                  <i className="fa-solid fa-bars text-lg"></i>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = Date.now();
                    const recentTaps = [...logoTapTimestampsRef.current.filter((t) => now - t < 2500), now];
                    if (recentTaps.length >= 5) {
                      logoTapTimestampsRef.current = [];
                      setSidebarOpen(false);
                      setMode(isVerifiedAdmin ? 'admin' : 'seller');
                      return;
                    }
                    logoTapTimestampsRef.current = recentTaps;
                    setFilterCatId(0);
                    setSearchQuery('');
                    setPage('home');
                  }}
                  className="flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <span className="text-lg sm:text-xl font-extrabold italic tracking-tight text-white">
                    Smart <span className="text-[#FFE500]">Basket</span>
                  </span>
                  <i className="fa-solid fa-bolt text-[#FFE500] text-xs"></i>
                </button>
              </div>

              {/* Desktop Smart Search Bar with Live Autocomplete, Recent Chips & Voice Search */}
              <div className="hidden md:flex flex-1 max-w-xl mx-4">
                <SmartSearchBar
                  value={searchQuery}
                  variant="desktop"
                  lang={lang}
                  products={publicProducts}
                  categories={activeCategories}
                  userScope={activeSearchUserScope}
                  recentSearches={recentSearches}
                  onAddRecentSearch={handleAddRecentSearch}
                  onRemoveRecentSearch={handleRemoveRecentSearch}
                  onClearRecentSearches={handleClearRecentSearches}
                  onChange={(val) => {
                    setSearchQuery(val);
                  }}
                  onSubmitSearch={(term) => {
                    setSearchQuery(term);
                    setFilterCatId(0);
                    setCatalogFilters(EMPTY_CATALOG_FILTERS);
                    setPage('shop');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onSelectProduct={openProductDetail}
                  onSelectCategory={(cat) => {
                    setSearchQuery('');
                    setFilterCatId(cat.id);
                    setCatalogFilters({ ...EMPTY_CATALOG_FILTERS, categoryIds: [cat.id] });
                    setMaxPrice(0);
                    setPage('shop');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onNotify={showRiderToast}
                />
              </div>

              <div className="flex items-center gap-1 sm:gap-3 shrink-0">
                <nav className="hidden lg:flex items-center gap-5 text-sm font-semibold text-white">
                  <button
                    type="button"
                    onClick={() => setPage('home')}
                    className={`hover:text-[#FFE500] whitespace-nowrap ${page === 'home' ? 'text-[#FFE500]' : ''}`}
                  >
                    {t(lang, 'home')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage('categories')}
                    className="hover:text-[#FFE500] whitespace-nowrap"
                  >
                    {t(lang, 'categories')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage('shop')}
                    className={`hover:text-[#FFE500] whitespace-nowrap ${page === 'shop' ? 'text-[#FFE500]' : ''}`}
                  >
                    {t(lang, 'shop')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage('orders')}
                    className={`hover:text-[#FFE500] whitespace-nowrap ${page === 'orders' ? 'text-[#FFE500]' : ''}`}
                  >
                    {t(lang, 'orders')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSupportModuleOpen(true)}
                    className="hover:text-[#FFE500] whitespace-nowrap"
                  >
                    Help &amp; Support
                  </button>
                </nav>

                {/* Bilingual Language Toggle (हिन्दी / EN) */}
                <button
                  type="button"
                  onClick={() => handleChangeLanguage(lang === 'en' ? 'hi' : 'en')}
                  aria-label="Switch language between English and Hindi"
                  title="Switch language (हिन्दी / EN)"
                  className="h-9 px-2.5 rounded-md bg-white/15 hover:bg-white/25 text-white text-[11px] font-extrabold transition whitespace-nowrap border border-white/25"
                >
                  {lang === 'en' ? 'हिन्दी' : 'EN'}
                </button>

                {/* In-App Notification Bell + Browser Push Prompt */}
                <NotificationBell
                  notifications={bellNotifications}
                  activePromos={activePromoCodes}
                  lang={lang}
                  isSignedIn={Boolean(currentUser)}
                  onOpenOrder={(orderId) => {
                    const hasLocalOrder =
                      userOrders.some((o) => o.id === orderId) ||
                      orders.some((o) => o.id === orderId);
                    if (!hasLocalOrder && canAccessAdminPortal) {
                      requestAdminAccess();
                      return;
                    }
                    setSelectedOrderId(orderId);
                    setPage('order_detail');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenCoupons={() => {
                    setCouponError('');
                    setCouponDraft('');
                    setCouponModalOpen(true);
                  }}
                  onNotify={showRiderToast}
                />

                <button
                  type="button"
                  onClick={() => setPage(currentUser ? 'profile' : 'login')}
                  className="inline-flex items-center gap-2 min-h-[36px] px-2.5 sm:px-3.5 py-1 rounded-md bg-white text-[#2874F0] text-xs font-bold hover:bg-blue-50 transition max-w-[145px] sm:max-w-[230px]"
                >
                  <i className="fa-solid fa-user text-[11px] shrink-0"></i>
                  {currentUser ? (
                    <div className="text-left min-w-0 leading-tight">
                      <span className="block truncate font-extrabold text-[11px] sm:text-xs">
                        {currentUser.name}
                      </span>
                      <span className="hidden sm:block truncate text-[10px] font-medium text-slate-600">
                        {currentUser.email}
                        {currentUser.phone ? ` · +91 ${currentUser.phone}` : ''}
                      </span>
                    </div>
                  ) : (
                    <span className="whitespace-nowrap">{t(lang, 'login')}</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setPage('cart')}
                  className="relative w-10 h-10 rounded-lg flex items-center justify-center text-white hover:bg-white/10 transition"
                  aria-label="Shopping Cart"
                >
                  <i className="fa-solid fa-cart-shopping text-lg"></i>
                  {cartCount > 0 && (
                    <span className="absolute top-1 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FFE500] text-[#2874F0] text-[10px] font-extrabold flex items-center justify-center tabular-nums shadow-xs">
                      {cartCount}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Mobile Smart Search Bar with Autocomplete, Recent Chips & Voice Mic */}
            <div className="md:hidden px-3 pb-2.5">
              <SmartSearchBar
                value={searchQuery}
                variant="mobile"
                lang={lang}
                products={publicProducts}
                categories={activeCategories}
                userScope={activeSearchUserScope}
                recentSearches={recentSearches}
                onAddRecentSearch={handleAddRecentSearch}
                onRemoveRecentSearch={handleRemoveRecentSearch}
                onClearRecentSearches={handleClearRecentSearches}
                onChange={(val) => {
                  setSearchQuery(val);
                }}
                onSubmitSearch={(term) => {
                  setSearchQuery(term);
                  setFilterCatId(0);
                  setCatalogFilters(EMPTY_CATALOG_FILTERS);
                  setPage('shop');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onSelectProduct={openProductDetail}
                onSelectCategory={(cat) => {
                  setSearchQuery('');
                  setFilterCatId(cat.id);
                  setCatalogFilters({ ...EMPTY_CATALOG_FILTERS, categoryIds: [cat.id] });
                  setMaxPrice(0);
                  setPage('shop');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onNotify={showRiderToast}
              />
            </div>

            {/* Sticky Home Category Icon Strip directly inside top header */}
            {page === 'home' && (
              <div className="bg-white text-slate-900 border-b border-slate-200/80">
                <div className="max-w-7xl mx-auto px-3 sm:px-4 py-2 flex items-center justify-start sm:justify-between lg:justify-start gap-3 sm:gap-5 overflow-x-auto no-scrollbar">
                  {HOME_CATEGORY_STRIP_ITEMS.map((tile) => {
                    const isActive = homeCategoryKey === tile.key;
                    return (
                      <button
                        key={tile.key}
                        type="button"
                        onClick={() => setHomeCategoryKey(tile.key)}
                        className="shrink-0 flex flex-col items-center text-center group min-w-[56px] sm:min-w-[68px] focus-visible:outline-none"
                      >
                        <div
                          className={`w-10 h-10 sm:w-12 sm:h-12 rounded-2xl border flex items-center justify-center transition-all ${
                            isActive
                              ? `${tile.activeBg} text-white shadow-sm scale-[1.03]`
                              : `${tile.tileBg} ${tile.iconColor} group-hover:border-[#2874F0]`
                          }`}
                        >
                          <i className={`fa-solid ${tile.icon} text-base sm:text-lg`}></i>
                        </div>
                        <span
                          className={`mt-1 text-[10px] sm:text-xs whitespace-nowrap transition-colors ${
                            isActive
                              ? 'font-extrabold text-[#2874F0]'
                              : 'font-semibold text-slate-700 group-hover:text-[#2874F0]'
                          }`}
                        >
                          {getLocalizedCategoryName(tile.label, lang)}
                        </span>
                        <span
                          className={`mt-0.5 h-0.5 w-5 rounded-full transition-opacity ${
                            isActive ? 'bg-[#2874F0] opacity-100' : 'opacity-0'
                          }`}
                        />
                      </button>
                    );
                  })}

                  {/* Extra Admin-created active custom categories not covered by the core 6 */}
                  {activeCategories
                    .filter(
                      (cat) =>
                        !cat.parentCategoryId &&
                        !HOME_CATEGORY_STRIP_ITEMS.some((tile) =>
                          tile.matchKeywords.some((kw) => cat.name.toLowerCase().includes(kw))
                        )
                    )
                    .map((cat) => {
                      const customKey = `cat-${cat.id}`;
                      const isActive = homeCategoryKey === customKey;
                      return (
                        <button
                          key={customKey}
                          type="button"
                          onClick={() => setHomeCategoryKey(customKey)}
                          className="shrink-0 flex flex-col items-center text-center group min-w-[56px] sm:min-w-[68px] focus-visible:outline-none"
                        >
                          <div
                            className={`w-10 h-10 sm:w-12 sm:h-12 rounded-2xl border flex items-center justify-center transition-all ${
                              isActive
                                ? 'bg-[#2874F0] border-[#2874F0] text-white shadow-sm scale-[1.03]'
                                : 'bg-slate-50 border-slate-200/80 text-slate-700 group-hover:border-[#2874F0]'
                            }`}
                          >
                            <i className="fa-solid fa-tag text-base sm:text-lg"></i>
                          </div>
                          <span
                            className={`mt-1 text-[10px] sm:text-xs whitespace-nowrap transition-colors ${
                              isActive
                                ? 'font-extrabold text-[#2874F0]'
                                : 'font-semibold text-slate-700 group-hover:text-[#2874F0]'
                            }`}
                          >
                            {getLocalizedCategoryName(cat.name, lang)}
                          </span>
                          <span
                            className={`mt-0.5 h-0.5 w-5 rounded-full transition-opacity ${
                              isActive ? 'bg-[#2874F0] opacity-100' : 'opacity-0'
                            }`}
                          />
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
          </header>
          )}

          {/* Sliding Mobile Sidebar Drawer */}
          {sidebarOpen && <div onClick={() => setSidebarOpen(false)} className="fixed inset-0 z-[60] bg-slate-900/50 backdrop-blur-xs" />}
          <aside className={`fixed top-0 left-0 bottom-0 z-[60] w-72 bg-white border-r border-slate-200 shadow-2xl transform transition-transform duration-200 flex flex-col ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
            <div className="px-5 pt-safe-4 pb-4 bg-[#2874F0] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-lg font-extrabold italic">
                  Smart <span className="text-[#FFE500]">Basket</span>
                </span>
                <i className="fa-solid fa-bolt text-[#FFE500] text-xs"></i>
              </div>
              <button type="button" onClick={() => setSidebarOpen(false)} className="w-10 h-10 rounded-lg flex items-center justify-center text-white hover:bg-white/10">
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200/80">
              {currentUser ? (
                <>
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-bold text-slate-900 truncate">{currentUser.name}</p>
                    {isSmartBasketPlus && <SmartBasketPlusBadge size="sm" lang={lang} />}
                  </div>
                  {currentUser.email && (
                    <p className="text-xs text-slate-600 truncate mt-0.5">{currentUser.email}</p>
                  )}
                  {currentUser.phone && (
                    <p className="text-xs text-slate-500 truncate mt-0.5">+91 {currentUser.phone}</p>
                  )}
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold text-slate-800">{t(lang, 'welcomeGuest')}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setPage('login');
                      setSidebarOpen(false);
                    }}
                    className="inline-flex items-center gap-1.5 mt-1 text-xs font-bold text-[#2874F0]"
                  >
                    <span>{t(lang, 'loginOrSignUp')}</span>
                    <i className="fa-solid fa-arrow-right text-[10px]"></i>
                  </button>
                </>
              )}
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
              {[
                { id: 'home', label: t(lang, 'home'), icon: 'fa-house', badge: 0 },
                { id: 'categories', label: t(lang, 'allCategories'), icon: 'fa-table-cells-large', badge: 0 },
                { id: 'wishlist', label: t(lang, 'myWishlist'), icon: 'fa-heart', badge: wishlistProducts.length },
                { id: 'cart', label: t(lang, 'myCart'), icon: 'fa-cart-shopping', badge: cartCount },
                { id: 'orders', label: t(lang, 'myOrders'), icon: 'fa-box', badge: 0 },
                { id: 'profile', label: t(lang, 'myAccount'), icon: 'fa-user', badge: 0 },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'profile' && !currentUser) setPage('login');
                    else setPage(item.id as UserPage);
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium ${
                    page === item.id ? 'bg-blue-50 text-[#2874F0] font-bold' : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <i
                      className={`fa-solid ${item.icon} w-5 text-center ${
                        item.id === 'wishlist' ? 'text-[#E53935]' : ''
                      }`}
                    ></i>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-extrabold tabular-nums shrink-0">
                      {item.badge}
                    </span>
                  )}
                </button>
              ))}

              <button
                type="button"
                onClick={() => {
                  setSidebarOpen(false);
                  setSupportModuleOpen(true);
                }}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-blue-50 hover:text-[#2874F0]"
              >
                <i className="fa-solid fa-life-ring w-5 text-center text-[#2874F0]"></i>
                <span className="truncate">Help &amp; Support</span>
              </button>

              <div className="pt-3 mt-3 border-t border-slate-100 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpen(false);
                    setMode('seller');
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <i className="fa-solid fa-store w-5 text-center text-[#FB641B]"></i>
                  <span>{currentUser?.isSeller ? t(lang, 'sellerHub') : t(lang, 'becomeASeller')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => openRiderPortal('login')}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <i className="fa-solid fa-motorcycle w-5 text-center text-[#2874F0]"></i>
                  <span>
                    {currentRider
                      ? `${lang === 'hi' ? 'राइडर हब' : 'Rider Hub'} (${currentRider.riderId})`
                      : t(lang, 'deliveryPartner')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => openRiderPortal('register')}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-700 hover:bg-emerald-50"
                >
                  <i className="fa-solid fa-user-plus w-5 text-center text-[#2E7D32]"></i>
                  <span>{t(lang, 'joinDeliveryPartner')}</span>
                </button>

                {canAccessAdminPortal && (
                  <button
                    type="button"
                    onClick={requestAdminAccess}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-700 hover:bg-blue-50"
                  >
                    <span className="flex items-center gap-3">
                      <i className="fa-solid fa-shield-halved w-5 text-center text-[#2874F0]"></i>
                      <span>{t(lang, 'adminPortal')}</span>
                    </span>
                    {isVerifiedAdmin && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                        {t(lang, 'verified')}
                      </span>
                    )}
                  </button>
                )}
              </div>
            </nav>

            <div className="px-4 pt-4 pb-safe-4 border-t border-slate-100">
              {currentUser ? (
                <button
                  type="button"
                  onClick={handleCustomerLogout}
                  className="w-full py-2.5 px-4 rounded-lg bg-slate-100 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-200"
                >
                  <i className="fa-solid fa-right-from-bracket"></i>
                  <span>{t(lang, 'logout')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpen(false);
                    setPage('login');
                  }}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#2874F0] text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-[#1e60d5]"
                >
                  <i className="fa-solid fa-right-to-bracket"></i>
                  <span>{t(lang, 'loginSignUpSlash')}</span>
                </button>
              )}
            </div>
          </aside>

          {/* AUTHENTIC FLIPKART HOME PAGE (100% Real Firestore Products Only) */}
          {page === 'home' && (
            <main className="space-y-2.5 sm:space-y-4">
              {/* White "Deliver to" Location Bar directly below Royal Blue Header */}
              <div className="bg-white border-b border-slate-200/80">
                <button
                  type="button"
                  onClick={() => (savedAddresses.length > 0 ? openAddressBook('select') : openAddressModal())}
                  className="max-w-7xl w-full mx-auto px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2.5 text-left hover:bg-blue-50/40 transition"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <i className="fa-solid fa-location-dot text-[#2874F0] text-sm shrink-0"></i>
                    <p className="text-xs sm:text-sm text-slate-700 truncate">
                      <span className="font-bold text-slate-900 mr-1">{t(lang, 'deliverTo')}</span>
                      <span className="font-medium text-slate-700">{compactDeliverToLabel}</span>
                    </p>
                  </div>
                  <i className="fa-solid fa-chevron-right text-[11px] text-slate-400 shrink-0"></i>
                </button>
              </div>

              {/* Abandoned Cart Reminder Banner (Returning User with Unpurchased Cart Items) */}
              {normalizedCart.length > 0 && showAbandonedCartBanner && !abandonedCartDismissed && (
                <section className="max-w-7xl mx-auto px-2.5 sm:px-4">
                  <div className="bg-white rounded-xl border border-blue-200/90 shadow-xs px-3.5 py-3 sm:px-4 sm:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex -space-x-2 shrink-0">
                        {normalizedCart.slice(0, 3).map((entry) => (
                          <img
                            key={`abandoned-${getCartEntryKey(entry.product.id, entry.selectedVariant)}`}
                            src={entry.product.image}
                            alt={entry.product.name}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-lg object-cover border-2 border-white bg-slate-50 shadow-2xs"
                          />
                        ))}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-extrabold text-slate-900 leading-snug">
                          {t(lang, 'abandonedCartTitle')}
                        </p>
                        <p className="text-[11px] sm:text-xs text-slate-600 tabular-nums mt-0.5 truncate">
                          {lang === 'hi'
                            ? `${cartCount} आइटम आपके कार्ट में सुरक्षित हैं · कुल ${formatINR(cartTotal)}`
                            : `${cartCount} ${cartCount === 1 ? 'item' : 'items'} saved in your cart · Subtotal ${formatINR(cartTotal)}`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setPage('cart');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="px-4 h-9 rounded-lg bg-[#FB641B] hover:bg-[#e55812] text-white text-xs font-extrabold transition whitespace-nowrap inline-flex items-center gap-1.5"
                      >
                        <i className="fa-solid fa-cart-shopping text-[11px]"></i>
                        <span>{t(lang, 'completeOrder')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAbandonedCartDismissed(true)}
                        aria-label="Dismiss cart reminder"
                        className="w-9 h-9 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-800 flex items-center justify-center transition"
                      >
                        <i className="fa-solid fa-xmark text-xs"></i>
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {/* Admin-Controlled Store Banners (Shown ONLY when Master Admin enables banners in Firestore settings/banner) */}
              {activeHomeBanners.length > 0 && (() => {
                const currentBanner =
                  activeHomeBanners[activeBannerIdx % activeHomeBanners.length] ||
                  activeHomeBanners[0];
                const imgBroken = Boolean(failedBannerIds[currentBanner.id]);
                return (
                  <section className="max-w-7xl mx-auto px-2.5 sm:px-4">
                    <div className="relative rounded-xl overflow-hidden border border-slate-200/80 bg-[#2874F0] shadow-xs">
                      {currentBanner.imageUrl && !imgBroken ? (
                        <div className="relative w-full aspect-[16/6] sm:aspect-[21/6] max-h-[260px] bg-slate-100">
                          <img
                            src={currentBanner.imageUrl}
                            alt={currentBanner.title || 'Store announcement banner'}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedBannerIds((prev) => ({
                                ...prev,
                                [currentBanner.id]: true,
                              }))
                            }
                            className="w-full h-full object-cover"
                          />
                          {(currentBanner.title || currentBanner.subtitle || currentBanner.badge) && (
                            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent flex flex-col justify-end p-4 sm:p-6">
                              {currentBanner.badge && (
                                <span className="w-fit mb-1.5 px-2 py-0.5 rounded bg-[#FFE500] text-[#0F172A] text-[10px] font-extrabold uppercase tracking-wide">
                                  {currentBanner.badge}
                                </span>
                              )}
                              {currentBanner.title && (
                                <h1 className="text-base sm:text-2xl font-extrabold text-white leading-tight drop-shadow-xs">
                                  {currentBanner.title}
                                </h1>
                              )}
                              {currentBanner.subtitle && (
                                <p className="mt-1 text-xs sm:text-sm text-white/90 line-clamp-2 max-w-2xl">
                                  {currentBanner.subtitle}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="px-5 py-5 sm:px-8 sm:py-7 text-white bg-gradient-to-r from-[#1D5FD1] to-[#2874F0]">
                          {currentBanner.badge && (
                            <span className="inline-block mb-1.5 px-2 py-0.5 rounded bg-[#FFE500] text-[#0F172A] text-[10px] font-extrabold uppercase tracking-wide">
                              {currentBanner.badge}
                            </span>
                          )}
                          {currentBanner.title && (
                            <h1 className="text-base sm:text-2xl font-extrabold leading-tight">
                              {currentBanner.title}
                            </h1>
                          )}
                          {currentBanner.subtitle && (
                            <p className="mt-1 text-xs sm:text-sm text-blue-100 max-w-2xl">
                              {currentBanner.subtitle}
                            </p>
                          )}
                        </div>
                      )}

                      {activeHomeBanners.length > 1 && (
                        <>
                          <button
                            type="button"
                            aria-label="Previous banner"
                            onClick={() =>
                              setActiveBannerIdx(
                                (prev) => (prev - 1 + activeHomeBanners.length) % activeHomeBanners.length
                              )
                            }
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center transition"
                          >
                            <i className="fa-solid fa-chevron-left text-xs"></i>
                          </button>
                          <button
                            type="button"
                            aria-label="Next banner"
                            onClick={() =>
                              setActiveBannerIdx((prev) => (prev + 1) % activeHomeBanners.length)
                            }
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center transition"
                          >
                            <i className="fa-solid fa-chevron-right text-xs"></i>
                          </button>
                          <div className="absolute bottom-2.5 right-3.5 flex items-center gap-1.5">
                            {activeHomeBanners.map((b, idx) => (
                              <button
                                key={b.id}
                                type="button"
                                aria-label={`Go to banner ${idx + 1}`}
                                onClick={() => setActiveBannerIdx(idx)}
                                className={`h-1.5 rounded-full transition-all ${
                                  idx === activeBannerIdx % activeHomeBanners.length
                                    ? 'w-5 bg-[#FFE500]'
                                    : 'w-1.5 bg-white/60 hover:bg-white'
                                }`}
                              />
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  </section>
                );
              })()}

              {/* Live Firestore Products Catalog OR Clean Empty-Store State */}
              {!productsLoaded && publicProducts.length === 0 ? (
                <section className="max-w-7xl mx-auto px-2.5 sm:px-4 space-y-3">
                  <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 sm:p-5">
                    <div className="flex items-center justify-between mb-4">
                      <div className="h-5 w-44 rounded-md sb-shimmer" />
                      <div className="h-4 w-20 rounded-md sb-shimmer" />
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                        <div key={n} className="rounded-lg border border-slate-100 p-2.5 space-y-2.5">
                          <div className="aspect-square rounded-md sb-shimmer" />
                          <div className="h-3.5 w-4/5 rounded sb-shimmer" />
                          <div className="h-3 w-3/5 rounded sb-shimmer" />
                          <div className="flex items-center gap-2 pt-0.5">
                            <div className="h-4 w-16 rounded sb-shimmer" />
                            <div className="h-3 w-12 rounded sb-shimmer" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              ) : publicProducts.length === 0 ? (
                <section className="max-w-7xl mx-auto px-2.5 sm:px-4 py-2">
                  <div className="bg-white rounded-xl border border-slate-200/80 px-6 py-12 sm:py-16 text-center max-w-2xl mx-auto">
                    <div className="w-16 h-16 rounded-2xl bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto">
                      <i className="fa-solid fa-store text-2xl"></i>
                    </div>
                    <h2 className="mt-4 text-base sm:text-lg font-extrabold text-slate-900">
                      {t(lang, 'noProductsYet')}
                    </h2>
                    <p className="mt-1.5 text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                      {t(lang, 'noProductsYetDesc')}
                    </p>

                    <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                      {canAccessAdminPortal && (
                        <button
                          type="button"
                          onClick={requestAdminAccess}
                          className="px-5 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs sm:text-sm font-bold hover:bg-[#1e60d5] transition inline-flex items-center gap-2 whitespace-nowrap"
                        >
                          <i className="fa-solid fa-shield-halved text-xs"></i>
                          <span>{t(lang, 'openAdminDashboard')}</span>
                        </button>
                      )}
                      {currentUser?.isSeller && (
                        <button
                          type="button"
                          onClick={() => setMode('seller')}
                          className="px-5 py-2.5 rounded-lg bg-[#FB641B] text-white text-xs sm:text-sm font-bold hover:bg-[#e55812] transition inline-flex items-center gap-2 whitespace-nowrap"
                        >
                          <i className="fa-solid fa-store text-xs"></i>
                          <span>{t(lang, 'openSellerDashboard')}</span>
                        </button>
                      )}
                      {!canAccessAdminPortal && !currentUser?.isSeller && (
                        <button
                          type="button"
                          onClick={() => setMode('seller')}
                          className="px-5 py-2.5 rounded-lg bg-slate-100 text-slate-800 border border-slate-200 text-xs sm:text-sm font-bold hover:bg-blue-50 hover:text-[#2874F0] hover:border-blue-200 transition inline-flex items-center gap-2 whitespace-nowrap"
                        >
                          <i className="fa-solid fa-store text-xs"></i>
                          <span>{t(lang, 'sellOnSmartBasket')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </section>
              ) : (
                <>
                  {/* Recently Viewed Horizontal Row (appears only when real Firestore products were opened) */}
                  {homeCategoryKey === 'all' && recentlyViewedProducts.length > 0 && (
                    <section className="max-w-7xl mx-auto px-2.5 sm:px-4">
                      <div className="bg-white rounded-xl border border-slate-200/80 p-3 sm:p-4">
                        <div className="flex items-center justify-between mb-3">
                          <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                            {t(lang, 'recentlyViewed')}
                          </h2>
                          <button
                            type="button"
                            onClick={() => {
                              clearRecentlyViewedLocal();
                              setRecentlyViewedIds([]);
                            }}
                            className="text-[11px] font-bold text-slate-500 hover:text-[#2874F0] transition"
                          >
                            {t(lang, 'clear')}
                          </button>
                        </div>
                        <div className="flex items-stretch gap-2.5 sm:gap-3 overflow-x-auto no-scrollbar pb-1">
                          {recentlyViewedProducts.map((prod) => {
                            const mrp = getEffectiveMrp(prod.price, prod.mrp);
                            const discount = getDiscountPercent(prod.price, mrp);
                            const stats = productReviewStats.get(prod.id);
                            const isOutOfStock = prod.stock <= 0;
                            return (
                              <button
                                key={prod.docId || prod.id}
                                type="button"
                                onClick={() => openProductDetail(prod)}
                                className="w-36 sm:w-44 shrink-0 rounded-xl border border-slate-200/80 bg-white hover:border-[#2874F0]/50 hover:shadow-xs overflow-hidden text-left flex flex-col transition group"
                              >
                                <div className="relative aspect-[4/5] bg-slate-50 overflow-hidden">
                                  <img
                                    src={prod.image}
                                    alt={prod.name}
                                    referrerPolicy="no-referrer"
                                    className={`w-full h-full object-cover group-hover:scale-105 transition duration-200 ${
                                      isOutOfStock ? 'opacity-50 grayscale' : ''
                                    }`}
                                  />
                                  {isOutOfStock && (
                                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold uppercase tracking-wide shadow-xs">
                                      {t(lang, 'outOfStock')}
                                    </span>
                                  )}
                                </div>
                                <div className="p-2 flex-1 flex flex-col">
                                  <p className="text-xs font-medium text-slate-800 truncate leading-snug group-hover:text-[#2874F0]">
                                    {prod.name}
                                  </p>
                                  <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
                                    <span className="text-sm font-extrabold text-slate-900 font-mono tabular-nums">
                                      {formatINR(prod.price)}
                                    </span>
                                    {discount > 0 && (
                                      <span className="text-[10px] font-bold text-[#038D63] tabular-nums">
                                        {discount}% {t(lang, 'offLabel')}
                                      </span>
                                    )}
                                  </div>
                                  {stats && stats.count > 0 && (
                                    <div className="mt-1 flex items-center gap-1">
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#038D63] text-white text-[10px] font-bold leading-none tabular-nums">
                                        {stats.avg.toFixed(1)}
                                        <i className="fa-solid fa-star text-[8px]"></i>
                                      </span>
                                      <span className="text-[10px] text-slate-400 tabular-nums">
                                        ({stats.count})
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </section>
                  )}

                  {/* Selected Category has 0 matching products */}
                  {homeFilteredProducts.length === 0 ? (
                    <section className="max-w-7xl mx-auto px-2.5 sm:px-4">
                      <div className="bg-white rounded-xl border border-slate-200/80 p-8 sm:p-10 text-center space-y-2.5">
                        <i className="fa-solid fa-box-open text-3xl text-slate-300"></i>
                        <p className="text-sm font-bold text-slate-800">
                          {lang === 'hi'
                            ? `${homeActiveCategoryLabel} में अभी कोई प्रोडक्ट उपलब्ध नहीं है`
                            : `No products listed in ${homeActiveCategoryLabel} yet`}
                        </p>
                        <p className="text-xs text-slate-500">
                          {lang === 'hi'
                            ? 'स्टोर के सभी उपलब्ध प्रोडक्ट्स देखने के लिए "सभी" चुनें।'
                            : 'Switch back to All to browse every live item in the store.'}
                        </p>
                        <button
                          type="button"
                          onClick={() => setHomeCategoryKey('all')}
                          className="mt-1 px-4 py-2 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
                        >
                          {t(lang, 'showAllProducts')}
                        </button>
                      </div>
                    </section>
                  ) : (
                    <>
                      {/* Recommended For You — Live Firestore Catalog Recommendations */}
                      {homeRecommendedProducts.length > 0 && (
                        <section className="max-w-7xl mx-auto px-2.5 sm:px-4">
                          <div className="bg-white rounded-xl border border-slate-200/80 p-2.5 sm:p-5">
                            <div className="flex items-center justify-between gap-2 mb-2.5 sm:mb-4">
                              <div className="min-w-0">
                                <h2 className="text-sm sm:text-xl font-extrabold text-slate-900 truncate flex items-center gap-2">
                                  <span>
                                    {homeCategoryKey === 'all'
                                      ? t(lang, 'recommendedForYou')
                                      : lang === 'hi'
                                      ? `${homeActiveCategoryLabel} — आपके लिए अनुशंसित`
                                      : `Recommended in ${homeActiveCategoryLabel}`}
                                  </span>
                                </h2>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setFilterCatId(0);
                                  setCatalogFilters(EMPTY_CATALOG_FILTERS);
                                  setPage('shop');
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className="px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-md bg-[#2874F0] text-white text-[11px] sm:text-xs font-bold hover:bg-[#1e60d5] transition whitespace-nowrap shrink-0"
                              >
                                {t(lang, 'viewAll')}
                              </button>
                            </div>

                            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-4">
                              {homeRecommendedProducts.map(renderFlipkartProductCard)}
                            </div>
                          </div>
                        </section>
                      )}

                      {/* Deals of the Day — ONLY Real Discounted Firestore Products */}
                      {homeDiscountedDeals.length > 0 && (
                        <section className="max-w-7xl mx-auto px-2.5 sm:px-4">
                          <div className="bg-white rounded-xl border border-slate-200/80 p-2.5 sm:p-5">
                            <div className="flex items-center justify-between gap-2 mb-2.5 sm:mb-4">
                              <div className="min-w-0">
                                <h2 className="text-sm sm:text-xl font-extrabold text-slate-900 truncate">
                                  {homeCategoryKey === 'all'
                                    ? t(lang, 'dealsOfTheDay')
                                    : lang === 'hi'
                                    ? `${homeActiveCategoryLabel} ऑफ़र`
                                    : `${homeActiveCategoryLabel} Deals`}
                                </h2>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setFilterCatId(0);
                                  setCatalogFilters(EMPTY_CATALOG_FILTERS);
                                  setPage('shop');
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className="px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-md bg-[#2874F0] text-white text-[11px] sm:text-xs font-bold hover:bg-[#1e60d5] transition whitespace-nowrap shrink-0"
                              >
                                {t(lang, 'viewAll')}
                              </button>
                            </div>

                            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-4">
                              {homeDiscountedDeals.slice(0, 8).map(renderFlipkartProductCard)}
                            </div>
                          </div>
                        </section>
                      )}

                      {/* Newly Added — Clean 2-Column Meesho/Flipkart Product Grid */}
                      <section className="max-w-7xl mx-auto px-2.5 sm:px-4">
                        <div className="bg-white rounded-xl border border-slate-200/80 p-2.5 sm:p-5">
                          <div className="flex items-center justify-between gap-2 mb-2.5 sm:mb-4">
                            <div className="min-w-0">
                              <h2 className="text-sm sm:text-xl font-extrabold text-slate-900 truncate">
                                {homeCategoryKey === 'all'
                                  ? t(lang, 'newlyAdded')
                                  : lang === 'hi'
                                  ? `${homeActiveCategoryLabel} प्रोडक्ट्स`
                                  : `${homeActiveCategoryLabel} Products`}
                              </h2>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {homeCategoryKey !== 'all' && (
                                <button
                                  type="button"
                                  onClick={() => setHomeCategoryKey('all')}
                                  className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-[11px] sm:text-xs font-bold hover:bg-slate-200 transition whitespace-nowrap"
                                >
                                  {t(lang, 'clearFilter')}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setFilterCatId(0);
                                  setCatalogFilters(EMPTY_CATALOG_FILTERS);
                                  setPage('shop');
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className="px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-md bg-[#2874F0] text-white text-[11px] sm:text-xs font-bold hover:bg-[#1e60d5] transition whitespace-nowrap"
                              >
                                {t(lang, 'viewAll')}
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-4">
                            {homeNewlyAddedProducts.map(renderFlipkartProductCard)}
                          </div>
                        </div>
                      </section>
                    </>
                  )}
                </>
              )}
            </main>
          )}

          {/* FLIPKART-STYLE SPLIT-SCREEN ALL CATEGORIES PAGE */}
          {page === 'categories' && (
            <CategoriesView
              categories={activeCategories}
              products={publicProducts}
              productsLoaded={productsLoaded}
              reviewStats={productReviewStats}
              orderCounts={productOrderCounts}
              wishlistIds={wishlistIds}
              freeDeliveryThreshold={freeDeliveryThreshold}
              cartCount={cartCount}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onToggleWishlist={toggleWishlist}
              onOpenCart={() => setPage('cart')}
              onOpenProduct={openProductDetail}
              onBackHome={() => setPage('home')}
              onOpenAdmin={canAccessAdminPortal ? requestAdminAccess : undefined}
              onOpenSeller={() => setMode('seller')}
              onBrowseShop={(opts) => {
                const nextCat = opts.catId ?? 0;
                setFilterCatId(nextCat);
                setCatalogFilters({
                  ...EMPTY_CATALOG_FILTERS,
                  categoryIds: nextCat > 0 ? [nextCat] : [],
                });
                setSearchQuery(opts.query ?? '');
                setMaxPrice(opts.maxPrice ?? 0);
                if (opts.sortBy) setSortBy(opts.sortBy);
                setPage('shop');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              showModal={showModal}
              defaultDeliveryPincode={deliveryPincode}
              extraServiceablePincodes={extraServiceablePincodes}
              blockedPincodes={securitySettings.blockedPincodes}
              userScope={activeSearchUserScope}
              recentSearches={recentSearches}
              onAddRecentSearch={handleAddRecentSearch}
              onRemoveRecentSearch={handleRemoveRecentSearch}
              onClearRecentSearches={handleClearRecentSearches}
              lang={lang}
            />
          )}

          {/* SHOP / LIVE SEARCH & CATEGORY LISTING WITH FLIPKART SPLIT SORT | FILTER BAR */}
          {page === 'shop' && (
            <div className="min-h-[calc(100vh-112px)]">
              <ShopSortFilterBar
                sortBy={sortBy}
                onSortChange={setSortBy}
                filters={effectiveCatalogFilters}
                onApplyFilters={(next) => {
                  setCatalogFilters(next);
                  setFilterCatId(next.categoryIds.length === 1 ? next.categoryIds[0] : 0);
                  if (next.priceRanges.length > 0 || (next.maxPrice || 0) > 0) setMaxPrice(0);
                }}
                onResetAll={() => {
                  setFilterCatId(0);
                  setCatalogFilters(EMPTY_CATALOG_FILTERS);
                  setMaxPrice(0);
                  setSortBy('relevance');
                }}
                categories={activeCategories}
                allProducts={publicProducts}
                reviewStats={productReviewStats}
                orderCounts={productOrderCounts}
                searchQuery={searchQuery}
                maxPrice={maxPrice}
                stickyTopClass="top-[calc(96px+var(--sb-safe-top))] md:top-[56px]"
                defaultDeliveryPincode={deliveryPincode}
                extraServiceablePincodes={extraServiceablePincodes}
                blockedPincodes={securitySettings.blockedPincodes}
                lang={lang}
              />

              <main className="max-w-7xl mx-auto px-2.5 sm:px-4 py-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <h1 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                      {searchQuery
                        ? lang === 'hi'
                          ? `"${searchQuery}" के परिणाम`
                          : `Results for "${searchQuery}"`
                        : effectiveCatalogFilters.categoryIds.length === 1
                        ? getLocalizedCategoryName(
                            categories.find((c) => c.id === effectiveCatalogFilters.categoryIds[0])?.name || 'Products',
                            lang
                          )
                        : effectiveCatalogFilters.categoryIds.length > 1
                        ? lang === 'hi'
                          ? `${effectiveCatalogFilters.categoryIds.length} चुनी गई कैटेगरी`
                          : `${effectiveCatalogFilters.categoryIds.length} Selected Categories`
                        : t(lang, 'allProducts')}
                    </h1>
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search query"
                        className="w-6 h-6 rounded-full bg-slate-200 text-slate-700 hover:bg-slate-300 flex items-center justify-center shrink-0"
                      >
                        <i className="fa-solid fa-xmark text-[10px]"></i>
                      </button>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-slate-500 tabular-nums shrink-0">
                    {lang === 'hi'
                      ? `${filteredProducts.length} आइटम`
                      : `${filteredProducts.length} item${filteredProducts.length === 1 ? '' : 's'}`}
                  </span>
                </div>

                {filteredProducts.length === 0 ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-8 sm:p-10 text-center space-y-3.5">
                    <div className="w-14 h-14 rounded-full bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto">
                      <i className="fa-solid fa-magnifying-glass text-xl"></i>
                    </div>
                    <div className="space-y-1 max-w-md mx-auto">
                      <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                        {searchQuery
                          ? lang === 'hi'
                            ? `"${searchQuery}" के लिए कोई प्रोडक्ट नहीं मिला`
                            : `No products found for "${searchQuery}"`
                          : t(lang, 'noMatchingProducts')}
                      </h2>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        {effectiveCatalogFilters.deliveryPincode &&
                        !checkPincodeServiceability(effectiveCatalogFilters.deliveryPincode, {
                          extraServiceablePincodes,
                          blockedPincodes: securitySettings.blockedPincodes,
                        }).serviceable
                          ? lang === 'hi'
                            ? `पिनकोड ${effectiveCatalogFilters.deliveryPincode} पर अभी डिलीवरी उपलब्ध नहीं है। स्थानीय पिनकोड (जैसे 100001) चुनें या पिन फ़िल्टर हटाएं।`
                            : `Delivery is currently unavailable for PIN ${effectiveCatalogFilters.deliveryPincode}. Try PIN 100001 or clear the PIN filter.`
                          : lang === 'hi'
                          ? 'कृपया वर्तनी जांचें, अलग ब्रांड/कैटेगरी/SKU आज़माएं या सक्रिय फ़िल्टर हटाएं।'
                          : 'Try checking your spelling, searching by Brand, Category, SKU, or Product ID, or loosening your active filters.'}
                      </p>
                    </div>

                    {shopDidYouMean && (
                      <div className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            handleAddRecentSearch(shopDidYouMean);
                            setSearchQuery(shopDidYouMean);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-50 text-[#2874F0] hover:bg-blue-100 text-xs font-extrabold transition"
                        >
                          <i className="fa-solid fa-wand-magic-sparkles text-[11px]"></i>
                          <span>
                            {lang === 'hi'
                              ? `क्या आपका मतलब "${shopDidYouMean}" था?`
                              : `Did you mean "${shopDidYouMean}"?`}
                          </span>
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setFilterCatId(0);
                          setCatalogFilters(EMPTY_CATALOG_FILTERS);
                          setMaxPrice(0);
                          setSortBy('relevance');
                        }}
                        className="px-4 h-9 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
                      >
                        {t(lang, 'clearSearchAndFilters')}
                      </button>
                      {effectiveCatalogFilters.deliveryPincode && (
                        <button
                          type="button"
                          onClick={() =>
                            setCatalogFilters((prev) => ({ ...prev, deliveryPincode: '100001' }))
                          }
                          className="px-4 h-9 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold transition"
                        >
                          Check PIN 100001
                        </button>
                      )}
                    </div>

                    {activeCategories.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 max-w-lg mx-auto">
                        <p className="text-[11px] font-bold text-slate-400 mb-2">
                          {lang === 'hi' ? 'लोकप्रिय कैटेगरी ब्राउज़ करें' : 'Browse Popular Categories'}
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                          {activeCategories.slice(0, 6).map((cat) => (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                setFilterCatId(cat.id);
                                setCatalogFilters({ ...EMPTY_CATALOG_FILTERS, categoryIds: [cat.id] });
                                setMaxPrice(0);
                              }}
                              className="px-3 py-1.5 rounded-md bg-slate-100 hover:bg-blue-50 hover:text-[#2874F0] text-xs font-semibold text-slate-700 transition"
                            >
                              {getLocalizedCategoryName(cat.name, lang)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
                      {paginatedShopProducts.map(renderFlipkartProductCard)}
                    </div>

                    {filteredProducts.length > SHOP_PAGE_SIZE && (
                      <div className="pt-2 pb-4 flex flex-col items-center gap-2">
                        <p className="text-xs text-slate-500 font-medium tabular-nums">
                          {lang === 'hi'
                            ? `${paginatedShopProducts.length} / ${filteredProducts.length} प्रोडक्ट्स दिखाए जा रहे हैं`
                            : `Showing ${paginatedShopProducts.length} of ${filteredProducts.length} products`}
                        </p>
                        {shopVisibleCount < filteredProducts.length && (
                          <button
                            type="button"
                            onClick={() => setShopVisibleCount((prev) => prev + SHOP_PAGE_SIZE)}
                            className="px-6 h-10 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs sm:text-sm font-bold transition shadow-xs"
                          >
                            {lang === 'hi'
                              ? `और दिखाएं (+${Math.min(SHOP_PAGE_SIZE, filteredProducts.length - shopVisibleCount)})`
                              : `Load More (+${Math.min(SHOP_PAGE_SIZE, filteredProducts.length - shopVisibleCount)})`}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </main>
            </div>
          )}

          {/* AUTHENTIC FLIPKART PRODUCT DETAIL PAGE */}
          {page === 'detail' && !selectedProduct && (
            <main className="max-w-xl mx-auto px-4 py-12">
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3 shadow-xs">
                <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                  <i className="fa-solid fa-box-open text-lg"></i>
                </div>
                <h1 className="text-base font-extrabold text-slate-900">Product Unavailable</h1>
                <p className="text-xs text-slate-500">
                  This product is currently unavailable or may have been removed from the catalog.
                </p>
                <button
                  type="button"
                  onClick={() => setPage('shop')}
                  className="px-5 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
                >
                  Browse Products
                </button>
              </div>
            </main>
          )}
          {page === 'detail' && selectedProduct && (() => {
            const detailReviewStats = productReviewStats.get(selectedProduct.id);
            const verifiedReviews = detailReviewStats?.items || [];
            const detailRealAvg = detailReviewStats?.avg || 0;
            const detailRealCount = detailReviewStats?.count || 0;
            const deliveredOrderForReview = currentUser
              ? findDeliveredOrderForProduct(selectedProduct.id)
              : null;

            const productQas = productQuestions.filter(
              (q) => Number(q.productId) === Number(selectedProduct.id)
            );
            const canReplyQa = isVerifiedAdmin || Boolean(currentUser?.isSeller);

            return (
              <ProductDetailsView
                key={selectedProduct.id}
                product={selectedProduct}
                allProducts={publicProducts}
                categories={categories}
                isWishlisted={wishlistIds.includes(selectedProduct.id)}
                isInCart={cart.some((c) => c.product.id === selectedProduct.id)}
                isSelectedVariantInCart={(variantSummary) =>
                  cart.some(
                    (c) =>
                      getCartEntryKey(c.product.id, c.selectedVariant) ===
                      getCartEntryKey(selectedProduct.id, variantSummary)
                  )
                }
                deliveryPincode={deliveryPincode}
                onChangePincode={setDeliveryPincode}
                deliverySettings={deliverySettings}
                promoCodes={promoCodes}
                verifiedReviews={verifiedReviews}
                avgRating={detailRealAvg}
                reviewCount={detailRealCount}
                questions={productQas}
                canAnswerQuestions={canReplyQa}
                answerRole={isVerifiedAdmin ? 'Admin' : 'Seller'}
                currentUser={currentUser}
                deliveredOrderForReview={deliveredOrderForReview}
                productReviewStats={productReviewStats}
                onBack={() => setPage('shop')}
                onToggleWishlist={toggleWishlist}
                onShareProduct={handleShareProduct}
                onAddToCart={addToCart}
                onGoToCart={() => {
                  setPage('cart');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onOpenProduct={openProductDetail}
                onOpenReviewModal={setReviewModalTarget}
                onSubmitQuestion={(qText) =>
                  handleSubmitProductQuestion(selectedProduct, qText)
                }
                onAnswerQuestion={handleAnswerProductQuestion}
                isCompared={compareIds.includes(selectedProduct.id)}
                onToggleCompare={toggleCompareProduct}
                hasPriceDropAlert={priceAlerts.some(
                  (a) => a.active && Number(a.productId) === Number(selectedProduct.id)
                )}
                onTogglePriceDropAlert={handleTogglePriceDropAlert}
                recentlyViewedProducts={recentlyViewedProducts}
                wishlistIds={wishlistIds}
                orderCounts={productOrderCounts}
                extraServiceablePincodes={extraServiceablePincodes}
                blockedPincodes={securitySettings.blockedPincodes}
                onBrowseCategory={(catId) => {
                  setFilterCatId(catId);
                  setCatalogFilters({
                    ...EMPTY_CATALOG_FILTERS,
                    categoryIds: catId > 0 ? [catId] : [],
                  });
                  setSearchQuery('');
                  setMaxPrice(0);
                  setPage('shop');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                lang={lang}
              />
            );
          })()}

          {/* FLIPKART-STYLE CART PAGE */}
          {page === 'cart' && (
            <div className="min-h-screen bg-[#F1F3F6]">
              {/* Top White Sticky Pill Tabs Header */}
              <header className="sticky top-0 z-50 bg-white border-b border-slate-200/90 shadow-2xs pt-safe">
                <div className="max-w-4xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setPage('home')}
                      aria-label="Back to Home"
                      className="hidden md:inline-flex w-9 h-9 -ml-1 rounded-full items-center justify-center text-slate-600 hover:bg-slate-100 transition shrink-0"
                    >
                      <i className="fa-solid fa-arrow-left text-sm"></i>
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCartTab('smart-basket')}
                        className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold transition whitespace-nowrap ${
                          cartTab === 'smart-basket'
                            ? 'bg-[#2874F0] text-white shadow-xs'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                        }`}
                      >
                        {lang === 'hi' ? `स्मार्ट बास्केट (${cartCount})` : `Smart Basket (${cartCount})`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCartTab('grocery')}
                        className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold transition whitespace-nowrap ${
                          cartTab === 'grocery'
                            ? 'bg-[#2874F0] text-white shadow-xs'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                        }`}
                      >
                        {getLocalizedCategoryName('Grocery', lang)}{groceryCartCount > 0 ? ` (${groceryCartCount})` : ''}
                      </button>
                    </div>
                  </div>
                </div>
              </header>

              {/* Compact White Delivery Location Bar (opens Saved Address Book) */}
              <div className="bg-white border-b border-slate-200/80">
                <button
                  type="button"
                  onClick={() => openAddressBook('select')}
                  className="max-w-4xl w-full mx-auto px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-blue-50/40 transition"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-7 h-7 rounded-full bg-blue-50 text-[#2874F0] flex items-center justify-center shrink-0">
                      <i className="fa-solid fa-location-dot text-xs"></i>
                    </span>
                    <p className="text-xs sm:text-sm text-slate-700 truncate">
                      <strong className="font-extrabold text-slate-900 mr-1.5">
                        {t(lang, 'deliverToNoColon')}
                        {savedAddress?.label ? ` (${getLocalizedAddressLabel(savedAddress.label, lang)})` : ''}:
                      </strong>
                      <span>
                        {displayAddressSummary ||
                          (deliveryPincode === DEFAULT_DELIVERY_PINCODE
                            ? DEFAULT_DELIVERY_LABEL
                            : deliveryPincode) ||
                          DEFAULT_DELIVERY_LABEL}
                      </span>
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#2874F0] shrink-0">{t(lang, 'change')}</span>
                </button>
              </div>

              <main className="max-w-4xl mx-auto px-3 sm:px-4 pt-3 space-y-3">
                {/* Free Delivery Nudge Progress Bar (Synced with Firestore settings/delivery) */}
                {displayedCartEntries.length > 0 && freeDeliveryThreshold > 0 && (
                  <div
                    className={`rounded-xl border px-4 py-3 shadow-2xs ${
                      amountForFreeDelivery === 0
                        ? 'bg-emerald-50 border-emerald-200'
                        : 'bg-white border-blue-200/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-bold">
                      <span
                        className={`flex items-center gap-2 ${
                          amountForFreeDelivery === 0 ? 'text-emerald-800' : 'text-slate-800'
                        }`}
                      >
                        <i
                          className={`fa-solid ${
                            amountForFreeDelivery === 0
                              ? 'fa-circle-check text-[#2E7D32]'
                              : 'fa-truck-fast text-[#2874F0]'
                          }`}
                        ></i>
                        {amountForFreeDelivery === 0 ? (
                          <span>{t(lang, 'unlockedFreeDelivery')}</span>
                        ) : lang === 'hi' ? (
                          <span>
                            <strong className="text-[#2E7D32]">मुफ़्त डिलीवरी</strong> के लिए{' '}
                            <strong className="text-[#2874F0] font-mono">{formatINR(amountForFreeDelivery)}</strong> और जोड़ें
                          </span>
                        ) : (
                          <span>
                            Add <strong className="text-[#2874F0] font-mono">{formatINR(amountForFreeDelivery)}</strong> more for{' '}
                            <strong className="text-[#2E7D32]">FREE Delivery</strong>
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] font-mono font-bold text-slate-500 shrink-0 tabular-nums">
                        {freeDeliveryProgressPct}%
                      </span>
                    </div>
                    <div className="mt-2 h-2 w-full rounded-full bg-slate-200/80 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          amountForFreeDelivery === 0 ? 'bg-[#2E7D32]' : 'bg-[#2874F0]'
                        }`}
                        style={{ width: `${freeDeliveryProgressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Inline Customer Coupons & Offers Card (Firestore `coupons`) */}
                <CouponsOffersCard
                  activeCoupons={activePromoCodes}
                  appliedCouponCode={appliedCouponCode}
                  appliedDiscountAmount={couponDiscountAmount}
                  cartEntries={displayedCartEntries}
                  subtotal={displayedCartSubtotal}
                  categories={categories}
                  userId={activeCustomerUid || auth.currentUser?.uid || currentUser?.uid}
                  userOrders={orders}
                  lang={lang}
                  couponError={couponError}
                  onClearCouponError={() => setCouponError('')}
                  onApplyCoupon={handleApplyCouponCode}
                  onRemoveCoupon={() => {
                    setAppliedCouponCode('');
                    setCouponError('');
                  }}
                  onOpenAllModal={() => {
                    setCouponError('');
                    setCouponDraft('');
                    setCouponModalOpen(true);
                  }}
                  context="cart"
                />

                {displayedCartEntries.length === 0 ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
                    <div className="w-16 h-16 rounded-full bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto">
                      <i className={`fa-solid ${cartTab === 'grocery' ? 'fa-basket-shopping' : 'fa-cart-shopping'} text-2xl`}></i>
                    </div>
                    <h2 className="mt-4 text-base font-bold text-slate-900">
                      {cartTab === 'grocery' ? t(lang, 'groceryCartEmptyTitle') : t(lang, 'cartEmptyTitle')}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      {cartTab === 'grocery' ? t(lang, 'groceryCartEmptyDesc') : t(lang, 'cartEmptyDesc')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (cartTab === 'grocery') {
                          setFilterCatId(6);
                          setPage('shop');
                        } else {
                          setPage('home');
                        }
                      }}
                      className="mt-5 inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#2874F0] text-white text-sm font-bold hover:bg-[#1e60d5] transition"
                    >
                      <span>{cartTab === 'grocery' ? t(lang, 'shopGrocery') : t(lang, 'shopNow')}</span>
                      <i className="fa-solid fa-arrow-right text-xs"></i>
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Stock & Admin Order Constraint Banner */}
                    {(cartStockIssues.length > 0 || checkoutExceedsMaxItems || checkoutBelowMinOrder) && (
                      <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-800 flex items-start gap-2.5">
                        <i className="fa-solid fa-triangle-exclamation text-rose-600 mt-0.5 shrink-0"></i>
                        <div className="space-y-0.5">
                          <p className="font-extrabold">Action required before checkout</p>
                          {cartStockIssues.length > 0 && (
                            <p>
                              {cartStockIssues.length} item{cartStockIssues.length === 1 ? '' : 's'} in your cart{' '}
                              {cartStockIssues.length === 1 ? 'exceeds' : 'exceed'} available live stock. Please adjust quantity or remove out-of-stock items.
                            </p>
                          )}
                          {checkoutExceedsMaxItems && (
                            <p>
                              Maximum {checkoutAdminSettings.maxItemsPerOrder} items allowed per order (currently {cartCount}).
                            </p>
                          )}
                          {checkoutBelowMinOrder && (
                            <p>
                              Minimum order subtotal is {formatINR(checkoutAdminSettings.minOrderValue)} (add{' '}
                              {formatINR(checkoutAdminSettings.minOrderValue - cartTotal)} more).
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Multi-Seller Grouped Cart Items List */}
                    <div className="space-y-3.5">
                      {cartSellerGroups.map((group) => (
                        <div
                          key={group.sellerId}
                          className="rounded-xl border border-slate-200/90 bg-white shadow-2xs overflow-hidden"
                        >
                          <div className="px-3.5 sm:px-4 py-2.5 bg-slate-50/90 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-6 h-6 rounded-md bg-blue-50 text-[#2874F0] flex items-center justify-center shrink-0">
                                <i className="fa-solid fa-store text-[11px]"></i>
                              </span>
                              <div className="min-w-0">
                                <p className="font-extrabold text-slate-900 truncate">
                                  {group.sellerName}
                                </p>
                                <p className="text-[10px] text-slate-500">
                                  {group.itemCount} {group.itemCount === 1 ? 'item' : 'items'} · Subtotal{' '}
                                  <span className="font-mono font-bold text-slate-700">
                                    {formatINR(group.subtotal)}
                                  </span>
                                </p>
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-extrabold font-mono ${
                                group.deliveryCharge === 0
                                  ? 'bg-emerald-50 text-[#2E7D32] border border-emerald-200'
                                  : 'bg-blue-50 text-[#2874F0] border border-blue-200'
                              }`}
                            >
                              {group.deliveryCharge === 0
                                ? 'FREE Dispatch'
                                : `Delivery ${formatINR(group.deliveryCharge)}`}
                            </span>
                          </div>

                          <div className="divide-y divide-slate-100">
                            {group.entries.map((entry) => {
                              const entryMrp = getEffectiveMrp(entry.product.price, entry.product.mrp);
                              const entryDiscount = getDiscountPercent(entry.product.price, entryMrp);
                              const catName =
                                categories.find((c) => c.id === entry.product.cat_id)?.name || 'Smart Basket';
                              const entryKey = getCartEntryKey(entry.product.id, entry.selectedVariant);
                              const isOverStock =
                                entry.product.stock <= 0 || entry.quantity > entry.product.stock;
                              return (
                                <div
                                  key={entryKey}
                                  className={`p-3.5 sm:p-4 ${isOverStock ? 'bg-rose-50/40' : ''}`}
                                >
                                  <div className="flex items-start gap-3.5">
                                    <button
                                      type="button"
                                      onClick={() => openProductDetail(entry.product)}
                                      className="w-20 h-20 sm:w-24 sm:h-24 rounded-lg bg-slate-50 border border-slate-100 p-1 overflow-hidden shrink-0"
                                    >
                                      <img
                                        src={entry.product.image}
                                        alt={entry.product.name}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full rounded-md object-cover"
                                      />
                                    </button>

                                    <div className="flex-1 min-w-0">
                                      <button
                                        type="button"
                                        onClick={() => openProductDetail(entry.product)}
                                        className="text-left text-xs sm:text-sm font-bold text-slate-900 line-clamp-2 leading-snug hover:text-[#2874F0]"
                                      >
                                        {entry.product.name}
                                      </button>
                                      {entry.selectedVariant && (
                                        <p className="mt-0.5 text-[11px] font-bold text-[#2874F0] truncate">
                                          {entry.selectedVariant}
                                        </p>
                                      )}
                                      <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                                        {getLocalizedCategoryName(catName, lang)} ·{' '}
                                        {entry.product.sellerName || t(lang, 'smartBasketAssured')}
                                      </p>

                                      {(() => {
                                        const cartItemStats = productReviewStats.get(entry.product.id);
                                        if (!cartItemStats || cartItemStats.count === 0) return null;
                                        return (
                                          <div className="mt-1.5 flex items-center gap-1.5">
                                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-[#388E3C] text-white text-[10px] font-bold leading-none tabular-nums">
                                              {cartItemStats.avg.toFixed(1)}
                                              <i className="fa-solid fa-star text-[8px]"></i>
                                            </span>
                                            <span className="text-[11px] text-slate-400 tabular-nums">
                                              ({cartItemStats.count.toLocaleString('en-IN')})
                                            </span>
                                          </div>
                                        );
                                      })()}

                                      <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                        {entryDiscount > 0 && (
                                          <span className="text-xs font-extrabold text-[#2E7D32] tabular-nums">
                                            ↓ {entryDiscount}%
                                          </span>
                                        )}
                                        <span className="text-xs text-slate-400 line-through font-mono tabular-nums">
                                          {formatINR(entryMrp * entry.quantity)}
                                        </span>
                                        <span className="text-sm sm:text-base font-extrabold text-slate-900 font-mono tabular-nums">
                                          {formatINR(entry.product.price * entry.quantity)}
                                        </span>
                                        {entry.quantity > 1 && (
                                          <span className="text-[11px] font-medium text-slate-500 font-mono tabular-nums">
                                            ({formatINR(entry.product.price)} × {entry.quantity})
                                          </span>
                                        )}
                                      </div>
                                      {entry.product.stock <= 0 ? (
                                        <span className="mt-1.5 inline-block px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-extrabold uppercase">
                                          {lang === 'hi'
                                            ? 'स्टॉक समाप्त — चेकआउट के लिए हटाएं'
                                            : 'Out of Stock — Remove to Checkout'}
                                        </span>
                                      ) : entry.quantity > entry.product.stock ? (
                                        <span className="mt-1.5 inline-block px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-extrabold uppercase">
                                          Only {entry.product.stock} left in stock — reduce quantity
                                        </span>
                                      ) : entry.product.stock <= 5 ? (
                                        <span className="mt-1.5 inline-block text-[11px] font-extrabold text-rose-600">
                                          {lang === 'hi'
                                            ? `केवल ${entry.product.stock} स्टॉक में शेष!`
                                            : `Only ${entry.product.stock} left in stock!`}
                                        </span>
                                      ) : null}
                                    </div>
                                  </div>

                                  <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                                    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
                                      <button
                                        type="button"
                                        aria-label="Decrease quantity"
                                        onClick={() =>
                                          updateCartQty(
                                            entry.product.id,
                                            entry.quantity - 1,
                                            entry.selectedVariant
                                          )
                                        }
                                        className="w-9 h-8 flex items-center justify-center text-slate-700 hover:bg-slate-200/70 rounded-l-lg transition"
                                      >
                                        <i className="fa-solid fa-minus text-[10px]"></i>
                                      </button>
                                      <span className="w-9 text-center text-xs font-extrabold text-slate-900 tabular-nums">
                                        {entry.quantity}
                                      </span>
                                      <button
                                        type="button"
                                        aria-label="Increase quantity"
                                        disabled={
                                          entry.product.stock <= 0 ||
                                          entry.quantity >= entry.product.stock
                                        }
                                        onClick={() =>
                                          updateCartQty(
                                            entry.product.id,
                                            entry.quantity + 1,
                                            entry.selectedVariant
                                          )
                                        }
                                        className="w-9 h-8 flex items-center justify-center text-slate-700 hover:bg-slate-200/70 disabled:text-slate-300 disabled:cursor-not-allowed rounded-r-lg transition"
                                      >
                                        <i className="fa-solid fa-plus text-[10px]"></i>
                                      </button>
                                    </div>

                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => handleSaveForLater(entry)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:text-[#2874F0] hover:border-blue-200 hover:bg-blue-50 transition"
                                      >
                                        <i className="fa-regular fa-bookmark text-[11px]"></i>
                                        <span>{t(lang, 'saveForLater')}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          showModal({
                                            title: lang === 'hi' ? 'आइटम हटाएं' : 'Remove Item',
                                            message:
                                              lang === 'hi'
                                                ? `क्या आप ${entry.product.name} को कार्ट से हटाना चाहते हैं?`
                                                : `Remove ${entry.product.name} from cart?`,
                                            confirmText: t(lang, 'remove'),
                                            onConfirm: () =>
                                              updateCartQty(
                                                entry.product.id,
                                                0,
                                                entry.selectedVariant
                                              ),
                                          })
                                        }
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition"
                                      >
                                        <i className="fa-solid fa-trash-can text-[11px]"></i>
                                        <span>{t(lang, 'remove')}</span>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Detailed "Price Details" Rounded White Card */}
                    <section className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
                      <div className="p-4 sm:p-5 space-y-3">
                        <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                          {t(lang, 'priceDetails')} ({displayedCartCount} {lang === 'hi' ? 'आइटम' : displayedCartCount === 1 ? 'item' : 'items'})
                        </h2>

                        <div className="flex items-center justify-between text-xs sm:text-sm text-slate-700">
                          <span>
                            {(storeSettings.gstin || '').trim()
                              ? t(lang, 'sellingPriceInclTax')
                              : t(lang, 'sellingPrice')}
                          </span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatINR(displayedCartMrpTotal)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between text-xs sm:text-sm text-slate-700">
                          <span>
                            {t(lang, 'deliveryCharge')}
                            {cartSellerGroups.length > 1 && checkoutAdminSettings.perSellerDeliveryEnabled
                              ? ` (${cartSellerGroups.length} sellers)`
                              : ''}
                          </span>
                          {cartDeliveryFee === 0 ? (
                            <span className="font-bold text-[#2E7D32] flex items-center gap-1.5">
                              {baseDeliveryCharge > 0 && (
                                <span className="text-slate-400 line-through font-mono font-normal text-xs">
                                  {formatINR(baseDeliveryCharge)}
                                </span>
                              )}
                              <span>{t(lang, 'free')}</span>
                            </span>
                          ) : (
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {formatINR(cartDeliveryFee)}
                            </span>
                          )}
                        </div>

                        {taxRatePercent > 0 && cartTaxAmount > 0 && (
                          <div className="flex items-center justify-between text-xs sm:text-sm text-slate-700">
                            <span>
                              Applicable Tax / GST ({taxRatePercent}%{taxInclusive ? ' · Included' : ''})
                            </span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {taxInclusive ? formatINR(cartTaxAmount) : `+${formatINR(cartTaxAmount)}`}
                            </span>
                          </div>
                        )}

                        <div className="flex items-center justify-between text-xs sm:text-sm text-slate-700">
                          <span>{t(lang, 'platformFee')}</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatINR(activePlatformFee)}
                          </span>
                        </div>

                        {/* Expandable Discounts Section */}
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => setDiscountsExpanded((v) => !v)}
                            className="w-full flex items-center justify-between text-xs sm:text-sm font-bold text-slate-800 py-1"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <span>{t(lang, 'discounts')}</span>
                              <i
                                className={`fa-solid fa-chevron-up text-[10px] text-slate-500 transition-transform duration-150 ${
                                  discountsExpanded ? '' : 'rotate-180'
                                }`}
                              ></i>
                            </span>
                            <span className="font-mono font-bold text-[#2E7D32] tabular-nums">
                              -{formatINR(totalCartSavings)}
                            </span>
                          </button>

                          {discountsExpanded && (
                            <div className="mt-1.5 pl-3 border-l border-slate-200 space-y-2 text-xs sm:text-[13px]">
                              <div className="flex items-center justify-between">
                                <span className="text-slate-600">{t(lang, 'discountOnSellingPrice')}</span>
                                <span className="font-mono font-semibold text-[#2E7D32] tabular-nums">
                                  -{formatINR(mrpDiscountAmount)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-slate-600">
                                  {t(lang, 'couponApplied')}{appliedCouponCode && couponDiscountAmount > 0 ? ` (${appliedCouponCode})` : ''}
                                </span>
                                <span className="font-mono font-semibold text-[#2E7D32] tabular-nums">
                                  -{formatINR(couponDiscountAmount)}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="pt-3 border-t border-dashed border-slate-200 flex items-center justify-between">
                          <span className="text-sm sm:text-base font-extrabold text-slate-900">{t(lang, 'totalAmount')}</span>
                          <span className="text-base sm:text-lg font-extrabold text-slate-900 font-mono tabular-nums">
                            {formatINR(finalCartPayable)}
                          </span>
                        </div>
                      </div>

                      {/* Full-width Soft Green Savings Banner */}
                      <div className="bg-emerald-50 border-t border-emerald-100 px-4 py-2.5 flex items-center justify-center gap-2 text-xs sm:text-sm font-extrabold text-[#1B5E20]">
                        <span className="w-5 h-5 rounded-full bg-[#2E7D32] text-white text-[10px] flex items-center justify-center shrink-0">
                          %
                        </span>
                        <span className="tabular-nums">
                          {lang === 'hi'
                            ? `इस ऑर्डर पर आपकी ${formatINR(totalCartSavings)} की बचत होगी`
                            : `You'll Save ${formatINR(totalCartSavings)} on this order`}
                        </span>
                      </div>
                    </section>

                    {/* Trust Badge */}
                    <div className="px-2 py-2 flex items-center justify-center gap-2.5 text-slate-500">
                      <i className="fa-solid fa-shield-halved text-lg text-slate-400 shrink-0"></i>
                      <p className="text-[11px] sm:text-xs font-medium leading-snug">
                        {t(lang, 'cartTrustBadge')}
                      </p>
                    </div>
                  </>
                )}

                {/* Dedicated Flipkart-Style "Saved for Later" Section */}
                {normalizedSavedForLater.length > 0 && (
                  <section className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden mt-3">
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                      <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                        <i className="fa-solid fa-bookmark text-[#2874F0] text-xs"></i>
                        <span>{t(lang, 'savedForLater')} ({normalizedSavedForLater.length})</span>
                      </h2>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {normalizedSavedForLater.map((savedEntry) => {
                        const sp = savedEntry.product;
                        const isOos = sp.stock <= 0;
                        const savedKey = getCartEntryKey(sp.id, savedEntry.selectedVariant);
                        return (
                          <div key={savedKey} className="p-3.5 flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => openProductDetail(sp)}
                              className="w-16 h-16 rounded-lg bg-slate-50 border border-slate-200 overflow-hidden shrink-0"
                            >
                              <img
                                src={sp.image}
                                alt={sp.name}
                                referrerPolicy="no-referrer"
                                className={`w-full h-full object-cover ${isOos ? 'opacity-50' : ''}`}
                              />
                            </button>
                            <div className="flex-1 min-w-0">
                              <button
                                type="button"
                                onClick={() => openProductDetail(sp)}
                                className="text-left text-xs sm:text-sm font-bold text-slate-900 line-clamp-1 hover:text-[#2874F0]"
                              >
                                {sp.name}
                              </button>
                              {savedEntry.selectedVariant && (
                                <p className="text-[11px] font-semibold text-[#2874F0] truncate">
                                  {savedEntry.selectedVariant}
                                </p>
                              )}
                              <div className="mt-0.5 flex items-center gap-2">
                                <span className="text-sm font-extrabold font-mono text-slate-900">
                                  {formatINR(sp.price)}
                                </span>
                                {savedEntry.quantity > 1 && (
                                  <span className="text-[11px] text-slate-500">
                                    {lang === 'hi' ? 'मात्रा:' : 'Qty:'} {savedEntry.quantity}
                                  </span>
                                )}
                                {isOos && (
                                  <span className="text-[10px] font-extrabold text-rose-600 uppercase">
                                    {t(lang, 'outOfStock')}
                                  </span>
                                )}
                              </div>
                              <div className="mt-2 flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isOos}
                                  onClick={() => handleMoveSavedToCart(savedEntry)}
                                  className="px-3 py-1 rounded-md bg-[#2874F0] hover:bg-[#1e60d5] text-white text-[11px] font-bold disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition"
                                >
                                  {t(lang, 'moveToCart')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSavedForLater(savedEntry)}
                                  className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-600 hover:text-rose-600 hover:border-rose-200 text-[11px] font-bold transition"
                                >
                                  {t(lang, 'remove')}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Wishlist Section in Cart */}
                {wishlistProducts.length > 0 && (
                  <section className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden mt-3">
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                      <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                        <i className="fa-solid fa-heart text-[#E53935] text-xs"></i>
                        <span>{t(lang, 'fromYourWishlist')} ({wishlistProducts.length})</span>
                      </h2>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {wishlistProducts.map((wp) => {
                        const isOos = wp.stock <= 0;
                        return (
                          <div key={wp.id} className="p-3.5 flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => openProductDetail(wp)}
                              className="w-16 h-16 rounded-lg bg-slate-50 border border-slate-200 overflow-hidden shrink-0"
                            >
                              <img
                                src={wp.image}
                                alt={wp.name}
                                className={`w-full h-full object-cover ${isOos ? 'opacity-50' : ''}`}
                              />
                            </button>
                            <div className="flex-1 min-w-0">
                              <button
                                type="button"
                                onClick={() => openProductDetail(wp)}
                                className="text-left text-xs sm:text-sm font-bold text-slate-900 line-clamp-1 hover:text-[#2874F0]"
                              >
                                {wp.name}
                              </button>
                              <div className="mt-0.5 flex items-center gap-2">
                                <span className="text-sm font-extrabold font-mono text-slate-900">
                                  {formatINR(wp.price)}
                                </span>
                                {isOos ? (
                                  <span className="text-[10px] font-extrabold text-rose-600 uppercase">
                                    {t(lang, 'outOfStock')}
                                  </span>
                                ) : wp.stock <= 5 ? (
                                  <span className="text-[10px] font-bold text-rose-600">
                                    {lang === 'hi' ? `केवल ${wp.stock} शेष!` : `Only ${wp.stock} left!`}
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-2 flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isOos}
                                  onClick={() => handleMoveWishlistToCart(wp)}
                                  className="px-3 py-1 rounded-md bg-[#2874F0] hover:bg-[#1e60d5] text-white text-[11px] font-bold disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition"
                                >
                                  {t(lang, 'moveToCart')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleWishlist(wp.id)}
                                  className="px-2.5 py-1 rounded-md border border-slate-200 text-[11px] font-bold text-slate-600 hover:text-rose-600 hover:bg-rose-50"
                                >
                                  {t(lang, 'remove')}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
              </main>

              {/* Floating White Rounded Sticky Checkout Bar above Bottom Nav */}
              {displayedCartEntries.length > 0 && (
                <div className="fixed bottom-[calc(64px+var(--sb-safe-bottom))] md:bottom-4 left-2.5 right-2.5 z-30 pointer-events-none">
                  <div className="max-w-4xl mx-auto bg-white rounded-2xl shadow-xl border border-slate-200/90 overflow-hidden pointer-events-auto">
                    <div className="bg-emerald-50 px-4 py-1.5 text-center text-[11px] sm:text-xs font-bold text-[#1B5E20] border-b border-emerald-100 tabular-nums">
                      {lang === 'hi'
                        ? `इस ऑर्डर पर आपकी ${formatINR(totalCartSavings)} की बचत होगी`
                        : `You'll save ${formatINR(totalCartSavings)} on this order`}
                    </div>
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0 leading-tight">
                        <span className="block text-[11px] text-slate-400 line-through font-mono tabular-nums">
                          {formatINR(displayedCartMrpTotal)}
                        </span>
                        <span className="block text-base sm:text-lg font-extrabold text-slate-900 font-mono tabular-nums">
                          {formatINR(finalCartPayable)}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={cartStockIssues.length > 0 || checkoutExceedsMaxItems || checkoutBelowMinOrder}
                        onClick={() => {
                          const oos = normalizedCart.find(
                            (c) => c.product.stock <= 0 || c.quantity > c.product.stock
                          );
                          if (oos) {
                            showModal({
                              title: lang === 'hi' ? 'स्टॉक उपलब्ध नहीं' : 'Stock Unavailable',
                              message:
                                oos.product.stock <= 0
                                  ? lang === 'hi'
                                    ? `${oos.product.name} स्टॉक से बाहर है। कृपया पहले इसे कार्ट से हटाएं।`
                                    : `${oos.product.name} is Out of Stock. Please remove it from your cart first.`
                                  : lang === 'hi'
                                  ? `${oos.product.name} के केवल ${oos.product.stock} यूनिट उपलब्ध हैं।`
                                  : `Only ${oos.product.stock} unit(s) available for ${oos.product.name}.`,
                              type: 'error',
                            });
                            return;
                          }
                          if (!currentUser) {
                            setPage('login');
                          } else {
                            setPage('checkout');
                          }
                        }}
                        className="px-6 sm:px-8 h-11 rounded-full bg-[#FFC200] hover:bg-[#f2b800] active:scale-95 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-slate-950 text-xs sm:text-sm font-extrabold shadow-xs transition whitespace-nowrap"
                      >
                        {cartStockIssues.length > 0
                          ? 'Resolve Stock Issues'
                          : t(lang, 'proceedToBuy')}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* DEDICATED MY WISHLIST PAGE (Real-Time Synced to Firestore users/{uid}/wishlist) */}
          {page === 'wishlist' && (
            <main className="max-w-5xl mx-auto px-3 sm:px-4 py-4 sm:py-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setPage('home')}
                    aria-label="Back to home"
                    className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 shrink-0"
                  >
                    <i className="fa-solid fa-arrow-left text-xs"></i>
                  </button>
                  <div className="min-w-0">
                    <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 flex items-center gap-2">
                      <i className="fa-solid fa-heart text-[#E53935] text-base"></i>
                      <span className="truncate">{t(lang, 'myWishlist')}</span>
                    </h1>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {lang === 'hi'
                        ? `${wishlistProducts.length} सेव किए गए आइटम`
                        : `${wishlistProducts.length} saved ${wishlistProducts.length === 1 ? 'item' : 'items'}`}
                    </p>
                  </div>
                </div>
                {cartCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setPage('cart')}
                    className="px-3.5 h-9 rounded-lg bg-white border border-slate-200 text-xs font-bold text-[#2874F0] hover:bg-blue-50 transition whitespace-nowrap"
                  >
                    {t(lang, 'goToCart')} ({cartCount})
                  </button>
                )}
              </div>

              {wishlistProducts.length === 0 ? (
                <div className="bg-white rounded-xl border border-slate-200/80 px-5 py-12 text-center space-y-3">
                  <div className="w-14 h-14 rounded-full bg-rose-50 text-[#E53935] flex items-center justify-center mx-auto">
                    <i className="fa-regular fa-heart text-2xl"></i>
                  </div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    {lang === 'hi' ? 'आपकी विशलिस्ट खाली है' : 'Your Wishlist is empty'}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 max-w-sm mx-auto">
                    {lang === 'hi'
                      ? 'अपने पसंदीदा प्रोडक्ट्स को सेव करने के लिए किसी भी प्रोडक्ट पर हार्ट आइकन पर टैप करें।'
                      : 'Tap the heart icon on any product to save items here for quick checkout later.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setPage('home')}
                    className="px-5 h-10 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs sm:text-sm font-bold transition"
                  >
                    {t(lang, 'continueShopping')}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {wishlistProducts.map((wp) => {
                    const isOos = wp.stock <= 0;
                    const mrp = getEffectiveMrp(wp.price, wp.mrp);
                    const discount = getDiscountPercent(wp.price, mrp);
                    const stats = productReviewStats.get(wp.id);
                    return (
                      <div
                        key={`wish-page-${wp.id}`}
                        className="bg-white rounded-xl border border-slate-200/80 overflow-hidden flex flex-col"
                      >
                        <div className="p-3.5 flex items-start gap-3 flex-1">
                          <button
                            type="button"
                            onClick={() => openProductDetail(wp)}
                            className="w-20 h-20 rounded-lg bg-slate-50 border border-slate-200 overflow-hidden shrink-0"
                          >
                            <img
                              src={wp.image}
                              alt={wp.name}
                              referrerPolicy="no-referrer"
                              className={`w-full h-full object-cover ${isOos ? 'opacity-50 grayscale' : ''}`}
                            />
                          </button>
                          <div className="flex-1 min-w-0 space-y-1">
                            <button
                              type="button"
                              onClick={() => openProductDetail(wp)}
                              className="text-left text-sm font-bold text-slate-900 line-clamp-2 leading-snug hover:text-[#2874F0]"
                            >
                              {wp.name}
                            </button>
                            {stats && stats.count > 0 && (
                              <div className="flex items-center gap-1.5">
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-[#388E3C] text-white text-[10px] font-bold tabular-nums">
                                  {stats.avg.toFixed(1)}
                                  <i className="fa-solid fa-star text-[8px]"></i>
                                </span>
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                  ({stats.count})
                                </span>
                              </div>
                            )}
                            <div className="flex flex-wrap items-baseline gap-1.5 pt-0.5">
                              <span className="text-sm font-extrabold font-mono text-slate-900 tabular-nums">
                                {formatINR(wp.price)}
                              </span>
                              {mrp > wp.price && (
                                <span className="text-xs text-slate-400 line-through font-mono tabular-nums">
                                  {formatINR(mrp)}
                                </span>
                              )}
                              {discount > 0 && (
                                <span className="text-xs font-bold text-[#2E7D32] tabular-nums">
                                  {discount}% {t(lang, 'offLabel')}
                                </span>
                              )}
                            </div>
                            {isOos && (
                              <span className="inline-block text-[10px] font-extrabold text-rose-600 uppercase">
                                {t(lang, 'outOfStock')}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="px-3.5 py-2.5 bg-slate-50/70 border-t border-slate-100 flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isOos}
                            onClick={() => handleMoveWishlistToCart(wp)}
                            className="flex-1 h-9 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition"
                          >
                            {t(lang, 'moveToCart')}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleWishlist(wp.id)}
                            aria-label="Remove from wishlist"
                            className="px-3 h-9 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-rose-600 hover:border-rose-200 text-xs font-bold transition"
                          >
                            {t(lang, 'remove')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </main>
          )}

          {/* CHECKOUT PAGE */}
          {page === 'checkout' && normalizedCart.length === 0 && !pendingRetryOrder && (
            <main className="max-w-xl mx-auto px-4 pt-[calc(1.5rem+var(--sb-safe-top)/4)] pb-12">
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3 shadow-xs">
                <div className="w-12 h-12 rounded-full bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto">
                  <i className="fa-solid fa-cart-shopping text-lg"></i>
                </div>
                <h1 className="text-base font-extrabold text-slate-900">
                  {lang === 'hi' ? 'आपका कार्ट खाली है' : 'Your Cart is Empty'}
                </h1>
                <p className="text-xs text-slate-500">
                  {lang === 'hi'
                    ? 'चेकआउट आगे बढ़ाने से पहले कार्ट में आइटम जोड़ें।'
                    : 'Add items to your basket before proceeding to checkout.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPage('shop')}
                    className="px-5 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
                  >
                    {lang === 'hi' ? 'शॉपिंग करें' : 'Browse Products'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage('orders')}
                    className="px-4 py-2.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition"
                  >
                    {t(lang, 'myOrders')}
                  </button>
                </div>
              </div>
            </main>
          )}
          {page === 'checkout' && (normalizedCart.length > 0 || Boolean(pendingRetryOrder)) && (
            <main className="max-w-2xl mx-auto px-3 sm:px-4 pt-[calc(1rem+var(--sb-safe-top)/4)] pb-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setPage('cart')}
                    className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700"
                  >
                    <i className="fa-solid fa-arrow-left text-xs"></i>
                  </button>
                  <div>
                    <h1 className="text-xl font-extrabold text-slate-900">{t(lang, 'checkout')}</h1>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {cartCount} {lang === 'hi' ? 'आइटम' : cartCount === 1 ? 'item' : 'items'} ·{' '}
                      {lang === 'hi' ? 'देय राशि' : 'Payable'} {formatINR(checkoutPayableTotal)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openAddressBook('select')}
                  className="px-3 py-1.5 rounded-lg bg-blue-50 text-[#2874F0] text-xs font-bold hover:bg-blue-100 whitespace-nowrap"
                >
                  {t(lang, 'savedAddressesShort')} ({savedAddresses.length})
                </button>
              </div>

              {/* Multiple Saved Delivery Addresses Quick Selector */}
              {savedAddresses.length > 0 && (
                <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                      {t(lang, 'selectSavedAddress')}
                    </h2>
                    <button
                      type="button"
                      onClick={() => openAddressBook('select')}
                      className="text-xs font-bold text-[#2874F0] hover:underline"
                    >
                      {t(lang, 'addEditAddress')}
                    </button>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {savedAddresses.map((addr) => {
                      const active = selectedAddressId === addr.id;
                      const pinStatus = checkPincodeServiceability(addr.pincode, {
                        extraServiceablePincodes,
                        blockedPincodes: securitySettings.blockedPincodes,
                      });
                      return (
                        <button
                          key={addr.id}
                          type="button"
                          onClick={() => applySelectedSavedAddress(addr)}
                          className={`text-left p-3 rounded-lg border transition ${
                            active
                              ? 'border-[#2874F0] bg-blue-50/50 ring-1 ring-[#2874F0]/25'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#2874F0]">
                              {getLocalizedAddressLabel(addr.label, lang)}
                              {addr.isDefault ? ' · Default' : ''}
                            </span>
                            {active && (
                              <i className="fa-solid fa-circle-check text-[#2874F0] text-xs"></i>
                            )}
                          </div>
                          <p className="mt-1 text-xs font-bold text-slate-900 truncate">
                            {addr.name} · <span className="tabular-nums">{addr.phone}</span>
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-600 line-clamp-2">
                            {formatSavedAddressLine(addr)}
                          </p>
                          <p
                            className={`mt-1 text-[10px] font-semibold flex items-center gap-1 ${
                              pinStatus.serviceable
                                ? 'text-emerald-700'
                                : pinStatus.blocked
                                  ? 'text-rose-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            <i
                              className={`fa-solid ${
                                pinStatus.serviceable
                                  ? 'fa-circle-check'
                                  : pinStatus.blocked
                                    ? 'fa-ban'
                                    : 'fa-triangle-exclamation'
                              }`}
                            ></i>
                            <span className="truncate">
                              {pinStatus.serviceable
                                ? `Serviceable (${addr.pincode})`
                                : `Unserviceable PIN (${addr.pincode})`}
                            </span>
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {checkoutPincodeServiceability.validFormat && !checkoutPincodeServiceability.serviceable && (
                    <div
                      className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                        checkoutPincodeServiceability.blocked
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      <i className="fa-solid fa-triangle-exclamation mt-0.5 shrink-0"></i>
                      <span>{checkoutPincodeServiceability.warning}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Delivery Method Selector (Firestore adminSettings/checkout) */}
              {activeDeliveryMethods.length > 0 && (
                <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <i className="fa-solid fa-truck-fast text-[#2874F0]"></i>
                      <span>Delivery Method</span>
                    </h2>
                    {activeDeliveryMethod?.estimatedWindow && (
                      <span className="text-[11px] font-bold text-[#2E7D32]">
                        {activeDeliveryMethod.estimatedWindow}
                      </span>
                    )}
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {activeDeliveryMethods.map((method) => {
                      const selected = activeDeliveryMethod?.id === method.id;
                      const isFreeForCart =
                        method.charge === 0 ||
                        (method.freeAbove !== undefined &&
                          method.freeAbove > 0 &&
                          cartTotal >= method.freeAbove);
                      return (
                        <button
                          key={method.id}
                          type="button"
                          onClick={() => setSelectedDeliveryMethodId(method.id)}
                          className={`text-left p-3 rounded-lg border transition flex items-start justify-between gap-2 ${
                            selected
                              ? 'border-[#2874F0] bg-blue-50/50 ring-1 ring-[#2874F0]/25'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                              <span>{method.label}</span>
                              {selected && (
                                <i className="fa-solid fa-circle-check text-[#2874F0] text-[11px]"></i>
                              )}
                            </p>
                            {method.description && (
                              <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                                {method.description}
                              </p>
                            )}
                            <p className="text-[10px] font-semibold text-slate-600 mt-1">
                              Est. window: {method.estimatedWindow}
                            </p>
                          </div>
                          <span
                            className={`text-xs font-extrabold font-mono shrink-0 ${
                              isFreeForCart ? 'text-[#2E7D32]' : 'text-slate-900'
                            }`}
                          >
                            {isFreeForCart ? 'FREE' : formatINR(method.charge)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Multi-Seller Fulfillment Summary when cart spans > 1 seller */}
              {checkoutSellerGroups.length > 1 && (
                <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <i className="fa-solid fa-boxes-packing text-[#2874F0]"></i>
                      <span>Fulfilled by {checkoutSellerGroups.length} Sellers</span>
                    </h2>
                    <span className="text-[10px] font-bold text-slate-500">
                      Separate suborders created atomically
                    </span>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {checkoutSellerGroups.map((g) => (
                      <div
                        key={g.sellerId}
                        className="rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 truncate">{g.sellerName}</p>
                          <p className="text-[11px] text-slate-500">
                            {g.itemCount} {g.itemCount === 1 ? 'item' : 'items'} · {formatINR(g.subtotal)}
                          </p>
                        </div>
                        <span
                          className={`text-[11px] font-extrabold font-mono shrink-0 ${
                            g.deliveryCharge === 0 ? 'text-[#2E7D32]' : 'text-slate-700'
                          }`}
                        >
                          {g.deliveryCharge === 0 ? 'FREE' : `+${formatINR(g.deliveryCharge)}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Inline Customer Coupons & Offers Card at Checkout */}
              <CouponsOffersCard
                activeCoupons={activePromoCodes}
                appliedCouponCode={appliedCouponCode}
                appliedDiscountAmount={checkoutCouponDiscount}
                cartEntries={normalizedCart}
                subtotal={cartTotal}
                categories={categories}
                userId={activeCustomerUid || auth.currentUser?.uid || currentUser?.uid}
                userOrders={orders}
                lang={lang}
                couponError={couponError}
                onClearCouponError={() => setCouponError('')}
                onApplyCoupon={handleApplyCouponCode}
                onRemoveCoupon={() => {
                  setAppliedCouponCode('');
                  setCouponError('');
                }}
                onOpenAllModal={() => {
                  setCouponError('');
                  setCouponDraft('');
                  setCouponModalOpen(true);
                }}
                context="checkout"
              />

              {/* Authentic Flipkart "Price Details" Card */}
              {(() => {
                const checkoutMrpTotal = normalizedCart.reduce(
                  (sum, c) => sum + getEffectiveMrp(c.product.price, c.product.mrp) * c.quantity,
                  0
                );
                const checkoutMrpDiscount = Math.max(0, checkoutMrpTotal - cartTotal);
                const totalCheckoutDiscount =
                  checkoutMrpDiscount + checkoutCouponDiscount + checkoutSmartCoinsDiscount;
                const deliverySaved =
                  checkoutDeliveryFee === 0 && normalizedCart.length > 0 ? baseDeliveryCharge : 0;
                const totalCheckoutSavings = totalCheckoutDiscount + deliverySaved;

                return (
                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
                      <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                        {t(lang, 'priceDetails')}
                      </h2>
                      <div className="flex items-center gap-2">
                        {appliedCouponCode && checkoutCouponDiscount > 0 ? (
                          <button
                            type="button"
                            onClick={() => setAppliedCouponCode('')}
                            className="text-xs font-bold text-rose-600 hover:underline"
                          >
                            {t(lang, 'remove')} {appliedCouponCode}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setCouponError('');
                              setCouponDraft('');
                              setCouponModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#2874F0] hover:underline"
                          >
                            <i className="fa-solid fa-ticket text-[11px]"></i>
                            <span>{t(lang, 'applyPromoCode')}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Smart Coins Wallet Partial Redemption Block at Checkout */}
                    {availableSmartCoins > 0 && maxRedeemableSmartCoins > 0 ? (
                      <label className="px-4 py-3 bg-amber-50/70 border-b border-amber-200/70 flex items-center justify-between gap-3 cursor-pointer">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={useSmartCoins}
                            onChange={(e) => setUseSmartCoins(e.target.checked)}
                            className="w-4 h-4 accent-[#2874F0] shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                              <i className="fa-solid fa-coins text-amber-500"></i>
                              <span>
                                {lang === 'hi'
                                  ? `${t(lang, 'smartCoinsWallet')} — ${maxRedeemableSmartCoins} कॉइन्स रिडीम करें`
                                  : `${t(lang, 'smartCoinsWallet')} — Redeem ${maxRedeemableSmartCoins} Coins`}
                              </span>
                            </p>
                            <p className="text-[11px] text-slate-600">
                              {lang === 'hi' ? (
                                <>
                                  उपलब्ध: {availableSmartCoins} कॉइन्स · अतिरिक्त{' '}
                                  <strong className="text-[#2E7D32]">
                                    {formatINR(maxRedeemableSmartCoins)} छूट
                                  </strong>{' '}
                                  (ऑर्डर का अधिकतम 20%)
                                </>
                              ) : (
                                <>
                                  Available: {availableSmartCoins} Coins · Extra{' '}
                                  <strong className="text-[#2E7D32]">
                                    {formatINR(maxRedeemableSmartCoins)} off
                                  </strong>{' '}
                                  (up to 20% partial redemption)
                                </>
                              )}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-extrabold font-mono text-[#2E7D32] tabular-nums shrink-0">
                          −{formatINR(maxRedeemableSmartCoins)}
                        </span>
                      </label>
                    ) : (
                      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2 min-w-0 text-slate-600">
                          <i className="fa-solid fa-coins text-amber-500 shrink-0"></i>
                          <span className="truncate">
                            <strong className="text-slate-800">{t(lang, 'smartCoinsWallet')}:</strong>{' '}
                            {lang === 'hi'
                              ? `${availableSmartCoins} कॉइन्स उपलब्ध (डिलीवर ऑर्डर पर कॉइन्स कमाएं)`
                              : `${availableSmartCoins} Coins available (earn coins on delivered orders)`}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="p-4 space-y-2.5 text-xs sm:text-sm">
                      <div className="flex items-center justify-between text-slate-700">
                        <span>
                          {t(lang, 'itemPrice')} ({cartCount} {lang === 'hi' ? 'आइटम' : cartCount === 1 ? 'item' : 'items'})
                        </span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatINR(checkoutMrpTotal)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-slate-700">
                        <span>{t(lang, 'discount')}</span>
                        <span className="font-mono font-bold text-[#2E7D32] tabular-nums">
                          {checkoutMrpDiscount > 0 ? `−${formatINR(checkoutMrpDiscount)}` : formatINR(0)}
                        </span>
                      </div>

                      {appliedCouponCode && checkoutCouponDiscount > 0 && (
                        <div className="flex items-center justify-between text-slate-700">
                          <span className="flex items-center gap-1.5 flex-wrap">
                            <i className="fa-solid fa-ticket text-[#2874F0] text-xs"></i>
                            <span>{t(lang, 'couponApplied')}</span>
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[#2E7D32] font-mono text-[10px] font-extrabold">
                              {appliedCouponCode}
                            </span>
                          </span>
                          <span className="font-mono font-extrabold text-[#2E7D32] tabular-nums">
                            −{formatINR(checkoutCouponDiscount)}
                          </span>
                        </div>
                      )}

                      {checkoutSmartCoinsDiscount > 0 && (
                        <div className="flex items-center justify-between text-slate-700">
                          <span className="flex items-center gap-1.5">
                            <i className="fa-solid fa-coins text-amber-500 text-xs"></i>
                            <span>
                              {lang === 'hi'
                                ? `रिडीम किए गए स्मार्ट कॉइन्स (${checkoutSmartCoinsDiscount})`
                                : `Smart Coins Redeemed (${checkoutSmartCoinsDiscount})`}
                            </span>
                          </span>
                          <span className="font-mono font-bold text-[#2E7D32] tabular-nums">
                            −{formatINR(checkoutSmartCoinsDiscount)}
                          </span>
                        </div>
                      )}

                      <div className="flex items-center justify-between text-slate-700">
                        <span>{t(lang, 'deliveryCharges')}</span>
                        <span className="font-mono font-semibold tabular-nums flex items-center gap-1.5">
                          {checkoutDeliveryFee === 0 ? (
                            <>
                              {baseDeliveryCharge > 0 && (
                                <span className="text-slate-400 line-through text-xs">
                                  {formatINR(baseDeliveryCharge)}
                                </span>
                              )}
                              <span className="text-[#2E7D32] font-extrabold">{t(lang, 'free')}</span>
                            </>
                          ) : (
                            <span className="text-slate-900">{formatINR(checkoutDeliveryFee)}</span>
                          )}
                        </span>
                      </div>

                      {checkoutPlatformFee > 0 && (
                        <div className="flex items-center justify-between text-slate-700">
                          <span>{t(lang, 'platformFee')}</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatINR(checkoutPlatformFee)}
                          </span>
                        </div>
                      )}

                      {taxRatePercent > 0 && checkoutTaxAmount > 0 ? (
                        <div className="flex items-center justify-between text-slate-700">
                          <span>
                            Applicable Tax / GST ({taxRatePercent}%{taxInclusive ? ' · Included' : ''})
                          </span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {taxInclusive ? formatINR(checkoutTaxAmount) : `+${formatINR(checkoutTaxAmount)}`}
                          </span>
                        </div>
                      ) : !(storeSettings.gstin || '').trim() ? (
                        <div className="flex items-center justify-between text-slate-700">
                          <span>{t(lang, 'gstUnregisteredLabel')}</span>
                          <span className="font-mono font-semibold text-[#2E7D32] tabular-nums">
                            ₹0
                          </span>
                        </div>
                      ) : null}

                      <div className="pt-3 border-t border-dashed border-slate-200 flex items-center justify-between font-extrabold text-slate-900 text-sm sm:text-base">
                        <span>{t(lang, 'totalPayableAmount')}</span>
                        <span className="font-mono tabular-nums">{formatINR(checkoutPayableTotal)}</span>
                      </div>
                    </div>

                    {totalCheckoutSavings > 0 && (
                      <div className="px-4 py-2.5 bg-emerald-50 border-t border-emerald-100 text-xs font-bold text-[#2E7D32] flex items-center gap-1.5">
                        <i className="fa-solid fa-circle-check text-xs"></i>
                        <span>
                          {lang === 'hi'
                            ? `इस ऑर्डर पर आपकी ${formatINR(totalCheckoutSavings)} की बचत होगी`
                            : `You will save ${formatINR(totalCheckoutSavings)} on this order`}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {checkoutPaymentBanner && (
                <div
                  className={`rounded-xl border p-4 space-y-2.5 ${
                    checkoutPaymentBanner.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : checkoutPaymentBanner.type === 'cancelled'
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : 'bg-rose-50 border-rose-200 text-rose-950'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <i
                        className={`fa-solid mt-0.5 text-base shrink-0 ${
                          checkoutPaymentBanner.type === 'success'
                            ? 'fa-circle-check text-[#2E7D32]'
                            : checkoutPaymentBanner.type === 'cancelled'
                            ? 'fa-clock text-amber-600'
                            : 'fa-triangle-exclamation text-rose-600'
                        }`}
                      ></i>
                      <div className="space-y-0.5">
                        <p className="text-sm font-extrabold">{checkoutPaymentBanner.title}</p>
                        <p className="text-xs leading-relaxed opacity-90">
                          {checkoutPaymentBanner.message}
                        </p>
                        {(checkoutPaymentBanner.orderNumber || checkoutPaymentBanner.orderNumericId) && (
                          <p className="text-[11px] font-mono font-bold opacity-85 pt-0.5">
                            Order:{' '}
                            {checkoutPaymentBanner.orderNumber ||
                              `#${checkoutPaymentBanner.orderNumericId}`}
                          </p>
                        )}
                        {checkoutPaymentBanner.paymentId && (
                          <p className="text-[11px] font-mono font-semibold opacity-80 pt-0.5">
                            Payment ID: {checkoutPaymentBanner.paymentId}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCheckoutPaymentBanner(null)}
                      className="text-xs opacity-60 hover:opacity-100 p-1"
                      aria-label="Dismiss payment status"
                    >
                      <i className="fa-solid fa-xmark"></i>
                    </button>
                  </div>
                  {(checkoutPaymentBanner.type === 'failed' ||
                    checkoutPaymentBanner.type === 'cancelled') && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 pl-6">
                      {checkoutPaymentBanner.canRetry !== false && isOnlineGatewayReady && (
                        <button
                          type="button"
                          disabled={isCheckoutProcessing}
                          onClick={() => void handlePlaceOrder()}
                          className="px-3.5 py-1.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition shadow-xs"
                        >
                          <i className="fa-solid fa-rotate-right text-[10px] text-[#FFE500]"></i>
                          <span>
                            {checkoutPaymentBanner.type === 'cancelled'
                              ? lang === 'hi'
                                ? 'पेमेंट जारी रखें'
                                : 'Resume Payment'
                              : lang === 'hi'
                              ? 'पेमेंट फिर से प्रयास करें'
                              : 'Retry Payment'}
                          </span>
                        </button>
                      )}
                      {checkoutPaymentBanner.orderDocId && (
                        <button
                          type="button"
                          onClick={() => {
                            const matched =
                              userOrders.find(
                                (o) =>
                                  o.docId === checkoutPaymentBanner.orderDocId ||
                                  (checkoutPaymentBanner.orderNumericId &&
                                    o.id === checkoutPaymentBanner.orderNumericId)
                              ) ||
                              orders.find(
                                (o) =>
                                  o.docId === checkoutPaymentBanner.orderDocId ||
                                  (checkoutPaymentBanner.orderNumericId &&
                                    o.id === checkoutPaymentBanner.orderNumericId)
                              );
                            if (matched) {
                              openOrderDetail(matched);
                            } else {
                              setOrderTab('active');
                              setPage('orders');
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#FFE500] hover:bg-[#f2d800] text-slate-950 text-xs font-extrabold transition"
                        >
                          View Order Status
                        </button>
                      )}
                      {isCodAvailableForOrder && (
                        <button
                          type="button"
                          disabled={isCheckoutProcessing}
                          onClick={() => {
                            setPaymentMethod('Cash on Delivery');
                            setPendingRetryOrder(null);
                            setCheckoutPaymentBanner(null);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold transition"
                        >
                          {lang === 'hi' ? 'कैश ऑन डिलीवरी चुनें' : 'Switch to Cash on Delivery'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              <form onSubmit={handlePlaceOrder} className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t(lang, 'fullName')}</label>
                  <input
                    type="text"
                    value={checkoutName}
                    onChange={(e) => setCheckoutName(e.target.value)}
                    required
                    className="w-full h-11 px-4 rounded-lg bg-slate-50 border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t(lang, 'phoneNumber')}</label>
                  <input
                    type="tel"
                    value={checkoutPhone}
                    onChange={(e) => setCheckoutPhone(e.target.value)}
                    required
                    className="w-full h-11 px-4 rounded-lg bg-slate-50 border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t(lang, 'deliveryAddress')}</label>
                  <textarea
                    rows={3}
                    value={checkoutAddress}
                    onChange={(e) => setCheckoutAddress(e.target.value)}
                    required
                    placeholder={t(lang, 'addressPlaceholder')}
                    className="w-full p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm"
                  />
                </div>

                {/* Clean Enterprise Payment Options (Admin & Backend Gateway-controlled: UPI, Cards & NetBanking via Razorpay, COD) */}
                <fieldset className="space-y-2.5 pt-1">
                  <legend className="text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-2">
                    {t(lang, 'paymentOptions')}
                  </legend>

                  {/* Option 1: UPI (GPay / PhonePe / Paytm via Razorpay — shown only when gateway credentials are configured & enabled) */}
                  {isUpiAvailableForOrder && (
                    <label
                      className={`p-4 rounded-xl border-2 flex items-center justify-between gap-3 transition ${
                        paymentMethod === 'UPI'
                          ? 'border-[#2874F0] bg-blue-50/50 cursor-pointer'
                          : 'border-slate-200 bg-white hover:border-slate-300 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="radio"
                          name="checkoutPaymentMethod"
                          value="UPI"
                          checked={paymentMethod === 'UPI'}
                          onChange={() => setPaymentMethod('UPI')}
                          className="w-4 h-4 accent-[#2874F0] shrink-0"
                        />
                        <span className="w-10 h-10 rounded-lg bg-[#2874F0] text-white flex items-center justify-center shrink-0">
                          <i className="fa-solid fa-mobile-screen-button"></i>
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900">
                            {t(lang, 'upiOptionTitle')}
                          </p>
                          <p className="text-xs text-slate-500">
                            {t(lang, 'upiOptionDesc')}
                          </p>
                        </div>
                      </div>
                      <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-[#2E7D32] text-[10px] font-extrabold shrink-0">
                        <i className="fa-solid fa-shield-halved text-[9px]"></i>
                        {razorpayGatewayStatus.mode === 'test' ? 'Razorpay Test' : 'Razorpay'}
                      </span>
                    </label>
                  )}

                  {/* Option 2: Credit / Debit Cards & NetBanking via Razorpay (shown only when gateway credentials are configured & enabled) */}
                  {isCardNetbankingAvailableForOrder && (
                    <label
                      className={`p-4 rounded-xl border-2 flex items-center justify-between gap-3 transition ${
                        paymentMethod === 'Card / NetBanking'
                          ? 'border-[#2874F0] bg-blue-50/50 cursor-pointer'
                          : 'border-slate-200 bg-white hover:border-slate-300 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="radio"
                          name="checkoutPaymentMethod"
                          value="Card / NetBanking"
                          checked={paymentMethod === 'Card / NetBanking'}
                          onChange={() => setPaymentMethod('Card / NetBanking')}
                          className="w-4 h-4 accent-[#2874F0] shrink-0"
                        />
                        <span className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                          <i className="fa-solid fa-credit-card"></i>
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900">
                            {t(lang, 'cardNetbankingTitle')}
                          </p>
                          <p className="text-xs text-slate-500">
                            {t(lang, 'cardNetbankingDesc')}
                          </p>
                        </div>
                      </div>
                      <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-[#2874F0] text-[10px] font-extrabold shrink-0">
                        <i className="fa-solid fa-lock text-[9px]"></i>
                        {t(lang, 'verified')}
                      </span>
                    </label>
                  )}

                  {/* Option 3: Cash on Delivery (COD) */}
                  <label
                    className={`p-4 rounded-xl border-2 flex items-center justify-between gap-3 transition ${
                      !isCodAvailableForOrder
                        ? 'border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed'
                        : paymentMethod === 'Cash on Delivery'
                        ? 'border-[#2874F0] bg-blue-50/50 cursor-pointer'
                        : 'border-slate-200 bg-white hover:border-slate-300 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="radio"
                        name="checkoutPaymentMethod"
                        value="Cash on Delivery"
                        disabled={!isCodAvailableForOrder}
                        checked={paymentMethod === 'Cash on Delivery'}
                        onChange={() => setPaymentMethod('Cash on Delivery')}
                        className="w-4 h-4 accent-[#2874F0] shrink-0"
                      />
                      <span className="w-10 h-10 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                        <i className="fa-solid fa-money-bill-wave"></i>
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900">{t(lang, 'cashOnDelivery')}</p>
                        <p className="text-xs text-slate-500">
                          {!checkoutAdminSettings.codEnabled
                            ? 'Cash on Delivery is currently disabled by store admin'
                            : checkoutExceedsCodLimit
                            ? `COD limit is ${formatINR(checkoutAdminSettings.maxCodOrderValue)} — please pay online via UPI or Card`
                            : lang === 'hi'
                            ? `डिलीवरी के समय नकद या UPI से ${formatINR(checkoutPayableTotal)} का भुगतान करें`
                            : `Pay ${formatINR(checkoutPayableTotal)} in cash or UPI upon doorstep delivery`}
                        </p>
                      </div>
                    </div>
                    {!isCodAvailableForOrder && (
                      <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-extrabold shrink-0">
                        Unavailable
                      </span>
                    )}
                  </label>
                </fieldset>

                {((checkoutPincodeServiceability.validFormat && !checkoutPincodeServiceability.serviceable) ||
                  cartStockIssues.length > 0 ||
                  checkoutExceedsMaxItems ||
                  checkoutBelowMinOrder ||
                  checkoutExceedsMaxOrder) && (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-700 flex items-start gap-2">
                    <i className="fa-solid fa-triangle-exclamation mt-0.5 shrink-0"></i>
                    <div className="space-y-0.5">
                      {checkoutPincodeServiceability.validFormat && !checkoutPincodeServiceability.serviceable && (
                        <p>{checkoutPincodeServiceability.warning || 'Selected PIN code is currently unserviceable.'}</p>
                      )}
                      {cartStockIssues.length > 0 && (
                        <p>One or more cart items are out of stock or exceed live inventory. Return to cart to update quantities.</p>
                      )}
                      {checkoutExceedsMaxItems && (
                        <p>Cart exceeds maximum allowed {checkoutAdminSettings.maxItemsPerOrder} items per order.</p>
                      )}
                      {checkoutBelowMinOrder && (
                        <p>Minimum order subtotal is {formatINR(checkoutAdminSettings.minOrderValue)}.</p>
                      )}
                      {checkoutExceedsMaxOrder && (
                        <p>Maximum order total is {formatINR(checkoutAdminSettings.maxOrderValue)}.</p>
                      )}
                    </div>
                  </div>
                )}

                {isUserAccountSuspended(currentUser) && (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-700 flex items-start gap-2">
                    <i className="fa-solid fa-ban mt-0.5 shrink-0"></i>
                    <span>
                      {lang === 'hi'
                        ? 'आपका अकाउंट वर्तमान में एडमिन द्वारा निलंबित किया गया है और नए ऑर्डर नहीं किए जा सकते।'
                        : 'Your account is currently suspended by the administrator and cannot place new orders.'}
                      {currentUser?.suspensionReason ? ` Reason: ${currentUser.suspensionReason}` : ''}
                    </span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    isUserAccountSuspended(currentUser) ||
                    isCheckoutProcessing ||
                    (checkoutPincodeServiceability.validFormat && !checkoutPincodeServiceability.serviceable) ||
                    cartStockIssues.length > 0 ||
                    checkoutExceedsMaxItems ||
                    checkoutBelowMinOrder ||
                    checkoutExceedsMaxOrder ||
                    (paymentMethod === 'UPI' && !isUpiAvailableForOrder) ||
                    (paymentMethod === 'Card / NetBanking' && !isCardNetbankingAvailableForOrder) ||
                    (paymentMethod === 'Cash on Delivery' && !isCodAvailableForOrder)
                  }
                  className="w-full h-12 rounded-lg bg-[#FB641B] text-white text-sm font-bold hover:bg-[#e85a12] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed transition flex items-center justify-center gap-2 shadow-sm"
                >
                  <i
                    className={`fa-solid ${
                      isCheckoutProcessing ? 'fa-spinner fa-spin' : 'fa-lock'
                    } text-xs`}
                  ></i>
                  <span>
                    {isUserAccountSuspended(currentUser)
                      ? lang === 'hi'
                        ? 'अकाउंट निलंबित — ऑर्डर बंद हैं'
                        : 'Account Suspended — Ordering Disabled'
                      : checkoutPincodeServiceability.validFormat && !checkoutPincodeServiceability.serviceable
                      ? 'Delivery Unavailable for Selected PIN'
                      : cartStockIssues.length > 0
                      ? 'Fix Stock Issues in Cart to Order'
                      : isCheckoutProcessing
                      ? lang === 'hi'
                        ? 'पेमेंट प्रोसेस हो रहा है... कृपया प्रतीक्षा करें'
                        : 'Processing Payment... Please Wait'
                      : paymentMethod === 'UPI'
                      ? lang === 'hi'
                        ? `UPI (Razorpay) से ${formatINR(checkoutPayableTotal)} भुगतान करें`
                        : `Pay ${formatINR(checkoutPayableTotal)} via UPI (Razorpay)`
                      : paymentMethod === 'Card / NetBanking'
                      ? lang === 'hi'
                        ? `कार्ड / नेटबैंकिंग से ${formatINR(checkoutPayableTotal)} भुगतान करें`
                        : `Pay ${formatINR(checkoutPayableTotal)} via Card / NetBanking`
                      : lang === 'hi'
                      ? `कैश ऑन डिलीवरी कन्फर्म करें (${formatINR(checkoutPayableTotal)})`
                      : `Confirm Cash on Delivery (${formatINR(checkoutPayableTotal)})`}
                  </span>
                </button>
              </form>
            </main>
          )}

          {/* ORDERS PAGE */}
          {page === 'orders' && (
            <main className="max-w-3xl mx-auto px-3 sm:px-4 py-5 space-y-4">
              <div className="flex items-center justify-between">
                <h1 className="text-xl font-extrabold text-slate-900">{t(lang, 'myOrders')}</h1>
                <button type="button" onClick={() => setPage('home')} className="text-xs font-bold text-[#2874F0]">{t(lang, 'shopMore')}</button>
              </div>

              <div className="grid grid-cols-2 p-1 bg-slate-200/80 rounded-lg">
                <button
                  type="button"
                  onClick={() => setOrderTab('active')}
                  className={`py-2.5 text-xs font-bold rounded-md transition ${orderTab === 'active' ? 'bg-white text-[#2874F0] shadow-xs' : 'text-slate-600'}`}
                >
                  {t(lang, 'activeOrders')} ({activeOrders.length})
                </button>
                <button
                  type="button"
                  onClick={() => setOrderTab('history')}
                  className={`py-2.5 text-xs font-bold rounded-md transition ${orderTab === 'history' ? 'bg-white text-[#2874F0] shadow-xs' : 'text-slate-600'}`}
                >
                  {t(lang, 'orderHistory')} ({historyOrders.length})
                </button>
              </div>

              {!currentUser ? (
                <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-3">
                  <i className="fa-solid fa-box text-3xl text-slate-300"></i>
                  <p className="text-sm font-semibold text-slate-700">{t(lang, 'pleaseLoginOrders')}</p>
                  <button
                    type="button"
                    onClick={() => setPage('login')}
                    className="px-5 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
                  >
                    {t(lang, 'loginSignUpSlash')}
                  </button>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {(orderTab === 'active' ? activeOrders : historyOrders).length === 0 ? (
                    <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
                      <i className="fa-solid fa-box text-3xl text-slate-300"></i>
                      <p className="mt-3 text-sm font-semibold text-slate-700">{t(lang, 'noOrdersInTab')}</p>
                    </div>
                  ) : (
                    (orderTab === 'active' ? activeOrders : historyOrders).map(renderOrderCard)
                  )}
                  <InvoiceModule
                    role="customer"
                    currentUser={currentUser}
                    orders={userOrders}
                    products={products}
                    categories={categories}
                    storeSettings={storeSettings}
                    publicSellers={publicSellers}
                  />
                </div>
              )}
            </main>
          )}

          {/* AUTHENTIC FLIPKART-STYLE ORDER CONFIRMED SCREEN (REAL-TIME PAYMENT STATUS) */}
          {page === 'order_confirmed' && !liveConfirmedOrder && (
            <main className="max-w-xl mx-auto px-4 py-12">
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3 shadow-xs">
                <div className="w-12 h-12 rounded-full bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto">
                  <i className="fa-solid fa-receipt text-lg"></i>
                </div>
                <h1 className="text-base font-extrabold text-slate-900">Order Confirmation Unavailable</h1>
                <p className="text-xs text-slate-500">
                  We could not locate this order confirmation snapshot. Check your order history for live status.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPage('orders')}
                    className="px-5 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
                  >
                    View My Orders
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage('home')}
                    className="px-4 py-2.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition"
                  >
                    Continue Shopping
                  </button>
                </div>
              </div>
            </main>
          )}
          {page === 'order_confirmed' && liveConfirmedOrder && (
            <OrderConfirmedView
              order={liveConfirmedOrder}
              onTrackOrder={(ord) => openOrderDetail(ord)}
              onContinueShopping={() => {
                setFilterCatId(0);
                setSearchQuery('');
                setPage('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onPrintInvoice={(ord) => setInvoiceModalOrder(ord)}
              onRetryPayment={handleRetryExistingOrder}
              isRetryingPayment={isRetryingExistingOrder}
            />
          )}

          {/* FLIPKART-STANDARD ORDER DETAILS & VERTICAL TRACKING TIMELINE */}
          {page === 'order_detail' && !selectedOrder && (
            <main className="max-w-xl mx-auto px-4 py-12">
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3 shadow-xs">
                <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                  <i className="fa-solid fa-box-open text-lg"></i>
                </div>
                <h1 className="text-base font-extrabold text-slate-900">Order Details Unavailable</h1>
                <p className="text-xs text-slate-500">
                  This order could not be loaded or is not available in your current session.
                </p>
                <button
                  type="button"
                  onClick={() => setPage('orders')}
                  className="px-5 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
                >
                  Back to My Orders
                </button>
              </div>
            </main>
          )}
          {page === 'order_detail' && selectedOrder && (
            <OrderDetailsView
              order={selectedOrder}
              currentUser={currentUser}
              products={products}
              categories={categories}
              returnRequests={customerReturnRequests}
              allReviews={allReviews}
              onBack={() => {
                setPage('orders');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenProduct={openProductDetail}
              onOpenInvoice={(ord) => setInvoiceModalOrder(ord)}
              onOpenCancelModal={handleCancelOrder}
              onOpenReturnModal={openReturnModal}
              onBuyAgain={handleBuyAgain}
              onOpenReview={(target) => setReviewModalTarget(target)}
              onNeedHelp={(ord) => openHelpCenter(ord.id)}
              onRetryPayment={handleRetryExistingOrder}
              isRetryingPayment={isRetryingExistingOrder}
              onRaiseDispute={handleRaiseReturnDispute}
            />
          )}

          {/* FLIPKART-STYLE ACCOUNT HUB (PROFILE PAGE) */}
          {page === 'profile' && !currentUser && (
            <main className="max-w-xl mx-auto px-4 py-12">
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3 shadow-xs">
                <div className="w-12 h-12 rounded-full bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto">
                  <i className="fa-solid fa-user text-lg"></i>
                </div>
                <h1 className="text-base font-extrabold text-slate-900">Sign In to View Your Profile</h1>
                <p className="text-xs text-slate-500">
                  Sign in or create an account to manage your addresses, orders, Smart Coins, and security settings.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPage('login')}
                    className="px-5 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
                  >
                    Sign In / Create Account
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage('home')}
                    className="px-4 py-2.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition"
                  >
                    Browse Store
                  </button>
                </div>
              </div>
            </main>
          )}
          {page === 'profile' && currentUser && (
            <main className="max-w-2xl mx-auto px-3 sm:px-4 py-5 space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex items-center gap-4">
                <div className="w-13 h-13 rounded-full bg-[#2874F0] text-white flex items-center justify-center text-lg font-extrabold shrink-0">
                  {currentUser.name.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                      {t(lang, 'heyGreeting')}, {currentUser.name}
                    </h1>
                    {isSmartBasketPlus && <SmartBasketPlusBadge size="md" lang={lang} />}
                  </div>
                  <p className="text-xs text-slate-600 truncate flex items-center gap-1.5">
                    <i className="fa-solid fa-envelope text-[#2874F0] w-3.5 text-center shrink-0"></i>
                    <span className="truncate">{currentUser.email || t(lang, 'noEmailAdded')}</span>
                  </p>
                  <p className="text-xs text-slate-600 truncate flex items-center gap-1.5">
                    <i className="fa-solid fa-phone text-[#388E3C] w-3.5 text-center shrink-0"></i>
                    <span>{currentUser.phone ? `+91 ${currentUser.phone}` : t(lang, 'mobileNotAdded')}</span>
                  </p>
                </div>
              </div>

              {/* Smart Basket Plus Membership Status & 3-Delivered-Orders Progress */}
              <SmartBasketPlusCard
                deliveredOrdersCount={deliveredOrdersCount}
                lang={lang}
                onShopNow={() => {
                  setPage('home');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />

              {/* Flipkart 2x2 Quick-Action Grid (Orders, Wishlist, Coupons, Help Center) */}
              <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setPage('orders');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="bg-white rounded-xl border border-slate-200 hover:border-[#2874F0] p-3.5 flex items-center gap-3 text-left transition"
                >
                  <span className="w-10 h-10 rounded-lg bg-blue-50 text-[#2874F0] flex items-center justify-center shrink-0">
                    <i className="fa-solid fa-box text-sm"></i>
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-extrabold text-slate-900">{t(lang, 'orders')}</p>
                    <p className="text-[11px] text-slate-500 truncate tabular-nums">
                      {userOrders.length} {lang === 'hi' ? 'ऑर्डर' : userOrders.length === 1 ? 'order' : 'orders'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById('account-wishlist-section');
                    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className="bg-white rounded-xl border border-slate-200 hover:border-[#2874F0] p-3.5 flex items-center gap-3 text-left transition"
                >
                  <span className="w-10 h-10 rounded-lg bg-rose-50 text-[#E53935] flex items-center justify-center shrink-0">
                    <i className="fa-solid fa-heart text-sm"></i>
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-extrabold text-slate-900">{t(lang, 'wishlist')}</p>
                    <p className="text-[11px] text-slate-500 truncate tabular-nums">
                      {wishlistProducts.length} {lang === 'hi' ? 'सहेजे गए' : 'saved'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCouponError('');
                    setCouponDraft('');
                    setCouponModalOpen(true);
                  }}
                  className="bg-white rounded-xl border border-slate-200 hover:border-[#2874F0] p-3.5 flex items-center gap-3 text-left transition"
                >
                  <span className="w-10 h-10 rounded-lg bg-emerald-50 text-[#2E7D32] flex items-center justify-center shrink-0">
                    <i className="fa-solid fa-ticket text-sm"></i>
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-extrabold text-slate-900">{t(lang, 'coupons')}</p>
                    <p className="text-[11px] text-slate-500 truncate tabular-nums">
                      {activePromoCodes.length} {lang === 'hi' ? 'उपलब्ध' : 'available'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => openHelpCenter(null)}
                  className="bg-white rounded-xl border border-slate-200 hover:border-[#2874F0] p-3.5 flex items-center gap-3 text-left transition"
                >
                  <span className="w-10 h-10 rounded-lg bg-amber-50 text-[#FB641B] flex items-center justify-center shrink-0">
                    <i className="fa-solid fa-headset text-sm"></i>
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-extrabold text-slate-900">{t(lang, 'helpCenter')}</p>
                    <p className="text-[11px] text-slate-500 truncate tabular-nums">
                      {customerTickets.filter((tkt) => tkt.status !== 'Resolved').length > 0
                        ? lang === 'hi'
                          ? `${customerTickets.filter((tkt) => tkt.status !== 'Resolved').length} सक्रिय टिकट`
                          : `${customerTickets.filter((tkt) => tkt.status !== 'Resolved').length} open ticket(s)`
                        : t(lang, 'raiseSupportTicket')}
                    </p>
                  </div>
                </button>
              </div>

              {/* Dedicated Refer & Earn Section (Unique SB-... Code & First-Delivered-Order Smart Coins) */}
              <ReferAndEarnCard
                user={currentUser}
                transactions={walletTransactions}
                deliveredOrdersCount={deliveredOrdersCount}
                onApplyReferralCode={(code) =>
                  applyReferralCodeFirestore(currentUser, code, deliveredOrdersCount)
                }
                onCopySuccess={(msg) => showRiderToast(msg, 'success')}
                lang={lang}
              />

              {/* Smart Coins Wallet & Live Firestore Ledger */}
              <SmartCoinsWalletCard
                user={currentUser}
                transactions={walletTransactions}
                lang={lang}
              />

              {/* Payment History, Receipts & Prepaid Refund Requests */}
              <PaymentHistoryCard
                payments={userPayments}
                orders={orders}
                lang={lang}
                onViewReceipt={(ord) => setInvoiceModalOrder(ord)}
                onRequestRefund={({ order, payment, reason }) =>
                  requestPaymentRefundFirestore({
                    user: currentUser,
                    order,
                    payment,
                    reason,
                  })
                }
                onCopySuccess={(msg) => showRiderToast(msg, 'success')}
              />

              {/* App Preferences & Security (Language EN/HI, Dark/Light Theme, 2FA) */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <i className="fa-solid fa-sliders text-[#2874F0]"></i>
                    <span>{t(lang, 'appPreferences')}</span>
                  </h2>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {t(lang, 'synced')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Language Switcher */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900">{t(lang, 'languageLabel')}</p>
                      <p className="text-[11px] text-slate-500">English / हिन्दी</p>
                    </div>
                    <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleChangeLanguage('en')}
                        className={`px-2.5 py-1 rounded-md text-xs font-bold transition ${
                          lang === 'en' ? 'bg-[#2874F0] text-white' : 'text-slate-700'
                        }`}
                      >
                        EN
                      </button>
                      <button
                        type="button"
                        onClick={() => handleChangeLanguage('hi')}
                        className={`px-2.5 py-1 rounded-md text-xs font-bold transition ${
                          lang === 'hi' ? 'bg-[#2874F0] text-white' : 'text-slate-700'
                        }`}
                      >
                        हिन्दी
                      </button>
                    </div>
                  </div>

                  {/* Dark / Light Theme Switcher */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900">{t(lang, 'themeLabel')}</p>
                      <p className="text-[11px] text-slate-500">
                        {theme === 'dark' ? t(lang, 'darkMode') : t(lang, 'lightMode')}
                      </p>
                    </div>
                    <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleChangeTheme('light')}
                        className={`px-2.5 py-1 rounded-md text-xs font-bold transition inline-flex items-center gap-1 ${
                          theme === 'light' ? 'bg-[#2874F0] text-white' : 'text-slate-700'
                        }`}
                      >
                        <i className="fa-solid fa-sun text-[10px]"></i>
                        <span>{t(lang, 'lightMode')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleChangeTheme('dark')}
                        className={`px-2.5 py-1 rounded-md text-xs font-bold transition inline-flex items-center gap-1 ${
                          theme === 'dark' ? 'bg-[#2874F0] text-white' : 'text-slate-700'
                        }`}
                      >
                        <i className="fa-solid fa-moon text-[10px]"></i>
                        <span>{t(lang, 'darkMode')}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Two-Factor Authentication (2FA) Row */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-extrabold text-slate-900">{t(lang, 'twoFactorLabel')}</p>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                          currentUser.twoFactorEnabled
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {currentUser.twoFactorEnabled ? t(lang, 'enabled') : t(lang, 'disabled')}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">{t(lang, 'twoFactorDesc')}</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleAccount2FA}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition shrink-0 ${
                      currentUser.twoFactorEnabled
                        ? 'bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100'
                        : 'bg-[#2874F0] text-white hover:bg-[#1e60d5]'
                    }`}
                  >
                    {currentUser.twoFactorEnabled ? t(lang, 'turnOff') : t(lang, 'enable2fa')}
                  </button>
                </div>

                {/* Quick Support & Smart AI Shopping Assistant Actions */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  <a
                    href={buildSupportWhatsAppUrl(
                      storeSettings.supportPhone,
                      currentUser,
                      userOrders[0]?.id
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-extrabold flex items-center justify-center gap-2 transition"
                  >
                    <i className="fa-brands fa-whatsapp text-sm"></i>
                    <span>{t(lang, 'whatsappSupport')}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setLiveChatOpen(true)}
                    className="px-3.5 py-2.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold flex items-center justify-center gap-2 transition"
                  >
                    <i className="fa-solid fa-comments text-xs"></i>
                    <span>{t(lang, 'liveChatSupport')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiAssistantOpen(true)}
                    className="px-3.5 py-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-extrabold flex items-center justify-center gap-2 transition"
                  >
                    <i className="fa-solid fa-wand-magic-sparkles text-[#FFE500] text-xs"></i>
                    <span>{t(lang, 'aiAssistant')}</span>
                  </button>
                </div>
              </div>

              {/* Saved Delivery Addresses Card (Multiple Home / Work / Other Addresses) */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <i className="fa-solid fa-location-dot text-[#2874F0]"></i>
                      <span>{t(lang, 'savedAddresses')} ({savedAddresses.length})</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Save Home, Work &amp; Other addresses with instant local PIN code check
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openAddressBook('manage')}
                    className="px-3.5 min-h-[38px] rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold shrink-0 transition"
                  >
                    {savedAddresses.length === 0 ? 'Add Address' : t(lang, 'manage')}
                  </button>
                </div>
                {savedAddresses.length === 0 ? (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-xs text-slate-600 flex items-center justify-between gap-3">
                    <span>No saved delivery addresses yet. Add your default city/local address for faster checkout.</span>
                    <button
                      type="button"
                      onClick={() => openAddressBook('manage')}
                      className="text-[#2874F0] font-bold hover:underline shrink-0"
                    >
                      + Add Now
                    </button>
                  </div>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {savedAddresses.map((addr) => {
                      const pinCheck = checkPincodeServiceability(addr.pincode, {
                        extraServiceablePincodes,
                        blockedPincodes: securitySettings.blockedPincodes,
                      });
                      return (
                        <div key={addr.id} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#2874F0]">
                                {getLocalizedAddressLabel(addr.label, lang)}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span className="font-bold text-slate-900 truncate">{addr.name}</span>
                              {addr.isDefault && (
                                <span className="text-[11px] font-bold text-emerald-700 shrink-0">· Default</span>
                              )}
                            </div>
                          </div>
                          <p className="text-[11px] text-slate-600 leading-relaxed line-clamp-2">
                            {formatSavedAddressLine(addr)}
                          </p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            Mobile: {addr.phone}
                          </p>
                          <p
                            className={`text-[11px] font-semibold flex items-center gap-1.5 ${
                              pinCheck.serviceable
                                ? 'text-emerald-700'
                                : pinCheck.blocked
                                  ? 'text-rose-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            <i
                              className={`fa-solid ${
                                pinCheck.serviceable
                                  ? 'fa-circle-check'
                                  : pinCheck.blocked
                                    ? 'fa-ban'
                                    : 'fa-triangle-exclamation'
                              }`}
                            ></i>
                            <span>
                              {pinCheck.serviceable
                                ? `Serviceable (${addr.pincode}) · ${pinCheck.estimatedDelivery}`
                                : pinCheck.blocked
                                  ? `Delivery suspended for PIN ${addr.pincode}`
                                  : `Unserviceable PIN (${addr.pincode})`}
                            </span>
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* My Wishlist Card */}
              <div id="account-wishlist-section" className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <i className="fa-solid fa-heart text-[#E53935]"></i>
                    <span>{t(lang, 'myWishlist')} ({wishlistProducts.length})</span>
                  </h2>
                  {wishlistProducts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPage('cart')}
                      className="text-xs font-bold text-[#2874F0] hover:underline"
                    >
                      {t(lang, 'goToCart')}
                    </button>
                  )}
                </div>
                {wishlistProducts.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {t(lang, 'wishlistEmptyHint')}
                  </p>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {wishlistProducts.map((wp) => (
                      <div key={wp.id} className="p-2.5 rounded-lg border border-slate-200 flex items-center gap-2.5">
                        <img
                          src={wp.image}
                          alt={wp.name}
                          className="w-12 h-12 rounded-md object-cover bg-slate-100 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-900 truncate">{wp.name}</p>
                          <p className="text-xs font-extrabold font-mono text-slate-800">{formatINR(wp.price)}</p>
                          <div className="mt-1 flex items-center gap-2">
                            <button
                              type="button"
                              disabled={wp.stock <= 0}
                              onClick={() => handleMoveWishlistToCart(wp)}
                              className="text-[11px] font-bold text-[#2874F0] hover:underline disabled:text-slate-400"
                            >
                              {wp.stock <= 0 ? t(lang, 'outOfStock') : t(lang, 'moveToCart')}
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleWishlist(wp.id)}
                              className="text-[11px] font-semibold text-rose-600 hover:underline"
                            >
                              {t(lang, 'remove')}
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Profile Completion Progress Bar */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <i className="fa-solid fa-user-check text-[#2874F0]"></i>
                      <span>Profile Completion</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {profileCompletion.percent === 100
                        ? 'Your Smart Basket profile is complete for fast express checkout.'
                        : `${profileCompletion.completedCount} of ${profileCompletion.totalCount} details completed`}
                    </p>
                  </div>
                  <span
                    className={`text-base font-extrabold tabular-nums ${
                      profileCompletion.percent === 100 ? 'text-emerald-700' : 'text-[#2874F0]'
                    }`}
                  >
                    {profileCompletion.percent}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={profileCompletion.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Profile completion percentage"
                  className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      profileCompletion.percent === 100 ? 'bg-emerald-500' : 'bg-[#2874F0]'
                    }`}
                    style={{ width: `${profileCompletion.percent}%` }}
                  />
                </div>
                {profileCompletion.missingItems.length > 0 && (
                  <p className="text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">Remaining:</span>{' '}
                    {profileCompletion.missingItems.join(' · ')}
                  </p>
                )}
              </div>

              <form onSubmit={handleProfileSave} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                <h2 className="text-base font-bold text-slate-900">{t(lang, 'accountDetails')}</h2>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">{t(lang, 'fullName')}</label>
                    <input
                      type="text"
                      value={profName}
                      onChange={(e) => setProfName(e.target.value)}
                      required
                      placeholder="Enter your full name"
                      className="w-full h-11 px-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">{t(lang, 'phone')}</label>
                    <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 focus-within:border-[#2874F0] focus-within:bg-white overflow-hidden">
                      <span className="px-3 h-11 flex items-center bg-slate-100 border-r border-slate-200 text-xs font-bold text-slate-600 shrink-0">
                        +91
                      </span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        value={profPhone}
                        onChange={(e) => setProfPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        placeholder="10-digit mobile number"
                        className="w-full h-11 px-3 bg-transparent text-sm tabular-nums focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">{t(lang, 'email')}</label>
                  <input
                    type="email"
                    value={profEmail}
                    onChange={(e) => setProfEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full h-11 px-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">{t(lang, 'deliveryAddress')}</label>
                  <textarea
                    rows={3}
                    value={profAddress}
                    onChange={(e) => setProfAddress(e.target.value)}
                    placeholder="House No., Street, Landmark, City/Local address - 100001"
                    className="w-full p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
                <button type="submit" className="w-full h-11 rounded-lg bg-[#2874F0] text-white text-sm font-bold hover:bg-[#1e60d5] transition">
                  {t(lang, 'saveProfile')}
                </button>
              </form>

              <form onSubmit={handlePasswordChange} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                <h2 className="text-base font-bold text-slate-900">{t(lang, 'changePassword')}</h2>
                <div className="grid sm:grid-cols-2 gap-4">
                  <input type="password" value={currPass} onChange={(e) => setCurrPass(e.target.value)} required placeholder={t(lang, 'currentPassword')} className="w-full h-11 px-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm" />
                  <input type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} required minLength={6} placeholder={t(lang, 'newPassword')} className="w-full h-11 px-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm" />
                </div>
                <button type="submit" className="w-full h-11 rounded-lg bg-[#FF9F00] text-white text-sm font-bold hover:bg-[#e89100] transition">
                  {t(lang, 'updatePassword')}
                </button>
              </form>

              {/* User Privacy & Account Deletion Module */}
              <UserPrivacyDeletionCard
                accountType="customer"
                user={currentUser}
                onUserUpdated={(updatedUser) => {
                  setCurrentUser(updatedUser);
                  setStoredCurrentUser(updatedUser);
                }}
                onAccountAnonymized={() => {
                  handleCustomerLogout();
                }}
                onNotify={(opts) => showModal(opts)}
              />

              {/* Partner Portals (and Admin Portal exclusively for store owner / active Firestore admins) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    {canAccessAdminPortal
                      ? t(lang, 'storeManagement')
                      : t(lang, 'partnerPortals')}
                  </h2>
                  <span className="text-[11px] font-semibold text-[#2874F0]">{t(lang, 'smartBasketPortals')}</span>
                </div>

                {/* Admin Portal Entry Card — Strictly visible only to store owner & active Firestore admins */}
                {canAccessAdminPortal && (
                  <div className="bg-white rounded-xl border border-blue-200 shadow-2xs p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-[#2874F0] text-[#FFE500] flex items-center justify-center shrink-0 shadow-xs">
                        <i className="fa-solid fa-shield-halved text-lg"></i>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-extrabold text-slate-900">{t(lang, 'adminPortal')}</h3>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                              isVerifiedAdmin
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-blue-50 text-[#2874F0]'
                            }`}
                          >
                            {isVerifiedAdmin
                              ? lang === 'hi'
                                ? 'एडमिन सत्यापित'
                                : 'Admin Verified'
                              : lang === 'hi'
                              ? 'एडमिन लॉगिन'
                              : 'Firebase Admin Sign-In'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {isVerifiedAdmin
                            ? lang === 'hi'
                              ? 'प्रोडक्ट्स, ऑर्डर, सेलर, राइडर, प्रोमो और स्टोर सेटिंग्स प्रबंधित करें'
                              : 'Manage products, orders, sellers, riders, promos & store settings'
                            : lang === 'hi'
                            ? 'अपने एडमिन अकाउंट से लॉगिन करें या मास्टर एडमिन सेटअप पूरा करें'
                            : 'Sign in with your Admin Firebase account or complete one-time Master Admin setup'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={requestAdminAccess}
                      className="px-4 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-extrabold hover:bg-[#1e60d5] transition shrink-0 whitespace-nowrap flex items-center justify-center gap-2"
                    >
                      <i className="fa-solid fa-shield-halved text-[#FFE500]"></i>
                      <span>
                        {isVerifiedAdmin
                          ? t(lang, 'openAdminDashboard')
                          : lang === 'hi'
                          ? 'एडमिन पोर्टल लॉगिन'
                          : 'Admin Portal Sign In'}
                      </span>
                    </button>
                  </div>
                )}

                {/* Dedicated Seller Hub Card */}
                <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-orange-50 text-[#FB641B] flex items-center justify-center shrink-0">
                      <i className="fa-solid fa-store text-lg"></i>
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-extrabold text-slate-900 truncate">
                        {currentUser.isSeller
                          ? `${t(lang, 'sellerHub')} · ${currentUser.sellerStoreName || (lang === 'hi' ? 'मेरा स्टोर' : 'My Store')}`
                          : t(lang, 'becomeSellerHubTitle')}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {t(lang, 'sellerHubDesc')}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMode('seller')}
                    className="px-4 py-2 rounded-lg bg-[#FB641B] text-white text-xs font-bold hover:bg-[#e55812] transition shrink-0 whitespace-nowrap"
                  >
                    {currentUser.isSeller ? t(lang, 'openHub') : t(lang, 'startSelling')}
                  </button>
                </div>

                {/* Delivery Partner Portal Card (Login + Join KYC) */}
                <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#2874F0] flex items-center justify-center shrink-0">
                      <i className="fa-solid fa-motorcycle text-lg"></i>
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-extrabold text-slate-900 truncate">
                        {currentRider
                          ? `${t(lang, 'deliveryPartnerLabel')} · ${currentRider.name} (${currentRider.riderId})`
                          : t(lang, 'deliveryFleetTitle')}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {t(lang, 'deliveryFleetDesc')}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => openRiderPortal('login')}
                      className="px-4 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition flex items-center justify-center gap-2"
                    >
                      <i className="fa-solid fa-motorcycle"></i>
                      <span>{currentRider ? t(lang, 'openRiderDashboard') : t(lang, 'deliveryPartner')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openRiderPortal('register')}
                      className="px-4 py-2.5 rounded-lg bg-[#0F172A] text-white text-xs font-bold hover:bg-slate-800 transition flex items-center justify-center gap-2"
                    >
                      <i className="fa-solid fa-id-card text-[#FFE500]"></i>
                      <span>{t(lang, 'joinDeliveryPartner')}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Legal, Policies & Customer Support (Razorpay & Play Store Compliance) */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900">{t(lang, 'policiesLegalSupport')}</h2>
                    <p className="text-[11px] text-slate-500">{t(lang, 'policiesSubtitle')}</p>
                  </div>
                  <i className="fa-solid fa-scale-balanced text-[#2874F0] text-sm"></i>
                </div>
                <div className="divide-y divide-slate-100">
                  {(
                    [
                      {
                        key: 'privacy' as LegalPolicyKey,
                        label: t(lang, 'privacyPolicy'),
                        sub:
                          lang === 'hi'
                            ? 'डेटा सुरक्षा, GPS उपयोग और Razorpay भुगतान सुरक्षा'
                            : 'Data protection, GPS usage & Razorpay payment security',
                        icon: 'fa-user-shield',
                      },
                      {
                        key: 'terms' as LegalPolicyKey,
                        label: t(lang, 'termsConditions'),
                        sub:
                          lang === 'hi'
                            ? 'ऑर्डर, मूल्य, COD/ऑनलाइन भुगतान और सेलर नियम'
                            : 'Orders, pricing, COD/online payments & seller marketplace rules',
                        icon: 'fa-file-contract',
                      },
                      {
                        key: 'refund' as LegalPolicyKey,
                        label: t(lang, 'returnRefundPolicy'),
                        sub:
                          lang === 'hi'
                            ? '7-दिन आसान रिटर्न और रिप्लेसमेंट · 5–7 कार्य दिवसों में रिफंड'
                            : '7-Day Easy Return & Replacement · 5–7 business day refunds',
                        icon: 'fa-rotate-left',
                      },
                      {
                        key: 'contact' as LegalPolicyKey,
                        label: t(lang, 'contactUsSupport'),
                        sub: 'sabreensheikh545@gmail.com · Your City & Local Delivery Zones · 9 AM – 8 PM',
                        icon: 'fa-headset',
                      },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setActiveLegalPolicy(item.key)}
                      className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-8 h-8 rounded-lg bg-blue-50 text-[#2874F0] flex items-center justify-center shrink-0">
                          <i className={`fa-solid ${item.icon} text-xs`}></i>
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-slate-900">{item.label}</p>
                          <p className="text-[11px] text-slate-500 truncate">{item.sub}</p>
                        </div>
                      </div>
                      <i className="fa-solid fa-chevron-right text-xs text-slate-400 shrink-0"></i>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={handleCustomerLogout}
                className="w-full h-11 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm font-bold flex items-center justify-center gap-2 hover:bg-rose-100 transition"
              >
                <i className="fa-solid fa-right-from-bracket"></i> {t(lang, 'logout')}
              </button>
            </main>
          )}

          {/* CUSTOMER LOGIN & SIGN UP PAGE (Flipkart-style Email/Password & Google Auth) */}
          {page === 'login' && (
            <main className="max-w-md mx-auto px-3 sm:px-4 py-6">
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="bg-[#2874F0] px-6 py-5 text-white">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h1 className="text-xl font-extrabold">
                        {authTab === 'login' ? t(lang, 'login') : t(lang, 'createAccount')}
                      </h1>
                      <p className="mt-1 text-xs text-blue-100 leading-relaxed">
                        {authTab === 'login'
                          ? t(lang, 'loginSubtitle')
                          : t(lang, 'signupSubtitle')}
                      </p>
                    </div>
                    <div className="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                      <i className={`fa-solid ${authTab === 'login' ? 'fa-right-to-bracket' : 'fa-user-plus'} text-xl text-[#FFE500]`}></i>
                    </div>
                  </div>
                </div>

                {/* Two Tabs: Login | New User? Create Account */}
                <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('login');
                      setAuthError('');
                    }}
                    className={`py-3.5 px-2 text-xs sm:text-sm font-bold border-b-2 transition ${
                      authTab === 'login'
                        ? 'bg-white text-[#2874F0] border-[#2874F0]'
                        : 'text-slate-600 border-transparent hover:text-slate-900'
                    }`}
                  >
                    {t(lang, 'login')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('signup');
                      setAuthError('');
                    }}
                    className={`py-3.5 px-2 text-xs sm:text-sm font-bold border-b-2 transition ${
                      authTab === 'signup'
                        ? 'bg-white text-[#2874F0] border-[#2874F0]'
                        : 'text-slate-600 border-transparent hover:text-slate-900'
                    }`}
                  >
                    {t(lang, 'newUserCreateAccount')}
                  </button>
                </div>

                <div className="p-6">
                  {authError && (
                    <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium space-y-2">
                      <div className="flex items-start gap-2">
                        <i className="fa-solid fa-circle-exclamation mt-0.5 shrink-0"></i>
                        <span>{authError}</span>
                      </div>
                      {duplicateAccountNotice && authTab === 'signup' && (
                        <div className="flex items-center gap-3 pt-1 pl-5">
                          <button
                            type="button"
                            onClick={() => {
                              setAuthTab('login');
                              setLoginMethod('email');
                              setAuthError('');
                              setDuplicateAccountNotice(false);
                            }}
                            className="font-bold text-[#2874F0] hover:underline"
                          >
                            Switch to Login
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAuthTab('login');
                              setLoginMethod('email');
                              setForgotPasswordEmail(authEmail);
                              setForgotPasswordOpen(true);
                              setForgotPasswordFeedback(null);
                              setAuthError('');
                              setDuplicateAccountNotice(false);
                            }}
                            className="font-bold text-slate-700 hover:underline"
                          >
                            Reset Password
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {authTab === 'login' ? (
                    <div className="space-y-4">
                      {/* Clean Method Toggle: Email & Password | Mobile OTP */}
                      <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 border border-slate-200">
                        <button
                          type="button"
                          onClick={() => {
                            setLoginMethod('email');
                            setAuthError('');
                            setPhoneOtpInfo('');
                          }}
                          className={`min-h-[38px] rounded-md text-xs font-bold transition ${
                            loginMethod === 'email'
                              ? 'bg-white text-[#2874F0] shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Email &amp; Password
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setLoginMethod('phone');
                            setAuthError('');
                            setForgotPasswordOpen(false);
                          }}
                          className={`min-h-[38px] rounded-md text-xs font-bold transition ${
                            loginMethod === 'phone'
                              ? 'bg-white text-[#2874F0] shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Mobile OTP
                        </button>
                      </div>

                      {loginMethod === 'email' ? (
                        <form onSubmit={handleEmailLogin} className="space-y-4">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                              {t(lang, 'emailAddress')}
                            </label>
                            <input
                              type="email"
                              value={authEmail}
                              onChange={(e) => setAuthEmail(e.target.value)}
                              required
                              autoComplete="email"
                              placeholder={t(lang, 'enterYourEmail')}
                              className="w-full h-11 px-3.5 rounded-lg bg-slate-50 border border-slate-300 text-sm font-medium text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                            />
                          </div>

                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label className="block text-xs font-semibold text-slate-700">
                                {t(lang, 'password')}
                              </label>
                              <button
                                type="button"
                                onClick={() => {
                                  setForgotPasswordOpen((v) => !v);
                                  setForgotPasswordEmail(authEmail);
                                  setForgotPasswordFeedback(null);
                                }}
                                className="text-xs font-bold text-[#2874F0] hover:underline"
                              >
                                Forgot Password?
                              </button>
                            </div>
                            <div className="relative">
                              <input
                                type={showAuthPassword ? 'text' : 'password'}
                                value={authPassword}
                                onChange={(e) => setAuthPassword(e.target.value)}
                                required
                                autoComplete="current-password"
                                placeholder={t(lang, 'enterYourPassword')}
                                className="w-full h-11 pl-3.5 pr-11 rounded-lg bg-slate-50 border border-slate-300 text-sm font-medium text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setShowAuthPassword((v) => !v)}
                                aria-label={showAuthPassword ? 'Hide password' : 'Show password'}
                                className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-slate-400 hover:text-slate-700"
                              >
                                <i className={`fa-solid ${showAuthPassword ? 'fa-eye-slash' : 'fa-eye'} text-sm`}></i>
                              </button>
                            </div>
                          </div>

                          {/* Inline Real Firebase Password Reset Panel */}
                          {forgotPasswordOpen && (
                            <div className="p-3.5 rounded-lg bg-blue-50/70 border border-blue-200 space-y-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-extrabold text-slate-900">
                                  Reset Your Password
                                </p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setForgotPasswordOpen(false);
                                    setForgotPasswordFeedback(null);
                                  }}
                                  className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                                >
                                  Close
                                </button>
                              </div>
                              <p className="text-[11px] text-slate-600 leading-relaxed">
                                Enter your registered email address and we will send you a secure Firebase password reset link.
                              </p>
                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="email"
                                  value={forgotPasswordEmail}
                                  onChange={(e) => setForgotPasswordEmail(e.target.value)}
                                  placeholder="Registered email address"
                                  className="flex-1 h-10 px-3 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-900 focus:border-[#2874F0] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={forgotPasswordBusy}
                                  onClick={() => handleSendPasswordReset()}
                                  className="px-3.5 h-10 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold transition disabled:opacity-60 shrink-0"
                                >
                                  {forgotPasswordBusy ? 'Sending...' : 'Send Reset Link'}
                                </button>
                              </div>
                              {forgotPasswordFeedback && (
                                <p
                                  className={`text-[11px] font-semibold flex items-start gap-1.5 ${
                                    forgotPasswordFeedback.type === 'success'
                                      ? 'text-emerald-700'
                                      : 'text-rose-700'
                                  }`}
                                >
                                  <i
                                    className={`fa-solid mt-0.5 shrink-0 ${
                                      forgotPasswordFeedback.type === 'success'
                                        ? 'fa-circle-check'
                                        : 'fa-circle-exclamation'
                                    }`}
                                  ></i>
                                  <span>{forgotPasswordFeedback.message}</span>
                                </p>
                              )}
                            </div>
                          )}

                          <p className="text-[11px] text-slate-500 leading-relaxed">
                            {lang === 'hi' ? 'जारी रखकर, आप स्मार्ट बास्केट के ' : "By continuing, you agree to Smart Basket's "}
                            <button
                              type="button"
                              onClick={() => setActiveLegalPolicy('terms')}
                              className="text-[#2874F0] font-semibold hover:underline"
                            >
                              {t(lang, 'termsConditions')}
                            </button>{' '}
                            {lang === 'hi' ? 'और ' : 'and '}
                            <button
                              type="button"
                              onClick={() => setActiveLegalPolicy('privacy')}
                              className="text-[#2874F0] font-semibold hover:underline"
                            >
                              {t(lang, 'privacyPolicy')}
                            </button>
                            {lang === 'hi' ? ' से सहमत होते हैं।' : '.'}
                          </p>

                          <button
                            type="submit"
                            disabled={authBusy}
                            className="w-full h-12 rounded-lg bg-[#FB641B] text-white text-sm font-bold hover:bg-[#e55812] disabled:opacity-60 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
                          >
                            <span>{authBusy ? t(lang, 'signingIn') : t(lang, 'login')}</span>
                            <i className="fa-solid fa-arrow-right text-xs"></i>
                          </button>
                        </form>
                      ) : (
                        <div className="space-y-4">
                          {/* Invisible reCAPTCHA anchor required by Firebase Phone Auth */}
                          <div id="sb-phone-recaptcha-container" />

                          {phoneOtpInfo && (
                            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-start gap-2">
                              <i className="fa-solid fa-circle-check mt-0.5 shrink-0"></i>
                              <span>{phoneOtpInfo}</span>
                            </div>
                          )}

                          {phoneOtpStep === 'phone' ? (
                            <form onSubmit={handleSendPhoneOtp} className="space-y-4">
                              <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                  10-Digit Indian Mobile Number
                                </label>
                                <div className="flex items-center rounded-lg border border-slate-300 bg-slate-50 focus-within:border-[#2874F0] focus-within:bg-white overflow-hidden transition">
                                  <span className="px-3 h-11 flex items-center justify-center bg-slate-100 border-r border-slate-200 text-xs font-bold text-slate-700 shrink-0">
                                    +91
                                  </span>
                                  <input
                                    type="tel"
                                    inputMode="numeric"
                                    maxLength={10}
                                    value={phoneOtpNumber}
                                    onChange={(e) => setPhoneOtpNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                                    required
                                    autoComplete="tel-national"
                                    placeholder="9876543210"
                                    className="w-full h-11 px-3.5 bg-transparent text-sm font-medium tabular-nums text-slate-900 placeholder-slate-400 focus:outline-none"
                                  />
                                </div>
                                <p className="mt-1.5 text-[11px] text-slate-500">
                                  Uses live Firebase SMS OTP verification when Phone Auth is enabled on the project.
                                </p>
                              </div>

                              <button
                                type="submit"
                                disabled={authBusy || phoneOtpCooldown > 0}
                                className="w-full h-12 rounded-lg bg-[#FB641B] text-white text-sm font-bold hover:bg-[#e55812] disabled:opacity-60 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
                              >
                                <span>
                                  {authBusy
                                    ? 'Sending OTP...'
                                    : phoneOtpCooldown > 0
                                      ? `Wait ${phoneOtpCooldown}s to Retry`
                                      : 'Send 6-Digit SMS OTP'}
                                </span>
                                <i className="fa-solid fa-mobile-screen-button text-xs"></i>
                              </button>
                            </form>
                          ) : (
                            <form onSubmit={handleVerifyPhoneOtp} className="space-y-4">
                              <div>
                                <div className="flex items-center justify-between mb-1.5">
                                  <label className="block text-xs font-semibold text-slate-700">
                                    Enter 6-Digit SMS OTP
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPhoneOtpStep('phone');
                                      setPhoneOtpCode('');
                                      setAuthError('');
                                    }}
                                    className="text-xs font-bold text-[#2874F0] hover:underline"
                                  >
                                    Change Number
                                  </button>
                                </div>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  maxLength={6}
                                  value={phoneOtpCode}
                                  onChange={(e) => setPhoneOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                  required
                                  autoComplete="one-time-code"
                                  placeholder="Enter 6-digit OTP"
                                  className="w-full h-11 px-3.5 rounded-lg bg-slate-50 border border-slate-300 text-center text-base font-mono font-bold tracking-[0.3em] tabular-nums text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                                />
                              </div>

                              <button
                                type="submit"
                                disabled={authBusy || phoneOtpCode.length !== 6}
                                className="w-full h-12 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-sm font-bold disabled:opacity-60 transition"
                              >
                                {authBusy ? 'Verifying OTP...' : 'Verify & Sign In'}
                              </button>

                              <div className="flex items-center justify-between text-xs">
                                <span className="text-slate-500">Didn&apos;t receive SMS?</span>
                                <button
                                  type="button"
                                  disabled={authBusy || phoneOtpCooldown > 0}
                                  onClick={() => handleSendPhoneOtp()}
                                  className="font-bold text-[#2874F0] hover:underline disabled:text-slate-400 disabled:no-underline tabular-nums"
                                >
                                  {phoneOtpCooldown > 0 ? `Resend OTP in ${phoneOtpCooldown}s` : 'Resend OTP'}
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <form onSubmit={handleEmailSignup} className="space-y-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          {t(lang, 'fullName')}
                        </label>
                        <input
                          type="text"
                          value={authName}
                          onChange={(e) => setAuthName(e.target.value)}
                          required
                          autoComplete="name"
                          placeholder={t(lang, 'enterFullName')}
                          className="w-full h-11 px-3.5 rounded-lg bg-slate-50 border border-slate-300 text-sm font-medium text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          {t(lang, 'mobileNumber')}
                        </label>
                        <div className="flex items-center rounded-lg border border-slate-300 bg-slate-50 focus-within:border-[#2874F0] focus-within:bg-white overflow-hidden transition">
                          <span className="px-3 h-11 flex items-center justify-center bg-slate-100 border-r border-slate-200 text-xs font-bold text-slate-700 shrink-0">
                            +91
                          </span>
                          <input
                            type="tel"
                            inputMode="numeric"
                            maxLength={10}
                            value={authPhone}
                            onChange={(e) => setAuthPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                            required
                            autoComplete="tel-national"
                            placeholder={t(lang, 'tenDigitMobile')}
                            className="w-full h-11 px-3.5 bg-transparent text-sm font-medium tabular-nums text-slate-900 placeholder-slate-400 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          {t(lang, 'emailAddress')}
                        </label>
                        <input
                          type="email"
                          value={authEmail}
                          onChange={(e) => {
                            setAuthEmail(e.target.value);
                            setDuplicateAccountNotice(false);
                          }}
                          required
                          autoComplete="email"
                          placeholder={t(lang, 'enterYourEmail')}
                          className="w-full h-11 px-3.5 rounded-lg bg-slate-50 border border-slate-300 text-sm font-medium text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          {t(lang, 'password')}
                        </label>
                        <div className="relative">
                          <input
                            type={showAuthPassword ? 'text' : 'password'}
                            value={authPassword}
                            onChange={(e) => setAuthPassword(e.target.value)}
                            required
                            minLength={6}
                            autoComplete="new-password"
                            placeholder={t(lang, 'minSixChars')}
                            className="w-full h-11 pl-3.5 pr-11 rounded-lg bg-slate-50 border border-slate-300 text-sm font-medium text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowAuthPassword((v) => !v)}
                            aria-label={showAuthPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-slate-400 hover:text-slate-700"
                          >
                            <i className={`fa-solid ${showAuthPassword ? 'fa-eye-slash' : 'fa-eye'} text-sm`}></i>
                          </button>
                        </div>
                      </div>

                      {/* Mandatory Terms & Privacy Policy Acceptance Checkbox */}
                      <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={acceptedSignupTerms}
                          onChange={(e) => setAcceptedSignupTerms(e.target.checked)}
                          required
                          className="mt-0.5 w-4 h-4 accent-[#2874F0] rounded shrink-0"
                        />
                        <span className="text-[11px] text-slate-600 leading-relaxed">
                          I agree to Smart Basket&apos;s{' '}
                          <button
                            type="button"
                            onClick={() => setActiveLegalPolicy('terms')}
                            className="text-[#2874F0] font-bold hover:underline"
                          >
                            {t(lang, 'termsConditions')}
                          </button>{' '}
                          and{' '}
                          <button
                            type="button"
                            onClick={() => setActiveLegalPolicy('privacy')}
                            className="text-[#2874F0] font-bold hover:underline"
                          >
                            {t(lang, 'privacyPolicy')}
                          </button>
                          .
                        </span>
                      </label>

                      <button
                        type="submit"
                        disabled={authBusy || !acceptedSignupTerms}
                        className="w-full h-12 rounded-lg bg-[#FB641B] text-white text-sm font-bold hover:bg-[#e55812] disabled:opacity-60 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
                      >
                        <span>{authBusy ? t(lang, 'creatingAccount') : t(lang, 'createAccount')}</span>
                        <i className="fa-solid fa-user-check text-xs"></i>
                      </button>
                    </form>
                  )}

                  <div className="my-5 flex items-center gap-3">
                    <div className="flex-1 h-px bg-slate-200" />
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{t(lang, 'orDivider')}</span>
                    <div className="flex-1 h-px bg-slate-200" />
                  </div>

                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={handleGoogleSignIn}
                    className="w-full h-11 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60 transition flex items-center justify-center gap-2.5 text-sm font-bold text-slate-800 shadow-2xs"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                    <span>{t(lang, 'continueWithGoogle')}</span>
                  </button>

                  {/* Partner Portals (Admin Portal hidden from unauthorized users) */}
                  <div className="mt-5 pt-4 border-t border-slate-200 space-y-2.5">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 text-center">
                      {canAccessAdminPortal ? t(lang, 'storeManagement') : t(lang, 'deliveryPartnerPortals')}
                    </p>
                    {canAccessAdminPortal && (
                      <button
                        type="button"
                        onClick={requestAdminAccess}
                        className="w-full h-11 px-3 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold transition flex items-center justify-center gap-2 shadow-2xs"
                      >
                        <i className="fa-solid fa-shield-halved text-[#FFE500]"></i>
                        <span>{t(lang, 'adminPortal')}</span>
                      </button>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => openRiderPortal('login')}
                        className="h-11 px-3 rounded-lg bg-blue-50 border border-blue-200 hover:bg-blue-100 text-[#2874F0] text-xs font-extrabold transition flex items-center justify-center gap-2"
                      >
                        <i className="fa-solid fa-motorcycle"></i>
                        <span>{t(lang, 'deliveryPartner')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openRiderPortal('register')}
                        className="h-11 px-3 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-extrabold transition flex items-center justify-center gap-2"
                      >
                        <i className="fa-solid fa-user-plus text-[#FFE500]"></i>
                        <span>{t(lang, 'joinDeliveryPartner')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Guest Legal & Policy Links Footer */}
              <div className="mt-4 bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  {t(lang, 'smartBasketPolicies')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { key: 'privacy' as LegalPolicyKey, label: t(lang, 'privacyPolicy') },
                      { key: 'terms' as LegalPolicyKey, label: t(lang, 'termsConditions') },
                      { key: 'refund' as LegalPolicyKey, label: t(lang, 'returnRefundPolicy') },
                      { key: 'contact' as LegalPolicyKey, label: t(lang, 'contactUs') },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setActiveLegalPolicy(item.key)}
                      className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 hover:border-[#2874F0] hover:text-[#2874F0] transition"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </main>
          )}

          {/* Persistent Smart Basket Legal & Storefront Footer */}
          {page !== 'checkout' && page !== 'login' && page !== 'detail' && page !== 'categories' && (
            <footer className="mt-6 bg-white border-t border-slate-200/90 text-slate-600">
              <div className="max-w-7xl mx-auto px-4 pt-6 pb-16 pr-16 md:py-6 md:pr-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold tracking-tight text-slate-900">
                      {lang === 'hi' ? 'स्मार्ट बास्केट' : 'Smart Basket'}
                    </span>
                    <span className="text-[10px] font-bold text-[#2874F0] bg-blue-50 px-2 py-0.5 rounded">
                      {lang === 'hi' ? 'मुख्य डिस्पैच हब' : 'Main Dispatch Hub'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {lang === 'hi'
                      ? 'आपका शहर और स्थानीय डिलीवरी ज़ोन · Razorpay सत्यापित और कैश ऑन डिलीवरी'
                      : 'Your City & Local Delivery Zones · Razorpay Verified & Cash on Delivery'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold">
                  {(
                    [
                      { key: 'privacy' as LegalPolicyKey, label: t(lang, 'privacyPolicy') },
                      { key: 'terms' as LegalPolicyKey, label: t(lang, 'termsConditions') },
                      { key: 'refund' as LegalPolicyKey, label: t(lang, 'returnRefundPolicy') },
                      { key: 'contact' as LegalPolicyKey, label: t(lang, 'contactUs') },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setActiveLegalPolicy(item.key)}
                      className="text-slate-600 hover:text-[#2874F0] transition py-1 min-h-[36px]"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </footer>
          )}

          {/* Compact 28x28 Circular Floating Help & AI Button */}
          {page !== 'checkout' && page !== 'login' && (
            <button
              type="button"
              onClick={() => setHelpSheetOpen(true)}
              aria-label={t(lang, 'helpSheetTitle')}
              title={t(lang, 'helpSheetTitle')}
              className="fixed bottom-[calc(60px+var(--sb-safe-bottom))] right-1.5 md:bottom-4 md:right-3 z-40 w-7 h-7 md:w-8 md:h-8 rounded-full bg-[#2874F0]/95 hover:bg-[#1e60d5] active:scale-95 text-white shadow-sm hover:shadow-md ring-1 ring-white/90 flex items-center justify-center transition"
            >
              <i className="fa-solid fa-headset text-[11px] md:text-xs"></i>
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[#FFE500] border border-[#2874F0]"
              />
            </button>
          )}

          {/* Sleek Bottom Sheet Menu: Smart Basket Help & AI Assistant */}
          {helpSheetOpen && (
            <div
              className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-xs p-0 sm:p-4"
              onClick={() => setHelpSheetOpen(false)}
            >
              <div
                className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200/90 overflow-hidden pb-safe"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Mobile Drag Handle */}
                <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
                  <span className="w-10 h-1 rounded-full bg-slate-300" />
                </div>

                {/* Sheet Header */}
                <div className="px-5 pt-3 pb-3.5 border-b border-slate-100 flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-full bg-blue-50 text-[#2874F0] flex items-center justify-center shrink-0">
                      <i className="fa-solid fa-headset text-sm"></i>
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug">
                        {t(lang, 'helpSheetTitle')}
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {t(lang, 'helpSheetSubtitle')}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHelpSheetOpen(false)}
                    aria-label={t(lang, 'cancel')}
                    className="w-8 h-8 rounded-full text-slate-500 hover:bg-slate-100 flex items-center justify-center shrink-0 transition"
                  >
                    <i className="fa-solid fa-xmark text-sm"></i>
                  </button>
                </div>

                {/* Action Options */}
                <div className="p-4 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setHelpSheetOpen(false);
                      setSupportModuleOpen(true);
                    }}
                    className="w-full p-3.5 rounded-xl border border-slate-200 hover:border-[#2874F0] hover:bg-blue-50/40 active:scale-[0.99] transition flex items-center justify-between gap-3 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-full bg-blue-50 text-[#2874F0] border border-blue-200 flex items-center justify-center shrink-0 shadow-xs">
                        <i className="fa-solid fa-life-ring text-sm"></i>
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-slate-900 leading-tight">
                          Help &amp; Support
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                          Searchable FAQs · Create ticket with photo proof · Live ticket threads
                        </p>
                      </div>
                    </div>
                    <i className="fa-solid fa-chevron-right text-xs text-slate-400 shrink-0"></i>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setHelpSheetOpen(false);
                      openHelpCenter(null);
                    }}
                    className="w-full p-3.5 rounded-xl border border-slate-200 hover:border-[#2874F0] hover:bg-blue-50/40 active:scale-[0.99] transition flex items-center justify-between gap-3 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-full bg-[#2874F0] text-white flex items-center justify-center shrink-0 shadow-xs">
                        <i className="fa-solid fa-ticket text-sm"></i>
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-slate-900 leading-tight">
                          Help Center, FAQs &amp; Complaints
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                          Call +91 8383892635 · Order complaints &amp; SB-TKT tracker
                        </p>
                      </div>
                    </div>
                    <i className="fa-solid fa-chevron-right text-xs text-slate-400 shrink-0"></i>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setHelpSheetOpen(false);
                      setAiAssistantOpen(true);
                    }}
                    className="w-full p-3.5 rounded-xl border border-slate-200 hover:border-[#2874F0] hover:bg-blue-50/40 active:scale-[0.99] transition flex items-center justify-between gap-3 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-full bg-[#0F172A] text-[#FFE500] flex items-center justify-center shrink-0 shadow-xs">
                        <i className="fa-solid fa-wand-magic-sparkles text-sm"></i>
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-slate-900 leading-tight">
                          {t(lang, 'askAiAssistant')}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                          {t(lang, 'askAiAssistantDesc')}
                        </p>
                      </div>
                    </div>
                    <i className="fa-solid fa-chevron-right text-xs text-slate-400 shrink-0"></i>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setHelpSheetOpen(false);
                      setLiveChatOpen(true);
                    }}
                    className="w-full p-3.5 rounded-xl border border-slate-200 hover:border-[#25D366] hover:bg-emerald-50/50 active:scale-[0.99] transition flex items-center justify-between gap-3 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-full bg-[#25D366] text-white flex items-center justify-center shrink-0 shadow-xs">
                        <i className="fa-brands fa-whatsapp text-lg"></i>
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-slate-900 leading-tight">
                          {t(lang, 'whatsappLiveSupport')}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                          {t(lang, 'whatsappLiveSupportDesc')}
                        </p>
                      </div>
                    </div>
                    <i className="fa-solid fa-chevron-right text-xs text-slate-400 shrink-0"></i>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Authentic Flipkart 4-Tab Bottom Navigation (Home, Categories, Account, Cart) */}
          {page !== 'detail' && (
          <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 shadow-xs pb-safe">
            <div className="grid grid-cols-4 h-14 items-center">
              <button
                type="button"
                onClick={() => setPage('home')}
                className={`flex flex-col items-center justify-center h-full transition-colors ${
                  page === 'home' ? 'text-[#2874F0]' : 'text-slate-500'
                }`}
              >
                <i className="fa-solid fa-house text-base"></i>
                <span className={`text-[10px] mt-0.5 ${page === 'home' ? 'font-extrabold' : 'font-semibold'}`}>{t(lang, 'home')}</span>
              </button>

              <button
                type="button"
                onClick={() => setPage('categories')}
                className={`flex flex-col items-center justify-center h-full transition-colors ${
                  page === 'categories' || page === 'shop' ? 'text-[#2874F0]' : 'text-slate-500'
                }`}
              >
                <i className="fa-solid fa-table-cells-large text-base"></i>
                <span
                  className={`text-[10px] mt-0.5 ${
                    page === 'categories' || page === 'shop' ? 'font-extrabold' : 'font-semibold'
                  }`}
                >
                  {t(lang, 'categories')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPage(currentUser ? 'profile' : 'login')}
                className={`flex flex-col items-center justify-center h-full transition-colors ${
                  page === 'profile' || page === 'orders' || page === 'order_detail' || page === 'login' ? 'text-[#2874F0]' : 'text-slate-500'
                }`}
              >
                <i className="fa-solid fa-user text-base"></i>
                <span
                  className={`text-[10px] mt-0.5 ${
                    page === 'profile' || page === 'orders' || page === 'order_detail' || page === 'login' ? 'font-extrabold' : 'font-semibold'
                  }`}
                >
                  {t(lang, 'account')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPage('cart')}
                className={`relative flex flex-col items-center justify-center h-full transition-colors ${
                  page === 'cart' || page === 'checkout' ? 'text-[#2874F0]' : 'text-slate-500'
                }`}
              >
                <div className="relative">
                  <i className="fa-solid fa-cart-shopping text-base"></i>
                  {cartCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#E53935] text-white text-[9px] font-extrabold flex items-center justify-center tabular-nums">
                      {cartCount}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[10px] mt-0.5 ${
                    page === 'cart' || page === 'checkout' ? 'font-extrabold' : 'font-semibold'
                  }`}
                >
                  {t(lang, 'cart')}
                </span>
              </button>
            </div>
          </nav>
          )}
        </div>
      )}

      {/* Square Animated Dotted Loading Modal */}
      {loader.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs">
          <div className="w-28 h-28 rounded-2xl bg-white shadow-2xl border border-slate-100 flex flex-col items-center justify-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#2874F0] qk-dot-1"></span>
              <span className="w-2.5 h-2.5 rounded-full bg-[#FFE500] qk-dot-2"></span>
              <span className="w-2.5 h-2.5 rounded-full bg-[#FB641B] qk-dot-3"></span>
            </div>
            <span className="text-[11px] font-semibold text-slate-600">{loader.text}</span>
          </div>
        </div>
      )}

      {/* Reusable Tailwind Modal */}
      {modal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-xl bg-white shadow-2xl border border-slate-200 p-6">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                  modal.type === 'success'
                    ? 'bg-emerald-50 text-[#388E3C]'
                    : modal.type === 'error'
                    ? 'bg-rose-50 text-rose-600'
                    : 'bg-blue-50 text-[#2874F0]'
                }`}
              >
                <i
                  className={`fa-solid text-lg ${
                    modal.type === 'success'
                      ? 'fa-circle-check'
                      : modal.type === 'error'
                      ? 'fa-circle-exclamation'
                      : 'fa-circle-info'
                  }`}
                ></i>
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-slate-900">{modal.title}</h3>
                <p className="mt-1 text-sm text-slate-600 leading-relaxed">{modal.message}</p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              {modal.onConfirm && (
                <button
                  type="button"
                  onClick={() => setModal((m) => ({ ...m, open: false }))}
                  className="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  {t(lang, 'cancel')}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const fn = modal.onConfirm;
                  setModal((m) => ({ ...m, open: false }));
                  if (fn) fn();
                }}
                className="px-5 py-2 rounded-lg text-sm font-bold bg-[#2874F0] text-white hover:bg-[#1e60d5]"
              >
                {modal.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Coupons & Offers Modal */}
      {couponModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {lang === 'hi' ? 'कूपन और ऑफ़र' : 'Coupons & Offers'}
              </h3>
              <button
                type="button"
                onClick={() => setCouponModalOpen(false)}
                aria-label="Close coupons modal"
                className="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <div className="p-5 space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleApplyCouponCode(couponDraft);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={couponDraft}
                  onChange={(e) => {
                    setCouponDraft(e.target.value.toUpperCase());
                    if (couponError) setCouponError('');
                  }}
                  placeholder={lang === 'hi' ? 'कूपन कोड दर्ज करें' : 'Enter coupon code'}
                  className="flex-1 h-11 px-3.5 rounded-lg bg-slate-50 border border-slate-300 text-sm font-semibold uppercase placeholder:normal-case focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-4 h-11 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition shrink-0"
                >
                  {t(lang, 'apply')}
                </button>
              </form>

              {couponError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 flex items-start gap-2">
                  <i className="fa-solid fa-circle-exclamation text-rose-500 mt-0.5 shrink-0"></i>
                  <span>{couponError}</span>
                </div>
              )}

              <div className="space-y-2.5 max-h-72 overflow-y-auto">
                {activePromoCodes.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-4">
                    {lang === 'hi' ? 'अभी कोई सक्रिय कूपन कोड उपलब्ध नहीं है।' : 'No active coupons available right now.'}
                  </p>
                ) : (
                  activePromoCodes.map((c) => {
                    const currentSubtotal =
                      page === 'cart' ? displayedCartSubtotal : Math.max(cartTotal, displayedCartSubtotal);
                    const checkEntries =
                      page === 'cart' && displayedCartEntries.length > 0
                        ? displayedCartEntries
                        : normalizedCart.length > 0
                        ? normalizedCart
                        : displayedCartEntries;
                    const promoEval = evaluatePromoForCart({
                      promo: c,
                      cartEntries: checkEntries,
                      subtotal: currentSubtotal,
                      categories,
                      userId: activeCustomerUid || auth.currentUser?.uid || currentUser?.uid,
                      userOrders: orders,
                    });
                    const isApplied =
                      appliedCouponCode.toUpperCase() === c.code.toUpperCase() && promoEval.eligible;
                    const eligible = promoEval.eligible;
                    const catNames = (c.categoryIds || [])
                      .map((id) => categories.find((cat) => cat.id === id)?.name)
                      .filter((n): n is string => Boolean(n));
                    const promoTitle = formatCouponDiscountBadge(c, lang);
                    return (
                      <div
                        key={c.docId || c.code}
                        className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                          isApplied ? 'border-[#2E7D32] bg-emerald-50/50' : 'border-slate-200 bg-slate-50/60'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2 py-0.5 rounded-md border border-dashed border-[#2874F0] bg-[#FFE500]/35 font-mono text-xs font-extrabold text-[#1a4fb8] tracking-wide">
                              {c.code}
                            </span>
                            <span className="text-xs font-bold text-slate-900">{promoTitle}</span>
                          </div>
                          {c.description && (
                            <p className="text-[11px] text-slate-500">{c.description}</p>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                              {c.minOrderValue > 0
                                ? lang === 'hi'
                                  ? `न्यूनतम ऑर्डर: ${formatINR(c.minOrderValue)}`
                                  : `Min order: ${formatINR(c.minOrderValue)}`
                                : lang === 'hi'
                                ? 'कोई न्यूनतम ऑर्डर नहीं'
                                : 'No min order'}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              {formatCouponExpiryLabel(c.expiresAt, lang)}
                            </span>
                            {catNames.length > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 text-[#2874F0]">
                                {catNames.join(', ')}
                              </span>
                            )}
                            {c.maxUsesPerUser && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800">
                                Limit {c.maxUsesPerUser}/user
                              </span>
                            )}
                          </div>
                          {eligible ? (
                            <p className="text-[10px] font-extrabold text-[#2E7D32]">
                              {lang === 'hi'
                                ? `इस ऑर्डर पर ${formatINR(promoEval.discount)} बचाएं`
                                : `Save ${formatINR(promoEval.discount)} on this order`}
                            </p>
                          ) : promoEval.reason ? (
                            <p className="text-[10px] font-semibold text-rose-600">
                              {promoEval.reason}
                            </p>
                          ) : null}
                        </div>
                        {isApplied ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAppliedCouponCode('');
                              setCouponError('');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-600 text-xs font-bold shrink-0"
                          >
                            {t(lang, 'remove')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!eligible}
                            onClick={() => handleApplyCouponCode(c.code, currentSubtotal)}
                            className="px-3.5 py-1.5 rounded-lg bg-[#FFE500] text-slate-900 border border-amber-300/80 text-xs font-extrabold hover:bg-[#f5dc00] disabled:bg-slate-200 disabled:text-slate-500 disabled:border-transparent disabled:cursor-not-allowed shrink-0"
                          >
                            {t(lang, 'apply')}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Select Delivery Location Modal / Drawer (Live GPS + Manual Address) */}
      {addressModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/55 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-full bg-blue-50 text-[#2874F0] flex items-center justify-center">
                  <i className="fa-solid fa-location-dot text-xs"></i>
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 leading-tight">Select Delivery Location</h3>
                  <p className="text-[11px] text-slate-500">Updates Home, Cart &amp; Checkout instantly</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAddressModalOpen(false)}
                aria-label="Close delivery location modal"
                className="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSaveCartAddress} className="p-5 space-y-3.5 overflow-y-auto">
              {/* Prominent Live GPS Button */}
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={gpsLoading}
                  onClick={handleUseCurrentLocation}
                  className="w-full py-3 px-4 rounded-xl bg-blue-50 hover:bg-blue-100/80 border border-[#2874F0]/30 text-[#2874F0] font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition disabled:opacity-70"
                >
                  {gpsLoading ? (
                    <>
                      <i className="fa-solid fa-spinner fa-spin"></i>
                      <span>Detecting your current location...</span>
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true">📍</span>
                      <span>Use My Current Location</span>
                    </>
                  )}
                </button>

                {gpsSuccess && (
                  <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800 flex items-start gap-2">
                    <i className="fa-solid fa-circle-check text-emerald-600 mt-0.5 shrink-0"></i>
                    <span>{gpsSuccess}</span>
                  </div>
                )}

                {gpsError && (
                  <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800 flex items-start gap-2">
                    <i className="fa-solid fa-triangle-exclamation text-amber-600 mt-0.5 shrink-0"></i>
                    <span>{gpsError}</span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2.5 pt-0.5">
                <div className="flex-1 h-px bg-slate-200"></div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Or enter address manually
                </span>
                <div className="flex-1 h-px bg-slate-200"></div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={addrName}
                    onChange={(e) => setAddrName(e.target.value)}
                    placeholder="Customer Name"
                    className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-300 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    required
                    value={addrPhone}
                    onChange={(e) => setAddrPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="10-digit mobile"
                    className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-300 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">House No., Building, Street</label>
                <input
                  type="text"
                  required={!addrArea.trim()}
                  value={addrHouseStreet}
                  onChange={(e) => setAddrHouseStreet(e.target.value)}
                  placeholder="Flat 402, Lotus Residency, MG Road"
                  className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-300 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Area / Locality</label>
                <input
                  type="text"
                  value={addrArea}
                  onChange={(e) => setAddrArea(e.target.value)}
                  placeholder="e.g. Indiranagar / Sector 14"
                  className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-300 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    required
                    value={addrCity}
                    onChange={(e) => setAddrCity(e.target.value)}
                    placeholder="e.g. Bengaluru"
                    className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-300 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">State</label>
                  <input
                    type="text"
                    value={addrState}
                    onChange={(e) => setAddrState(e.target.value)}
                    placeholder="e.g. Karnataka"
                    className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-300 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pincode</label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={addrPincode}
                  onChange={(e) => setAddrPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit PIN"
                  className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-300 text-sm font-mono focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddressModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
                >
                  Save Delivery Location
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Self-Serve Cancel Order Modal with Reason Selection & Stock Restoration */}
      <CancelOrderModal
        order={cancelModalOrder}
        onClose={() => setCancelModalOrder(null)}
        onConfirmCancel={handleConfirmCancelOrder}
      />

      {/* Policy-Engine Return / Replace Request Modal with Evidence Photos & COD Refund Payout */}
      <ReturnRequestModal
        order={returnModalOrder}
        products={products}
        categories={categories}
        existingReturnRequests={customerReturnRequests}
        onClose={() => setReturnModalOrder(null)}
        onSubmitReturn={handleSubmitReturnRequest}
      />

      {/* Commercial Legal, Policy & Contact Us Modal (Razorpay & Play Store Compliance) */}
      {activeLegalPolicy && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 bg-[#2874F0] text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
                  <i
                    className={`fa-solid ${
                      activeLegalPolicy === 'privacy'
                        ? 'fa-user-shield'
                        : activeLegalPolicy === 'terms'
                        ? 'fa-file-contract'
                        : activeLegalPolicy === 'refund'
                        ? 'fa-rotate-left'
                        : 'fa-headset'
                    } text-[#FFE500]`}
                  ></i>
                </div>
                <div>
                  <h3 className="text-base font-extrabold leading-tight">
                    {activeLegalPolicy === 'privacy'
                      ? 'Privacy Policy'
                      : activeLegalPolicy === 'terms'
                      ? 'Terms & Conditions'
                      : activeLegalPolicy === 'refund'
                      ? 'Return & Refund Policy'
                      : 'Contact Us & Support'}
                  </h3>
                  <p className="text-[11px] text-blue-100">Smart Basket India · Effective 2026</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveLegalPolicy(null)}
                aria-label="Close legal policy modal"
                className="w-8 h-8 rounded-lg text-white hover:bg-white/15 flex items-center justify-center"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            {/* Quick Policy Switcher Tabs */}
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
              {(
                [
                  { key: 'privacy' as LegalPolicyKey, label: 'Privacy Policy' },
                  { key: 'terms' as LegalPolicyKey, label: 'Terms & Conditions' },
                  { key: 'refund' as LegalPolicyKey, label: 'Return & Refund' },
                  { key: 'contact' as LegalPolicyKey, label: 'Contact Us' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveLegalPolicy(tab.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                    activeLegalPolicy === tab.key
                      ? 'bg-[#2874F0] text-white shadow-2xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-4 text-xs sm:text-sm text-slate-700 leading-relaxed select-text">
              {activeLegalPolicy === 'privacy' && (
                <>
                  <p>
                    <strong>Smart Basket</strong> respects your privacy and is committed to protecting the personal
                    information you share while shopping on our platform.
                  </p>
                  <div className="space-y-1.5">
                    <h4 className="font-extrabold text-slate-900">1. Information We Collect</h4>
                    <p>
                      To process orders and deliver your packages accurately, we collect your <strong>full name</strong>,{' '}
                      <strong>mobile phone number</strong>, <strong>email address</strong>, and{' '}
                      <strong>shipping/delivery address</strong> (including Pincode).
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-extrabold text-slate-900">2. Live GPS Location Usage</h4>
                    <p>
                      When you tap <em>&ldquo;Use My Current Location&rdquo;</em>, Smart Basket accesses your device&apos;s
                      GPS coordinates solely with your explicit browser permission to auto-fill your Area/Locality, City,
                      State, and Pincode for accurate doorstep delivery. We do not track your background location.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-extrabold text-slate-900">3. Secure Payment Processing via Razorpay</h4>
                    <p>
                      All online transactions (UPI, Cards, NetBanking, Wallets) are processed securely through{' '}
                      <strong>Razorpay</strong> using PCI-DSS compliant encryption. Smart Basket{' '}
                      <strong>never collects or stores</strong> your raw debit/credit card numbers, CVV, or UPI PIN
                      credentials on our servers.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-extrabold text-slate-900">4. Data Sharing &amp; Account Deletion</h4>
                    <p>
                      Delivery details (name, phone, address) are shared strictly with verified sellers and courier
                      partners (such as Delhivery, Shiprocket, BlueDart, or India Post) to fulfill your order. For data
                      access or deletion requests, email{' '}
                      <a href="mailto:sabreensheikh545@gmail.com" className="text-[#2874F0] font-bold hover:underline">
                        sabreensheikh545@gmail.com
                      </a>
                      .
                    </p>
                  </div>
                </>
              )}

              {activeLegalPolicy === 'terms' && (
                <>
                  <p>
                    Welcome to <strong>Smart Basket</strong>. By accessing or placing an order on Smart Basket, you
                    agree to the following Terms &amp; Conditions.
                  </p>
                  <div className="space-y-1.5">
                    <h4 className="font-extrabold text-slate-900">1. Order Acceptance &amp; Cancellation</h4>
                    <p>
                      Orders are confirmed once verified by Smart Basket or the respective approved seller. Customers may
                      cancel newly confirmed orders prior to packing/shipment directly from <strong>My Orders</strong>.
                      Smart Basket reserves the right to cancel orders in case of stock unavailability or pricing errors.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-extrabold text-slate-900">2. Pricing, Platform Fee &amp; Offers</h4>
                    <p>
                      All prices are displayed in Indian Rupees (INR) inclusive of applicable taxes. A nominal platform
                      handling fee (₹10) and any applicable promotional coupon discounts are transparently itemized on
                      your Cart and Checkout summary before payment.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-extrabold text-slate-900">3. COD &amp; Online Payment Rules</h4>
                    <p>
                      Customers may pay via <strong>Cash on Delivery (COD)</strong> where serviceable or via online
                      payments powered by <strong>Razorpay</strong>. Repeated refusal of COD shipments may result in COD
                      restrictions on the account.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-extrabold text-slate-900">4. Seller Marketplace Guidelines</h4>
                    <p>
                      Independent sellers registering on Smart Basket Seller Hub undergo Admin review and approval before
                      their listings appear publicly. Sellers must list only genuine, accurate products, honor timely
                      dispatch with valid courier tracking IDs, and comply with Smart Basket&apos;s 7-day customer return
                      standards.
                    </p>
                  </div>
                </>
              )}

              {activeLegalPolicy === 'refund' && (
                <>
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 font-semibold">
                    <i className="fa-solid fa-shield-check text-[#2E7D32] mr-1.5"></i>
                    Smart Basket offers a hassle-free <strong>7-Day Easy Return &amp; Replacement</strong> window from
                    the date of delivery.
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-extrabold text-slate-900">1. Eligible Items for Return or Replacement</h4>
                    <p>
                      You can raise a return or replacement request within <strong>7 days of delivery</strong> directly
                      from <strong>My Orders → Request Return / Replace</strong> if you receive:
                    </p>
                    <ul className="list-disc pl-5 space-y-1 text-slate-600">
                      <li>A physically damaged or broken item</li>
                      <li>A defective or non-working product</li>
                      <li>A wrong item, size, or model delivered</li>
                      <li>Quality issues or missing parts/accessories</li>
                    </ul>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-extrabold text-slate-900">2. Return Approval &amp; Pickup</h4>
                    <p>
                      Once submitted, your order status updates to <strong>Return Requested</strong>. Our Admin support
                      team reviews and approves valid requests promptly, after which reverse pickup or replacement
                      dispatch is scheduled. Items should be returned in original packaging with tags intact.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-extrabold text-slate-900">3. Refund Timeline (5–7 Business Days)</h4>
                    <p>
                      Upon approval and pickup verification, refunds for prepaid Razorpay orders are processed directly
                      back to your <strong>original payment method within 5–7 business days</strong>. For Cash on
                      Delivery (COD) orders, refunds are issued to your verified UPI ID or bank account within 5–7
                      business days.
                    </p>
                  </div>
                </>
              )}

              {activeLegalPolicy === 'contact' && (
                <>
                  <p>
                    Need help with an order, live tracking, 7-day return/refund, or seller onboarding? Reach out to the{' '}
                    <strong>Smart Basket Customer Support</strong> team directly:
                  </p>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                      <div className="flex items-center gap-2 text-[#2874F0] font-extrabold text-xs uppercase tracking-wide">
                        <i className="fa-solid fa-envelope"></i>
                        <span>Support Email</span>
                      </div>
                      <p className="font-mono font-bold text-slate-900 text-xs sm:text-sm break-all">
                        sabreensheikh545@gmail.com
                      </p>
                      <div className="pt-1 flex items-center gap-2">
                        <a
                          href="mailto:sabreensheikh545@gmail.com"
                          className="px-3 py-1.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
                        >
                          Email Support
                        </a>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              if (navigator.clipboard) {
                                await navigator.clipboard.writeText('sabreensheikh545@gmail.com');
                              }
                              setSupportEmailCopied(true);
                              window.setTimeout(() => setSupportEmailCopied(false), 2000);
                            } catch {
                              setSupportEmailCopied(true);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-100 transition"
                        >
                          {supportEmailCopied ? 'Copied!' : 'Copy Email'}
                        </button>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                      <div className="flex items-center gap-2 text-[#2E7D32] font-extrabold text-xs uppercase tracking-wide">
                        <i className="fa-solid fa-clock"></i>
                        <span>Support Hours</span>
                      </div>
                      <p className="font-bold text-slate-900 text-sm">9:00 AM – 8:00 PM IST</p>
                      <p className="text-xs text-slate-500">Monday to Sunday (All Days)</p>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-200/80 space-y-1.5">
                    <div className="flex items-center gap-2 text-[#2874F0] font-extrabold text-xs uppercase tracking-wide">
                      <i className="fa-solid fa-location-dot"></i>
                      <span>Registered Support &amp; Dispatch Location</span>
                    </div>
                    <p className="font-bold text-slate-900 text-sm">Smart Basket Customer Care &amp; Fulfillment Desk</p>
                    <p className="text-xs sm:text-sm text-slate-700">
                      Main Fulfillment Hub · Your City &amp; Local Delivery Zones
                    </p>
                  </div>
                </>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between shrink-0 pb-safe-4">
              <span className="text-[11px] font-semibold text-slate-500">
                Smart Basket · Your City &amp; Local Delivery Zones
              </span>
              <button
                type="button"
                onClick={() => setActiveLegalPolicy(null)}
                className="px-4 py-2 rounded-xl bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Multiple Saved Delivery Addresses Book Modal */}
      <AddressBookModal
        open={addressBookOpen}
        onClose={() => setAddressBookOpen(false)}
        addresses={savedAddresses}
        selectedAddressId={selectedAddressId}
        defaultName={currentUser?.name || checkoutName}
        defaultPhone={currentUser?.phone || checkoutPhone}
        serviceablePincodes={extraServiceablePincodes}
        blockedPincodes={securitySettings.blockedPincodes}
        onSaveAddresses={handleSaveAddressBook}
        onSelectAddress={applySelectedSavedAddress}
        mode={addressBookMode}
      />

      {/* Account Deletion Compliance Request Modal */}
      {deleteAccountModalOpen && currentUser && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !deleteAccountBusy && setDeleteAccountModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-rose-600 text-white flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold">Request Account Deletion</h2>
                <p className="text-[11px] text-rose-100 mt-0.5">
                  Personal data removal with legal &amp; tax compliance notice
                </p>
              </div>
              <button
                type="button"
                disabled={deleteAccountBusy}
                onClick={() => setDeleteAccountModalOpen(false)}
                aria-label="Close account deletion modal"
                className="w-9 h-9 rounded-lg hover:bg-white/15 flex items-center justify-center text-white"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleRequestAccountDeletion} className="p-5 space-y-4">
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5 leading-relaxed">
                <p className="font-bold flex items-center gap-1.5">
                  <i className="fa-solid fa-scale-balanced text-amber-700"></i>
                  <span>Important Legal &amp; Tax Retention Notice</span>
                </p>
                <p>
                  Once processed, your saved addresses, preferences, and personal profile data will be removed or anonymized. However, <strong>completed orders, Razorpay/COD payment transactions, refunds, and GST/tax invoices</strong> are retained strictly as required under Indian tax, accounting, and e-commerce regulations.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Reason for leaving (optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={deleteAccountReason}
                  onChange={(e) => setDeleteAccountReason(e.target.value)}
                  placeholder="Tell us why you are requesting account deletion..."
                  className="w-full p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteAccountConfirmed}
                  onChange={(e) => setDeleteAccountConfirmed(e.target.checked)}
                  required
                  className="mt-0.5 w-4 h-4 accent-rose-600 rounded shrink-0"
                />
                <span>
                  I understand that completed financial, order, and tax records will be retained for legal compliance while my personal profile is scheduled for deletion.
                </span>
              </label>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={deleteAccountBusy}
                  onClick={() => setDeleteAccountModalOpen(false)}
                  className="flex-1 h-10 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deleteAccountBusy || !deleteAccountConfirmed}
                  className="flex-1 h-10 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition disabled:opacity-60"
                >
                  {deleteAccountBusy ? 'Submitting...' : 'Submit Deletion Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Verified Purchase Review Modal (Delivered Orders Only) */}
      <VerifiedReviewModal
        open={Boolean(reviewModalTarget)}
        product={reviewModalTarget?.product || null}
        order={reviewModalTarget?.order || null}
        existingReview={reviewModalTarget?.existing || null}
        lang={lang}
        onClose={() => setReviewModalTarget(null)}
        onSubmit={handleSubmitVerifiedReview}
      />

      {/* Printable Tax Invoice / Retail Bill of Supply Modal */}
      <CustomerInvoiceModal
        order={invoiceModalOrder}
        currentUser={currentUser}
        products={products}
        categories={categories}
        storeSettings={storeSettings}
        publicSellers={publicSellers}
        onClose={() => setInvoiceModalOrder(null)}
      />

      {/* Floating Compare Products Bar */}
      {compareProducts.length > 0 && page !== 'checkout' && (
        <div className="fixed bottom-[calc(4rem+var(--sb-safe-bottom))] md:bottom-5 left-1/2 -translate-x-1/2 z-[80] w-[calc(100%-1.5rem)] max-w-md bg-slate-900 text-white rounded-2xl shadow-2xl border border-slate-700 px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex -space-x-2 shrink-0">
              {compareProducts.slice(0, 4).map((cp) => (
                <img
                  key={`cmp-bar-${cp.id}`}
                  src={cp.image}
                  alt={cp.name}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border-2 border-slate-900 bg-white"
                />
              ))}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold truncate">
                Compare ({compareProducts.length}/4)
              </p>
              <p className="text-[10px] text-slate-300 truncate">
                Side-by-side price &amp; specs
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setCompareModalOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold transition"
            >
              Compare Now
            </button>
            <button
              type="button"
              onClick={() => setCompareIds([])}
              aria-label="Clear compare list"
              className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center text-xs"
            >
              <i className="fa-solid fa-xmark"></i>
            </button>
          </div>
        </div>
      )}

      {/* Side-by-Side Product Comparison Modal */}
      <CompareProductsModal
        open={compareModalOpen}
        products={compareProducts}
        categories={categories}
        productReviewStats={productReviewStats}
        onClose={() => setCompareModalOpen(false)}
        onRemove={(productId) =>
          setCompareIds((prev) => prev.filter((id) => id !== productId))
        }
        onClearAll={() => {
          setCompareIds([]);
          setCompareModalOpen(false);
        }}
        onAddToCart={(prod) => {
          addToCart(prod, 1, false);
        }}
        onOpenProduct={openProductDetail}
      />

      {/* Customer Help Center & Support Tickets Modal */}
      <HelpCenterModal
        open={helpCenterOpen}
        onClose={() => setHelpCenterOpen(false)}
        currentUser={currentUser}
        orders={userOrders}
        tickets={customerTickets}
        initialOrderId={helpCenterOrderId}
        onTicketCreated={(ticket) => {
          setCustomerTickets((prev) => [ticket, ...prev.filter((t) => t.id !== ticket.id)]);
          showRiderToast(
            `Ticket ${ticket.ticketNumber} submitted to Smart Basket Help Desk.`,
            'success'
          );
        }}
        onRequireLogin={() => {
          setHelpCenterOpen(false);
          setPage('login');
        }}
      />

      {/* Modular Customer Help & Support (Searchable FAQs, Secure Ticket Creation & Private Tracker) */}
      <SupportTicketModule
        role="customer"
        isModal
        open={supportModuleOpen}
        onClose={() => setSupportModuleOpen(false)}
        currentUser={currentUser}
        orders={userOrders}
        storeSettings={storeSettings}
        onRequireLogin={() => {
          setSupportModuleOpen(false);
          setPage('login');
        }}
        onNotify={showRiderToast}
      />

      {/* Real-Time Customer-Admin Live Chat & WhatsApp Support Modal */}
      <LiveSupportChatModal
        open={liveChatOpen}
        onClose={() => setLiveChatOpen(false)}
        user={currentUser}
        orders={userOrders}
        storeSettings={storeSettings}
        lang={lang}
        onRequireLogin={() => {
          setLiveChatOpen(false);
          setPage('login');
        }}
      />

      {/* Smart Basket AI Shopping Assistant (Strictly Grounded on Real Firestore Products) */}
      <AiShoppingAssistant
        open={aiAssistantOpen}
        onClose={() => setAiAssistantOpen(false)}
        products={publicProducts}
        categories={categories}
        lang={lang}
        onSelectProduct={(prod) => {
          setAiAssistantOpen(false);
          openProductDetail(prod);
        }}
        onAddToCart={(prod) => {
          addToCart(prod, 1, false);
        }}
      />

      {/* Account Two-Factor Authentication (2FA) Verification Modal */}
      <TwoFactorModal
        open={Boolean(twoFactorPrompt)}
        uid={currentUser?.uid || auth.currentUser?.uid || ''}
        email={currentUser?.email || auth.currentUser?.email || ''}
        purpose="account_security"
        title={twoFactorPrompt?.title || 'Account Security Verification (2FA)'}
        subtitle={twoFactorPrompt?.subtitle}
        onVerified={() => {
          const cb = twoFactorPrompt?.onVerified;
          setTwoFactorPrompt(null);
          cb?.();
        }}
        onCancel={() => setTwoFactorPrompt(null)}
      />

    </div>
  );
}

