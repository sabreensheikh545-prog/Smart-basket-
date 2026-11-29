import React, { useEffect, useMemo, useState } from 'react';
import {
  Category,
  Order,
  OrderActivityEntry,
  Product,
  SELLER_REJECT_ORDER_REASONS,
  SellerProfile,
  calculateSellerOrderCommission,
  formatINR,
  getOrderStatusLabel,
  normalizeOrderStatus,
  normalizeSellerStatus,
} from '../types';

export type SellerOrderTabKey =
  | 'all'
  | 'new'
  | 'accepted'
  | 'processing'
  | 'ready_for_pickup'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'returned';

export function getSellerOrderTabBucket(ord: Order): Exclude<SellerOrderTabKey, 'all'> {
  const norm = normalizeOrderStatus(ord.status);
  if (norm === 'Cancelled') return 'cancelled';
  if (norm === 'Return Requested' || norm === 'Return Approved' || norm === 'Refunded') {
    return 'returned';
  }
  if (norm === 'Delivered') return 'delivered';
  if (norm === 'Shipped' || norm === 'Out for Delivery') return 'shipped';
  if (norm === 'Packed') return 'ready_for_pickup';
  if (norm === 'Processing') return 'processing';
  if (norm === 'Confirmed' && Boolean(ord.sellerAcceptedAt)) return 'accepted';
  return 'new';
}

export function getSellerOrderDisplayStatus(ord: Order): {
  label: string;
  toneClass: string;
  bucket: Exclude<SellerOrderTabKey, 'all'>;
} {
  const bucket = getSellerOrderTabBucket(ord);
  const norm = normalizeOrderStatus(ord.status);
  switch (bucket) {
    case 'new':
      return {
        label: 'New Order',
        toneClass: 'bg-blue-50 text-[#2874F0] border-blue-200',
        bucket,
      };
    case 'accepted':
      return {
        label: 'Accepted',
        toneClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        bucket,
      };
    case 'processing':
      return {
        label: 'Processing',
        toneClass: 'bg-amber-50 text-amber-800 border-amber-200',
        bucket,
      };
    case 'ready_for_pickup':
      return {
        label: 'Ready for Pickup',
        toneClass: 'bg-teal-50 text-teal-800 border-teal-200',
        bucket,
      };
    case 'shipped':
      return {
        label: norm === 'Out for Delivery' ? 'Out for Delivery' : 'Shipped',
        toneClass: 'bg-sky-50 text-sky-800 border-sky-200',
        bucket,
      };
    case 'delivered':
      return {
        label: 'Delivered',
        toneClass: 'bg-emerald-50 text-[#2E7D32] border-emerald-200',
        bucket,
      };
    case 'cancelled':
      return {
        label: ord.rejectedBySeller ? 'Rejected by Seller' : 'Cancelled',
        toneClass: 'bg-rose-50 text-rose-700 border-rose-200',
        bucket,
      };
    case 'returned':
      return {
        label: getOrderStatusLabel(ord.status),
        toneClass: 'bg-orange-50 text-orange-800 border-orange-200',
        bucket,
      };
  }
}

export function maskCustomerPhoneForSeller(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 4) return '••••••';
  return `••••••${digits.slice(-4)}`;
}

export function getCustomerAreaForSeller(address?: string, pincode?: string): string {
  const cleanAddr = String(address || '').trim();
  const cleanPin =
    String(pincode || '').replace(/\D/g, '').slice(0, 6) ||
    cleanAddr.match(/\b\d{6}\b/)?.[0] ||
    '';

  if (!cleanAddr) {
    return cleanPin ? `Bawana, Delhi · PIN ${cleanPin}` : 'Bawana, Delhi · PIN 110039';
  }

  const parts = cleanAddr
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  // Use last 2 locality/city segments so door/flat details stay concise while delivery area stays clear
  const areaPart = parts.length >= 2 ? parts.slice(-2).join(', ') : parts[0];
  const hasPinInArea = Boolean(cleanPin && areaPart.includes(cleanPin));
  if (cleanPin && !hasPinInArea) {
    return `${areaPart} · PIN ${cleanPin}`;
  }
  return areaPart;
}

export function getSellerOrderFinancials(sellingPrice: number, commissionPercent: number) {
  const safeGross = Math.max(0, Math.round((Number(sellingPrice) || 0) * 100) / 100);
  const safeRate = Math.max(0, Math.min(100, Number(commissionPercent) || 0));
  const commissionDeduction = Math.round(safeGross * (safeRate / 100) * 100) / 100;
  const netEarnings = Math.max(0, Math.round((safeGross - commissionDeduction) * 100) / 100);
  return {
    sellingPrice: safeGross,
    commissionPercent: safeRate,
    commissionDeduction,
    netEarnings,
  };
}

export function getOrderTimelineEntries(ord: Order): OrderActivityEntry[] {
  if (Array.isArray(ord.activityHistory) && ord.activityHistory.length > 0) {
    return [...ord.activityHistory].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }
  // Fallback synthesis for legacy orders placed before activityHistory existed
  const entries: OrderActivityEntry[] = [];
  if (ord.created_at) {
    entries.push({
      status: 'Pending',
      label: 'Order Placed',
      timestamp: ord.created_at,
      actor: ord.name || 'Customer',
      actorRole: 'customer',
    });
  }
  if (ord.confirmedAt) {
    entries.push({
      status: 'Confirmed',
      label: ord.sellerAcceptedAt ? 'Accepted by Seller' : 'Order Confirmed',
      timestamp: ord.sellerAcceptedAt || ord.confirmedAt,
      actor: ord.sellerAcceptedAt ? 'Seller' : 'Smart Basket',
      actorRole: ord.sellerAcceptedAt ? 'seller' : 'system',
    });
  }
  if (ord.processingAt) {
    entries.push({
      status: 'Processing',
      label: 'Processing',
      timestamp: ord.processingAt,
      actor: 'Seller',
      actorRole: 'seller',
    });
  }
  if (ord.readyForPickupAt || ord.packedAt) {
    entries.push({
      status: 'Packed',
      label: 'Ready for Pickup',
      timestamp: ord.readyForPickupAt || ord.packedAt || ord.created_at,
      actor: 'Seller',
      actorRole: 'seller',
    });
  }
  if (ord.shippedAt) {
    entries.push({
      status: 'Shipped',
      label: 'Shipped',
      timestamp: ord.shippedAt,
      actor: ord.courierName || 'Logistics Partner',
      actorRole: 'rider',
      note: ord.trackingId ? `AWB ${ord.trackingId}` : undefined,
    });
  }
  if (ord.deliveryOutForDeliveryAt) {
    entries.push({
      status: 'Out for Delivery',
      label: 'Out for Delivery',
      timestamp: ord.deliveryOutForDeliveryAt,
      actor: ord.deliveryBoyName || 'Delivery Partner',
      actorRole: 'rider',
    });
  }
  if (ord.deliveredAt) {
    entries.push({
      status: 'Delivered',
      label: 'Delivered',
      timestamp: ord.deliveredAt,
      actor: ord.deliveryBoyName || 'Delivery Partner',
      actorRole: 'rider',
    });
  }
  if (ord.cancelledAt || normalizeOrderStatus(ord.status) === 'Cancelled') {
    entries.push({
      status: 'Cancelled',
      label: ord.rejectedBySeller ? 'Rejected by Seller' : 'Cancelled',
      timestamp: ord.cancelledAt || ord.created_at,
      actor: ord.rejectedBy || (ord.rejectedBySeller ? 'Seller' : ord.name || 'Customer'),
      actorRole: ord.rejectedBySeller ? 'seller' : 'customer',
      note: ord.cancelReason,
    });
  }
  return entries.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
}

function getMaskedPaymentBadge(ord: Order): { label: string; isPrepaid: boolean } {
  const rawMethod = (ord.paymentMethod || '').toLowerCase();
  const isPrepaid =
    ord.paymentStatus === 'PAID' ||
    rawMethod.includes('online') ||
    rawMethod.includes('razorpay') ||
    rawMethod.includes('prepaid') ||
    rawMethod.includes('upi') ||
    rawMethod.includes('card');
  return isPrepaid
    ? { label: 'Prepaid Online (Token Masked)', isPrepaid: true }
    : { label: 'Cash on Delivery (COD)', isPrepaid: false };
}

interface SellerOrdersPanelProps {
  orders: Order[];
  sellerProfile: SellerProfile;
  commissionPercent: number;
  products?: Product[];
  categories?: Category[];
  categoryCommissions?: Record<string, number>;
  busyOrderIds: Record<number, boolean>;
  onAcceptOrder: (order: Order) => Promise<void>;
  onRejectOrder: (order: Order, reason: string) => Promise<void>;
  onAdvanceStage: (order: Order, nextStatus: 'Processing' | 'Packed') => Promise<void>;
  onOpenOrderDetail: (order: Order) => void;
  onOpenTracking: (order: Order) => void;
  onOpenInvoice: (order: Order) => void;
  onExportCsv: () => void;
}

const TAB_DEFINITIONS: { key: SellerOrderTabKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'new', label: 'New Orders' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'processing', label: 'Processing' },
  { key: 'ready_for_pickup', label: 'Ready for Pickup' },
  { key: 'shipped', label: 'Shipped' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'returned', label: 'Returned' },
];

const ORDERS_PER_PAGE = 8;

export const SellerOrdersPanel: React.FC<SellerOrdersPanelProps> = ({
  orders,
  sellerProfile,
  commissionPercent,
  products,
  categories,
  categoryCommissions,
  busyOrderIds,
  onAcceptOrder,
  onRejectOrder,
  onAdvanceStage,
  onOpenOrderDetail,
  onOpenTracking,
  onOpenInvoice,
  onExportCsv,
}) => {
  const [activeTab, setActiveTab] = useState<SellerOrderTabKey>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  // Reject Order Modal state
  const [rejectModalOrder, setRejectModalOrder] = useState<Order | null>(null);
  const [rejectReasonDraft, setRejectReasonDraft] = useState('');
  const [rejectError, setRejectError] = useState('');
  const [rejectSubmitting, setRejectSubmitting] = useState(false);

  const isApprovedSeller = normalizeSellerStatus(sellerProfile.status) === 'approved';

  const tabCounts = useMemo(() => {
    const counts: Record<SellerOrderTabKey, number> = {
      all: orders.length,
      new: 0,
      accepted: 0,
      processing: 0,
      ready_for_pickup: 0,
      shipped: 0,
      delivered: 0,
      cancelled: 0,
      returned: 0,
    };
    orders.forEach((ord) => {
      const bucket = getSellerOrderTabBucket(ord);
      counts[bucket] += 1;
    });
    return counts;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((ord) => {
      if (activeTab !== 'all' && getSellerOrderTabBucket(ord) !== activeTab) {
        return false;
      }
      if (!q) return true;
      const idStr = String(ord.id);
      const docStr = (ord.docId || '').toLowerCase();
      const nameStr = (ord.name || '').toLowerCase();
      const areaStr = getCustomerAreaForSeller(ord.address, ord.pincode).toLowerCase();
      const awbStr = (ord.trackingId || '').toLowerCase();
      const courierStr = (ord.courierName || '').toLowerCase();
      const itemsMatch = ord.items.some((it) =>
        (it.product_name || '').toLowerCase().includes(q)
      );
      return (
        idStr.includes(q) ||
        `#${idStr}`.includes(q) ||
        docStr.includes(q) ||
        nameStr.includes(q) ||
        areaStr.includes(q) ||
        awbStr.includes(q) ||
        courierStr.includes(q) ||
        itemsMatch
      );
    });
  }, [orders, activeTab, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / ORDERS_PER_PAGE));

  useEffect(() => {
    setPage(1);
  }, [activeTab, searchQuery]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const paginatedOrders = useMemo(() => {
    const start = (page - 1) * ORDERS_PER_PAGE;
    return filteredOrders.slice(start, start + ORDERS_PER_PAGE);
  }, [filteredOrders, page]);

  const openRejectModal = (ord: Order) => {
    if (!isApprovedSeller || busyOrderIds[ord.id]) return;
    setRejectModalOrder(ord);
    setRejectReasonDraft('');
    setRejectError('');
  };

  const closeRejectModal = () => {
    if (rejectSubmitting) return;
    setRejectModalOrder(null);
    setRejectReasonDraft('');
    setRejectError('');
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModalOrder || rejectSubmitting || busyOrderIds[rejectModalOrder.id]) return;
    const cleanReason = rejectReasonDraft.trim();
    if (cleanReason.length < 5) {
      setRejectError('Please provide a clear rejection reason (at least 5 characters).');
      return;
    }
    setRejectError('');
    setRejectSubmitting(true);
    try {
      await onRejectOrder(rejectModalOrder, cleanReason);
      setRejectModalOrder(null);
      setRejectReasonDraft('');
    } finally {
      setRejectSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & CSV Export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-extrabold text-slate-900">
              My Store Orders ({orders.length})
            </h1>
            {tabCounts.new > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-[#2874F0] text-white text-[11px] font-extrabold tabular-nums">
                {tabCounts.new} New
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Accept or reject new orders, prepare shipments, and review net seller earnings after{' '}
            {commissionPercent}% platform commission. Sensitive buyer tokens &amp; OTPs are masked.
          </p>
        </div>

        <button
          type="button"
          onClick={onExportCsv}
          className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition shrink-0"
        >
          <i className="fa-solid fa-file-csv text-[#FFE500]"></i>
          <span>Export Orders CSV</span>
        </button>
      </div>

      {/* Approval guard banner if not approved */}
      {!isApprovedSeller && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
          <i className="fa-solid fa-lock text-amber-700 mt-0.5 shrink-0"></i>
          <div>
            <p className="font-extrabold">Order Fulfillment Actions Locked</p>
            <p className="mt-0.5">
              Only approved sellers can accept, reject, or advance order preparation stages.
            </p>
          </div>
        </div>
      )}

      {/* Mobile-Responsive Status Tabs */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-2">
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap"
          role="tablist"
          aria-label="Seller order status tabs"
        >
          {TAB_DEFINITIONS.map((tab) => {
            const count = tabCounts[tab.key];
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.key)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 border ${
                  isActive
                    ? 'bg-[#2874F0] text-white border-[#2874F0] shadow-xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200/70 hover:border-[#2874F0]/50 hover:text-[#2874F0]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-extrabold tabular-nums ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : tab.key === 'new' && count > 0
                      ? 'bg-blue-100 text-[#2874F0]'
                      : 'bg-slate-200/80 text-slate-700'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Search & Result Counter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="relative flex-1 max-w-md">
          <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"></i>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Order ID, customer, area, product, or AWB..."
            className="w-full h-11 pl-9 pr-9 rounded-xl bg-white border border-slate-200 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2874F0]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center"
            >
              <i className="fa-solid fa-xmark text-xs"></i>
            </button>
          )}
        </div>

        <p className="text-xs text-slate-500 font-medium tabular-nums">
          Showing{' '}
          <strong className="text-slate-800">
            {filteredOrders.length === 0 ? 0 : (page - 1) * ORDERS_PER_PAGE + 1}–
            {Math.min(page * ORDERS_PER_PAGE, filteredOrders.length)}
          </strong>{' '}
          of <strong className="text-slate-800">{filteredOrders.length}</strong>{' '}
          {activeTab === 'all' ? 'orders' : `${TAB_DEFINITIONS.find((t) => t.key === activeTab)?.label.toLowerCase()} orders`}
        </p>
      </div>

      {/* Orders List */}
      {paginatedOrders.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200/80 p-10 text-center space-y-2.5">
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto">
            <i className="fa-solid fa-box-open text-lg"></i>
          </div>
          <h2 className="text-sm font-extrabold text-slate-900">
            {searchQuery.trim()
              ? 'No matching orders found'
              : `No ${
                  activeTab === 'all'
                    ? 'store'
                    : TAB_DEFINITIONS.find((t) => t.key === activeTab)?.label.toLowerCase()
                } orders`}
          </h2>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            {searchQuery.trim()
              ? 'Try clearing your search filter or switching to another status tab.'
              : 'Orders containing your listed products will appear here automatically in real time.'}
          </p>
          {(searchQuery.trim() || activeTab !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveTab('all');
              }}
              className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
            >
              View All Orders
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {paginatedOrders.map((ord) => {
            const display = getSellerOrderDisplayStatus(ord);
            const hasCategoryConfig =
              Boolean(categoryCommissions && Object.keys(categoryCommissions).length > 0) &&
              Array.isArray(products);
            const catBreakdown = hasCategoryConfig
              ? calculateSellerOrderCommission(ord, {
                  products,
                  categories,
                  seller: sellerProfile,
                  globalCommissionPercent: commissionPercent,
                  categoryCommissions,
                })
              : null;
            const financials = catBreakdown
              ? {
                  sellingPrice: catBreakdown.sellingPrice,
                  commissionPercent: catBreakdown.effectiveCommissionPercent,
                  commissionDeduction: catBreakdown.commissionAmount,
                  netEarnings: catBreakdown.netEarnings,
                }
              : getSellerOrderFinancials(ord.total_amount, commissionPercent);
            const payInfo = getMaskedPaymentBadge(ord);
            const totalUnits = ord.items.reduce((sum, it) => sum + Number(it.quantity || 0), 0);
            const customerArea = getCustomerAreaForSeller(ord.address, ord.pincode);
            const maskedContact = maskCustomerPhoneForSeller(ord.phone);
            const isBusy = Boolean(busyOrderIds[ord.id]);
            const timeline = getOrderTimelineEntries(ord);
            const latestActivity = timeline[0];

            return (
              <article
                key={ord.docId || ord.id}
                className="bg-white rounded-xl border border-slate-200/90 hover:border-[#2874F0]/40 transition overflow-hidden"
              >
                {/* Card Top Strip: Order ID, Date, Status */}
                <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenOrderDetail(ord)}
                      className="font-mono text-sm font-extrabold text-slate-900 hover:text-[#2874F0] tabular-nums transition"
                    >
                      Order #{ord.id}
                    </button>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      <i className="fa-regular fa-clock mr-1"></i>
                      {new Date(ord.created_at).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                        payInfo.isPrepaid
                          ? 'bg-emerald-50 text-[#2E7D32]'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      <i
                        className={`fa-solid ${
                          payInfo.isPrepaid ? 'fa-shield-halved' : 'fa-money-bill-wave'
                        } text-[9px]`}
                      ></i>
                      {payInfo.label}
                    </span>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-extrabold uppercase tracking-wide shrink-0 ${display.toneClass}`}
                  >
                    {display.label}
                  </span>
                </div>

                {/* Card Body: Customer Area/Masked Contact + Items + Earnings Breakdown */}
                <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Customer & Items (Left 8 cols) */}
                  <div className="lg:col-span-8 space-y-3 min-w-0">
                    {/* Customer Area & Masked Contact */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700">
                      <span className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                        <i className="fa-regular fa-user text-[#2874F0]"></i>
                        {ord.name}
                      </span>
                      <span
                        className="font-mono text-slate-600 inline-flex items-center gap-1"
                        title="Customer contact masked for buyer privacy"
                      >
                        <i className="fa-solid fa-phone text-slate-400 text-[10px]"></i>
                        {maskedContact}
                      </span>
                      <span className="text-slate-600 inline-flex items-center gap-1 min-w-0">
                        <i className="fa-solid fa-location-dot text-slate-400 text-[10px] shrink-0"></i>
                        <span className="truncate">{customerArea}</span>
                      </span>
                    </div>

                    {/* Product Items */}
                    <div className="divide-y divide-slate-100 rounded-lg border border-slate-100 bg-slate-50/40">
                      {ord.items.map((it, idx) => (
                        <div
                          key={`${ord.id}_item_${it.id || idx}`}
                          className="p-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <img
                              src={it.product_image}
                              alt={it.product_name}
                              referrerPolicy="no-referrer"
                              className="w-11 h-11 rounded-lg object-cover bg-white border border-slate-200/70 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                {it.product_name}
                              </p>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                                {it.selectedVariant && (
                                  <span className="font-semibold text-[#2874F0]">
                                    {it.selectedVariant}
                                  </span>
                                )}
                                <span className="font-mono tabular-nums">
                                  Qty: <strong className="text-slate-800">{it.quantity}</strong> ×{' '}
                                  {formatINR(it.price)}
                                </span>
                              </div>
                            </div>
                          </div>
                          <span className="font-mono text-xs sm:text-sm font-extrabold text-slate-900 tabular-nums shrink-0">
                            {formatINR(it.price * it.quantity)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Rejection / Cancellation Reason Callout */}
                    {display.bucket === 'cancelled' && ord.cancelReason && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                        <span className="font-extrabold">
                          {ord.rejectedBySeller ? 'Seller Rejection Reason: ' : 'Cancellation Reason: '}
                        </span>
                        <span>{ord.cancelReason}</span>
                      </div>
                    )}

                    {/* Tracking Info if available */}
                    {(ord.courierName || ord.trackingId) && (
                      <p className="text-[11px] text-slate-600 font-mono">
                        <i className="fa-solid fa-truck-fast text-[#2874F0] mr-1.5"></i>
                        {ord.courierName || 'Courier'}
                        {ord.trackingId ? ` · AWB ${ord.trackingId}` : ''}
                        {ord.trackingNote ? ` · ${ord.trackingNote}` : ''}
                      </p>
                    )}

                    {/* Latest Activity Audit Line */}
                    {latestActivity && (
                      <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                        <i className="fa-solid fa-clock-rotate-left text-slate-400"></i>
                        <span>
                          Last update: <strong className="text-slate-700">{latestActivity.label}</strong> by{' '}
                          <span className="font-semibold text-slate-700">{latestActivity.actor}</span> ·{' '}
                          {new Date(latestActivity.timestamp).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </p>
                    )}
                  </div>

                  {/* Financial Breakdown (Right 4 cols) */}
                  <div className="lg:col-span-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 flex flex-col justify-between gap-2.5">
                    <div className="space-y-1.5 text-xs">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                        Seller Earnings Breakdown ({totalUnits} {totalUnits === 1 ? 'unit' : 'units'})
                      </p>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600">Selling Price</span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          {formatINR(financials.sellingPrice)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600">
                          Commission ({financials.commissionPercent}%)
                        </span>
                        <span className="font-mono font-semibold text-rose-600 tabular-nums">
                          −{formatINR(financials.commissionDeduction)}
                        </span>
                      </div>
                      <div className="pt-2 mt-1 border-t border-slate-200 flex items-center justify-between gap-2">
                        <span className="font-extrabold text-slate-900">Net Seller Earnings</span>
                        <span
                          className={`font-mono text-sm font-extrabold tabular-nums ${
                            display.bucket === 'cancelled' || display.bucket === 'returned'
                              ? 'text-slate-400 line-through'
                              : 'text-[#2E7D32]'
                          }`}
                        >
                          {formatINR(financials.netEarnings)}
                        </span>
                      </div>
                    </div>

                    <p className="text-[10px] text-slate-500 leading-relaxed">
                      {display.bucket === 'delivered'
                        ? 'Credited to seller wallet after delivery confirmation.'
                        : display.bucket === 'cancelled'
                        ? 'Order cancelled — excluded from seller payout.'
                        : 'Net payout unlocks automatically upon delivery.'}
                    </p>
                  </div>
                </div>

                {/* Card Footer: Workflow & Utility Actions */}
                <div className="px-4 py-3 border-t border-slate-100 bg-white flex flex-wrap items-center justify-between gap-2">
                  {/* Primary Workflow Buttons (Accept/Reject or Stage Progression) */}
                  <div className="flex flex-wrap items-center gap-2">
                    {display.bucket === 'new' && (
                      <>
                        <button
                          type="button"
                          disabled={!isApprovedSeller || isBusy}
                          onClick={() => void onAcceptOrder(ord)}
                          className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                        >
                          <i
                            className={`fa-solid ${
                              isBusy ? 'fa-spinner fa-spin' : 'fa-circle-check'
                            }`}
                          ></i>
                          <span>{isBusy ? 'Updating...' : 'Accept Order'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!isApprovedSeller || isBusy}
                          onClick={() => openRejectModal(ord)}
                          className="min-h-[40px] px-3.5 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50 disabled:cursor-not-allowed text-rose-700 text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                        >
                          <i className="fa-solid fa-ban"></i>
                          <span>Reject</span>
                        </button>
                      </>
                    )}

                    {display.bucket === 'accepted' && (
                      <button
                        type="button"
                        disabled={!isApprovedSeller || isBusy}
                        onClick={() => void onAdvanceStage(ord, 'Processing')}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                      >
                        <i
                          className={`fa-solid ${
                            isBusy ? 'fa-spinner fa-spin' : 'fa-gears'
                          }`}
                        ></i>
                        <span>{isBusy ? 'Updating...' : 'Start Processing'}</span>
                      </button>
                    )}

                    {display.bucket === 'processing' && (
                      <button
                        type="button"
                        disabled={!isApprovedSeller || isBusy}
                        onClick={() => void onAdvanceStage(ord, 'Packed')}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                      >
                        <i
                          className={`fa-solid ${
                            isBusy ? 'fa-spinner fa-spin' : 'fa-box-check'
                          }`}
                        ></i>
                        <span>{isBusy ? 'Updating...' : 'Mark Ready for Pickup'}</span>
                      </button>
                    )}

                    {display.bucket === 'ready_for_pickup' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-800 bg-teal-50 border border-teal-200 px-3 py-2 rounded-lg">
                        <i className="fa-solid fa-qrcode"></i>
                        Ready for Rider Pickup Scan
                      </span>
                    )}
                  </div>

                  {/* Secondary Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                    <button
                      type="button"
                      onClick={() => onOpenOrderDetail(ord)}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 transition"
                    >
                      <i className="fa-solid fa-clock-rotate-left text-[#2874F0] text-[11px]"></i>
                      <span>Details &amp; History</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenInvoice(ord)}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 transition"
                    >
                      <i className="fa-solid fa-print text-slate-600 text-[11px]"></i>
                      <span>Invoice</span>
                    </button>
                    {display.bucket !== 'cancelled' && display.bucket !== 'delivered' && (
                      <button
                        type="button"
                        disabled={!isApprovedSeller || isBusy}
                        onClick={() => onOpenTracking(ord)}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2874F0] disabled:opacity-50 disabled:cursor-not-allowed text-xs font-bold inline-flex items-center gap-1.5 transition"
                      >
                        <i className="fa-solid fa-truck-fast text-[11px]"></i>
                        <span>Tracking</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination Controls */}
      {filteredOrders.length > ORDERS_PER_PAGE && (
        <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-600 font-semibold tabular-nums">
            Page <strong className="text-slate-900">{page}</strong> of{' '}
            <strong className="text-slate-900">{totalPages}</strong>
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold text-slate-700 transition"
            >
              <i className="fa-solid fa-chevron-left mr-1 text-[10px]"></i>
              Prev
            </button>

            <div className="hidden sm:flex items-center gap-1">
              {Array.from({ length: totalPages }, (_, idx) => idx + 1)
                .filter((pNum) => {
                  if (totalPages <= 7) return true;
                  return Math.abs(pNum - page) <= 1 || pNum === 1 || pNum === totalPages;
                })
                .map((pNum, idx, arr) => {
                  const prevNum = arr[idx - 1];
                  const showEllipsis = prevNum !== undefined && pNum - prevNum > 1;
                  return (
                    <React.Fragment key={pNum}>
                      {showEllipsis && (
                        <span className="px-1.5 text-xs text-slate-400">…</span>
                      )}
                      <button
                        type="button"
                        onClick={() => setPage(pNum)}
                        className={`w-9 h-9 rounded-lg text-xs font-extrabold tabular-nums transition ${
                          pNum === page
                            ? 'bg-[#2874F0] text-white'
                            : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {pNum}
                      </button>
                    </React.Fragment>
                  );
                })}
            </div>

            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold text-slate-700 transition"
            >
              Next
              <i className="fa-solid fa-chevron-right ml-1 text-[10px]"></i>
            </button>
          </div>
        </div>
      )}

      {/* Mandatory Rejection Reason Modal */}
      {rejectModalOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={closeRejectModal}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-rose-600 text-white flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold">
                  Reject Order #{rejectModalOrder.id}
                </h2>
                <p className="text-[11px] text-rose-100 mt-0.5">
                  A rejection reason is required and will be logged in order history &amp; shared with the buyer.
                </p>
              </div>
              <button
                type="button"
                onClick={closeRejectModal}
                disabled={rejectSubmitting}
                className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center text-white transition shrink-0"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleConfirmReject} className="p-5 space-y-4">
              <div>
                <p className="text-xs font-bold text-slate-700 mb-2">
                  Select a quick reason
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {SELLER_REJECT_ORDER_REASONS.map((preset) => {
                    const selected = rejectReasonDraft.trim() === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setRejectReasonDraft(preset);
                          setRejectError('');
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border text-left transition ${
                          selected
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-rose-300 hover:bg-rose-50'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mandatory Rejection Reason <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={rejectReasonDraft}
                  onChange={(e) => {
                    setRejectReasonDraft(e.target.value);
                    if (rejectError) setRejectError('');
                  }}
                  maxLength={350}
                  placeholder="Explain clearly why this order cannot be fulfilled (min. 5 characters)..."
                  className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-rose-500"
                />
                <div className="mt-1 flex items-center justify-between text-[11px]">
                  <span className={rejectError ? 'text-rose-600 font-semibold' : 'text-slate-400'}>
                    {rejectError || 'Stock will be automatically restored on rejection.'}
                  </span>
                  <span className="font-mono text-slate-400 tabular-nums">
                    {rejectReasonDraft.trim().length}/350
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={rejectSubmitting}
                  onClick={closeRejectModal}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={rejectSubmitting || rejectReasonDraft.trim().length < 5}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                >
                  <i className={`fa-solid ${rejectSubmitting ? 'fa-spinner fa-spin' : 'fa-ban'}`}></i>
                  <span>{rejectSubmitting ? 'Rejecting...' : 'Confirm Reject Order'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
