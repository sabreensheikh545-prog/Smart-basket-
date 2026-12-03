import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCircle2,
  CreditCard,
  Lock,
  Megaphone,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NotificationPreferences,
  NotificationRecipientRole,
} from '../types';
import {
  PushRegistrationStatus,
  emitForegroundNotificationBanner,
  getCachedNotificationPreferences,
  getPushRegistrationStatus,
  initFcmPushNotifications,
  loadNotificationPreferences,
  saveNotificationPreferences,
} from '../services/pushNotificationService';
import {
  UnifiedNotificationPermission,
  getNotificationPermissionStatus,
  requestNotificationPermission,
} from '../services/notificationService';
import { AppLanguage } from '../utils/i18n';

interface NotificationSettingsPanelProps {
  role: Exclude<NotificationRecipientRole, 'all'>;
  scopeId?: string | null;
  riderId?: string | null;
  lang?: AppLanguage;
  onToast?: (text: string, type?: 'success' | 'error' | 'info') => void;
}

export const NotificationSettingsPanel: React.FC<NotificationSettingsPanelProps> = ({
  role,
  scopeId,
  riderId,
  lang = 'en',
  onToast,
}) => {
  const [prefs, setPrefs] = useState<NotificationPreferences>(() =>
    getCachedNotificationPreferences(scopeId)
  );
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [pushPerm, setPushPerm] = useState<UnifiedNotificationPermission>('prompt');
  const [pushStatus, setPushStatus] = useState<PushRegistrationStatus>(() =>
    getPushRegistrationStatus()
  );
  const [refreshingPush, setRefreshingPush] = useState(false);

  useEffect(() => {
    let active = true;
    void loadNotificationPreferences(scopeId).then((loaded) => {
      if (active) setPrefs(loaded);
    });
    void getNotificationPermissionStatus().then((status) => {
      if (active) setPushPerm(status);
    });
    setPushStatus(getPushRegistrationStatus());
    return () => {
      active = false;
    };
  }, [scopeId]);

  const handleToggle = async (
    key: Exclude<keyof NotificationPreferences, 'accountAndSecurity' | 'updatedAt'>
  ) => {
    const next: NotificationPreferences = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      ...prefs,
      [key]: !prefs[key],
      accountAndSecurity: true,
    };
    setPrefs(next);
    setSavingKey(key);
    try {
      const res = await saveNotificationPreferences(next, scopeId);
      setPrefs(res.preferences);
      onToast?.(
        lang === 'hi'
          ? 'नोटिफिकेशन सेटिंग्स सहेजी गईं।'
          : 'Notification preferences updated and synced.',
        'success'
      );
    } finally {
      setSavingKey(null);
    }
  };

  const handleSyncPush = async () => {
    setRefreshingPush(true);
    try {
      const perm = await requestNotificationPermission({ silentIfPromptedBefore: false });
      setPushPerm(perm);
      const status = await initFcmPushNotifications({
        role,
        userId: scopeId,
        riderId,
        promptPermission: true,
      });
      setPushStatus(status);
      if (perm === 'granted') {
        onToast?.(
          status.token
            ? 'FCM Push Notifications connected & device token synced!'
            : 'Push notifications active (using real-time in-app & local alert feed).',
          'success'
        );
      } else if (perm === 'denied') {
        onToast?.(
          'Notification permission is blocked. Enable it in browser or Android App Settings.',
          'error'
        );
      } else {
        onToast?.(
          'In-app real-time notifications are active in this preview environment.',
          'info'
        );
      }
    } finally {
      setRefreshingPush(false);
    }
  };

  const handleTestAlert = () => {
    emitForegroundNotificationBanner({
      id: `test_${Date.now()}`,
      title:
        role === 'rider'
          ? 'Urgent Delivery Alert Test'
          : role === 'admin'
          ? 'Admin Operations Alert Test'
          : role === 'seller'
          ? 'Seller Order Alert Test'
          : 'Smart Basket Alert Test',
      body: prefs.inAppSoundVibration
        ? 'Foreground banner, sound chime & vibration are working with your saved preferences.'
        : 'Foreground banner delivered silently (sound & vibration are muted in your preferences).',
      type: role === 'rider' ? 'delivery_assigned' : 'security',
      urgent: role === 'rider' && prefs.urgentDeliveryAlerts,
    });
  };

  const roleHeading =
    role === 'rider'
      ? 'Delivery Partner Alert Settings'
      : role === 'seller'
      ? 'Seller Notification Preferences'
      : role === 'admin'
      ? 'Admin Alert & Broadcast Preferences'
      : lang === 'hi'
      ? 'नोटिफिकेशन सेटिंग्स'
      : 'Notification Settings';

  const toggles: Array<{
    key: Exclude<keyof NotificationPreferences, 'accountAndSecurity' | 'updatedAt'>;
    label: string;
    desc: string;
    icon: React.ReactNode;
    visible?: boolean;
  }> = [
    {
      key: 'orderUpdates',
      label:
        role === 'rider'
          ? 'Delivery Tasks & Pickup Alerts'
          : role === 'seller'
          ? 'New Orders & Dispatch Updates'
          : role === 'admin'
          ? 'High-Value Order & Operations Alerts'
          : lang === 'hi'
          ? 'ऑर्डर अपडेट'
          : 'Order Updates',
      desc:
        role === 'rider'
          ? 'New task assignments, Ready-for-Pickup alerts, address edits, and mid-transit cancellations.'
          : role === 'seller'
          ? 'Instant alerts when shoppers place orders, cancel orders, or items drop to low stock.'
          : role === 'admin'
          ? 'Real-time alerts for high-value orders, seller/rider KYC onboarding, and flagged inventory.'
          : 'Order confirmation, packing, shipping, out-for-delivery, and doorstep delivery updates.',
      icon: <Package className="w-4 h-4 text-[#2874F0]" />,
    },
    {
      key: 'returnRefundAlerts',
      label:
        role === 'rider'
          ? 'Return Pickup Assignments'
          : lang === 'hi'
          ? 'रिटर्न और रिफंड अलर्ट'
          : 'Return & Refund Alerts',
      desc:
        role === 'rider'
          ? 'Instant alerts when approved customer returns are assigned to you for reverse pickup.'
          : role === 'admin'
          ? 'Escalated return disputes, QC alerts, and refund approval requests.'
          : 'Return approvals, pickup schedules, replacements, and refund settlement updates.',
      icon: <RotateCcw className="w-4 h-4 text-amber-600" />,
    },
    {
      key: 'paymentsPayouts',
      label:
        role === 'rider'
          ? 'Earnings & COD Settlement Reminders'
          : role === 'seller'
          ? 'Seller Payouts & Settlements'
          : role === 'admin'
          ? 'Failed Payments & Disputes'
          : lang === 'hi'
          ? 'पेमेंट और रिफंड अलर्ट'
          : 'Payments & Payouts',
      desc:
        role === 'rider'
          ? 'Per-delivery payout credits and reminders to deposit pending COD cash-in-hand.'
          : role === 'seller'
          ? 'Payout approvals, UTR settlement confirmations, and bank/UPI transfer updates.'
          : role === 'admin'
          ? 'Failed Razorpay transactions, webhook mismatches, and customer payment disputes.'
          : 'Payment receipts, failed Razorpay retry alerts, and Smart Coins wallet credits.',
      icon: <CreditCard className="w-4 h-4 text-emerald-600" />,
    },
    {
      key: 'promotionsAndOffers',
      label: lang === 'hi' ? 'ऑफ़र और प्रमोशन' : 'Promotional Offers & Announcements',
      desc: 'Flash sales, coupon campaigns, seasonal offers, and store-wide marketing announcements.',
      icon: <Megaphone className="w-4 h-4 text-purple-600" />,
    },
    {
      key: 'inAppSoundVibration',
      label: lang === 'hi' ? 'इन-ऐप साउंड और वाइब्रेशन' : 'In-App Sound & Vibration',
      desc: 'Play an alert chime and subtle haptic vibration when foreground alerts arrive.',
      icon: prefs.inAppSoundVibration ? (
        <Volume2 className="w-4 h-4 text-[#2874F0]" />
      ) : (
        <VolumeX className="w-4 h-4 text-slate-400" />
      ),
    },
    {
      key: 'urgentDeliveryAlerts',
      label: 'Urgent Incoming Task Ring & Vibration',
      desc: 'Priority triple-chime alert for newly assigned deliveries, Ready-for-Pickup, and reverse pickups.',
      icon: <Zap className="w-4 h-4 text-orange-600" />,
      visible: role === 'rider',
    },
  ];

  const pushModeLabel =
    pushStatus.mode === 'capacitor_fcm'
      ? 'Android / Native FCM Push'
      : pushStatus.mode === 'web_fcm'
      ? 'Web FCM Push'
      : 'Real-Time In-App & Browser Feed';

  return (
    <div
      id="notification-settings-panel"
      className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
            <BellRing className="w-4 h-4 text-[#2874F0]" />
            <span>{roleHeading}</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Control which alerts trigger push banners, sounds, and notifications on your device.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleTestAlert}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 transition inline-flex items-center gap-1"
          >
            <Bell className="w-3.5 h-3.5 text-[#2874F0]" />
            <span>Test Alert</span>
          </button>
        </div>
      </div>

      {/* FCM & Device Push Channel Status */}
      <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#2874F0] text-white flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-xs font-extrabold text-slate-900">{pushModeLabel}</p>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                  pushPerm === 'granted'
                    ? 'bg-emerald-100 text-emerald-700'
                    : pushPerm === 'denied'
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {pushPerm === 'granted'
                  ? 'Connected'
                  : pushPerm === 'denied'
                  ? 'Blocked'
                  : 'In-App Ready'}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {pushStatus.token
                ? `Device token synced to profile (${pushStatus.token.slice(0, 12)}…)`
                : pushPerm === 'granted'
                ? 'Live push notifications and real-time in-app alerts are active for this device.'
                : 'Enable device push permission for background & lock-screen delivery alerts.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={refreshingPush}
          onClick={handleSyncPush}
          className="px-3 py-2 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshingPush ? 'animate-spin' : ''}`} />
          <span>{pushPerm === 'granted' ? 'Sync Token' : 'Enable Push'}</span>
        </button>
      </div>

      {/* Granular Category Toggles */}
      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
        {toggles
          .filter((item) => item.visible !== false)
          .map((item) => {
            const enabled = Boolean(prefs[item.key]);
            return (
              <div
                key={item.key}
                className="px-3.5 py-3 bg-white flex items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0 mt-0.5">
                    {item.icon}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-slate-900">{item.label}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  disabled={savingKey === item.key}
                  onClick={() => handleToggle(item.key)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none ${
                    enabled ? 'bg-[#2874F0]' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition ${
                      enabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            );
          })}

        {/* Always-Active Critical Security / Transactional Row */}
        <div className="px-3.5 py-3 bg-slate-50/80 flex items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0 mt-0.5">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <p className="text-xs sm:text-sm font-bold text-slate-900">
                  Critical Security, OTP &amp; Account Alerts
                </p>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                  <Lock className="w-2.5 h-2.5" />
                  Always Active
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                4-digit Delivery OTPs, login verification, KYC status decisions, and fraud protection alerts remain active for account safety.
              </p>
            </div>
          </div>
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
        </div>
      </div>
    </div>
  );
};
