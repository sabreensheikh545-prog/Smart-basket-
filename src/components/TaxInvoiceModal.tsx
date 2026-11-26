import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { subscribeStoreSettingsFirestore } from '../services/firestoreService';
import { getStoreSettingsLocal } from '../store/localStore';
import {
  DEFAULT_STORE_SETTINGS,
  Order,
  StoreSettings,
  buildWhatsAppOrderShareUrl,
  formatINR,
  isOnlinePaidOrder,
} from '../types';

interface Props {
  order: Order | null;
  storeSettings?: StoreSettings;
  onClose: () => void;
}

function buildBarcodeBars(code: string): number[] {
  const safe = code || 'SB0000';
  const widths: number[] = [2, 1, 2, 1];
  for (let i = 0; i < safe.length; i += 1) {
    const ch = safe.charCodeAt(i);
    widths.push(((ch >> 4) & 3) + 1);
    widths.push(((ch >> 2) & 1) + 1);
    widths.push((ch & 3) + 1);
    widths.push(1);
  }
  widths.push(2, 1, 2);
  return widths;
}

function splitInclusiveGst(amount: number) {
  const clean = Math.max(0, Number(amount || 0));
  const taxable = Math.round((clean / 1.18) * 100) / 100;
  const gst = Math.round((clean - taxable) * 100) / 100;
  const cgst = Math.round((gst / 2) * 100) / 100;
  const sgst = Math.round((gst - cgst) * 100) / 100;
  return { taxable, gst, cgst, sgst };
}

export const TaxInvoiceModal: React.FC<Props> = ({ order, storeSettings, onClose }) => {
  const [layoutMode, setLayoutMode] = useState<'a4' | 'thermal'>('a4');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [liveStoreSettings, setLiveStoreSettings] = useState<StoreSettings>(
    () => storeSettings || getStoreSettingsLocal() || DEFAULT_STORE_SETTINGS
  );

  useEffect(() => {
    if (storeSettings) {
      setLiveStoreSettings(storeSettings);
      return;
    }
    if (!order) return;
    const unsub = subscribeStoreSettingsFirestore((settings) => {
      setLiveStoreSettings(settings);
    });
    return () => unsub();
  }, [storeSettings, order]);

  const resolvedStoreSettings = storeSettings || liveStoreSettings || DEFAULT_STORE_SETTINGS;
  const storeGstin = (resolvedStoreSettings.gstin || '').trim().toUpperCase();
  const isGstRegistered = storeGstin.length > 0;
  const storeName = (resolvedStoreSettings.storeName || DEFAULT_STORE_SETTINGS.storeName).trim();
  const businessAddress = (
    resolvedStoreSettings.businessAddress || DEFAULT_STORE_SETTINGS.businessAddress
  ).trim();
  const supportEmail = (
    resolvedStoreSettings.supportEmail || DEFAULT_STORE_SETTINGS.supportEmail
  ).trim();

  const itemsSubtotal = useMemo(() => {
    if (!order) return 0;
    return typeof order.subtotal === 'number'
      ? order.subtotal
      : order.items.reduce((sum, it) => sum + Number(it.price) * Number(it.quantity), 0);
  }, [order]);

  const grandTotal = order ? Number(order.total_amount ?? order.total ?? 0) : 0;
  const invoiceRef = order ? `INV-SB-${order.id}` : '';
  const barcodeText = order ? `SB${String(order.id).padStart(6, '0')}` : '';

  useEffect(() => {
    let active = true;
    if (!order) {
      setQrDataUrl('');
      return;
    }
    const payload = [
      isGstRegistered ? 'SMART BASKET TAX INVOICE' : 'SMART BASKET RETAIL BILL OF SUPPLY',
      `INV: ${invoiceRef}`,
      `ORDER: #${order.id}`,
      ...(isGstRegistered ? [`GSTIN: ${storeGstin}`] : ['GST: UNREGISTERED / COMPOSITION (INR 0)']),
      `TOTAL: INR ${grandTotal}`,
      `PAY: ${isOnlinePaidOrder(order) ? 'PAID' : 'COD'}`,
      `STATUS: ${order.status}`,
    ].join(' | ');

    QRCode.toDataURL(payload, {
      width: 140,
      margin: 1,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [order, invoiceRef, grandTotal, isGstRegistered, storeGstin]);

  useEffect(() => {
    const cleanup = () => {
      document.body.classList.remove('sb-printing-invoice');
    };
    window.addEventListener('afterprint', cleanup);
    return () => {
      window.removeEventListener('afterprint', cleanup);
      cleanup();
    };
  }, []);

  if (!order) return null;

  const couponDiscount = Math.max(0, Number(order.couponDiscount || 0));
  const smartCoinsDiscount = Math.max(0, Number(order.smartCoinsDiscount || 0));
  const deliveryFee = Math.max(0, Number(order.deliveryFee || 0));
  const platformFee = Math.max(0, Number(order.platformFee || 0));

  // GST breakdown only applies when Store GSTIN is saved in Firestore settings/store;
  // otherwise Retail Bill of Supply (Unregistered / Composition) with ₹0 GST tax.
  const gstSummary = isGstRegistered
    ? splitInclusiveGst(grandTotal)
    : { taxable: grandTotal, gst: 0, cgst: 0, sgst: 0 };

  const onlinePaid = isOnlinePaidOrder(order);
  const paymentStatusLabel =
    order.status === 'Refunded'
      ? 'REFUNDED'
      : order.status === 'Cancelled'
      ? 'CANCELLED'
      : onlinePaid
      ? 'PAID (PREPAID)'
      : order.status === 'Delivered'
      ? 'PAID (COD COLLECTED)'
      : 'COD — PAY ON DELIVERY';

  const sellerNames = Array.from(
    new Set(
      order.items
        .map((it) => (it.sellerName || '').trim())
        .filter((s) => s.length > 0)
    )
  );
  const sellerDisplay =
    sellerNames.length > 0 ? sellerNames.join(', ') : `${storeName} Direct Retail`;

  const barcodeWidths = buildBarcodeBars(barcodeText);
  let barCursor = 0;
  const barcodeRects = barcodeWidths.map((w, idx) => {
    const x = barCursor;
    barCursor += w;
    return { x, w, isDark: idx % 2 === 0 };
  });

  const handlePrint = () => {
    document.body.classList.add('sb-printing-invoice');
    window.setTimeout(() => {
      window.print();
      window.setTimeout(() => {
        document.body.classList.remove('sb-printing-invoice');
      }, 1000);
    }, 60);
  };

  const isThermal = layoutMode === 'thermal';

  const modalNode = (
    <div
      className="fixed inset-0 z-[85] bg-slate-900/65 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4 print:static print:bg-white print:p-0"
      onClick={onClose}
    >
      <div
        className={`w-full ${
          isThermal ? 'max-w-md' : 'max-w-2xl'
        } bg-white rounded-xl shadow-2xl border border-slate-200 max-h-[93vh] flex flex-col overflow-hidden print:max-w-none print:max-h-none print:shadow-none print:border-0 print:rounded-none`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Action Bar (Hidden in Print) */}
        <div className="px-4 sm:px-5 py-3 bg-[#0F172A] text-white flex flex-wrap items-center justify-between gap-2 shrink-0 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <i className="fa-solid fa-file-invoice text-[#FFE500]"></i>
            <h2 className="text-xs sm:text-sm font-extrabold truncate">
              {isGstRegistered
                ? `Tax Invoice · #${order.id}`
                : `Retail Bill of Supply · #${order.id}`}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            {/* A4 vs Thermal 80mm Switcher */}
            <div className="inline-flex rounded-lg bg-white/10 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setLayoutMode('a4')}
                className={`px-2.5 py-1 rounded-md transition ${
                  !isThermal ? 'bg-white text-slate-900' : 'text-slate-200 hover:text-white'
                }`}
              >
                A4 Invoice
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('thermal')}
                className={`px-2.5 py-1 rounded-md transition ${
                  isThermal ? 'bg-white text-slate-900' : 'text-slate-200 hover:text-white'
                }`}
              >
                Thermal 80mm
              </button>
            </div>

            <a
              href={buildWhatsAppOrderShareUrl(order)}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <i className="fa-brands fa-whatsapp text-sm"></i>
              <span className="hidden sm:inline">WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-1.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <i className="fa-solid fa-print text-[11px]"></i>
              <span>
                {isGstRegistered
                  ? 'Download / Print GST Invoice'
                  : 'Download / Print Bill of Supply'}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice"
              className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center"
            >
              <i className="fa-solid fa-xmark"></i>
            </button>
          </div>
        </div>

        {/* Printable Invoice & Packing Slip Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50/70 print:bg-white print:p-0 print:overflow-visible">
          <div
            className={`sb-print-invoice-root ${
              isThermal ? 'sb-thermal-mode max-w-[320px] mx-auto p-3.5 text-[11px]' : 'p-5 sm:p-6 text-xs'
            } bg-white rounded-lg border border-slate-200 text-slate-700 space-y-4 print:border-0 print:rounded-none`}
          >
            {/* Brand & Invoice Ref Header */}
            <div
              className={`flex ${
                isThermal ? 'flex-col gap-2.5 text-center' : 'flex-wrap items-start justify-between gap-4'
              } border-b border-slate-200 pb-3.5`}
            >
              <div>
                <p className="text-lg font-extrabold tracking-tight text-[#2874F0] italic leading-none">
                  Smart <span className="text-[#FB641B]">Basket</span>
                </p>
                <p className="text-[11px] font-bold text-slate-800 mt-1">{storeName}</p>
                <p className="text-[10px] text-slate-500">{businessAddress}</p>
                {isGstRegistered ? (
                  <p className="text-[10px] font-mono font-bold text-slate-700 mt-0.5">
                    GSTIN: {storeGstin}
                  </p>
                ) : (
                  <p className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5 inline-block mt-1">
                    Retail Bill of Supply (Unregistered / Composition)
                  </p>
                )}
              </div>
              <div className={isThermal ? 'text-center space-y-0.5' : 'text-left sm:text-right space-y-0.5'}>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  {isGstRegistered
                    ? 'TAX INVOICE / PACKING SLIP'
                    : 'RETAIL BILL OF SUPPLY (UNREGISTERED / COMPOSITION)'}
                </p>
                <p className="font-mono font-extrabold text-slate-900 text-xs">{invoiceRef}</p>
                <p className="font-mono text-[11px] font-bold text-slate-700">Order #{order.id}</p>
                <p className="text-[10px] text-slate-500">
                  Date:{' '}
                  {new Date(order.created_at).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              </div>
            </div>

            {/* Seller, Customer Address & Payment Status */}
            <div
              className={`grid ${
                isThermal ? 'grid-cols-1 gap-2.5' : 'sm:grid-cols-2 gap-3'
              } bg-slate-50 rounded-lg border border-slate-200 p-3`}
            >
              <div className="space-y-1">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  Ship &amp; Bill To
                </p>
                <p className="text-xs font-extrabold text-slate-900">{order.name}</p>
                <p className="text-[11px] text-slate-600 leading-relaxed">{order.address}</p>
                <p className="text-[11px] font-semibold text-slate-700">Phone: +91 {order.phone}</p>
              </div>

              <div className={`space-y-1.5 ${isThermal ? 'pt-2 border-t border-slate-200' : 'sm:text-right'}`}>
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    Sold By
                  </p>
                  <p className="text-[11px] font-bold text-slate-900">{sellerDisplay}</p>
                </div>
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    Payment Status
                  </p>
                  <p
                    className={`text-[11px] font-extrabold ${
                      onlinePaid ? 'text-[#2E7D32]' : 'text-amber-700'
                    }`}
                  >
                    {order.paymentVerified && onlinePaid ? 'PAID (RAZORPAY VERIFIED)' : paymentStatusLabel}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    Method: {order.paymentMethod || 'Cash on Delivery'}
                  </p>
                  {(order.razorpay_payment_id || order.razorpayPaymentId) && (
                    <p className="text-[10px] font-mono text-slate-500">
                      Txn ID: {order.razorpay_payment_id || order.razorpayPaymentId}
                    </p>
                  )}
                </div>
                {(order.courierName || order.trackingId || order.deliveryBoyName) && (
                  <p className="text-[10px] text-slate-600">
                    Dispatch:{' '}
                    <span className="font-semibold text-slate-800">
                      {order.courierName
                        ? `${order.courierName}${order.trackingId ? ` (${order.trackingId})` : ''}`
                        : order.deliveryBoyName}
                    </span>
                  </p>
                )}
              </div>
            </div>

            {/* Line Items Table */}
            <div className="border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-[10px] font-extrabold uppercase tracking-wider text-slate-600 border-b border-slate-200">
                    <th className="py-2 px-2.5">Item &amp; Variant</th>
                    {!isThermal && isGstRegistered && <th className="py-2 px-1.5 text-center">HSN</th>}
                    <th className="py-2 px-1.5 text-center">Qty</th>
                    {!isThermal && <th className="py-2 px-2 text-right">Rate</th>}
                    {!isThermal && isGstRegistered && (
                      <>
                        <th className="py-2 px-1.5 text-right">Taxable</th>
                        <th className="py-2 px-1.5 text-right">CGST 9%</th>
                        <th className="py-2 px-1.5 text-right">SGST 9%</th>
                      </>
                    )}
                    <th className="py-2 px-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {order.items.map((it) => {
                    const lineAmount = Number(it.price) * Number(it.quantity);
                    const itemGst = isGstRegistered ? splitInclusiveGst(lineAmount) : null;
                    return (
                      <tr key={it.id}>
                        <td className="py-2 px-2.5">
                          <p className="font-semibold text-slate-900 leading-snug">
                            {it.product_name}
                          </p>
                          {it.selectedVariant && (
                            <p className="text-[10px] font-semibold text-[#2874F0] mt-0.5">
                              {it.selectedVariant}
                            </p>
                          )}
                          {it.sellerName && (
                            <p className="text-[10px] text-slate-400">Seller: {it.sellerName}</p>
                          )}
                          {isThermal && itemGst && (
                            <p className="text-[9px] font-mono text-slate-500 mt-0.5">
                              Taxable ₹{itemGst.taxable.toFixed(2)} · CGST ₹{itemGst.cgst.toFixed(2)} · SGST ₹{itemGst.sgst.toFixed(2)}
                            </p>
                          )}
                        </td>
                        {!isThermal && isGstRegistered && (
                          <td className="py-2 px-1.5 text-center font-mono text-[10px] text-slate-500">
                            9961
                          </td>
                        )}
                        <td className="py-2 px-1.5 text-center font-mono font-bold">
                          {it.quantity}
                        </td>
                        {!isThermal && (
                          <td className="py-2 px-2 text-right font-mono">{formatINR(it.price)}</td>
                        )}
                        {!isThermal && isGstRegistered && itemGst && (
                          <>
                            <td className="py-2 px-1.5 text-right font-mono text-[10px] text-slate-600">
                              ₹{itemGst.taxable.toFixed(2)}
                            </td>
                            <td className="py-2 px-1.5 text-right font-mono text-[10px] text-slate-600">
                              ₹{itemGst.cgst.toFixed(2)}
                            </td>
                            <td className="py-2 px-1.5 text-right font-mono text-[10px] text-slate-600">
                              ₹{itemGst.sgst.toFixed(2)}
                            </td>
                          </>
                        )}
                        <td className="py-2 px-2.5 text-right font-mono font-bold text-slate-900">
                          {formatINR(lineAmount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Summary Totals & Tax / Bill of Supply Breakdown */}
            <div
              className={`grid ${
                isThermal ? 'grid-cols-1 gap-3' : 'sm:grid-cols-12 gap-4 items-end'
              }`}
            >
              {/* QR Code + Barcode Order Ref */}
              <div
                className={`${
                  isThermal ? 'order-2 flex flex-col items-center pt-2 border-t border-dashed border-slate-200' : 'sm:col-span-5 flex items-center gap-3'
                }`}
              >
                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt={`QR code for Order #${order.id}`}
                    className="w-20 h-20 rounded border border-slate-200 p-1 bg-white shrink-0"
                  />
                )}
                <div className={isThermal ? 'text-center space-y-1' : 'space-y-1 min-w-0'}>
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    Scan / Barcode Ref
                  </p>
                  <svg
                    viewBox={`0 0 ${barCursor} 28`}
                    className="h-7 w-full max-w-[140px] mx-auto sm:mx-0"
                    role="img"
                    aria-label={`Barcode ${barcodeText}`}
                  >
                    {barcodeRects.map((rect, idx) =>
                      rect.isDark ? (
                        <rect
                          key={idx}
                          x={rect.x}
                          y={0}
                          width={rect.w}
                          height={28}
                          fill="#0F172A"
                        />
                      ) : null
                    )}
                  </svg>
                  <p className="font-mono text-[10px] font-bold tracking-[0.18em] text-slate-700">
                    {barcodeText}
                  </p>
                </div>
              </div>

              {/* Price & GST Table */}
              <div className={`${isThermal ? 'order-1' : 'sm:col-span-7'} space-y-1.5`}>
                <div className="flex justify-between">
                  <span className="text-slate-600">Items Subtotal</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {formatINR(itemsSubtotal)}
                  </span>
                </div>
                {couponDiscount > 0 && (
                  <div className="flex justify-between text-[#2E7D32] font-bold">
                    <span>Promo ({order.couponCode || 'COUPON'})</span>
                    <span className="font-mono">-{formatINR(couponDiscount)}</span>
                  </div>
                )}
                {smartCoinsDiscount > 0 && (
                  <div className="flex justify-between text-[#2E7D32] font-bold">
                    <span>Smart Coins Redeemed ({order.smartCoinsUsed || smartCoinsDiscount})</span>
                    <span className="font-mono">-{formatINR(smartCoinsDiscount)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-600">Delivery Charge</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {deliveryFee > 0 ? formatINR(deliveryFee) : 'FREE'}
                  </span>
                </div>
                {platformFee > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">Platform Fee</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {formatINR(platformFee)}
                    </span>
                  </div>
                )}
                {!isGstRegistered && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">GST Tax</span>
                    <span className="font-mono font-semibold text-slate-900">₹0</span>
                  </div>
                )}
                <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-extrabold text-slate-900">
                  <span>{isGstRegistered ? 'Grand Total (incl. GST)' : 'Grand Total'}</span>
                  <span className="font-mono">{formatINR(grandTotal)}</span>
                </div>
                {isGstRegistered ? (
                  <div className="pt-1.5 text-[10px] text-slate-500 space-y-0.5 border-t border-dashed border-slate-200">
                    <div className="flex justify-between">
                      <span>Taxable Value (Excl. 18% GST)</span>
                      <span className="font-mono">₹{gstSummary.taxable.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>CGST (9%)</span>
                      <span className="font-mono">₹{gstSummary.cgst.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>SGST (9%)</span>
                      <span className="font-mono">₹{gstSummary.sgst.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-slate-700 pt-0.5">
                      <span>Total GST (18%)</span>
                      <span className="font-mono">₹{gstSummary.gst.toFixed(2)}</span>
                    </div>
                  </div>
                ) : (
                  <div className="pt-1.5 text-[10px] text-slate-500 space-y-0.5 border-t border-dashed border-slate-200">
                    <div className="flex justify-between">
                      <span>GST Tax (Unregistered / Composition)</span>
                      <span className="font-mono font-semibold text-slate-700">₹0.00</span>
                    </div>
                    <p className="text-[10px] text-slate-500">
                      Retail Bill of Supply (Unregistered / Composition) — No GST charged on this
                      order.
                    </p>
                  </div>
                )}
              </div>
            </div>

            <p className="text-[10px] text-slate-400 text-center pt-2 border-t border-slate-100">
              {isGstRegistered
                ? `Computer-generated ${storeName} Tax Invoice & Packing Slip · GSTIN ${storeGstin} · No physical signature required · Support: ${supportEmail}`
                : `Computer-generated ${storeName} Retail Bill of Supply (Unregistered / Composition) · ₹0 GST charged · No physical signature required · Support: ${supportEmail}`}
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
