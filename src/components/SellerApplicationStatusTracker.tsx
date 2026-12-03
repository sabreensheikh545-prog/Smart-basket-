import React, { useState } from 'react';
import { AppNotification, SellerProfile, normalizeSellerStatus } from '../types';
import { NotificationBell } from './NotificationBell';

interface SellerApplicationStatusTrackerProps {
  sellerProfile: SellerProfile;
  notifications?: AppNotification[];
  onEditAndResubmit: () => void;
  onEnterDashboard?: () => void;
  onExitSeller: () => void;
}

export const SellerApplicationStatusTracker: React.FC<SellerApplicationStatusTrackerProps> = ({
  sellerProfile,
  notifications = [],
  onEditAndResubmit,
  onEnterDashboard,
  onExitSeller,
}) => {
  const [copiedId, setCopiedId] = useState(false);
  const status = normalizeSellerStatus(sellerProfile.status);
  const displayApplicationId =
    sellerProfile.applicationId ||
    `SB-APP-${(sellerProfile.uid || sellerProfile.id || '000000')
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(-6)
      .toUpperCase()
      .padStart(6, '0')}`;

  const handleCopyApplicationId = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(displayApplicationId).catch(() => {});
    }
    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 2000);
  };
  const submittedDate = (() => {
    const parsed = new Date(sellerProfile.created_at);
    return Number.isNaN(parsed.getTime())
      ? 'Recently'
      : parsed.toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
  })();

  const statusMeta =
    status === 'approved'
      ? {
          heading: 'Application Approved',
          subtitle:
            'Congratulations! Master Admin has approved your shop. Your Seller Dashboard and Product Upload tools are now unlocked.',
          headerClass: 'bg-gradient-to-r from-[#1E7E34] to-[#2E7D32] text-white',
          icon: 'fa-circle-check',
          step2Title: 'Approved by Master Admin',
          step2State: 'done' as const,
          step3State: 'done' as const,
        }
      : status === 'rejected'
      ? {
          heading: 'Application Rejected',
          subtitle:
            'Your seller application needs updates before approval. Review the reason from Master Admin below and resubmit.',
          headerClass: 'bg-gradient-to-r from-rose-700 to-rose-600 text-white',
          icon: 'fa-circle-xmark',
          step2Title: 'Revision Requested',
          step2State: 'error' as const,
          step3State: 'locked' as const,
        }
      : status === 'suspended'
      ? {
          heading: 'Seller Account Suspended',
          subtitle:
            'Your seller account is currently suspended by Master Admin. Seller Dashboard and Product Upload remain restricted.',
          headerClass: 'bg-slate-900 text-white',
          icon: 'fa-ban',
          step2Title: 'Account Suspended',
          step2State: 'error' as const,
          step3State: 'locked' as const,
        }
      : {
          heading: 'Application Pending Review',
          subtitle:
            'Your shop application has been saved and is currently under Master Admin review. This tracker updates live automatically.',
          headerClass: 'bg-gradient-to-r from-[#1854C6] to-[#2874F0] text-white',
          icon: 'fa-clock',
          step2Title: 'Under Master Admin Review',
          step2State: 'current' as const,
          step3State: 'locked' as const,
        };

  const categoriesList = Array.isArray(sellerProfile.productCategories)
    ? sellerProfile.productCategories.filter(Boolean)
    : [];

  return (
    <div className="min-h-screen bg-[#F1F3F6] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[#2874F0] text-white shadow-sm pt-safe">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-lg font-extrabold italic tracking-tight whitespace-nowrap shrink-0">
              Smart <span className="text-[#FFE500]">Basket</span>
            </span>
            <span className="hidden sm:inline text-xs text-blue-100 whitespace-nowrap truncate">
              Seller Application Status Tracker
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <NotificationBell
              notifications={notifications}
              activePromos={[]}
              lang="en"
              isSignedIn={true}
            />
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

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 pt-6 lg:pt-8 pb-safe-8 space-y-6">
        {/* Status Hero Card */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className={`${statusMeta.headerClass} px-5 sm:px-6 py-6`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <i className={`fa-solid ${statusMeta.icon} text-2xl`}></i>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium opacity-95">
                    <span>Application ID:</span>
                    <span className="font-mono font-bold tracking-wide text-[#FFE500] tabular-nums">
                      {displayApplicationId}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyApplicationId}
                      className="text-[11px] font-semibold underline decoration-white/60 hover:decoration-white transition"
                    >
                      {copiedId ? 'Copied' : 'Copy ID'}
                    </button>
                    <span aria-hidden="true">·</span>
                    <span>Submitted {submittedDate}</span>
                  </div>
                  <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight mt-1">
                    {statusMeta.heading}
                  </h1>
                  <p className="text-xs sm:text-sm opacity-95 mt-1.5 max-w-2xl leading-relaxed">
                    {statusMeta.subtitle}
                  </p>
                </div>
              </div>

              {status === 'approved' && onEnterDashboard && (
                <button
                  type="button"
                  onClick={onEnterDashboard}
                  className="min-h-[48px] px-5 py-3 rounded-xl bg-[#FFE500] text-slate-900 text-sm font-extrabold hover:bg-yellow-300 transition whitespace-nowrap shrink-0"
                >
                  Open Seller Dashboard
                  <i className="fa-solid fa-arrow-right ml-2"></i>
                </button>
              )}

              {status === 'rejected' && (
                <button
                  type="button"
                  onClick={onEditAndResubmit}
                  className="min-h-[48px] px-5 py-3 rounded-xl bg-white text-rose-700 text-sm font-extrabold hover:bg-rose-50 transition whitespace-nowrap shrink-0"
                >
                  <i className="fa-solid fa-pen-to-square mr-2"></i>
                  Edit &amp; Resubmit Application
                </button>
              )}
            </div>
          </div>

          {/* 3-Step Live Progress Stepper */}
          <div className="p-5 sm:p-6 border-b border-slate-100">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Step 1 */}
              <div className="flex items-start gap-3 p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
                <div className="w-8 h-8 rounded-full bg-[#2E7D32] text-white flex items-center justify-center shrink-0 text-xs font-bold">
                  <i className="fa-solid fa-check"></i>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">1. Application Submitted</p>
                  <p className="text-[11px] text-emerald-800 mt-0.5">
                    Saved securely in Firestore · {submittedDate}
                  </p>
                </div>
              </div>

              {/* Step 2 */}
              <div
                className={`flex items-start gap-3 p-3.5 rounded-xl border ${
                  statusMeta.step2State === 'done'
                    ? 'bg-emerald-50/70 border-emerald-200/80'
                    : statusMeta.step2State === 'error'
                    ? 'bg-rose-50/80 border-rose-200'
                    : 'bg-amber-50/80 border-amber-200'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-xs font-bold text-white ${
                    statusMeta.step2State === 'done'
                      ? 'bg-[#2E7D32]'
                      : statusMeta.step2State === 'error'
                      ? 'bg-rose-600'
                      : 'bg-amber-500'
                  }`}
                >
                  <i
                    className={`fa-solid ${
                      statusMeta.step2State === 'done'
                        ? 'fa-check'
                        : statusMeta.step2State === 'error'
                        ? 'fa-exclamation'
                        : 'fa-hourglass-half'
                    }`}
                  ></i>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">2. {statusMeta.step2Title}</p>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {status === 'approved'
                      ? 'Verified by Smart Basket Master Admin'
                      : status === 'rejected'
                      ? 'Action needed — see reason below'
                      : status === 'suspended'
                      ? 'Contact Master Admin for reactivation'
                      : 'Master Admin verifies shop & contact info'}
                  </p>
                </div>
              </div>

              {/* Step 3 */}
              <div
                className={`flex items-start gap-3 p-3.5 rounded-xl border ${
                  statusMeta.step3State === 'done'
                    ? 'bg-emerald-50/70 border-emerald-200/80'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-xs font-bold ${
                    statusMeta.step3State === 'done'
                      ? 'bg-[#2E7D32] text-white'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  <i
                    className={`fa-solid ${
                      statusMeta.step3State === 'done' ? 'fa-unlock' : 'fa-lock'
                    }`}
                  ></i>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">
                    3. Seller Dashboard &amp; Product Upload
                  </p>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {statusMeta.step3State === 'done'
                      ? 'Unlocked — ready to publish products'
                      : 'Strictly locked until status is Approved'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Admin Rejection Reason Callout */}
          {(status === 'rejected' || status === 'suspended') && (
            <div className="px-5 sm:px-6 py-4 bg-rose-50/70 border-b border-rose-200/80">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 text-xs">
                  <p className="font-bold text-rose-900">
                    {status === 'rejected'
                      ? 'Reason from Master Admin'
                      : 'Suspension Notice from Master Admin'}
                  </p>
                  <p className="text-rose-800 leading-relaxed">
                    {sellerProfile.rejectionReason ||
                      (status === 'rejected'
                        ? 'Your shop details or contact information require revision. Please verify all fields and resubmit your application.'
                        : 'Your seller account has been suspended. Please contact Master Admin for details.')}
                  </p>
                </div>
                {status === 'rejected' && (
                  <button
                    type="button"
                    onClick={onEditAndResubmit}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 transition whitespace-nowrap shrink-0 self-start sm:self-center"
                  >
                    Fix Details &amp; Resubmit
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Submitted Application Summary */}
          <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-4">
              <div className="flex items-center gap-4">
                {sellerProfile.shopLogo ? (
                  <img
                    src={sellerProfile.shopLogo}
                    alt={`${sellerProfile.storeName} logo`}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-xl object-cover border border-slate-200 bg-white shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-xl bg-[#2874F0] text-[#FFE500] font-extrabold text-xl flex items-center justify-center shrink-0">
                    {sellerProfile.storeName.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-mono font-bold text-[#2874F0] tabular-nums">
                    {displayApplicationId}
                  </p>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                    {sellerProfile.storeName}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {sellerProfile.ownerName} · +91 {sellerProfile.phone || 'Not provided'}
                    {sellerProfile.whatsappNumber ? ` · WhatsApp: +91 ${sellerProfile.whatsappNumber}` : ''}
                  </p>
                  <p className="text-xs text-slate-500 truncate">
                    {sellerProfile.businessEmail || sellerProfile.email}
                    {sellerProfile.businessEmail &&
                    sellerProfile.businessEmail.toLowerCase() !== sellerProfile.email.toLowerCase()
                      ? ` · Account: ${sellerProfile.email}`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 text-xs">
                <div>
                  <p className="text-slate-500 font-medium">Shop Address</p>
                  <p className="text-slate-900 font-semibold mt-0.5 leading-relaxed">
                    {sellerProfile.pickupAddress || 'Not specified'}
                  </p>
                  <p className="text-slate-600 mt-0.5 tabular-nums">
                    {sellerProfile.city || 'Your City'} – {sellerProfile.pickupPincode || '100001'}
                  </p>
                </div>

                <div>
                  <p className="text-slate-500 font-medium">Selected Product Categories</p>
                  <p className="text-slate-900 font-semibold mt-0.5 leading-relaxed">
                    {categoriesList.length > 0
                      ? categoriesList.join(' · ')
                      : 'General Store Catalog'}
                  </p>
                </div>

                {sellerProfile.productDescription && (
                  <div className="sm:col-span-2">
                    <p className="text-slate-500 font-medium">Product Description</p>
                    <p className="text-slate-800 mt-0.5 leading-relaxed">
                      {sellerProfile.productDescription}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Locked Dashboard & Support Notice */}
            <div className="lg:col-span-4 rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3.5 text-xs">
              <div className="flex items-center gap-2 text-slate-900 font-bold">
                <i
                  className={`fa-solid ${
                    status === 'approved'
                      ? 'fa-unlock text-[#2E7D32]'
                      : 'fa-shield-halved text-[#2874F0]'
                  }`}
                ></i>
                <span>
                  {status === 'approved' ? 'Seller Tools Unlocked' : 'Dashboard Access Restricted'}
                </span>
              </div>
              <p className="text-slate-600 leading-relaxed">
                {status === 'approved'
                  ? 'Your store is active on Smart Basket. You can now add products, manage inventory, and fulfill customer orders.'
                  : 'For marketplace quality and buyer trust, the Seller Dashboard, Inventory Manager, and Product Upload remain locked until Master Admin sets your status to Approved.'}
              </p>

              <div className="pt-2 border-t border-slate-200/80 space-y-2">
                <p className="font-semibold text-slate-800">Master Admin Support</p>
                <a
                  href="mailto:sabreensheikh545@gmail.com"
                  className="inline-flex items-center gap-1.5 text-[#2874F0] font-semibold hover:underline break-all"
                >
                  <i className="fa-solid fa-envelope"></i>
                  <span>sabreensheikh545@gmail.com</span>
                </a>
                <p className="text-[11px] text-slate-500">Your City &amp; Local Delivery Zones</p>
              </div>

              <button
                type="button"
                onClick={onExitSeller}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs font-bold hover:bg-slate-100 transition"
              >
                Continue Shopping on Storefront
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
