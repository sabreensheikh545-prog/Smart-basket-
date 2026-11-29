import React, { useEffect, useMemo, useState } from 'react';
import {
  deletePromoCodeFirestore,
  saveDeliverySettingsFirestore,
  savePromoCodeFirestore,
  togglePromoCodeActiveFirestore,
} from '../services/firestoreService';
import { Category, DeliverySettings, PromoCode, formatINR, isPromoExpired } from '../types';

interface Props {
  deliverySettings: DeliverySettings;
  promoCodes: PromoCode[];
  categories?: Category[];
  showLoader: (text?: string) => void;
  hideLoader: () => void;
  showModal: (opts: {
    title: string;
    message: string;
    type?: 'info' | 'success' | 'error';
    onConfirm?: () => void;
    confirmText?: string;
  }) => void;
}

export const AdminPromosPanel: React.FC<Props> = ({
  deliverySettings,
  promoCodes,
  categories = [],
  showLoader,
  hideLoader,
  showModal,
}) => {
  // Delivery Threshold & Charges form
  const [threshold, setThreshold] = useState(String(deliverySettings.freeDeliveryThreshold));
  const [deliveryCharge, setDeliveryCharge] = useState(String(deliverySettings.deliveryCharge));
  const [platformFee, setPlatformFee] = useState(String(deliverySettings.platformFee));

  useEffect(() => {
    setThreshold(String(deliverySettings.freeDeliveryThreshold));
    setDeliveryCharge(String(deliverySettings.deliveryCharge));
    setPlatformFee(String(deliverySettings.platformFee));
  }, [deliverySettings]);

  // Promo Code create/edit form
  const [editingDocId, setEditingDocId] = useState<string | undefined>(undefined);
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'flat' | 'percent'>('flat');
  const [discountValue, setDiscountValue] = useState('50');
  const [maxDiscount, setMaxDiscount] = useState('');
  const [minOrderValue, setMinOrderValue] = useState('299');
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<number[]>([]);
  const [expiresAt, setExpiresAt] = useState('');
  const [maxUsesPerUser, setMaxUsesPerUser] = useState('1');
  const [description, setDescription] = useState('');
  const [active, setActive] = useState(true);

  const selectableCategories = useMemo(
    () => categories.filter((c) => c.isActive !== false),
    [categories]
  );

  const categoryNameById = useMemo(() => {
    const map = new Map<number, string>();
    categories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [categories]);

  const toggleCategorySelection = (catId: number) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const handleSaveDeliverySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    showLoader('Updating delivery settings...');
    const res = await saveDeliverySettingsFirestore({
      freeDeliveryThreshold: Math.max(0, Math.round(Number(threshold) || 0)),
      deliveryCharge: Math.max(0, Math.round(Number(deliveryCharge) || 0)),
      platformFee: Math.max(0, Math.round(Number(platformFee) || 0)),
    });
    hideLoader();
    showModal({
      title: res.success ? 'Delivery Rules Updated' : 'Update Failed',
      message: res.message,
      type: res.success ? 'success' : 'error',
    });
  };

  const resetPromoForm = () => {
    setEditingDocId(undefined);
    setCode('');
    setDiscountType('flat');
    setDiscountValue('50');
    setMaxDiscount('');
    setMinOrderValue('299');
    setSelectedCategoryIds([]);
    setExpiresAt('');
    setMaxUsesPerUser('1');
    setDescription('');
    setActive(true);
  };

  const startEditPromo = (promo: PromoCode) => {
    setEditingDocId(promo.docId || promo.code);
    setCode(promo.code);
    setDiscountType(promo.discountType);
    setDiscountValue(String(promo.discountValue));
    setMaxDiscount(promo.maxDiscount ? String(promo.maxDiscount) : '');
    setMinOrderValue(String(promo.minOrderValue));
    setSelectedCategoryIds(Array.isArray(promo.categoryIds) ? promo.categoryIds : []);
    setExpiresAt(promo.expiresAt ? promo.expiresAt.slice(0, 10) : '');
    setMaxUsesPerUser(promo.maxUsesPerUser ? String(promo.maxUsesPerUser) : '');
    setDescription(promo.description || '');
    setActive(promo.active);
  };

  const handleSavePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    showLoader('Saving promo code...');
    const res = await savePromoCodeFirestore({
      docId: editingDocId,
      code,
      discountType,
      discountValue: Number(discountValue),
      maxDiscount: maxDiscount ? Number(maxDiscount) : undefined,
      minOrderValue: Number(minOrderValue),
      categoryIds: selectedCategoryIds.length > 0 ? selectedCategoryIds : undefined,
      expiresAt: expiresAt.trim() || undefined,
      maxUsesPerUser: maxUsesPerUser.trim() ? Number(maxUsesPerUser) : undefined,
      description,
      active,
    });
    hideLoader();
    if (res.success) {
      resetPromoForm();
      showModal({ title: 'Promo Code Saved', message: res.message, type: 'success' });
    } else {
      showModal({ title: 'Validation Error', message: res.message, type: 'error' });
    }
  };

  const handleTogglePromo = async (promo: PromoCode) => {
    showLoader('Updating coupon status...');
    const res = await togglePromoCodeActiveFirestore(promo);
    hideLoader();
    if (!res.success) {
      showModal({ title: 'Error', message: res.message, type: 'error' });
    }
  };

  const handleDeletePromo = (promo: PromoCode) => {
    showModal({
      title: `Delete ${promo.code}?`,
      message: 'Buyers will no longer be able to redeem this coupon at checkout.',
      type: 'error',
      confirmText: 'Delete',
      onConfirm: async () => {
        showLoader('Deleting promo code...');
        const res = await deletePromoCodeFirestore(promo);
        hideLoader();
        if (editingDocId === (promo.docId || promo.code)) {
          resetPromoForm();
        }
        if (!res.success) {
          showModal({ title: 'Error', message: res.message, type: 'error' });
        }
      },
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">Promo Codes &amp; Free Delivery Rules</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Manage real Firestore coupons (<span className="font-mono">promo_codes</span>) with category scope, minimum order value, expiry dates, and per-user usage limits.
        </p>
      </div>

      {/* Free Delivery Threshold & Charges */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <i className="fa-solid fa-truck-fast text-[#2874F0]"></i>
              <span>Free Delivery Threshold &amp; Fees</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Powers the live Cart Free-Delivery Nudge progress bar and Checkout totals.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded bg-blue-50 text-[#2874F0] text-[11px] font-mono font-bold">
            settings/delivery
          </span>
        </div>

        <form onSubmit={handleSaveDeliverySettings} className="grid sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Free Delivery Above (₹)
            </label>
            <input
              type="number"
              min="0"
              required
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Delivery Charge (₹)
            </label>
            <input
              type="number"
              min="0"
              required
              value={deliveryCharge}
              onChange={(e) => setDeliveryCharge(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Platform Fee (₹)
            </label>
            <input
              type="number"
              min="0"
              required
              value={platformFee}
              onChange={(e) => setPlatformFee(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="h-10 px-4 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold transition"
          >
            Save Delivery Rules
          </button>
        </form>
      </div>

      {/* Create / Edit Promo Code */}
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 shadow-xs p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-sm font-extrabold text-slate-900">
              {editingDocId ? `Edit Coupon: ${code}` : 'Create Promo Code'}
            </h2>
            {editingDocId && (
              <button
                type="button"
                onClick={resetPromoForm}
                className="text-xs font-bold text-[#2874F0] hover:underline"
              >
                + New Coupon
              </button>
            )}
          </div>

          <form onSubmit={handleSavePromo} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Coupon Code *
              </label>
              <input
                type="text"
                required
                disabled={Boolean(editingDocId)}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                placeholder="e.g. SMART50"
                className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-mono font-bold uppercase focus:bg-white focus:border-[#2874F0] focus:outline-none disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Discount Type</label>
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as 'flat' | 'percent')}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none"
                >
                  <option value="flat">Flat Amount (₹)</option>
                  <option value="percent">Percentage (%)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {discountType === 'percent' ? 'Discount (%)' : 'Flat Discount (₹)'} *
                </label>
                <input
                  type="number"
                  min="1"
                  max={discountType === 'percent' ? 90 : undefined}
                  required
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Min Order Value (₹) *
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={minOrderValue}
                  onChange={(e) => setMinOrderValue(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>
              {discountType === 'percent' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Max Cap (₹, optional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={maxDiscount}
                    onChange={(e) => setMaxDiscount(e.target.value)}
                    placeholder="e.g. 250"
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Max Uses / Customer
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    value={maxUsesPerUser}
                    onChange={(e) => setMaxUsesPerUser(e.target.value)}
                    placeholder="e.g. 1 (blank = unlimited)"
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Expiry Date & Per-User Usage Limit Safeguards */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Expiry Date <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>
              {discountType === 'percent' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Max Uses / Customer
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    value={maxUsesPerUser}
                    onChange={(e) => setMaxUsesPerUser(e.target.value)}
                    placeholder="e.g. 1 (blank = unlimited)"
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
              ) : (
                <div className="flex items-end">
                  <div className="w-full rounded-lg bg-blue-50/70 border border-blue-100 px-3 py-2 text-[11px] text-[#2874F0] font-semibold">
                    <i className="fa-solid fa-shield-halved mr-1"></i>
                    Auto-enforced at Cart &amp; Checkout
                  </div>
                </div>
              )}
            </div>

            {/* Category-Specific Scope */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Applicable Categories
                </label>
                {selectedCategoryIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryIds([])}
                    className="text-[11px] font-bold text-[#2874F0] hover:underline"
                  >
                    Reset to All Categories
                  </button>
                )}
              </div>
              {selectableCategories.length === 0 ? (
                <p className="text-[11px] text-slate-400">
                  Applies to all categories by default.
                </p>
              ) : (
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 max-h-32 overflow-y-auto flex flex-wrap gap-1.5">
                  {selectableCategories.map((cat) => {
                    const checked = selectedCategoryIds.includes(cat.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => toggleCategorySelection(cat.id)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition ${
                          checked
                            ? 'bg-[#2874F0] text-white border-[#2874F0]'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0]'
                        }`}
                      >
                        {checked && <i className="fa-solid fa-check mr-1 text-[9px]"></i>}
                        {cat.name}
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="text-[10px] text-slate-500 mt-1">
                {selectedCategoryIds.length === 0
                  ? 'Storewide: valid on every product category.'
                  : `Restricted to ${selectedCategoryIds.length} selected categor${
                      selectedCategoryIds.length === 1 ? 'y' : 'ies'
                    } (discount applies only to matching items).`}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Short Description (optional)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Flat ₹50 OFF on Grocery orders above ₹299"
                className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs focus:bg-white focus:border-[#2874F0] focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="w-4 h-4 accent-[#2874F0]"
              />
              <span>Active (immediately redeemable by buyers)</span>
            </label>

            <button
              type="submit"
              className="w-full h-10 rounded-lg bg-[#FB641B] hover:bg-[#e55a14] text-white text-xs font-extrabold uppercase tracking-wide transition"
            >
              {editingDocId ? 'Update Promo Code' : 'Create Promo Code'}
            </button>
          </form>
        </div>

        {/* Active & Inactive Promo Codes List */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 shadow-xs p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-sm font-extrabold text-slate-900">
              All Promo Codes ({promoCodes.length})
            </h2>
            <span className="text-[11px] font-semibold text-slate-500">
              {promoCodes.filter((p) => p.active && !isPromoExpired(p)).length} live &amp; active
            </span>
          </div>

          {promoCodes.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No promo codes created yet. Create one like <span className="font-mono font-bold">SMART50</span> on the left.
            </div>
          ) : (
            <div className="space-y-2.5">
              {promoCodes.map((promo) => {
                const expired = isPromoExpired(promo);
                const catNames = (promo.categoryIds || [])
                  .map((id) => categoryNameById.get(id))
                  .filter((n): n is string => Boolean(n));
                const uniqueUsers = promo.usageByUser ? Object.keys(promo.usageByUser).length : 0;

                return (
                  <div
                    key={promo.docId || promo.code}
                    className={`p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      promo.active && !expired
                        ? 'border-slate-200 bg-white'
                        : 'border-slate-200 bg-slate-50 opacity-80'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded border border-dashed border-[#2874F0] bg-blue-50 text-[#2874F0] font-mono text-xs font-extrabold">
                          {promo.code}
                        </span>
                        <span className="text-xs font-extrabold text-slate-900">
                          {promo.discountType === 'percent'
                            ? `${promo.discountValue}% OFF${promo.maxDiscount ? ` (up to ${formatINR(promo.maxDiscount)})` : ''}`
                            : `Flat ${formatINR(promo.discountValue)} OFF`}
                        </span>
                        {expired ? (
                          <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                            Expired
                          </span>
                        ) : (
                          <span
                            className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                              promo.active
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {promo.active ? 'Active' : 'Paused'}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-600">
                        Min order: <span className="font-semibold text-slate-800">{formatINR(promo.minOrderValue)}</span>
                        {promo.description ? ` · ${promo.description}` : ''}
                      </p>

                      {/* Safeguard Badges */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {catNames.length > 0 ? `Categories: ${catNames.join(', ')}` : 'All Categories'}
                        </span>
                        {promo.maxUsesPerUser ? (
                          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                            Limit: {promo.maxUsesPerUser}/customer
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                            No per-user cap
                          </span>
                        )}
                        {promo.expiresAt && (
                          <span
                            className={`px-2 py-0.5 rounded ${
                              expired
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-blue-50 text-[#2874F0] border border-blue-200'
                            }`}
                          >
                            {expired ? 'Expired' : 'Valid until'}: {promo.expiresAt.slice(0, 10)}
                          </span>
                        )}
                      </div>

                      <p className="text-[11px] text-slate-400">
                        Redeemed {promo.usedCount || 0} time{(promo.usedCount || 0) === 1 ? '' : 's'}
                        {uniqueUsers > 0 ? ` across ${uniqueUsers} customer${uniqueUsers === 1 ? '' : 's'}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTogglePromo(promo)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                          promo.active
                            ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        {promo.active ? 'Pause' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEditPromo(promo)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#2874F0] hover:bg-blue-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePromo(promo)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50"
                        aria-label={`Delete ${promo.code}`}
                      >
                        <i className="fa-solid fa-trash"></i>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

