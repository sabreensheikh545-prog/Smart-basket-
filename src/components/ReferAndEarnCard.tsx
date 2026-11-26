import React, { useMemo, useState } from 'react';
import {
  REFERRAL_BONUS_COINS,
  User,
  WalletTransaction,
  formatINR,
  generateUserReferralCode,
  normalizeReferralCode,
} from '../types';
import { AppLanguage, t } from '../utils/i18n';

interface Props {
  user: User;
  transactions: WalletTransaction[];
  deliveredOrdersCount: number;
  onApplyReferralCode: (code: string) => Promise<{ success: boolean; message: string }>;
  onCopySuccess?: (message: string) => void;
  lang?: AppLanguage;
}

export const ReferAndEarnCard: React.FC<Props> = ({
  user,
  transactions,
  deliveredOrdersCount,
  onApplyReferralCode,
  onCopySuccess,
  lang = 'en',
}) => {
  const [referralInput, setReferralInput] = useState('');
  const [applying, setApplying] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const referralCode = normalizeReferralCode(
    user.referralCode || generateUserReferralCode(user)
  );

  // Reconcile live Firestore referral stats with wallet transaction ledger
  const referralStats = useMemo(() => {
    const referralTxs = transactions.filter(
      (tx) => tx.type === 'referral_bonus' && tx.coins > 0
    );
    const txTotalCoins = referralTxs.reduce((sum, tx) => sum + tx.coins, 0);
    const friendRewardTxs = referralTxs.filter(
      (tx) =>
        (tx.docId && tx.docId.startsWith('ref_referrer_')) ||
        /joined using your code|first order .* delivered/i.test(tx.description)
    );
    const friendsRewarded = Math.max(
      Number(user.referralCount || 0),
      friendRewardTxs.length
    );
    const coinsEarned = Math.max(
      Number(user.referralCoinsEarned || 0),
      txTotalCoins
    );
    return { friendsRewarded, coinsEarned };
  }, [transactions, user.referralCount, user.referralCoinsEarned]);

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(referralCode).catch(() => {});
    setCopiedCode(true);
    onCopySuccess?.(
      lang === 'hi'
        ? `रेफ़रल कोड ${referralCode} कॉपी हो गया!`
        : `Referral code ${referralCode} copied!`
    );
    window.setTimeout(() => setCopiedCode(false), 2000);
  };

  const shareMessage =
    lang === 'hi'
      ? `Smart Basket पर खरीदारी करें और अपने पहले डिलीवर ऑर्डर पर +${REFERRAL_BONUS_COINS} स्मार्ट कॉइन्स (${formatINR(REFERRAL_BONUS_COINS)}) पाएं! अकाउंट में मेरा रेफ़रल कोड इस्तेमाल करें: ${referralCode}`
      : `Shop on Smart Basket and earn +${REFERRAL_BONUS_COINS} Smart Coins (${formatINR(REFERRAL_BONUS_COINS)}) on your first delivered order! Apply my referral code in Account: ${referralCode}`;

  const whatsAppReferralUrl = `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Smart Basket — Refer & Earn',
          text: shareMessage,
        });
        return;
      } catch {
        // User cancelled or share unsupported — fall back to copy
      }
    }
    handleCopyCode();
  };

  const handleApplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = referralInput.trim();
    if (!trimmed || applying) return;
    setApplying(true);
    setStatusFeedback(null);
    try {
      const res = await onApplyReferralCode(trimmed);
      setStatusFeedback({
        type: res.success ? 'success' : 'error',
        text: res.message,
      });
      if (res.success) {
        setReferralInput('');
      }
    } finally {
      setApplying(false);
    }
  };

  const isLinkedReferralPending =
    Boolean(user.referredBy) && user.referralRewardCredited === false;
  const isLinkedReferralCredited =
    Boolean(user.referredBy) && user.referralRewardCredited !== false;

  return (
    <section
      id="account-refer-earn-section"
      className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3.5 bg-gradient-to-r from-emerald-600 to-[#2E7D32] text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
            <i className="fa-solid fa-gift text-lg"></i>
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-white">
              {t(lang, 'referAndEarn')}
            </h2>
            <p className="text-[11px] sm:text-xs text-emerald-50">
              {lang === 'hi'
                ? `दोस्त के पहले डिलीवर ऑर्डर पर दोनों को +${REFERRAL_BONUS_COINS} स्मार्ट कॉइन्स`
                : `Earn +${REFERRAL_BONUS_COINS} Smart Coins each on your friend's first delivered order`}
            </p>
          </div>
        </div>
        <div className="px-2.5 py-1 rounded-lg bg-white/15 border border-white/25 text-right shrink-0">
          <p className="text-xs font-extrabold font-mono tabular-nums text-white">
            +{REFERRAL_BONUS_COINS} {lang === 'hi' ? 'कॉइन्स' : 'Coins'}
          </p>
          <p className="text-[10px] text-emerald-100">
            {lang === 'hi' ? 'प्रति रेफ़रल' : 'per referral'}
          </p>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Unique SB-... Code + Copy / Share Controls */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-extrabold text-slate-900">
              {lang === 'hi' ? 'आपका यूनिक रेफ़रल कोड' : 'Your Unique Referral Code'}
            </p>
            <span className="text-[10px] font-bold text-[#2E7D32] uppercase tracking-wide">
              {lang === 'hi'
                ? `दोनों को ${formatINR(REFERRAL_BONUS_COINS)}`
                : `Both Get ${formatINR(REFERRAL_BONUS_COINS)}`}
            </span>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <div className="flex-1 min-w-[160px] h-10 px-3.5 rounded-lg bg-white border-2 border-dashed border-[#2874F0]/60 flex items-center justify-between font-mono text-sm sm:text-base font-extrabold text-[#2874F0] tracking-wider">
              <span>{referralCode}</span>
              <i className="fa-solid fa-ticket text-xs text-[#2874F0]/60"></i>
            </div>

            <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
              <button
                type="button"
                onClick={handleCopyCode}
                className={`flex-1 sm:flex-none h-10 px-3.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
                  copiedCode
                    ? 'bg-[#2E7D32] text-white'
                    : 'bg-[#2874F0] hover:bg-[#1e60d5] text-white'
                }`}
              >
                <i className={`fa-solid ${copiedCode ? 'fa-check' : 'fa-copy'}`}></i>
                <span>{copiedCode ? t(lang, 'copied') : t(lang, 'copy')}</span>
              </button>

              <a
                href={whatsAppReferralUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Share referral code on WhatsApp"
                className="flex-1 sm:flex-none h-10 px-3.5 rounded-lg bg-[#25D366] hover:bg-[#1fb857] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
              >
                <i className="fa-brands fa-whatsapp text-sm"></i>
                <span>{lang === 'hi' ? 'व्हाट्सएप' : 'WhatsApp'}</span>
              </a>

              <button
                type="button"
                onClick={handleNativeShare}
                aria-label="Share referral code"
                className="h-10 w-10 rounded-lg bg-white border border-slate-200 hover:border-[#2874F0] text-slate-700 hover:text-[#2874F0] inline-flex items-center justify-center shrink-0 transition"
              >
                <i className="fa-solid fa-share-nodes text-xs"></i>
              </button>
            </div>
          </div>

          {/* 3-Step How It Works */}
          <div className="pt-1.5 grid grid-cols-3 gap-2">
            <div className="rounded-lg bg-white border border-slate-200/80 px-2.5 py-2 text-center">
              <span className="inline-flex w-5 h-5 rounded-full bg-blue-50 text-[#2874F0] text-[10px] font-extrabold items-center justify-center mb-1">
                1
              </span>
              <p className="text-[11px] font-bold text-slate-800 leading-tight">
                {lang === 'hi' ? 'SB- कोड शेयर करें' : 'Share SB- Code'}
              </p>
            </div>
            <div className="rounded-lg bg-white border border-slate-200/80 px-2.5 py-2 text-center">
              <span className="inline-flex w-5 h-5 rounded-full bg-blue-50 text-[#2874F0] text-[10px] font-extrabold items-center justify-center mb-1">
                2
              </span>
              <p className="text-[11px] font-bold text-slate-800 leading-tight">
                {lang === 'hi' ? 'दोस्त का पहला ऑर्डर' : "Friend's 1st Delivery"}
              </p>
            </div>
            <div className="rounded-lg bg-white border border-slate-200/80 px-2.5 py-2 text-center">
              <span className="inline-flex w-5 h-5 rounded-full bg-emerald-50 text-[#2E7D32] text-[10px] font-extrabold items-center justify-center mb-1">
                3
              </span>
              <p className="text-[11px] font-bold text-slate-800 leading-tight">
                {lang === 'hi'
                  ? `+${REFERRAL_BONUS_COINS} कॉइन्स पाएं`
                  : `+${REFERRAL_BONUS_COINS} Smart Coins`}
              </p>
            </div>
          </div>
        </div>

        {/* Live Referral Stats Strip */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-600">
              {lang === 'hi' ? 'सफल रेफ़रल' : 'Friends Rewarded'}
            </span>
            <span className="text-sm font-extrabold font-mono text-slate-900 tabular-nums">
              {referralStats.friendsRewarded}
            </span>
          </div>
          <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-600">
              {lang === 'hi' ? 'रेफ़रल कॉइन्स' : 'Referral Coins'}
            </span>
            <span className="text-sm font-extrabold font-mono text-[#2E7D32] tabular-nums">
              +{referralStats.coinsEarned}
            </span>
          </div>
        </div>

        {/* Apply a Friend's Referral Code Box */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
          <p className="text-xs font-extrabold text-slate-900">
            {lang === 'hi' ? 'क्या आपके पास दोस्त का रेफ़रल कोड है?' : "Have a Friend's Referral Code?"}
          </p>

          {isLinkedReferralCredited ? (
            <div className="px-3 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-start gap-2 text-xs font-bold text-[#2E7D32]">
              <i className="fa-solid fa-circle-check mt-0.5 shrink-0"></i>
              <span>
                {lang === 'hi'
                  ? `कोड ${user.referredBy} लागू — पहले डिलीवर ऑर्डर पर +${REFERRAL_BONUS_COINS} स्मार्ट कॉइन्स क्रेडिट हो गए!`
                  : `Code ${user.referredBy} rewarded — +${REFERRAL_BONUS_COINS} Smart Coins credited on your first delivered order!`}
              </span>
            </div>
          ) : isLinkedReferralPending ? (
            <div className="px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs font-semibold text-amber-900">
              <i className="fa-solid fa-clock text-amber-600 mt-0.5 shrink-0"></i>
              <span>
                {lang === 'hi'
                  ? `कोड ${user.referredBy} लिंक है! आपका पहला ऑर्डर डिलीवर होते ही आपको और ${user.referredByName || 'आपके दोस्त'} को +${REFERRAL_BONUS_COINS} स्मार्ट कॉइन्स मिल जाएंगे।`
                  : `Code ${user.referredBy} is linked! As soon as your first order is delivered, +${REFERRAL_BONUS_COINS} Smart Coins will be credited to both you and ${user.referredByName || 'your friend'}.`}
              </span>
            </div>
          ) : deliveredOrdersCount > 0 ? (
            <p className="text-xs text-slate-600 leading-relaxed">
              {lang === 'hi'
                ? 'रेफ़रल कोड केवल पहले डिलीवर ऑर्डर से पहले लागू किया जा सकता है। अब अपना ऊपर दिया गया SB- कोड दोस्तों के साथ शेयर करके स्मार्ट कॉइन्स कमाएं!'
                : 'Referral codes apply before your first delivered order. Share your own SB- code above with friends to earn Smart Coins on their first delivery!'}
            </p>
          ) : (
            <form onSubmit={handleApplySubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={referralInput}
                onChange={(e) =>
                  setReferralInput(
                    e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 14)
                  )
                }
                placeholder={
                  lang === 'hi' ? 'कोड दर्ज करें (जैसे SB-RAJ1029)' : 'Enter code (e.g. SB-RAJ1029)'
                }
                className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-white border border-slate-300 text-xs font-mono font-bold uppercase text-slate-900 focus:border-[#2874F0] focus:outline-none"
              />
              <button
                type="submit"
                disabled={applying || referralInput.trim().length < 5}
                className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-45 shrink-0 transition"
              >
                {applying
                  ? lang === 'hi'
                    ? 'लिंक हो रहा...'
                    : 'Linking...'
                  : lang === 'hi'
                  ? 'कोड लागू करें'
                  : 'Apply Code'}
              </button>
            </form>
          )}

          {statusFeedback && (
            <p
              className={`text-[11px] font-semibold ${
                statusFeedback.type === 'success' ? 'text-[#2E7D32]' : 'text-rose-600'
              }`}
            >
              {statusFeedback.text}
            </p>
          )}
        </div>
      </div>
    </section>
  );
};
