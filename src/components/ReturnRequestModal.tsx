import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Category,
  CodRefundMethod,
  CodRefundPayoutDetails,
  Order,
  Product,
  ReturnRequest,
  STRUCTURED_RETURN_REASONS,
  StructuredReturnReason,
  formatINR,
} from '../types';
import {
  ItemReturnEligibility,
  evaluateOrderReturnEligibility,
  isCodPaymentOrder,
} from '../services/returnPolicyService';
import { validateCodRefundDetails } from '../services/returnRequestService';

export interface CustomerReturnSubmitData {
  selectedItems: { itemKey: string; quantity: number }[];
  resolutionType: 'Refund' | 'Replacement';
  reasonCategory: StructuredReturnReason;
  description: string;
  evidenceImages: string[];
  codRefundDetails?: CodRefundPayoutDetails;
}

interface Props {
  order: Order | null;
  products: Product[];
  categories: Category[];
  existingReturnRequests: ReturnRequest[];
  onClose: () => void;
  onSubmitReturn: (order: Order, payload: CustomerReturnSubmitData) => Promise<void> | void;
}

const MAX_EVIDENCE_IMAGES = 4;

function compressImageToJpeg(source: HTMLVideoElement | HTMLImageElement, maxWidth = 640): string {
  const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (!srcW || !srcH) return '';
  const scale = srcW > maxWidth ? maxWidth / srcW : 1;
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(source, 0, 0, targetW, targetH);
  return canvas.toDataURL('image/jpeg', 0.72);
}

export const ReturnRequestModal: React.FC<Props> = ({
  order,
  products,
  categories,
  existingReturnRequests,
  onClose,
  onSubmitReturn,
}) => {
  const [selectedQtyMap, setSelectedQtyMap] = useState<Record<string, number>>({});
  const [resolutionType, setResolutionType] = useState<'Refund' | 'Replacement'>('Refund');
  const [reasonCategory, setReasonCategory] = useState<StructuredReturnReason>(
    STRUCTURED_RETURN_REASONS[0]
  );
  const [description, setDescription] = useState('');
  const [evidenceImages, setEvidenceImages] = useState<string[]>([]);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // COD refund payout fields
  const [codMethod, setCodMethod] = useState<CodRefundMethod>('upi');
  const [upiId, setUpiId] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [confirmAccountNumber, setConfirmAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [bankName, setBankName] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const eligibility = useMemo(() => {
    if (!order) return null;
    return evaluateOrderReturnEligibility(order, products, categories, existingReturnRequests);
  }, [order, products, categories, existingReturnRequests]);

  const isCodOrder = order ? isCodPaymentOrder(order) : false;

  useEffect(() => {
    if (order && eligibility) {
      const initialMap: Record<string, number> = {};
      // Pre-select the first eligible item cleanly so user can immediately review or add more
      const firstEligible = eligibility.items.find((it) => it.eligible);
      if (firstEligible) {
        initialMap[firstEligible.itemKey] = firstEligible.remainingReturnableQty;
        setResolutionType(firstEligible.canRefund ? 'Refund' : 'Replacement');
      } else {
        setResolutionType('Refund');
      }
      setSelectedQtyMap(initialMap);
      setReasonCategory(STRUCTURED_RETURN_REASONS[0]);
      setDescription('');
      setEvidenceImages([]);
      setCameraError('');
      setFormError('');
      setSubmitting(false);
      setCodMethod('upi');
      setUpiId('');
      setAccountHolderName(order.name || '');
      setAccountNumber('');
      setConfirmAccountNumber('');
      setIfscCode('');
      setBankName('');
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [order?.id]);

  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [cameraActive]);

  const selectedEntries = useMemo(() => {
    if (!eligibility) return [];
    return eligibility.items
      .filter((it) => it.eligible && (selectedQtyMap[it.itemKey] || 0) > 0)
      .map((it) => ({
        evalItem: it,
        quantity: Math.min(
          it.remainingReturnableQty,
          Math.max(1, selectedQtyMap[it.itemKey] || 1)
        ),
      }));
  }, [eligibility, selectedQtyMap]);

  // Dynamic Refund vs Replacement availability based on selected items' policies & live stock
  const canRefundSelected =
    selectedEntries.length > 0 && selectedEntries.every((entry) => entry.evalItem.canRefund);

  const canReplaceSelected =
    selectedEntries.length > 0 &&
    selectedEntries.every(
      (entry) =>
        entry.evalItem.policy.allowsReplacement && entry.evalItem.liveStock >= entry.quantity
    );

  const replacementBlockNote = useMemo(() => {
    if (selectedEntries.length === 0) return '';
    const policyBlocked = selectedEntries.find((e) => !e.evalItem.policy.allowsReplacement);
    if (policyBlocked) {
      return `Replacement is not available under the return policy for "${policyBlocked.evalItem.item.product_name}".`;
    }
    const stockBlocked = selectedEntries.find((e) => e.evalItem.liveStock < e.quantity);
    if (stockBlocked) {
      return `Insufficient stock (${stockBlocked.evalItem.liveStock} available) to replace "${stockBlocked.evalItem.item.product_name}".`;
    }
    return '';
  }, [selectedEntries]);

  useEffect(() => {
    if (resolutionType === 'Replacement' && !canReplaceSelected && canRefundSelected) {
      setResolutionType('Refund');
    } else if (resolutionType === 'Refund' && !canRefundSelected && canReplaceSelected) {
      setResolutionType('Replacement');
    }
  }, [resolutionType, canRefundSelected, canReplaceSelected]);

  if (!order || !eligibility) return null;

  const selectedTotalAmount = selectedEntries.reduce(
    (sum, entry) => sum + Number(entry.evalItem.item.price || 0) * entry.quantity,
    0
  );
  const selectedTotalQty = selectedEntries.reduce((sum, entry) => sum + entry.quantity, 0);

  const toggleItemSelection = (evItem: ItemReturnEligibility) => {
    if (!evItem.eligible) return;
    setFormError('');
    setSelectedQtyMap((prev) => {
      const next = { ...prev };
      if ((next[evItem.itemKey] || 0) > 0) {
        delete next[evItem.itemKey];
      } else {
        next[evItem.itemKey] = evItem.remainingReturnableQty;
      }
      return next;
    });
  };

  const adjustItemQty = (evItem: ItemReturnEligibility, delta: number) => {
    if (!evItem.eligible) return;
    setFormError('');
    setSelectedQtyMap((prev) => {
      const cur = prev[evItem.itemKey] || 0;
      const nextVal = Math.max(1, Math.min(evItem.remainingReturnableQty, cur + delta));
      return { ...prev, [evItem.itemKey]: nextVal };
    });
  };

  const handleOpenLiveCamera = async () => {
    setCameraError('');
    if (evidenceImages.length >= MAX_EVIDENCE_IMAGES) {
      setCameraError(`Maximum ${MAX_EVIDENCE_IMAGES} photos can be attached.`);
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Live camera preview is unavailable on this browser. Use "Upload Photos" instead.'
      );
      return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
    } catch {
      setCameraError(
        'Camera permission denied or no camera detected. You can upload photos directly below.'
      );
    }
  };

  const handleCaptureFrame = () => {
    if (!videoRef.current) return;
    const dataUrl = compressImageToJpeg(videoRef.current, 640);
    if (dataUrl) {
      setEvidenceImages((prev) => [...prev, dataUrl].slice(0, MAX_EVIDENCE_IMAGES));
      stopCamera();
    }
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setCameraError('');
    const remainingSlots = Math.max(0, MAX_EVIDENCE_IMAGES - evidenceImages.length);
    const toProcess = files.slice(0, remainingSlots);
    toProcess.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const compressed = compressImageToJpeg(img, 640);
          if (compressed) {
            setEvidenceImages((prev) => [...prev, compressed].slice(0, MAX_EVIDENCE_IMAGES));
          }
        };
        if (typeof reader.result === 'string') {
          img.src = reader.result;
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const removeEvidenceImage = (idx: number) => {
    setEvidenceImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError('');

    if (selectedEntries.length === 0) {
      setFormError('Please select at least one eligible product from this order.');
      return;
    }

    if (resolutionType === 'Refund' && !canRefundSelected) {
      setFormError('Selected item(s) only support Replacement under their return policy.');
      return;
    }
    if (resolutionType === 'Replacement' && !canReplaceSelected) {
      setFormError(replacementBlockNote || 'Replacement is unavailable for the selected item(s).');
      return;
    }

    if (reasonCategory === 'Other' && description.trim().length < 8) {
      setFormError('Please describe the issue (at least 8 characters) when selecting "Other".');
      return;
    }

    let codRefundDetails: CodRefundPayoutDetails | undefined;
    if (isCodOrder && resolutionType === 'Refund') {
      if (codMethod === 'bank_transfer' && accountNumber.trim() !== confirmAccountNumber.trim()) {
        setFormError('Bank account number and confirmation do not match.');
        return;
      }
      const candidate: CodRefundPayoutDetails =
        codMethod === 'upi'
          ? { method: 'upi', upiId: upiId.trim() }
          : codMethod === 'bank_transfer'
          ? {
              method: 'bank_transfer',
              accountHolderName: accountHolderName.trim(),
              accountNumber: accountNumber.trim(),
              ifscCode: ifscCode.trim().toUpperCase(),
              bankName: bankName.trim() || undefined,
            }
          : { method: 'wallet' };

      const check = validateCodRefundDetails(candidate);
      if (!check.valid) {
        setFormError(check.message || 'Please enter valid COD refund payout details.');
        return;
      }
      codRefundDetails = check.sanitized;
    }

    stopCamera();
    setSubmitting(true);
    try {
      await onSubmitReturn(order, {
        selectedItems: selectedEntries.map((entry) => ({
          itemKey: entry.evalItem.itemKey,
          quantity: entry.quantity,
        })),
        resolutionType,
        reasonCategory,
        description: description.trim(),
        evidenceImages,
        codRefundDetails,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-[2px]"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#2874F0] text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-lg bg-white/15 text-[#FFE500] flex items-center justify-center shrink-0">
              <i className="fa-solid fa-rotate-left text-sm"></i>
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold leading-tight truncate">
                Return or Replace Items
              </h3>
              <p className="text-[11px] text-blue-100 mt-0.5 truncate">
                Order #{order.id}
                {eligibility.hasAnyEligibleItem
                  ? ` · ${eligibility.countdownLabel}`
                  : ` · ${eligibility.summaryMessage}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close return modal"
            className="w-9 h-9 rounded-lg text-white/90 hover:bg-white/15 flex items-center justify-center shrink-0"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5 overflow-y-auto">
          {!eligibility.hasAnyEligibleItem && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-xs text-rose-900 flex items-start gap-2.5">
              <i className="fa-solid fa-circle-exclamation text-rose-600 mt-0.5 shrink-0"></i>
              <div>
                <p className="font-extrabold">No Eligible Items for Return</p>
                <p className="text-[11px] text-rose-800 mt-0.5">{eligibility.summaryMessage}</p>
              </div>
            </div>
          )}

          {/* 1. Select Products & Quantity */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-extrabold text-slate-900">
                1. Select Product(s) &amp; Quantity
              </label>
              <span className="text-[11px] text-slate-500">
                {eligibility.eligibleItemCount} of {eligibility.totalItemCount} eligible
              </span>
            </div>

            <div className="space-y-2">
              {eligibility.items.map((ev) => {
                const isSelected = (selectedQtyMap[ev.itemKey] || 0) > 0;
                const chosenQty = selectedQtyMap[ev.itemKey] || 1;
                return (
                  <div
                    key={ev.itemKey}
                    className={`rounded-xl border p-3 transition ${
                      !ev.eligible
                        ? 'bg-slate-50 border-slate-200 opacity-75'
                        : isSelected
                        ? 'bg-blue-50/60 border-[#2874F0]'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={!ev.eligible}
                        onChange={() => toggleItemSelection(ev)}
                        aria-label={`Select ${ev.item.product_name}`}
                        className="mt-1 w-4 h-4 accent-[#2874F0] cursor-pointer disabled:cursor-not-allowed shrink-0"
                      />
                      <img
                        src={ev.item.product_image}
                        alt={ev.item.product_name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-lg object-cover bg-slate-100 border border-slate-200 shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-xs font-bold text-slate-900 line-clamp-2">
                          {ev.item.product_name}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="font-mono font-bold text-slate-800 tabular-nums">
                            {formatINR(ev.item.price)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Ordered: {ev.item.quantity}</span>
                          {ev.item.selectedVariant && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#2874F0] font-semibold">
                                {ev.item.selectedVariant}
                              </span>
                            </>
                          )}
                        </div>
                        <p
                          className={`text-[11px] font-semibold ${
                            ev.eligible ? 'text-[#2E7D32]' : 'text-rose-600'
                          }`}
                        >
                          {ev.eligible
                            ? `${ev.policy.badgeLabel} · ${ev.countdownLabel}`
                            : ev.blockMessage}
                        </p>
                      </div>
                    </div>

                    {/* Per-item Quantity Stepper when selected & ordered qty > 1 */}
                    {ev.eligible && isSelected && ev.remainingReturnableQty > 1 && (
                      <div className="mt-2.5 pt-2.5 border-t border-blue-100 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-700">
                          Quantity to return (max {ev.remainingReturnableQty})
                        </span>
                        <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
                          <button
                            type="button"
                            onClick={() => adjustItemQty(ev, -1)}
                            disabled={chosenQty <= 1}
                            className="w-8 h-7 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                          >
                            −
                          </button>
                          <span className="w-8 text-center text-xs font-mono font-extrabold text-slate-900 tabular-nums">
                            {chosenQty}
                          </span>
                          <button
                            type="button"
                            onClick={() => adjustItemQty(ev, 1)}
                            disabled={chosenQty >= ev.remainingReturnableQty}
                            className="w-8 h-7 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. Resolution Type (Refund or Replacement) */}
          {selectedEntries.length > 0 && (
            <div className="space-y-2">
              <label className="block text-xs font-extrabold text-slate-900">
                2. Choose Resolution Type
              </label>
              <div className={`grid gap-2.5 ${canReplaceSelected ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {canRefundSelected && (
                  <button
                    type="button"
                    onClick={() => {
                      setResolutionType('Refund');
                      setFormError('');
                    }}
                    className={`py-3 px-3.5 rounded-xl border text-left transition flex items-center gap-2.5 ${
                      resolutionType === 'Refund'
                        ? 'bg-blue-50 border-[#2874F0] text-[#2874F0]'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <i className="fa-solid fa-wallet text-sm shrink-0"></i>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold leading-tight">Refund</p>
                      <p className="text-[10px] opacity-80 mt-0.5">
                        {isCodOrder ? 'UPI / Bank / Wallet' : 'Original payment method'}
                      </p>
                    </div>
                  </button>
                )}

                {canReplaceSelected && (
                  <button
                    type="button"
                    onClick={() => {
                      setResolutionType('Replacement');
                      setFormError('');
                    }}
                    className={`py-3 px-3.5 rounded-xl border text-left transition flex items-center gap-2.5 ${
                      resolutionType === 'Replacement'
                        ? 'bg-blue-50 border-[#2874F0] text-[#2874F0]'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <i className="fa-solid fa-arrows-rotate text-sm shrink-0"></i>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold leading-tight">Replacement</p>
                      <p className="text-[10px] opacity-80 mt-0.5">Stock available · Free swap</p>
                    </div>
                  </button>
                )}
              </div>

              {!canReplaceSelected && replacementBlockNote && (
                <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                  <i className="fa-solid fa-circle-info text-[#2874F0]"></i>
                  <span>{replacementBlockNote}</span>
                </p>
              )}
            </div>
          )}

          {/* 3. Structured Reason Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-extrabold text-slate-900">
              3. Reason for {resolutionType}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {STRUCTURED_RETURN_REASONS.map((r) => (
                <label
                  key={r}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border cursor-pointer transition text-xs font-semibold ${
                    reasonCategory === r
                      ? 'bg-amber-50 border-amber-400 text-amber-950'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <input
                    type="radio"
                    name="returnReasonCategory"
                    value={r}
                    checked={reasonCategory === r}
                    onChange={() => {
                      setReasonCategory(r);
                      setFormError('');
                    }}
                    className="accent-[#2874F0]"
                  />
                  <span>{r}</span>
                </label>
              ))}
            </div>
          </div>

          {/* 4. Detailed Description */}
          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-slate-900">
              4. Detailed Description{' '}
              <span className="text-slate-400 font-normal">
                ({reasonCategory === 'Other' ? 'required' : 'optional'})
              </span>
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setFormError('');
              }}
              placeholder="Explain the damage, missing part, expiry, size mismatch, or quality concern..."
              className="w-full p-3 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-800 focus:bg-white focus:border-[#2874F0] focus:outline-none"
            />
          </div>

          {/* 5. Supporting Evidence Images (Up to 4 with Live Camera & Preview) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-extrabold text-slate-900">
                5. Supporting Photos{' '}
                <span className="text-slate-400 font-normal">
                  (optional · up to {MAX_EVIDENCE_IMAGES})
                </span>
              </label>
              <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                {evidenceImages.length}/{MAX_EVIDENCE_IMAGES}
              </span>
            </div>

            {cameraActive ? (
              <div className="rounded-xl overflow-hidden border border-slate-300 bg-slate-950">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full max-h-56 object-cover"
                />
                <div className="p-2.5 bg-slate-900 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="px-3 py-1.5 rounded-lg bg-slate-700 text-white text-xs font-bold hover:bg-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleCaptureFrame}
                    className="px-4 py-1.5 rounded-lg bg-[#2874F0] text-white text-xs font-extrabold hover:bg-[#1e60d5] inline-flex items-center gap-1.5"
                  >
                    <i className="fa-solid fa-camera"></i>
                    <span>Capture Photo</span>
                  </button>
                </div>
              </div>
            ) : (
              evidenceImages.length < MAX_EVIDENCE_IMAGES && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleOpenLiveCamera}
                    className="py-2.5 px-3 rounded-xl border border-dashed border-[#2874F0]/60 bg-blue-50/50 hover:bg-blue-50 text-[#2874F0] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <i className="fa-solid fa-camera"></i>
                    <span>Live Camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="py-2.5 px-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <i className="fa-solid fa-images"></i>
                    <span>Upload Photos</span>
                  </button>
                </div>
              )
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleFilesSelected}
              className="hidden"
            />

            {evidenceImages.length > 0 && (
              <div className="flex flex-wrap gap-2.5 pt-1">
                {evidenceImages.map((src, idx) => (
                  <div
                    key={idx}
                    className="relative w-18 h-18 rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
                  >
                    <img
                      src={src}
                      alt={`Supporting evidence ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeEvidenceImage(idx)}
                      aria-label={`Remove photo ${idx + 1}`}
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/80 text-white text-[10px] flex items-center justify-center hover:bg-rose-600"
                    >
                      <i className="fa-solid fa-xmark"></i>
                    </button>
                  </div>
                ))}
              </div>
            )}

            {cameraError && (
              <p className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                {cameraError}
              </p>
            )}
          </div>

          {/* 6. COD Refund Payout Details (only for Cash on Delivery + Refund) */}
          {resolutionType === 'Refund' && isCodOrder && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
              <div>
                <p className="text-xs font-extrabold text-slate-900">
                  6. COD Refund Payout Details
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Since this was a Cash on Delivery order, choose where you want to receive your{' '}
                  <strong className="font-mono tabular-nums">
                    {formatINR(selectedTotalAmount)}
                  </strong>{' '}
                  refund after pickup verification.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'upi', label: 'UPI ID', icon: 'fa-mobile-screen-button' },
                    { id: 'bank_transfer', label: 'Bank Account', icon: 'fa-building-columns' },
                    { id: 'wallet', label: 'SB Wallet', icon: 'fa-wallet' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setCodMethod(tab.id);
                      setFormError('');
                    }}
                    className={`py-2 px-2 rounded-lg border text-[11px] font-extrabold transition flex flex-col items-center gap-1 ${
                      codMethod === tab.id
                        ? 'bg-[#2874F0] border-[#2874F0] text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <i className={`fa-solid ${tab.icon} text-xs`}></i>
                    <span className="whitespace-nowrap">{tab.label}</span>
                  </button>
                ))}
              </div>

              {codMethod === 'upi' && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Verified UPI ID
                  </label>
                  <input
                    type="text"
                    value={upiId}
                    onChange={(e) => {
                      setUpiId(e.target.value);
                      setFormError('');
                    }}
                    placeholder="e.g. rahul@okhdfcbank or 9876543210@ybl"
                    className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-xs font-mono text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
              )}

              {codMethod === 'bank_transfer' && (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Account Holder Name
                    </label>
                    <input
                      type="text"
                      value={accountHolderName}
                      onChange={(e) => {
                        setAccountHolderName(e.target.value);
                        setFormError('');
                      }}
                      placeholder="Name as per bank passbook"
                      className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:border-[#2874F0] focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Account Number
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={accountNumber}
                        onChange={(e) => {
                          setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 18));
                          setFormError('');
                        }}
                        placeholder="9 to 18 digits"
                        className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-xs font-mono tabular-nums text-slate-900 focus:border-[#2874F0] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Confirm Account Number
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={confirmAccountNumber}
                        onChange={(e) => {
                          setConfirmAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 18));
                          setFormError('');
                        }}
                        placeholder="Re-enter account number"
                        className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-xs font-mono tabular-nums text-slate-900 focus:border-[#2874F0] focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        IFSC Code
                      </label>
                      <input
                        type="text"
                        maxLength={11}
                        value={ifscCode}
                        onChange={(e) => {
                          setIfscCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11));
                          setFormError('');
                        }}
                        placeholder="e.g. SBIN0001234"
                        className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-xs font-mono uppercase text-slate-900 focus:border-[#2874F0] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Bank Name <span className="font-normal text-slate-400">(optional)</span>
                      </label>
                      <input
                        type="text"
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="e.g. State Bank of India"
                        className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:border-[#2874F0] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {codMethod === 'wallet' && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-[11px] text-emerald-900 flex items-start gap-2">
                  <i className="fa-solid fa-bolt text-[#2E7D32] mt-0.5 shrink-0"></i>
                  <span>
                    Instant refund credit to your <strong>Smart Basket Wallet</strong> as soon as
                    pickup verification completes — zero bank transfer delay.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Prepaid Refund Info */}
          {resolutionType === 'Refund' && !isCodOrder && selectedEntries.length > 0 && (
            <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 leading-relaxed">
              <i className="fa-solid fa-shield-halved text-[#2E7D32] mr-1.5"></i>
              Approved refund of{' '}
              <strong className="font-mono tabular-nums">{formatINR(selectedTotalAmount)}</strong>{' '}
              will be initiated automatically to your original payment method after pickup &amp;
              quality verification.
            </div>
          )}

          {formError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-800 flex items-start gap-2">
              <i className="fa-solid fa-triangle-exclamation text-rose-600 mt-0.5 shrink-0"></i>
              <span>{formError}</span>
            </div>
          )}

          {/* Summary Footer */}
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] text-slate-500">
                Selected: <strong className="text-slate-800">{selectedTotalQty} item(s)</strong>
              </p>
              <p className="text-sm font-extrabold font-mono text-slate-900 tabular-nums">
                {formatINR(selectedTotalAmount)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
                disabled={submitting}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !eligibility.hasAnyEligibleItem || selectedEntries.length === 0}
                className="px-5 py-2.5 rounded-xl bg-[#FB641B] disabled:opacity-50 text-white text-xs font-extrabold hover:bg-[#e55812] transition whitespace-nowrap"
              >
                {submitting ? 'Submitting...' : `Submit ${resolutionType} Request`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
