import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import {
  AppNotificationType,
  NotificationDeepLink,
  Order,
  OrderStatus,
  normalizeOrderStatus,
} from '../types';
import {
  dispatchNotificationDeepLink,
  emitForegroundNotificationBanner,
  isNotificationTypeAllowedByPreferences,
} from './pushNotificationService';

export type UnifiedNotificationPermission = 'granted' | 'denied' | 'prompt' | 'unsupported';

const ANDROID_ORDER_CHANNEL_ID = 'smart_basket_orders_high';
const LAST_NOTIFIED_STORAGE_PREFIX = 'sb_lastNotifiedStatus_v1_';
const SESSION_PROMPTED_KEY = 'sb_notif_permission_prompted_v1';

interface StoredOrderNotificationRecord {
  lastNotifiedStatus: OrderStatus;
  lastNotifiedOtp?: string;
  lastNotifiedDeliveryFailure?: string;
  updatedAt: string;
}

type LastNotifiedStatusMap = Record<string, StoredOrderNotificationRecord>;

let channelInitialized = false;
let permissionRequestInFlight: Promise<UnifiedNotificationPermission> | null = null;

function isNativeCapacitorApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function isAndroidNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

function toSafeNotificationId(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const positive = Math.abs(hash) % 2147483000;
  return positive > 0 ? positive : 1001;
}

function getStorageKeyForUser(userKey: string): string {
  const safeKey = (userKey || 'guest').trim().toLowerCase().replace(/[^a-z0-9_@.-]/g, '_');
  return `${LAST_NOTIFIED_STORAGE_PREFIX}${safeKey || 'guest'}`;
}

export function loadLastNotifiedStatusMap(userKey: string): LastNotifiedStatusMap {
  if (typeof window === 'undefined' || !userKey.trim()) return {};
  try {
    const raw = window.localStorage.getItem(getStorageKeyForUser(userKey));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as LastNotifiedStatusMap;
  } catch {
    return {};
  }
}

function saveLastNotifiedStatusMap(userKey: string, map: LastNotifiedStatusMap): void {
  if (typeof window === 'undefined' || !userKey.trim()) return;
  try {
    // Keep the most recent 250 tracked orders per user to stay well within localStorage quota
    const entries = Object.entries(map);
    const trimmed: LastNotifiedStatusMap =
      entries.length > 250
        ? Object.fromEntries(
            entries
              .sort(([, a], [, b]) =>
                String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
              )
              .slice(0, 250)
          )
        : map;
    window.localStorage.setItem(getStorageKeyForUser(userKey), JSON.stringify(trimmed));
  } catch {
    // Ignore private-browsing / quota errors safely
  }
}

/**
 * Ensures the Android high-priority notification channel exists so order updates
 * and 4-digit delivery OTP alerts appear as heads-up system notification bar popups.
 */
export async function ensureOrderNotificationChannel(): Promise<void> {
  if (channelInitialized || !isAndroidNativeApp()) return;
  try {
    await LocalNotifications.createChannel({
      id: ANDROID_ORDER_CHANNEL_ID,
      name: 'Order & Delivery OTP Alerts',
      description: 'Live Smart Basket order updates and 4-digit delivery verification OTPs',
      importance: 5, // IMPORTANCE_HIGH (heads-up popup in Android status bar)
      visibility: 1, // VISIBILITY_PUBLIC
      vibration: true,
      lights: true,
      lightColor: '#2874F0',
    });
    channelInitialized = true;
  } catch {
    // Non-fatal: Android falls back to default Capacitor channel if unavailable
  }
}

/**
 * Reads current notification permission across Capacitor Android/iOS and Web browsers.
 */
export async function getNotificationPermissionStatus(): Promise<UnifiedNotificationPermission> {
  if (isNativeCapacitorApp()) {
    try {
      const status = await LocalNotifications.checkPermissions();
      if (status.display === 'granted') return 'granted';
      if (status.display === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'unsupported';
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const perm = window.Notification.permission;
  if (perm === 'granted') return 'granted';
  if (perm === 'denied') return 'denied';
  return 'prompt';
}

/**
 * Cleanly requests notification permission on Android 13+ (via @capacitor/local-notifications)
 * or Web browsers (via Notification API). Safe to invoke on login or order placement.
 */
export async function requestNotificationPermission(options?: {
  silentIfPromptedBefore?: boolean;
}): Promise<UnifiedNotificationPermission> {
  if (permissionRequestInFlight) {
    return permissionRequestInFlight;
  }

  permissionRequestInFlight = (async (): Promise<UnifiedNotificationPermission> => {
    try {
      const current = await getNotificationPermissionStatus();
      if (current === 'granted') {
        await ensureOrderNotificationChannel();
        return 'granted';
      }
      if (current === 'unsupported' || current === 'denied') {
        return current;
      }

      if (options?.silentIfPromptedBefore && typeof window !== 'undefined') {
        try {
          if (window.sessionStorage.getItem(SESSION_PROMPTED_KEY) === '1') {
            return current;
          }
          window.sessionStorage.setItem(SESSION_PROMPTED_KEY, '1');
        } catch {
          // ignore sessionStorage restrictions
        }
      }

      if (isNativeCapacitorApp()) {
        const res = await LocalNotifications.requestPermissions();
        if (res.display === 'granted') {
          await ensureOrderNotificationChannel();
          return 'granted';
        }
        return res.display === 'denied' ? 'denied' : 'prompt';
      }

      if (typeof window !== 'undefined' && 'Notification' in window) {
        const webRes = await window.Notification.requestPermission();
        if (webRes === 'granted') return 'granted';
        if (webRes === 'denied') return 'denied';
        return 'prompt';
      }

      return 'unsupported';
    } catch {
      return 'unsupported';
    } finally {
      permissionRequestInFlight = null;
    }
  })();

  return permissionRequestInFlight;
}

export interface SystemNotificationPayload {
  title: string;
  body: string;
  tag: string;
  type?: AppNotificationType;
  orderId?: number;
  returnRequestId?: string;
  pickupTaskId?: string;
  deepLink?: NotificationDeepLink;
  status?: OrderStatus;
  deliveryOtp?: string;
  highPriority?: boolean;
  skipForegroundBanner?: boolean;
}

/**
 * Dispatches an immediate system notification bar alert via @capacitor/local-notifications
 * on Android/iOS, or safely falls back to the browser Notification API on web.
 * Also respects user NotificationPreferences (always allowing critical Delivery OTP & security alerts)
 * and renders a foreground in-app banner when the app is active.
 */
export async function sendSystemNotification(
  payload: SystemNotificationPayload
): Promise<boolean> {
  const isCriticalSecurityOrOtp = Boolean(payload.deliveryOtp) || payload.type === 'security';
  if (!isCriticalSecurityOrOtp && !isNotificationTypeAllowedByPreferences(payload.type)) {
    return false;
  }

  // Emit foreground in-app toast banner + sound/vibration when app is visible
  if (
    !payload.skipForegroundBanner &&
    typeof document !== 'undefined' &&
    document.visibilityState === 'visible'
  ) {
    emitForegroundNotificationBanner({
      id: payload.tag,
      title: payload.title,
      body: payload.body,
      type: payload.type,
      urgent: Boolean(payload.highPriority),
      orderId: payload.orderId,
      returnRequestId: payload.returnRequestId,
      pickupTaskId: payload.pickupTaskId,
      deepLink: payload.deepLink,
    });
  }

  const perm = await getNotificationPermissionStatus();
  if (perm !== 'granted') {
    return false;
  }

  if (isNativeCapacitorApp()) {
    try {
      await ensureOrderNotificationChannel();
      const notifId = toSafeNotificationId(payload.tag);
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notifId,
            title: payload.title,
            body: payload.body,
            largeBody: payload.body,
            summaryText: 'Smart Basket Alerts',
            channelId: isAndroidNativeApp() ? ANDROID_ORDER_CHANNEL_ID : undefined,
            schedule: { at: new Date(Date.now() + 250) },
            autoCancel: true,
            extra: {
              orderId: payload.orderId,
              returnRequestId: payload.returnRequestId,
              pickupTaskId: payload.pickupTaskId,
              route: payload.deepLink?.route,
              targetId: payload.deepLink?.targetId,
              status: payload.status,
              hasDeliveryOtp: Boolean(payload.deliveryOtp),
            },
          },
        ],
      });
      return true;
    } catch {
      // Fall through to browser Notification API if plugin call fails in hybrid preview
    }
  }

  if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'granted') {
    try {
      const notif = new window.Notification(payload.title, {
        body: payload.body,
        tag: payload.tag,
        requireInteraction: Boolean(payload.highPriority),
      });
      notif.onclick = () => {
        try {
          window.focus();
          if (payload.deepLink) {
            dispatchNotificationDeepLink({
              route: payload.deepLink.route,
              targetId: payload.deepLink.targetId,
              orderId: payload.orderId,
              returnRequestId: payload.returnRequestId,
              pickupTaskId: payload.pickupTaskId,
            });
          } else if (payload.orderId) {
            window.dispatchEvent(
              new CustomEvent('smartbasket:open-order', {
                detail: { orderId: payload.orderId },
              })
            );
          }
          notif.close();
        } catch {
          // ignore
        }
      };
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Registers tap handlers on both Capacitor native notifications and web Notification clicks
 * so tapping an order or deep-link alert opens that exact screen directly.
 */
export function registerNotificationTapHandler(
  onOpenOrder: (orderId: number) => void
): () => void {
  const cleanups: Array<() => void> = [];

  if (typeof window !== 'undefined') {
    const onWebOrderClick = (ev: Event) => {
      const customEv = ev as CustomEvent<{ orderId?: number }>;
      const orderId = Number(customEv.detail?.orderId || 0);
      if (orderId > 0) {
        onOpenOrder(orderId);
      }
    };
    window.addEventListener('smartbasket:open-order', onWebOrderClick);
    cleanups.push(() => window.removeEventListener('smartbasket:open-order', onWebOrderClick));
  }

  if (isNativeCapacitorApp()) {
    let active = true;
    let removeNativeListener: (() => Promise<void>) | null = null;
    LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
      const extra = event.notification?.extra as
        | {
            orderId?: number | string;
            returnRequestId?: string;
            pickupTaskId?: string;
            route?: NotificationDeepLink['route'];
            targetId?: string | number;
          }
        | undefined;
      if (extra?.route) {
        dispatchNotificationDeepLink({
          route: extra.route,
          targetId: extra.targetId,
          orderId: extra.orderId ? Number(extra.orderId) : undefined,
          returnRequestId: extra.returnRequestId,
          pickupTaskId: extra.pickupTaskId,
        });
        return;
      }
      const orderId = Number(extra?.orderId || 0);
      if (orderId > 0) {
        onOpenOrder(orderId);
      }
    })
      .then((handle) => {
        if (!active) {
          void handle.remove();
        } else {
          removeNativeListener = () => handle.remove();
        }
      })
      .catch(() => {});

    cleanups.push(() => {
      active = false;
      if (removeNativeListener) {
        void removeNativeListener();
      }
    });
  }

  return () => {
    cleanups.forEach((fn) => fn());
  };
}

function buildOrderStatusNotificationContent(
  order: Order,
  status: OrderStatus
): SystemNotificationPayload {
  const cleanOtp = String(order.deliveryOtp || '').replace(/\D/g, '').slice(0, 4);
  const riderPart = order.deliveryBoyName ? ` (${order.deliveryBoyName})` : '';
  const courierPart = order.courierName ? ` via ${order.courierName}` : '';
  const trackingPart = order.trackingId ? ` · Tracking: ${order.trackingId}` : '';

  switch (status) {
    case 'Out for Delivery': {
      if (cleanOtp.length === 4) {
        return {
          title: `Out for Delivery · Order #${order.id}`,
          body: `Out for Delivery! Share OTP: ${cleanOtp} with your delivery partner${riderPart}.`,
          tag: `sb-order-${order.id}-ofd-otp-${cleanOtp}`,
          orderId: order.id,
          status,
          deliveryOtp: cleanOtp,
          highPriority: true,
        };
      }
      return {
        title: `Out for Delivery · Order #${order.id}`,
        body: `Out for Delivery! Your Smart Basket order is on its way${riderPart}.`,
        tag: `sb-order-${order.id}-ofd`,
        orderId: order.id,
        status,
        highPriority: true,
      };
    }
    case 'Confirmed':
      return {
        title: `Order Confirmed · #${order.id}`,
        body: `Your Smart Basket order has been confirmed and is being prepared.`,
        tag: `sb-order-${order.id}-confirmed`,
        orderId: order.id,
        status,
      };
    case 'Processing':
      return {
        title: `Preparing Your Order · #${order.id}`,
        body: `Seller is packing your Smart Basket items carefully.`,
        tag: `sb-order-${order.id}-processing`,
        orderId: order.id,
        status,
      };
    case 'Packed':
      return {
        title: `Ready for Pickup · Order #${order.id}`,
        body: `Your order is packed and ready for delivery partner pickup.`,
        tag: `sb-order-${order.id}-packed`,
        orderId: order.id,
        status,
      };
    case 'Shipped':
      return {
        title: `Order Shipped · #${order.id}`,
        body: `Your order is in transit${courierPart}${trackingPart}.`,
        tag: `sb-order-${order.id}-shipped`,
        orderId: order.id,
        status,
      };
    case 'Delivered':
      return {
        title: `Order Delivered · #${order.id}`,
        body: `Your Smart Basket order has been delivered. Thank you for shopping with us!`,
        tag: `sb-order-${order.id}-delivered`,
        orderId: order.id,
        status,
        highPriority: true,
      };
    case 'Cancelled':
      return {
        title: `Order Cancelled · #${order.id}`,
        body: order.cancelReason?.trim()
          ? `Order #${order.id} was cancelled: ${order.cancelReason.trim()}`
          : `Your order #${order.id} has been cancelled.`,
        tag: `sb-order-${order.id}-cancelled`,
        orderId: order.id,
        status,
      };
    case 'Return Requested':
      return {
        title: `Return Requested · Order #${order.id}`,
        body: `We have received your return request for Order #${order.id}.`,
        tag: `sb-order-${order.id}-return-requested`,
        orderId: order.id,
        status,
      };
    case 'Return Approved':
      return {
        title: `Return Approved · Order #${order.id}`,
        body: `Your return request for Order #${order.id} has been approved.`,
        tag: `sb-order-${order.id}-return-approved`,
        orderId: order.id,
        status,
      };
    case 'Refunded':
      return {
        title: `Refund Completed · Order #${order.id}`,
        body: `Your refund for Order #${order.id} has been processed.`,
        tag: `sb-order-${order.id}-refunded`,
        orderId: order.id,
        status,
        highPriority: true,
      };
    default:
      return {
        title: `Order Update · #${order.id}`,
        body: `Your Smart Basket order #${order.id} status is now ${status}.`,
        tag: `sb-order-${order.id}-${status.toLowerCase().replace(/\s+/g, '-')}`,
        orderId: order.id,
        status,
      };
  }
}

/**
 * Called immediately after a customer successfully places a new order:
 * requests notification permission cleanly, records initial `lastNotifiedStatus`
 * to avoid duplicate alerts from Firestore `onSnapshot`, and shows a confirmation alert.
 */
export async function notifyOrderPlacedAndSeedStatus(
  userKey: string,
  order: Order
): Promise<void> {
  if (!userKey.trim() || !order) return;
  const orderKey = String(order.docId || order.id);
  const status = normalizeOrderStatus(order.status);
  const cleanOtp = String(order.deliveryOtp || '').replace(/\D/g, '').slice(0, 4);

  const map = loadLastNotifiedStatusMap(userKey);
  map[orderKey] = {
    lastNotifiedStatus: status,
    lastNotifiedOtp: status === 'Out for Delivery' && cleanOtp.length === 4 ? cleanOtp : undefined,
    updatedAt: new Date().toISOString(),
  };
  saveLastNotifiedStatusMap(userKey, map);

  const perm = await requestNotificationPermission({ silentIfPromptedBefore: false });
  if (perm !== 'granted') return;

  await sendSystemNotification({
    title: `Order Confirmed · #${order.id}`,
    body: `Thank you! Your Smart Basket order #${order.id} is placed. We will alert you with live status & 4-digit Delivery OTP.`,
    tag: `sb-order-${order.id}-placed`,
    orderId: order.id,
    status,
  });
}

/**
 * Evaluates live Firestore `orders` snapshots for the logged-in customer and fires
 * high-priority Android/Web system notification bar alerts whenever an order's status
 * changes (or when an `Out for Delivery` order receives its 4-digit `deliveryOtp`).
 *
 * Uses `lastNotifiedStatus` in localStorage to guarantee zero duplicate popups.
 */
export async function processCustomerOrderStatusNotifications(
  userKey: string,
  orders: Order[],
  identity?: { uid?: string; email?: string; numericId?: number }
): Promise<void> {
  if (!userKey.trim() || !Array.isArray(orders) || orders.length === 0) return;

  const map = loadLastNotifiedStatusMap(userKey);
  const nowIso = new Date().toISOString();
  const toNotify: SystemNotificationPayload[] = [];
  let mapDirty = false;

  const cleanUid = (identity?.uid || '').trim();
  const cleanEmail = (identity?.email || '').trim().toLowerCase();
  const cleanNumericId = identity?.numericId;

  for (const order of orders) {
    // Strictly verify order belongs to the signed-in customer before showing status or OTP
    if (cleanUid || cleanEmail || cleanNumericId) {
      const matchesCustomer =
        (Boolean(cleanUid) && order.userId === cleanUid) ||
        (Boolean(cleanEmail) &&
          ((order.email || '').trim().toLowerCase() === cleanEmail ||
            (order.customerEmail || '').trim().toLowerCase() === cleanEmail)) ||
        (typeof cleanNumericId === 'number' && order.user_id === cleanNumericId);
      if (!matchesCustomer) continue;
    }

    const orderKey = String(order.docId || order.id);
    const currentStatus = normalizeOrderStatus(order.status);
    const cleanOtp = String(order.deliveryOtp || '').replace(/\D/g, '').slice(0, 4);
    const currentFailureState = order.deliveryFailureStatus || '';
    const prev = map[orderKey];

    if (!prev) {
      // First time seeing this order on this device:
      // If it is ALREADY "Out for Delivery" with a 4-digit OTP, alert immediately so the customer has their OTP!
      // Otherwise silently baseline historical orders to prevent login notification spam.
      if (currentStatus === 'Out for Delivery' && cleanOtp.length === 4) {
        map[orderKey] = {
          lastNotifiedStatus: currentStatus,
          lastNotifiedOtp: cleanOtp,
          lastNotifiedDeliveryFailure: currentFailureState || undefined,
          updatedAt: nowIso,
        };
        mapDirty = true;
        toNotify.push(buildOrderStatusNotificationContent(order, currentStatus));
      } else {
        map[orderKey] = {
          lastNotifiedStatus: currentStatus,
          lastNotifiedOtp: undefined,
          lastNotifiedDeliveryFailure: currentFailureState || undefined,
          updatedAt: nowIso,
        };
        mapDirty = true;
      }
      continue;
    }

    const statusChanged = prev.lastNotifiedStatus !== currentStatus;
    const newOutForDeliveryOtp =
      currentStatus === 'Out for Delivery' &&
      cleanOtp.length === 4 &&
      prev.lastNotifiedOtp !== cleanOtp;
    const deliveryFailureChanged =
      Boolean(currentFailureState) &&
      prev.lastNotifiedDeliveryFailure !== currentFailureState;

    if (statusChanged || newOutForDeliveryOtp) {
      map[orderKey] = {
        lastNotifiedStatus: currentStatus,
        lastNotifiedOtp:
          currentStatus === 'Out for Delivery' && cleanOtp.length === 4
            ? cleanOtp
            : prev.lastNotifiedOtp,
        lastNotifiedDeliveryFailure: currentFailureState || prev.lastNotifiedDeliveryFailure,
        updatedAt: nowIso,
      };
      mapDirty = true;
      toNotify.push(buildOrderStatusNotificationContent(order, currentStatus));
    } else if (deliveryFailureChanged) {
      map[orderKey] = {
        ...prev,
        lastNotifiedDeliveryFailure: currentFailureState,
        updatedAt: nowIso,
      };
      mapDirty = true;
      const latestAttempt =
        Array.isArray(order.deliveryAttempts) && order.deliveryAttempts.length > 0
          ? order.deliveryAttempts[order.deliveryAttempts.length - 1]
          : undefined;
      toNotify.push({
        title: `Delivery Attempt Update · #${order.id}`,
        body:
          latestAttempt?.reason ||
          `Delivery attempt update (${currentFailureState}) for Order #${order.id}. A re-attempt will be arranged shortly.`,
        tag: `sb-order-${order.id}-failure-${currentFailureState.toLowerCase().replace(/\s+/g, '-')}`,
        orderId: order.id,
        status: currentStatus,
        highPriority: true,
      });
    }
  }

  if (mapDirty) {
    // Persist before dispatching so concurrent snapshot echoes never duplicate alerts
    saveLastNotifiedStatusMap(userKey, map);
  }

  for (const notif of toNotify) {
    await sendSystemNotification(notif);
  }
}
