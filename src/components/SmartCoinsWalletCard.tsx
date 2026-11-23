import React, { useState } from 'react';
import {
  User,
  WalletTransaction,
  formatINR,
  generateUserReferralCode,
} from '../types';
import { AppLanguage, t } from '../utils/i18n';

interface Props {
  user: User;
  transactions: WalletTransaction[];
  onApplyReferralCode: (code: string) => Promise<{ success: boolean; message: string }>;
  onCopySuccess?: (message: string) => void;
  lang?: AppLanguage;
}

export const SmartCoinsWalletCard: React.FC<Props> = ({
  user,
  transactions,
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
  const [showAllLedger, setShowAllLedger] = useState(false);

  const coinBalance = Math.max(0, Math.floor(Number(user.smartCoinsBalance || 0)));
  const referralCode = (user.referralCode || generateUserReferralCode(user)).toUpperCase();

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(referralCode).catch(() => {});
    setCopiedCode(true);
    onCopySuccess?.(`Referral code ${referralCode} copied!`);
    window.setTimeout(() => setCopiedCode(false), 2000);
  };

  const whatsAppReferralUrl = `https://wa.me/?text=${encodeURIComponent(
    `Shop on Smart Basket and get +50 Smart Coins (₹50 off) instantly! Use my referral code: *${referralCode}* in the Smart Basket Account Wallet.`
  )}`;

  const handleClaimReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = referralInput.trim().toUpperCase();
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

  const visibleTransactions = showAllLedger ? transactions : transactions.slice(0, 5);

  return (
    <section className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
      {/* Header Banner */}
      <div className="px-4 py-3.5 bg-gradient-to-r from-[#2874F0] to-[#1a56c4] text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
            <i className="fa-solid fa-coins text-lg"></i>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-100">
              {lang === 'hi' ? 'स्मार्ट कॉइन्स और रिवॉर्ड्स वॉलेट' : 'Smart Coins & Rewards Wallet'}
            </p>
            <div className="flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums">
                {coinBalance.toLocaleString('en-IN')} {lang === 'hi' ? 'कॉइन्स' : 'Coins'}
              </span>
              <span className="text-xs font-semibold text-blue-100 tabular-nums">
                (= {formatINR(coinBalance)} {lang === 'hi' ? 'मूल्य' : 'Value'})
              </span>
            </div>
          </div>
        </div>
        <div className="text-right text-[11px] text-blue-100 leading-snug">
          <p className="font-bold text-white">
            {lang === 'hi' ? '1 स्मार्ट कॉइन = ₹1' : '1 Smart Coin = ₹1'}
          </p>
          <p>
            {lang === 'hi'
              ? 'हर डिलीवर ऑर्डर पर ऑटो-कमाई · चेकआउट पर 20% तक उपयोग करें'
              : 'Auto-earned on every delivered order · Use up to 20% at Checkout'}
          </p>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Referral Program Share + Claim Grid */}
        <div className="grid sm:grid-cols-2 gap-3">
          {/* Your Referral Code */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-slate-900">
                {lang === 'hi' ? 'रेफ़र करें और +50 स्मार्ट कॉइन्स पाएं' : 'Refer & Earn +50 Smart Coins'}
              </p>
              <span className="text-[10px] font-bold text-[#2E7D32] uppercase tracking-wide">
                {lang === 'hi' ? 'दोनों को ₹50' : 'Both Get ₹50'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 h-9 px-3 rounded-lg bg-white border border-dashed border-[#2874F0]/60 flex items-center justify-between font-mono text-sm font-extrabold text-[#2874F0] tracking-wider">
                <span>{referralCode}</span>
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                className={`h-9 px-3 rounded-lg text-xs font-bold shrink-0 transition ${
                  copiedCode
                    ? 'bg-[#2E7D32] text-white'
                    : 'bg-[#2874F0] hover:bg-[#1e60d5] text-white'
                }`}
              >
                <i className={`fa-solid ${copiedCode ? 'fa-check' : 'fa-copy'} mr-1`}></i>
                {copiedCode ? t(lang, 'copied') : t(lang, 'copy')}
              </button>
              <a
                href={whatsAppReferralUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Share referral code on WhatsApp"
                className="h-9 px-3 rounded-lg bg-[#25D366] hover:bg-[#1fb857] text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 transition"
              >
                <i className="fa-brands fa-whatsapp text-sm"></i>
                <span className="hidden sm:inline">{lang === 'hi' ? 'शेयर' : 'Share'}</span>
              </a>
            </div>
          </div>

          {/* Apply a Friend's Referral Code */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
            <p className="text-xs font-extrabold text-slate-900">
              {lang === 'hi' ? 'क्या आपके पास दोस्त का रेफ़रल कोड है?' : "Have a Friend's Referral Code?"}
            </p>
            {user.referredBy ? (
              <div className="h-9 px-3 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-xs font-bold text-[#2E7D32]">
                <i className="fa-solid fa-circle-check"></i>
                <span>
                  {lang === 'hi'
                    ? `रेफ़रल कोड ${user.referredBy} लागू (+50 कॉइन्स जुड़े)`
                    : `Referral code ${user.referredBy} applied (+50 Coins credited)`}
                </span>
              </div>
            ) : (
              <form onSubmit={handleClaimReferral} className="flex items-center gap-2">
                <input
                  type="text"
                  value={referralInput}
                  onChange={(e) =>
                    setReferralInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12))
                  }
                  placeholder={lang === 'hi' ? 'कोड दर्ज करें (जैसे SBRAJ1029)' : 'Enter code (e.g. SBRAJ1029)'}
                  className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-white border border-slate-300 text-xs font-mono font-bold uppercase text-slate-900 focus:border-[#2874F0] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={applying || referralInput.trim().length < 4}
                  className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-45 shrink-0 transition"
                >
                  {applying
                    ? lang === 'hi'
                      ? 'लागू हो रहा...'
                      : 'Applying...'
                    : lang === 'hi'
                    ? '+50 पाएं'
                    : 'Claim +50'}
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

        {/* Firestore Wallet Transaction Ledger */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              {lang === 'hi' ? 'वॉलेट लेन-देन इतिहास' : 'Wallet Transaction History'}
            </h3>
            <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
              {lang === 'hi'
                ? `${transactions.length} प्रविष्टियाँ`
                : `${transactions.length} ${transactions.length === 1 ? 'entry' : 'entries'}`}
            </span>
          </div>

          {transactions.length === 0 ? (
            <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-4 text-center">
              <p className="text-xs font-semibold text-slate-600">
                {lang === 'hi' ? 'अभी तक कोई वॉलेट लेन-देन नहीं' : 'No wallet transactions yet'}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {lang === 'hi'
                  ? 'स्मार्ट कॉइन्स कमाने के लिए ऑर्डर पूरा करें या अपना रेफ़रल कोड शेयर करें।'
                  : 'Complete an order delivery or share your referral code to start earning Smart Coins.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
              {visibleTransactions.map((tx) => {
                const isCredit = tx.coins >= 0;
                return (
                  <div
                    key={tx.docId || tx.id}
                    className="px-3 py-2.5 flex items-center justify-between gap-3 bg-white hover:bg-slate-50/60"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs shrink-0 ${
                          isCredit
                            ? 'bg-emerald-50 text-[#2E7D32]'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        <i
                          className={`fa-solid ${
                            tx.type === 'referral_bonus'
                              ? 'fa-user-group'
                              : isCredit
                              ? 'fa-arrow-trend-up'
                              : 'fa-bag-shopping'
                          }`}
                        ></i>
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 truncate">
                          {tx.description}
                        </p>
                        <p className="text-[10px] text-slate-400 tabular-nums">
                          {new Date(tx.created_at).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-extrabold font-mono tabular-nums shrink-0 ${
                        isCredit ? 'text-[#2E7D32]' : 'text-rose-600'
                      }`}
                    >
                      {isCredit ? `+${tx.coins}` : tx.coins} Coins
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {transactions.length > 5 && (
            <button
              type="button"
              onClick={() => setShowAllLedger((v) => !v)}
              className="w-full py-1.5 text-xs font-bold text-[#2874F0] hover:underline"
            >
              {showAllLedger
                ? lang === 'hi'
                  ? 'हाल के 5 दिखाएं'
                  : 'Show Recent 5'
                : lang === 'hi'
                ? `सभी ${transactions.length} लेन-देन देखें`
                : `View All ${transactions.length} Transactions`}
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
