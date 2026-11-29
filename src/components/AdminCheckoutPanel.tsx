import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckoutAdminSettings,
  DEFAULT_CHECKOUT_ADMIN_SETTINGS,
  DeliveryMethodOption,
  FailedCheckoutLog,
  FailedCheckoutStage,
  formatINR,
} from '../types';
import {
  saveCheckoutAdminSettingsFirestore,
  subscribeCheckoutAdminSettingsFirestore,
  subscribeFailedCheckoutsFirestore,
} from '../services/checkoutService';

interface Props {
  adminEmail?: string;
  adminUid?: string;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const STAGE_LABELS: Record<FailedCheckoutStage, { label: string; tone: string }> = {
  validation: { label: 'Validation', tone: 'bg-amber-50 text-amber-700 border-amber-200' },
  stock: { label: 'Stock Conflict', tone: 'bg-rose-50 text-rose-700 border-rose-200' },
  coupon: { label: 'Coupon Rejected', tone: 'bg-purple-50 text-purple-700 border-purple-200' },
  payment: { label: 'Payment Failed', tone: 'bg-rose-50 text-rose-700 border-rose-200' },
  gateway: { label: 'Gateway Error', tone: 'bg-orange-50 text-orange-700 border-orange-200' },
  transaction: { label: 'Transaction Error', tone: 'bg-slate-100 text-slate-700 border-slate-300' },
};

export const AdminCheckoutPanel: React.FC<Props> = ({ adminEmail, adminUid, onToast }) => {
  const [settings, setSettings] = useState<CheckoutAdminSettings>(DEFAULT_CHECKOUT_ADMIN_SETTINGS);
  const [saving, setSaving] = useState(false);
  const [failedLogs, setFailedLogs] = useState<FailedCheckoutLog[]>([]);
  const [stageFilter, setStageFilter] = useState<'all' | FailedCheckoutStage>('all');

  useEffect(() => {
    const unsubSettings = subscribeCheckoutAdminSettingsFirestore((live) => {
      setSettings(live);
    });
    const unsubLogs = subscribeFailedCheckoutsFirestore((logs) => {
      setFailedLogs(logs);
    });
    return () => {
      unsubSettings();
      unsubLogs();
    };
  }, []);

  const filteredLogs = useMemo(
    () => (stageFilter === 'all' ? failedLogs : failedLogs.filter((l) => l.stage === stageFilter)),
    [failedLogs, stageFilter]
  );

  const handleUpdateMethod = (index: number, patch: Partial<DeliveryMethodOption>) => {
    setSettings((prev) => ({
      ...prev,
      deliveryMethods: prev.deliveryMethods.map((m, i) => (i === index ? { ...m, ...patch } : m)),
    }));
  };

  const handleAddDeliveryMethod = () => {
    if (settings.deliveryMethods.length >= 8) {
      onToast('Maximum 8 delivery methods supported.', 'error');
      return;
    }
    setSettings((prev) => ({
      ...prev,
      deliveryMethods: [
        ...prev.deliveryMethods,
        {
          id: `express_${Date.now().toString(36).slice(-4)}`,
          label: 'Express Delivery',
          description: 'Priority dispatch for serviceable zones',
          charge: 79,
          freeAbove: 1499,
          estimatedWindow: 'Same Day / Next Day',
          active: true,
        },
      ],
    }));
  };

  const handleRemoveDeliveryMethod = (index: number) => {
    if (settings.deliveryMethods.length <= 1) {
      onToast('At least one delivery method is required.', 'error');
      return;
    }
    setSettings((prev) => ({
      ...prev,
      deliveryMethods: prev.deliveryMethods.filter((_, i) => i !== index),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    const res = await saveCheckoutAdminSettingsFirestore(settings, adminEmail, adminUid);
    setSaving(false);
    if (res.success) {
      if (res.settings) setSettings(res.settings);
      onToast(res.message, 'success');
    } else {
      onToast(res.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="space-y-5">
        {/* Payment Methods & Limits Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                Checkout &amp; Payment Controls
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live Firestore rules (`adminSettings/checkout`) enforced on both storefront checkout and Cloud Functions.
              </p>
            </div>
            {settings.updatedAt && (
              <span className="text-[11px] font-mono text-slate-500">
                Updated {new Date(settings.updatedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>

          {/* Payment Method Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 cursor-pointer hover:border-[#2874F0]/50 transition">
              <input
                type="checkbox"
                checked={settings.codEnabled}
                onChange={(e) => setSettings((p) => ({ ...p, codEnabled: e.target.checked }))}
                className="mt-0.5 w-4 h-4 accent-[#2874F0]"
              />
              <div>
                <p className="text-xs font-extrabold text-slate-900">Cash on Delivery (COD)</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Allow doorstep cash / UPI collection</p>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 cursor-pointer hover:border-[#2874F0]/50 transition">
              <input
                type="checkbox"
                checked={settings.upiEnabled}
                onChange={(e) => setSettings((p) => ({ ...p, upiEnabled: e.target.checked }))}
                className="mt-0.5 w-4 h-4 accent-[#2874F0]"
              />
              <div>
                <p className="text-xs font-extrabold text-slate-900">UPI (Razorpay)</p>
                <p className="text-[11px] text-slate-500 mt-0.5">GPay, PhonePe, Paytm, BHIM intent/QR</p>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 cursor-pointer hover:border-[#2874F0]/50 transition">
              <input
                type="checkbox"
                checked={settings.cardNetbankingEnabled}
                onChange={(e) => setSettings((p) => ({ ...p, cardNetbankingEnabled: e.target.checked }))}
                className="mt-0.5 w-4 h-4 accent-[#2874F0]"
              />
              <div>
                <p className="text-xs font-extrabold text-slate-900">Cards &amp; NetBanking</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Debit/Credit cards &amp; Indian banks</p>
              </div>
            </label>
          </div>

          {/* Tax & Order Thresholds */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Applicable Tax / GST Rate (%)</label>
              <input
                type="number"
                min={0}
                max={28}
                step={0.5}
                value={settings.taxRatePercent}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, taxRatePercent: Math.min(28, Math.max(0, Number(e.target.value) || 0)) }))
                }
                className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Tax Calculation Mode</label>
              <select
                value={settings.taxInclusive ? 'inclusive' : 'exclusive'}
                onChange={(e) => setSettings((p) => ({ ...p, taxInclusive: e.target.value === 'inclusive' }))}
                className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800"
              >
                <option value="inclusive">Inclusive in Product Price</option>
                <option value="exclusive">Exclusive (Added at Checkout)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Max Total Items / Order</label>
              <input
                type="number"
                min={1}
                max={100}
                value={settings.maxItemsPerOrder}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, maxItemsPerOrder: Math.min(100, Math.max(1, Number(e.target.value) || 1)) }))
                }
                className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Min Order Value (₹)</label>
              <input
                type="number"
                min={0}
                value={settings.minOrderValue}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, minOrderValue: Math.max(0, Math.round(Number(e.target.value) || 0)) }))
                }
                className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Max Order Value (₹)</label>
              <input
                type="number"
                min={100}
                value={settings.maxOrderValue}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, maxOrderValue: Math.max(100, Math.round(Number(e.target.value) || 100)) }))
                }
                className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Max COD Order Limit (₹)</label>
              <input
                type="number"
                min={0}
                value={settings.maxCodOrderValue}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, maxCodOrderValue: Math.max(0, Math.round(Number(e.target.value) || 0)) }))
                }
                className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono"
              />
            </div>
          </div>

          <label className="flex items-start gap-3 p-3.5 rounded-xl border border-blue-200/80 bg-blue-50/40 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.perSellerDeliveryEnabled}
              onChange={(e) => setSettings((p) => ({ ...p, perSellerDeliveryEnabled: e.target.checked }))}
              className="mt-0.5 w-4 h-4 accent-[#2874F0]"
            />
            <div>
              <p className="text-xs font-extrabold text-slate-900">
                Charge Delivery Per Seller Group (Multi-Seller Carts)
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                When enabled, carts containing items from multiple sellers calculate delivery charges independently per seller dispatch. When disabled, a single combined delivery charge applies.
              </p>
            </div>
          </label>
        </div>

        {/* Delivery Methods Manager */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Delivery Methods &amp; Charges</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Customers select from active delivery methods during checkout.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddDeliveryMethod}
              className="px-3.5 py-2 rounded-lg bg-blue-50 text-[#2874F0] hover:bg-blue-100 text-xs font-extrabold inline-flex items-center gap-1.5 transition"
            >
              <i className="fa-solid fa-plus text-[10px]"></i>
              <span>Add Method</span>
            </button>
          </div>

          <div className="space-y-3">
            {settings.deliveryMethods.map((method, idx) => (
              <div
                key={`${method.id}-${idx}`}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-extrabold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={method.active}
                      onChange={(e) => handleUpdateMethod(idx, { active: e.target.checked })}
                      className="w-4 h-4 accent-[#2874F0]"
                    />
                    <span>Active</span>
                  </label>
                  {settings.deliveryMethods.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveDeliveryMethod(idx)}
                      className="text-xs font-bold text-rose-600 hover:underline"
                    >
                      Remove
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Method Label</label>
                    <input
                      type="text"
                      value={method.label}
                      onChange={(e) => handleUpdateMethod(idx, { label: e.target.value })}
                      required
                      className="w-full h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Delivery Fee (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={method.charge}
                      onChange={(e) =>
                        handleUpdateMethod(idx, { charge: Math.max(0, Math.round(Number(e.target.value) || 0)) })
                      }
                      className="w-full h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Free Above (₹, blank = never)</label>
                    <input
                      type="number"
                      min={0}
                      value={method.freeAbove ?? ''}
                      onChange={(e) =>
                        handleUpdateMethod(idx, {
                          freeAbove: e.target.value === '' ? undefined : Math.max(0, Math.round(Number(e.target.value) || 0)),
                        })
                      }
                      placeholder="e.g. 499"
                      className="w-full h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Delivery Window</label>
                    <input
                      type="text"
                      value={method.estimatedWindow}
                      onChange={(e) => handleUpdateMethod(idx, { estimatedWindow: e.target.value })}
                      placeholder="e.g. 1-2 Business Days"
                      className="w-full h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 flex items-center justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-6 h-11 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] disabled:opacity-60 text-white text-sm font-extrabold inline-flex items-center gap-2 shadow-xs transition"
            >
              <i className={`fa-solid ${saving ? 'fa-spinner fa-spin' : 'fa-floppy-disk'} text-xs`}></i>
              <span>{saving ? 'Saving Checkout Rules...' : 'Save Checkout Settings'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Failed Checkouts Monitoring Table */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <i className="fa-solid fa-triangle-exclamation text-rose-500 text-sm"></i>
              <span>Failed Checkouts Monitor ({failedLogs.length})</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Real-time Firestore audit stream (`failed_checkouts`) for stock conflicts, coupon rejections, and payment gateway failures.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'payment', 'gateway', 'stock', 'validation', 'coupon', 'transaction'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStageFilter(st)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                  stageFilter === st
                    ? 'bg-[#2874F0] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {st === 'all' ? 'All' : STAGE_LABELS[st].label}
              </button>
            ))}
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-8 text-center text-xs text-slate-500">
            No failed checkout events recorded for this filter.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
            {filteredLogs.map((log) => {
              const meta = STAGE_LABELS[log.stage] || STAGE_LABELS.validation;
              return (
                <div
                  key={log.docId || log.id}
                  className="rounded-xl border border-slate-200/90 p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 bg-slate-50/40"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-extrabold uppercase ${meta.tone}`}>
                        {meta.label}
                      </span>
                      <span className="text-xs font-extrabold text-slate-900 truncate">
                        {log.customerName || log.userEmail || log.userId}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {log.paymentMethod} · {log.itemCount} item{log.itemCount === 1 ? '' : 's'}
                      </span>
                      {log.pincode && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-700">
                          PIN {log.pincode}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-rose-700 font-semibold leading-snug">{log.reason}</p>
                    {(log.razorpayOrderId || log.razorpayPaymentId) && (
                      <p className="text-[10px] font-mono text-slate-500">
                        {log.razorpayOrderId ? `Order: ${log.razorpayOrderId}` : ''}
                        {log.razorpayOrderId && log.razorpayPaymentId ? ' · ' : ''}
                        {log.razorpayPaymentId ? `Payment: ${log.razorpayPaymentId}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="text-left sm:text-right shrink-0">
                    <p className="text-sm font-extrabold font-mono text-slate-900 tabular-nums">
                      {formatINR(log.amount)}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {new Date(log.createdAt).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
