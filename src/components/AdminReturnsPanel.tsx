import React, { useEffect, useMemo, useState } from 'react';
import {
  Category,
  DeliveryBoy,
  GlobalReturnPolicyConfig,
  Order,
  Product,
  ReturnAuditLogEntry,
  ReturnPolicyType,
  ReturnRequest,
  ReversePickupTask,
  formatINR,
} from '../types';
import {
  getGlobalReturnPolicyLocal,
  normalizeReturnLifecycleStatus,
  resolveProductReturnPolicy,
  saveGlobalReturnPolicyFirestore,
  subscribeGlobalReturnPolicy,
} from '../services/returnPolicyService';
import {
  AdminReturnDecisionAction,
  assignRiderToReversePickup,
  buildRefundIdempotencyKey,
  createReversePickupTaskForReturn,
  dispatchReplacementOrder,
  hasCompletedRefundLock,
  isReturnVerifiedForRefund,
  markReplacementCompleted,
  processReturnRefund,
  recordReturnedInventoryQc,
  submitAdminReturnDecision,
  subscribeAllReturnRequests,
  subscribeReturnAuditLogs,
  subscribeReversePickups,
} from '../services/returnRequestService';
import {
  saveCategoryFirestore,
  saveProductFirestore,
} from '../services/firestoreService';

interface Props {
  adminEmail: string;
  adminDisplayName?: string;
  orders: Order[];
  products: Product[];
  categories: Category[];
  deliveryBoys: DeliveryBoy[];
  onRefresh?: () => void;
  onShowModal: (type: 'success' | 'error' | 'info', title: string, message: string) => void;
  onBadgeCountChange?: (count: number) => void;
}

type AdminReturnsSubTab = 'requests' | 'policies' | 'audit';
type RequestFilter =
  | 'all'
  | 'pending'
  | 'disputes'
  | 'pickup'
  | 'ready'
  | 'completed'
  | 'rejected';

const POLICY_OPTIONS: { value: ReturnPolicyType; label: string }[] = [
  { value: 'RETURN_AND_REPLACEMENT', label: 'Return & Replacement' },
  { value: 'RETURN_AND_REFUND', label: 'Return & Refund Only' },
  { value: 'REPLACEMENT_ONLY', label: 'Replacement Only' },
  { value: 'NON_RETURNABLE', label: 'Non-Returnable' },
];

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

export const AdminReturnsPanel: React.FC<Props> = ({
  adminEmail,
  adminDisplayName,
  orders,
  products,
  categories,
  deliveryBoys,
  onRefresh,
  onShowModal,
  onBadgeCountChange,
}) => {
  const adminActor = (adminDisplayName || adminEmail || 'Admin').trim();

  const [subTab, setSubTab] = useState<AdminReturnsSubTab>('requests');
  const [requests, setRequests] = useState<ReturnRequest[]>([]);
  const [pickups, setPickups] = useState<ReversePickupTask[]>([]);
  const [auditLogs, setAuditLogs] = useState<ReturnAuditLogEntry[]>([]);
  const [filter, setFilter] = useState<RequestFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);

  // Per-card action state
  const [expandedActionCard, setExpandedActionCard] = useState<{
    id: string;
    panel: 'decision' | 'refund' | 'replacement' | 'qc';
  } | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [deductionInput, setDeductionInput] = useState('0');
  const [deductionReason, setDeductionReason] = useState('');
  const [codPayoutRef, setCodPayoutRef] = useState('');
  const [allowOverride, setAllowOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [qcCondition, setQcCondition] = useState<'restockable' | 'damaged'>('restockable');
  const [qcNote, setQcNote] = useState('');
  const [dispatchNote, setDispatchNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Policy configuration state
  const [globalPolicy, setGlobalPolicy] = useState<GlobalReturnPolicyConfig>(() =>
    getGlobalReturnPolicyLocal()
  );
  const [savingGlobal, setSavingGlobal] = useState(false);
  const [categoryDrafts, setCategoryDrafts] = useState<
    Record<number, { policyType: ReturnPolicyType; windowDays: number }>
  >({});
  const [savingCatId, setSavingCatId] = useState<number | null>(null);
  const [productSearch, setProductSearch] = useState('');
  const [productDrafts, setProductDrafts] = useState<
    Record<number, { policyType: ReturnPolicyType | ''; windowDays: string }>
  >({});
  const [savingProdId, setSavingProdId] = useState<number | null>(null);

  useEffect(() => {
    const unsubReqs = subscribeAllReturnRequests((list) => {
      setRequests(list);
      const actionable = list.filter((r) => {
        const st = normalizeReturnLifecycleStatus(r.status);
        return (
          r.disputeStatus === 'open' ||
          st === 'Requested' ||
          st === 'Under Review' ||
          st === 'Picked Up & Verified'
        );
      }).length;
      onBadgeCountChange?.(actionable);
    });
    const unsubPickups = subscribeReversePickups({ role: 'admin' }, setPickups);
    const unsubAudit = subscribeReturnAuditLogs(setAuditLogs);
    const unsubPolicy = subscribeGlobalReturnPolicy(setGlobalPolicy);

    return () => {
      unsubReqs();
      unsubPickups();
      unsubAudit();
      unsubPolicy();
    };
  }, []);

  const pickupByReqId = useMemo(() => {
    const m = new Map<string, ReversePickupTask>();
    pickups.forEach((p) => m.set(p.returnRequestId, p));
    return m;
  }, [pickups]);

  const orderById = useMemo(() => {
    const m = new Map<number, Order>();
    orders.forEach((o) => m.set(o.id, o));
    return m;
  }, [orders]);

  const activeRiders = useMemo(
    () => deliveryBoys.filter((r) => r.status === 'active'),
    [deliveryBoys]
  );

  const stats = useMemo(() => {
    let openDisputes = 0;
    let readyToProcess = 0;
    let totalRefundedInr = 0;
    let pendingReview = 0;
    requests.forEach((r) => {
      const st = normalizeReturnLifecycleStatus(r.status);
      if (r.disputeStatus === 'open') openDisputes += 1;
      if (st === 'Requested' || st === 'Under Review') pendingReview += 1;
      if (st === 'Picked Up & Verified' || st === 'Refund Initiated') readyToProcess += 1;
      if (st === 'Completed' && r.resolutionType === 'Refund') {
        totalRefundedInr += Number(r.refundNetAmount ?? r.totalAmount ?? 0);
      }
    });
    return {
      total: requests.length,
      openDisputes,
      pendingReview,
      readyToProcess,
      totalRefundedInr,
    };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return requests.filter((r) => {
      const st = normalizeReturnLifecycleStatus(r.status);
      if (filter === 'pending' && st !== 'Requested' && st !== 'Under Review') return false;
      if (filter === 'disputes' && r.disputeStatus !== 'open' && r.disputeStatus !== 'resolved') {
        return false;
      }
      if (filter === 'pickup' && st !== 'Approved' && st !== 'Pickup Scheduled') return false;
      if (
        filter === 'ready' &&
        st !== 'Picked Up & Verified' &&
        st !== 'Refund Initiated' &&
        st !== 'Replacement Dispatched'
      ) {
        return false;
      }
      if (filter === 'completed' && st !== 'Completed') return false;
      if (filter === 'rejected' && st !== 'Rejected') return false;

      if (!q) return true;
      const itemsText = (r.selectedItems || []).map((i) => i.productName).join(' ');
      return (
        r.id.toLowerCase().includes(q) ||
        String(r.orderId).includes(q) ||
        (r.customerName || '').toLowerCase().includes(q) ||
        (r.customerPhone || '').toLowerCase().includes(q) ||
        itemsText.toLowerCase().includes(q)
      );
    });
  }, [requests, filter, searchTerm]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (e) =>
        e.returnRequestId.toLowerCase().includes(q) ||
        String(e.orderId).includes(q) ||
        e.actor.toLowerCase().includes(q) ||
        e.action.toLowerCase().includes(q) ||
        (e.notes || '').toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    const list = q
      ? products.filter((p) => p.name.toLowerCase().includes(q) || String(p.id).includes(q))
      : products;
    return list.slice(0, 40);
  }, [products, productSearch]);

  const openPanel = (req: ReturnRequest, panel: 'decision' | 'refund' | 'replacement' | 'qc') => {
    setExpandedActionCard({ id: req.id, panel });
    setDecisionNote('');
    setDeductionInput('0');
    setDeductionReason('');
    setCodPayoutRef('');
    setAllowOverride(false);
    setOverrideReason('');
    setQcCondition(req.inventoryCondition === 'damaged' ? 'damaged' : 'restockable');
    setQcNote(req.qcNote || '');
    setDispatchNote('');
  };

  const handleAdminDecision = async (req: ReturnRequest, action: AdminReturnDecisionAction) => {
    if (decisionNote.trim().length < 5) {
      onShowModal('error', 'Admin Note Required', 'Please enter a decision note (min 5 characters) for the audit log.');
      return;
    }
    setBusyId(req.id);
    try {
      const res = await submitAdminReturnDecision({
        request: req,
        adminActor,
        action,
        adminNote: decisionNote,
        autoSchedulePickup: true,
      });
      if (!res.success) {
        onShowModal('error', 'Action Failed', res.message);
        return;
      }
      setExpandedActionCard(null);
      onShowModal('success', 'Decision Recorded', res.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleSchedulePickupManual = async (req: ReturnRequest) => {
    setBusyId(req.id);
    try {
      const res = await createReversePickupTaskForReturn({
        request: req,
        actor: adminActor,
        actorRole: 'admin',
      });
      onShowModal(res.success ? 'success' : 'error', 'Reverse Pickup', res.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleAssignRider = async (req: ReturnRequest, riderId: string) => {
    const rider = deliveryBoys.find((r) => r.id === riderId || r.uid === riderId);
    if (!rider) return;
    let pickup = pickupByReqId.get(req.id);
    setBusyId(req.id);
    try {
      if (!pickup) {
        const created = await createReversePickupTaskForReturn({
          request: req,
          actor: adminActor,
          actorRole: 'admin',
          rider: { id: rider.id, name: rider.name, phone: rider.phone, email: rider.email },
        });
        onShowModal(created.success ? 'success' : 'error', 'Pickup Assigned', created.message);
        return;
      }
      const res = await assignRiderToReversePickup({
        pickupTask: pickup,
        request: req,
        rider: { id: rider.id, name: rider.name, phone: rider.phone, email: rider.email },
        actor: adminActor,
      });
      onShowModal(res.success ? 'success' : 'error', 'Rider Assigned', res.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveQc = async (req: ReturnRequest) => {
    setBusyId(req.id);
    try {
      const res = await recordReturnedInventoryQc({
        request: req,
        adminActor,
        condition: qcCondition,
        qcNote,
        restockNow: qcCondition === 'restockable',
      });
      if (res.success) {
        setExpandedActionCard(null);
        onRefresh?.();
      }
      onShowModal(res.success ? 'success' : 'error', 'Inventory QC Updated', res.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleProcessRefund = async (req: ReturnRequest) => {
    setBusyId(req.id);
    try {
      const parentOrder = orderById.get(req.orderId);
      const deductionVal = Math.max(0, Number(deductionInput) || 0);
      const res = await processReturnRefund({
        request: req,
        parentOrder,
        adminActor,
        deductionAmount: deductionVal,
        deductionReason,
        codPayoutReference: codPayoutRef,
        allowAdminOverride: allowOverride,
        overrideReason,
      });
      if (!res.success) {
        onShowModal('error', 'Refund Guardrail Blocked', res.message);
        return;
      }
      setExpandedActionCard(null);
      onRefresh?.();
      onShowModal('success', 'Refund Completed', res.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDispatchReplacement = async (req: ReturnRequest) => {
    setBusyId(req.id);
    try {
      const res = await dispatchReplacementOrder({
        request: req,
        products,
        adminActor,
        dispatchNote,
        allowAdminOverride: allowOverride,
        overrideReason,
      });
      if (!res.success) {
        onShowModal('error', 'Replacement Blocked', res.message);
        return;
      }
      setExpandedActionCard(null);
      onRefresh?.();
      onShowModal('success', 'Replacement Dispatched', res.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleCompleteReplacement = async (req: ReturnRequest) => {
    setBusyId(req.id);
    try {
      const res = await markReplacementCompleted({
        request: req,
        adminActor,
      });
      onShowModal(res.success ? 'success' : 'error', 'Replacement Status', res.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveGlobalPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGlobal(true);
    try {
      const res = await saveGlobalReturnPolicyFirestore(globalPolicy, adminEmail);
      onShowModal(res.success ? 'success' : 'error', 'Global Return Policy', res.message);
    } finally {
      setSavingGlobal(false);
    }
  };

  const handleSaveCategoryPolicy = async (cat: Category) => {
    const draft = categoryDrafts[cat.id];
    const policyType = draft?.policyType || cat.returnPolicyType || 'RETURN_AND_REPLACEMENT';
    const windowDays =
      policyType === 'NON_RETURNABLE'
        ? 0
        : Math.max(0, Math.min(90, Math.floor(Number(draft?.windowDays ?? cat.returnWindowDays ?? 7))));

    setSavingCatId(cat.id);
    try {
      const res = await saveCategoryFirestore({
        id: cat.id,
        docId: cat.docId,
        name: cat.name,
        image: cat.image,
        parentCategoryId: cat.parentCategoryId,
        isActive: cat.isActive,
        returnPolicyType: policyType,
        returnWindowDays: windowDays,
      });
      if (res.success) onRefresh?.();
      onShowModal(res.success ? 'success' : 'error', `${cat.name} Policy`, res.message);
    } finally {
      setSavingCatId(null);
    }
  };

  const handleSaveProductPolicy = async (prod: Product) => {
    const draft = productDrafts[prod.id];
    const policyType = draft ? draft.policyType : prod.returnPolicyType || '';
    const rawWindow = draft ? draft.windowDays : prod.returnWindowDays !== undefined ? String(prod.returnWindowDays) : '';
    const parsedWindow =
      policyType === 'NON_RETURNABLE'
        ? 0
        : rawWindow.trim() !== ''
        ? Math.max(0, Math.min(90, Math.floor(Number(rawWindow))))
        : undefined;

    setSavingProdId(prod.id);
    try {
      const res = await saveProductFirestore({
        id: prod.id,
        docId: prod.docId,
        cat_id: prod.cat_id,
        name: prod.name,
        description: prod.description,
        price: prod.price,
        mrp: prod.mrp,
        rating: prod.rating,
        reviews: prod.reviews,
        stock: prod.stock,
        image: prod.image,
        images: prod.images,
        variants: prod.variants,
        highlights: prod.highlights,
        created_at: prod.created_at,
        sellerId: prod.sellerId,
        sellerEmail: prod.sellerEmail,
        sellerName: prod.sellerName,
        returnPolicyType: policyType || undefined,
        returnWindowDays: parsedWindow,
      });
      if (res.success) onRefresh?.();
      onShowModal(res.success ? 'success' : 'error', 'Product Return Policy', res.message);
    } finally {
      setSavingProdId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Master Header & Sub-Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <i className="fa-solid fa-rotate-left text-[#2874F0]"></i>
            <span>Returns, Refunds &amp; Disputes Control Center</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Master oversight across all sellers, reverse pickups, disputes, returned inventory QC, replacements, and guardrailed refunds.
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl shrink-0">
          {(
            [
              ['requests', 'Requests & Disputes', 'fa-list-check'],
              ['policies', 'Policy Rules', 'fa-sliders'],
              ['audit', `Audit Log (${auditLogs.length})`, 'fa-clock-rotate-left'],
            ] as [AdminReturnsSubTab, string, string][]
          ).map(([key, label, icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-2 rounded-lg text-xs font-extrabold transition flex items-center gap-1.5 whitespace-nowrap ${
                subTab === key
                  ? 'bg-[#2874F0] text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <i className={`fa-solid ${icon}`}></i>
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ==================================================================== */}
      {/* SUB-TAB 1: REQUESTS, DISPUTES, PICKUPS, QC, REFUNDS & REPLACEMENTS   */}
      {/* ==================================================================== */}
      {subTab === 'requests' && (
        <div className="space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-bold text-slate-500">All Requests</p>
              <p className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                {stats.total}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-bold text-slate-500">Open Seller-Customer Disputes</p>
              <p className="text-2xl font-extrabold font-mono tabular-nums text-rose-600 mt-1">
                {stats.openDisputes}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-bold text-slate-500">Verified &amp; Ready to Settle</p>
              <p className="text-2xl font-extrabold font-mono tabular-nums text-[#2874F0] mt-1">
                {stats.readyToProcess}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-bold text-slate-500">Completed Refunds</p>
              <p className="text-2xl font-extrabold font-mono tabular-nums text-[#2E7D32] mt-1">
                {formatINR(stats.totalRefundedInr)}
              </p>
            </div>
          </div>

          {/* Filters & Search */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  ['all', `All (${requests.length})`],
                  ['disputes', `Disputes (${stats.openDisputes})`],
                  ['pending', `Pending (${stats.pendingReview})`],
                  ['pickup', 'Pickup Scheduled'],
                  ['ready', `Ready to Refund/Replace (${stats.readyToProcess})`],
                  ['completed', 'Completed'],
                  ['rejected', 'Rejected'],
                ] as [RequestFilter, string][]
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

            <div className="relative w-full md:w-64 shrink-0">
              <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search ID, order #, customer..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-[#2874F0]"
              />
            </div>
          </div>

          {/* Requests Feed */}
          {filteredRequests.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
              <p className="text-sm font-extrabold text-slate-900">No Matching Return Requests</p>
              <p className="text-xs text-slate-500 mt-1">
                Try switching filters or wait for customer return/replacement requests to arrive.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredRequests.map((req) => {
                const st = normalizeReturnLifecycleStatus(req.status);
                const pickup = pickupByReqId.get(req.id);
                const parentOrder = orderById.get(req.orderId);
                const verifiedForSettlement = isReturnVerifiedForRefund(req);
                const alreadyRefunded = hasCompletedRefundLock(req);
                const lockKey = buildRefundIdempotencyKey(req);
                const isCardExpanded = expandedActionCard?.id === req.id;
                const activePanel = isCardExpanded ? expandedActionCard.panel : null;
                const evidence =
                  Array.isArray(req.evidenceImages) && req.evidenceImages.length > 0
                    ? req.evidenceImages
                    : req.proofPhoto
                    ? [req.proofPhoto]
                    : [];
                const deductionVal = Math.max(0, Number(deductionInput) || 0);
                const previewNetRefund = Math.max(
                  0,
                  Math.round((Number(req.totalAmount || 0) - deductionVal) * 100) / 100
                );

                return (
                  <div
                    key={req.id}
                    className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs"
                  >
                    {/* Header */}
                    <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-extrabold text-[#2874F0]">{req.id}</span>
                          <span className="text-slate-300">·</span>
                          <span className="font-bold text-slate-800">Order #{req.orderId}</span>
                          <span className="text-slate-300">·</span>
                          <span className="font-extrabold text-slate-900">
                            {req.resolutionType === 'Replacement' ? 'Replacement' : 'Refund'}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-bold text-slate-600">
                            {req.isCodOrder ? 'COD Order' : `Online (${req.paymentMethod || 'Razorpay'})`}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Customer: <strong className="text-slate-800">{req.customerName}</strong> ({req.customerPhone}) · {formatDateTime(req.created_at)}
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
                              : req.disputeStatus === 'open'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-blue-50 text-[#2874F0] border-blue-200'
                          }`}
                        >
                          {st}
                        </span>
                      </div>
                    </div>

                    {/* Open Dispute Alert */}
                    {req.disputeStatus === 'open' && (
                      <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-extrabold">
                            <i className="fa-solid fa-gavel text-amber-600 mr-1.5"></i>
                            OPEN SELLER-CUSTOMER DISPUTE — Admin Final Resolution Required
                          </p>
                          <p className="text-[11px] text-amber-900 mt-0.5">
                            Customer dispute reason: {req.disputeReason}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openPanel(req, 'decision')}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold"
                        >
                          Resolve Dispute
                        </button>
                      </div>
                    )}

                    {/* Body */}
                    <div className="p-4 space-y-4">
                      {/* Items */}
                      <div className="grid sm:grid-cols-2 gap-2">
                        {(req.selectedItems || []).map((it, idx) => (
                          <div
                            key={`${it.productId}-${idx}`}
                            className="flex items-center gap-2.5 p-2 rounded-lg bg-slate-50 border border-slate-100 text-xs"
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
                                Qty <strong className="font-mono text-slate-900">{it.returnQuantity}</strong>/{it.orderedQuantity}
                                {it.sellerName ? ` · Seller: ${it.sellerName}` : ''}
                              </p>
                            </div>
                            <span className="font-mono font-extrabold text-slate-900 tabular-nums">
                              {formatINR(it.lineAmount)}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* 3-Column Evidence, Seller & Reverse Pickup Grid */}
                      <div className="grid lg:grid-cols-3 gap-3 text-xs">
                        {/* Customer Side */}
                        <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
                          <p className="text-[11px] font-extrabold text-slate-600 uppercase">
                            Customer Claim
                          </p>
                          <p className="font-bold text-slate-900">{req.reasonCategory || req.reason}</p>
                          {req.description && <p className="text-[11px] text-slate-600">{req.description}</p>}
                          {req.isCodOrder && req.codRefundDetails && (
                            <p className="text-[11px] text-[#2874F0] font-semibold pt-1 border-t border-slate-100">
                              COD Payout:{' '}
                              {req.codRefundDetails.method === 'wallet'
                                ? 'Smart Basket Wallet'
                                : req.codRefundDetails.method === 'upi'
                                ? `UPI (${req.codRefundDetails.upiId})`
                                : `Bank (${req.codRefundDetails.accountHolderName} · ${req.codRefundDetails.ifscCode})`}
                            </p>
                          )}
                          {evidence.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {evidence.map((src, i) => (
                                <button
                                  key={i}
                                  type="button"
                                  onClick={() => setPreviewPhoto(src)}
                                  className="w-11 h-11 rounded-md overflow-hidden border border-slate-200"
                                >
                                  <img
                                    src={src}
                                    alt={`Customer proof ${i + 1}`}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Seller Side */}
                        <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
                          <p className="text-[11px] font-extrabold text-slate-600 uppercase">
                            Seller Response
                          </p>
                          <p className="font-bold text-slate-900 capitalize">
                            Decision: {req.sellerDecision || 'pending'}
                          </p>
                          {req.sellerNote ? (
                            <p className="text-[11px] text-slate-600">{req.sellerNote}</p>
                          ) : (
                            <p className="text-[11px] text-slate-400 italic">Awaiting seller response.</p>
                          )}
                          {Array.isArray(req.sellerCounterEvidenceImages) &&
                            req.sellerCounterEvidenceImages.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {req.sellerCounterEvidenceImages.map((src, i) => (
                                  <button
                                    key={i}
                                    type="button"
                                    onClick={() => setPreviewPhoto(src)}
                                    className="w-11 h-11 rounded-md overflow-hidden border border-amber-300"
                                  >
                                    <img
                                      src={src}
                                      alt={`Seller counter ${i + 1}`}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                  </button>
                                ))}
                              </div>
                            )}
                          {req.adminResolutionNote && (
                            <p className="text-[11px] text-[#2874F0] font-semibold pt-1 border-t border-slate-100">
                              Admin Note: {req.adminResolutionNote}
                            </p>
                          )}
                        </div>

                        {/* Reverse Pickup & Inventory QC */}
                        <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <p className="text-[11px] font-extrabold text-slate-600 uppercase">
                              Reverse Pickup &amp; QC
                            </p>
                            <span
                              className={`text-[10px] font-extrabold px-2 py-0.5 rounded ${
                                verifiedForSettlement
                                  ? 'bg-emerald-50 text-[#1B5E20]'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {pickup?.status || (req.pickupTaskId ? 'Scheduled' : 'Not Created')}
                            </span>
                          </div>

                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold text-slate-500">
                              Assign Delivery Agent
                            </label>
                            <select
                              value={pickup?.riderId || req.pickupRiderId || ''}
                              disabled={busyId === req.id || st === 'Completed' || st === 'Rejected'}
                              onChange={(e) => handleAssignRider(req, e.target.value)}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-800"
                            >
                              <option value="">-- Select Rider --</option>
                              {activeRiders.map((rider) => (
                                <option key={rider.id} value={rider.id}>
                                  {rider.name} ({rider.phone})
                                </option>
                              ))}
                            </select>
                          </div>

                          {req.pickupVerificationNote && (
                            <p className="text-[11px] text-slate-700">
                              Rider QC: {req.pickupVerificationNote}
                            </p>
                          )}
                          {req.inventoryCondition && req.inventoryCondition !== 'pending' && (
                            <p className="text-[11px] font-bold text-slate-800">
                              Inventory:{' '}
                              <span className="capitalize">{req.inventoryCondition}</span>
                              {req.inventoryRestockedAt ? ' (Restocked ✓)' : ''}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Settlement Confirmation Banner */}
                      {(req.refundGatewayId || req.refundPayoutReference || req.replacementOrderId) && (
                        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-[#1B5E20] flex flex-wrap items-center justify-between gap-2">
                          {req.replacementOrderId ? (
                            <p className="font-bold">
                              <i className="fa-solid fa-box mr-1.5"></i>
                              Replacement Order: <span className="font-mono">{req.replacementOrderId}</span>
                            </p>
                          ) : (
                            <p className="font-bold">
                              <i className="fa-solid fa-circle-check mr-1.5"></i>
                              Refund Completed: <span className="font-mono">{formatINR(req.refundNetAmount ?? req.totalAmount)}</span> via {req.refundMethodUsed} · Ref <span className="font-mono">{req.refundGatewayId || req.refundPayoutReference}</span>
                            </p>
                          )}
                          <span className="text-[10px] font-mono text-emerald-800">
                            Lock: {req.refundIdempotencyKey || lockKey}
                          </span>
                        </div>
                      )}

                      {/* Action Toolbar */}
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                        {st !== 'Completed' && (
                          <button
                            type="button"
                            onClick={() => openPanel(req, 'decision')}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 hover:border-[#2874F0] text-xs font-extrabold text-slate-800 transition"
                          >
                            <i className="fa-solid fa-gavel mr-1 text-[#2874F0]"></i>
                            {req.disputeStatus === 'open'
                              ? 'Resolve Dispute'
                              : req.sellerDecision === 'rejected'
                              ? 'Override Seller'
                              : 'Approve / Reject'}
                          </button>
                        )}

                        {!pickup && st === 'Approved' && (
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => handleSchedulePickupManual(req)}
                            className="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-extrabold text-[#2874F0]"
                          >
                            <i className="fa-solid fa-truck-pickup mr-1"></i>
                            Create Reverse Pickup
                          </button>
                        )}

                        {verifiedForSettlement && (
                          <button
                            type="button"
                            onClick={() => openPanel(req, 'qc')}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 hover:border-[#2874F0] text-xs font-extrabold text-slate-800"
                          >
                            <i className="fa-solid fa-boxes-stacked mr-1 text-slate-600"></i>
                            Inventory QC &amp; Restock
                          </button>
                        )}

                        {req.resolutionType === 'Refund' && !alreadyRefunded && st !== 'Rejected' && (
                          <button
                            type="button"
                            onClick={() => openPanel(req, 'refund')}
                            className="px-3.5 py-1.5 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-extrabold transition"
                          >
                            <i className="fa-solid fa-indian-rupee-sign mr-1"></i>
                            Process Refund
                          </button>
                        )}

                        {req.resolutionType === 'Replacement' &&
                          !req.replacementOrderId &&
                          st !== 'Rejected' &&
                          st !== 'Completed' && (
                            <button
                              type="button"
                              onClick={() => openPanel(req, 'replacement')}
                              className="px-3.5 py-1.5 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-extrabold transition"
                            >
                              <i className="fa-solid fa-truck-fast mr-1"></i>
                              Dispatch Replacement Order
                            </button>
                          )}

                        {req.resolutionType === 'Replacement' &&
                          st === 'Replacement Dispatched' && (
                            <button
                              type="button"
                              disabled={busyId === req.id}
                              onClick={() => handleCompleteReplacement(req)}
                              className="px-3.5 py-1.5 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 text-white text-xs font-extrabold"
                            >
                              <i className="fa-solid fa-circle-check mr-1"></i>
                              Mark Replacement Delivered
                            </button>
                          )}
                      </div>

                      {/* INLINE PANEL A: ADMIN DECISION / OVERRIDE / DISPUTE RESOLUTION */}
                      {activePanel === 'decision' && (
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <p className="text-xs font-extrabold text-slate-900">
                              Admin Decision, Seller Override &amp; Dispute Resolution
                            </p>
                            <button
                              type="button"
                              onClick={() => setExpandedActionCard(null)}
                              className="text-xs font-bold text-slate-500 hover:text-slate-900"
                            >
                              Close
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            value={decisionNote}
                            onChange={(e) => setDecisionNote(e.target.value)}
                            placeholder="Enter final Admin resolution / audit notes (mandatory, min 5 chars)..."
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#2874F0]"
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            {req.disputeStatus === 'open' ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busyId === req.id}
                                  onClick={() => handleAdminDecision(req, 'resolve_dispute_approve')}
                                  className="px-4 py-2 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 text-white text-xs font-extrabold"
                                >
                                  Resolve Dispute: Approve Customer &amp; Schedule Pickup
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === req.id}
                                  onClick={() => handleAdminDecision(req, 'resolve_dispute_reject')}
                                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold"
                                >
                                  Resolve Dispute: Uphold Seller Rejection
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={busyId === req.id}
                                  onClick={() =>
                                    handleAdminDecision(
                                      req,
                                      req.sellerDecision === 'rejected' ? 'override_approve' : 'approve'
                                    )
                                  }
                                  className="px-4 py-2 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-extrabold"
                                >
                                  {req.sellerDecision === 'rejected'
                                    ? 'Override Seller & Approve'
                                    : 'Approve & Schedule Pickup'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === req.id}
                                  onClick={() => handleAdminDecision(req, 'reject')}
                                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold"
                                >
                                  Reject Request
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      )}

                      {/* INLINE PANEL B: RETURNED INVENTORY QC & RESTOCK */}
                      {activePanel === 'qc' && (
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <p className="text-xs font-extrabold text-slate-900">
                              Returned Inventory Condition &amp; Stock Restoration
                            </p>
                            <button
                              type="button"
                              onClick={() => setExpandedActionCard(null)}
                              className="text-xs font-bold text-slate-500"
                            >
                              Close
                            </button>
                          </div>
                          <div className="grid sm:grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setQcCondition('restockable')}
                              className={`p-3 rounded-lg border text-left text-xs font-bold ${
                                qcCondition === 'restockable'
                                  ? 'border-[#2E7D32] bg-emerald-50 text-[#1B5E20]'
                                  : 'border-slate-200 bg-white text-slate-700'
                              }`}
                            >
                              <i className="fa-solid fa-boxes-stacked mr-1.5"></i>
                              Restockable (Restore Inventory Stock)
                            </button>
                            <button
                              type="button"
                              onClick={() => setQcCondition('damaged')}
                              className={`p-3 rounded-lg border text-left text-xs font-bold ${
                                qcCondition === 'damaged'
                                  ? 'border-rose-500 bg-rose-50 text-rose-800'
                                  : 'border-slate-200 bg-white text-slate-700'
                              }`}
                            >
                              <i className="fa-solid fa-triangle-exclamation mr-1.5"></i>
                              Damaged / Write-Off (Do Not Restock)
                            </button>
                          </div>
                          <input
                            type="text"
                            value={qcNote}
                            onChange={(e) => setQcNote(e.target.value)}
                            placeholder="QC inspection remark (e.g., Sealed unit verified, safe to restock)"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                          />
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => handleSaveQc(req)}
                            className="px-4 py-2 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-extrabold"
                          >
                            {busyId === req.id ? 'Saving...' : 'Save Inventory QC'}
                          </button>
                        </div>
                      )}

                      {/* INLINE PANEL C: GUARDRAILED REFUND PROCESSOR */}
                      {activePanel === 'refund' && (
                        <div className="rounded-xl bg-blue-50/50 border border-blue-200 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <p className="text-xs font-extrabold text-slate-900">
                              Process Refund · Idempotency Lock{' '}
                              <span className="font-mono text-[#2874F0]">{lockKey}</span>
                            </p>
                            <button
                              type="button"
                              onClick={() => setExpandedActionCard(null)}
                              className="text-xs font-bold text-slate-500"
                            >
                              Close
                            </button>
                          </div>

                          {/* Verification Guardrail Banner */}
                          {!verifiedForSettlement ? (
                            <div className="rounded-lg bg-amber-50 border border-amber-300 p-3 text-[11px] text-amber-950 space-y-2">
                              <p className="font-extrabold">
                                <i className="fa-solid fa-shield-halved text-amber-600 mr-1.5"></i>
                                Guardrail Active: Item is NOT yet &quot;Picked Up &amp; Verified&quot;.
                              </p>
                              <label className="flex items-center gap-2 font-bold cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={allowOverride}
                                  onChange={(e) => setAllowOverride(e.target.checked)}
                                  className="rounded border-amber-400"
                                />
                                <span>Authorize explicit Admin Override (e.g., perishable / keep-item refund)</span>
                              </label>
                              {allowOverride && (
                                <input
                                  type="text"
                                  value={overrideReason}
                                  onChange={(e) => setOverrideReason(e.target.value)}
                                  placeholder="Mandatory Admin Override reason (min 5 chars)..."
                                  className="w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs"
                                />
                              )}
                            </div>
                          ) : (
                            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] font-bold text-[#1B5E20]">
                              <i className="fa-solid fa-circle-check mr-1.5"></i>
                              Verification Passed ({req.hubHandoverAt ? 'Returned to Seller/Hub' : 'Picked Up & Verified'}) — Refund Unlocked.
                            </div>
                          )}

                          {/* Partial Refund Deduction Calculator */}
                          <div className="grid sm:grid-cols-3 gap-2.5 text-xs">
                            <div className="bg-white rounded-lg border border-slate-200 p-2.5">
                              <p className="text-[10px] font-bold text-slate-500">Item(s) Gross Amount</p>
                              <p className="text-base font-extrabold font-mono text-slate-900 mt-0.5">
                                {formatINR(req.totalAmount)}
                              </p>
                            </div>
                            <div className="bg-white rounded-lg border border-slate-200 p-2.5">
                              <label className="block text-[10px] font-bold text-slate-500">
                                Partial Deduction (₹, optional)
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={Math.max(0, req.totalAmount - 1)}
                                step="0.01"
                                value={deductionInput}
                                onChange={(e) => setDeductionInput(e.target.value)}
                                className="w-full mt-0.5 font-mono font-bold text-slate-900 border-b border-slate-300 focus:outline-none focus:border-[#2874F0]"
                              />
                            </div>
                            <div className="bg-emerald-50 rounded-lg border border-emerald-200 p-2.5">
                              <p className="text-[10px] font-bold text-[#1B5E20]">Net Payable Refund</p>
                              <p className="text-base font-extrabold font-mono text-[#1B5E20] mt-0.5">
                                {formatINR(previewNetRefund)}
                              </p>
                            </div>
                          </div>

                          {deductionVal > 0 && (
                            <input
                              type="text"
                              value={deductionReason}
                              onChange={(e) => setDeductionReason(e.target.value)}
                              placeholder="Reason for agreed partial deduction (e.g., Missing accessory / opened seal)"
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                            />
                          )}

                          {/* Payment Gateway vs COD Payout Box */}
                          {req.isCodOrder ? (
                            <div className="rounded-lg bg-white border border-slate-200 p-3 space-y-2 text-xs">
                              <p className="font-extrabold text-slate-900">
                                COD Refund Route:{' '}
                                <span className="text-[#2874F0]">
                                  {req.codRefundDetails?.method === 'upi'
                                    ? `UPI (${req.codRefundDetails.upiId})`
                                    : req.codRefundDetails?.method === 'bank_transfer'
                                    ? `Bank Transfer (${req.codRefundDetails.accountHolderName} · A/C ${req.codRefundDetails.accountNumber} · IFSC ${req.codRefundDetails.ifscCode})`
                                    : 'Smart Basket Wallet (Instant Credit)'}
                                </span>
                              </p>
                              {req.codRefundDetails?.method &&
                                req.codRefundDetails.method !== 'wallet' && (
                                  <input
                                    type="text"
                                    value={codPayoutRef}
                                    onChange={(e) => setCodPayoutRef(e.target.value)}
                                    placeholder="Enter confirmed Bank/UPI UTR Transaction Reference (mandatory)..."
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
                                  />
                                )}
                            </div>
                          ) : (
                            <div className="rounded-lg bg-white border border-slate-200 p-3 text-xs space-y-1">
                              <p className="font-extrabold text-slate-900">
                                Online Payment Gateway Refund (Razorpay → Original Payment Method)
                              </p>
                              <p className="text-[11px] text-slate-600">
                                Payment ID:{' '}
                                <span className="font-mono font-bold text-slate-900">
                                  {req.razorpayPaymentId ||
                                    parentOrder?.razorpayPaymentId ||
                                    parentOrder?.razorpay_payment_id ||
                                    'Not linked'}
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-500">
                                Refund will ONLY be marked Completed after real Razorpay server confirmation.
                              </p>
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => handleProcessRefund(req)}
                            className="px-4 py-2.5 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-extrabold disabled:opacity-60"
                          >
                            {busyId === req.id
                              ? 'Processing Refund...'
                              : req.isCodOrder
                              ? `Confirm COD Refund (${formatINR(previewNetRefund)})`
                              : `Issue Razorpay Refund (${formatINR(previewNetRefund)})`}
                          </button>
                        </div>
                      )}

                      {/* INLINE PANEL D: REPLACEMENT ORDER DISPATCH */}
                      {activePanel === 'replacement' && (
                        <div className="rounded-xl bg-blue-50/50 border border-blue-200 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <p className="text-xs font-extrabold text-slate-900">
                              Create &amp; Dispatch Linked Replacement Order (₹0)
                            </p>
                            <button
                              type="button"
                              onClick={() => setExpandedActionCard(null)}
                              className="text-xs font-bold text-slate-500"
                            >
                              Close
                            </button>
                          </div>

                          {!verifiedForSettlement && (
                            <div className="rounded-lg bg-amber-50 border border-amber-300 p-3 text-[11px] text-amber-950 space-y-2">
                              <label className="flex items-center gap-2 font-bold cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={allowOverride}
                                  onChange={(e) => setAllowOverride(e.target.checked)}
                                />
                                <span>Override pickup verification to dispatch advance replacement</span>
                              </label>
                              {allowOverride && (
                                <input
                                  type="text"
                                  value={overrideReason}
                                  onChange={(e) => setOverrideReason(e.target.value)}
                                  placeholder="Mandatory override reason..."
                                  className="w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs"
                                />
                              )}
                            </div>
                          )}

                          <input
                            type="text"
                            value={dispatchNote}
                            onChange={(e) => setDispatchNote(e.target.value)}
                            placeholder="Optional dispatch / courier note (e.g., Express hub replacement)"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                          />

                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => handleDispatchReplacement(req)}
                            className="px-4 py-2 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-extrabold"
                          >
                            {busyId === req.id
                              ? 'Dispatching...'
                              : 'Confirm & Dispatch Replacement Order'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 2: GLOBAL, CATEGORY & PRODUCT POLICY RULES                   */}
      {/* ==================================================================== */}
      {subTab === 'policies' && (
        <div className="space-y-5">
          {/* Global Defaults */}
          <form
            onSubmit={handleSaveGlobalPolicy}
            className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Global Return &amp; Replacement Policy Defaults
                </h3>
                <p className="text-xs text-slate-500">
                  Fallback policy rules applied whenever a product or category does not specify its own override.
                </p>
              </div>
              <button
                type="submit"
                disabled={savingGlobal}
                className="px-4 py-2 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-xs font-extrabold disabled:opacity-60"
              >
                {savingGlobal ? 'Saving...' : 'Save Global Policy'}
              </button>
            </div>

            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Default Policy Flag</label>
                <select
                  value={globalPolicy.defaultPolicyType}
                  onChange={(e) =>
                    setGlobalPolicy((prev) => ({
                      ...prev,
                      defaultPolicyType: e.target.value as ReturnPolicyType,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-bold"
                >
                  {POLICY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Default Window (Days — General/Electronics)
                </label>
                <input
                  type="number"
                  min={0}
                  max={90}
                  value={globalPolicy.defaultWindowDays}
                  onChange={(e) =>
                    setGlobalPolicy((prev) => ({
                      ...prev,
                      defaultWindowDays: Math.max(0, Math.min(90, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Grocery / Perishable Window (Days)
                </label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={globalPolicy.groceryWindowDays}
                  onChange={(e) =>
                    setGlobalPolicy((prev) => ({
                      ...prev,
                      groceryWindowDays: Math.max(0, Math.min(30, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono font-bold"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3 pt-1 text-xs">
              <label className="flex items-start gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={globalPolicy.autoCreateReversePickupOnApproval}
                  onChange={(e) =>
                    setGlobalPolicy((prev) => ({
                      ...prev,
                      autoCreateReversePickupOnApproval: e.target.checked,
                    }))
                  }
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-slate-900">Auto-Create Reverse Pickup</strong>
                  <span className="text-[11px] text-slate-500">
                    Automatically creates Delivery Agent pickup task on approval
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={globalPolicy.allowCustomerDisputeOnSellerReject}
                  onChange={(e) =>
                    setGlobalPolicy((prev) => ({
                      ...prev,
                      allowCustomerDisputeOnSellerReject: e.target.checked,
                    }))
                  }
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-slate-900">Customer Dispute Escalation</strong>
                  <span className="text-[11px] text-slate-500">
                    Let customers escalate Seller rejections to Admin
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={globalPolicy.requireVerificationBeforeRefund}
                  onChange={(e) =>
                    setGlobalPolicy((prev) => ({
                      ...prev,
                      requireVerificationBeforeRefund: e.target.checked,
                    }))
                  }
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-slate-900">Strict Verification Guardrail</strong>
                  <span className="text-[11px] text-slate-500">
                    Require Picked Up &amp; Verified (or Admin override) before refund
                  </span>
                </span>
              </label>
            </div>
          </form>

          {/* Category-Level Return Policies */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">
              Category-Level Return Policies ({categories.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                    <th className="py-2 pr-3 font-extrabold">Category</th>
                    <th className="py-2 px-3 font-extrabold">Policy Flag</th>
                    <th className="py-2 px-3 font-extrabold">Window (Days)</th>
                    <th className="py-2 pl-3 font-extrabold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {categories.map((cat) => {
                    const draft = categoryDrafts[cat.id];
                    const policyType = draft?.policyType || cat.returnPolicyType || 'RETURN_AND_REPLACEMENT';
                    const windowDays = draft?.windowDays ?? cat.returnWindowDays ?? 7;
                    return (
                      <tr key={cat.id}>
                        <td className="py-2.5 pr-3 font-bold text-slate-900">{cat.name}</td>
                        <td className="py-2.5 px-3">
                          <select
                            value={policyType}
                            onChange={(e) =>
                              setCategoryDrafts((prev) => ({
                                ...prev,
                                [cat.id]: {
                                  policyType: e.target.value as ReturnPolicyType,
                                  windowDays: e.target.value === 'NON_RETURNABLE' ? 0 : windowDays,
                                },
                              }))
                            }
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold"
                          >
                            {POLICY_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="number"
                            min={0}
                            max={90}
                            disabled={policyType === 'NON_RETURNABLE'}
                            value={policyType === 'NON_RETURNABLE' ? 0 : windowDays}
                            onChange={(e) =>
                              setCategoryDrafts((prev) => ({
                                ...prev,
                                [cat.id]: {
                                  policyType,
                                  windowDays: Math.max(0, Math.min(90, Number(e.target.value) || 0)),
                                },
                              }))
                            }
                            className="w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono font-bold disabled:bg-slate-100"
                          />
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <button
                            type="button"
                            disabled={savingCatId === cat.id}
                            onClick={() => handleSaveCategoryPolicy(cat)}
                            className="px-3 py-1.5 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-[11px] font-extrabold disabled:opacity-60"
                          >
                            {savingCatId === cat.id ? 'Saving...' : 'Save'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Product-Level Policy Overrides */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Product-Level Return Policy Overrides
                </h3>
                <p className="text-xs text-slate-500">
                  Product rules override category defaults. Leave blank to inherit the product&apos;s category rule.
                </p>
              </div>
              <input
                type="text"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search product name or ID..."
                className="w-full sm:w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                    <th className="py-2 pr-3 font-extrabold">Product</th>
                    <th className="py-2 px-3 font-extrabold">Effective Rule</th>
                    <th className="py-2 px-3 font-extrabold">Product Override</th>
                    <th className="py-2 px-3 font-extrabold">Days</th>
                    <th className="py-2 pl-3 font-extrabold text-right">Save</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((prod) => {
                    const resolved = resolveProductReturnPolicy(prod, categories);
                    const draft = productDrafts[prod.id];
                    const policyVal = draft ? draft.policyType : prod.returnPolicyType || '';
                    const windowVal = draft
                      ? draft.windowDays
                      : prod.returnWindowDays !== undefined
                      ? String(prod.returnWindowDays)
                      : '';
                    return (
                      <tr key={prod.id}>
                        <td className="py-2.5 pr-3">
                          <p className="font-bold text-slate-900 max-w-[200px] truncate">{prod.name}</p>
                          <p className="text-[10px] text-slate-400 font-mono">ID #{prod.id}</p>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-slate-600">
                          {resolved.badgeLabel}{' '}
                          <span className="text-[10px] text-slate-400">({resolved.source})</span>
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            value={policyVal}
                            onChange={(e) =>
                              setProductDrafts((prev) => ({
                                ...prev,
                                [prod.id]: {
                                  policyType: e.target.value as ReturnPolicyType | '',
                                  windowDays:
                                    e.target.value === 'NON_RETURNABLE' ? '0' : windowVal,
                                },
                              }))
                            }
                            className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                          >
                            <option value="">Inherit Category</option>
                            {POLICY_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="number"
                            min={0}
                            max={90}
                            placeholder="Auto"
                            disabled={policyVal === 'NON_RETURNABLE'}
                            value={policyVal === 'NON_RETURNABLE' ? '0' : windowVal}
                            onChange={(e) =>
                              setProductDrafts((prev) => ({
                                ...prev,
                                [prod.id]: {
                                  policyType: policyVal,
                                  windowDays: e.target.value,
                                },
                              }))
                            }
                            className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-xs font-mono"
                          />
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <button
                            type="button"
                            disabled={savingProdId === prod.id}
                            onClick={() => handleSaveProductPolicy(prod)}
                            className="px-3 py-1.5 rounded-lg bg-[#2874F0] hover:bg-blue-700 text-white text-[11px] font-extrabold disabled:opacity-60"
                          >
                            {savingProdId === prod.id ? '...' : 'Apply'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 3: IMMUTABLE AUDIT HISTORY LOG                               */}
      {/* ==================================================================== */}
      {subTab === 'audit' && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Immutable Returns &amp; Refunds Audit History
              </h3>
              <p className="text-xs text-slate-500">
                Append-only timestamped record of every status transition, seller decision, dispute, pickup verification, inventory QC, and refund.
              </p>
            </div>
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filter by request ID, actor, action..."
              className="w-full sm:w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          {filteredAuditLogs.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No audit entries recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                    <th className="py-2 pr-3 font-extrabold">Timestamp</th>
                    <th className="py-2 px-3 font-extrabold">Request / Order</th>
                    <th className="py-2 px-3 font-extrabold">Actor</th>
                    <th className="py-2 px-3 font-extrabold">Action &amp; Transition</th>
                    <th className="py-2 pl-3 font-extrabold">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAuditLogs.map((log) => (
                    <tr key={log.id} className="align-top">
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                        {formatDateTime(log.timestamp)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-mono font-bold text-[#2874F0] block">
                          {log.returnRequestId}
                        </span>
                        <span className="text-[10px] text-slate-500">Order #{log.orderId}</span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-bold text-slate-900 block">{log.actor}</span>
                        <span className="text-[10px] uppercase font-bold text-slate-400">
                          {log.actorRole}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-mono text-[11px] font-extrabold text-slate-900 block">
                          {log.action}
                        </span>
                        <span className="text-[11px] text-slate-600">
                          {log.oldStatus} → <strong className="text-[#2874F0]">{log.newStatus}</strong>
                        </span>
                      </td>
                      <td className="py-2.5 pl-3 text-[11px] text-slate-600 max-w-xs">
                        {log.notes || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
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
              <span className="text-xs font-extrabold text-slate-900">Evidence Photo</span>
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
              alt="Evidence preview"
              referrerPolicy="no-referrer"
              className="w-full max-h-[75vh] object-contain bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
};
