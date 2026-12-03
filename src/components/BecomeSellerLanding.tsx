import React from 'react';
import { User } from '../types';

interface BecomeSellerLandingProps {
  currentUser: User | null;
  onStartRegistration: () => void;
  onOpenSellerSignIn: () => void;
  onExitSeller: () => void;
}

export const BecomeSellerLanding: React.FC<BecomeSellerLandingProps> = ({
  currentUser,
  onStartRegistration,
  onOpenSellerSignIn,
  onExitSeller,
}) => {
  return (
    <div className="min-h-screen bg-[#F1F3F6] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[#2874F0] text-white shadow-sm pt-safe">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-lg font-extrabold italic tracking-tight whitespace-nowrap shrink-0">
              Smart <span className="text-[#FFE500]">Basket</span>
            </span>
            <span className="hidden sm:inline text-xs text-blue-100 whitespace-nowrap truncate">
              Become a Seller · Your City &amp; Local Delivery Zones
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!currentUser && (
              <button
                type="button"
                onClick={onOpenSellerSignIn}
                className="min-h-[40px] px-3.5 py-2 rounded-lg text-white text-xs font-semibold hover:bg-white/15 transition whitespace-nowrap shrink-0"
              >
                Seller Sign In
              </button>
            )}
            <button
              type="button"
              onClick={onExitSeller}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-white text-[#2874F0] text-xs font-bold hover:bg-blue-50 transition whitespace-nowrap shrink-0"
            >
              <i className="fa-solid fa-arrow-left mr-1.5"></i>
              Storefront
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 pt-6 sm:pt-10 pb-safe-8 space-y-8">
        {/* Hero Card */}
        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="bg-gradient-to-br from-[#164EC0] via-[#2874F0] to-[#1E60D5] px-6 sm:px-10 py-10 sm:py-14 text-white">
            <div className="max-w-2xl space-y-4">
              <p className="text-xs sm:text-sm font-medium text-blue-100">
                Smart Basket Seller Partner Program · Your City &amp; Local Delivery Zones
              </p>
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight text-balance">
                Grow your local shop online with Smart Basket
              </h1>
              <p className="text-sm sm:text-base text-blue-100/95 leading-relaxed">
                Reach verified buyers across your city and local delivery zones. Submit your
                store details in under 3 minutes, receive a unique Application ID, and track your
                approval live.
              </p>

              <div className="pt-2 flex flex-col sm:flex-row sm:items-center gap-3">
                <button
                  type="button"
                  onClick={onStartRegistration}
                  className="min-h-[48px] px-7 py-3 rounded-xl bg-[#FFE500] text-slate-900 text-sm font-extrabold hover:bg-yellow-300 transition shadow-sm inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <span>Register Your Store</span>
                  <i className="fa-solid fa-arrow-right text-xs"></i>
                </button>

                {!currentUser ? (
                  <button
                    type="button"
                    onClick={onOpenSellerSignIn}
                    className="min-h-[48px] px-5 py-3 rounded-xl border border-white/35 text-white text-sm font-semibold hover:bg-white/10 transition inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <span>Already applied? Track Status</span>
                  </button>
                ) : (
                  <p className="text-xs text-blue-100">
                    Signed in as <strong className="text-white">{currentUser.email}</strong>
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* 3-Step Onboarding Strip */}
          <div className="px-6 sm:px-10 py-8 divide-y md:divide-y-0 md:divide-x divide-slate-200 grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-0">
            <div className="md:pr-6 space-y-1.5">
              <p className="text-xs font-bold text-[#2874F0] tabular-nums">01. Register Your Store</p>
              <h2 className="text-base font-bold text-slate-900">Submit shop &amp; category details</h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Fill in your shop name, mobile number, city/local store address, and product categories
                to get an instant <span className="font-mono font-semibold text-slate-800">SB-APP-XXXXXX</span> ID.
              </p>
            </div>

            <div className="pt-6 md:pt-0 md:px-6 space-y-1.5">
              <p className="text-xs font-bold text-[#2874F0] tabular-nums">02. Live Approval Tracking</p>
              <h2 className="text-base font-bold text-slate-900">Master Admin verification</h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Follow real-time <strong className="text-slate-800">Pending</strong>,{' '}
                <strong className="text-slate-800">Approved</strong>, or{' '}
                <strong className="text-slate-800">Rejected</strong> status updates directly in your
                Application Status Tracker.
              </p>
            </div>

            <div className="pt-6 md:pt-0 md:pl-6 space-y-1.5">
              <p className="text-xs font-bold text-[#2874F0] tabular-nums">03. Unlock Seller Dashboard</p>
              <h2 className="text-base font-bold text-slate-900">List products &amp; receive orders</h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Once approved, upload products with stock controls, manage local orders, and request
                direct UPI or bank payouts.
              </p>
            </div>
          </div>
        </section>

        {/* Merchant Benefits & Requirements */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6">
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
                Built for local &amp; regional merchants
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                Everything a local grocery, mobile, fashion, electronics, or home store needs to
                sell online reliably.
              </p>
            </div>

            <div className="space-y-5 divide-y divide-slate-100">
              <div className="pt-0">
                <h3 className="text-sm font-bold text-slate-900">
                  Hyperlocal Reach Across Your Delivery Zones
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                  Connect directly with neighborhood shoppers searching for fast delivery across
                  your city and surrounding serviceable postal codes.
                </p>
              </div>
              <div className="pt-4">
                <h3 className="text-sm font-bold text-slate-900">
                  Verified Marketplace Protection
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                  Duplicate mobile and account checks keep the marketplace authentic, and every
                  store is reviewed by Master Admin before going live.
                </p>
              </div>
              <div className="pt-4">
                <h3 className="text-sm font-bold text-slate-900">
                  Transparent Earnings &amp; Direct Payouts
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                  Track delivered sales, view commission breakdowns, and request payouts to your UPI
                  ID or bank account anytime after approval.
                </p>
              </div>
            </div>
          </div>

          <aside className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <h2 className="text-lg font-extrabold text-slate-900">
                What you need to apply
              </h2>
              <ul className="space-y-3 text-xs sm:text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <i className="fa-solid fa-check text-[#2E7D32] mt-1 shrink-0"></i>
                  <span>Seller full name and active 10-digit Indian mobile number</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <i className="fa-solid fa-check text-[#2E7D32] mt-1 shrink-0"></i>
                  <span>Shop name, full street address, city, and 6-digit pincode</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <i className="fa-solid fa-check text-[#2E7D32] mt-1 shrink-0"></i>
                  <span>Product categories you plan to sell and a short catalog summary</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <i className="fa-solid fa-check text-[#2E7D32] mt-1 shrink-0"></i>
                  <span>Optional WhatsApp number, business email, shop logo, or GSTIN/UPI</span>
                </li>
              </ul>
            </div>

            <div className="pt-5 border-t border-slate-200 space-y-3">
              <button
                type="button"
                onClick={onStartRegistration}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#2874F0] text-white text-sm font-bold hover:bg-[#1e60d5] transition"
              >
                Register Your Store
              </button>
              <p className="text-xs text-slate-500 text-center">
                Questions? Contact Master Admin at{' '}
                <a
                  href="mailto:sabreensheikh545@gmail.com"
                  className="font-semibold text-[#2874F0] hover:underline"
                >
                  sabreensheikh545@gmail.com
                </a>
              </p>
            </div>
          </aside>
        </section>
      </main>
    </div>
  );
};
