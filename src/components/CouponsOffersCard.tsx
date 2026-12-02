import React, { useMemo, useState } from 'react';
import {
  CartEntry,
  Category,
  Order,
  PromoCode,
  evaluatePromoForCart,
  formatINR,
} from '../types';
import { AppLanguage, t } from '../utils/i18n';

interface CouponsOffersCardProps {
  /** Active, non-expired coupons loaded in real time from Firestore `coupons` */
  activeCoupons: PromoCode[];
  appliedCouponCode: string;
  appliedDiscountAmount: number;
  cartEntries: CartEntry[];
  subtotal: number;
  categories: Category[];
  userId?: string;
  userOrders: Order[];
  lang: AppLanguage;
  couponError: string;
  onClearCouponError: () => void;
  onApplyCoupon: (code: string, targetSubtotal?: number) => Promise<void> | void;
  onRemoveCoupon: () => void;
  onOpenAllModal?: () => void;
  /** Slight layout adjustments when rendered inside Checkout vs Cart */
  context: 'cart' | 'checkout';
}

export function formatCouponExpiryLabel(expiresAt?: string, lang: AppLanguage = 'en'): string {
  if (!expiresAt || !expiresAt.trim()) {
    return lang === 'hi' ? 'कोई समाप्ति तिथि नहीं' : 'No expiry';
  }
  const raw = expiresAt.trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T23:59:59`)
    : new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return `${lang === 'hi' ? 'मान्य:' : 'Valid till'} ${raw.slice(0, 10)}`;
  }
  const formatted = parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  return lang === 'hi' ? `समाप्ति: ${formatted}` : `Expires ${formatted}`;
}

export function formatCouponDiscountBadge(coupon: PromoCode, lang: AppLanguage = 'en'): string {
  if (coupon.discountType === 'percent') {
    if (lang === 'hi') {
      return `${coupon.discountValue}% छूट${
        coupon.maxDiscount ? ` (${formatINR(coupon.maxDiscount)} तक)` : ''
      }`;
    }
    return `${coupon.discountValue}% OFF${
      coupon.maxDiscount ? ` (up to ${formatINR(coupon.maxDiscount)})` : ''
    }`;
  }
  return lang === 'hi'
    ? `सीधे ${formatINR(coupon.discountValue)} छूट`
    : `Flat ${formatINR(coupon.discountValue)} OFF`;
}

export const CouponsOffersCard: React.FC<CouponsOffersCardProps> = ({
  activeCoupons,
  appliedCouponCode,
  appliedDiscountAmount,
  cartEntries,
  subtotal,
  categories,
  userId,
  userOrders,
  lang,
  couponError,
  onClearCouponError,
  onApplyCoupon,
  onRemoveCoupon,
  onOpenAllModal,
  context,
}) => {
  const [manualCode, setManualCode] = useState('');
  const [applyingCode, setApplyingCode] = useState<string | null>(null);
  const [showAllInline, setShowAllInline] = useState(false);

  const normalizedApplied = appliedCouponCode.trim().toUpperCase();
  const hasAppliedSavings = Boolean(normalizedApplied && appliedDiscountAmount > 0);

  const evaluatedOffers = useMemo(() => {
    return activeCoupons
      .map((coupon) => {
        const evaluation = evaluatePromoForCart({
          promo: coupon,
          cartEntries,
          subtotal,
          categories,
          userId,
          userOrders,
        });
        return { coupon, evaluation };
      })
      .sort((a, b) => {
        // Eligible offers with highest savings appear first
        if (a.evaluation.eligible !== b.evaluation.eligible) {
          return a.evaluation.eligible ? -1 : 1;
        }
        return b.evaluation.discount - a.evaluation.discount;
      });
  }, [activeCoupons, cartEntries, subtotal, categories, userId, userOrders]);

  const eligibleCount = useMemo(
    () => evaluatedOffers.filter((item) => item.evaluation.eligible).length,
    [evaluatedOffers]
  );

  const visibleLimit = showAllInline ? evaluatedOffers.length : 2;
  const visibleOffers = evaluatedOffers.slice(0, visibleLimit);

  const triggerApply = async (codeToApply: string) => {
    const clean = codeToApply.trim().toUpperCase();
    setApplyingCode(clean || '__manual__');
    try {
      await onApplyCoupon(clean, subtotal);
      if (clean && clean === manualCode.trim().toUpperCase()) {
        setManualCode('');
      }
    } finally {
      setApplyingCode(null);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await triggerApply(manualCode);
  };

  return (
    <section
      className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden"
      aria-label={lang === 'hi' ? 'कूपन और ऑफ़र' : 'Coupons and Offers'}
    >
      {/* Royal Blue Branded Header */}
      <div className="px-4 py-3 bg-[#2874F0] text-white flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-[#FFE500] text-slate-900 flex items-center justify-center shrink-0 shadow-xs">
            <i className="fa-solid fa-ticket text-xs"></i>
          </span>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-extrabold tracking-tight truncate">
              {lang === 'hi' ? 'कूपन और ऑफ़र' : 'Coupons & Offers'}
            </h2>
            <p className="text-[10px] sm:text-[11px] text-blue-100 truncate">
              {activeCoupons.length > 0
                ? lang === 'hi'
                  ? `${activeCoupons.length} सक्रिय ऑफ़र${
                      eligibleCount > 0 ? ` · ${eligibleCount} इस कार्ट के लिए योग्य` : ''
                    }`
                  : `${activeCoupons.length} active offer${activeCoupons.length === 1 ? '' : 's'}${
                      eligibleCount > 0 ? ` · ${eligibleCount} eligible now` : ''
                    }`
                : lang === 'hi'
                ? 'यदि आपके पास कूपन कोड है तो नीचे दर्ज करें'
                : 'Have a coupon code? Enter it below'}
            </p>
          </div>
        </div>

        {onOpenAllModal && activeCoupons.length > 2 && (
          <button
            type="button"
            onClick={() => {
              onClearCouponError();
              onOpenAllModal();
            }}
            className="px-2.5 py-1 rounded-md bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white transition shrink-0"
          >
            {lang === 'hi' ? 'सभी देखें' : 'View All'}
          </button>
        )}
      </div>

      <div className="p-3.5 sm:p-4 space-y-3">
        {/* Applied Coupon Summary Banner */}
        {hasAppliedSavings && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2.5 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-7 h-7 rounded-full bg-[#2E7D32] text-white flex items-center justify-center shrink-0">
                <i className="fa-solid fa-check text-xs"></i>
              </span>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-extrabold text-emerald-950 flex items-center gap-1.5 flex-wrap">
                  <span className="font-mono tracking-wide px-1.5 py-0.5 rounded bg-white border border-emerald-300 text-[#2E7D32] text-[11px]">
                    {normalizedApplied}
                  </span>
                  <span>{lang === 'hi' ? 'लागू हो गया!' : 'Applied!'}</span>
                </p>
                <p className="text-[11px] font-bold text-[#2E7D32] mt-0.5">
                  {lang === 'hi'
                    ? `इस ऑर्डर पर ${formatINR(appliedDiscountAmount)} की तुरंत छूट`
                    : `Instant savings of ${formatINR(appliedDiscountAmount)} on this order`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClearCouponError();
                onRemoveCoupon();
              }}
              className="px-2.5 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-extrabold transition shrink-0"
            >
              {t(lang, 'remove')}
            </button>
          </div>
        )}

        {/* Manual Coupon Entry Bar */}
        <form onSubmit={handleManualSubmit} className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <input
              type="text"
              value={manualCode}
              onChange={(e) => {
                setManualCode(e.target.value.toUpperCase());
                if (couponError) onClearCouponError();
              }}
              placeholder={
                lang === 'hi' ? 'कूपन कोड दर्ज करें' : 'Enter coupon code'
              }
              aria-label={lang === 'hi' ? 'कूपन कोड दर्ज करें' : 'Enter coupon code'}
              autoCapitalize="characters"
              spellCheck={false}
              className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-300 text-xs sm:text-sm font-bold uppercase tracking-wide text-slate-900 placeholder:normal-case placeholder:font-medium placeholder:tracking-normal placeholder:text-slate-400 focus:bg-white focus:border-[#2874F0] focus:ring-2 focus:ring-[#2874F0]/15 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={applyingCode !== null || cartEntries.length === 0}
            className="px-4 h-10 rounded-lg bg-[#2874F0] text-white text-xs font-extrabold hover:bg-[#1e60d5] disabled:opacity-50 disabled:cursor-not-allowed transition shrink-0 flex items-center gap-1.5"
          >
            {applyingCode !== null && applyingCode === (manualCode.trim().toUpperCase() || '__manual__') ? (
              <>
                <i className="fa-solid fa-spinner fa-spin text-[11px]"></i>
                <span>{lang === 'hi' ? 'जाँच...' : 'Checking'}</span>
              </>
            ) : (
              <span>{t(lang, 'apply')}</span>
            )}
          </button>
        </form>

        {/* Inline Validation Error Alert */}
        {couponError && (
          <div
            role="alert"
            className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 font-semibold flex items-start justify-between gap-2"
          >
            <div className="flex items-start gap-2 min-w-0">
              <i className="fa-solid fa-circle-exclamation text-rose-500 mt-0.5 shrink-0"></i>
              <span className="leading-snug">{couponError}</span>
            </div>
            <button
              type="button"
              onClick={onClearCouponError}
              aria-label="Dismiss coupon error"
              className="text-rose-400 hover:text-rose-600 shrink-0 px-0.5"
            >
              <i className="fa-solid fa-xmark text-xs"></i>
            </button>
          </div>
        )}

        {/* Active Firestore Offers List */}
        {evaluatedOffers.length === 0 ? (
          <div className="rounded-lg bg-slate-50 border border-dashed border-slate-200 px-3.5 py-3 text-center">
            <p className="text-xs font-semibold text-slate-500">
              {lang === 'hi'
                ? 'अभी कोई सक्रिय कूपन ऑफ़र उपलब्ध नहीं है।'
                : 'No active coupon offers available right now.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleOffers.map(({ coupon, evaluation }) => {
              const isApplied =
                normalizedApplied === coupon.code.toUpperCase() && evaluation.eligible;
              const isApplyingThis = applyingCode === coupon.code.toUpperCase();
              const catNames = (coupon.categoryIds || [])
                .map((id) => categories.find((cat) => cat.id === id)?.name)
                .filter((name): name is string => Boolean(name));

              return (
                <div
                  key={coupon.docId || coupon.code}
                  className={`rounded-xl border p-3 transition ${
                    isApplied
                      ? 'border-[#2E7D32] bg-emerald-50/45'
                      : evaluation.eligible
                      ? 'border-blue-200/90 bg-blue-50/25'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 space-y-1 flex-1">
                      {/* Code + Discount Summary */}
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-dashed border-[#2874F0] bg-[#FFE500]/35 font-mono text-xs font-extrabold text-[#1a4fb8] tracking-wider">
                          {coupon.code}
                        </span>
                        <span className="text-xs sm:text-sm font-extrabold text-slate-900">
                          {formatCouponDiscountBadge(coupon, lang)}
                        </span>
                      </div>

                      {/* Optional Offer Description */}
                      {coupon.description && (
                        <p className="text-[11px] text-slate-600 leading-snug">
                          {coupon.description}
                        </p>
                      )}

                      {/* Min Order + Expiry + Restrictions Metadata */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 pt-0.5">
                        <span className="inline-flex items-center gap-1 font-semibold">
                          <i className="fa-solid fa-bag-shopping text-[10px] text-[#2874F0]"></i>
                          <span>
                            {coupon.minOrderValue > 0
                              ? lang === 'hi'
                                ? `न्यूनतम ऑर्डर: ${formatINR(coupon.minOrderValue)}`
                                : `Min order: ${formatINR(coupon.minOrderValue)}`
                              : lang === 'hi'
                              ? 'कोई न्यूनतम ऑर्डर नहीं'
                              : 'No min order'}
                          </span>
                        </span>

                        <span className="inline-flex items-center gap-1 font-semibold">
                          <i className="fa-regular fa-calendar text-[10px] text-slate-500"></i>
                          <span>{formatCouponExpiryLabel(coupon.expiresAt, lang)}</span>
                        </span>

                        {catNames.length > 0 && (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#2874F0]">
                            <i className="fa-solid fa-tag text-[10px]"></i>
                            <span>{catNames.join(', ')}</span>
                          </span>
                        )}

                        {coupon.maxUsesPerUser ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                            <i className="fa-solid fa-user-check text-[10px]"></i>
                            <span>
                              {lang === 'hi'
                                ? `सीमा: ${coupon.maxUsesPerUser}/ग्राहक`
                                : `Limit ${coupon.maxUsesPerUser}/user`}
                            </span>
                          </span>
                        ) : null}
                      </div>

                      {/* Live Cart Eligibility / Savings Feedback */}
                      {cartEntries.length > 0 && (
                        evaluation.eligible ? (
                          <p className="text-[11px] font-extrabold text-[#2E7D32] flex items-center gap-1 pt-0.5">
                            <i className="fa-solid fa-sparkles text-[10px]"></i>
                            <span>
                              {isApplied
                                ? lang === 'hi'
                                  ? `लागू · ${formatINR(evaluation.discount)} की बचत`
                                  : `Applied · Saving ${formatINR(evaluation.discount)}`
                                : lang === 'hi'
                                ? `लागू करें और ${formatINR(evaluation.discount)} बचाएं`
                                : `Save ${formatINR(evaluation.discount)} on this ${context === 'checkout' ? 'order' : 'cart'}`}
                            </span>
                          </p>
                        ) : evaluation.reason ? (
                          <p className="text-[11px] font-semibold text-amber-800 flex items-start gap-1 pt-0.5">
                            <i className="fa-solid fa-circle-info text-[10px] mt-0.5 shrink-0"></i>
                            <span>{evaluation.reason}</span>
                          </p>
                        ) : null
                      )}
                    </div>

                    {/* Action Button */}
                    <div className="shrink-0 pt-0.5">
                      {isApplied ? (
                        <button
                          type="button"
                          onClick={() => {
                            onClearCouponError();
                            onRemoveCoupon();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 hover:bg-rose-100 text-xs font-extrabold transition"
                        >
                          {t(lang, 'remove')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={
                            applyingCode !== null ||
                            cartEntries.length === 0 ||
                            !evaluation.eligible
                          }
                          onClick={() => triggerApply(coupon.code)}
                          className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition shadow-2xs ${
                            evaluation.eligible && cartEntries.length > 0
                              ? 'bg-[#FFE500] text-slate-900 hover:bg-[#f5dc00] border border-amber-300/80'
                              : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          {isApplyingThis ? (
                            <i className="fa-solid fa-spinner fa-spin"></i>
                          ) : (
                            t(lang, 'apply')
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {evaluatedOffers.length > 2 && (
              <button
                type="button"
                onClick={() => setShowAllInline((prev) => !prev)}
                className="w-full py-2 rounded-lg border border-blue-200 bg-blue-50/50 hover:bg-blue-50 text-xs font-extrabold text-[#2874F0] flex items-center justify-center gap-1.5 transition"
              >
                <span>
                  {showAllInline
                    ? lang === 'hi'
                      ? 'कम ऑफ़र दिखाएं'
                      : 'Show fewer offers'
                    : lang === 'hi'
                    ? `सभी ${evaluatedOffers.length} ऑफ़र देखें`
                    : `Show all ${evaluatedOffers.length} available offers`}
                </span>
                <i
                  className={`fa-solid fa-chevron-down text-[10px] transition-transform ${
                    showAllInline ? 'rotate-180' : ''
                  }`}
                ></i>
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
