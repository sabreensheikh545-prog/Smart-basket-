import React, { useEffect, useMemo, useState } from 'react';
import {
  Category,
  Order,
  OrderSuborder,
  Product,
  ProductReview,
  ReturnRequest,
  User,
  buildWhatsAppOrderShareUrl,
  formatINR,
  getCourierTrackingUrl,
  getOrderDeliveryStage,
  getOrderStatusLabel,
  getOrderStepIndex,
  isOrderCancellable,
} from '../types';
import { subscribeOrderSubordersFirestore } from '../services/checkoutService';
import {
  evaluateOrderReturnEligibility,
  resolveProductReturnPolicy,
} from '../services/returnPolicyService';
import {
  OrderPaymentStatusCard,
  PaymentStatusBadge,
  getCanonicalPaymentStatus,
} from './PaymentStatusBadge';
import { ReturnStatusTracker } from './ReturnStatusTracker';

interface Props {
  order: Order;
  currentUser: User | null;
  products: Product[];
  categories?: Category[];
  returnRequests?: ReturnRequest[];
  allReviews: ProductReview[];
  onBack: () => void;
  onOpenProduct: (prod: Product) => void;
  onOpenInvoice: (ord: Order) => void;
  onOpenCancelModal: (ord: Order) => void;
  onOpenReturnModal: (ord: Order) => void;
  onBuyAgain: (ord: Order) => void;
  onOpenReview: (target: { product: Product; order: Order; existing?: ProductReview | null }) => void;
  onNeedHelp?: (ord: Order) => void;
  onRetryPayment?: (ord: Order) => void;
  isRetryingPayment?: boolean;
  onRaiseDispute?: (request: ReturnRequest, disputeReason: string) => Promise<void> | void;
}

function formatDateTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const OrderDetailsView: React.FC<Props> = ({
  order,
  currentUser,
  products,
  categories = [],
  returnRequests = [],
  allReviews,
  onBack,
  onOpenProduct,
  onOpenInvoice,
  onOpenCancelModal,
  onOpenReturnModal,
  onBuyAgain,
  onOpenReview,
  onNeedHelp,
  onRetryPayment,
  isRetryingPayment = false,
  onRaiseDispute,
}) => {
  const [copiedAwb, setCopiedAwb] = useState(false);
  const [copiedOtp, setCopiedOtp] = useState(false);
  const [suborders, setSuborders] = useState<OrderSuborder[]>([]);

  useEffect(() => {
    if (!order.docId) {
      setSuborders([]);
      return;
    }
    return subscribeOrderSubordersFirestore(order.docId, (list) => setSuborders(list));
  }, [order.docId]);

  const stepIdx = getOrderStepIndex(order.status);
  const isCancelled = order.status === 'Cancelled';
  const isReturnState =
    order.status === 'Return Requested' ||
    order.status === 'Return Approved' ||
    order.status === 'Refunded';
  const canCancel = isOrderCancellable(order);
  const orderReturnRequests = useMemo(
    () => returnRequests.filter((r) => r.orderId === order.id),
    [returnRequests, order.id]
  );
  const returnEligibility = useMemo(
    () => evaluateOrderReturnEligibility(order, products, categories, orderReturnRequests),
    [order, products, categories, orderReturnRequests]
  );
  const isDelivered = order.status === 'Delivered';
  const liveTrackUrl = getCourierTrackingUrl(order.courierName, order.trackingId, order.trackingUrl);
  const whatsappShareUrl = buildWhatsAppOrderShareUrl(order);
  const deliveryStage = getOrderDeliveryStage(order);

  const itemsSubtotal =
    typeof order.subtotal === 'number'
      ? order.subtotal
      : order.items.reduce((sum, it) => sum + Number(it.price) * Number(it.quantity), 0);
  const couponDiscount = Math.max(0, Number(order.couponDiscount || 0));
  const smartCoinsDiscount = Math.max(0, Number(order.smartCoinsDiscount || 0));
  const taxAmount = Math.max(0, Number(order.taxAmount || 0));
  const deliveryFee = Math.max(0, Number(order.deliveryFee || 0));
  const platformFee = Math.max(0, Number(order.platformFee || 0));
  const grandTotal = Number(order.total_amount ?? order.total ?? 0);

  const riderPhoneClean = (order.deliveryBoyPhone || '').replace(/[^\d+]/g, '');
  const isOutForDelivery = order.status === 'Out for Delivery';
  const hasFailedDeliveryEvent =
    order.deliveryAttemptState === 'failed' ||
    order.deliveryAttemptState === 'reattempt_scheduled' ||
    Boolean(order.deliveryFailureStatus) ||
    (Array.isArray(order.deliveryAttempts) && order.deliveryAttempts.length > 0);

  const handleCopy = async (text: string, type: 'awb' | 'otp') => {
    try {
      if (navigator.clipboard && text) {
        await navigator.clipboard.writeText(text);
      }
    } catch {
      // ignore clipboard errors
    }
    if (type === 'awb') {
      setCopiedAwb(true);
      window.setTimeout(() => setCopiedAwb(false), 2000);
    } else {
      setCopiedOtp(true);
      window.setTimeout(() => setCopiedOtp(false), 2000);
    }
  };

  // Determine real milestone completion from Firestore timestamps and order status
  const isConfirmedDone = !isCancelled && (stepIdx >= 2 || Boolean(order.confirmedAt));
  const isPreparingDone =
    !isCancelled &&
    (stepIdx >= 3 || Boolean(order.processingAt || order.sellerAcceptedAt || order.packedAt));
  const isPickedUpDone =
    !isCancelled &&
    (stepIdx >= 5 ||
      Boolean(order.pickupScannedAt || order.readyForPickupAt) ||
      (stepIdx >= 4 && Boolean(order.deliveryBooked || order.deliveryBoyId)));
  const isInTransitDone =
    !isCancelled && (stepIdx >= 5 || Boolean(order.shippedAt || order.deliveryOutForDeliveryAt));
  const isOutForDeliveryDone =
    !isCancelled && (stepIdx >= 6 || Boolean(order.deliveryOutForDeliveryAt));
  const isDeliveredDone = !isCancelled && stepIdx >= 7;

  const providerDisplayName =
    order.providerName ||
    order.courierName ||
    (order.deliveryBoyName ? 'In-House Delivery Partners' : 'Smart Basket Logistics');

  // Royal Blue visual tracking timeline using real Firestore timestamps only (zero simulated GPS)
  const timelineSteps: {
    key: string;
    title: string;
    subtitle: string;
    timestamp?: string;
    completed: boolean;
    current: boolean;
    tone: 'blue' | 'green' | 'red' | 'amber';
  }[] = [
    ...(isCancelled
      ? [
          {
            key: 'confirmed',
            title: 'Order Placed',
            subtitle: `Order #${order.id} received (${order.paymentMethod || 'Cash on Delivery'})`,
            timestamp: formatDateTime(order.created_at),
            completed: true,
            current: false,
            tone: 'blue' as const,
          },
          {
            key: 'cancelled',
            title: 'Order Cancelled',
            subtitle: order.cancelReason
              ? `Reason: ${order.cancelReason}`
              : 'Cancelled before delivery · Item stock restored',
            timestamp: formatDateTime(order.cancelledAt || order.created_at),
            completed: true,
            current: true,
            tone: 'red' as const,
          },
        ]
      : [
          {
            key: 'confirmed',
            title: 'Order Confirmed',
            subtitle: isConfirmedDone
              ? `Order #${order.id} confirmed (${order.paymentMethod || 'Cash on Delivery'})`
              : `Order #${order.id} received — awaiting confirmation`,
            timestamp: formatDateTime(order.confirmedAt || order.created_at),
            completed: true,
            current: !isPreparingDone,
            tone: 'blue' as const,
          },
          {
            key: 'seller_preparing',
            title: 'Seller Preparing',
            subtitle: isPreparingDone
              ? order.packedAt || order.readyForPickupAt
                ? 'Items verified, invoiced, and sealed with parcel QR label'
                : 'Seller is picking, quality-checking, and packing your items'
              : 'Queued for seller acceptance and quality check',
            timestamp: formatDateTime(
              order.packedAt || order.processingAt || order.sellerAcceptedAt
            ),
            completed: isPreparingDone,
            current: isPreparingDone && !isPickedUpDone,
            tone: 'blue' as const,
          },
          {
            key: 'picked_up',
            title: 'Picked Up',
            subtitle: order.pickupScannedAt
              ? `Parcel ${order.pickupScannedCode || `SB-ORDER-${order.id}`} scanned & picked up by ${
                  order.deliveryBoyName || providerDisplayName
                }`
              : isPickedUpDone
              ? `Handed over to ${order.deliveryBoyName || providerDisplayName}${
                  order.bookingId ? ` (Ref ${order.bookingId})` : ''
                }`
              : 'Awaiting hub pickup / partner handover',
            timestamp: formatDateTime(
              order.pickupScannedAt ||
                order.readyForPickupAt ||
                order.deliveryAssignedAt ||
                (order.dispatchMode === 'courier' ? order.shippedAt : undefined)
            ),
            completed: isPickedUpDone,
            current: isPickedUpDone && !isInTransitDone,
            tone: 'blue' as const,
          },
          {
            key: 'in_transit',
            title: 'In Transit',
            subtitle: isInTransitDone
              ? `${providerDisplayName}${
                  order.trackingId ? ` · Tracking ${order.trackingId}` : ''
                }${order.deliveryBookingMode === 'manual_external' ? ' (Manual Dispatch)' : ''}`
              : 'Parcel will move into transit after pickup scan',
            timestamp: formatDateTime(
              order.shippedAt || order.deliveryBookedAt || order.deliveryOutForDeliveryAt
            ),
            completed: isInTransitDone,
            current: isInTransitDone && !isOutForDeliveryDone,
            tone: 'blue' as const,
          },
          {
            key: 'out_for_delivery',
            title: 'Out for Delivery',
            subtitle: isOutForDeliveryDone
              ? order.deliveryBoyName
                ? `${order.deliveryBoyName}${
                    order.deliveryBoyVehicle ? ` · ${order.deliveryBoyVehicle}` : ''
                  } is on final doorstep delivery (4-digit OTP required)`
                : `Final-mile delivery in progress via ${providerDisplayName}`
              : 'Delivery partner will notify you with your 4-digit OTP before arrival',
            timestamp: formatDateTime(order.deliveryOutForDeliveryAt),
            completed: isOutForDeliveryDone,
            current: isOutForDeliveryDone && !isDeliveredDone && order.deliveryAttemptState !== 'failed',
            tone: 'blue' as const,
          },
          ...(hasFailedDeliveryEvent
            ? [
                {
                  key: 'delivery_failed_reattempt',
                  title:
                    order.deliveryAttemptState === 'reattempt_scheduled'
                      ? 'Delivery Failed / Re-attempt Scheduled'
                      : `Delivery Failed (${
                          order.deliveryFailureStatus ||
                          order.lastFailedAttemptReason ||
                          'Attempt Unsuccessful'
                        })`,
                  subtitle:
                    order.deliveryAttemptState === 'reattempt_scheduled'
                      ? order.reattemptNote
                        ? `Re-attempt arranged: ${order.reattemptNote}`
                        : 'Master Admin has scheduled a fresh delivery re-attempt.'
                      : order.deliveryFailureNote
                      ? `Reason: ${order.deliveryFailureNote}`
                      : 'Delivery attempt unsuccessful — Dispatch Hub will coordinate a re-attempt.',
                  timestamp: formatDateTime(
                    order.deliveryAttemptState === 'reattempt_scheduled'
                      ? order.reattemptScheduledAt || order.lastFailedAttemptAt
                      : order.lastFailedAttemptAt
                  ),
                  completed: true,
                  current:
                    !isDeliveredDone &&
                    (order.deliveryAttemptState === 'failed' ||
                      order.deliveryAttemptState === 'reattempt_scheduled'),
                  tone:
                    order.deliveryAttemptState === 'reattempt_scheduled'
                      ? ('amber' as const)
                      : ('red' as const),
                },
              ]
            : []),
          {
            key: 'delivered',
            title: 'Delivered',
            subtitle: isDeliveredDone
              ? order.deliveryOtpVerified
                ? 'Delivered securely with parcel scan & 4-digit OTP verification'
                : 'Order delivered to your address'
              : 'Pending doorstep handover',
            timestamp: formatDateTime(order.deliveredAt),
            completed: isDeliveredDone,
            current: isDeliveredDone && !isReturnState,
            tone: 'green' as const,
          },
        ]),
    ...(isReturnState
      ? [
          {
            key: 'return_requested',
            title: `${order.returnResolution || 'Return'} Requested`,
            subtitle: order.returnReason || 'Under Smart Basket Admin/Seller review',
            timestamp: formatDateTime(order.returnRequestedAt),
            completed: true,
            current: order.status === 'Return Requested',
            tone: 'amber' as const,
          },
          ...(order.status === 'Return Approved' || order.status === 'Refunded'
            ? [
                {
                  key: 'return_approved',
                  title: `${order.returnResolution || 'Return'} Approved`,
                  subtitle: 'Reverse pickup / replacement scheduled by Admin/Seller',
                  timestamp: formatDateTime(order.returnApprovedAt),
                  completed: true,
                  current: order.status === 'Return Approved',
                  tone: 'blue' as const,
                },
              ]
            : []),
          ...(order.status === 'Refunded'
            ? [
                {
                  key: 'refunded',
                  title: 'Refund Completed',
                  subtitle: 'Amount credited to original payment source (5–7 business days)',
                  timestamp: formatDateTime(order.refundedAt),
                  completed: true,
                  current: true,
                  tone: 'green' as const,
                },
              ]
            : []),
        ]
      : []),
  ];

  // Build real chronological Delivery Audit History (from deliveryActivityHistory or actual recorded timestamps)
  const auditEvents = (() => {
    if (Array.isArray(order.deliveryActivityHistory) && order.deliveryActivityHistory.length > 0) {
      return [...order.deliveryActivityHistory].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
    }
    const fallback: {
      label: string;
      timestamp: string;
      providerName?: string;
      note?: string;
      event: string;
    }[] = [];
    if (order.deliveredAt) {
      fallback.push({
        event: 'delivered',
        label: order.deliveryOtpVerified ? 'Delivered (4-Digit OTP Verified)' : 'Delivered',
        timestamp: order.deliveredAt,
        providerName: providerDisplayName,
      });
    }
    if (order.reattemptScheduledAt) {
      fallback.push({
        event: 'reattempt_scheduled',
        label: 'Delivery Re-Attempt Scheduled',
        timestamp: order.reattemptScheduledAt,
        providerName: providerDisplayName,
        note: order.reattemptNote,
      });
    }
    if (order.lastFailedAttemptAt) {
      fallback.push({
        event: 'failed',
        label: `Delivery Failed (${order.deliveryFailureStatus || order.lastFailedAttemptReason || 'Attempt'})`,
        timestamp: order.lastFailedAttemptAt,
        providerName: providerDisplayName,
        note: order.deliveryFailureNote,
      });
    }
    if (order.deliveryOutForDeliveryAt) {
      fallback.push({
        event: 'out_for_delivery',
        label: `Out for Delivery${order.deliveryBoyName ? ` (${order.deliveryBoyName})` : ''}`,
        timestamp: order.deliveryOutForDeliveryAt,
        providerName: providerDisplayName,
      });
    }
    if (order.pickupScannedAt) {
      fallback.push({
        event: 'picked_up',
        label: `Parcel Picked Up (${order.pickupScannedCode || `SB-ORDER-${order.id}`})`,
        timestamp: order.pickupScannedAt,
        providerName: providerDisplayName,
      });
    }
    if (order.shippedAt) {
      fallback.push({
        event: 'in_transit',
        label: `In Transit via ${providerDisplayName}`,
        timestamp: order.shippedAt,
        providerName: providerDisplayName,
        note: order.trackingId ? `Tracking/AWB: ${order.trackingId}` : undefined,
      });
    }
    if (order.deliveryAssignedAt || order.deliveryBookedAt) {
      fallback.push({
        event: 'assigned',
        label: order.deliveryBoyName
          ? `Assigned to ${order.deliveryBoyName}`
          : `Delivery Booked (${providerDisplayName})`,
        timestamp: (order.deliveryAssignedAt || order.deliveryBookedAt) as string,
        providerName: providerDisplayName,
        note: order.bookingId ? `Booking Ref: ${order.bookingId}` : undefined,
      });
    }
    return fallback;
  })();

  return (
    <main className="max-w-3xl mx-auto px-3 sm:px-4 py-5 space-y-4">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to My Orders"
            className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 shrink-0"
          >
            <i className="fa-solid fa-arrow-left text-xs"></i>
          </button>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 font-mono truncate">
              {order.orderNumber ? `Order ${order.orderNumber}` : `Order #${order.id}`}
            </h1>
            <p className="text-[11px] sm:text-xs text-slate-500">
              Placed on {formatDateTime(order.created_at)}
              {order.deliveryMethodLabel ? ` · ${order.deliveryMethodLabel}` : ''}
              {order.estimatedDeliveryWindow ? ` (${order.estimatedDeliveryWindow})` : ''}
            </p>
          </div>
        </div>

        <span
          className={`px-2.5 py-1 rounded-md text-xs font-extrabold border ${
            isCancelled
              ? 'bg-rose-50 text-rose-700 border-rose-200'
              : order.status === 'Return Requested'
              ? 'bg-amber-50 text-amber-800 border-amber-200'
              : order.status === 'Return Approved'
              ? 'bg-blue-50 text-[#2874F0] border-blue-200'
              : 'bg-emerald-50 text-[#2E7D32] border-emerald-200'
          }`}
        >
          {getOrderStatusLabel(order.status)}
        </span>
      </div>

      {/* Real-Time Payment Status Card (PENDING / VERIFIED & PAID / FAILED / COD + Safe Retry) */}
      <OrderPaymentStatusCard
        order={order}
        onRetryPayment={onRetryPayment}
        isRetryingPayment={isRetryingPayment}
      />

      {/* Primary Action Strip: WhatsApp Share, Tax Invoice, Buy Again, Cancel / Return */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 flex flex-wrap items-center gap-2">
        <a
          href={whatsappShareUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="px-3.5 py-2 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
        >
          <i className="fa-brands fa-whatsapp text-sm"></i>
          <span>Share Order on WhatsApp</span>
        </a>

        <button
          type="button"
          onClick={() => onOpenInvoice(order)}
          className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-extrabold inline-flex items-center gap-1.5 transition"
        >
          <i className="fa-solid fa-print text-[#2874F0]"></i>
          <span>Print Invoice</span>
        </button>

        {onNeedHelp && (
          <button
            type="button"
            onClick={() => onNeedHelp(order)}
            className="px-3.5 py-2 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2874F0] text-xs font-extrabold inline-flex items-center gap-1.5 transition"
          >
            <i className="fa-solid fa-headset"></i>
            <span>Need Help?</span>
          </button>
        )}

        {isDelivered && (
          <button
            type="button"
            onClick={() => onBuyAgain(order)}
            className="px-3.5 py-2 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
          >
            <i className="fa-solid fa-cart-plus"></i>
            <span>Buy Again</span>
          </button>
        )}

        {canCancel && (
          <button
            type="button"
            onClick={() => onOpenCancelModal(order)}
            className="px-3.5 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold inline-flex items-center gap-1.5 transition sm:ml-auto"
          >
            <i className="fa-solid fa-xmark"></i>
            <span>Cancel Order</span>
          </button>
        )}

        {returnEligibility.hasAnyEligibleItem && (
          <button
            type="button"
            onClick={() => onOpenReturnModal(order)}
            className="px-3.5 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-extrabold inline-flex items-center gap-1.5 transition sm:ml-auto"
          >
            <i className="fa-solid fa-rotate-left"></i>
            <span>Return / Replace ({returnEligibility.countdownLabel})</span>
          </button>
        )}

        {isDelivered && !returnEligibility.hasAnyEligibleItem && (
          <span className="text-[11px] font-semibold text-slate-500 sm:ml-auto">
            {returnEligibility.summaryMessage}
          </span>
        )}
      </div>

      {/* Real-Time Return & Replacement Status Trackers */}
      {orderReturnRequests.length > 0 && (
        <section className="space-y-3">
          {orderReturnRequests.map((req) => (
            <ReturnStatusTracker
              key={req.id}
              request={req}
              onRaiseDispute={onRaiseDispute}
            />
          ))}
        </section>
      )}

      {/* Prominent 4-Digit Delivery OTP Card when Out for Delivery */}
      {!isCancelled &&
        !isDelivered &&
        !isReturnState &&
        isOutForDelivery &&
        order.deliveryOtp &&
        order.dispatchMode !== 'courier' && (
          <section className="rounded-xl bg-[#2874F0] text-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-blue-100">
                Out for Delivery · 4-Digit Verification OTP
              </p>
              <p className="text-xs text-white/90">
                Share this code with {order.deliveryBoyName || 'your delivery partner'} only at doorstep handover.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-4 py-1.5 rounded-lg bg-white text-[#2874F0] font-mono text-xl font-extrabold tracking-[0.28em] tabular-nums select-text">
                {order.deliveryOtp}
              </span>
              <button
                type="button"
                onClick={() => handleCopy(order.deliveryOtp || '', 'otp')}
                className="px-3 py-2 rounded-lg bg-[#FFE500] hover:bg-amber-300 text-slate-950 text-xs font-extrabold whitespace-nowrap transition"
              >
                {copiedOtp ? 'Copied' : 'Copy OTP'}
              </button>
            </div>
          </section>
        )}

      {/* Royal Blue Vertical Step-by-Step Tracking Timeline */}
      <section className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <i className="fa-solid fa-route text-[#2874F0]"></i>
            <span>Order Tracking Timeline</span>
          </h2>
          {order.trackingNote && !isCancelled && (
            <span className="text-[11px] font-bold text-[#2874F0] truncate max-w-[260px]">
              {order.trackingNote}
            </span>
          )}
        </div>

        <ol className="relative pl-1 space-y-0">
          {timelineSteps.map((step, idx) => {
            const isLast = idx === timelineSteps.length - 1;
            const nextCompleted = !isLast && timelineSteps[idx + 1]?.completed;
            const dotClasses = !step.completed
              ? 'bg-white border-2 border-slate-300 text-slate-400'
              : step.tone === 'red'
              ? 'bg-rose-600 text-white border-2 border-rose-600'
              : step.tone === 'amber'
              ? 'bg-amber-500 text-white border-2 border-amber-500'
              : step.tone === 'green'
              ? 'bg-[#2E7D32] text-white border-2 border-[#2E7D32]'
              : 'bg-[#2874F0] text-white border-2 border-[#2874F0]';

            return (
              <li key={step.key} className="relative flex items-start gap-3.5 pb-5 last:pb-0">
                {/* Vertical connector line */}
                {!isLast && (
                  <span
                    aria-hidden="true"
                    className={`absolute left-[11px] top-6 bottom-0 w-0.5 ${
                      nextCompleted
                        ? timelineSteps[idx + 1]?.tone === 'red'
                          ? 'bg-rose-400'
                          : timelineSteps[idx + 1]?.tone === 'green'
                          ? 'bg-[#2E7D32]'
                          : 'bg-[#2874F0]'
                        : 'bg-slate-200'
                    }`}
                  />
                )}

                {/* Status Node */}
                <span
                  className={`relative z-10 w-6 h-6 rounded-full flex items-center justify-center text-[10px] shrink-0 mt-0.5 ${dotClasses} ${
                    step.current
                      ? step.tone === 'red'
                        ? 'ring-4 ring-rose-100'
                        : step.tone === 'amber'
                        ? 'ring-4 ring-amber-100'
                        : step.tone === 'green'
                        ? 'ring-4 ring-emerald-100'
                        : 'ring-4 ring-blue-100'
                      : ''
                  }`}
                >
                  {step.completed ? (
                    <i
                      className={`fa-solid ${
                        step.tone === 'red'
                          ? 'fa-triangle-exclamation'
                          : step.tone === 'amber'
                          ? 'fa-rotate-right'
                          : 'fa-check'
                      }`}
                    ></i>
                  ) : (
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                  )}
                </span>

                {/* Step Details */}
                <div className="flex-1 min-w-0 pt-0.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                    <p
                      className={`text-sm font-extrabold ${
                        step.completed
                          ? step.tone === 'red'
                            ? 'text-rose-700'
                            : 'text-slate-900'
                          : 'text-slate-400'
                      }`}
                    >
                      {step.title}
                    </p>
                    {step.timestamp && step.completed && (
                      <span className="text-[11px] font-mono font-medium text-slate-500 tabular-nums">
                        {step.timestamp}
                      </span>
                    )}
                  </div>
                  <p
                    className={`text-xs mt-0.5 leading-relaxed ${
                      step.completed ? 'text-slate-600' : 'text-slate-400'
                    }`}
                  >
                    {step.subtitle}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>

        {/* Real Delivery Audit History Log (deliveryActivityHistory) */}
        {auditEvents.length > 0 && (
          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <i className="fa-solid fa-clock-rotate-left text-[#2874F0]"></i>
              <span>Delivery Audit History ({auditEvents.length})</span>
            </h3>
            <div className="space-y-1.5">
              {auditEvents.map((ev, idx) => (
                <div
                  key={`${ev.event}_${ev.timestamp}_${idx}`}
                  className="rounded-lg bg-slate-50 border border-slate-200/70 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">{ev.label}</p>
                    {(ev.note || ev.providerName) && (
                      <p className="text-[11px] text-slate-600">
                        {ev.providerName ? `${ev.providerName}` : ''}
                        {ev.providerName && ev.note ? ' · ' : ''}
                        {ev.note || ''}
                      </p>
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                    {formatDateTime(ev.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Attached Return Photo Proof Preview (if submitted) */}
        {order.returnProofPhoto && (
          <div className="pt-3 border-t border-slate-100 flex items-center gap-3">
            <img
              src={order.returnProofPhoto}
              alt="Submitted return proof"
              className="w-16 h-16 rounded-lg object-cover border border-slate-200 shrink-0"
            />
            <div className="text-xs">
              <p className="font-extrabold text-slate-900">Return Photo Proof Attached</p>
              {order.returnRequestId && (
                <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                  Request ID: {order.returnRequestId}
                </p>
              )}
              <p className="text-[11px] text-slate-600 mt-0.5">
                Shared with Admin &amp; Seller for verification.
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Assigned Delivery Partner / Courier Details */}
      {!isCancelled &&
        (order.deliveryBoyName ||
          order.deliveryOtp ||
          order.courierName ||
          order.providerName ||
          order.bookingId ||
          order.trackingId ||
          order.deliveryFailureStatus ||
          order.deliveryAttemptState === 'reattempt_scheduled') && (
        <section className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-3">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Delivery Partner &amp; Shipment Details
          </h2>

          {order.deliveryBoyName && order.dispatchMode !== 'courier' && (
            <div className="rounded-xl bg-blue-50/70 border border-blue-200/80 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[#2874F0] text-white flex items-center justify-center shrink-0">
                    <i className="fa-solid fa-motorcycle text-sm"></i>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-extrabold text-slate-900 truncate">
                        {order.deliveryBoyName}
                      </p>
                      {deliveryStage && (
                        <span className="px-2 py-0.5 rounded bg-white border border-blue-200 text-[10px] font-extrabold text-[#2874F0] uppercase">
                          {deliveryStage}
                        </span>
                      )}
                    </div>
                    {order.deliveryBoyPhone && (
                      <p className="text-xs font-mono text-slate-600">{order.deliveryBoyPhone}</p>
                    )}
                    {order.deliveryBoyVehicle && (
                      <p className="text-[11px] text-slate-500">{order.deliveryBoyVehicle}</p>
                    )}
                  </div>
                </div>

                {riderPhoneClean && (
                  <a
                    href={`tel:${riderPhoneClean}`}
                    className="px-3.5 py-2 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition shrink-0"
                  >
                    <i className="fa-solid fa-phone text-[11px]"></i>
                    <span>Call Rider</span>
                  </a>
                )}
              </div>
            </div>
          )}

          {order.deliveryOtp && !isDelivered && !isReturnState && !isOutForDelivery && order.dispatchMode !== 'courier' && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800">
                  4-Digit Delivery Verification OTP
                </p>
                <p className="text-[11px] text-amber-900">
                  Share this code with your delivery partner at doorstep handover.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-3 py-1 rounded-lg bg-white border border-amber-300 font-mono text-base font-extrabold tracking-[0.25em] text-amber-950 select-text">
                  {order.deliveryOtp}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(order.deliveryOtp || '', 'otp')}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold"
                >
                  {copiedOtp ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}

          {(order.courierName || order.providerName || order.trackingId || order.bookingId || liveTrackUrl) && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="space-y-1 text-xs">
                <p className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <i className="fa-solid fa-truck-fast text-[#2874F0]"></i>
                  <span>{order.providerName || order.courierName || 'Courier Partner'}</span>
                  {order.deliveryBookingMode === 'manual_external' && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold">
                      Manual Dispatch
                    </span>
                  )}
                </p>
                {order.bookingId && (
                  <p className="text-[11px] text-slate-600">
                    Booking Ref:{' '}
                    <span className="font-mono font-bold text-slate-900 select-text">
                      {order.bookingId}
                    </span>
                  </p>
                )}
                {order.trackingId && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-500">Tracking / AWB:</span>
                    <span className="font-mono font-bold text-slate-900 select-text">
                      {order.trackingId}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(order.trackingId || '', 'awb')}
                      className="px-1.5 py-0.5 rounded bg-blue-50 text-[#2874F0] text-[10px] font-bold hover:bg-blue-100"
                    >
                      {copiedAwb ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                )}
                {typeof order.deliveryCharge === 'number' && order.deliveryCharge > 0 && (
                  <p className="text-[11px] text-slate-500">
                    Logistics Charge: <span className="font-mono font-semibold text-slate-800">{formatINR(order.deliveryCharge)}</span>
                  </p>
                )}
              </div>
              {liveTrackUrl && (
                <a
                  href={liveTrackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <span>Track Shipment</span>
                  <i className="fa-solid fa-arrow-up-right-from-square text-[10px]"></i>
                </a>
              )}
            </div>
          )}

          {order.deliveryAttemptState === 'failed' && order.deliveryFailureStatus && !isDelivered && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-900 space-y-1">
              <p className="font-extrabold flex items-center gap-1.5">
                <i className="fa-solid fa-triangle-exclamation text-rose-600"></i>
                <span>Delivery Attempt Unsuccessful: {order.deliveryFailureStatus}</span>
              </p>
              {order.deliveryFailureNote && (
                <p className="text-[11px] text-rose-800">{order.deliveryFailureNote}</p>
              )}
              <p className="text-[11px] text-rose-700">
                Smart Basket Dispatch Hub has been alerted to schedule a re-attempt or partner reassignment.
              </p>
            </div>
          )}

          {order.deliveryAttemptState === 'reattempt_scheduled' && !isDelivered && (
            <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 text-xs text-slate-900 space-y-1">
              <p className="font-extrabold text-[#2874F0] flex items-center gap-1.5">
                <i className="fa-solid fa-rotate-right"></i>
                <span>Delivery Re-Attempt Scheduled</span>
              </p>
              {order.reattemptNote && (
                <p className="text-[11px] text-slate-700">{order.reattemptNote}</p>
              )}
            </div>
          )}
        </section>
      )}

      {/* Ordered Items */}
      <section className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-slate-900">
            Items in This Order ({order.items.length})
          </h2>
          {isDelivered && (
            <span className="text-[11px] font-bold text-[#2E7D32]">Verified Purchase</span>
          )}
        </div>
        <div className="divide-y divide-slate-100">
          {order.items.map((it) => {
            const matchedProduct =
              products.find((p) => p.id === it.product_id) || {
                id: it.product_id,
                docId: it.product_doc_id,
                cat_id: 1,
                name: it.product_name,
                description: '',
                price: it.price,
                stock: 0,
                image: it.product_image,
                created_at: order.created_at,
              };
            const uid = currentUser ? currentUser.uid || String(currentUser.id) : '';
            const myExisting = uid
              ? allReviews.find((r) => r.productId === it.product_id && r.userId === uid)
              : undefined;

            return (
              <div key={it.id} className="p-4 flex items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => onOpenProduct(matchedProduct)}
                  className="w-16 h-16 rounded-lg bg-slate-100 overflow-hidden shrink-0 border border-slate-200/70"
                >
                  <img
                    src={it.product_image}
                    alt={it.product_name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </button>
                <div className="flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpenProduct(matchedProduct)}
                    className="text-left text-sm font-bold text-slate-900 hover:text-[#2874F0] line-clamp-2"
                  >
                    {it.product_name}
                  </button>
                  {it.selectedVariant && (
                    <p className="text-[11px] font-semibold text-[#2874F0] mt-0.5">
                      {it.selectedVariant}
                    </p>
                  )}
                  <p className="text-xs text-slate-500 mt-0.5">
                    Qty: {it.quantity} × {formatINR(it.price)}
                    {it.sellerName ? ` · Seller: ${it.sellerName}` : ''}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Policy:{' '}
                    <span className="font-semibold text-slate-700">
                      {resolveProductReturnPolicy(matchedProduct, categories).badgeLabel}
                    </span>
                  </p>
                  {isDelivered && currentUser && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenReview({
                          product: matchedProduct,
                          order,
                          existing: myExisting || null,
                        })
                      }
                      className="mt-2 px-2.5 py-1 rounded-md bg-blue-50 hover:bg-blue-100 text-[#2874F0] text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <i className="fa-solid fa-star text-[9px] text-amber-500"></i>
                      <span>{myExisting ? `Rated ${myExisting.rating}★ (Edit)` : 'Write Verified Review'}</span>
                    </button>
                  )}
                </div>
                <span className="text-sm font-extrabold font-mono text-slate-900 tabular-nums shrink-0">
                  {formatINR(it.price * it.quantity)}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Multi-Seller Suborder Fulfillment Breakdown */}
      {(suborders.length > 1 || (order.sellerDeliveryBreakdown && order.sellerDeliveryBreakdown.length > 1)) && (
        <section className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <i className="fa-solid fa-boxes-packing text-[#2874F0]"></i>
              <span>Multi-Seller Shipments ({suborders.length || order.sellerDeliveryBreakdown?.length || 0})</span>
            </h2>
          </div>
          <div className="grid sm:grid-cols-2 gap-2.5">
            {suborders.length > 0
              ? suborders.map((sub) => (
                  <div
                    key={sub.id}
                    className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-slate-900 truncate">{sub.sellerName}</span>
                      <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[#2874F0] text-[10px] font-extrabold">
                        {sub.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      {sub.items.reduce((s, it) => s + Number(it.quantity || 1), 0)} items · Subtotal{' '}
                      <span className="font-mono font-bold text-slate-900">{formatINR(sub.subtotal)}</span>
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>
                        Delivery:{' '}
                        <strong className={sub.deliveryCharge === 0 ? 'text-[#2E7D32]' : 'text-slate-800'}>
                          {sub.deliveryCharge === 0 ? 'FREE' : formatINR(sub.deliveryCharge)}
                        </strong>
                      </span>
                      {sub.trackingId && <span className="font-mono">AWB: {sub.trackingId}</span>}
                    </div>
                  </div>
                ))
              : (order.sellerDeliveryBreakdown || []).map((sb) => (
                  <div
                    key={sb.sellerId}
                    className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-extrabold text-slate-900 truncate">{sb.sellerName}</p>
                      <p className="text-[11px] text-slate-600">
                        {sb.itemCount} {sb.itemCount === 1 ? 'item' : 'items'} · {formatINR(sb.subtotal)}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-extrabold font-mono ${
                        sb.deliveryCharge === 0 ? 'text-[#2E7D32]' : 'text-slate-800'
                      }`}
                    >
                      {sb.deliveryCharge === 0 ? 'FREE' : formatINR(sb.deliveryCharge)}
                    </span>
                  </div>
                ))}
          </div>
        </section>
      )}

      {/* Shipping Address & Price Breakdown */}
      <div className="grid sm:grid-cols-2 gap-4">
        <section className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-1.5 text-xs">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">
            Shipping Details
          </h2>
          <p className="text-sm font-extrabold text-slate-900">
            {order.name}
            {order.addressSnapshot?.label && (
              <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700 uppercase">
                {order.addressSnapshot.label}
              </span>
            )}
          </p>
          <p className="text-slate-600 leading-relaxed">{order.address}</p>
          <p className="text-slate-700 font-semibold pt-1">
            <i className="fa-solid fa-phone text-[#2874F0] mr-1.5"></i>
            +91 {order.phone}
          </p>
          {order.deliveryMethodLabel && (
            <p className="text-slate-600 flex items-center gap-1.5">
              <i className="fa-solid fa-truck-fast text-[#2874F0]"></i>
              <span>
                {order.deliveryMethodLabel}
                {order.estimatedDeliveryWindow ? ` · ${order.estimatedDeliveryWindow}` : ''}
              </span>
            </p>
          )}
          <p className="text-slate-600 flex items-center gap-1.5 flex-wrap">
            <i className="fa-solid fa-wallet text-[#2E7D32]"></i>
            <span>{order.paymentMethod || 'Cash on Delivery'}</span>
            <PaymentStatusBadge order={order} compact />
          </p>
          {(order.razorpay_order_id || order.razorpayOrderId) && (
            <p className="text-[11px] font-mono text-slate-500">
              Razorpay Order ID: {order.razorpay_order_id || order.razorpayOrderId}
            </p>
          )}
          {(order.razorpay_payment_id || order.razorpayPaymentId) && (
            <p className="text-[11px] font-mono text-slate-500">
              Razorpay Payment ID: {order.razorpay_payment_id || order.razorpayPaymentId}
            </p>
          )}
          {order.paymentVerifiedAt && (
            <p className="text-[11px] text-emerald-700 font-semibold">
              Verified on {formatDateTime(order.paymentVerifiedAt)}
            </p>
          )}
        </section>

        <section className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-2 text-xs">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">
            Price Details
          </h2>
          <div className="flex justify-between text-slate-600">
            <span>Items Subtotal</span>
            <span className="font-mono font-semibold text-slate-900">{formatINR(itemsSubtotal)}</span>
          </div>
          {couponDiscount > 0 && (
            <div className="flex justify-between text-emerald-700 font-semibold">
              <span>Promo ({order.couponCode || 'DISCOUNT'})</span>
              <span className="font-mono">-{formatINR(couponDiscount)}</span>
            </div>
          )}
          {smartCoinsDiscount > 0 && (
            <div className="flex justify-between text-emerald-700 font-semibold">
              <span>Smart Coins Redeemed</span>
              <span className="font-mono">-{formatINR(smartCoinsDiscount)}</span>
            </div>
          )}
          {taxAmount > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>
                Applicable GST ({order.taxRatePercent || 0}%{order.taxInclusive ? ' · Incl.' : ''})
              </span>
              <span className="font-mono font-semibold text-slate-900">{formatINR(taxAmount)}</span>
            </div>
          )}
          <div className="flex justify-between text-slate-600">
            <span>Delivery Charge</span>
            <span className={`font-mono font-semibold ${deliveryFee === 0 ? 'text-[#2E7D32]' : 'text-slate-900'}`}>
              {deliveryFee > 0 ? formatINR(deliveryFee) : 'FREE'}
            </span>
          </div>
          {platformFee > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Platform Fee</span>
              <span className="font-mono font-semibold text-slate-900">{formatINR(platformFee)}</span>
            </div>
          )}
          <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-extrabold text-slate-900">
            <span>
              {getCanonicalPaymentStatus(order) === 'VERIFIED_PAID' ? 'Total Paid' : 'Total Payable'}
            </span>
            <span className="font-mono tabular-nums">{formatINR(grandTotal)}</span>
          </div>
        </section>
      </div>
    </main>
  );
};
