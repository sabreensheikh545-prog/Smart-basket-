import {
  collection,
  doc,
  getDoc,
  increment,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  Category,
  CodRefundPayoutDetails,
  Order,
  OrderItem,
  Product,
  ReturnAuditLogEntry,
  ReturnLifecycleStatus,
  ReturnRequest,
  ReturnRequestItem,
  ReturnTimelineEvent,
  ReversePickupStatus,
  ReversePickupTask,
  StructuredReturnReason,
} from '../types';
import { requestOrderReturnLocal } from '../store/localStore';
import {
  evaluateItemReturnEligibility,
  getGlobalReturnPolicyLocal,
  getOrderItemKey,
  isCodPaymentOrder,
  normalizeReturnLifecycleStatus,
  normalizeReturnPolicyType,
} from './returnPolicyService';
import {
  callProcessRazorpayRefundCloudFunction,
  ProcessRazorpayRefundCallResult,
  ProcessRazorpayRefundInput,
} from './razorpayFunctionsService';

const LOCAL_RETURN_REQUESTS_KEY = 'sb_return_requests_v1';
const LOCAL_REVERSE_PICKUPS_KEY = 'sb_reverse_pickups_v1';
const LOCAL_RETURN_AUDIT_LOGS_KEY = 'sb_return_audit_logs_v1';
const LOCAL_REFUND_LOCKS_KEY = 'sb_refund_locks_v1';

interface LocalRefundLockRecord {
  lockId: string;
  returnRequestId: string;
  orderId: number;
  refundId: string;
  amountInr: number;
  method: string;
  status: 'COMPLETED';
  completedAt: string;
}

// ============================================================================
// SAFE LOCAL STORAGE HELPERS (SSR / NODE TEST / PRIVATE MODE SAFE)
// ============================================================================

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      const candidate = (globalThis as unknown as { localStorage?: Storage }).localStorage;
      if (candidate && typeof candidate.getItem === 'function') {
        return candidate;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

function readJsonList<T>(key: string): T[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeJsonList<T>(key: string, list: T[], maxItems = 300): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(list.slice(0, maxItems)));
  } catch {
    // Ignore storage quota / private mode errors safely
  }
}

function readLocalRefundLocks(): Record<string, LocalRefundLockRecord> {
  const storage = getStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(LOCAL_REFUND_LOCKS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, LocalRefundLockRecord>) : {};
  } catch {
    return {};
  }
}

function writeLocalRefundLock(lock: LocalRefundLockRecord): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const current = readLocalRefundLocks();
    current[lock.lockId] = lock;
    storage.setItem(LOCAL_REFUND_LOCKS_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage quota errors
  }
}

export function getAllLocalReturnRequests(): ReturnRequest[] {
  return readJsonList<ReturnRequest>(LOCAL_RETURN_REQUESTS_KEY);
}

export function upsertLocalReturnRequest(record: ReturnRequest): ReturnRequest[] {
  const existing = getAllLocalReturnRequests();
  const next = [record, ...existing.filter((r) => r.id !== record.id)].sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || ''))
  );
  writeJsonList(LOCAL_RETURN_REQUESTS_KEY, next, 250);
  return next;
}

export function getAllLocalReversePickups(): ReversePickupTask[] {
  return readJsonList<ReversePickupTask>(LOCAL_REVERSE_PICKUPS_KEY);
}

export function upsertLocalReversePickup(task: ReversePickupTask): ReversePickupTask[] {
  const existing = getAllLocalReversePickups();
  const next = [task, ...existing.filter((t) => t.id !== task.id)].sort((a, b) =>
    String(b.scheduledAt || '').localeCompare(String(a.scheduledAt || ''))
  );
  writeJsonList(LOCAL_REVERSE_PICKUPS_KEY, next, 250);
  return next;
}

export function getAllLocalReturnAuditLogs(): ReturnAuditLogEntry[] {
  return readJsonList<ReturnAuditLogEntry>(LOCAL_RETURN_AUDIT_LOGS_KEY);
}

function appendLocalReturnAuditLog(entry: ReturnAuditLogEntry): ReturnAuditLogEntry[] {
  const existing = getAllLocalReturnAuditLogs();
  const next = [entry, ...existing.filter((e) => e.id !== entry.id)].sort((a, b) =>
    String(b.timestamp || '').localeCompare(String(a.timestamp || ''))
  );
  writeJsonList(LOCAL_RETURN_AUDIT_LOGS_KEY, next, 500);
  return next;
}

export function getLocalReturnRequestsForUser(identity: {
  uid?: string | null;
  numericId?: number | null;
  email?: string | null;
  phone?: string | null;
}): ReturnRequest[] {
  const all = getAllLocalReturnRequests();
  const uid = (identity.uid || '').trim();
  const numericId = identity.numericId ? String(identity.numericId) : '';
  const email = (identity.email || '').trim().toLowerCase();
  const phone = (identity.phone || '').replace(/\D/g, '').slice(-10);

  return all.filter((req) => {
    if (uid && req.userId === uid) return true;
    if (numericId && req.userId === numericId) return true;
    if (email && (req.customerEmail || '').trim().toLowerCase() === email) return true;
    if (phone && (req.customerPhone || '').replace(/\D/g, '').slice(-10) === phone) return true;
    return false;
  });
}

// ============================================================================
// SELLER OWNERSHIP MATCHER & DOC MAPPERS
// ============================================================================

export function doesReturnRequestBelongToSeller(
  request: ReturnRequest,
  sellerIdentity: {
    uid?: string | null;
    id?: string | null;
    email?: string | null;
    storeName?: string | null;
  }
): boolean {
  const sUid = (sellerIdentity.uid || '').trim();
  const sId = (sellerIdentity.id || '').trim();
  const sEmail = (sellerIdentity.email || '').trim().toLowerCase();
  const sName = (sellerIdentity.storeName || '').trim().toLowerCase();

  const ids = (request.sellerIds || []).map((x) => x.trim()).filter(Boolean);
  const emails = (request.sellerEmails || []).map((x) => x.trim().toLowerCase()).filter(Boolean);

  if (sUid && ids.includes(sUid)) return true;
  if (sId && ids.includes(sId)) return true;
  if (sEmail && emails.includes(sEmail)) return true;

  const selected = request.selectedItems || [];
  if (
    selected.some(
      (it) =>
        (sUid && it.sellerId === sUid) ||
        (sId && it.sellerId === sId) ||
        (sEmail && (it.sellerEmail || '').trim().toLowerCase() === sEmail) ||
        (sName && (it.sellerName || '').trim().toLowerCase() === sName)
    )
  ) {
    return true;
  }

  const legacyItems = request.items || [];
  return legacyItems.some(
    (it) =>
      (sUid && it.sellerId === sUid) ||
      (sId && it.sellerId === sId) ||
      (sEmail && (it.sellerEmail || '').trim().toLowerCase() === sEmail) ||
      (sName && (it.sellerName || '').trim().toLowerCase() === sName)
  );
}

function mapAuditEntry(raw: Record<string, unknown>, fallbackId: string): ReturnAuditLogEntry {
  const actorRole =
    raw.actorRole === 'customer' ||
    raw.actorRole === 'seller' ||
    raw.actorRole === 'rider' ||
    raw.actorRole === 'admin' ||
    raw.actorRole === 'system'
      ? raw.actorRole
      : 'system';

  const oldStatusRaw = typeof raw.oldStatus === 'string' ? raw.oldStatus : 'None';
  const oldStatus: ReturnLifecycleStatus | 'None' =
    oldStatusRaw === 'None' ? 'None' : normalizeReturnLifecycleStatus(oldStatusRaw);

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : fallbackId,
    returnRequestId: String(raw.returnRequestId || ''),
    orderId: Number(raw.orderId || 0),
    actor: String(raw.actor || 'System'),
    actorRole,
    action: String(raw.action || 'STATUS_UPDATED'),
    oldStatus,
    newStatus: normalizeReturnLifecycleStatus(String(raw.newStatus || 'Requested')),
    timestamp:
      typeof raw.timestamp === 'string' && raw.timestamp
        ? raw.timestamp
        : new Date().toISOString(),
    notes: typeof raw.notes === 'string' ? raw.notes : undefined,
  };
}

function mapReturnRequestDoc(id: string, data: Record<string, unknown>): ReturnRequest {
  const createdAt =
    typeof data.created_at === 'string' && data.created_at
      ? data.created_at
      : typeof data.createdAt === 'string' && data.createdAt
      ? data.createdAt
      : new Date().toISOString();

  const normalizedStatus = normalizeReturnLifecycleStatus(
    typeof data.status === 'string' ? data.status : 'Requested'
  );

  const rawResolutionType =
    data.resolutionType === 'Replacement' || data.resolution === 'Replace'
      ? 'Replacement'
      : 'Refund';
  const legacyResolution: 'Return' | 'Replace' =
    rawResolutionType === 'Replacement' ? 'Replace' : 'Return';

  const evidenceImages: string[] = Array.isArray(data.evidenceImages)
    ? data.evidenceImages.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    : typeof data.proofPhoto === 'string' && data.proofPhoto.trim()
    ? [data.proofPhoto.trim()]
    : [];

  const sellerCounterEvidenceImages: string[] = Array.isArray(data.sellerCounterEvidenceImages)
    ? data.sellerCounterEvidenceImages.filter(
        (x): x is string => typeof x === 'string' && x.trim().length > 0
      )
    : [];

  const selectedItems: ReturnRequestItem[] | undefined = Array.isArray(data.selectedItems)
    ? data.selectedItems
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x) => ({
          productId: Number(x.productId || 0),
          productDocId: typeof x.productDocId === 'string' ? x.productDocId : undefined,
          productName: String(x.productName || 'Product'),
          productImage: String(x.productImage || ''),
          selectedVariant:
            typeof x.selectedVariant === 'string' && x.selectedVariant.trim()
              ? x.selectedVariant.trim()
              : undefined,
          sellerId: typeof x.sellerId === 'string' ? x.sellerId : undefined,
          sellerEmail: typeof x.sellerEmail === 'string' ? x.sellerEmail : undefined,
          sellerName: typeof x.sellerName === 'string' ? x.sellerName : undefined,
          unitPrice: Number(x.unitPrice || 0),
          orderedQuantity: Math.max(1, Math.floor(Number(x.orderedQuantity || 1))),
          returnQuantity: Math.max(1, Math.floor(Number(x.returnQuantity || 1))),
          lineAmount: Number(x.lineAmount || 0),
          policyType: normalizeReturnPolicyType(x.policyType) || 'RETURN_AND_REPLACEMENT',
          windowDays: Math.max(0, Math.floor(Number(x.windowDays ?? 7))),
        }))
    : undefined;

  const timeline: ReturnTimelineEvent[] = Array.isArray(data.timeline)
    ? data.timeline
        .filter((ev): ev is Record<string, unknown> => Boolean(ev && typeof ev === 'object'))
        .map((ev) => ({
          status: normalizeReturnLifecycleStatus(String(ev.status || 'Requested')),
          timestamp: typeof ev.timestamp === 'string' ? ev.timestamp : createdAt,
          actor: typeof ev.actor === 'string' ? ev.actor : undefined,
          actorRole:
            ev.actorRole === 'customer' ||
            ev.actorRole === 'seller' ||
            ev.actorRole === 'rider' ||
            ev.actorRole === 'admin' ||
            ev.actorRole === 'system'
              ? ev.actorRole
              : undefined,
          note: typeof ev.note === 'string' ? ev.note : undefined,
        }))
    : [
        {
          status: 'Requested',
          timestamp: createdAt,
          actor: typeof data.customerName === 'string' ? data.customerName : 'Customer',
          actorRole: 'customer',
          note: typeof data.reason === 'string' ? data.reason : undefined,
        },
        ...(normalizedStatus !== 'Requested'
          ? [
              {
                status: normalizedStatus,
                timestamp: typeof data.updatedAt === 'string' ? data.updatedAt : createdAt,
                actorRole: 'system' as const,
              },
            ]
          : []),
      ];

  const auditLog: ReturnAuditLogEntry[] = Array.isArray(data.auditLog)
    ? data.auditLog
        .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
        .map((entry, idx) => mapAuditEntry(entry, `aud_${id}_${idx}`))
    : [];

  const codRefundRaw =
    data.codRefundDetails && typeof data.codRefundDetails === 'object'
      ? (data.codRefundDetails as Record<string, unknown>)
      : null;

  const codRefundDetails: CodRefundPayoutDetails | undefined = codRefundRaw
    ? {
        method:
          codRefundRaw.method === 'upi' ||
          codRefundRaw.method === 'bank_transfer' ||
          codRefundRaw.method === 'wallet'
            ? codRefundRaw.method
            : 'wallet',
        upiId: typeof codRefundRaw.upiId === 'string' ? codRefundRaw.upiId : undefined,
        accountHolderName:
          typeof codRefundRaw.accountHolderName === 'string'
            ? codRefundRaw.accountHolderName
            : undefined,
        accountNumber:
          typeof codRefundRaw.accountNumber === 'string'
            ? codRefundRaw.accountNumber
            : undefined,
        ifscCode: typeof codRefundRaw.ifscCode === 'string' ? codRefundRaw.ifscCode : undefined,
        bankName: typeof codRefundRaw.bankName === 'string' ? codRefundRaw.bankName : undefined,
      }
    : undefined;

  return {
    id: typeof data.id === 'string' && data.id ? data.id : id,
    docId: id,
    orderId: Number(data.orderId || 0),
    orderDocId: typeof data.orderDocId === 'string' ? data.orderDocId : undefined,
    orderNumber: typeof data.orderNumber === 'string' ? data.orderNumber : undefined,
    userId: typeof data.userId === 'string' ? data.userId : undefined,
    customerEmail: typeof data.customerEmail === 'string' ? data.customerEmail : undefined,
    customerName: String(data.customerName || 'Customer'),
    customerPhone: String(data.customerPhone || ''),
    customerAddress: typeof data.customerAddress === 'string' ? data.customerAddress : undefined,
    customerPincode: typeof data.customerPincode === 'string' ? data.customerPincode : undefined,
    resolution: legacyResolution,
    resolutionType: rawResolutionType,
    reasonCategory:
      typeof data.reasonCategory === 'string' && data.reasonCategory.trim()
        ? data.reasonCategory.trim()
        : String(data.reason || 'Other'),
    reason: String(data.reason || ''),
    description: typeof data.description === 'string' ? data.description : undefined,
    proofPhoto: evidenceImages[0] || undefined,
    evidenceImages,
    status: normalizedStatus,
    rejectionReason:
      typeof data.rejectionReason === 'string' && data.rejectionReason.trim()
        ? data.rejectionReason.trim()
        : undefined,
    isCodOrder: data.isCodOrder === true,
    paymentMethod: typeof data.paymentMethod === 'string' ? data.paymentMethod : undefined,
    razorpayPaymentId:
      typeof data.razorpayPaymentId === 'string' ? data.razorpayPaymentId : undefined,
    codRefundDetails,
    sellerIds: Array.isArray(data.sellerIds)
      ? data.sellerIds.filter((s): s is string => typeof s === 'string')
      : [],
    sellerEmails: Array.isArray(data.sellerEmails)
      ? data.sellerEmails.filter((s): s is string => typeof s === 'string')
      : [],
    items: Array.isArray(data.items) ? (data.items as OrderItem[]) : [],
    selectedItems,
    totalAmount: Number(data.totalAmount || 0),
    deliveredAt: typeof data.deliveredAt === 'string' ? data.deliveredAt : undefined,
    timeline,
    auditLog,
    sellerDecision:
      data.sellerDecision === 'pending' ||
      data.sellerDecision === 'approved' ||
      data.sellerDecision === 'rejected'
        ? data.sellerDecision
        : undefined,
    sellerNote: typeof data.sellerNote === 'string' ? data.sellerNote : undefined,
    sellerCounterEvidenceImages,
    sellerDecidedAt: typeof data.sellerDecidedAt === 'string' ? data.sellerDecidedAt : undefined,
    sellerDecidedBy: typeof data.sellerDecidedBy === 'string' ? data.sellerDecidedBy : undefined,
    pickupTaskId: typeof data.pickupTaskId === 'string' ? data.pickupTaskId : undefined,
    pickupRiderId: typeof data.pickupRiderId === 'string' ? data.pickupRiderId : undefined,
    pickupRiderName: typeof data.pickupRiderName === 'string' ? data.pickupRiderName : undefined,
    pickupRiderPhone: typeof data.pickupRiderPhone === 'string' ? data.pickupRiderPhone : undefined,
    pickupScheduledAt:
      typeof data.pickupScheduledAt === 'string' ? data.pickupScheduledAt : undefined,
    pickedUpAt: typeof data.pickedUpAt === 'string' ? data.pickedUpAt : undefined,
    pickupVerificationNote:
      typeof data.pickupVerificationNote === 'string' ? data.pickupVerificationNote : undefined,
    pickupProofPhoto: typeof data.pickupProofPhoto === 'string' ? data.pickupProofPhoto : undefined,
    hubHandoverAt: typeof data.hubHandoverAt === 'string' ? data.hubHandoverAt : undefined,
    hubHandoverNote: typeof data.hubHandoverNote === 'string' ? data.hubHandoverNote : undefined,
    qcStatus:
      data.qcStatus === 'pending' || data.qcStatus === 'passed' || data.qcStatus === 'failed'
        ? data.qcStatus
        : undefined,
    qcVerifiedAt: typeof data.qcVerifiedAt === 'string' ? data.qcVerifiedAt : undefined,
    qcNote: typeof data.qcNote === 'string' ? data.qcNote : undefined,
    inventoryCondition:
      data.inventoryCondition === 'pending' ||
      data.inventoryCondition === 'restockable' ||
      data.inventoryCondition === 'damaged'
        ? data.inventoryCondition
        : undefined,
    inventoryRestockedAt:
      typeof data.inventoryRestockedAt === 'string' ? data.inventoryRestockedAt : undefined,
    replacementOrderId:
      typeof data.replacementOrderId === 'string' ? data.replacementOrderId : undefined,
    replacementOrderNumericId:
      typeof data.replacementOrderNumericId === 'number'
        ? data.replacementOrderNumericId
        : undefined,
    replacementDispatchedAt:
      typeof data.replacementDispatchedAt === 'string' ? data.replacementDispatchedAt : undefined,
    replacementCompletedAt:
      typeof data.replacementCompletedAt === 'string' ? data.replacementCompletedAt : undefined,
    refundGatewayId: typeof data.refundGatewayId === 'string' ? data.refundGatewayId : undefined,
    refundMethodUsed:
      typeof data.refundMethodUsed === 'string' ? data.refundMethodUsed : undefined,
    refundIdempotencyKey:
      typeof data.refundIdempotencyKey === 'string' ? data.refundIdempotencyKey : undefined,
    refundPayoutReference:
      typeof data.refundPayoutReference === 'string' ? data.refundPayoutReference : undefined,
    refundDeductionAmount:
      typeof data.refundDeductionAmount === 'number' ? data.refundDeductionAmount : undefined,
    refundDeductionReason:
      typeof data.refundDeductionReason === 'string' ? data.refundDeductionReason : undefined,
    refundNetAmount: typeof data.refundNetAmount === 'number' ? data.refundNetAmount : undefined,
    refundAdminOverride: data.refundAdminOverride === true,
    refundAdminOverrideReason:
      typeof data.refundAdminOverrideReason === 'string'
        ? data.refundAdminOverrideReason
        : undefined,
    refundInitiatedAt:
      typeof data.refundInitiatedAt === 'string' ? data.refundInitiatedAt : undefined,
    refundCompletedAt:
      typeof data.refundCompletedAt === 'string' ? data.refundCompletedAt : undefined,
    disputeStatus:
      data.disputeStatus === 'none' ||
      data.disputeStatus === 'open' ||
      data.disputeStatus === 'resolved'
        ? data.disputeStatus
        : undefined,
    disputeReason: typeof data.disputeReason === 'string' ? data.disputeReason : undefined,
    disputeRaisedAt: typeof data.disputeRaisedAt === 'string' ? data.disputeRaisedAt : undefined,
    disputeResolvedAt:
      typeof data.disputeResolvedAt === 'string' ? data.disputeResolvedAt : undefined,
    disputeResolvedBy:
      typeof data.disputeResolvedBy === 'string' ? data.disputeResolvedBy : undefined,
    adminResolutionNote:
      typeof data.adminResolutionNote === 'string' ? data.adminResolutionNote : undefined,
    created_at: createdAt,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : createdAt,
  };
}

function mapReversePickupDoc(id: string, data: Record<string, unknown>): ReversePickupTask {
  const status: ReversePickupStatus =
    data.status === 'Scheduled' ||
    data.status === 'Picked Up' ||
    data.status === 'Returned to Seller/Hub' ||
    data.status === 'Cancelled'
      ? data.status
      : 'Scheduled';

  const items: ReturnRequestItem[] = Array.isArray(data.items)
    ? data.items
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x) => ({
          productId: Number(x.productId || 0),
          productDocId: typeof x.productDocId === 'string' ? x.productDocId : undefined,
          productName: String(x.productName || 'Product'),
          productImage: String(x.productImage || ''),
          selectedVariant:
            typeof x.selectedVariant === 'string' ? x.selectedVariant : undefined,
          sellerId: typeof x.sellerId === 'string' ? x.sellerId : undefined,
          sellerEmail: typeof x.sellerEmail === 'string' ? x.sellerEmail : undefined,
          sellerName: typeof x.sellerName === 'string' ? x.sellerName : undefined,
          unitPrice: Number(x.unitPrice || 0),
          orderedQuantity: Math.max(1, Math.floor(Number(x.orderedQuantity || 1))),
          returnQuantity: Math.max(1, Math.floor(Number(x.returnQuantity || 1))),
          lineAmount: Number(x.lineAmount || 0),
          policyType: normalizeReturnPolicyType(x.policyType) || 'RETURN_AND_REPLACEMENT',
          windowDays: Math.max(0, Math.floor(Number(x.windowDays ?? 7))),
        }))
    : [];

  return {
    id: typeof data.id === 'string' && data.id ? data.id : id,
    docId: id,
    returnRequestId: String(data.returnRequestId || ''),
    orderId: Number(data.orderId || 0),
    orderDocId: typeof data.orderDocId === 'string' ? data.orderDocId : undefined,
    userId: typeof data.userId === 'string' ? data.userId : undefined,
    customerName: String(data.customerName || 'Customer'),
    customerPhone: String(data.customerPhone || ''),
    pickupAddress: String(data.pickupAddress || 'Customer delivery address'),
    pincode: typeof data.pincode === 'string' ? data.pincode : undefined,
    sellerIds: Array.isArray(data.sellerIds)
      ? data.sellerIds.filter((s): s is string => typeof s === 'string')
      : [],
    sellerEmails: Array.isArray(data.sellerEmails)
      ? data.sellerEmails.filter((s): s is string => typeof s === 'string')
      : [],
    sellerNames: Array.isArray(data.sellerNames)
      ? data.sellerNames.filter((s): s is string => typeof s === 'string')
      : [],
    items,
    resolutionType: data.resolutionType === 'Replacement' ? 'Replacement' : 'Refund',
    returnReason: String(data.returnReason || ''),
    status,
    riderId: typeof data.riderId === 'string' ? data.riderId : undefined,
    riderName: typeof data.riderName === 'string' ? data.riderName : undefined,
    riderPhone: typeof data.riderPhone === 'string' ? data.riderPhone : undefined,
    riderEmail: typeof data.riderEmail === 'string' ? data.riderEmail : undefined,
    scheduledAt:
      typeof data.scheduledAt === 'string' && data.scheduledAt
        ? data.scheduledAt
        : new Date().toISOString(),
    pickedUpAt: typeof data.pickedUpAt === 'string' ? data.pickedUpAt : undefined,
    pickupVerificationNote:
      typeof data.pickupVerificationNote === 'string' ? data.pickupVerificationNote : undefined,
    pickupProofPhoto: typeof data.pickupProofPhoto === 'string' ? data.pickupProofPhoto : undefined,
    returnedToHubAt: typeof data.returnedToHubAt === 'string' ? data.returnedToHubAt : undefined,
    hubHandoverNote: typeof data.hubHandoverNote === 'string' ? data.hubHandoverNote : undefined,
    createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

// ============================================================================
// IMMUTABLE AUDIT LOG & NOTIFICATION HELPERS
// ============================================================================

function buildAuditEntry(params: {
  returnRequestId: string;
  orderId: number;
  actor: string;
  actorRole: 'customer' | 'seller' | 'rider' | 'admin' | 'system';
  action: string;
  oldStatus: ReturnLifecycleStatus | 'None';
  newStatus: ReturnLifecycleStatus;
  notes?: string;
  timestamp?: string;
}): ReturnAuditLogEntry {
  const ts = params.timestamp || new Date().toISOString();
  const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  return {
    id: `AUD-${params.returnRequestId}-${suffix}`,
    returnRequestId: params.returnRequestId,
    orderId: params.orderId,
    actor: params.actor.trim() || 'System',
    actorRole: params.actorRole,
    action: params.action,
    oldStatus: params.oldStatus,
    newStatus: params.newStatus,
    timestamp: ts,
    ...(params.notes ? { notes: params.notes.trim() } : {}),
  };
}

async function persistImmutableAuditEntry(entry: ReturnAuditLogEntry): Promise<void> {
  appendLocalReturnAuditLog(entry);
  if (auth.currentUser) {
    await setDoc(doc(db, 'return_audit_logs', entry.id), entry).catch(() => {});
  }
}

async function sendReturnNotification(params: {
  userId?: string;
  title: string;
  message: string;
  orderId: number;
  returnRequestId: string;
  pickupTaskId?: string;
  type?: string;
  recipientRole?: 'customer' | 'seller' | 'rider' | 'admin';
  urgent?: boolean;
  deepLink?: { route: string; targetId?: string | number; label?: string };
  deterministicId?: string;
}): Promise<void> {
  if (!auth.currentUser || !params.userId) return;
  const nowIso = new Date().toISOString();
  const safeDeterministic = (params.deterministicId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .slice(0, 120);
  const notifId =
    safeDeterministic ||
    `notif_ret_${params.returnRequestId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const resolvedType = params.type || 'return_update';
  await setDoc(
    doc(db, 'notifications', notifId),
    stripUndefined({
      id: notifId,
      userId: params.userId,
      recipientId: params.userId,
      recipientRole: params.recipientRole || 'customer',
      category: params.recipientRole === 'rider' ? 'delivery' : 'returns',
      title: params.title,
      body: params.message,
      message: params.message,
      type: resolvedType,
      orderId: params.orderId,
      returnRequestId: params.returnRequestId,
      pickupTaskId: params.pickupTaskId,
      urgent: params.urgent ? true : undefined,
      deepLink: params.deepLink || {
        route:
          params.recipientRole === 'rider'
            ? 'rider_pickups'
            : params.recipientRole === 'admin'
            ? 'admin_returns'
            : params.recipientRole === 'seller'
            ? 'seller_returns'
            : 'order',
        targetId: params.pickupTaskId || params.returnRequestId || params.orderId,
        label:
          params.recipientRole === 'rider'
            ? 'Open Return Pickup'
            : params.recipientRole === 'admin'
            ? 'Review Return'
            : 'Track Return',
      },
      read: false,
      isRead: false,
      created_at: nowIso,
      createdAt: nowIso,
    })
  ).catch(() => {});
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  Object.entries(obj).forEach(([k, v]) => {
    if (v !== undefined) out[k] = v;
  });
  return out;
}

// ============================================================================
// REAL-TIME SUBSCRIPTIONS (CUSTOMER, SELLER, ADMIN, REVERSE PICKUPS, AUDIT)
// ============================================================================

export function subscribeCustomerReturnRequests(
  identity: {
    uid?: string | null;
    numericId?: number | null;
    email?: string | null;
    phone?: string | null;
  },
  onUpdate: (requests: ReturnRequest[]) => void
): () => void {
  const uid = (identity.uid || '').trim();
  const localInitial = getLocalReturnRequestsForUser(identity);
  if (localInitial.length > 0) {
    onUpdate(localInitial);
  }

  if (!uid) {
    return () => {};
  }

  const q = query(collection(db, 'return_requests'), where('userId', '==', uid));
  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      const firestoreList = snapshot.docs.map((d) =>
        mapReturnRequestDoc(d.id, d.data() as Record<string, unknown>)
      );
      const fsIds = new Set(firestoreList.map((r) => r.id));
      const localOnly = getLocalReturnRequestsForUser(identity).filter((r) => !fsIds.has(r.id));
      const merged = [...firestoreList, ...localOnly].sort((a, b) =>
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );
      onUpdate(merged);
    },
    () => {
      onUpdate(getLocalReturnRequestsForUser(identity));
    }
  );

  return unsubscribe;
}

export function subscribeSellerReturnRequests(
  sellerIdentity: {
    uid?: string | null;
    id?: string | null;
    email?: string | null;
    storeName?: string | null;
  },
  onUpdate: (requests: ReturnRequest[]) => void
): () => void {
  const filterLocal = () =>
    getAllLocalReturnRequests().filter((r) => doesReturnRequestBelongToSeller(r, sellerIdentity));

  onUpdate(filterLocal());

  if (!auth.currentUser) {
    return () => {};
  }

  const unsubscribe = onSnapshot(
    collection(db, 'return_requests'),
    (snapshot) => {
      const firestoreList = snapshot.docs
        .map((d) => mapReturnRequestDoc(d.id, d.data() as Record<string, unknown>))
        .filter((r) => doesReturnRequestBelongToSeller(r, sellerIdentity));
      const fsIds = new Set(firestoreList.map((r) => r.id));
      const localOnly = filterLocal().filter((r) => !fsIds.has(r.id));
      const merged = [...firestoreList, ...localOnly].sort((a, b) =>
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );
      onUpdate(merged);
    },
    () => {
      onUpdate(filterLocal());
    }
  );

  return unsubscribe;
}

export function subscribeAllReturnRequests(
  onUpdate: (requests: ReturnRequest[]) => void
): () => void {
  onUpdate(getAllLocalReturnRequests());

  if (!auth.currentUser) {
    return () => {};
  }

  const unsubscribe = onSnapshot(
    collection(db, 'return_requests'),
    (snapshot) => {
      const firestoreList = snapshot.docs.map((d) =>
        mapReturnRequestDoc(d.id, d.data() as Record<string, unknown>)
      );
      const fsIds = new Set(firestoreList.map((r) => r.id));
      const localOnly = getAllLocalReturnRequests().filter((r) => !fsIds.has(r.id));
      const merged = [...firestoreList, ...localOnly].sort((a, b) =>
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );
      onUpdate(merged);
    },
    () => {
      onUpdate(getAllLocalReturnRequests());
    }
  );

  return unsubscribe;
}

export function subscribeReversePickups(
  filter: {
    role: 'admin' | 'rider' | 'seller';
    riderId?: string | null;
    riderEmail?: string | null;
    riderPhone?: string | null;
    sellerId?: string | null;
    sellerEmail?: string | null;
  },
  onUpdate: (tasks: ReversePickupTask[]) => void
): () => void {
  const matchesFilter = (task: ReversePickupTask): boolean => {
    if (filter.role === 'admin') return true;
    if (filter.role === 'seller') {
      const sId = (filter.sellerId || '').trim();
      const sEmail = (filter.sellerEmail || '').trim().toLowerCase();
      return (
        (Boolean(sId) && (task.sellerIds || []).includes(sId)) ||
        (Boolean(sEmail) &&
          (task.sellerEmails || []).some((e) => e.trim().toLowerCase() === sEmail))
      );
    }
    // Rider: show tasks assigned to this rider OR unassigned Scheduled pickups ready to claim
    const rId = (filter.riderId || '').trim();
    const rEmail = (filter.riderEmail || '').trim().toLowerCase();
    const rPhone = (filter.riderPhone || '').replace(/\D/g, '').slice(-10);
    if (!task.riderId && !task.riderEmail && task.status === 'Scheduled') {
      return true;
    }
    if (rId && task.riderId === rId) return true;
    if (rEmail && (task.riderEmail || '').trim().toLowerCase() === rEmail) return true;
    if (rPhone && (task.riderPhone || '').replace(/\D/g, '').slice(-10) === rPhone) return true;
    return false;
  };

  onUpdate(getAllLocalReversePickups().filter(matchesFilter));

  if (!auth.currentUser) {
    return () => {};
  }

  const unsubscribe = onSnapshot(
    collection(db, 'reverse_pickups'),
    (snapshot) => {
      const fsList = snapshot.docs
        .map((d) => mapReversePickupDoc(d.id, d.data() as Record<string, unknown>))
        .filter(matchesFilter);
      const fsIds = new Set(fsList.map((t) => t.id));
      const localOnly = getAllLocalReversePickups().filter(
        (t) => !fsIds.has(t.id) && matchesFilter(t)
      );
      const merged = [...fsList, ...localOnly].sort((a, b) =>
        String(b.scheduledAt || '').localeCompare(String(a.scheduledAt || ''))
      );
      onUpdate(merged);
    },
    () => {
      onUpdate(getAllLocalReversePickups().filter(matchesFilter));
    }
  );

  return unsubscribe;
}

export function subscribeReturnAuditLogs(
  onUpdate: (logs: ReturnAuditLogEntry[]) => void
): () => void {
  onUpdate(getAllLocalReturnAuditLogs());

  if (!auth.currentUser) {
    return () => {};
  }

  const unsubscribe = onSnapshot(
    collection(db, 'return_audit_logs'),
    (snapshot) => {
      const fsList = snapshot.docs.map((d) =>
        mapAuditEntry(d.data() as Record<string, unknown>, d.id)
      );
      const fsIds = new Set(fsList.map((e) => e.id));
      const localOnly = getAllLocalReturnAuditLogs().filter((e) => !fsIds.has(e.id));
      const merged = [...fsList, ...localOnly].sort((a, b) =>
        String(b.timestamp || '').localeCompare(String(a.timestamp || ''))
      );
      onUpdate(merged);
    },
    () => {
      onUpdate(getAllLocalReturnAuditLogs());
    }
  );

  return unsubscribe;
}

// ============================================================================
// PART 1: CUSTOMER SUBMISSION (ENHANCED WITH AUDIT LOG + ADDRESS/PAYMENT META)
// ============================================================================

export interface SubmitCustomerReturnPayload {
  order: Order;
  products: Product[];
  categories: Category[];
  existingReturnRequests: ReturnRequest[];
  selectedItems: {
    itemKey: string;
    quantity: number;
  }[];
  resolutionType: 'Refund' | 'Replacement';
  reasonCategory: StructuredReturnReason;
  description: string;
  evidenceImages: string[];
  codRefundDetails?: CodRefundPayoutDetails;
}

export function validateCodRefundDetails(
  details?: CodRefundPayoutDetails
): { valid: boolean; message?: string; sanitized?: CodRefundPayoutDetails } {
  if (!details) {
    return { valid: false, message: 'Please choose a refund payout method for your COD order.' };
  }

  if (details.method === 'wallet') {
    return { valid: true, sanitized: { method: 'wallet' } };
  }

  if (details.method === 'upi') {
    const upi = (details.upiId || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{2,64}@[a-z]{2,32}$/i.test(upi)) {
      return {
        valid: false,
        message: 'Please enter a valid UPI ID (for example: name@okhdfcbank or 9876543210@ybl).',
      };
    }
    return { valid: true, sanitized: { method: 'upi', upiId: upi } };
  }

  const holder = (details.accountHolderName || '').trim();
  const accNum = (details.accountNumber || '').replace(/\s+/g, '');
  const ifsc = (details.ifscCode || '').trim().toUpperCase();
  const bankName = (details.bankName || '').trim();

  if (holder.length < 2) {
    return { valid: false, message: 'Please enter the bank account holder name.' };
  }
  if (!/^\d{9,18}$/.test(accNum)) {
    return { valid: false, message: 'Bank account number must be 9 to 18 digits.' };
  }
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
    return {
      valid: false,
      message: 'Please enter a valid 11-character IFSC code (e.g., SBIN0001234).',
    };
  }
  return {
    valid: true,
    sanitized: {
      method: 'bank_transfer',
      accountHolderName: holder,
      accountNumber: accNum,
      ifscCode: ifsc,
      ...(bankName ? { bankName } : {}),
    },
  };
}

export async function submitCustomerReturnRequest(
  payload: SubmitCustomerReturnPayload
): Promise<{
  success: boolean;
  message: string;
  returnRequest?: ReturnRequest;
}> {
  const {
    order,
    products,
    categories,
    existingReturnRequests,
    selectedItems,
    resolutionType,
    reasonCategory,
    description,
    evidenceImages,
    codRefundDetails,
  } = payload;

  if (!selectedItems || selectedItems.length === 0) {
    return {
      success: false,
      message: 'Please select at least one eligible product to return or replace.',
    };
  }

  const cleanDescription = (description || '').trim();
  if (reasonCategory === 'Other' && cleanDescription.length < 8) {
    return {
      success: false,
      message: 'Please provide a brief description (at least 8 characters) when selecting "Other".',
    };
  }

  const resolvedReturnItems: ReturnRequestItem[] = [];
  const legacyOrderItemsSubset: OrderItem[] = [];
  const sellerIdsSet = new Set<string>();
  const sellerEmailsSet = new Set<string>();

  for (const sel of selectedItems) {
    const orderItem = (order.items || []).find((it) => getOrderItemKey(it) === sel.itemKey);
    if (!orderItem) {
      return {
        success: false,
        message: 'One of the selected items could not be matched to this order.',
      };
    }

    const evalRes = evaluateItemReturnEligibility(
      order,
      orderItem,
      products,
      categories,
      existingReturnRequests
    );

    if (!evalRes.eligible) {
      return {
        success: false,
        message: `${orderItem.product_name}: ${evalRes.blockMessage}`,
      };
    }

    const reqQty = Math.max(1, Math.floor(Number(sel.quantity || 1)));
    if (reqQty > evalRes.remainingReturnableQty) {
      return {
        success: false,
        message: `${orderItem.product_name}: Only ${evalRes.remainingReturnableQty} unit(s) eligible for return.`,
      };
    }

    if (resolutionType === 'Refund' && !evalRes.canRefund) {
      return {
        success: false,
        message: `${orderItem.product_name} is eligible for Replacement Only (refund not supported by policy).`,
      };
    }

    if (resolutionType === 'Replacement') {
      if (!evalRes.policy.allowsReplacement) {
        return {
          success: false,
          message: `${orderItem.product_name} does not support replacement under its return policy.`,
        };
      }
      if (evalRes.liveStock < reqQty) {
        return {
          success: false,
          message: `${orderItem.product_name} does not have enough stock (${evalRes.liveStock} available) for replacement.`,
        };
      }
    }

    const unitPrice = Math.max(0, Number(orderItem.price || 0));
    const lineAmount = Math.round(unitPrice * reqQty * 100) / 100;

    resolvedReturnItems.push({
      productId: orderItem.product_id,
      ...(orderItem.product_doc_id ? { productDocId: orderItem.product_doc_id } : {}),
      productName: orderItem.product_name,
      productImage: orderItem.product_image,
      ...(orderItem.selectedVariant ? { selectedVariant: orderItem.selectedVariant } : {}),
      ...(orderItem.sellerId ? { sellerId: orderItem.sellerId } : {}),
      ...(orderItem.sellerEmail ? { sellerEmail: orderItem.sellerEmail } : {}),
      ...(orderItem.sellerName ? { sellerName: orderItem.sellerName } : {}),
      unitPrice,
      orderedQuantity: Math.max(1, Math.floor(Number(orderItem.quantity || 1))),
      returnQuantity: reqQty,
      lineAmount,
      policyType: evalRes.policy.policyType,
      windowDays: evalRes.policy.windowDays,
    });

    legacyOrderItemsSubset.push({
      ...orderItem,
      quantity: reqQty,
    });

    if (orderItem.sellerId) sellerIdsSet.add(orderItem.sellerId);
    if (orderItem.sellerEmail) sellerEmailsSet.add(orderItem.sellerEmail.trim().toLowerCase());
  }

  const isCodOrder = isCodPaymentOrder(order);
  let sanitizedCodPayout: CodRefundPayoutDetails | undefined;
  if (isCodOrder && resolutionType === 'Refund') {
    const codCheck = validateCodRefundDetails(codRefundDetails);
    if (!codCheck.valid) {
      return { success: false, message: codCheck.message || 'Invalid COD refund payout details.' };
    }
    sanitizedCodPayout = codCheck.sanitized;
  }

  const cleanImages = (evidenceImages || [])
    .map((img) => img.trim())
    .filter(Boolean)
    .slice(0, 4);

  const nowIso = new Date().toISOString();
  const returnRequestId = `RET-${order.id}-${Date.now().toString(36).toUpperCase()}`;
  const combinedReason = cleanDescription
    ? `${reasonCategory} — ${cleanDescription}`
    : reasonCategory;
  const legacyResolution: 'Return' | 'Replace' =
    resolutionType === 'Replacement' ? 'Replace' : 'Return';
  const requestTotalAmount =
    Math.round(resolvedReturnItems.reduce((sum, it) => sum + it.lineAmount, 0) * 100) / 100;

  const ownerUid = (auth.currentUser?.uid || order.userId || String(order.user_id)).trim();
  const sellerIds =
    sellerIdsSet.size > 0 ? Array.from(sellerIdsSet) : order.sellerIds || [];
  const sellerEmails =
    sellerEmailsSet.size > 0 ? Array.from(sellerEmailsSet) : order.sellerEmails || [];
  const razorpayPaymentId =
    (order.razorpayPaymentId || order.razorpay_payment_id || '').trim() || undefined;

  const initialTimeline: ReturnTimelineEvent[] = [
    {
      status: 'Requested',
      timestamp: nowIso,
      actor: order.name || 'Customer',
      actorRole: 'customer',
      note: `${resolutionType} requested (${reasonCategory}) for ${resolvedReturnItems
        .map((i) => `${i.productName} ×${i.returnQuantity}`)
        .join(', ')}`,
    },
  ];

  const initialAudit = buildAuditEntry({
    returnRequestId,
    orderId: order.id,
    actor: order.name || order.customerEmail || 'Customer',
    actorRole: 'customer',
    action: 'RETURN_REQUESTED',
    oldStatus: 'None',
    newStatus: 'Requested',
    notes: `${resolutionType} requested (${reasonCategory}). Amount ₹${requestTotalAmount.toFixed(2)}.`,
    timestamp: nowIso,
  });

  const returnRecord: ReturnRequest = {
    id: returnRequestId,
    docId: returnRequestId,
    orderId: order.id,
    orderDocId: order.docId,
    orderNumber: order.orderNumber,
    userId: ownerUid,
    customerEmail: order.customerEmail || order.email,
    customerName: order.name,
    customerPhone: order.phone,
    customerAddress: order.address,
    customerPincode: order.pincode,
    resolution: legacyResolution,
    resolutionType,
    reasonCategory,
    reason: combinedReason,
    ...(cleanDescription ? { description: cleanDescription } : {}),
    ...(cleanImages[0] ? { proofPhoto: cleanImages[0] } : {}),
    evidenceImages: cleanImages,
    status: 'Requested',
    isCodOrder,
    paymentMethod: order.paymentMethod || (isCodOrder ? 'COD' : 'Online'),
    ...(razorpayPaymentId ? { razorpayPaymentId } : {}),
    ...(sanitizedCodPayout ? { codRefundDetails: sanitizedCodPayout } : {}),
    sellerIds,
    sellerEmails,
    items: legacyOrderItemsSubset,
    selectedItems: resolvedReturnItems,
    totalAmount: requestTotalAmount,
    deliveredAt: order.deliveredAt,
    timeline: initialTimeline,
    auditLog: [initialAudit],
    sellerDecision: 'pending',
    qcStatus: 'pending',
    inventoryCondition: 'pending',
    disputeStatus: 'none',
    created_at: nowIso,
    updatedAt: nowIso,
  };

  upsertLocalReturnRequest(returnRecord);
  await persistImmutableAuditEntry(initialAudit);
  requestOrderReturnLocal(order.id, {
    returnReason: combinedReason,
    returnResolution: legacyResolution,
    returnProofPhoto: cleanImages[0] || undefined,
    returnRequestId,
  });

  if (auth.currentUser && order.docId) {
    try {
      const firestorePayload = stripUndefined({
        ...returnRecord,
        userId: auth.currentUser.uid,
        description: cleanDescription,
        proofPhoto: cleanImages[0] || null,
      });

      await setDoc(doc(db, 'return_requests', returnRequestId), firestorePayload);

      const orderPatch: Record<string, unknown> = {
        status: 'Return Requested',
        returnReason: combinedReason,
        returnResolution: legacyResolution,
        returnRequestedAt: nowIso,
        returnRequestId,
        updatedAt: nowIso,
      };
      if (cleanImages[0]) {
        orderPatch.returnProofPhoto = cleanImages[0];
      }
      await updateDoc(doc(db, 'orders', order.docId), orderPatch).catch(() => {});

      await sendReturnNotification({
        userId: auth.currentUser.uid,
        title: `${resolutionType} Request Submitted`,
        message: `Request #${returnRequestId} for Order #${order.id} (${resolvedReturnItems.length} item${resolvedReturnItems.length > 1 ? 's' : ''}) has been received and is queued for review.`,
        orderId: order.id,
        returnRequestId,
        type: 'return_update',
        recipientRole: 'customer',
        deterministicId: `ret_sub_cust_${returnRequestId}`,
      });

      // Notify each involved seller about the new return/replacement request
      for (const sId of returnRecord.sellerIds || []) {
        if (!sId) continue;
        await sendReturnNotification({
          userId: sId,
          title: `New ${resolutionType} Request — Order #${order.id}`,
          message: `${returnRecord.customerName} requested a ${resolutionType.toLowerCase()} (#${returnRequestId}) for ₹${Math.round(returnRecord.totalAmount).toLocaleString('en-IN')}. Review within 24 hrs.`,
          orderId: order.id,
          returnRequestId,
          type: 'seller_return',
          recipientRole: 'seller',
          deterministicId: `ret_sub_seller_${returnRequestId}_${sId}`,
        });
      }

      // Notify Admin inbox for high-value return requests (>= ₹2,000) or monitoring
      if (returnRecord.totalAmount >= 2000) {
        await sendReturnNotification({
          userId: 'admin_inbox',
          title: `High-Value ${resolutionType} Request — Order #${order.id}`,
          message: `Request #${returnRequestId} worth ₹${Math.round(returnRecord.totalAmount).toLocaleString('en-IN')} submitted by ${returnRecord.customerName} (${returnRecord.reasonCategory}).`,
          orderId: order.id,
          returnRequestId,
          type: 'admin_return_escalation',
          recipientRole: 'admin',
          urgent: true,
          deepLink: {
            route: 'admin_returns',
            targetId: returnRequestId,
            label: 'Review Return',
          },
          deterministicId: `ret_sub_admin_${returnRequestId}`,
        });
      }

      return {
        success: true,
        returnRequest: returnRecord,
        message: `${resolutionType} request #${returnRequestId} submitted for Order #${order.id}. You can track real-time status under My Orders.`,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unable to sync with cloud right now.';
      return {
        success: true,
        returnRequest: returnRecord,
        message: `${resolutionType} request #${returnRequestId} saved on your device (${errMsg}).`,
      };
    }
  }

  return {
    success: true,
    returnRequest: returnRecord,
    message: `${resolutionType} request #${returnRequestId} submitted for Order #${order.id}. Track live updates under My Orders.`,
  };
}

// ============================================================================
// PART 2: REVERSE PICKUP CREATION & DELIVERY AGENT WORKFLOW
// ============================================================================

export async function createReversePickupTaskForReturn(params: {
  request: ReturnRequest;
  actor: string;
  actorRole: 'seller' | 'admin' | 'system';
  rider?: { id: string; name: string; phone?: string; email?: string };
  pickupAddressOverride?: string;
}): Promise<{ success: boolean; pickupTask?: ReversePickupTask; updatedRequest?: ReturnRequest; message: string }> {
  const { request, actor, actorRole, rider, pickupAddressOverride } = params;
  const existingTask = getAllLocalReversePickups().find(
    (t) => t.returnRequestId === request.id && t.status !== 'Cancelled'
  );
  if (existingTask) {
    return {
      success: true,
      pickupTask: existingTask,
      updatedRequest: request,
      message: `Reverse pickup task ${existingTask.id} is already scheduled.`,
    };
  }

  const nowIso = new Date().toISOString();
  const pickupId = `PU-${request.id}`;
  const oldStatus = normalizeReturnLifecycleStatus(request.status);
  const items: ReturnRequestItem[] =
    request.selectedItems && request.selectedItems.length > 0
      ? request.selectedItems
      : (request.items || []).map((it) => ({
          productId: it.product_id,
          productDocId: it.product_doc_id,
          productName: it.product_name,
          productImage: it.product_image,
          selectedVariant: it.selectedVariant,
          sellerId: it.sellerId,
          sellerEmail: it.sellerEmail,
          sellerName: it.sellerName,
          unitPrice: Number(it.price || 0),
          orderedQuantity: Math.max(1, Number(it.quantity || 1)),
          returnQuantity: Math.max(1, Number(it.quantity || 1)),
          lineAmount: Number(it.price || 0) * Math.max(1, Number(it.quantity || 1)),
          policyType: 'RETURN_AND_REPLACEMENT',
          windowDays: 7,
        }));

  const sellerNames = Array.from(
    new Set(items.map((i) => i.sellerName).filter((n): n is string => Boolean(n && n.trim())))
  );

  const pickupTask: ReversePickupTask = {
    id: pickupId,
    docId: pickupId,
    returnRequestId: request.id,
    orderId: request.orderId,
    ...(request.orderDocId ? { orderDocId: request.orderDocId } : {}),
    ...(request.userId ? { userId: request.userId } : {}),
    customerName: request.customerName,
    customerPhone: request.customerPhone,
    pickupAddress:
      (pickupAddressOverride || request.customerAddress || '').trim() ||
      'Customer registered delivery address',
    ...(request.customerPincode ? { pincode: request.customerPincode } : {}),
    sellerIds: request.sellerIds || [],
    sellerEmails: request.sellerEmails || [],
    sellerNames,
    items,
    resolutionType: request.resolutionType || 'Refund',
    returnReason: request.reasonCategory || request.reason,
    status: 'Scheduled',
    ...(rider?.id ? { riderId: rider.id } : {}),
    ...(rider?.name ? { riderName: rider.name } : {}),
    ...(rider?.phone ? { riderPhone: rider.phone } : {}),
    ...(rider?.email ? { riderEmail: rider.email } : {}),
    scheduledAt: nowIso,
    createdBy: actor,
    updatedAt: nowIso,
  };

  const timelineEvent: ReturnTimelineEvent = {
    status: 'Pickup Scheduled',
    timestamp: nowIso,
    actor,
    actorRole,
    note: rider?.name
      ? `Reverse pickup ${pickupId} scheduled & assigned to ${rider.name}.`
      : `Reverse pickup ${pickupId} automatically created for delivery agent pickup.`,
  };

  const auditEntry = buildAuditEntry({
    returnRequestId: request.id,
    orderId: request.orderId,
    actor,
    actorRole,
    action: 'REVERSE_PICKUP_SCHEDULED',
    oldStatus,
    newStatus: 'Pickup Scheduled',
    notes: timelineEvent.note,
    timestamp: nowIso,
  });

  const updatedRequest: ReturnRequest = {
    ...request,
    status: 'Pickup Scheduled',
    pickupTaskId: pickupId,
    pickupScheduledAt: nowIso,
    ...(rider?.id ? { pickupRiderId: rider.id } : {}),
    ...(rider?.name ? { pickupRiderName: rider.name } : {}),
    ...(rider?.phone ? { pickupRiderPhone: rider.phone } : {}),
    timeline: [...(request.timeline || []), timelineEvent],
    auditLog: [...(request.auditLog || []), auditEntry],
    updatedAt: nowIso,
  };

  upsertLocalReversePickup(pickupTask);
  upsertLocalReturnRequest(updatedRequest);
  await persistImmutableAuditEntry(auditEntry);

  if (auth.currentUser) {
    await setDoc(doc(db, 'reverse_pickups', pickupId), stripUndefined({ ...pickupTask })).catch(
      () => {}
    );
    await setDoc(
      doc(db, 'return_requests', request.docId || request.id),
      stripUndefined({
        status: 'Pickup Scheduled',
        pickupTaskId: pickupId,
        pickupScheduledAt: nowIso,
        pickupRiderId: updatedRequest.pickupRiderId,
        pickupRiderName: updatedRequest.pickupRiderName,
        pickupRiderPhone: updatedRequest.pickupRiderPhone,
        timeline: updatedRequest.timeline,
        auditLog: updatedRequest.auditLog,
        updatedAt: nowIso,
      }),
      { merge: true }
    ).catch(() => {});

    if (request.orderDocId) {
      await updateDoc(doc(db, 'orders', request.orderDocId), {
        status: 'Return Approved',
        updatedAt: nowIso,
      }).catch(() => {});
    }

    await sendReturnNotification({
      userId: request.userId,
      title: 'Reverse Pickup Scheduled',
      message: `Pickup task #${pickupId} has been created for your ${request.resolutionType.toLowerCase()} request #${request.id}.`,
      orderId: request.orderId,
      returnRequestId: request.id,
      pickupTaskId: pickupId,
      type: 'return_update',
      recipientRole: 'customer',
      deterministicId: `ret_pickup_cust_${pickupId}`,
    });

    if (rider?.id) {
      await sendReturnNotification({
        userId: rider.id,
        title: `Return Pickup Assigned — Order #${request.orderId}`,
        message: `Reverse pickup #${pickupId} from ${request.customerName} (${request.customerAddress || 'Customer doorstep'}). Tap to view pickup details.`,
        orderId: request.orderId,
        returnRequestId: request.id,
        pickupTaskId: pickupId,
        type: 'return_pickup',
        recipientRole: 'rider',
        urgent: true,
        deepLink: {
          route: 'rider_pickups',
          targetId: pickupId,
          label: 'Open Return Pickup',
        },
        deterministicId: `ret_pickup_rider_${pickupId}_${rider.id}`,
      });
    }
  }

  return {
    success: true,
    pickupTask,
    updatedRequest,
    message: `Reverse pickup task #${pickupId} scheduled.`,
  };
}

export async function assignRiderToReversePickup(params: {
  pickupTask: ReversePickupTask;
  request?: ReturnRequest;
  rider: { id: string; name: string; phone?: string; email?: string };
  actor: string;
}): Promise<{ success: boolean; pickupTask?: ReversePickupTask; message: string }> {
  const { pickupTask, request, rider, actor } = params;
  const nowIso = new Date().toISOString();

  const updatedTask: ReversePickupTask = {
    ...pickupTask,
    riderId: rider.id,
    riderName: rider.name,
    riderPhone: rider.phone,
    riderEmail: rider.email,
    updatedAt: nowIso,
  };

  upsertLocalReversePickup(updatedTask);

  const targetReq =
    request || getAllLocalReturnRequests().find((r) => r.id === pickupTask.returnRequestId);
  if (targetReq) {
    const currStatus = normalizeReturnLifecycleStatus(targetReq.status);
    const auditEntry = buildAuditEntry({
      returnRequestId: targetReq.id,
      orderId: targetReq.orderId,
      actor,
      actorRole: 'admin',
      action: 'PICKUP_RIDER_ASSIGNED',
      oldStatus: currStatus,
      newStatus: currStatus,
      notes: `Assigned delivery agent ${rider.name} (${rider.phone || rider.id}) to reverse pickup ${pickupTask.id}.`,
      timestamp: nowIso,
    });
    const updatedReq: ReturnRequest = {
      ...targetReq,
      pickupRiderId: rider.id,
      pickupRiderName: rider.name,
      pickupRiderPhone: rider.phone,
      auditLog: [...(targetReq.auditLog || []), auditEntry],
      updatedAt: nowIso,
    };
    upsertLocalReturnRequest(updatedReq);
    await persistImmutableAuditEntry(auditEntry);

    if (auth.currentUser) {
      await setDoc(
        doc(db, 'return_requests', targetReq.docId || targetReq.id),
        stripUndefined({
          pickupRiderId: rider.id,
          pickupRiderName: rider.name,
          pickupRiderPhone: rider.phone,
          auditLog: updatedReq.auditLog,
          updatedAt: nowIso,
        }),
        { merge: true }
      ).catch(() => {});
    }
  }

  if (auth.currentUser) {
    await setDoc(
      doc(db, 'reverse_pickups', pickupTask.docId || pickupTask.id),
      stripUndefined({
        riderId: rider.id,
        riderName: rider.name,
        riderPhone: rider.phone,
        riderEmail: rider.email,
        updatedAt: nowIso,
      }),
      { merge: true }
    ).catch(() => {});

    // Notify Delivery Partner immediately about assigned reverse pickup task
    await sendReturnNotification({
      userId: rider.id,
      title: `Return Pickup Assigned — Order #${pickupTask.orderId}`,
      message: `Collect ${pickupTask.items?.length || 1} return item(s) from ${pickupTask.customerName} (${pickupTask.pickupAddress}). Tap to open Return Pickups.`,
      orderId: pickupTask.orderId,
      returnRequestId: pickupTask.returnRequestId,
      pickupTaskId: pickupTask.id,
      type: 'return_pickup',
      recipientRole: 'rider',
      urgent: true,
      deepLink: {
        route: 'rider_pickups',
        targetId: pickupTask.id,
        label: 'Open Return Pickup',
      },
      deterministicId: `ret_assign_rider_${pickupTask.id}_${rider.id}`,
    });
  }

  return {
    success: true,
    pickupTask: updatedTask,
    message: `Assigned ${rider.name} to reverse pickup ${pickupTask.id}.`,
  };
}

export async function updateReversePickupStatus(params: {
  pickupTask: ReversePickupTask;
  request?: ReturnRequest;
  nextStatus: 'Picked Up' | 'Returned to Seller/Hub';
  riderId: string;
  riderName: string;
  riderPhone?: string;
  riderEmail?: string;
  verificationNote: string;
  proofPhoto?: string;
}): Promise<{
  success: boolean;
  pickupTask?: ReversePickupTask;
  updatedRequest?: ReturnRequest;
  message: string;
}> {
  const {
    pickupTask,
    request,
    nextStatus,
    riderId,
    riderName,
    riderPhone,
    riderEmail,
    verificationNote,
    proofPhoto,
  } = params;

  const cleanNote = (verificationNote || '').trim();
  if (nextStatus === 'Picked Up' && cleanNote.length < 3) {
    return {
      success: false,
      message: 'Please enter a pickup verification note (item condition / seal check).',
    };
  }

  const nowIso = new Date().toISOString();
  const updatedTask: ReversePickupTask = {
    ...pickupTask,
    status: nextStatus,
    riderId: pickupTask.riderId || riderId,
    riderName: pickupTask.riderName || riderName,
    riderPhone: pickupTask.riderPhone || riderPhone,
    riderEmail: pickupTask.riderEmail || riderEmail,
    ...(nextStatus === 'Picked Up'
      ? {
          pickedUpAt: nowIso,
          pickupVerificationNote: cleanNote,
          ...(proofPhoto ? { pickupProofPhoto: proofPhoto } : {}),
        }
      : {
          pickedUpAt: pickupTask.pickedUpAt || nowIso,
          returnedToHubAt: nowIso,
          hubHandoverNote: cleanNote || 'Handed over to Seller / Smart Basket Hub.',
        }),
    updatedAt: nowIso,
  };

  upsertLocalReversePickup(updatedTask);

  const targetReq =
    request || getAllLocalReturnRequests().find((r) => r.id === pickupTask.returnRequestId);
  let updatedRequest: ReturnRequest | undefined;

  if (targetReq) {
    const oldStatus = normalizeReturnLifecycleStatus(targetReq.status);
    const keepCompleted =
      oldStatus === 'Completed' ||
      oldStatus === 'Refund Initiated' ||
      oldStatus === 'Replacement Dispatched';
    const newReqStatus: ReturnLifecycleStatus = keepCompleted
      ? oldStatus
      : 'Picked Up & Verified';

    const noteText =
      nextStatus === 'Picked Up'
        ? `Picked up & verified by ${riderName}: ${cleanNote}`
        : `Returned to Seller/Hub by ${riderName}${cleanNote ? `: ${cleanNote}` : ''}. Refund/Replacement unlocked.`;

    const timelineEv: ReturnTimelineEvent = {
      status: newReqStatus,
      timestamp: nowIso,
      actor: riderName,
      actorRole: 'rider',
      note: noteText,
    };

    const auditEntry = buildAuditEntry({
      returnRequestId: targetReq.id,
      orderId: targetReq.orderId,
      actor: riderName,
      actorRole: 'rider',
      action:
        nextStatus === 'Picked Up' ? 'REVERSE_PICKUP_COLLECTED_VERIFIED' : 'RETURNED_TO_SELLER_HUB',
      oldStatus,
      newStatus: newReqStatus,
      notes: noteText,
      timestamp: nowIso,
    });

    updatedRequest = {
      ...targetReq,
      status: newReqStatus,
      pickupRiderId: updatedTask.riderId,
      pickupRiderName: updatedTask.riderName,
      pickupRiderPhone: updatedTask.riderPhone,
      pickedUpAt: updatedTask.pickedUpAt,
      pickupVerificationNote: updatedTask.pickupVerificationNote || targetReq.pickupVerificationNote,
      pickupProofPhoto: updatedTask.pickupProofPhoto || targetReq.pickupProofPhoto,
      ...(nextStatus === 'Returned to Seller/Hub'
        ? {
            hubHandoverAt: nowIso,
            hubHandoverNote: updatedTask.hubHandoverNote,
          }
        : {}),
      qcStatus: 'passed',
      qcVerifiedAt: targetReq.qcVerifiedAt || nowIso,
      qcNote: cleanNote || targetReq.qcNote,
      timeline: [...(targetReq.timeline || []), timelineEv],
      auditLog: [...(targetReq.auditLog || []), auditEntry],
      updatedAt: nowIso,
    };

    upsertLocalReturnRequest(updatedRequest);
    await persistImmutableAuditEntry(auditEntry);

    if (auth.currentUser) {
      await setDoc(
        doc(db, 'return_requests', targetReq.docId || targetReq.id),
        stripUndefined({
          status: updatedRequest.status,
          pickupRiderId: updatedRequest.pickupRiderId,
          pickupRiderName: updatedRequest.pickupRiderName,
          pickupRiderPhone: updatedRequest.pickupRiderPhone,
          pickedUpAt: updatedRequest.pickedUpAt,
          pickupVerificationNote: updatedRequest.pickupVerificationNote,
          pickupProofPhoto: updatedRequest.pickupProofPhoto,
          hubHandoverAt: updatedRequest.hubHandoverAt,
          hubHandoverNote: updatedRequest.hubHandoverNote,
          qcStatus: updatedRequest.qcStatus,
          qcVerifiedAt: updatedRequest.qcVerifiedAt,
          qcNote: updatedRequest.qcNote,
          timeline: updatedRequest.timeline,
          auditLog: updatedRequest.auditLog,
          updatedAt: nowIso,
        }),
        { merge: true }
      ).catch(() => {});

      await sendReturnNotification({
        userId: targetReq.userId,
        title:
          nextStatus === 'Picked Up'
            ? 'Return Item Picked Up & Verified'
            : 'Return Item Reached Seller / Hub',
        message:
          nextStatus === 'Picked Up'
            ? `Your return item for Order #${targetReq.orderId} has been picked up and verified by ${riderName}.`
            : `Your returned item for Order #${targetReq.orderId} has reached Seller/Hub. Your ${targetReq.resolutionType.toLowerCase()} is now unlocked for processing.`,
        orderId: targetReq.orderId,
        returnRequestId: targetReq.id,
      });
    }
  }

  if (auth.currentUser) {
    await setDoc(
      doc(db, 'reverse_pickups', pickupTask.docId || pickupTask.id),
      stripUndefined({ ...updatedTask }),
      { merge: true }
    ).catch(() => {});
  }

  return {
    success: true,
    pickupTask: updatedTask,
    updatedRequest,
    message:
      nextStatus === 'Picked Up'
        ? `Pickup #${pickupTask.id} marked Picked Up & Verified.`
        : `Pickup #${pickupTask.id} handed over to Seller/Hub — refund/replacement unlocked.`,
  };
}

// ============================================================================
// PART 2: SELLER DECISION (APPROVE OR REJECT / DISPUTE WITH COUNTER-EVIDENCE)
// ============================================================================

export async function submitSellerReturnDecision(params: {
  request: ReturnRequest;
  sellerIdentity: {
    uid?: string | null;
    id?: string | null;
    email?: string | null;
    storeName?: string | null;
  };
  decision: 'approve' | 'reject';
  explanation: string;
  counterEvidenceImages?: string[];
}): Promise<{
  success: boolean;
  updatedRequest?: ReturnRequest;
  pickupTask?: ReversePickupTask;
  message: string;
}> {
  const { request, sellerIdentity, decision, explanation, counterEvidenceImages } = params;

  if (!doesReturnRequestBelongToSeller(request, sellerIdentity)) {
    return {
      success: false,
      message: 'Access denied: this return request does not belong to your store.',
    };
  }

  const cleanExplanation = (explanation || '').trim();
  if (cleanExplanation.length < 5) {
    return {
      success: false,
      message: 'Please provide a clear explanation (at least 5 characters) for your decision.',
    };
  }

  const currentStatus = normalizeReturnLifecycleStatus(request.status);
  if (
    currentStatus === 'Completed' ||
    currentStatus === 'Refund Initiated' ||
    currentStatus === 'Replacement Dispatched'
  ) {
    return {
      success: false,
      message: `Cannot change seller decision once request is "${currentStatus}".`,
    };
  }

  const nowIso = new Date().toISOString();
  const sellerActor =
    (sellerIdentity.storeName || sellerIdentity.email || sellerIdentity.uid || 'Seller').trim();
  const cleanCounterImages = (counterEvidenceImages || [])
    .map((img) => img.trim())
    .filter(Boolean)
    .slice(0, 4);

  const newStatus: ReturnLifecycleStatus = decision === 'approve' ? 'Approved' : 'Rejected';

  const timelineEv: ReturnTimelineEvent = {
    status: newStatus,
    timestamp: nowIso,
    actor: sellerActor,
    actorRole: 'seller',
    note:
      decision === 'approve'
        ? `Approved by Seller (${sellerActor}): ${cleanExplanation}`
        : `Rejected by Seller (${sellerActor}): ${cleanExplanation}`,
  };

  const auditEntry = buildAuditEntry({
    returnRequestId: request.id,
    orderId: request.orderId,
    actor: sellerActor,
    actorRole: 'seller',
    action: decision === 'approve' ? 'SELLER_APPROVED' : 'SELLER_REJECTED',
    oldStatus: currentStatus,
    newStatus,
    notes: `${cleanExplanation}${
      cleanCounterImages.length > 0 ? ` (${cleanCounterImages.length} counter-evidence photo(s))` : ''
    }`,
    timestamp: nowIso,
  });

  let updatedRequest: ReturnRequest = {
    ...request,
    status: newStatus,
    sellerDecision: decision === 'approve' ? 'approved' : 'rejected',
    sellerNote: cleanExplanation,
    sellerCounterEvidenceImages: cleanCounterImages,
    sellerDecidedAt: nowIso,
    sellerDecidedBy: sellerActor,
    ...(decision === 'reject' ? { rejectionReason: cleanExplanation } : { rejectionReason: undefined }),
    timeline: [...(request.timeline || []), timelineEv],
    auditLog: [...(request.auditLog || []), auditEntry],
    updatedAt: nowIso,
  };

  upsertLocalReturnRequest(updatedRequest);
  await persistImmutableAuditEntry(auditEntry);

  if (auth.currentUser) {
    await setDoc(
      doc(db, 'return_requests', request.docId || request.id),
      stripUndefined({
        status: updatedRequest.status,
        sellerDecision: updatedRequest.sellerDecision,
        sellerNote: updatedRequest.sellerNote,
        sellerCounterEvidenceImages: updatedRequest.sellerCounterEvidenceImages,
        sellerDecidedAt: updatedRequest.sellerDecidedAt,
        sellerDecidedBy: updatedRequest.sellerDecidedBy,
        rejectionReason: decision === 'reject' ? cleanExplanation : null,
        timeline: updatedRequest.timeline,
        auditLog: updatedRequest.auditLog,
        updatedAt: nowIso,
      }),
      { merge: true }
    ).catch(() => {});

    await sendReturnNotification({
      userId: request.userId,
      title:
        decision === 'approve'
          ? `${request.resolutionType} Approved by Seller`
          : `${request.resolutionType} Rejected by Seller`,
      message:
        decision === 'approve'
          ? `Seller approved request #${request.id}. Reverse pickup is being scheduled.`
          : `Seller rejected request #${request.id}: ${cleanExplanation}. You may raise a dispute with Smart Basket Admin if you disagree.`,
      orderId: request.orderId,
      returnRequestId: request.id,
    });
  }

  // Auto-create Reverse Pickup task upon approval
  let pickupTask: ReversePickupTask | undefined;
  if (decision === 'approve' && getGlobalReturnPolicyLocal().autoCreateReversePickupOnApproval) {
    const pickupRes = await createReversePickupTaskForReturn({
      request: updatedRequest,
      actor: sellerActor,
      actorRole: 'seller',
    });
    if (pickupRes.success && pickupRes.updatedRequest) {
      updatedRequest = pickupRes.updatedRequest;
      pickupTask = pickupRes.pickupTask;
    }
  }

  return {
    success: true,
    updatedRequest,
    pickupTask,
    message:
      decision === 'approve'
        ? `Request #${request.id} approved and Reverse Pickup task created.`
        : `Request #${request.id} rejected with explanation recorded.`,
  };
}

// ============================================================================
// PART 2: CUSTOMER DISPUTE ESCALATION TO ADMIN
// ============================================================================

export async function raiseCustomerReturnDispute(params: {
  request: ReturnRequest;
  disputeReason: string;
  customerActor?: string;
}): Promise<{ success: boolean; updatedRequest?: ReturnRequest; message: string }> {
  const { request, disputeReason, customerActor } = params;
  const cleanReason = (disputeReason || '').trim();
  if (cleanReason.length < 8) {
    return {
      success: false,
      message: 'Please explain why you are disputing this rejection (at least 8 characters).',
    };
  }

  const currentStatus = normalizeReturnLifecycleStatus(request.status);
  if (currentStatus !== 'Rejected') {
    return {
      success: false,
      message: 'Disputes can only be raised on rejected return/replacement requests.',
    };
  }
  if (request.disputeStatus === 'open') {
    return {
      success: false,
      message: 'A dispute is already open and under review by Smart Basket Admin.',
    };
  }
  if (request.disputeStatus === 'resolved') {
    return {
      success: false,
      message: 'Admin has already issued a final dispute decision for this request.',
    };
  }

  const nowIso = new Date().toISOString();
  const actor = (customerActor || request.customerName || 'Customer').trim();

  const timelineEv: ReturnTimelineEvent = {
    status: 'Under Review',
    timestamp: nowIso,
    actor,
    actorRole: 'customer',
    note: `Customer escalated dispute to Admin: ${cleanReason}`,
  };

  const auditEntry = buildAuditEntry({
    returnRequestId: request.id,
    orderId: request.orderId,
    actor,
    actorRole: 'customer',
    action: 'CUSTOMER_DISPUTE_RAISED',
    oldStatus: 'Rejected',
    newStatus: 'Under Review',
    notes: cleanReason,
    timestamp: nowIso,
  });

  const updatedRequest: ReturnRequest = {
    ...request,
    status: 'Under Review',
    disputeStatus: 'open',
    disputeReason: cleanReason,
    disputeRaisedAt: nowIso,
    timeline: [...(request.timeline || []), timelineEv],
    auditLog: [...(request.auditLog || []), auditEntry],
    updatedAt: nowIso,
  };

  upsertLocalReturnRequest(updatedRequest);
  await persistImmutableAuditEntry(auditEntry);

  if (auth.currentUser) {
    await setDoc(
      doc(db, 'return_requests', request.docId || request.id),
      stripUndefined({
        status: 'Under Review',
        disputeStatus: 'open',
        disputeReason: cleanReason,
        disputeRaisedAt: nowIso,
        timeline: updatedRequest.timeline,
        auditLog: updatedRequest.auditLog,
        updatedAt: nowIso,
      }),
      { merge: true }
    ).catch(() => {});

    await sendReturnNotification({
      userId: request.userId,
      title: 'Dispute Escalated to Admin',
      message: `Your dispute for request #${request.id} is now Under Review by Smart Basket Admin.`,
      orderId: request.orderId,
      returnRequestId: request.id,
      type: 'return_update',
      recipientRole: 'customer',
      deterministicId: `ret_dispute_cust_${request.id}`,
    });

    await sendReturnNotification({
      userId: 'admin_inbox',
      title: `Escalated Return Dispute — Order #${request.orderId}`,
      message: `${request.customerName} disputed Seller rejection on Return #${request.id} (₹${Math.round(request.totalAmount).toLocaleString('en-IN')}): "${cleanReason.slice(0, 110)}"`,
      orderId: request.orderId,
      returnRequestId: request.id,
      type: 'admin_return_escalation',
      recipientRole: 'admin',
      urgent: true,
      deepLink: {
        route: 'admin_returns',
        targetId: request.id,
        label: 'Resolve Dispute',
      },
      deterministicId: `ret_dispute_admin_${request.id}`,
    });
  }

  return {
    success: true,
    updatedRequest,
    message: `Dispute raised for #${request.id}. Smart Basket Admin will review both sides and issue a final decision.`,
  };
}

// ============================================================================
// PART 2: ADMIN DECISION, SELLER OVERRIDE & DISPUTE RESOLUTION
// ============================================================================

export type AdminReturnDecisionAction =
  | 'approve'
  | 'reject'
  | 'override_approve'
  | 'resolve_dispute_approve'
  | 'resolve_dispute_reject';

export async function submitAdminReturnDecision(params: {
  request: ReturnRequest;
  adminActor: string;
  action: AdminReturnDecisionAction;
  adminNote: string;
  autoSchedulePickup?: boolean;
}): Promise<{
  success: boolean;
  updatedRequest?: ReturnRequest;
  pickupTask?: ReversePickupTask;
  message: string;
}> {
  const { request, adminActor, action, adminNote, autoSchedulePickup = true } = params;
  const cleanNote = (adminNote || '').trim();
  if (cleanNote.length < 5) {
    return {
      success: false,
      message: 'Please provide an Admin decision note (at least 5 characters) for the audit log.',
    };
  }

  const oldStatus = normalizeReturnLifecycleStatus(request.status);
  if (oldStatus === 'Completed') {
    return {
      success: false,
      message: 'This return request is already completed.',
    };
  }

  const isApprove =
    action === 'approve' ||
    action === 'override_approve' ||
    action === 'resolve_dispute_approve';
  const isDisputeResolution =
    action === 'resolve_dispute_approve' ||
    action === 'resolve_dispute_reject' ||
    request.disputeStatus === 'open';

  const newStatus: ReturnLifecycleStatus = isApprove ? 'Approved' : 'Rejected';
  const nowIso = new Date().toISOString();

  const auditActionMap: Record<AdminReturnDecisionAction, string> = {
    approve: 'ADMIN_APPROVED',
    reject: 'ADMIN_REJECTED',
    override_approve: 'ADMIN_OVERRIDE_SELLER_APPROVE',
    resolve_dispute_approve: 'ADMIN_DISPUTE_RESOLVED_APPROVED',
    resolve_dispute_reject: 'ADMIN_DISPUTE_RESOLVED_REJECTED',
  };

  const timelineEv: ReturnTimelineEvent = {
    status: newStatus,
    timestamp: nowIso,
    actor: adminActor,
    actorRole: 'admin',
    note: `${
      isDisputeResolution
        ? isApprove
          ? 'Dispute resolved in Customer favour by Admin'
          : 'Dispute closed — Seller rejection upheld by Admin'
        : action === 'override_approve'
        ? 'Admin overrode Seller decision and Approved'
        : isApprove
        ? 'Approved by Admin'
        : 'Rejected by Admin'
    }: ${cleanNote}`,
  };

  const auditEntry = buildAuditEntry({
    returnRequestId: request.id,
    orderId: request.orderId,
    actor: adminActor,
    actorRole: 'admin',
    action: auditActionMap[action],
    oldStatus,
    newStatus,
    notes: cleanNote,
    timestamp: nowIso,
  });

  let updatedRequest: ReturnRequest = {
    ...request,
    status: newStatus,
    adminResolutionNote: cleanNote,
    rejectionReason: isApprove ? undefined : cleanNote,
    ...(isDisputeResolution
      ? {
          disputeStatus: 'resolved',
          disputeResolvedAt: nowIso,
          disputeResolvedBy: adminActor,
        }
      : {}),
    timeline: [...(request.timeline || []), timelineEv],
    auditLog: [...(request.auditLog || []), auditEntry],
    updatedAt: nowIso,
  };

  upsertLocalReturnRequest(updatedRequest);
  await persistImmutableAuditEntry(auditEntry);

  if (auth.currentUser) {
    await setDoc(
      doc(db, 'return_requests', request.docId || request.id),
      stripUndefined({
        status: updatedRequest.status,
        adminResolutionNote: cleanNote,
        rejectionReason: isApprove ? null : cleanNote,
        disputeStatus: updatedRequest.disputeStatus,
        disputeResolvedAt: updatedRequest.disputeResolvedAt,
        disputeResolvedBy: updatedRequest.disputeResolvedBy,
        timeline: updatedRequest.timeline,
        auditLog: updatedRequest.auditLog,
        updatedAt: nowIso,
      }),
      { merge: true }
    ).catch(() => {});

    await sendReturnNotification({
      userId: request.userId,
      title: isDisputeResolution
        ? isApprove
          ? 'Dispute Approved by Admin'
          : 'Dispute Closed by Admin'
        : isApprove
        ? 'Return Request Approved by Admin'
        : 'Return Request Rejected by Admin',
      message: `${timelineEv.note}`,
      orderId: request.orderId,
      returnRequestId: request.id,
    });
  }

  let pickupTask: ReversePickupTask | undefined;
  if (
    isApprove &&
    autoSchedulePickup &&
    getGlobalReturnPolicyLocal().autoCreateReversePickupOnApproval &&
    !updatedRequest.pickupTaskId
  ) {
    const pickupRes = await createReversePickupTaskForReturn({
      request: updatedRequest,
      actor: adminActor,
      actorRole: 'admin',
    });
    if (pickupRes.success && pickupRes.updatedRequest) {
      updatedRequest = pickupRes.updatedRequest;
      pickupTask = pickupRes.pickupTask;
    }
  }

  return {
    success: true,
    updatedRequest,
    pickupTask,
    message: isApprove
      ? `Admin approved #${request.id}${pickupTask ? ` and scheduled pickup #${pickupTask.id}` : ''}.`
      : `Admin rejected #${request.id} and recorded final notes.`,
  };
}

// ============================================================================
// PART 2: RETURNED INVENTORY TRACKING & IDEMPOTENT RESTOCK
// ============================================================================

export async function recordReturnedInventoryQc(params: {
  request: ReturnRequest;
  adminActor: string;
  condition: 'restockable' | 'damaged';
  qcNote: string;
  restockNow?: boolean;
}): Promise<{ success: boolean; updatedRequest?: ReturnRequest; restockedUnits: number; message: string }> {
  const { request, adminActor, condition, qcNote, restockNow = true } = params;
  const cleanNote = (qcNote || '').trim();
  const nowIso = new Date().toISOString();
  const currentStatus = normalizeReturnLifecycleStatus(request.status);

  let restockedUnits = 0;
  let inventoryRestockedAt = request.inventoryRestockedAt;

  if (condition === 'restockable' && restockNow && !request.inventoryRestockedAt) {
    const items = request.selectedItems || [];
    for (const item of items) {
      const qty = Math.max(1, Math.floor(Number(item.returnQuantity || 1)));
      restockedUnits += qty;
      if (auth.currentUser && item.productDocId) {
        await updateDoc(doc(db, 'products', item.productDocId), {
          stock: increment(qty),
          updatedAt: nowIso,
        }).catch(() => {});
      }
    }
    inventoryRestockedAt = nowIso;
  }

  const auditEntry = buildAuditEntry({
    returnRequestId: request.id,
    orderId: request.orderId,
    actor: adminActor,
    actorRole: 'admin',
    action: condition === 'restockable' ? 'INVENTORY_QC_RESTOCKED' : 'INVENTORY_QC_DAMAGED',
    oldStatus: currentStatus,
    newStatus: currentStatus,
    notes:
      condition === 'restockable'
        ? `Returned stock marked Restockable${restockedUnits > 0 ? ` (+${restockedUnits} unit(s) restored)` : ''}. ${cleanNote}`
        : `Returned stock marked Damaged / Non-Restockable. ${cleanNote}`,
    timestamp: nowIso,
  });

  const updatedRequest: ReturnRequest = {
    ...request,
    inventoryCondition: condition,
    inventoryRestockedAt,
    qcStatus: 'passed',
    qcVerifiedAt: request.qcVerifiedAt || nowIso,
    qcNote: cleanNote || request.qcNote,
    auditLog: [...(request.auditLog || []), auditEntry],
    updatedAt: nowIso,
  };

  upsertLocalReturnRequest(updatedRequest);
  await persistImmutableAuditEntry(auditEntry);

  if (auth.currentUser) {
    await setDoc(
      doc(db, 'return_requests', request.docId || request.id),
      stripUndefined({
        inventoryCondition: updatedRequest.inventoryCondition,
        inventoryRestockedAt: updatedRequest.inventoryRestockedAt,
        qcStatus: updatedRequest.qcStatus,
        qcVerifiedAt: updatedRequest.qcVerifiedAt,
        qcNote: updatedRequest.qcNote,
        auditLog: updatedRequest.auditLog,
        updatedAt: nowIso,
      }),
      { merge: true }
    ).catch(() => {});
  }

  return {
    success: true,
    updatedRequest,
    restockedUnits,
    message:
      condition === 'restockable'
        ? restockedUnits > 0
          ? `Inventory QC saved and ${restockedUnits} unit(s) restored to stock.`
          : 'Inventory QC marked Restockable (already restocked earlier).'
        : 'Returned items logged as Damaged / Write-off (not restocked).',
  };
}

// ============================================================================
// PART 2: REFUND GUARDRAILS, IDEMPOTENCY LOCKS & PAYMENT GATEWAY PROCESSING
// ============================================================================

export function buildRefundIdempotencyKey(request: ReturnRequest): string {
  const itemSig = (request.selectedItems || [])
    .map((it) => `${it.productId}x${it.returnQuantity}`)
    .sort()
    .join('_');
  const raw = `reflock_${request.id}_${request.orderId}_${itemSig || 'all'}`;
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

export function isReturnVerifiedForRefund(request: ReturnRequest): boolean {
  const status = normalizeReturnLifecycleStatus(request.status);
  return (
    status === 'Picked Up & Verified' ||
    status === 'Refund Initiated' ||
    Boolean(request.pickedUpAt) ||
    Boolean(request.hubHandoverAt) ||
    request.qcStatus === 'passed'
  );
}

export interface ProcessReturnRefundParams {
  request: ReturnRequest;
  parentOrder?: Order;
  adminActor: string;
  deductionAmount?: number;
  deductionReason?: string;
  codPayoutReference?: string;
  allowAdminOverride?: boolean;
  overrideReason?: string;
  /** Optional injectable gateway executor for automated end-to-end verification tests */
  onlineGatewayExecutor?: (
    input: ProcessRazorpayRefundInput
  ) => Promise<ProcessRazorpayRefundCallResult>;
}

export async function processReturnRefund(params: ProcessReturnRefundParams): Promise<{
  success: boolean;
  updatedRequest?: ReturnRequest;
  refundId?: string;
  netRefundAmount?: number;
  message: string;
}> {
  const {
    request,
    parentOrder,
    adminActor,
    deductionAmount = 0,
    deductionReason = '',
    codPayoutReference = '',
    allowAdminOverride = false,
    overrideReason = '',
    onlineGatewayExecutor,
  } = params;

  const oldStatus = normalizeReturnLifecycleStatus(request.status);
  const lockKey = buildRefundIdempotencyKey(request);

  // 1. STRICT IDEMPOTENCY LOCK CHECK (prevents duplicate refunds across clicks/sessions)
  const localLocks = readLocalRefundLocks();
  if (
    oldStatus === 'Completed' ||
    request.refundCompletedAt ||
    request.refundGatewayId ||
    localLocks[lockKey]
  ) {
    const existingRef =
      request.refundGatewayId || request.refundPayoutReference || localLocks[lockKey]?.refundId || lockKey;
    return {
      success: false,
      message: `Duplicate refund blocked: refund (${existingRef}) has already been completed for request #${request.id}.`,
    };
  }

  // 2. STRICT VERIFICATION GUARDRAIL (never complete refund before Picked Up & Verified or explicit Admin override)
  const verified = isReturnVerifiedForRefund(request);
  const cleanOverrideReason = overrideReason.trim();
  if (!verified) {
    if (!allowAdminOverride || cleanOverrideReason.length < 5) {
      return {
        success: false,
        message:
          'Refund blocked: returned item must reach "Picked Up & Verified" (or Returned to Hub) before refunding, unless an explicit Admin Override reason is recorded.',
      };
    }
  }

  // 3. PARTIAL / FULL REFUND MATH & CUMULATIVE ORDER CAP
  const grossReturnAmount = Math.round(Number(request.totalAmount || 0) * 100) / 100;
  const cleanDeduction = Math.max(0, Math.round(Number(deductionAmount || 0) * 100) / 100);
  const cleanDeductionReason = deductionReason.trim();

  if (grossReturnAmount <= 0) {
    return { success: false, message: 'Return request has zero refundable amount.' };
  }
  if (cleanDeduction >= grossReturnAmount) {
    return {
      success: false,
      message: `Deduction (₹${cleanDeduction}) cannot equal or exceed refundable amount (₹${grossReturnAmount}).`,
    };
  }
  if (cleanDeduction > 0 && cleanDeductionReason.length < 3) {
    return {
      success: false,
      message: 'Please enter a brief reason for the agreed partial deduction.',
    };
  }

  const netRefundAmount = Math.round((grossReturnAmount - cleanDeduction) * 100) / 100;

  const orderTotal = Math.round(
    Number(parentOrder?.total ?? parentOrder?.total_amount ?? 0) * 100
  ) / 100;
  const alreadyRefunded = Math.round(Number(parentOrder?.refundedAmount || 0) * 100) / 100;
  if (orderTotal > 0 && alreadyRefunded + netRefundAmount > orderTotal + 0.01) {
    return {
      success: false,
      message: `Refund amount ₹${netRefundAmount.toFixed(2)} exceeds remaining refundable order balance (₹${Math.max(0, orderTotal - alreadyRefunded).toFixed(2)}).`,
    };
  }

  const nowIso = new Date().toISOString();
  const isCod = request.isCodOrder === true || (parentOrder ? isCodPaymentOrder(parentOrder) : false);

  // ==========================================================================
  // ROUTE A: ONLINE PAYMENT REFUND (RAZORPAY GATEWAY -> ORIGINAL PAYMENT METHOD)
  // ==========================================================================
  if (!isCod) {
    const razorpayPaymentId = (
      request.razorpayPaymentId ||
      parentOrder?.razorpayPaymentId ||
      parentOrder?.razorpay_payment_id ||
      ''
    ).trim();

    if (!/^pay_[a-zA-Z0-9]+$/.test(razorpayPaymentId)) {
      return {
        success: false,
        message:
          'Online refund blocked: verified Razorpay payment ID (pay_...) not found on this order. Refund was NOT marked completed.',
      };
    }

    // Mark Refund Initiated first before calling gateway
    const initAudit = buildAuditEntry({
      returnRequestId: request.id,
      orderId: request.orderId,
      actor: adminActor,
      actorRole: 'admin',
      action: 'REFUND_INITIATED_ONLINE',
      oldStatus,
      newStatus: 'Refund Initiated',
      notes: `Initiating Razorpay refund of ₹${netRefundAmount.toFixed(2)} to original payment method (${razorpayPaymentId})${
        cleanDeduction > 0 ? ` after ₹${cleanDeduction.toFixed(2)} deduction (${cleanDeductionReason})` : ''
      }.`,
      timestamp: nowIso,
    });

    const initiatedRequest: ReturnRequest = {
      ...request,
      status: 'Refund Initiated',
      refundInitiatedAt: nowIso,
      refundIdempotencyKey: lockKey,
      refundDeductionAmount: cleanDeduction,
      ...(cleanDeductionReason ? { refundDeductionReason: cleanDeductionReason } : {}),
      refundNetAmount: netRefundAmount,
      refundAdminOverride: allowAdminOverride,
      ...(allowAdminOverride ? { refundAdminOverrideReason: cleanOverrideReason } : {}),
      timeline: [
        ...(request.timeline || []),
        {
          status: 'Refund Initiated',
          timestamp: nowIso,
          actor: adminActor,
          actorRole: 'admin',
          note: `Razorpay refund of ₹${netRefundAmount.toFixed(2)} initiated to original payment method.`,
        },
      ],
      auditLog: [...(request.auditLog || []), initAudit],
      updatedAt: nowIso,
    };

    upsertLocalReturnRequest(initiatedRequest);
    await persistImmutableAuditEntry(initAudit);

    const executor = onlineGatewayExecutor || callProcessRazorpayRefundCloudFunction;
    const gatewayResult = await executor({
      razorpay_payment_id: razorpayPaymentId,
      amount: netRefundAmount,
      reason:
        cleanDeduction > 0
          ? `Partial refund for Return #${request.id} (Deduction: ${cleanDeductionReason})`
          : `Return refund for #${request.id} (Order #${request.orderId})`,
      returnRequestId: request.id,
      orderDocId: request.orderDocId || parentOrder?.docId,
      idempotencyKey: lockKey,
      allowAdminOverride,
      overrideReason: allowAdminOverride ? cleanOverrideReason : undefined,
    });

    if (gatewayResult.status !== 'ok') {
      const failMsg =
        gatewayResult.status === 'business_error'
          ? gatewayResult.message
          : gatewayResult.reason;
      const failAudit = buildAuditEntry({
        returnRequestId: request.id,
        orderId: request.orderId,
        actor: adminActor,
        actorRole: 'admin',
        action: 'REFUND_GATEWAY_FAILED',
        oldStatus: 'Refund Initiated',
        newStatus: 'Refund Initiated',
        notes: `Razorpay gateway did not confirm refund: ${failMsg}`,
      });
      const failedState: ReturnRequest = {
        ...initiatedRequest,
        auditLog: [...(initiatedRequest.auditLog || []), failAudit],
        updatedAt: new Date().toISOString(),
      };
      upsertLocalReturnRequest(failedState);
      await persistImmutableAuditEntry(failAudit);

      return {
        success: false,
        updatedRequest: failedState,
        message: `${failMsg} (Refund remains in "Refund Initiated" and was NOT marked Completed.)`,
      };
    }

    // Confirmed by Razorpay server!
    const completedIso = gatewayResult.data.refundedAt || new Date().toISOString();
    const confirmedRefundId = gatewayResult.data.refundId;
    const confirmedAmount = gatewayResult.data.amountInr || netRefundAmount;

    writeLocalRefundLock({
      lockId: lockKey,
      returnRequestId: request.id,
      orderId: request.orderId,
      refundId: confirmedRefundId,
      amountInr: confirmedAmount,
      method: 'Original Payment Method (Razorpay)',
      status: 'COMPLETED',
      completedAt: completedIso,
    });

    const completeAudit = buildAuditEntry({
      returnRequestId: request.id,
      orderId: request.orderId,
      actor: adminActor,
      actorRole: 'admin',
      action: 'REFUND_COMPLETED_ONLINE',
      oldStatus: 'Refund Initiated',
      newStatus: 'Completed',
      notes: `Confirmed Razorpay refund ${confirmedRefundId} for ₹${confirmedAmount.toFixed(2)} back to original payment method.`,
      timestamp: completedIso,
    });

    const completedRequest: ReturnRequest = {
      ...initiatedRequest,
      status: 'Completed',
      refundGatewayId: confirmedRefundId,
      refundPayoutReference: confirmedRefundId,
      refundMethodUsed: 'Original Payment Method (Razorpay)',
      refundNetAmount: confirmedAmount,
      refundCompletedAt: completedIso,
      timeline: [
        ...(initiatedRequest.timeline || []),
        {
          status: 'Completed',
          timestamp: completedIso,
          actor: adminActor,
          actorRole: 'admin',
          note: `Refund of ₹${confirmedAmount.toFixed(2)} completed via Razorpay (${confirmedRefundId}).`,
        },
      ],
      auditLog: [...(initiatedRequest.auditLog || []), completeAudit],
      updatedAt: completedIso,
    };

    upsertLocalReturnRequest(completedRequest);
    await persistImmutableAuditEntry(completeAudit);

    await sendReturnNotification({
      userId: request.userId,
      title: 'Refund Completed to Original Payment Method',
      message: `₹${confirmedAmount.toFixed(2)} refunded via Razorpay (Ref: ${confirmedRefundId}) for Order #${request.orderId}.`,
      orderId: request.orderId,
      returnRequestId: request.id,
    });

    return {
      success: true,
      updatedRequest: completedRequest,
      refundId: confirmedRefundId,
      netRefundAmount: confirmedAmount,
      message: `Online refund of ₹${confirmedAmount.toFixed(2)} confirmed by Razorpay (${confirmedRefundId}).`,
    };
  }

  // ==========================================================================
  // ROUTE B: COD ORDER REFUND (SMART BASKET WALLET / VERIFIED UPI / BANK TRANSFER)
  // ==========================================================================
  const payoutDetails = request.codRefundDetails || { method: 'wallet' as const };
  const isWalletPayout = payoutDetails.method === 'wallet';
  const cleanPayoutRef = codPayoutReference.trim();

  if (!isWalletPayout && cleanPayoutRef.length < 4) {
    return {
      success: false,
      message:
        payoutDetails.method === 'upi'
          ? 'Please enter the confirmed UPI UTR / Transaction Reference before marking this COD refund Completed.'
          : 'Please enter the confirmed Bank IMPS/NEFT Reference before marking this COD refund Completed.',
    };
  }

  const finalPayoutRef = isWalletPayout
    ? `SB-WALLET-${request.id}`
    : cleanPayoutRef;
  const payoutMethodLabel =
    payoutDetails.method === 'wallet'
      ? 'Smart Basket Wallet'
      : payoutDetails.method === 'upi'
      ? `COD UPI Transfer (${payoutDetails.upiId || 'Verified UPI'})`
      : `COD Bank Transfer (${payoutDetails.accountHolderName || 'Verified Bank'} · ${payoutDetails.ifscCode || ''})`;

  // Enforce Firestore atomic lock for COD refunds when authenticated
  if (auth.currentUser) {
    try {
      const lockRef = doc(db, 'refund_locks', lockKey);
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(lockRef);
        if (snap.exists()) {
          throw new Error('DUPLICATE_REFUND_LOCK');
        }
        tx.set(lockRef, {
          id: lockKey,
          returnRequestId: request.id,
          orderId: request.orderId,
          orderDocId: request.orderDocId || parentOrder?.docId || null,
          refundId: finalPayoutRef,
          amountInr: netRefundAmount,
          method: payoutMethodLabel,
          status: 'COMPLETED',
          allowAdminOverride,
          overrideReason: allowAdminOverride ? cleanOverrideReason : null,
          createdBy: adminActor,
          createdAt: nowIso,
          completedAt: nowIso,
        });
      });
    } catch (lockErr) {
      if (lockErr instanceof Error && lockErr.message === 'DUPLICATE_REFUND_LOCK') {
        return {
          success: false,
          message: `Duplicate refund blocked: a refund lock (${lockKey}) already exists in Firestore for request #${request.id}.`,
        };
      }
      // Continue safely in local/demo sessions where admin rules might not apply
    }

    // Credit Smart Basket Wallet if customer chose Wallet
    if (isWalletPayout && request.userId) {
      const walletCoins = Math.round(netRefundAmount);
      await setDoc(
        doc(db, 'users', request.userId),
        {
          smartCoinsBalance: increment(walletCoins),
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});

      await setDoc(doc(db, 'wallet_transactions', `tx_refund_${lockKey}`), {
        id: `tx_refund_${lockKey}`,
        userId: request.userId,
        type: 'refund_credit',
        coins: walletCoins,
        orderId: request.orderId,
        description: `COD Return Refund ₹${netRefundAmount.toFixed(2)} credited for Order #${request.orderId} (${request.id})`,
        created_at: nowIso,
      }).catch(() => {});
    }
  }

  writeLocalRefundLock({
    lockId: lockKey,
    returnRequestId: request.id,
    orderId: request.orderId,
    refundId: finalPayoutRef,
    amountInr: netRefundAmount,
    method: payoutMethodLabel,
    status: 'COMPLETED',
    completedAt: nowIso,
  });

  const auditNote = `COD refund of ₹${netRefundAmount.toFixed(2)} completed via ${payoutMethodLabel} (Ref: ${finalPayoutRef})${
    cleanDeduction > 0 ? ` after ₹${cleanDeduction.toFixed(2)} deduction (${cleanDeductionReason})` : ''
  }${allowAdminOverride ? ` [Admin Override: ${cleanOverrideReason}]` : ''}.`;

  const completeAudit = buildAuditEntry({
    returnRequestId: request.id,
    orderId: request.orderId,
    actor: adminActor,
    actorRole: 'admin',
    action: 'REFUND_COMPLETED_COD',
    oldStatus,
    newStatus: 'Completed',
    notes: auditNote,
    timestamp: nowIso,
  });

  const completedRequest: ReturnRequest = {
    ...request,
    status: 'Completed',
    refundGatewayId: finalPayoutRef,
    refundPayoutReference: finalPayoutRef,
    refundMethodUsed: payoutMethodLabel,
    refundIdempotencyKey: lockKey,
    refundDeductionAmount: cleanDeduction,
    ...(cleanDeductionReason ? { refundDeductionReason: cleanDeductionReason } : {}),
    refundNetAmount: netRefundAmount,
    refundAdminOverride: allowAdminOverride,
    ...(allowAdminOverride ? { refundAdminOverrideReason: cleanOverrideReason } : {}),
    refundInitiatedAt: nowIso,
    refundCompletedAt: nowIso,
    timeline: [
      ...(request.timeline || []),
      {
        status: 'Refund Initiated',
        timestamp: nowIso,
        actor: adminActor,
        actorRole: 'admin',
        note: `COD refund of ₹${netRefundAmount.toFixed(2)} initiated to ${payoutMethodLabel}.`,
      },
      {
        status: 'Completed',
        timestamp: nowIso,
        actor: adminActor,
        actorRole: 'admin',
        note: auditNote,
      },
    ],
    auditLog: [...(request.auditLog || []), completeAudit],
    updatedAt: nowIso,
  };

  upsertLocalReturnRequest(completedRequest);
  await persistImmutableAuditEntry(completeAudit);

  if (auth.currentUser) {
    await setDoc(
      doc(db, 'return_requests', request.docId || request.id),
      stripUndefined({
        status: 'Completed',
        refundGatewayId: finalPayoutRef,
        refundPayoutReference: finalPayoutRef,
        refundMethodUsed: payoutMethodLabel,
        refundIdempotencyKey: lockKey,
        refundDeductionAmount: cleanDeduction,
        refundDeductionReason: cleanDeductionReason || null,
        refundNetAmount: netRefundAmount,
        refundAdminOverride: allowAdminOverride,
        refundAdminOverrideReason: allowAdminOverride ? cleanOverrideReason : null,
        refundInitiatedAt: nowIso,
        refundCompletedAt: nowIso,
        timeline: completedRequest.timeline,
        auditLog: completedRequest.auditLog,
        updatedAt: nowIso,
      }),
      { merge: true }
    ).catch(() => {});

    const orderDocId = request.orderDocId || parentOrder?.docId;
    if (orderDocId) {
      const nextRefunded = Math.round((alreadyRefunded + netRefundAmount) * 100) / 100;
      const isFullOrder = orderTotal <= 0 || nextRefunded >= orderTotal - 0.5;
      const orderPatch: Record<string, unknown> = {
        refundedAmount: nextRefunded,
        refundStatus: isFullOrder ? 'refunded' : 'partial',
        updatedAt: nowIso,
      };
      if (isFullOrder) {
        orderPatch.status = 'Refunded';
      }
      await updateDoc(doc(db, 'orders', orderDocId), orderPatch).catch(() => {});
    }

    await sendReturnNotification({
      userId: request.userId,
      title: 'COD Refund Completed',
      message: `₹${netRefundAmount.toFixed(2)} refunded via ${payoutMethodLabel} (Ref: ${finalPayoutRef}) for Order #${request.orderId}.`,
      orderId: request.orderId,
      returnRequestId: request.id,
    });
  }

  return {
    success: true,
    updatedRequest: completedRequest,
    refundId: finalPayoutRef,
    netRefundAmount,
    message: `COD refund of ₹${netRefundAmount.toFixed(2)} completed via ${payoutMethodLabel} (Ref: ${finalPayoutRef}).`,
  };
}

// ============================================================================
// PART 2: REPLACEMENT ORDER DISPATCH & COMPLETION
// ============================================================================

export async function dispatchReplacementOrder(params: {
  request: ReturnRequest;
  products: Product[];
  adminActor: string;
  dispatchNote?: string;
  allowAdminOverride?: boolean;
  overrideReason?: string;
}): Promise<{
  success: boolean;
  updatedRequest?: ReturnRequest;
  replacementOrderId?: string;
  replacementOrder?: Order;
  message: string;
}> {
  const {
    request,
    products,
    adminActor,
    dispatchNote = '',
    allowAdminOverride = false,
    overrideReason = '',
  } = params;

  if (request.replacementOrderId) {
    return {
      success: false,
      message: `Replacement order ${request.replacementOrderId} has already been dispatched for request #${request.id}.`,
    };
  }

  const verified = isReturnVerifiedForRefund(request);
  const cleanOverrideReason = overrideReason.trim();
  if (!verified && (!allowAdminOverride || cleanOverrideReason.length < 5)) {
    return {
      success: false,
      message:
        'Replacement dispatch blocked: returned item must be Picked Up & Verified first (or provide an explicit Admin Override reason).',
    };
  }

  const items = request.selectedItems || [];
  if (items.length === 0) {
    return { success: false, message: 'No items found on this replacement request.' };
  }

  // Validate live stock for replacement items
  for (const item of items) {
    const matched = products.find(
      (p) =>
        (item.productDocId && p.docId === item.productDocId) ||
        p.id === item.productId
    );
    if (matched) {
      const liveStock = Math.max(0, Number(matched.stock ?? 0));
      if (liveStock < item.returnQuantity) {
        return {
          success: false,
          message: `Insufficient stock for replacement of "${item.productName}" (${liveStock} in stock, ${item.returnQuantity} required).`,
        };
      }
    }
  }

  const nowIso = new Date().toISOString();
  const numericReplacementId = Math.floor(Date.now() % 900000) + 100000;
  const replacementOrderId = `SB-REP-${request.orderId}-${Date.now().toString(36).toUpperCase().slice(-4)}`;
  const oldStatus = normalizeReturnLifecycleStatus(request.status);

  const replacementOrderItems: OrderItem[] = items.map((it, idx) => ({
    id: idx + 1,
    order_id: numericReplacementId,
    product_id: it.productId,
    product_doc_id: it.productDocId,
    product_name: it.productName,
    product_image: it.productImage,
    selectedVariant: it.selectedVariant,
    sellerId: it.sellerId,
    sellerEmail: it.sellerEmail,
    sellerName: it.sellerName,
    price: 0,
    quantity: it.returnQuantity,
  }));

  const replacementOrder: Order = {
    id: numericReplacementId,
    docId: replacementOrderId,
    orderNumber: replacementOrderId,
    user_id: Number(request.orderId || 0),
    userId: request.userId,
    customerEmail: request.customerEmail,
    name: request.customerName,
    phone: request.customerPhone,
    address: request.customerAddress || 'Customer delivery address',
    pincode: request.customerPincode || '',
    total_amount: 0,
    total: 0,
    status: 'Confirmed',
    paymentMethod: 'Replacement (Free)',
    paymentStatus: 'PAID',
    sellerIds: request.sellerIds || [],
    sellerEmails: request.sellerEmails || [],
    items: replacementOrderItems,
    isReplacementOrder: true,
    replacementForOrderId: request.orderId,
    replacementForReturnId: request.id,
    created_at: nowIso,
  };

  const noteText = `Replacement order #${replacementOrderId} created & dispatched${
    dispatchNote.trim() ? `: ${dispatchNote.trim()}` : ''
  }${allowAdminOverride ? ` [Admin Override: ${cleanOverrideReason}]` : ''}.`;

  const auditEntry = buildAuditEntry({
    returnRequestId: request.id,
    orderId: request.orderId,
    actor: adminActor,
    actorRole: 'admin',
    action: 'REPLACEMENT_ORDER_DISPATCHED',
    oldStatus,
    newStatus: 'Replacement Dispatched',
    notes: noteText,
    timestamp: nowIso,
  });

  const updatedRequest: ReturnRequest = {
    ...request,
    status: 'Replacement Dispatched',
    replacementOrderId,
    replacementOrderNumericId: numericReplacementId,
    replacementDispatchedAt: nowIso,
    timeline: [
      ...(request.timeline || []),
      {
        status: 'Replacement Dispatched',
        timestamp: nowIso,
        actor: adminActor,
        actorRole: 'admin',
        note: noteText,
      },
    ],
    auditLog: [...(request.auditLog || []), auditEntry],
    updatedAt: nowIso,
  };

  upsertLocalReturnRequest(updatedRequest);
  await persistImmutableAuditEntry(auditEntry);

  if (auth.currentUser) {
    // Create linked replacement order in Firestore `orders`
    await setDoc(doc(db, 'orders', replacementOrderId), stripUndefined({ ...replacementOrder })).catch(
      () => {}
    );

    // Deduct stock for dispatched replacement units
    for (const item of items) {
      if (item.productDocId) {
        await updateDoc(doc(db, 'products', item.productDocId), {
          stock: increment(-item.returnQuantity),
          updatedAt: nowIso,
        }).catch(() => {});
      }
    }

    await setDoc(
      doc(db, 'return_requests', request.docId || request.id),
      stripUndefined({
        status: 'Replacement Dispatched',
        replacementOrderId,
        replacementOrderNumericId: numericReplacementId,
        replacementDispatchedAt: nowIso,
        timeline: updatedRequest.timeline,
        auditLog: updatedRequest.auditLog,
        updatedAt: nowIso,
      }),
      { merge: true }
    ).catch(() => {});

    await sendReturnNotification({
      userId: request.userId,
      title: 'Replacement Order Dispatched',
      message: `Your replacement order #${replacementOrderId} for Order #${request.orderId} has been dispatched.`,
      orderId: request.orderId,
      returnRequestId: request.id,
    });
  }

  return {
    success: true,
    updatedRequest,
    replacementOrderId,
    replacementOrder,
    message: `Replacement order #${replacementOrderId} created and dispatched.`,
  };
}

export async function markReplacementCompleted(params: {
  request: ReturnRequest;
  adminActor: string;
  note?: string;
}): Promise<{ success: boolean; updatedRequest?: ReturnRequest; message: string }> {
  const { request, adminActor, note = 'Replacement delivered to customer.' } = params;
  const oldStatus = normalizeReturnLifecycleStatus(request.status);
  if (oldStatus !== 'Replacement Dispatched') {
    return {
      success: false,
      message: 'Replacement can only be marked Completed after it has been dispatched.',
    };
  }

  const nowIso = new Date().toISOString();
  const auditEntry = buildAuditEntry({
    returnRequestId: request.id,
    orderId: request.orderId,
    actor: adminActor,
    actorRole: 'admin',
    action: 'REPLACEMENT_COMPLETED',
    oldStatus,
    newStatus: 'Completed',
    notes: note,
    timestamp: nowIso,
  });

  const updatedRequest: ReturnRequest = {
    ...request,
    status: 'Completed',
    replacementCompletedAt: nowIso,
    timeline: [
      ...(request.timeline || []),
      {
        status: 'Completed',
        timestamp: nowIso,
        actor: adminActor,
        actorRole: 'admin',
        note,
      },
    ],
    auditLog: [...(request.auditLog || []), auditEntry],
    updatedAt: nowIso,
  };

  upsertLocalReturnRequest(updatedRequest);
  await persistImmutableAuditEntry(auditEntry);

  if (auth.currentUser) {
    await setDoc(
      doc(db, 'return_requests', request.docId || request.id),
      stripUndefined({
        status: 'Completed',
        replacementCompletedAt: nowIso,
        timeline: updatedRequest.timeline,
        auditLog: updatedRequest.auditLog,
        updatedAt: nowIso,
      }),
      { merge: true }
    ).catch(() => {});

    if (request.replacementOrderId) {
      await updateDoc(doc(db, 'orders', request.replacementOrderId), {
        status: 'Delivered',
        deliveredAt: nowIso,
        updatedAt: nowIso,
      }).catch(() => {});
    }

    await sendReturnNotification({
      userId: request.userId,
      title: 'Replacement Completed',
      message: `Your replacement order #${request.replacementOrderId || request.id} has been delivered and closed.`,
      orderId: request.orderId,
      returnRequestId: request.id,
    });
  }

  return {
    success: true,
    updatedRequest,
    message: `Replacement request #${request.id} marked Completed.`,
  };
}

/** Utility helper to verify whether a refund lock already exists locally (used by UI badges & tests) */
export function hasCompletedRefundLock(request: ReturnRequest): boolean {
  const lockKey = buildRefundIdempotencyKey(request);
  const localLocks = readLocalRefundLocks();
  return Boolean(
    request.refundCompletedAt ||
      request.refundGatewayId ||
      localLocks[lockKey] ||
      normalizeReturnLifecycleStatus(request.status) === 'Completed'
  );
}

/** Helper to check live Firestore lock document if needed */
export async function checkFirestoreRefundLock(lockKey: string): Promise<boolean> {
  if (!auth.currentUser) return false;
  try {
    const snap = await getDoc(doc(db, 'refund_locks', lockKey));
    return snap.exists() && (snap.data() as Record<string, unknown>).status === 'COMPLETED';
  } catch {
    return false;
  }
}
