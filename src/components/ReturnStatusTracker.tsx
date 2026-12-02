import React, { useState } from 'react';
import { ReturnLifecycleStatus, ReturnRequest, formatINR } from '../types';
import { normalizeReturnLifecycleStatus } from '../services/returnPolicyService';

interface Props {
  request: ReturnRequest;
  compact?: boolean;
  onRaiseDispute?: (request: ReturnRequest, disputeReason: string) => Promise<void> | void;
}

interface TrackerStage {
  key: ReturnLifecycleStatus;
  label: string;
  shortLabel: string;
  icon: string;
}

function getStagesForResolution(resolutionType: 'Refund' | 'Replacement'): TrackerStage[] {
  return [
    { key: 'Requested', label: 'Requested', shortLabel: 'Requested', icon: 'fa-file-circle-check' },
    { key: 'Under Review', label: 'Under Review', shortLabel: 'Review', icon: 'fa-magnifying-glass' },
    { key: 'Approved', label: 'Approved', shortLabel: 'Approved', icon: 'fa-thumbs-up' },
    { key: 'Pickup Scheduled', label: 'Pickup Scheduled', shortLabel: 'Pickup', icon: 'fa-calendar-check' },
    {
      key: 'Picked Up & Verified',
      label: 'Picked Up & Verified',
      shortLabel: 'Verified',
      icon: 'fa-box-open',
    },
    resolutionType === 'Replacement'
      ? {
          key: 'Replacement Dispatched',
          label: 'Replacement Dispatched',
          shortLabel: 'Dispatched',
          icon: 'fa-truck-fast',
        }
      : {
          key: 'Refund Initiated',
          label: 'Refund Initiated',
          shortLabel: 'Refund Sent',
          icon: 'fa-indian-rupee-sign',
        },
    { key: 'Completed', label: 'Completed', shortLabel: 'Completed', icon: 'fa-circle-check' },
  ];
}

function getStageIndex(
  status: ReturnLifecycleStatus,
  stages: TrackerStage[]
): number {
  if (status === 'Rejected') return 2; // Stops at decision stage
  const directIdx = stages.findIndex((s) => s.key === status);
  if (directIdx >= 0) return directIdx;
  if (status === 'Replacement Dispatched' || status === 'Refund Initiated') return 5;
  return 0;
}

function formatShortTimestamp(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function maskAccountNumber(acc?: string): string {
  const clean = (acc || '').replace(/\s+/g, '');
  if (clean.length <= 4) return clean;
  return `${'•'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

export const ReturnStatusTracker: React.FC<Props> = ({
  request,
  compact = false,
  onRaiseDispute,
}) => {
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(!compact);
  const [showDisputeForm, setShowDisputeForm] = useState(false);
  const [disputeInput, setDisputeInput] = useState('');
  const [disputeSubmitting, setDisputeSubmitting] = useState(false);
  const [disputeError, setDisputeError] = useState('');

  const currentStatus = normalizeReturnLifecycleStatus(request.status);
  const resolutionType: 'Refund' | 'Replacement' =
    request.resolutionType === 'Replacement' || request.resolution === 'Replace'
      ? 'Replacement'
      : 'Refund';
  const isRejected = currentStatus === 'Rejected';
  const isCompleted = currentStatus === 'Completed';
  const canRaiseDispute =
    Boolean(onRaiseDispute) &&
    isRejected &&
    request.disputeStatus !== 'open' &&
    request.disputeStatus !== 'resolved';

  const handleDisputeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRaiseDispute) return;
    const trimmed = disputeInput.trim();
    if (trimmed.length < 8) {
      setDisputeError('Please explain why you are disputing this decision (min 8 characters).');
      return;
    }
    setDisputeError('');
    setDisputeSubmitting(true);
    try {
      await onRaiseDispute(request, trimmed);
      setShowDisputeForm(false);
      setDisputeInput('');
    } finally {
      setDisputeSubmitting(false);
    }
  };
  const stages = getStagesForResolution(resolutionType);
  const activeIdx = getStageIndex(currentStatus, stages);

  const timelineByStatus = new Map<ReturnLifecycleStatus, { timestamp: string; note?: string }>();
  (request.timeline || []).forEach((ev) => {
    const st = normalizeReturnLifecycleStatus(ev.status);
    timelineByStatus.set(st, { timestamp: ev.timestamp, note: ev.note });
  });

  const evidenceList =
    Array.isArray(request.evidenceImages) && request.evidenceImages.length > 0
      ? request.evidenceImages
      : request.proofPhoto
      ? [request.proofPhoto]
      : [];

  const displayItems =
    Array.isArray(request.selectedItems) && request.selectedItems.length > 0
      ? request.selectedItems
      : (request.items || []).map((it) => ({
          productId: it.product_id,
          productName: it.product_name,
          productImage: it.product_image,
          selectedVariant: it.selectedVariant,
          returnQuantity: it.quantity,
          unitPrice: it.price,
          lineAmount: Number(it.price || 0) * Number(it.quantity || 1),
        }));

  const statusToneClass = isRejected
    ? 'text-rose-700 bg-rose-50 border-rose-200'
    : isCompleted
    ? 'text-[#1B5E20] bg-emerald-50 border-emerald-200'
    : 'text-[#2874F0] bg-blue-50 border-blue-200';

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      {/* Header Row */}
      <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-extrabold text-slate-900">
              {resolutionType === 'Replacement' ? 'Replacement Request' : 'Return & Refund Request'}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="font-mono font-bold text-[#2874F0] tabular-nums">{request.id}</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Submitted {formatShortTimestamp(request.created_at)}
            {' · '}
            <span className="font-mono font-semibold text-slate-700 tabular-nums">
              {formatINR(request.totalAmount)}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`px-2.5 py-1 rounded-md border text-[11px] font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap ${statusToneClass}`}
          >
            <i
              className={`fa-solid ${
                isRejected
                  ? 'fa-circle-xmark'
                  : isCompleted
                  ? 'fa-circle-check'
                  : 'fa-rotate-left'
              }`}
            ></i>
            <span>{currentStatus}</span>
          </span>
          {compact && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="px-2.5 py-1 rounded-md text-[11px] font-bold text-[#2874F0] hover:bg-blue-50 transition whitespace-nowrap"
            >
              {expanded ? 'Hide Tracker' : 'Track Status'}
            </button>
          )}
        </div>
      </div>

      {/* Rejected Reason Alert & Customer Dispute Escalation */}
      {isRejected && (
        <div className="px-4 py-3 bg-rose-50 border-b border-rose-200 text-xs text-rose-900 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <i className="fa-solid fa-triangle-exclamation text-rose-600 mt-0.5 shrink-0"></i>
              <div>
                <p className="font-extrabold">
                  {request.disputeStatus === 'resolved'
                    ? 'Dispute Closed — Request Rejected'
                    : request.sellerDecision === 'rejected'
                    ? 'Rejected by Seller'
                    : 'Request Rejected'}
                </p>
                <p className="text-[11px] text-rose-800 mt-0.5 leading-relaxed">
                  {request.adminResolutionNote ||
                    request.rejectionReason ||
                    request.sellerNote ||
                    'Your request could not be approved after verification.'}
                </p>
              </div>
            </div>
            {canRaiseDispute && !showDisputeForm && (
              <button
                type="button"
                onClick={() => setShowDisputeForm(true)}
                className="px-3 py-1.5 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-[11px] font-extrabold transition shrink-0 whitespace-nowrap"
              >
                <i className="fa-solid fa-gavel mr-1"></i>
                Dispute with Admin
              </button>
            )}
          </div>

          {canRaiseDispute && showDisputeForm && (
            <form
              onSubmit={handleDisputeSubmit}
              className="bg-white rounded-lg border border-rose-200 p-3 space-y-2"
            >
              <label className="block text-[11px] font-extrabold text-slate-800">
                Explain why you disagree with this rejection (escalates directly to Smart Basket Admin)
              </label>
              <textarea
                rows={2}
                value={disputeInput}
                onChange={(e) => setDisputeInput(e.target.value)}
                placeholder="e.g., Item arrived broken inside sealed box; please review uploaded unboxing photos."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#2874F0]"
              />
              {disputeError && <p className="text-[11px] font-bold text-rose-600">{disputeError}</p>}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowDisputeForm(false);
                    setDisputeError('');
                  }}
                  className="px-3 py-1.5 rounded-lg text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={disputeSubmitting}
                  className="px-3.5 py-1.5 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-[11px] font-extrabold disabled:opacity-60"
                >
                  {disputeSubmitting ? 'Submitting...' : 'Submit Dispute to Admin'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Open or Resolved Admin Dispute Banner */}
      {request.disputeStatus === 'open' && (
        <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-950 flex items-start gap-2.5">
          <i className="fa-solid fa-scale-balanced text-amber-600 mt-0.5 shrink-0"></i>
          <div>
            <p className="font-extrabold">Dispute Escalated — Under Smart Basket Admin Review</p>
            {request.disputeReason && (
              <p className="text-[11px] text-amber-900 mt-0.5">Your note: {request.disputeReason}</p>
            )}
          </div>
        </div>
      )}

      {request.disputeStatus === 'resolved' && !isRejected && request.adminResolutionNote && (
        <div className="px-4 py-2.5 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-950 flex items-start gap-2.5">
          <i className="fa-solid fa-circle-check text-emerald-600 mt-0.5 shrink-0"></i>
          <div>
            <p className="font-extrabold">Admin Dispute Resolution: Approved</p>
            <p className="text-[11px] text-emerald-900 mt-0.5">{request.adminResolutionNote}</p>
          </div>
        </div>
      )}

      {/* Horizontal / Scrollable Real-Time 7-Step Lifecycle Stepper */}
      {expanded && (
        <div className="p-4 space-y-4">
          <div className="overflow-x-auto pb-1">
            <div className="relative grid grid-cols-7 min-w-[520px] items-start">
              {/* Background progress track */}
              <div className="absolute left-[7%] right-[7%] top-3.5 h-1 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isRejected
                      ? 'bg-rose-500'
                      : isCompleted
                      ? 'bg-[#2E7D32]'
                      : 'bg-[#2874F0]'
                  }`}
                  style={{
                    width: `${Math.min(100, Math.round((activeIdx / (stages.length - 1)) * 100))}%`,
                  }}
                />
              </div>

              {stages.map((stage, idx) => {
                const isRejectStage = isRejected && idx === 2;
                const isDone = !isRejected && idx <= activeIdx;
                const isBeforeReject = isRejected && idx < 2;
                const isCurrent = idx === activeIdx;
                const stageEvent = isRejectStage
                  ? timelineByStatus.get('Rejected')
                  : timelineByStatus.get(stage.key);

                const circleClass = isRejectStage
                  ? 'bg-rose-600 text-white ring-4 ring-rose-100'
                  : isDone || isBeforeReject
                  ? isCompleted && idx === stages.length - 1
                    ? 'bg-[#2E7D32] text-white'
                    : 'bg-[#2874F0] text-white'
                  : 'bg-slate-200 text-slate-400';

                return (
                  <div
                    key={stage.key}
                    className="relative z-10 flex flex-col items-center text-center px-1"
                  >
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] transition ${circleClass} ${
                        isCurrent && !isRejectStage
                          ? isCompleted
                            ? 'ring-4 ring-emerald-100'
                            : 'ring-4 ring-blue-100'
                          : ''
                      }`}
                    >
                      <i
                        className={`fa-solid ${
                          isRejectStage ? 'fa-xmark' : stage.icon
                        }`}
                      ></i>
                    </span>
                    <span
                      className={`mt-1.5 text-[10px] leading-tight font-bold ${
                        isRejectStage
                          ? 'text-rose-700'
                          : isDone || isBeforeReject
                          ? isCompleted && idx === stages.length - 1
                            ? 'text-[#1B5E20]'
                            : 'text-slate-900'
                          : 'text-slate-400'
                      }`}
                    >
                      {isRejectStage ? 'Rejected' : stage.shortLabel}
                    </span>
                    {stageEvent?.timestamp && (
                      <span className="text-[9px] font-mono text-slate-400 tabular-nums mt-0.5">
                        {new Date(stageEvent.timestamp).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                        })}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Requested Items Summary */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <p className="text-[11px] font-extrabold text-slate-700">
              Items Included ({displayItems.reduce((s, i) => s + Number(i.returnQuantity || 1), 0)} qty)
            </p>
            <div className="space-y-1.5">
              {displayItems.map((it, idx) => (
                <div
                  key={`${it.productId}-${it.selectedVariant || 'std'}-${idx}`}
                  className="flex items-center gap-2.5 text-xs bg-slate-50 rounded-lg p-2 border border-slate-100"
                >
                  {it.productImage && (
                    <img
                      src={it.productImage}
                      alt={it.productName}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-md object-cover bg-white border border-slate-200 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-slate-900 truncate">{it.productName}</p>
                    <p className="text-[11px] text-slate-500">
                      Qty: <strong className="font-mono tabular-nums">{it.returnQuantity}</strong>
                      {it.selectedVariant ? ` · ${it.selectedVariant}` : ''}
                    </p>
                  </div>
                  <span className="font-mono font-extrabold text-slate-900 tabular-nums shrink-0">
                    {formatINR(it.lineAmount)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Reason, Description & COD Payout Summary */}
          <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 text-xs">
            <div className="space-y-1">
              <p className="text-[11px] font-extrabold text-slate-700">Reason &amp; Details</p>
              <p className="font-bold text-slate-900">{request.reasonCategory || request.reason}</p>
              {request.description && (
                <p className="text-[11px] text-slate-600 leading-relaxed">{request.description}</p>
              )}
            </div>

            {resolutionType === 'Refund' && (
              <div className="space-y-1">
                <p className="text-[11px] font-extrabold text-slate-700">Refund Payout Destination</p>
                {request.isCodOrder && request.codRefundDetails ? (
                  <div className="text-[11px] text-slate-700 space-y-0.5">
                    {request.codRefundDetails.method === 'upi' && (
                      <p>
                        UPI ID:{' '}
                        <strong className="font-mono text-slate-900">
                          {request.codRefundDetails.upiId}
                        </strong>
                      </p>
                    )}
                    {request.codRefundDetails.method === 'bank_transfer' && (
                      <>
                        <p>
                          Bank Transfer ·{' '}
                          <strong className="text-slate-900">
                            {request.codRefundDetails.accountHolderName}
                          </strong>
                        </p>
                        <p className="font-mono text-slate-600 tabular-nums">
                          A/C {maskAccountNumber(request.codRefundDetails.accountNumber)} · IFSC{' '}
                          {request.codRefundDetails.ifscCode}
                        </p>
                      </>
                    )}
                    {request.codRefundDetails.method === 'wallet' && (
                      <p className="font-semibold text-[#2E7D32]">
                        Smart Basket Wallet (Instant credit after verification)
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-600">
                    Original payment method ({request.paymentMethod || 'Online Payment'})
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Reverse Pickup, Replacement Order & Refund Confirmation Strip */}
          {(request.pickupTaskId ||
            request.replacementOrderId ||
            request.refundPayoutReference ||
            request.refundGatewayId) && (
            <div className="grid sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 text-[11px]">
              {request.pickupTaskId && (
                <div className="rounded-lg bg-blue-50/70 border border-blue-100 p-2.5 space-y-0.5">
                  <p className="font-extrabold text-[#2874F0] flex items-center gap-1.5">
                    <i className="fa-solid fa-truck-pickup"></i>
                    <span>Reverse Pickup · {request.pickupTaskId}</span>
                  </p>
                  <p className="text-slate-700">
                    {request.pickupRiderName
                      ? `Agent: ${request.pickupRiderName}${request.pickupRiderPhone ? ` (${request.pickupRiderPhone})` : ''}`
                      : 'Delivery agent assignment in progress'}
                  </p>
                  {request.hubHandoverAt && (
                    <p className="text-[#1B5E20] font-bold">
                      <i className="fa-solid fa-warehouse mr-1"></i>
                      Returned to Seller/Hub ({formatShortTimestamp(request.hubHandoverAt)})
                    </p>
                  )}
                </div>
              )}

              {request.replacementOrderId && (
                <div className="rounded-lg bg-emerald-50/70 border border-emerald-200 p-2.5 space-y-0.5">
                  <p className="font-extrabold text-[#1B5E20] flex items-center gap-1.5">
                    <i className="fa-solid fa-box"></i>
                    <span>Replacement Order</span>
                  </p>
                  <p className="font-mono font-bold text-slate-900">{request.replacementOrderId}</p>
                  {request.replacementDispatchedAt && (
                    <p className="text-slate-600">
                      Dispatched {formatShortTimestamp(request.replacementDispatchedAt)}
                    </p>
                  )}
                </div>
              )}

              {(request.refundGatewayId || request.refundPayoutReference) && (
                <div className="rounded-lg bg-emerald-50/80 border border-emerald-200 p-2.5 space-y-0.5 sm:col-span-2">
                  <p className="font-extrabold text-[#1B5E20] flex items-center gap-1.5">
                    <i className="fa-solid fa-circle-check"></i>
                    <span>
                      Refund Confirmed:{' '}
                      <span className="font-mono tabular-nums">
                        {formatINR(request.refundNetAmount ?? request.totalAmount)}
                      </span>
                    </span>
                  </p>
                  <p className="text-slate-700">
                    Method: <strong>{request.refundMethodUsed || 'Original Payment Method'}</strong>
                    {' · '}Ref:{' '}
                    <span className="font-mono font-bold text-slate-900">
                      {request.refundGatewayId || request.refundPayoutReference}
                    </span>
                  </p>
                  {request.refundDeductionAmount && request.refundDeductionAmount > 0 ? (
                    <p className="text-amber-800">
                      Partial deduction: {formatINR(request.refundDeductionAmount)} (
                      {request.refundDeductionReason || 'Agreed deduction'})
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {/* Supporting Evidence Images */}
          {evidenceList.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-slate-100">
              <p className="text-[11px] font-extrabold text-slate-700">
                Supporting Photos ({evidenceList.length})
              </p>
              <div className="flex flex-wrap gap-2">
                {evidenceList.map((src, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setPreviewImage(src)}
                    className="w-14 h-14 rounded-lg overflow-hidden border border-slate-200 hover:border-[#2874F0] transition shrink-0"
                    title="View evidence photo"
                  >
                    <img
                      src={src}
                      alt={`Evidence ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Seller Counter-Evidence Photos (if uploaded during Seller dispute/rejection) */}
          {Array.isArray(request.sellerCounterEvidenceImages) &&
            request.sellerCounterEvidenceImages.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <p className="text-[11px] font-extrabold text-slate-700">
                  Seller Packaging / Dispatch Proof ({request.sellerCounterEvidenceImages.length})
                </p>
                <div className="flex flex-wrap gap-2">
                  {request.sellerCounterEvidenceImages.map((src, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setPreviewImage(src)}
                      className="w-14 h-14 rounded-lg overflow-hidden border border-amber-200 hover:border-[#2874F0] transition shrink-0"
                      title="View seller counter-evidence photo"
                    >
                      <img
                        src={src}
                        alt={`Seller proof ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}
        </div>
      )}

      {/* Fullscreen Evidence Photo Preview Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="relative max-w-lg w-full bg-white rounded-xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-900">Uploaded Evidence Photo</span>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <img
              src={previewImage}
              alt="Return evidence full preview"
              referrerPolicy="no-referrer"
              className="w-full max-h-[75vh] object-contain bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
};
