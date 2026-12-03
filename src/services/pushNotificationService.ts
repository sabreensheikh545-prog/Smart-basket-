import { Capacitor } from '@capacitor/core';
import {
  ActionPerformed,
  PushNotifications,
  PushNotificationSchema,
  Token,
} from '@capacitor/push-notifications';
import { doc, getDoc, setDoc, deleteDoc } from 'firebase/firestore';
import { app, auth, db } from '../firebase';
import {
  AppNotificationType,
  DEFAULT_NOTIFICATION_PREFERENCES,
  FcmTokenRecord,
  NotificationDeepLink,
  NotificationDeepLinkRoute,
  NotificationPreferences,
  NotificationRecipientRole,
} from '../types';

const PREFS_STORAGE_KEY_PREFIX = 'sb_notif_prefs_v2_';
const FCM_TOKEN_CACHE_KEY = 'sb_fcm_device_token_v1';
const DEEP_LINK_EVENT_NAME = 'smartbasket:notification-deeplink';
const FOREGROUND_BANNER_EVENT_NAME = 'smartbasket:foreground-notification';

export interface ForegroundNotificationPayload {
  id: string;
  title: string;
  body: string;
  type?: AppNotificationType;
  urgent?: boolean;
  orderId?: number;
  returnRequestId?: string;
  pickupTaskId?: string;
  deepLink?: NotificationDeepLink;
}

export interface NotificationDeepLinkPayload {
  route: NotificationDeepLinkRoute;
  role?: NotificationRecipientRole;
  targetId?: string | number;
  orderId?: number;
  returnRequestId?: string;
  pickupTaskId?: string;
}

export interface PushRegistrationStatus {
  supported: boolean;
  mode: 'capacitor_fcm' | 'web_fcm' | 'web_fallback';
  permission: 'granted' | 'denied' | 'prompt' | 'unsupported';
  token: string | null;
  lastSyncedAt?: string;
  error?: string;
}

let activePreferencesCache: NotificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES };
let pushListenersRegistered = false;
let currentPushStatus: PushRegistrationStatus = {
  supported: false,
  mode: 'web_fallback',
  permission: 'prompt',
  token: null,
};

function sanitizeTokenDocId(token: string): string {
  // Deterministic safe Firestore doc ID derived from token prefix+suffix+hash
  let hash = 0;
  for (let i = 0; i < token.length; i += 1) {
    hash = (hash * 31 + token.charCodeAt(i)) | 0;
  }
  const absHash = Math.abs(hash).toString(36);
  const tail = token.replace(/[^a-zA-Z0-9]/g, '').slice(-12);
  return `tok_${absHash}_${tail || 'dev'}`.slice(0, 64);
}

function getPrefsStorageKey(scopeId?: string | null): string {
  const clean = (scopeId || 'guest').trim().replace(/[^a-zA-Z0-9_.-]/g, '_');
  return `${PREFS_STORAGE_KEY_PREFIX}${clean}`;
}

export function normalizeNotificationPreferences(
  raw?: Partial<NotificationPreferences> | Record<string, unknown> | null
): NotificationPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
  const r = raw as Record<string, unknown>;
  return {
    orderUpdates: r.orderUpdates !== false,
    returnRefundAlerts: r.returnRefundAlerts !== false,
    paymentsPayouts: r.paymentsPayouts !== false,
    promotionsAndOffers: r.promotionsAndOffers !== false,
    inAppSoundVibration: r.inAppSoundVibration !== false,
    urgentDeliveryAlerts: r.urgentDeliveryAlerts !== false,
    accountAndSecurity: true,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : undefined,
  };
}

export function getCachedNotificationPreferences(scopeId?: string | null): NotificationPreferences {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(getPrefsStorageKey(scopeId));
      if (raw) {
        const parsed = normalizeNotificationPreferences(JSON.parse(raw));
        activePreferencesCache = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore storage read errors
  }
  return activePreferencesCache;
}

export function getActiveNotificationPreferences(): NotificationPreferences {
  return activePreferencesCache;
}

export async function loadNotificationPreferences(
  scopeId?: string | null
): Promise<NotificationPreferences> {
  const local = getCachedNotificationPreferences(scopeId);
  const uid = auth.currentUser?.uid || (scopeId && !scopeId.startsWith('RDR-') ? scopeId : '');
  if (!uid) {
    activePreferencesCache = local;
    return local;
  }
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      if (data.notificationPreferences && typeof data.notificationPreferences === 'object') {
        const synced = normalizeNotificationPreferences(
          data.notificationPreferences as Record<string, unknown>
        );
        activePreferencesCache = synced;
        try {
          window.localStorage.setItem(getPrefsStorageKey(scopeId || uid), JSON.stringify(synced));
        } catch {
          // ignore
        }
        return synced;
      }
    }
  } catch {
    // Fallback cleanly to local preferences cache
  }
  activePreferencesCache = local;
  return local;
}

export async function saveNotificationPreferences(
  prefs: NotificationPreferences,
  scopeId?: string | null
): Promise<{ success: boolean; preferences: NotificationPreferences }> {
  const normalized: NotificationPreferences = {
    ...normalizeNotificationPreferences(prefs),
    accountAndSecurity: true,
    updatedAt: new Date().toISOString(),
  };
  activePreferencesCache = normalized;

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(getPrefsStorageKey(scopeId), JSON.stringify(normalized));
      if (auth.currentUser?.uid) {
        window.localStorage.setItem(
          getPrefsStorageKey(auth.currentUser.uid),
          JSON.stringify(normalized)
        );
      }
    }
  } catch {
    // ignore storage errors
  }

  const uid = auth.currentUser?.uid;
  if (uid) {
    try {
      await setDoc(
        doc(db, 'users', uid),
        {
          notificationPreferences: normalized,
          updatedAt: normalized.updatedAt,
        },
        { merge: true }
      );
    } catch {
      // Local persistence already succeeded
    }
  }

  return { success: true, preferences: normalized };
}

/**
 * Determine whether a notification type should trigger push/banner/sound alerts
 * under the user's current NotificationPreferences.
 * Critical security, OTP, and account safety alerts ALWAYS remain active.
 */
export function isNotificationTypeAllowedByPreferences(
  type?: AppNotificationType,
  prefsInput?: NotificationPreferences
): boolean {
  const prefs = prefsInput || activePreferencesCache;
  if (!type) return true;

  // Critical security & account alerts are never muted
  if (type === 'security' || type === 'welcome') return true;

  // Promotional & broadcast marketing alerts
  if (type === 'promo' || type === 'offer') {
    return prefs.promotionsAndOffers !== false;
  }

  // Return & refund alerts
  if (
    type === 'return_update' ||
    type === 'refund_update' ||
    type === 'seller_return' ||
    type === 'return_pickup' ||
    type === 'admin_return_escalation'
  ) {
    return prefs.returnRefundAlerts !== false;
  }

  // Payment, payout & COD settlement alerts
  if (
    type === 'payment_success' ||
    type === 'payment_failed' ||
    type === 'seller_payout' ||
    type === 'rider_payout' ||
    type === 'cod_reminder' ||
    type === 'admin_payment_issue'
  ) {
    return prefs.paymentsPayouts !== false;
  }

  // Urgent delivery tasks
  if (type === 'delivery_assigned' || type === 'ready_for_pickup') {
    return prefs.orderUpdates !== false;
  }

  // Order & delivery lifecycle alerts
  if (
    type === 'order_placed' ||
    type === 'order_confirmed' ||
    type === 'order_packed' ||
    type === 'order_shipped' ||
    type === 'out_for_delivery' ||
    type === 'delivered' ||
    type === 'order_update' ||
    type === 'order_cancelled' ||
    type === 'seller_order' ||
    type === 'address_updated'
  ) {
    return prefs.orderUpdates !== false;
  }

  // System updates, policy, seller status, KYC & admin operational alerts remain active
  return true;
}

/**
 * Plays a lightweight, non-intrusive Web Audio chime + vibration when enabled in preferences.
 */
export function triggerNotificationSoundAndVibration(options?: {
  urgent?: boolean;
  type?: AppNotificationType;
}): void {
  const prefs = activePreferencesCache;
  const isUrgentDelivery =
    options?.urgent ||
    options?.type === 'delivery_assigned' ||
    options?.type === 'ready_for_pickup' ||
    options?.type === 'return_pickup';

  if (isUrgentDelivery && prefs.urgentDeliveryAlerts === false) {
    return;
  }
  if (!prefs.inAppSoundVibration) {
    return;
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(isUrgentDelivery ? [140, 70, 140, 70, 200] : [90]);
    }
  } catch {
    // ignore vibration errors
  }

  try {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const tones = isUrgentDelivery ? [740, 987.77, 1174.66] : [660, 880];

    tones.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(isUrgentDelivery ? 0.12 : 0.07, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.15);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    // Browser autoplay policy may block audio before user gesture — ignore gracefully
  }
}

export function emitForegroundNotificationBanner(payload: ForegroundNotificationPayload): void {
  if (typeof window === 'undefined') return;
  if (!isNotificationTypeAllowedByPreferences(payload.type)) return;

  triggerNotificationSoundAndVibration({
    urgent: payload.urgent,
    type: payload.type,
  });

  window.dispatchEvent(
    new CustomEvent<ForegroundNotificationPayload>(FOREGROUND_BANNER_EVENT_NAME, {
      detail: payload,
    })
  );
}

export function subscribeForegroundNotificationBanner(
  handler: (payload: ForegroundNotificationPayload) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (ev: Event) => {
    const custom = ev as CustomEvent<ForegroundNotificationPayload>;
    if (custom.detail) {
      handler(custom.detail);
    }
  };
  window.addEventListener(FOREGROUND_BANNER_EVENT_NAME, listener);
  return () => window.removeEventListener(FOREGROUND_BANNER_EVENT_NAME, listener);
}

export function dispatchNotificationDeepLink(payload: NotificationDeepLinkPayload): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<NotificationDeepLinkPayload>(DEEP_LINK_EVENT_NAME, {
      detail: payload,
    })
  );
}

export function subscribeNotificationDeepLink(
  handler: (payload: NotificationDeepLinkPayload) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (ev: Event) => {
    const custom = ev as CustomEvent<NotificationDeepLinkPayload>;
    if (custom.detail) {
      handler(custom.detail);
    }
  };
  window.addEventListener(DEEP_LINK_EVENT_NAME, listener);
  return () => window.removeEventListener(DEEP_LINK_EVENT_NAME, listener);
}

/**
 * Persist device FCM token under `users/{uid}/fcmTokens/{tokenId}` with role metadata.
 */
export async function saveFcmTokenToFirestore(params: {
  token: string;
  role: NotificationRecipientRole;
  userId?: string | null;
  riderId?: string | null;
}): Promise<boolean> {
  const cleanToken = params.token.trim();
  if (!cleanToken) return false;

  const platform: FcmTokenRecord['platform'] = Capacitor.isNativePlatform()
    ? Capacitor.getPlatform() === 'ios'
      ? 'ios'
      : 'android'
    : 'web';

  const nowIso = new Date().toISOString();
  const tokenDocId = sanitizeTokenDocId(cleanToken);
  const uid = (params.userId || auth.currentUser?.uid || '').trim();

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        FCM_TOKEN_CACHE_KEY,
        JSON.stringify({ token: cleanToken, role: params.role, platform, updatedAt: nowIso })
      );
    }
  } catch {
    // ignore
  }

  if (!uid) return false;

  const deviceLabel =
    typeof navigator !== 'undefined'
      ? `${platform.toUpperCase()} · ${(navigator.userAgent || '').slice(0, 60)}`
      : platform.toUpperCase();

  const record: FcmTokenRecord = {
    id: tokenDocId,
    token: cleanToken,
    platform,
    role: params.role,
    deviceLabel,
    userId: uid,
    ...(params.riderId ? { riderId: params.riderId } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  try {
    await setDoc(doc(db, 'users', uid, 'fcmTokens', tokenDocId), record, { merge: true });
    return true;
  } catch {
    return false;
  }
}

export async function removeFcmTokenFromFirestore(userId?: string | null): Promise<void> {
  const uid = (userId || auth.currentUser?.uid || '').trim();
  if (!uid) return;
  try {
    const raw = window.localStorage.getItem(FCM_TOKEN_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { token?: string };
    if (!parsed.token) return;
    await deleteDoc(doc(db, 'users', uid, 'fcmTokens', sanitizeTokenDocId(parsed.token))).catch(
      () => {}
    );
  } catch {
    // ignore
  }
}

function parseDeepLinkFromPushData(
  data?: Record<string, unknown>
): NotificationDeepLinkPayload {
  const d = data || {};
  const rawRoute = typeof d.route === 'string' ? d.route : '';
  const orderId = d.orderId ? Number(d.orderId) : undefined;
  const returnRequestId =
    typeof d.returnRequestId === 'string' && d.returnRequestId ? d.returnRequestId : undefined;
  const pickupTaskId =
    typeof d.pickupTaskId === 'string' && d.pickupTaskId ? d.pickupTaskId : undefined;

  const validRoutes: NotificationDeepLinkRoute[] = [
    'home',
    'order',
    'payment_retry',
    'returns',
    'coupons',
    'products',
    'profile',
    'security',
    'notification_settings',
    'seller_orders',
    'seller_returns',
    'seller_products',
    'seller_earnings',
    'seller_verification',
    'rider_active',
    'rider_pickups',
    'rider_earnings',
    'admin_orders',
    'admin_returns',
    'admin_sellers',
    'admin_riders',
    'admin_finance',
    'admin_products',
    'admin_announcements',
    'support',
  ];

  if (validRoutes.includes(rawRoute as NotificationDeepLinkRoute)) {
    return {
      route: rawRoute as NotificationDeepLinkRoute,
      orderId: Number.isFinite(orderId) ? orderId : undefined,
      returnRequestId,
      pickupTaskId,
      targetId: typeof d.targetId === 'string' || typeof d.targetId === 'number' ? d.targetId : orderId,
    };
  }

  if (pickupTaskId) {
    return { route: 'rider_pickups', pickupTaskId, returnRequestId, orderId };
  }
  if (returnRequestId) {
    return { route: 'returns', returnRequestId, orderId };
  }
  if (orderId && Number.isFinite(orderId)) {
    return { route: 'order', orderId, targetId: orderId };
  }
  return { route: 'home' };
}

export function getPushRegistrationStatus(): PushRegistrationStatus {
  return currentPushStatus;
}

/**
 * Initialize Firebase Cloud Messaging (FCM) via Capacitor PushNotifications on Android/iOS
 * or Firebase Web Messaging when supported, with graceful fallback to in-app feed on web preview.
 */
export async function initFcmPushNotifications(params: {
  role: NotificationRecipientRole;
  userId?: string | null;
  riderId?: string | null;
  promptPermission?: boolean;
}): Promise<PushRegistrationStatus> {
  // 1. Native Android / iOS via @capacitor/push-notifications
  if (Capacitor.isNativePlatform()) {
    try {
      let perm = await PushNotifications.checkPermissions();
      if (perm.receive === 'prompt' && params.promptPermission !== false) {
        perm = await PushNotifications.requestPermissions();
      }

      if (perm.receive !== 'granted') {
        currentPushStatus = {
          supported: true,
          mode: 'capacitor_fcm',
          permission: perm.receive === 'denied' ? 'denied' : 'prompt',
          token: null,
        };
        return currentPushStatus;
      }

      if (!pushListenersRegistered) {
        pushListenersRegistered = true;

        await PushNotifications.addListener('registration', (tokenObj: Token) => {
          const tokenStr = tokenObj?.value || '';
          if (tokenStr) {
            currentPushStatus = {
              supported: true,
              mode: 'capacitor_fcm',
              permission: 'granted',
              token: tokenStr,
              lastSyncedAt: new Date().toISOString(),
            };
            void saveFcmTokenToFirestore({
              token: tokenStr,
              role: params.role,
              userId: params.userId || auth.currentUser?.uid,
              riderId: params.riderId,
            });
          }
        });

        await PushNotifications.addListener('registrationError', (err) => {
          currentPushStatus = {
            ...currentPushStatus,
            supported: true,
            mode: 'capacitor_fcm',
            error: typeof err === 'object' ? JSON.stringify(err) : String(err),
          };
        });

        // Foreground FCM push handler -> show in-app banner & respect user preferences
        await PushNotifications.addListener(
          'pushNotificationReceived',
          (notification: PushNotificationSchema) => {
            const data = (notification.data || {}) as Record<string, unknown>;
            const deepLink = parseDeepLinkFromPushData(data);
            const rawType = typeof data.type === 'string' ? (data.type as AppNotificationType) : undefined;
            emitForegroundNotificationBanner({
              id: notification.id || `fcm_${Date.now()}`,
              title: notification.title || 'Smart Basket Alert',
              body: notification.body || '',
              type: rawType,
              urgent: data.urgent === 'true' || data.urgent === true,
              orderId: deepLink.orderId,
              returnRequestId: deepLink.returnRequestId,
              pickupTaskId: deepLink.pickupTaskId,
              deepLink: {
                route: deepLink.route,
                targetId: deepLink.targetId,
              },
            });
          }
        );

        // Background / quit-state notification tap -> deep-link directly to target screen
        await PushNotifications.addListener(
          'pushNotificationActionPerformed',
          (action: ActionPerformed) => {
            const data = (action.notification?.data || {}) as Record<string, unknown>;
            const deepLink = parseDeepLinkFromPushData(data);
            dispatchNotificationDeepLink(deepLink);
          }
        );
      }

      await PushNotifications.register();

      currentPushStatus = {
        ...currentPushStatus,
        supported: true,
        mode: 'capacitor_fcm',
        permission: 'granted',
      };
      return currentPushStatus;
    } catch (err) {
      currentPushStatus = {
        supported: false,
        mode: 'web_fallback',
        permission: 'unsupported',
        token: null,
        error: err instanceof Error ? err.message : 'Native push registration unavailable',
      };
      return currentPushStatus;
    }
  }

  // 2. Web browser / preview: attempt Firebase Web Messaging cleanly, with graceful fallback
  if (typeof window === 'undefined' || !('Notification' in window)) {
    currentPushStatus = {
      supported: false,
      mode: 'web_fallback',
      permission: 'unsupported',
      token: null,
    };
    return currentPushStatus;
  }

  const webPerm: PushRegistrationStatus['permission'] =
    window.Notification.permission === 'granted'
      ? 'granted'
      : window.Notification.permission === 'denied'
      ? 'denied'
      : 'prompt';

  try {
    const messagingMod = await import('firebase/messaging');
    const supported = await messagingMod.isSupported().catch(() => false);
    const vapidKey =
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        ?.VITE_FIREBASE_VAPID_KEY || '';

    if (supported && webPerm === 'granted' && vapidKey) {
      const messaging = messagingMod.getMessaging(app);
      const webToken = await messagingMod.getToken(messaging, { vapidKey }).catch(() => '');

      if (webToken) {
        await saveFcmTokenToFirestore({
          token: webToken,
          role: params.role,
          userId: params.userId || auth.currentUser?.uid,
          riderId: params.riderId,
        });

        messagingMod.onMessage(messaging, (payload) => {
          const data = (payload.data || {}) as Record<string, unknown>;
          const deepLink = parseDeepLinkFromPushData(data);
          emitForegroundNotificationBanner({
            id: `web_fcm_${Date.now()}`,
            title: payload.notification?.title || String(data.title || 'Smart Basket Alert'),
            body: payload.notification?.body || String(data.body || ''),
            type: typeof data.type === 'string' ? (data.type as AppNotificationType) : undefined,
            urgent: data.urgent === 'true',
            orderId: deepLink.orderId,
            returnRequestId: deepLink.returnRequestId,
            pickupTaskId: deepLink.pickupTaskId,
            deepLink: {
              route: deepLink.route,
              targetId: deepLink.targetId,
            },
          });
        });

        currentPushStatus = {
          supported: true,
          mode: 'web_fcm',
          permission: 'granted',
          token: webToken,
          lastSyncedAt: new Date().toISOString(),
        };
        return currentPushStatus;
      }
    }
  } catch {
    // Graceful fallback to live Firestore + in-app banner feed in preview/iframe environments
  }

  currentPushStatus = {
    supported: true,
    mode: 'web_fallback',
    permission: webPerm,
    token: null,
  };
  return currentPushStatus;
}
