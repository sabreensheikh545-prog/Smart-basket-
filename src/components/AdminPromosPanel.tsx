import React, { useEffect, useMemo, useState } from 'react';
import {
  deletePromoCodeFirestore,
  saveDeliverySettingsFirestore,
  savePromoCodeFirestore,
  subscribeCouponAuditLogsFirestore,
  togglePromoCodeActiveFirestore,
} from '../services/firestoreService';
import {
  Category,
  CouponAuditEventType,
  CouponAuditLog,
  DeliverySettings,
  Order,
  PromoCode,
  SellerProfile,
  formatINR,
  isPromoExpired,
  isPromoNotStarted,
  normalizeOrderStatus,
  normalizeSellerStatus,
} from '../types';

interface Props {
  deliverySettings: DeliverySettings;
  promoCodes: PromoCode[];
  categories?: Category[];
  sellers?: SellerProfile[];
  orders?: Order[];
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

const AUDIT_EVENT_STYLES: Record<CouponAuditEventType, string> = {
  CREATED: 'bg-blue-50 text-[#2874F0] border-blue-200',
  UPDATED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  ACTIVATED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  DEACTIVATED: 'bg-amber-50 text-amber-800 border-amber-200',
  DELETED: 'bg-rose-50 text-rose-700 border-rose-200',
  REDEEMED: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  RESTORED: 'bg-purple-50 text-purple-800 border-purple-200',
  REJECTED: 'bg-rose-100 text-rose-800 border-rose-300',
};

export const AdminPromosPanel: React.FC<Props> = ({
  deliverySettings,
  promoCodes,
  categories = [],
  sellers = [],
  orders = [],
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

  // Real-time Coupon Audit Logs (`couponAuditLogs`)
  const [auditLogs, setAuditLogs] = useState<CouponAuditLog[]>([]);
  const [auditFilterEvent, setAuditFilterEvent] = useState<'ALL' | CouponAuditEventType>('ALL');
  const [auditSearch, setAuditSearch] = useState('');

  useEffect(() => {
    const unsub = subscribeCouponAuditLogsFirestore((logs) => {
      setAuditLogs(logs);
    });
    return () => unsub();
  }, []);

  // Coupon create/edit form state
  const [editingDocId, setEditingDocId] = useState<string | undefined>(undefined);
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'flat' | 'percent'>('percent');
  const [discountValue, setDiscountValue] = useState('10');
  const [maxDiscount, setMaxDiscount] = useState('');
  const [minOrderValue, setMinOrderValue] = useState('299');
  const [startsAt, setStartsAt] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [maxTotalUses, setMaxTotalUses] = useState('');
  const [maxUsesPerUser, setMaxUsesPerUser] = useState('1');
  const [combinable, setCombinable] = useState(false);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<number[]>([]);
  const [selectedSellerIds, setSelectedSellerIds] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [active, setActive] = useState(true);

  const selectableCategories = useMemo(
    () => categories.filter((c) => c.isActive !== false),
    [categories]
  );

  const selectableSellers = useMemo(() => {
    const list: { id: string; label: string }[] = [
      { id: 'smart-basket-store', label: 'Smart Basket Official' },
    ];
    sellers.forEach((s) => {
      if (normalizeSellerStatus(s.status) !== 'approved') return;
      const sid = (s.uid || s.docId || s.id || '').trim();
      if (!sid || list.some((item) => item.id === sid)) return;
      list.push({ id: sid, label: s.storeName || s.ownerName || sid });
    });
    return list;
  }, [sellers]);

  const categoryNameById = useMemo(() => {
    const map = new Map<number, string>();
    categories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [categories]);

  const sellerNameById = useMemo(() => {
    const map = new Map<string, string>();
    map.set('smart-basket-store', 'Smart Basket Official');
    sellers.forEach((s) => {
      const label = s.storeName || s.ownerName || s.email;
      if (s.uid) map.set(s.uid, label);
      if (s.docId) map.set(s.docId, label);
      if (s.id) map.set(s.id, label);
    });
    return map;
  }, [sellers]);

  // Real-time usage & discount report per coupon derived from live `orders` + `coupons`
  const couponMetrics = useMemo(() => {
    const discountByCode = new Map<string, { totalDiscount: number; activeOrders: number; restoredOrders: number }>();
    orders.forEach((ord) => {
      const c = (ord.couponCode || '').trim().toUpperCase();
      if (!c) return;
      const cur = discountByCode.get(c) || { totalDiscount: 0, activeOrders: 0, restoredOrders: 0 };
      const st = normalizeOrderStatus(ord.status);
      if (st === 'Cancelled' || st === 'Refunded' || ord.paymentStatus === 'FAILED') {
        cur.restoredOrders += 1;
      } else {
        cur.activeOrders += 1;
        cur.totalDiscount += Math.max(0, Number(ord.couponDiscount || 0));
      }
      discountByCode.set(c, cur);
    });

    const totalRedemptions = promoCodes.reduce((sum, p) => sum + Math.max(0, Number(p.usedCount || 0)), 0);
    const totalDiscountGiven = Array.from(discountByCode.values()).reduce(
      (sum, entry) => sum + entry.totalDiscount,
      0
    );
    const liveActiveCount = promoCodes.filter(
      (p) => p.active && !isPromoExpired(p) && !isPromoNotStarted(p)
    ).length;
    const scheduledCount = promoCodes.filter((p) => p.active && isPromoNotStarted(p)).length;
    const expiredCount = promoCodes.filter((p) => isPromoExpired(p)).length;

    return {
      discountByCode,
      totalRedemptions,
      totalDiscountGiven,
      liveActiveCount,
      scheduledCount,
      expiredCount,
    };
  }, [promoCodes, orders]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toUpperCase();
    return auditLogs.filter((log) => {
      if (auditFilterEvent !== 'ALL' && log.eventType !== auditFilterEvent) return false;
      if (!q) return true;
      return (
        log.couponCode.toUpperCase().includes(q) ||
        log.summary.toUpperCase().includes(q) ||
        (log.orderNumber || '').toUpperCase().includes(q) ||
        (log.actorEmail || '').toUpperCase().includes(q)
      );
    });
  }, [auditLogs, auditFilterEvent, auditSearch]);

  const toggleCategorySelection = (catId: number) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const toggleSellerSelection = (sellerId: string) => {
    setSelectedSellerIds((prev) =>
      prev.includes(sellerId) ? prev.filter((id) => id !== sellerId) : [...prev, sellerId]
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
    setDiscountType('percent');
    setDiscountValue('10');
    setMaxDiscount('');
    setMinOrderValue('299');
    setStartsAt('');
    setExpiresAt('');
    setMaxTotalUses('');
    setMaxUsesPerUser('1');
    setCombinable(false);
    setSelectedCategoryIds([]);
    setSelectedSellerIds([]);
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
    setStartsAt(promo.startsAt ? promo.startsAt.slice(0, 10) : '');
    setExpiresAt(promo.expiresAt ? promo.expiresAt.slice(0, 10) : '');
    setMaxTotalUses(promo.maxTotalUses ? String(promo.maxTotalUses) : '');
    setMaxUsesPerUser(promo.maxUsesPerUser ? String(promo.maxUsesPerUser) : '');
    setCombinable(promo.combinable !== false);
    setSelectedCategoryIds(Array.isArray(promo.categoryIds) ? promo.categoryIds : []);
    setSelectedSellerIds(Array.isArray(promo.sellerIds) ? promo.sellerIds : []);
    setDescription(promo.description || '');
    setActive(promo.active);
  };

  const handleSavePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    showLoader('Saving coupon to Firestore...');
    const res = await savePromoCodeFirestore({
      docId: editingDocId,
      code,
      discountType,
      discountValue: Number(discountValue),
      maxDiscount: maxDiscount.trim() ? Number(maxDiscount) : undefined,
      minOrderValue: Number(minOrderValue),
      startsAt: startsAt.trim() || undefined,
      expiresAt: expiresAt.trim() || undefined,
      maxTotalUses: maxTotalUses.trim() ? Number(maxTotalUses) : undefined,
      maxUsesPerUser: maxUsesPerUser.trim() ? Number(maxUsesPerUser) : undefined,
      combinable,
      categoryIds: selectedCategoryIds.length > 0 ? selectedCategoryIds : undefined,
      sellerIds: selectedSellerIds.length > 0 ? selectedSellerIds : undefined,
      description,
      active,
    });
    hideLoader();
    if (res.success) {
      resetPromoForm();
      showModal({ title: 'Coupon Saved', message: res.message, type: 'success' });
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
      message: 'Buyers will no longer be able to redeem this coupon at checkout. Past audit logs remain preserved.',
      type: 'error',
      confirmText: 'Delete',
      onConfirm: async () => {
        showLoader('Deleting coupon...');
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">
            Admin Coupon Manager &amp; Delivery Rules
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Server-enforced Firestore coupons (<span className="font-mono">coupons/&#123;couponId&#125;</span>) with atomic usage limits, targeting, stackability rules, and live audit logs (<span className="font-mono">couponAuditLogs</span>).
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-[#2874F0] text-[11px] font-extrabold self-start sm:self-auto">
          <i className="fa-solid fa-shield-halved text-[10px]"></i>
          <span>Backend Validated</span>
        </span>
      </div>

      {/* Real-Time Coupon Performance KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Live Coupons</p>
          <p className="text-2xl font-extrabold text-[#2874F0] mt-1 tabular-nums">
            {couponMetrics.liveActiveCount}
            <span className="text-xs font-semibold text-slate-400 ml-1">/ {promoCodes.length}</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {couponMetrics.scheduledCount} scheduled · {couponMetrics.expiredCount} expired
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Redemptions</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {couponMetrics.totalRedemptions}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Atomic net redemptions</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Discount Disbursed</p>
          <p className="text-2xl font-extrabold text-[#2E7D32] mt-1 font-mono tabular-nums">
            {formatINR(couponMetrics.totalDiscountGiven)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Across non-cancelled orders</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Audit Events</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {auditLogs.length}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {auditLogs.filter((l) => l.eventType === 'RESTORED').length} auto-restored
          </p>
        </div>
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

      {/* Create / Edit Coupon + Active Coupons Usage List */}
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 shadow-xs p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <i className="fa-solid fa-ticket text-[#2874F0]"></i>
              <span>{editingDocId ? `Edit Coupon: ${code}` : 'Create New Coupon'}</span>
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
                minLength={3}
                maxLength={32}
                disabled={Boolean(editingDocId)}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                placeholder="Enter uppercase coupon code"
                className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-mono font-bold uppercase placeholder:font-sans placeholder:normal-case placeholder:font-normal focus:bg-white focus:border-[#2874F0] focus:outline-none disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Discount Type *
                </label>
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as 'flat' | 'percent')}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold focus:bg-white focus:border-[#2874F0] focus:outline-none"
                >
                  <option value="percent">PERCENTAGE (%)</option>
                  <option value="flat">FIXED (₹)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {discountType === 'percent' ? 'Discount Value (%)' : 'Fixed Discount (₹)'} *
                </label>
                <input
                  type="number"
                  min="1"
                  max={discountType === 'percent' ? 100 : undefined}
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
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Max Discount Cap (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={discountType !== 'percent'}
                  value={discountType === 'percent' ? maxDiscount : ''}
                  onChange={(e) => setMaxDiscount(e.target.value)}
                  placeholder={discountType === 'percent' ? 'Optional cap' : 'N/A for Fixed'}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none disabled:opacity-50"
                />
              </div>
            </div>

            {/* Start & Expiry Dates */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Start Date <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  type="date"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>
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
            </div>

            {/* Global & Per-Customer Usage Limits */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Total Usage Limit
                </label>
                <input
                  type="number"
                  min="1"
                  max="1000000"
                  value={maxTotalUses}
                  onChange={(e) => setMaxTotalUses(e.target.value)}
                  placeholder="Blank = unlimited"
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Per-Customer Limit
                </label>
                <input
                  type="number"
                  min="1"
                  max="1000"
                  value={maxUsesPerUser}
                  onChange={(e) => setMaxUsesPerUser(e.target.value)}
                  placeholder="Blank = unlimited"
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>
            </div>

            {/* Category Targeting */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Category Targeting
                </label>
                {selectedCategoryIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryIds([])}
                    className="text-[11px] font-bold text-[#2874F0] hover:underline"
                  >
                    All Categories
                  </button>
                )}
              </div>
              {selectableCategories.length === 0 ? (
                <p className="text-[11px] text-slate-400">Applies to all categories by default.</p>
              ) : (
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 max-h-28 overflow-y-auto flex flex-wrap gap-1.5">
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
                  ? 'All categories eligible.'
                  : `Restricted to ${selectedCategoryIds.length} selected categor${
                      selectedCategoryIds.length === 1 ? 'y' : 'ies'
                    }.`}
              </p>
            </div>

            {/* Seller Targeting */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Seller Targeting
                </label>
                {selectedSellerIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedSellerIds([])}
                    className="text-[11px] font-bold text-[#2874F0] hover:underline"
                  >
                    All Sellers
                  </button>
                )}
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 max-h-28 overflow-y-auto flex flex-wrap gap-1.5">
                {selectableSellers.map((seller) => {
                  const checked = selectedSellerIds.includes(seller.id);
                  return (
                    <button
                      key={seller.id}
                      type="button"
                      onClick={() => toggleSellerSelection(seller.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition ${
                        checked
                          ? 'bg-[#2874F0] text-white border-[#2874F0]'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0]'
                      }`}
                    >
                      {checked && <i className="fa-solid fa-check mr-1 text-[9px]"></i>}
                      {seller.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] text-slate-500 mt-1">
                {selectedSellerIds.length === 0
                  ? 'Valid across all approved sellers.'
                  : `Restricted to ${selectedSellerIds.length} selected seller${
                      selectedSellerIds.length === 1 ? '' : 's'
                    }.`}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Customer Offer Description (optional)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Shown on Cart & Checkout offer cards"
                className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs focus:bg-white focus:border-[#2874F0] focus:outline-none"
              />
            </div>

            {/* Combinable / Stackable Rule + Active Switch */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2">
              <label className="flex items-start gap-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={combinable}
                  onChange={(e) => setCombinable(e.target.checked)}
                  className="w-4 h-4 accent-[#2874F0] mt-0.5 shrink-0"
                />
                <span>
                  Combinable / Stackable with Smart Coins
                  <span className="block text-[10px] font-normal text-slate-500">
                    When unchecked, Smart Coins redemption is disabled on backend &amp; checkout whenever this coupon is applied.
                  </span>
                </span>
              </label>

              <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 cursor-pointer pt-1 border-t border-slate-200/80">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="w-4 h-4 accent-[#2874F0] shrink-0"
                />
                <span>Active (redeemable by customers during scheduled window)</span>
              </label>
            </div>

            <button
              type="submit"
              className="w-full h-10 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold uppercase tracking-wide transition shadow-xs"
            >
              {editingDocId ? 'Update Coupon' : 'Create Coupon'}
            </button>
          </form>
        </div>

        {/* Real-Time Coupons List & Usage Reports */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 shadow-xs p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-sm font-extrabold text-slate-900">
              Coupons &amp; Usage Report ({promoCodes.length})
            </h2>
            <span className="text-[11px] font-semibold text-slate-500">
              {couponMetrics.liveActiveCount} live right now
            </span>
          </div>

          {promoCodes.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No coupons created yet. Use the form on the left to publish your first real Firestore coupon.
            </div>
          ) : (
            <div className="space-y-3">
              {promoCodes.map((promo) => {
                const expired = isPromoExpired(promo);
                const notStarted = isPromoNotStarted(promo);
                const catNames = (promo.categoryIds || [])
                  .map((id) => categoryNameById.get(id))
                  .filter((n): n is string => Boolean(n));
                const selNames = (promo.sellerIds || [])
                  .map((id) => sellerNameById.get(id) || id)
                  .filter(Boolean);
                const uniqueUsers = promo.usageByUser
                  ? Object.values(promo.usageByUser).filter((count) => Number(count) > 0).length
                  : 0;
                const usedCount = Math.max(0, Number(promo.usedCount || 0));
                const usagePct =
                  promo.maxTotalUses && promo.maxTotalUses > 0
                    ? Math.min(100, Math.round((usedCount / promo.maxTotalUses) * 100))
                    : null;
                const orderStats = couponMetrics.discountByCode.get(promo.code.toUpperCase());

                return (
                  <div
                    key={promo.docId || promo.code}
                    className={`p-3.5 rounded-xl border flex flex-col gap-2.5 ${
                      promo.active && !expired && !notStarted
                        ? 'border-slate-200 bg-white'
                        : 'border-slate-200 bg-slate-50/90 opacity-90'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-md border border-dashed border-[#2874F0] bg-[#FFE500]/35 text-[#1a4fb8] font-mono text-xs font-extrabold">
                            {promo.code}
                          </span>
                          <span className="text-xs font-extrabold text-slate-900">
                            {promo.discountType === 'percent'
                              ? `${promo.discountValue}% OFF${
                                  promo.maxDiscount ? ` (cap ${formatINR(promo.maxDiscount)})` : ''
                                }`
                              : `Fixed ${formatINR(promo.discountValue)} OFF`}
                          </span>
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                            {promo.discountType === 'percent' ? 'PERCENTAGE' : 'FIXED'}
                          </span>
                          {expired ? (
                            <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                              Expired
                            </span>
                          ) : notStarted ? (
                            <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">
                              Scheduled
                            </span>
                          ) : (
                            <span
                              className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                                promo.active
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {promo.active ? 'Active' : 'Inactive'}
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-slate-600">
                          Min order: <span className="font-bold text-slate-800">{formatINR(promo.minOrderValue)}</span>
                          {promo.description ? ` · ${promo.description}` : ''}
                        </p>

                        {/* Configuration Badges */}
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold pt-0.5">
                          <span
                            className={`px-2 py-0.5 rounded border ${
                              promo.combinable === false
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-blue-50 text-[#2874F0] border-blue-200'
                            }`}
                          >
                            {promo.combinable === false ? 'Non-Stackable' : 'Stackable'}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {catNames.length > 0 ? `Cat: ${catNames.join(', ')}` : 'All Categories'}
                          </span>
                          {selNames.length > 0 && (
                            <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-200">
                              Sellers: {selNames.join(', ')}
                            </span>
                          )}
                          {promo.maxTotalUses ? (
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                              Global Cap: {usedCount}/{promo.maxTotalUses}
                            </span>
                          ) : null}
                          {promo.maxUsesPerUser ? (
                            <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                              {promo.maxUsesPerUser}/customer
                            </span>
                          ) : null}
                          {promo.startsAt && (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
                              From: {promo.startsAt.slice(0, 10)}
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
                              {expired ? 'Expired' : 'Until'}: {promo.expiresAt.slice(0, 10)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleTogglePromo(promo)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                            promo.active
                              ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          }`}
                        >
                          {promo.active ? 'Deactivate' : 'Activate'}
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

                    {/* Per-Coupon Live Usage Progress & Savings Footer */}
                    <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600">
                        <span>
                          Redeemed: <strong className="text-slate-900">{usedCount}</strong>
                          {promo.maxTotalUses ? ` / ${promo.maxTotalUses}` : ''}
                        </span>
                        <span>
                          Customers: <strong className="text-slate-900">{uniqueUsers}</strong>
                        </span>
                        {orderStats && orderStats.totalDiscount > 0 && (
                          <span className="text-[#2E7D32] font-bold">
                            Disbursed: {formatINR(orderStats.totalDiscount)} ({orderStats.activeOrders} orders)
                          </span>
                        )}
                      </div>
                      {usagePct !== null && (
                        <div className="flex items-center gap-2 min-w-[120px]">
                          <div className="flex-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                usagePct >= 100 ? 'bg-rose-500' : 'bg-[#2874F0]'
                              }`}
                              style={{ width: `${usagePct}%` }}
                            />
                          </div>
                          <span className="text-[10px] font-bold text-slate-500 tabular-nums">
                            {usagePct}%
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Real-Time Coupon Audit Logs (`couponAuditLogs`) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <i className="fa-solid fa-clipboard-list text-[#2874F0]"></i>
              <span>Real-Time Coupon Audit Logs ({filteredAuditLogs.length})</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Immutable trail of coupon creation, edits, redemptions, and automatic cancellation/payment-failure restorations (<span className="font-mono">couponAuditLogs</span>).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filter by code, order, email..."
              className="h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium focus:bg-white focus:border-[#2874F0] focus:outline-none w-48"
            />
            <select
              value={auditFilterEvent}
              onChange={(e) => setAuditFilterEvent(e.target.value as 'ALL' | CouponAuditEventType)}
              className="h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 focus:bg-white focus:border-[#2874F0] focus:outline-none"
            >
              <option value="ALL">All Events</option>
              <option value="REDEEMED">Redeemed</option>
              <option value="RESTORED">Restored</option>
              <option value="CREATED">Created</option>
              <option value="UPDATED">Updated</option>
              <option value="ACTIVATED">Activated</option>
              <option value="DEACTIVATED">Deactivated</option>
              <option value="DELETED">Deleted</option>
            </select>
          </div>
        </div>

        {filteredAuditLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No coupon audit events recorded yet. Every coupon creation, edit, redemption, and order-cancellation restore will appear here in real time.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-2.5">Timestamp</th>
                  <th className="px-4 py-2.5">Coupon</th>
                  <th className="px-4 py-2.5">Event</th>
                  <th className="px-4 py-2.5">Actor / Order</th>
                  <th className="px-4 py-2.5">Discount</th>
                  <th className="px-4 py-2.5">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAuditLogs.slice(0, 60).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap font-mono text-[11px]">
                      {new Date(log.createdAt).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className="font-mono font-extrabold text-[#2874F0] bg-blue-50 px-2 py-0.5 rounded">
                        {log.couponCode}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-extrabold uppercase ${
                          AUDIT_EVENT_STYLES[log.eventType] || 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {log.eventType}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                      <div className="font-semibold">
                        {log.orderNumber || (log.orderId ? `Order #${log.orderId}` : log.actorRole || 'admin')}
                      </div>
                      {log.actorEmail && (
                        <div className="text-[10px] text-slate-400">{log.actorEmail}</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-bold whitespace-nowrap">
                      {log.discountAmount !== undefined && log.discountAmount !== null ? (
                        <span className={log.eventType === 'RESTORED' ? 'text-purple-700' : 'text-[#2E7D32]'}>
                          {log.eventType === 'RESTORED' ? '+' : '−'}
                          {formatINR(log.discountAmount)}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 max-w-md">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
