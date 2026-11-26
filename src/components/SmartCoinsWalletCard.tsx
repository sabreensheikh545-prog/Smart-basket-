import React, { useState } from 'react';
import {
  User,
  WalletTransaction,
  formatINR,
} from '../types';
import { AppLanguage } from '../utils/i18n';

interface Props {
  user: User;
  transactions: WalletTransaction[];
  lang?: AppLanguage;
}

export const SmartCoinsWalletCard: React.FC<Props> = ({
  user,
  transactions,
  lang = 'en',
}) => {
  const [showAllLedger, setShowAllLedger] = useState(false);

  const coinBalance = Math.max(0, Math.floor(Number(user.smartCoinsBalance || 0)));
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

      <div className="p-4 space-y-2">
        {/* Firestore Wallet Transaction Ledger */}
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
                ? 'स्मार्ट कॉइन्स कमाने के लिए ऑर्डर पूरा करें या नीचे अपना SB- रेफ़रल कोड शेयर करें।'
                : 'Complete an order delivery or share your SB- referral code below to start earning Smart Coins.'}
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
    </section>
  );
};
