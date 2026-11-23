import React, { useEffect, useMemo, useState } from 'react';
import {
  User as FirebaseUser,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth, getFirebaseAuthErrorMessage, googleProvider } from '../firebase';
import {
  assignOrderRiderFirestore,
  checkHasAnyAdminFirestore,
  claimMasterAdminFirestore,
  deleteCategoryFirestore,
  deleteDeliveryBoyFirestore,
  deleteProductFirestore,
  deleteUserFirestore,
  filterOrderForSeller,
  grantAdminRoleFirestore,
  markSellerPayoutPaidFirestore,
  reviewRiderKycFirestore,
  revokeAdminRoleFirestore,
  saveCategoryFirestore,
  saveDeliveryBoyFirestore,
  saveProductFirestore,
  saveSecuritySettingsFirestore,
  saveStoreBannerFirestore,
  saveStoreSettingsFirestore,
  settleRiderCodCashFirestore,
  shipOrderViaCourierFirestore,
  subscribeAdminStatusFirestore,
  subscribeAllAdminsFirestore,
  subscribeAllOrdersFirestore,
  subscribeAllSellersFirestore,
  subscribeAllSupportTicketsFirestore,
  subscribeAllUsersFirestore,
  subscribeBroadcastNotificationsFirestore,
  subscribeDeliveryBoysFirestore,
  subscribeDeliverySettingsFirestore,
  subscribePaymentAuditLogsFirestore,
  subscribePayoutRequestsFirestore,
  subscribeProductQuestionsFirestore,
  subscribePromoCodesFirestore,
  subscribeSecuritySettingsFirestore,
  subscribeStoreBannerFirestore,
  subscribeStoreSettingsFirestore,
  subscribeWarehousesFirestore,
  toggleDeliveryBoyStatusFirestore,
  toggleUserBlockFirestore,
  updateAdminPermissionRoleFirestore,
  updateOrderFraudReviewFirestore,
  updateOrderStatusFirestore,
  updateOrderTrackingFirestore,
  updateSellerStatusFirestore,
  verifyAdminAccessFirestore,
} from '../services/firestoreService';
import { AdminAnalyticsPanel } from './AdminAnalyticsPanel';
import { AdminBroadcastPanel } from './AdminBroadcastPanel';
import { AdminFinancePanel } from './AdminFinancePanel';
import { AdminPromosPanel } from './AdminPromosPanel';
import { AdminSupportPanel } from './AdminSupportPanel';
import { AdminUsersPanel } from './AdminUsersPanel';
import { AdminWarehouseBackupPanel } from './AdminWarehouseBackupPanel';
import { ShippingLabelModal } from './ShippingLabelModal';
import { TaxInvoiceModal } from './TaxInvoiceModal';
import { TwoFactorModal } from './TwoFactorModal';
import {
  ASSETS,
  IMAGE_CHOICES,
  getDeliverySettingsLocal,
  getPaymentAuditLogsLocal,
  getPayoutRequestsLocal,
  getProductQuestionsLocal,
  getPromoCodesLocal,
  getStoreBannerLocal,
  getStoreSettingsLocal,
  getStoredDeliveryBoysLocal,
  getStoredSellersLocal,
  getSupportTicketsLocal,
  saveProductLocal,
} from '../store/localStore';
import {
  AdminPermissionRole,
  AdminRecord,
  AppNotification,
  COURIER_PARTNERS,
  Category,
  DEFAULT_DELIVERY_SETTINGS,
  DEFAULT_SECURITY_SETTINGS,
  DEFAULT_STORE_SETTINGS,
  DEFAULT_WAREHOUSES,
  DEFAULT_WAREHOUSE_HUB_ID,
  DeliveryBoy,
  DeliverySettings,
  FraudReviewStatus,
  ORDER_STATUS_OPTIONS,
  Order,
  OrderStatus,
  PaymentAuditLog,
  PayoutRequest,
  Product,
  ProductQuestion,
  PromoCode,
  SecuritySettings,
  SellerProfile,
  StoreBannerSettings,
  StoreSettings,
  SupportTicket,
  User,
  WarehouseHub,
  buildWhatsAppOrderShareUrl,
  calculateSellerEarnings,
  formatINR,
  formatVariantSpecString,
  generateDeliveryOtp,
  getCourierTrackingUrl,
  getEffectiveMrp,
  getOrderStatusLabel,
  normalizeOrderStatus,
  normalizeSellerStatus,
  normalizeWarehouseStockMap,
  parseVariantSpecString,
} from '../types';
import { exportOrdersToCsv } from '../utils/csvExport';
import { FraudRiskAssessment, evaluateOrderFraudRisk } from '../utils/fraudDetection';

type AdminTab =
  | 'dashboard'
  | 'finance'
  | 'categories'
  | 'products'
  | 'orders'
  | 'order_detail'
  | 'delivery_boys'
  | 'sellers'
  | 'promos'
  | 'support'
  | 'users'
  | 'settings';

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

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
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
  categories: Category[];
  products: Product[];
  orders: Order[];
  users: User[];
  adminUsername?: string;
  onRefresh: () => void;
  onExitAdmin: () => void;
  showLoader: (text?: string) => void;
  hideLoader: () => void;
  showModal: (opts: { title: string; message: string; type?: 'info' | 'success' | 'error'; onConfirm?: () => void; confirmText?: string }) => void;
}

export const AdminView: React.FC<Props> = ({
  categories,
  products,
  orders,
  users,
  adminUsername,
  onRefresh,
  onExitAdmin,
  showLoader,
  hideLoader,
  showModal,
}) => {
  // Real Firebase Auth + Firestore Admin RBAC state (zero hardcoded credentials)
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [adminCheckLoading, setAdminCheckLoading] = useState<boolean>(true);
  const [isAdminVerified, setIsAdminVerified] = useState<boolean>(false);
  const [verifiedAdminRecord, setVerifiedAdminRecord] = useState<AdminRecord | null>(null);
  const [accessDeniedReason, setAccessDeniedReason] = useState<string>('');
  const [hasAnyAdmin, setHasAnyAdmin] = useState<boolean | null>(null);
  const [checkingAdminsEmpty, setCheckingAdminsEmpty] = useState<boolean>(false);
  const [claimingMaster, setClaimingMaster] = useState<boolean>(false);
  const [adminCheckNotice, setAdminCheckNotice] = useState<string>('');

  const [adminTab, setAdminTab] = useState<AdminTab>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [liveOrders, setLiveOrders] = useState<Order[]>(orders);
  const [liveUsers, setLiveUsers] = useState<User[]>(users);
  const [liveSellers, setLiveSellers] = useState<SellerProfile[]>(() => getStoredSellersLocal());
  const [liveDeliveryBoys, setLiveDeliveryBoys] = useState<DeliveryBoy[]>(() => getStoredDeliveryBoysLocal());
  const [deliverySettings, setDeliverySettings] = useState<DeliverySettings>(() =>
    getDeliverySettingsLocal() || DEFAULT_DELIVERY_SETTINGS
  );
  const [livePromos, setLivePromos] = useState<PromoCode[]>(() => getPromoCodesLocal());
  const [livePayoutRequests, setLivePayoutRequests] = useState<PayoutRequest[]>(() =>
    getPayoutRequestsLocal()
  );
  const [liveSupportTickets, setLiveSupportTickets] = useState<SupportTicket[]>(() =>
    getSupportTicketsLocal()
  );
  const [liveProductQuestions, setLiveProductQuestions] = useState<ProductQuestion[]>(() =>
    getProductQuestionsLocal()
  );
  const [liveAdmins, setLiveAdmins] = useState<AdminRecord[]>([]);
  const [livePaymentLogs, setLivePaymentLogs] = useState<PaymentAuditLog[]>(() =>
    getPaymentAuditLogsLocal()
  );
  const [invoiceModalOrder, setInvoiceModalOrder] = useState<Order | null>(null);
  const [labelModalOrder, setLabelModalOrder] = useState<Order | null>(null);

  // Security: Admin 2FA session (memory only, never localStorage) + Fraud Protection Settings
  const [admin2faVerified, setAdmin2faVerified] = useState<boolean>(false);
  const [securitySettings, setSecuritySettings] = useState<SecuritySettings>(DEFAULT_SECURITY_SETTINGS);
  const [orderFraudFilter, setOrderFraudFilter] = useState<'all' | 'flagged'>('all');
  const [blockedPinInput, setBlockedPinInput] = useState<string>('');
  const [savingSecurity, setSavingSecurity] = useState<boolean>(false);

  // Firebase Admin Sign-In Form (no default or hardcoded password)
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginErr, setLoginErr] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Category Modal State
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catName, setCatName] = useState('');
  const [catImage, setCatImage] = useState(ASSETS.smartphone);

  // Product Modal State
  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [editingProd, setEditingProd] = useState<Product | null>(null);
  const [prodCatId, setProdCatId] = useState<number>(categories[0]?.id || 1);
  const [prodName, setProdName] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodVariantsSpec, setProdVariantsSpec] = useState('');
  const [prodHighlightsSpec, setProdHighlightsSpec] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodMrp, setProdMrp] = useState('');
  const [prodStock, setProdStock] = useState('20');
  const [prodWarehouseStock, setProdWarehouseStock] = useState<Record<string, string>>({});
  const [prodPrimaryWarehouseId, setProdPrimaryWarehouseId] = useState<string>(DEFAULT_WAREHOUSE_HUB_ID);
  const [warehouses, setWarehouses] = useState<WarehouseHub[]>(DEFAULT_WAREHOUSES);
  const [broadcastNotifications, setBroadcastNotifications] = useState<AppNotification[]>([]);
  const [prodImage, setProdImage] = useState(ASSETS.smartphone);
  const [prodGalleryImages, setProdGalleryImages] = useState<string[]>([]);
  const [imageCompressing, setImageCompressing] = useState(false);
  const [imageUploadError, setImageUploadError] = useState('');

  // Order Detail Status & Real-World Courier Tracking Drafts
  const [orderStatusDraft, setOrderStatusDraft] = useState<OrderStatus>('Confirmed');
  const [trackingCourierDraft, setTrackingCourierDraft] = useState<string>('Shiprocket');
  const [trackingIdDraft, setTrackingIdDraft] = useState<string>('');
  const [trackingUrlDraft, setTrackingUrlDraft] = useState<string>('');
  const [trackingNoteDraft, setTrackingNoteDraft] = useState<string>('');
  const [trackingModalOrder, setTrackingModalOrder] = useState<Order | null>(null);

  // Hybrid Dispatch: Ship via Courier Modal State
  const [courierShipModalOrder, setCourierShipModalOrder] = useState<Order | null>(null);
  const [shipCourierPartner, setShipCourierPartner] = useState<string>('Shiprocket');
  const [shipCustomCourier, setShipCustomCourier] = useState<string>('');
  const [shipAwbNumber, setShipAwbNumber] = useState<string>('');
  const [shipTrackingUrl, setShipTrackingUrl] = useState<string>('');
  const [shipTrackingNote, setShipTrackingNote] = useState<string>('');

  // Delivery Boy Add/Edit Modal State
  const [riderModalOpen, setRiderModalOpen] = useState(false);
  const [editingRider, setEditingRider] = useState<DeliveryBoy | null>(null);
  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  const [riderEmail, setRiderEmail] = useState('');
  const [riderIdInput, setRiderIdInput] = useState('');
  const [riderPassword, setRiderPassword] = useState('');
  const [riderVehicleArea, setRiderVehicleArea] = useState('');
  const [riderStatusDraft, setRiderStatusDraft] = useState<'active' | 'inactive'>('active');

  // KYC Document Lightbox Preview
  const [kycLightbox, setKycLightbox] = useState<{ title: string; subtitle: string; src: string } | null>(null);

  // Firestore Store Settings (settings/store), Store Banner (settings/banner) & RBAC Admin Grant Form
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(() => getStoreSettingsLocal() || DEFAULT_STORE_SETTINGS);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<AdminPermissionRole>('full_admin');
  const [storeBanner, setStoreBanner] = useState<StoreBannerSettings | null>(() => getStoreBannerLocal());
  const [bannerTitle, setBannerTitle] = useState<string>(() => getStoreBannerLocal()?.title || '');
  const [bannerSubtitle, setBannerSubtitle] = useState<string>(() => getStoreBannerLocal()?.subtitle || '');
  const [bannerImageUrl, setBannerImageUrl] = useState<string>(() => getStoreBannerLocal()?.imageUrl || '');
  const [bannerUploading, setBannerUploading] = useState(false);

  // Track Firebase Auth session & verify against Firestore admins / users/{uid}.role === 'admin'
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
      setAuthReady(true);
      if (!fbUser) {
        setIsAdminVerified(false);
        setAdmin2faVerified(false);
        setVerifiedAdminRecord(null);
        setAccessDeniedReason('');
        setHasAnyAdmin(null);
        setAdminCheckNotice('');
        setAdminCheckLoading(false);
      }
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    const unsubSec = subscribeSecuritySettingsFirestore((sec) => setSecuritySettings(sec));
    return () => unsubSec();
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    let active = true;
    setAdminCheckLoading(true);
    setAccessDeniedReason('');
    setAdminCheckNotice('');

    verifyAdminAccessFirestore({
      uid: firebaseUser.uid,
      email: firebaseUser.email,
      displayName: firebaseUser.displayName,
    }).then(async (res) => {
      if (!active) return;
      setIsAdminVerified(res.isAdmin);
      setVerifiedAdminRecord(res.adminRecord || null);
      setAccessDeniedReason(res.isAdmin ? '' : res.reason || 'Admin privileges not found for this account.');
      setAdminCheckLoading(false);

      if (!res.isAdmin) {
        setCheckingAdminsEmpty(true);
        const existingCheck = await checkHasAnyAdminFirestore();
        if (!active) return;
        setHasAnyAdmin(existingCheck.hasAnyAdmin);
        setAdminCheckNotice(existingCheck.error || '');
        setCheckingAdminsEmpty(false);
      } else {
        setHasAnyAdmin(true);
      }
    });

    const unsubAdminStatus = subscribeAdminStatusFirestore(
      firebaseUser.uid,
      firebaseUser.email || undefined,
      (isAdmin, rec) => {
        if (!active) return;
        setIsAdminVerified(isAdmin);
        setVerifiedAdminRecord(rec);
        if (isAdmin) {
          setAccessDeniedReason('');
          setHasAnyAdmin(true);
        }
      }
    );

    return () => {
      active = false;
      unsubAdminStatus();
    };
  }, [firebaseUser]);

  useEffect(() => {
    if (!isAdminVerified) return;
    const unsubOrders = subscribeAllOrdersFirestore(
      (list) => setLiveOrders(list),
      (errMsg) => showModal({ title: 'Orders Sync Notice', message: errMsg, type: 'error' })
    );
    const unsubUsers = subscribeAllUsersFirestore(
      (list) => setLiveUsers(list),
      (errMsg) => showModal({ title: 'Users Sync Notice', message: errMsg, type: 'error' })
    );
    const unsubSellers = subscribeAllSellersFirestore((list) => setLiveSellers(list));
    const unsubRiders = subscribeDeliveryBoysFirestore((list) => setLiveDeliveryBoys(list));
    const unsubDelivery = subscribeDeliverySettingsFirestore((settings) => setDeliverySettings(settings));
    const unsubBanner = subscribeStoreBannerFirestore((banner) => {
      setStoreBanner(banner);
      setBannerTitle(banner?.title || '');
      setBannerSubtitle(banner?.subtitle || '');
      setBannerImageUrl(banner?.imageUrl || '');
    });
    const unsubStoreSettings = subscribeStoreSettingsFirestore((s) => setStoreSettings(s));
    const unsubPromos = subscribePromoCodesFirestore((promos) => setLivePromos(promos));
    const unsubPayouts = subscribePayoutRequestsFirestore((reqs) => setLivePayoutRequests(reqs));
    const unsubTickets = subscribeAllSupportTicketsFirestore((tickets) =>
      setLiveSupportTickets(tickets)
    );
    const unsubQuestions = subscribeProductQuestionsFirestore((qs) =>
      setLiveProductQuestions(qs)
    );
    const unsubAdmins = subscribeAllAdminsFirestore((admins) => setLiveAdmins(admins));
    const unsubPaymentLogs = subscribePaymentAuditLogsFirestore((logs) => setLivePaymentLogs(logs));
    const unsubWarehouses = subscribeWarehousesFirestore((hubs) => setWarehouses(hubs));
    const unsubBroadcasts = subscribeBroadcastNotificationsFirestore((items) =>
      setBroadcastNotifications(items)
    );
    return () => {
      unsubOrders();
      unsubUsers();
      unsubSellers();
      unsubRiders();
      unsubDelivery();
      unsubBanner();
      unsubStoreSettings();
      unsubPromos();
      unsubPayouts();
      unsubTickets();
      unsubQuestions();
      unsubAdmins();
      unsubPaymentLogs();
      unsubWarehouses();
      unsubBroadcasts();
    };
  }, [isAdminVerified, showModal]);

  const fraudMap = useMemo(() => {
    const map = new Map<number, FraudRiskAssessment>();
    liveOrders.forEach((ord) => {
      map.set(
        ord.id,
        evaluateOrderFraudRisk(ord, liveOrders, liveUsers, securitySettings.blockedPincodes)
      );
    });
    return map;
  }, [liveOrders, liveUsers, securitySettings.blockedPincodes]);

  const flaggedOrdersCount = useMemo(
    () => liveOrders.filter((o) => fraudMap.get(o.id)?.flagged).length,
    [liveOrders, fraudMap]
  );

  const handleFraudReviewAction = async (
    order: Order,
    decision: FraudReviewStatus,
    note?: string
  ) => {
    showLoader('Updating fraud review status...');
    const res = await updateOrderFraudReviewFirestore(order, decision, note);
    hideLoader();
    if (res.success) {
      onRefresh();
      showModal({
        title:
          decision === 'cleared'
            ? 'Order Cleared as Safe'
            : decision === 'blocked'
            ? 'Order Cancelled & Blocked'
            : 'Marked Under Fraud Review',
        message: res.message,
        type: decision === 'blocked' ? 'info' : 'success',
      });
    } else {
      showModal({ title: 'Fraud Review Error', message: res.message, type: 'error' });
    }
  };

  const handleAddBlockedPincode = async () => {
    const cleanPin = blockedPinInput.replace(/\D/g, '').slice(0, 6);
    if (cleanPin.length !== 6) {
      showModal({
        title: 'Invalid Pincode',
        message: 'Enter a valid 6-digit Indian pincode to block.',
        type: 'error',
      });
      return;
    }
    const next: SecuritySettings = {
      ...securitySettings,
      blockedPincodes: Array.from(new Set([...securitySettings.blockedPincodes, cleanPin])),
    };
    setSavingSecurity(true);
    const res = await saveSecuritySettingsFirestore(next);
    setSavingSecurity(false);
    setSecuritySettings(res.settings);
    setBlockedPinInput('');
    showModal({
      title: res.success ? 'Pincode Blocked' : 'Save Notice',
      message: res.success ? `Pincode ${cleanPin} added to fraud blocklist.` : res.message,
      type: res.success ? 'success' : 'error',
    });
  };

  const handleRemoveBlockedPincode = async (pin: string) => {
    const next: SecuritySettings = {
      ...securitySettings,
      blockedPincodes: securitySettings.blockedPincodes.filter((p) => p !== pin),
    };
    setSavingSecurity(true);
    const res = await saveSecuritySettingsFirestore(next);
    setSavingSecurity(false);
    setSecuritySettings(res.settings);
  };

  const handleToggleSecurityFlag = async (
    field: 'requireAdmin2FA' | 'requireSellerPayout2FA',
    value: boolean
  ) => {
    const next: SecuritySettings = {
      ...securitySettings,
      [field]: value,
    };
    setSavingSecurity(true);
    const res = await saveSecuritySettingsFirestore(next);
    setSavingSecurity(false);
    setSecuritySettings(res.settings);
    showModal({
      title: res.success ? '2FA Policy Updated' : 'Save Notice',
      message: res.message,
      type: res.success ? 'success' : 'error',
    });
  };

  const activeAdminDisplayName =
    verifiedAdminRecord?.name ||
    firebaseUser?.displayName ||
    adminUsername ||
    'Smart Basket Admin';
  const activeAdminEmail = verifiedAdminRecord?.email || firebaseUser?.email || '';
  const activeAdminInitials = activeAdminDisplayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'SB';

  const activeAdminPermissionRole: AdminPermissionRole =
    verifiedAdminRecord?.permissionRole || 'full_admin';
  const activeAdminRoleLabel =
    activeAdminPermissionRole === 'orders_only'
      ? 'Orders Staff'
      : activeAdminPermissionRole === 'inventory_only'
      ? 'Inventory Staff'
      : 'Full Admin';

  const canAccessAdminTab = (tab: AdminTab): boolean => {
    if (activeAdminPermissionRole === 'full_admin') return true;
    if (activeAdminPermissionRole === 'orders_only') {
      return (
        tab === 'dashboard' ||
        tab === 'orders' ||
        tab === 'order_detail' ||
        tab === 'delivery_boys' ||
        tab === 'support'
      );
    }
    if (activeAdminPermissionRole === 'inventory_only') {
      return (
        tab === 'dashboard' ||
        tab === 'categories' ||
        tab === 'products' ||
        tab === 'promos'
      );
    }
    return true;
  };

  useEffect(() => {
    if (!canAccessAdminTab(adminTab)) {
      setAdminTab('dashboard');
    }
  }, [activeAdminPermissionRole, adminTab]);

  const handleFirebaseEmailAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErr('');
    if (!loginEmail.trim() || !loginPass) {
      setLoginErr('Please enter your Firebase Admin email and password.');
      return;
    }
    setAuthBusy(true);
    showLoader('Signing in & verifying Firebase Admin role...');
    try {
      const cred = await signInWithEmailAndPassword(auth, loginEmail.trim(), loginPass);
      const check = await verifyAdminAccessFirestore({
        uid: cred.user.uid,
        email: cred.user.email,
        displayName: cred.user.displayName,
      });
      setLoginPass('');
      if (check.isAdmin) {
        setIsAdminVerified(true);
        setVerifiedAdminRecord(check.adminRecord || null);
        setHasAnyAdmin(true);
        setAccessDeniedReason('');
      } else {
        setIsAdminVerified(false);
        setAccessDeniedReason(
          check.reason || 'This account does not yet have role: "admin" in Firestore.'
        );
        setCheckingAdminsEmpty(true);
        const existingCheck = await checkHasAnyAdminFirestore();
        setHasAnyAdmin(existingCheck.hasAnyAdmin);
        setAdminCheckNotice(existingCheck.error || '');
        setCheckingAdminsEmpty(false);
      }
    } catch (err) {
      setLoginErr(getFirebaseAuthErrorMessage(err));
    } finally {
      setAuthBusy(false);
      hideLoader();
    }
  };

  const handleFirebaseGoogleAdminLogin = async () => {
    setLoginErr('');
    setAuthBusy(true);
    showLoader('Signing in with Google...');
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const check = await verifyAdminAccessFirestore({
        uid: cred.user.uid,
        email: cred.user.email,
        displayName: cred.user.displayName,
      });
      if (check.isAdmin) {
        setIsAdminVerified(true);
        setVerifiedAdminRecord(check.adminRecord || null);
        setHasAnyAdmin(true);
        setAccessDeniedReason('');
      } else {
        setIsAdminVerified(false);
        setAccessDeniedReason(
          check.reason || 'This Google account does not yet have role: "admin" in Firestore.'
        );
        setCheckingAdminsEmpty(true);
        const existingCheck = await checkHasAnyAdminFirestore();
        setHasAnyAdmin(existingCheck.hasAnyAdmin);
        setAdminCheckNotice(existingCheck.error || '');
        setCheckingAdminsEmpty(false);
      }
    } catch (err) {
      setLoginErr(getFirebaseAuthErrorMessage(err));
    } finally {
      setAuthBusy(false);
      hideLoader();
    }
  };

  const handleClaimMasterAdmin = async () => {
    if (!firebaseUser) {
      setLoginErr('Please sign in with your Firebase account first to claim Master Admin.');
      return;
    }
    setLoginErr('');
    setClaimingMaster(true);
    showLoader('Setting up Master Admin role in Firestore...');
    try {
      const res = await claimMasterAdminFirestore({
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: firebaseUser.displayName,
      });
      if (res.success) {
        setIsAdminVerified(true);
        setVerifiedAdminRecord(res.adminRecord || null);
        setHasAnyAdmin(true);
        setAccessDeniedReason('');
        onRefresh();
        showModal({
          title: 'Master Admin Activated',
          message: res.message,
          type: 'success',
        });
      } else {
        setLoginErr(res.message);
        const existingCheck = await checkHasAnyAdminFirestore();
        setHasAnyAdmin(existingCheck.hasAnyAdmin);
        setAdminCheckNotice(existingCheck.error || '');
      }
    } finally {
      setClaimingMaster(false);
      hideLoader();
    }
  };

  const handleAdminSignOut = async () => {
    showLoader('Signing out...');
    try {
      await signOut(auth);
    } catch {
      // ignore sign-out errors
    } finally {
      setIsAdminVerified(false);
      setVerifiedAdminRecord(null);
      setAccessDeniedReason('');
      setHasAnyAdmin(null);
      setAdminCheckNotice('');
      hideLoader();
    }
  };

  if (!authReady || adminCheckLoading) {
    return (
      <div className="min-h-screen bg-[#F1F3F6] flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-lg p-6 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-[#2874F0] text-[#FFE500] flex items-center justify-center mx-auto">
            <i className="fa-solid fa-shield-halved text-xl animate-pulse"></i>
          </div>
          <h1 className="text-base font-extrabold text-slate-900">Verifying Admin Session</h1>
          <p className="text-xs text-slate-500">
            Checking Firebase Authentication &amp; Firestore Admin role permissions...
          </p>
        </div>
      </div>
    );
  }

  if (!isAdminVerified) {
    return (
      <div className="min-h-screen bg-[#F1F3F6] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-lg overflow-hidden">
          <div className="bg-[#2874F0] px-6 py-6 text-center text-white">
            <div className="w-12 h-12 rounded-xl bg-[#FFE500] text-[#2874F0] flex items-center justify-center mx-auto shadow-sm">
              <i className="fa-solid fa-shield-halved text-xl"></i>
            </div>
            <h1 className="mt-3 text-xl font-extrabold tracking-tight">Smart Basket Admin Portal</h1>
            <p className="mt-1 text-xs text-blue-100">
              Sign in with your Admin Firebase account or complete one-time Master Admin setup
            </p>
          </div>

          <div className="p-6 space-y-4">
            {/* Signed-in non-admin status & One-Time Master Admin Claim */}
            {firebaseUser && (
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Signed-In Firebase Account
                      </p>
                      <p className="text-xs font-extrabold text-slate-900 truncate">
                        {firebaseUser.email || firebaseUser.uid}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-extrabold shrink-0">
                      Not Admin Yet
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {accessDeniedReason ||
                      'This Firebase account does not yet have role: "admin" in Firestore users/{uid}.'}
                  </p>
                </div>

                {checkingAdminsEmpty ? (
                  <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-[#2874F0] text-xs font-semibold flex items-center gap-2">
                    <i className="fa-solid fa-spinner fa-spin"></i>
                    <span>Checking Firestore admins collection for initial setup eligibility...</span>
                  </div>
                ) : hasAnyAdmin === false ? (
                  <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <div className="w-9 h-9 rounded-lg bg-[#2E7D32] text-white flex items-center justify-center shrink-0">
                        <i className="fa-solid fa-crown text-sm text-[#FFE500]"></i>
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-xs font-extrabold text-emerald-950">
                          One-Time Master Admin Setup Available
                        </h2>
                        <p className="text-[11px] text-emerald-800 mt-0.5 leading-relaxed">
                          No admin exists yet in your Firestore <code className="font-mono font-bold">admins</code> collection. Claim Master Admin now to assign <code className="font-mono font-bold">role: &quot;admin&quot;</code> to{' '}
                          <span className="font-bold">{firebaseUser.email || firebaseUser.uid}</span>. This button locks permanently once claimed.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={claimingMaster || authBusy}
                      onClick={handleClaimMasterAdmin}
                      className="w-full h-11 rounded-xl bg-[#2E7D32] hover:bg-[#236327] text-white text-xs sm:text-sm font-extrabold transition flex items-center justify-center gap-2 disabled:opacity-60 shadow-sm"
                    >
                      <i className="fa-solid fa-user-shield"></i>
                      <span>
                        {claimingMaster
                          ? 'Claiming Master Admin...'
                          : 'Claim Master Admin Role (One-Time)'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 space-y-2">
                    <div className="flex items-start gap-2 text-xs font-bold">
                      <i className="fa-solid fa-lock mt-0.5 shrink-0"></i>
                      <span>Admin Role Required</span>
                    </div>
                    <p className="text-[11px] text-rose-700 leading-relaxed">
                      An Admin account is already configured in Firestore. Sign in below with your authorized Admin Firebase account or ask an existing Admin to grant your email access in Admin Settings.
                    </p>
                    {adminCheckNotice && (
                      <p className="text-[10px] text-rose-600 font-medium bg-white/70 rounded-lg px-2.5 py-1.5 border border-rose-200">
                        Firestore check note: {adminCheckNotice}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={handleAdminSignOut}
                      className="w-full py-2 rounded-lg bg-white border border-rose-300 text-rose-700 text-xs font-bold hover:bg-rose-100 transition"
                    >
                      <i className="fa-solid fa-right-from-bracket mr-1.5"></i>
                      Sign Out Current Account
                    </button>
                  </div>
                )}
              </div>
            )}

            {loginErr && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
                <i className="fa-solid fa-circle-exclamation mt-0.5 shrink-0"></i>
                <span>{loginErr}</span>
              </div>
            )}

            {/* Always-available Firebase Email/Password & Google Admin Sign-In */}
            <div className={firebaseUser ? 'pt-3 border-t border-slate-200 space-y-3.5' : 'space-y-3.5'}>
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 text-center">
                {firebaseUser ? 'Or Sign In With Another Admin Account' : 'Sign In With Firebase Admin Account'}
              </p>

              <form onSubmit={handleFirebaseEmailAdminLogin} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Admin Firebase Email
                  </label>
                  <input
                    type="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    required
                    autoComplete="username"
                    placeholder="Enter your Firebase email"
                    className="w-full h-11 px-4 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Firebase Password
                  </label>
                  <input
                    type="password"
                    value={loginPass}
                    onChange={(e) => setLoginPass(e.target.value)}
                    required
                    autoComplete="current-password"
                    placeholder="Enter your Firebase password"
                    className="w-full h-11 px-4 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authBusy || claimingMaster}
                  className="w-full h-11 rounded-xl bg-[#FB641B] text-white text-sm font-bold hover:bg-[#e55812] disabled:opacity-60 transition flex items-center justify-center gap-2"
                >
                  <span>{authBusy ? 'Verifying...' : 'Sign In with Firebase Email'}</span>
                  <i className="fa-solid fa-arrow-right text-xs"></i>
                </button>
              </form>

              <div className="flex items-center gap-2.5 text-[11px] text-slate-400">
                <div className="h-px flex-1 bg-slate-200" />
                <span>OR</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <button
                type="button"
                disabled={authBusy || claimingMaster}
                onClick={handleFirebaseGoogleAdminLogin}
                className="w-full h-11 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-bold transition flex items-center justify-center gap-2.5 disabled:opacity-60"
              >
                <i className="fa-brands fa-google text-[#2874F0]"></i>
                <span>Sign in with Admin Google Account</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onExitAdmin}
              className="w-full min-h-[40px] text-center text-xs font-semibold text-[#2874F0] hover:underline"
            >
              <i className="fa-solid fa-arrow-left mr-1"></i> Back to Smart Basket Storefront
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (securitySettings.requireAdmin2FA && !admin2faVerified) {
    return (
      <div className="min-h-screen bg-[#F1F3F6] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-lg p-6 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-[#2874F0] text-[#FFE500] flex items-center justify-center mx-auto">
            <i className="fa-solid fa-shield-halved text-xl"></i>
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">
            Admin Two-Factor Verification Required
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Signed in as <strong>{activeAdminEmail}</strong>. Complete the 6-digit 2FA verification to unlock the Smart Basket Admin Dashboard.
          </p>
        </div>
        <TwoFactorModal
          open={true}
          uid={firebaseUser?.uid || verifiedAdminRecord?.uid || ''}
          email={activeAdminEmail}
          purpose="admin_portal"
          title="Admin Portal 2FA Verification"
          subtitle="Protect store orders, payouts, and customer records with Two-Factor Authentication."
          onVerified={() => setAdmin2faVerified(true)}
          onCancel={onExitAdmin}
        />
      </div>
    );
  }

  const revenue = liveOrders.filter((o) => o.status !== 'Cancelled').reduce((acc, o) => acc + o.total_amount, 0);
  const activeProducts = products.filter((p) => p.stock > 0).length;
  const cancellations = liveOrders.filter((o) => o.status === 'Cancelled').length;
  const shipments = liveOrders.filter((o) =>
    ['Packed', 'Shipped', 'Dispatched', 'Delivered'].includes(o.status)
  ).length;
  const pendingSellersCount = liveSellers.filter((s) => normalizeSellerStatus(s.status) === 'pending').length;
  const pendingPayoutSellersCount = liveSellers.filter((s) => Number(s.pendingPayoutAmount || 0) > 0).length;
  const sellerAttentionCount = pendingSellersCount + pendingPayoutSellersCount;
  const pendingKycRiders = liveDeliveryBoys.filter((r) => r.kycStatus === 'pending_kyc');
  const approvedRiders = liveDeliveryBoys.filter((r) => r.kycStatus === 'approved');
  const rejectedKycRiders = liveDeliveryBoys.filter((r) => r.kycStatus === 'rejected');
  const activeApprovedRiders = approvedRiders.filter((r) => r.status === 'active');
  const pendingPayoutRequestsCount = Math.max(
    livePayoutRequests.filter((r) => r.status === 'pending').length,
    pendingPayoutSellersCount
  );
  const ridersWithPendingCodCount = approvedRiders.filter((r) => Number(r.codCashInHand || 0) > 0).length;
  const financeAttentionCount = pendingPayoutRequestsCount + ridersWithPendingCodCount;
  const openTicketsCount = liveSupportTickets.filter((t) => t.status !== 'Resolved').length;
  const unansweredQaCount = liveProductQuestions.filter((q) => !q.answer).length;
  const supportAttentionCount = openTicketsCount + unansweredQaCount;
  const totalCodCashInHand = approvedRiders.reduce((sum, r) => sum + Number(r.codCashInHand || 0), 0);
  const activeOrder = liveOrders.find((o) => o.id === selectedOrderId) || null;

  const openCategoryModal = (cat?: Category) => {
    setEditingCat(cat || null);
    setCatName(cat ? cat.name : '');
    setCatImage(cat ? cat.image : ASSETS.smartphone);
    setCatModalOpen(true);
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    showLoader('Saving category...');
    const res = await saveCategoryFirestore({
      id: editingCat?.id || 0,
      docId: editingCat?.docId,
      name: catName,
      image: catImage,
    });
    hideLoader();
    if (res.success) {
      setCatModalOpen(false);
      onRefresh();
    } else {
      showModal({ title: 'Error', message: res.message, type: 'error' });
    }
  };

  const deleteCategory = (cat: Category) => {
    showModal({
      title: 'Delete Category',
      message: 'Deleting a category also removes its linked products. Continue?',
      type: 'error',
      confirmText: 'Delete',
      onConfirm: async () => {
        showLoader('Deleting...');
        const res = await deleteCategoryFirestore(cat, products);
        hideLoader();
        if (!res.success) {
          showModal({ title: 'Error', message: res.message, type: 'error' });
        } else {
          onRefresh();
        }
      },
    });
  };

  const openProductModal = (prod?: Product) => {
    const defaultHubId =
      warehouses.find((w) => w.isDefault)?.id || warehouses[0]?.id || DEFAULT_WAREHOUSE_HUB_ID;
    const primaryHubId = prod?.primaryWarehouseId || defaultHubId;
    const baseStock = prod ? prod.stock : 20;
    const normalizedWh = normalizeWarehouseStockMap(prod?.warehouseStock, baseStock, primaryHubId);
    const whDraft: Record<string, string> = {};
    warehouses.forEach((hub) => {
      whDraft[hub.id] = String(normalizedWh[hub.id] ?? 0);
    });
    Object.entries(normalizedWh).forEach(([hubId, qty]) => {
      if (!(hubId in whDraft)) {
        whDraft[hubId] = String(qty);
      }
    });

    setEditingProd(prod || null);
    setProdCatId(prod ? prod.cat_id : categories[0]?.id || 1);
    setProdName(prod ? prod.name : '');
    setProdDesc(prod ? prod.description : '');
    setProdVariantsSpec(prod ? formatVariantSpecString(prod.variants) : '');
    setProdHighlightsSpec(prod && Array.isArray(prod.highlights) ? prod.highlights.join('\n') : '');
    setProdPrice(prod ? String(prod.price) : '');
    setProdMrp(prod ? String(getEffectiveMrp(prod.price, prod.mrp)) : '');
    setProdStock(String(baseStock));
    setProdPrimaryWarehouseId(primaryHubId);
    setProdWarehouseStock(whDraft);
    setProdImage(prod ? prod.image : ASSETS.smartphone);
    setProdGalleryImages(
      prod && Array.isArray(prod.images)
        ? prod.images.filter((img) => img && img !== prod.image).slice(0, 3)
        : []
    );
    setImageCompressing(false);
    setImageUploadError('');
    setProdModalOpen(true);
  };

  const handleProductPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImageUploadError('');
    setImageCompressing(true);
    try {
      const compressedDataUrl = await compressImageFileToDataUrl(file, 500, 0.7);
      setProdImage(compressedDataUrl);
    } catch (err) {
      setImageUploadError(err instanceof Error ? err.message : 'Unable to process selected photo.');
    } finally {
      setImageCompressing(false);
    }
  };

  const handleAdditionalGalleryPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || prodGalleryImages.length >= 3) return;

    setImageUploadError('');
    setImageCompressing(true);
    try {
      const compressedDataUrl = await compressImageFileToDataUrl(file, 500, 0.7);
      setProdGalleryImages((prev) => [...prev, compressedDataUrl].slice(0, 3));
    } catch (err) {
      setImageUploadError(err instanceof Error ? err.message : 'Unable to process gallery photo.');
    } finally {
      setImageCompressing(false);
    }
  };

  const saveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    showLoader('Saving product...');
    const priceNum = Number(prodPrice);
    const mrpNum = Number(prodMrp);
    const parsedWhStock: Record<string, number> = {};
    Object.entries(prodWarehouseStock).forEach(([hubId, val]) => {
      parsedWhStock[hubId] = Math.max(0, Math.floor(Number(val) || 0));
    });
    const hasWhEntries = Object.keys(parsedWhStock).length > 0;
    const whSum = Object.values(parsedWhStock).reduce((sum, n) => sum + n, 0);
    const stockNum = hasWhEntries
      ? whSum
      : Math.max(0, Math.floor(Number(prodStock) || 0));
    const allImages = Array.from(new Set([prodImage, ...prodGalleryImages].filter(Boolean))).slice(0, 4);
    const parsedVariants = parseVariantSpecString(prodVariantsSpec);
    const parsedHighlights = prodHighlightsSpec
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await saveProductFirestore({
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
      warehouseStock: hasWhEntries ? parsedWhStock : { [prodPrimaryWarehouseId]: stockNum },
      primaryWarehouseId: prodPrimaryWarehouseId,
      image: prodImage,
      images: allImages,
      variants: parsedVariants.length > 0 ? parsedVariants : undefined,
      highlights: parsedHighlights.length > 0 ? parsedHighlights : undefined,
      created_at: editingProd?.created_at,
      sellerId: editingProd?.sellerId,
      sellerEmail: editingProd?.sellerEmail,
      sellerName: editingProd?.sellerName,
    });
    if (!res.success) {
      const localRes = saveProductLocal({
        id: editingProd?.id || 0,
        cat_id: prodCatId,
        name: prodName,
        description: prodDesc,
        price: priceNum,
        mrp: mrpNum > priceNum ? mrpNum : undefined,
        rating: editingProd?.rating,
        stock: stockNum,
        image: prodImage,
        images: allImages,
        variants: parsedVariants.length > 0 ? parsedVariants : undefined,
        highlights: parsedHighlights.length > 0 ? parsedHighlights : undefined,
        sellerId: editingProd?.sellerId,
        sellerEmail: editingProd?.sellerEmail,
        sellerName: editingProd?.sellerName,
      });
      hideLoader();
      if (localRes.success) {
        setProdModalOpen(false);
        onRefresh();
        showModal({ title: 'Saved', message: localRes.message, type: 'success' });
      } else {
        showModal({ title: 'Validation Error', message: localRes.message, type: 'error' });
      }
      return;
    }
    hideLoader();
    setProdModalOpen(false);
    onRefresh();
    showModal({ title: 'Saved', message: res.message, type: 'success' });
  };

  const deleteProduct = (prod: Product) => {
    showModal({
      title: 'Delete Product',
      message: 'Remove this product from your live catalog?',
      type: 'error',
      confirmText: 'Delete',
      onConfirm: async () => {
        showLoader('Deleting...');
        const res = await deleteProductFirestore(prod);
        hideLoader();
        if (!res.success) {
          showModal({ title: 'Error', message: res.message, type: 'error' });
        } else {
          onRefresh();
        }
      },
    });
  };

  const populateTrackingDrafts = (ord: Order) => {
    setOrderStatusDraft(normalizeOrderStatus(ord.status));
    setTrackingCourierDraft(ord.courierName || 'Delhivery');
    setTrackingIdDraft(ord.trackingId || '');
    setTrackingUrlDraft(ord.trackingUrl || '');
    setTrackingNoteDraft(ord.trackingNote || '');
  };

  const openTrackingModal = (ord: Order) => {
    populateTrackingDrafts(ord);
    setTrackingModalOrder(ord);
  };

  const handleQuickOrderStatusUpdate = async (ord: Order, nextStatus: OrderStatus) => {
    showLoader('Updating order status...');
    const res = await updateOrderStatusFirestore(ord, nextStatus);
    hideLoader();
    if (res.success) {
      setLiveOrders((prev) => prev.map((o) => (o.id === ord.id ? { ...o, status: nextStatus } : o)));
      setOrderStatusDraft(nextStatus);
      onRefresh();
    } else {
      showModal({ title: 'Error', message: res.message, type: 'error' });
    }
  };

  const handleSaveOrderTracking = async (targetOrder: Order, e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      status: orderStatusDraft,
      courierName: trackingCourierDraft.trim(),
      trackingId: trackingIdDraft.trim(),
      trackingUrl: trackingUrlDraft.trim(),
      trackingNote: trackingNoteDraft.trim(),
    };
    showLoader('Updating live tracking...');
    const res = await updateOrderTrackingFirestore(targetOrder, payload);
    hideLoader();
    if (res.success) {
      setLiveOrders((prev) =>
        prev.map((o) =>
          o.id === targetOrder.id
            ? {
                ...o,
                status: payload.status,
                courierName: payload.courierName || undefined,
                trackingId: payload.trackingId || undefined,
                trackingUrl: payload.trackingUrl || undefined,
                trackingNote: payload.trackingNote || undefined,
              }
            : o
        )
      );
      setTrackingModalOrder(null);
      onRefresh();
      showModal({ title: 'Tracking Updated', message: res.message, type: 'success' });
    } else {
      showModal({ title: 'Error', message: res.message, type: 'error' });
    }
  };

  // Hybrid Logistics Handlers (Delivery Boys, KYC Approval, COD Cash Settlement, Rider/Courier Dispatch)
  const openRiderModal = (rider?: DeliveryBoy) => {
    setEditingRider(rider || null);
    setRiderName(rider ? rider.name : '');
    setRiderPhone(rider ? rider.phone : '');
    setRiderEmail(rider ? rider.email : '');
    setRiderIdInput(rider ? rider.riderId : `RDR-${Math.floor(1000 + Math.random() * 9000)}`);
    setRiderPassword(rider ? rider.password : '');
    setRiderVehicleArea(rider ? rider.vehicleArea : '');
    setRiderStatusDraft(rider ? rider.status : 'active');
    setRiderModalOpen(true);
  };

  const handleSaveRider = async (e: React.FormEvent) => {
    e.preventDefault();
    showLoader('Saving delivery partner...');
    const res = await saveDeliveryBoyFirestore({
      id: editingRider?.id,
      docId: editingRider?.docId,
      riderId: riderIdInput,
      name: riderName,
      phone: riderPhone,
      email: riderEmail,
      password: riderPassword,
      vehicleArea: riderVehicleArea,
      kycStatus: editingRider?.kycStatus || 'approved',
      status: riderStatusDraft,
    });
    hideLoader();
    if (res.success && res.rider) {
      setLiveDeliveryBoys(getStoredDeliveryBoysLocal());
      setRiderModalOpen(false);
      showModal({ title: 'Delivery Partner Saved', message: res.message, type: 'success' });
    } else {
      showModal({ title: 'Validation Error', message: res.message, type: 'error' });
    }
  };

  const handleReviewRiderKyc = async (rider: DeliveryBoy, decision: 'approved' | 'rejected') => {
    showLoader(decision === 'approved' ? 'Approving KYC...' : 'Rejecting KYC...');
    const res = await reviewRiderKycFirestore(rider, decision);
    hideLoader();
    setLiveDeliveryBoys(getStoredDeliveryBoysLocal());
    showModal({
      title: decision === 'approved' ? 'Rider KYC Approved' : 'Rider KYC Rejected',
      message: res.message,
      type: decision === 'approved' ? 'success' : 'info',
    });
  };

  const handleToggleRiderStatus = async (rider: DeliveryBoy) => {
    const nextStatus = rider.status === 'active' ? 'inactive' : 'active';
    showLoader('Updating rider status...');
    const res = await toggleDeliveryBoyStatusFirestore(rider, nextStatus);
    hideLoader();
    setLiveDeliveryBoys(getStoredDeliveryBoysLocal());
    showModal({ title: 'Status Updated', message: res.message, type: 'success' });
  };

  const handleDeleteRider = (rider: DeliveryBoy) => {
    showModal({
      title: 'Remove Delivery Partner',
      message: `Remove ${rider.name} (${rider.riderId}) from your delivery fleet?`,
      type: 'error',
      confirmText: 'Remove',
      onConfirm: async () => {
        showLoader('Removing...');
        await deleteDeliveryBoyFirestore(rider);
        hideLoader();
        setLiveDeliveryBoys(getStoredDeliveryBoysLocal());
      },
    });
  };

  const handleSettleRiderCash = (rider: DeliveryBoy) => {
    const cash = Number(rider.codCashInHand || 0);
    if (cash <= 0) {
      showModal({
        title: 'No Cash Pending',
        message: `${rider.name} has ₹0 COD cash in hand to settle.`,
        type: 'info',
      });
      return;
    }
    showModal({
      title: 'Settle Rider COD Cash',
      message: `Confirm you have collected ${formatINR(cash)} COD cash from ${rider.name} (${rider.riderId})? This will reset their COD Cash in Hand to ₹0.`,
      type: 'info',
      confirmText: 'Confirm & Settle Cash',
      onConfirm: async () => {
        showLoader('Settling COD cash...');
        const res = await settleRiderCodCashFirestore(rider, `Collected by ${activeAdminDisplayName}`);
        hideLoader();
        setLiveDeliveryBoys(getStoredDeliveryBoysLocal());
        showModal({
          title: res.success ? 'COD Cash Settled' : 'Error',
          message: res.message,
          type: res.success ? 'success' : 'error',
        });
      },
    });
  };

  const handleAssignOrderRider = async (ord: Order, riderIdValue: string) => {
    const chosen = riderIdValue
      ? activeApprovedRiders.find((r) => (r.docId || r.id) === riderIdValue) || null
      : null;
    showLoader(chosen ? `Assigning ${chosen.name}...` : 'Unassigning rider...');
    const res = await assignOrderRiderFirestore(ord, chosen);
    hideLoader();
    if (res.success) {
      const otpVal = res.otp || ord.deliveryOtp || generateDeliveryOtp();
      setLiveOrders((prev) =>
        prev.map((o) =>
          o.id === ord.id
            ? chosen
              ? {
                  ...o,
                  dispatchMode: 'rider',
                  deliveryBoyId: chosen.docId || chosen.id,
                  deliveryBoyName: chosen.name,
                  deliveryBoyPhone: chosen.phone,
                  deliveryBoyEmail: chosen.email || undefined,
                  deliveryBoyVehicle: chosen.vehicleArea,
                  deliveryOtp: otpVal,
                  courierName: 'Smart Basket Rider',
                }
              : {
                  ...o,
                  dispatchMode: o.trackingId ? 'courier' : undefined,
                  deliveryBoyId: undefined,
                  deliveryBoyName: undefined,
                  deliveryBoyPhone: undefined,
                  deliveryBoyEmail: undefined,
                  deliveryBoyVehicle: undefined,
                  riderLiveLat: undefined,
                  riderLiveLng: undefined,
                }
            : o
        )
      );
      onRefresh();
      showModal({
        title: chosen ? 'Rider Assigned' : 'Rider Unassigned',
        message: res.message,
        type: 'success',
      });
    } else {
      showModal({ title: 'Assignment Error', message: res.message, type: 'error' });
    }
  };

  const openCourierShipModal = (ord: Order) => {
    setCourierShipModalOrder(ord);
    const known = ['Shiprocket', 'Porter', 'Delhivery', 'Borzo', 'BlueDart', 'India Post'];
    if (ord.courierName && known.includes(ord.courierName)) {
      setShipCourierPartner(ord.courierName);
      setShipCustomCourier('');
    } else if (ord.courierName && ord.courierName !== 'Smart Basket Rider') {
      setShipCourierPartner('Other');
      setShipCustomCourier(ord.courierName);
    } else {
      setShipCourierPartner('Shiprocket');
      setShipCustomCourier('');
    }
    setShipAwbNumber(ord.trackingId || '');
    setShipTrackingUrl(ord.trackingUrl || '');
    setShipTrackingNote(ord.trackingNote || '');
  };

  const handleShipViaCourierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courierShipModalOrder) return;
    const resolvedPartner =
      shipCourierPartner === 'Other' ? shipCustomCourier.trim() : shipCourierPartner.trim();
    if (!resolvedPartner || !shipAwbNumber.trim()) {
      showModal({
        title: 'Missing Details',
        message: 'Please enter both the Courier Partner Name and AWB Tracking Number.',
        type: 'error',
      });
      return;
    }

    showLoader(`Shipping via ${resolvedPartner}...`);
    const res = await shipOrderViaCourierFirestore(courierShipModalOrder, {
      courierName: resolvedPartner,
      trackingId: shipAwbNumber.trim(),
      trackingUrl: shipTrackingUrl.trim(),
      trackingNote: shipTrackingNote.trim(),
    });
    hideLoader();
    if (res.success) {
      setLiveOrders((prev) =>
        prev.map((o) =>
          o.id === courierShipModalOrder.id
            ? {
                ...o,
                dispatchMode: 'courier',
                status: 'Shipped',
                courierName: resolvedPartner,
                trackingId: shipAwbNumber.trim(),
                trackingUrl: shipTrackingUrl.trim() || undefined,
                trackingNote: shipTrackingNote.trim() || `Dispatched via ${resolvedPartner}`,
                deliveryBoyId: undefined,
                deliveryBoyName: undefined,
                deliveryBoyPhone: undefined,
                riderLiveLat: undefined,
                riderLiveLng: undefined,
              }
            : o
        )
      );
      setCourierShipModalOrder(null);
      onRefresh();
      showModal({ title: 'Shipped via Courier', message: res.message, type: 'success' });
    } else {
      showModal({ title: 'Dispatch Error', message: res.message, type: 'error' });
    }
  };

  const handleSellerApprovalToggle = async (
    seller: SellerProfile,
    nextStatus: 'approved' | 'pending' | 'blocked'
  ) => {
    showLoader('Updating seller status...');
    const res = await updateSellerStatusFirestore(seller, nextStatus);
    hideLoader();
    setLiveSellers((prev) =>
      prev.map((s) =>
        (s.docId || s.uid || s.id) === (seller.docId || seller.uid || seller.id)
          ? { ...s, status: nextStatus }
          : s
      )
    );
    onRefresh();
    showModal({
      title: res.success ? 'Seller Status Updated' : 'Notice',
      message: res.message,
      type: res.success ? 'success' : 'error',
    });
  };

  const handleMarkSellerPayoutPaid = (seller: SellerProfile, amountToPay: number) => {
    if (amountToPay <= 0) {
      showModal({
        title: 'No Pending Payout',
        message: `${seller.storeName} has no pending payout balance to settle.`,
        type: 'info',
      });
      return;
    }
    showModal({
      title: 'Mark Seller Payout Paid',
      message: `Confirm that ${formatINR(amountToPay)} has been transferred to ${seller.storeName} (${seller.payoutAccount || 'No UPI/Bank saved'})?`,
      type: 'info',
      confirmText: 'Mark Payout Paid',
      onConfirm: async () => {
        showLoader('Marking payout as paid...');
        const res = await markSellerPayoutPaidFirestore(seller, amountToPay);
        hideLoader();
        if (res.success && res.seller) {
          setLiveSellers((prev) =>
            prev.map((s) =>
              (s.docId || s.uid || s.id) === (seller.docId || seller.uid || seller.id)
                ? res.seller!
                : s
            )
          );
          onRefresh();
          showModal({
            title: 'Payout Marked Paid',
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
      },
    });
  };

  const handleFinanceMarkPayoutPaid = async (
    seller: SellerProfile,
    amount: number,
    options: { utrNumber: string; requestId?: string }
  ) => {
    showLoader('Recording payout settlement...');
    const res = await markSellerPayoutPaidFirestore(seller, amount, {
      utrNumber: options.utrNumber,
      requestId: options.requestId,
      paidBy: activeAdminDisplayName,
    });
    hideLoader();
    if (res.success && res.seller) {
      setLiveSellers((prev) =>
        prev.map((s) =>
          (s.docId || s.uid || s.id) === (seller.docId || seller.uid || seller.id)
            ? res.seller!
            : s
        )
      );
      setLivePayoutRequests(getPayoutRequestsLocal());
      onRefresh();
      showModal({
        title: 'Seller Payout Settled ✓',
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
  };

  const handleFinanceSettleRiderCod = async (rider: DeliveryBoy, note: string) => {
    showLoader('Reconciling COD cash handover...');
    const res = await settleRiderCodCashFirestore(rider, note);
    hideLoader();
    if (res.success && res.rider) {
      setLiveDeliveryBoys((prev) =>
        prev.map((r) => ((r.docId || r.id) === (rider.docId || rider.id) ? res.rider! : r))
      );
      onRefresh();
      showModal({
        title: 'COD Handover Settled ✓',
        message: res.message,
        type: 'success',
      });
    } else {
      showModal({
        title: 'Settlement Error',
        message: res.message,
        type: 'error',
      });
    }
  };

  const toggleUserBlock = async (user: User) => {
    const nextStatus: 'active' | 'blocked' = user.status === 'blocked' ? 'active' : 'blocked';
    showLoader(nextStatus === 'blocked' ? 'Blocking user...' : 'Activating user...');
    const res = await toggleUserBlockFirestore(user, nextStatus);
    hideLoader();
    if (!res.success) {
      showModal({ title: 'Error', message: res.message, type: 'error' });
    } else {
      setLiveUsers((prev) => {
        const exists = prev.some(
          (u) =>
            (user.docId && u.docId === user.docId) ||
            (user.uid && u.uid === user.uid) ||
            (user.email && u.email?.toLowerCase() === user.email.toLowerCase()) ||
            u.id === user.id
        );
        if (!exists) {
          return [{ ...user, status: nextStatus }, ...prev];
        }
        return prev.map((u) =>
          (user.docId && u.docId === user.docId) ||
          (user.uid && u.uid === user.uid) ||
          (user.email && u.email?.toLowerCase() === user.email.toLowerCase()) ||
          u.id === user.id
            ? { ...u, status: nextStatus }
            : u
        );
      });
      onRefresh();
    }
  };

  const deleteUser = (user: User) => {
    showModal({
      title: 'Delete User',
      message: 'Are you sure you want to remove this user account from Firestore?',
      type: 'error',
      confirmText: 'Delete',
      onConfirm: async () => {
        showLoader('Deleting...');
        const res = await deleteUserFirestore(user);
        hideLoader();
        if (!res.success) {
          showModal({ title: 'Error', message: res.message, type: 'error' });
        } else {
          onRefresh();
        }
      },
    });
  };

  const handleSaveStoreSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    showLoader('Saving store settings to Firestore...');
    const res = await saveStoreSettingsFirestore(storeSettings);
    hideLoader();
    setStoreSettings(res.settings);
    onRefresh();
    showModal({
      title: res.success ? 'Store Settings Saved' : 'Sync Notice',
      message: res.message,
      type: res.success ? 'success' : 'error',
    });
  };

  const handleGrantAdminRole = async (e: React.FormEvent) => {
    e.preventDefault();
    showLoader('Authorizing staff / admin in Firestore...');
    const res = await grantAdminRoleFirestore({
      email: newAdminEmail,
      name: newAdminName,
      permissionRole: newAdminRole,
      addedBy: activeAdminEmail || activeAdminDisplayName,
    });
    hideLoader();
    if (res.success) {
      setNewAdminEmail('');
      setNewAdminName('');
      setNewAdminRole('full_admin');
    }
    showModal({
      title: res.success ? 'Staff Access Granted' : 'Validation Error',
      message: res.message,
      type: res.success ? 'success' : 'error',
    });
  };

  const handleUpdateStaffPermissionRole = async (
    adminRec: AdminRecord,
    nextRole: AdminPermissionRole
  ) => {
    showLoader('Updating staff permission role...');
    const res = await updateAdminPermissionRoleFirestore(adminRec, nextRole);
    hideLoader();
    showModal({
      title: res.success ? 'Permission Updated' : 'Update Notice',
      message: res.message,
      type: res.success ? 'success' : 'error',
    });
  };

  const handleRevokeAdminRole = (adminRec: AdminRecord) => {
    showModal({
      title: 'Revoke Admin Access',
      message: `Remove Admin privileges from ${adminRec.email}? They will lose Admin Panel access immediately.`,
      type: 'error',
      confirmText: 'Revoke Access',
      onConfirm: async () => {
        showLoader('Revoking admin role...');
        const res = await revokeAdminRoleFirestore(adminRec);
        hideLoader();
        showModal({
          title: res.success ? 'Access Revoked' : 'Cannot Revoke',
          message: res.message,
          type: res.success ? 'success' : 'error',
        });
      },
    });
  };

  const handleBannerPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBannerUploading(true);
    try {
      const compressed = await compressImageFileToDataUrl(file, 1000, 0.78);
      setBannerImageUrl(compressed);
    } catch (err) {
      showModal({
        title: 'Image Upload Error',
        message: err instanceof Error ? err.message : 'Unable to process banner image.',
        type: 'error',
      });
    } finally {
      setBannerUploading(false);
    }
  };

  const handleSaveStoreBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    showLoader('Publishing store banner...');
    const res = await saveStoreBannerFirestore({
      title: bannerTitle,
      subtitle: bannerSubtitle,
      imageUrl: bannerImageUrl,
    });
    hideLoader();
    setStoreBanner(res.banner);
    showModal({
      title: res.banner ? 'Store Banner Published' : 'Store Banner Cleared',
      message: res.message,
      type: 'success',
    });
  };

  const handleClearStoreBanner = async () => {
    showLoader('Removing store banner...');
    const res = await saveStoreBannerFirestore(null);
    hideLoader();
    setStoreBanner(null);
    setBannerTitle('');
    setBannerSubtitle('');
    setBannerImageUrl('');
    showModal({
      title: 'Store Banner Removed',
      message: res.message,
      type: 'success',
    });
  };

  const imageChoices = IMAGE_CHOICES;

  return (
    <div className="min-h-screen bg-[#F1F3F6] pb-20 md:pb-10 overflow-x-hidden max-w-full">
      {/* Admin Top Bar */}
      <header className="sticky top-0 z-40 bg-[#2874F0] text-white shadow-sm">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open admin menu"
              className="w-10 h-10 -ml-1 rounded-xl flex items-center justify-center text-white hover:bg-white/10 shrink-0"
            >
              <i className="fa-solid fa-bars text-lg"></i>
            </button>
            <button type="button" onClick={() => setAdminTab('dashboard')} className="flex items-center gap-1.5 whitespace-nowrap min-w-0">
              <span className="text-base sm:text-lg font-extrabold tracking-tight italic">
                Smart <span className="text-[#FFE500]">Basket</span>
              </span>
              <span className="hidden sm:inline text-[11px] font-semibold text-blue-100">Admin</span>
            </button>
          </div>

          <nav className="hidden lg:flex items-center gap-3 text-xs font-semibold text-blue-100">
            {(['dashboard', 'finance', 'orders', 'products', 'categories', 'promos', 'support', 'delivery_boys', 'sellers', 'users', 'settings'] as AdminTab[])
              .filter((t) => canAccessAdminTab(t))
              .map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setAdminTab(t)}
                className={`whitespace-nowrap transition inline-flex items-center gap-1 ${adminTab === t ? 'text-[#FFE500] font-bold' : 'hover:text-white'}`}
              >
                <span className="capitalize">
                  {t === 'finance'
                    ? 'Finance'
                    : t === 'delivery_boys'
                    ? 'Riders'
                    : t === 'promos'
                    ? 'Coupons'
                    : t === 'support'
                    ? 'Support'
                    : t}
                </span>
                {t === 'finance' && financeAttentionCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-[#FFE500] text-[#2874F0] text-[10px] font-extrabold tabular-nums">
                    {financeAttentionCount}
                  </span>
                )}
                {t === 'support' && supportAttentionCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-[#FFE500] text-[#2874F0] text-[10px] font-extrabold tabular-nums">
                    {supportAttentionCount}
                  </span>
                )}
                {t === 'sellers' && sellerAttentionCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-[#FFE500] text-[#2874F0] text-[10px] font-extrabold tabular-nums">
                    {sellerAttentionCount}
                  </span>
                )}
                {t === 'delivery_boys' && pendingKycRiders.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-[#FB641B] text-white text-[10px] font-extrabold tabular-nums">
                    {pendingKycRiders.length}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (canAccessAdminTab('settings')) setAdminTab('settings');
              }}
              className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/20 transition text-left"
            >
              <span className="w-7 h-7 rounded-full bg-[#FFE500] text-[#2874F0] text-xs font-extrabold flex items-center justify-center shrink-0">
                {activeAdminInitials}
              </span>
              <div className="leading-tight min-w-0">
                <p className="text-[11px] sm:text-xs font-bold text-white truncate max-w-[105px] sm:max-w-none">{activeAdminDisplayName}</p>
                <span className="inline-block text-[9px] font-extrabold uppercase tracking-wide px-1.5 py-0.2 rounded bg-[#FFE500] text-[#2874F0]">
                  {activeAdminRoleLabel}
                </span>
              </div>
            </button>
            <button
              type="button"
              onClick={onExitAdmin}
              className="px-2.5 sm:px-3.5 py-2 rounded-lg bg-white text-[#2874F0] text-xs font-bold hover:bg-blue-50 whitespace-nowrap"
            >
              <i className="fa-solid fa-store sm:mr-1.5"></i>
              <span className="hidden sm:inline">Storefront</span>
            </button>
          </div>
        </div>
      </header>

      {/* Admin Sliding Sidebar */}
      {sidebarOpen && <div onClick={() => setSidebarOpen(false)} className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs" />}
      <aside className={`fixed top-0 left-0 bottom-0 z-50 w-72 bg-white text-slate-900 border-r border-slate-200 shadow-2xl transform transition-transform duration-200 flex flex-col ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="px-5 py-4 bg-[#2874F0] text-white flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-[#FFE500] text-[#2874F0] font-extrabold text-sm flex items-center justify-center shrink-0">
              {activeAdminInitials}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-white truncate">{activeAdminDisplayName}</p>
              <div className="mt-1 flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-[#FFE500] text-[#2874F0] text-[10px] font-extrabold uppercase">
                  Firebase Admin
                </span>
                <span className="text-[11px] text-blue-100 truncate">{activeAdminEmail}</span>
              </div>
            </div>
          </div>
          <button type="button" onClick={() => setSidebarOpen(false)} className="w-9 h-9 rounded-xl flex items-center justify-center text-white hover:bg-white/10 shrink-0">
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>
        <nav className="flex-1 px-3 py-4 space-y-1">
          {[
            { id: 'dashboard', label: 'Dashboard', icon: 'fa-chart-pie' },
            { id: 'finance', label: 'Finance & Settlements', icon: 'fa-scale-balanced', badge: financeAttentionCount },
            { id: 'categories', label: 'Categories', icon: 'fa-tags' },
            { id: 'products', label: 'Products', icon: 'fa-boxes-stacked' },
            { id: 'orders', label: 'Orders', icon: 'fa-receipt' },
            { id: 'support', label: 'Help Desk & Q&A', icon: 'fa-headset', badge: supportAttentionCount },
            { id: 'promos', label: 'Promo Codes & Delivery', icon: 'fa-ticket' },
            { id: 'delivery_boys', label: 'Delivery Boys', icon: 'fa-motorcycle', badge: pendingKycRiders.length },
            { id: 'sellers', label: 'Sellers Management', icon: 'fa-store', badge: sellerAttentionCount },
            { id: 'users', label: 'Users', icon: 'fa-users' },
            { id: 'settings', label: 'Settings', icon: 'fa-gear' },
          ]
            .filter((item) => canAccessAdminTab(item.id as AdminTab))
            .map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setAdminTab(item.id as AdminTab);
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium ${adminTab === item.id ? 'bg-blue-50 text-[#2874F0] font-bold' : 'text-slate-700 hover:bg-slate-100'}`}
            >
              <span className="flex items-center gap-3">
                <i className={`fa-solid ${item.icon} w-5 text-center`}></i>
                <span>{item.label}</span>
              </span>
              {item.badge ? (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold tabular-nums">
                  {item.badge}
                </span>
              ) : null}
            </button>
          ))}
        </nav>
        <div className="p-4 border-t border-slate-100 space-y-2">
          <button
            type="button"
            onClick={() => {
              setSidebarOpen(false);
              onExitAdmin();
            }}
            className="w-full py-2.5 rounded-xl bg-slate-100 text-slate-700 text-sm font-bold hover:bg-slate-200"
          >
            <i className="fa-solid fa-store mr-2"></i>Back to Storefront
          </button>
          <button
            type="button"
            onClick={handleAdminSignOut}
            className="w-full py-2.5 rounded-xl bg-rose-50 text-rose-600 text-sm font-bold hover:bg-rose-100"
          >
            <i className="fa-solid fa-right-from-bracket mr-2"></i>Sign Out Firebase Admin
          </button>
        </div>
      </aside>

      <main className="max-w-6xl w-full mx-auto px-3 sm:px-4 py-5 space-y-6 overflow-x-hidden">
        {adminTab === 'dashboard' && (
          <>
            {/* Admin Profile Section */}
            <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-full bg-[#2874F0] text-[#FFE500] font-extrabold text-base flex items-center justify-center shrink-0 shadow-xs">
                  {activeAdminInitials}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">{activeAdminDisplayName}</h2>
                    <span className="px-2 py-0.5 rounded-sm bg-[#2874F0] text-[#FFE500] text-[10px] font-extrabold uppercase tracking-wide">
                      Verified Firebase Admin
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    Firebase Account: <span className="font-semibold text-slate-700">{activeAdminEmail}</span> · Smart Basket Store Management
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAdminTab('products');
                  openProductModal();
                }}
                className="px-4 py-2.5 rounded-lg bg-[#FB641B] text-white text-xs font-bold hover:bg-[#e55812] transition shrink-0"
              >
                <i className="fa-solid fa-plus mr-1.5"></i>Add Product
              </button>
            </div>

            {flaggedOrdersCount > 0 && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
                    <i className="fa-solid fa-shield-virus text-base"></i>
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold text-rose-950">
                      Automated Fraud Alert: {flaggedOrdersCount} Suspicious Order{flaggedOrdersCount === 1 ? '' : 's'} Flagged
                    </h2>
                    <p className="text-xs text-rose-800 mt-0.5">
                      Detected high-risk signals (failed Delivery OTPs, high-value new-account COD, rapid bursts, or blocked pincodes/users).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOrderFraudFilter('flagged');
                    setAdminTab('orders');
                  }}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold transition shrink-0"
                >
                  Review Fraud Alerts
                </button>
              </div>
            )}

            <div>
              <h1 className="text-lg font-extrabold text-slate-900">Dashboard Overview</h1>
              <p className="text-xs text-slate-500">Real-time store catalog, orders &amp; customers synced with Firestore</p>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-3.5 sm:gap-5">
              {[
                { label: 'Total Users', value: liveUsers.length, icon: 'fa-users', color: 'bg-blue-50 text-[#2874F0]' },
                { label: 'Orders', value: liveOrders.length, icon: 'fa-bag-shopping', color: 'bg-amber-50 text-amber-600' },
                { label: 'Revenue', value: formatINR(revenue), icon: 'fa-indian-rupee-sign', color: 'bg-emerald-50 text-[#388E3C]' },
                { label: 'Active Products', value: activeProducts, icon: 'fa-boxes-stacked', color: 'bg-indigo-50 text-indigo-600' },
                { label: 'Cancellations', value: cancellations, icon: 'fa-circle-xmark', color: 'bg-rose-50 text-rose-600' },
                { label: 'Shipments', value: shipments, icon: 'fa-truck-fast', color: 'bg-teal-50 text-teal-600' },
              ].map((stat) => (
                <div key={stat.label} className="bg-white rounded-xl border border-slate-200/80 p-4 flex items-center gap-3.5">
                  <span className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${stat.color}`}>
                    <i className={`fa-solid ${stat.icon} text-lg`}></i>
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-500">{stat.label}</p>
                    <p className="text-base sm:text-xl font-extrabold text-slate-900 font-mono tabular-nums truncate">{stat.value}</p>
                  </div>
                </div>
              ))}
            </div>

            <div>
              <h2 className="text-sm font-bold text-slate-800 mb-3">Quick Actions</h2>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <button type="button" onClick={() => { setAdminTab('products'); openProductModal(); }} className="p-4 rounded-xl bg-[#2874F0] text-white hover:bg-[#1e60d5] transition flex items-center gap-3">
                  <i className="fa-solid fa-plus-circle text-lg text-[#FFE500]"></i>
                  <span className="text-xs font-bold">Add Product</span>
                </button>
                <button type="button" onClick={() => setAdminTab('products')} className="p-4 rounded-xl bg-white border border-slate-200 text-slate-800 hover:border-[#2874F0] transition flex items-center gap-3">
                  <i className="fa-solid fa-pen-to-square text-[#2874F0] text-lg"></i>
                  <span className="text-xs font-bold">Manage Products</span>
                </button>
                <button type="button" onClick={() => setAdminTab('orders')} className="p-4 rounded-xl bg-white border border-slate-200 text-slate-800 hover:border-[#2874F0] transition flex items-center gap-3">
                  <i className="fa-solid fa-truck text-[#FB641B] text-lg"></i>
                  <span className="text-xs font-bold">Manage Orders</span>
                </button>
                <button type="button" onClick={() => setAdminTab('delivery_boys')} className="p-4 rounded-xl bg-white border border-slate-200 text-slate-800 hover:border-[#2874F0] transition flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2.5">
                    <i className="fa-solid fa-motorcycle text-[#2874F0] text-lg"></i>
                    <span className="text-xs font-bold">Delivery Boys ({approvedRiders.length})</span>
                  </span>
                  {pendingKycRiders.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold tabular-nums">
                      {pendingKycRiders.length} KYC
                    </span>
                  )}
                </button>
                <button type="button" onClick={() => setAdminTab('sellers')} className="p-4 rounded-xl bg-white border border-slate-200 text-slate-800 hover:border-[#2874F0] transition flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2.5">
                    <i className="fa-solid fa-store text-[#388E3C] text-lg"></i>
                    <span className="text-xs font-bold">Sellers ({liveSellers.length})</span>
                  </span>
                  {pendingSellersCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold tabular-nums">
                      {pendingSellersCount}
                    </span>
                  )}
                </button>
                <button type="button" onClick={() => setAdminTab('support')} className="p-4 rounded-xl bg-white border border-slate-200 text-slate-800 hover:border-[#2874F0] transition flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2.5">
                    <i className="fa-solid fa-headset text-[#2874F0] text-lg"></i>
                    <span className="text-xs font-bold">Help Desk ({openTicketsCount})</span>
                  </span>
                  {supportAttentionCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold tabular-nums">
                      {supportAttentionCount}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Live Sales, Revenue, Top Categories, COD vs Razorpay & GST Reports */}
            <AdminAnalyticsPanel
              orders={liveOrders}
              products={products}
              categories={categories}
              storeSettings={storeSettings}
              showModal={(title, message, type) => showModal({ title, message, type })}
            />
          </>
        )}

        {adminTab === 'categories' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h1 className="text-xl font-extrabold text-slate-900">Categories</h1>
              <button type="button" onClick={() => openCategoryModal()} className="px-4 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition">
                <i className="fa-solid fa-plus mr-1.5"></i>Add Category
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {categories.map((cat) => (
                <div key={cat.id} className="bg-white rounded-xl border border-slate-200/80 p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img src={cat.image} alt={cat.name} referrerPolicy="no-referrer" className="w-14 h-14 rounded-full object-cover bg-slate-100 shrink-0" />
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 truncate">{cat.name}</h3>
                      <p className="text-xs text-slate-500 tabular-nums">{products.filter((p) => p.cat_id === cat.id).length} products</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => openCategoryModal(cat)} className="w-10 h-10 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center justify-center">
                      <i className="fa-solid fa-pen text-xs"></i>
                    </button>
                    <button type="button" onClick={() => deleteCategory(cat)} className="w-10 h-10 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 flex items-center justify-center">
                      <i className="fa-solid fa-trash text-xs"></i>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {adminTab === 'products' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h1 className="text-xl font-extrabold text-slate-900">Products ({products.length})</h1>
              <button type="button" onClick={() => openProductModal()} className="px-4 py-2.5 rounded-lg bg-[#FB641B] text-white text-xs font-bold hover:bg-[#e55812] transition">
                <i className="fa-solid fa-plus mr-1.5"></i>Add Product
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {products.map((prod) => (
                <div key={prod.id} className="bg-white rounded-xl border border-slate-200/80 p-4 flex gap-3.5 items-center">
                  <img src={prod.image} alt={prod.name} referrerPolicy="no-referrer" className="w-20 h-20 rounded-lg object-cover bg-slate-100 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[11px] font-medium text-slate-500 truncate">{categories.find((c) => c.id === prod.cat_id)?.name || 'General'}</p>
                    <h3 className="text-sm font-bold text-slate-900 truncate">{prod.name}</h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-extrabold text-slate-900 font-mono tabular-nums">{formatINR(prod.price)}</span>
                      <span className="text-slate-400 line-through font-mono tabular-nums">{formatINR(getEffectiveMrp(prod.price, prod.mrp))}</span>
                      {prod.stock <= 0 ? (
                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-extrabold uppercase">
                          Out of Stock
                        </span>
                      ) : prod.stock <= 5 ? (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-extrabold">
                          Low Stock: {prod.stock}
                        </span>
                      ) : (
                        <span className="font-semibold text-[#388E3C]">Stock: {prod.stock}</span>
                      )}
                    </div>
                    {/* Warehouse Stock Allocation */}
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {Object.entries(
                        normalizeWarehouseStockMap(
                          prod.warehouseStock,
                          prod.stock,
                          prod.primaryWarehouseId || DEFAULT_WAREHOUSE_HUB_ID
                        )
                      ).map(([hubId, qty]) => {
                        const hub = warehouses.find((w) => w.id === hubId);
                        const label = hub ? hub.name.split(' - ')[0] : 'Bawana Hub';
                        return (
                          <span
                            key={hubId}
                            className="text-[10px] font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded tabular-nums"
                          >
                            {label}: {qty}
                          </span>
                        );
                      })}
                    </div>
                    <div className="mt-2.5 flex items-center gap-2">
                      <button type="button" onClick={() => openProductModal(prod)} className="px-3 py-1.5 rounded-lg bg-blue-50 text-[#2874F0] text-xs font-bold hover:bg-blue-100">
                        <i className="fa-solid fa-pen mr-1"></i>Edit
                      </button>
                      <button type="button" onClick={() => deleteProduct(prod)} className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-600 text-xs font-bold hover:bg-rose-100">
                        <i className="fa-solid fa-trash mr-1"></i>Delete
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {adminTab === 'orders' && (() => {
          const returnRequestedCount = liveOrders.filter((o) => o.status === 'Return Requested').length;
          const visibleOrders =
            orderFraudFilter === 'flagged'
              ? liveOrders.filter((o) => fraudMap.get(o.id)?.flagged)
              : liveOrders;
          return (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-xl font-extrabold text-slate-900">Orders ({liveOrders.length})</h1>
                  {flaggedOrdersCount > 0 && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-100 border border-rose-300 text-rose-900 text-xs font-extrabold">
                      <i className="fa-solid fa-triangle-exclamation text-[11px]"></i>
                      <span>{flaggedOrdersCount} Fraud Risk</span>
                    </span>
                  )}
                  {returnRequestedCount > 0 && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-100 border border-amber-300 text-amber-900 text-xs font-extrabold">
                      <i className="fa-solid fa-rotate-left text-[11px]"></i>
                      <span>{returnRequestedCount} Return Requested</span>
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">Update any order status, review automated fraud alerts, courier tracking, or process 7-day return/refund requests live</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5">
                  <button
                    type="button"
                    onClick={() => setOrderFraudFilter('all')}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition ${
                      orderFraudFilter === 'all'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All Orders
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderFraudFilter('flagged')}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition inline-flex items-center gap-1 ${
                      orderFraudFilter === 'flagged'
                        ? 'bg-rose-600 text-white shadow-2xs'
                        : 'text-rose-700 hover:bg-rose-50'
                    }`}
                  >
                    <i className="fa-solid fa-shield-virus text-[11px]"></i>
                    <span>Fraud Alerts ({flaggedOrdersCount})</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const res = exportOrdersToCsv(visibleOrders, 'smart-basket-admin-orders');
                    showModal({
                      title: 'CSV Report Exported',
                      message: `Downloaded ${res.filename} with ${res.exportedCount} order record${res.exportedCount === 1 ? '' : 's'}.`,
                      type: 'success',
                    });
                  }}
                  className="px-3.5 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition shrink-0"
                >
                  <i className="fa-solid fa-file-csv text-[#FFE500]"></i>
                  <span>Export Orders CSV</span>
                </button>
              </div>
            </div>
            {/* Mobile Responsive Order Cards (Zero horizontal overflow on 360px–414px) */}
            <div className="md:hidden space-y-3">
              {visibleOrders.length === 0 ? (
                <div className="bg-white rounded-xl border border-slate-200/80 p-8 text-center text-xs text-slate-500">
                  {orderFraudFilter === 'flagged'
                    ? 'No suspicious orders flagged by automated fraud checks.'
                    : 'No orders placed yet.'}
                </div>
              ) : (
                visibleOrders.map((ord) => {
                  const normalizedValue = normalizeOrderStatus(ord.status);
                  const isReturnReq = normalizedValue === 'Return Requested';
                  const isReturnApproved = normalizedValue === 'Return Approved';
                  const isActiveDispatchable = !['Delivered', 'Cancelled', 'Refunded'].includes(normalizedValue);
                  const isCourierDispatched = ord.dispatchMode === 'courier' || (!ord.deliveryBoyId && Boolean(ord.trackingId));
                  const fraud = fraudMap.get(ord.id);
                  return (
                    <div
                      key={`mob-${ord.docId || ord.id}`}
                      onClick={() => {
                        setSelectedOrderId(ord.id);
                        populateTrackingDrafts(ord);
                        setAdminTab('order_detail');
                      }}
                      className={`w-full max-w-full overflow-hidden rounded-xl border p-3.5 space-y-3 cursor-pointer transition ${
                        fraud?.flagged
                          ? 'bg-rose-50/70 border-rose-300'
                          : isReturnReq
                          ? 'bg-amber-50/70 border-amber-300'
                          : 'bg-white border-slate-200/80'
                      }`}
                    >
                      {/* Top Row: Order ID + Date + Amount */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-sm font-extrabold text-slate-900 tabular-nums">
                              #{ord.id}
                            </span>
                            {fraud?.flagged && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold uppercase tracking-wide">
                                Fraud Risk ({fraud.level})
                              </span>
                            )}
                            {ord.fraudReviewStatus === 'cleared' && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold uppercase tracking-wide">
                                Verified Safe
                              </span>
                            )}
                            {isReturnReq && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-extrabold uppercase tracking-wide">
                                Return Requested
                              </span>
                            )}
                          </div>
                          {fraud?.flagged && fraud.reasons[0] && (
                            <p className="text-[11px] font-semibold text-rose-700 mt-1">
                              <i className="fa-solid fa-triangle-exclamation mr-1 text-[10px]"></i>
                              {fraud.reasons[0]}
                            </p>
                          )}
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {new Date(ord.created_at).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono text-sm font-extrabold text-slate-900 tabular-nums">
                            {formatINR(ord.total_amount)}
                          </p>
                          <p className="text-[10px] font-semibold text-slate-500">
                            {ord.paymentMethod || 'Cash on Delivery'}
                          </p>
                        </div>
                      </div>

                      {/* Customer Summary */}
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-700 pt-2 border-t border-slate-100">
                        <span className="font-bold text-slate-900 truncate">{ord.name}</span>
                        <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                          {ord.phone}
                        </span>
                      </div>

                      {/* Live Status Selector */}
                      <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Order Status
                        </label>
                        <select
                          aria-label={`Mobile status for order #${ord.id}`}
                          value={normalizedValue}
                          onChange={(e) =>
                            handleQuickOrderStatusUpdate(ord, e.target.value as OrderStatus)
                          }
                          className={`w-full min-w-0 h-9 px-2.5 rounded-lg border text-xs font-bold focus:outline-none focus:border-[#2874F0] ${
                            normalizedValue === 'Delivered' || normalizedValue === 'Refunded'
                              ? 'bg-emerald-50 border-emerald-200 text-[#2E7D32]'
                              : normalizedValue === 'Return Requested'
                              ? 'bg-amber-100 border-amber-300 text-amber-900'
                              : normalizedValue === 'Cancelled'
                              ? 'bg-rose-50 border-rose-200 text-rose-700'
                              : 'bg-blue-50 border-blue-200 text-[#2874F0]'
                          }`}
                        >
                          {ORDER_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        {ord.returnReason && (
                          <p className="text-[11px] font-semibold text-amber-800 break-words">
                            <i className="fa-solid fa-rotate-left mr-1 text-[10px]"></i>
                            {ord.returnResolution || 'Return'}: {ord.returnReason}
                          </p>
                        )}
                      </div>

                      {/* Hybrid Dispatch Controls (Full-width stacked inside card, zero overflow) */}
                      <div className="space-y-2 pt-2 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Hybrid Dispatch (Rider / Courier)
                        </p>
                        {isActiveDispatchable && (
                          <div className="grid grid-cols-1 gap-2">
                            <select
                              aria-label={`Mobile assign rider for order #${ord.id}`}
                              value={ord.deliveryBoyId || ''}
                              onChange={(e) => handleAssignOrderRider(ord, e.target.value)}
                              className="w-full min-w-0 h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:border-[#2874F0] focus:outline-none"
                            >
                              <option value="">— Assign Rider —</option>
                              {activeApprovedRiders.map((r) => (
                                <option key={r.docId || r.id} value={r.docId || r.id}>
                                  {r.name} ({r.riderId})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => openCourierShipModal(ord)}
                              className="w-full h-9 px-3 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold transition inline-flex items-center justify-center gap-1.5"
                            >
                              <i className="fa-solid fa-box-open text-[11px] text-[#FFE500]"></i>
                              <span>Ship via Courier</span>
                            </button>
                          </div>
                        )}

                        {ord.deliveryBoyName ? (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[#2874F0] font-bold">
                              <i className="fa-solid fa-motorcycle mr-1"></i>
                              {ord.deliveryBoyName}
                            </span>
                            {ord.deliveryOtp && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-mono font-extrabold">
                                OTP: {ord.deliveryOtp}
                              </span>
                            )}
                            {typeof ord.riderLiveLat === 'number' && typeof ord.riderLiveLng === 'number' && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                                GPS Live
                              </span>
                            )}
                          </div>
                        ) : isCourierDispatched ? (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold">
                              <i className="fa-solid fa-truck-fast mr-1"></i>
                              {ord.courierName || 'Courier'}
                            </span>
                            {ord.trackingId && (
                              <span className="font-mono text-[11px] font-bold text-slate-700 break-all">
                                AWB: {ord.trackingId}
                              </span>
                            )}
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-400">
                            {activeApprovedRiders.length === 0
                              ? 'No active riders yet (use Courier or approve riders)'
                              : 'Awaiting Rider or Courier dispatch'}
                          </p>
                        )}
                      </div>

                      {/* Card Footer Actions */}
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOrderId(ord.id);
                            populateTrackingDrafts(ord);
                            setAdminTab('order_detail');
                          }}
                          className="text-xs font-bold text-[#2874F0] hover:underline"
                        >
                          View Details <i className="fa-solid fa-chevron-right text-[10px] ml-0.5"></i>
                        </button>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isReturnReq && (
                            <button
                              type="button"
                              onClick={() => handleQuickOrderStatusUpdate(ord, 'Return Approved')}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-600 text-white text-[11px] font-bold hover:bg-amber-700 transition"
                            >
                              Approve Return
                            </button>
                          )}
                          {(isReturnReq || isReturnApproved) && (
                            <button
                              type="button"
                              onClick={() => handleQuickOrderStatusUpdate(ord, 'Refunded')}
                              className="px-2.5 py-1.5 rounded-lg bg-[#2E7D32] text-white text-[11px] font-bold hover:bg-emerald-800 transition"
                            >
                              Mark Refunded
                            </button>
                          )}
                          {ord.fraudReviewStatus !== 'cleared' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleFraudReviewAction(
                                  ord,
                                  'cleared',
                                  'Verified & approved safe by Admin'
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold transition"
                            >
                              Verify / Approve
                            </button>
                          )}
                          {ord.fraudReviewStatus !== 'under_review' &&
                            ord.fraudReviewStatus !== 'blocked' && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleFraudReviewAction(
                                    ord,
                                    'under_review',
                                    'Flagged suspicious by Admin for verification'
                                  )
                                }
                                className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold transition"
                              >
                                Flag Suspicious
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => setLabelModalOrder(ord)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold transition inline-flex items-center gap-1"
                          >
                            <i className="fa-solid fa-qrcode text-[11px] text-[#FFE500]"></i>
                            <span>Print Shipping Label</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setInvoiceModalOrder(ord)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition inline-flex items-center gap-1"
                          >
                            <i className="fa-solid fa-print text-[11px] text-[#2874F0]"></i>
                            <span>Print Invoice</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openTrackingModal(ord)}
                            className="px-3 py-1.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition inline-flex items-center gap-1.5"
                          >
                            <i className="fa-solid fa-truck-fast text-[11px]"></i>
                            <span>Tracking</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Orders Table */}
            <div className="hidden md:block bg-white rounded-xl border border-slate-200/80 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      <th className="py-3 px-4">Order ID</th>
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Amount</th>
                      <th className="py-3 px-4">Live Status</th>
                      <th className="py-3 px-4">Hybrid Dispatch (Own Rider / Courier)</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {visibleOrders.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                          {orderFraudFilter === 'flagged'
                            ? 'No suspicious orders flagged by automated fraud checks.'
                            : 'No orders placed yet.'}
                        </td>
                      </tr>
                    ) : (
                      visibleOrders.map((ord) => {
                        const normalizedValue = normalizeOrderStatus(ord.status);
                        const isReturnReq = normalizedValue === 'Return Requested';
                        const isReturnApproved = normalizedValue === 'Return Approved';
                        const isActiveDispatchable = !['Delivered', 'Cancelled', 'Refunded'].includes(normalizedValue);
                        const isCourierDispatched = ord.dispatchMode === 'courier' || (!ord.deliveryBoyId && Boolean(ord.trackingId));
                        const fraud = fraudMap.get(ord.id);
                        return (
                          <tr
                            key={ord.docId || ord.id}
                            onClick={() => {
                              setSelectedOrderId(ord.id);
                              populateTrackingDrafts(ord);
                              setAdminTab('order_detail');
                            }}
                            className={`cursor-pointer transition ${
                              fraud?.flagged
                                ? 'bg-rose-50/70 hover:bg-rose-50'
                                : isReturnReq
                                ? 'bg-amber-50/70 hover:bg-amber-50'
                                : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="py-3.5 px-4 font-mono font-bold text-slate-900 tabular-nums">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>#{ord.id}</span>
                                {fraud?.flagged && (
                                  <span
                                    title={fraud.reasons.join(' · ')}
                                    className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-sans text-[9px] font-extrabold uppercase tracking-wide"
                                  >
                                    Fraud Risk ({fraud.level})
                                  </span>
                                )}
                                {ord.fraudReviewStatus === 'cleared' && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-sans text-[9px] font-extrabold uppercase tracking-wide">
                                    Safe
                                  </span>
                                )}
                                {isReturnReq && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white font-sans text-[9px] font-extrabold uppercase tracking-wide">
                                    Return Requested
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] font-sans font-normal text-slate-400">
                                {new Date(ord.created_at).toLocaleDateString('en-IN')}
                              </div>
                              {fraud?.flagged && fraud.reasons[0] && (
                                <p className="text-[10px] font-sans font-semibold text-rose-700 mt-1 max-w-[200px] truncate" title={fraud.reasons.join(' | ')}>
                                  {fraud.reasons[0]}
                                </p>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <p className="font-semibold text-slate-800">{ord.name}</p>
                              <p className="text-[10px] text-slate-500">{ord.paymentMethod || 'Cash on Delivery'}</p>
                            </td>
                            <td className="py-3.5 px-4 font-mono font-bold text-slate-900 tabular-nums">{formatINR(ord.total_amount)}</td>
                            <td
                              className="py-2.5 px-4"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <select
                                aria-label={`Status for order #${ord.id}`}
                                value={normalizedValue}
                                onChange={(e) =>
                                  handleQuickOrderStatusUpdate(ord, e.target.value as OrderStatus)
                                }
                                className={`h-9 px-2.5 rounded-lg border text-xs font-bold focus:outline-none focus:border-[#2874F0] ${
                                  normalizedValue === 'Delivered' || normalizedValue === 'Refunded'
                                    ? 'bg-emerald-50 border-emerald-200 text-[#2E7D32]'
                                    : normalizedValue === 'Return Requested'
                                    ? 'bg-amber-100 border-amber-300 text-amber-900'
                                    : normalizedValue === 'Cancelled'
                                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                                    : 'bg-blue-50 border-blue-200 text-[#2874F0]'
                                }`}
                              >
                                {ORDER_STATUS_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                              {ord.returnReason && (
                                <p className="mt-1 text-[11px] font-semibold text-amber-800 max-w-[200px] truncate" title={ord.returnReason}>
                                  <i className="fa-solid fa-rotate-left mr-1 text-[10px]"></i>
                                  {ord.returnResolution || 'Return'}: {ord.returnReason}
                                </p>
                              )}
                            </td>
                            <td
                              className="py-2.5 px-4 text-xs"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="space-y-1.5 min-w-[230px]">
                                {isActiveDispatchable && (
                                  <div className="flex items-center gap-1.5">
                                    <select
                                      aria-label={`Assign rider for order #${ord.id}`}
                                      value={ord.deliveryBoyId || ''}
                                      onChange={(e) => handleAssignOrderRider(ord, e.target.value)}
                                      className="h-8 flex-1 px-2 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-800 focus:border-[#2874F0] focus:outline-none"
                                    >
                                      <option value="">— Assign Rider —</option>
                                      {activeApprovedRiders.map((r) => (
                                        <option key={r.docId || r.id} value={r.docId || r.id}>
                                          {r.name} ({r.riderId})
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      onClick={() => openCourierShipModal(ord)}
                                      className="h-8 px-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-[11px] font-bold whitespace-nowrap transition inline-flex items-center gap-1"
                                    >
                                      <i className="fa-solid fa-box-open text-[10px] text-[#FFE500]"></i>
                                      <span>Ship via Courier</span>
                                    </button>
                                  </div>
                                )}

                                {ord.deliveryBoyName ? (
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                    <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[#2874F0] font-bold">
                                      <i className="fa-solid fa-motorcycle mr-1"></i>
                                      {ord.deliveryBoyName}
                                    </span>
                                    {ord.deliveryOtp && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-mono font-extrabold">
                                        OTP: {ord.deliveryOtp}
                                      </span>
                                    )}
                                    {typeof ord.riderLiveLat === 'number' && typeof ord.riderLiveLng === 'number' && (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                                        GPS Live
                                      </span>
                                    )}
                                    {ord.deliveryAttempts && ord.deliveryAttempts.length > 0 && (
                                      <span
                                        title={ord.lastFailedAttemptReason || 'Failed delivery attempt'}
                                        className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold"
                                      >
                                        Failed ×{ord.deliveryAttempts.length}: {ord.lastFailedAttemptReason || 'RTO'}
                                      </span>
                                    )}
                                  </div>
                                ) : isCourierDispatched ? (
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                    <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold">
                                      <i className="fa-solid fa-truck-fast mr-1"></i>
                                      {ord.courierName || 'Courier'}
                                    </span>
                                    {ord.trackingId && (
                                      <span className="font-mono text-[11px] font-bold text-slate-700">
                                        AWB: {ord.trackingId}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-400">
                                    {activeApprovedRiders.length === 0
                                      ? 'No active riders yet (use Courier or approve riders)'
                                      : 'Awaiting Rider or Courier dispatch'}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td
                              className="py-2.5 px-4 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                {isReturnReq && (
                                  <button
                                    type="button"
                                    onClick={() => handleQuickOrderStatusUpdate(ord, 'Return Approved')}
                                    className="px-2.5 py-1.5 rounded-lg bg-amber-600 text-white text-[11px] font-bold hover:bg-amber-700 transition whitespace-nowrap"
                                  >
                                    Approve Return
                                  </button>
                                )}
                                {(isReturnReq || isReturnApproved) && (
                                  <button
                                    type="button"
                                    onClick={() => handleQuickOrderStatusUpdate(ord, 'Refunded')}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#2E7D32] text-white text-[11px] font-bold hover:bg-emerald-800 transition whitespace-nowrap"
                                  >
                                    Mark Refunded
                                  </button>
                                )}
                                {ord.fraudReviewStatus !== 'cleared' ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleFraudReviewAction(
                                        ord,
                                        'cleared',
                                        'Verified & approved safe by Admin'
                                      )
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold transition whitespace-nowrap"
                                  >
                                    Verify / Approve
                                  </button>
                                ) : null}
                                {ord.fraudReviewStatus !== 'under_review' &&
                                  ord.fraudReviewStatus !== 'blocked' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleFraudReviewAction(
                                          ord,
                                          'under_review',
                                          'Flagged suspicious by Admin'
                                        )
                                      }
                                      className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold transition whitespace-nowrap"
                                    >
                                      Flag Suspicious
                                    </button>
                                  )}
                                <button
                                  type="button"
                                  onClick={() => setLabelModalOrder(ord)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold transition whitespace-nowrap inline-flex items-center gap-1"
                                >
                                  <i className="fa-solid fa-qrcode text-[11px] text-[#FFE500]"></i>
                                  <span>Print Shipping Label</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInvoiceModalOrder(ord)}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition whitespace-nowrap inline-flex items-center gap-1"
                                >
                                  <i className="fa-solid fa-print text-[11px] text-[#2874F0]"></i>
                                  <span>Print Invoice</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openTrackingModal(ord)}
                                  className="px-3 py-1.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition whitespace-nowrap inline-flex items-center gap-1.5"
                                >
                                  <i className="fa-solid fa-truck-fast text-[11px]"></i>
                                  <span>Tracking</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          );
        })()}

        {adminTab === 'order_detail' && activeOrder && (
          <div className="space-y-5 max-w-4xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => setAdminTab('orders')} className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50">
                  <i className="fa-solid fa-arrow-left text-xs"></i>
                </button>
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900 font-mono">Order #{activeOrder.id}</h1>
                  <p className="text-xs text-slate-500">
                    {new Date(activeOrder.created_at).toLocaleString('en-IN')} · Current: <strong className="text-[#2874F0]">{getOrderStatusLabel(activeOrder.status)}</strong>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setLabelModalOrder(activeOrder)}
                  className="px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-900 border border-slate-300 text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                >
                  <i className="fa-solid fa-qrcode text-[#0F172A]"></i>
                  <span>Print Shipping Label</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInvoiceModalOrder(activeOrder)}
                  className="px-3.5 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                >
                  <i className="fa-solid fa-print text-[#FFE500]"></i>
                  <span>Print Invoice</span>
                </button>
                <a
                  href={buildWhatsAppOrderShareUrl(activeOrder, activeOrder.phone)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                >
                  <i className="fa-brands fa-whatsapp text-sm"></i>
                  <span>Share Order on WhatsApp</span>
                </a>
              </div>
            </div>

            {(() => {
              const activeFraud = fraudMap.get(activeOrder.id);
              if (!activeFraud) return null;
              const isFlagged = activeFraud.flagged;
              return (
                <div
                  className={`rounded-xl border p-4 space-y-3 ${
                    isFlagged
                      ? 'border-rose-300 bg-rose-50'
                      : activeOrder.fraudReviewStatus === 'cleared'
                      ? 'border-emerald-200 bg-emerald-50/70'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold uppercase tracking-wide ${
                          activeFraud.level === 'HIGH'
                            ? 'bg-rose-600 text-white'
                            : activeFraud.level === 'MEDIUM'
                            ? 'bg-amber-600 text-white'
                            : 'bg-emerald-600 text-white'
                        }`}
                      >
                        Fraud Risk: {activeFraud.level} ({activeFraud.score}/100)
                      </span>
                      {typeof activeOrder.failedOtpAttempts === 'number' &&
                        activeOrder.failedOtpAttempts > 0 && (
                          <span className="text-[11px] font-bold text-rose-700">
                            Failed Delivery OTPs: {activeOrder.failedOtpAttempts}
                          </span>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleFraudReviewAction(activeOrder, 'cleared', 'Verified safe by Admin')
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                      >
                        Approve Safe
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleFraudReviewAction(
                            activeOrder,
                            'under_review',
                            'Placed on hold for manual verification'
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition"
                      >
                        Hold Review
                      </button>
                      {activeOrder.status !== 'Cancelled' && (
                        <button
                          type="button"
                          onClick={() =>
                            handleFraudReviewAction(
                              activeOrder,
                              'blocked',
                              'Cancelled due to automated fraud risk alert'
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition"
                        >
                          Block &amp; Cancel
                        </button>
                      )}
                    </div>
                  </div>
                  {activeFraud.reasons.length > 0 ? (
                    <ul className="text-xs text-slate-800 space-y-1 list-disc list-inside">
                      {activeFraud.reasons.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-slate-600">
                      No automated fraud risk anomalies detected for this order.
                    </p>
                  )}
                </div>
              );
            })()}

            {activeOrder.status === 'Cancelled' && activeOrder.cancelReason && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900 flex items-start gap-2.5">
                <i className="fa-solid fa-ban text-rose-600 mt-0.5 shrink-0"></i>
                <div>
                  <p className="font-extrabold">Order Cancelled by Customer</p>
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
                        {activeOrder.returnRequestId ? ` (${activeOrder.returnRequestId})` : ''}
                      </span>
                    </div>
                    {activeOrder.returnReason && (
                      <p className="text-xs text-amber-900">
                        <strong>Customer Reason:</strong> {activeOrder.returnReason}
                      </p>
                    )}
                    {activeOrder.returnProofPhoto && (
                      <p className="text-[11px] font-semibold text-amber-800">
                        <i className="fa-solid fa-camera mr-1"></i>
                        Photo proof submitted by customer
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {activeOrder.status !== 'Return Approved' && activeOrder.status !== 'Refunded' && (
                    <button
                      type="button"
                      onClick={() => handleQuickOrderStatusUpdate(activeOrder, 'Return Approved')}
                      className="px-3.5 py-2 rounded-lg bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 transition"
                    >
                      Approve Return
                    </button>
                  )}
                  {activeOrder.status !== 'Refunded' && (
                    <button
                      type="button"
                      onClick={() => handleQuickOrderStatusUpdate(activeOrder, 'Refunded')}
                      className="px-3.5 py-2 rounded-lg bg-[#2E7D32] text-white text-xs font-bold hover:bg-emerald-800 transition"
                    >
                      Mark Refunded
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="grid md:grid-cols-2 gap-4">
              <div className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-2.5">
                <h2 className="text-xs font-bold text-slate-500 uppercase">Customer &amp; Delivery</h2>
                <p className="text-sm font-bold text-slate-900">{activeOrder.name}</p>
                <p className="text-xs text-slate-600"><i className="fa-solid fa-phone mr-1.5"></i>{activeOrder.phone}</p>
                {activeOrder.email && (
                  <p className="text-xs text-slate-600"><i className="fa-solid fa-envelope mr-1.5"></i>{activeOrder.email}</p>
                )}
                <p className="text-xs text-slate-600"><i className="fa-solid fa-location-dot mr-1.5"></i>{activeOrder.address}</p>
                <p className="text-xs text-slate-600"><i className="fa-solid fa-wallet mr-1.5"></i>{activeOrder.paymentMethod || 'Cash on Delivery'}</p>

                {/* Hybrid Dispatch Control on Order Detail */}
                <div className="pt-3 mt-2 border-t border-slate-100 space-y-2">
                  <p className="text-[11px] font-bold uppercase text-slate-500">Hybrid Dispatch</p>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <select
                      value={activeOrder.deliveryBoyId || ''}
                      onChange={(e) => handleAssignOrderRider(activeOrder, e.target.value)}
                      className="h-9 w-full sm:flex-1 min-w-0 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
                    >
                      <option value="">— Assign Own Rider —</option>
                      {activeApprovedRiders.map((r) => (
                        <option key={r.docId || r.id} value={r.docId || r.id}>
                          {r.name} ({r.riderId})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => openCourierShipModal(activeOrder)}
                      className="h-9 w-full sm:w-auto px-3 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
                    >
                      <i className="fa-solid fa-box-open text-[#FFE500]"></i>
                      <span>Ship via Courier</span>
                    </button>
                  </div>
                  {activeOrder.deliveryBoyName && (
                    <div className="rounded-lg bg-blue-50 border border-blue-200 p-2.5 text-xs space-y-1">
                      <p className="font-bold text-[#2874F0]">
                        <i className="fa-solid fa-motorcycle mr-1.5"></i>
                        Rider: {activeOrder.deliveryBoyName} ({activeOrder.deliveryBoyPhone})
                      </p>
                      {activeOrder.deliveryOtp && (
                        <p className="font-mono font-extrabold text-amber-900">
                          4-Digit Delivery OTP: {activeOrder.deliveryOtp}
                        </p>
                      )}
                      {typeof activeOrder.riderLiveLat === 'number' && typeof activeOrder.riderLiveLng === 'number' && (
                        <a
                          href={`https://www.google.com/maps?q=${activeOrder.riderLiveLat},${activeOrder.riderLiveLng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-emerald-700 font-bold hover:underline"
                        >
                          <i className="fa-solid fa-location-crosshairs"></i>
                          <span>View Rider Live GPS Pin</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>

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
                    {getCourierTrackingUrl(activeOrder.courierName, activeOrder.trackingId, activeOrder.trackingUrl) && (
                      <a
                        href={getCourierTrackingUrl(activeOrder.courierName, activeOrder.trackingId, activeOrder.trackingUrl)}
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
                onSubmit={(e) => handleSaveOrderTracking(activeOrder, e)}
                className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-3"
              >
                <h2 className="text-xs font-bold text-slate-500 uppercase">Update Tracking &amp; Status</h2>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Order Status</label>
                  <select
                    value={orderStatusDraft}
                    onChange={(e) => setOrderStatusDraft(e.target.value as OrderStatus)}
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-900"
                  >
                    {ORDER_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Courier Partner</label>
                    <select
                      value={trackingCourierDraft}
                      onChange={(e) => setTrackingCourierDraft(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-900"
                    >
                      {COURIER_PARTNERS.map((partner) => (
                        <option key={partner} value={partner}>
                          {partner}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">AWB / Tracking No.</label>
                    <input
                      type="text"
                      value={trackingIdDraft}
                      onChange={(e) => setTrackingIdDraft(e.target.value)}
                      placeholder="e.g. DLV948271630IN"
                      className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Live Location / Hub Note</label>
                  <input
                    type="text"
                    value={trackingNoteDraft}
                    onChange={(e) => setTrackingNoteDraft(e.target.value)}
                    placeholder="e.g. Dispatched from Bawana Warehouse, Delhi"
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Custom Tracking URL <span className="text-slate-400 font-normal">(optional, auto-links if empty)</span>
                  </label>
                  <input
                    type="text"
                    value={trackingUrlDraft}
                    onChange={(e) => setTrackingUrlDraft(e.target.value)}
                    placeholder="https://..."
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900"
                  />
                </div>
                <button type="submit" className="w-full h-10 rounded-lg bg-[#2874F0] text-white text-sm font-bold hover:bg-[#1e60d5] transition">
                  Save Tracking Update
                </button>
              </form>
            </div>
            <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">Ordered Items</h2>
                <span className="text-sm font-extrabold font-mono tabular-nums">{formatINR(activeOrder.total_amount)}</span>
              </div>
              <div className="divide-y divide-slate-100">
                {activeOrder.items.map((it) => (
                  <div key={it.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <img src={it.product_image} alt={it.product_name} referrerPolicy="no-referrer" className="w-12 h-12 rounded-lg object-cover bg-slate-100" />
                      <div>
                        <p className="text-sm font-bold text-slate-900">{it.product_name}</p>
                        {it.selectedVariant && (
                          <p className="text-[11px] font-semibold text-[#2874F0]">{it.selectedVariant}</p>
                        )}
                        <p className="text-xs text-slate-500 font-mono">{formatINR(it.price)} × {it.quantity}</p>
                      </div>
                    </div>
                    <span className="text-sm font-extrabold font-mono tabular-nums">{formatINR(it.price * it.quantity)}</span>
                  </div>
                ))}
              </div>
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Items Subtotal</span>
                  <span className="font-mono font-semibold">
                    {formatINR(
                      activeOrder.subtotal ??
                        activeOrder.items.reduce((sum, it) => sum + it.price * it.quantity, 0)
                    )}
                  </span>
                </div>
                {Number(activeOrder.couponDiscount || 0) > 0 && (
                  <div className="flex justify-between text-emerald-700 font-semibold">
                    <span>Promo Code ({activeOrder.couponCode || 'COUPON'})</span>
                    <span className="font-mono">-{formatINR(Number(activeOrder.couponDiscount || 0))}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Delivery Charge</span>
                  <span className="font-mono font-semibold">
                    {Number(activeOrder.deliveryFee || 0) > 0
                      ? formatINR(Number(activeOrder.deliveryFee || 0))
                      : 'FREE'}
                  </span>
                </div>
                {Number(activeOrder.platformFee || 0) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Platform Fee</span>
                    <span className="font-mono font-semibold">{formatINR(Number(activeOrder.platformFee || 0))}</span>
                  </div>
                )}
                <div className="pt-1.5 border-t border-slate-200 flex justify-between text-sm font-extrabold text-slate-900">
                  <span>Grand Total</span>
                  <span className="font-mono tabular-nums">{formatINR(activeOrder.total_amount)}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {adminTab === 'delivery_boys' && (
          <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-extrabold text-slate-900">
                    Delivery Boys &amp; Fleet KYC ({approvedRiders.length})
                  </h1>
                  {pendingKycRiders.length > 0 && (
                    <span className="px-2.5 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-900 text-xs font-extrabold">
                      {pendingKycRiders.length} Pending KYC Request{pendingKycRiders.length === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Verify applicant Aadhaar, Driving License &amp; Selfie KYC, manage active riders, and settle COD Cash in Hand.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openRiderModal()}
                className="px-4 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition inline-flex items-center gap-1.5"
              >
                <i className="fa-solid fa-plus"></i>
                <span>Add Delivery Boy</span>
              </button>
            </div>

            {/* Fleet & COD Cash Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white rounded-xl border border-slate-200/80 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500">Pending KYC</p>
                <p className="text-xl font-extrabold text-amber-600 font-mono mt-0.5">{pendingKycRiders.length}</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200/80 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500">Approved Riders</p>
                <p className="text-xl font-extrabold text-slate-900 font-mono mt-0.5">{approvedRiders.length}</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200/80 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500">Active On Duty</p>
                <p className="text-xl font-extrabold text-[#2E7D32] font-mono mt-0.5">{activeApprovedRiders.length}</p>
              </div>
              <div className="bg-gradient-to-br from-emerald-600 to-emerald-700 rounded-xl p-3.5 text-white">
                <p className="text-[11px] font-semibold text-emerald-100">Fleet COD Cash in Hand</p>
                <p className="text-xl font-extrabold font-mono mt-0.5">{formatINR(totalCodCashInHand)}</p>
              </div>
            </div>

            {/* Section 1: Pending KYC Requests */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wide flex items-center gap-2">
                  <i className="fa-solid fa-id-card text-amber-600"></i>
                  <span>Pending KYC Requests ({pendingKycRiders.length})</span>
                </h2>
              </div>

              {pendingKycRiders.length === 0 ? (
                <div className="bg-white rounded-xl border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500">
                  No pending rider KYC applications right now. When riders apply via &ldquo;Join as Delivery Partner&rdquo;, their Aadhaar, Driving License &amp; Selfie appear here for review.
                </div>
              ) : (
                <div className="space-y-4">
                  {pendingKycRiders.map((applicant) => (
                    <div
                      key={applicant.docId || applicant.id}
                      className="bg-white rounded-2xl border-2 border-amber-300 shadow-xs p-4 sm:p-5 space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-extrabold text-slate-900">{applicant.name}</h3>
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold uppercase">
                              Pending KYC
                            </span>
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-[#2874F0] font-mono text-[11px] font-bold">
                              {applicant.riderId}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                            <span><i className="fa-solid fa-phone mr-1 text-slate-400"></i>{applicant.phone}</span>
                            <span><i className="fa-solid fa-location-dot mr-1 text-slate-400"></i>{applicant.areaPincode || applicant.vehicleArea}</span>
                            <span><i className="fa-solid fa-motorcycle mr-1 text-slate-400"></i>{applicant.vehicleType || 'Vehicle'} {applicant.vehicleNumber ? `(${applicant.vehicleNumber})` : ''}</span>
                            {applicant.aadhaarNumber && (
                              <span className="font-mono font-bold text-slate-800">
                                Aadhaar: {applicant.aadhaarNumber}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400">
                            Applied {new Date(applicant.kycSubmittedAt || applicant.created_at).toLocaleString('en-IN')} · Login PIN: <span className="font-mono font-bold text-slate-700">{applicant.password}</span>
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleReviewRiderKyc(applicant, 'approved')}
                            className="px-4 py-2 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 text-white text-xs font-extrabold transition inline-flex items-center gap-1.5"
                          >
                            <i className="fa-solid fa-circle-check"></i>
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReviewRiderKyc(applicant, 'rejected')}
                            className="px-4 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold transition inline-flex items-center gap-1.5"
                          >
                            <i className="fa-solid fa-circle-xmark"></i>
                            <span>Reject</span>
                          </button>
                        </div>
                      </div>

                      {/* Uploaded KYC Document Thumbnails */}
                      <div className="grid grid-cols-3 gap-3">
                        {[
                          { label: 'Aadhaar Card', src: applicant.aadhaarPhoto },
                          { label: 'Driving License', src: applicant.drivingLicensePhoto },
                          { label: 'Live Selfie', src: applicant.selfiePhoto },
                        ].map((docItem) => (
                          <div key={docItem.label} className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                            <p className="text-[10px] font-bold text-slate-600 uppercase mb-1.5 text-center">
                              {docItem.label}
                            </p>
                            {docItem.src ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setKycLightbox({
                                    title: `${applicant.name} — ${docItem.label}`,
                                    subtitle: `${applicant.riderId} · Phone: ${applicant.phone}${applicant.aadhaarNumber ? ` · Aadhaar: ${applicant.aadhaarNumber}` : ''}`,
                                    src: docItem.src!,
                                  })
                                }
                                className="group relative w-full h-24 sm:h-28 rounded-lg overflow-hidden border border-slate-200 bg-white block"
                              >
                                <img
                                  src={docItem.src}
                                  alt={docItem.label}
                                  className="w-full h-full object-cover group-hover:scale-105 transition"
                                />
                                <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-bold">
                                  Tap to Zoom
                                </span>
                              </button>
                            ) : (
                              <div className="h-24 sm:h-28 rounded-lg bg-slate-100 flex items-center justify-center text-[10px] text-slate-400">
                                Not uploaded
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section 2: Approved Riders & COD Cash Ledger */}
            <div className="space-y-3">
              <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wide flex items-center gap-2">
                <i className="fa-solid fa-wallet text-emerald-600"></i>
                <span>Approved Delivery Partners &amp; COD Cash Ledger ({approvedRiders.length})</span>
              </h2>

              {approvedRiders.length === 0 ? (
                <div className="bg-white rounded-xl border border-slate-200/80 p-8 text-center space-y-2">
                  <i className="fa-solid fa-motorcycle text-3xl text-slate-300"></i>
                  <p className="text-sm font-bold text-slate-700">No approved delivery partners yet</p>
                  <p className="text-xs text-slate-500">
                    Approve a Pending KYC request above or click &ldquo;Add Delivery Boy&rdquo; to onboard a rider immediately.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {approvedRiders.map((rider) => {
                    const assignedCount = liveOrders.filter(
                      (o) =>
                        o.deliveryBoyId === (rider.docId || rider.id) &&
                        !['Delivered', 'Cancelled', 'Refunded'].includes(o.status)
                    ).length;
                    const completedCount = liveOrders.filter(
                      (o) => o.deliveryBoyId === (rider.docId || rider.id) && o.status === 'Delivered'
                    ).length;
                    const cashInHand = Number(rider.codCashInHand || 0);

                    return (
                      <div
                        key={rider.docId || rider.id}
                        className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3.5 shadow-2xs"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center overflow-hidden shrink-0">
                              {rider.selfiePhoto ? (
                                <img src={rider.selfiePhoto} alt={rider.name} className="w-full h-full object-cover" />
                              ) : (
                                <i className="fa-solid fa-motorcycle text-[#2874F0] text-lg"></i>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <h3 className="text-sm font-extrabold text-slate-900 truncate">{rider.name}</h3>
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                                  {rider.riderId}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                                    rider.status === 'active'
                                      ? 'bg-emerald-50 text-[#2E7D32] border border-emerald-200'
                                      : 'bg-slate-100 text-slate-500 border border-slate-200'
                                  }`}
                                >
                                  {rider.status}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 truncate mt-0.5">
                                {rider.phone} · {rider.vehicleArea}
                              </p>
                              <p className="text-[11px] text-slate-400">
                                PIN: <span className="font-mono font-bold text-slate-700">{rider.password}</span> · Active: <strong>{assignedCount}</strong> · Delivered: <strong>{completedCount}</strong>
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Automatic COD Cash in Hand Box + Settle Cash Button */}
                        <div
                          className={`rounded-xl p-3 border flex items-center justify-between gap-3 ${
                            cashInHand > 0
                              ? 'bg-amber-50 border-amber-300'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                              COD Cash in Hand
                            </p>
                            <p
                              className={`text-lg font-extrabold font-mono tabular-nums ${
                                cashInHand > 0 ? 'text-amber-900' : 'text-slate-700'
                              }`}
                            >
                              {formatINR(cashInHand)}
                            </p>
                            {Number(rider.totalCodSettled || 0) > 0 && (
                              <p className="text-[10px] text-emerald-700 font-semibold">
                                Total Settled: {formatINR(Number(rider.totalCodSettled || 0))}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={cashInHand <= 0}
                            onClick={() => handleSettleRiderCash(rider)}
                            className="px-3.5 py-2 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-extrabold transition whitespace-nowrap inline-flex items-center gap-1.5"
                          >
                            <i className="fa-solid fa-hand-holding-dollar"></i>
                            <span>Settle Cash</span>
                          </button>
                        </div>

                        {/* KYC Document Quick Links (if uploaded) */}
                        {(rider.aadhaarPhoto || rider.drivingLicensePhoto || rider.selfiePhoto) && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="text-slate-400 font-semibold">KYC Docs:</span>
                            {rider.aadhaarPhoto && (
                              <button
                                type="button"
                                onClick={() =>
                                  setKycLightbox({
                                    title: `${rider.name} — Aadhaar Card`,
                                    subtitle: `${rider.riderId} · Aadhaar: ${rider.aadhaarNumber || 'Verified'}`,
                                    src: rider.aadhaarPhoto!,
                                  })
                                }
                                className="px-2 py-0.5 rounded bg-blue-50 text-[#2874F0] font-bold hover:underline"
                              >
                                Aadhaar
                              </button>
                            )}
                            {rider.drivingLicensePhoto && (
                              <button
                                type="button"
                                onClick={() =>
                                  setKycLightbox({
                                    title: `${rider.name} — Driving License`,
                                    subtitle: `${rider.riderId} · ${rider.vehicleArea}`,
                                    src: rider.drivingLicensePhoto!,
                                  })
                                }
                                className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold hover:underline"
                              >
                                License
                              </button>
                            )}
                            {rider.selfiePhoto && (
                              <button
                                type="button"
                                onClick={() =>
                                  setKycLightbox({
                                    title: `${rider.name} — Live Selfie`,
                                    subtitle: `${rider.riderId} · Phone: ${rider.phone}`,
                                    src: rider.selfiePhoto!,
                                  })
                                }
                                className="px-2 py-0.5 rounded bg-orange-50 text-[#FB641B] font-bold hover:underline"
                              >
                                Selfie
                              </button>
                            )}
                          </div>
                        )}

                        {/* Actions */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => handleToggleRiderStatus(rider)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                              rider.status === 'active'
                                ? 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                                : 'bg-emerald-50 text-[#2E7D32] hover:bg-emerald-100'
                            }`}
                          >
                            {rider.status === 'active' ? 'Mark Inactive' : 'Mark Active'}
                          </button>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openRiderModal(rider)}
                              className="px-3 py-1.5 rounded-lg bg-blue-50 text-[#2874F0] text-xs font-bold hover:bg-blue-100"
                            >
                              <i className="fa-solid fa-pen mr-1"></i>Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRider(rider)}
                              className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-600 text-xs font-bold hover:bg-rose-100"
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

            {rejectedKycRiders.length > 0 && (
              <div className="space-y-2 pt-2">
                <h3 className="text-xs font-bold uppercase text-slate-400">
                  Rejected KYC Applications ({rejectedKycRiders.length})
                </h3>
                <div className="space-y-2">
                  {rejectedKycRiders.map((rej) => (
                    <div
                      key={rej.docId || rej.id}
                      className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-bold text-slate-800">{rej.name}</span>
                        <span className="text-slate-500 ml-2">{rej.phone} · {rej.vehicleArea}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleReviewRiderKyc(rej, 'approved')}
                          className="px-2.5 py-1 rounded bg-emerald-50 text-[#2E7D32] font-bold hover:bg-emerald-100"
                        >
                          Re-Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRider(rej)}
                          className="px-2.5 py-1 rounded bg-rose-50 text-rose-600 font-bold hover:bg-rose-100"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {adminTab === 'sellers' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-extrabold text-slate-900">Sellers Management ({liveSellers.length})</h1>
                  {pendingSellersCount > 0 && (
                    <span className="px-2.5 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-900 text-xs font-extrabold">
                      {pendingSellersCount} Pending KYC
                    </span>
                  )}
                  {pendingPayoutSellersCount > 0 && (
                    <span className="px-2.5 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 text-[#1B5E20] text-xs font-extrabold">
                      {pendingPayoutSellersCount} Payout Request{pendingPayoutSellersCount === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Review seller KYC, Bank/UPI payout IDs, 10% platform commission earnings, approve/block stores, and settle payouts.
                </p>
              </div>
            </div>

            {liveSellers.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200/80 p-10 text-center space-y-2">
                <i className="fa-solid fa-store text-3xl text-slate-300"></i>
                <p className="text-sm font-bold text-slate-700">No sellers registered yet</p>
                <p className="text-xs text-slate-500">
                  When a user registers via Become a Seller / Seller Hub, their KYC &amp; payout details will appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {liveSellers.map((seller) => {
                  const status = normalizeSellerStatus(seller.status);
                  const sellerProducts = products.filter(
                    (p) =>
                      (p.sellerEmail && p.sellerEmail.toLowerCase() === seller.email.toLowerCase()) ||
                      (p.sellerId && (p.sellerId === seller.uid || p.sellerId === seller.id))
                  );
                  const sellerProductCount = sellerProducts.length;
                  const sellerProductIdSet = new Set(sellerProducts.map((p) => p.id));
                  const sellerId = seller.uid || seller.id;
                  const sellerDeliveredSales = liveOrders
                    .filter((o) => o.status === 'Delivered')
                    .reduce((sum, ord) => {
                      const scoped = filterOrderForSeller(ord, sellerId, seller.email, sellerProductIdSet);
                      return sum + (scoped ? scoped.total_amount : 0);
                    }, 0);
                  const earnings = calculateSellerEarnings(sellerDeliveredSales, seller);
                  const hasRequestedPayout = earnings.pendingPayout > 0;
                  const payoutActionAmount = hasRequestedPayout
                    ? earnings.pendingPayout
                    : earnings.withdrawableBalance;

                  return (
                    <div
                      key={seller.docId || seller.uid || seller.id}
                      className={`bg-white rounded-xl border p-4 sm:p-5 space-y-4 ${
                        hasRequestedPayout
                          ? 'border-amber-300 shadow-xs'
                          : 'border-slate-200/80'
                      }`}
                    >
                      {/* Top Header & Actions */}
                      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-extrabold text-slate-900 truncate">{seller.storeName}</h3>
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-extrabold uppercase ${
                                status === 'approved'
                                  ? 'bg-emerald-50 text-[#2E7D32] border border-emerald-200'
                                  : status === 'blocked'
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                            >
                              {status === 'approved' ? 'Approved' : status === 'blocked' ? 'Blocked' : 'Pending Approval'}
                            </span>
                            {hasRequestedPayout && (
                              <span className="px-2 py-0.5 rounded bg-amber-500 text-white text-[10px] font-extrabold uppercase tracking-wide">
                                Payout Requested: {formatINR(earnings.pendingPayout)}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-600">
                            Joined {new Date(seller.created_at).toLocaleDateString('en-IN')} ·{' '}
                            <span className="font-semibold text-slate-800 tabular-nums">
                              {sellerProductCount} listed product{sellerProductCount === 1 ? '' : 's'}
                            </span>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleSellerApprovalToggle(seller, 'approved')}
                            disabled={status === 'approved'}
                            className={`px-3 py-2 rounded-lg text-xs font-bold transition ${
                              status === 'approved'
                                ? 'bg-[#2E7D32] text-white cursor-default'
                                : 'bg-emerald-50 text-[#2E7D32] hover:bg-emerald-100'
                            }`}
                          >
                            <i className="fa-solid fa-circle-check mr-1"></i>
                            {status === 'approved' ? 'Approved' : 'Approve Seller'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSellerApprovalToggle(seller, 'pending')}
                            disabled={status === 'pending'}
                            className={`px-3 py-2 rounded-lg text-xs font-bold transition ${
                              status === 'pending'
                                ? 'bg-amber-600 text-white cursor-default'
                                : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                            }`}
                          >
                            Pending
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSellerApprovalToggle(seller, 'blocked')}
                            disabled={status === 'blocked'}
                            className={`px-3 py-2 rounded-lg text-xs font-bold transition ${
                              status === 'blocked'
                                ? 'bg-rose-600 text-white cursor-default'
                                : 'bg-rose-50 text-rose-600 hover:bg-rose-100'
                            }`}
                          >
                            <i className="fa-solid fa-ban mr-1"></i>
                            {status === 'blocked' ? 'Blocked' : 'Block Seller'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMarkSellerPayoutPaid(seller, payoutActionAmount)}
                            disabled={payoutActionAmount <= 0}
                            className="px-3.5 py-2 rounded-lg bg-[#2874F0] text-white text-xs font-extrabold hover:bg-[#1e60d5] disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed transition inline-flex items-center gap-1.5"
                          >
                            <i className="fa-solid fa-money-check-dollar"></i>
                            <span>
                              {payoutActionAmount > 0
                                ? `Mark Payout Paid (${formatINR(payoutActionAmount)})`
                                : 'Mark Payout Paid'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* KYC & Payout Details Grid */}
                      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 text-xs">
                        <div>
                          <p className="text-[10px] font-bold uppercase text-slate-400">Owner &amp; Contact</p>
                          <p className="font-bold text-slate-900 mt-0.5">{seller.ownerName}</p>
                          <p className="text-slate-600 truncate">{seller.email}</p>
                          <p className="text-slate-600 font-mono">{seller.phone || 'No mobile'}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase text-slate-400">Pickup Address &amp; Pincode</p>
                          <p className="text-slate-700 mt-0.5 leading-snug">
                            {seller.pickupAddress || 'Not specified'}
                          </p>
                          {seller.pickupPincode && (
                            <p className="mt-0.5 font-mono font-bold text-slate-800">
                              PIN: {seller.pickupPincode}
                            </p>
                          )}
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase text-slate-400">GSTIN / Tax KYC</p>
                          <p className="font-mono font-bold text-slate-800 mt-0.5">
                            {seller.gstOrPan || 'Not Provided'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase text-slate-400">Bank Account / UPI ID</p>
                          <p className="font-mono font-extrabold text-[#2874F0] mt-0.5 break-all">
                            {seller.payoutAccount || 'Not Provided'}
                          </p>
                          {seller.lastPayoutPaidAt && (
                            <p className="text-[10px] text-emerald-700 mt-0.5">
                              Last paid: {new Date(seller.lastPayoutPaidAt).toLocaleDateString('en-IN')}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Seller Earnings & Pending Payout Strip */}
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                        <div className="rounded-lg border border-slate-200/80 px-3 py-2">
                          <p className="text-[10px] font-semibold text-slate-500">Delivered Sales</p>
                          <p className="font-mono font-extrabold text-slate-900 tabular-nums mt-0.5">
                            {formatINR(earnings.grossDelivered)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-rose-100 bg-rose-50/40 px-3 py-2">
                          <p className="text-[10px] font-semibold text-rose-700">Platform Fee (10%)</p>
                          <p className="font-mono font-extrabold text-rose-700 tabular-nums mt-0.5">
                            {formatINR(earnings.platformFee)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-emerald-100 bg-emerald-50/40 px-3 py-2">
                          <p className="text-[10px] font-semibold text-[#2E7D32]">Net Earnings</p>
                          <p className="font-mono font-extrabold text-[#2E7D32] tabular-nums mt-0.5">
                            {formatINR(earnings.netEarnings)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200/80 px-3 py-2">
                          <p className="text-[10px] font-semibold text-slate-500">Total Paid Out</p>
                          <p className="font-mono font-extrabold text-slate-800 tabular-nums mt-0.5">
                            {formatINR(earnings.totalPaidOut)}
                          </p>
                        </div>
                        <div
                          className={`rounded-lg border px-3 py-2 col-span-2 sm:col-span-1 ${
                            hasRequestedPayout
                              ? 'border-amber-300 bg-amber-50'
                              : 'border-slate-200/80 bg-slate-50/60'
                          }`}
                        >
                          <p
                            className={`text-[10px] font-bold ${
                              hasRequestedPayout ? 'text-amber-900' : 'text-slate-500'
                            }`}
                          >
                            {hasRequestedPayout ? 'Pending Payout' : 'Unsettled Balance'}
                          </p>
                          <p
                            className={`font-mono font-extrabold tabular-nums mt-0.5 ${
                              hasRequestedPayout ? 'text-amber-900' : 'text-slate-900'
                            }`}
                          >
                            {formatINR(payoutActionAmount)}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {adminTab === 'users' && (
          <AdminUsersPanel
            users={liveUsers}
            orders={liveOrders}
            onToggleUserBlock={toggleUserBlock}
            onDeleteUser={deleteUser}
          />
        )}

        {adminTab === 'settings' && (
          <div className="max-w-4xl grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* Store Banner (Home Screen) — Firestore settings/banner */}
            <form
              onSubmit={handleSaveStoreBanner}
              className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                    Store Banner (Home Screen)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Saved to Firestore (<span className="font-mono">settings/banner</span>). Leave blank to hide all promo banners from Home.
                  </p>
                </div>
                {storeBanner && (storeBanner.title || storeBanner.imageUrl) && (
                  <span className="text-[11px] font-bold text-[#2E7D32] shrink-0">Live</span>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Banner Title
                </label>
                <input
                  type="text"
                  value={bannerTitle}
                  onChange={(e) => setBannerTitle(e.target.value)}
                  placeholder="e.g. Festive Deals Live Now"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Subtitle (optional)
                </label>
                <input
                  type="text"
                  value={bannerSubtitle}
                  onChange={(e) => setBannerSubtitle(e.target.value)}
                  placeholder="Short description shown on the banner"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Banner Image URL
                  </label>
                  <label className="text-[11px] font-bold text-[#2874F0] hover:underline cursor-pointer">
                    <i className="fa-solid fa-upload mr-1"></i>
                    {bannerUploading ? 'Compressing...' : 'Upload Image'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleBannerPhotoUpload}
                      disabled={bannerUploading}
                      className="hidden"
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={bannerImageUrl}
                  onChange={(e) => setBannerImageUrl(e.target.value)}
                  placeholder="https://example.com/banner.jpg (or leave blank)"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>

              {/* Live Preview */}
              <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
                {bannerImageUrl.trim() || bannerTitle.trim() ? (
                  bannerImageUrl.trim() ? (
                    <div className="relative aspect-[16/6] bg-slate-200">
                      <img
                        src={bannerImageUrl.trim()}
                        alt={bannerTitle || 'Banner preview'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      {(bannerTitle.trim() || bannerSubtitle.trim()) && (
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent flex flex-col justify-end p-3">
                          {bannerTitle.trim() && (
                            <p className="text-sm font-extrabold text-white leading-tight">
                              {bannerTitle.trim()}
                            </p>
                          )}
                          {bannerSubtitle.trim() && (
                            <p className="text-[11px] text-white/90 line-clamp-1 mt-0.5">
                              {bannerSubtitle.trim()}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-4 bg-[#2874F0] text-white">
                      <p className="text-sm font-extrabold">{bannerTitle.trim()}</p>
                      {bannerSubtitle.trim() && (
                        <p className="text-xs text-blue-100 mt-0.5">{bannerSubtitle.trim()}</p>
                      )}
                    </div>
                  )
                ) : (
                  <div className="p-4 text-center text-xs text-slate-500">
                    No active banner — Home Screen stays clean without promotional ads.
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="submit"
                  className="flex-1 h-11 rounded-xl bg-[#2874F0] text-white text-sm font-bold hover:bg-[#1e60d5] transition"
                >
                  Save Store Banner
                </button>
                {(storeBanner || bannerTitle || bannerSubtitle || bannerImageUrl) && (
                  <button
                    type="button"
                    onClick={handleClearStoreBanner}
                    className="h-11 px-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-100 transition whitespace-nowrap"
                  >
                    Remove
                  </button>
                )}
              </div>
            </form>

            {/* Firestore Store Settings & Authorized Firebase Admins (RBAC) */}
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-full bg-[#2874F0] text-[#FFE500] font-extrabold text-base flex items-center justify-center shrink-0">
                  {activeAdminInitials}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-extrabold text-slate-900 truncate">{activeAdminDisplayName}</h2>
                    <span className="px-2 py-0.5 rounded-sm bg-[#2874F0] text-[#FFE500] text-[10px] font-extrabold uppercase tracking-wide">
                      Firebase Verified
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">{activeAdminEmail}</p>
                </div>
              </div>

              {/* Store Profile & GST Settings synced to Firestore settings/store */}
              <form onSubmit={handleSaveStoreSettings} className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-3.5">
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                    Store Settings (Firestore Synced)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Synced live to <span className="font-mono">settings/store</span> across all devices.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Store Brand Name</label>
                  <input
                    type="text"
                    value={storeSettings.storeName}
                    onChange={(e) => setStoreSettings((s) => ({ ...s, storeName: e.target.value }))}
                    required
                    className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Support Email</label>
                    <input
                      type="email"
                      value={storeSettings.supportEmail}
                      onChange={(e) => setStoreSettings((s) => ({ ...s, supportEmail: e.target.value }))}
                      required
                      className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Support Phone</label>
                    <input
                      type="text"
                      value={storeSettings.supportPhone}
                      onChange={(e) => setStoreSettings((s) => ({ ...s, supportPhone: e.target.value }))}
                      required
                      className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    GSTIN <span className="font-normal text-slate-400">(optional — leave blank for Unregistered / Composition)</span>
                  </label>
                  <input
                    type="text"
                    value={storeSettings.gstin}
                    onChange={(e) => setStoreSettings((s) => ({ ...s, gstin: e.target.value.toUpperCase() }))}
                    placeholder="Leave empty for Retail Bill of Supply (₹0 GST)"
                    className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Registered Business Address</label>
                  <input
                    type="text"
                    value={storeSettings.businessAddress}
                    onChange={(e) => setStoreSettings((s) => ({ ...s, businessAddress: e.target.value }))}
                    className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full h-11 rounded-xl bg-[#2874F0] text-white text-sm font-bold hover:bg-[#1e60d5] transition"
                >
                  Save Store Settings to Firestore
                </button>
              </form>

              {/* Staff & Sub-Admin Permissions Manager (RBAC) */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    Staff &amp; Sub-Admin Permissions
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Assign granular Admin Panel roles in Firestore <span className="font-mono">admins</span>: Full Admin, Orders &amp; Dispatch Only, or Inventory &amp; Catalog Only.
                  </p>
                </div>

                <form onSubmit={handleGrantAdminRole} className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="email"
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      required
                      placeholder="Staff / Sub-Admin Firebase email"
                      className="h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs focus:bg-white focus:border-[#2874F0] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={newAdminName}
                      onChange={(e) => setNewAdminName(e.target.value)}
                      placeholder="Staff name (optional)"
                      className="h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs focus:bg-white focus:border-[#2874F0] focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={newAdminRole}
                      onChange={(e) => setNewAdminRole(e.target.value as AdminPermissionRole)}
                      className="h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                    >
                      <option value="full_admin">Full Admin (All Modules)</option>
                      <option value="orders_only">Orders Only (Orders, Riders &amp; Support)</option>
                      <option value="inventory_only">Inventory Only (Products, Categories &amp; Coupons)</option>
                    </select>
                    <button
                      type="submit"
                      className="h-10 rounded-xl bg-[#2E7D32] text-white text-xs font-bold hover:bg-emerald-800 transition"
                    >
                      <i className="fa-solid fa-user-shield mr-1.5"></i>Grant Staff Access
                    </button>
                  </div>
                </form>

                <div className="divide-y divide-slate-100">
                  {liveAdmins.length === 0 ? (
                    <p className="text-xs text-slate-400 py-2">
                      Synced with Firestore <span className="font-mono">admins</span> collection.
                    </p>
                  ) : (
                    liveAdmins.map((adm) => {
                      const roleVal: AdminPermissionRole = adm.permissionRole || 'full_admin';
                      return (
                        <div key={adm.docId || adm.uid} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-slate-900 truncate">{adm.name}</p>
                            <p className="text-[11px] text-slate-500 truncate">{adm.email}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <select
                              aria-label={`Permission role for ${adm.email}`}
                              value={roleVal}
                              onChange={(e) =>
                                handleUpdateStaffPermissionRole(
                                  adm,
                                  e.target.value as AdminPermissionRole
                                )
                              }
                              className="h-8 px-2 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-700 focus:border-[#2874F0] focus:outline-none"
                            >
                              <option value="full_admin">Full Admin</option>
                              <option value="orders_only">Orders Only</option>
                              <option value="inventory_only">Inventory Only</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => handleRevokeAdminRole(adm)}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-600 text-[11px] font-bold hover:bg-rose-100 shrink-0"
                            >
                              Revoke
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {/* Fraud Protection & Two-Factor Auth (2FA) Security Settings (Full Width) */}
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Fraud Protection &amp; Two-Factor Authentication (2FA)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Synced to Firestore (<span className="font-mono">settings/security</span>). Orders matching blocked pincodes or high-risk signals trigger automatic Fraud Alerts.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 2FA Policies */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                    2FA Security Enforcement
                  </p>
                  <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-800 cursor-pointer">
                    <span>Require 2FA Verification for Admin Portal</span>
                    <input
                      type="checkbox"
                      checked={securitySettings.requireAdmin2FA}
                      disabled={savingSecurity}
                      onChange={(e) => handleToggleSecurityFlag('requireAdmin2FA', e.target.checked)}
                      className="w-4 h-4 accent-[#2874F0]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-800 cursor-pointer">
                    <span>Require 2FA Verification for Seller Payouts</span>
                    <input
                      type="checkbox"
                      checked={securitySettings.requireSellerPayout2FA}
                      disabled={savingSecurity}
                      onChange={(e) =>
                        handleToggleSecurityFlag('requireSellerPayout2FA', e.target.checked)
                      }
                      className="w-4 h-4 accent-[#2874F0]"
                    />
                  </label>
                </div>

                {/* Blocked Pincodes */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                    Blocked High-Risk Pincodes ({securitySettings.blockedPincodes.length})
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={blockedPinInput}
                      onChange={(e) =>
                        setBlockedPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="Enter 6-digit pincode"
                      className="flex-1 h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs font-mono focus:border-[#2874F0] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={savingSecurity || blockedPinInput.length !== 6}
                      onClick={handleAddBlockedPincode}
                      className="px-3.5 h-9 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50 transition"
                    >
                      Block Pin
                    </button>
                  </div>
                  {securitySettings.blockedPincodes.length === 0 ? (
                    <p className="text-[11px] text-slate-500">No blocked pincodes configured.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {securitySettings.blockedPincodes.map((pin) => (
                        <span
                          key={pin}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-100 text-rose-800 text-xs font-mono font-bold"
                        >
                          {pin}
                          <button
                            type="button"
                            onClick={() => handleRemoveBlockedPincode(pin)}
                            className="hover:text-rose-950 font-sans"
                            aria-label={`Remove blocked pincode ${pin}`}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Razorpay Payment Verification Audit Log (Full Width) */}
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    Razorpay Payment Audit Log
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Real-time Firestore <span className="font-mono">payment_audit_logs</span> recording payment IDs, order IDs, signatures, and server verification results.
                  </p>
                </div>
                <span className="text-xs font-bold text-slate-500 tabular-nums">
                  {livePaymentLogs.length} record{livePaymentLogs.length === 1 ? '' : 's'}
                </span>
              </div>

              {livePaymentLogs.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 text-center text-xs text-slate-500">
                  No payment verification logs recorded yet. Online Razorpay checkouts will appear here automatically.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase">
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Order / Amount</th>
                        <th className="py-2 pr-3">Razorpay Payment ID</th>
                        <th className="py-2 pr-3">Razorpay Order ID</th>
                        <th className="py-2">Verified At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {livePaymentLogs.slice(0, 20).map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50">
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                                log.verificationStatus === 'VERIFIED'
                                  ? 'bg-emerald-50 text-[#2E7D32] border border-emerald-200'
                                  : log.verificationStatus === 'FAILED'
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-slate-100 text-slate-700 border border-slate-200'
                              }`}
                            >
                              {log.verificationStatus}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <span className="font-bold text-slate-900 font-mono">
                              {formatINR(log.amount)}
                            </span>
                            {log.orderId ? (
                              <span className="ml-1.5 text-slate-500">#{log.orderId}</span>
                            ) : null}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-700">
                            {log.razorpayPaymentId || '—'}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600">
                            {log.razorpayOrderId || '—'}
                          </td>
                          <td className="py-2.5 text-[11px] text-slate-500 whitespace-nowrap">
                            {new Date(log.verifiedAt || log.created_at).toLocaleString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Multi-Warehouse Hub Manager & Store Data Backup / Export */}
            <div className="lg:col-span-2">
              <AdminWarehouseBackupPanel
                warehouses={warehouses}
                products={products}
                categories={categories}
                orders={liveOrders}
                sellers={liveSellers}
                users={liveUsers}
                promos={livePromos}
                storeSettings={storeSettings}
                onWarehousesUpdated={(next) => setWarehouses(next)}
                onToast={(text, type) =>
                  showModal({
                    title: type === 'error' ? 'Error' : type === 'info' ? 'Notice' : 'Success',
                    message: text,
                    type: type || 'success',
                  })
                }
              />
            </div>
          </div>
        )}

        {adminTab === 'finance' && (
          <AdminFinancePanel
            orders={liveOrders}
            sellers={liveSellers}
            products={products}
            deliveryBoys={liveDeliveryBoys}
            payoutRequests={livePayoutRequests}
            adminUsername={activeAdminDisplayName}
            onMarkPayoutPaid={handleFinanceMarkPayoutPaid}
            onSettleRiderCod={handleFinanceSettleRiderCod}
            showModal={showModal}
          />
        )}

        {adminTab === 'promos' && (
          <div className="space-y-6">
            <AdminBroadcastPanel
              broadcasts={broadcastNotifications}
              onToast={(text, type) =>
                showModal({
                  title: type === 'error' ? 'Broadcast Error' : 'Notification Broadcast',
                  message: text,
                  type: type || 'success',
                })
              }
            />
            <AdminPromosPanel
              deliverySettings={deliverySettings}
              promoCodes={livePromos}
              showLoader={showLoader}
              hideLoader={hideLoader}
              showModal={showModal}
            />
          </div>
        )}

        {adminTab === 'support' && (
          <AdminSupportPanel
            tickets={liveSupportTickets}
            questions={liveProductQuestions}
            adminName={activeAdminDisplayName}
            onTicketUpdated={(updatedTicket) => {
              setLiveSupportTickets((prev) =>
                prev.map((t) => (t.id === updatedTicket.id ? updatedTicket : t))
              );
            }}
            onQuestionAnswered={(answeredQuestion) => {
              setLiveProductQuestions((prev) =>
                prev.map((q) => (q.id === answeredQuestion.id ? answeredQuestion : q))
              );
            }}
            showModal={showModal}
          />
        )}
      </main>

      {/* Admin Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-6 h-14 items-center">
          {[
            { id: 'dashboard', label: 'Home', icon: 'fa-chart-pie' },
            { id: 'orders', label: 'Orders', icon: 'fa-receipt' },
            { id: 'products', label: 'Products', icon: 'fa-boxes-stacked' },
            { id: 'finance', label: 'Finance', icon: 'fa-scale-balanced' },
            { id: 'sellers', label: 'Sellers', icon: 'fa-store' },
            { id: 'users', label: 'Users', icon: 'fa-users' },
          ]
            .filter((b) => canAccessAdminTab(b.id as AdminTab))
            .map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setAdminTab(b.id as AdminTab)}
              className={`relative flex flex-col items-center justify-center h-full px-0.5 ${
                adminTab === b.id || (b.id === 'orders' && adminTab === 'order_detail')
                  ? 'text-[#2874F0]'
                  : 'text-slate-500'
              }`}
            >
              <i className={`fa-solid ${b.icon} text-base`}></i>
              <span className="text-[10px] font-semibold mt-0.5 leading-none">{b.label}</span>
              {b.id === 'sellers' && sellerAttentionCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-[#FB641B] text-white text-[9px] font-extrabold flex items-center justify-center tabular-nums">
                  {sellerAttentionCount}
                </span>
              )}
              {b.id === 'finance' && financeAttentionCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-amber-500 text-white text-[9px] font-extrabold flex items-center justify-center tabular-nums">
                  {financeAttentionCount}
                </span>
              )}
            </button>
          ))}
        </div>
      </nav>

      {/* Category Modal */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-extrabold text-slate-900">{editingCat ? 'Edit Category' : 'Add Category'}</h2>
              <button type="button" onClick={() => setCatModalOpen(false)} className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100">
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <form onSubmit={saveCategory} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Category Name</label>
                <input type="text" value={catName} onChange={(e) => setCatName(e.target.value)} required className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Category Icon Image</label>
                <select value={catImage} onChange={(e) => setCatImage(e.target.value)} className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm">
                  {imageChoices.map((ic) => (
                    <option key={ic.url} value={ic.url}>{ic.label}</option>
                  ))}
                </select>
              </div>
              <button type="submit" className="w-full h-11 rounded-xl bg-[#2874F0] text-white text-sm font-bold hover:bg-[#1e60d5] transition">Save Category</button>
            </form>
          </div>
        </div>
      )}

      {/* Product Modal */}
      {prodModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-extrabold text-slate-900">{editingProd ? 'Edit Product' : 'Add Product'}</h2>
              <button type="button" onClick={() => setProdModalOpen(false)} className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100">
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <form onSubmit={saveProduct} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                <select value={prodCatId} onChange={(e) => setProdCatId(Number(e.target.value))} className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm">
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Product Name</label>
                <input type="text" value={prodName} onChange={(e) => setProdName(e.target.value)} required className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Sale Price (₹)</label>
                  <input type="number" min="1" value={prodPrice} onChange={(e) => setProdPrice(e.target.value)} required className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">MRP (₹)</label>
                  <input type="number" min="1" value={prodMrp} onChange={(e) => setProdMrp(e.target.value)} placeholder="Optional" className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Total Stock</label>
                  <input
                    type="number"
                    min="0"
                    value={prodStock}
                    onChange={(e) => {
                      const val = e.target.value;
                      setProdStock(val);
                      setProdWarehouseStock((prev) => ({
                        ...prev,
                        [prodPrimaryWarehouseId]: val,
                      }));
                    }}
                    required
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm tabular-nums"
                  />
                </div>
              </div>
              {/* Multi-Warehouse Stock Allocation */}
              <div className="p-3 rounded-xl bg-blue-50/50 border border-blue-100 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#2874F0]">
                    Warehouse Stock Allocation
                  </span>
                  <select
                    value={prodPrimaryWarehouseId}
                    onChange={(e) => setProdPrimaryWarehouseId(e.target.value)}
                    className="h-7 px-2 rounded-lg bg-white border border-blue-200 text-[11px] font-semibold text-slate-700"
                    aria-label="Primary dispatch warehouse"
                  >
                    {warehouses.map((hub) => (
                      <option key={hub.id} value={hub.id}>
                        Primary: {hub.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {warehouses.map((hub) => (
                    <div
                      key={hub.id}
                      className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200"
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-slate-800 truncate">{hub.name}</p>
                        <p className="text-[10px] text-slate-400">PIN {hub.pincode}</p>
                      </div>
                      <input
                        type="number"
                        min="0"
                        value={prodWarehouseStock[hub.id] ?? '0'}
                        onChange={(e) => {
                          const nextMap = {
                            ...prodWarehouseStock,
                            [hub.id]: e.target.value,
                          };
                          setProdWarehouseStock(nextMap);
                          const total = Object.values(nextMap).reduce(
                            (sum, v) => sum + Math.max(0, Math.floor(Number(v) || 0)),
                            0
                          );
                          setProdStock(String(total));
                        }}
                        className="w-20 h-8 px-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-right tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                <textarea rows={3} value={prodDesc} onChange={(e) => setProdDesc(e.target.value)} required className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm" />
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
                    placeholder={'1 Year Brand Warranty\n100% Authentic Product'}
                    className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                  />
                  <p className="mt-0.5 text-[10px] text-slate-400">One highlight bullet per line</p>
                </div>
              </div>
              <div className="space-y-2.5">
                <label className="block text-xs font-semibold text-slate-700">Product Photo</label>

                <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="w-16 h-16 rounded-xl bg-white border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                    <img
                      src={prodImage || ASSETS.smartphone}
                      alt="Product preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <label className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] active:scale-[0.99] transition cursor-pointer">
                      <i className={`fa-solid ${imageCompressing ? 'fa-spinner fa-spin' : 'fa-camera'}`}></i>
                      <span>{imageCompressing ? 'Compressing photo...' : 'Upload from Gallery'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleProductPhotoUpload}
                        disabled={imageCompressing}
                        className="sr-only"
                      />
                    </label>
                    <p className="text-[11px] text-slate-500">
                      {prodImage.startsWith('data:image/')
                        ? 'Gallery photo compressed (max 500×500 JPEG) & ready for Firestore.'
                        : 'Auto-resized & compressed (max 500×500px) for fast Firestore sync.'}
                    </p>
                  </div>
                </div>

                {imageUploadError && (
                  <p className="text-xs font-medium text-rose-600 flex items-center gap-1.5">
                    <i className="fa-solid fa-circle-exclamation"></i>
                    <span>{imageUploadError}</span>
                  </p>
                )}

                <div className="grid sm:grid-cols-2 gap-2">
                  <select
                    value={imageChoices.some((ic) => ic.url === prodImage) ? prodImage : ''}
                    onChange={(e) => {
                      if (e.target.value) {
                        setImageUploadError('');
                        setProdImage(e.target.value);
                      }
                    }}
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700"
                  >
                    <option value="">
                      {prodImage.startsWith('data:image/') ? 'Uploaded Gallery Photo' : 'Custom Image URL'}
                    </option>
                    {imageChoices.map((ic) => (
                      <option key={ic.url} value={ic.url}>
                        {ic.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={prodImage.startsWith('data:image/') ? '' : prodImage}
                    onChange={(e) => {
                      setImageUploadError('');
                      setProdImage(e.target.value);
                    }}
                    placeholder={
                      prodImage.startsWith('data:image/')
                        ? 'Or paste https://... URL to replace'
                        : 'Or paste https://... image URL'
                    }
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700"
                  />
                </div>

                {/* Additional Product Gallery Photos (up to 3 extra, 4 total) */}
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Additional Gallery Photos ({prodGalleryImages.length}/3 extra)
                    </span>
                    {prodGalleryImages.length < 3 && (
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#2874F0] hover:underline cursor-pointer">
                        <i className="fa-solid fa-plus text-[10px]"></i>
                        <span>Add Photo</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleAdditionalGalleryPhotoUpload}
                          disabled={imageCompressing}
                          className="sr-only"
                        />
                      </label>
                    )}
                  </div>
                  {prodGalleryImages.length > 0 && (
                    <div className="flex items-center gap-2 flex-wrap">
                      {prodGalleryImages.map((imgUrl, idx) => (
                        <div
                          key={`${idx}-${imgUrl.slice(0, 24)}`}
                          className="relative w-12 h-12 rounded-lg border border-slate-200 overflow-hidden bg-slate-50"
                        >
                          <img
                            src={imgUrl}
                            alt={`Gallery ${idx + 2}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            aria-label="Remove gallery photo"
                            onClick={() =>
                              setProdGalleryImages((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-slate-900/80 text-white text-[9px] flex items-center justify-center"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="submit"
                disabled={imageCompressing}
                className="w-full h-11 rounded-xl bg-[#FB641B] text-white text-sm font-bold hover:bg-[#e55812] disabled:opacity-60 transition"
              >
                {imageCompressing ? 'Processing Photo...' : 'Save Product'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Admin Update Tracking Modal */}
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
              onSubmit={(e) => handleSaveOrderTracking(trackingModalOrder, e)}
              className="p-5 space-y-3.5"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Order Status</label>
                <select
                  value={orderStatusDraft}
                  onChange={(e) => setOrderStatusDraft(e.target.value as OrderStatus)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-900"
                >
                  {ORDER_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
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
                  placeholder="Dispatched from Bawana Warehouse, Delhi"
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

      {/* Add / Edit Delivery Boy Modal */}
      {riderModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-extrabold text-slate-900">
                {editingRider ? 'Edit Delivery Partner' : 'Add New Delivery Boy'}
              </h2>
              <button
                type="button"
                onClick={() => setRiderModalOpen(false)}
                className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <form onSubmit={handleSaveRider} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={riderName}
                    onChange={(e) => setRiderName(e.target.value)}
                    placeholder="e.g. Amit Verma"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Rider ID *</label>
                  <input
                    type="text"
                    required
                    value={riderIdInput}
                    onChange={(e) => setRiderIdInput(e.target.value.toUpperCase())}
                    placeholder="RDR-1001"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono uppercase"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number *</label>
                  <input
                    type="tel"
                    required
                    value={riderPhone}
                    onChange={(e) => setRiderPhone(e.target.value)}
                    placeholder="9876543210"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">4-Digit PIN / Password *</label>
                  <input
                    type="text"
                    required
                    value={riderPassword}
                    onChange={(e) => setRiderPassword(e.target.value)}
                    placeholder="e.g. 1234"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email (optional)</label>
                <input
                  type="email"
                  value={riderEmail}
                  onChange={(e) => setRiderEmail(e.target.value)}
                  placeholder="rider@smartbasket.in"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Vehicle &amp; Area *</label>
                <input
                  type="text"
                  required
                  value={riderVehicleArea}
                  onChange={(e) => setRiderVehicleArea(e.target.value)}
                  placeholder="e.g. Bike (DL 08 AB 1234) • Bawana 110039"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                <select
                  value={riderStatusDraft}
                  onChange={(e) => setRiderStatusDraft(e.target.value as 'active' | 'inactive')}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold"
                >
                  <option value="active">Active (Available for Orders)</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <button
                type="submit"
                className="w-full h-11 rounded-xl bg-[#2874F0] text-white text-sm font-bold hover:bg-[#1e60d5] transition"
              >
                {editingRider ? 'Update Delivery Partner' : 'Save & Activate Delivery Boy'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Hybrid Dispatch: Ship via Third-Party Courier Modal */}
      {courierShipModalOrder && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/55 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-[#0F172A] text-white flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold flex items-center gap-2">
                  <i className="fa-solid fa-box-open text-[#FFE500]"></i>
                  <span>Ship via Courier · #{courierShipModalOrder.id}</span>
                </h2>
                <p className="text-[11px] text-slate-300 truncate">
                  {courierShipModalOrder.name} · {formatINR(courierShipModalOrder.total_amount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCourierShipModalOrder(null)}
                className="w-8 h-8 rounded-lg text-white/80 hover:bg-white/10 flex items-center justify-center"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <form onSubmit={handleShipViaCourierSubmit} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Courier Partner Name *</label>
                <select
                  value={shipCourierPartner}
                  onChange={(e) => setShipCourierPartner(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-900"
                >
                  {['Shiprocket', 'Porter', 'Delhivery', 'Borzo', 'BlueDart', 'India Post', 'Other'].map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              {shipCourierPartner === 'Other' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Enter Courier Partner Name *</label>
                  <input
                    type="text"
                    required
                    value={shipCustomCourier}
                    onChange={(e) => setShipCustomCourier(e.target.value)}
                    placeholder="e.g. XpressBees, DTDC, Shadowfax"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">AWB Tracking Number *</label>
                <input
                  type="text"
                  required
                  value={shipAwbNumber}
                  onChange={(e) => setShipAwbNumber(e.target.value)}
                  placeholder="e.g. SR129048192IN or DLV948271630"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tracking URL <span className="text-slate-400 font-normal">(optional, auto-generated if blank)</span>
                </label>
                <input
                  type="text"
                  value={shipTrackingUrl}
                  onChange={(e) => setShipTrackingUrl(e.target.value)}
                  placeholder="https://shiprocket.co/tracking/..."
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Hub / Dispatch Note (optional)</label>
                <input
                  type="text"
                  value={shipTrackingNote}
                  onChange={(e) => setShipTrackingNote(e.target.value)}
                  placeholder="e.g. Picked up from Bawana Hub"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCourierShipModalOrder(null)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#FB641B] hover:bg-[#e55a14] text-white text-xs font-extrabold transition"
                >
                  Confirm Courier Dispatch
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* KYC Document Zoom Lightbox */}
      {kycLightbox && (
        <div
          onClick={() => setKycLightbox(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-2xl overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 bg-[#0F172A] text-white flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold truncate">{kycLightbox.title}</h3>
                <p className="text-[11px] text-slate-300 truncate">{kycLightbox.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setKycLightbox(null)}
                className="w-8 h-8 rounded-lg hover:bg-white/10 text-white flex items-center justify-center shrink-0"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div className="p-4 bg-slate-950 flex items-center justify-center">
              <img
                src={kycLightbox.src}
                alt={kycLightbox.title}
                className="max-h-[70vh] w-auto object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* Printable Tax Invoice / Retail Bill of Supply Modal */}
      <TaxInvoiceModal
        order={invoiceModalOrder}
        storeSettings={storeSettings}
        onClose={() => setInvoiceModalOrder(null)}
      />

      {/* Printable Thermal Shipping Label with Scannable Parcel QR Code */}
      <ShippingLabelModal
        order={labelModalOrder}
        storeSettings={storeSettings}
        onClose={() => setLabelModalOrder(null)}
      />
    </div>
  );
};

