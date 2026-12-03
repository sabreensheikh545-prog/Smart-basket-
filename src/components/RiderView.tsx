import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Banknote,
  BellRing,
  Bike,
  CalendarDays,
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  FileCheck2,
  History,
  IdCard,
  IndianRupee,
  KeyRound,
  LocateFixed,
  LogOut,
  Mail,
  MapPin,
  Navigation,
  Package,
  Phone,
  Power,
  QrCode,
  RefreshCw,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  Truck,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import { RiderReversePickupsPanel } from './RiderReversePickupsPanel';
import { NotificationBell } from './NotificationBell';
import { signInWithEmailAndPassword, signInWithPopup } from 'firebase/auth';
import { auth, getFirebaseAuthErrorMessage, googleProvider } from '../firebase';
import {
  AppNotification,
  DEFAULT_RIDER_PER_ORDER_PAYOUT,
  DEFAULT_STORE_SETTINGS,
  DeliveryBoy,
  FAILED_DELIVERY_REASONS,
  FailedDeliveryReason,
  Order,
  ReversePickupTask,
  StoreSettings,
  extractPincodeFromAddress,
  formatINR,
  getOrderParcelCode,
  getOrderStatusLabel,
  isOnlinePaidOrder,
} from '../types';
import {
  authenticateDeliveryBoyFirestore,
  authenticateRiderWithFirebaseFirestore,
  logFailedDeliveryAttemptFirestore,
  markOrderOutForDeliveryFirestore,
  sendDeliveryOtpAlertFirestore,
  submitRiderKycApplicationFirestore,
  subscribeDeliveryBoysFirestore,
  subscribeRiderNotificationsFirestore,
  subscribeRiderOrdersFirestore,
  updateOrderRiderLocationFirestore,
  updateRiderDutyStatusFirestore,
  verifyAndDeliverOrderFirestore,
} from '../services/firestoreService';
import { subscribeReversePickups } from '../services/returnRequestService';
import { setStoredCurrentRider } from '../store/localStore';
import {
  EmailVerificationField,
  IndianMobileField,
  IndianPincodeField,
  MobileAvailabilityState,
} from './IndianVerificationFields';
import { ParcelQrScannerModal } from './ParcelQrScannerModal';
import {
  PincodeLookupResult,
  isValidAadhaarVerhoeff,
  isValidIndianMobile,
  isValidIndianVehicleNumber,
} from '../utils/indianKycValidation';

interface RiderViewProps {
  rider: DeliveryBoy | null;
  initialView?: 'login' | 'register';
  storeSettings?: StoreSettings;
  onRiderAuthenticated: (rider: DeliveryBoy) => void;
  onRiderLogout: () => void;
  onExit: () => void;
  showToast: (text: string, type?: 'success' | 'error' | 'info') => void;
}

const VEHICLE_TYPES = ['Bike', 'Scooter', 'Electric Scooter', 'Auto / Tempo', 'Cycle'] as const;

function compressImageFile(file: File, maxDim = 480, quality = 0.62): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function captureCurrentGpsCoords(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
      },
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
    );
  });
}

export const RiderView: React.FC<RiderViewProps> = ({
  rider,
  initialView = 'login',
  storeSettings,
  onRiderAuthenticated,
  onRiderLogout,
  onExit,
  showToast,
}) => {
  // Unauthenticated view switcher ('login' | 'register')
  const [authTab, setAuthTab] = useState<'login' | 'register'>(initialView);
  const [loginMethod, setLoginMethod] = useState<'firebase' | 'pin'>('firebase');

  // Firebase Auth rider login state
  const [fbEmail, setFbEmail] = useState(() => auth.currentUser?.email || '');
  const [fbPassword, setFbPassword] = useState('');
  const [fbSigningIn, setFbSigningIn] = useState(false);

  // PIN / Rider ID login form state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginFeedback, setLoginFeedback] = useState<{ text: string; pendingKyc?: boolean } | null>(null);

  // KYC Self-Registration form state
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regMobileStatus, setRegMobileStatus] = useState<MobileAvailabilityState>({
    validFormat: false,
    checking: false,
    available: false,
  });
  const [regEmail, setRegEmail] = useState('');
  const [regVerifiedEmail, setRegVerifiedEmail] = useState<string | null>(null);
  const [regPincode, setRegPincode] = useState('');
  const [regSelectedPostOffice, setRegSelectedPostOffice] = useState('');
  const [regPincodeResult, setRegPincodeResult] = useState<PincodeLookupResult | null>(null);
  const [regVehicleType, setRegVehicleType] = useState<string>('Bike');
  const [regVehicleNumber, setRegVehicleNumber] = useState('');
  const [regAadhaarNumber, setRegAadhaarNumber] = useState('');
  const [regAadhaarPhoto, setRegAadhaarPhoto] = useState('');
  const [regDlPhoto, setRegDlPhoto] = useState('');
  const [regSelfiePhoto, setRegSelfiePhoto] = useState('');
  const [regPin, setRegPin] = useState('');
  const [submittingKyc, setSubmittingKyc] = useState(false);
  const [submittedApplication, setSubmittedApplication] = useState<DeliveryBoy | null>(null);

  const aadhaarInputRef = useRef<HTMLInputElement | null>(null);
  const dlInputRef = useRef<HTMLInputElement | null>(null);
  const selfieInputRef = useRef<HTMLInputElement | null>(null);

  // Authenticated Rider dashboard state
  const [liveRiderProfile, setLiveRiderProfile] = useState<DeliveryBoy | null>(rider);
  const [orders, setOrders] = useState<Order[]>([]);
  const [reversePickups, setReversePickups] = useState<ReversePickupTask[]>([]);
  const [firestoreNotifications, setFirestoreNotifications] = useState<AppNotification[]>([]);
  const [readNotifIds, setReadNotifIds] = useState<string[]>([]);
  const [highlightedOrderId, setHighlightedOrderId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<'active' | 'pickups' | 'history' | 'earnings'>('active');
  const [openReversePickupsCount, setOpenReversePickupsCount] = useState<number>(0);
  const [togglingDuty, setTogglingDuty] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<number | null>(null);
  const [gpsBusyOrderId, setGpsBusyOrderId] = useState<number | null>(null);
  const seenRiderNotifIdsRef = useRef<Set<string>>(new Set());
  const riderNotifsInitializedRef = useRef<boolean>(false);

  // Stage 1: Hub Pickup QR Scanner target
  const [pickupScanOrder, setPickupScanOrder] = useState<Order | null>(null);

  // Stage 3: Strict 3-Step Doorstep Verification Sheet
  const [otpModalOrder, setOtpModalOrder] = useState<Order | null>(null);
  const [doorstepStep, setDoorstepStep] = useState<1 | 2 | 3>(1);
  const [doorstepScannerOpen, setDoorstepScannerOpen] = useState<boolean>(false);
  const [doorstepScannedAt, setDoorstepScannedAt] = useState<string | null>(null);
  const [codCollectionMode, setCodCollectionMode] = useState<'Cash' | 'UPI'>('Cash');
  const [codCashConfirmed, setCodCashConfirmed] = useState(false);
  const [storeUpiQrUrl, setStoreUpiQrUrl] = useState<string>('');
  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpAttemptsUsed, setOtpAttemptsUsed] = useState<number>(0);
  const [sendingOtpAlert, setSendingOtpAlert] = useState<boolean>(false);
  const [otpAlertSentBanner, setOtpAlertSentBanner] = useState<string>('');
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  // Stage 4: Failed Delivery / RTO Modal
  const [failedAttemptOrder, setFailedAttemptOrder] = useState<Order | null>(null);
  const [failedReason, setFailedReason] = useState<FailedDeliveryReason>('Customer Unavailable');
  const [failedNote, setFailedNote] = useState<string>('');
  const [submittingFailedAttempt, setSubmittingFailedAttempt] = useState<boolean>(false);

  const resolvedStoreSettings = storeSettings || DEFAULT_STORE_SETTINGS;

  // Generate dynamic Store UPI QR whenever rider selects UPI mode for a COD order at Step 2
  useEffect(() => {
    if (!otpModalOrder || isOnlinePaidOrder(otpModalOrder) || codCollectionMode !== 'UPI') {
      setStoreUpiQrUrl('');
      return;
    }
    const amt = Math.max(0, Number(otpModalOrder.total_amount ?? otpModalOrder.total ?? 0));
    const storeName = (resolvedStoreSettings.storeName || 'Smart Basket').trim();
    const cleanPhone = (resolvedStoreSettings.supportPhone || '9876543210').replace(/\D/g, '').slice(-10);
    const vpa = `smartbasket.${cleanPhone || 'bawana'}@upi`;
    const upiUri = `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent(
      storeName
    )}&am=${amt.toFixed(2)}&cu=INR&tn=${encodeURIComponent(getOrderParcelCode(otpModalOrder))}`;

    let cancelled = false;
    QRCode.toDataURL(upiUri, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 220,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setStoreUpiQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setStoreUpiQrUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [otpModalOrder, codCollectionMode, resolvedStoreSettings]);

  useEffect(() => {
    setAuthTab(initialView);
  }, [initialView]);

  useEffect(() => {
    setLiveRiderProfile(rider);
  }, [rider]);

  // Subscribe to rider's live profile (for COD Cash in Hand updates & settlements)
  useEffect(() => {
    if (!rider) return;
    const unsub = subscribeDeliveryBoysFirestore((allRiders) => {
      const matched = allRiders.find(
        (r) =>
          r.id === rider.id ||
          (rider.docId && r.docId === rider.docId) ||
          r.riderId.toLowerCase() === rider.riderId.toLowerCase()
      );
      if (matched) {
        setLiveRiderProfile(matched);
      }
    });
    return () => unsub();
  }, [rider]);

  // Subscribe to orders assigned to this rider
  useEffect(() => {
    if (!rider) {
      setOrders([]);
      return;
    }
    const unsub = subscribeRiderOrdersFirestore(
      rider,
      (list) => setOrders(list),
      () => {}
    );
    return () => unsub();
  }, [rider]);

  const activeDeliveries = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status !== 'Delivered' &&
          o.status !== 'Cancelled' &&
          o.status !== 'Refunded'
      ),
    [orders]
  );

  const completedDeliveries = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === 'Delivered' ||
          o.status === 'Return Requested' ||
          o.status === 'Return Approved' ||
          o.status === 'Refunded'
      ),
    [orders]
  );

  const codPendingToCollect = useMemo(
    () =>
      activeDeliveries
        .filter((o) => !isOnlinePaidOrder(o))
        .reduce((sum, o) => sum + Number(o.total_amount ?? o.total ?? 0), 0),
    [activeDeliveries]
  );

  const effectiveRider = liveRiderProfile || rider;
  const perOrderPayout = effectiveRider?.perOrderPayout || DEFAULT_RIDER_PER_ORDER_PAYOUT;

  const riderReadStorageKey = effectiveRider
    ? `sb_rider_read_notifs_${effectiveRider.docId || effectiveRider.id || effectiveRider.riderId}`
    : '';

  // Load rider-scoped locally read notification IDs
  useEffect(() => {
    if (!riderReadStorageKey) {
      setReadNotifIds([]);
      return;
    }
    try {
      const raw = localStorage.getItem(riderReadStorageKey);
      if (!raw) {
        setReadNotifIds([]);
        return;
      }
      const parsed = JSON.parse(raw);
      setReadNotifIds(
        Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
      );
    } catch {
      setReadNotifIds([]);
    }
  }, [riderReadStorageKey]);

  const persistRiderReadIds = (nextIds: string[]) => {
    const unique = Array.from(new Set(nextIds)).slice(-200);
    setReadNotifIds(unique);
    if (!riderReadStorageKey) return;
    try {
      localStorage.setItem(riderReadStorageKey, JSON.stringify(unique));
    } catch {
      // ignore storage errors
    }
  };

  // Subscribe to Firestore notifications targeted at this Delivery Partner
  useEffect(() => {
    if (!effectiveRider) {
      setFirestoreNotifications([]);
      riderNotifsInitializedRef.current = false;
      seenRiderNotifIdsRef.current.clear();
      return;
    }
    const unsub = subscribeRiderNotificationsFirestore(effectiveRider, (items) => {
      setFirestoreNotifications(items);
    });
    return () => unsub();
  }, [effectiveRider?.id, effectiveRider?.docId, effectiveRider?.uid, effectiveRider?.riderId]);

  // Subscribe to reverse pickup tasks assigned to this Delivery Partner (keeps notifications & badge live)
  useEffect(() => {
    if (!effectiveRider) {
      setReversePickups([]);
      setOpenReversePickupsCount(0);
      return;
    }
    const unsub = subscribeReversePickups(
      {
        role: 'rider',
        riderId: effectiveRider.docId || effectiveRider.id,
        riderEmail: effectiveRider.email,
        riderPhone: effectiveRider.phone,
      },
      (list) => {
        setReversePickups(list);
        const openCount = list.filter(
          (t) => t.status === 'Scheduled' || t.status === 'Picked Up'
        ).length;
        setOpenReversePickupsCount(openCount);
      }
    );
    return () => unsub();
  }, [effectiveRider?.id, effectiveRider?.docId, effectiveRider?.email, effectiveRider?.phone]);

  // Build unified Delivery Partner notifications for:
  // 1. New delivery task assigned
  // 2. Order Ready for Pickup
  // 3. Return pickup assigned or order cancelled
  const riderNotifications = useMemo<AppNotification[]>(() => {
    if (!effectiveRider) return [];
    const riderKey = effectiveRider.uid || effectiveRider.docId || effectiveRider.id;
    const readSet = new Set(readNotifIds);
    const allowedTypes = new Set<AppNotification['type']>([
      'delivery_assigned',
      'ready_for_pickup',
      'return_pickup',
      'order_cancelled',
    ]);

    const fromFirestore = firestoreNotifications
      .filter((n) => allowedTypes.has(n.type))
      .map((n) => ({
        ...n,
        read: n.read || readSet.has(n.id),
      }));

    const hasNotif = (type: AppNotification['type'], orderId?: number, pickupTaskId?: string) =>
      fromFirestore.some(
        (n) =>
          n.type === type &&
          ((pickupTaskId && n.pickupTaskId === pickupTaskId) ||
            (orderId !== undefined && n.orderId === orderId))
      );

    const derived: AppNotification[] = [];

    // 1. New delivery task assigned & 2. Order Ready for Pickup
    activeDeliveries.forEach((ord) => {
      if (!hasNotif('delivery_assigned', ord.id)) {
        const id = `rider_task_assigned_${ord.id}`;
        derived.push({
          id,
          userId: riderKey,
          recipientRole: 'rider',
          type: 'delivery_assigned',
          title: `New Delivery Task Assigned — #${ord.id}`,
          body: `${getOrderParcelCode(ord)} for ${ord.name} (${ord.address}). Tap to open Active Deliveries.`,
          orderId: ord.id,
          urgent: true,
          deepLink: { route: 'rider_active', targetId: ord.id, label: 'Open Active Delivery' },
          read: readSet.has(id),
          created_at: ord.deliveryAssignedAt || ord.created_at,
        });
      }

      if (ord.status === 'Packed' && !hasNotif('ready_for_pickup', ord.id)) {
        const id = `rider_ready_pickup_${ord.id}`;
        derived.push({
          id,
          userId: riderKey,
          recipientRole: 'rider',
          type: 'ready_for_pickup',
          title: `Order Ready for Pickup — #${ord.id}`,
          body: `Order #${ord.id} (${ord.name}) is packed and ready for hub pickup. Tap to open Active Deliveries.`,
          orderId: ord.id,
          urgent: true,
          deepLink: { route: 'rider_active', targetId: ord.id, label: 'Open Active Delivery' },
          read: readSet.has(id),
          created_at: ord.readyForPickupAt || ord.created_at,
        });
      }
    });

    // 3a. Order cancelled
    orders
      .filter((ord) => ord.status === 'Cancelled')
      .forEach((ord) => {
        if (!hasNotif('order_cancelled', ord.id)) {
          const id = `rider_order_cancelled_${ord.id}`;
          derived.push({
            id,
            userId: riderKey,
            recipientRole: 'rider',
            type: 'order_cancelled',
            title: `Order Cancelled — #${ord.id}`,
            body: ord.cancelReason
              ? `Order #${ord.id} (${ord.name}) was cancelled (${ord.cancelReason}). Do not deliver.`
              : `Order #${ord.id} (${ord.name}) has been cancelled. Do not deliver.`,
            orderId: ord.id,
            urgent: true,
            deepLink: { route: 'rider_active', targetId: ord.id, label: 'Open Active Deliveries' },
            read: readSet.has(id),
            created_at: ord.cancelledAt || ord.created_at,
          });
        }
      });

    // 3b. Return pickup assigned
    reversePickups
      .filter((task) => task.status === 'Scheduled' || task.status === 'Picked Up')
      .forEach((task) => {
        if (!hasNotif('return_pickup', task.orderId, task.id)) {
          const id = `rider_return_pickup_${task.id}`;
          derived.push({
            id,
            userId: riderKey,
            recipientRole: 'rider',
            type: 'return_pickup',
            title: `Return Pickup Assigned — Order #${task.orderId}`,
            body: `Reverse pickup #${task.id} from ${task.customerName} (${task.pickupAddress}). Tap to open Active Deliveries.`,
            orderId: task.orderId,
            returnRequestId: task.returnRequestId,
            pickupTaskId: task.id,
            urgent: true,
            deepLink: { route: 'rider_active', targetId: task.orderId, label: 'Open Active Deliveries' },
            read: readSet.has(id),
            created_at: task.updatedAt || task.scheduledAt,
          });
        }
      });

    return [...fromFirestore, ...derived].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [effectiveRider, firestoreNotifications, activeDeliveries, orders, reversePickups, readNotifIds]);

  // Show live in-app alert toast when a brand-new rider notification arrives
  useEffect(() => {
    if (!effectiveRider) return;
    if (!riderNotifsInitializedRef.current) {
      riderNotifications.forEach((n) => seenRiderNotifIdsRef.current.add(n.id));
      riderNotifsInitializedRef.current = true;
      return;
    }
    const freshUnread = riderNotifications.filter(
      (n) => !n.read && !seenRiderNotifIdsRef.current.has(n.id)
    );
    freshUnread.forEach((n) => {
      seenRiderNotifIdsRef.current.add(n.id);
      showToast(n.title, n.type === 'order_cancelled' ? 'error' : 'info');
    });
  }, [effectiveRider, riderNotifications, showToast]);

  const handleMarkRiderNotifRead = (item: AppNotification) => {
    if (!readNotifIds.includes(item.id)) {
      persistRiderReadIds([...readNotifIds, item.id]);
    }
  };

  const handleMarkAllRiderNotifsRead = () => {
    const allIds = riderNotifications.map((n) => n.id);
    if (allIds.length > 0) {
      persistRiderReadIds([...readNotifIds, ...allIds]);
    }
  };

  const handleNotificationClick = (item: AppNotification) => {
    handleMarkRiderNotifRead(item);
    setPickupScanOrder(null);
    setOtpModalOrder(null);
    setFailedAttemptOrder(null);
    setActiveTab('active');
    if (item.orderId && activeDeliveries.some((o) => o.id === item.orderId)) {
      setHighlightedOrderId(item.orderId);
      window.setTimeout(() => {
        const el = document.getElementById(`rider-order-card-${item.orderId}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 80);
      window.setTimeout(() => {
        setHighlightedOrderId((curr) => (curr === item.orderId ? null : curr));
      }, 3500);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const earningsSummary = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    let totalEarnings = 0;
    let todayDeliveries = 0;
    let todayEarnings = 0;
    let totalCodOrdersDelivered = 0;
    let totalPrepaidOrdersDelivered = 0;
    let totalCodValueDelivered = 0;

    completedDeliveries.forEach((ord) => {
      const payout = Number(ord.riderPayoutAmount || perOrderPayout);
      totalEarnings += payout;
      const deliveredDateStr = (ord.deliveredAt || ord.created_at || '').slice(0, 10);
      if (deliveredDateStr === todayKey) {
        todayDeliveries += 1;
        todayEarnings += payout;
      }
      if (isOnlinePaidOrder(ord)) {
        totalPrepaidOrdersDelivered += 1;
      } else {
        totalCodOrdersDelivered += 1;
        totalCodValueDelivered += Math.max(0, Number(ord.total_amount ?? ord.total ?? 0));
      }
    });

    return {
      totalDeliveries: completedDeliveries.length,
      todayDeliveries,
      perOrderPayout,
      netEarnings: Math.round(totalEarnings * 100) / 100,
      todayEarnings: Math.round(todayEarnings * 100) / 100,
      totalCodOrdersDelivered,
      totalPrepaidOrdersDelivered,
      totalCodValueDelivered: Math.round(totalCodValueDelivered * 100) / 100,
      codCashInHand: Math.max(0, Math.round(Number(effectiveRider?.codCashInHand || 0) * 100) / 100),
      totalCodSettled: Math.max(0, Math.round(Number(effectiveRider?.totalCodSettled || 0) * 100) / 100),
    };
  }, [completedDeliveries, perOrderPayout, effectiveRider]);

  const handlePhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: React.Dispatch<React.SetStateAction<string>>,
    label: string
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 480, 0.62);
      setter(compressed);
      showToast(`${label} captured successfully`, 'success');
    } catch {
      showToast(`Could not process ${label}. Please retake using camera.`, 'error');
    }
  };

  const handleRiderLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginFeedback(null);
    setLoggingIn(true);
    const res = await authenticateDeliveryBoyFirestore(identifier, password);
    setLoggingIn(false);
    if (!res.success || !res.rider) {
      setLoginFeedback({ text: res.message, pendingKyc: res.pendingKyc });
      showToast(res.message, res.pendingKyc ? 'info' : 'error');
      return;
    }
    setStoredCurrentRider(res.rider);
    onRiderAuthenticated(res.rider);
    showToast(res.message, 'success');
  };

  const verifyFirebaseRiderSession = async (
    uid: string,
    email: string,
    displayName?: string | null
  ) => {
    const res = await authenticateRiderWithFirebaseFirestore({
      uid,
      email,
      displayName: displayName || undefined,
    });
    if (!res.success || !res.rider) {
      setLoginFeedback({ text: res.message, pendingKyc: res.pendingKyc });
      showToast(res.message, res.pendingKyc ? 'info' : 'error');
      return;
    }
    setStoredCurrentRider(res.rider);
    onRiderAuthenticated(res.rider);
    showToast(res.message, 'success');
  };

  const handleFirebaseEmailRiderLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginFeedback(null);
    const cleanEmail = fbEmail.trim();
    if (!cleanEmail || !fbPassword) {
      setLoginFeedback({ text: 'Enter your Firebase email and password.' });
      return;
    }
    setFbSigningIn(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, fbPassword);
      await verifyFirebaseRiderSession(
        cred.user.uid,
        cred.user.email || cleanEmail,
        cred.user.displayName
      );
    } catch (err) {
      const msg = getFirebaseAuthErrorMessage(err);
      setLoginFeedback({ text: msg });
      showToast(msg, 'error');
    } finally {
      setFbSigningIn(false);
    }
  };

  const handleFirebaseGoogleRiderLogin = async () => {
    setLoginFeedback(null);
    setFbSigningIn(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await verifyFirebaseRiderSession(
        cred.user.uid,
        cred.user.email || '',
        cred.user.displayName
      );
    } catch (err) {
      const msg = getFirebaseAuthErrorMessage(err);
      setLoginFeedback({ text: msg });
      showToast(msg, 'error');
    } finally {
      setFbSigningIn(false);
    }
  };

  const handleContinueCurrentFirebaseUser = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.email) return;
    setLoginFeedback(null);
    setFbSigningIn(true);
    try {
      await verifyFirebaseRiderSession(fbUser.uid, fbUser.email, fbUser.displayName);
    } finally {
      setFbSigningIn(false);
    }
  };

  const handleToggleDutyStatus = async () => {
    if (!effectiveRider || togglingDuty) return;
    const nextOnline = !(effectiveRider.isOnline ?? true);
    setTogglingDuty(true);
    const res = await updateRiderDutyStatusFirestore(effectiveRider, nextOnline);
    setTogglingDuty(false);
    if (res.success && res.rider) {
      setLiveRiderProfile(res.rider);
      onRiderAuthenticated(res.rider);
      showToast(res.message, nextOnline ? 'success' : 'info');
    } else {
      showToast(res.message, 'error');
    }
  };

  const cleanRegPhone = regPhone.replace(/\D/g, '').slice(0, 10);
  const cleanRegEmail = regEmail.trim().toLowerCase();
  const isRegEmailVerified = Boolean(
    regVerifiedEmail &&
      regVerifiedEmail.toLowerCase() === cleanRegEmail &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanRegEmail)
  );
  const isRegMobileAvailable = Boolean(
    isValidIndianMobile(cleanRegPhone) && !regMobileStatus.checking && regMobileStatus.available
  );
  const isRegPincodeVerified = Boolean(regPincodeResult?.valid);
  const isRegVehicleValid = isValidIndianVehicleNumber(regVehicleNumber);
  const isRegAadhaarValid = isValidAadhaarVerhoeff(regAadhaarNumber);
  const hasAllKycPhotos = Boolean(regAadhaarPhoto && regDlPhoto && regSelfiePhoto);
  const isRegPinValid = /^\d{4}$/.test(regPin);
  const canSubmitKyc =
    regName.trim().length >= 2 &&
    isRegEmailVerified &&
    isRegMobileAvailable &&
    isRegPincodeVerified &&
    isRegVehicleValid &&
    isRegAadhaarValid &&
    hasAllKycPhotos &&
    isRegPinValid;

  const handleKycSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (regName.trim().length < 2) {
      showToast('Please enter your Full Name.', 'error');
      return;
    }
    if (!isRegEmailVerified) {
      showToast('Please verify your Email Address via Firebase verification link before submitting.', 'error');
      return;
    }
    if (!isValidIndianMobile(cleanRegPhone)) {
      showToast('Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.', 'error');
      return;
    }
    if (!isRegMobileAvailable) {
      showToast(
        regMobileStatus.error || 'This mobile number is already registered or still being checked.',
        'error'
      );
      return;
    }
    if (!regPincodeResult?.valid) {
      showToast('Please enter a valid 6-digit Indian Pincode verified by India Post.', 'error');
      return;
    }
    if (!isRegVehicleValid) {
      showToast('Enter a valid Indian RTO Vehicle Number (e.g., DL01AB1234).', 'error');
      return;
    }
    if (!isRegAadhaarValid) {
      showToast('Invalid 12-digit Aadhaar Number (failed official Verhoeff checksum).', 'error');
      return;
    }
    if (!regAadhaarPhoto || !regDlPhoto || !regSelfiePhoto) {
      showToast('Please capture live camera photos of Aadhaar, Driving License, and Live Selfie.', 'error');
      return;
    }
    if (!isRegPinValid) {
      showToast('Please create a 4-digit numeric Login PIN.', 'error');
      return;
    }

    const postOfficeName = regSelectedPostOffice || regPincodeResult.postOffice || '';
    const resolvedAreaPincode = `${postOfficeName ? `${postOfficeName}, ` : ''}${
      regPincodeResult.district || ''
    }, ${regPincodeResult.state || ''} - ${regPincodeResult.pincode}`;

    setSubmittingKyc(true);
    const res = await submitRiderKycApplicationFirestore({
      name: regName,
      phone: cleanRegPhone,
      email: cleanRegEmail,
      areaPincode: resolvedAreaPincode,
      vehicleType: regVehicleType,
      vehicleNumber: regVehicleNumber.trim().toUpperCase(),
      aadhaarNumber: regAadhaarNumber,
      aadhaarPhoto: regAadhaarPhoto,
      drivingLicensePhoto: regDlPhoto,
      selfiePhoto: regSelfiePhoto,
      loginPin: regPin,
    });
    setSubmittingKyc(false);
    if (!res.success || !res.rider) {
      showToast(res.message, 'error');
      return;
    }
    setSubmittedApplication(res.rider);
    showToast(res.message, 'success');
  };

  const handleHubPickupVerified = async (order: Order, scannedCode: string) => {
    setPickupScanOrder(null);
    setBusyOrderId(order.id);
    showToast(`Parcel ${scannedCode} verified. Activating Out for Delivery...`, 'info');
    const coords = await captureCurrentGpsCoords();
    const res = await markOrderOutForDeliveryFirestore(order, coords, {
      pickupScannedCode: scannedCode,
    });
    setBusyOrderId(null);
    if (!res.success) {
      showToast(res.message, 'error');
      return;
    }
    showToast(res.message, 'success');
  };

  const handleRefreshLiveGps = async (order: Order) => {
    setGpsBusyOrderId(order.id);
    const coords = await captureCurrentGpsCoords();
    if (!coords) {
      setGpsBusyOrderId(null);
      showToast('Location permission denied or unavailable. Please enable GPS.', 'error');
      return;
    }
    const res = await updateOrderRiderLocationFirestore(order, coords.lat, coords.lng);
    setGpsBusyOrderId(null);
    showToast(res.message, res.success ? 'success' : 'error');
  };

  const openDoorstepVerification = (order: Order) => {
    setOtpModalOrder(order);
    setDoorstepStep(1);
    setDoorstepScannerOpen(false);
    setDoorstepScannedAt(null);
    setCodCollectionMode('Cash');
    setCodCashConfirmed(isOnlinePaidOrder(order));
    setOtpInput('');
    setOtpError('');
    setOtpAttemptsUsed(Math.min(3, Math.max(0, Number(order.failedOtpAttempts || 0))));
    setOtpAlertSentBanner('');
  };

  const handleDoorstepParcelVerified = (scannedCode: string) => {
    const nowIso = new Date().toISOString();
    setDoorstepScannerOpen(false);
    setDoorstepScannedAt(nowIso);
    setDoorstepStep(2);
    showToast(`Doorstep parcel match verified (${scannedCode}).`, 'success');
  };

  const handleTriggerOtpAlert = async () => {
    if (!otpModalOrder) return;
    setSendingOtpAlert(true);
    setOtpAlertSentBanner('');
    const res = await sendDeliveryOtpAlertFirestore(otpModalOrder);
    setSendingOtpAlert(false);
    if (!res.success) {
      showToast(res.message, 'error');
      return;
    }
    if (res.otp && !otpModalOrder.deliveryOtp) {
      setOtpModalOrder({ ...otpModalOrder, deliveryOtp: res.otp });
    }
    setOtpAlertSentBanner(res.message);
    showToast(res.message, 'success');
  };

  const handleVerifyDeliveryOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpModalOrder) return;
    if (!doorstepScannedAt) {
      setDoorstepStep(1);
      setOtpError('Complete Step 1 (Doorstep Parcel QR Scan) first.');
      return;
    }
    const isCodOrder = !isOnlinePaidOrder(otpModalOrder);
    if (isCodOrder && !codCashConfirmed) {
      setDoorstepStep(2);
      setOtpError('Confirm Cash or Store UPI payment collection in Step 2 first.');
      return;
    }
    if (otpAttemptsUsed >= 3) {
      setOtpError('Max 3 OTP attempts reached. Log a failed attempt or contact Dispatch Hub.');
      return;
    }
    setOtpError('');
    setVerifyingOtp(true);
    const res = await verifyAndDeliverOrderFirestore(otpModalOrder, otpInput, effectiveRider, {
      codConfirmed: isCodOrder ? codCashConfirmed : true,
      codCollectionMode: isCodOrder ? codCollectionMode : undefined,
      doorstepScannedAt,
    });
    setVerifyingOtp(false);
    if (!res.success) {
      const nextAttempts = Math.min(3, otpAttemptsUsed + 1);
      setOtpAttemptsUsed(nextAttempts);
      setOtpError(
        nextAttempts >= 3
          ? 'Incorrect OTP (3/3 attempts exhausted). Delivery locked — contact Dispatch Hub or mark attempt failed.'
          : `${res.message} (${3 - nextAttempts} attempt${3 - nextAttempts === 1 ? '' : 's'} remaining)`
      );
      return;
    }
    showToast(res.message, 'success');
    setOtpModalOrder(null);
    setDoorstepStep(1);
    setDoorstepScannedAt(null);
    setOtpInput('');
    setCodCashConfirmed(false);
  };

  const openFailedAttemptModal = (order: Order) => {
    setFailedAttemptOrder(order);
    setFailedReason('Customer Unavailable');
    setFailedNote('');
  };

  const handleSubmitFailedAttempt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!failedAttemptOrder) return;
    setSubmittingFailedAttempt(true);
    const coords = await captureCurrentGpsCoords();
    const res = await logFailedDeliveryAttemptFirestore(failedAttemptOrder, {
      reason: failedReason,
      note: failedNote,
      rider: effectiveRider,
      coords,
      actorRole: 'rider',
      actorName: effectiveRider?.name || 'Delivery Partner',
    });
    setSubmittingFailedAttempt(false);
    if (!res.success) {
      showToast(res.message, 'error');
      return;
    }
    showToast(res.message, 'info');
    setFailedAttemptOrder(null);
    setFailedNote('');
  };

  // ===========================================================================
  // UNAUTHENTICATED SCREEN: RIDER LOGIN + JOIN AS DELIVERY PARTNER (KYC)
  // ===========================================================================
  if (!effectiveRider) {
    return (
      <div className="min-h-screen bg-[#F1F3F6] flex flex-col">
        {/* Top Bar */}
        <header className="bg-[#0F172A] text-white sticky top-0 z-30 shadow-md pt-safe">
          <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between">
            <button
              onClick={onExit}
              className="flex items-center gap-2 text-sm font-semibold text-white/90 hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Smart Basket
            </button>
            <div className="flex items-center gap-2">
              <Bike className="w-5 h-5 text-[#FFE500]" />
              <span className="font-bold text-sm tracking-tight">Delivery Partner Portal</span>
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 pt-6 pb-safe-8 max-w-xl w-full mx-auto">
          {/* Tab Switcher */}
          <div className="bg-white rounded-2xl p-1.5 shadow-sm border border-gray-200 grid grid-cols-2 gap-1.5 mb-5">
            <button
              type="button"
              onClick={() => {
                setAuthTab('login');
                setSubmittedApplication(null);
              }}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition ${
                authTab === 'login'
                  ? 'bg-[#2874F0] text-white shadow-sm'
                  : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              <Bike className="w-4 h-4" />
              Delivery Partner Login
            </button>
            <button
              type="button"
              onClick={() => setAuthTab('register')}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition ${
                authTab === 'register'
                  ? 'bg-[#0F172A] text-white shadow-sm'
                  : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              <UserPlus className="w-4 h-4" />
              Join as Delivery Partner
            </button>
          </div>

          {authTab === 'login' ? (
            <div className="bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden">
              <div className="bg-gradient-to-r from-[#2874F0] to-[#1a5bc9] px-6 py-6 text-white">
                <div className="w-12 h-12 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center mb-3">
                  <Truck className="w-6 h-6 text-[#FFE500]" />
                </div>
                <h1 className="text-xl font-extrabold tracking-tight">Delivery Partner Login</h1>
                <p className="text-xs text-blue-100 mt-1">
                  Sign in with your approved Firebase Delivery account or Phone / Rider ID &amp; 4-digit PIN.
                </p>
              </div>

              <div className="p-6 space-y-4">
                {/* Login Method Toggle */}
                <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('firebase');
                      setLoginFeedback(null);
                    }}
                    className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                      loginMethod === 'firebase'
                        ? 'bg-white text-[#2874F0] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Firebase Account
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('pin');
                      setLoginFeedback(null);
                    }}
                    className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                      loginMethod === 'pin'
                        ? 'bg-white text-[#2874F0] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Rider ID / PIN
                  </button>
                </div>

                {loginFeedback && (
                  <div
                    className={`rounded-xl p-3.5 border flex items-start gap-2.5 text-xs font-semibold ${
                      loginFeedback.pendingKyc
                        ? 'bg-amber-50 border-amber-300 text-amber-900'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    {loginFeedback.pendingKyc ? (
                      <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      {loginFeedback.pendingKyc && (
                        <p className="font-extrabold text-amber-950 mb-0.5">
                          KYC Verification Pending from Admin
                        </p>
                      )}
                      <p>{loginFeedback.text}</p>
                    </div>
                  </div>
                )}

                {loginMethod === 'firebase' ? (
                  <div className="space-y-4">
                    {auth.currentUser?.email && (
                      <div className="rounded-xl bg-blue-50/90 border border-blue-200 p-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold text-blue-700 uppercase tracking-wide">
                            Signed-in Firebase Account
                          </p>
                          <p className="text-xs font-bold text-slate-900 truncate mt-0.5">
                            {auth.currentUser.email}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={fbSigningIn}
                          onClick={handleContinueCurrentFirebaseUser}
                          className="px-3 py-2 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold shrink-0 transition disabled:opacity-60"
                        >
                          {fbSigningIn ? 'Checking...' : 'Continue'}
                        </button>
                      </div>
                    )}

                    <form onSubmit={handleFirebaseEmailRiderLogin} className="space-y-3.5">
                      <div>
                        <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
                          Approved Rider Email
                        </label>
                        <input
                          type="email"
                          required
                          value={fbEmail}
                          onChange={(e) => setFbEmail(e.target.value)}
                          placeholder="rider@example.com"
                          className="w-full px-3.5 py-2.5 rounded-lg border border-gray-300 text-sm focus:ring-2 focus:ring-[#2874F0] focus:border-[#2874F0] outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
                          Firebase Password
                        </label>
                        <input
                          type="password"
                          required
                          value={fbPassword}
                          onChange={(e) => setFbPassword(e.target.value)}
                          placeholder="Enter your account password"
                          className="w-full px-3.5 py-2.5 rounded-lg border border-gray-300 text-sm focus:ring-2 focus:ring-[#2874F0] focus:border-[#2874F0] outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={fbSigningIn}
                        className="w-full py-3 rounded-lg bg-[#FB641B] hover:bg-[#e55a14] text-white font-bold text-sm shadow-sm transition disabled:opacity-60 flex items-center justify-center gap-2"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        {fbSigningIn ? 'Verifying Rider Role...' : 'Sign In as Delivery Partner'}
                      </button>
                    </form>

                    <div className="relative flex items-center justify-center">
                      <div className="border-t border-gray-200 w-full" />
                      <span className="bg-white px-3 text-[11px] font-semibold text-gray-400 uppercase">
                        or
                      </span>
                      <div className="border-t border-gray-200 w-full" />
                    </div>

                    <button
                      type="button"
                      disabled={fbSigningIn}
                      onClick={handleFirebaseGoogleRiderLogin}
                      className="w-full py-2.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 font-bold text-xs sm:text-sm transition flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      <i className="fa-brands fa-google text-[#2874F0]"></i>
                      Continue with Google (Approved Rider)
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleRiderLogin} className="space-y-4">
                    <div>
                      <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
                        Phone Number / Rider ID / Email
                      </label>
                      <input
                        type="text"
                        required
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="e.g., 9876543210 or RDR-1024"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-gray-300 text-sm focus:ring-2 focus:ring-[#2874F0] focus:border-[#2874F0] outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
                        4-Digit Login PIN / Password
                      </label>
                      <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your 4-digit PIN or password"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-gray-300 text-sm focus:ring-2 focus:ring-[#2874F0] focus:border-[#2874F0] outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loggingIn}
                      className="w-full py-3 rounded-lg bg-[#FB641B] hover:bg-[#e55a14] text-white font-bold text-sm shadow-sm transition disabled:opacity-60 flex items-center justify-center gap-2"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      {loggingIn ? 'Verifying Rider Account...' : 'Sign In to Rider Dashboard'}
                    </button>
                  </form>
                )}

                <div className="pt-3 border-t border-gray-100 text-center">
                  <p className="text-xs text-gray-500 mb-2">New to Smart Basket Fleet?</p>
                  <button
                    type="button"
                    onClick={() => setAuthTab('register')}
                    className="text-xs font-bold text-[#2874F0] hover:underline inline-flex items-center gap-1"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Register &amp; Upload KYC Documents Now
                  </button>
                </div>
              </div>
            </div>
          ) : submittedApplication ? (
            <div className="bg-white rounded-2xl shadow-lg border border-emerald-200 p-6 text-center">
              <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto mb-4">
                <Clock className="w-8 h-8" />
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-extrabold uppercase tracking-wide">
                Status: Pending KYC
              </span>
              <h2 className="text-xl font-extrabold text-gray-900 mt-3">
                Application Submitted Successfully!
              </h2>
              <p className="text-sm text-gray-600 mt-2">
                Thank you, <span className="font-bold text-gray-900">{submittedApplication.name}</span>. Your
                Aadhaar, Driving License, and Selfie have been sent to Smart Basket Admin for KYC verification.
              </p>

              <div className="mt-5 bg-gray-50 border border-gray-200 rounded-xl p-4 text-left space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-gray-500">Your Rider ID</span>
                  <span className="font-mono font-extrabold text-[#2874F0]">{submittedApplication.riderId}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Registered Phone</span>
                  <span className="font-bold text-gray-900">{submittedApplication.phone}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Area & Vehicle</span>
                  <span className="font-semibold text-gray-800">{submittedApplication.vehicleArea}</span>
                </div>
              </div>

              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3 mt-4">
                Once Admin approves your KYC, sign in using your Phone Number ({submittedApplication.phone}) or Rider ID ({submittedApplication.riderId}) and your 4-digit PIN.
              </p>

              <button
                type="button"
                onClick={() => {
                  setIdentifier(submittedApplication.phone);
                  setSubmittedApplication(null);
                  setAuthTab('login');
                }}
                className="mt-5 w-full py-3 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white font-bold text-sm transition"
              >
                Go to Delivery Partner Login
              </button>
            </div>
          ) : (
            <div className="bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden">
              <div className="bg-gradient-to-r from-[#0F172A] to-[#1E293B] px-6 py-5 text-white">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-[#FFE500]/15 border border-[#FFE500]/30 flex items-center justify-center">
                    <UserPlus className="w-5 h-5 text-[#FFE500]" />
                  </div>
                  <div>
                    <h1 className="text-lg font-extrabold tracking-tight">Join as Delivery Partner</h1>
                    <p className="text-xs text-slate-300">
                      Complete KYC registration to start delivering orders in your area
                    </p>
                  </div>
                </div>
              </div>

              <form onSubmit={handleKycSubmit} className="p-5 sm:p-6 space-y-4">
                {/* Full Name */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Full Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="e.g., Rahul Sharma"
                    className="w-full h-11 px-3 rounded-lg border border-gray-300 text-sm focus:ring-2 focus:ring-[#2874F0] outline-none"
                  />
                </div>

                {/* Mandatory Firebase Email Verification (APK-Compatible, Zero reCAPTCHA) */}
                <EmailVerificationField
                  label="Email Address"
                  email={regEmail}
                  onEmailChange={setRegEmail}
                  verifiedEmail={regVerifiedEmail}
                  onVerifiedChange={setRegVerifiedEmail}
                  onToast={showToast}
                />

                {/* Strict Indian Mobile Format + Live Firestore Duplicate Check */}
                <IndianMobileField
                  label="10-Digit Indian Mobile Number"
                  phone={regPhone}
                  onPhoneChange={setRegPhone}
                  onAvailabilityChange={setRegMobileStatus}
                />

                {/* Strict India Post 6-Digit Pincode Lookup */}
                <IndianPincodeField
                  label="Delivery Area 6-Digit Pincode"
                  pincode={regPincode}
                  onPincodeChange={setRegPincode}
                  selectedPostOffice={regSelectedPostOffice}
                  onSelectedPostOfficeChange={setRegSelectedPostOffice}
                  onLookupResult={setRegPincodeResult}
                />

                {/* Vehicle Details with Strict Indian RTO Format Validation */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Vehicle Type <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={regVehicleType}
                      onChange={(e) => setRegVehicleType(e.target.value)}
                      className="w-full h-11 px-3 rounded-lg border border-gray-300 text-sm bg-white focus:ring-2 focus:ring-[#2874F0] outline-none"
                    >
                      {VEHICLE_TYPES.map((vt) => (
                        <option key={vt} value={vt}>
                          {vt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-gray-700">
                        Vehicle Number (RTO) <span className="text-rose-500">*</span>
                      </label>
                      {regVehicleNumber.trim().length > 0 && isRegVehicleValid && (
                        <span className="text-[10px] font-extrabold text-emerald-700">
                          Valid RTO ✓
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      required
                      maxLength={15}
                      value={regVehicleNumber}
                      onChange={(e) =>
                        setRegVehicleNumber(e.target.value.toUpperCase().replace(/[^A-Z0-9 -]/g, ''))
                      }
                      placeholder="e.g., DL01AB1234"
                      className={`w-full h-11 px-3 rounded-lg border text-sm font-mono uppercase focus:outline-none transition ${
                        regVehicleNumber.trim().length === 0
                          ? 'border-gray-300 focus:ring-2 focus:ring-[#2874F0]'
                          : isRegVehicleValid
                          ? 'border-emerald-400 bg-emerald-50/40 text-emerald-950'
                          : 'border-rose-400 bg-rose-50/40 text-rose-900'
                      }`}
                    />
                    {regVehicleNumber.trim().length > 0 && !isRegVehicleValid && (
                      <p className="mt-1 text-[11px] font-semibold text-rose-600 flex items-start gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>Use official Indian RTO format (e.g., DL01AB1234 or MH 12 DE 1433).</span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Aadhaar Number (Verhoeff Checksum) & 4-Digit Login PIN */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-gray-700">
                        12-Digit Aadhaar Number <span className="text-rose-500">*</span>
                      </label>
                      {isRegAadhaarValid && (
                        <span className="text-[10px] font-extrabold text-emerald-700">
                          Verhoeff Valid ✓
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      maxLength={12}
                      value={regAadhaarNumber}
                      onChange={(e) => setRegAadhaarNumber(e.target.value.replace(/\D/g, '').slice(0, 12))}
                      placeholder="12-digit UIDAI Aadhaar"
                      className={`w-full h-11 px-3 rounded-lg border text-sm font-mono tracking-wider focus:outline-none transition ${
                        regAadhaarNumber.length === 0
                          ? 'border-gray-300 focus:ring-2 focus:ring-[#2874F0]'
                          : isRegAadhaarValid
                          ? 'border-emerald-400 bg-emerald-50/40 text-emerald-950'
                          : regAadhaarNumber.length === 12 || /^[01]/.test(regAadhaarNumber)
                          ? 'border-rose-400 bg-rose-50/40 text-rose-900'
                          : 'border-gray-300 focus:ring-2 focus:ring-[#2874F0]'
                      }`}
                    />
                    {regAadhaarNumber.length > 0 && /^[01]/.test(regAadhaarNumber) && (
                      <p className="mt-1 text-[11px] font-semibold text-rose-600 flex items-start gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>Aadhaar numbers cannot start with 0 or 1.</span>
                      </p>
                    )}
                    {regAadhaarNumber.length === 12 &&
                      !/^[01]/.test(regAadhaarNumber) &&
                      !isRegAadhaarValid && (
                        <p className="mt-1 text-[11px] font-semibold text-rose-600 flex items-start gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>Invalid Aadhaar number — failed official Verhoeff checksum.</span>
                        </p>
                      )}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Create 4-Digit Login PIN <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      required
                      maxLength={4}
                      value={regPin}
                      onChange={(e) => setRegPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="w-full h-11 px-3 rounded-lg border border-gray-300 text-sm font-mono tracking-[0.35em] focus:ring-2 focus:ring-[#2874F0] outline-none"
                    />
                  </div>
                </div>

                {/* Mandatory Live Camera KYC Capture */}
                <div className="pt-2 border-t border-gray-100">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2">
                      <Camera className="w-4 h-4 text-[#2874F0]" />
                      <h3 className="text-xs font-extrabold uppercase tracking-wide text-gray-800">
                        Live Camera KYC Capture (Required)
                      </h3>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-[#2874F0]">
                      Camera Only
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 mb-3">
                    Capture real-time photos using your device camera — rear camera for Aadhaar &amp; Driving License, front camera for Live Selfie.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* Aadhaar Card Live Rear Camera Photo */}
                    <div className="border-2 border-dashed border-gray-200 rounded-xl p-3 text-center bg-gray-50/70">
                      <input
                        ref={aadhaarInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={(e) => handlePhotoUpload(e, setRegAadhaarPhoto, 'Aadhaar Card Photo')}
                      />
                      {regAadhaarPhoto ? (
                        <div className="relative">
                          <img
                            src={regAadhaarPhoto}
                            alt="Aadhaar live capture preview"
                            className="w-full h-24 object-cover rounded-lg border border-emerald-300"
                          />
                          <button
                            type="button"
                            onClick={() => aadhaarInputRef.current?.click()}
                            className="mt-2 w-full py-1 rounded bg-white border border-gray-200 text-[11px] font-bold text-[#2874F0]"
                          >
                            Retake Aadhaar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => aadhaarInputRef.current?.click()}
                          className="w-full py-4 flex flex-col items-center justify-center gap-1.5 text-gray-600 hover:text-[#2874F0]"
                        >
                          <IdCard className="w-6 h-6 text-[#2874F0]" />
                          <span className="text-xs font-bold">Aadhaar Card</span>
                          <span className="text-[10px] text-gray-500 flex items-center gap-1 font-semibold">
                            <Camera className="w-3 h-3" /> Take Live Photo
                          </span>
                        </button>
                      )}
                    </div>

                    {/* Driving License Live Rear Camera Photo */}
                    <div className="border-2 border-dashed border-gray-200 rounded-xl p-3 text-center bg-gray-50/70">
                      <input
                        ref={dlInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={(e) => handlePhotoUpload(e, setRegDlPhoto, 'Driving License Photo')}
                      />
                      {regDlPhoto ? (
                        <div className="relative">
                          <img
                            src={regDlPhoto}
                            alt="Driving License live capture preview"
                            className="w-full h-24 object-cover rounded-lg border border-emerald-300"
                          />
                          <button
                            type="button"
                            onClick={() => dlInputRef.current?.click()}
                            className="mt-2 w-full py-1 rounded bg-white border border-gray-200 text-[11px] font-bold text-[#2874F0]"
                          >
                            Retake License
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => dlInputRef.current?.click()}
                          className="w-full py-4 flex flex-col items-center justify-center gap-1.5 text-gray-600 hover:text-[#2874F0]"
                        >
                          <FileCheck2 className="w-6 h-6 text-emerald-600" />
                          <span className="text-xs font-bold">Driving License</span>
                          <span className="text-[10px] text-gray-500 flex items-center gap-1 font-semibold">
                            <Camera className="w-3 h-3" /> Take Live Photo
                          </span>
                        </button>
                      )}
                    </div>

                    {/* Live Front Camera Selfie */}
                    <div className="border-2 border-dashed border-gray-200 rounded-xl p-3 text-center bg-gray-50/70">
                      <input
                        ref={selfieInputRef}
                        type="file"
                        accept="image/*"
                        capture="user"
                        className="hidden"
                        onChange={(e) => handlePhotoUpload(e, setRegSelfiePhoto, 'Live Selfie')}
                      />
                      {regSelfiePhoto ? (
                        <div className="relative">
                          <img
                            src={regSelfiePhoto}
                            alt="Live Selfie preview"
                            className="w-full h-24 object-cover rounded-lg border border-emerald-300"
                          />
                          <button
                            type="button"
                            onClick={() => selfieInputRef.current?.click()}
                            className="mt-2 w-full py-1 rounded bg-white border border-gray-200 text-[11px] font-bold text-[#2874F0]"
                          >
                            Retake Selfie
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => selfieInputRef.current?.click()}
                          className="w-full py-4 flex flex-col items-center justify-center gap-1.5 text-gray-600 hover:text-[#2874F0]"
                        >
                          <Camera className="w-6 h-6 text-[#FB641B]" />
                          <span className="text-xs font-bold">Live Selfie</span>
                          <span className="text-[10px] text-gray-500 flex items-center gap-1 font-semibold">
                            <Camera className="w-3 h-3" /> Capture Live Selfie
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Live KYC Verification Checklist */}
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
                    Mandatory Verification Checklist
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] font-semibold">
                    {[
                      { label: 'Email Verified via Firebase', ok: isRegEmailVerified },
                      { label: 'Mobile Format & Uniqueness Valid', ok: isRegMobileAvailable },
                      { label: 'India Post Pincode Verified', ok: isRegPincodeVerified },
                      { label: 'Valid Indian RTO Vehicle No.', ok: isRegVehicleValid },
                      { label: 'Aadhaar Verhoeff Checksum Valid', ok: isRegAadhaarValid },
                      { label: 'All 3 Live Camera KYC Photos', ok: hasAllKycPhotos },
                      { label: '4-Digit Login PIN Created', ok: isRegPinValid },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className={`flex items-center gap-1.5 ${
                          item.ok ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        <CheckCircle2
                          className={`w-3.5 h-3.5 shrink-0 ${
                            item.ok ? 'text-emerald-600' : 'text-slate-300'
                          }`}
                        />
                        <span>{item.label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submittingKyc || !canSubmitKyc}
                  className="w-full py-3.5 rounded-xl bg-[#FB641B] hover:bg-[#e55a14] text-white font-extrabold text-sm shadow-md transition disabled:bg-slate-300 disabled:text-slate-500 disabled:shadow-none disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {submittingKyc ? 'Submitting KYC Application...' : 'Submit Verified KYC & Join Fleet'}
                </button>
              </form>
            </div>
          )}
        </main>
      </div>
    );
  }

  // ===========================================================================
  // AUTHENTICATED RIDER DASHBOARD
  // ===========================================================================
  const isOnline = effectiveRider.isOnline ?? true;
  const visibleOrders = activeTab === 'active' ? activeDeliveries : completedDeliveries;
  const isOtpModalCod = otpModalOrder ? !isOnlinePaidOrder(otpModalOrder) : false;
  const otpModalTotal = otpModalOrder
    ? Number(otpModalOrder.total_amount ?? otpModalOrder.total ?? 0)
    : 0;

  return (
    <div className="min-h-screen bg-[#F1F3F6] pb-[calc(3rem+var(--sb-safe-bottom))]">
      {/* Rider Sticky Header with Online / Offline Duty Toggle */}
      <header className="bg-[#0F172A] text-white sticky top-0 z-30 shadow-md pt-safe">
        <div className="max-w-4xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#2874F0] flex items-center justify-center shrink-0 overflow-hidden relative">
              {effectiveRider.selfiePhoto ? (
                <img
                  src={effectiveRider.selfiePhoto}
                  alt={effectiveRider.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Bike className="w-5 h-5 text-[#FFE500]" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-sm sm:text-base truncate">{effectiveRider.name}</h1>
                <span className="px-2 py-0.5 rounded bg-white/10 text-[#FFE500] text-[10px] font-bold uppercase shrink-0 font-mono">
                  {effectiveRider.riderId}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 truncate">
                {effectiveRider.vehicleArea}
                {effectiveRider.phone ? ` • ${effectiveRider.phone}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Delivery Partner Notifications */}
            <NotificationBell
              notifications={riderNotifications}
              activePromos={[]}
              lang="en"
              isSignedIn={true}
              onNotificationClick={handleNotificationClick}
              onMarkRead={handleMarkRiderNotifRead}
              onMarkAllRead={handleMarkAllRiderNotifsRead}
              onNotify={showToast}
            />

            {/* Live Online / Offline Duty Toggle */}
            <button
              type="button"
              disabled={togglingDuty}
              onClick={handleToggleDutyStatus}
              aria-pressed={isOnline}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1.5 border transition disabled:opacity-60 whitespace-nowrap ${
                isOnline
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/30'
                  : 'bg-slate-700/80 border-slate-500/60 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isOnline ? 'bg-emerald-400' : 'bg-slate-400'
                }`}
              />
              <Power className="w-3.5 h-3.5" />
              <span>{togglingDuty ? 'Updating...' : isOnline ? 'Online' : 'Offline'}</span>
            </button>

            <button
              type="button"
              onClick={onExit}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition"
            >
              Store
            </button>
            <button
              type="button"
              onClick={() => {
                setStoredCurrentRider(null);
                onRiderLogout();
              }}
              className="px-2.5 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-xs font-semibold text-red-200 flex items-center gap-1 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pt-4 space-y-4">
        {/* Duty Status Notice when Offline */}
        {!isOnline && (
          <div className="rounded-xl bg-slate-800 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 shadow-sm">
            <div className="flex items-center gap-2.5 text-xs">
              <Power className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                You are currently <strong>Offline (Off Duty)</strong>. Go Online to receive new delivery assignments.
              </span>
            </div>
            <button
              type="button"
              disabled={togglingDuty}
              onClick={handleToggleDutyStatus}
              className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold transition"
            >
              Go Online Now
            </button>
          </div>
        )}

        {/* Shift Summary Metrics (Tabular Numerals) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="bg-white rounded-xl p-3.5 border border-gray-200/80 shadow-xs">
            <p className="text-[11px] font-semibold text-gray-500 uppercase">Assigned Active</p>
            <p className="text-xl sm:text-2xl font-extrabold text-[#2874F0] mt-0.5 tabular-nums">
              {activeDeliveries.length}
            </p>
            <p className="text-[10px] text-gray-500 mt-0.5 tabular-nums">
              COD due: {formatINR(codPendingToCollect)}
            </p>
          </div>
          <div className="bg-white rounded-xl p-3.5 border border-gray-200/80 shadow-xs">
            <p className="text-[11px] font-semibold text-gray-500 uppercase">Completed</p>
            <p className="text-xl sm:text-2xl font-extrabold text-emerald-600 mt-0.5 tabular-nums">
              {earningsSummary.totalDeliveries}
            </p>
            <p className="text-[10px] text-gray-500 mt-0.5 tabular-nums">
              Today: {earningsSummary.todayDeliveries}
            </p>
          </div>
          <div className="bg-white rounded-xl p-3.5 border border-blue-200/80 shadow-xs">
            <p className="text-[11px] font-semibold text-[#2874F0] uppercase">Net Earnings</p>
            <p className="text-lg sm:text-xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
              {formatINR(earningsSummary.netEarnings)}
            </p>
            <p className="text-[10px] text-gray-500 mt-0.5 tabular-nums">
              {formatINR(perOrderPayout)} / delivery
            </p>
          </div>
          <div className="bg-gradient-to-br from-emerald-600 to-emerald-700 rounded-xl p-3.5 text-white shadow-xs">
            <p className="text-[10px] font-bold text-emerald-100 uppercase flex items-center gap-1">
              <Wallet className="w-3 h-3" /> COD Cash in Hand
            </p>
            <p className="text-lg sm:text-xl font-extrabold mt-0.5 tabular-nums">
              {formatINR(earningsSummary.codCashInHand)}
            </p>
            <p className="text-[10px] text-emerald-100 mt-0.5">To deposit with Admin</p>
          </div>
        </div>

        {/* 4-Tab Navigation: Active Deliveries | Reverse Pickups | Delivery History | Earnings Dashboard */}
        <div className="bg-white rounded-xl p-1.5 border border-gray-200/80 shadow-xs grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('active')}
            className={`py-2.5 px-2 rounded-lg text-[11px] sm:text-sm font-bold transition flex items-center justify-center gap-1.5 whitespace-nowrap ${
              activeTab === 'active'
                ? 'bg-[#2874F0] text-white shadow-xs'
                : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            <Truck className="w-4 h-4 shrink-0" />
            <span>Active ({activeDeliveries.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pickups')}
            className={`py-2.5 px-2 rounded-lg text-[11px] sm:text-sm font-bold transition flex items-center justify-center gap-1.5 whitespace-nowrap ${
              activeTab === 'pickups'
                ? 'bg-[#FFE500] text-slate-950 shadow-xs'
                : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>Pickups ({openReversePickupsCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`py-2.5 px-2 rounded-lg text-[11px] sm:text-sm font-bold transition flex items-center justify-center gap-1.5 whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            <History className="w-4 h-4 shrink-0" />
            <span>History ({completedDeliveries.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('earnings')}
            className={`py-2.5 px-2 rounded-lg text-[11px] sm:text-sm font-bold transition flex items-center justify-center gap-1.5 whitespace-nowrap ${
              activeTab === 'earnings'
                ? 'bg-[#0F172A] text-white shadow-xs'
                : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            <TrendingUp className="w-4 h-4 shrink-0" />
            <span>Earnings</span>
          </button>
        </div>

        {/* REVERSE PICKUPS TAB */}
        {activeTab === 'pickups' ? (
          <RiderReversePickupsPanel
            riderProfile={{
              id: liveRiderProfile?.id || rider?.id || '',
              name: liveRiderProfile?.name || rider?.name || 'Delivery Partner',
              phone: liveRiderProfile?.phone || rider?.phone,
              email: liveRiderProfile?.email || rider?.email,
            }}
            onShowModal={(type, title, message) =>
              showToast?.(`${title}: ${message}`, type === 'error' ? 'error' : type === 'success' ? 'success' : 'info')
            }
            onOpenCountChange={setOpenReversePickupsCount}
          />
        ) : activeTab === 'earnings' ? (
          <div className="space-y-4">
            {/* Earnings Hero Breakdown */}
            <div className="bg-white rounded-2xl border border-gray-200/90 shadow-xs overflow-hidden">
              <div className="bg-[#0F172A] px-5 py-4 text-white flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                    Rider Earnings &amp; COD Settlement Ledger
                  </p>
                  <h2 className="text-2xl font-extrabold mt-0.5 tabular-nums text-[#FFE500]">
                    {formatINR(earningsSummary.netEarnings)}
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Net Delivery Earnings ({earningsSummary.totalDeliveries} deliveries ×{' '}
                    {formatINR(earningsSummary.perOrderPayout)}/order)
                  </p>
                </div>
                <div className="text-left sm:text-right bg-white/10 rounded-xl px-4 py-2.5">
                  <p className="text-[10px] font-bold uppercase text-slate-300">Today&apos;s Payout</p>
                  <p className="text-lg font-extrabold text-emerald-300 tabular-nums">
                    {formatINR(earningsSummary.todayEarnings)}
                  </p>
                  <p className="text-[10px] text-slate-300 tabular-nums">
                    {earningsSummary.todayDeliveries} delivered today
                  </p>
                </div>
              </div>

              <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                    <span>Per-Order Payout</span>
                    <IndianRupee className="w-4 h-4 text-[#2874F0]" />
                  </div>
                  <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
                    {formatINR(earningsSummary.perOrderPayout)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {earningsSummary.totalPrepaidOrdersDelivered} Prepaid ·{' '}
                    {earningsSummary.totalCodOrdersDelivered} COD orders
                  </p>
                </div>

                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5">
                  <div className="flex items-center justify-between text-xs text-amber-800 font-semibold">
                    <span>COD Cash in Hand</span>
                    <Banknote className="w-4 h-4 text-amber-700" />
                  </div>
                  <p className="text-xl font-extrabold text-amber-900 mt-1 tabular-nums">
                    {formatINR(earningsSummary.codCashInHand)}
                  </p>
                  <p className="text-[11px] text-amber-700 mt-0.5">
                    Pending cash to deposit with Admin
                  </p>
                </div>

                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5">
                  <div className="flex items-center justify-between text-xs text-emerald-800 font-semibold">
                    <span>Total COD Settled</span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  </div>
                  <p className="text-xl font-extrabold text-emerald-900 mt-1 tabular-nums">
                    {formatINR(earningsSummary.totalCodSettled)}
                  </p>
                  <p className="text-[11px] text-emerald-700 mt-0.5">
                    {effectiveRider.lastCashSettledAt
                      ? `Last settled ${new Date(effectiveRider.lastCashSettledAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                        })}`
                      : 'No Admin deposits recorded yet'}
                  </p>
                </div>
              </div>
            </div>

            {/* Per-Delivery Payout Ledger */}
            <div className="bg-white rounded-2xl border border-gray-200/90 shadow-xs overflow-hidden">
              <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
                <h3 className="font-bold text-sm text-gray-900 flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-[#2874F0]" />
                  Per-Delivery Payout Ledger
                </h3>
                <span className="text-xs font-semibold text-gray-500 tabular-nums">
                  {completedDeliveries.length} Completed
                </span>
              </div>
              {completedDeliveries.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500">
                  Complete OTP-verified deliveries to see your per-order payout breakdown here.
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {completedDeliveries.map((ord) => {
                    const onlinePaid = isOnlinePaidOrder(ord);
                    const totalAmt = Number(ord.total_amount ?? ord.total ?? 0);
                    const payout = Number(ord.riderPayoutAmount || perOrderPayout);
                    return (
                      <div
                        key={`earn_${ord.docId || ord.id}`}
                        className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-gray-900">Order #{ord.id}</span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                onlinePaid
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {onlinePaid ? 'PAID' : `COD ${formatINR(totalAmt)}`}
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-500 truncate mt-0.5">
                            {ord.name} •{' '}
                            {new Date(ord.deliveredAt || ord.created_at).toLocaleString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                        </div>
                        <span className="font-extrabold text-emerald-600 text-sm tabular-nums shrink-0">
                          +{formatINR(payout)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* COD Settlement History with Admin */}
            <div className="bg-white rounded-2xl border border-gray-200/90 shadow-xs overflow-hidden">
              <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
                <h3 className="font-bold text-sm text-gray-900 flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-600" />
                  COD Cash Deposit History (with Admin)
                </h3>
                <span className="text-xs font-semibold text-gray-500 tabular-nums">
                  {(effectiveRider.cashSettlementHistory || []).length} Deposits
                </span>
              </div>
              {!effectiveRider.cashSettlementHistory ||
              effectiveRider.cashSettlementHistory.length === 0 ? (
                <div className="p-6 text-center text-xs text-gray-500">
                  No COD cash settlements recorded with Admin yet.
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {effectiveRider.cashSettlementHistory.map((item) => (
                    <div
                      key={item.id}
                      className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-gray-900">
                          {item.note || 'COD Cash Deposited with Admin'}
                        </p>
                        <p className="text-[11px] text-gray-500">
                          {new Date(item.settledAt).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                      <span className="font-extrabold text-emerald-700 tabular-nums">
                        {formatINR(item.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : visibleOrders.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200/80 p-10 text-center">
            <Package className="w-12 h-12 text-gray-300 mx-auto mb-3" />
            <h3 className="font-bold text-gray-800 text-base">
              {activeTab === 'active'
                ? 'No Active Deliveries Assigned'
                : 'No Completed Deliveries Yet'}
            </h3>
            <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
              {activeTab === 'active'
                ? 'When Smart Basket Admin assigns an order to you, it will appear here in real time.'
                : 'Your OTP-verified delivered orders will be listed in your Delivery History.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {visibleOrders.map((order) => {
              const onlinePaid = isOnlinePaidOrder(order);
              const totalAmt = Number(order.total_amount ?? order.total ?? 0);
              const parcelCode = getOrderParcelCode(order);
              const pincode = extractPincodeFromAddress(order.address, order.pincode);
              const mapsQuery = encodeURIComponent(
                pincode && !order.address.includes(pincode)
                  ? `${order.address}, ${pincode}`
                  : order.address
              );
              const mapsDirUrl = `https://www.google.com/maps/dir/?api=1&destination=${mapsQuery}`;
              const cleanPhone = order.phone.replace(/[^\d+]/g, '');
              const isOutForDelivery = order.status === 'Out for Delivery';
              const isDelivered =
                order.status === 'Delivered' ||
                order.status === 'Return Requested' ||
                order.status === 'Return Approved' ||
                order.status === 'Refunded';
              const isAwaitingHubPickup = !isDelivered && !isOutForDelivery;
              const hasLiveGps =
                typeof order.riderLiveLat === 'number' && typeof order.riderLiveLng === 'number';
              const orderPayout = Number(order.riderPayoutAmount || perOrderPayout);
              const failedAttempts = Array.isArray(order.deliveryAttempts)
                ? order.deliveryAttempts
                : [];
              const latestAttempt =
                failedAttempts.length > 0 ? failedAttempts[failedAttempts.length - 1] : null;
              const totalUnits = order.items.reduce(
                (acc, it) => acc + Math.max(1, Number(it.quantity || 1)),
                0
              );

              return (
                <article
                  key={order.docId || order.id}
                  id={`rider-order-card-${order.id}`}
                  className={`bg-white rounded-xl border shadow-xs overflow-hidden transition ${
                    highlightedOrderId === order.id
                      ? 'border-[#2874F0] ring-2 ring-[#2874F0]/40'
                      : 'border-slate-200'
                  }`}
                >
                  {/* Top Operational Strip: Parcel ID + Stage + Timestamp */}
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-mono font-black text-xs sm:text-sm text-slate-900 tracking-tight">
                        {parcelCode}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`text-[11px] font-extrabold uppercase tracking-wide ${
                          isDelivered
                            ? 'text-emerald-700'
                            : isOutForDelivery
                            ? 'text-[#2874F0]'
                            : 'text-amber-700'
                        }`}
                      >
                        {isDelivered
                          ? 'Delivered'
                          : isOutForDelivery
                          ? 'Out for Delivery'
                          : `${getOrderStatusLabel(order.status)} · Ready for Pickup`}
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 flex items-center gap-1 tabular-nums">
                      <Clock className="w-3.5 h-3.5" />
                      {new Date(order.created_at).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  {/* High-Contrast Payment Directive Banner */}
                  <div
                    className={`px-4 py-3 flex items-center justify-between gap-2 border-b ${
                      onlinePaid
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                        : 'bg-slate-900 border-slate-900 text-white'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {onlinePaid ? (
                        <CreditCard className="w-4 h-4 text-emerald-700 shrink-0" />
                      ) : (
                        <Banknote className="w-4 h-4 text-[#FFE500] shrink-0" />
                      )}
                      <span className="text-xs sm:text-sm font-black tracking-tight tabular-nums">
                        {onlinePaid
                          ? 'PREPAID — DO NOT COLLECT CASH'
                          : isDelivered
                          ? `COD ${formatINR(totalAmt)} COLLECTED (${order.codCollectionMode || 'Cash'})`
                          : `COLLECT CASH: ${formatINR(totalAmt)}`}
                      </span>
                    </div>
                    <span
                      className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded shrink-0 ${
                        onlinePaid
                          ? 'bg-emerald-700 text-white'
                          : 'bg-[#FFE500] text-slate-950'
                      }`}
                    >
                      {onlinePaid ? 'PREPAID · ₹0' : 'COD'}
                    </span>
                  </div>

                  {/* Main Route & Customer Details */}
                  <div className="p-4 space-y-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Recipient
                        </p>
                        <p className="text-base font-extrabold text-slate-900 leading-snug">
                          {order.name}
                        </p>
                        <p className="text-xs font-mono font-semibold text-slate-600 mt-0.5">
                          {order.phone} · {totalUnits} item{totalUnits === 1 ? '' : 's'}
                        </p>
                      </div>
                      {pincode && (
                        <span className="px-2.5 py-1 rounded-md border border-slate-300 bg-slate-50 text-slate-900 text-xs font-mono font-extrabold shrink-0 tabular-nums">
                          PIN {pincode}
                        </span>
                      )}
                    </div>

                    {/* Full Delivery Address */}
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex items-start gap-2.5">
                      <MapPin className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                      <p className="text-xs sm:text-sm text-slate-900 font-medium leading-relaxed">
                        {order.address}
                      </p>
                    </div>

                    {/* Compact Manifest Line */}
                    <p className="text-xs text-slate-600 leading-relaxed">
                      <span className="font-bold text-slate-800">Manifest: </span>
                      {order.items
                        .map(
                          (it) =>
                            `${it.product_name}${it.selectedVariant ? ` (${it.selectedVariant})` : ''} ×${it.quantity}`
                        )
                        .join(' · ')}
                    </p>

                    {/* Failed Attempts Audit Strip (if any logged) */}
                    {latestAttempt && !isDelivered && (
                      <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 flex items-start gap-2 text-xs text-rose-900">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="font-extrabold">
                            Attempt #{latestAttempt.attemptNumber} Failed: {latestAttempt.reason}
                          </p>
                          <p className="text-[11px] text-rose-700 mt-0.5">
                            {new Date(latestAttempt.attemptedAt).toLocaleString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                            {latestAttempt.note ? ` · ${latestAttempt.note}` : ''}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Stage 1 Banner: Awaiting Hub Pickup Scan */}
                    {isAwaitingHubPickup && (
                      <div className="rounded-lg bg-amber-50 border border-amber-300 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-950">
                        <ScanLine className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-extrabold">Stage 1: Hub Pickup Verification Required</p>
                          <p className="text-[11px] text-amber-900 mt-0.5">
                            Scan the printed shipping label QR ({parcelCode}) at the Dispatch Hub before dispatching on route.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Stage 2 Live GPS Control when Out for Delivery */}
                    {isOutForDelivery && (
                      <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs text-slate-800">
                          <LocateFixed className="w-4 h-4 text-[#2874F0] shrink-0" />
                          <div>
                            <p className="font-bold text-slate-900">
                              {hasLiveGps
                                ? 'Route GPS Tracking Active'
                                : 'Tap to Share Live Route GPS'}
                            </p>
                            {hasLiveGps && (
                              <p className="text-[10px] font-mono text-slate-500 tabular-nums">
                                {order.riderLiveLat?.toFixed(5)}, {order.riderLiveLng?.toFixed(5)}
                                {order.riderLocationUpdatedAt
                                  ? ` · ${new Date(order.riderLocationUpdatedAt).toLocaleTimeString('en-IN', {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}`
                                  : ''}
                              </p>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRefreshLiveGps(order)}
                          disabled={gpsBusyOrderId === order.id}
                          className="h-9 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-900 text-[11px] font-bold flex items-center gap-1.5 transition disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${gpsBusyOrderId === order.id ? 'animate-spin' : ''}`}
                          />
                          {gpsBusyOrderId === order.id ? 'Updating...' : 'Refresh GPS'}
                        </button>
                      </div>
                    )}

                    {/* Direct Route Actions: Navigate (Google Maps) + Call Customer */}
                    {!isDelivered && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <a
                          href={mapsDirUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-11 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition"
                        >
                          <Navigation className="w-4 h-4 text-[#2874F0]" />
                          <span className="truncate">Navigate (Google Maps)</span>
                        </a>
                        <a
                          href={`tel:${cleanPhone}`}
                          className="h-11 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition"
                        >
                          <Phone className="w-4 h-4 text-emerald-700" />
                          <span>Call Customer</span>
                        </a>
                      </div>
                    )}

                    {/* Primary Stage Action Bar */}
                    {isAwaitingHubPickup ? (
                      <div className="pt-2 border-t border-slate-200">
                        <button
                          type="button"
                          disabled={busyOrderId === order.id}
                          onClick={() => setPickupScanOrder(order)}
                          className="w-full h-12 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60"
                        >
                          <QrCode className="w-4 h-4 text-[#FFE500]" />
                          <span>
                            {busyOrderId === order.id
                              ? 'Updating Hub Pickup...'
                              : 'Scan Parcel QR to Pick Up'}
                          </span>
                        </button>
                      </div>
                    ) : isOutForDelivery ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200">
                        <button
                          type="button"
                          onClick={() => openDoorstepVerification(order)}
                          className="h-12 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Complete Delivery</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openFailedAttemptModal(order)}
                          className="h-12 px-4 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 font-extrabold text-sm flex items-center justify-center gap-2 transition"
                        >
                          <AlertTriangle className="w-4 h-4" />
                          <span>Mark Attempt Failed</span>
                        </button>
                      </div>
                    ) : (
                      <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-1.5 text-emerald-700 font-bold">
                          <BadgeCheck className="w-4 h-4 text-emerald-600" />
                          Verified &amp; Delivered
                          {order.codCollectionMode ? ` (${order.codCollectionMode})` : ''}
                        </span>
                        <div className="flex items-center gap-3">
                          <span className="font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded tabular-nums">
                            +{formatINR(orderPayout)}
                          </span>
                          {order.deliveredAt && (
                            <span className="text-slate-500 tabular-nums">
                              {new Date(order.deliveredAt).toLocaleDateString('en-IN', {
                                day: 'numeric',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Stage 1 Modal: Hub Pickup QR Scanner */}
      <ParcelQrScannerModal
        order={pickupScanOrder}
        stage="hub_pickup"
        onVerified={(scannedCode) => {
          if (pickupScanOrder) {
            void handleHubPickupVerified(pickupScanOrder, scannedCode);
          }
        }}
        onClose={() => setPickupScanOrder(null)}
      />

      {/* Stage 3 Step A Nested Scanner: Doorstep Parcel QR Scanner */}
      <ParcelQrScannerModal
        order={doorstepScannerOpen ? otpModalOrder : null}
        stage="doorstep_verify"
        onVerified={handleDoorstepParcelVerified}
        onClose={() => setDoorstepScannerOpen(false)}
      />

      {/* Stage 3: Strict 3-Step Doorstep Verification Sheet (Scan -> Payment -> 4-Digit OTP) */}
      {otpModalOrder && !doorstepScannerOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Doorstep Delivery Verification"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden border border-slate-200 max-h-[92vh] flex flex-col">
            {/* Sheet Header */}
            <div className="bg-[#0F172A] px-4 py-3.5 text-white flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <p className="text-[10px] font-mono font-bold text-[#FFE500] uppercase tracking-wider">
                  {getOrderParcelCode(otpModalOrder)}
                </p>
                <h3 className="font-extrabold text-sm leading-tight truncate">
                  Doorstep Delivery Verification
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOtpModalOrder(null)}
                aria-label="Close verification sheet"
                className="w-9 h-9 rounded-lg hover:bg-white/10 text-slate-300 flex items-center justify-center shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 3-Step Progress Indicator */}
            <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold shrink-0">
              <div
                className={`py-2.5 px-2 text-center border-b-2 ${
                  doorstepStep === 1
                    ? 'border-[#2874F0] text-[#2874F0] bg-white'
                    : doorstepScannedAt
                    ? 'border-emerald-600 text-emerald-700'
                    : 'border-transparent text-slate-400'
                }`}
              >
                {doorstepScannedAt ? '✓ 1. Parcel QR' : '1. Parcel QR'}
              </div>
              <div
                className={`py-2.5 px-2 text-center border-b-2 ${
                  doorstepStep === 2
                    ? 'border-[#2874F0] text-[#2874F0] bg-white'
                    : doorstepStep > 2
                    ? 'border-emerald-600 text-emerald-700'
                    : 'border-transparent text-slate-400'
                }`}
              >
                {doorstepStep > 2 ? '✓ 2. Payment' : '2. Payment'}
              </div>
              <div
                className={`py-2.5 px-2 text-center border-b-2 ${
                  doorstepStep === 3
                    ? 'border-[#2874F0] text-[#2874F0] bg-white'
                    : 'border-transparent text-slate-400'
                }`}
              >
                3. 4-Digit OTP
              </div>
            </div>

            {/* Sheet Content */}
            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              {/* Recipient Summary Strip */}
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-extrabold text-slate-900 truncate">{otpModalOrder.name}</p>
                  <p className="text-[11px] text-slate-500 font-mono">{otpModalOrder.phone}</p>
                </div>
                <span
                  className={`font-black text-xs px-2.5 py-1 rounded tabular-nums shrink-0 ${
                    isOtpModalCod
                      ? 'bg-slate-900 text-[#FFE500]'
                      : 'bg-emerald-100 text-emerald-900'
                  }`}
                >
                  {isOtpModalCod ? `COD ${formatINR(otpModalTotal)}` : 'PREPAID · ₹0'}
                </span>
              </div>

              {/* STEP A: Re-Scan Parcel QR at Doorstep */}
              {doorstepStep === 1 && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                      Step A — Verify Physical Parcel
                    </p>
                    <p className="text-sm font-bold text-slate-900">
                      Scan the QR code on the parcel label before handing it to {otpModalOrder.name}.
                    </p>
                    <p className="text-xs text-slate-600">
                      Expected Parcel Code:{' '}
                      <span className="font-mono font-extrabold text-slate-900">
                        {getOrderParcelCode(otpModalOrder)}
                      </span>
                    </p>
                  </div>

                  {doorstepScannedAt ? (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-300 p-3.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>Parcel QR Matched at Doorstep</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDoorstepStep(2)}
                        className="h-9 px-3 rounded-lg bg-emerald-700 text-white text-xs font-extrabold"
                      >
                        Next Step
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDoorstepScannerOpen(true)}
                      className="w-full h-12 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition"
                    >
                      <QrCode className="w-4 h-4 text-[#FFE500]" />
                      <span>Scan Parcel QR at Doorstep</span>
                    </button>
                  )}
                </div>
              )}

              {/* STEP B: Payment Collection Confirmation (Cash or Store UPI QR) */}
              {doorstepStep === 2 && (
                <div className="space-y-4">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Step B — Payment Verification
                  </p>

                  {!isOtpModalCod ? (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-300 p-4 space-y-1.5">
                      <p className="text-sm font-black text-emerald-950">
                        PREPAID — DO NOT COLLECT CASH
                      </p>
                      <p className="text-xs text-emerald-800">
                        This order is already paid online (₹0 to collect). Proceed directly to 4-digit customer OTP verification.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCodCollectionMode('Cash');
                            setCodCashConfirmed(false);
                            setOtpError('');
                          }}
                          className={`h-11 rounded-lg border text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                            codCollectionMode === 'Cash'
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <Banknote className="w-4 h-4" />
                          <span>Cash Collected</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCodCollectionMode('UPI');
                            setCodCashConfirmed(false);
                            setOtpError('');
                          }}
                          className={`h-11 rounded-lg border text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                            codCollectionMode === 'UPI'
                              ? 'bg-[#2874F0] border-[#2874F0] text-white'
                              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <Smartphone className="w-4 h-4" />
                          <span>Pay via Store UPI QR</span>
                        </button>
                      </div>

                      {codCollectionMode === 'UPI' && (
                        <div className="rounded-xl border border-slate-300 bg-slate-50 p-4 flex flex-col items-center text-center space-y-2">
                          <p className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                            {resolvedStoreSettings.storeName || 'Smart Basket'} — Store UPI QR
                          </p>
                          {storeUpiQrUrl ? (
                            <img
                              src={storeUpiQrUrl}
                              alt="Store UPI Payment QR Code"
                              className="w-44 h-44 rounded-lg border border-slate-300 bg-white p-1.5"
                            />
                          ) : (
                            <div className="w-44 h-44 rounded-lg border border-dashed border-slate-300 bg-white flex items-center justify-center text-xs text-slate-500">
                              Generating UPI QR...
                            </div>
                          )}
                          <p className="text-base font-black text-slate-900 tabular-nums">
                            Amount: {formatINR(otpModalTotal)}
                          </p>
                          <p className="text-[11px] text-slate-600">
                            Ask customer to scan with GPay / PhonePe / Paytm &amp; verify payment confirmation screen.
                          </p>
                        </div>
                      )}

                      <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-slate-300 bg-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={codCashConfirmed}
                          onChange={(e) => {
                            setOtpError('');
                            setCodCashConfirmed(e.target.checked);
                          }}
                          className="mt-0.5 w-4 h-4 accent-emerald-700 rounded shrink-0"
                        />
                        <span className="text-xs font-bold text-slate-900 leading-snug">
                          {codCollectionMode === 'UPI'
                            ? `I have verified ${formatINR(otpModalTotal)} received digitally via Smart Basket Store UPI QR.`
                            : `I confirm I have collected ${formatINR(otpModalTotal)} in cash (COD) from the customer.`}
                        </span>
                      </label>
                    </div>
                  )}

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setDoorstepStep(1)}
                      className="h-11 px-4 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={isOtpModalCod && !codCashConfirmed}
                      onClick={() => {
                        setOtpError('');
                        setDoorstepStep(3);
                      }}
                      className="flex-1 h-11 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] text-white font-extrabold text-xs disabled:opacity-50 transition"
                    >
                      Proceed to 4-Digit OTP
                    </button>
                  </div>
                </div>
              )}

              {/* STEP C: Customer 4-Digit Delivery OTP (Max 3 Attempts + Resend/Show Alert) */}
              {doorstepStep === 3 && (
                <form onSubmit={handleVerifyDeliveryOtp} className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                      Step C — 4-Digit Delivery OTP
                    </p>
                    <span
                      className={`text-[11px] font-extrabold tabular-nums ${
                        otpAttemptsUsed >= 3
                          ? 'text-rose-700'
                          : otpAttemptsUsed > 0
                          ? 'text-amber-700'
                          : 'text-slate-600'
                      }`}
                    >
                      Attempts: {otpAttemptsUsed}/3
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Ask customer for the 4-digit OTP shown in their My Orders screen
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      autoFocus
                      required
                      disabled={otpAttemptsUsed >= 3}
                      value={otpInput}
                      onChange={(e) => {
                        setOtpError('');
                        setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                      }}
                      placeholder="• • • •"
                      className="w-full text-center tracking-[0.6em] font-black text-2xl py-3 rounded-xl border-2 border-slate-300 focus:border-[#2874F0] outline-none tabular-nums disabled:bg-slate-100"
                    />
                  </div>

                  {/* Resend / Show OTP Alert Trigger */}
                  <button
                    type="button"
                    disabled={sendingOtpAlert}
                    onClick={handleTriggerOtpAlert}
                    className="w-full h-10 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#2874F0] text-xs font-extrabold flex items-center justify-center gap-1.5 transition disabled:opacity-60"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    <span>
                      {sendingOtpAlert
                        ? 'Sending OTP Alert to Customer...'
                        : 'Resend / Show OTP Alert to Customer'}
                    </span>
                  </button>

                  {otpAlertSentBanner && (
                    <p className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                      {otpAlertSentBanner}
                    </p>
                  )}

                  {otpError && (
                    <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                      {otpError}
                    </p>
                  )}

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setDoorstepStep(2)}
                      className="h-11 px-4 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={
                        verifyingOtp ||
                        otpInput.length !== 4 ||
                        otpAttemptsUsed >= 3 ||
                        (isOtpModalCod && !codCashConfirmed)
                      }
                      className="flex-1 h-11 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs disabled:opacity-50 transition"
                    >
                      {verifyingOtp ? 'Completing Delivery...' : 'Verify OTP & Complete Delivery'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Stage 4: Failed Delivery / RTO Attempt Modal */}
      {failedAttemptOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Mark Delivery Attempt Failed"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden border border-slate-200">
            <div className="bg-rose-950 px-4 py-3.5 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-extrabold text-sm leading-tight">
                    Mark Delivery Attempt Failed / RTO
                  </h3>
                  <p className="text-[11px] font-mono text-rose-200 truncate">
                    {getOrderParcelCode(failedAttemptOrder)} · {failedAttemptOrder.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFailedAttemptOrder(null)}
                aria-label="Close failed attempt modal"
                className="w-9 h-9 rounded-lg hover:bg-white/10 text-rose-200 flex items-center justify-center shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitFailedAttempt} className="p-4 sm:p-5 space-y-4">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-2">
                  Select Courier Exception Reason
                </p>
                <div className="space-y-2">
                  {FAILED_DELIVERY_REASONS.map((reason) => {
                    const selected = failedReason === reason;
                    return (
                      <label
                        key={reason}
                        className={`flex items-center gap-3 px-3.5 py-3 rounded-xl border cursor-pointer transition ${
                          selected
                            ? 'border-rose-600 bg-rose-50 text-rose-950'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <input
                          type="radio"
                          name="failedDeliveryReason"
                          value={reason}
                          checked={selected}
                          onChange={() => setFailedReason(reason)}
                          className="w-4 h-4 accent-rose-600 shrink-0"
                        />
                        <span className="text-sm font-bold">{reason}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Field Note (Optional)
                </label>
                <textarea
                  rows={2}
                  value={failedNote}
                  onChange={(e) => setFailedNote(e.target.value)}
                  placeholder="e.g., Called twice, phone switched off. Will re-attempt tomorrow morning."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm focus:border-rose-500 focus:ring-2 focus:ring-rose-100 outline-none resize-none"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setFailedAttemptOrder(null)}
                  className="flex-1 h-11 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingFailedAttempt}
                  className="flex-1 h-11 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-extrabold text-xs disabled:opacity-60 transition"
                >
                  {submittingFailedAttempt ? 'Logging Attempt...' : 'Log Failed Attempt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
