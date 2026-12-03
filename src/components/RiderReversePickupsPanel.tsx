import React, { useEffect, useState } from 'react';
import { ReversePickupTask } from '../types';
import {
  subscribeReversePickups,
  updateReversePickupStatus,
} from '../services/returnRequestService';

interface Props {
  riderProfile: {
    id: string;
    name: string;
    phone?: string;
    email?: string;
  };
  onShowModal: (type: 'success' | 'error' | 'info', title: string, message: string) => void;
  onOpenCountChange?: (count: number) => void;
}

async function compressPickupPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 900;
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
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Failed to load image.'));
    reader.readAsDataURL(file);
  });
}

function formatTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const RiderReversePickupsPanel: React.FC<Props> = ({
  riderProfile,
  onShowModal,
  onOpenCountChange,
}) => {
  const [tasks, setTasks] = useState<ReversePickupTask[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [verificationNote, setVerificationNote] = useState('');
  const [proofPhoto, setProofPhoto] = useState<string>('');
  const [hubNote, setHubNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeReversePickups(
      {
        role: 'rider',
        riderId: riderProfile.id,
        riderEmail: riderProfile.email,
        riderPhone: riderProfile.phone,
      },
      (list) => {
        setTasks(list);
        const openCount = list.filter(
          (t) => t.status === 'Scheduled' || t.status === 'Picked Up'
        ).length;
        onOpenCountChange?.(openCount);
      }
    );
    return unsub;
  }, [riderProfile.id, riderProfile.email, riderProfile.phone]);

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressPickupPhoto(file);
      setProofPhoto(compressed);
    } catch {
      onShowModal('error', 'Photo Error', 'Could not read the verification photo.');
    } finally {
      e.target.value = '';
    }
  };

  const handleMarkPickedUp = async (task: ReversePickupTask) => {
    if (verificationNote.trim().length < 3) {
      onShowModal(
        'error',
        'Verification Note Required',
        'Please enter a short item inspection note before marking as Picked Up.'
      );
      return;
    }

    setBusyId(task.id);
    try {
      const res = await updateReversePickupStatus({
        pickupTask: task,
        nextStatus: 'Picked Up',
        riderId: riderProfile.id,
        riderName: riderProfile.name,
        riderPhone: riderProfile.phone,
        riderEmail: riderProfile.email,
        verificationNote,
        proofPhoto: proofPhoto || undefined,
      });
      if (!res.success) {
        onShowModal('error', 'Update Failed', res.message);
        return;
      }
      setActiveTaskId(null);
      setVerificationNote('');
      setProofPhoto('');
      onShowModal('success', 'Picked Up & Verified', res.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleHandoverToHub = async (task: ReversePickupTask) => {
    setBusyId(task.id);
    try {
      const res = await updateReversePickupStatus({
        pickupTask: task,
        nextStatus: 'Returned to Seller/Hub',
        riderId: riderProfile.id,
        riderName: riderProfile.name,
        riderPhone: riderProfile.phone,
        riderEmail: riderProfile.email,
        verificationNote: hubNote.trim() || 'Item handed over cleanly to Seller / Smart Basket Hub.',
      });
      if (!res.success) {
        onShowModal('error', 'Handover Failed', res.message);
        return;
      }
      setHubNote('');
      setActiveTaskId(null);
      onShowModal('success', 'Returned to Seller / Hub', res.message);
    } finally {
      setBusyId(null);
    }
  };

  if (tasks.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
        <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto mb-3 text-lg">
          <i className="fa-solid fa-truck-pickup"></i>
        </div>
        <p className="text-sm font-extrabold text-slate-900">No Reverse Pickups Assigned</p>
        <p className="text-xs text-slate-500 mt-1">
          When a return or replacement is approved, its reverse pickup task will appear here automatically.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {tasks.map((task) => {
        const isScheduled = task.status === 'Scheduled';
        const isPickedUp = task.status === 'Picked Up';
        const isReturned = task.status === 'Returned to Seller/Hub';
        const isExpanded = activeTaskId === task.id;

        return (
          <div
            key={task.id}
            className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs"
          >
            {/* Header */}
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono font-extrabold text-[#2874F0]">{task.id}</span>
                  <span className="text-slate-300">·</span>
                  <span className="font-bold text-slate-800">Order #{task.orderId}</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {task.resolutionType} Pickup · Scheduled {formatTime(task.scheduledAt)}
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold border whitespace-nowrap ${
                  isReturned
                    ? 'bg-emerald-50 text-[#1B5E20] border-emerald-200'
                    : isPickedUp
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-blue-50 text-[#2874F0] border-blue-200'
                }`}
              >
                {task.status}
              </span>
            </div>

            <div className="p-4 space-y-3">
              {/* Customer Address & Contact */}
              <div className="rounded-lg bg-blue-50/60 border border-blue-100 p-3 flex items-start justify-between gap-3">
                <div className="text-xs space-y-0.5 min-w-0">
                  <p className="font-extrabold text-slate-900">
                    <i className="fa-solid fa-location-dot text-[#2874F0] mr-1.5"></i>
                    {task.customerName}
                  </p>
                  <p className="text-slate-700 leading-relaxed">
                    {task.pickupAddress}
                    {task.pincode ? ` - ${task.pincode}` : ''}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Return reason: <strong className="text-slate-800">{task.returnReason}</strong>
                  </p>
                </div>
                {task.customerPhone && (
                  <a
                    href={`tel:${task.customerPhone}`}
                    className="w-10 h-10 rounded-lg bg-[#2874F0] text-white flex items-center justify-center shrink-0 hover:bg-blue-700 transition"
                    title="Call customer"
                  >
                    <i className="fa-solid fa-phone text-sm"></i>
                  </a>
                )}
              </div>

              {/* Items to Verify & Collect */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wide">
                  Items to Collect ({task.items.reduce((s, i) => s + i.returnQuantity, 0)} qty)
                </p>
                {task.items.map((item, idx) => (
                  <div
                    key={`${item.productId}-${idx}`}
                    className="flex items-center gap-2.5 p-2 rounded-lg bg-slate-50 border border-slate-100 text-xs"
                  >
                    {item.productImage && (
                      <img
                        src={item.productImage}
                        alt={item.productName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-md object-cover bg-white border border-slate-200 shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-slate-900 truncate">{item.productName}</p>
                      <p className="text-[11px] text-slate-500">
                        Qty: <strong className="font-mono text-slate-900">{item.returnQuantity}</strong>
                        {item.selectedVariant ? ` · ${item.selectedVariant}` : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Existing Pickup Verification Notes */}
              {task.pickupVerificationNote && (
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-700 space-y-1">
                  <p className="font-extrabold text-slate-900">
                    <i className="fa-solid fa-clipboard-check text-[#2E7D32] mr-1"></i>
                    Pickup Verification ({formatTime(task.pickedUpAt)})
                  </p>
                  <p>{task.pickupVerificationNote}</p>
                  {task.pickupProofPhoto && (
                    <img
                      src={task.pickupProofPhoto}
                      alt="Pickup proof"
                      className="w-16 h-16 rounded-md object-cover border border-slate-200 mt-1"
                    />
                  )}
                </div>
              )}

              {isReturned && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 text-[11px] text-[#1B5E20] font-bold">
                  <i className="fa-solid fa-circle-check mr-1.5"></i>
                  Handed over to Seller/Hub ({formatTime(task.returnedToHubAt)}) — Refund/Replacement unlocked.
                </div>
              )}

              {/* Step 1 Action: Mark Picked Up (with verification note & photo) */}
              {isScheduled && !isExpanded && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTaskId(task.id);
                    setVerificationNote('');
                    setProofPhoto('');
                  }}
                  className="w-full py-2.5 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-extrabold transition"
                >
                  <i className="fa-solid fa-box-open mr-1.5"></i>
                  Verify &amp; Mark Picked Up
                </button>
              )}

              {isScheduled && isExpanded && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2.5">
                  <label className="block text-[11px] font-extrabold text-slate-800">
                    Doorstep Quality Verification Note *
                  </label>
                  <textarea
                    rows={2}
                    value={verificationNote}
                    onChange={(e) => setVerificationNote(e.target.value)}
                    placeholder="e.g., Verified product matches order, original tags intact, minor outer box dent."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#2874F0]"
                  />

                  <div className="flex items-center justify-between gap-2">
                    <label className="cursor-pointer px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-[#2874F0] text-[11px] font-bold text-[#2874F0] inline-flex items-center gap-1.5">
                      <i className="fa-solid fa-camera"></i>
                      <span>{proofPhoto ? 'Change Pickup Photo' : 'Add Pickup Photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handlePhotoSelect}
                        className="hidden"
                      />
                    </label>
                    {proofPhoto && (
                      <img
                        src={proofPhoto}
                        alt="Pickup preview"
                        className="w-11 h-11 rounded-md object-cover border border-slate-300"
                      />
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setActiveTaskId(null)}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busyId === task.id}
                      onClick={() => handleMarkPickedUp(task)}
                      className="px-4 py-2 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-extrabold disabled:opacity-60"
                    >
                      {busyId === task.id ? 'Updating...' : 'Confirm Picked Up'}
                    </button>
                  </div>
                </div>
              )}

              {/* Step 2 Action: Mark Returned to Seller / Hub */}
              {isPickedUp && !isExpanded && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTaskId(task.id);
                    setHubNote('');
                  }}
                  className="w-full py-2.5 rounded-lg bg-[#FFE500] hover:bg-yellow-400 text-slate-950 text-xs font-extrabold transition"
                >
                  <i className="fa-solid fa-warehouse mr-1.5"></i>
                  Mark Returned to Seller / Hub (Unlock Refund)
                </button>
              )}

              {isPickedUp && isExpanded && (
                <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3 space-y-2.5">
                  <label className="block text-[11px] font-extrabold text-slate-800">
                    Seller / Hub Handover Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={hubNote}
                    onChange={(e) => setHubNote(e.target.value)}
                    placeholder="e.g., Received by Dispatch Hub supervisor."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#2874F0]"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTaskId(null)}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busyId === task.id}
                      onClick={() => handleHandoverToHub(task)}
                      className="px-4 py-2 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 text-white text-xs font-extrabold disabled:opacity-60"
                    >
                      {busyId === task.id ? 'Saving...' : 'Confirm Hub Handover'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
