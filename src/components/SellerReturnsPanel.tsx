import React, { useEffect, useMemo, useState } from 'react';
import {
  ReturnRequest,
  ReversePickupTask,
  formatINR,
} from '../types';
import { normalizeReturnLifecycleStatus } from '../services/returnPolicyService';
import {
  submitSellerReturnDecision,
  subscribeReversePickups,
  subscribeSellerReturnRequests,
} from '../services/returnRequestService';

interface Props {
  sellerIdentity: {
    uid?: string | null;
    id?: string | null;
    email?: string | null;
    storeName?: string | null;
  };
  onShowModal: (type: 'success' | 'error' | 'info', title: string, message: string) => void;
  onPendingCountChange?: (count: number) => void;
}

type SellerFilter = 'all' | 'pending' | 'approved' | 'rejected' | 'disputes' | 'completed';

async function compressEvidencePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 960;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => reject(new Error('Could not read selected image file.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Failed to load image file.'));
    reader.readAsDataURL(file);
  });
}

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const SellerReturnsPanel: React.FC<Props> = ({
  sellerIdentity,
  onShowModal,
  onPendingCountChange,
}) => {
  const [requests, setRequests] = useState<ReturnRequest[]>([]);
  const [pickups, setPickups] = useState<ReversePickupTask[]>([]);
  const [filter, setFilter] = useState<SellerFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [activeDecisionId, setActiveDecisionId] = useState<string | null>(null);
  const [decisionMode, setDecisionMode] = useState<'approve' | 'reject'>('approve');
  const [explanation, setExplanation] = useState('');
  const [counterImages, setCounterImages] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);

  useEffect(() => {
    const unsubReqs = subscribeSellerReturnRequests(sellerIdentity, (list) => {
      setRequests(list);
      const pendingCount = list.filter((r) => {
        const st = normalizeReturnLifecycleStatus(r.status);
        return st === 'Requested' || st === 'Under Review';
      }).length;
      onPendingCountChange?.(pendingCount);
    });

    const unsubPickups = subscribeReversePickups(
      {
        role: 'seller',
        sellerId: sellerIdentity.uid || sellerIdentity.id,
        sellerEmail: sellerIdentity.email,
      },
      setPickups
    );

    return () => {
      unsubReqs();
      unsubPickups();
    };
  }, [
    sellerIdentity.uid,
    sellerIdentity.id,
    sellerIdentity.email,
    sellerIdentity.storeName,
  ]);

  const pickupByRequestId = useMemo(() => {
    const map = new Map<string, ReversePickupTask>();
    pickups.forEach((p) => map.set(p.returnRequestId, p));
    return map;
  }, [pickups]);

  const stats = useMemo(() => {
    let pending = 0;
    let activePickup = 0;
    let disputes = 0;
    let completed = 0;
    requests.forEach((r) => {
      const st = normalizeReturnLifecycleStatus(r.status);
      if (st === 'Requested' || st === 'Under Review') pending += 1;
      if (st === 'Approved' || st === 'Pickup Scheduled' || st === 'Picked Up & Verified') {
        activePickup += 1;
      }
      if (r.disputeStatus === 'open') disputes += 1;
      if (st === 'Completed') completed += 1;
    });
    return { total: requests.length, pending, activePickup, disputes, completed };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return requests.filter((r) => {
      const st = normalizeReturnLifecycleStatus(r.status);
      if (filter === 'pending' && st !== 'Requested' && st !== 'Under Review') return false;
      if (
        filter === 'approved' &&
        st !== 'Approved' &&
        st !== 'Pickup Scheduled' &&
        st !== 'Picked Up & Verified' &&
        st !== 'Refund Initiated' &&
        st !== 'Replacement Dispatched'
      ) {
        return false;
      }
      if (filter === 'rejected' && st !== 'Rejected') return false;
      if (filter === 'disputes' && r.disputeStatus !== 'open' && r.disputeStatus !== 'resolved') {
        return false;
      }
      if (filter === 'completed' && st !== 'Completed') return false;

      if (!q) return true;
      const itemNames = (r.selectedItems || []).map((i) => i.productName).join(' ');
      return (
        r.id.toLowerCase().includes(q) ||
        String(r.orderId).includes(q) ||
        (r.customerName || '').toLowerCase().includes(q) ||
        (r.reasonCategory || '').toLowerCase().includes(q) ||
        itemNames.toLowerCase().includes(q)
      );
    });
  }, [requests, filter, searchTerm]);

  const openDecisionBox = (req: ReturnRequest, mode: 'approve' | 'reject') => {
    setActiveDecisionId(req.id);
    setDecisionMode(mode);
    setExplanation('');
    setCounterImages([]);
  };

  const handleCounterPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const remaining = Math.max(0, 4 - counterImages.length);
    const slice = files.slice(0, remaining);
    try {
      const encoded = await Promise.all(slice.map((f) => compressEvidencePhoto(f)));
      setCounterImages((prev) => [...prev, ...encoded].slice(0, 4));
    } catch {
      onShowModal('error', 'Upload Failed', 'Unable to process one of the counter-evidence photos.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmDecision = async (req: ReturnRequest) => {
    if (explanation.trim().length < 5) {
      onShowModal(
        'error',
        'Explanation Required',
        'Please enter a clear explanation (at least 5 characters) before submitting your decision.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const result = await submitSellerReturnDecision({
        request: req,
        sellerIdentity,
        decision: decisionMode,
        explanation,
        counterEvidenceImages: counterImages,
      });
      if (!result.success) {
        onShowModal('error', 'Decision Blocked', result.message);
        return;
      }
      setActiveDecisionId(null);
      setExplanation('');
      setCounterImages([]);
      onShowModal(
        'success',
        decisionMode === 'approve' ? 'Request Approved' : 'Request Rejected / Disputed',
        result.message
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <i className="fa-solid fa-rotate-left text-[#2874F0]"></i>
            <span>Returns &amp; Replacements</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Showing requests for your store products only. Approving schedules a Reverse Pickup automatically; Admin dispute decisions sync live.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search request, order #, product..."
            className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-[#2874F0]"
          />
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold text-slate-500">Pending Review</p>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-[#2874F0] mt-1">
            {stats.pending}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold text-slate-500">Active Reverse Pickups</p>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
            {stats.activePickup}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold text-slate-500">Open Admin Disputes</p>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-amber-600 mt-1">
            {stats.disputes}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold text-slate-500">Completed</p>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-[#2E7D32] mt-1">
            {stats.completed}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {(
          [
            ['all', `All (${requests.length})`],
            ['pending', `Needs Action (${stats.pending})`],
            ['approved', 'In Progress / Pickup'],
            ['disputes', `Disputes (${stats.disputes})`],
            ['rejected', 'Rejected'],
            ['completed', 'Completed'],
          ] as [SellerFilter, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition border ${
              filter === key
                ? 'bg-[#2874F0] text-white border-[#2874F0]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Request Cards */}
      {filteredRequests.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto mb-3 text-lg">
            <i className="fa-solid fa-box-open"></i>
          </div>
          <p className="text-sm font-extrabold text-slate-900">No Return or Replacement Requests</p>
          <p className="text-xs text-slate-500 mt-1">
            Customer return and replacement requests for your store&apos;s products will appear here in real time.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredRequests.map((req) => {
            const st = normalizeReturnLifecycleStatus(req.status);
            const pickup = pickupByRequestId.get(req.id);
            const isDecidable = st === 'Requested' && req.sellerDecision !== 'approved' && req.sellerDecision !== 'rejected';
            const evidence =
              Array.isArray(req.evidenceImages) && req.evidenceImages.length > 0
                ? req.evidenceImages
                : req.proofPhoto
                ? [req.proofPhoto]
                : [];
            const items =
              req.selectedItems && req.selectedItems.length > 0
                ? req.selectedItems
                : (req.items || []).map((it) => ({
                    productId: it.product_id,
                    productName: it.product_name,
                    productImage: it.product_image,
                    selectedVariant: it.selectedVariant,
                    returnQuantity: it.quantity,
                    lineAmount: Number(it.price || 0) * Number(it.quantity || 1),
                  }));

            return (
              <div
                key={req.id}
                className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs"
              >
                {/* Top Strip */}
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-extrabold text-[#2874F0]">{req.id}</span>
                      <span className="text-slate-300">·</span>
                      <span className="font-bold text-slate-800">Order #{req.orderId}</span>
                      <span className="text-slate-300">·</span>
                      <span className="font-extrabold text-slate-900">
                        {req.resolutionType === 'Replacement' ? 'Replacement' : 'Return & Refund'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Customer: <strong className="text-slate-800">{req.customerName}</strong> ({req.customerPhone}) · Submitted {formatDateTime(req.created_at)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-mono font-extrabold text-sm text-slate-900 tabular-nums">
                      {formatINR(req.totalAmount)}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold border ${
                        st === 'Rejected'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : st === 'Completed'
                          ? 'bg-emerald-50 text-[#1B5E20] border-emerald-200'
                          : st === 'Under Review'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-blue-50 text-[#2874F0] border-blue-200'
                      }`}
                    >
                      {st}
                    </span>
                  </div>
                </div>

                {/* Admin Dispute Sync Banner */}
                {req.disputeStatus === 'open' && (
                  <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-950 flex items-start gap-2">
                    <i className="fa-solid fa-scale-balanced text-amber-600 mt-0.5"></i>
                    <div>
                      <p className="font-extrabold">Customer Disputed Your Rejection — Under Admin Review</p>
                      <p className="text-[11px] text-amber-900 mt-0.5">
                        Customer statement: {req.disputeReason || 'Escalated for Admin verification.'}
                      </p>
                    </div>
                  </div>
                )}

                {req.disputeStatus === 'resolved' && req.adminResolutionNote && (
                  <div
                    className={`px-4 py-2.5 border-b text-xs flex items-start gap-2 ${
                      st === 'Rejected'
                        ? 'bg-slate-50 border-slate-200 text-slate-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    }`}
                  >
                    <i className="fa-solid fa-gavel mt-0.5 text-[#2874F0]"></i>
                    <div>
                      <p className="font-extrabold">
                        Admin Final Decision: {st === 'Rejected' ? 'Seller Rejection Upheld' : 'Approved in Customer Favour'}
                      </p>
                      <p className="text-[11px] mt-0.5">{req.adminResolutionNote}</p>
                    </div>
                  </div>
                )}

                {/* Body */}
                <div className="p-4 space-y-4">
                  {/* Items */}
                  <div className="space-y-1.5">
                    {items.map((it, idx) => (
                      <div
                        key={`${it.productId}-${idx}`}
                        className="flex items-center gap-3 p-2 rounded-lg bg-slate-50 border border-slate-100 text-xs"
                      >
                        {it.productImage && (
                          <img
                            src={it.productImage}
                            alt={it.productName}
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-md object-cover bg-white border border-slate-200 shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-slate-900 truncate">{it.productName}</p>
                          <p className="text-[11px] text-slate-500">
                            Return Qty: <strong className="font-mono text-slate-900">{it.returnQuantity}</strong>
                            {it.selectedVariant ? ` · ${it.selectedVariant}` : ''}
                          </p>
                        </div>
                        <span className="font-mono font-extrabold text-slate-900 tabular-nums">
                          {formatINR(it.lineAmount)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Customer Reason & Evidence */}
                  <div className="grid md:grid-cols-2 gap-4 text-xs">
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wide">
                        Customer Reason &amp; Description
                      </p>
                      <p className="font-extrabold text-slate-900">{req.reasonCategory || req.reason}</p>
                      {req.description && (
                        <p className="text-slate-600 leading-relaxed">{req.description}</p>
                      )}
                      {evidence.length > 0 ? (
                        <div className="pt-1">
                          <p className="text-[11px] font-bold text-slate-500 mb-1.5">
                            Customer Evidence Photos ({evidence.length})
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {evidence.map((src, i) => (
                              <button
                                key={i}
                                type="button"
                                onClick={() => setPreviewPhoto(src)}
                                className="w-14 h-14 rounded-lg overflow-hidden border border-slate-200 hover:border-[#2874F0] transition"
                              >
                                <img
                                  src={src}
                                  alt={`Customer evidence ${i + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-400 italic">No customer photos uploaded.</p>
                      )}
                    </div>

                    {/* Live Reverse Pickup & Seller Decision Status */}
                    <div className="space-y-2">
                      <p className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wide">
                        Live Pickup &amp; Resolution Status
                      </p>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5 text-[11px]">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">Seller Decision</span>
                          <strong className="text-slate-900 capitalize">
                            {req.sellerDecision || 'pending'}
                          </strong>
                        </div>
                        {req.sellerNote && (
                          <p className="text-slate-600 border-t border-slate-200 pt-1.5">
                            Note: {req.sellerNote}
                          </p>
                        )}
                        <div className="flex items-center justify-between border-t border-slate-200 pt-1.5">
                          <span className="text-slate-500">Reverse Pickup</span>
                          <strong className="text-[#2874F0]">
                            {pickup?.status || (req.pickupTaskId ? 'Scheduled' : 'Not Scheduled')}
                          </strong>
                        </div>
                        {(pickup?.riderName || req.pickupRiderName) && (
                          <p className="text-slate-700">
                            Delivery Agent: <strong>{pickup?.riderName || req.pickupRiderName}</strong>
                            {(pickup?.riderPhone || req.pickupRiderPhone)
                              ? ` · ${pickup?.riderPhone || req.pickupRiderPhone}`
                              : ''}
                          </p>
                        )}
                        {(pickup?.returnedToHubAt || req.hubHandoverAt) && (
                          <p className="font-bold text-[#1B5E20]">
                            <i className="fa-solid fa-warehouse mr-1"></i>
                            Returned to Seller/Hub ({formatDateTime(pickup?.returnedToHubAt || req.hubHandoverAt)})
                          </p>
                        )}
                        {req.replacementOrderId && (
                          <p className="font-bold text-[#1B5E20]">
                            Replacement Order: <span className="font-mono">{req.replacementOrderId}</span>
                          </p>
                        )}
                        {(req.refundGatewayId || req.refundPayoutReference) && (
                          <p className="font-bold text-[#1B5E20]">
                            Refund Ref:{' '}
                            <span className="font-mono">
                              {req.refundGatewayId || req.refundPayoutReference}
                            </span>
                          </p>
                        )}
                      </div>

                      {Array.isArray(req.sellerCounterEvidenceImages) &&
                        req.sellerCounterEvidenceImages.length > 0 && (
                          <div>
                            <p className="text-[11px] font-bold text-slate-500 mb-1">
                              Your Counter-Evidence Photos ({req.sellerCounterEvidenceImages.length})
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {req.sellerCounterEvidenceImages.map((src, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => setPreviewPhoto(src)}
                                  className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 hover:border-[#2874F0]"
                                >
                                  <img
                                    src={src}
                                    alt={`Counter evidence ${idx + 1}`}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                    </div>
                  </div>

                  {/* Seller Action Buttons */}
                  {isDecidable && activeDecisionId !== req.id && (
                    <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openDecisionBox(req, 'approve')}
                        className="px-4 py-2 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-extrabold transition"
                      >
                        <i className="fa-solid fa-check mr-1.5"></i>
                        Approve &amp; Schedule Pickup
                      </button>
                      <button
                        type="button"
                        onClick={() => openDecisionBox(req, 'reject')}
                        className="px-4 py-2 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-300 text-xs font-extrabold transition"
                      >
                        <i className="fa-solid fa-xmark mr-1.5"></i>
                        Reject / Dispute Request
                      </button>
                    </div>
                  )}

                  {/* Inline Decision Form with Mandatory Explanation & Counter-Evidence Upload */}
                  {activeDecisionId === req.id && (
                    <div className="pt-3 border-t border-slate-200 bg-slate-50 rounded-xl p-3.5 space-y-3">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-extrabold text-slate-900">
                          {decisionMode === 'approve'
                            ? 'Approve Return / Replacement (Auto-Creates Reverse Pickup)'
                            : 'Reject / Dispute Request (Upload Dispatch / Packaging Proof)'}
                        </p>
                        <button
                          type="button"
                          onClick={() => setActiveDecisionId(null)}
                          className="text-xs font-bold text-slate-500 hover:text-slate-800"
                        >
                          Cancel
                        </button>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          Mandatory Explanation *
                        </label>
                        <textarea
                          rows={2}
                          value={explanation}
                          onChange={(e) => setExplanation(e.target.value)}
                          placeholder={
                            decisionMode === 'approve'
                              ? 'e.g., Valid damaged item claim verified from customer photo. Approving reverse pickup.'
                              : 'e.g., Product was sealed and verified at dispatch; attaching packaging proof photo.'
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#2874F0]"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-700">
                            Optional Counter-Evidence Photos (max 4 — dispatch / seal / weight slip)
                          </label>
                          <label className="cursor-pointer px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:border-[#2874F0] text-[11px] font-bold text-[#2874F0]">
                            <i className="fa-solid fa-camera mr-1"></i>
                            Upload Proof
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              onChange={handleCounterPhotoUpload}
                              className="hidden"
                            />
                          </label>
                        </div>
                        {counterImages.length > 0 && (
                          <div className="flex flex-wrap gap-2 mt-1.5">
                            {counterImages.map((img, i) => (
                              <div key={i} className="relative w-14 h-14 rounded-lg overflow-hidden border border-slate-200">
                                <img
                                  src={img}
                                  alt={`Upload ${i + 1}`}
                                  className="w-full h-full object-cover"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCounterImages((prev) => prev.filter((_, idx) => idx !== i))
                                  }
                                  className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-slate-900/80 text-white text-[10px] flex items-center justify-center"
                                >
                                  <i className="fa-solid fa-xmark"></i>
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveDecisionId(null)}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleConfirmDecision(req)}
                          className={`px-4 py-2 rounded-lg text-xs font-extrabold text-white transition disabled:opacity-60 ${
                            decisionMode === 'approve'
                              ? 'bg-[#2874F0] hover:bg-blue-700'
                              : 'bg-rose-600 hover:bg-rose-700'
                          }`}
                        >
                          {submitting
                            ? 'Saving...'
                            : decisionMode === 'approve'
                            ? 'Confirm Approval'
                            : 'Submit Rejection'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Fullscreen Photo Preview */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="max-w-lg w-full bg-white rounded-xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-900">Evidence Preview</span>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <img
              src={previewPhoto}
              alt="Evidence fullscreen"
              referrerPolicy="no-referrer"
              className="w-full max-h-[75vh] object-contain bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
};
