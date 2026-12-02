import React from 'react';
import { Order, formatINR } from '../types';

export type CanonicalPaymentState = 'VERIFIED_PAID' | 'PENDING' | 'FAILED' | 'COD';

export function isCodOrderPayment(order: Pick<Order, 'paymentStatus' | 'paymentMethod'>): boolean {
  if (order.paymentStatus === 'COD') return true;
  const method = String(order.paymentMethod || '').toLowerCase();
  if (
    !order.paymentStatus &&
    (method.includes('cash on delivery') || method === 'cod' || method === '')
  ) {
    return true;
  }
  return false;
}

export function getCanonicalPaymentStatus(order: Order): CanonicalPaymentState {
  if (isCodOrderPayment(order)) return 'COD';
  if (order.paymentStatus === 'FAILED') return 'FAILED';
  if (order.paymentStatus === 'PAID' && order.paymentVerified === true) {
    return 'VERIFIED_PAID';
  }
  return 'PENDING';
}

export function canRetryOrderPayment(order: Order): boolean {
  if (order.status === 'Cancelled' || order.status === 'Refunded' || order.status === 'Delivered') {
    return false;
  }
  const state = getCanonicalPaymentStatus(order);
  return (state === 'PENDING' || state === 'FAILED') && Boolean(order.docId);
}

function formatVerifiedDate(iso?: string): string {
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

interface BadgeProps {
  order: Order;
  compact?: boolean;
}

export const PaymentStatusBadge: React.FC<BadgeProps> = ({ order, compact = false }) => {
  const state = getCanonicalPaymentStatus(order);
  const sizeCls = compact
    ? 'px-2 py-0.5 text-[10px] gap-1'
    : 'px-2.5 py-1 text-[11px] gap-1.5';

  if (state === 'VERIFIED_PAID') {
    return (
      <span
        className={`inline-flex items-center rounded-md bg-emerald-50 border border-emerald-200 text-[#2E7D32] font-extrabold uppercase tracking-wide ${sizeCls}`}
      >
        <i className="fa-solid fa-shield-check text-[10px]"></i>
        <span>VERIFIED / PAID</span>
      </span>
    );
  }

  if (state === 'FAILED') {
    return (
      <span
        className={`inline-flex items-center rounded-md bg-rose-50 border border-rose-200 text-rose-700 font-extrabold uppercase tracking-wide ${sizeCls}`}
      >
        <i className="fa-solid fa-circle-exclamation text-[10px]"></i>
        <span>FAILED</span>
      </span>
    );
  }

  if (state === 'PENDING') {
    return (
      <span
        className={`inline-flex items-center rounded-md bg-amber-50 border border-amber-300 text-amber-900 font-extrabold uppercase tracking-wide ${sizeCls}`}
      >
        <i className="fa-solid fa-clock text-[10px]"></i>
        <span>PENDING PAYMENT</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center rounded-md bg-blue-50 border border-blue-200 text-[#2874F0] font-extrabold uppercase tracking-wide ${sizeCls}`}
    >
      <i className="fa-solid fa-money-bill-wave text-[10px]"></i>
      <span>CASH ON DELIVERY</span>
    </span>
  );
};

interface CardProps {
  order: Order;
  onRetryPayment?: (order: Order) => void;
  isRetryingPayment?: boolean;
}

export const OrderPaymentStatusCard: React.FC<CardProps> = ({
  order,
  onRetryPayment,
  isRetryingPayment = false,
}) => {
  const state = getCanonicalPaymentStatus(order);
  const retryAllowed = Boolean(onRetryPayment && canRetryOrderPayment(order));
  const grandTotal = Number(order.total_amount ?? order.total ?? 0);
  const rzpPaymentId = order.razorpayPaymentId || order.razorpay_payment_id;
  const rzpOrderId = order.razorpayOrderId || order.razorpay_order_id;
  const verifiedAtLabel = formatVerifiedDate(order.paymentVerifiedAt);

  const containerStyle =
    state === 'VERIFIED_PAID'
      ? 'bg-emerald-50/70 border-emerald-200'
      : state === 'FAILED'
      ? 'bg-rose-50/80 border-rose-200'
      : state === 'PENDING'
      ? 'bg-amber-50/80 border-amber-300'
      : 'bg-blue-50/60 border-blue-200';

  const iconStyle =
    state === 'VERIFIED_PAID'
      ? 'bg-[#2E7D32] text-white fa-shield-check'
      : state === 'FAILED'
      ? 'bg-rose-600 text-white fa-triangle-exclamation'
      : state === 'PENDING'
      ? 'bg-amber-500 text-white fa-clock'
      : 'bg-[#2874F0] text-white fa-money-bill-wave';

  const headline =
    state === 'VERIFIED_PAID'
      ? 'Payment Verified & Paid'
      : state === 'FAILED'
      ? 'Online Payment Failed'
      : state === 'PENDING'
      ? 'Payment Pending Confirmation'
      : 'Cash on Delivery Selected';

  const subcopy =
    state === 'VERIFIED_PAID'
      ? verifiedAtLabel
        ? `Server-verified via Razorpay on ${verifiedAtLabel}.`
        : 'Server-verified via Razorpay HMAC signature.'
      : state === 'FAILED'
      ? order.paymentErrorDescription ||
        'Your last payment attempt did not complete. Retry safely on this exact order without creating a duplicate order.'
      : state === 'PENDING'
      ? 'This order is saved in PENDING_PAYMENT state. Complete payment below or wait for live Razorpay confirmation if already debited.'
      : `Pay ${formatINR(grandTotal)} in cash or UPI upon doorstep delivery.`;

  return (
    <section className={`rounded-xl border p-4 space-y-3 ${containerStyle}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div
            className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 shadow-xs ${iconStyle
              .split(' ')
              .slice(0, 2)
              .join(' ')}`}
          >
            <i className={`fa-solid ${iconStyle.split(' ')[2]} text-sm`}></i>
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-extrabold text-slate-900">{headline}</h2>
              <PaymentStatusBadge order={order} compact />
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">{subcopy}</p>
          </div>
        </div>

        <div className="text-right shrink-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            {state === 'VERIFIED_PAID' ? 'Amount Paid' : 'Payable Amount'}
          </p>
          <p className="text-base font-extrabold font-mono text-slate-900 tabular-nums">
            {formatINR(grandTotal)}
          </p>
        </div>
      </div>

      {(rzpPaymentId || rzpOrderId) && (
        <div className="rounded-lg bg-white/85 border border-slate-200/80 px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
          {rzpOrderId && (
            <span>
              Razorpay Order:{' '}
              <strong className="font-mono text-slate-900 select-text">{rzpOrderId}</strong>
            </span>
          )}
          {rzpPaymentId && (
            <span>
              Payment ID:{' '}
              <strong className="font-mono text-slate-900 select-text">{rzpPaymentId}</strong>
            </span>
          )}
          {typeof order.paymentRetryCount === 'number' && order.paymentRetryCount > 0 && (
            <span className="text-slate-500">
              Attempts: <strong className="font-mono text-slate-800">{order.paymentRetryCount + 1}</strong>
            </span>
          )}
        </div>
      )}

      {retryAllowed && onRetryPayment && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <p className="text-[11px] font-semibold text-slate-700">
            Same Order{' '}
            <strong className="font-mono text-slate-900">
              {order.orderNumber || `#${order.id}`}
            </strong>{' '}
            will be paid — no duplicate order will be created.
          </p>
          <button
            type="button"
            disabled={isRetryingPayment}
            onClick={() => onRetryPayment(order)}
            className="px-4 py-2 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] disabled:bg-slate-300 disabled:text-slate-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition"
          >
            <i
              className={`fa-solid ${
                isRetryingPayment ? 'fa-spinner fa-spin' : 'fa-rotate-right'
              } text-[11px] text-[#FFE500]`}
            ></i>
            <span>
              {isRetryingPayment
                ? 'Opening Razorpay...'
                : state === 'FAILED'
                ? 'Retry Payment Now'
                : 'Complete Payment Now'}
            </span>
          </button>
        </div>
      )}
    </section>
  );
};
