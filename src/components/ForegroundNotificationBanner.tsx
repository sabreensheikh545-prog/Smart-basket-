import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Package,
  RotateCcw,
  ShieldAlert,
  Truck,
  X,
  Zap,
} from 'lucide-react';
import {
  ForegroundNotificationPayload,
  dispatchNotificationDeepLink,
  subscribeForegroundNotificationBanner,
} from '../services/pushNotificationService';

export const ForegroundNotificationBanner: React.FC = () => {
  const [banner, setBanner] = useState<ForegroundNotificationPayload | null>(null);

  useEffect(() => {
    let dismissTimer: number | undefined;

    const unsub = subscribeForegroundNotificationBanner((payload) => {
      setBanner(payload);
      if (dismissTimer) window.clearTimeout(dismissTimer);
      dismissTimer = window.setTimeout(
        () => setBanner(null),
        payload.urgent ? 8000 : 5500
      );
    });

    return () => {
      unsub();
      if (dismissTimer) window.clearTimeout(dismissTimer);
    };
  }, []);

  if (!banner) return null;

  const isUrgent = Boolean(banner.urgent);
  const isDanger =
    banner.type === 'payment_failed' ||
    banner.type === 'order_cancelled' ||
    banner.type === 'admin_payment_issue' ||
    banner.type === 'security';

  const renderIcon = () => {
    if (isUrgent) return <Zap className="w-4 h-4 text-[#FFE500]" />;
    if (isDanger) return <ShieldAlert className="w-4 h-4 text-rose-300" />;
    if (banner.type === 'return_pickup' || banner.type === 'return_update') {
      return <RotateCcw className="w-4 h-4 text-amber-300" />;
    }
    if (banner.type === 'out_for_delivery' || banner.type === 'delivery_assigned') {
      return <Truck className="w-4 h-4 text-[#FFE500]" />;
    }
    if (banner.type === 'low_stock' || banner.type === 'admin_low_stock') {
      return <AlertTriangle className="w-4 h-4 text-amber-300" />;
    }
    if (banner.type === 'order_placed' || banner.type === 'ready_for_pickup') {
      return <Package className="w-4 h-4 text-[#FFE500]" />;
    }
    return <BellRing className="w-4 h-4 text-[#FFE500]" />;
  };

  const handleAction = () => {
    if (banner.deepLink) {
      dispatchNotificationDeepLink({
        route: banner.deepLink.route,
        targetId: banner.deepLink.targetId,
        orderId: banner.orderId,
        returnRequestId: banner.returnRequestId,
        pickupTaskId: banner.pickupTaskId,
      });
    } else if (banner.orderId) {
      dispatchNotificationDeepLink({
        route: 'order',
        orderId: banner.orderId,
        targetId: banner.orderId,
      });
    }
    setBanner(null);
  };

  const hasAction = Boolean(banner.deepLink || banner.orderId || banner.returnRequestId || banner.pickupTaskId);

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-3 right-3 sm:left-auto sm:right-4 top-[calc(0.75rem+var(--sb-safe-top))] z-[120] sm:max-w-sm"
    >
      <div
        className={`rounded-2xl shadow-2xl border overflow-hidden backdrop-blur-md transition ${
          isDanger
            ? 'bg-rose-950/95 border-rose-500/50 text-white'
            : isUrgent
            ? 'bg-[#0F172A]/95 border-amber-400/70 text-white'
            : 'bg-[#0F172A]/95 border-blue-400/40 text-white'
        }`}
      >
        <div
          className={`h-1 w-full ${
            isDanger ? 'bg-rose-500' : isUrgent ? 'bg-[#FFE500]' : 'bg-[#2874F0]'
          }`}
        />
        <div className="p-3.5 flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              isDanger ? 'bg-rose-500/20' : isUrgent ? 'bg-amber-500/20' : 'bg-[#2874F0]/30'
            }`}
          >
            {renderIcon()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-extrabold leading-snug text-white">{banner.title}</p>
              <button
                type="button"
                onClick={() => setBanner(null)}
                aria-label="Dismiss notification"
                className="p-0.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[11px] text-slate-200 mt-0.5 leading-relaxed line-clamp-2">
              {banner.body}
            </p>
            {hasAction && (
              <button
                type="button"
                onClick={handleAction}
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-extrabold text-[#FFE500] hover:underline"
              >
                <span>{banner.deepLink?.label || 'Open Details'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
