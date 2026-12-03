import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { Download, Printer, QrCode, X } from 'lucide-react';
import { subscribeStoreSettingsFirestore } from '../services/firestoreService';
import { getStoreSettingsLocal } from '../store/localStore';
import {
  DEFAULT_STORE_SETTINGS,
  Order,
  StoreSettings,
  extractPincodeFromAddress,
  formatINR,
  getOrderParcelCode,
  isOnlinePaidOrder,
} from '../types';

interface Props {
  order: Order | null;
  storeSettings?: StoreSettings;
  onClose: () => void;
}

function buildLinearBarcodeBars(code: string): number[] {
  const safe = (code || 'SB-ORDER-0000').toUpperCase();
  const widths: number[] = [2, 1, 2, 1, 1];
  for (let i = 0; i < safe.length; i += 1) {
    const ch = safe.charCodeAt(i);
    widths.push(((ch >> 4) & 3) + 1);
    widths.push(((ch >> 2) & 1) + 1);
    widths.push((ch & 3) + 1);
    widths.push(1);
  }
  widths.push(2, 1, 2, 1);
  return widths;
}

export const ShippingLabelModal: React.FC<Props> = ({ order, storeSettings, onClose }) => {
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

  const parcelCode = order ? getOrderParcelCode(order) : '';
  const barcodeBars = useMemo(() => buildLinearBarcodeBars(parcelCode), [parcelCode]);

  useEffect(() => {
    if (!order || !parcelCode) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(parcelCode, {
      errorCorrectionLevel: 'H',
      margin: 1,
      width: 240,
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [order, parcelCode]);

  useEffect(() => {
    if (!order) return;
    document.body.classList.add('sb-printing-invoice');
    const prevTitle = document.title;
    document.title = `Shipping-Label-${parcelCode}`;
    return () => {
      document.body.classList.remove('sb-printing-invoice');
      document.title = prevTitle;
    };
  }, [order, parcelCode]);

  if (!order) return null;

  const resolvedSettings = storeSettings || liveStoreSettings || DEFAULT_STORE_SETTINGS;
  const isPaidOnline = isOnlinePaidOrder(order);
  const grandTotal = Math.max(0, Number(order.total_amount ?? order.total ?? 0));
  const customerPincode = extractPincodeFromAddress(order.address, order.pincode);
  const totalQty = order.items.reduce((sum, it) => sum + Math.max(1, Number(it.quantity || 1)), 0);
  const hubAddress =
    resolvedSettings.businessAddress?.trim() || 'Main Fulfillment Hub, City/Local Store Address';
  const hubPhone = resolvedSettings.supportPhone?.trim() || '+91 9876543210';

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `${parcelCode}-QR.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return createPortal(
    <div
      className="sb-print-invoice-root sb-shipping-label-mode fixed inset-0 z-[100] bg-slate-950/80 backdrop-blur-xs overflow-y-auto flex items-start justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Shipping Label for ${parcelCode}`}
    >
      <div className="w-full max-w-[460px] my-auto">
        {/* Non-printable Action Bar */}
        <div className="sb-print-hide mb-3 flex flex-wrap items-center justify-between gap-2 bg-slate-900 text-white px-4 py-3 rounded-xl border border-slate-700 shadow-lg">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="w-4 h-4 text-[#FFE500] shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-extrabold tracking-wide uppercase truncate">
                Thermal Shipping Label
              </p>
              <p className="text-[11px] font-mono text-slate-300 truncate">{parcelCode}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {qrDataUrl && (
              <button
                type="button"
                onClick={handleDownloadQr}
                className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 border border-slate-700 transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>QR PNG</span>
              </button>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="h-9 px-3.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Label</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close shipping label"
              className="h-9 w-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Black-and-White Thermal E-Commerce Label (4x6 / 100mm) */}
        <div className="sb-invoice-sheet bg-white text-black border-2 border-black shadow-2xl font-sans select-text">
          {/* Top Carrier / Brand Header */}
          <div className="border-b-2 border-black px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div>
              <p className="text-base font-black tracking-tight uppercase leading-none">
                SMART BASKET
              </p>
              <p className="text-[10px] font-bold uppercase tracking-widest mt-1">
                EXPRESS SURFACE · MAIN DISPATCH HUB
              </p>
            </div>
            <div className="text-right border-2 border-black px-2 py-1">
              <p className="text-[9px] font-bold uppercase leading-none">HUB ROUTING</p>
              <p className="text-xs font-black font-mono leading-tight mt-0.5">
                HUB / {customerPincode || '100001'}
              </p>
            </div>
          </div>

          {/* High-Contrast Payment Mode Band */}
          {isPaidOnline ? (
            <div className="border-b-2 border-black px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white">
              <div>
                <p className="text-lg font-black tracking-wide uppercase leading-none">
                  PREPAID
                </p>
                <p className="text-[10px] font-bold uppercase mt-1">
                  DO NOT COLLECT CASH AT DOORSTEP
                </p>
              </div>
              <div className="text-right font-mono">
                <p className="text-[10px] font-bold uppercase">COLLECT</p>
                <p className="text-base font-black tabular-nums leading-none">₹0</p>
              </div>
            </div>
          ) : (
            <div className="border-b-2 border-black px-3.5 py-2.5 flex items-center justify-between gap-2 bg-black text-white">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider leading-none">
                  CASH ON DELIVERY
                </p>
                <p className="text-xl font-black tracking-tight tabular-nums mt-0.5 leading-none">
                  COD: {formatINR(grandTotal)}
                </p>
              </div>
              <div className="text-right border border-white px-2 py-1">
                <p className="text-[9px] font-bold uppercase leading-none">COLLECT</p>
                <p className="text-[10px] font-extrabold uppercase leading-tight mt-0.5">
                  CASH / UPI
                </p>
              </div>
            </div>
          )}

          {/* QR Code + Order ID & Routing Metadata */}
          <div className="border-b-2 border-black grid grid-cols-[132px_1fr]">
            <div className="border-r-2 border-black p-2.5 flex flex-col items-center justify-center bg-white">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR Code for ${parcelCode}`}
                  className="w-[108px] h-[108px] object-contain"
                />
              ) : (
                <div className="w-[108px] h-[108px] border border-dashed border-black flex items-center justify-center text-[10px] font-mono">
                  QR...
                </div>
              )}
              <p className="text-[9px] font-black font-mono tracking-tight mt-1 text-center break-all">
                {parcelCode}
              </p>
            </div>

            <div className="p-3 flex flex-col justify-between gap-2 text-xs">
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider">ORDER / PARCEL ID</p>
                <p className="text-sm font-black font-mono tracking-tight break-all">
                  {parcelCode}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 border-t border-black pt-2 text-[10px]">
                <div>
                  <span className="font-bold uppercase block text-[9px]">ORDER DATE</span>
                  <span className="font-mono font-bold">
                    {new Date(order.created_at).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </span>
                </div>
                <div>
                  <span className="font-bold uppercase block text-[9px]">UNITS / ITEMS</span>
                  <span className="font-mono font-bold tabular-nums">
                    {totalQty} unit{totalQty === 1 ? '' : 's'} ({order.items.length} SKU)
                  </span>
                </div>
                <div>
                  <span className="font-bold uppercase block text-[9px]">DISPATCH HUB</span>
                  <span className="font-bold truncate block">
                    {order.fulfilledWarehouseName || 'Main Dispatch Hub'}
                  </span>
                </div>
                <div>
                  <span className="font-bold uppercase block text-[9px]">PARTNER</span>
                  <span className="font-bold truncate block">
                    {order.deliveryBoyName || order.courierName || 'Smart Basket Fleet'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Customer Delivery Address ("DELIVER TO") */}
          <div className="border-b-2 border-black px-3.5 py-3">
            <div className="flex items-center justify-between gap-2 mb-1">
              <p className="text-[10px] font-black uppercase tracking-widest">DELIVER TO:</p>
              {customerPincode && (
                <span className="text-xs font-black font-mono border border-black px-1.5 py-0.5">
                  PIN: {customerPincode}
                </span>
              )}
            </div>
            <p className="text-base font-black uppercase leading-snug">{order.name}</p>
            <p className="text-xs font-semibold leading-snug mt-1 break-words">{order.address}</p>
            <p className="text-xs font-black font-mono mt-1.5">
              PH: {order.phone}
            </p>
          </div>

          {/* Compact Item Summary */}
          <div className="border-b-2 border-black px-3.5 py-2">
            <div className="flex items-center justify-between text-[9px] font-black uppercase border-b border-black pb-1 mb-1">
              <span>PACKAGE CONTENTS</span>
              <span>QTY</span>
            </div>
            <div className="space-y-0.5 text-[11px]">
              {order.items.slice(0, 5).map((item, idx) => (
                <div
                  key={`${order.id}_${item.id}_${idx}`}
                  className="flex items-start justify-between gap-2 leading-tight"
                >
                  <span className="font-semibold truncate">
                    {idx + 1}. {item.product_name}
                    {item.selectedVariant ? ` (${item.selectedVariant})` : ''}
                  </span>
                  <span className="font-mono font-black shrink-0 tabular-nums">
                    ×{item.quantity}
                  </span>
                </div>
              ))}
              {order.items.length > 5 && (
                <p className="text-[10px] font-bold">
                  + {order.items.length - 5} more item(s) — see enclosed invoice
                </p>
              )}
            </div>
          </div>

          {/* Return Address ("SHIPPER / RETURN TO") */}
          <div className="border-b-2 border-black px-3.5 py-2.5 text-[10px] leading-snug">
            <p className="text-[9px] font-black uppercase tracking-widest mb-0.5">
              IF UNDELIVERED, RETURN TO:
            </p>
            <p className="font-black uppercase text-[11px]">
              Smart Basket Main Dispatch Hub
            </p>
            <p className="font-semibold">{hubAddress}</p>
            <p className="font-mono font-bold mt-0.5">
              Hub Helpline: {hubPhone} · Order Ref #{order.id}
            </p>
          </div>

          {/* Bottom 1D Linear Barcode Strip */}
          <div className="px-3.5 py-2.5 flex flex-col items-center">
            <div
              className="flex items-stretch justify-center h-9 w-full max-w-[300px] overflow-hidden"
              aria-hidden="true"
            >
              {barcodeBars.map((w, idx) => (
                <div
                  key={idx}
                  className={idx % 2 === 0 ? 'bg-black' : 'bg-white'}
                  style={{ width: `${w * 2}px` }}
                />
              ))}
            </div>
            <p className="text-[11px] font-mono font-black tracking-[0.22em] mt-1">
              {parcelCode}
            </p>
            <p className="text-[9px] font-bold uppercase mt-0.5">
              SCAN QR AT HUB PICKUP &amp; DOORSTEP DELIVERY VERIFICATION
            </p>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
