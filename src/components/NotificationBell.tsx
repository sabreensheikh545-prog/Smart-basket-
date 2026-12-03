import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCheck,
  Package,
  PackageCheck,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Store,
  Tag,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { AppNotification, PromoCode } from '../types';
import {
  markAllNotificationsReadFirestore,
  markNotificationReadFirestore,
} from '../services/firestoreService';
import {
  UnifiedNotificationPermission,
  getNotificationPermissionStatus,
  requestNotificationPermission,
  sendSystemNotification,
} from '../services/notificationService';
import { AppLanguage, t } from '../utils/i18n';

interface NotificationBellProps {
  notifications: AppNotification[];
  activePromos: PromoCode[];
  lang: AppLanguage;
  isSignedIn: boolean;
  onOpenOrder?: (orderId: number) => void;
  onOpenCoupons?: () => void;
  onOpenProducts?: () => void;
  onNotificationClick?: (item: AppNotification) => void;
  onMarkRead?: (item: AppNotification) => void;
  onMarkAllRead?: () => void;
  onNotify?: (text: string, type?: 'success' | 'error' | 'info') => void;
}

const READ_BROADCAST_STORAGE_KEY = 'sb_read_broadcast_ids_v1';

function loadReadBroadcastIds(): string[] {
  try {
    const raw = localStorage.getItem(READ_BROADCAST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export const NotificationBell: React.FC<NotificationBellProps> = ({
  notifications,
  activePromos,
  lang,
  isSignedIn,
  onOpenOrder,
  onOpenCoupons,
  onOpenProducts,
  onNotificationClick,
  onMarkRead,
  onMarkAllRead,
  onNotify,
}) => {
  const [open, setOpen] = useState(false);
  const [dismissedPromoIds, setDismissedPromoIds] = useState<string[]>([]);
  const [readBroadcastIds, setReadBroadcastIds] = useState<string[]>(() => loadReadBroadcastIds());
  const [pushPermission, setPushPermission] = useState<UnifiedNotificationPermission>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'prompt';
    return window.Notification.permission === 'granted'
      ? 'granted'
      : window.Notification.permission === 'denied'
      ? 'denied'
      : 'prompt';
  });

  useEffect(() => {
    let active = true;
    void getNotificationPermissionStatus().then((status) => {
      if (active) setPushPermission(status);
    });
    return () => {
      active = false;
    };
  }, [open]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const initialLoadedRef = useRef(false);

  const persistReadBroadcastIds = (nextIds: string[]) => {
    const unique = Array.from(new Set(nextIds)).slice(-100);
    setReadBroadcastIds(unique);
    try {
      localStorage.setItem(READ_BROADCAST_STORAGE_KEY, JSON.stringify(unique));
    } catch {
      // ignore storage quota errors
    }
  };

  // Merge Firestore notifications + live active promo offer alerts
  const combinedList = useMemo(() => {
    const readBroadcastSet = new Set(readBroadcastIds);
    const normalizedNotifs = notifications.map((n) =>
      n.userId === 'broadcast' && readBroadcastSet.has(n.id) ? { ...n, read: true } : n
    );

    const promoItems: AppNotification[] = activePromos
      .filter((p) => p.active && !dismissedPromoIds.includes(p.code))
      .slice(0, 3)
      .map((p) => ({
        id: `promo_${p.code}`,
        userId: 'broadcast',
        title:
          lang === 'hi'
            ? `ऑफ़र कोड ${p.code}: ${p.discountType === 'percent' ? `${p.discountValue}% छूट` : `₹${p.discountValue} छूट`}`
            : `Promo Offer ${p.code}: ${p.discountType === 'percent' ? `${p.discountValue}% OFF` : `₹${p.discountValue} OFF`}`,
        body:
          p.description ||
          (lang === 'hi'
            ? `₹${p.minOrderValue} से अधिक के ऑर्डर पर लागू करें`
            : `Valid on orders above ₹${p.minOrderValue}. Tap to view coupons.`),
        type: 'promo' as const,
        read: readBroadcastSet.has(`promo_${p.code}`),
        created_at: p.created_at || new Date().toISOString(),
      }));

    return [...normalizedNotifs, ...promoItems].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [notifications, activePromos, dismissedPromoIds, readBroadcastIds, lang]);

  const unreadCount = useMemo(
    () => combinedList.filter((n) => !n.read).length,
    [combinedList]
  );

  // Fire native Android / browser system notification when a fresh non-order Firestore alert arrives
  // (Order status & 4-digit Delivery OTP alerts are handled authoritatively with duplicate guards by notificationService)
  useEffect(() => {
    if (!initialLoadedRef.current) {
      notifications.forEach((n) => seenNotifIdsRef.current.add(n.id));
      initialLoadedRef.current = true;
      return;
    }
    const fresh = notifications.filter((n) => !n.read && !seenNotifIdsRef.current.has(n.id));
    fresh.forEach((n) => {
      seenNotifIdsRef.current.add(n.id);
      if (
        n.type === 'order_placed' ||
        n.type === 'out_for_delivery' ||
        n.type === 'delivered' ||
        n.type === 'order_update'
      ) {
        return;
      }
      void sendSystemNotification({
        title: n.title,
        body: n.body,
        tag: `sb-inbox-${n.id}`,
        orderId: n.orderId,
      });
    });
  }, [notifications]);

  // Close dropdown on outside click
  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  const handleEnablePush = async () => {
    const result = await requestNotificationPermission({ silentIfPromptedBefore: false });
    setPushPermission(result);
    if (result === 'granted') {
      onNotify?.('Order & Delivery OTP notifications enabled for Smart Basket!', 'success');
      void sendSystemNotification({
        title: 'Smart Basket Alerts Active',
        body: 'You will now receive live Order Status updates & 4-digit Delivery OTPs.',
        tag: 'sb-alerts-enabled',
      });
    } else if (result === 'denied') {
      onNotify?.('Notification permission is blocked in device/browser settings.', 'error');
    } else if (result === 'unsupported') {
      onNotify?.('System notifications are not supported on this device/browser.', 'info');
    }
  };

  const handleMarkAllRead = async () => {
    setDismissedPromoIds(activePromos.map((p) => p.code));
    const broadcastIds = combinedList
      .filter((n) => n.userId === 'broadcast')
      .map((n) => n.id);
    if (broadcastIds.length > 0) {
      persistReadBroadcastIds([...readBroadcastIds, ...broadcastIds]);
    }
    onMarkAllRead?.();
    await markAllNotificationsReadFirestore(notifications);
  };

  const handleItemClick = async (item: AppNotification) => {
    onMarkRead?.(item);
    if (item.userId === 'broadcast') {
      persistReadBroadcastIds([...readBroadcastIds, item.id]);
    } else if (item.docId && !item.read) {
      await markNotificationReadFirestore(item.docId);
    }
    if (onNotificationClick) {
      setOpen(false);
      onNotificationClick(item);
      return;
    }
    if (item.type === 'promo') {
      if (item.id.startsWith('promo_')) {
        setDismissedPromoIds((prev) => Array.from(new Set([...prev, item.id.replace('promo_', '')])));
      }
      setOpen(false);
      onOpenCoupons?.();
      return;
    }
    if (item.type === 'low_stock' && onOpenProducts) {
      setOpen(false);
      onOpenProducts();
      return;
    }
    if (item.orderId && onOpenOrder) {
      setOpen(false);
      onOpenOrder(item.orderId);
    }
  };

  const renderIcon = (type: AppNotification['type']) => {
    switch (type) {
      case 'delivery_assigned':
        return <Truck className="w-4 h-4 text-[#2874F0]" />;
      case 'ready_for_pickup':
        return <Package className="w-4 h-4 text-amber-600" />;
      case 'return_pickup':
        return <RotateCcw className="w-4 h-4 text-purple-600" />;
      case 'order_cancelled':
        return <XCircle className="w-4 h-4 text-rose-600" />;
      case 'out_for_delivery':
        return <Truck className="w-4 h-4 text-orange-600" />;
      case 'delivered':
        return <PackageCheck className="w-4 h-4 text-emerald-600" />;
      case 'low_stock':
        return <AlertTriangle className="w-4 h-4 text-amber-600" />;
      case 'seller_status':
        return <Store className="w-4 h-4 text-emerald-700" />;
      case 'promo':
        return <Tag className="w-4 h-4 text-[#2874F0]" />;
      case 'security':
        return <ShieldAlert className="w-4 h-4 text-rose-600" />;
      default:
        return <Sparkles className="w-4 h-4 text-[#2874F0]" />;
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={t(lang, 'notifications')}
        className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center text-white hover:bg-white/10 transition"
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute top-1 right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#FFE500] text-[#2874F0] text-[10px] font-extrabold flex items-center justify-center tabular-nums shadow-xs">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute right-2 left-2 sm:left-auto sm:right-0 top-[calc(3.5rem+var(--sb-safe-top))] sm:top-12 sm:w-96 bg-white rounded-2xl border border-slate-200 shadow-2xl z-50 overflow-hidden text-slate-900">
          <div className="px-4 py-3 bg-[#0F172A] text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#FFE500]" />
              <span className="text-xs sm:text-sm font-extrabold">
                {t(lang, 'notifications')}
              </span>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-[#2874F0] text-[10px] font-bold tabular-nums">
                  {unreadCount}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-[11px] font-bold text-[#FFE500] hover:underline inline-flex items-center gap-1"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  {t(lang, 'markAllRead')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 rounded hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Browser / WebView Push Notification Prompt Bar */}
          {pushPermission !== 'unsupported' && (
            <div className="px-4 py-2.5 bg-blue-50 border-b border-blue-100 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-700">
                {pushPermission === 'granted'
                  ? t(lang, 'pushEnabled')
                  : lang === 'hi'
                  ? 'ऑर्डर व ऑफ़र के लाइव पुश अलर्ट पाएं'
                  : 'Get instant order & delivery push alerts'}
              </span>
              {pushPermission !== 'granted' ? (
                <button
                  type="button"
                  onClick={handleEnablePush}
                  className="px-2.5 py-1 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-[11px] font-bold whitespace-nowrap transition"
                >
                  {t(lang, 'enablePush')}
                </button>
              ) : (
                <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                  Active
                </span>
              )}
            </div>
          )}

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {combinedList.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <Bell className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-bold text-slate-600">{t(lang, 'noNotifications')}</p>
                {!isSignedIn && (
                  <p className="text-[11px] text-slate-500">
                    {lang === 'hi'
                      ? 'ऑर्डर अपडेट देखने के लिए लॉगिन करें।'
                      : 'Sign in to receive live order & delivery updates.'}
                  </p>
                )}
              </div>
            ) : (
              combinedList.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleItemClick(item)}
                  className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition flex items-start gap-3 ${
                    !item.read ? 'bg-blue-50/40' : ''
                  }`}
                >
                  <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center shrink-0 mt-0.5">
                    {renderIcon(item.type)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-extrabold text-slate-900 leading-snug">
                        {item.title}
                      </p>
                      {!item.read && (
                        <span className="w-2 h-2 rounded-full bg-[#2874F0] shrink-0 mt-1" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                      {item.body}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {new Date(item.created_at).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
