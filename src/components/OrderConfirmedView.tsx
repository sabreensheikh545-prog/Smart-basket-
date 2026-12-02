import React from 'react';
import {
  Order,
  extractPincodeFromAddress,
  formatINR,
  getPincodeDeliveryEstimate,
} from '../types';
import {
  OrderPaymentStatusCard,
  PaymentStatusBadge,
  getCanonicalPaymentStatus,
} from './PaymentStatusBadge';

interface Props {
  order: Order;
  onTrackOrder: (order: Order) => void;
  onContinueShopping: () => void;
  onPrintInvoice: (order: Order) => void;
  onRetryPayment?: (order: Order) => void;
  isRetryingPayment?: boolean;
}

export const OrderConfirmedView: React.FC<Props> = ({
  order,
  onTrackOrder,
  onContinueShopping,
  onPrintInvoice,
  onRetryPayment,
  isRetryingPayment = false,
}) => {
  const pincode = extractPincodeFromAddress(order.address, order.pincode) || '110039';
  const estimate = getPincodeDeliveryEstimate(pincode);
  const paymentState = getCanonicalPaymentStatus(order);
  const grandTotal = Number(order.total_amount ?? order.total ?? 0);
  const itemCount = order.items.reduce((sum, it) => sum + Number(it.quantity || 1), 0);
  const rzpPaymentId = order.razorpayPaymentId || order.razorpay_payment_id;

  const heroGradient =
    paymentState === 'FAILED'
      ? 'from-rose-700 via-rose-600 to-rose-800'
      : paymentState === 'PENDING'
      ? 'from-[#2874F0] via-[#1e60d5] to-[#154ab0]'
      : 'from-[#2E7D32] via-[#388E3C] to-[#1B5E20]';

  const heroIconColor =
    paymentState === 'FAILED'
      ? 'text-rose-600 fa-triangle-exclamation'
      : paymentState === 'PENDING'
      ? 'text-[#2874F0] fa-clock'
      : 'text-[#2E7D32] fa-check';

  const heroTitle =
    paymentState === 'FAILED'
      ? 'Payment Not Completed'
      : paymentState === 'PENDING'
      ? 'Order Saved — Payment Pending'
      : paymentState === 'VERIFIED_PAID'
      ? 'Order Confirmed & Paid!'
      : 'Order Placed Successfully!';

  const heroSubtitle =
    paymentState === 'FAILED'
      ? 'Your order has been preserved without creating duplicates. You can retry payment safely below.'
      : paymentState === 'PENDING'
      ? 'Awaiting Razorpay payment verification. Status updates automatically in real time.'
      : paymentState === 'VERIFIED_PAID'
      ? 'Thank you for shopping with Smart Basket. Your Razorpay payment has been verified.'
      : 'Thank you for shopping with Smart Basket. Your Cash on Delivery order is confirmed.';

  return (
    <main className="max-w-2xl mx-auto px-3 sm:px-4 py-6 space-y-4">
      {/* Dynamic Confirmation Hero Card */}
      <section className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        <div className={`bg-gradient-to-br ${heroGradient} px-5 py-7 text-center text-white`}>
          <div className="w-16 h-16 rounded-full bg-white flex items-center justify-center mx-auto shadow-md">
            <i className={`fa-solid ${heroIconColor} text-3xl`}></i>
          </div>
          <h1 className="mt-4 text-xl sm:text-2xl font-extrabold tracking-tight">{heroTitle}</h1>
          <p className="mt-1 text-xs sm:text-sm text-white/90 max-w-md mx-auto">{heroSubtitle}</p>
          <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 rounded-lg bg-white/15 text-xs font-bold">
            <span>
              Order ID:{' '}
              <strong className="font-mono text-[#FFE500] tabular-nums">
                {order.orderNumber || `#${order.id}`}
              </strong>
            </span>
            <span aria-hidden="true" className="text-white/60">
              ·
            </span>
            <span className="font-mono tabular-nums">{formatINR(grandTotal)}</span>
            <span aria-hidden="true" className="text-white/60">
              ·
            </span>
            <span>
              {paymentState === 'VERIFIED_PAID'
                ? 'VERIFIED / PAID'
                : paymentState === 'FAILED'
                ? 'PAYMENT FAILED'
                : paymentState === 'PENDING'
                ? 'PENDING PAYMENT'
                : 'Cash on Delivery'}
            </span>
          </div>
          {rzpPaymentId && (
            <p className="mt-2 text-[11px] font-mono text-white/90">
              Payment ID: {rzpPaymentId}
            </p>
          )}
        </div>

        {/* Real-Time Payment Status & Safe Retry Card */}
        <div className="p-4 sm:p-5 border-b border-slate-100">
          <OrderPaymentStatusCard
            order={order}
            onRetryPayment={onRetryPayment}
            isRetryingPayment={isRetryingPayment}
          />
        </div>

        {/* Estimated Delivery & Address Grid */}
        <div className="p-4 sm:p-5 grid sm:grid-cols-2 gap-3.5 border-b border-slate-100">
          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-3.5 space-y-1">
            <div className="flex items-center gap-2 text-[#2E7D32]">
              <i className="fa-solid fa-truck-fast text-sm"></i>
              <span className="text-xs font-extrabold">
                {order.deliveryMethodLabel || 'Delivery Schedule'}
              </span>
            </div>
            <p className="text-sm font-extrabold text-slate-900 pt-0.5">
              {order.estimatedDeliveryWindow || estimate.headline}
            </p>
            <p className="text-xs text-slate-600">{estimate.subtext}</p>
            {order.deliveryOtp && (
              <p className="pt-1 text-[11px] font-semibold text-amber-800">
                Delivery OTP:{' '}
                <strong className="font-mono font-extrabold tracking-widest">
                  {order.deliveryOtp}
                </strong>
              </p>
            )}
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#2874F0]">
                <i className="fa-solid fa-location-dot text-sm"></i>
                <span className="text-xs font-extrabold">
                  Delivery Address
                  {order.addressSnapshot?.label ? ` (${order.addressSnapshot.label})` : ''}
                </span>
              </div>
              <PaymentStatusBadge order={order} compact />
            </div>
            <p className="text-xs sm:text-sm font-extrabold text-slate-900 pt-0.5">{order.name}</p>
            <p className="text-xs text-slate-600 leading-relaxed">{order.address}</p>
            <p className="text-xs font-semibold text-slate-700 pt-0.5">+91 {order.phone}</p>
          </div>
        </div>

        {/* Multi-Seller Shipment Split (when order spans multiple sellers) */}
        {Array.isArray(order.sellerDeliveryBreakdown) && order.sellerDeliveryBreakdown.length > 1 && (
          <div className="px-4 sm:px-5 py-3.5 bg-blue-50/50 border-b border-slate-100 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                <i className="fa-solid fa-store text-[#2874F0]"></i>
                <span>
                  Fulfilled by {order.sellerDeliveryBreakdown.length} Sellers (
                  {order.suborderIds?.length || order.sellerDeliveryBreakdown.length} Shipments)
                </span>
              </h2>
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              {order.sellerDeliveryBreakdown.map((sb) => (
                <div
                  key={sb.sellerId}
                  className="rounded-lg bg-white border border-blue-200/70 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">{sb.sellerName}</p>
                    <p className="text-[11px] text-slate-500">
                      {sb.itemCount} {sb.itemCount === 1 ? 'item' : 'items'} ·{' '}
                      {formatINR(sb.subtotal)}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-extrabold font-mono shrink-0 ${
                      sb.deliveryCharge === 0 ? 'text-[#2E7D32]' : 'text-slate-700'
                    }`}
                  >
                    {sb.deliveryCharge === 0 ? 'FREE Delivery' : `+${formatINR(sb.deliveryCharge)}`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Ordered Items Summary */}
        <div className="p-4 sm:p-5 space-y-3 border-b border-slate-100">
          <div className="flex items-center justify-between">
            <h2 className="text-xs sm:text-sm font-extrabold text-slate-900">
              Order Summary ({itemCount} {itemCount === 1 ? 'item' : 'items'})
            </h2>
            <button
              type="button"
              onClick={() => onPrintInvoice(order)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2874F0] hover:underline"
            >
              <i className="fa-solid fa-print text-[11px]"></i>
              <span>Print Invoice</span>
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {order.items.map((it) => (
              <div key={it.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center gap-3">
                <img
                  src={it.product_image}
                  alt={it.product_name}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-lg object-cover bg-slate-100 border border-slate-200/70 shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                    {it.product_name}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Qty: {it.quantity}
                    {it.selectedVariant ? ` · ${it.selectedVariant}` : ''}
                    {it.sellerName ? ` · ${it.sellerName}` : ''}
                  </p>
                </div>
                <span className="text-xs sm:text-sm font-extrabold font-mono text-slate-900 tabular-nums shrink-0">
                  {formatINR(it.price * it.quantity)}
                </span>
              </div>
            ))}
          </div>

          {typeof order.taxAmount === 'number' && order.taxAmount > 0 && (
            <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-600">
              <span>
                Applicable GST ({order.taxRatePercent || 0}%{order.taxInclusive ? ' · Included' : ''}
                )
              </span>
              <span className="font-mono font-semibold text-slate-800">
                {formatINR(order.taxAmount)}
              </span>
            </div>
          )}
        </div>

        {/* Primary Action Buttons */}
        <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50/70">
          <button
            type="button"
            onClick={() => onTrackOrder(order)}
            className="h-11 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-sm font-extrabold transition flex items-center justify-center gap-2 shadow-xs"
          >
            <i className="fa-solid fa-route text-xs"></i>
            <span>Track Order</span>
          </button>
          <button
            type="button"
            onClick={onContinueShopping}
            className="h-11 rounded-lg bg-[#FFE500] hover:bg-[#f2d800] text-slate-950 text-sm font-extrabold transition flex items-center justify-center gap-2 shadow-xs"
          >
            <i className="fa-solid fa-bag-shopping text-xs"></i>
            <span>Continue Shopping</span>
          </button>
        </div>
      </section>
    </main>
  );
};
