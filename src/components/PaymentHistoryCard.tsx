import React, { useMemo, useState } from 'react';
import {
  Order,
  PaymentLedgerRecord,
  PaymentRefundStatus,
  formatINR,
  isOnlinePaidOrder,
} from '../types';
import { AppLanguage } from '../utils/i18n';

interface PaymentHistoryCardProps {
  payments: PaymentLedgerRecord[];
  orders: Order[];
  lang: AppLanguage;
  onViewReceipt: (order: Order) => void;
  onRequestRefund: (params: {
    order: Order;
    payment?: PaymentLedgerRecord;
    reason: string;
  }) => Promise<{ success: boolean; message: string }>;
  onCopySuccess?: (msg: string) => void;
}

interface UnifiedPaymentItem {
  key: string;
  paymentId: string;
  razorpayOrderId?: string;
  orderId?: number;
  order?: Order;
  payment?: PaymentLedgerRecord;
  amount: number;
  method: string;
  status: string;
  refundStatus: PaymentRefundStatus;
  refundReason?: string;
  refundRequestedAt?: string;
  failureReason?: string;
  timestamp: string;
  isPrepaid: boolean;
  canRequestRefund: boolean;
}

type FilterTab = 'all' | 'paid' | 'refunds' | 'failed';

export const PaymentHistoryCard: React.FC<PaymentHistoryCardProps> = ({
  payments,
  orders,
  lang,
  onViewReceipt,
  onRequestRefund,
  onCopySuccess,
}) => {
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [refundTargetKey, setRefundTargetKey] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showAll, setShowAll] = useState(false);

  const unifiedItems = useMemo<UnifiedPaymentItem[]>(() => {
    const orderById = new Map<number, Order>();
    const orderByDocId = new Map<string, Order>();
    const orderByPaymentId = new Map<string, Order>();

    orders.forEach((o) => {
      orderById.set(o.id, o);
      if (o.docId) orderByDocId.set(o.docId, o);
      const rzpPid = (o.razorpay_payment_id || o.razorpayPaymentId || '').trim();
      if (rzpPid) orderByPaymentId.set(rzpPid, o);
    });

    const seenOrderIds = new Set<number>();
    const seenPaymentIds = new Set<string>();
    const rows: UnifiedPaymentItem[] = [];

    const isRefundEligibleOrder = (ord?: Order, currentRefundStatus?: PaymentRefundStatus): boolean => {
      if (!ord) return false;
      if (!isOnlinePaidOrder(ord)) return false;
      if (ord.status === 'Refunded' || ord.paymentStatus === 'REFUNDED') return false;
      if (
        currentRefundStatus === 'requested' ||
        currentRefundStatus === 'processing' ||
        currentRefundStatus === 'refunded'
      ) {
        return false;
      }
      return (
        ord.status === 'Cancelled' ||
        ord.status === 'Return Requested' ||
        ord.status === 'Return Approved'
      );
    };

    const resolveRefundStatus = (
      payment?: PaymentLedgerRecord,
      ord?: Order
    ): PaymentRefundStatus => {
      if (ord?.status === 'Refunded' || ord?.paymentStatus === 'REFUNDED' || payment?.status === 'REFUNDED') {
        return 'refunded';
      }
      if (payment?.refundStatus && payment.refundStatus !== 'none') return payment.refundStatus;
      if (ord?.refundStatus && ord.refundStatus !== 'none') return ord.refundStatus;
      return 'none';
    };

    // 1. Add all Firestore payments/{paymentId} records first
    payments.forEach((p) => {
      const pid = (p.razorpay_payment_id || p.id || '').trim();
      const linkedOrder =
        (p.orderDocId ? orderByDocId.get(p.orderDocId) : undefined) ||
        (p.orderId !== undefined ? orderById.get(p.orderId) : undefined) ||
        (pid ? orderByPaymentId.get(pid) : undefined);

      if (pid) seenPaymentIds.add(pid);
      if (linkedOrder) seenOrderIds.add(linkedOrder.id);

      const refundStatus = resolveRefundStatus(p, linkedOrder);
      const isPrepaid =
        p.status === 'PAID' ||
        p.status === 'VERIFIED' ||
        p.status === 'REFUNDED' ||
        (linkedOrder ? isOnlinePaidOrder(linkedOrder) : false);

      rows.push({
        key: `pay_${p.id}`,
        paymentId: pid || p.id,
        razorpayOrderId: p.razorpay_order_id || linkedOrder?.razorpay_order_id || linkedOrder?.razorpayOrderId,
        orderId: p.orderId ?? linkedOrder?.id,
        order: linkedOrder,
        payment: p,
        amount: Number(p.amount ?? linkedOrder?.total_amount ?? 0),
        method: p.method || linkedOrder?.paymentMethod || 'Razorpay',
        status: p.status,
        refundStatus,
        refundReason: p.refundReason || linkedOrder?.refundReason,
        refundRequestedAt: p.refundRequestedAt || linkedOrder?.refundRequestedAt,
        failureReason: p.failureReason,
        timestamp: p.timestamp || linkedOrder?.created_at || new Date().toISOString(),
        isPrepaid,
        canRequestRefund: isRefundEligibleOrder(linkedOrder, refundStatus),
      });
    });

    // 2. Include orders not yet represented in payments/{paymentId} (legacy orders / COD)
    orders.forEach((ord) => {
      const pid = (ord.razorpay_payment_id || ord.razorpayPaymentId || '').trim();
      if (seenOrderIds.has(ord.id) || (pid && seenPaymentIds.has(pid))) return;

      const isPrepaid = isOnlinePaidOrder(ord);
      const refundStatus = resolveRefundStatus(undefined, ord);
      const status =
        ord.status === 'Refunded' || ord.paymentStatus === 'REFUNDED'
          ? 'REFUNDED'
          : isPrepaid
          ? 'PAID'
          : 'COD';

      rows.push({
        key: `ord_${ord.docId || ord.id}`,
        paymentId: pid || `COD-${ord.id}`,
        razorpayOrderId: ord.razorpay_order_id || ord.razorpayOrderId,
        orderId: ord.id,
        order: ord,
        amount: Number(ord.total_amount ?? ord.total ?? 0),
        method: ord.paymentMethod || (isPrepaid ? 'Razorpay Online' : 'Cash on Delivery'),
        status,
        refundStatus,
        refundReason: ord.refundReason,
        refundRequestedAt: ord.refundRequestedAt,
        timestamp: ord.created_at || ord.createdAt || new Date().toISOString(),
        isPrepaid,
        canRequestRefund: isRefundEligibleOrder(ord, refundStatus),
      });
    });

    return rows.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }, [payments, orders]);

  const filteredItems = useMemo(() => {
    if (activeTab === 'paid') {
      return unifiedItems.filter(
        (it) => it.status === 'PAID' || it.status === 'VERIFIED' || it.status === 'COD'
      );
    }
    if (activeTab === 'refunds') {
      return unifiedItems.filter(
        (it) => it.refundStatus !== 'none' || it.canRequestRefund || it.status === 'REFUNDED'
      );
    }
    if (activeTab === 'failed') {
      return unifiedItems.filter(
        (it) => it.status === 'FAILED' || it.status === 'CANCELLED'
      );
    }
    return unifiedItems;
  }, [unifiedItems, activeTab]);

  const visibleItems = showAll ? filteredItems : filteredItems.slice(0, 5);

  const summary = useMemo(() => {
    const totalPaid = unifiedItems
      .filter((it) => it.status === 'PAID' || it.status === 'VERIFIED')
      .reduce((acc, it) => acc + it.amount, 0);
    const activeRefunds = unifiedItems.filter(
      (it) => it.refundStatus === 'requested' || it.refundStatus === 'processing'
    ).length;
    const refundedCount = unifiedItems.filter((it) => it.refundStatus === 'refunded').length;
    return { totalPaid, activeRefunds, refundedCount };
  }, [unifiedItems]);

  const handleCopy = (val: string) => {
    if (!val) return;
    try {
      navigator.clipboard?.writeText(val);
      onCopySuccess?.(lang === 'hi' ? `कॉपी किया गया: ${val}` : `Copied: ${val}`);
    } catch {
      // Ignore clipboard failures in restricted WebViews
    }
  };

  const handleSubmitRefund = async (item: UnifiedPaymentItem) => {
    if (!item.order) return;
    const cleanReason = refundReason.trim() || `Refund requested for ${item.order.status} prepaid order #${item.order.id}`;
    setSubmittingRefund(true);
    setFeedback(null);
    const res = await onRequestRefund({
      order: item.order,
      payment: item.payment,
      reason: cleanReason,
    });
    setSubmittingRefund(false);
    if (res.success) {
      setRefundTargetKey(null);
      setRefundReason('');
      setFeedback({ type: 'success', text: res.message });
    } else {
      setFeedback({ type: 'error', text: res.message });
    }
  };

  const renderStatusBadge = (status: string) => {
    switch (status) {
      case 'PAID':
      case 'VERIFIED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-[#2E7D32] border border-emerald-200 text-[10px] font-extrabold uppercase tracking-wide">
            <i className="fa-solid fa-circle-check text-[9px]"></i>
            {status === 'VERIFIED' ? 'Paid · Verified' : 'Paid'}
          </span>
        );
      case 'COD':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-extrabold uppercase tracking-wide">
            <i className="fa-solid fa-money-bill-wave text-[9px]"></i>
            COD
          </span>
        );
      case 'REFUNDED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-[#2874F0] border border-blue-200 text-[10px] font-extrabold uppercase tracking-wide">
            <i className="fa-solid fa-rotate-left text-[9px]"></i>
            Refunded
          </span>
        );
      case 'CANCELLED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-extrabold uppercase tracking-wide">
            <i className="fa-solid fa-ban text-[9px]"></i>
            Cancelled
          </span>
        );
      case 'FAILED':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-extrabold uppercase tracking-wide">
            <i className="fa-solid fa-triangle-exclamation text-[9px]"></i>
            Failed
          </span>
        );
    }
  };

  const renderRefundBadge = (refundStatus: PaymentRefundStatus) => {
    if (refundStatus === 'none') return null;
    if (refundStatus === 'requested') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
          <i className="fa-solid fa-clock text-[9px]"></i>
          {lang === 'hi' ? 'रिफंड अनुरोधित' : 'Refund Requested'}
        </span>
      );
    }
    if (refundStatus === 'processing') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-[#2874F0] border border-blue-200 text-[10px] font-bold">
          <i className="fa-solid fa-spinner text-[9px]"></i>
          {lang === 'hi' ? 'रिफंड प्रोसेस में' : 'Refund Processing'}
        </span>
      );
    }
    if (refundStatus === 'refunded') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-[#2E7D32] border border-emerald-200 text-[10px] font-bold">
          <i className="fa-solid fa-check-double text-[9px]"></i>
          {lang === 'hi' ? 'रिफंड पूर्ण' : 'Refund Completed'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
        {lang === 'hi' ? 'रिफंड अस्वीकृत' : 'Refund Rejected'}
      </span>
    );
  };

  return (
    <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      {/* Header */}
      <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
            <i className="fa-solid fa-receipt text-[#2874F0]"></i>
            <span>
              {lang === 'hi' ? 'पेमेंट हिस्ट्री और रसीदें' : 'Payment History & Receipts'}
            </span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {lang === 'hi'
              ? 'आपके Razorpay ऑनलाइन लेनदेन, रसीदें और रिफंड स्टेटस'
              : 'Live Razorpay transactions, GST receipts, and prepaid refund tracking'}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-right">
            <p className="text-[10px] font-semibold text-slate-500 uppercase">
              {lang === 'hi' ? 'ऑनलाइन भुगतान' : 'Online Paid'}
            </p>
            <p className="font-mono font-extrabold text-slate-900 tabular-nums">
              {formatINR(summary.totalPaid)}
            </p>
          </div>
          {(summary.activeRefunds > 0 || summary.refundedCount > 0) && (
            <div className="px-2.5 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-right">
              <p className="text-[10px] font-semibold text-[#2874F0] uppercase">
                {lang === 'hi' ? 'रिफंड' : 'Refunds'}
              </p>
              <p className="font-mono font-extrabold text-[#2874F0] tabular-nums">
                {summary.activeRefunds > 0
                  ? `${summary.activeRefunds} Active`
                  : `${summary.refundedCount} Done`}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="px-4 sm:px-5 pt-3 pb-2 bg-slate-50/70 border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto">
        {(
          [
            { id: 'all', label: lang === 'hi' ? 'सभी' : 'All' },
            { id: 'paid', label: lang === 'hi' ? 'सफल' : 'Paid' },
            { id: 'refunds', label: lang === 'hi' ? 'रिफंड' : 'Refunds' },
            { id: 'failed', label: lang === 'hi' ? 'विफल / रद्द' : 'Failed / Cancelled' },
          ] as { id: FilterTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              setShowAll(false);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-[#2874F0] text-white shadow-xs'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`mx-4 sm:mx-5 mt-3 rounded-lg px-3.5 py-2.5 text-xs font-semibold flex items-start justify-between gap-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-[#2E7D32]'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <span className="flex items-center gap-2">
            <i
              className={`fa-solid ${
                feedback.type === 'success' ? 'fa-circle-check' : 'fa-circle-exclamation'
              }`}
            ></i>
            {feedback.text}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current opacity-70 hover:opacity-100"
            aria-label="Dismiss"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>
      )}

      {/* List */}
      <div className="divide-y divide-slate-100">
        {visibleItems.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 space-y-1.5">
            <i className="fa-solid fa-file-invoice-dollar text-2xl text-slate-300"></i>
            <p className="font-semibold text-slate-700">
              {lang === 'hi'
                ? 'इस श्रेणी में कोई पेमेंट रिकॉर्ड नहीं मिला।'
                : 'No payment transactions found in this category.'}
            </p>
            <p>
              {lang === 'hi'
                ? 'आपके UPI, कार्ड, नेटबैंकिंग और COD ऑर्डर यहाँ दिखाई देंगे।'
                : 'Completed UPI, Card, NetBanking, and COD receipts will appear here.'}
            </p>
          </div>
        ) : (
          visibleItems.map((item) => {
            const isExpandedRefund = refundTargetKey === item.key;
            const formattedDate = (() => {
              const d = new Date(item.timestamp);
              if (Number.isNaN(d.getTime())) return item.timestamp;
              return d.toLocaleString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              });
            })();

            return (
              <div key={item.key} className="p-4 sm:px-5 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {renderStatusBadge(item.status)}
                      {renderRefundBadge(item.refundStatus)}
                      {item.orderId !== undefined && (
                        <span className="text-xs font-extrabold text-slate-800">
                          Order #{item.orderId}
                        </span>
                      )}
                      {item.order?.status && (
                        <span className="text-[11px] font-semibold text-slate-500">
                          · {item.order.status}
                        </span>
                      )}
                    </div>

                    <p className="text-xs font-semibold text-slate-700 truncate">{item.method}</p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <span>ID: {item.paymentId}</span>
                        {item.paymentId && !item.paymentId.startsWith('COD-') && (
                          <button
                            type="button"
                            onClick={() => handleCopy(item.paymentId)}
                            className="text-[#2874F0] hover:underline ml-0.5"
                            title="Copy Payment ID"
                          >
                            <i className="fa-regular fa-copy text-[10px]"></i>
                          </button>
                        )}
                      </span>
                      {item.razorpayOrderId && (
                        <span className="font-mono text-[10px] text-slate-400">
                          RZP Order: {item.razorpayOrderId}
                        </span>
                      )}
                      <span>{formattedDate}</span>
                    </div>

                    {item.failureReason && (item.status === 'FAILED' || item.status === 'CANCELLED') && (
                      <p className="text-[11px] text-rose-600 font-medium">
                        {item.failureReason}
                      </p>
                    )}

                    {item.refundStatus !== 'none' && item.refundReason && (
                      <p className="text-[11px] text-slate-600">
                        <span className="font-semibold">
                          {lang === 'hi' ? 'रिफंड नोट:' : 'Refund Note:'}
                        </span>{' '}
                        {item.refundReason}
                      </p>
                    )}
                  </div>

                  <div className="text-right shrink-0 space-y-1.5">
                    <p className="font-mono text-sm sm:text-base font-extrabold text-slate-900 tabular-nums">
                      {formatINR(item.amount)}
                    </p>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {item.order && (
                        <button
                          type="button"
                          onClick={() => onViewReceipt(item.order!)}
                          className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 inline-flex items-center gap-1 transition"
                        >
                          <i className="fa-solid fa-file-invoice text-[10px] text-[#2874F0]"></i>
                          <span>{lang === 'hi' ? 'रसीद' : 'Receipt'}</span>
                        </button>
                      )}
                      {item.canRequestRefund && (
                        <button
                          type="button"
                          onClick={() => {
                            setRefundTargetKey(isExpandedRefund ? null : item.key);
                            setRefundReason('');
                            setFeedback(null);
                          }}
                          className="px-2.5 py-1 rounded-md bg-[#FB641B] hover:bg-[#e85a12] text-white text-[11px] font-bold inline-flex items-center gap-1 transition"
                        >
                          <i className="fa-solid fa-rotate-left text-[10px]"></i>
                          <span>{lang === 'hi' ? 'रिफंड मांगें' : 'Request Refund'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Inline Refund Request Form */}
                {isExpandedRefund && item.order && (
                  <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-extrabold text-slate-900">
                        {lang === 'hi'
                          ? `ऑर्डर #${item.order.id} के लिए प्रीपेड रिफंड अनुरोध (${formatINR(item.amount)})`
                          : `Request Prepaid Refund for Order #${item.order.id} (${formatINR(item.amount)})`}
                      </p>
                      <button
                        type="button"
                        onClick={() => setRefundTargetKey(null)}
                        className="text-xs text-slate-500 hover:text-slate-800"
                      >
                        <i className="fa-solid fa-xmark"></i>
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      {lang === 'hi'
                        ? 'रिफंड मूल Razorpay भुगतान माध्यम (UPI / कार्ड / बैंक) में 5–7 कार्य दिवसों में प्रोसेस किया जाएगा।'
                        : 'Refunds are processed back to your original Razorpay payment method (UPI / Card / Bank) within 5–7 business days.'}
                    </p>
                    <input
                      type="text"
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      placeholder={
                        lang === 'hi'
                          ? 'कारण लिखें (वैकल्पिक, जैसे ऑर्डर रद्द / रिटर्न स्वीकृत)'
                          : 'Reason (optional, e.g. Order cancelled / Return approved)'
                      }
                      maxLength={240}
                      className="w-full h-9 px-3 rounded-lg bg-white border border-amber-300 text-xs text-slate-900 focus:outline-none focus:border-[#2874F0]"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setRefundTargetKey(null)}
                        disabled={submittingRefund}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50"
                      >
                        {lang === 'hi' ? 'रद्द करें' : 'Cancel'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSubmitRefund(item)}
                        disabled={submittingRefund}
                        className="px-3.5 py-1.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        {submittingRefund && <i className="fa-solid fa-spinner fa-spin text-[10px]"></i>}
                        <span>
                          {lang === 'hi' ? 'रिफंड अनुरोध सबमिट करें' : 'Submit Refund Request'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Show More Footer */}
      {filteredItems.length > 5 && (
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 text-center">
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            className="text-xs font-bold text-[#2874F0] hover:underline"
          >
            {showAll
              ? lang === 'hi'
                ? 'कम दिखाएं'
                : 'Show fewer transactions'
              : lang === 'hi'
              ? `सभी ${filteredItems.length} लेनदेन देखें`
              : `View all ${filteredItems.length} transactions`}
          </button>
        </div>
      )}
    </section>
  );
};
