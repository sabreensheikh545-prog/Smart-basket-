import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  User as FirebaseUser,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth, getFirebaseAuthErrorMessage, googleProvider } from '../firebase';
import {
  PRIMARY_STORE_OWNER_EMAIL,
  assignOrderRiderFirestore,
  checkHasAnyAdminFirestore,
  claimMasterAdminFirestore,
  deleteBrandFirestore,
  deleteCategoryFirestore,
  deleteDeliveryBoyFirestore,
  deleteProductFirestore,
  deleteUserFirestore,
  filterOrderForSeller,
  grantAdminRoleFirestore,
  markSellerPayoutPaidFirestore,
  moderateProductFirestore,
  recordAdminDisputeInvestigationFirestore,
  rejectSellerPayoutFirestore,
  reviewRiderKycFirestore,
  revokeAdminRoleFirestore,
  saveBrandFirestore,
  saveCategoryCommissionsFirestore,
  saveCategoryFirestore,
  saveDeliveryBoyFirestore,
  saveGlobalCommissionFirestore,
  saveProductFirestore,
  saveSecuritySettingsFirestore,
  saveStoreBannerFirestore,
  saveStoreSettingsFirestore,
  settleRiderCodCashFirestore,
  shipOrderViaCourierFirestore,
  subscribeAdminAuditLogsFirestore,
  subscribeAdminStatusFirestore,
  subscribeAllAdminsFirestore,
  subscribeAllOrdersFirestore,
  subscribeAllSellersFirestore,
  subscribeAllSupportTicketsFirestore,
  subscribeAllUsersFirestore,
  subscribeBrandsFirestore,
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
  toggleCategoryActiveFirestore,
  toggleDeliveryBoyStatusFirestore,
  toggleUserBlockFirestore,
  updateAdminPermissionRoleFirestore,
  updateOrderFraudReviewFirestore,
  updateOrderStatusFirestore,
  updateOrderTrackingFirestore,
  updateProductDiscoveryFlagsFirestore,
  updateSellerCommissionFirestore,
  updateSellerStatusFirestore,
  verifyAdminAccessFirestore,
} from '../services/firestoreService';
import { AdminAnalyticsPanel } from './AdminAnalyticsPanel';
import { AdminAnalyticsDashboard } from './AdminAnalyticsDashboard';
import { AdminAuditLogsPanel } from './AdminAuditLogsPanel';
import { AdminBannersPanel } from './AdminBannersPanel';
import { AdminBroadcastPanel } from './AdminBroadcastPanel';
import { AdminCheckoutPanel } from './AdminCheckoutPanel';
import { AdminDisputeActionType, AdminFinancePanel } from './AdminFinancePanel';
import { AdminLogisticsPanel } from './AdminLogisticsPanel';
import { AdminPromosPanel } from './AdminPromosPanel';
import { AdminSupportPanel } from './AdminSupportPanel';
import { AdminUsersPanel } from './AdminUsersPanel';
import { AdminWarehouseBackupPanel } from './AdminWarehouseBackupPanel';
import {
  AdminFraudMonitoringPanel,
  detectFraudMonitoringFlags,
} from './FraudAndPrivacyModule';
import { ShippingLabelModal } from './ShippingLabelModal';
import { TaxInvoiceModal } from './TaxInvoiceModal';
import {
  getLogisticsConfigLocal,
  subscribeLogisticsConfigFirestore,
} from '../services/deliveryProviderService';
import {
  RETURN_POLICY_OPTIONS,
  inferCategoryDefaultPolicy,
} from '../services/returnPolicyService';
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
  AdminAuditLog,
  AdminPermissionRole,
  AdminRecord,
  AppNotification,
  BrandItem,
  COURIER_PARTNERS,
  Category,
  ReturnPolicyType,
  DEFAULT_DELIVERY_SETTINGS,
  DEFAULT_SECURITY_SETTINGS,
  DEFAULT_SELLER_COMMISSION_PERCENT,
  DEFAULT_STORE_SETTINGS,
  DEFAULT_WAREHOUSES,
  DEFAULT_WAREHOUSE_HUB_ID,
  DeliveryBoy,
  DeliverySettings,
  FraudReviewStatus,
  LogisticsProvidersConfig,
  ORDER_STATUS_OPTIONS,
  Order,
  OrderStatus,
  PaymentAuditLog,
  PayoutRequest,
  Product,
  ProductApprovalStatus,
  ProductQuestion,
  PromoCode,
  SecuritySettings,
  SellerProfile,
  SellerStatus,
  StoreBannerSettings,
  StoreSettings,
  SupportTicket,
  User,
  WarehouseHub,
  buildWhatsAppOrderShareUrl,
  calculateSellerEarnings,
  calculateSellerFinanceLedger,
  formatINR,
  formatVariantSpecString,
  generateDeliveryOtp,
  getCourierTrackingUrl,
  getEffectiveMrp,
  getEffectiveProductApprovalStatus,
  getOrderStatusLabel,
  isCategoryActive,
  isOnlinePaidOrder,
  isUserAccountSuspended,
  normalizeOrderStatus,
  normalizeSellerStatus,
  normalizeWarehouseStockMap,
  parseVariantSpecString,
  sanitizeCommissionPercent,
} from '../types';
import { exportOrdersToCsv } from '../utils/csvExport';
import { FraudRiskAssessment, evaluateOrderFraudRisk } from '../utils/fraudDetection';
import { AdminReturnsPanel } from './AdminReturnsPanel';

type AdminTab =
  | 'dashboard'
  | 'analytics_reports'
  | 'finance'
  | 'categories'
  | 'products'
  | 'orders'
  | 'returns'
  | 'order_detail'
  | 'delivery_boys'
  | 'sellers'
  | 'promos'
  | 'support'
  | 'users'
  | 'fraud_monitor'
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
  const adminActionLockRef = useRef<boolean>(false);

  const [adminTab, setAdminTab] = useState<AdminTab>('dashboard');
  const [deliveryHubSection, setDeliveryHubSection] = useState<'logistics' | 'fleet'>('logistics');
  const [logisticsConfig, setLogisticsConfig] = useState<LogisticsProvidersConfig>(() =>
    getLogisticsConfigLocal()
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [liveOrders, setLiveOrders] = useState<Order[]>(orders);
  const [liveUsers, setLiveUsers] = useState<User[]>(users);
  const [liveSellers, setLiveSellers] = useState<SellerProfile[]>(() => getStoredSellersLocal());
  const [sellerStatusFilter, setSellerStatusFilter] = useState<'all' | SellerStatus>('all');
  const [revealedSellerIds, setRevealedSellerIds] = useState<Record<string, boolean>>({});
  const [rejectingSellerModal, setRejectingSellerModal] = useState<SellerProfile | null>(null);
  const [rejectSellerReason, setRejectSellerReason] = useState<string>('');
  const [sellerIdProofPreview, setSellerIdProofPreview] = useState<{
    storeName: string;
    label?: string;
    photo: string;
  } | null>(null);

  const maskSellerPhone = (raw?: string): string => {
    const digits = (raw || '').replace(/\D/g, '');
    if (digits.length < 4) return '••••••••••';
    return `••••••${digits.slice(-4)}`;
  };

  const maskSellerEmail = (raw?: string): string => {
    const clean = (raw || '').trim();
    const atIdx = clean.indexOf('@');
    if (atIdx <= 1) return '••••@••••';
    const local = clean.slice(0, atIdx);
    const domain = clean.slice(atIdx);
    return `${local.slice(0, 2)}••••${domain}`;
  };

  const maskSellerSecret = (raw?: string): string => {
    const clean = (raw || '').trim();
    if (!clean) return 'Not Provided';
    if (clean.includes('@')) {
      const [handle, provider] = clean.split('@');
      return `${handle.slice(0, Math.min(2, handle.length))}••••@${provider || 'upi'}`;
    }
    if (clean.length <= 4) return '••••';
    return `${clean.slice(0, 2)}••••••${clean.slice(-3)}`;
  };

  const getSellerDisplayAppId = (s: SellerProfile): string => {
    if (s.applicationId && s.applicationId.trim()) return s.applicationId.trim().toUpperCase();
    const seed = (s.uid || s.docId || s.id || '000000')
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(-6)
      .toUpperCase()
      .padStart(6, '0');
    return `SB-APP-${seed}`;
  };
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
  const [liveAdminLogs, setLiveAdminLogs] = useState<AdminAuditLog[]>([]);
  const [invoiceModalOrder, setInvoiceModalOrder] = useState<Order | null>(null);
  const [labelModalOrder, setLabelModalOrder] = useState<Order | null>(null);

  // Security & Fraud Protection Settings (Admin access strictly locked via Google Sign-In + Firestore admins)
  const [securitySettings, setSecuritySettings] = useState<SecuritySettings>(DEFAULT_SECURITY_SETTINGS);
  const [orderFraudFilter, setOrderFraudFilter] = useState<'all' | 'flagged'>('all');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | 'active' | 'delivered' | 'cancelled'>('all');
  const [orderPaymentFilter, setOrderPaymentFilter] = useState<'all' | 'prepaid' | 'cod'>('all');
  const [orderSearch, setOrderSearch] = useState<string>('');
  const [ordersPage, setOrdersPage] = useState<number>(1);
  const [ordersPageSize, setOrdersPageSize] = useState<number>(12);

  const [productSearch, setProductSearch] = useState<string>('');
  const [productCategoryFilter, setProductCategoryFilter] = useState<string>('all');
  const [productStockFilter, setProductStockFilter] = useState<'all' | 'in_stock' | 'low_stock' | 'out_of_stock'>('all');
  const [productApprovalFilter, setProductApprovalFilter] = useState<'all' | ProductApprovalStatus>('all');
  const [productDiscoveryFilter, setProductDiscoveryFilter] = useState<'all' | 'featured' | 'hidden'>('all');
  const [liveBrands, setLiveBrands] = useState<BrandItem[]>([]);
  const [brandManagerOpen, setBrandManagerOpen] = useState<boolean>(false);
  const [newBrandName, setNewBrandName] = useState<string>('');
  const [savingBrand, setSavingBrand] = useState<boolean>(false);
  const [togglingFlagId, setTogglingFlagId] = useState<string | null>(null);
  const [rejectingProduct, setRejectingProduct] = useState<Product | null>(null);
  const [productRejectReason, setProductRejectReason] = useState<string>('');
  const [moderationLogProduct, setModerationLogProduct] = useState<Product | null>(null);
  const [moderatingProductId, setModeratingProductId] = useState<string | null>(null);
  const [productsPage, setProductsPage] = useState<number>(1);
  const [productsPageSize, setProductsPageSize] = useState<number>(12);

  const [sellerSearch, setSellerSearch] = useState<string>('');
  const [sellersPage, setSellersPage] = useState<number>(1);
  const [sellersPageSize, setSellersPageSize] = useState<number>(8);

  const [settingsSubTab, setSettingsSubTab] = useState<'store' | 'checkout' | 'banners_offers' | 'audit_logs'>('store');
  const [blockedPinInput, setBlockedPinInput] = useState<string>('');
  const [savingSecurity, setSavingSecurity] = useState<boolean>(false);

  useEffect(() => {
    setOrdersPage(1);
    setOrdersPageSize(12);
  }, [orderSearch, orderFraudFilter, orderStatusFilter, orderPaymentFilter]);

  useEffect(() => {
    setProductsPage(1);
    setProductsPageSize(12);
  }, [productSearch, productCategoryFilter, productStockFilter, productApprovalFilter, productDiscoveryFilter]);

  useEffect(() => {
    setSellersPage(1);
    setSellersPageSize(8);
  }, [sellerSearch, sellerStatusFilter]);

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
  const [catParentId, setCatParentId] = useState<string>('');
  const [catIsActive, setCatIsActive] = useState<boolean>(true);
  const [catReturnPolicyType, setCatReturnPolicyType] = useState<ReturnPolicyType>('RETURN_AND_REPLACEMENT');
  const [catReturnWindowDays, setCatReturnWindowDays] = useState<string>('7');
  const [categoryStatusFilter, setCategoryStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Product Modal State
  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [editingProd, setEditingProd] = useState<Product | null>(null);
  const [prodCatId, setProdCatId] = useState<number>(categories[0]?.id || 1);
  const [prodName, setProdName] = useState('');
  const [prodBrand, setProdBrand] = useState('');
  const [prodSku, setProdSku] = useState('');
  const [prodWarranty, setProdWarranty] = useState('');
  const [prodReturnPolicy, setProdReturnPolicy] = useState('');
  const [prodReturnPolicyType, setProdReturnPolicyType] = useState<ReturnPolicyType | ''>('');
  const [prodReturnWindowDays, setProdReturnWindowDays] = useState<string>('');
  const [prodIsFeatured, setProdIsFeatured] = useState(false);
  const [prodIsVisible, setProdIsVisible] = useState(true);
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
  const [bannerPreviewError, setBannerPreviewError] = useState(false);
  const [globalCommissionDraft, setGlobalCommissionDraft] = useState<string>(() =>
    String(
      sanitizeCommissionPercent(
        getStoreSettingsLocal()?.defaultSellerCommissionPercent,
        DEFAULT_SELLER_COMMISSION_PERCENT
      )
    )
  );
  const [savingGlobalCommission, setSavingGlobalCommission] = useState(false);
  const [sellerCommissionDraftById, setSellerCommissionDraftById] = useState<Record<string, string>>({});
  const [savingSellerCommissionId, setSavingSellerCommissionId] = useState<string | null>(null);

  const globalCommissionPercent = sanitizeCommissionPercent(
    storeSettings.defaultSellerCommissionPercent,
    DEFAULT_SELLER_COMMISSION_PERCENT
  );

  useEffect(() => {
    setGlobalCommissionDraft(String(globalCommissionPercent));
  }, [globalCommissionPercent]);

  // Track Firebase Auth session & verify against Firestore admins / users/{uid}.role === 'admin'
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
      setAuthReady(true);
      if (!fbUser) {
        setIsAdminVerified(false);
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
    const unsubLogistics = subscribeLogisticsConfigFirestore((cfg) => setLogisticsConfig(cfg));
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
    const unsubAdminLogs = subscribeAdminAuditLogsFirestore((logs) => setLiveAdminLogs(logs));
    const unsubWarehouses = subscribeWarehousesFirestore((hubs) => setWarehouses(hubs));
    const unsubBrands = subscribeBrandsFirestore((items) => setLiveBrands(items));
    const unsubBroadcasts = subscribeBroadcastNotificationsFirestore((items) =>
      setBroadcastNotifications(items)
    );
    return () => {
      unsubOrders();
      unsubUsers();
      unsubSellers();
      unsubRiders();
      unsubDelivery();
      unsubLogistics();
      unsubBanner();
      unsubStoreSettings();
      unsubPromos();
      unsubPayouts();
      unsubTickets();
      unsubQuestions();
      unsubAdmins();
      unsubPaymentLogs();
      unsubAdminLogs();
      unsubWarehouses();
      unsubBrands();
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

  const fraudMonitoringCount = useMemo(
    () =>
      detectFraudMonitoringFlags({
        orders: liveOrders,
        users: liveUsers,
        sellers: liveSellers,
        paymentLogs: livePaymentLogs,
        failedCheckouts: [],
        promos: livePromos,
      }).length,
    [liveOrders, liveUsers, liveSellers, livePaymentLogs, livePromos]
  );

  const handleFraudReviewAction = async (
    order: Order,
    decision: FraudReviewStatus,
    note?: string
  ) => {
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Updating fraud review status...');
    try {
      const res = await updateOrderFraudReviewFirestore(order, decision, note);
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
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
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

  const isSuperAdminActive =
    activeAdminEmail.trim().toLowerCase() === PRIMARY_STORE_OWNER_EMAIL ||
    verifiedAdminRecord?.role === 'super_admin';
  const activeAdminPermissionRole: AdminPermissionRole = isSuperAdminActive
    ? 'full_admin'
    : verifiedAdminRecord?.permissionRole || 'full_admin';
  const activeAdminRoleLabel = isSuperAdminActive
    ? 'Super Admin'
    : activeAdminPermissionRole === 'orders_only'
    ? 'Admin · Orders'
    : activeAdminPermissionRole === 'inventory_only'
    ? 'Admin · Inventory'
    : 'Admin · Full';

  const [returnsAttentionCount, setReturnsAttentionCount] = useState<number>(0);

  const canAccessAdminTab = (tab: AdminTab): boolean => {
    if (isSuperAdminActive || activeAdminPermissionRole === 'full_admin') return true;
    if (activeAdminPermissionRole === 'orders_only') {
      return (
        tab === 'dashboard' ||
        tab === 'orders' ||
        tab === 'returns' ||
        tab === 'order_detail' ||
        tab === 'delivery_boys' ||
        tab === 'support' ||
        tab === 'fraud_monitor'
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
                ) : hasAnyAdmin === false &&
                  firebaseUser.email?.trim().toLowerCase() === PRIMARY_STORE_OWNER_EMAIL ? (
                  <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <div className="w-9 h-9 rounded-lg bg-[#2E7D32] text-white flex items-center justify-center shrink-0">
                        <i className="fa-solid fa-crown text-sm text-[#FFE500]"></i>
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-xs font-extrabold text-emerald-950">
                          Master Admin Setup Ready
                        </h2>
                        <p className="text-[11px] text-emerald-800 mt-0.5 leading-relaxed">
                          Store owner verified. Activate Master Admin in Firestore <code className="font-mono font-bold">admins</code> for{' '}
                          <span className="font-bold">{firebaseUser.email}</span>.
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

  const revenue = liveOrders
    .filter((o) => !['Cancelled', 'Refunded'].includes(normalizeOrderStatus(o.status)))
    .reduce((acc, o) => acc + Number(o.total_amount ?? o.total ?? 0), 0);
  const activeProducts = products.filter((p) => p.stock > 0).length;
  const cancellations = liveOrders.filter((o) => normalizeOrderStatus(o.status) === 'Cancelled').length;
  const deliveredOrdersCount = liveOrders.filter((o) => normalizeOrderStatus(o.status) === 'Delivered').length;
  const pendingOrdersCount = liveOrders.filter(
    (o) => !['Delivered', 'Cancelled', 'Refunded'].includes(normalizeOrderStatus(o.status))
  ).length;
  const shipments = liveOrders.filter((o) =>
    ['Packed', 'Shipped', 'Dispatched', 'Delivered'].includes(o.status)
  ).length;
  const pendingSellersCount = liveSellers.filter((s) => normalizeSellerStatus(s.status) === 'pending').length;
  const approvedSellersCount = liveSellers.filter((s) => normalizeSellerStatus(s.status) === 'approved').length;
  const pendingProductApprovalsCount = products.filter(
    (p) => getEffectiveProductApprovalStatus(p) === 'pending'
  ).length;
  const totalRefundAmount = liveOrders
    .filter((o) => normalizeOrderStatus(o.status) === 'Refunded' || o.refundStatus === 'refunded')
    .reduce((acc, o) => acc + Number(o.total_amount ?? o.total ?? 0), 0);

  // Deduplicated unique customer count (registered users + order customers, matching AdminUsersPanel)
  const totalCustomersCount = (() => {
    const keys = new Set<string>();
    liveUsers.forEach((u) => {
      if (u.uid && u.uid.trim()) keys.add(`uid:${u.uid.trim().toLowerCase()}`);
      else if (u.docId && u.docId.trim()) keys.add(`uid:${u.docId.trim().toLowerCase()}`);
      else if (u.email && u.email.trim()) keys.add(`email:${u.email.trim().toLowerCase()}`);
      else keys.add(`id:${u.id}`);
    });
    liveOrders.forEach((o) => {
      const uid = (o.userId || '').trim().toLowerCase();
      const email = (o.email || '').trim().toLowerCase();
      const alreadyFound =
        (uid && keys.has(`uid:${uid}`)) ||
        (email && keys.has(`email:${email}`)) ||
        liveUsers.some(
          (u) =>
            (uid && (u.uid?.toLowerCase() === uid || u.docId?.toLowerCase() === uid)) ||
            (email && u.email?.trim().toLowerCase() === email)
        );
      if (!alreadyFound) {
        if (uid) keys.add(`uid:${uid}`);
        else if (email) keys.add(`email:${email}`);
        else if (o.user_id) keys.add(`id:${o.user_id}`);
      }
    });
    return keys.size;
  })();

  // Real Firestore Platform Revenue (Commissions) & Seller Payables computed via live seller ledgers
  const { platformCommissionRevenue, totalSellerPayables } = (() => {
    let totalCommission = 0;
    let totalPayables = 0;
    liveSellers.forEach((seller) => {
      const sUid = (seller.uid || seller.id || '').trim();
      const sEmail = (seller.email || '').trim().toLowerCase();
      const sellerProdIdSet = new Set<number>(
        products
          .filter(
            (p) =>
              (sUid && p.sellerId === sUid) ||
              (sEmail && (p.sellerEmail || '').trim().toLowerCase() === sEmail)
          )
          .map((p) => p.id)
      );
      const sellerOrders: Order[] = [];
      liveOrders.forEach((ord) => {
        const sliced = filterOrderForSeller(ord, sUid, sEmail, sellerProdIdSet);
        if (sliced) sellerOrders.push(sliced);
      });
      const sellerPayouts = livePayoutRequests.filter(
        (r) =>
          (sUid && r.sellerId === sUid) ||
          (sEmail && (r.sellerEmail || '').trim().toLowerCase() === sEmail)
      );
      const ledger = calculateSellerFinanceLedger({
        orders: sellerOrders,
        products,
        categories,
        seller,
        storeSettings,
        payoutRequests: sellerPayouts,
      });
      totalCommission += ledger.platformCommissionDeducted;
      totalPayables += Math.max(0, ledger.pendingSettlementTotal);
    });
    return {
      platformCommissionRevenue: Math.round(totalCommission * 100) / 100,
      totalSellerPayables: Math.round(totalPayables * 100) / 100,
    };
  })();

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
    setCatParentId(cat?.parentCategoryId ? String(cat.parentCategoryId) : '');
    setCatIsActive(cat ? isCategoryActive(cat) : true);
    const inferred = inferCategoryDefaultPolicy(cat?.name);
    const resolvedType = cat?.returnPolicyType || inferred.policyType;
    const resolvedDays =
      cat?.returnWindowDays !== undefined ? cat.returnWindowDays : inferred.windowDays;
    setCatReturnPolicyType(resolvedType);
    setCatReturnWindowDays(String(resolvedType === 'NON_RETURNABLE' ? 0 : resolvedDays));
    setCatModalOpen(true);
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Saving category...');
    try {
      const parsedDays =
        catReturnPolicyType === 'NON_RETURNABLE'
          ? 0
          : Math.max(0, Math.min(30, Math.floor(Number(catReturnWindowDays) || 0)));
      const res = await saveCategoryFirestore({
        id: editingCat?.id || 0,
        docId: editingCat?.docId,
        name: catName,
        image: catImage,
        parentCategoryId: catParentId ? Number(catParentId) : null,
        isActive: catIsActive,
        returnPolicyType: parsedDays === 0 ? 'NON_RETURNABLE' : catReturnPolicyType,
        returnWindowDays: parsedDays,
      });
      if (res.success) {
        setCatModalOpen(false);
        onRefresh();
      } else {
        showModal({ title: 'Error', message: res.message, type: 'error' });
      }
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleToggleCategoryActive = async (cat: Category) => {
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    const nextActive = !isCategoryActive(cat);
    showLoader(nextActive ? 'Activating category...' : 'Deactivating category...');
    try {
      const res = await toggleCategoryActiveFirestore(cat, nextActive);
      if (!res.success) {
        showModal({ title: 'Error', message: res.message, type: 'error' });
      } else {
        onRefresh();
      }
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleApproveProduct = async (prod: Product) => {
    const key = prod.docId || String(prod.id);
    if (moderatingProductId || adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    setModeratingProductId(key);
    showLoader('Approving product...');
    try {
      const res = await moderateProductFirestore(prod, 'approved');
      if (res.success) {
        showModal({ title: 'Product Approved', message: res.message, type: 'success' });
        onRefresh();
      } else {
        showModal({ title: 'Moderation Error', message: res.message, type: 'error' });
      }
    } finally {
      hideLoader();
      setModeratingProductId(null);
      adminActionLockRef.current = false;
    }
  };

  const handleToggleProductFeatured = async (prod: Product) => {
    const key = `feat_${prod.docId || prod.id}`;
    if (togglingFlagId) return;
    setTogglingFlagId(key);
    const res = await updateProductDiscoveryFlagsFirestore(prod, {
      isFeatured: !prod.isFeatured,
    });
    setTogglingFlagId(null);
    if (!res.success) {
      showModal({ title: 'Update Error', message: res.message, type: 'error' });
    } else {
      onRefresh();
    }
  };

  const handleToggleProductVisible = async (prod: Product) => {
    const key = `vis_${prod.docId || prod.id}`;
    if (togglingFlagId) return;
    setTogglingFlagId(key);
    const nextVisible = prod.isVisible === false ? true : false;
    const res = await updateProductDiscoveryFlagsFirestore(prod, {
      isVisible: nextVisible,
    });
    setTogglingFlagId(null);
    if (!res.success) {
      showModal({ title: 'Update Error', message: res.message, type: 'error' });
    } else {
      onRefresh();
    }
  };

  const handleAddBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingBrand || !newBrandName.trim()) return;
    setSavingBrand(true);
    const res = await saveBrandFirestore({ name: newBrandName, active: true });
    setSavingBrand(false);
    if (res.success) {
      setNewBrandName('');
    } else {
      showModal({ title: 'Brand Error', message: res.message, type: 'error' });
    }
  };

  const handleQuickRegisterBrand = async (brandName: string) => {
    if (savingBrand || !brandName.trim()) return;
    setSavingBrand(true);
    const res = await saveBrandFirestore({ name: brandName, active: true });
    setSavingBrand(false);
    if (!res.success) {
      showModal({ title: 'Brand Error', message: res.message, type: 'error' });
    }
  };

  const handleToggleBrandActive = async (brand: BrandItem) => {
    if (savingBrand) return;
    setSavingBrand(true);
    const res = await saveBrandFirestore({
      id: brand.id,
      docId: brand.docId,
      name: brand.name,
      active: !brand.active,
    });
    setSavingBrand(false);
    if (!res.success) {
      showModal({ title: 'Brand Error', message: res.message, type: 'error' });
    }
  };

  const handleDeleteBrand = (brand: BrandItem) => {
    showModal({
      title: 'Delete Brand',
      message: `Remove "${brand.name}" from the managed brand directory? Existing products keep their text label.`,
      type: 'error',
      confirmText: 'Remove',
      onConfirm: async () => {
        if (adminActionLockRef.current) return;
        adminActionLockRef.current = true;
        showLoader('Removing brand...');
        try {
          const res = await deleteBrandFirestore(brand);
          if (!res.success) {
            showModal({ title: 'Brand Error', message: res.message, type: 'error' });
          }
        } finally {
          hideLoader();
          adminActionLockRef.current = false;
        }
      },
    });
  };

  const handleConfirmRejectProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingProduct || moderatingProductId || adminActionLockRef.current) return;
    const cleanReason = productRejectReason.trim();
    if (cleanReason.length < 3) {
      showModal({
        title: 'Reason Required',
        message: 'Please provide a rejection reason (at least 3 characters).',
        type: 'error',
      });
      return;
    }
    const key = rejectingProduct.docId || String(rejectingProduct.id);
    adminActionLockRef.current = true;
    setModeratingProductId(key);
    showLoader('Rejecting product...');
    try {
      const res = await moderateProductFirestore(rejectingProduct, 'rejected', cleanReason);
      if (res.success) {
        setRejectingProduct(null);
        setProductRejectReason('');
        showModal({ title: 'Product Rejected', message: res.message, type: 'info' });
        onRefresh();
      } else {
        showModal({ title: 'Moderation Error', message: res.message, type: 'error' });
      }
    } finally {
      hideLoader();
      setModeratingProductId(null);
      adminActionLockRef.current = false;
    }
  };

  const deleteCategory = (cat: Category) => {
    showModal({
      title: 'Delete Category',
      message: 'Deleting a category also removes its linked products. Continue?',
      type: 'error',
      confirmText: 'Delete',
      onConfirm: async () => {
        if (adminActionLockRef.current) return;
        adminActionLockRef.current = true;
        showLoader('Deleting...');
        try {
          const res = await deleteCategoryFirestore(cat, products);
          if (!res.success) {
            showModal({ title: 'Error', message: res.message, type: 'error' });
          } else {
            onRefresh();
          }
        } finally {
          hideLoader();
          adminActionLockRef.current = false;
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
    setProdBrand(prod?.brand || '');
    setProdSku(prod?.sku || '');
    setProdWarranty(prod?.warranty || '');
    setProdReturnPolicy(prod?.returnPolicy || '');
    setProdReturnPolicyType(prod?.returnPolicyType || '');
    setProdReturnWindowDays(
      prod?.returnWindowDays !== undefined ? String(prod.returnWindowDays) : ''
    );
    setProdIsFeatured(Boolean(prod?.isFeatured));
    setProdIsVisible(prod ? prod.isVisible !== false : true);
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
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Saving product...');
    try {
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
        brand: prodBrand,
        sku: prodSku,
        warranty: prodWarranty,
        returnPolicy: prodReturnPolicy,
        returnPolicyType: prodReturnPolicyType,
        returnWindowDays:
          prodReturnPolicyType === 'NON_RETURNABLE'
            ? 0
            : prodReturnWindowDays.trim() !== ''
            ? Math.max(0, Math.min(30, Math.floor(Number(prodReturnWindowDays) || 0)))
            : null,
        isFeatured: prodIsFeatured,
        isVisible: prodIsVisible,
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
        if (localRes.success) {
          setProdModalOpen(false);
          onRefresh();
          showModal({ title: 'Saved', message: localRes.message, type: 'success' });
        } else {
          showModal({ title: 'Validation Error', message: localRes.message, type: 'error' });
        }
        return;
      }
      setProdModalOpen(false);
      onRefresh();
      showModal({ title: 'Saved', message: res.message, type: 'success' });
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const deleteProduct = (prod: Product) => {
    showModal({
      title: 'Delete Product',
      message: 'Remove this product from your live catalog?',
      type: 'error',
      confirmText: 'Delete',
      onConfirm: async () => {
        if (adminActionLockRef.current) return;
        adminActionLockRef.current = true;
        showLoader('Deleting...');
        try {
          const res = await deleteProductFirestore(prod);
          if (!res.success) {
            showModal({ title: 'Error', message: res.message, type: 'error' });
          } else {
            onRefresh();
          }
        } finally {
          hideLoader();
          adminActionLockRef.current = false;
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
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Updating order status...');
    try {
      const res = await updateOrderStatusFirestore(ord, nextStatus, { isAdminAction: true });
      if (res.success) {
        setLiveOrders((prev) => prev.map((o) => (o.id === ord.id ? { ...o, status: nextStatus } : o)));
        setOrderStatusDraft(nextStatus);
        onRefresh();
      } else {
        showModal({ title: 'Error', message: res.message, type: 'error' });
      }
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleSaveOrderTracking = async (targetOrder: Order, e: React.FormEvent) => {
    e.preventDefault();
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    const payload = {
      status: orderStatusDraft,
      courierName: trackingCourierDraft.trim(),
      trackingId: trackingIdDraft.trim(),
      trackingUrl: trackingUrlDraft.trim(),
      trackingNote: trackingNoteDraft.trim(),
      isAdminAction: true,
    };
    showLoader('Updating live tracking...');
    try {
      const res = await updateOrderTrackingFirestore(targetOrder, payload);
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
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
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
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Saving delivery partner...');
    try {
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
      if (res.success && res.rider) {
        setLiveDeliveryBoys(getStoredDeliveryBoysLocal());
        setRiderModalOpen(false);
        showModal({ title: 'Delivery Partner Saved', message: res.message, type: 'success' });
      } else {
        showModal({ title: 'Validation Error', message: res.message, type: 'error' });
      }
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleReviewRiderKyc = async (rider: DeliveryBoy, decision: 'approved' | 'rejected') => {
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader(decision === 'approved' ? 'Approving KYC...' : 'Rejecting KYC...');
    try {
      const res = await reviewRiderKycFirestore(rider, decision);
      setLiveDeliveryBoys(getStoredDeliveryBoysLocal());
      showModal({
        title: decision === 'approved' ? 'Rider KYC Approved' : 'Rider KYC Rejected',
        message: res.message,
        type: decision === 'approved' ? 'success' : 'info',
      });
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleToggleRiderStatus = async (rider: DeliveryBoy) => {
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    const nextStatus = rider.status === 'active' ? 'inactive' : 'active';
    showLoader('Updating rider status...');
    try {
      const res = await toggleDeliveryBoyStatusFirestore(rider, nextStatus);
      setLiveDeliveryBoys(getStoredDeliveryBoysLocal());
      showModal({ title: 'Status Updated', message: res.message, type: 'success' });
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleDeleteRider = (rider: DeliveryBoy) => {
    showModal({
      title: 'Remove Delivery Partner',
      message: `Remove ${rider.name} (${rider.riderId}) from your delivery fleet?`,
      type: 'error',
      confirmText: 'Remove',
      onConfirm: async () => {
        if (adminActionLockRef.current) return;
        adminActionLockRef.current = true;
        showLoader('Removing...');
        try {
          await deleteDeliveryBoyFirestore(rider);
          setLiveDeliveryBoys(getStoredDeliveryBoysLocal());
        } finally {
          hideLoader();
          adminActionLockRef.current = false;
        }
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
        if (adminActionLockRef.current) return;
        adminActionLockRef.current = true;
        showLoader('Settling COD cash...');
        try {
          const res = await settleRiderCodCashFirestore(rider, `Collected by ${activeAdminDisplayName}`);
          setLiveDeliveryBoys(getStoredDeliveryBoysLocal());
          showModal({
            title: res.success ? 'COD Cash Settled' : 'Error',
            message: res.message,
            type: res.success ? 'success' : 'error',
          });
        } finally {
          hideLoader();
          adminActionLockRef.current = false;
        }
      },
    });
  };

  const handleAssignOrderRider = async (ord: Order, riderIdValue: string) => {
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    const chosen = riderIdValue
      ? activeApprovedRiders.find((r) => (r.docId || r.id) === riderIdValue) || null
      : null;
    showLoader(chosen ? `Assigning ${chosen.name}...` : 'Unassigning rider...');
    try {
      const res = await assignOrderRiderFirestore(ord, chosen);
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
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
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
    if (!courierShipModalOrder || adminActionLockRef.current) return;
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

    adminActionLockRef.current = true;
    showLoader(`Shipping via ${resolvedPartner}...`);
    try {
      const res = await shipOrderViaCourierFirestore(courierShipModalOrder, {
        courierName: resolvedPartner,
        trackingId: shipAwbNumber.trim(),
        trackingUrl: shipTrackingUrl.trim(),
        trackingNote: shipTrackingNote.trim(),
      });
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
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const isMasterOwnerSignedIn =
    (firebaseUser?.email || '').trim().toLowerCase() === PRIMARY_STORE_OWNER_EMAIL;

  const handleSellerApprovalToggle = async (
    seller: SellerProfile,
    nextStatus: SellerStatus,
    options?: { rejectionReason?: string; isReactivate?: boolean }
  ) => {
    if (!isMasterOwnerSignedIn) {
      showModal({
        title: 'Master Admin Required',
        message: `Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can approve, reject, suspend, or reactivate sellers.`,
        type: 'error',
      });
      return;
    }
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Updating seller status...');
    try {
      const res = await updateSellerStatusFirestore(seller, nextStatus, options);
      if (res.success) {
        setLiveSellers((prev) =>
          prev.map((s) =>
            (s.docId || s.uid || s.id) === (seller.docId || seller.uid || seller.id)
              ? {
                  ...s,
                  status: nextStatus,
                  rejectionReason:
                    nextStatus === 'rejected'
                      ? (options?.rejectionReason || '').trim() || undefined
                      : nextStatus === 'approved'
                      ? undefined
                      : s.rejectionReason,
                }
              : s
          )
        );
        onRefresh();
      }
      showModal({
        title: res.success ? 'Seller Status Updated' : 'Action Blocked',
        message: res.message,
        type: res.success ? 'success' : 'error',
      });
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleMarkSellerPayoutPaid = (seller: SellerProfile, amountToPay: number) => {
    if (!isMasterOwnerSignedIn) {
      showModal({
        title: 'Master Admin Only',
        message: `Only the Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can approve and settle seller payouts.`,
        type: 'error',
      });
      return;
    }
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
        if (adminActionLockRef.current) return;
        adminActionLockRef.current = true;
        showLoader('Marking payout as paid...');
        try {
          const res = await markSellerPayoutPaidFirestore(seller, amountToPay, {
            paidBy: activeAdminDisplayName,
          });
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
        } finally {
          hideLoader();
          adminActionLockRef.current = false;
        }
      },
    });
  };

  const handleSaveGlobalCommission = async (percent: number) => {
    if (!isMasterOwnerSignedIn) {
      showModal({
        title: 'Master Admin Only',
        message: `Only the Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can change the global platform commission rate.`,
        type: 'error',
      });
      return;
    }
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    setSavingGlobalCommission(true);
    showLoader('Saving global seller commission...');
    try {
      const res = await saveGlobalCommissionFirestore(percent);
      if (res.success) {
        setStoreSettings(res.settings);
        onRefresh();
      }
      showModal({
        title: res.success ? 'Global Commission Saved' : 'Update Blocked',
        message: res.message,
        type: res.success ? 'success' : 'error',
      });
    } finally {
      hideLoader();
      setSavingGlobalCommission(false);
      adminActionLockRef.current = false;
    }
  };

  const handleSaveCategoryCommissions = async (categoryMap: Record<string, number>) => {
    if (!isMasterOwnerSignedIn) {
      showModal({
        title: 'Master Admin Only',
        message: `Only the Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can configure category-wise commission rates.`,
        type: 'error',
      });
      return;
    }
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Saving category commission rates...');
    try {
      const res = await saveCategoryCommissionsFirestore(categoryMap, categories);
      if (res.success) {
        setStoreSettings(res.settings);
        onRefresh();
      }
      showModal({
        title: res.success ? 'Category Commissions Saved' : 'Update Blocked',
        message: res.message,
        type: res.success ? 'success' : 'error',
      });
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleInvestigateDispute = async (params: {
    order: Order;
    resolutionNote: string;
    actionTaken: AdminDisputeActionType;
  }): Promise<boolean> => {
    if (adminActionLockRef.current) return false;
    adminActionLockRef.current = true;
    showLoader('Recording dispute investigation...');
    try {
      const res = await recordAdminDisputeInvestigationFirestore({
        order: params.order,
        resolutionNote: params.resolutionNote,
        actionTaken: params.actionTaken,
        adminActor: activeAdminDisplayName,
      });
      if (res.success) {
        setLiveOrders((prev) =>
          prev.map((o) => {
            if (o.id !== params.order.id) return o;
            const nextStatus: OrderStatus =
              params.actionTaken === 'approve_return'
                ? 'Return Approved'
                : params.actionTaken === 'mark_refunded'
                ? 'Refunded'
                : params.actionTaken === 'cancel_order'
                ? 'Cancelled'
                : o.status;
            return {
              ...o,
              status: nextStatus,
              refundStatus: params.actionTaken === 'mark_refunded' ? 'refunded' : o.refundStatus,
              activityHistory: res.activityEntry
                ? [...(o.activityHistory || []), res.activityEntry].slice(-50)
                : o.activityHistory,
            };
          })
        );
        onRefresh();
      }
      showModal({
        title: res.success ? 'Investigation Logged' : 'Action Failed',
        message: res.message,
        type: res.success ? 'success' : 'error',
      });
      return res.success;
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleSaveSellerCommission = async (seller: SellerProfile, percent: number | null) => {
    if (!isMasterOwnerSignedIn) {
      showModal({
        title: 'Master Admin Only',
        message: `Only the Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can configure per-seller commission rates.`,
        type: 'error',
      });
      return;
    }
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    const key = seller.docId || seller.uid || seller.id;
    setSavingSellerCommissionId(key);
    showLoader('Updating seller commission rate...');
    try {
      const res = await updateSellerCommissionFirestore(seller, percent);
      if (res.success && res.seller) {
        setLiveSellers((prev) =>
          prev.map((s) =>
            (s.docId || s.uid || s.id) === key ? res.seller! : s
          )
        );
        setSellerCommissionDraftById((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
        onRefresh();
      }
      showModal({
        title: res.success ? 'Seller Commission Updated' : 'Update Blocked',
        message: res.message,
        type: res.success ? 'success' : 'error',
      });
    } finally {
      hideLoader();
      setSavingSellerCommissionId(null);
      adminActionLockRef.current = false;
    }
  };

  const handleFinanceMarkPayoutPaid = async (
    seller: SellerProfile,
    amount: number,
    options: { utrNumber: string; requestId?: string }
  ) => {
    if (!isMasterOwnerSignedIn) {
      showModal({
        title: 'Master Admin Only',
        message: `Only the Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can approve and settle seller payouts.`,
        type: 'error',
      });
      return;
    }
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Recording payout settlement...');
    try {
      const res = await markSellerPayoutPaidFirestore(seller, amount, {
        utrNumber: options.utrNumber,
        requestId: options.requestId,
        paidBy: activeAdminDisplayName,
      });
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
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleFinanceRejectPayout = async (
    seller: SellerProfile,
    request: PayoutRequest,
    reason: string
  ) => {
    if (!isMasterOwnerSignedIn) {
      showModal({
        title: 'Master Admin Only',
        message: `Only the Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can reject seller payout requests.`,
        type: 'error',
      });
      return;
    }
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Rejecting payout request...');
    try {
      const res = await rejectSellerPayoutFirestore(seller, request, reason, activeAdminDisplayName);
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
          title: 'Payout Request Rejected',
          message: res.message,
          type: 'info',
        });
      } else {
        showModal({
          title: 'Reject Payout Failed',
          message: res.message,
          type: 'error',
        });
      }
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleFinanceSettleRiderCod = async (rider: DeliveryBoy, note: string) => {
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Reconciling COD cash handover...');
    try {
      const res = await settleRiderCodCashFirestore(rider, note);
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
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const toggleUserBlock = async (user: User, reason: string) => {
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    const currentlySuspended = isUserAccountSuspended(user);
    const nextStatus: 'active' | 'suspended' = currentlySuspended ? 'active' : 'suspended';
    showLoader(nextStatus === 'suspended' ? 'Suspending customer...' : 'Reactivating customer...');
    try {
      const res = await toggleUserBlockFirestore(user, nextStatus, reason);
      if (!res.success) {
        showModal({ title: 'Error', message: res.message, type: 'error' });
      } else {
        const updatedUserRecord: User = res.updatedUser || {
          ...user,
          status: nextStatus,
          suspensionReason: nextStatus === 'suspended' ? reason : undefined,
        };
        setLiveUsers((prev) => {
          const exists = prev.some(
            (u) =>
              (user.docId && u.docId === user.docId) ||
              (user.uid && u.uid === user.uid) ||
              (user.email && u.email?.toLowerCase() === user.email.toLowerCase()) ||
              u.id === user.id
          );
          if (!exists) {
            return [updatedUserRecord, ...prev];
          }
          return prev.map((u) =>
            (user.docId && u.docId === user.docId) ||
            (user.uid && u.uid === user.uid) ||
            (user.email && u.email?.toLowerCase() === user.email.toLowerCase()) ||
            u.id === user.id
              ? { ...u, ...updatedUserRecord }
              : u
          );
        });
        showModal({
          title: nextStatus === 'suspended' ? 'Account Suspended' : 'Account Reactivated',
          message: res.message,
          type: nextStatus === 'suspended' ? 'info' : 'success',
        });
        onRefresh();
      }
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const deleteUser = (user: User) => {
    showModal({
      title: 'Delete User',
      message: 'Are you sure you want to remove this user account from Firestore?',
      type: 'error',
      confirmText: 'Delete',
      onConfirm: async () => {
        if (adminActionLockRef.current) return;
        adminActionLockRef.current = true;
        showLoader('Deleting...');
        try {
          const res = await deleteUserFirestore(user);
          if (!res.success) {
            showModal({ title: 'Error', message: res.message, type: 'error' });
          } else {
            onRefresh();
          }
        } finally {
          hideLoader();
          adminActionLockRef.current = false;
        }
      },
    });
  };

  const handleSaveStoreSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Saving store settings to Firestore...');
    try {
      const res = await saveStoreSettingsFirestore(storeSettings);
      setStoreSettings(res.settings);
      onRefresh();
      showModal({
        title: res.success ? 'Store Settings Saved' : 'Sync Notice',
        message: res.message,
        type: res.success ? 'success' : 'error',
      });
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleGrantAdminRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Authorizing staff / admin in Firestore...');
    try {
      const res = await grantAdminRoleFirestore({
        email: newAdminEmail,
        name: newAdminName,
        permissionRole: newAdminRole,
        addedBy: activeAdminEmail || activeAdminDisplayName,
      });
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
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleUpdateStaffPermissionRole = async (
    adminRec: AdminRecord,
    nextRole: AdminPermissionRole
  ) => {
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Updating staff permission role...');
    try {
      const res = await updateAdminPermissionRoleFirestore(adminRec, nextRole);
      showModal({
        title: res.success ? 'Permission Updated' : 'Update Notice',
        message: res.message,
        type: res.success ? 'success' : 'error',
      });
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleRevokeAdminRole = (adminRec: AdminRecord) => {
    showModal({
      title: 'Revoke Admin Access',
      message: `Remove Admin privileges from ${adminRec.email}? They will lose Admin Panel access immediately.`,
      type: 'error',
      confirmText: 'Revoke Access',
      onConfirm: async () => {
        if (adminActionLockRef.current) return;
        adminActionLockRef.current = true;
        showLoader('Revoking admin role...');
        try {
          const res = await revokeAdminRoleFirestore(adminRec);
          showModal({
            title: res.success ? 'Access Revoked' : 'Cannot Revoke',
            message: res.message,
            type: res.success ? 'success' : 'error',
          });
        } finally {
          hideLoader();
          adminActionLockRef.current = false;
        }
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
      setBannerPreviewError(false);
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
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Publishing store banner...');
    try {
      const res = await saveStoreBannerFirestore({
        title: bannerTitle,
        subtitle: bannerSubtitle,
        imageUrl: bannerImageUrl,
      });
      setStoreBanner(res.banner);
      showModal({
        title: res.banner ? 'Store Banner Published' : 'Store Banner Cleared',
        message: res.message,
        type: 'success',
      });
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const handleClearStoreBanner = async () => {
    if (adminActionLockRef.current) return;
    adminActionLockRef.current = true;
    showLoader('Removing store banner...');
    try {
      const res = await saveStoreBannerFirestore(null);
      setStoreBanner(null);
      setBannerTitle('');
      setBannerSubtitle('');
      setBannerImageUrl('');
      showModal({
        title: 'Store Banner Removed',
        message: res.message,
        type: 'success',
      });
    } finally {
      hideLoader();
      adminActionLockRef.current = false;
    }
  };

  const imageChoices = IMAGE_CHOICES;

  return (
    <div className="min-h-screen bg-[#F1F3F6] pb-[calc(5rem+var(--sb-safe-bottom))] md:pb-10 overflow-x-hidden max-w-full">
      {/* Admin Top Bar */}
      <header className="sticky top-0 z-40 bg-[#2874F0] text-white shadow-sm pt-safe">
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
            {(['dashboard', 'analytics_reports', 'finance', 'orders', 'returns', 'products', 'categories', 'promos', 'support', 'delivery_boys', 'sellers', 'users', 'fraud_monitor', 'settings'] as AdminTab[])
              .filter((t) => canAccessAdminTab(t))
              .map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setAdminTab(t)}
                className={`whitespace-nowrap transition inline-flex items-center gap-1 ${adminTab === t ? 'text-[#FFE500] font-bold' : 'hover:text-white'}`}
              >
                <span className="capitalize">
                  {t === 'analytics_reports'
                    ? 'Analytics & Reports'
                    : t === 'finance'
                    ? 'Finance'
                    : t === 'returns'
                    ? 'Returns'
                    : t === 'delivery_boys'
                    ? 'Logistics'
                    : t === 'promos'
                    ? 'Coupons'
                    : t === 'support'
                    ? 'Support'
                    : t === 'fraud_monitor'
                    ? 'Fraud'
                    : t}
                </span>
                {t === 'returns' && returnsAttentionCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-[#FFE500] text-[#2874F0] text-[10px] font-extrabold tabular-nums">
                    {returnsAttentionCount}
                  </span>
                )}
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
                {t === 'fraud_monitor' && fraudMonitoringCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-extrabold tabular-nums">
                    {fraudMonitoringCount}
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
        <div className="px-5 pt-safe-4 pb-4 bg-[#2874F0] text-white flex items-start justify-between gap-2">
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
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {[
            { id: 'dashboard', label: 'Dashboard', icon: 'fa-chart-pie' },
            { id: 'analytics_reports', label: 'Analytics & Reports', icon: 'fa-chart-line' },
            { id: 'finance', label: 'Finance & Settlements', icon: 'fa-scale-balanced', badge: financeAttentionCount },
            { id: 'categories', label: 'Categories', icon: 'fa-tags' },
            { id: 'products', label: 'Products', icon: 'fa-boxes-stacked' },
            { id: 'orders', label: 'Orders', icon: 'fa-receipt' },
            { id: 'returns', label: 'Returns, Refunds & Disputes', icon: 'fa-rotate-left', badge: returnsAttentionCount },
            { id: 'support', label: 'Help Desk & Q&A', icon: 'fa-headset', badge: supportAttentionCount },
            { id: 'promos', label: 'Promo Codes & Delivery', icon: 'fa-ticket' },
            { id: 'delivery_boys', label: 'Delivery Boys / Logistics', icon: 'fa-motorcycle', badge: pendingKycRiders.length },
            { id: 'sellers', label: 'Sellers Management', icon: 'fa-store', badge: sellerAttentionCount },
            { id: 'users', label: 'Users', icon: 'fa-users' },
            { id: 'fraud_monitor', label: 'Fraud Monitoring', icon: 'fa-shield-halved', badge: fraudMonitoringCount },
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
        <div className="px-4 pt-4 pb-safe-4 border-t border-slate-100 space-y-2">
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

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-lg font-extrabold text-slate-900">Executive Overview</h1>
                <p className="text-xs text-slate-500">
                  14 live operational &amp; financial KPIs computed directly from Firestore collections
                </p>
              </div>
              {pendingProductApprovalsCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setProductApprovalFilter('pending');
                    setAdminTab('products');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs font-extrabold hover:bg-amber-100 transition inline-flex items-center gap-1.5"
                >
                  <i className="fa-solid fa-clock text-amber-700"></i>
                  <span>{pendingProductApprovalsCount} Product{pendingProductApprovalsCount === 1 ? '' : 's'} Awaiting Approval</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              {[
                {
                  label: 'Total Customers',
                  value: totalCustomersCount,
                  icon: 'fa-users',
                  color: 'bg-blue-50 text-[#2874F0]',
                  onClick: () => setAdminTab('users'),
                },
                {
                  label: 'Total Sellers',
                  value: liveSellers.length,
                  icon: 'fa-store',
                  color: 'bg-indigo-50 text-indigo-600',
                  onClick: () => {
                    setSellerStatusFilter('all');
                    setAdminTab('sellers');
                  },
                },
                {
                  label: 'Pending Seller Apps',
                  value: pendingSellersCount,
                  icon: 'fa-user-clock',
                  color: pendingSellersCount > 0 ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600',
                  onClick: () => {
                    setSellerStatusFilter('pending');
                    setAdminTab('sellers');
                  },
                },
                {
                  label: 'Approved Sellers',
                  value: approvedSellersCount,
                  icon: 'fa-circle-check',
                  color: 'bg-emerald-50 text-[#2E7D32]',
                  onClick: () => {
                    setSellerStatusFilter('approved');
                    setAdminTab('sellers');
                  },
                },
                {
                  label: 'Total Products',
                  value: products.length,
                  sub: `${activeProducts} in stock`,
                  icon: 'fa-boxes-stacked',
                  color: 'bg-blue-50 text-[#2874F0]',
                  onClick: () => {
                    setProductApprovalFilter('all');
                    setAdminTab('products');
                  },
                },
                {
                  label: 'Pending Product Approvals',
                  value: pendingProductApprovalsCount,
                  icon: 'fa-clipboard-check',
                  color:
                    pendingProductApprovalsCount > 0
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-slate-100 text-slate-600',
                  onClick: () => {
                    setProductApprovalFilter('pending');
                    setAdminTab('products');
                  },
                },
                {
                  label: 'Total Orders',
                  value: liveOrders.length,
                  sub: `${shipments} shipped/packed`,
                  icon: 'fa-bag-shopping',
                  color: 'bg-blue-50 text-[#2874F0]',
                  onClick: () => {
                    setOrderStatusFilter('all');
                    setAdminTab('orders');
                  },
                },
                {
                  label: 'Pending Orders',
                  value: pendingOrdersCount,
                  icon: 'fa-hourglass-half',
                  color: 'bg-amber-50 text-amber-700',
                  onClick: () => {
                    setOrderStatusFilter('active');
                    setAdminTab('orders');
                  },
                },
                {
                  label: 'Delivered Orders',
                  value: deliveredOrdersCount,
                  icon: 'fa-box-check',
                  color: 'bg-emerald-50 text-[#2E7D32]',
                  onClick: () => {
                    setOrderStatusFilter('delivered');
                    setAdminTab('orders');
                  },
                },
                {
                  label: 'Cancelled Orders',
                  value: cancellations,
                  icon: 'fa-circle-xmark',
                  color: 'bg-rose-50 text-rose-600',
                  onClick: () => {
                    setOrderStatusFilter('cancelled');
                    setAdminTab('orders');
                  },
                },
                {
                  label: 'Total Sales (GMV)',
                  value: formatINR(revenue),
                  icon: 'fa-indian-rupee-sign',
                  color: 'bg-blue-50 text-[#2874F0]',
                  onClick: () => setAdminTab('finance'),
                },
                {
                  label: 'Platform Revenue',
                  sub: 'Commissions earned',
                  value: formatINR(platformCommissionRevenue),
                  icon: 'fa-percent',
                  color: 'bg-emerald-50 text-[#2E7D32]',
                  onClick: () => setAdminTab('finance'),
                },
                {
                  label: 'Seller Payables',
                  sub: 'Pending settlements',
                  value: formatINR(totalSellerPayables),
                  icon: 'fa-wallet',
                  color: 'bg-indigo-50 text-indigo-700',
                  onClick: () => setAdminTab('finance'),
                },
                {
                  label: 'Refund Amount',
                  sub: 'Processed refunds',
                  value: formatINR(totalRefundAmount),
                  icon: 'fa-rotate-left',
                  color: 'bg-rose-50 text-rose-600',
                  onClick: () => {
                    setOrderStatusFilter('cancelled');
                    setAdminTab('orders');
                  },
                },
              ].map((stat) => (
                <button
                  key={stat.label}
                  type="button"
                  onClick={stat.onClick}
                  className="bg-white rounded-xl border border-slate-200/80 hover:border-[#2874F0] p-3.5 flex items-start gap-3 text-left transition group"
                >
                  <span
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${stat.color}`}
                  >
                    <i className={`fa-solid ${stat.icon} text-sm`}></i>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold text-slate-500 leading-tight">
                      {stat.label}
                    </p>
                    <p className="text-base sm:text-lg font-extrabold text-slate-900 font-mono tabular-nums truncate mt-0.5 group-hover:text-[#2874F0] transition">
                      {stat.value}
                    </p>
                    {stat.sub && (
                      <p className="text-[10px] text-slate-400 truncate mt-0.5">{stat.sub}</p>
                    )}
                  </div>
                </button>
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
                <button
                  type="button"
                  onClick={() => {
                    setSettingsSubTab('banners_offers');
                    setAdminTab('settings');
                  }}
                  className="p-4 rounded-xl bg-white border border-slate-200 text-slate-800 hover:border-[#2874F0] transition flex items-center gap-2.5"
                >
                  <i className="fa-solid fa-bullhorn text-[#FB641B] text-lg"></i>
                  <span className="text-xs font-bold">Banners &amp; Offers</span>
                </button>
              </div>
            </div>

            {/* Live Sales, Revenue, Active Customers, Sellers, Delivery Partners & Visual Sales Chart */}
            <AdminAnalyticsPanel
              orders={liveOrders}
              products={products}
              categories={categories}
              users={liveUsers}
              sellers={liveSellers}
              deliveryBoys={liveDeliveryBoys}
              storeSettings={storeSettings}
              showModal={(title, message, type) => showModal({ title, message, type })}
            />
          </>
        )}

        {adminTab === 'analytics_reports' && (
          <AdminAnalyticsDashboard
            orders={liveOrders}
            users={liveUsers}
            sellers={liveSellers}
            products={products}
            categories={categories}
            paymentLogs={livePaymentLogs}
            storeSettings={storeSettings}
            isAdminVerified={isAdminVerified}
            verifiedAdminRecord={verifiedAdminRecord}
            activeAdminEmail={activeAdminEmail}
            activeAdminDisplayName={activeAdminDisplayName}
            activeAdminRoleLabel={activeAdminRoleLabel}
            showModal={showModal}
          />
        )}

        {adminTab === 'categories' && (() => {
          const topLevelCategories = categories.filter((c) => !c.parentCategoryId);
          const subcategoriesCount = categories.filter((c) => Boolean(c.parentCategoryId)).length;
          const activeCatCount = categories.filter((c) => isCategoryActive(c)).length;
          const inactiveCatCount = categories.length - activeCatCount;
          const filteredCats = categories.filter((c) => {
            if (categoryStatusFilter === 'active') return isCategoryActive(c);
            if (categoryStatusFilter === 'inactive') return !isCategoryActive(c);
            return true;
          });
          // Sort so top-level categories appear first, followed by subcategories grouped under their parents
          const orderedCategories = [...filteredCats].sort((a, b) => {
            const aRoot = a.parentCategoryId || a.id;
            const bRoot = b.parentCategoryId || b.id;
            if (aRoot !== bRoot) return aRoot - bRoot;
            if (!a.parentCategoryId && b.parentCategoryId) return -1;
            if (a.parentCategoryId && !b.parentCategoryId) return 1;
            return a.name.localeCompare(b.name);
          });

          return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-extrabold text-slate-900">Categories &amp; Subcategories</h1>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {topLevelCategories.length} Top-Level · {subcategoriesCount} Subcategories · {activeCatCount} Active · {inactiveCatCount} Inactive
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-white border border-slate-200">
                  {(
                    [
                      { id: 'all', label: `All (${categories.length})` },
                      { id: 'active', label: `Active (${activeCatCount})` },
                      { id: 'inactive', label: `Inactive (${inactiveCatCount})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setCategoryStatusFilter(tab.id)}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-bold transition whitespace-nowrap ${
                        categoryStatusFilter === tab.id
                          ? 'bg-[#2874F0] text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => openCategoryModal()}
                  className="px-4 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition whitespace-nowrap"
                >
                  <i className="fa-solid fa-plus mr-1.5"></i>Add Category / Subcategory
                </button>
              </div>
            </div>

            {orderedCategories.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200/80 p-10 text-center space-y-1.5">
                <i className="fa-solid fa-layer-group text-2xl text-slate-300"></i>
                <p className="text-sm font-bold text-slate-700">No categories match this filter</p>
                <p className="text-xs text-slate-500">Create a new category or switch filters above.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {orderedCategories.map((cat) => {
                  const activeFlag = isCategoryActive(cat);
                  const parentCat = cat.parentCategoryId
                    ? categories.find((c) => c.id === cat.parentCategoryId)
                    : null;
                  const childCount = categories.filter((c) => c.parentCategoryId === cat.id).length;
                  const linkedProdCount = products.filter((p) => p.cat_id === cat.id).length;
                  return (
                    <div
                      key={cat.id}
                      className={`bg-white rounded-xl border p-4 flex flex-col justify-between gap-3 transition ${
                        activeFlag ? 'border-slate-200/80' : 'border-slate-200 bg-slate-50/70 opacity-85'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <img
                          src={cat.image}
                          alt={cat.name}
                          referrerPolicy="no-referrer"
                          className="w-14 h-14 rounded-xl object-cover bg-slate-100 border border-slate-200/70 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="text-sm font-bold text-slate-900 truncate">{cat.name}</h3>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase whitespace-nowrap ${
                                activeFlag
                                  ? 'bg-emerald-50 text-[#2E7D32] border border-emerald-200'
                                  : 'bg-slate-200 text-slate-700 border border-slate-300'
                              }`}
                            >
                              {activeFlag ? 'Active' : 'Inactive'}
                            </span>
                          </div>
                          {parentCat ? (
                            <p className="text-[11px] font-semibold text-[#2874F0] mt-0.5 truncate">
                              <i className="fa-solid fa-turn-up rotate-90 mr-1 text-[10px]"></i>
                              Subcategory of {parentCat.name}
                            </p>
                          ) : (
                            <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                              Top-Level Category{childCount > 0 ? ` · ${childCount} sub` : ''}
                            </p>
                          )}
                          <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                            {linkedProdCount} product{linkedProdCount === 1 ? '' : 's'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => handleToggleCategoryActive(cat)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition whitespace-nowrap inline-flex items-center gap-1.5 ${
                            activeFlag
                              ? 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-amber-50 hover:border-amber-200 hover:text-amber-800'
                              : 'bg-emerald-50 border-emerald-200 text-[#2E7D32] hover:bg-emerald-100'
                          }`}
                        >
                          <i className={`fa-solid ${activeFlag ? 'fa-eye-slash' : 'fa-eye'} text-[10px]`}></i>
                          <span>{activeFlag ? 'Set Inactive' : 'Set Active'}</span>
                        </button>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openCategoryModal(cat)}
                            aria-label={`Edit ${cat.name}`}
                            className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 hover:bg-blue-50 hover:text-[#2874F0] flex items-center justify-center transition"
                          >
                            <i className="fa-solid fa-pen text-xs"></i>
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteCategory(cat)}
                            aria-label={`Delete ${cat.name}`}
                            className="w-9 h-9 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 flex items-center justify-center transition"
                          >
                            <i className="fa-solid fa-trash text-xs"></i>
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

        {adminTab === 'products' && (() => {
          const prodQuery = productSearch.trim().toLowerCase();
          const approvalCounts = {
            all: products.length,
            pending: products.filter((p) => getEffectiveProductApprovalStatus(p) === 'pending').length,
            approved: products.filter((p) => getEffectiveProductApprovalStatus(p) === 'approved').length,
            rejected: products.filter((p) => getEffectiveProductApprovalStatus(p) === 'rejected').length,
          };
          const featuredCount = products.filter((p) => Boolean(p.isFeatured)).length;
          const hiddenCount = products.filter((p) => p.isVisible === false).length;
          const managedBrandSlugs = new Set(liveBrands.map((b) => b.name.trim().toLowerCase()));
          const detectedUnregisteredBrands = Array.from(
            new Set(
              products
                .map((p) => (p.brand || '').trim())
                .filter((b) => b.length >= 2 && !managedBrandSlugs.has(b.toLowerCase()))
            )
          ).sort((a, b) => a.localeCompare(b));

          const filteredProducts = products.filter((prod) => {
            const effStatus = getEffectiveProductApprovalStatus(prod);
            if (productApprovalFilter !== 'all' && effStatus !== productApprovalFilter) {
              return false;
            }
            if (productDiscoveryFilter === 'featured' && !prod.isFeatured) {
              return false;
            }
            if (productDiscoveryFilter === 'hidden' && prod.isVisible !== false) {
              return false;
            }
            if (productCategoryFilter !== 'all' && String(prod.cat_id) !== productCategoryFilter) {
              return false;
            }
            if (productStockFilter === 'out_of_stock' && prod.stock > 0) return false;
            if (productStockFilter === 'low_stock' && !(prod.stock > 0 && prod.stock <= 5)) return false;
            if (productStockFilter === 'in_stock' && prod.stock <= 5) return false;
            if (!prodQuery) return true;
            const catName = categories.find((c) => c.id === prod.cat_id)?.name || '';
            return (
              prod.name.toLowerCase().includes(prodQuery) ||
              catName.toLowerCase().includes(prodQuery) ||
              (prod.brand || '').toLowerCase().includes(prodQuery) ||
              (prod.sku || '').toLowerCase().includes(prodQuery) ||
              (prod.sellerName || '').toLowerCase().includes(prodQuery) ||
              (prod.sellerEmail || '').toLowerCase().includes(prodQuery) ||
              String(prod.id).includes(prodQuery)
            );
          });
          const prodTotalPages = Math.max(1, Math.ceil(filteredProducts.length / productsPageSize));
          const safeProdPage = Math.min(productsPage, prodTotalPages);
          const prodStartIdx = (safeProdPage - 1) * productsPageSize;
          const paginatedProducts = filteredProducts.slice(prodStartIdx, prodStartIdx + productsPageSize);

          return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-xl font-extrabold text-slate-900">
                  Products &amp; Moderation ({filteredProducts.length}
                  {filteredProducts.length !== products.length ? ` / ${products.length}` : ''})
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Master Admin products auto-approve immediately · Manage Featured status, storefront visibility, and Brands
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBrandManagerOpen((v) => !v)}
                  className={`px-3.5 py-2.5 rounded-lg border text-xs font-bold transition whitespace-nowrap ${
                    brandManagerOpen
                      ? 'bg-[#2874F0] text-white border-[#2874F0]'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0] hover:text-[#2874F0]'
                  }`}
                >
                  <i className="fa-solid fa-tags mr-1.5"></i>
                  Manage Brands ({liveBrands.length})
                </button>
                <button type="button" onClick={() => openProductModal()} className="px-4 py-2.5 rounded-lg bg-[#FB641B] text-white text-xs font-bold hover:bg-[#e55812] transition whitespace-nowrap">
                  <i className="fa-solid fa-plus mr-1.5"></i>Add Product
                </button>
              </div>
            </div>

            {/* Collapsible Brands Management Panel */}
            {brandManagerOpen && (
              <div className="bg-white rounded-xl border border-blue-200 p-4 space-y-3.5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                      <i className="fa-solid fa-award text-[#2874F0]"></i>
                      <span>Brand Directory Manager</span>
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Add, activate/pause, or remove store brands saved in Firestore <code className="font-mono text-[10px] bg-slate-100 px-1 rounded">brands</code>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBrandManagerOpen(false)}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800"
                  >
                    Close
                  </button>
                </div>

                <form onSubmit={handleAddBrand} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newBrandName}
                    onChange={(e) => setNewBrandName(e.target.value)}
                    placeholder="Enter new brand name (e.g. Samsung, Nike, Tata, Boat)..."
                    maxLength={60}
                    className="flex-1 h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingBrand || newBrandName.trim().length < 2}
                    className="h-9 px-4 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold disabled:opacity-50 whitespace-nowrap transition"
                  >
                    <i className="fa-solid fa-plus mr-1.5"></i>
                    {savingBrand ? 'Saving...' : 'Add Brand'}
                  </button>
                </form>

                {liveBrands.length === 0 ? (
                  <p className="text-xs text-slate-500 bg-slate-50 rounded-lg p-3 border border-slate-200/80">
                    No managed brands added yet. Add a brand above or quick-register brands detected from existing products below.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {liveBrands.map((brand) => {
                      const prodCount = products.filter(
                        (p) => (p.brand || '').trim().toLowerCase() === brand.name.trim().toLowerCase()
                      ).length;
                      return (
                        <div
                          key={brand.docId || brand.id}
                          className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
                            brand.active
                              ? 'bg-blue-50/60 border-blue-200 text-slate-900'
                              : 'bg-slate-100 border-slate-200 text-slate-500'
                          }`}
                        >
                          <span className="font-bold">{brand.name}</span>
                          <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
                            ({prodCount})
                          </span>
                          <button
                            type="button"
                            disabled={savingBrand}
                            onClick={() => handleToggleBrandActive(brand)}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold transition ${
                              brand.active
                                ? 'bg-emerald-100 text-[#2E7D32] hover:bg-emerald-200'
                                : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                            }`}
                          >
                            {brand.active ? 'Active' : 'Paused'}
                          </button>
                          <button
                            type="button"
                            disabled={savingBrand}
                            onClick={() => handleDeleteBrand(brand)}
                            aria-label={`Remove brand ${brand.name}`}
                            className="text-rose-500 hover:text-rose-700 px-0.5"
                          >
                            <i className="fa-solid fa-trash text-[10px]"></i>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {detectedUnregisteredBrands.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-1.5">
                    <p className="text-[11px] font-bold text-slate-600">
                      Detected in Catalog (click to register in Brand directory):
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {detectedUnregisteredBrands.map((bName) => (
                        <button
                          key={bName}
                          type="button"
                          disabled={savingBrand}
                          onClick={() => handleQuickRegisterBrand(bName)}
                          className="px-2.5 py-1 rounded-md bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-[11px] font-semibold text-slate-700 hover:text-[#2874F0] transition"
                        >
                          + {bName}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Moderation Status Tabs */}
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white border border-slate-200 max-w-full">
              {(
                [
                  { id: 'all', label: `All (${approvalCounts.all})` },
                  { id: 'pending', label: `Pending Approval (${approvalCounts.pending})` },
                  { id: 'approved', label: `Approved (${approvalCounts.approved})` },
                  { id: 'rejected', label: `Rejected (${approvalCounts.rejected})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setProductApprovalFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                    productApprovalFilter === tab.id
                      ? tab.id === 'pending'
                        ? 'bg-amber-600 text-white'
                        : tab.id === 'rejected'
                        ? 'bg-rose-600 text-white'
                        : 'bg-[#2874F0] text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Quick Search & Filter Bar */}
            <div className="bg-white rounded-xl border border-slate-200/80 p-3 flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1 flex items-center">
                <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3.5 pointer-events-none"></i>
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Search products by name, brand, SKU, category, seller, or ID..."
                  className="w-full h-9 pl-9 pr-8 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
                {productSearch && (
                  <button
                    type="button"
                    onClick={() => setProductSearch('')}
                    aria-label="Clear product search"
                    className="absolute right-2.5 text-slate-400 hover:text-slate-700"
                  >
                    <i className="fa-solid fa-xmark text-xs"></i>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={productDiscoveryFilter}
                  onChange={(e) =>
                    setProductDiscoveryFilter(e.target.value as 'all' | 'featured' | 'hidden')
                  }
                  aria-label="Filter products by featured or visibility"
                  className="h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                >
                  <option value="all">Discovery: All</option>
                  <option value="featured">Featured ({featuredCount})</option>
                  <option value="hidden">Hidden ({hiddenCount})</option>
                </select>
                <select
                  value={productCategoryFilter}
                  onChange={(e) => setProductCategoryFilter(e.target.value)}
                  aria-label="Filter products by category"
                  className="h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                >
                  <option value="all">Category: All</option>
                  {categories.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.parentCategoryId ? `↳ ${c.name}` : c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={productStockFilter}
                  onChange={(e) =>
                    setProductStockFilter(
                      e.target.value as 'all' | 'in_stock' | 'low_stock' | 'out_of_stock'
                    )
                  }
                  aria-label="Filter products by stock"
                  className="h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                >
                  <option value="all">Stock: All</option>
                  <option value="in_stock">Healthy (&gt;5)</option>
                  <option value="low_stock">Low Stock (1–5)</option>
                  <option value="out_of_stock">Out of Stock (0)</option>
                </select>
              </div>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200/80 p-10 text-center space-y-1.5">
                <i className="fa-solid fa-box-open text-2xl text-slate-300"></i>
                <p className="text-sm font-bold text-slate-700">No matching products found</p>
                <p className="text-xs text-slate-500">
                  Try adjusting your moderation filter, discovery filter, search query, category, or stock filter.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {paginatedProducts.map((prod) => {
                    const effApproval = getEffectiveProductApprovalStatus(prod);
                    const isExternalSellerProd = Boolean(
                      (prod.sellerId || prod.sellerEmail) &&
                        (prod.sellerEmail || '').trim().toLowerCase() !== PRIMARY_STORE_OWNER_EMAIL
                    );
                    const moderationBusy = moderatingProductId === (prod.docId || String(prod.id));
                    const isVisibleProd = prod.isVisible !== false;
                    const isFeaturedProd = Boolean(prod.isFeatured);
                    const flagBusyFeat = togglingFlagId === `feat_${prod.docId || prod.id}`;
                    const flagBusyVis = togglingFlagId === `vis_${prod.docId || prod.id}`;
                    const approvalBadgeClass =
                      effApproval === 'approved'
                        ? 'bg-emerald-50 text-[#2E7D32] border-emerald-200'
                        : effApproval === 'pending'
                        ? 'bg-amber-50 text-amber-800 border-amber-300'
                        : 'bg-rose-50 text-rose-700 border-rose-200';
                    return (
                      <div
                        key={prod.id}
                        className={`bg-white rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                          !isVisibleProd
                            ? 'border-slate-300 bg-slate-50/50'
                            : effApproval === 'pending'
                            ? 'border-amber-300'
                            : effApproval === 'rejected'
                            ? 'border-rose-200'
                            : 'border-slate-200/80'
                        }`}
                      >
                        <div className="flex gap-3.5 items-start">
                          <img src={prod.image} alt={prod.name} referrerPolicy="no-referrer" className={`w-20 h-20 rounded-lg object-cover bg-slate-100 shrink-0 ${!isVisibleProd ? 'opacity-60 grayscale-[35%]' : ''}`} />
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[10px] font-extrabold uppercase whitespace-nowrap ${approvalBadgeClass}`}
                              >
                                {effApproval === 'approved'
                                  ? 'Approved'
                                  : effApproval === 'pending'
                                  ? 'Pending Approval'
                                  : 'Rejected'}
                              </span>
                              {isFeaturedProd && (
                                <span className="px-1.5 py-0.5 rounded border border-amber-300 bg-amber-50 text-amber-800 text-[10px] font-extrabold uppercase whitespace-nowrap">
                                  <i className="fa-solid fa-star text-[8px] mr-0.5"></i>Featured
                                </span>
                              )}
                              {!isVisibleProd && (
                                <span className="px-1.5 py-0.5 rounded border border-slate-300 bg-slate-200 text-slate-700 text-[10px] font-extrabold uppercase whitespace-nowrap">
                                  Hidden
                                </span>
                              )}
                              <span className="text-[10px] font-semibold text-slate-500 truncate">
                                {isExternalSellerProd
                                  ? `Seller: ${prod.sellerName || prod.sellerEmail}`
                                  : 'Master Admin'}
                              </span>
                            </div>
                            <p className="text-[11px] font-medium text-slate-500 truncate">
                              {categories.find((c) => c.id === prod.cat_id)?.name || 'General'}
                              {prod.brand ? ` · ${prod.brand}` : ''}
                              {prod.sku ? ` · ${prod.sku}` : ''}
                            </p>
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
                            {effApproval === 'rejected' && prod.moderationReason && (
                              <p className="mt-1.5 text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1 line-clamp-2">
                                Reason: {prod.moderationReason}
                              </p>
                            )}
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
                          </div>
                        </div>

                        {/* Quick Featured & Storefront Visibility Toggles */}
                        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(togglingFlagId)}
                            onClick={() => handleToggleProductFeatured(prod)}
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition whitespace-nowrap disabled:opacity-50 ${
                              isFeaturedProd
                                ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                                : 'bg-white border-slate-200 text-slate-600 hover:border-amber-300 hover:text-amber-800'
                            }`}
                          >
                            <i className={`${isFeaturedProd ? 'fa-solid' : 'fa-regular'} fa-star mr-1`}></i>
                            {flagBusyFeat ? 'Saving...' : isFeaturedProd ? 'Featured' : 'Set Featured'}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(togglingFlagId)}
                            onClick={() => handleToggleProductVisible(prod)}
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition whitespace-nowrap disabled:opacity-50 ${
                              isVisibleProd
                                ? 'bg-emerald-50 border-emerald-200 text-[#2E7D32] hover:bg-emerald-100'
                                : 'bg-slate-200 border-slate-300 text-slate-700 hover:bg-slate-300'
                            }`}
                          >
                            <i className={`fa-solid ${isVisibleProd ? 'fa-eye' : 'fa-eye-slash'} mr-1`}></i>
                            {flagBusyVis ? 'Saving...' : isVisibleProd ? 'Visible' : 'Hidden'}
                          </button>
                        </div>

                        {/* Moderation & Catalog Action Bar */}
                        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isMasterOwnerSignedIn && effApproval !== 'approved' && (
                              <button
                                type="button"
                                disabled={moderationBusy}
                                onClick={() => handleApproveProduct(prod)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#2E7D32] text-white text-[11px] font-bold hover:bg-emerald-800 disabled:opacity-50 transition whitespace-nowrap"
                              >
                                <i className="fa-solid fa-check mr-1"></i>Approve
                              </button>
                            )}
                            {isMasterOwnerSignedIn && effApproval !== 'rejected' && isExternalSellerProd && (
                              <button
                                type="button"
                                disabled={moderationBusy}
                                onClick={() => {
                                  setRejectingProduct(prod);
                                  setProductRejectReason(prod.moderationReason || '');
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold hover:bg-rose-100 disabled:opacity-50 transition whitespace-nowrap"
                              >
                                <i className="fa-solid fa-xmark mr-1"></i>Reject
                              </button>
                            )}
                            {(isExternalSellerProd || (prod.moderationHistory && prod.moderationHistory.length > 0)) && (
                              <button
                                type="button"
                                onClick={() => setModerationLogProduct(prod)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold hover:bg-slate-200 transition whitespace-nowrap"
                              >
                                <i className="fa-solid fa-clipboard-list mr-1"></i>Log
                                {prod.moderationHistory?.length ? ` (${prod.moderationHistory.length})` : ''}
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button type="button" onClick={() => openProductModal(prod)} className="px-2.5 py-1.5 rounded-lg bg-blue-50 text-[#2874F0] text-[11px] font-bold hover:bg-blue-100 whitespace-nowrap">
                              <i className="fa-solid fa-pen mr-1"></i>Edit
                            </button>
                            <button type="button" onClick={() => deleteProduct(prod)} className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-600 text-[11px] font-bold hover:bg-rose-100 whitespace-nowrap">
                              <i className="fa-solid fa-trash mr-1"></i>Delete
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {filteredProducts.length > 12 && (
                  <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600 font-medium tabular-nums">
                      Showing {prodStartIdx + 1}–{Math.min(prodStartIdx + productsPageSize, filteredProducts.length)} of{' '}
                      {filteredProducts.length} products
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {prodStartIdx + productsPageSize < filteredProducts.length && (
                        <button
                          type="button"
                          onClick={() => setProductsPageSize((s) => s + 12)}
                          className="px-3 py-1.5 rounded-lg bg-blue-50 text-[#2874F0] hover:bg-blue-100 font-bold transition"
                        >
                          Load More (+12)
                        </button>
                      )}
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={safeProdPage <= 1}
                          onClick={() => setProductsPage((p) => Math.max(1, p - 1))}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold disabled:opacity-45 hover:border-[#2874F0]"
                        >
                          Prev
                        </button>
                        <span className="px-2 font-mono text-[11px] font-bold text-slate-600 tabular-nums">
                          {safeProdPage} / {prodTotalPages}
                        </span>
                        <button
                          type="button"
                          disabled={safeProdPage >= prodTotalPages}
                          onClick={() => setProductsPage((p) => Math.min(prodTotalPages, p + 1))}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold disabled:opacity-45 hover:border-[#2874F0]"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
          );
        })()}

        {adminTab === 'orders' && (() => {
          const returnRequestedCount = liveOrders.filter((o) => o.status === 'Return Requested').length;
          const ordQuery = orderSearch.trim().toLowerCase();
          const visibleOrders = liveOrders.filter((o) => {
            if (orderFraudFilter === 'flagged' && !fraudMap.get(o.id)?.flagged) return false;
            if (orderStatusFilter === 'delivered' && o.status !== 'Delivered') return false;
            if (
              orderStatusFilter === 'cancelled' &&
              !['Cancelled', 'Return Requested', 'Return Approved', 'Refunded'].includes(o.status)
            ) {
              return false;
            }
            if (
              orderStatusFilter === 'active' &&
              ['Delivered', 'Cancelled', 'Refunded'].includes(o.status)
            ) {
              return false;
            }
            if (orderPaymentFilter === 'prepaid' && !isOnlinePaidOrder(o)) return false;
            if (orderPaymentFilter === 'cod' && isOnlinePaidOrder(o)) return false;
            if (ordQuery) {
              const matchesOrder =
                String(o.id).includes(ordQuery) ||
                (o.name || '').toLowerCase().includes(ordQuery) ||
                (o.email || '').toLowerCase().includes(ordQuery) ||
                (o.phone || '').toLowerCase().includes(ordQuery) ||
                (o.pincode || '').toLowerCase().includes(ordQuery) ||
                (o.trackingId || '').toLowerCase().includes(ordQuery) ||
                (o.razorpayPaymentId || '').toLowerCase().includes(ordQuery) ||
                o.items.some((it) => (it.product_name || '').toLowerCase().includes(ordQuery));
              if (!matchesOrder) return false;
            }
            return true;
          });
          const ordersTotalPages = Math.max(1, Math.ceil(visibleOrders.length / ordersPageSize));
          const safeOrdersPage = Math.min(ordersPage, ordersTotalPages);
          const ordersStartIdx = (safeOrdersPage - 1) * ordersPageSize;
          const paginatedOrders = visibleOrders.slice(ordersStartIdx, ordersStartIdx + ordersPageSize);
          return (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-xl font-extrabold text-slate-900">
                    Orders ({visibleOrders.length}
                    {visibleOrders.length !== liveOrders.length ? ` / ${liveOrders.length}` : ''})
                  </h1>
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
                <p className="text-xs text-slate-500 mt-0.5">Update any order status, filter by status or payment mode, review fraud alerts, and export filtered Sales &amp; Orders CSV</p>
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
                <select
                  value={orderStatusFilter}
                  onChange={(e) =>
                    setOrderStatusFilter(
                      e.target.value as 'all' | 'active' | 'delivered' | 'cancelled'
                    )
                  }
                  aria-label="Filter orders by status"
                  className="h-9 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-800 focus:border-[#2874F0] focus:outline-none"
                >
                  <option value="all">Status: All</option>
                  <option value="active">Active / In-Progress</option>
                  <option value="delivered">Delivered Only</option>
                  <option value="cancelled">Cancelled / Returns</option>
                </select>
                <select
                  value={orderPaymentFilter}
                  onChange={(e) =>
                    setOrderPaymentFilter(e.target.value as 'all' | 'prepaid' | 'cod')
                  }
                  aria-label="Filter orders by payment method"
                  className="h-9 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-800 focus:border-[#2874F0] focus:outline-none"
                >
                  <option value="all">Payment: All</option>
                  <option value="prepaid">Razorpay Prepaid</option>
                  <option value="cod">Cash on Delivery</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    if (visibleOrders.length === 0) {
                      showModal({
                        title: 'No Filtered Orders',
                        message: 'No orders match the current filter selection to export.',
                        type: 'info',
                      });
                      return;
                    }
                    const res = exportOrdersToCsv(
                      visibleOrders,
                      `smart-basket-sales-orders-${orderStatusFilter}-${orderPaymentFilter}`,
                      globalCommissionPercent
                    );
                    showModal({
                      title: 'Sales & Orders CSV Exported',
                      message: `Downloaded ${res.filename} with ${res.exportedCount} filtered order & payment record${res.exportedCount === 1 ? '' : 's'} (${globalCommissionPercent}% default commission).`,
                      type: 'success',
                    });
                  }}
                  className="h-9 px-3.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition shrink-0"
                >
                  <i className="fa-solid fa-file-csv text-[#FFE500]"></i>
                  <span>Export Sales &amp; Orders CSV ({visibleOrders.length})</span>
                </button>
              </div>
            </div>
            {/* Quick Search Bar for Orders */}
            <div className="bg-white rounded-xl border border-slate-200/80 p-3">
              <div className="relative flex items-center">
                <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3.5 pointer-events-none"></i>
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search orders by Order #ID, customer name, phone, pincode, AWB, payment ID, or product..."
                  className="w-full h-9 pl-9 pr-8 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
                {orderSearch && (
                  <button
                    type="button"
                    onClick={() => setOrderSearch('')}
                    aria-label="Clear order search"
                    className="absolute right-2.5 text-slate-400 hover:text-slate-700"
                  >
                    <i className="fa-solid fa-xmark text-xs"></i>
                  </button>
                )}
              </div>
            </div>

            {/* Mobile Responsive Order Cards (Zero horizontal overflow on 360px–414px) */}
            <div className="md:hidden space-y-3">
              {visibleOrders.length === 0 ? (
                <div className="bg-white rounded-xl border border-slate-200/80 p-8 text-center text-xs text-slate-500">
                  {orderSearch
                    ? 'No orders match your search query.'
                    : orderFraudFilter === 'flagged'
                    ? 'No suspicious orders flagged by automated fraud checks.'
                    : 'No orders placed yet.'}
                </div>
              ) : (
                paginatedOrders.map((ord) => {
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
                          {orderSearch
                            ? 'No orders match your search query.'
                            : orderFraudFilter === 'flagged'
                            ? 'No suspicious orders flagged by automated fraud checks.'
                            : 'No orders placed yet.'}
                        </td>
                      </tr>
                    ) : (
                      paginatedOrders.map((ord) => {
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

            {visibleOrders.length > 12 && (
              <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 font-medium tabular-nums">
                  Showing {ordersStartIdx + 1}–{Math.min(ordersStartIdx + ordersPageSize, visibleOrders.length)} of{' '}
                  {visibleOrders.length} orders
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {ordersStartIdx + ordersPageSize < visibleOrders.length && (
                    <button
                      type="button"
                      onClick={() => setOrdersPageSize((s) => s + 12)}
                      className="px-3 py-1.5 rounded-lg bg-blue-50 text-[#2874F0] hover:bg-blue-100 font-bold transition"
                    >
                      Load More (+12)
                    </button>
                  )}
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={safeOrdersPage <= 1}
                      onClick={() => setOrdersPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold disabled:opacity-45 hover:border-[#2874F0]"
                    >
                      Prev
                    </button>
                    <span className="px-2 font-mono text-[11px] font-bold text-slate-600 tabular-nums">
                      {safeOrdersPage} / {ordersTotalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeOrdersPage >= ordersTotalPages}
                      onClick={() => setOrdersPage((p) => Math.min(ordersTotalPages, p + 1))}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold disabled:opacity-45 hover:border-[#2874F0]"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
          );
        })()}

        {adminTab === 'order_detail' && !activeOrder && (
          <div className="max-w-xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <i className="fa-solid fa-box-open text-lg"></i>
            </div>
            <h2 className="text-base font-extrabold text-slate-900">Order Details Unavailable</h2>
            <p className="text-xs text-slate-500">
              This order could not be found in the current live orders list.
            </p>
            <button
              type="button"
              onClick={() => setAdminTab('orders')}
              className="px-4 py-2 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
            >
              Back to All Orders
            </button>
          </div>
        )}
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
                    placeholder="e.g., Dispatched from Main Warehouse Hub"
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
                    Delivery Boys &amp; Logistics ({approvedRiders.length} Riders)
                  </h1>
                  {pendingKycRiders.length > 0 && (
                    <span className="px-2.5 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-900 text-xs font-extrabold">
                      {pendingKycRiders.length} Pending KYC Request{pendingKycRiders.length === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Manage In-House QR + 4-digit OTP dispatch, configurable external couriers (Manual Booking), delivery failures &amp; re-attempts, Rider KYC, and COD cash settlements.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openRiderModal()}
                className="px-4 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <i className="fa-solid fa-plus"></i>
                <span>Add Delivery Boy</span>
              </button>
            </div>

            {/* Top Switcher: Logistics & Failures vs Fleet KYC & COD Ledger */}
            <div className="bg-white rounded-xl border border-slate-200 p-1.5 inline-flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setDeliveryHubSection('logistics')}
                className={`px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition inline-flex items-center gap-2 ${
                  deliveryHubSection === 'logistics'
                    ? 'bg-[#2874F0] text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <i className="fa-solid fa-truck-fast"></i>
                <span>Logistics, Providers &amp; Re-Attempts</span>
              </button>
              <button
                type="button"
                onClick={() => setDeliveryHubSection('fleet')}
                className={`px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition inline-flex items-center gap-2 ${
                  deliveryHubSection === 'fleet'
                    ? 'bg-[#2874F0] text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <i className="fa-solid fa-motorcycle"></i>
                <span>In-House Fleet KYC &amp; COD Ledger ({approvedRiders.length})</span>
                {pendingKycRiders.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-extrabold tabular-nums">
                    {pendingKycRiders.length}
                  </span>
                )}
              </button>
            </div>

            {deliveryHubSection === 'logistics' && (
              <AdminLogisticsPanel
                orders={liveOrders}
                activeApprovedRiders={activeApprovedRiders}
                logisticsConfig={logisticsConfig}
                isMasterOwnerSignedIn={isMasterOwnerSignedIn}
                adminEmail={activeAdminEmail}
                onLogisticsConfigUpdated={(cfg) => setLogisticsConfig(cfg)}
                onOrderPatched={onRefresh}
                showLoader={showLoader}
                hideLoader={hideLoader}
                showModal={showModal}
              />
            )}

            {deliveryHubSection === 'fleet' && (
              <div className="space-y-6">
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
          </div>
        )}

        {adminTab === 'sellers' && (() => {
          const sellerCounts = {
            all: liveSellers.length,
            pending: liveSellers.filter((s) => normalizeSellerStatus(s.status) === 'pending').length,
            approved: liveSellers.filter((s) => normalizeSellerStatus(s.status) === 'approved').length,
            rejected: liveSellers.filter((s) => normalizeSellerStatus(s.status) === 'rejected').length,
            suspended: liveSellers.filter((s) => normalizeSellerStatus(s.status) === 'suspended').length,
          };
          const sellerQuery = sellerSearch.trim().toLowerCase();
          const filteredSellers = liveSellers.filter((s) => {
            if (sellerStatusFilter !== 'all' && normalizeSellerStatus(s.status) !== sellerStatusFilter) {
              return false;
            }
            if (!sellerQuery) return true;
            return (
              getSellerDisplayAppId(s).toLowerCase().includes(sellerQuery) ||
              (s.applicationId || '').toLowerCase().includes(sellerQuery) ||
              (s.storeName || '').toLowerCase().includes(sellerQuery) ||
              (s.ownerName || '').toLowerCase().includes(sellerQuery) ||
              (s.email || '').toLowerCase().includes(sellerQuery) ||
              (s.businessEmail || '').toLowerCase().includes(sellerQuery) ||
              (s.phone || '').toLowerCase().includes(sellerQuery) ||
              (s.whatsappNumber || '').toLowerCase().includes(sellerQuery) ||
              (s.pickupPincode || '').toLowerCase().includes(sellerQuery) ||
              (s.city || '').toLowerCase().includes(sellerQuery) ||
              (Array.isArray(s.productCategories) ? s.productCategories.join(' ') : '')
                .toLowerCase()
                .includes(sellerQuery) ||
              (s.productDescription || '').toLowerCase().includes(sellerQuery) ||
              (s.gstOrPan || '').toLowerCase().includes(sellerQuery) ||
              (s.payoutAccount || '').toLowerCase().includes(sellerQuery)
            );
          });
          const sellersTotalPages = Math.max(1, Math.ceil(filteredSellers.length / sellersPageSize));
          const safeSellersPage = Math.min(sellersPage, sellersTotalPages);
          const sellersStartIdx = (safeSellersPage - 1) * sellersPageSize;
          const paginatedSellers = filteredSellers.slice(sellersStartIdx, sellersStartIdx + sellersPageSize);

          return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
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
                  Review seller KYC, India Post pincode, optional GSTIN/ID proof, and Bank/UPI details. Master Admin approves, rejects, suspends, or reactivates stores.
                </p>
              </div>
              {!isMasterOwnerSignedIn && (
                <div className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold">
                  <i className="fa-solid fa-lock mr-1.5 text-amber-600"></i>
                  Seller approval actions are locked to Master Admin ({PRIMARY_STORE_OWNER_EMAIL}).
                </div>
              )}
            </div>

            {/* Global Platform Commission Rate Control (Master Admin) */}
            <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-lg bg-emerald-50 text-[#2E7D32] flex items-center justify-center shrink-0">
                  <i className="fa-solid fa-percent text-sm"></i>
                </span>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                    Global Seller Commission:{' '}
                    <span className="font-mono text-[#2E7D32]">{globalCommissionPercent}%</span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Default commission applied to Delivered seller orders (0%–50%). Override individually on any seller card below.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step={0.5}
                    disabled={!isMasterOwnerSignedIn || savingGlobalCommission}
                    value={globalCommissionDraft}
                    onChange={(e) => setGlobalCommissionDraft(e.target.value)}
                    className="h-9 w-24 pl-2.5 pr-6 rounded-lg bg-slate-50 border border-slate-300 text-xs font-mono font-bold text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none disabled:opacity-55"
                  />
                  <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400">
                    %
                  </span>
                </div>
                <button
                  type="button"
                  disabled={!isMasterOwnerSignedIn || savingGlobalCommission}
                  onClick={() => {
                    const parsed = Number(globalCommissionDraft);
                    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 50) {
                      showModal({
                        title: 'Invalid Commission %',
                        message: 'Enter a global commission percentage between 0% and 50%.',
                        type: 'error',
                      });
                      return;
                    }
                    void handleSaveGlobalCommission(Math.round(parsed * 100) / 100);
                  }}
                  className="h-9 px-3.5 rounded-lg bg-[#2874F0] hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-extrabold transition whitespace-nowrap"
                >
                  {savingGlobalCommission ? 'Saving...' : 'Save Global %'}
                </button>
              </div>
            </div>

            {/* Seller Search & Status Filter Bar */}
            <div className="bg-white rounded-xl border border-slate-200/80 p-3 space-y-2.5">
              <div className="relative flex items-center">
                <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3.5 pointer-events-none"></i>
                <input
                  type="text"
                  value={sellerSearch}
                  onChange={(e) => setSellerSearch(e.target.value)}
                  placeholder="Search sellers by store name, owner, email, phone, pincode, UPI, or GSTIN..."
                  className="w-full h-9 pl-9 pr-8 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
                {sellerSearch && (
                  <button
                    type="button"
                    onClick={() => setSellerSearch('')}
                    aria-label="Clear seller search"
                    className="absolute right-2.5 text-slate-400 hover:text-slate-700"
                  >
                    <i className="fa-solid fa-xmark text-xs"></i>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'all', label: 'All Stores', count: sellerCounts.all },
                    { id: 'pending', label: 'Pending', count: sellerCounts.pending },
                    { id: 'approved', label: 'Approved', count: sellerCounts.approved },
                    { id: 'rejected', label: 'Rejected', count: sellerCounts.rejected },
                    { id: 'suspended', label: 'Suspended', count: sellerCounts.suspended },
                  ] as { id: 'all' | SellerStatus; label: string; count: number }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSellerStatusFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition inline-flex items-center gap-1.5 ${
                      sellerStatusFilter === tab.id
                        ? 'bg-[#2874F0] text-white border-[#2874F0]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded text-[10px] font-extrabold tabular-nums ${
                        sellerStatusFilter === tab.id
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {filteredSellers.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200/80 p-10 text-center space-y-2">
                <i className="fa-solid fa-store text-3xl text-slate-300"></i>
                <p className="text-sm font-bold text-slate-700">
                  {liveSellers.length === 0
                    ? 'No sellers registered yet'
                    : sellerSearch
                    ? 'No sellers match your search query'
                    : `No ${sellerStatusFilter} sellers found`}
                </p>
                <p className="text-xs text-slate-500">
                  When a user applies via Sell on Smart Basket, their store details &amp; KYC will appear here with Pending status.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {paginatedSellers.map((seller) => {
                  const status = normalizeSellerStatus(seller.status);
                  const sellerProducts = products.filter(
                    (p) =>
                      (p.sellerEmail && p.sellerEmail.toLowerCase() === seller.email.toLowerCase()) ||
                      (p.sellerId && (p.sellerId === seller.uid || p.sellerId === seller.id))
                  );
                  const sellerProductCount = sellerProducts.length;
                  const sellerProductIdSet = new Set(sellerProducts.map((p) => p.id));
                  const sellerId = seller.uid || seller.id;
                  const sellerScopedOrders: Order[] = [];
                  liveOrders.forEach((ord) => {
                    const scoped = filterOrderForSeller(ord, sellerId, seller.email, sellerProductIdSet);
                    if (scoped) sellerScopedOrders.push(scoped);
                  });
                  const sellerLedger = calculateSellerFinanceLedger({
                    orders: sellerScopedOrders,
                    products: sellerProducts.length > 0 ? sellerProducts : products,
                    categories,
                    seller,
                    storeSettings,
                    payoutRequests: livePayoutRequests.filter(
                      (req) =>
                        req.sellerEmail.trim().toLowerCase() === seller.email.trim().toLowerCase() ||
                        req.sellerId === sellerId ||
                        req.sellerId === seller.docId
                    ),
                  });
                  const earnings = {
                    grossDelivered: sellerLedger.grossDeliveredEarnings,
                    commissionPercent: sellerLedger.effectiveCommissionPercent,
                    hasCustomCommission: sellerLedger.hasCustomSellerCommission,
                    platformFee: sellerLedger.platformCommissionDeducted,
                    netEarnings: sellerLedger.netDeliveredEarnings,
                    totalPaidOut: sellerLedger.completedSettlements,
                    pendingPayout: sellerLedger.pendingRequestedSettlement,
                    withdrawableBalance: sellerLedger.availableForSettlement,
                  };
                  const sellerKey = seller.docId || seller.uid || seller.id;
                  const sellerCommDraft =
                    sellerCommissionDraftById[sellerKey] ??
                    (earnings.hasCustomCommission ? String(earnings.commissionPercent) : '');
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
                      {/* Top Header & Master Admin Actions */}
                      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          {seller.shopLogo ? (
                            <button
                              type="button"
                              onClick={() =>
                                setSellerIdProofPreview({
                                  storeName: seller.storeName,
                                  label: seller.shopLogoLabel || 'Shop Logo / Image',
                                  photo: seller.shopLogo!,
                                })
                              }
                              title="Click to enlarge shop logo"
                              className="shrink-0 mt-0.5 rounded-xl overflow-hidden border border-slate-200 bg-white hover:border-[#2874F0] transition"
                            >
                              <img
                                src={seller.shopLogo}
                                alt={`${seller.storeName} logo`}
                                referrerPolicy="no-referrer"
                                className="w-12 h-12 object-cover"
                              />
                            </button>
                          ) : (
                            <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#2874F0] font-extrabold text-base flex items-center justify-center shrink-0 mt-0.5 border border-blue-100">
                              {seller.storeName.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-base font-extrabold text-slate-900 truncate">{seller.storeName}</h3>
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-extrabold uppercase ${
                                  status === 'approved'
                                    ? 'bg-emerald-50 text-[#2E7D32] border border-emerald-200'
                                    : status === 'rejected'
                                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                    : status === 'suspended'
                                    ? 'bg-slate-900 text-white border border-slate-800'
                                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                                }`}
                              >
                                {status === 'approved'
                                  ? 'Approved'
                                  : status === 'rejected'
                                  ? 'Rejected'
                                  : status === 'suspended'
                                  ? 'Suspended'
                                  : 'Pending Approval'}
                              </span>
                              {hasRequestedPayout && (
                                <span className="px-2 py-0.5 rounded bg-amber-500 text-white text-[10px] font-extrabold uppercase tracking-wide">
                                  Payout Requested: {formatINR(earnings.pendingPayout)}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-600">
                              <span className="font-mono font-bold text-[#2874F0] tabular-nums">
                                {getSellerDisplayAppId(seller)}
                              </span>{' '}
                              · Joined {new Date(seller.created_at).toLocaleDateString('en-IN')} ·{' '}
                              <span className="font-semibold text-slate-800 tabular-nums">
                                {sellerProductCount} listed product{sellerProductCount === 1 ? '' : 's'}
                              </span>
                            </p>
                            {seller.rejectionReason && (status === 'rejected' || status === 'suspended') && (
                              <p className="text-[11px] text-rose-700 font-medium">
                                <strong>Admin Note:</strong> {seller.rejectionReason}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {isMasterOwnerSignedIn && (
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedSellerIds((prev) => ({
                                  ...prev,
                                  [sellerKey]: !prev[sellerKey],
                                }))
                              }
                              className="px-2.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200/70 transition inline-flex items-center gap-1.5"
                            >
                              <i
                                className={`fa-solid ${
                                  revealedSellerIds[sellerKey] ? 'fa-eye-slash' : 'fa-eye'
                                } text-[11px]`}
                              ></i>
                              <span>
                                {revealedSellerIds[sellerKey] ? 'Mask Details' : 'Reveal Details'}
                              </span>
                            </button>
                          )}
                          {status === 'pending' && (
                            <>
                              <button
                                type="button"
                                disabled={!isMasterOwnerSignedIn}
                                onClick={() => handleSellerApprovalToggle(seller, 'approved')}
                                className="px-3 py-2 rounded-lg text-xs font-bold bg-[#2E7D32] text-white hover:bg-emerald-800 disabled:opacity-45 disabled:cursor-not-allowed transition"
                              >
                                <i className="fa-solid fa-circle-check mr-1"></i>
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={!isMasterOwnerSignedIn}
                                onClick={() => {
                                  setRejectSellerReason(seller.rejectionReason || '');
                                  setRejectingSellerModal(seller);
                                }}
                                className="px-3 py-2 rounded-lg text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 disabled:opacity-45 disabled:cursor-not-allowed transition"
                              >
                                <i className="fa-solid fa-circle-xmark mr-1"></i>
                                Reject
                              </button>
                            </>
                          )}

                          {status === 'approved' && (
                            <button
                              type="button"
                              disabled={!isMasterOwnerSignedIn}
                              onClick={() =>
                                showModal({
                                  title: 'Suspend Seller Store?',
                                  message: `Suspend "${seller.storeName}"? Their products will immediately be hidden from shoppers and new product listing will be locked until you reactivate them.`,
                                  type: 'error',
                                  confirmText: 'Suspend Seller',
                                  onConfirm: () => {
                                    void handleSellerApprovalToggle(seller, 'suspended');
                                  },
                                })
                              }
                              className="px-3 py-2 rounded-lg text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 disabled:opacity-45 disabled:cursor-not-allowed transition"
                            >
                              <i className="fa-solid fa-ban mr-1"></i>
                              Suspend
                            </button>
                          )}

                          {(status === 'suspended' || status === 'rejected') && (
                            <button
                              type="button"
                              disabled={!isMasterOwnerSignedIn}
                              onClick={() =>
                                handleSellerApprovalToggle(seller, 'approved', { isReactivate: true })
                              }
                              className="px-3 py-2 rounded-lg text-xs font-bold bg-[#2E7D32] text-white hover:bg-emerald-800 disabled:opacity-45 disabled:cursor-not-allowed transition"
                            >
                              <i className="fa-solid fa-rotate-right mr-1"></i>
                              {status === 'suspended' ? 'Reactivate' : 'Approve & Activate'}
                            </button>
                          )}

                          {status === 'suspended' && (
                            <button
                              type="button"
                              disabled={!isMasterOwnerSignedIn}
                              onClick={() => {
                                setRejectSellerReason(seller.rejectionReason || '');
                                setRejectingSellerModal(seller);
                              }}
                              className="px-3 py-2 rounded-lg text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 disabled:opacity-45 disabled:cursor-not-allowed transition"
                            >
                              <i className="fa-solid fa-circle-xmark mr-1"></i>
                              Reject
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleMarkSellerPayoutPaid(seller, payoutActionAmount)}
                            disabled={!isMasterOwnerSignedIn || payoutActionAmount <= 0}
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

                      {/* Masked/Protected KYC & Payout Details Grid */}
                      {(() => {
                        const isDetailsRevealed = Boolean(
                          isMasterOwnerSignedIn && revealedSellerIds[sellerKey]
                        );
                        return (
                      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 text-xs">
                        <div>
                          <p className="text-[10px] font-bold uppercase text-slate-400">
                            Owner &amp; Contact {isDetailsRevealed ? '' : '· Protected'}
                          </p>
                          <p className="font-bold text-slate-900 mt-0.5">{seller.ownerName}</p>
                          <p className="text-slate-600 truncate">
                            {isDetailsRevealed ? seller.email : maskSellerEmail(seller.email)}
                          </p>
                          {seller.businessEmail &&
                            seller.businessEmail.toLowerCase() !== seller.email.toLowerCase() && (
                              <p className="text-slate-600 truncate">
                                Biz:{' '}
                                {isDetailsRevealed
                                  ? seller.businessEmail
                                  : maskSellerEmail(seller.businessEmail)}
                              </p>
                            )}
                          <p className="text-slate-600 font-mono">
                            {seller.phone
                              ? isDetailsRevealed
                                ? seller.phone
                                : maskSellerPhone(seller.phone)
                              : 'No mobile'}
                          </p>
                          {seller.whatsappNumber && (
                            <p className="text-emerald-700 font-mono text-[11px]">
                              WA:{' '}
                              {isDetailsRevealed
                                ? seller.whatsappNumber
                                : maskSellerPhone(seller.whatsappNumber)}
                            </p>
                          )}
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase text-slate-400">Shop Address &amp; City / PIN</p>
                          <p className="text-slate-700 mt-0.5 leading-snug">
                            {isDetailsRevealed
                              ? seller.pickupAddress || 'Not specified'
                              : seller.pickupAddress
                              ? 'Protected street address (reveal to inspect)'
                              : 'Not specified'}
                          </p>
                          <p className="mt-0.5 font-mono font-bold text-slate-800">
                            {seller.city || 'Delhi'}
                            {seller.pickupPincode ? ` – ${seller.pickupPincode}` : ''}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase text-slate-400">Optional GSTIN &amp; ID Proof</p>
                          <p className="font-mono font-bold text-slate-800 mt-0.5">
                            {seller.gstOrPan
                              ? isDetailsRevealed
                                ? seller.gstOrPan
                                : maskSellerSecret(seller.gstOrPan)
                              : 'GSTIN Not Provided'}
                          </p>
                          {seller.idProofPhoto ? (
                            isDetailsRevealed ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setSellerIdProofPreview({
                                    storeName: seller.storeName,
                                    label: seller.idProofLabel || 'Uploaded ID Proof',
                                    photo: seller.idProofPhoto!,
                                  })
                                }
                                className="mt-1.5 inline-flex items-center gap-2 px-2 py-1 rounded-lg bg-white border border-blue-200 text-[#2874F0] hover:bg-blue-50 text-[11px] font-bold transition"
                              >
                                <img
                                  src={seller.idProofPhoto}
                                  alt="Seller ID proof"
                                  className="w-6 h-6 rounded object-cover border border-slate-200"
                                />
                                <span>View ID Proof</span>
                              </button>
                            ) : (
                              <p className="text-[11px] text-slate-500 mt-1">
                                <i className="fa-solid fa-lock mr-1 text-slate-400"></i>
                                ID Proof uploaded (reveal to view)
                              </p>
                            )
                          ) : (
                            <p className="text-[11px] text-slate-400 mt-0.5">ID Proof: Not uploaded</p>
                          )}
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase text-slate-400">Bank Account / UPI ID</p>
                          <p className="font-mono font-extrabold text-[#2874F0] mt-0.5 break-all">
                            {seller.payoutAccount
                              ? isDetailsRevealed
                                ? seller.payoutAccount
                                : maskSellerSecret(seller.payoutAccount)
                              : 'Not Provided'}
                          </p>
                          {seller.lastPayoutPaidAt && (
                            <p className="text-[10px] text-emerald-700 mt-0.5">
                              Last paid: {new Date(seller.lastPayoutPaidAt).toLocaleDateString('en-IN')}
                            </p>
                          )}
                        </div>
                      </div>
                        );
                      })()}

                      {((Array.isArray(seller.productCategories) && seller.productCategories.length > 0) ||
                        seller.productDescription ||
                        status === 'pending') && (
                        <div className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/70 text-xs space-y-1.5">
                          <p className="text-slate-700">
                            <span className="font-bold text-slate-900">Selected Categories:</span>{' '}
                            {Array.isArray(seller.productCategories) && seller.productCategories.length > 0
                              ? seller.productCategories.join(' · ')
                              : 'Not specified'}
                          </p>
                          <p className="text-slate-600 leading-relaxed">
                            <span className="font-bold text-slate-900">Product Description:</span>{' '}
                            {seller.productDescription || 'No product description provided.'}
                          </p>
                        </div>
                      )}

                      {/* Per-Seller Commission Override & Earnings Strip */}
                      <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-blue-50/50 border border-blue-100 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-700">Commission Rate:</span>
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[11px] font-extrabold ${
                              earnings.hasCustomCommission
                                ? 'bg-[#2874F0] text-white'
                                : 'bg-white border border-slate-200 text-slate-700'
                            }`}
                          >
                            {earnings.commissionPercent}% {earnings.hasCustomCommission ? 'Custom' : 'Global Default'}
                          </span>
                        </div>
                        {isMasterOwnerSignedIn && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              max={50}
                              step={0.5}
                              placeholder={`${globalCommissionPercent}%`}
                              value={sellerCommDraft}
                              onChange={(e) =>
                                setSellerCommissionDraftById((prev) => ({
                                  ...prev,
                                  [sellerKey]: e.target.value,
                                }))
                              }
                              className="h-8 w-20 px-2 rounded-lg bg-white border border-slate-300 text-xs font-mono font-bold text-slate-900 focus:border-[#2874F0] focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={savingSellerCommissionId === sellerKey}
                              onClick={() => {
                                const raw = sellerCommDraft.trim();
                                if (raw === '') {
                                  void handleSaveSellerCommission(seller, null);
                                  return;
                                }
                                const parsed = Number(raw);
                                if (!Number.isFinite(parsed) || parsed < 0 || parsed > 50) {
                                  showModal({
                                    title: 'Invalid Commission %',
                                    message: 'Commission must be between 0% and 50%.',
                                    type: 'error',
                                  });
                                  return;
                                }
                                void handleSaveSellerCommission(seller, Math.round(parsed * 100) / 100);
                              }}
                              className="h-8 px-2.5 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-[11px] font-bold transition"
                            >
                              {savingSellerCommissionId === sellerKey ? 'Saving...' : 'Save %'}
                            </button>
                            {earnings.hasCustomCommission && (
                              <button
                                type="button"
                                disabled={savingSellerCommissionId === sellerKey}
                                onClick={() => void handleSaveSellerCommission(seller, null)}
                                className="h-8 px-2.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-bold transition"
                              >
                                Use Global
                              </button>
                            )}
                          </div>
                        )}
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
                          <p className="text-[10px] font-semibold text-rose-700">
                            Commission ({earnings.commissionPercent}%)
                          </p>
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
                            {hasRequestedPayout ? 'Pending Payout' : 'Available Balance'}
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

                {filteredSellers.length > 8 && (
                  <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600 font-medium tabular-nums">
                      Showing {sellersStartIdx + 1}–{Math.min(sellersStartIdx + sellersPageSize, filteredSellers.length)} of{' '}
                      {filteredSellers.length} sellers
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {sellersStartIdx + sellersPageSize < filteredSellers.length && (
                        <button
                          type="button"
                          onClick={() => setSellersPageSize((s) => s + 8)}
                          className="px-3 py-1.5 rounded-lg bg-blue-50 text-[#2874F0] hover:bg-blue-100 font-bold transition"
                        >
                          Load More (+8)
                        </button>
                      )}
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={safeSellersPage <= 1}
                          onClick={() => setSellersPage((p) => Math.max(1, p - 1))}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold disabled:opacity-45 hover:border-[#2874F0]"
                        >
                          Prev
                        </button>
                        <span className="px-2 font-mono text-[11px] font-bold text-slate-600 tabular-nums">
                          {safeSellersPage} / {sellersTotalPages}
                        </span>
                        <button
                          type="button"
                          disabled={safeSellersPage >= sellersTotalPages}
                          onClick={() => setSellersPage((p) => Math.min(sellersTotalPages, p + 1))}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold disabled:opacity-45 hover:border-[#2874F0]"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Reject Seller Reason Modal */}
            {rejectingSellerModal && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs">
                <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-extrabold text-slate-900">
                        Reject Seller Application
                      </h2>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {rejectingSellerModal.storeName} · {rejectingSellerModal.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRejectingSellerModal(null)}
                      className="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100"
                    >
                      <i className="fa-solid fa-xmark"></i>
                    </button>
                  </div>
                  <div className="p-5 space-y-3">
                    <label className="block text-xs font-semibold text-slate-700">
                      Rejection Note <span className="text-slate-400 font-normal">(Optional — shown to seller so they can fix &amp; re-apply)</span>
                    </label>
                    <textarea
                      rows={3}
                      value={rejectSellerReason}
                      onChange={(e) => setRejectSellerReason(e.target.value)}
                      placeholder="Optional: e.g. Shop address incomplete or product details need verification."
                      className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                    />
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setRejectingSellerModal(null)}
                        className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const target = rejectingSellerModal;
                          const reason = rejectSellerReason.trim();
                          setRejectingSellerModal(null);
                          await handleSellerApprovalToggle(target, 'rejected', {
                            rejectionReason: reason,
                          });
                        }}
                        className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700"
                      >
                        Confirm Rejection
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Seller ID Proof Preview Modal */}
            {sellerIdProofPreview && (
              <div
                onClick={() => setSellerIdProofPreview(null)}
                className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
                >
                  <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-extrabold text-slate-900">
                        {sellerIdProofPreview.storeName} — ID Proof
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        {sellerIdProofPreview.label || 'Uploaded KYC Document'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSellerIdProofPreview(null)}
                      className="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100"
                    >
                      <i className="fa-solid fa-xmark"></i>
                    </button>
                  </div>
                  <div className="p-4 bg-slate-50 flex items-center justify-center">
                    <img
                      src={sellerIdProofPreview.photo}
                      alt="Seller KYC ID proof"
                      className="max-h-[70vh] w-auto rounded-xl border border-slate-200 bg-white object-contain"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
          );
        })()}

        {adminTab === 'users' && (
          <AdminUsersPanel
            users={liveUsers}
            orders={liveOrders}
            onToggleUserBlock={toggleUserBlock}
            onDeleteUser={deleteUser}
            onOpenOrder={(orderId) => {
              setSelectedOrderId(orderId);
              setAdminTab('order_detail');
            }}
          />
        )}

        {adminTab === 'fraud_monitor' && (
          <AdminFraudMonitoringPanel
            orders={liveOrders}
            users={liveUsers}
            sellers={liveSellers}
            paymentLogs={livePaymentLogs}
            promos={livePromos}
            adminEmail={activeAdminEmail || PRIMARY_STORE_OWNER_EMAIL}
            adminUid={firebaseUser?.uid}
            onFlagCustomerAccount={async (user, reason) => {
              await toggleUserBlock(user, reason);
            }}
            onFlagSellerAccount={async (seller, reason) => {
              await handleSellerApprovalToggle(seller, 'suspended', { rejectionReason: reason });
            }}
            onOpenOrder={(orderId) => {
              setSelectedOrderId(orderId);
              setAdminTab('order_detail');
            }}
            onToast={(message, type) =>
              showModal({
                title:
                  type === 'error'
                    ? 'Fraud Monitoring Notice'
                    : type === 'info'
                    ? 'Fraud Monitoring Updated'
                    : 'Fraud Action Saved',
                message,
                type: type || 'success',
              })
            }
          />
        )}

        {adminTab === 'settings' && (
          <div className="space-y-5 max-w-5xl">
            {/* Settings Sub-Tab Navigation: Store & Security vs Banners & Offers vs Audit Logs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-extrabold text-slate-900">
                  {settingsSubTab === 'checkout'
                    ? 'Checkout, Payments & Failed Attempts'
                    : settingsSubTab === 'banners_offers'
                    ? 'Banners & Offers'
                    : settingsSubTab === 'audit_logs'
                    ? 'Admin Activity Audit Logs'
                    : 'Store Settings & Security'}
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  {settingsSubTab === 'checkout'
                    ? 'Configure COD/UPI/Card methods, GST tax rate, order caps, delivery options, and monitor failed checkout logs.'
                    : settingsSubTab === 'banners_offers'
                    ? 'Manage promotional Home Screen banners and push live broadcast notifications to all Smart Basket customers.'
                    : settingsSubTab === 'audit_logs'
                    ? 'Immutable Firestore admin_logs trail capturing seller approvals, payouts, cancellations/refunds, settings & promo codes.'
                    : 'Configure Store Profile, GSTIN, Firebase Admin RBAC, Fraud Protection & Store Backups.'}
                </p>
              </div>
              <div className="inline-flex flex-wrap rounded-xl bg-slate-200/80 p-1 text-xs font-extrabold">
                <button
                  type="button"
                  onClick={() => setSettingsSubTab('store')}
                  className={`px-3 py-2 rounded-lg transition inline-flex items-center gap-1.5 ${
                    settingsSubTab === 'store'
                      ? 'bg-white text-[#2874F0] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <i className="fa-solid fa-gear text-[11px]"></i>
                  <span>Store &amp; Security</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsSubTab('checkout')}
                  className={`px-3 py-2 rounded-lg transition inline-flex items-center gap-1.5 ${
                    settingsSubTab === 'checkout'
                      ? 'bg-white text-[#2874F0] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <i className="fa-solid fa-credit-card text-[11px]"></i>
                  <span>Checkout &amp; Payments</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsSubTab('banners_offers')}
                  className={`px-3 py-2 rounded-lg transition inline-flex items-center gap-1.5 ${
                    settingsSubTab === 'banners_offers'
                      ? 'bg-white text-[#2874F0] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <i className="fa-solid fa-bullhorn text-[11px]"></i>
                  <span>Banners &amp; Offers</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsSubTab('audit_logs')}
                  className={`px-3 py-2 rounded-lg transition inline-flex items-center gap-1.5 ${
                    settingsSubTab === 'audit_logs'
                      ? 'bg-white text-[#2874F0] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <i className="fa-solid fa-clipboard-list text-[11px]"></i>
                  <span>Audit Logs ({liveAdminLogs.length})</span>
                </button>
              </div>
            </div>

            {settingsSubTab === 'checkout' ? (
              <AdminCheckoutPanel
                adminEmail={firebaseUser?.email || adminUsername || PRIMARY_STORE_OWNER_EMAIL}
                adminUid={firebaseUser?.uid}
                onToast={(text, type) =>
                  showModal({
                    title:
                      type === 'error'
                        ? 'Checkout Settings Error'
                        : 'Checkout Configuration Saved',
                    message: text,
                    type: type || 'success',
                  })
                }
              />
            ) : settingsSubTab === 'banners_offers' ? (
              <div className="space-y-6">
                <AdminBannersPanel
                  storeBanner={storeBanner}
                  isMasterAdmin={isMasterOwnerSignedIn}
                  masterAdminEmail={PRIMARY_STORE_OWNER_EMAIL}
                  onBannersSaved={(nextBanner) => setStoreBanner(nextBanner)}
                  onToast={(text, type) =>
                    showModal({
                      title:
                        type === 'error'
                          ? 'Banner Action Blocked'
                          : 'Home Banner Updated',
                      message: text,
                      type: type || 'success',
                    })
                  }
                />
                <AdminBroadcastPanel
                  broadcasts={broadcastNotifications}
                  isMasterAdmin={isMasterOwnerSignedIn}
                  masterAdminEmail={PRIMARY_STORE_OWNER_EMAIL}
                  onToast={(text, type) =>
                    showModal({
                      title: type === 'error' ? 'Broadcast Error' : 'Notification Broadcast',
                      message: text,
                      type: type || 'success',
                    })
                  }
                />
              </div>
            ) : settingsSubTab === 'audit_logs' ? (
              <AdminAuditLogsPanel
                logs={liveAdminLogs}
                masterAdminEmail={PRIMARY_STORE_OWNER_EMAIL}
              />
            ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              {/* Quick shortcut card into Banners & Offers */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                      Homepage Banners &amp; Broadcasts
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Add/toggle multiple promotional Home banners and send in-app customer notifications.
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[11px] font-extrabold text-[#2874F0] shrink-0">
                    {broadcastNotifications.length} Broadcasts
                  </span>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600 space-y-1">
                  <p className="font-bold text-slate-800">
                    <i className="fa-solid fa-images text-[#2874F0] mr-1.5"></i>
                    Active Home Banners:{' '}
                    <span className="font-mono text-[#2E7D32]">
                      {storeBanner?.banners
                        ? storeBanner.banners.filter((b) => b.active).length
                        : storeBanner && (storeBanner.title || storeBanner.imageUrl) && storeBanner.active !== false
                        ? 1
                        : 0}
                    </span>
                  </p>
                  <p>
                    Open the <strong>Banners &amp; Offers</strong> tab to add banners, toggle them live/hidden, or push instant customer broadcasts.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSettingsSubTab('banners_offers')}
                  className="w-full h-11 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] text-white text-sm font-bold transition inline-flex items-center justify-center gap-2"
                >
                  <i className="fa-solid fa-bullhorn"></i>
                  <span>Open Banners &amp; Offers Manager</span>
                </button>
              </div>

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

              {/* Role-Based Admin Access Manager (Super Admin & Scoped Admins) */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Role-Based Admin Access (RBAC)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Supports <span className="font-mono font-bold text-slate-700">super_admin</span> ({PRIMARY_STORE_OWNER_EMAIL}) and scoped <span className="font-mono font-bold text-slate-700">admin</span> roles in Firestore <span className="font-mono">admins</span>. Every role change is permanently logged to <span className="font-mono">admin_logs</span>.
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase tracking-wide ${
                      isSuperAdminActive
                        ? 'bg-blue-50 text-[#2874F0] border border-blue-200'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                  >
                    {isSuperAdminActive ? 'Super Admin Access' : 'Scoped Admin (Read-Only)'}
                  </span>
                </div>

                {isSuperAdminActive ? (
                  <form onSubmit={handleGrantAdminRole} className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="email"
                        value={newAdminEmail}
                        onChange={(e) => setNewAdminEmail(e.target.value)}
                        required
                        placeholder="Staff / Scoped Admin Firebase email"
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
                        <option value="full_admin">Scoped Admin · Full Operations</option>
                        <option value="orders_only">Scoped Admin · Orders, Riders &amp; Support</option>
                        <option value="inventory_only">Scoped Admin · Products, Categories &amp; Coupons</option>
                      </select>
                      <button
                        type="submit"
                        className="h-10 rounded-xl bg-[#2E7D32] text-white text-xs font-bold hover:bg-emerald-800 transition"
                      >
                        <i className="fa-solid fa-user-shield mr-1.5"></i>Grant Scoped Admin Access
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 flex items-center gap-2">
                    <i className="fa-solid fa-lock text-amber-600 shrink-0"></i>
                    <span>
                      Only <strong>Super Admin ({PRIMARY_STORE_OWNER_EMAIL})</strong> can add, edit, or revoke admin roles.
                    </span>
                  </div>
                )}

                <div className="divide-y divide-slate-100">
                  {liveAdmins.length === 0 ? (
                    <p className="text-xs text-slate-400 py-2">
                      Synced with Firestore <span className="font-mono">admins</span> collection.
                    </p>
                  ) : (
                    liveAdmins.map((adm) => {
                      const roleVal: AdminPermissionRole = adm.permissionRole || 'full_admin';
                      const isOwnerRec =
                        adm.email.trim().toLowerCase() === PRIMARY_STORE_OWNER_EMAIL;
                      const isSuperRec = isOwnerRec || adm.role === 'super_admin';
                      return (
                        <div key={adm.docId || adm.uid} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-xs font-bold text-slate-900 truncate">
                                {adm.name || adm.email.split('@')[0]}
                              </p>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide ${
                                  isSuperRec
                                    ? 'bg-blue-50 text-[#2874F0] border border-blue-200'
                                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                                }`}
                              >
                                {isSuperRec ? 'Super Admin' : 'Admin'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 truncate">{adm.email}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {isOwnerRec ? (
                              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-[#2E7D32] border border-emerald-200 text-[11px] font-bold">
                                <i className="fa-solid fa-crown mr-1 text-[10px]"></i>Master Owner
                              </span>
                            ) : isSuperAdminActive ? (
                              <>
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
                                  <option value="full_admin">Full Operations</option>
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
                              </>
                            ) : (
                              <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-bold">
                                {roleVal === 'orders_only'
                                  ? 'Orders Only'
                                  : roleVal === 'inventory_only'
                                  ? 'Inventory Only'
                                  : 'Full Operations'}
                              </span>
                            )}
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
                {/* Master Admin Google Sign-In Lock & Payout Security */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                    Admin Access &amp; Payout Security
                  </p>
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-[11px] text-emerald-900 space-y-1">
                    <p className="font-extrabold flex items-center gap-1.5">
                      <i className="fa-solid fa-shield-check text-[#2E7D32]"></i>
                      <span>Strict Master Admin Lock Active</span>
                    </p>
                    <p className="text-emerald-800 leading-relaxed">
                      Locked exclusively to <span className="font-mono font-bold">{PRIMARY_STORE_OWNER_EMAIL}</span> and active Firestore <span className="font-mono font-bold">admins</span> records via Google Sign-In (no extra 2FA login lockout).
                    </p>
                  </div>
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
                  <button
                    type="button"
                    onClick={() => setSettingsSubTab('audit_logs')}
                    className="w-full py-2 px-3 rounded-lg bg-white border border-slate-200 hover:border-[#2874F0] text-[#2874F0] text-xs font-bold transition flex items-center justify-between"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <i className="fa-solid fa-clipboard-list"></i>
                      <span>Open Admin Activity Audit Logs</span>
                    </span>
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-[10px] font-extrabold tabular-nums">
                      {liveAdminLogs.length}
                    </span>
                  </button>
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
          </div>
        )}

        {adminTab === 'finance' && (
          <AdminFinancePanel
            orders={liveOrders}
            sellers={liveSellers}
            products={products}
            categories={categories}
            deliveryBoys={liveDeliveryBoys}
            payoutRequests={livePayoutRequests}
            paymentLogs={livePaymentLogs}
            adminUsername={activeAdminDisplayName}
            globalCommissionPercent={globalCommissionPercent}
            categoryCommissions={storeSettings.categoryCommissions || {}}
            isMasterAdmin={isMasterOwnerSignedIn}
            onSaveGlobalCommission={handleSaveGlobalCommission}
            onSaveCategoryCommissions={handleSaveCategoryCommissions}
            onSaveSellerCommission={handleSaveSellerCommission}
            onInvestigateDispute={handleInvestigateDispute}
            onMarkPayoutPaid={handleFinanceMarkPayoutPaid}
            onRejectPayout={handleFinanceRejectPayout}
            onSettleRiderCod={handleFinanceSettleRiderCod}
            showModal={showModal}
          />
        )}

        {adminTab === 'returns' && (
          <AdminReturnsPanel
            adminEmail={activeAdminEmail}
            adminDisplayName={activeAdminDisplayName}
            orders={liveOrders}
            products={products}
            categories={categories}
            deliveryBoys={liveDeliveryBoys}
            onRefresh={onRefresh}
            onShowModal={(type, title, message) => showModal({ type, title, message })}
            onBadgeCountChange={setReturnsAttentionCount}
          />
        )}

        {adminTab === 'promos' && (
          <div className="space-y-6">
            <AdminBannersPanel
              storeBanner={storeBanner}
              isMasterAdmin={isMasterOwnerSignedIn}
              masterAdminEmail={PRIMARY_STORE_OWNER_EMAIL}
              onBannersSaved={(nextBanner) => setStoreBanner(nextBanner)}
              onToast={(text, type) =>
                showModal({
                  title: type === 'error' ? 'Banner Action Blocked' : 'Home Banner Updated',
                  message: text,
                  type: type || 'success',
                })
              }
            />
            <AdminBroadcastPanel
              broadcasts={broadcastNotifications}
              isMasterAdmin={isMasterOwnerSignedIn}
              masterAdminEmail={PRIMARY_STORE_OWNER_EMAIL}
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
              categories={categories}
              sellers={liveSellers}
              orders={orders}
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
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 pb-safe">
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
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-extrabold text-slate-900">
                {editingCat ? 'Edit Category / Subcategory' : 'Add Category / Subcategory'}
              </h2>
              <button type="button" onClick={() => setCatModalOpen(false)} className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100">
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <form onSubmit={saveCategory} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Category Name</label>
                <input
                  type="text"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  required
                  placeholder="e.g. Smartphones, Organic Spices"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Parent Category <span className="font-normal text-slate-400">(Optional — for Subcategories)</span>
                </label>
                <select
                  value={catParentId}
                  onChange={(e) => setCatParentId(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                >
                  <option value="">None — Top-Level Category</option>
                  {categories
                    .filter((c) => !c.parentCategoryId && c.id !== editingCat?.id)
                    .map((parent) => (
                      <option key={parent.id} value={String(parent.id)}>
                        {parent.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Category Image URL
                </label>
                <div className="flex items-center gap-3">
                  <img
                    src={catImage}
                    alt={catName || 'Category preview'}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-xl object-cover bg-slate-100 border border-slate-200 shrink-0"
                  />
                  <input
                    type="text"
                    value={catImage}
                    onChange={(e) => setCatImage(e.target.value)}
                    required
                    placeholder="https://... or preset asset"
                    className="flex-1 h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
                <select
                  value={imageChoices.some((ic) => ic.url === catImage) ? catImage : ''}
                  onChange={(e) => {
                    if (e.target.value) setCatImage(e.target.value);
                  }}
                  aria-label="Pick preset category image"
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700"
                >
                  <option value="">Or choose a built-in preset icon...</option>
                  {imageChoices.map((ic) => (
                    <option key={ic.url} value={ic.url}>
                      {ic.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Category-Level Return & Replacement Policy */}
              <div className="p-3 rounded-xl bg-blue-50/40 border border-blue-200/80 space-y-2.5">
                <p className="text-xs font-extrabold text-slate-900">
                  Category Return &amp; Replacement Policy
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Policy Rule
                    </label>
                    <select
                      value={catReturnPolicyType}
                      onChange={(e) => {
                        const val = e.target.value as ReturnPolicyType;
                        setCatReturnPolicyType(val);
                        if (val === 'NON_RETURNABLE') {
                          setCatReturnWindowDays('0');
                        } else if (Number(catReturnWindowDays) <= 0) {
                          setCatReturnWindowDays('7');
                        }
                      }}
                      className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                    >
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
                      disabled={catReturnPolicyType === 'NON_RETURNABLE'}
                      value={catReturnPolicyType === 'NON_RETURNABLE' ? '0' : catReturnWindowDays}
                      onChange={(e) => setCatReturnWindowDays(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-xs font-mono tabular-nums disabled:bg-slate-100"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-slate-500">
                  Applies to all products in this category unless overridden at the product level (e.g. 2 days for groceries, 7 days for electronics, 0 days for non-returnable).
                </p>
              </div>

              <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <div>
                  <p className="text-xs font-bold text-slate-800">Active on Storefront</p>
                  <p className="text-[11px] text-slate-500">
                    Inactive categories are hidden from customer browsing strips
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={catIsActive}
                  onChange={(e) => setCatIsActive(e.target.checked)}
                  className="w-4 h-4 accent-[#2874F0]"
                />
              </label>

              <button type="submit" className="w-full h-11 rounded-xl bg-[#2874F0] text-white text-sm font-bold hover:bg-[#1e60d5] transition">
                Save {catParentId ? 'Subcategory' : 'Category'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Reject Product Modal */}
      {rejectingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-slate-900">Reject Seller Product</h2>
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  {rejectingProduct.name} · {rejectingProduct.sellerName || rejectingProduct.sellerEmail}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRejectingProduct(null)}
                className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center shrink-0"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <form onSubmit={handleConfirmRejectProduct} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Rejection Reason <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  value={productRejectReason}
                  onChange={(e) => setProductRejectReason(e.target.value)}
                  placeholder="Specify why this product was rejected (visible to seller & stored in moderation log)..."
                  className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[
                    'Low-resolution or mismatched product image',
                    'Incomplete product description / specs',
                    'Incorrect category or MRP/pricing mismatch',
                    'Prohibited or unverified item',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setProductRejectReason(preset)}
                      className="px-2 py-1 rounded-md bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-[11px] font-medium text-slate-600 transition text-left"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectingProduct(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold transition"
                >
                  Confirm Rejection
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Moderation Log Modal */}
      {moderationLogProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/80">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-slate-900 truncate">
                  Moderation Log — {moderationLogProduct.name}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  Current Status:{' '}
                  <span className="font-bold uppercase text-slate-800">
                    {getEffectiveProductApprovalStatus(moderationLogProduct)}
                  </span>
                  {moderationLogProduct.sellerName ? ` · Seller: ${moderationLogProduct.sellerName}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModerationLogProduct(null)}
                className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-200/70 flex items-center justify-center shrink-0"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-2.5">
              {!moderationLogProduct.moderationHistory ||
              moderationLogProduct.moderationHistory.length === 0 ? (
                <div className="py-8 text-center space-y-1">
                  <p className="text-sm font-bold text-slate-700">No moderation events recorded yet</p>
                  <p className="text-xs text-slate-500">
                    Legacy catalog item or newly synced product. Actions taken will be logged here with timestamp and actor.
                  </p>
                </div>
              ) : (
                [...moderationLogProduct.moderationHistory].reverse().map((entry, idx) => {
                  const badge =
                    entry.status === 'approved'
                      ? 'bg-emerald-50 text-[#2E7D32] border-emerald-200'
                      : entry.status === 'rejected'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200';
                  return (
                    <div
                      key={`${entry.timestamp}-${idx}`}
                      className="rounded-xl border border-slate-200 p-3 space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-extrabold uppercase ${badge}`}
                        >
                          {entry.status}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                          {new Date(entry.timestamp).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      {entry.reason && (
                        <p className="text-xs text-slate-800 font-medium">{entry.reason}</p>
                      )}
                      <p className="text-[11px] text-slate-500">By {entry.actor}</p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Product Modal */}
      {prodModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">{editingProd ? 'Edit Product' : 'Add Product'}</h2>
                {isMasterOwnerSignedIn && (
                  <p className="text-[11px] font-semibold text-[#2E7D32] mt-0.5">
                    <i className="fa-solid fa-circle-check mr-1"></i>
                    Auto-Approved immediately as Master Admin ({PRIMARY_STORE_OWNER_EMAIL})
                  </p>
                )}
              </div>
              <button type="button" onClick={() => setProdModalOpen(false)} className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100">
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <form onSubmit={saveProduct} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                <select value={prodCatId} onChange={(e) => setProdCatId(Number(e.target.value))} className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm">
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parentCategoryId ? `↳ ${c.name}` : c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Product Name</label>
                <input type="text" value={prodName} onChange={(e) => setProdName(e.target.value)} required className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Brand <span className="font-normal text-slate-400">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    list="admin-managed-brands-datalist"
                    value={prodBrand}
                    onChange={(e) => setProdBrand(e.target.value)}
                    placeholder="Select or type brand name"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                  />
                  <datalist id="admin-managed-brands-datalist">
                    {Array.from(
                      new Set([
                        ...liveBrands.filter((b) => b.active).map((b) => b.name),
                        ...products.map((p) => (p.brand || '').trim()).filter(Boolean),
                      ])
                    )
                      .sort((a, b) => a.localeCompare(b))
                      .map((bName) => (
                        <option key={bName} value={bName} />
                      ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    SKU <span className="font-normal text-slate-400">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={prodSku}
                    onChange={(e) => setProdSku(e.target.value)}
                    placeholder="e.g. SB-ELC-101"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono uppercase"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Warranty Info <span className="font-normal text-slate-400">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={prodWarranty}
                    onChange={(e) => setProdWarranty(e.target.value)}
                    placeholder="e.g. 1 Year Brand Warranty"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Return Policy Note <span className="font-normal text-slate-400">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={prodReturnPolicy}
                    onChange={(e) => setProdReturnPolicy(e.target.value)}
                    placeholder="Optional custom note shown on PDP"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                  />
                </div>
              </div>
              {/* Product-Level Return & Replacement Policy Override */}
              <div className="p-3 rounded-xl bg-blue-50/40 border border-blue-200/80 space-y-2">
                <p className="text-[11px] font-extrabold text-slate-900">
                  Product Return Policy Override{' '}
                  <span className="font-normal text-slate-500">(overrides category default)</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
                      Window Days (0–30)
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
              <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodIsFeatured}
                    onChange={(e) => setProdIsFeatured(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#2874F0]"
                  />
                  <span>Featured Product</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodIsVisible}
                    onChange={(e) => setProdIsVisible(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#2E7D32]"
                  />
                  <span>Visible on Storefront</span>
                </label>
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
                  placeholder="Dispatched from Main Warehouse Hub"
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
                  placeholder="e.g., Bike (Vehicle No.) • Your City & Local Zone"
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
                  placeholder="e.g., Picked up from Main Dispatch Hub"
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

