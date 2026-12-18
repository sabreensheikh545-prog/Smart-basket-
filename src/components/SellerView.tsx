import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  updateProfile,
} from 'firebase/auth';
import { auth, getFirebaseAuthErrorMessage, googleProvider } from '../firebase';
import {
  deleteProductFirestore,
  filterOrderForSeller,
  getSellerProfileFirestore,
  registerOrUpdateSellerFirestore,
  requestSellerPayoutFirestore,
  saveProductFirestore,
  subscribeProductReviewsFirestore,
  subscribeSecuritySettingsFirestore,
  subscribeSellerOrdersFirestore,
  subscribeSellerPayoutRequestsFirestore,
  subscribeSellerProfileFirestore,
  subscribeStoreSettingsFirestore,
  subscribeUserNotificationsFirestore,
  syncUserProfileFirestore,
  updateOrderStatusFirestore,
  updateOrderTrackingFirestore,
} from '../services/firestoreService';
import {
  ASSETS,
  IMAGE_CHOICES,
  deleteProductLocal,
  getBootstrapData,
  getSellerByEmailOrUidLocal,
  getStoreSettingsLocal,
  saveProductLocal,
  setStoredCurrentSeller,
  syncFirebaseCustomerLocal,
} from '../store/localStore';
import {
  AppNotification,
  COURIER_PARTNERS,
  Category,
  DEFAULT_SELLER_COMMISSION_PERCENT,
  DEFAULT_STORE_SETTINGS,
  LOW_STOCK_THRESHOLD,
  Order,
  OrderStatus,
  PayoutRequest,
  Product,
  ProductReview,
  ReturnPolicyType,
  SELLER_REJECT_ORDER_REASONS,
  SellerProfile,
  StoreSettings,
  User,
  buildWhatsAppOrderShareUrl,
  calculateSellerEarnings,
  calculateSellerFinanceLedger,
  calculateSellerOrderCommission,
  formatINR,
  formatVariantSpecString,
  getCourierTrackingUrl,
  getDiscountPercent,
  getEffectiveMrp,
  getEffectiveProductApprovalStatus,
  getOrderStatusLabel,
  normalizeOrderStatus,
  normalizeSellerStatus,
  parseVariantSpecString,
  sanitizeCommissionPercent,
} from '../types';
import {
  EmailVerificationField,
  IndianMobileField,
  IndianPincodeField,
  MobileAvailabilityState,
} from './IndianVerificationFields';
import { RETURN_POLICY_OPTIONS } from '../services/returnPolicyService';
import { NotificationBell } from './NotificationBell';
import { TaxInvoiceModal } from './TaxInvoiceModal';
import { TwoFactorModal } from './TwoFactorModal';
import { SellerPerformanceCards } from './SellerPerformanceCards';
import { BecomeSellerLanding } from './BecomeSellerLanding';
import { SellerRegistrationForm } from './SellerRegistrationForm';
import { SellerApplicationStatusTracker } from './SellerApplicationStatusTracker';
import { SellerEarningsPanel } from './SellerEarningsPanel';
import {
  SellerOrdersPanel,
  getCustomerAreaForSeller,
  getOrderTimelineEntries,
  getSellerOrderDisplayStatus,
  getSellerOrderFinancials,
  getSellerOrderTabBucket,
  maskCustomerPhoneForSeller,
} from './SellerOrdersPanel';
import { SellerReturnsPanel } from './SellerReturnsPanel';
import { UserPrivacyDeletionCard } from './FraudAndPrivacyModule';
import {
  PincodeLookupResult,
  isValidIndianMobile,
  isValidIndianPincodeFormat,
} from '../utils/indianKycValidation';
import { exportOrdersToCsv } from '../utils/csvExport';

type SellerTab = 'dashboard' | 'products' | 'orders' | 'returns' | 'earnings' | 'order_detail' | 'profile';

const SELLER_FULFILLMENT_STATUS_OPTIONS: { value: OrderStatus; label: string }[] = [
  { value: 'Confirmed', label: 'Accepted' },
  { value: 'Processing', label: 'Processing' },
  { value: 'Packed', label: 'Ready for Pickup (Packed)' },
  { value: 'Shipped', label: 'Shipped / Dispatched' },
];

const SELLER_ALLOWED_STATUS_SET = new Set<OrderStatus>([
  'Confirmed',
  'Processing',
  'Packed',
  'Shipped',
]);

function getSellerMaskedPaymentLabel(ord: Order): { label: string; isPrepaid: boolean } {
  const rawMethod = (ord.paymentMethod || '').toLowerCase();
  const isPrepaid =
    ord.paymentStatus === 'PAID' ||
    rawMethod.includes('online') ||
    rawMethod.includes('razorpay') ||
    rawMethod.includes('prepaid') ||
    rawMethod.includes('upi') ||
    rawMethod.includes('card');
  return isPrepaid
    ? { label: 'Prepaid Online (Token Masked)', isPrepaid: true }
    : { label: 'Cash on Delivery (COD)', isPrepaid: false };
}

function compressImageFileToDataUrl(file: File, maxDimension = 500, quality = 0.7): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file.'));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width || maxDimension;
        const srcH = img.naturalHeight || img.height || maxDimension;
        const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Unable to process image in this browser.'));
          return;
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, targetW, targetH);

        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to compress image.'));
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read the selected image file.'));
    };

    img.src = objectUrl;
  });
}

interface Props {
  currentUser: User | null;
  categories: Category[];
  products: Product[];
  allReviews?: ProductReview[];
  onUserSignedIn: (user: User) => void;
  onRefresh: () => void;
  onExitSeller: () => void;
  onSellerDashboardReady?: (ready: boolean) => void;
  showLoader: (text?: string) => void;
  hideLoader: () => void;
  showModal: (opts: {
    title: string;
    message: string;
    type?: 'info' | 'success' | 'error';
    onConfirm?: () => void;
    confirmText?: string;
  }) => void;
}

export const SellerView: React.FC<Props> = ({
  currentUser,
  categories,
  products,
  allReviews,
  onUserSignedIn,
  onRefresh,
  onExitSeller,
  onSellerDashboardReady,
  showLoader,
  hideLoader,
  showModal,
}) => {
  const [sellerProfile, setSellerProfile] = useState<SellerProfile | null>(() =>
    getSellerByEmailOrUidLocal(currentUser?.email, currentUser?.uid)
  );
  const [loadingProfile, setLoadingProfile] = useState<boolean>(Boolean(currentUser));
  const [onboardingStep, setOnboardingStep] = useState<'landing' | 'auth' | 'form'>('landing');
  const [isResubmittingApplication, setIsResubmittingApplication] = useState(false);
  const [showApprovedWelcomeTracker, setShowApprovedWelcomeTracker] = useState(false);
  const prevSellerStatusRef = useRef<string | null>(null);
  const sellerActionLockRef = useRef(false);
  const [sellerTab, setSellerTab] = useState<SellerTab>('dashboard');
  const [pendingReturnsCount, setPendingReturnsCount] = useState<number>(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sellerOrders, setSellerOrders] = useState<Order[]>([]);
  const [fallbackReviews, setFallbackReviews] = useState<ProductReview[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [trackingModalOrder, setTrackingModalOrder] = useState<Order | null>(null);
  const [invoiceModalOrder, setInvoiceModalOrder] = useState<Order | null>(null);
  const [orderStatusDraft, setOrderStatusDraft] = useState<OrderStatus>('Confirmed');
  const [trackingCourierDraft, setTrackingCourierDraft] = useState<string>('Delhivery');
  const [trackingIdDraft, setTrackingIdDraft] = useState<string>('');
  const [trackingUrlDraft, setTrackingUrlDraft] = useState<string>('');
  const [trackingNoteDraft, setTrackingNoteDraft] = useState<string>('');
  const [busyOrderIds, setBusyOrderIds] = useState<Record<number, boolean>>({});
  const busyOrderIdsRef = useRef<Set<number>>(new Set());
  const [detailRejectOpen, setDetailRejectOpen] = useState(false);
  const [detailRejectReason, setDetailRejectReason] = useState('');
  const [detailRejectError, setDetailRejectError] = useState('');

  // Guest Seller Auth Form
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authName, setAuthName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  // Seller Registration / KYC & Store Profile Form
  const [storeName, setStoreName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [sellerPhone, setSellerPhone] = useState('');
  const [sellerMobileStatus, setSellerMobileStatus] = useState<MobileAvailabilityState>({
    validFormat: false,
    checking: false,
    available: false,
  });
  const [verifiedSellerEmail, setVerifiedSellerEmail] = useState<string | null>(null);
  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupPincode, setPickupPincode] = useState('110039');
  const [sellerPostOffice, setSellerPostOffice] = useState('');
  const [sellerPincodeResult, setSellerPincodeResult] = useState<PincodeLookupResult | null>(null);
  const [gstOrPan, setGstOrPan] = useState('');
  const [idProofPhoto, setIdProofPhoto] = useState('');
  const [idProofLabel, setIdProofLabel] = useState('');
  const [idProofUploading, setIdProofUploading] = useState(false);
  const [payoutAccount, setPayoutAccount] = useState('');
  const [regError, setRegError] = useState('');
  const [sellerNotifications, setSellerNotifications] = useState<AppNotification[]>([]);
  const [productsFilter, setProductsFilter] = useState<'all' | 'low_stock'>('all');
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(
    () => getStoreSettingsLocal() || DEFAULT_STORE_SETTINGS
  );
  const [sellerPayoutRequests, setSellerPayoutRequests] = useState<PayoutRequest[]>([]);
  const [payoutAmountDraft, setPayoutAmountDraft] = useState<string>('');
  const [walletHistoryTab, setWalletHistoryTab] = useState<'all' | 'orders' | 'payouts'>('all');

  // Product Modal State (Seller's own products only)
  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [editingProd, setEditingProd] = useState<Product | null>(null);
  const [prodCatId, setProdCatId] = useState<number>(categories[0]?.id || 1);
  const [prodName, setProdName] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodVariantsSpec, setProdVariantsSpec] = useState('');
  const [prodHighlightsSpec, setProdHighlightsSpec] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodMrp, setProdMrp] = useState('');
  const [prodStock, setProdStock] = useState('15');
  const [prodReturnPolicyType, setProdReturnPolicyType] = useState<ReturnPolicyType | ''>('');
  const [prodReturnWindowDays, setProdReturnWindowDays] = useState('');
  const [prodImages, setProdImages] = useState<string[]>([ASSETS.smartphone]);
  const [prodImageUrlInput, setProdImageUrlInput] = useState('');
  const [imageCompressing, setImageCompressing] = useState(false);
  const [imageUploadError, setImageUploadError] = useState('');

  // Hydrate & live-sync seller profile whenever currentUser changes
  useEffect(() => {
    let active = true;
    if (!currentUser) {
      setSellerProfile(null);
      setSellerNotifications([]);
      setLoadingProfile(false);
      return;
    }

    setLoadingProfile(true);
    setOwnerName(currentUser.name || '');
    setSellerPhone((currentUser.phone || '').replace(/\D/g, '').slice(-10));
    const currentEmailLower = (currentUser.email || '').trim().toLowerCase();
    if (
      auth.currentUser?.email?.trim().toLowerCase() === currentEmailLower &&
      auth.currentUser.emailVerified
    ) {
      setVerifiedSellerEmail(currentEmailLower);
    } else {
      setVerifiedSellerEmail(null);
    }
    setPickupAddress(currentUser.address || '');
    const pinFromAddr = (currentUser.address || '').match(/\b\d{6}\b/)?.[0] || '110039';
    setPickupPincode(pinFromAddr);

    const activeUid = currentUser.uid || auth.currentUser?.uid;
    const applyFoundProfile = (found: SellerProfile | null) => {
      if (!active) return;
      const nextStatus = found ? normalizeSellerStatus(found.status) : null;
      if (
        prevSellerStatusRef.current &&
        prevSellerStatusRef.current !== 'approved' &&
        nextStatus === 'approved'
      ) {
        setShowApprovedWelcomeTracker(true);
        setIsResubmittingApplication(false);
      } else if (nextStatus && nextStatus !== 'approved') {
        setShowApprovedWelcomeTracker(false);
      }
      prevSellerStatusRef.current = nextStatus;

      setSellerProfile(found);
      if (found) {
        setStoreName(found.storeName);
        setOwnerName(found.ownerName);
        const existingDigits = (found.phone || '').replace(/\D/g, '').slice(-10);
        setSellerPhone(existingDigits);
        if (found.email) {
          setVerifiedSellerEmail(found.email.trim().toLowerCase());
        }
        setPickupAddress(found.pickupAddress);
        const resolvedPin =
          found.pickupPincode || found.pickupAddress.match(/\b\d{6}\b/)?.[0] || '110039';
        setPickupPincode(resolvedPin);
        setGstOrPan(found.gstOrPan || '');
        setIdProofPhoto(found.idProofPhoto || '');
        setIdProofLabel(found.idProofLabel || '');
        setPayoutAccount(found.payoutAccount || '');
      }
    };

    getSellerProfileFirestore(activeUid, currentUser.email)
      .then((found) => {
        applyFoundProfile(found);
      })
      .finally(() => {
        if (active) setLoadingProfile(false);
      });

    const unsubProfile = subscribeSellerProfileFirestore(
      activeUid,
      currentUser.email,
      (liveFound) => {
        if (liveFound) {
          applyFoundProfile(liveFound);
        }
      }
    );

    const unsubNotifs = activeUid
      ? subscribeUserNotificationsFirestore(activeUid, (list) => {
          if (active) setSellerNotifications(list);
        })
      : () => {};

    const unsubPayouts = subscribeSellerPayoutRequestsFirestore(
      activeUid || '',
      currentUser.email,
      (reqs) => {
        if (active) setSellerPayoutRequests(reqs);
      }
    );

    const unsubStoreSettings = subscribeStoreSettingsFirestore((settings) => {
      if (active) setStoreSettings(settings);
    });

    return () => {
      active = false;
      unsubProfile();
      unsubNotifs();
      unsubPayouts();
      unsubStoreSettings();
    };
  }, [currentUser]);

  useEffect(() => {
    const normStatus = sellerProfile ? normalizeSellerStatus(sellerProfile.status) : null;
    const isDashboardActive = Boolean(
      currentUser &&
        !loadingProfile &&
        sellerProfile &&
        normStatus === 'approved' &&
        !showApprovedWelcomeTracker
    );
    onSellerDashboardReady?.(isDashboardActive);
  }, [currentUser, loadingProfile, sellerProfile, showApprovedWelcomeTracker, onSellerDashboardReady]);

  // Strict ownership check for seller's own products ONLY
  const isOwnProduct = (prod: Product, profile: SellerProfile | null): boolean => {
    if (!profile) return false;
    const sEmail = profile.email.trim().toLowerCase();
    const sId = (profile.uid || profile.id || '').trim();
    if (prod.sellerEmail && sEmail && prod.sellerEmail.trim().toLowerCase() === sEmail) return true;
    if (prod.sellerId && sId && prod.sellerId.trim() === sId) return true;
    return false;
  };

  const myProducts = useMemo(() => {
    if (!sellerProfile) return [];
    return products.filter((p) => isOwnProduct(p, sellerProfile));
  }, [products, sellerProfile]);

  const lowStockProducts = useMemo(
    () => myProducts.filter((p) => p.stock < LOW_STOCK_THRESHOLD),
    [myProducts]
  );

  const myProductIdsKey = useMemo(
    () =>
      myProducts
        .map((p) => p.id)
        .sort((a, b) => a - b)
        .join(','),
    [myProducts]
  );

  // Subscribe ONLY to orders containing this seller's own products
  useEffect(() => {
    if (!sellerProfile) {
      setSellerOrders([]);
      return;
    }

    const sellerId = sellerProfile.uid || sellerProfile.id;
    const sellerEmail = sellerProfile.email.trim().toLowerCase();
    const prodIds = myProductIdsKey ? myProductIdsKey.split(',').map(Number) : [];
    const prodIdSet = new Set(prodIds);

    const loadLocalFallbackOrders = () => {
      const localOrders = getBootstrapData().orders;
      const scoped: Order[] = [];
      localOrders.forEach((ord) => {
        const filtered = filterOrderForSeller(ord, sellerId, sellerEmail, prodIdSet);
        if (filtered) scoped.push(filtered);
      });
      scoped.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setSellerOrders(scoped);
    };

    const unsub = subscribeSellerOrdersFirestore(
      sellerId,
      sellerEmail,
      prodIds,
      (list) => {
        setSellerOrders(list);
      },
      () => {
        // Fallback to locally scoped orders if Firestore index or rules block the query
        loadLocalFallbackOrders();
      }
    );

    return () => {
      unsub();
    };
  }, [sellerProfile, myProductIdsKey]);

  // Subscribe to live Firestore product reviews only if parent did not pass allReviews
  useEffect(() => {
    if (allReviews !== undefined) return;
    const unsub = subscribeProductReviewsFirestore((list) => {
      setFallbackReviews(list);
    });
    return () => unsub();
  }, [allReviews]);

  const sellerReviews = useMemo(() => {
    const source = allReviews ?? fallbackReviews;
    if (myProducts.length === 0 || source.length === 0) return [];
    const prodIdSet = new Set(myProducts.map((p) => p.id));
    const prodDocIdSet = new Set(myProducts.map((p) => p.docId).filter(Boolean) as string[]);
    return source.filter(
      (rev) =>
        prodIdSet.has(rev.productId) ||
        (Boolean(rev.productDocId) && prodDocIdSet.has(rev.productDocId as string))
    );
  }, [allReviews, fallbackReviews, myProducts]);

  // Real-time Seller Finance Ledger (category-wise commission + deduplicated refund adjustments)
  const sellerFinanceLedger = useMemo(
    () =>
      calculateSellerFinanceLedger({
        orders: sellerOrders,
        products: myProducts.length > 0 ? myProducts : products,
        categories,
        seller: sellerProfile,
        storeSettings,
        payoutRequests: sellerPayoutRequests,
      }),
    [sellerOrders, myProducts, products, categories, sellerProfile, storeSettings, sellerPayoutRequests]
  );

  // Guest seller login / signup via Firebase Auth
  const handleSellerAccountAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authBusy) return;
    const email = authEmail.trim();
    if (!email || !email.includes('@')) {
      setAuthError('Please enter a valid email address.');
      return;
    }
    if (authPassword.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }
    if (authMode === 'signup') {
      const digits = authPhone.replace(/\D/g, '');
      if (authName.trim().length < 2) {
        setAuthError('Please enter your full name.');
        return;
      }
      if (!isValidIndianMobile(digits)) {
        setAuthError('Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.');
        return;
      }
    }

    setAuthError('');
    setAuthBusy(true);
    showLoader(authMode === 'login' ? 'Signing in to Seller Hub...' : 'Creating Seller Account...');

    try {
      const cred =
        authMode === 'login'
          ? await signInWithEmailAndPassword(auth, email, authPassword)
          : await createUserWithEmailAndPassword(auth, email, authPassword);

      if (authMode === 'signup' && authName.trim()) {
        await updateProfile(cred.user, { displayName: authName.trim() }).catch(() => {});
      }

      const cleanDigits = authPhone.replace(/\D/g, '');
      const fsRes = await syncUserProfileFirestore({
        uid: cred.user.uid,
        name: authMode === 'signup' ? authName.trim() : cred.user.displayName || undefined,
        email: cred.user.email || email,
        phone: authMode === 'signup' ? cleanDigits : cred.user.phoneNumber || undefined,
      });

      if (!fsRes.success && fsRes.message.includes('suspended')) {
        setAuthError(fsRes.message);
        return;
      }

      const localRes = syncFirebaseCustomerLocal({
        uid: cred.user.uid,
        docId: cred.user.uid,
        name: fsRes.user?.name || (authMode === 'signup' ? authName.trim() : cred.user.displayName || undefined),
        email: cred.user.email || email,
        phone: fsRes.user?.phone || cleanDigits || cred.user.phoneNumber || undefined,
        address: fsRes.user?.address,
        role: fsRes.user?.role,
        isSeller: fsRes.user?.isSeller,
        sellerStoreName: fsRes.user?.sellerStoreName,
      });

      if (localRes.success && localRes.user) {
        setAuthPassword('');
        onUserSignedIn(localRes.user);
      } else {
        setAuthError(localRes.message || 'Unable to sign in.');
      }
    } catch (err) {
      setAuthError(getFirebaseAuthErrorMessage(err));
    } finally {
      hideLoader();
      setAuthBusy(false);
    }
  };

  const handleSellerGoogleSignIn = async () => {
    if (authBusy) return;
    setAuthError('');
    setAuthBusy(true);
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
      const localRes = syncFirebaseCustomerLocal({
        uid: cred.user.uid,
        docId: cred.user.uid,
        name: fsRes.user?.name || cred.user.displayName || undefined,
        email,
        phone: fsRes.user?.phone || cred.user.phoneNumber || undefined,
        address: fsRes.user?.address,
        role: fsRes.user?.role,
        isSeller: fsRes.user?.isSeller,
        sellerStoreName: fsRes.user?.sellerStoreName,
      });
      if (localRes.success && localRes.user) {
        onUserSignedIn(localRes.user);
      }
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/cancelled-popup-request'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setAuthError(getFirebaseAuthErrorMessage(redirectErr));
        }
      } else {
        setAuthError(getFirebaseAuthErrorMessage(err));
      }
    } finally {
      hideLoader();
      setAuthBusy(false);
    }
  };

  const cleanSellerPhoneDigits = sellerPhone.replace(/\D/g, '').slice(0, 10);
  const cleanSellerEmail = (currentUser?.email || '').trim().toLowerCase();
  const isSellerEmailVerified = Boolean(
    verifiedSellerEmail &&
      verifiedSellerEmail.toLowerCase() === cleanSellerEmail &&
      cleanSellerEmail.includes('@')
  );
  const isSellerMobileAvailable = Boolean(
    isValidIndianMobile(cleanSellerPhoneDigits) &&
      !sellerMobileStatus.checking &&
      sellerMobileStatus.available
  );
  const isSellerPincodeVerified = Boolean(sellerPincodeResult?.valid);
  const canSubmitSellerForm =
    storeName.trim().length >= 2 &&
    ownerName.trim().length >= 2 &&
    isSellerEmailVerified &&
    isSellerMobileAvailable &&
    pickupAddress.trim().length >= 5 &&
    isSellerPincodeVerified &&
    payoutAccount.trim().length >= 3;

  const handleIdProofUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRegError('');
    setIdProofUploading(true);
    try {
      const compressed = await compressImageFileToDataUrl(file, 720, 0.72);
      setIdProofPhoto(compressed);
      setIdProofLabel(file.name.slice(0, 60));
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Unable to process ID proof image.');
    } finally {
      setIdProofUploading(false);
    }
  };

  const handleSellerRegistrationOrUpdate = async (e: React.FormEvent, isProfileUpdate = false) => {
    e.preventDefault();
    if (!currentUser) return;
    setRegError('');

    const cleanPhone = sellerPhone.replace(/\D/g, '').slice(0, 10);
    const cleanPin = pickupPincode.replace(/\D/g, '').slice(0, 6);

    if (!isSellerEmailVerified) {
      setRegError('Please verify your Email Address via Firebase verification link before submitting.');
      return;
    }
    if (!isValidIndianMobile(cleanPhone)) {
      setRegError('Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.');
      return;
    }
    if (!isSellerMobileAvailable) {
      setRegError(
        sellerMobileStatus.error || 'This mobile number is already registered or still being checked.'
      );
      return;
    }
    if (!isValidIndianPincodeFormat(cleanPin) || !sellerPincodeResult?.valid) {
      setRegError('Please enter a valid 6-digit Indian Pincode verified via India Post.');
      return;
    }

    const baseAddress = pickupAddress.trim();
    const postOfficeLabel = sellerPostOffice || sellerPincodeResult.postOffice || '';
    const districtState = [sellerPincodeResult.district, sellerPincodeResult.state]
      .filter(Boolean)
      .join(', ');
    const enrichedPickupAddress =
      districtState && !baseAddress.toLowerCase().includes((sellerPincodeResult.district || '').toLowerCase())
        ? `${baseAddress}, ${postOfficeLabel ? `${postOfficeLabel}, ` : ''}${districtState}`
        : baseAddress;

    const wasRejected = sellerProfile ? normalizeSellerStatus(sellerProfile.status) === 'rejected' : false;
    if (sellerActionLockRef.current) return;
    sellerActionLockRef.current = true;
    showLoader(isProfileUpdate ? 'Saving store & KYC profile...' : 'Submitting seller KYC registration...');
    try {
      const res = await registerOrUpdateSellerFirestore({
        uid: currentUser.uid || auth.currentUser?.uid || String(currentUser.id),
        email: currentUser.email,
        storeName,
        ownerName,
        phone: cleanPhone,
        gstOrPan,
        idProofPhoto,
        idProofLabel: idProofPhoto ? idProofLabel || 'Uploaded ID Proof' : '',
        pickupAddress: enrichedPickupAddress,
        pickupPincode: cleanPin,
        payoutAccount,
      });

      if (res.success && res.seller) {
        const normalizedStatus = normalizeSellerStatus(res.seller.status);
        setSellerProfile({ ...res.seller, status: normalizedStatus });
        onRefresh();
        showModal({
          title: wasRejected
            ? 'Application Resubmitted'
            : isProfileUpdate
            ? 'Store & KYC Updated'
            : 'Seller Application Submitted',
          message: wasRejected
            ? `${res.seller.storeName} details have been updated and resubmitted to Master Admin for approval.`
            : isProfileUpdate
            ? 'Your seller store, optional KYC, and Bank/UPI payout details have been updated.'
            : normalizedStatus === 'approved'
            ? `${res.seller.storeName} is approved and live! You can list your products now.`
            : `${res.seller.storeName} has been saved with status "Pending Approval". Active product listing will unlock once Master Admin approves your store.`,
          type: 'success',
        });
      } else {
        setRegError(res.message);
      }
    } finally {
      hideLoader();
      sellerActionLockRef.current = false;
    }
  };

  const [requireSellerPayout2FA, setRequireSellerPayout2FA] = useState(true);
  const [pendingPayout2FA, setPendingPayout2FA] = useState<{
    amount: number;
    destination: string;
  } | null>(null);

  useEffect(() => {
    const unsub = subscribeSecuritySettingsFirestore((sec) => {
      setRequireSellerPayout2FA(sec.requireSellerPayout2FA !== false);
    });
    return () => unsub();
  }, []);

  const executeSellerPayoutRequest = async (requestedAmount: number, savedDestination: string) => {
    if (!sellerProfile || sellerActionLockRef.current) return;
    sellerActionLockRef.current = true;
    showLoader('Recording payout request...');
    try {
      const res = await requestSellerPayoutFirestore(sellerProfile, requestedAmount, savedDestination);
      if (res.success && res.seller) {
        setSellerProfile({ ...res.seller, status: normalizeSellerStatus(res.seller.status) });
        setPayoutAmountDraft('');
        onRefresh();
        showModal({
          title: 'Payout Requested',
          message: res.message,
          type: 'success',
        });
      } else {
        showModal({
          title: 'Payout Error',
          message: res.message,
          type: 'error',
        });
      }
    } finally {
      hideLoader();
      sellerActionLockRef.current = false;
    }
  };

  const handleRequestSellerPayout = (
    requestedAmount: number,
    maxWithdrawableBalance: number,
    activeCommissionPercent: number
  ) => {
    if (!sellerProfile) return;
    const savedDestination = (sellerProfile.payoutAccount || payoutAccount || '').trim();
    if (savedDestination.length < 3) {
      showModal({
        title: 'Add Bank Account / UPI ID',
        message: 'Please save your Bank Account or UPI ID in Store Profile before requesting a payout.',
        type: 'info',
        confirmText: 'Go to Store Profile',
        onConfirm: () => setSellerTab('profile'),
      });
      return;
    }
    if (maxWithdrawableBalance <= 0) {
      showModal({
        title: 'No Available Balance',
        message: `Payouts unlock only from Delivered orders (after ${activeCommissionPercent}% platform commission).`,
        type: 'info',
      });
      return;
    }
    const cleanRequested = Math.round((Number(requestedAmount) || 0) * 100) / 100;
    if (!Number.isFinite(cleanRequested) || cleanRequested <= 0) {
      showModal({
        title: 'Invalid Payout Amount',
        message: 'Enter a positive withdrawal amount to request payout.',
        type: 'error',
      });
      return;
    }
    if (cleanRequested > maxWithdrawableBalance + 0.01) {
      showModal({
        title: 'Amount Exceeds Available Balance',
        message: `You can request up to ${formatINR(maxWithdrawableBalance)} based on your Delivered orders.`,
        type: 'error',
      });
      return;
    }

    if (requireSellerPayout2FA) {
      setPendingPayout2FA({ amount: cleanRequested, destination: savedDestination });
      return;
    }

    showModal({
      title: 'Confirm Payout Request',
      message: `Submit payout request of ${formatINR(cleanRequested)} to "${savedDestination}"? Master Admin will review and approve or update your payout status.`,
      type: 'info',
      confirmText: 'Submit Payout Request',
      onConfirm: () => {
        void executeSellerPayoutRequest(cleanRequested, savedDestination);
      },
    });
  };

  const openProductModal = (prod?: Product) => {
    if (!sellerProfile || normalizeSellerStatus(sellerProfile.status) !== 'approved') {
      const currentStatus = sellerProfile ? normalizeSellerStatus(sellerProfile.status) : 'pending';
      showModal({
        title:
          currentStatus === 'suspended'
            ? 'Store Suspended'
            : currentStatus === 'rejected'
            ? 'Application Rejected'
            : 'Admin Approval Required',
        message:
          currentStatus === 'suspended'
            ? 'Your seller store is currently suspended. Active product listing is locked until Master Admin reactivates your account.'
            : currentStatus === 'rejected'
            ? 'Your seller application was rejected. Update your Store Profile & KYC details to resubmit for Master Admin approval.'
            : 'Product listing is restricted until Smart Basket Master Admin approves your seller account.',
        type: 'info',
      });
      return;
    }
    if (prod && !isOwnProduct(prod, sellerProfile)) {
      showModal({
        title: 'Access Denied',
        message: 'You can only edit your own listed products.',
        type: 'error',
      });
      return;
    }
    setEditingProd(prod || null);
    setProdCatId(prod ? prod.cat_id : categories[0]?.id || 1);
    setProdName(prod ? prod.name : '');
    setProdDesc(prod ? prod.description : '');
    setProdVariantsSpec(prod ? formatVariantSpecString(prod.variants) : '');
    setProdHighlightsSpec(prod && Array.isArray(prod.highlights) ? prod.highlights.join('\n') : '');
    setProdPrice(prod ? String(prod.price) : '');
    setProdMrp(prod ? String(getEffectiveMrp(prod.price, prod.mrp)) : '');
    setProdStock(prod ? String(prod.stock) : '15');
    setProdReturnPolicyType(prod?.returnPolicyType || '');
    setProdReturnWindowDays(
      prod?.returnWindowDays !== undefined ? String(prod.returnWindowDays) : ''
    );
    const initialGallery = prod
      ? Array.from(
          new Set(
            [prod.image, ...(Array.isArray(prod.images) ? prod.images : [])]
              .map((u) => (u || '').trim())
              .filter(Boolean)
          )
        ).slice(0, 4)
      : [ASSETS.smartphone];
    setProdImages(initialGallery.length > 0 ? initialGallery : [ASSETS.smartphone]);
    setProdImageUrlInput('');
    setImageCompressing(false);
    setImageUploadError('');
    setProdModalOpen(true);
  };

  const handleProductPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const remainingSlots = Math.max(0, 4 - prodImages.length);
    if (remainingSlots === 0) {
      setImageUploadError('Maximum 4 product images allowed. Remove one to add another.');
      return;
    }
    setImageUploadError('');
    setImageCompressing(true);
    try {
      const toProcess = files.slice(0, remainingSlots);
      const uploaded: string[] = [];
      for (const file of toProcess) {
        const compressed = await compressImageFileToDataUrl(file, 500, 0.7);
        uploaded.push(compressed);
      }
      setProdImages((prev) => {
        // If user still only had the single default placeholder, replace it on first custom upload
        const base =
          prev.length === 1 && prev[0] === ASSETS.smartphone && !editingProd ? [] : prev;
        return Array.from(new Set([...base, ...uploaded])).slice(0, 4);
      });
    } catch (err) {
      setImageUploadError(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      setImageCompressing(false);
    }
  };

  const handleAddProductImageUrl = () => {
    const clean = prodImageUrlInput.trim();
    setImageUploadError('');
    if (!clean) return;
    if (!/^https?:\/\/.+/i.test(clean)) {
      setImageUploadError('Enter a valid image URL starting with https:// or http://');
      return;
    }
    if (prodImages.includes(clean)) {
      setProdImageUrlInput('');
      return;
    }
    if (prodImages.length >= 4) {
      setImageUploadError('Maximum 4 product images allowed. Remove one before adding another.');
      return;
    }
    setProdImages((prev) => {
      const base =
        prev.length === 1 && prev[0] === ASSETS.smartphone && !editingProd ? [] : prev;
      return [...base, clean].slice(0, 4);
    });
    setProdImageUrlInput('');
  };

  const handleSaveSellerProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sellerProfile) return;
    if (normalizeSellerStatus(sellerProfile.status) !== 'approved') {
      showModal({
        title: 'Admin Approval Required',
        message: 'Only Master Admin approved sellers can list or publish products on Smart Basket.',
        type: 'error',
      });
      return;
    }
    if (editingProd && !isOwnProduct(editingProd, sellerProfile)) {
      showModal({ title: 'Access Denied', message: 'You can only modify your own products.', type: 'error' });
      return;
    }

    const priceNum = Number(prodPrice);
    const mrpNum = prodMrp.trim() ? Number(prodMrp) : 0;
    const rawStockNum = Number(prodStock);
    if (!prodName.trim() || !Number.isFinite(priceNum) || priceNum <= 0) {
      showModal({ title: 'Validation Error', message: 'Enter a valid product name and positive selling price.', type: 'error' });
      return;
    }
    if (!Number.isFinite(rawStockNum) || rawStockNum < 0) {
      showModal({ title: 'Validation Error', message: 'Product stock cannot be negative.', type: 'error' });
      return;
    }
    if (prodMrp.trim() && (!Number.isFinite(mrpNum) || mrpNum < 0)) {
      showModal({ title: 'Validation Error', message: 'Product MRP cannot be negative.', type: 'error' });
      return;
    }
    const stockNum = Math.max(0, Math.floor(rawStockNum));
    const cleanGallery = prodImages.map((u) => u.trim()).filter(Boolean).slice(0, 4);
    if (cleanGallery.length === 0) {
      showModal({ title: 'Validation Error', message: 'Add at least one product image.', type: 'error' });
      return;
    }
    const primaryImage = cleanGallery[0];

    const sellerId = auth.currentUser?.uid || sellerProfile.uid || sellerProfile.id;
    const sellerEmail = (auth.currentUser?.email || sellerProfile.email).trim().toLowerCase();
    const sellerName = sellerProfile.storeName;
    const parsedVariants = parseVariantSpecString(prodVariantsSpec);
    const parsedHighlights = prodHighlightsSpec
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    if (sellerActionLockRef.current) return;
    sellerActionLockRef.current = true;
    showLoader(editingProd ? 'Updating product...' : 'Publishing product...');
    try {
      const fsRes = await saveProductFirestore({
        id: editingProd?.id || 0,
        docId: editingProd?.docId,
        cat_id: prodCatId,
        name: prodName,
        description: prodDesc,
        price: priceNum,
        mrp: mrpNum > priceNum ? mrpNum : undefined,
        rating: editingProd?.rating,
        reviews: editingProd?.reviews,
        stock: stockNum,
        image: primaryImage,
        images: cleanGallery,
        variants: parsedVariants.length > 0 ? parsedVariants : undefined,
        highlights: parsedHighlights.length > 0 ? parsedHighlights : undefined,
        returnPolicyType: prodReturnPolicyType,
        returnWindowDays:
          prodReturnPolicyType === 'NON_RETURNABLE'
            ? 0
            : prodReturnWindowDays.trim() !== ''
            ? Math.max(0, Math.min(30, Math.floor(Number(prodReturnWindowDays) || 0)))
            : null,
        created_at: editingProd?.created_at,
        sellerId,
        sellerEmail,
        sellerName,
        enforceSellerOwnership: true,
      });

      if (!fsRes.success) {
        if (fsRes.message.toLowerCase().includes('access denied')) {
          showModal({ title: 'Access Denied', message: fsRes.message, type: 'error' });
          return;
        }
        // Fallback to localStore only if offline/network error (never when unapproved)
        const localRes = saveProductLocal({
          id: editingProd?.id || 0,
          cat_id: prodCatId,
          name: prodName,
          description: prodDesc,
          price: priceNum,
          mrp: mrpNum > priceNum ? mrpNum : undefined,
          rating: editingProd?.rating,
          stock: stockNum,
          image: primaryImage,
          images: cleanGallery,
          variants: parsedVariants.length > 0 ? parsedVariants : undefined,
          highlights: parsedHighlights.length > 0 ? parsedHighlights : undefined,
          sellerId,
          sellerEmail,
          sellerName,
        });
        if (localRes.success) {
          setProdModalOpen(false);
          onRefresh();
          showModal({ title: 'Saved', message: localRes.message, type: 'success' });
        } else {
          showModal({ title: 'Error', message: localRes.message, type: 'error' });
        }
        return;
      }

      setProdModalOpen(false);
      onRefresh();
      showModal({
        title: stockNum < LOW_STOCK_THRESHOLD ? 'Saved · Low Stock Alert' : 'Saved',
        message:
          stockNum < LOW_STOCK_THRESHOLD
            ? `${fsRes.message} Note: Stock is below ${LOW_STOCK_THRESHOLD} units (${stockNum} left) — a Low Stock Alert has been added to your notifications.`
            : fsRes.message,
        type: 'success',
      });
    } finally {
      hideLoader();
      sellerActionLockRef.current = false;
    }
  };

  const handleDeleteSellerProduct = (prod: Product) => {
    if (!isOwnProduct(prod, sellerProfile)) {
      showModal({ title: 'Access Denied', message: 'You can only delete your own products.', type: 'error' });
      return;
    }
    showModal({
      title: 'Delete Your Product',
      message: `Remove "${prod.name}" from your seller catalog?`,
      type: 'error',
      confirmText: 'Delete',
      onConfirm: async () => {
        if (sellerActionLockRef.current) return;
        sellerActionLockRef.current = true;
        showLoader('Deleting product...');
        try {
          const fsRes = await deleteProductFirestore(prod, {
            uid: auth.currentUser?.uid || sellerProfile?.uid || sellerProfile?.id,
            email: auth.currentUser?.email || sellerProfile?.email,
          });
          if (!fsRes.success && fsRes.message.toLowerCase().includes('access denied')) {
            showModal({ title: 'Access Denied', message: fsRes.message, type: 'error' });
            return;
          }
          if (!fsRes.success) {
            deleteProductLocal(prod.id);
          }
          onRefresh();
        } finally {
          hideLoader();
          sellerActionLockRef.current = false;
        }
      },
    });
  };

  const populateTrackingDrafts = (ord: Order) => {
    const normStatus = normalizeOrderStatus(ord.status);
    setOrderStatusDraft(
      SELLER_ALLOWED_STATUS_SET.has(normStatus) ? normStatus : 'Confirmed'
    );
    setTrackingCourierDraft(ord.courierName || 'Delhivery');
    setTrackingIdDraft(ord.trackingId || '');
    setTrackingUrlDraft(ord.trackingUrl || '');
    setTrackingNoteDraft(ord.trackingNote || '');
  };

  const openTrackingModal = (ord: Order) => {
    populateTrackingDrafts(ord);
    setTrackingModalOrder(ord);
  };

  const acquireOrderLock = (orderId: number): boolean => {
    if (busyOrderIdsRef.current.has(orderId)) return false;
    busyOrderIdsRef.current.add(orderId);
    setBusyOrderIds((prev) => ({ ...prev, [orderId]: true }));
    return true;
  };

  const releaseOrderLock = (orderId: number) => {
    busyOrderIdsRef.current.delete(orderId);
    setBusyOrderIds((prev) => {
      if (!prev[orderId]) return prev;
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
  };

  const assertApprovedSellerOrderAction = (targetOrder: Order): boolean => {
    if (!sellerProfile || normalizeSellerStatus(sellerProfile.status) !== 'approved') {
      showModal({
        title: 'Approval Required',
        message: 'Only Master Admin approved sellers can accept, reject, or update orders.',
        type: 'error',
      });
      return false;
    }
    if (!sellerOrders.some((o) => o.id === targetOrder.id)) {
      showModal({
        title: 'Access Denied',
        message: 'You can only update orders that contain your listed products.',
        type: 'error',
      });
      return false;
    }
    return true;
  };

  const getSellerActorLabel = (): string =>
    (sellerProfile?.storeName || sellerProfile?.ownerName || sellerProfile?.email || 'Seller').trim();

  const handleSellerAcceptOrder = async (targetOrder: Order) => {
    if (!assertApprovedSellerOrderAction(targetOrder)) return;
    if (getSellerOrderTabBucket(targetOrder) !== 'new') return;
    if (!acquireOrderLock(targetOrder.id)) return;

    const actor = getSellerActorLabel();
    const acceptedAt = new Date().toISOString();
    try {
      showLoader(`Accepting order #${targetOrder.id}...`);
      const res = await updateOrderStatusFirestore(targetOrder, 'Confirmed', {
        actor,
        actorRole: 'seller',
        activityLabel: 'Accepted',
        markSellerAccepted: true,
      });
      hideLoader();
      if (res.success) {
        setSellerOrders((prev) =>
          prev.map((o) =>
            o.id === targetOrder.id
              ? {
                  ...o,
                  status: 'Confirmed',
                  sellerAcceptedAt: o.sellerAcceptedAt || acceptedAt,
                  activityHistory: res.activityEntry
                    ? [...(o.activityHistory || []), res.activityEntry].slice(-50)
                    : o.activityHistory,
                }
              : o
          )
        );
        if (selectedOrderId === targetOrder.id) {
          setOrderStatusDraft('Confirmed');
        }
        onRefresh();
      }
      showModal({
        title: res.success ? `Order #${targetOrder.id} Accepted` : 'Accept Failed',
        message: res.success
          ? `Order #${targetOrder.id} is now Accepted. You can begin processing and packing items.`
          : res.message,
        type: res.success ? 'success' : 'error',
      });
    } finally {
      hideLoader();
      releaseOrderLock(targetOrder.id);
    }
  };

  const handleSellerRejectOrder = async (targetOrder: Order, reason: string) => {
    if (!assertApprovedSellerOrderAction(targetOrder)) return;
    if (getSellerOrderTabBucket(targetOrder) !== 'new') {
      showModal({
        title: 'Cannot Reject Order',
        message: 'Only newly placed orders awaiting seller acceptance can be rejected.',
        type: 'info',
      });
      return;
    }
    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      showModal({
        title: 'Rejection Reason Required',
        message: 'Please provide a clear rejection reason (at least 5 characters).',
        type: 'error',
      });
      return;
    }
    if (!acquireOrderLock(targetOrder.id)) return;

    const actor = getSellerActorLabel();
    const cancelledAt = new Date().toISOString();
    try {
      showLoader(`Rejecting order #${targetOrder.id}...`);
      const res = await updateOrderStatusFirestore(targetOrder, 'Cancelled', {
        cancelReason: cleanReason,
        actor,
        actorRole: 'seller',
        activityLabel: 'Rejected by Seller',
        activityNote: cleanReason,
        rejectedBySeller: true,
      });
      hideLoader();
      if (res.success) {
        setSellerOrders((prev) =>
          prev.map((o) =>
            o.id === targetOrder.id
              ? {
                  ...o,
                  status: 'Cancelled',
                  cancelReason: cleanReason,
                  cancelledAt,
                  rejectedBySeller: true,
                  rejectedBy: actor,
                  activityHistory: res.activityEntry
                    ? [...(o.activityHistory || []), res.activityEntry].slice(-50)
                    : o.activityHistory,
                }
              : o
          )
        );
        setDetailRejectOpen(false);
        setDetailRejectReason('');
        setDetailRejectError('');
        onRefresh();
      }
      showModal({
        title: res.success ? `Order #${targetOrder.id} Rejected` : 'Rejection Failed',
        message: res.message,
        type: res.success ? 'success' : 'error',
      });
    } finally {
      hideLoader();
      releaseOrderLock(targetOrder.id);
    }
  };

  const handleSellerAdvanceOrderStage = async (
    targetOrder: Order,
    nextStatus: 'Processing' | 'Packed'
  ) => {
    if (!assertApprovedSellerOrderAction(targetOrder)) return;
    const currentBucket = getSellerOrderTabBucket(targetOrder);
    if (nextStatus === 'Processing' && currentBucket !== 'accepted') return;
    if (nextStatus === 'Packed' && currentBucket !== 'processing') return;
    if (!acquireOrderLock(targetOrder.id)) return;

    const actor = getSellerActorLabel();
    const nowIso = new Date().toISOString();
    const friendlyLabel = nextStatus === 'Packed' ? 'Ready for Pickup' : 'Processing';
    try {
      showLoader(`Updating order #${targetOrder.id} to ${friendlyLabel}...`);
      const res = await updateOrderStatusFirestore(targetOrder, nextStatus, {
        actor,
        actorRole: 'seller',
        activityLabel: friendlyLabel,
      });
      hideLoader();
      if (res.success) {
        setSellerOrders((prev) =>
          prev.map((o) =>
            o.id === targetOrder.id
              ? {
                  ...o,
                  status: nextStatus,
                  sellerAcceptedAt: o.sellerAcceptedAt || nowIso,
                  processingAt: nextStatus === 'Processing' ? nowIso : o.processingAt,
                  packedAt: nextStatus === 'Packed' ? nowIso : o.packedAt,
                  readyForPickupAt: nextStatus === 'Packed' ? nowIso : o.readyForPickupAt,
                  activityHistory: res.activityEntry
                    ? [...(o.activityHistory || []), res.activityEntry].slice(-50)
                    : o.activityHistory,
                }
              : o
          )
        );
        if (selectedOrderId === targetOrder.id) {
          setOrderStatusDraft(nextStatus);
        }
        onRefresh();
      }
      showModal({
        title: res.success ? `Order Marked ${friendlyLabel}` : 'Update Failed',
        message: res.message,
        type: res.success ? 'success' : 'error',
      });
    } finally {
      hideLoader();
      releaseOrderLock(targetOrder.id);
    }
  };

  const handleSaveSellerOrderTracking = async (targetOrder: Order, e: React.FormEvent) => {
    e.preventDefault();
    if (!assertApprovedSellerOrderAction(targetOrder)) return;
    if (!acquireOrderLock(targetOrder.id)) return;

    const currentNorm = normalizeOrderStatus(targetOrder.status);
    const isFinalizedByDeliveryOrAdmin =
      currentNorm === 'Out for Delivery' ||
      currentNorm === 'Delivered' ||
      currentNorm === 'Cancelled' ||
      currentNorm === 'Return Requested' ||
      currentNorm === 'Return Approved' ||
      currentNorm === 'Refunded';
    const nextStatus = isFinalizedByDeliveryOrAdmin
      ? currentNorm
      : SELLER_ALLOWED_STATUS_SET.has(orderStatusDraft)
      ? orderStatusDraft
      : 'Confirmed';

    const actor = getSellerActorLabel();
    const payload = {
      status: nextStatus,
      courierName: trackingCourierDraft.trim(),
      trackingId: trackingIdDraft.trim(),
      trackingUrl: trackingUrlDraft.trim(),
      trackingNote: trackingNoteDraft.trim(),
      actor,
      actorRole: 'seller' as const,
    };
    const nowIso = new Date().toISOString();
    try {
      showLoader('Updating order tracking...');
      const res = await updateOrderTrackingFirestore(targetOrder, payload);
      hideLoader();
      setSellerOrders((prev) =>
        prev.map((o) =>
          o.id === targetOrder.id
            ? {
                ...o,
                status: payload.status,
                sellerAcceptedAt:
                  payload.status === 'Confirmed' ||
                  payload.status === 'Processing' ||
                  payload.status === 'Packed' ||
                  payload.status === 'Shipped'
                    ? o.sellerAcceptedAt || nowIso
                    : o.sellerAcceptedAt,
                readyForPickupAt:
                  payload.status === 'Packed' ? o.readyForPickupAt || nowIso : o.readyForPickupAt,
                courierName: payload.courierName || undefined,
                trackingId: payload.trackingId || undefined,
                trackingUrl: payload.trackingUrl || undefined,
                trackingNote: payload.trackingNote || undefined,
                activityHistory: res.activityEntry
                  ? [...(o.activityHistory || []), res.activityEntry].slice(-50)
                  : o.activityHistory,
              }
            : o
        )
      );
      setTrackingModalOrder(null);
      onRefresh();
      showModal({
        title: res.success ? 'Tracking Updated' : 'Saved Locally',
        message: res.success
          ? res.message
          : `Order #${targetOrder.id} tracking saved locally (${res.message}).`,
        type: 'success',
      });
    } finally {
      hideLoader();
      releaseOrderLock(targetOrder.id);
    }
  };

  // STEP 1: Guest User -> Become a Seller Landing Screen or Sign In / Sign Up
  if (!currentUser) {
    if (onboardingStep === 'landing') {
      return (
        <BecomeSellerLanding
          currentUser={null}
          onStartRegistration={() => {
            setAuthMode('signup');
            setAuthError('');
            setOnboardingStep('auth');
          }}
          onOpenSellerSignIn={() => {
            setAuthMode('login');
            setAuthError('');
            setOnboardingStep('auth');
          }}
          onExitSeller={onExitSeller}
        />
      );
    }

    return (
      <div className="min-h-screen bg-[#F1F3F6] flex flex-col">
        <header className="sticky top-0 z-30 bg-[#2874F0] text-white shadow-sm pt-safe">
          <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-lg font-extrabold italic tracking-tight whitespace-nowrap shrink-0">
                Smart <span className="text-[#FFE500]">Basket</span>
              </span>
              <span className="hidden sm:inline text-xs text-blue-100 whitespace-nowrap truncate">
                Become a Seller · Your City &amp; Local Delivery Zones
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setOnboardingStep('landing')}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white/15 text-white text-xs font-semibold hover:bg-white/25 transition whitespace-nowrap"
              >
                Overview
              </button>
              <button
                type="button"
                onClick={onExitSeller}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white text-[#2874F0] text-xs font-bold hover:bg-blue-50 transition whitespace-nowrap"
              >
                <i className="fa-solid fa-store mr-1.5"></i>Storefront
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 pt-4 pb-safe-6">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-lg overflow-hidden">
            <div className="bg-gradient-to-r from-[#1854C6] to-[#2874F0] px-6 py-6 text-white">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-[#FFE500] text-[#2874F0] flex items-center justify-center shrink-0 shadow-xs">
                  <i className="fa-solid fa-store text-xl"></i>
                </div>
                <div>
                  <h1 className="text-lg font-extrabold">Smart Basket Seller Hub</h1>
                  <p className="text-xs text-blue-100 mt-0.5">
                    Sign in or create an account to list products &amp; track your store orders
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthError('');
                }}
                className={`py-3 text-xs font-bold border-b-2 transition ${
                  authMode === 'login' ? 'bg-white text-[#2874F0] border-[#2874F0]' : 'text-slate-600 border-transparent'
                }`}
              >
                Seller Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signup');
                  setAuthError('');
                }}
                className={`py-3 text-xs font-bold border-b-2 transition ${
                  authMode === 'signup' ? 'bg-white text-[#2874F0] border-[#2874F0]' : 'text-slate-600 border-transparent'
                }`}
              >
                New Seller Sign Up
              </button>
            </div>

            <div className="p-6">
              {authError && (
                <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
                  <i className="fa-solid fa-circle-exclamation mt-0.5 shrink-0"></i>
                  <span>{authError}</span>
                </div>
              )}

              <form onSubmit={handleSellerAccountAuth} className="space-y-3.5">
                {authMode === 'signup' && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                      <input
                        type="text"
                        value={authName}
                        onChange={(e) => setAuthName(e.target.value)}
                        required
                        placeholder="Your full name"
                        className="w-full h-11 px-3.5 rounded-lg bg-slate-50 border border-slate-300 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile Number</label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        value={authPhone}
                        onChange={(e) => setAuthPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        required
                        placeholder="10-digit mobile number"
                        className="w-full h-11 px-3.5 rounded-lg bg-slate-50 border border-slate-300 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
                  <input
                    type="email"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    required
                    placeholder="seller@example.com"
                    className="w-full h-11 px-3.5 rounded-lg bg-slate-50 border border-slate-300 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
                  <input
                    type="password"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    required
                    minLength={6}
                    placeholder="Minimum 6 characters"
                    className="w-full h-11 px-3.5 rounded-lg bg-slate-50 border border-slate-300 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full h-11 rounded-lg bg-[#FB641B] text-white text-sm font-bold hover:bg-[#e55812] disabled:opacity-60 transition"
                >
                  {authMode === 'login' ? 'Sign In to Seller Hub' : 'Create Account & Continue'}
                </button>
              </form>

              <div className="my-4 flex items-center gap-3">
                <div className="flex-1 h-px bg-slate-200" />
                <span className="text-[11px] font-bold uppercase text-slate-400">OR</span>
                <div className="flex-1 h-px bg-slate-200" />
              </div>

              <button
                type="button"
                disabled={authBusy}
                onClick={handleSellerGoogleSignIn}
                className="w-full h-11 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-sm font-bold text-slate-800 flex items-center justify-center gap-2"
              >
                <i className="fa-brands fa-google text-[#2874F0]"></i>
                <span>Continue with Google</span>
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Loading seller profile check
  if (loadingProfile) {
    return (
      <div className="min-h-screen bg-[#F1F3F6] flex items-center justify-center p-6">
        <div className="bg-white rounded-xl border border-slate-200 px-8 py-6 text-center shadow-sm">
          <i className="fa-solid fa-store text-2xl text-[#2874F0] animate-pulse"></i>
          <p className="mt-2 text-sm font-semibold text-slate-700">Loading your Seller Hub...</p>
        </div>
      </div>
    );
  }

  // STEP 2: Become a Seller Landing & Register Your Store Form (New Application or Rejected Resubmission)
  const existingNormStatus = sellerProfile ? normalizeSellerStatus(sellerProfile.status) : null;
  if (!sellerProfile && onboardingStep === 'landing') {
    return (
      <BecomeSellerLanding
        currentUser={currentUser}
        onStartRegistration={() => setOnboardingStep('form')}
        onOpenSellerSignIn={() => setOnboardingStep('form')}
        onExitSeller={onExitSeller}
      />
    );
  }

  if (!sellerProfile || (isResubmittingApplication && existingNormStatus === 'rejected')) {
    return (
      <SellerRegistrationForm
        currentUser={currentUser}
        categories={categories}
        existingRejectedProfile={
          existingNormStatus === 'rejected' ? sellerProfile : null
        }
        onSubmitted={(savedSeller) => {
          const nextNorm = normalizeSellerStatus(savedSeller.status);
          prevSellerStatusRef.current = nextNorm;
          setSellerProfile({ ...savedSeller, status: nextNorm });
          setIsResubmittingApplication(false);
          onRefresh();
          const appIdText = savedSeller.applicationId
            ? ` (Application ID: ${savedSeller.applicationId})`
            : '';
          showModal({
            title:
              existingNormStatus === 'rejected'
                ? 'Application Resubmitted'
                : 'Store Application Submitted',
            message:
              nextNorm === 'approved'
                ? `${savedSeller.storeName}${appIdText} is already approved! Opening your Seller Dashboard.`
                : `${savedSeller.storeName}${appIdText} has been saved in Firestore with status "Pending". Track live approval updates on your Application Status Tracker; Seller Dashboard & Product Upload remain locked until Master Admin approves your store.`,
            type: 'success',
          });
        }}
        onCancelResubmit={
          existingNormStatus === 'rejected'
            ? () => setIsResubmittingApplication(false)
            : undefined
        }
        onBackToLanding={
          !sellerProfile ? () => setOnboardingStep('landing') : undefined
        }
        onExitSeller={onExitSeller}
        showLoader={showLoader}
        hideLoader={hideLoader}
      />
    );
  }

  // STEP 2.5: Live Application Status Tracker — Strictly Restrict Seller Dashboard & Product Upload until status === 'approved'
  const sellerApprovalStatus = normalizeSellerStatus(sellerProfile.status);
  if (sellerApprovalStatus !== 'approved' || showApprovedWelcomeTracker) {
    return (
      <SellerApplicationStatusTracker
        sellerProfile={sellerProfile}
        notifications={sellerNotifications}
        onEditAndResubmit={() => setIsResubmittingApplication(true)}
        onEnterDashboard={() => setShowApprovedWelcomeTracker(false)}
        onExitSeller={onExitSeller}
      />
    );
  }

  // STEP 3: Active Seller Dashboard (Strictly Approved Sellers Only — Isolated to Seller's Own Products & Orders)
  const globalCommissionPercent = sanitizeCommissionPercent(
    storeSettings.defaultSellerCommissionPercent,
    DEFAULT_SELLER_COMMISSION_PERCENT
  );
  const myRevenue = sellerFinanceLedger.totalSales;
  const deliveredOrders = sellerOrders.filter((o) => normalizeOrderStatus(o.status) === 'Delivered');
  const earnings = {
    grossDelivered: sellerFinanceLedger.grossDeliveredEarnings,
    commissionPercent: sellerFinanceLedger.effectiveCommissionPercent,
    hasCustomCommission: sellerFinanceLedger.hasCustomSellerCommission,
    platformFee: sellerFinanceLedger.platformCommissionDeducted,
    netEarnings: sellerFinanceLedger.netDeliveredEarnings,
    totalPaidOut: sellerFinanceLedger.completedSettlements,
    pendingPayout: sellerFinanceLedger.pendingRequestedSettlement,
    withdrawableBalance: sellerFinanceLedger.availableForSettlement,
  };
  const myTotalStock = myProducts.reduce((sum, p) => sum + p.stock, 0);
  const activeOrder = sellerOrders.find((o) => o.id === selectedOrderId) || null;

  // Unified Payout Requests history (live Firestore payout_requests + legacy sellerProfile.payoutHistory fallback)
  const mergedPayoutRecords = (() => {
    const seenIds = new Set<string>();
    const list: {
      id: string;
      amount: number;
      payoutAccount: string;
      status: 'pending' | 'paid' | 'rejected';
      requestedAt: string;
      paidAt?: string;
      rejectedAt?: string;
      utrNumber?: string;
      rejectionReason?: string;
    }[] = [];

    sellerPayoutRequests.forEach((req) => {
      seenIds.add(req.id);
      list.push({
        id: req.id,
        amount: req.amount,
        payoutAccount: req.payoutAccount,
        status: req.status,
        requestedAt: req.requestedAt,
        paidAt: req.paidAt,
        rejectedAt: req.rejectedAt,
        utrNumber: req.utrNumber,
        rejectionReason: req.rejectionReason,
      });
    });

    (sellerProfile.payoutHistory || []).forEach((rec) => {
      if (seenIds.has(rec.id)) return;
      seenIds.add(rec.id);
      list.push({
        id: rec.id,
        amount: rec.amount,
        payoutAccount: rec.payoutAccount,
        status:
          rec.status === 'paid'
            ? 'paid'
            : rec.status === 'rejected'
            ? 'rejected'
            : 'pending',
        requestedAt: rec.requestedAt,
        paidAt: rec.paidAt,
        rejectedAt: rec.rejectedAt,
        utrNumber: rec.utrNumber,
        rejectionReason: rec.rejectionReason,
      });
    });

    return list.sort(
      (a, b) =>
        new Date(b.paidAt || b.rejectedAt || b.requestedAt).getTime() -
        new Date(a.paidAt || a.rejectedAt || a.requestedAt).getTime()
    );
  })();

  const deliveredOrderTransactions = sellerFinanceLedger.orderRows
    .filter((row) => row.entryType === 'delivered_credit')
    .map((row) => ({
      id: `ORD-${row.orderId}`,
      orderId: row.orderId,
      date: row.date,
      customerName: row.customerName,
      gross: row.grossAmount,
      fee: row.commissionDeducted,
      net: row.netImpact,
    }));

  const effectiveRequestedAmount =
    payoutAmountDraft.trim() !== ''
      ? Number(payoutAmountDraft)
      : earnings.withdrawableBalance;

  return (
    <div className="min-h-screen bg-[#F1F3F6] pb-[calc(5rem+var(--sb-safe-bottom))] md:pb-10">
      {/* Seller Top Header */}
      <header className="sticky top-0 z-40 bg-[#2874F0] text-white shadow-sm pt-safe">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open seller menu"
              className="w-10 h-10 -ml-1 rounded-xl flex items-center justify-center text-white hover:bg-white/10 shrink-0"
            >
              <i className="fa-solid fa-bars text-lg"></i>
            </button>
            <button
              type="button"
              onClick={() => setSellerTab('dashboard')}
              className="flex items-center gap-2 whitespace-nowrap min-w-0"
            >
              <span className="text-base sm:text-lg font-extrabold tracking-tight italic">
                Smart <span className="text-[#FFE500]">Basket</span>
              </span>
              <span className="px-2 py-0.5 rounded bg-white/15 text-[10px] sm:text-[11px] font-bold text-[#FFE500]">
                Seller Hub
              </span>
            </button>
          </div>

          <nav className="hidden lg:flex items-center gap-5 text-xs font-semibold text-blue-100">
            {(
              [
                { id: 'dashboard', label: 'Dashboard' },
                { id: 'products', label: 'My Products' },
                { id: 'orders', label: 'My Orders' },
                { id: 'returns', label: 'Returns' },
                { id: 'earnings', label: 'Earnings / Finance' },
                { id: 'profile', label: 'Store Profile' },
              ] as { id: SellerTab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSellerTab(t.id)}
                className={`whitespace-nowrap transition ${sellerTab === t.id ? 'text-[#FFE500] font-bold' : 'hover:text-white'}`}
              >
                {t.label}
                {t.id === 'products' && lowStockProducts.length > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.2 rounded-full bg-[#FFE500] text-[#0F172A] text-[10px] font-extrabold tabular-nums">
                    {lowStockProducts.length}
                  </span>
                )}
                {t.id === 'returns' && pendingReturnsCount > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.2 rounded-full bg-[#FFE500] text-[#0F172A] text-[10px] font-extrabold tabular-nums">
                    {pendingReturnsCount}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <NotificationBell
              notifications={sellerNotifications}
              activePromos={[]}
              lang="en"
              isSignedIn={Boolean(currentUser)}
              onOpenProducts={() => {
                setProductsFilter('low_stock');
                setSellerTab('products');
              }}
              onOpenOrder={(orderId) => {
                const found = sellerOrders.find((o) => o.id === orderId);
                if (found) {
                  setSelectedOrderId(found.id);
                  populateTrackingDrafts(found);
                  setSellerTab('order_detail');
                } else {
                  setSellerTab('orders');
                }
              }}
            />
            <div className="hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/15">
              <span className="w-7 h-7 rounded-full bg-[#FFE500] text-[#2874F0] text-xs font-extrabold flex items-center justify-center shrink-0">
                {sellerProfile.storeName.charAt(0).toUpperCase()}
              </span>
              <div className="leading-tight max-w-[140px]">
                <p className="text-xs font-bold text-white truncate">{sellerProfile.storeName}</p>
                <span className="text-[9px] font-bold uppercase text-blue-100">
                  {sellerApprovalStatus === 'approved'
                    ? 'Approved Seller'
                    : sellerApprovalStatus === 'rejected'
                    ? 'Rejected'
                    : sellerApprovalStatus === 'suspended'
                    ? 'Suspended'
                    : 'Pending Approval'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onExitSeller}
              className="px-2.5 sm:px-3.5 py-2 rounded-lg bg-white text-[#2874F0] text-xs font-bold hover:bg-blue-50 whitespace-nowrap"
            >
              <i className="fa-solid fa-store sm:mr-1.5"></i>
              <span className="hidden sm:inline">Storefront</span>
            </button>
          </div>
        </div>
      </header>

      {/* Seller Sliding Drawer */}
      {sidebarOpen && (
        <div onClick={() => setSidebarOpen(false)} className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs" />
      )}
      <aside
        className={`fixed top-0 left-0 bottom-0 z-50 w-72 bg-white text-slate-900 border-r border-slate-200 shadow-2xl transform transition-transform duration-200 flex flex-col ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 pt-safe-4 pb-4 bg-[#2874F0] text-white flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-[#FFE500] text-[#2874F0] font-extrabold text-sm flex items-center justify-center shrink-0">
              {sellerProfile.storeName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-white truncate">{sellerProfile.storeName}</p>
              <p className="text-[11px] text-blue-100 truncate mt-0.5">{sellerProfile.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-white hover:bg-white/10 shrink-0"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {(
            [
              { id: 'dashboard', label: 'Seller Dashboard', icon: 'fa-chart-line' },
              { id: 'products', label: 'My Products', icon: 'fa-boxes-stacked' },
              { id: 'orders', label: 'My Orders', icon: 'fa-bag-shopping' },
              { id: 'returns', label: 'Returns & Replacements', icon: 'fa-rotate-left' },
              { id: 'earnings', label: 'Earnings & Finance', icon: 'fa-indian-rupee-sign' },
              { id: 'profile', label: 'Store Profile', icon: 'fa-store' },
            ] as { id: SellerTab; label: string; icon: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSellerTab(item.id);
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium ${
                sellerTab === item.id ? 'bg-blue-50 text-[#2874F0] font-bold' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-3">
                <i className={`fa-solid ${item.icon} w-5 text-center`}></i>
                <span>{item.label}</span>
              </span>
              {item.id === 'products' && lowStockProducts.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold tabular-nums">
                  {lowStockProducts.length} low
                </span>
              )}
              {item.id === 'returns' && pendingReturnsCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-extrabold tabular-nums">
                  {pendingReturnsCount}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="px-4 pt-4 pb-safe-4 border-t border-slate-100 space-y-2">
          <button
            type="button"
            onClick={() => {
              setSidebarOpen(false);
              onExitSeller();
            }}
            className="w-full py-2.5 rounded-xl bg-blue-50 text-[#2874F0] text-sm font-bold hover:bg-blue-100"
          >
            <i className="fa-solid fa-arrow-left mr-2"></i>Back to Storefront
          </button>
          <button
            type="button"
            onClick={() => {
              setStoredCurrentSeller(null);
              setSidebarOpen(false);
              onExitSeller();
            }}
            className="w-full py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200"
          >
            Close Seller Session
          </button>
        </div>
      </aside>

      <main className="max-w-6xl mx-auto px-4 py-5 space-y-6">
        {/* Seller Approval Status Notice */}
        <div
          className={`rounded-xl border p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            sellerApprovalStatus === 'approved'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : sellerApprovalStatus === 'rejected'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : sellerApprovalStatus === 'suspended'
              ? 'bg-slate-900 border-slate-800 text-white'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-3">
            <i
              className={`fa-solid mt-0.5 text-base shrink-0 ${
                sellerApprovalStatus === 'approved'
                  ? 'fa-circle-check text-[#2E7D32]'
                  : sellerApprovalStatus === 'rejected'
                  ? 'fa-circle-xmark text-rose-600'
                  : sellerApprovalStatus === 'suspended'
                  ? 'fa-ban text-amber-400'
                  : 'fa-clock text-amber-600'
              }`}
            ></i>
            <div className="text-xs leading-relaxed">
              <p className="font-extrabold">Store Approved &amp; Live</p>
              <p className="mt-0.5 opacity-90">
                Your store is approved. All products you publish appear live on the Smart Basket storefront.
              </p>
            </div>
          </div>
        </div>

        {/* SELLER DASHBOARD */}
        {sellerTab === 'dashboard' && (
          <>
            <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                {sellerProfile.shopLogo ? (
                  <img
                    src={sellerProfile.shopLogo}
                    alt={`${sellerProfile.storeName} logo`}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-xl object-cover border border-slate-200 bg-white shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-[#2874F0] text-[#FFE500] font-extrabold text-lg flex items-center justify-center shrink-0">
                    {sellerProfile.storeName.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                      {sellerProfile.storeName}
                    </h1>
                    <span
                      className={`px-2 py-0.5 rounded-sm text-[10px] font-extrabold uppercase tracking-wide border ${
                        sellerApprovalStatus === 'approved'
                          ? 'bg-emerald-50 text-[#388E3C] border-emerald-200'
                          : sellerApprovalStatus === 'rejected'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : sellerApprovalStatus === 'suspended'
                          ? 'bg-slate-900 text-white border-slate-800'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {sellerApprovalStatus === 'approved'
                        ? 'Approved Seller'
                        : sellerApprovalStatus === 'rejected'
                        ? 'Rejected'
                        : sellerApprovalStatus === 'suspended'
                        ? 'Suspended'
                        : 'Pending Approval'}
                    </span>
                    {lowStockProducts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setProductsFilter('low_stock');
                          setSellerTab('products');
                        }}
                        className="px-2 py-0.5 rounded-sm bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-extrabold uppercase tracking-wide inline-flex items-center gap-1 hover:bg-amber-200 transition"
                      >
                        <i className="fa-solid fa-triangle-exclamation text-amber-700"></i>
                        <span>Low Stock Alert ({lowStockProducts.length})</span>
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {sellerProfile.ownerName} · {sellerProfile.email}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const slug = sellerProfile.storeName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24) || 'seller';
                    const res = exportOrdersToCsv(
                      sellerOrders,
                      `smart-basket-${slug}-orders`,
                      earnings.commissionPercent
                    );
                    showModal({
                      title: 'CSV Report Exported',
                      message: `Downloaded ${res.filename} with ${res.exportedCount} store order record${res.exportedCount === 1 ? '' : 's'} (${earnings.commissionPercent}% commission).`,
                      type: 'success',
                    });
                  }}
                  className="px-3.5 py-2.5 rounded-lg bg-[#0F172A] text-white text-xs font-bold hover:bg-slate-800 transition inline-flex items-center gap-1.5"
                >
                  <i className="fa-solid fa-file-csv text-[#FFE500]"></i>
                  <span>Export Orders CSV</span>
                </button>
                <button
                  type="button"
                  disabled={sellerApprovalStatus !== 'approved'}
                  onClick={() => {
                    setSellerTab('products');
                    openProductModal();
                  }}
                  className="px-4 py-2.5 rounded-lg bg-[#FB641B] text-white text-xs font-bold hover:bg-[#e55812] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition"
                >
                  <i className={`fa-solid ${sellerApprovalStatus === 'approved' ? 'fa-plus' : 'fa-lock'} mr-1.5`}></i>
                  {sellerApprovalStatus === 'approved' ? 'Add New Product' : 'Approval Required'}
                </button>
              </div>
            </div>

            {/* Low Stock Alert Panel on Seller Home (< 5 units) */}
            {lowStockProducts.length > 0 && (
              <section className="rounded-xl border border-amber-300 bg-amber-50/90 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0">
                      <i className="fa-solid fa-triangle-exclamation text-sm"></i>
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-extrabold text-amber-950">Low Stock Alert</h2>
                        <span className="px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-extrabold uppercase tabular-nums">
                          {lowStockProducts.length} Product{lowStockProducts.length === 1 ? '' : 's'} Below {LOW_STOCK_THRESHOLD} Units
                        </span>
                      </div>
                      <p className="text-[11px] text-amber-800">
                        Restock these items soon to prevent missed customer orders on Smart Basket.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProductsFilter('low_stock');
                      setSellerTab('products');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-bold hover:bg-amber-100 transition"
                  >
                    View All Low Stock
                  </button>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {lowStockProducts.slice(0, 6).map((prod) => (
                    <div
                      key={prod.docId || prod.id}
                      className="rounded-lg bg-white border border-amber-200 p-2.5 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={prod.image}
                          alt={prod.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-md object-cover bg-slate-100 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">{prod.name}</p>
                          <span
                            className={`inline-block mt-0.5 px-1.5 py-0.2 rounded text-[10px] font-extrabold ${
                              prod.stock <= 0
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {prod.stock <= 0 ? 'Out of Stock (0)' : `Only ${prod.stock} left`}
                          </span>
                        </div>
                      </div>
                      {sellerApprovalStatus === 'approved' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSellerTab('products');
                            openProductModal(prod);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#2874F0] text-white text-[11px] font-bold hover:bg-[#1e60d5] shrink-0"
                        >
                          Restock
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-4">
              {[
                { label: 'My Products', value: myProducts.length, icon: 'fa-boxes-stacked', color: 'bg-blue-50 text-[#2874F0]' },
                { label: 'Total Stock', value: myTotalStock, icon: 'fa-cubes', color: 'bg-indigo-50 text-indigo-600' },
                { label: 'My Orders', value: sellerOrders.length, icon: 'fa-bag-shopping', color: 'bg-amber-50 text-amber-600' },
                { label: 'Total Sales', value: formatINR(myRevenue), icon: 'fa-indian-rupee-sign', color: 'bg-emerald-50 text-[#388E3C]' },
              ].map((stat) => (
                <div key={stat.label} className="bg-white rounded-xl border border-slate-200/80 p-4 flex items-center gap-3">
                  <span className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${stat.color}`}>
                    <i className={`fa-solid ${stat.icon} text-lg`}></i>
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-500">{stat.label}</p>
                    <p className="text-base sm:text-xl font-extrabold text-slate-900 font-mono tabular-nums truncate">
                      {stat.value}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* Live Store Performance KPIs & Top-Selling Products */}
            <SellerPerformanceCards
              sellerProducts={myProducts}
              sellerOrders={sellerOrders}
              sellerReviews={sellerReviews}
              onEditProduct={(prod) => {
                setSellerTab('products');
                openProductModal(prod);
              }}
              onViewProducts={() => setSellerTab('products')}
              onViewOrders={() => setSellerTab('orders')}
            />

            {/* Seller Wallet, Dynamic Commission & Transaction History */}
            <section className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-emerald-100 text-[#2E7D32] flex items-center justify-center shrink-0">
                    <i className="fa-solid fa-wallet text-base"></i>
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                        Seller Wallet &amp; Payouts
                      </h2>
                      <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[#2874F0] font-mono text-[10px] font-extrabold">
                        {earnings.commissionPercent}% {earnings.hasCustomCommission ? 'Custom Rate' : 'Platform Rate'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Calculated strictly from {deliveredOrders.length} Delivered order{deliveredOrders.length === 1 ? '' : 's'} · Cancelled/pending orders excluded
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSellerTab('earnings')}
                    className="h-8 px-3 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 transition"
                  >
                    <i className="fa-solid fa-file-invoice-dollar text-[#FFE500]"></i>
                    <span>Full Ledger &amp; CSV</span>
                  </button>
                  <span className="text-slate-500 font-medium">Payout UPI/Bank:</span>
                  <span className="font-mono font-bold text-slate-800 bg-white border border-slate-200 px-2.5 py-1 rounded-lg max-w-[180px] truncate">
                    {sellerProfile.payoutAccount || 'Not set'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSellerTab('profile')}
                    className="text-[#2874F0] font-bold hover:underline"
                  >
                    Edit
                  </button>
                </div>
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      Total Sales (Delivered)
                    </p>
                    <p className="mt-1.5 text-xl font-extrabold text-slate-900 font-mono tabular-nums">
                      {formatINR(earnings.grossDelivered)}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {deliveredOrders.length} completed deliver{deliveredOrders.length === 1 ? 'y' : 'ies'}
                    </p>
                  </div>

                  <div className="rounded-xl bg-rose-50/70 border border-rose-200/80 p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-rose-700">
                      Commission Deducted ({earnings.commissionPercent}%)
                    </p>
                    <p className="mt-1.5 text-xl font-extrabold text-rose-700 font-mono tabular-nums">
                      -{formatINR(earnings.platformFee)}
                    </p>
                    <p className="mt-1 text-[11px] text-rose-600/90">
                      {earnings.commissionPercent === 0
                        ? '0% introductory seller commission'
                        : earnings.hasCustomCommission
                        ? 'Custom rate set by Master Admin'
                        : 'Global platform commission rate'}
                    </p>
                  </div>

                  <div className="rounded-xl bg-blue-50/60 border border-blue-200/80 p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-[#2874F0]">
                      Net Earnings
                    </p>
                    <p className="mt-1.5 text-xl font-extrabold text-slate-900 font-mono tabular-nums">
                      {formatINR(earnings.netEarnings)}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-600">
                      Paid Out: <strong className="font-mono text-[#2E7D32]">{formatINR(earnings.totalPaidOut)}</strong>
                    </p>
                  </div>

                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-[#1B5E20]">
                      Available Balance
                    </p>
                    <p className="mt-1.5 text-xl font-extrabold text-[#2E7D32] font-mono tabular-nums">
                      {formatINR(earnings.withdrawableBalance)}
                    </p>
                    <p className="mt-1 text-[11px] text-emerald-800">
                      {earnings.pendingPayout > 0
                        ? `Pending review: ${formatINR(earnings.pendingPayout)}`
                        : 'Ready for UPI / Bank withdrawal'}
                    </p>
                  </div>
                </div>

                {earnings.pendingPayout > 0 && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                    <div className="flex items-center gap-2">
                      <i className="fa-solid fa-clock text-amber-600"></i>
                      <span>
                        <strong>Pending Payout Request:</strong>{' '}
                        <span className="font-mono font-extrabold">{formatINR(earnings.pendingPayout)}</span>{' '}
                        awaiting Master Admin approval to <strong className="font-mono">{sellerProfile.payoutAccount || 'your UPI/Bank'}</strong>
                      </span>
                    </div>
                    {sellerProfile.payoutRequestedAt && (
                      <span className="text-[11px] text-amber-800">
                        Requested {new Date(sellerProfile.payoutRequestedAt).toLocaleDateString('en-IN')}
                      </span>
                    )}
                  </div>
                )}

                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
                  <div className="text-xs text-slate-500">
                    {earnings.totalPaidOut > 0 ? (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#2E7D32]">
                        <i className="fa-solid fa-circle-check"></i>
                        <span>
                          Total Settled Payouts: <strong className="font-mono">{formatINR(earnings.totalPaidOut)}</strong>
                          {sellerProfile.lastPayoutPaidAt
                            ? ` (Last paid ${new Date(sellerProfile.lastPayoutPaidAt).toLocaleDateString('en-IN')})`
                            : ''}
                        </span>
                      </span>
                    ) : (
                      <span>
                        Only <strong>Delivered</strong> orders count toward your Available Balance. Submit a payout request to your saved UPI ID or Bank Account.
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="flex items-center rounded-xl border border-slate-300 bg-slate-50 overflow-hidden h-10">
                      <span className="px-2.5 text-xs font-bold text-slate-500">₹</span>
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, earnings.withdrawableBalance)}
                        step="0.01"
                        disabled={earnings.withdrawableBalance <= 0}
                        value={
                          payoutAmountDraft !== ''
                            ? payoutAmountDraft
                            : earnings.withdrawableBalance > 0
                            ? String(earnings.withdrawableBalance)
                            : ''
                        }
                        onChange={(e) => setPayoutAmountDraft(e.target.value)}
                        placeholder="0.00"
                        className="w-24 h-full bg-transparent text-xs font-mono font-bold text-slate-900 focus:outline-none disabled:opacity-50"
                      />
                      {earnings.withdrawableBalance > 0 && (
                        <button
                          type="button"
                          onClick={() => setPayoutAmountDraft(String(earnings.withdrawableBalance))}
                          className="px-2 h-full text-[10px] font-extrabold text-[#2874F0] hover:bg-blue-50 border-l border-slate-200"
                        >
                          MAX
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleRequestSellerPayout(
                          effectiveRequestedAmount,
                          earnings.withdrawableBalance,
                          earnings.commissionPercent
                        )
                      }
                      disabled={earnings.withdrawableBalance <= 0}
                      className="h-10 px-4 rounded-xl bg-[#2E7D32] text-white text-xs sm:text-sm font-extrabold hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition inline-flex items-center justify-center gap-2"
                    >
                      <i className="fa-solid fa-building-columns"></i>
                      <span>
                        {earnings.withdrawableBalance > 0
                          ? 'Request Payout'
                          : earnings.pendingPayout > 0
                          ? 'Payout Pending Review'
                          : 'Request Payout'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Transaction History (Delivered Orders + Payout Requests) */}
                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                      Transaction History
                    </p>
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 text-[11px] font-bold">
                      {(
                        [
                          { id: 'all', label: `All (${deliveredOrderTransactions.length + mergedPayoutRecords.length})` },
                          { id: 'orders', label: `Delivered Credits (${deliveredOrderTransactions.length})` },
                          { id: 'payouts', label: `Payout Requests (${mergedPayoutRecords.length})` },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setWalletHistoryTab(tab.id)}
                          className={`px-2.5 py-1 rounded-md transition ${
                            walletHistoryTab === tab.id
                              ? 'bg-white text-[#2874F0] shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {deliveredOrderTransactions.length === 0 && mergedPayoutRecords.length === 0 ? (
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
                      No delivered order credits or payout transactions yet. Once orders reach Delivered status, earnings appear here automatically.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-100 bg-slate-50/40 max-h-80 overflow-y-auto">
                      {(walletHistoryTab === 'all' || walletHistoryTab === 'payouts') &&
                        mergedPayoutRecords.map((rec) => (
                          <div key={`pay_${rec.id}`} className="px-3.5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-1.5 py-0.2 rounded bg-slate-200/80 text-slate-700 font-mono text-[10px] font-bold">
                                  PAYOUT
                                </span>
                                <p className="font-bold text-slate-900 truncate">
                                  <span className="font-mono">{formatINR(rec.amount)}</span> →{' '}
                                  <span className="font-mono text-slate-600">{rec.payoutAccount}</span>
                                </p>
                              </div>
                              <p className="text-[11px] text-slate-500">
                                ID: <span className="font-mono">{rec.id}</span> · Requested{' '}
                                {new Date(rec.requestedAt).toLocaleDateString('en-IN')}
                                {rec.paidAt ? ` · Paid ${new Date(rec.paidAt).toLocaleDateString('en-IN')}` : ''}
                                {rec.utrNumber ? ` · UTR: ${rec.utrNumber}` : ''}
                              </p>
                              {rec.status === 'rejected' && rec.rejectionReason && (
                                <p className="text-[11px] font-semibold text-rose-700">
                                  Reason: {rec.rejectionReason} (Balance restored)
                                </p>
                              )}
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase shrink-0 ${
                                rec.status === 'paid'
                                  ? 'bg-emerald-100 text-[#2E7D32]'
                                  : rec.status === 'rejected'
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {rec.status === 'paid'
                                ? 'Approved & Paid ✓'
                                : rec.status === 'rejected'
                                ? 'Rejected'
                                : 'Pending Review'}
                            </span>
                          </div>
                        ))}

                      {(walletHistoryTab === 'all' || walletHistoryTab === 'orders') &&
                        deliveredOrderTransactions.map((tx) => (
                          <div key={tx.id} className="px-3.5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-[#2E7D32] font-mono text-[10px] font-bold">
                                  DELIVERED
                                </span>
                                <p className="font-bold text-slate-900">
                                  Order <span className="font-mono">#{tx.orderId}</span> · {tx.customerName}
                                </p>
                              </div>
                              <p className="text-[11px] text-slate-500">
                                {new Date(tx.date).toLocaleDateString('en-IN')} · Gross{' '}
                                <span className="font-mono">{formatINR(tx.gross)}</span>
                                {tx.fee > 0 ? ` · Commission -${formatINR(tx.fee)}` : ' · 0% Commission'}
                              </p>
                            </div>
                            <span className="font-mono font-extrabold text-[#2E7D32] tabular-nums shrink-0">
                              +{formatINR(tx.net)}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            </section>

            <div>
              <h2 className="text-sm font-bold text-slate-800 mb-3">Quick Seller Actions</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <button
                  type="button"
                  disabled={sellerApprovalStatus !== 'approved'}
                  onClick={() => {
                    setSellerTab('products');
                    openProductModal();
                  }}
                  className="p-4 rounded-xl bg-[#2874F0] text-white hover:bg-[#1e60d5] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition flex items-center gap-3"
                >
                  <i className={`fa-solid ${sellerApprovalStatus === 'approved' ? 'fa-plus-circle text-[#FFE500]' : 'fa-lock text-slate-400'} text-lg`}></i>
                  <span className="text-xs font-bold">
                    {sellerApprovalStatus === 'approved' ? 'Add Product' : 'Approval Locked'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSellerTab('products')}
                  className="p-4 rounded-xl bg-white border border-slate-200 text-slate-800 hover:border-[#2874F0] transition flex items-center gap-3"
                >
                  <i className="fa-solid fa-boxes-stacked text-[#2874F0] text-lg"></i>
                  <span className="text-xs font-bold">My Catalog</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSellerTab('orders')}
                  className="p-4 rounded-xl bg-white border border-slate-200 text-slate-800 hover:border-[#2874F0] transition flex items-center gap-3"
                >
                  <i className="fa-solid fa-receipt text-[#FB641B] text-lg"></i>
                  <span className="text-xs font-bold">My Orders</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSellerTab('earnings')}
                  className="p-4 rounded-xl bg-white border border-slate-200 text-slate-800 hover:border-[#2874F0] transition flex items-center gap-3"
                >
                  <i className="fa-solid fa-indian-rupee-sign text-[#388E3C] text-lg"></i>
                  <span className="text-xs font-bold">Earnings &amp; CSV</span>
                </button>
              </div>
            </div>
          </>
        )}

        {/* MY PRODUCTS (Strictly filtered to seller's own products) */}
        {sellerTab === 'products' && (() => {
          const displayedProducts =
            productsFilter === 'low_stock' ? lowStockProducts : myProducts;

          return (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-extrabold text-slate-900">My Products ({myProducts.length})</h1>
                  {lowStockProducts.length > 0 && (
                    <span className="px-2.5 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-900 text-xs font-extrabold inline-flex items-center gap-1">
                      <i className="fa-solid fa-triangle-exclamation text-amber-700"></i>
                      Low Stock Alert: {lowStockProducts.length}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Manage products listed by {sellerProfile.storeName} with multiple photos, MRP/auto-discount, and stock alerts.
                </p>
              </div>
              <button
                type="button"
                disabled={sellerApprovalStatus !== 'approved'}
                onClick={() => openProductModal()}
                className="px-4 py-2.5 rounded-lg bg-[#FB641B] text-white text-xs font-bold hover:bg-[#e55812] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition shrink-0"
              >
                <i className={`fa-solid ${sellerApprovalStatus === 'approved' ? 'fa-plus' : 'fa-lock'} mr-1.5`}></i>
                {sellerApprovalStatus === 'approved' ? 'Add Product' : 'Approval Required'}
              </button>
            </div>

            {myProducts.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProductsFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                    productsFilter === 'all'
                      ? 'bg-[#2874F0] text-white border-[#2874F0]'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0]'
                  }`}
                >
                  All Products ({myProducts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setProductsFilter('low_stock')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition inline-flex items-center gap-1.5 ${
                    productsFilter === 'low_stock'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  <i className="fa-solid fa-triangle-exclamation"></i>
                  <span>Low Stock Alert (&lt; {LOW_STOCK_THRESHOLD}) ({lowStockProducts.length})</span>
                </button>
              </div>
            )}

            {displayedProducts.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-3">
                <div className="w-14 h-14 rounded-full bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto">
                  <i className={`fa-solid ${productsFilter === 'low_stock' ? 'fa-circle-check text-emerald-600' : 'fa-box-open'} text-2xl`}></i>
                </div>
                <h2 className="text-base font-bold text-slate-900">
                  {productsFilter === 'low_stock'
                    ? 'All products are well stocked!'
                    : sellerApprovalStatus === 'approved'
                    ? 'No products listed yet'
                    : 'Product Listing Locked Until Approval'}
                </h2>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  {productsFilter === 'low_stock'
                    ? `None of your products are currently below ${LOW_STOCK_THRESHOLD} units.`
                    : sellerApprovalStatus === 'approved'
                    ? 'Add your first product to make it live on Smart Basket and start receiving customer orders.'
                    : 'Once Master Admin approves your store in Sellers Management, you can add and publish products here.'}
                </p>
                {productsFilter === 'low_stock' ? (
                  <button
                    type="button"
                    onClick={() => setProductsFilter('all')}
                    className="px-5 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
                  >
                    Show All Products
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={sellerApprovalStatus !== 'approved'}
                    onClick={() => openProductModal()}
                    className="px-5 py-2.5 rounded-lg bg-[#FB641B] text-white text-xs font-bold hover:bg-[#e55812] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition"
                  >
                    <i className={`fa-solid ${sellerApprovalStatus === 'approved' ? 'fa-plus' : 'fa-lock'} mr-1.5`}></i>
                    {sellerApprovalStatus === 'approved' ? 'Add First Product' : 'Waiting for Master Admin Approval'}
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {displayedProducts.map((prod) => {
                  const discountPct = getDiscountPercent(prod.price, prod.mrp);
                  const photoCount = Array.isArray(prod.images) && prod.images.length > 0 ? prod.images.length : 1;
                  const isLowStock = prod.stock < LOW_STOCK_THRESHOLD;

                  return (
                    <div
                      key={prod.docId || prod.id}
                      className={`bg-white rounded-xl border p-4 flex gap-3.5 items-start ${
                        isLowStock ? 'border-amber-300 shadow-xs' : 'border-slate-200/80'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <img
                          src={prod.image}
                          alt={prod.name}
                          referrerPolicy="no-referrer"
                          className="w-20 h-20 rounded-lg object-cover bg-slate-100"
                        />
                        {photoCount > 1 && (
                          <span className="absolute bottom-1 right-1 px-1.5 py-0.2 rounded bg-slate-900/80 text-white text-[9px] font-bold">
                            {photoCount} photos
                          </span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        {(() => {
                          const effApproval = getEffectiveProductApprovalStatus(prod);
                          const badgeCls =
                            effApproval === 'approved'
                              ? 'bg-emerald-50 text-[#2E7D32] border-emerald-200'
                              : effApproval === 'pending'
                              ? 'bg-amber-50 text-amber-800 border-amber-300'
                              : 'bg-rose-50 text-rose-700 border-rose-200';
                          return (
                            <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[10px] font-extrabold uppercase whitespace-nowrap ${badgeCls}`}
                              >
                                {effApproval === 'approved'
                                  ? 'Approved & Live'
                                  : effApproval === 'pending'
                                  ? 'Pending Approval'
                                  : 'Rejected'}
                              </span>
                            </div>
                          );
                        })()}
                        <p className="text-[11px] font-medium text-slate-500 truncate">
                          {categories.find((c) => c.id === prod.cat_id)?.name || 'General'}
                        </p>
                        <h3 className="text-sm font-bold text-slate-900 truncate">{prod.name}</h3>
                        <div className="mt-1 flex flex-wrap items-baseline gap-1.5 text-xs">
                          <span className="font-extrabold text-slate-900 font-mono tabular-nums">{formatINR(prod.price)}</span>
                          {discountPct > 0 && prod.mrp && (
                            <>
                              <span className="text-[11px] text-slate-400 line-through font-mono">
                                {formatINR(prod.mrp)}
                              </span>
                              <span className="text-[11px] font-extrabold text-[#388E3C]">
                                {discountPct}% off
                              </span>
                            </>
                          )}
                        </div>
                        {getEffectiveProductApprovalStatus(prod) === 'rejected' && prod.moderationReason && (
                          <p className="mt-1.5 text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1">
                            Admin Note: {prod.moderationReason}
                          </p>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {prod.stock <= 0 ? (
                            <span className="px-2 py-0.5 rounded bg-rose-100 border border-rose-200 text-rose-700 text-[10px] font-extrabold uppercase inline-flex items-center gap-1">
                              <i className="fa-solid fa-triangle-exclamation"></i>
                              Low Stock Alert · Out of Stock
                            </span>
                          ) : prod.stock < LOW_STOCK_THRESHOLD ? (
                            <span className="px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-extrabold inline-flex items-center gap-1">
                              <i className="fa-solid fa-triangle-exclamation text-amber-700"></i>
                              Low Stock Alert · {prod.stock} left
                            </span>
                          ) : (
                            <span className="text-xs font-semibold text-[#388E3C]">Stock: {prod.stock}</span>
                          )}
                        </div>
                        <div className="mt-2.5 flex items-center gap-2">
                          <button
                            type="button"
                            disabled={sellerApprovalStatus !== 'approved'}
                            onClick={() => openProductModal(prod)}
                            className="px-3 py-1.5 rounded-lg bg-blue-50 text-[#2874F0] text-xs font-bold hover:bg-blue-100 disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            <i className="fa-solid fa-pen mr-1"></i>Edit
                          </button>
                          <button
                            type="button"
                            disabled={sellerApprovalStatus !== 'approved'}
                            onClick={() => handleDeleteSellerProduct(prod)}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-600 text-xs font-bold hover:bg-rose-100 disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            <i className="fa-solid fa-trash mr-1"></i>Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          );
        })()}

        {/* MY ORDERS (Strictly filtered to orders containing seller's own items) */}
        {sellerTab === 'orders' && (
          <SellerOrdersPanel
            orders={sellerOrders}
            sellerProfile={sellerProfile}
            commissionPercent={globalCommissionPercent}
            products={myProducts.length > 0 ? myProducts : products}
            categories={categories}
            categoryCommissions={storeSettings.categoryCommissions}
            busyOrderIds={busyOrderIds}
            onAcceptOrder={handleSellerAcceptOrder}
            onRejectOrder={handleSellerRejectOrder}
            onAdvanceStage={handleSellerAdvanceOrderStage}
            onOpenOrderDetail={(ord) => {
              setSelectedOrderId(ord.id);
              populateTrackingDrafts(ord);
              setDetailRejectOpen(false);
              setDetailRejectReason('');
              setDetailRejectError('');
              setSellerTab('order_detail');
            }}
            onOpenTracking={openTrackingModal}
            onOpenInvoice={(ord) => setInvoiceModalOrder(ord)}
            onExportCsv={() => {
              const slug =
                sellerProfile.storeName
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .slice(0, 24) || 'seller';
              const res = exportOrdersToCsv(
                sellerOrders,
                `smart-basket-${slug}-orders`,
                earnings.commissionPercent
              );
              showModal({
                title: 'CSV Report Exported',
                message: `Downloaded ${res.filename} with ${res.exportedCount} store order record${
                  res.exportedCount === 1 ? '' : 's'
                } (${earnings.commissionPercent}% effective commission).`,
                type: 'success',
              });
            }}
          />
        )}

        {/* SELLER RETURNS & REPLACEMENTS */}
        {sellerTab === 'returns' && (
          <SellerReturnsPanel
            sellerIdentity={{
              uid: sellerProfile.uid,
              id: sellerProfile.id,
              email: sellerProfile.email,
              storeName: sellerProfile.storeName,
            }}
            onShowModal={(type, title, message) => showModal({ type, title, message })}
            onPendingCountChange={setPendingReturnsCount}
          />
        )}

        {/* SELLER EARNINGS / FINANCE LEDGER & CSV SETTLEMENT STATEMENT */}
        {sellerTab === 'earnings' && (
          <SellerEarningsPanel
            sellerProfile={sellerProfile}
            ledger={sellerFinanceLedger}
            categories={categories}
            storeSettings={storeSettings}
            payoutAmountDraft={payoutAmountDraft}
            onChangePayoutAmountDraft={setPayoutAmountDraft}
            onRequestPayout={handleRequestSellerPayout}
            onEditPayoutAccount={() => setSellerTab('profile')}
            onOpenOrder={(orderId) => {
              const found = sellerOrders.find((o) => o.id === orderId);
              if (found) {
                setSelectedOrderId(found.id);
                populateTrackingDrafts(found);
                setSellerTab('order_detail');
              } else {
                setSellerTab('orders');
              }
            }}
            showModal={showModal}
          />
        )}

        {/* SELLER ORDER DETAIL (Seller's items only) */}
        {sellerTab === 'order_detail' && !activeOrder && (
          <div className="max-w-xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <i className="fa-solid fa-box-open text-lg"></i>
            </div>
            <h2 className="text-base font-extrabold text-slate-900">Order Details Unavailable</h2>
            <p className="text-xs text-slate-500">
              This order could not be found in your current seller orders list.
            </p>
            <button
              type="button"
              onClick={() => setSellerTab('orders')}
              className="px-4 py-2 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
            >
              Back to Seller Orders
            </button>
          </div>
        )}
        {sellerTab === 'order_detail' && activeOrder && (() => {
          const detailDisplay = getSellerOrderDisplayStatus(activeOrder);
          const detailBreakdown = calculateSellerOrderCommission(activeOrder, {
            products: myProducts.length > 0 ? myProducts : products,
            categories,
            seller: sellerProfile,
            globalCommissionPercent,
            categoryCommissions: storeSettings.categoryCommissions,
          });
          const detailFinancials = {
            sellingPrice: detailBreakdown.sellingPrice,
            commissionPercent: detailBreakdown.effectiveCommissionPercent,
            commissionDeduction: detailBreakdown.commissionAmount,
            netEarnings: detailBreakdown.netEarnings,
          };
          const detailTimeline = getOrderTimelineEntries(activeOrder);
          const isDetailBusy = Boolean(busyOrderIds[activeOrder.id]);
          const canActAsApprovedSeller = sellerApprovalStatus === 'approved';
          const stageIndex =
            detailDisplay.bucket === 'accepted'
              ? 0
              : detailDisplay.bucket === 'processing'
              ? 1
              : detailDisplay.bucket === 'ready_for_pickup' ||
                detailDisplay.bucket === 'shipped' ||
                detailDisplay.bucket === 'delivered'
              ? 2
              : -1;

          return (
          <div className="space-y-5 max-w-4xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSellerTab('orders')}
                  className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50"
                >
                  <i className="fa-solid fa-arrow-left text-xs"></i>
                </button>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-extrabold text-slate-900 font-mono">
                      Order #{activeOrder.id}
                    </h1>
                    <span
                      className={`px-2.5 py-0.5 rounded-md border text-[11px] font-extrabold uppercase tracking-wide ${detailDisplay.toneClass}`}
                    >
                      {detailDisplay.label}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {new Date(activeOrder.created_at).toLocaleString('en-IN')}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setInvoiceModalOrder(activeOrder)}
                  className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                >
                  <i className="fa-solid fa-print text-[#FFE500]"></i>
                  <span>Print Invoice</span>
                </button>
                <a
                  href={buildWhatsAppOrderShareUrl(activeOrder)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                >
                  <i className="fa-brands fa-whatsapp text-sm"></i>
                  <span>Share Summary</span>
                </a>
              </div>
            </div>

            {/* Seller Workflow Action Bar (Accept / Reject or Accepted -> Processing -> Ready for Pickup) */}
            {(detailDisplay.bucket === 'new' ||
              detailDisplay.bucket === 'accepted' ||
              detailDisplay.bucket === 'processing' ||
              detailDisplay.bucket === 'ready_for_pickup') && (
              <div className="bg-white rounded-xl border border-blue-200/80 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xs font-extrabold uppercase tracking-wide text-[#2874F0]">
                      Seller Preparation Workflow
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {detailDisplay.bucket === 'new'
                        ? 'Review items and accept this order to start preparation, or reject with a mandatory reason.'
                        : detailDisplay.bucket === 'accepted'
                        ? 'Order accepted. Advance to Processing once packing begins.'
                        : detailDisplay.bucket === 'processing'
                        ? 'Finish packing items and mark Ready for Pickup for delivery partner handover.'
                        : 'Order is packed and Ready for Pickup. Hand over to the assigned Smart Basket rider.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-bold">
                    {(['Accepted', 'Processing', 'Ready for Pickup'] as const).map((step, idx) => (
                      <span
                        key={step}
                        className={`px-2 py-1 rounded-md border ${
                          stageIndex >= idx
                            ? 'bg-emerald-50 text-[#2E7D32] border-emerald-200'
                            : 'bg-slate-50 text-slate-400 border-slate-200'
                        }`}
                      >
                        {step}
                      </span>
                    ))}
                  </div>
                </div>

                {detailDisplay.bucket === 'new' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!canActAsApprovedSeller || isDetailBusy}
                        onClick={() => void handleSellerAcceptOrder(activeOrder)}
                        className="min-h-[42px] px-4 py-2 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                      >
                        <i
                          className={`fa-solid ${
                            isDetailBusy ? 'fa-spinner fa-spin' : 'fa-circle-check'
                          }`}
                        ></i>
                        <span>{isDetailBusy ? 'Updating...' : 'Accept Order'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={!canActAsApprovedSeller || isDetailBusy}
                        onClick={() => {
                          setDetailRejectOpen((prev) => !prev);
                          setDetailRejectError('');
                        }}
                        className="min-h-[42px] px-4 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50 disabled:cursor-not-allowed text-rose-700 text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                      >
                        <i className="fa-solid fa-ban"></i>
                        <span>{detailRejectOpen ? 'Close Rejection Form' : 'Reject Order'}</span>
                      </button>
                    </div>

                    {detailRejectOpen && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 space-y-3">
                        <div className="flex flex-wrap gap-1.5">
                          {SELLER_REJECT_ORDER_REASONS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => {
                                setDetailRejectReason(preset);
                                setDetailRejectError('');
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                detailRejectReason.trim() === preset
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-white text-slate-700 border-slate-200 hover:border-rose-300'
                              }`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-rose-950 mb-1">
                            Mandatory Rejection Reason <span className="text-rose-600">*</span>
                          </label>
                          <textarea
                            rows={2}
                            value={detailRejectReason}
                            onChange={(e) => {
                              setDetailRejectReason(e.target.value);
                              if (detailRejectError) setDetailRejectError('');
                            }}
                            maxLength={350}
                            placeholder="Enter rejection reason (min. 5 characters)..."
                            className="w-full p-2.5 rounded-lg bg-white border border-rose-200 text-xs text-slate-900 focus:outline-none focus:border-rose-500"
                          />
                          {detailRejectError && (
                            <p className="text-[11px] font-semibold text-rose-700 mt-1">
                              {detailRejectError}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailRejectOpen(false)}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-bold"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isDetailBusy || detailRejectReason.trim().length < 5}
                            onClick={() => {
                              if (detailRejectReason.trim().length < 5) {
                                setDetailRejectError(
                                  'Please enter a rejection reason of at least 5 characters.'
                                );
                                return;
                              }
                              void handleSellerRejectOrder(activeOrder, detailRejectReason);
                            }}
                            className="min-h-[38px] px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                          >
                            <i className={`fa-solid ${isDetailBusy ? 'fa-spinner fa-spin' : 'fa-ban'}`}></i>
                            <span>{isDetailBusy ? 'Rejecting...' : 'Confirm Reject'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {detailDisplay.bucket === 'accepted' && (
                  <button
                    type="button"
                    disabled={!canActAsApprovedSeller || isDetailBusy}
                    onClick={() => void handleSellerAdvanceOrderStage(activeOrder, 'Processing')}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                  >
                    <i className={`fa-solid ${isDetailBusy ? 'fa-spinner fa-spin' : 'fa-gears'}`}></i>
                    <span>{isDetailBusy ? 'Updating...' : 'Start Processing'}</span>
                  </button>
                )}

                {detailDisplay.bucket === 'processing' && (
                  <button
                    type="button"
                    disabled={!canActAsApprovedSeller || isDetailBusy}
                    onClick={() => void handleSellerAdvanceOrderStage(activeOrder, 'Packed')}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                  >
                    <i className={`fa-solid ${isDetailBusy ? 'fa-spinner fa-spin' : 'fa-box-check'}`}></i>
                    <span>{isDetailBusy ? 'Updating...' : 'Mark Ready for Pickup'}</span>
                  </button>
                )}
              </div>
            )}

            {activeOrder.status === 'Cancelled' && activeOrder.cancelReason && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900 flex items-start gap-2.5">
                <i className="fa-solid fa-ban text-rose-600 mt-0.5 shrink-0"></i>
                <div>
                  <p className="font-extrabold">
                    {activeOrder.rejectedBySeller
                      ? 'Order Rejected by Seller'
                      : 'Order Cancelled by Customer'}
                  </p>
                  <p className="mt-0.5">
                    <strong>Reason:</strong> {activeOrder.cancelReason}
                  </p>
                </div>
              </div>
            )}

            {(activeOrder.status === 'Return Requested' ||
              activeOrder.status === 'Return Approved' ||
              activeOrder.status === 'Refunded' ||
              activeOrder.returnReason) && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  {activeOrder.returnProofPhoto && (
                    <img
                      src={activeOrder.returnProofPhoto}
                      alt="Customer return photo proof"
                      className="w-16 h-16 rounded-lg object-cover border border-amber-300 shrink-0 bg-white"
                    />
                  )}
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-extrabold uppercase tracking-wide">
                        {activeOrder.status}
                      </span>
                      <span className="text-xs font-bold text-amber-950">
                        7-Day {activeOrder.returnResolution || 'Return'} Request
                      </span>
                    </div>
                    {activeOrder.returnReason && (
                      <p className="text-xs text-amber-900">
                        <strong>Customer Reason:</strong> {activeOrder.returnReason}
                      </p>
                    )}
                  </div>
                </div>
                {activeOrder.status === 'Return Requested' && (
                  <button
                    type="button"
                    disabled={!canActAsApprovedSeller || isDetailBusy}
                    onClick={async () => {
                      if (!assertApprovedSellerOrderAction(activeOrder)) return;
                      if (!acquireOrderLock(activeOrder.id)) return;
                      try {
                        showLoader('Approving return...');
                        const res = await updateOrderStatusFirestore(activeOrder, 'Return Approved', {
                          actor: getSellerActorLabel(),
                          actorRole: 'seller',
                          activityLabel: 'Return Approved',
                        });
                        hideLoader();
                        if (res.success) {
                          setSellerOrders((prev) =>
                            prev.map((o) =>
                              o.id === activeOrder.id
                                ? {
                                    ...o,
                                    status: 'Return Approved',
                                    activityHistory: res.activityEntry
                                      ? [...(o.activityHistory || []), res.activityEntry].slice(-50)
                                      : o.activityHistory,
                                  }
                                : o
                            )
                          );
                          onRefresh();
                        }
                        showModal({
                          title: res.success ? 'Return Approved' : 'Error',
                          message: res.message,
                          type: res.success ? 'success' : 'error',
                        });
                      } finally {
                        hideLoader();
                        releaseOrderLock(activeOrder.id);
                      }
                    }}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed transition shrink-0"
                  >
                    Approve Return
                  </button>
                )}
              </div>
            )}

            <div className="grid md:grid-cols-2 gap-4">
              <div className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-2.5">
                <h2 className="text-xs font-bold text-slate-500 uppercase">
                  Customer Area &amp; Masked Contact
                </h2>
                <p className="text-sm font-bold text-slate-900">{activeOrder.name}</p>
                <p className="text-xs text-slate-600 font-mono">
                  <i className="fa-solid fa-phone mr-1.5 text-slate-400"></i>
                  {maskCustomerPhoneForSeller(activeOrder.phone)}{' '}
                  <span className="font-sans text-[10px] text-slate-400">(Contact Masked)</span>
                </p>
                <p className="text-xs text-slate-600">
                  <i className="fa-solid fa-location-dot mr-1.5 text-slate-400"></i>
                  {getCustomerAreaForSeller(activeOrder.address, activeOrder.pincode)}
                </p>
                <p className="text-xs text-slate-600">
                  <i className="fa-solid fa-shield-halved text-[#2E7D32] mr-1.5"></i>
                  {getSellerMaskedPaymentLabel(activeOrder).label}
                </p>
                <p className="text-[11px] text-slate-400">
                  Customer email, phone digits, Razorpay payment tokens, and Delivery OTP are masked for buyer privacy.
                </p>
                {(activeOrder.courierName || activeOrder.trackingId || activeOrder.trackingNote) && (
                  <div className="pt-2.5 mt-2 border-t border-slate-100 space-y-1 text-xs">
                    <p className="font-bold text-slate-800">
                      <i className="fa-solid fa-truck-fast text-[#2874F0] mr-1.5"></i>
                      {activeOrder.courierName || 'Courier'}
                      {activeOrder.trackingId ? ` · AWB: ${activeOrder.trackingId}` : ''}
                    </p>
                    {activeOrder.trackingNote && (
                      <p className="text-emerald-700 font-medium">{activeOrder.trackingNote}</p>
                    )}
                    {getCourierTrackingUrl(
                      activeOrder.courierName,
                      activeOrder.trackingId,
                      activeOrder.trackingUrl
                    ) && (
                      <a
                        href={getCourierTrackingUrl(
                          activeOrder.courierName,
                          activeOrder.trackingId,
                          activeOrder.trackingUrl
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#2874F0] font-bold hover:underline"
                      >
                        <span>Open Live Courier Link</span>
                        <i className="fa-solid fa-arrow-up-right-from-square text-[10px]"></i>
                      </a>
                    )}
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => handleSaveSellerOrderTracking(activeOrder, e)}
                className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold text-slate-500 uppercase">
                    Logistics &amp; Courier Tracking
                  </h2>
                  <span className="text-[10px] font-bold text-slate-500">AWB &amp; Dispatch</span>
                </div>

                {!['Out for Delivery', 'Delivered', 'Cancelled', 'Return Requested', 'Return Approved', 'Refunded'].includes(
                  normalizeOrderStatus(activeOrder.status)
                ) ? (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Fulfillment Stage
                    </label>
                    <select
                      value={orderStatusDraft}
                      onChange={(e) => setOrderStatusDraft(e.target.value as OrderStatus)}
                      disabled={!canActAsApprovedSeller || isDetailBusy}
                      className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-900 disabled:opacity-60"
                    >
                      {SELLER_FULFILLMENT_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">
                    Current Status:{' '}
                    <strong className="text-[#2874F0]">{detailDisplay.label}</strong>. Final delivery
                    confirmation is handled by Delivery Partner QR + 4-digit OTP.
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Courier Partner
                    </label>
                    <select
                      value={trackingCourierDraft}
                      onChange={(e) => setTrackingCourierDraft(e.target.value)}
                      disabled={!canActAsApprovedSeller || isDetailBusy}
                      className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-900 disabled:opacity-60"
                    >
                      {COURIER_PARTNERS.map((partner) => (
                        <option key={partner} value={partner}>
                          {partner}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      AWB / Tracking No.
                    </label>
                    <input
                      type="text"
                      value={trackingIdDraft}
                      onChange={(e) => setTrackingIdDraft(e.target.value)}
                      disabled={!canActAsApprovedSeller || isDetailBusy}
                      placeholder="e.g. DLV948271630IN"
                      className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-900 disabled:opacity-60"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Live Location / Hub Note
                  </label>
                  <input
                    type="text"
                    value={trackingNoteDraft}
                    onChange={(e) => setTrackingNoteDraft(e.target.value)}
                    disabled={!canActAsApprovedSeller || isDetailBusy}
                    placeholder="e.g., Packed at Local Dispatch Hub"
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Custom Tracking URL <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={trackingUrlDraft}
                    onChange={(e) => setTrackingUrlDraft(e.target.value)}
                    disabled={!canActAsApprovedSeller || isDetailBusy}
                    placeholder="https://..."
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 disabled:opacity-60"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!canActAsApprovedSeller || isDetailBusy}
                  className="w-full h-10 rounded-lg bg-[#2874F0] text-white text-sm font-bold hover:bg-[#1e60d5] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition"
                >
                  {isDetailBusy ? 'Saving Update...' : 'Save Tracking Update'}
                </button>
              </form>
            </div>

            {/* Seller Items + Financial Earnings Summary */}
            <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">Your Store Items in This Order</h2>
                <span className="text-sm font-extrabold font-mono text-slate-900 tabular-nums">
                  Selling Price: {formatINR(detailFinancials.sellingPrice)}
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {activeOrder.items.map((it) => (
                  <div key={it.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={it.product_image}
                        alt={it.product_name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-lg object-cover bg-slate-100 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 truncate">{it.product_name}</p>
                        {it.selectedVariant && (
                          <p className="text-[11px] font-semibold text-[#2874F0] truncate">
                            {it.selectedVariant}
                          </p>
                        )}
                        <p className="text-xs text-slate-500 font-mono">
                          {formatINR(it.price)} × {it.quantity}
                        </p>
                      </div>
                    </div>
                    <span className="text-sm font-extrabold font-mono tabular-nums shrink-0">
                      {formatINR(it.price * it.quantity)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="px-5 py-3.5 bg-slate-50/90 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="flex sm:flex-col justify-between">
                  <span className="text-slate-500 font-semibold">Selling Price</span>
                  <span className="font-mono font-extrabold text-slate-900 tabular-nums text-sm">
                    {formatINR(detailFinancials.sellingPrice)}
                  </span>
                </div>
                <div className="flex sm:flex-col justify-between">
                  <span className="text-slate-500 font-semibold">
                    Platform Commission ({detailFinancials.commissionPercent}%)
                  </span>
                  <span className="font-mono font-bold text-rose-600 tabular-nums text-sm">
                    −{formatINR(detailFinancials.commissionDeduction)}
                  </span>
                </div>
                <div className="flex sm:flex-col justify-between sm:items-end">
                  <span className="text-slate-700 font-extrabold">Net Seller Earnings</span>
                  <span
                    className={`font-mono font-extrabold tabular-nums text-base ${
                      detailDisplay.bucket === 'cancelled' || detailDisplay.bucket === 'returned'
                        ? 'text-slate-400 line-through'
                        : 'text-[#2E7D32]'
                    }`}
                  >
                    {formatINR(detailFinancials.netEarnings)}
                  </span>
                </div>
              </div>
            </div>

            {/* Order Activity History Audit Log */}
            <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <i className="fa-solid fa-clock-rotate-left text-[#2874F0]"></i>
                  <h2 className="text-sm font-bold text-slate-900">Order Activity History</h2>
                </div>
                <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                  {detailTimeline.length} {detailTimeline.length === 1 ? 'event' : 'events'}
                </span>
              </div>
              {detailTimeline.length === 0 ? (
                <div className="p-5 text-xs text-slate-500 text-center">
                  No activity logged yet for this order.
                </div>
              ) : (
                <ol className="divide-y divide-slate-100">
                  {detailTimeline.map((entry, idx) => (
                    <li
                      key={`${entry.timestamp}_${entry.status}_${idx}`}
                      className="px-5 py-3.5 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className={`mt-1 w-2.5 h-2.5 rounded-full shrink-0 ${
                            idx === 0
                              ? 'bg-[#2874F0] ring-4 ring-blue-50'
                              : entry.status === 'Cancelled'
                              ? 'bg-rose-500'
                              : 'bg-slate-300'
                          }`}
                        ></span>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-extrabold text-slate-900">{entry.label}</span>
                            <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 text-[10px] font-bold uppercase">
                              {entry.actorRole}
                            </span>
                            <span className="text-slate-600">
                              by <strong className="text-slate-800">{entry.actor}</strong>
                            </span>
                          </div>
                          {entry.note && (
                            <p className="text-[11px] text-slate-600">Note: {entry.note}</p>
                          )}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0 whitespace-nowrap">
                        {new Date(entry.timestamp).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
          );
        })()}

        {/* SELLER STORE PROFILE & KYC */}
        {sellerTab === 'profile' && (
          <div className="max-w-lg space-y-5">
            <form
              onSubmit={(e) => handleSellerRegistrationOrUpdate(e, true)}
              className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
            >
              <div>
                <h1 className="text-lg font-extrabold text-slate-900">Store Profile &amp; KYC Details</h1>
                <p className="text-xs text-slate-500">
                  Manage your store details, pickup address &amp; pincode, GSTIN, and Bank/UPI payout ID.
                </p>
              </div>
              {regError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {regError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Store / Business Name</label>
                <input
                  type="text"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  required
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Owner Full Name</label>
                <input
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  required
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                />
              </div>
              <EmailVerificationField
                label="Seller Email Address"
                email={sellerProfile.email}
                onEmailChange={() => {}}
                readOnlyEmail
                verifiedEmail={verifiedSellerEmail}
                onVerifiedChange={setVerifiedSellerEmail}
              />
              <IndianMobileField
                label="Mobile Number"
                phone={sellerPhone}
                onPhoneChange={setSellerPhone}
                onAvailabilityChange={setSellerMobileStatus}
                excludeSellerEmail={sellerProfile.email}
                excludeSellerUid={sellerProfile.uid || sellerProfile.id}
              />
              <IndianPincodeField
                label="Pickup Pincode (India Post Verified)"
                pincode={pickupPincode}
                onPincodeChange={setPickupPincode}
                selectedPostOffice={sellerPostOffice}
                onSelectedPostOfficeChange={setSellerPostOffice}
                onLookupResult={setSellerPincodeResult}
              />
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pickup Address</label>
                <textarea
                  rows={2}
                  value={pickupAddress}
                  onChange={(e) => setPickupAddress(e.target.value)}
                  required
                  className="w-full p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Bank Account / UPI ID <span className="text-slate-400 font-normal">(for payouts)</span>
                </label>
                <input
                  type="text"
                  value={payoutAccount}
                  onChange={(e) => setPayoutAccount(e.target.value)}
                  required
                  placeholder="e.g. yourstore@upi or A/C & IFSC"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">GSTIN (Optional)</label>
                <input
                  type="text"
                  value={gstOrPan}
                  onChange={(e) => setGstOrPan(e.target.value.toUpperCase())}
                  placeholder="Optional business GSTIN"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono uppercase"
                />
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      ID Proof Upload <span className="text-slate-400 font-normal">(Optional)</span>
                    </label>
                    <p className="text-[11px] text-slate-500">Aadhaar / PAN / Shop License photo</p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-[#2874F0] text-xs font-bold cursor-pointer hover:bg-blue-100 shrink-0">
                    <i className="fa-solid fa-id-card"></i>
                    <span>{idProofUploading ? 'Uploading...' : idProofPhoto ? 'Change ID' : 'Upload ID'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleIdProofUpload}
                      className="hidden"
                    />
                  </label>
                </div>
                {idProofPhoto && (
                  <div className="flex items-center justify-between gap-2.5 p-2 rounded-lg bg-white border border-emerald-200">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={idProofPhoto}
                        alt="ID proof preview"
                        className="w-11 h-11 rounded object-cover border border-slate-200 shrink-0"
                      />
                      <span className="text-xs font-bold text-emerald-800 truncate">
                        {idProofLabel || 'ID Proof Uploaded'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIdProofPhoto('');
                        setIdProofLabel('');
                      }}
                      className="px-2 py-1 rounded text-[11px] font-bold text-rose-600 hover:bg-rose-50 shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
              <button
                type="submit"
                disabled={!canSubmitSellerForm || idProofUploading}
                className="w-full h-11 rounded-xl bg-[#2874F0] text-white text-sm font-bold hover:bg-[#1e60d5] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed transition"
              >
                Save Store &amp; Payout Details
              </button>
            </form>

            {currentUser && (
              <UserPrivacyDeletionCard
                accountType="seller"
                user={currentUser}
                sellerProfile={sellerProfile}
                onUserUpdated={(updatedUser) => {
                  onUserSignedIn(updatedUser);
                }}
                onAccountAnonymized={() => {
                  onRefresh();
                  onExitSeller();
                }}
                onNotify={(opts) => showModal(opts)}
              />
            )}
          </div>
        )}
      </main>

      {/* Seller Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 pb-safe">
        <div className="grid grid-cols-5 h-14 items-center">
          {(
            [
              { id: 'dashboard', label: 'Home', icon: 'fa-chart-line' },
              { id: 'products', label: 'Products', icon: 'fa-boxes-stacked' },
              { id: 'orders', label: 'Orders', icon: 'fa-bag-shopping' },
              { id: 'returns', label: 'Returns', icon: 'fa-rotate-left' },
              { id: 'profile', label: 'Store', icon: 'fa-store' },
            ] as { id: SellerTab; label: string; icon: string }[]
          ).map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setSellerTab(b.id)}
              className={`relative flex flex-col items-center justify-center h-full ${
                sellerTab === b.id ? 'text-[#2874F0]' : 'text-slate-500'
              }`}
            >
              <i className={`fa-solid ${b.icon} text-base`}></i>
              <span className="text-[10px] font-semibold mt-0.5">{b.label}</span>
              {b.id === 'products' && lowStockProducts.length > 0 && (
                <span className="absolute top-1.5 right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[9px] font-extrabold flex items-center justify-center">
                  {lowStockProducts.length}
                </span>
              )}
              {b.id === 'returns' && pendingReturnsCount > 0 && (
                <span className="absolute top-1.5 right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-extrabold flex items-center justify-center">
                  {pendingReturnsCount}
                </span>
              )}
            </button>
          ))}
        </div>
      </nav>

      {/* Seller Product Add/Edit Modal */}
      {prodModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  {editingProd ? 'Edit Your Product' : 'Add Product to Your Store'}
                </h2>
                <p className="text-[11px] text-slate-500">Seller: {sellerProfile.storeName}</p>
              </div>
              <button
                type="button"
                onClick={() => setProdModalOpen(false)}
                className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSaveSellerProduct} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Category</label>
                <select
                  value={prodCatId}
                  onChange={(e) => setProdCatId(Number(e.target.value))}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Product Name</label>
                <input
                  type="text"
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  required
                  placeholder="Enter product title"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Selling Price (₹)</label>
                  <input
                    type="number"
                    min="1"
                    value={prodPrice}
                    onChange={(e) => setProdPrice(e.target.value)}
                    required
                    className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">MRP (₹)</label>
                  <input
                    type="number"
                    min="1"
                    value={prodMrp}
                    onChange={(e) => setProdMrp(e.target.value)}
                    placeholder="Optional"
                    className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Stock Count</label>
                  <input
                    type="number"
                    min="0"
                    value={prodStock}
                    onChange={(e) => setProdStock(e.target.value)}
                    required
                    placeholder="0"
                    className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                  />
                </div>
              </div>

              {/* Live Auto-Discount % & Low Stock Indicator */}
              {(() => {
                const pVal = Number(prodPrice);
                const mVal = Number(prodMrp);
                const sVal = Number(prodStock);
                const autoDiscount = pVal > 0 && mVal > pVal ? getDiscountPercent(pVal, mVal) : 0;
                const savings = pVal > 0 && mVal > pVal ? mVal - pVal : 0;
                const mrpTooLow = prodMrp.trim() !== '' && pVal > 0 && mVal > 0 && mVal < pVal;
                const stockIsLow = prodStock.trim() !== '' && Number.isFinite(sVal) && sVal >= 0 && sVal < LOW_STOCK_THRESHOLD;
                if (!autoDiscount && !mrpTooLow && !stockIsLow) return null;
                return (
                  <div className="space-y-1.5">
                    {autoDiscount > 0 && (
                      <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900 flex items-center justify-between">
                        <span className="font-bold inline-flex items-center gap-1.5">
                          <i className="fa-solid fa-tags text-[#388E3C]"></i>
                          Auto-Calculated Discount: <strong className="text-[#2E7D32]">{autoDiscount}% OFF</strong>
                        </span>
                        <span className="font-mono text-[11px] font-bold text-[#2E7D32]">
                          Customer saves {formatINR(savings)}
                        </span>
                      </div>
                    )}
                    {mrpTooLow && (
                      <p className="text-[11px] font-semibold text-amber-700">
                        Tip: MRP should be higher than Selling Price to display a discount badge.
                      </p>
                    )}
                    {stockIsLow && (
                      <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
                        <i className="fa-solid fa-triangle-exclamation text-amber-600"></i>
                        <span>
                          Low Stock Alert: Stock is below {LOW_STOCK_THRESHOLD} units — an in-app alert will trigger upon saving.
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Product Description</label>
                <textarea
                  rows={3}
                  value={prodDesc}
                  onChange={(e) => setProdDesc(e.target.value)}
                  required
                  placeholder="Key highlights, material, warranty..."
                  className="w-full p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Product Variants <span className="font-normal text-slate-400">(Optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    value={prodVariantsSpec}
                    onChange={(e) => setProdVariantsSpec(e.target.value)}
                    placeholder={'Size: S, M, L, XL\nWeight: 500g, 1kg'}
                    className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono"
                  />
                  <p className="mt-0.5 text-[10px] text-slate-400">
                    One group per line, e.g. Size: S, M, L
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Key Highlights <span className="font-normal text-slate-400">(Optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    value={prodHighlightsSpec}
                    onChange={(e) => setProdHighlightsSpec(e.target.value)}
                    placeholder={'100% Authentic\nEasy 7-Day Replacement'}
                    className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                  />
                  <p className="mt-0.5 text-[10px] text-slate-400">One highlight bullet per line</p>
                </div>
              </div>

              {/* Product Return & Replacement Policy */}
              <div className="p-3 rounded-xl bg-blue-50/40 border border-blue-200/80 space-y-2">
                <p className="text-xs font-extrabold text-slate-900">
                  Return &amp; Replacement Policy{' '}
                  <span className="font-normal text-slate-500">(optional override)</span>
                </p>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Policy Flag
                    </label>
                    <select
                      value={prodReturnPolicyType}
                      onChange={(e) => {
                        const val = e.target.value as ReturnPolicyType | '';
                        setProdReturnPolicyType(val);
                        if (val === 'NON_RETURNABLE') {
                          setProdReturnWindowDays('0');
                        } else if (val === '') {
                          setProdReturnWindowDays('');
                        } else if (!prodReturnWindowDays || Number(prodReturnWindowDays) <= 0) {
                          setProdReturnWindowDays('7');
                        }
                      }}
                      className="w-full h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                    >
                      <option value="">Inherit Category Default</option>
                      {RETURN_POLICY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Return Window (Days)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      disabled={prodReturnPolicyType === 'NON_RETURNABLE'}
                      value={prodReturnPolicyType === 'NON_RETURNABLE' ? '0' : prodReturnWindowDays}
                      onChange={(e) => setProdReturnWindowDays(e.target.value)}
                      placeholder="Inherit category"
                      className="w-full h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-xs font-mono tabular-nums disabled:bg-slate-100"
                    />
                  </div>
                </div>
              </div>

              {/* Multi-Image Gallery Manager (Uploads + Image URLs, up to 4 images) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Product Photos ({prodImages.length}/4)
                  </label>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-[#2874F0] text-xs font-bold cursor-pointer hover:bg-blue-100">
                    <i className="fa-solid fa-camera"></i>
                    <span>{imageCompressing ? 'Compressing...' : 'Upload Photos'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleProductPhotoUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {/* Image Gallery Thumbnails */}
                <div className="grid grid-cols-4 gap-2">
                  {prodImages.map((imgUrl, idx) => (
                    <div
                      key={`${imgUrl.slice(0, 32)}_${idx}`}
                      className={`relative rounded-lg border overflow-hidden bg-slate-50 ${
                        idx === 0 ? 'border-[#2874F0] ring-1 ring-[#2874F0]/30' : 'border-slate-200'
                      }`}
                    >
                      <img
                        src={imgUrl}
                        alt={`Product photo ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-16 object-cover bg-slate-100"
                      />
                      {idx === 0 ? (
                        <span className="absolute top-1 left-1 px-1.5 py-0.2 rounded bg-[#2874F0] text-white text-[9px] font-extrabold">
                          Primary
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setProdImages((prev) => [imgUrl, ...prev.filter((_, i) => i !== idx)])
                          }
                          title="Set as primary photo"
                          className="absolute top-1 left-1 px-1.5 py-0.2 rounded bg-slate-900/75 text-white text-[9px] font-bold hover:bg-[#2874F0]"
                        >
                          Primary
                        </button>
                      )}
                      {prodImages.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setProdImages((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Remove photo"
                          className="absolute top-1 right-1 w-5 h-5 rounded-full bg-rose-600/90 text-white text-[10px] flex items-center justify-center hover:bg-rose-700"
                        >
                          <i className="fa-solid fa-xmark"></i>
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {/* Add Image URL Input */}
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={prodImageUrlInput}
                    onChange={(e) => setProdImageUrlInput(e.target.value)}
                    placeholder="Paste image URL (https://...)"
                    className="flex-1 h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddProductImageUrl}
                    disabled={!prodImageUrlInput.trim() || prodImages.length >= 4}
                    className="px-3 h-9 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    + Add URL
                  </button>
                </div>

                {/* Sample Quick-Pick */}
                <select
                  value=""
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    if (prodImages.length >= 4) {
                      setImageUploadError('Maximum 4 product images allowed.');
                      return;
                    }
                    setProdImages((prev) => Array.from(new Set([...prev, val])).slice(0, 4));
                  }}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                >
                  <option value="">Or add a sample catalog photo...</option>
                  {IMAGE_CHOICES.map((ic) => (
                    <option key={ic.url} value={ic.url}>
                      {ic.label}
                    </option>
                  ))}
                </select>
                {imageUploadError && <p className="text-xs text-rose-600 font-medium">{imageUploadError}</p>}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProdModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={imageCompressing}
                  className="px-5 py-2.5 rounded-xl bg-[#FB641B] text-white text-xs font-bold hover:bg-[#e55812] disabled:opacity-60"
                >
                  {editingProd ? 'Save Changes' : 'Publish Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Seller Update Tracking Modal */}
      {trackingModalOrder && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/55 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Update Tracking · <span className="font-mono">#{trackingModalOrder.id}</span>
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {trackingModalOrder.name} · {formatINR(trackingModalOrder.total_amount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTrackingModalOrder(null)}
                aria-label="Close tracking modal"
                className="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <form
              onSubmit={(e) => handleSaveSellerOrderTracking(trackingModalOrder, e)}
              className="p-5 space-y-3.5"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Fulfillment Stage</label>
                {!['Out for Delivery', 'Delivered', 'Cancelled', 'Return Requested', 'Return Approved', 'Refunded'].includes(
                  normalizeOrderStatus(trackingModalOrder.status)
                ) ? (
                  <select
                    value={orderStatusDraft}
                    onChange={(e) => setOrderStatusDraft(e.target.value as OrderStatus)}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-900"
                  >
                    {SELLER_FULFILLMENT_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                    Status locked at <strong>{getOrderStatusLabel(trackingModalOrder.status)}</strong> (Delivery completion verified via Delivery Partner QR + OTP).
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Courier Partner</label>
                  <select
                    value={trackingCourierDraft}
                    onChange={(e) => setTrackingCourierDraft(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-900"
                  >
                    {COURIER_PARTNERS.map((partner) => (
                      <option key={partner} value={partner}>
                        {partner}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">AWB / Tracking ID</label>
                  <input
                    type="text"
                    value={trackingIdDraft}
                    onChange={(e) => setTrackingIdDraft(e.target.value)}
                    placeholder="e.g. DLV948271630IN"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono text-slate-900"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Live Location / Hub Note</label>
                <input
                  type="text"
                  value={trackingNoteDraft}
                  onChange={(e) => setTrackingNoteDraft(e.target.value)}
                  placeholder="Dispatched from Local Warehouse Hub"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Custom Tracking URL <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  type="text"
                  value={trackingUrlDraft}
                  onChange={(e) => setTrackingUrlDraft(e.target.value)}
                  placeholder="Auto-links to courier page if left blank"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTrackingModalOrder(null)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
                >
                  Save Live Tracking
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable GST Tax Invoice / Packing Slip Modal */}
      <TaxInvoiceModal
        order={invoiceModalOrder}
        onClose={() => setInvoiceModalOrder(null)}
      />

      {/* Two-Factor Authentication (2FA) Gate for Seller Payout Withdrawals */}
      <TwoFactorModal
        open={Boolean(pendingPayout2FA)}
        uid={auth.currentUser?.uid || sellerProfile?.uid || sellerProfile?.id || ''}
        email={auth.currentUser?.email || sellerProfile?.email || ''}
        purpose="seller_payout"
        title="Verify Seller Payout (2FA)"
        subtitle={
          pendingPayout2FA
            ? `Verify your identity to withdraw ${formatINR(pendingPayout2FA.amount)} to "${pendingPayout2FA.destination}".`
            : undefined
        }
        onVerified={() => {
          const req = pendingPayout2FA;
          setPendingPayout2FA(null);
          if (req) {
            void executeSellerPayoutRequest(req.amount, req.destination);
          }
        }}
        onCancel={() => setPendingPayout2FA(null)}
      />
    </div>
  );
};
