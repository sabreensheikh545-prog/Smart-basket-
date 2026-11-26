import React from 'react';
import { SMART_BASKET_PLUS_REQUIRED_ORDERS } from '../types';
import { AppLanguage, t } from '../utils/i18n';

interface BadgeProps {
  size?: 'sm' | 'md';
  lang?: AppLanguage;
}

export const SmartBasketPlusBadge: React.FC<BadgeProps> = ({ size = 'sm', lang = 'en' }) => {
  const isMd = size === 'md';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#1D5FD1] to-[#2874F0] text-[#FFE500] border border-[#FFE500]/50 font-extrabold tracking-wide shadow-2xs shrink-0 ${
        isMd ? 'px-2.5 py-1 text-[11px]' : 'px-2 py-0.5 text-[10px]'
      }`}
    >
      <i className={`fa-solid fa-crown ${isMd ? 'text-[10px]' : 'text-[9px]'}`}></i>
      <span>{t(lang, 'smartBasketPlus')}</span>
    </span>
  );
};

interface CardProps {
  deliveredOrdersCount: number;
  lang?: AppLanguage;
  onShopNow?: () => void;
}

export const SmartBasketPlusCard: React.FC<CardProps> = ({
  deliveredOrdersCount,
  lang = 'en',
  onShopNow,
}) => {
  const required = SMART_BASKET_PLUS_REQUIRED_ORDERS;
  const isUnlocked = deliveredOrdersCount >= required;
  const clampedCount = Math.min(required, Math.max(0, deliveredOrdersCount));
  const remaining = Math.max(0, required - deliveredOrdersCount);
  const progressPct = Math.round((clampedCount / required) * 100);

  if (isUnlocked) {
    return (
      <section className="rounded-xl overflow-hidden border border-[#2874F0]/30 bg-gradient-to-br from-[#1649A8] via-[#2874F0] to-[#1D5FD1] text-white shadow-xs">
        <div className="p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-[#FFE500] text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
                <i className="fa-solid fa-crown text-lg"></i>
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm sm:text-base font-extrabold text-white">
                    {t(lang, 'smartBasketPlus')}
                  </h2>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFE500]/20 border border-[#FFE500]/50 text-[#FFE500] text-[10px] font-extrabold uppercase tracking-wide">
                    <i className="fa-solid fa-circle-check text-[9px]"></i>
                    <span>{lang === 'hi' ? 'अनलॉक्ड' : 'Unlocked'}</span>
                  </span>
                </div>
                <p className="text-xs text-blue-100 mt-0.5 tabular-nums">
                  {lang === 'hi'
                    ? `${deliveredOrdersCount} डिलीवर ऑर्डर पूरे · सत्यापित प्लस सदस्य`
                    : `${deliveredOrdersCount} delivered orders completed · Verified Plus Member`}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
            <div className="rounded-lg bg-white/10 border border-white/15 px-3 py-2 flex items-center gap-2">
              <i className="fa-solid fa-bolt text-[#FFE500] text-xs shrink-0"></i>
              <span className="text-[11px] font-bold text-white leading-tight">
                {lang === 'hi' ? 'प्राथमिकता सहायता' : 'Priority Support'}
              </span>
            </div>
            <div className="rounded-lg bg-white/10 border border-white/15 px-3 py-2 flex items-center gap-2">
              <i className="fa-solid fa-coins text-[#FFE500] text-xs shrink-0"></i>
              <span className="text-[11px] font-bold text-white leading-tight">
                {lang === 'hi' ? 'स्मार्ट कॉइन्स रिवॉर्ड्स' : 'Smart Coins Rewards'}
              </span>
            </div>
            <div className="rounded-lg bg-white/10 border border-white/15 px-3 py-2 flex items-center gap-2">
              <i className="fa-solid fa-star text-[#FFE500] text-xs shrink-0"></i>
              <span className="text-[11px] font-bold text-white leading-tight">
                {lang === 'hi' ? 'एक्सक्लूसिव प्लस बैज' : 'Exclusive Plus Badge'}
              </span>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="bg-white rounded-xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
            <i className="fa-solid fa-crown text-base"></i>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-extrabold text-slate-900">
                {t(lang, 'smartBasketPlus')}
              </h2>
              <span className="text-[11px] font-extrabold text-[#2874F0] tabular-nums">
                {clampedCount}/{required} {lang === 'hi' ? 'डिलीवर' : 'Delivered'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'hi'
                ? `स्मार्ट बास्केट प्लस बैज अनलॉक करने के लिए ${remaining} और डिलीवर ऑर्डर पूरे करें`
                : `Complete ${remaining} more delivered ${remaining === 1 ? 'order' : 'orders'} to unlock your Smart Basket Plus badge`}
            </p>
          </div>
        </div>

        {onShopNow && (
          <button
            type="button"
            onClick={onShopNow}
            className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2874F0] text-xs font-bold shrink-0 whitespace-nowrap transition"
          >
            {t(lang, 'shopNow')}
          </button>
        )}
      </div>

      {/* Progress Bar & 3-Order Milestone Steps */}
      <div className="space-y-2">
        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#2874F0] to-[#FFC200] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="grid grid-cols-3 gap-2">
          {[1, 2, 3].map((step) => {
            const done = deliveredOrdersCount >= step;
            return (
              <div
                key={step}
                className={`rounded-lg border px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] font-bold ${
                  done
                    ? 'bg-emerald-50 border-emerald-200 text-[#2E7D32]'
                    : 'bg-slate-50 border-slate-200/80 text-slate-500'
                }`}
              >
                <i
                  className={`fa-solid ${
                    done ? 'fa-circle-check text-[#2E7D32]' : 'fa-circle text-slate-300'
                  } text-[10px] shrink-0`}
                ></i>
                <span className="truncate">
                  {lang === 'hi' ? `ऑर्डर ${step}` : `Order ${step}`}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
