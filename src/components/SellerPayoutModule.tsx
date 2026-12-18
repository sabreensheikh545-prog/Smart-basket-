import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  History,
  Lock,
  Percent,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { collection, doc, onSnapshot, query, setDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import {
  PRIMARY_STORE_OWNER_EMAIL,
  markSellerPayoutPaidFirestore,
  rejectSellerPayoutFirestore,
  requestSellerPayoutFirestore,
  saveStoreSettingsFirestore,
  subscribeAllOrdersFirestore,
  subscribeAllSellersFirestore,
  subscribePayoutRequestsFirestore,
  subscribeSellerOrdersFirestore,
  subscribeSellerPayoutRequestsFirestore,
  subscribeSellerProfileFirestore,
  updateSellerCommissionFirestore,
} from '../services/firestoreService';
import {
  subscribeAllReturnRequests,
  subscribeSellerReturnRequests,
} from '../services/returnRequestService';
import {
  Category,
  DEFAULT_SELLER_COMMISSION_PERCENT,
  Order,
  PayoutRequest,
  Product,
  ReturnRequest,
  SecuritySettings,
  SellerProfile,
  StoreSettings,
  User,
  calculateSellerOrderCommission,
  formatINR,
  getOrderStatusLabel,
  normalizeOrderStatus,
  normalizeSellerStatus,
} from '../types';

export interface SellerPayoutModuleProps {
  role?: 'seller' | 'admin';
  currentUser: User | null;
  orders?: Order[];
  products: Product[];
  categories: Category[];
  storeSettings: StoreSettings;
  securitySettings?: SecuritySettings;
  isVerifiedAdmin?: boolean;
  adminName?: string;
}

type SellerTab = 'breakdown' | 'request' | 'history';
type AdminTab = 'requests' | 'commissions' | 'sellers' | 'transactions';
type OrderEligibilityFilter = 'all' | 'eligible' | 'cancelled_refunded' | 'disputed_unverified' | 'in_progress';
type OrderEligibilityCategory = 'eligible' | 'cancelled_refunded' | 'disputed' | 'unverified' | 'in_progress';
type PayoutWorkflowStatus = 'pending' | 'approved' | 'paid' | 'rejected';

interface PayoutApprovalMeta {
  stage: 'approved' | 'paid' | 'rejected';
  approvedAt?: string;
  approvedBy?: string;
  utrNumber?: string;
}

interface OrderEarningRow {
  orderKey: string;
  orderId: number;
  orderDisplayId: string;
  dateIso: string;
  sellerId: string;
  sellerName: string;
  customerName: string;
  itemsSummary: string;
  paymentMethod: string;
  paymentStatusLabel: string;
  orderStatusLabel: string;
  eligibility: OrderEligibilityCategory;
  eligibilityLabel: string;
  exclusionReason: string;
  grossOrderValue: number;
  commissionPercent: number;
  commissionAmount: number;
  deductionAdjustment: number;
  refundCancellationAmount: number;
  netPayableAmount: number;
}

interface PayoutHistoryRow {
  id: string;
  sellerId: string;
  sellerEmail: string;
  storeName: string;
  ownerName: string;
  requestedAt: string;
  approvedAt?: string;
  approvedBy?: string;
  resolvedAt?: string;
  amount: number;
  maskedDestination: string;
  methodStatus: string;
  workflowStatus: PayoutWorkflowStatus;
  rawRequest?: PayoutRequest;
  utrNumber?: string;
  paidBy?: string;
  rejectionReason?: string;
  rejectedBy?: string;
}

interface SellerEarningsAggregate {
  seller: SellerProfile;
  sellerKey: string;
  maskedSellerId: string;
  commissionPercent: number;
  commissionSource: 'Custom Rate' | 'Global Default';
  totalOrderCount: number;
  totalSales: number;
  totalSalesOrderCount: number;
  grossOrderValue: number;
  eligibleGrossTotal: number;
  eligibleOrderCount: number;
  smartBasketCommission: number;
  effectiveCommissionPercent: number;
  eligibleDeductions: number;
  deductionsAdjustments: number;
  deductionsOrderCount: number;
  refundsCancellations: number;
  refundsCancellationsCount: number;
  cancelledCount: number;
  refundedCount: number;
  excludedDisputedCount: number;
  excludedUnverifiedCount: number;
  inProgressOrderCount: number;
  inProgressValue: number;
  netPayableEarnings: number;
  pendingPayoutTotal: number;
  approvedPayoutTotal: number;
  completedPayoutsTotal: number;
  availableForPayout: number;
  rows: OrderEarningRow[];
}

const APPROVAL_META_STORAGE_KEY = 'smart_basket_payout_approval_stages_v1';
const SENSITIVE_CREDENTIAL_PATTERN =
  /\b(password|passwd|pwd|upi\s*pin|mpin|atm\s*pin|tpin|pin|otp|cvv|cvc|passcode|netbanking\s*pass|secret\s*key)\b/i;
const UPI_ID_PATTERN = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,32}$/;
const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

const roundMoney = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);
const normEmail = (v?: string | null) => String(v || '').trim().toLowerCase();

function fmtDate(iso?: string, withTime = false): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

function maskUpiHandle(raw: string): string {
  const clean = raw.trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 0) return 'UPI · ••••';
  const local = clean.slice(0, at);
  const provider = clean.slice(at + 1);
  return local.length <= 3
    ? `UPI · ${local[0] || '*'}•••@${provider}`
    : `UPI · ${local.slice(0, 2)}••••${local.slice(-2)}@${provider}`;
}

function maskBankRef(bankName: string, accountNumber: string, ifsc: string, holderName?: string): string {
  const last4 = accountNumber.replace(/\D/g, '').slice(-4);
  const holder = (holderName || '').trim().slice(0, 24);
  return `Bank · ${bankName.trim().slice(0, 28) || 'Bank'} · A/C ••••${last4} · IFSC ${ifsc
    .trim()
    .toUpperCase()}${holder ? ` · ${holder}` : ''}`;
}

function maskExistingRef(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (SENSITIVE_CREDENTIAL_PATTERN.test(clean)) return 'Masked Payout Reference (Redacted)';
  if (clean.includes('••••')) return clean;
  if (UPI_ID_PATTERN.test(clean)) return maskUpiHandle(clean);
  const maskedDigits = clean.replace(/\b\d{9,18}\b/g, (m) => `••••${m.slice(-4)}`);
  if (maskedDigits !== clean) return maskedDigits.startsWith('Bank') ? maskedDigits : `Bank · ${maskedDigits}`;
  const upiToken = clean.match(/[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+/);
  if (upiToken) return maskUpiHandle(upiToken[0]);
  return clean.length > 6 ? `Ref · ${clean.slice(0, 2)}••••${clean.slice(-4)}` : 'Ref · ••••';
}

function maskSellerId(id?: string): string {
  const clean = String(id || '').trim();
  if (!clean) return '—';
  return clean.length <= 8 ? clean : `${clean.slice(0, 4)}…${clean.slice(-4)}`;
}

function csvCell(v: string | number): string {
  const raw = String(v ?? '');
  const isNumeric = typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(raw.trim());
  const safe = !isNumeric && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function downloadCsv(filename: string, headers: string[], dataRows: Array<Array<string | number>>) {
  const csv = [headers.map(csvCell).join(','), ...dataRows.map((row) => row.map(csvCell).join(','))].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function readLocalApprovalMeta(scopeKey?: string): Record<string, PayoutApprovalMeta> {
  try {
    const key = scopeKey ? `${APPROVAL_META_STORAGE_KEY}_${scopeKey}` : APPROVAL_META_STORAGE_KEY;
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, PayoutApprovalMeta>) : {};
  } catch {
    return {};
  }
}

function saveLocalApprovalMeta(next: Record<string, PayoutApprovalMeta>, scopeKey?: string) {
  try {
    const key = scopeKey ? `${APPROVAL_META_STORAGE_KEY}_${scopeKey}` : APPROVAL_META_STORAGE_KEY;
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function evaluateReturnState(req?: ReturnRequest | null) {
  if (!req) return { isDisputed: false, isRefundSettled: false, reason: '' };
  const st = String(req.status || '').toLowerCase();
  const isRefundSettled = st === 'refund_completed' || st === 'refunded' || st === 'refund_initiated';
  if (req.disputeStatus === 'open' || st === 'disputed') {
    return {
      isDisputed: true,
      isRefundSettled,
      reason: req.disputeReason ? `Open dispute: ${req.disputeReason}` : 'Open dispute under review',
    };
  }
  const closed = new Set(['rejected', 'seller_rejected', 'closed', 'cancelled', 'replacement_completed']);
  if (!isRefundSettled && !closed.has(st)) {
    return { isDisputed: true, isRefundSettled: false, reason: `Active return/claim (${st.replace(/_/g, ' ')})` };
  }
  return { isDisputed: false, isRefundSettled, reason: '' };
}

function buildSellerIdentitySets(seller: SellerProfile, products: Product[], fallbackUser?: User | null) {
  const idSet = new Set<string>();
  const emailSet = new Set<string>();
  const productIdSet = new Set<number>();

  [seller.uid, seller.id, seller.docId, fallbackUser?.uid, fallbackUser?.docId].forEach(
    (id) => id && idSet.add(String(id).trim())
  );
  [seller.email, seller.businessEmail, fallbackUser?.email].forEach(
    (em) => em && emailSet.add(normEmail(em))
  );
  products.forEach((p) => {
    const sid = String(p.sellerId || '').trim();
    const em = normEmail(p.sellerEmail);
    if ((sid && idSet.has(sid)) || (em && emailSet.has(em))) productIdSet.add(p.id);
  });

  return {
    primarySellerId: (seller.uid || seller.docId || seller.id || fallbackUser?.uid || '').trim(),
    primaryEmail: normEmail(seller.email || fallbackUser?.email),
    idSet,
    emailSet,
    productIdSet,
  };
}

function computeSellerEarnings(params: {
  seller: SellerProfile;
  orders: Order[];
  returns: ReturnRequest[];
  products: Product[];
  categories: Category[];
  storeSettings: StoreSettings;
  payoutRowsForSeller: PayoutHistoryRow[];
  fallbackUser?: User | null;
}): SellerEarningsAggregate {
  const { seller, orders, returns, products, categories, storeSettings, payoutRowsForSeller, fallbackUser } = params;
  const idInfo = buildSellerIdentitySets(seller, products, fallbackUser);

  const retByOrderId = new Map<number, ReturnRequest>();
  const retByDocId = new Map<string, ReturnRequest>();
  returns.forEach((ret) => {
    if (typeof ret.orderId === 'number' && !retByOrderId.has(ret.orderId)) retByOrderId.set(ret.orderId, ret);
    if (ret.orderDocId && !retByDocId.has(ret.orderDocId)) retByDocId.set(ret.orderDocId, ret);
  });

  const seen = new Set<string>();
  const rows: OrderEarningRow[] = [];
  let grossOrderValue = 0;
  let totalSales = 0;
  let totalSalesOrderCount = 0;
  let eligibleGrossTotal = 0;
  let eligibleOrderCount = 0;
  let eligibleDeductions = 0;
  let smartBasketCommission = 0;
  let deductionsAdjustments = 0;
  let deductionsOrderCount = 0;
  let refundsCancellations = 0;
  let refundsCancellationsCount = 0;
  let cancelledCount = 0;
  let refundedCount = 0;
  let excludedDisputedCount = 0;
  let excludedUnverifiedCount = 0;
  let inProgressOrderCount = 0;
  let inProgressValue = 0;

  const globalComm =
    typeof storeSettings?.defaultSellerCommissionPercent === 'number' &&
    Number.isFinite(storeSettings.defaultSellerCommissionPercent)
      ? storeSettings.defaultSellerCommissionPercent
      : DEFAULT_SELLER_COMMISSION_PERCENT;

  const hasCustomCommission =
    typeof seller.commissionPercent === 'number' &&
    Number.isFinite(seller.commissionPercent) &&
    seller.commissionPercent >= 0;

  orders.forEach((ord) => {
    const orderKey = String(ord.docId || ord.id);
    if (seen.has(orderKey)) return;
    seen.add(orderKey);

    const isolatedItems = (ord.items || []).filter((item) => {
      const sid = String(item.sellerId || '').trim();
      const em = normEmail(item.sellerEmail);
      // Enforce strict seller ID isolation when sellerId is explicitly stamped on the line item
      if (sid) return idInfo.idSet.has(sid);
      if (em) return idInfo.emailSet.has(em);
      if (idInfo.productIdSet.has(item.product_id)) return true;
      const orderMatches =
        (ord.sellerIds || []).some((s) => idInfo.idSet.has(String(s).trim())) ||
        (ord.sellerEmails || []).some((e) => idInfo.emailSet.has(normEmail(e)));
      return orderMatches;
    });
    if (isolatedItems.length === 0) return;

    const breakdown = calculateSellerOrderCommission({ ...ord, items: isolatedItems }, {
      products,
      categories,
      seller,
      globalCommissionPercent: globalComm,
      categoryCommissions: storeSettings?.categoryCommissions,
    });

    const normStatus = normalizeOrderStatus(ord.status);
    const matchedReturn = (ord.docId ? retByDocId.get(ord.docId) : undefined) || retByOrderId.get(ord.id) || null;
    const returnState = evaluateReturnState(matchedReturn);

    const isCancelled = normStatus === 'Cancelled';
    const isRefunded =
      normStatus === 'Refunded' ||
      normStatus === 'Return Approved' ||
      ord.refundStatus === 'refunded' ||
      ord.paymentStatus === 'REFUNDED' ||
      returnState.isRefundSettled;
    const isDisputed =
      !isCancelled &&
      !isRefunded &&
      (normStatus === 'Return Requested' ||
        returnState.isDisputed ||
        ord.fraudReviewStatus === 'under_review' ||
        ord.fraudReviewStatus === 'blocked');

    const paymentMethod = ord.paymentMethod || 'Prepaid';
    const isCod =
      paymentMethod.toLowerCase().includes('cod') ||
      paymentMethod.toLowerCase().includes('cash') ||
      ord.paymentStatus === 'COD';
    const isUnverified =
      !isCancelled &&
      !isRefunded &&
      (ord.paymentStatus === 'FAILED' ||
        ord.paymentStatus === 'PENDING' ||
        ord.paymentStatus === 'PENDING_PAYMENT' ||
        (!isCod && ord.paymentVerified === false) ||
        (isCod && normStatus === 'Delivered' && ord.codCashCollected === false) ||
        (normStatus === 'Delivered' && ord.deliveryOtpVerified === false));

    const lineGross = roundMoney(breakdown.sellingPrice);
    grossOrderValue += lineGross;
    if (!isCancelled) {
      totalSales += lineGross;
      totalSalesOrderCount += 1;
    }

    let eligibility: OrderEligibilityCategory = 'in_progress';
    let eligibilityLabel = 'Excluded · In Progress';
    let exclusionReason = `${getOrderStatusLabel(normStatus)} — payable once delivered & verified`;
    let rowCommission = 0;
    let rowDeduction = 0;
    let rowRefundCancel = 0;
    let rowNetPayable = 0;

    if (isCancelled || isRefunded) {
      eligibility = 'cancelled_refunded';
      rowRefundCancel = lineGross;
      refundsCancellations += lineGross;
      refundsCancellationsCount += 1;
      if (isCancelled) {
        cancelledCount += 1;
        eligibilityLabel = 'Excluded · Cancelled';
        exclusionReason = ord.cancelReason ? `Cancelled: ${ord.cancelReason}` : 'Cancelled — excluded from payable balance';
      } else {
        refundedCount += 1;
        eligibilityLabel = 'Excluded · Refunded';
        exclusionReason =
          ord.refundReason || ord.returnReason
            ? `Refund/Return: ${ord.refundReason || ord.returnReason}`
            : 'Refunded / Return approved — excluded from payable balance';
      }
    } else if (isDisputed) {
      eligibility = 'disputed';
      excludedDisputedCount += 1;
      rowDeduction = lineGross;
      deductionsAdjustments += lineGross;
      deductionsOrderCount += 1;
      eligibilityLabel = 'Excluded · Disputed';
      exclusionReason =
        ord.fraudReviewStatus === 'under_review' || ord.fraudReviewStatus === 'blocked'
          ? `Held for fraud/security review${ord.fraudReviewNote ? `: ${ord.fraudReviewNote}` : ''}`
          : returnState.reason || 'Disputed order held from payable balance';
    } else if (isUnverified) {
      eligibility = 'unverified';
      excludedUnverifiedCount += 1;
      if (normStatus === 'Delivered') {
        rowDeduction = lineGross;
        deductionsAdjustments += lineGross;
        deductionsOrderCount += 1;
      }
      eligibilityLabel = 'Excluded · Unverified';
      exclusionReason =
        ord.paymentStatus === 'FAILED'
          ? 'Payment failed — excluded from payable balance'
          : isCod && ord.codCashCollected === false
          ? 'COD collection not yet verified'
          : ord.deliveryOtpVerified === false
          ? 'Delivery verification incomplete'
          : 'Payment not verified — excluded from payable balance';
    } else if (normStatus === 'Delivered') {
      eligibility = 'eligible';
      eligibleOrderCount += 1;
      eligibleGrossTotal += lineGross;
      rowCommission = roundMoney(breakdown.commissionAmount);
      smartBasketCommission += rowCommission;

      const partialRefund = roundMoney(
        Math.min(Math.max(0, Number(ord.refundedAmount || 0)), Math.max(0, lineGross - rowCommission))
      );
      const qcDeduction = roundMoney(
        Math.min(
          Math.max(0, Number(matchedReturn?.refundDeductionAmount || 0)),
          Math.max(0, lineGross - rowCommission - partialRefund)
        )
      );
      rowDeduction = roundMoney(partialRefund + qcDeduction);
      if (rowDeduction > 0) {
        eligibleDeductions += rowDeduction;
        deductionsAdjustments += rowDeduction;
        deductionsOrderCount += 1;
      }
      rowNetPayable = roundMoney(Math.max(0, lineGross - rowCommission - rowDeduction));
      eligibilityLabel = 'Payable · Verified';
      exclusionReason =
        rowDeduction > 0 ? 'Verified delivery with partial adjustment' : 'Verified delivered order included in payable balance';
    } else {
      inProgressOrderCount += 1;
      inProgressValue += lineGross;
    }

    rows.push({
      orderKey: `${idInfo.primarySellerId}_${orderKey}`,
      orderId: ord.id,
      orderDisplayId: ord.orderNumber || `#${ord.id}`,
      dateIso: ord.deliveredAt || ord.cancelledAt || ord.refundedAt || ord.created_at,
      sellerId: idInfo.primarySellerId,
      sellerName: seller.storeName || seller.ownerName || 'Seller',
      customerName: ord.name || 'Customer',
      itemsSummary: isolatedItems.map((it) => `${it.product_name} ×${it.quantity}`).join(', '),
      paymentMethod,
      paymentStatusLabel: ord.paymentStatus
        ? ord.paymentStatus.replace(/_/g, ' ')
        : isCod
        ? 'COD'
        : ord.paymentVerified === false
        ? 'UNVERIFIED'
        : 'PAID',
      orderStatusLabel: getOrderStatusLabel(normStatus),
      eligibility,
      eligibilityLabel,
      exclusionReason,
      grossOrderValue: lineGross,
      commissionPercent: breakdown.effectiveCommissionPercent,
      commissionAmount: rowCommission,
      deductionAdjustment: rowDeduction,
      refundCancellationAmount: rowRefundCancel,
      netPayableAmount: rowNetPayable,
    });
  });

  rows.sort((a, b) => Date.parse(b.dateIso || '') - Date.parse(a.dateIso || ''));

  const pendingRows = payoutRowsForSeller.filter((r) => r.workflowStatus === 'pending');
  const approvedRows = payoutRowsForSeller.filter((r) => r.workflowStatus === 'approved');
  const paidRows = payoutRowsForSeller.filter((r) => r.workflowStatus === 'paid');

  const pendingFromRows = roundMoney(pendingRows.reduce((s, r) => s + r.amount, 0));
  const approvedFromRows = roundMoney(approvedRows.reduce((s, r) => s + r.amount, 0));
  const paidFromRows = roundMoney(paidRows.reduce((s, r) => s + r.amount, 0));

  const profilePending =
    seller.payoutStatus === 'requested' ? roundMoney(Math.max(0, Number(seller.pendingPayoutAmount || 0))) : 0;
  const profilePaid = roundMoney(Math.max(0, Number(seller.totalPaidOut || 0)));

  const activeTotal =
    pendingRows.length + approvedRows.length > 0 ? roundMoney(pendingFromRows + approvedFromRows) : profilePending;
  const completedPayoutsTotal = Math.max(paidFromRows, profilePaid);
  const netPayableEarnings = roundMoney(rows.reduce((s, r) => s + r.netPayableAmount, 0));
  const availableForPayout = roundMoney(Math.max(0, netPayableEarnings - completedPayoutsTotal - activeTotal));
  const effectiveCommissionPercent =
    eligibleGrossTotal > 0
      ? roundMoney((smartBasketCommission / eligibleGrossTotal) * 100)
      : hasCustomCommission
      ? Number(seller.commissionPercent)
      : globalComm;

  return {
    seller,
    sellerKey: idInfo.primarySellerId || idInfo.primaryEmail || seller.id,
    maskedSellerId: maskSellerId(idInfo.primarySellerId),
    commissionPercent: hasCustomCommission ? Number(seller.commissionPercent) : globalComm,
    commissionSource: hasCustomCommission ? 'Custom Rate' : 'Global Default',
    totalOrderCount: rows.length,
    totalSales: roundMoney(totalSales),
    totalSalesOrderCount,
    grossOrderValue: roundMoney(grossOrderValue),
    eligibleGrossTotal: roundMoney(eligibleGrossTotal),
    eligibleOrderCount,
    smartBasketCommission: roundMoney(smartBasketCommission),
    effectiveCommissionPercent,
    eligibleDeductions: roundMoney(eligibleDeductions),
    deductionsAdjustments: roundMoney(deductionsAdjustments),
    deductionsOrderCount,
    refundsCancellations: roundMoney(refundsCancellations),
    refundsCancellationsCount,
    cancelledCount,
    refundedCount,
    excludedDisputedCount,
    excludedUnverifiedCount,
    inProgressOrderCount,
    inProgressValue: roundMoney(inProgressValue),
    netPayableEarnings,
    pendingPayoutTotal: activeTotal,
    approvedPayoutTotal: approvedFromRows,
    completedPayoutsTotal,
    availableForPayout,
    rows,
  };
}

function useApprovalStagesMap(
  enabled: boolean,
  sellerIdScope?: string
): [
  Record<string, PayoutApprovalMeta>,
  (requestId: string, meta: PayoutApprovalMeta) => void
] {
  const cleanScope = (sellerIdScope || '').trim();
  const [metaMap, setMetaMap] = useState<Record<string, PayoutApprovalMeta>>(() =>
    readLocalApprovalMeta(cleanScope || undefined)
  );

  useEffect(() => {
    setMetaMap(readLocalApprovalMeta(cleanScope || undefined));
  }, [cleanScope]);

  useEffect(() => {
    if (!enabled) return;
    // When scoped to a seller, query strictly by sellerId so sellers never read other sellers' requests
    const payoutQuery = cleanScope
      ? query(collection(db, 'payout_requests'), where('sellerId', '==', cleanScope))
      : collection(db, 'payout_requests');

    const unsub = onSnapshot(
      payoutQuery,
      (snap) => {
        const fsMeta: Record<string, PayoutApprovalMeta> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as Record<string, unknown>;
          const stage = data.approvalStage;
          if (stage === 'approved' || stage === 'paid' || stage === 'rejected') {
            fsMeta[d.id] = {
              stage,
              approvedAt: typeof data.approvedAt === 'string' ? data.approvedAt : undefined,
              approvedBy: typeof data.approvedBy === 'string' ? data.approvedBy : undefined,
              utrNumber: typeof data.utrNumber === 'string' ? data.utrNumber : undefined,
            };
          }
        });
        setMetaMap((prev) => {
          const merged = { ...prev, ...fsMeta };
          saveLocalApprovalMeta(merged, cleanScope || undefined);
          return merged;
        });
      },
      () => {
        // Fallback to scoped local approval metadata
      }
    );
    return () => unsub();
  }, [enabled, cleanScope]);

  const setStage = useCallback(
    (requestId: string, meta: PayoutApprovalMeta) => {
      setMetaMap((prev) => {
        const next = { ...prev, [requestId]: meta };
        saveLocalApprovalMeta(next, cleanScope || undefined);
        return next;
      });
    },
    [cleanScope]
  );

  return [metaMap, setStage];
}

function resolveWorkflowStatus(
  status: 'pending' | 'paid' | 'rejected' | 'requested',
  meta?: PayoutApprovalMeta
): PayoutWorkflowStatus {
  if (status === 'paid') return 'paid';
  if (status === 'rejected') return 'rejected';
  if (meta?.stage === 'approved') return 'approved';
  return 'pending';
}

// =============================================================================
// ADMIN PAYOUT & COMMISSION CONTROLS VIEW
// =============================================================================
const AdminPayoutControlsView: React.FC<SellerPayoutModuleProps> = ({
  currentUser,
  orders: propOrders = [],
  products,
  categories,
  storeSettings,
  isVerifiedAdmin = false,
  adminName,
}) => {
  const [allSellers, setAllSellers] = useState<SellerProfile[]>([]);
  const [sellersLoading, setSellersLoading] = useState(true);
  const [liveOrders, setLiveOrders] = useState<Order[]>(propOrders);
  const [allPayouts, setAllPayouts] = useState<PayoutRequest[]>([]);
  const [payoutsLoading, setPayoutsLoading] = useState(true);
  const [allReturns, setAllReturns] = useState<ReturnRequest[]>([]);
  const [approvalMeta, setApprovalStageLocal] = useApprovalStagesMap(true);

  const [activeTab, setActiveTab] = useState<AdminTab>('requests');
  const [requestStatusFilter, setRequestStatusFilter] = useState<'all' | PayoutWorkflowStatus>('all');
  const [requestSearch, setRequestSearch] = useState('');
  const [sellerSearch, setSellerSearch] = useState('');
  const [txSellerFilter, setTxSellerFilter] = useState<string>('all');
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | 'order' | 'payout'>('all');
  const [txSearch, setTxSearch] = useState('');
  const [txVisibleCount, setTxVisibleCount] = useState(200);

  // Commission state
  const [localStoreSettings, setLocalStoreSettings] = useState<StoreSettings>(storeSettings);
  const [globalCommInput, setGlobalCommInput] = useState<string>(
    String(storeSettings?.defaultSellerCommissionPercent ?? DEFAULT_SELLER_COMMISSION_PERCENT)
  );
  const [savingGlobalComm, setSavingGlobalComm] = useState(false);
  const [sellerCommDrafts, setSellerCommDrafts] = useState<Record<string, string>>({});
  const [savingSellerKey, setSavingSellerKey] = useState<string | null>(null);

  // Payout workflow action state (manual UTR & rejection reason)
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({});
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState('');
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const actionLockRef = useRef(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setLocalStoreSettings(storeSettings);
    setGlobalCommInput(String(storeSettings?.defaultSellerCommissionPercent ?? DEFAULT_SELLER_COMMISSION_PERCENT));
  }, [storeSettings]);

  useEffect(() => {
    if (propOrders.length > 0) setLiveOrders(propOrders);
  }, [propOrders]);

  useEffect(() => {
    if (!isVerifiedAdmin) {
      setSellersLoading(false);
      setPayoutsLoading(false);
      return;
    }
    setSellersLoading(true);
    const unsubSellers = subscribeAllSellersFirestore(
      (list) => {
        setAllSellers(list);
        setSellersLoading(false);
      },
      () => setSellersLoading(false)
    );
    const unsubOrders = subscribeAllOrdersFirestore((list) => {
      if (list.length > 0) setLiveOrders(list);
    });
    setPayoutsLoading(true);
    const unsubPayouts = subscribePayoutRequestsFirestore(
      (list) => {
        setAllPayouts(list);
        setPayoutsLoading(false);
      },
      () => setPayoutsLoading(false)
    );
    const unsubReturns = subscribeAllReturnRequests(setAllReturns);
    return () => {
      unsubSellers();
      unsubOrders();
      unsubPayouts();
      unsubReturns();
    };
  }, [isVerifiedAdmin]);

  const adminActor = adminName?.trim() || currentUser?.name || currentUser?.email || PRIMARY_STORE_OWNER_EMAIL;
  const canAuthorizeAdminActions = Boolean(isVerifiedAdmin);

  // Unified deduplicated Payout Requests across live payout_requests + legacy seller.payoutHistory
  const unifiedPayoutRows = useMemo<PayoutHistoryRow[]>(() => {
    const byId = new Map<string, PayoutHistoryRow>();

    allPayouts.forEach((req) => {
      const meta = approvalMeta[req.id];
      byId.set(req.id, {
        id: req.id,
        sellerId: req.sellerId,
        sellerEmail: req.sellerEmail,
        storeName: req.storeName || 'Seller Store',
        ownerName: req.ownerName || '',
        requestedAt: req.requestedAt,
        approvedAt: meta?.approvedAt,
        approvedBy: meta?.approvedBy,
        resolvedAt: req.paidAt || req.rejectedAt,
        amount: roundMoney(Math.max(0, Number(req.amount || 0))),
        maskedDestination: maskExistingRef(req.payoutAccount) || 'Masked Reference',
        methodStatus: 'Verified Masked Reference',
        workflowStatus: resolveWorkflowStatus(req.status, meta),
        rawRequest: req,
        utrNumber: req.utrNumber || meta?.utrNumber,
        paidBy: req.paidBy,
        rejectionReason: req.rejectionReason,
        rejectedBy: req.rejectedBy,
      });
    });

    allSellers.forEach((seller) => {
      const primaryId = (seller.uid || seller.docId || seller.id || '').trim();
      (seller.payoutHistory || []).forEach((rec) => {
        if (byId.has(rec.id)) return;
        const meta = approvalMeta[rec.id];
        byId.set(rec.id, {
          id: rec.id,
          sellerId: primaryId,
          sellerEmail: seller.email,
          storeName: seller.storeName || 'Seller Store',
          ownerName: seller.ownerName || '',
          requestedAt: rec.requestedAt,
          approvedAt: meta?.approvedAt,
          approvedBy: meta?.approvedBy,
          resolvedAt: rec.paidAt || rec.rejectedAt,
          amount: roundMoney(Math.max(0, Number(rec.amount || 0))),
          maskedDestination: maskExistingRef(rec.payoutAccount || seller.payoutAccount) || 'Masked Reference',
          methodStatus: 'Masked Reference',
          workflowStatus: resolveWorkflowStatus(rec.status, meta),
          utrNumber: rec.utrNumber || meta?.utrNumber,
          rejectionReason: rec.rejectionReason,
        });
      });
    });

    return Array.from(byId.values()).sort(
      (a, b) => Date.parse(b.requestedAt || '') - Date.parse(a.requestedAt || '')
    );
  }, [allPayouts, allSellers, approvalMeta]);

  const sellerAggregates = useMemo<SellerEarningsAggregate[]>(() => {
    return allSellers
      .map((seller) => {
        const idInfo = buildSellerIdentitySets(seller, products);
        const sellerPayouts = unifiedPayoutRows.filter((p) => {
          const sid = String(p.sellerId || '').trim();
          const em = normEmail(p.sellerEmail);
          return (sid && idInfo.idSet.has(sid)) || (em && idInfo.emailSet.has(em));
        });
        return computeSellerEarnings({
          seller,
          orders: liveOrders,
          returns: allReturns,
          products,
          categories,
          storeSettings: localStoreSettings,
          payoutRowsForSeller: sellerPayouts,
        });
      })
      .sort((a, b) => b.grossOrderValue - a.grossOrderValue);
  }, [allSellers, liveOrders, allReturns, products, categories, localStoreSettings, unifiedPayoutRows]);

  const platformTotals = useMemo(() => {
    const grossOrderValue = roundMoney(sellerAggregates.reduce((s, a) => s + a.grossOrderValue, 0));
    const eligibleSales = roundMoney(sellerAggregates.reduce((s, a) => s + a.eligibleGrossTotal, 0));
    const totalCommission = roundMoney(sellerAggregates.reduce((s, a) => s + a.smartBasketCommission, 0));
    const totalDeductionsRefunds = roundMoney(
      sellerAggregates.reduce((s, a) => s + a.deductionsAdjustments + a.refundsCancellations, 0)
    );
    const netSellerPayable = roundMoney(sellerAggregates.reduce((s, a) => s + a.netPayableEarnings, 0));

    const pendingReqs = unifiedPayoutRows.filter((r) => r.workflowStatus === 'pending');
    const approvedReqs = unifiedPayoutRows.filter((r) => r.workflowStatus === 'approved');
    const paidReqs = unifiedPayoutRows.filter((r) => r.workflowStatus === 'paid');
    const rejectedReqs = unifiedPayoutRows.filter((r) => r.workflowStatus === 'rejected');

    const pendingAmount = roundMoney(pendingReqs.reduce((s, r) => s + r.amount, 0));
    const approvedAmount = roundMoney(approvedReqs.reduce((s, r) => s + r.amount, 0));
    const completedAmount = Math.max(
      roundMoney(paidReqs.reduce((s, r) => s + r.amount, 0)),
      roundMoney(sellerAggregates.reduce((s, a) => s + a.completedPayoutsTotal, 0))
    );

    const customRateCount = sellerAggregates.filter((a) => a.commissionSource === 'Custom Rate').length;

    return {
      grossOrderValue,
      eligibleSales,
      totalCommission,
      totalDeductionsRefunds,
      netSellerPayable,
      pendingCount: pendingReqs.length,
      pendingAmount,
      approvedCount: approvedReqs.length,
      approvedAmount,
      paidCount: paidReqs.length,
      completedAmount,
      rejectedCount: rejectedReqs.length,
      customRateCount,
      globalRateCount: Math.max(0, sellerAggregates.length - customRateCount),
    };
  }, [sellerAggregates, unifiedPayoutRows]);

  const findSellerForRequest = useCallback(
    (row: PayoutHistoryRow): SellerProfile => {
      const targetSid = String(row.sellerId || '').trim();
      const targetEmail = normEmail(row.sellerEmail);
      const found = allSellers.find((s) => {
        const ids = [s.uid, s.id, s.docId].map((x) => String(x || '').trim());
        const emails = [s.email, s.businessEmail].map((x) => normEmail(x));
        return (targetSid && ids.includes(targetSid)) || (targetEmail && emails.includes(targetEmail));
      });
      if (found) return found;
      return {
        id: targetSid || row.id,
        uid: targetSid || undefined,
        docId: targetSid || undefined,
        email: row.sellerEmail,
        storeName: row.storeName,
        ownerName: row.ownerName,
        phone: '',
        pickupAddress: '',
        payoutAccount: row.maskedDestination,
        status: 'approved',
        created_at: row.requestedAt,
      };
    },
    [allSellers]
  );

  // Admin Action 1: Save Global Default Commission %
  const handleSaveGlobalCommission = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!canAuthorizeAdminActions) {
      setBanner({ type: 'error', text: 'Admin authorization required to modify commission settings.' });
      return;
    }
    const parsed = roundMoney(Number(globalCommInput));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      setBanner({ type: 'error', text: 'Enter a valid global commission rate between 0% and 100%.' });
      return;
    }
    setSavingGlobalComm(true);
    try {
      const nextSettings: StoreSettings = {
        ...localStoreSettings,
        defaultSellerCommissionPercent: parsed,
      };
      const res = await saveStoreSettingsFirestore(nextSettings);
      if (res.success) {
        setLocalStoreSettings(res.settings);
        setBanner({
          type: 'success',
          text: `Global default Smart Basket commission updated to ${parsed}% and applied across calculations.`,
        });
      } else {
        setBanner({ type: 'error', text: res.message || 'Unable to update global commission rate.' });
      }
    } catch {
      setBanner({ type: 'error', text: 'Failed to save global commission rate.' });
    } finally {
      setSavingGlobalComm(false);
    }
  };

  // Admin Action 2: Save or Reset Seller-Specific Commission %
  const handleSaveSellerCommission = async (seller: SellerProfile, sellerKey: string, nextRate: number | null) => {
    setBanner(null);
    if (!canAuthorizeAdminActions) {
      setBanner({ type: 'error', text: 'Admin authorization required to configure seller commission rates.' });
      return;
    }
    if (nextRate !== null && (!Number.isFinite(nextRate) || nextRate < 0 || nextRate > 100)) {
      setBanner({ type: 'error', text: 'Seller commission rate must be between 0% and 100%.' });
      return;
    }
    setSavingSellerKey(sellerKey);
    try {
      const res = await updateSellerCommissionFirestore(seller, nextRate);
      if (!res.success) {
        setBanner({ type: 'error', text: res.message || 'Unable to update seller commission rate.' });
        return;
      }
      setAllSellers((prev) =>
        prev.map((s) =>
          (s.docId || s.uid || s.id) === (seller.docId || seller.uid || seller.id)
            ? { ...s, commissionPercent: nextRate }
            : s
        )
      );
      setSellerCommDrafts((prev) => {
        const next = { ...prev };
        delete next[sellerKey];
        return next;
      });
      setBanner({
        type: 'success',
        text:
          nextRate === null
            ? `${seller.storeName} reset to global default commission (${localStoreSettings.defaultSellerCommissionPercent ?? DEFAULT_SELLER_COMMISSION_PERCENT}%).`
            : `${seller.storeName} custom commission set to ${nextRate}% and applied to earnings.`,
      });
    } catch {
      setBanner({ type: 'error', text: 'Failed to update seller commission rate.' });
    } finally {
      setSavingSellerKey(null);
    }
  };

  // Admin Action 3A: Approve Pending Payout (Pending -> Approved, NO real money transfer)
  const handleApprovePayout = async (row: PayoutHistoryRow) => {
    if (actionLockRef.current) return;
    setBanner(null);
    if (!canAuthorizeAdminActions) {
      setBanner({ type: 'error', text: 'Admin authorization required to approve payout requests.' });
      return;
    }
    if (row.workflowStatus !== 'pending') return;
    actionLockRef.current = true;
    setBusyRequestId(row.id);
    const nowIso = new Date().toISOString();
    try {
      await setDoc(
        doc(db, 'payout_requests', row.id),
        {
          id: row.id,
          sellerId: row.sellerId,
          sellerEmail: row.sellerEmail,
          storeName: row.storeName,
          ownerName: row.ownerName,
          payoutAccount: row.maskedDestination,
          amount: row.amount,
          status: 'pending',
          approvalStage: 'approved',
          approvedAt: nowIso,
          approvedBy: adminActor,
          requestedAt: row.requestedAt,
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});

      setApprovalStageLocal(row.id, {
        stage: 'approved',
        approvedAt: nowIso,
        approvedBy: adminActor,
      });
      setBanner({
        type: 'success',
        text: `Payout ${row.id} (${formatINR(row.amount)}) approved by ${adminActor}. Enter manual UTR/Txn ID once transferred offline to mark Paid.`,
      });
    } finally {
      setBusyRequestId(null);
      actionLockRef.current = false;
    }
  };

  // Admin Action 3B: Confirm Manual Settlement with UTR/Txn ID (Approved -> Paid, NO real money transfer)
  const handleMarkPayoutPaid = async (row: PayoutHistoryRow) => {
    if (actionLockRef.current) return;
    setBanner(null);
    if (!canAuthorizeAdminActions) {
      setBanner({ type: 'error', text: 'Admin authorization required to record payout settlements.' });
      return;
    }
    if (row.workflowStatus !== 'approved') {
      setBanner({ type: 'error', text: 'Approve the payout request before recording manual settlement.' });
      return;
    }
    const cleanUtr = (utrInputs[row.id] || '').trim();
    if (cleanUtr.length < 5) {
      setBanner({ type: 'error', text: 'Enter a valid manual Payout Reference Number (UTR / Txn ID, at least 5 characters).' });
      return;
    }
    if (SENSITIVE_CREDENTIAL_PATTERN.test(cleanUtr)) {
      setBanner({ type: 'error', text: 'Security block: Enter only a UTR / Transaction Reference ID, never passwords, OTPs, or PINs.' });
      return;
    }
    const duplicateUtrRow = unifiedPayoutRows.find(
      (existing) =>
        existing.id !== row.id &&
        existing.workflowStatus === 'paid' &&
        (existing.utrNumber || '').trim().toLowerCase() === cleanUtr.toLowerCase()
    );
    if (duplicateUtrRow) {
      setBanner({
        type: 'error',
        text: `Duplicate reference blocked: UTR / Txn ID "${cleanUtr}" is already recorded on payout ${duplicateUtrRow.id}.`,
      });
      return;
    }

    actionLockRef.current = true;
    setBusyRequestId(row.id);
    try {
      const seller = findSellerForRequest(row);
      const res = await markSellerPayoutPaidFirestore(seller, row.amount, {
        utrNumber: cleanUtr,
        requestId: row.id,
        paidBy: adminActor,
      });
      if (!res.success) {
        setBanner({ type: 'error', text: res.message || 'Unable to mark payout as Paid.' });
        return;
      }

      const nowIso = new Date().toISOString();
      await setDoc(
        doc(db, 'payout_requests', row.id),
        {
          approvalStage: 'paid',
          utrNumber: cleanUtr,
          paidBy: adminActor,
          paidAt: nowIso,
          status: 'paid',
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});

      setApprovalStageLocal(row.id, {
        stage: 'paid',
        approvedAt: row.approvedAt,
        approvedBy: row.approvedBy,
        utrNumber: cleanUtr,
      });
      setAllPayouts((prev) =>
        prev.map((p) => (p.id === row.id ? { ...p, status: 'paid', utrNumber: cleanUtr, paidBy: adminActor, paidAt: nowIso } : p))
      );
      if (res.seller) {
        setAllSellers((prev) =>
          prev.map((s) =>
            (s.docId || s.uid || s.id) === (res.seller!.docId || res.seller!.uid || res.seller!.id) ? res.seller! : s
          )
        );
      }
      setUtrInputs((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      setBanner({
        type: 'success',
        text: `Payout ${row.id} (${formatINR(row.amount)}) marked Paid with manual reference ${cleanUtr}.`,
      });
    } catch {
      setBanner({ type: 'error', text: 'Failed to record manual settlement.' });
    } finally {
      setBusyRequestId(null);
      actionLockRef.current = false;
    }
  };

  // Admin Action 3C: Reject Payout (Pending/Approved -> Rejected)
  const handleConfirmRejectPayout = async (row: PayoutHistoryRow) => {
    if (actionLockRef.current) return;
    setBanner(null);
    if (!canAuthorizeAdminActions) {
      setBanner({ type: 'error', text: 'Admin authorization required to reject payout requests.' });
      return;
    }
    if (row.workflowStatus !== 'pending' && row.workflowStatus !== 'approved') {
      setBanner({ type: 'error', text: 'Only pending or approved payout requests can be rejected.' });
      return;
    }
    const cleanReason = rejectReasonInput.trim();
    if (cleanReason.length < 4) {
      setBanner({ type: 'error', text: 'Provide a brief rejection reason for the seller audit record.' });
      return;
    }

    actionLockRef.current = true;
    setBusyRequestId(row.id);
    try {
      const seller = findSellerForRequest(row);
      const payoutObj: PayoutRequest = row.rawRequest || {
        id: row.id,
        sellerId: row.sellerId,
        sellerEmail: row.sellerEmail,
        storeName: row.storeName,
        ownerName: row.ownerName,
        payoutAccount: row.maskedDestination,
        amount: row.amount,
        status: 'pending',
        requestedAt: row.requestedAt,
      };
      const res = await rejectSellerPayoutFirestore(seller, payoutObj, cleanReason, adminActor);
      if (!res.success) {
        setBanner({ type: 'error', text: res.message || 'Unable to reject payout request.' });
        return;
      }

      const nowIso = new Date().toISOString();
      await setDoc(
        doc(db, 'payout_requests', row.id),
        {
          approvalStage: 'rejected',
          status: 'rejected',
          rejectionReason: cleanReason,
          rejectedBy: adminActor,
          rejectedAt: nowIso,
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});

      setApprovalStageLocal(row.id, { stage: 'rejected' });
      setAllPayouts((prev) =>
        prev.map((p) =>
          p.id === row.id ? { ...p, status: 'rejected', rejectionReason: cleanReason, rejectedBy: adminActor, rejectedAt: nowIso } : p
        )
      );
      if (res.seller) {
        setAllSellers((prev) =>
          prev.map((s) =>
            (s.docId || s.uid || s.id) === (res.seller!.docId || res.seller!.uid || res.seller!.id) ? res.seller! : s
          )
        );
      }
      setRejectingId(null);
      setRejectReasonInput('');
      setBanner({ type: 'success', text: `Payout ${row.id} rejected and returned to seller's available balance.` });
    } catch {
      setBanner({ type: 'error', text: 'Failed to reject payout request.' });
    } finally {
      setBusyRequestId(null);
      actionLockRef.current = false;
    }
  };

  // Filtered views
  const filteredRequests = useMemo(() => {
    const q = requestSearch.trim().toLowerCase();
    return unifiedPayoutRows.filter((r) => {
      if (requestStatusFilter !== 'all' && r.workflowStatus !== requestStatusFilter) return false;
      if (!q) return true;
      return (
        r.id.toLowerCase().includes(q) ||
        r.storeName.toLowerCase().includes(q) ||
        r.sellerId.toLowerCase().includes(q) ||
        r.sellerEmail.toLowerCase().includes(q) ||
        (r.utrNumber || '').toLowerCase().includes(q)
      );
    });
  }, [unifiedPayoutRows, requestStatusFilter, requestSearch]);

  const filteredSellers = useMemo(() => {
    const q = sellerSearch.trim().toLowerCase();
    if (!q) return sellerAggregates;
    return sellerAggregates.filter(
      (a) =>
        a.seller.storeName.toLowerCase().includes(q) ||
        a.seller.ownerName.toLowerCase().includes(q) ||
        a.seller.email.toLowerCase().includes(q) ||
        a.sellerKey.toLowerCase().includes(q)
    );
  }, [sellerAggregates, sellerSearch]);

  // Complete Transaction History (orders + payouts across all sellers)
  const completeTransactions = useMemo(() => {
    type UnifiedTx = {
      txKey: string;
      txType: 'order' | 'payout';
      dateIso: string;
      sellerKey: string;
      sellerName: string;
      referenceId: string;
      summary: string;
      statusLabel: string;
      statusTone: string;
      grossAmount: number;
      commissionAmount: number;
      deductionAmount: number;
      netAmount: number;
      extraRef: string;
    };

    const items: UnifiedTx[] = [];
    sellerAggregates.forEach((agg) => {
      agg.rows.forEach((ord) => {
        items.push({
          txKey: `ord_${ord.orderKey}`,
          txType: 'order',
          dateIso: ord.dateIso,
          sellerKey: agg.sellerKey,
          sellerName: agg.seller.storeName,
          referenceId: ord.orderDisplayId,
          summary: `${ord.itemsSummary} · ${ord.customerName}`,
          statusLabel: ord.eligibilityLabel,
          statusTone:
            ord.eligibility === 'eligible'
              ? 'text-emerald-700 dark:text-emerald-400'
              : ord.eligibility === 'cancelled_refunded'
              ? 'text-rose-700 dark:text-rose-400'
              : 'text-amber-700 dark:text-amber-400',
          grossAmount: ord.grossOrderValue,
          commissionAmount: ord.commissionAmount,
          deductionAmount: roundMoney(ord.deductionAdjustment + ord.refundCancellationAmount),
          netAmount: ord.netPayableAmount,
          extraRef: `${ord.paymentMethod} (${ord.paymentStatusLabel})`,
        });
      });
    });

    unifiedPayoutRows.forEach((p) => {
      const matchedAgg = sellerAggregates.find(
        (a) =>
          a.sellerKey === p.sellerId ||
          normEmail(a.seller.email) === normEmail(p.sellerEmail) ||
          a.seller.uid === p.sellerId
      );
      items.push({
        txKey: `pay_${p.id}`,
        txType: 'payout',
        dateIso: p.resolvedAt || p.approvedAt || p.requestedAt,
        sellerKey: matchedAgg?.sellerKey || p.sellerId || normEmail(p.sellerEmail),
        sellerName: p.storeName,
        referenceId: p.id,
        summary: `Payout to ${p.maskedDestination}`,
        statusLabel:
          p.workflowStatus === 'paid'
            ? 'Payout · Paid'
            : p.workflowStatus === 'approved'
            ? 'Payout · Approved'
            : p.workflowStatus === 'rejected'
            ? 'Payout · Rejected'
            : 'Payout · Pending',
        statusTone:
          p.workflowStatus === 'paid'
            ? 'text-emerald-700 dark:text-emerald-400'
            : p.workflowStatus === 'rejected'
            ? 'text-rose-700 dark:text-rose-400'
            : p.workflowStatus === 'approved'
            ? 'text-[#2874F0]'
            : 'text-amber-700 dark:text-amber-400',
        grossAmount: p.amount,
        commissionAmount: 0,
        deductionAmount: 0,
        netAmount: p.workflowStatus === 'paid' ? -p.amount : 0,
        extraRef: p.utrNumber ? `UTR: ${p.utrNumber}` : p.rejectionReason || 'Manual settlement queue',
      });
    });

    const q = txSearch.trim().toLowerCase();
    return items
      .filter((tx) => {
        if (txSellerFilter !== 'all' && tx.sellerKey !== txSellerFilter) return false;
        if (txTypeFilter !== 'all' && tx.txType !== txTypeFilter) return false;
        if (!q) return true;
        return (
          tx.referenceId.toLowerCase().includes(q) ||
          tx.sellerName.toLowerCase().includes(q) ||
          tx.summary.toLowerCase().includes(q) ||
          tx.extraRef.toLowerCase().includes(q) ||
          tx.statusLabel.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Date.parse(b.dateIso || '') - Date.parse(a.dateIso || ''));
  }, [sellerAggregates, unifiedPayoutRows, txSellerFilter, txTypeFilter, txSearch]);

  // CSV Exports
  const handleExportPayoutReportCsv = useCallback(() => {
    const rowsToExport = filteredRequests.length > 0 ? filteredRequests : unifiedPayoutRows;
    if (rowsToExport.length === 0) return;
    downloadCsv(
      `smart-basket-admin-payout-report-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Request ID',
        'Seller ID',
        'Store Name',
        'Masked Payout Reference',
        'Amount (INR)',
        'Status',
        'Requested At',
        'Approved By',
        'Approved At',
        'Settled/Resolved At',
        'Manual UTR / Txn ID',
        'Processed By',
        'Rejection Reason',
      ],
      rowsToExport.map((r) => [
        r.id,
        maskSellerId(r.sellerId),
        r.storeName,
        r.maskedDestination,
        r.amount.toFixed(2),
        r.workflowStatus.toUpperCase(),
        fmtDate(r.requestedAt, true),
        r.approvedBy || '',
        fmtDate(r.approvedAt, true),
        fmtDate(r.resolvedAt, true),
        r.utrNumber || '',
        r.paidBy || r.rejectedBy || '',
        r.rejectionReason || '',
      ])
    );
  }, [filteredRequests, unifiedPayoutRows]);

  const handleExportSellerEarningsCsv = useCallback(() => {
    downloadCsv(
      `smart-basket-seller-earnings-summary-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Seller ID',
        'Store Name',
        'Owner',
        'Commission Rate %',
        'Commission Source',
        'Total Orders',
        'Total Sales (INR)',
        'Gross Order Value (INR)',
        'Verified Eligible Sales (INR)',
        'Smart Basket Commission (INR)',
        'Deductions / Adjustments (INR)',
        'Refunds / Cancellations (INR)',
        'Net Payable Earnings (INR)',
        'Pending / Approved Payout (INR)',
        'Completed Payouts (INR)',
        'Available Balance (INR)',
      ],
      filteredSellers.map((a) => [
        a.maskedSellerId,
        a.seller.storeName,
        a.seller.ownerName,
        a.commissionPercent.toFixed(2),
        a.commissionSource,
        a.totalOrderCount,
        a.totalSales.toFixed(2),
        a.grossOrderValue.toFixed(2),
        a.eligibleGrossTotal.toFixed(2),
        a.smartBasketCommission.toFixed(2),
        a.deductionsAdjustments.toFixed(2),
        a.refundsCancellations.toFixed(2),
        a.netPayableEarnings.toFixed(2),
        a.pendingPayoutTotal.toFixed(2),
        a.completedPayoutsTotal.toFixed(2),
        a.availableForPayout.toFixed(2),
      ])
    );
  }, [filteredSellers]);

  const handleExportTransactionsCsv = useCallback(() => {
    downloadCsv(
      `smart-basket-payout-transactions-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Type', 'Date', 'Seller Store', 'Reference ID', 'Summary', 'Status', 'Gross (INR)', 'Commission (INR)', 'Deductions (INR)', 'Net Impact (INR)', 'Details / UTR'],
      completeTransactions.map((tx) => [
        tx.txType === 'order' ? 'Order Earning' : 'Payout Transfer',
        fmtDate(tx.dateIso, true),
        tx.sellerName,
        tx.referenceId,
        tx.summary,
        tx.statusLabel,
        tx.grossAmount.toFixed(2),
        tx.commissionAmount.toFixed(2),
        tx.deductionAmount.toFixed(2),
        tx.netAmount.toFixed(2),
        tx.extraRef,
      ])
    );
  }, [completeTransactions]);

  const isLoading = sellersLoading || payoutsLoading;

  const adminKpis = [
    { label: 'Platform Gross Order Value', value: formatINR(platformTotals.grossOrderValue), sub: `${allSellers.length} sellers tracked`, tone: 'text-slate-900 dark:text-slate-100' },
    { label: 'Verified Eligible Sales', value: formatINR(platformTotals.eligibleSales), sub: 'Delivered & verified orders', tone: 'text-slate-900 dark:text-slate-100' },
    { label: 'Smart Basket Commission', value: formatINR(platformTotals.totalCommission), sub: `Default ${localStoreSettings.defaultSellerCommissionPercent ?? DEFAULT_SELLER_COMMISSION_PERCENT}% · ${platformTotals.customRateCount} custom`, tone: 'text-[#2874F0]' },
    { label: 'Deductions & Refunds', value: formatINR(platformTotals.totalDeductionsRefunds), sub: 'Excluded from payable balances', tone: 'text-rose-700 dark:text-rose-400' },
    { label: 'Net Seller Payable', value: formatINR(platformTotals.netSellerPayable), sub: 'Total verified seller earnings', tone: 'text-emerald-700 dark:text-emerald-400' },
    { label: 'Pending Review', value: formatINR(platformTotals.pendingAmount), sub: `${platformTotals.pendingCount} requests awaiting approval`, tone: 'text-amber-700 dark:text-amber-400' },
    { label: 'Approved · Awaiting UTR', value: formatINR(platformTotals.approvedAmount), sub: `${platformTotals.approvedCount} approved for manual payout`, tone: 'text-[#2874F0]' },
    { label: 'Completed Payouts', value: formatINR(platformTotals.completedAmount), sub: `${platformTotals.paidCount} settled manually`, tone: 'text-slate-900 dark:text-slate-100' },
  ];

  if (!isVerifiedAdmin) return null;

  return (
    <section aria-label="Admin Payout and Commission Controls" className="max-w-6xl mx-auto px-4 sm:px-6 pb-10 pt-2 select-text">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        {/* Header */}
        <div className="px-5 py-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Admin Payout &amp; Commission Controls
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {canAuthorizeAdminActions ? `Authorized: ${adminActor}` : 'Read-Only · Admin Authorization Required'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                Global Commission {localStoreSettings.defaultSellerCommissionPercent ?? DEFAULT_SELLER_COMMISSION_PERCENT}%
              </span>
              <span aria-hidden="true">·</span>
              <span>Manual Settlement Only (No Automated Transfers)</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportSellerEarningsCsv}
              disabled={filteredSellers.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              Seller Earnings CSV
            </button>
            <button
              type="button"
              onClick={handleExportPayoutReportCsv}
              disabled={unifiedPayoutRows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] px-4 py-2 text-xs font-semibold text-white disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export Payout Report CSV
            </button>
          </div>
        </div>

        {/* Platform KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:gap-px bg-slate-200 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800">
          {adminKpis.map((k) => (
            <div key={k.label} className="bg-white dark:bg-slate-900 p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{k.label}</p>
              <p className={`mt-1.5 text-xl font-bold tracking-tight tabular-nums ${k.tone}`}>
                {isLoading ? '—' : k.value}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">{k.sub}</p>
            </div>
          ))}
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Admin payout views" className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
            {(
              [
                { id: 'requests', label: `Payout Requests (${unifiedPayoutRows.length})`, icon: Wallet },
                { id: 'commissions', label: 'Commission Rates', icon: Percent },
                { id: 'sellers', label: `Seller Earnings (${allSellers.length})`, icon: Users },
                { id: 'transactions', label: `Transaction History (${completeTransactions.length})`, icon: History },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-400">
            Workflow: <span className="font-medium text-slate-800 dark:text-slate-200">Pending → Approved → Paid / Rejected</span>
          </div>
        </div>

        {banner && (
          <div
            role="status"
            className={`mx-5 mt-4 rounded-xl px-4 py-3 text-xs font-medium border flex items-start gap-2.5 ${
              banner.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800'
            }`}
          >
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span>{banner.text}</span>
          </div>
        )}

        {/* TAB 1: PAYOUT REQUEST REVIEW WORKFLOW */}
        {activeTab === 'requests' && (
          <div className="p-5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-4 py-3 mb-4 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                <strong className="text-slate-900 dark:text-slate-100">Manual Settlement Safeguard:</strong> Approving or marking a request Paid updates ledger statuses and records your manual UTR / Transaction ID only. Smart Basket never initiates automated real-money transfers from this dashboard.
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    { key: 'all', label: `All (${unifiedPayoutRows.length})` },
                    { key: 'pending', label: `Pending (${platformTotals.pendingCount})` },
                    { key: 'approved', label: `Approved (${platformTotals.approvedCount})` },
                    { key: 'paid', label: `Paid (${platformTotals.paidCount})` },
                    { key: 'rejected', label: `Rejected (${platformTotals.rejectedCount})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setRequestStatusFilter(item.key)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      requestStatusFilter === item.key
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  type="text"
                  value={requestSearch}
                  onChange={(e) => setRequestSearch(e.target.value)}
                  placeholder="Search request ID, store, UTR..."
                  aria-label="Search payout requests"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#2874F0] focus:outline-none"
                />
              </div>
            </div>

            {payoutsLoading ? (
              <div className="space-y-2 py-4" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : filteredRequests.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">No matching payout requests</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Seller payout requests will appear here for Admin approval, manual UTR settlement, or rejection.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left border-collapse min-w-[920px]">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 text-xs font-semibold text-slate-600 dark:text-slate-400">
                      <th className="py-2.5 px-3.5">Request &amp; Date</th>
                      <th className="py-2.5 px-3.5">Seller &amp; Masked Reference</th>
                      <th className="py-2.5 px-3.5 text-right">Amount</th>
                      <th className="py-2.5 px-3.5">Status</th>
                      <th className="py-2.5 px-3.5">Admin Review &amp; Manual UTR Settlement</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {filteredRequests.map((row) => {
                      const isBusy = busyRequestId === row.id;
                      const isRejecting = rejectingId === row.id;
                      return (
                        <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                          <td className="py-3 px-3.5 align-top whitespace-nowrap">
                            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{row.id}</div>
                            <div className="text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">{fmtDate(row.requestedAt, true)}</div>
                          </td>
                          <td className="py-3 px-3.5 align-top max-w-[260px]">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{row.storeName}</div>
                            <div className="text-slate-500 dark:text-slate-400 mt-0.5 truncate font-mono text-[11px]">
                              {maskSellerId(row.sellerId)} · {row.maskedDestination}
                            </div>
                          </td>
                          <td className="py-3 px-3.5 align-top text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {formatINR(row.amount)}
                          </td>
                          <td className="py-3 px-3.5 align-top whitespace-nowrap">
                            {row.workflowStatus === 'pending' && (
                              <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                                Pending
                              </span>
                            )}
                            {row.workflowStatus === 'approved' && (
                              <div>
                                <span className="inline-flex items-center gap-1 font-semibold text-[#2874F0]">
                                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  Approved
                                </span>
                                {row.approvedBy && (
                                  <div className="text-[11px] text-slate-400 mt-0.5">by {row.approvedBy}</div>
                                )}
                                {row.approvedAt && (
                                  <div className="text-[11px] text-slate-400 tabular-nums">{fmtDate(row.approvedAt)}</div>
                                )}
                              </div>
                            )}
                            {row.workflowStatus === 'paid' && (
                              <div>
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  Paid
                                </span>
                                <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">{fmtDate(row.resolvedAt)}</div>
                              </div>
                            )}
                            {row.workflowStatus === 'rejected' && (
                              <div>
                                <span className="inline-flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-400">
                                  <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                  Rejected
                                </span>
                                <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">{fmtDate(row.resolvedAt)}</div>
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3.5 align-top min-w-[300px]">
                            {row.workflowStatus === 'paid' ? (
                              <div className="text-slate-700 dark:text-slate-300">
                                <div className="font-mono font-medium">UTR / Ref: {row.utrNumber || 'Recorded'}</div>
                                {row.paidBy && <div className="text-[11px] text-slate-400 mt-0.5">Settled by {row.paidBy}</div>}
                              </div>
                            ) : row.workflowStatus === 'rejected' ? (
                              <div className="text-slate-600 dark:text-slate-400">
                                <div>{row.rejectionReason || 'Rejected by Admin'}</div>
                                {row.rejectedBy && <div className="text-[11px] text-slate-400 mt-0.5">By {row.rejectedBy}</div>}
                              </div>
                            ) : isRejecting ? (
                              <div className="space-y-2">
                                <input
                                  type="text"
                                  value={rejectReasonInput}
                                  onChange={(e) => setRejectReasonInput(e.target.value)}
                                  placeholder="Enter rejection reason..."
                                  className="w-full rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                                />
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={isBusy || !canAuthorizeAdminActions}
                                    onClick={() => handleConfirmRejectPayout(row)}
                                    className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-45 cursor-pointer whitespace-nowrap"
                                  >
                                    {isBusy ? 'Rejecting...' : 'Confirm Reject'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRejectingId(null);
                                      setRejectReasonInput('');
                                    }}
                                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : row.workflowStatus === 'pending' ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy || !canAuthorizeAdminActions}
                                  onClick={() => handleApprovePayout(row)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  {isBusy ? 'Approving...' : 'Approve'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || !canAuthorizeAdminActions}
                                  onClick={() => {
                                    setRejectingId(row.id);
                                    setRejectReasonInput('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-800 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                  Reject
                                </button>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  autoComplete="off"
                                  value={utrInputs[row.id] || ''}
                                  onChange={(e) => setUtrInputs((prev) => ({ ...prev, [row.id]: e.target.value }))}
                                  placeholder="Manual UTR / Txn ID"
                                  aria-label={`Manual UTR or Transaction ID for ${row.id}`}
                                  className="flex-1 min-w-[155px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-[#2874F0] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={isBusy || !canAuthorizeAdminActions}
                                  onClick={() => handleMarkPayoutPaid(row)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  {isBusy ? 'Saving...' : 'Mark Paid'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || !canAuthorizeAdminActions}
                                  onClick={() => {
                                    setRejectingId(row.id);
                                    setRejectReasonInput('');
                                  }}
                                  className="rounded-lg border border-rose-200 dark:border-rose-800 px-2.5 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: COMMISSION CONFIGURATION */}
        {activeTab === 'commissions' && (
          <div className="p-5 space-y-6">
            {/* Global Default Commission */}
            <form
              onSubmit={handleSaveGlobalCommission}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 flex flex-wrap items-end justify-between gap-4"
            >
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Global Default Smart Basket Commission
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Applied automatically to all sellers without a seller-specific custom percentage ({platformTotals.globalRateCount} sellers on global default · {platformTotals.customRateCount} on custom rate).
                </p>
              </div>
              <div className="flex items-end gap-2 shrink-0">
                <div>
                  <label htmlFor="admin-global-comm" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Default Rate (%)
                  </label>
                  <input
                    id="admin-global-comm"
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={globalCommInput}
                    onChange={(e) => setGlobalCommInput(e.target.value)}
                    disabled={!canAuthorizeAdminActions || savingGlobalComm}
                    className="w-28 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:border-[#2874F0] focus:outline-none"
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={!canAuthorizeAdminActions || savingGlobalComm}
                  className="rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] px-4 py-2 text-xs font-semibold text-white disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {savingGlobalComm ? 'Saving...' : 'Save Global Rate'}
                </button>
              </div>
            </form>

            {/* Seller-Specific Commission Rates */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Seller-Specific Commission Overrides
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Override the global percentage for individual sellers. Changes recalculate earnings transparently right away.
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    type="text"
                    value={sellerSearch}
                    onChange={(e) => setSellerSearch(e.target.value)}
                    placeholder="Filter sellers..."
                    aria-label="Filter sellers for commission"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
              </div>

              {filteredSellers.length === 0 ? (
                <div className="py-8 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-500 dark:text-slate-400">
                  No sellers found.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-left border-collapse min-w-[840px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 text-xs font-semibold text-slate-600 dark:text-slate-400">
                        <th className="py-2.5 px-3.5">Seller Store</th>
                        <th className="py-2.5 px-3.5">Current Applied Rate</th>
                        <th className="py-2.5 px-3.5 text-right">Verified Sales</th>
                        <th className="py-2.5 px-3.5 text-right">Calculated Commission</th>
                        <th className="py-2.5 px-3.5 text-right">Net Payable</th>
                        <th className="py-2.5 px-3.5">Configure Override (%)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {filteredSellers.map((agg) => {
                        const draft = sellerCommDrafts[agg.sellerKey] ?? String(agg.commissionPercent);
                        const isSaving = savingSellerKey === agg.sellerKey;
                        return (
                          <tr key={agg.sellerKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="py-3 px-3.5">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">{agg.seller.storeName}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                {agg.maskedSellerId} · {agg.seller.ownerName}
                              </div>
                            </td>
                            <td className="py-3 px-3.5 whitespace-nowrap">
                              <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                                {agg.commissionPercent.toFixed(1)}%
                              </div>
                              <div
                                className={`text-[11px] ${
                                  agg.commissionSource === 'Custom Rate'
                                    ? 'text-[#2874F0] font-medium'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {agg.commissionSource}
                              </div>
                            </td>
                            <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {formatINR(agg.eligibleGrossTotal)}
                            </td>
                            <td className="py-3 px-3.5 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {formatINR(agg.smartBasketCommission)}
                            </td>
                            <td className="py-3 px-3.5 text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                              {formatINR(agg.netPayableEarnings)}
                            </td>
                            <td className="py-3 px-3.5">
                              <div className="flex items-center gap-2">
                                <input
                                  type="number"
                                  step="0.1"
                                  min="0"
                                  max="100"
                                  value={draft}
                                  onChange={(e) =>
                                    setSellerCommDrafts((prev) => ({ ...prev, [agg.sellerKey]: e.target.value }))
                                  }
                                  disabled={!canAuthorizeAdminActions || isSaving}
                                  aria-label={`Custom commission percentage for ${agg.seller.storeName}`}
                                  className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:border-[#2874F0] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={!canAuthorizeAdminActions || isSaving}
                                  onClick={() => {
                                    if (!draft.trim()) {
                                      setBanner({
                                        type: 'error',
                                        text: 'Enter a valid commission percentage between 0% and 100%, or click "Use Global" to reset.',
                                      });
                                      return;
                                    }
                                    handleSaveSellerCommission(agg.seller, agg.sellerKey, roundMoney(Number(draft)));
                                  }}
                                  className="rounded-lg bg-slate-900 dark:bg-slate-100 px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                                >
                                  {isSaving ? 'Saving...' : 'Apply'}
                                </button>
                                {agg.commissionSource === 'Custom Rate' && (
                                  <button
                                    type="button"
                                    disabled={!canAuthorizeAdminActions || isSaving}
                                    onClick={() => handleSaveSellerCommission(agg.seller, agg.sellerKey, null)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                                  >
                                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                    Use Global
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">
                Transparent Formula: Commission = Verified Delivered Sales × Applied Rate % · Net Payable = Verified Delivered Sales − Commission − Verified Order Adjustments.
              </p>
            </div>
          </div>
        )}

        {/* TAB 3: SELLER-WISE EARNINGS */}
        {activeTab === 'sellers' && (
          <div className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Seller-Wise Earnings Ledger</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Per-seller gross value, transparent commission deduction, exclusions, payable balance, and settlement status.
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  type="text"
                  value={sellerSearch}
                  onChange={(e) => setSellerSearch(e.target.value)}
                  placeholder="Search store, owner, seller ID..."
                  aria-label="Search seller earnings"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#2874F0] focus:outline-none"
                />
              </div>
            </div>

            {filteredSellers.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-500 dark:text-slate-400">
                No sellers match your search.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left border-collapse min-w-[940px]">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 text-xs font-semibold text-slate-600 dark:text-slate-400">
                      <th className="py-2.5 px-3.5">Seller Store</th>
                      <th className="py-2.5 px-3.5 text-right">Gross Value</th>
                      <th className="py-2.5 px-3.5 text-right">Commission</th>
                      <th className="py-2.5 px-3.5 text-right">Deductions &amp; Refunds</th>
                      <th className="py-2.5 px-3.5 text-right">Net Payable</th>
                      <th className="py-2.5 px-3.5 text-right">Pending / Paid</th>
                      <th className="py-2.5 px-3.5 text-right">Available</th>
                      <th className="py-2.5 px-3.5 text-right">Ledger</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {filteredSellers.map((agg) => (
                      <tr key={agg.sellerKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-3.5">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{agg.seller.storeName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {agg.maskedSellerId} · {agg.commissionPercent.toFixed(1)}% ({agg.commissionSource})
                          </div>
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-900 dark:text-slate-100">{formatINR(agg.grossOrderValue)}</div>
                          <div className="text-[11px] text-slate-400">{agg.eligibleOrderCount}/{agg.totalOrderCount} verified</div>
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {formatINR(agg.smartBasketCommission)}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums text-rose-700 dark:text-rose-400 whitespace-nowrap">
                          {formatINR(roundMoney(agg.deductionsAdjustments + agg.refundsCancellations))}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {formatINR(agg.netPayableEarnings)}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-amber-700 dark:text-amber-400">Pending {formatINR(agg.pendingPayoutTotal)}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">Paid {formatINR(agg.completedPayoutsTotal)}</div>
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatINR(agg.availableForPayout)}
                        </td>
                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setTxSellerFilter(agg.sellerKey);
                              setActiveTab('transactions');
                            }}
                            className="text-xs font-semibold text-[#2874F0] hover:underline cursor-pointer"
                          >
                            View History
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: COMPLETE TRANSACTION HISTORY */}
        {activeTab === 'transactions' && (
          <div className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={txSellerFilter}
                  onChange={(e) => setTxSellerFilter(e.target.value)}
                  aria-label="Filter transactions by seller"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#2874F0] focus:outline-none"
                >
                  <option value="all">All Sellers ({allSellers.length})</option>
                  {sellerAggregates.map((agg) => (
                    <option key={agg.sellerKey} value={agg.sellerKey}>
                      {agg.seller.storeName}
                    </option>
                  ))}
                </select>

                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  {(
                    [
                      { key: 'all', label: 'All' },
                      { key: 'order', label: 'Order Earnings' },
                      { key: 'payout', label: 'Payouts' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setTxTypeFilter(item.key)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                        txTypeFilter === item.key
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-56">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    type="text"
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                    placeholder="Search ID, store, UTR..."
                    aria-label="Search transaction history"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleExportTransactionsCsv}
                  disabled={completeTransactions.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  CSV
                </button>
              </div>
            </div>

            {completeTransactions.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-500 dark:text-slate-400">
                No transactions found for the current filters.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left border-collapse min-w-[940px]">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 text-xs font-semibold text-slate-600 dark:text-slate-400">
                      <th className="py-2.5 px-3.5">Date &amp; Ref</th>
                      <th className="py-2.5 px-3.5">Seller Store</th>
                      <th className="py-2.5 px-3.5">Details</th>
                      <th className="py-2.5 px-3.5">Status</th>
                      <th className="py-2.5 px-3.5 text-right">Gross</th>
                      <th className="py-2.5 px-3.5 text-right">Commission</th>
                      <th className="py-2.5 px-3.5 text-right">Deductions</th>
                      <th className="py-2.5 px-3.5 text-right">Net Impact</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {completeTransactions.slice(0, txVisibleCount).map((tx) => (
                      <tr key={tx.txKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-3.5 align-top whitespace-nowrap">
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{tx.referenceId}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{fmtDate(tx.dateIso, true)}</div>
                        </td>
                        <td className="py-3 px-3.5 align-top font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {tx.sellerName}
                        </td>
                        <td className="py-3 px-3.5 align-top max-w-[260px]">
                          <div className="text-slate-900 dark:text-slate-100 truncate" title={tx.summary}>
                            {tx.summary}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate" title={tx.extraRef}>
                            {tx.extraRef}
                          </div>
                        </td>
                        <td className={`py-3 px-3.5 align-top font-semibold whitespace-nowrap ${tx.statusTone}`}>
                          {tx.statusLabel}
                        </td>
                        <td className="py-3 px-3.5 align-top text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatINR(tx.grossAmount)}
                        </td>
                        <td className="py-3 px-3.5 align-top text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {tx.commissionAmount > 0 ? `−${formatINR(tx.commissionAmount)}` : '₹0'}
                        </td>
                        <td className="py-3 px-3.5 align-top text-right font-mono tabular-nums whitespace-nowrap">
                          {tx.deductionAmount > 0 ? (
                            <span className="text-rose-700 dark:text-rose-400">−{formatINR(tx.deductionAmount)}</span>
                          ) : (
                            <span className="text-slate-400">₹0</span>
                          )}
                        </td>
                        <td className="py-3 px-3.5 align-top text-right font-mono font-bold tabular-nums whitespace-nowrap">
                          {tx.netAmount > 0 ? (
                            <span className="text-emerald-700 dark:text-emerald-400">+{formatINR(tx.netAmount)}</span>
                          ) : tx.netAmount < 0 ? (
                            <span className="text-slate-900 dark:text-slate-100">−{formatINR(Math.abs(tx.netAmount))}</span>
                          ) : (
                            <span className="text-slate-400">₹0</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 text-xs font-bold text-slate-900 dark:text-slate-100">
                      <td colSpan={4} className="py-3 px-3.5">
                        Filtered Totals ({completeTransactions.length} transactions)
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatINR(completeTransactions.reduce((s, t) => s + t.grossAmount, 0))}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatINR(completeTransactions.reduce((s, t) => s + t.commissionAmount, 0))}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatINR(completeTransactions.reduce((s, t) => s + t.deductionAmount, 0))}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatINR(completeTransactions.reduce((s, t) => s + t.netAmount, 0))}
                      </td>
                    </tr>
                  </tfoot>
                </table>
                {completeTransactions.length > txVisibleCount && (
                  <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                      Showing {txVisibleCount} of {completeTransactions.length} transactions
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setTxVisibleCount((prev) => prev + 200)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Load 200 More
                      </button>
                      <button
                        type="button"
                        onClick={() => setTxVisibleCount(completeTransactions.length)}
                        className="rounded-lg bg-slate-900 dark:bg-slate-100 px-3 py-1.5 font-semibold text-white dark:text-slate-900 hover:opacity-90 cursor-pointer"
                      >
                        Show All ({completeTransactions.length})
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

// =============================================================================
// SELLER EARNINGS & PAYOUT VIEW (ISOLATED BY SELLER ID)
// =============================================================================
const SellerSelfPayoutView: React.FC<SellerPayoutModuleProps> = ({
  currentUser,
  products,
  categories,
  storeSettings,
  securitySettings,
}) => {
  const [sellerProfile, setSellerProfile] = useState<SellerProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [sellerOrders, setSellerOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [payoutRequests, setPayoutRequests] = useState<PayoutRequest[]>([]);
  const [payoutsLoading, setPayoutsLoading] = useState(true);
  const [sellerReturns, setSellerReturns] = useState<ReturnRequest[]>([]);

  const [activeTab, setActiveTab] = useState<SellerTab>('breakdown');
  const [orderFilter, setOrderFilter] = useState<OrderEligibilityFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | PayoutWorkflowStatus>('all');

  const [payoutChannel, setPayoutChannel] = useState<'upi' | 'bank'>('upi');
  const [useSavedRef, setUseSavedRef] = useState(true);
  const [amountInput, setAmountInput] = useState('');
  const [upiInput, setUpiInput] = useState('');
  const [bankHolder, setBankHolder] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [securityAck, setSecurityAck] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!currentUser) {
      setSellerProfile(null);
      setProfileLoading(false);
      return;
    }
    setProfileLoading(true);
    return subscribeSellerProfileFirestore(currentUser.uid, currentUser.email, (profile) => {
      setSellerProfile(profile);
      setProfileLoading(false);
    });
  }, [currentUser?.uid, currentUser?.email]);

  const identity = useMemo(() => {
    if (!sellerProfile) {
      return {
        primarySellerId: (currentUser?.uid || '').trim(),
        primaryEmail: normEmail(currentUser?.email),
        idSet: new Set<string>(currentUser?.uid ? [currentUser.uid.trim()] : []),
        emailSet: new Set<string>(currentUser?.email ? [normEmail(currentUser.email)] : []),
        productIdSet: new Set<number>(),
      };
    }
    return buildSellerIdentitySets(sellerProfile, products, currentUser);
  }, [sellerProfile, products, currentUser]);

  const [approvalMeta] = useApprovalStagesMap(
    Boolean(currentUser && sellerProfile && identity.primarySellerId),
    identity.primarySellerId
  );

  useEffect(() => {
    if (!sellerProfile || (!identity.primarySellerId && !identity.primaryEmail)) {
      setSellerOrders([]);
      setOrdersLoading(false);
      return;
    }
    setOrdersLoading(true);
    return subscribeSellerOrdersFirestore(
      identity.primarySellerId,
      identity.primaryEmail,
      Array.from(identity.productIdSet),
      (list) => {
        setSellerOrders(list);
        setOrdersLoading(false);
      },
      () => setOrdersLoading(false)
    );
  }, [sellerProfile?.id, sellerProfile?.uid, identity.primarySellerId, identity.primaryEmail, identity.productIdSet]);

  useEffect(() => {
    if (!sellerProfile || (!identity.primarySellerId && !identity.primaryEmail)) {
      setPayoutRequests([]);
      setPayoutsLoading(false);
      return;
    }
    setPayoutsLoading(true);
    return subscribeSellerPayoutRequestsFirestore(
      identity.primarySellerId,
      identity.primaryEmail,
      (list) => {
        setPayoutRequests(
          list.filter((req) => {
            const sid = String(req.sellerId || '').trim();
            const em = normEmail(req.sellerEmail);
            if (sid) return identity.idSet.has(sid);
            return Boolean(em && identity.emailSet.has(em));
          })
        );
        setPayoutsLoading(false);
      },
      () => setPayoutsLoading(false)
    );
  }, [sellerProfile?.id, sellerProfile?.uid, identity.primarySellerId, identity.primaryEmail, identity.idSet, identity.emailSet]);

  useEffect(() => {
    if (!sellerProfile) {
      setSellerReturns([]);
      return;
    }
    return subscribeSellerReturnRequests(
      {
        uid: sellerProfile.uid || currentUser?.uid,
        id: sellerProfile.id,
        email: sellerProfile.email || currentUser?.email,
        storeName: sellerProfile.storeName,
      },
      setSellerReturns
    );
  }, [sellerProfile, currentUser?.uid, currentUser?.email]);

  const savedMaskedRef = useMemo(() => maskExistingRef(sellerProfile?.payoutAccount), [sellerProfile?.payoutAccount]);

  const liveMaskedPreview = useMemo(() => {
    if (useSavedRef && savedMaskedRef) return savedMaskedRef;
    if (payoutChannel === 'upi') {
      const cleanUpi = upiInput.trim();
      if (!cleanUpi || SENSITIVE_CREDENTIAL_PATTERN.test(cleanUpi) || !UPI_ID_PATTERN.test(cleanUpi)) return '';
      return maskUpiHandle(cleanUpi);
    }
    const digits = bankAccount.replace(/\D/g, '');
    const cleanIfsc = bankIfsc.trim().toUpperCase();
    if (
      !bankHolder.trim() ||
      !bankName.trim() ||
      !IFSC_PATTERN.test(cleanIfsc) ||
      digits.length < 9 ||
      digits.length > 18 ||
      SENSITIVE_CREDENTIAL_PATTERN.test(`${bankHolder} ${bankName} ${bankIfsc} ${bankAccount}`)
    ) {
      return '';
    }
    return maskBankRef(bankName, digits, cleanIfsc, bankHolder);
  }, [useSavedRef, savedMaskedRef, payoutChannel, upiInput, bankHolder, bankName, bankIfsc, bankAccount]);

  useEffect(() => {
    if (!savedMaskedRef) setUseSavedRef(false);
  }, [savedMaskedRef]);

  const payoutSummary = useMemo(() => {
    const byId = new Map<string, PayoutHistoryRow>();

    payoutRequests.forEach((req) => {
      const sid = String(req.sellerId || '').trim();
      const em = normEmail(req.sellerEmail);
      const belongsToSeller = sid ? identity.idSet.has(sid) : Boolean(em && identity.emailSet.has(em));
      if (!belongsToSeller) return;
      const meta = approvalMeta[req.id];
      byId.set(req.id, {
        id: req.id,
        sellerId: req.sellerId,
        sellerEmail: req.sellerEmail,
        storeName: req.storeName,
        ownerName: req.ownerName,
        requestedAt: req.requestedAt,
        approvedAt: meta?.approvedAt,
        approvedBy: meta?.approvedBy,
        resolvedAt: req.paidAt || req.rejectedAt,
        amount: roundMoney(Math.max(0, Number(req.amount || 0))),
        maskedDestination: maskExistingRef(req.payoutAccount || sellerProfile?.payoutAccount) || 'Masked Reference',
        methodStatus: 'Verified Masked Reference',
        workflowStatus: resolveWorkflowStatus(req.status, meta),
        utrNumber: req.utrNumber || meta?.utrNumber,
        rejectionReason: req.rejectionReason,
      });
    });

    (sellerProfile?.payoutHistory || []).forEach((rec) => {
      if (byId.has(rec.id)) return;
      const meta = approvalMeta[rec.id];
      byId.set(rec.id, {
        id: rec.id,
        sellerId: identity.primarySellerId,
        sellerEmail: identity.primaryEmail,
        storeName: sellerProfile?.storeName || '',
        ownerName: sellerProfile?.ownerName || '',
        requestedAt: rec.requestedAt,
        approvedAt: meta?.approvedAt,
        approvedBy: meta?.approvedBy,
        resolvedAt: rec.paidAt || rec.rejectedAt,
        amount: roundMoney(Math.max(0, Number(rec.amount || 0))),
        maskedDestination: maskExistingRef(rec.payoutAccount || sellerProfile?.payoutAccount) || 'Masked Reference',
        methodStatus: 'Masked Reference',
        workflowStatus: resolveWorkflowStatus(rec.status, meta),
        utrNumber: rec.utrNumber || meta?.utrNumber,
        rejectionReason: rec.rejectionReason,
      });
    });

    const rows = Array.from(byId.values()).sort(
      (a, b) => Date.parse(b.requestedAt || '') - Date.parse(a.requestedAt || '')
    );
    const activeRows = rows.filter((r) => r.workflowStatus === 'pending' || r.workflowStatus === 'approved');
    const paidRows = rows.filter((r) => r.workflowStatus === 'paid');
    const profilePending =
      sellerProfile?.payoutStatus === 'requested'
        ? roundMoney(Math.max(0, Number(sellerProfile?.pendingPayoutAmount || 0)))
        : 0;
    const pendingPayoutTotal =
      activeRows.length > 0 ? roundMoney(activeRows.reduce((s, r) => s + r.amount, 0)) : profilePending;
    const completedPayoutsTotal = Math.max(
      roundMoney(paidRows.reduce((s, r) => s + r.amount, 0)),
      roundMoney(Math.max(0, Number(sellerProfile?.totalPaidOut || 0)))
    );

    return {
      rows,
      activeRequest: activeRows[0] || null,
      pendingPayoutTotal,
      completedPayoutsTotal,
      paidCount: paidRows.length,
      hasActivePayoutRequest: activeRows.length > 0 || profilePending > 0,
    };
  }, [payoutRequests, sellerProfile, identity, approvalMeta]);

  const ledger = useMemo(() => {
    if (!sellerProfile) return null;
    return computeSellerEarnings({
      seller: sellerProfile,
      orders: sellerOrders,
      returns: sellerReturns,
      products,
      categories,
      storeSettings,
      payoutRowsForSeller: payoutSummary.rows,
      fallbackUser: currentUser,
    });
  }, [sellerProfile, sellerOrders, sellerReturns, products, categories, storeSettings, payoutSummary.rows, currentUser]);

  const filteredOrders = useMemo(() => {
    if (!ledger) return [];
    const q = searchQuery.trim().toLowerCase();
    return ledger.rows.filter((r) => {
      if (orderFilter === 'eligible' && r.eligibility !== 'eligible') return false;
      if (orderFilter === 'cancelled_refunded' && r.eligibility !== 'cancelled_refunded') return false;
      if (orderFilter === 'disputed_unverified' && r.eligibility !== 'disputed' && r.eligibility !== 'unverified') return false;
      if (orderFilter === 'in_progress' && r.eligibility !== 'in_progress') return false;
      if (!q) return true;
      return (
        r.orderDisplayId.toLowerCase().includes(q) ||
        String(r.orderId).includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.itemsSummary.toLowerCase().includes(q) ||
        r.eligibilityLabel.toLowerCase().includes(q)
      );
    });
  }, [ledger, orderFilter, searchQuery]);

  const filteredHistory = useMemo(
    () => (historyFilter === 'all' ? payoutSummary.rows : payoutSummary.rows.filter((r) => r.workflowStatus === historyFilter)),
    [payoutSummary.rows, historyFilter]
  );

  const sellerStatus = normalizeSellerStatus(sellerProfile?.status);
  const isApproved = sellerStatus === 'approved';

  const handleExportCsv = useCallback(() => {
    downloadCsv(
      `smart-basket-earnings-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Order ID', 'Date', 'Customer', 'Items', 'Status', 'Payment', 'Eligibility', 'Gross (INR)', 'Commission %', 'Commission (INR)', 'Deductions (INR)', 'Refunds/Cancellations (INR)', 'Net Payable (INR)', 'Note'],
      filteredOrders.map((r) => [
        r.orderDisplayId,
        fmtDate(r.dateIso),
        r.customerName,
        r.itemsSummary,
        r.orderStatusLabel,
        `${r.paymentMethod} (${r.paymentStatusLabel})`,
        r.eligibilityLabel,
        r.grossOrderValue.toFixed(2),
        r.commissionPercent.toFixed(2),
        r.commissionAmount.toFixed(2),
        r.deductionAdjustment.toFixed(2),
        r.refundCancellationAmount.toFixed(2),
        r.netPayableAmount.toFixed(2),
        r.exclusionReason,
      ])
    );
  }, [filteredOrders]);

  const handleSubmitPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sellerProfile || !ledger || submitLockRef.current || submitting) return;
    setBanner(null);

    if (!isApproved) {
      setBanner({ type: 'error', text: 'Payout requests require an approved seller account.' });
      return;
    }
    if (payoutSummary.hasActivePayoutRequest) {
      setBanner({
        type: 'error',
        text: 'Duplicate request blocked: You already have an active payout request awaiting settlement.',
      });
      return;
    }

    const amount = roundMoney(Number(amountInput));
    if (!Number.isFinite(amount) || amount <= 0) {
      setBanner({ type: 'error', text: 'Enter a valid payout amount greater than ₹0.' });
      return;
    }
    if (amount > ledger.availableForPayout) {
      setBanner({
        type: 'error',
        text: `Requested amount exceeds your withdrawable balance of ${formatINR(ledger.availableForPayout)}.`,
      });
      return;
    }

    let maskedDest = '';
    if (useSavedRef && savedMaskedRef) {
      maskedDest = savedMaskedRef;
    } else if (payoutChannel === 'upi') {
      const cleanUpi = upiInput.trim();
      if (SENSITIVE_CREDENTIAL_PATTERN.test(cleanUpi)) {
        setBanner({ type: 'error', text: 'Security block: Never enter UPI PINs, OTPs, or passwords.' });
        return;
      }
      if (!UPI_ID_PATTERN.test(cleanUpi)) {
        setBanner({ type: 'error', text: 'Enter a valid UPI ID (e.g. storename@okhdfcbank).' });
        return;
      }
      maskedDest = maskUpiHandle(cleanUpi);
    } else {
      if (SENSITIVE_CREDENTIAL_PATTERN.test(`${bankHolder} ${bankName} ${bankIfsc} ${bankAccount}`)) {
        setBanner({ type: 'error', text: 'Security block: Never enter bank passwords, OTPs, CVVs, or PINs.' });
        return;
      }
      const digits = bankAccount.replace(/\D/g, '');
      const cleanIfsc = bankIfsc.trim().toUpperCase();
      if (!bankHolder.trim() || !bankName.trim()) {
        setBanner({ type: 'error', text: 'Enter the account holder name and bank name.' });
        return;
      }
      if (!IFSC_PATTERN.test(cleanIfsc)) {
        setBanner({ type: 'error', text: 'Enter a valid 11-character IFSC code (e.g. HDFC0001234).' });
        return;
      }
      if (digits.length < 9 || digits.length > 18) {
        setBanner({ type: 'error', text: 'Enter a valid 9–18 digit bank account number. Only the last 4 digits are saved.' });
        return;
      }
      maskedDest = maskBankRef(bankName, digits, cleanIfsc, bankHolder);
    }

    if (!securityAck) {
      setBanner({
        type: 'error',
        text: 'Confirm that no bank password, OTP, or UPI PIN is included before submitting.',
      });
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const res = await requestSellerPayoutFirestore(sellerProfile, amount, maskedDest);
      setBankAccount('');
      if (!res.success) {
        setBanner({ type: 'error', text: res.message || 'Unable to submit payout request.' });
        return;
      }
      if (res.seller) setSellerProfile(res.seller);
      if (res.payoutRequest) {
        setPayoutRequests((prev) => [res.payoutRequest!, ...prev.filter((i) => i.id !== res.payoutRequest!.id)]);
      }
      setAmountInput('');
      setUpiInput('');
      setBankHolder('');
      setBankName('');
      setBankIfsc('');
      setSecurityAck(false);
      setUseSavedRef(true);
      setBanner({ type: 'success', text: `Payout request for ${formatINR(amount)} submitted to ${maskedDest}.` });
      setActiveTab('history');
    } catch {
      setBankAccount('');
      setUpiInput('');
      setBanner({ type: 'error', text: 'Failed to submit payout request. Please try again.' });
    } finally {
      setSubmitting(false);
      submitLockRef.current = false;
    }
  };

  if (!currentUser || (!profileLoading && !sellerProfile) || !ledger) return null;

  const isLoading = profileLoading || ordersLoading || payoutsLoading;
  const metrics = [
    { label: 'Total Sales', value: formatINR(ledger.totalSales), sub: `${ledger.totalSalesOrderCount} active & delivered orders`, tone: 'text-slate-900 dark:text-slate-100' },
    { label: 'Gross Order Value', value: formatINR(ledger.grossOrderValue), sub: `${ledger.totalOrderCount} total seller orders`, tone: 'text-slate-900 dark:text-slate-100' },
    { label: 'Smart Basket Commission', value: formatINR(ledger.smartBasketCommission), sub: `${ledger.effectiveCommissionPercent.toFixed(1)}% (${ledger.commissionSource})`, tone: 'text-slate-900 dark:text-slate-100' },
    { label: 'Deductions / Adjustments', value: formatINR(ledger.deductionsAdjustments), sub: `${ledger.deductionsOrderCount} disputed, unverified, or adjusted`, tone: 'text-amber-700 dark:text-amber-400' },
    { label: 'Refunds / Cancellations', value: formatINR(ledger.refundsCancellations), sub: `${ledger.cancelledCount} cancelled · ${ledger.refundedCount} refunded`, tone: 'text-rose-700 dark:text-rose-400' },
    { label: 'Net Payable Earnings', value: formatINR(ledger.netPayableEarnings), sub: `Withdrawable now: ${formatINR(ledger.availableForPayout)}`, tone: 'text-emerald-700 dark:text-emerald-400' },
    { label: 'Pending Payout', value: formatINR(payoutSummary.pendingPayoutTotal), sub: payoutSummary.activeRequest?.workflowStatus === 'approved' ? 'Approved · awaiting settlement' : payoutSummary.hasActivePayoutRequest ? 'Active request under review' : 'No active payout request', tone: 'text-amber-700 dark:text-amber-400' },
    { label: 'Completed Payouts', value: formatINR(payoutSummary.completedPayoutsTotal), sub: `${payoutSummary.paidCount} settled transfers`, tone: 'text-slate-900 dark:text-slate-100' },
  ];

  return (
    <section aria-label="Seller Earnings and Payouts" className="max-w-6xl mx-auto px-4 sm:px-6 pb-10 pt-2 select-text">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="px-5 py-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Seller Earnings &amp; Payouts
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-slate-700 dark:text-slate-300">{sellerProfile?.storeName || 'Your Store'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">Seller ID {maskSellerId(identity.primarySellerId)}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Commission {ledger.commissionPercent.toFixed(1)}% ({ledger.commissionSource})</span>
              <span aria-hidden="true">·</span>
              <span>
                Payout Method:{' '}
                <span className={savedMaskedRef ? 'font-medium text-emerald-700 dark:text-emerald-400' : 'font-medium text-amber-700 dark:text-amber-400'}>
                  {savedMaskedRef ? 'Masked & Saved' : 'Not Configured'}
                </span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredOrders.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('request');
                if (!amountInput && ledger.availableForPayout > 0 && !payoutSummary.hasActivePayoutRequest) {
                  setAmountInput(String(ledger.availableForPayout));
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              Request Payout
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:gap-px bg-slate-200 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800">
          {metrics.map((m) => (
            <div key={m.label} className="bg-white dark:bg-slate-900 p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{m.label}</p>
              <p className={`mt-1.5 text-xl font-bold tracking-tight tabular-nums ${m.tone}`}>{isLoading ? '—' : m.value}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">{m.sub}</p>
            </div>
          ))}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Earnings views" className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
            {(
              [
                { id: 'breakdown', label: `Order Breakdown (${ledger.totalOrderCount})`, icon: Receipt },
                { id: 'request', label: 'Request Payout', icon: Wallet },
                { id: 'history', label: `Payout History (${payoutSummary.rows.length})`, icon: History },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            Available to withdraw:{' '}
            <strong className="font-bold text-slate-900 dark:text-slate-100">{formatINR(ledger.availableForPayout)}</strong>
            {ledger.inProgressOrderCount > 0 && (
              <>
                <span className="mx-2 text-slate-300 dark:text-slate-600">·</span>
                <span>{ledger.inProgressOrderCount} in-progress ({formatINR(ledger.inProgressValue)})</span>
              </>
            )}
          </div>
        </div>

        {banner && (
          <div
            role="status"
            className={`mx-5 mt-4 rounded-xl px-4 py-3 text-xs font-medium border flex items-start gap-2.5 ${
              banner.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800'
            }`}
          >
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span>{banner.text}</span>
          </div>
        )}

        {activeTab === 'breakdown' && (
          <div className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    { key: 'all', label: 'All Orders' },
                    { key: 'eligible', label: `Payable (${ledger.eligibleOrderCount})` },
                    { key: 'cancelled_refunded', label: `Cancelled / Refunded (${ledger.refundsCancellationsCount})` },
                    { key: 'disputed_unverified', label: `Disputed / Unverified (${ledger.excludedDisputedCount + ledger.excludedUnverifiedCount})` },
                    { key: 'in_progress', label: `In Progress (${ledger.inProgressOrderCount})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setOrderFilter(item.key)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      orderFilter === item.key
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search order ID, item, buyer..."
                  aria-label="Search seller orders"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#2874F0] focus:outline-none"
                />
              </div>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
              Only delivered orders with verified payment and no open dispute count toward Net Payable Earnings. Cancelled, refunded, unverified, and disputed orders are excluded from payable balance.
            </p>

            {filteredOrders.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-500 dark:text-slate-400">
                No matching seller orders found.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left border-collapse min-w-[820px]">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 text-xs font-semibold text-slate-600 dark:text-slate-400">
                      <th className="py-2.5 px-3.5">Order &amp; Date</th>
                      <th className="py-2.5 px-3.5">Items &amp; Payment</th>
                      <th className="py-2.5 px-3.5">Payable Eligibility</th>
                      <th className="py-2.5 px-3.5 text-right">Gross Value</th>
                      <th className="py-2.5 px-3.5 text-right">Commission</th>
                      <th className="py-2.5 px-3.5 text-right">Deductions</th>
                      <th className="py-2.5 px-3.5 text-right">Net Payable</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {filteredOrders.map((r) => (
                      <tr key={r.orderKey} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-3.5 align-top whitespace-nowrap">
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{r.orderDisplayId}</div>
                          <div className="text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">{fmtDate(r.dateIso)}</div>
                        </td>
                        <td className="py-3 px-3.5 align-top max-w-[260px]">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate" title={r.itemsSummary}>{r.itemsSummary}</div>
                          <div className="text-slate-500 dark:text-slate-400 mt-0.5 truncate">{r.customerName} · {r.paymentMethod} · {r.paymentStatusLabel}</div>
                        </td>
                        <td className="py-3 px-3.5 align-top max-w-[220px]">
                          <div className={r.eligibility === 'eligible' ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : r.eligibility === 'cancelled_refunded' ? 'text-rose-700 dark:text-rose-400 font-semibold' : r.eligibility === 'disputed' || r.eligibility === 'unverified' ? 'text-amber-700 dark:text-amber-400 font-semibold' : 'text-slate-600 dark:text-slate-400 font-medium'}>
                            {r.eligibilityLabel}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400 mt-0.5 truncate" title={r.exclusionReason}>{r.exclusionReason}</div>
                        </td>
                        <td className="py-3 px-3.5 align-top text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">{formatINR(r.grossOrderValue)}</td>
                        <td className="py-3 px-3.5 align-top text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {r.commissionAmount > 0 ? (
                            <>
                              <div>−{formatINR(r.commissionAmount)}</div>
                              <div className="text-[11px] text-slate-400">{r.commissionPercent.toFixed(1)}%</div>
                            </>
                          ) : (
                            <span className="text-slate-400">₹0</span>
                          )}
                        </td>
                        <td className="py-3 px-3.5 align-top text-right font-mono tabular-nums whitespace-nowrap">
                          {r.deductionAdjustment > 0 ? (
                            <span className="text-amber-700 dark:text-amber-400">−{formatINR(r.deductionAdjustment)}</span>
                          ) : r.refundCancellationAmount > 0 ? (
                            <span className="text-rose-700 dark:text-rose-400">−{formatINR(r.refundCancellationAmount)}</span>
                          ) : (
                            <span className="text-slate-400">₹0</span>
                          )}
                        </td>
                        <td className="py-3 px-3.5 align-top text-right font-mono font-bold tabular-nums whitespace-nowrap">
                          {r.netPayableAmount > 0 ? (
                            <span className="text-emerald-700 dark:text-emerald-400">{formatINR(r.netPayableAmount)}</span>
                          ) : (
                            <span className="text-slate-400">₹0</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 text-xs font-bold text-slate-900 dark:text-slate-100">
                      <td colSpan={3} className="py-3 px-3.5">Filtered Totals ({filteredOrders.length} orders)</td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums">{formatINR(filteredOrders.reduce((s, r) => s + r.grossOrderValue, 0))}</td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums">{formatINR(filteredOrders.reduce((s, r) => s + r.commissionAmount, 0))}</td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums">{formatINR(filteredOrders.reduce((s, r) => s + r.deductionAdjustment + r.refundCancellationAmount, 0))}</td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(filteredOrders.reduce((s, r) => s + r.netPayableAmount, 0))}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'request' && (
          <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7">
              {payoutSummary.hasActivePayoutRequest ? (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-5">
                  <div className="flex items-start gap-3">
                    <Clock className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        Active Payout Request Already in Progress
                      </h3>
                      <p className="mt-1 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        Duplicate payout requests are blocked while an active request is pending or approved for settlement.
                      </p>
                      <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-t border-amber-200/80 dark:border-amber-800/80 pt-3">
                        <div>
                          <dt className="text-slate-500 dark:text-slate-400">Pending Amount</dt>
                          <dd className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">{formatINR(payoutSummary.pendingPayoutTotal)}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 dark:text-slate-400">Masked Destination</dt>
                          <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">{payoutSummary.activeRequest?.maskedDestination || savedMaskedRef || 'Masked Reference'}</dd>
                        </div>
                      </dl>
                      <button
                        type="button"
                        onClick={() => setActiveTab('history')}
                        className="mt-4 rounded-lg bg-slate-900 dark:bg-slate-100 px-3.5 py-2 text-xs font-semibold text-white dark:text-slate-900 cursor-pointer"
                      >
                        View Payout History
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmitPayout} className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Submit Payout Request</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Transfer your verified balance to a masked UPI or bank reference.</p>
                    </div>
                    <div className="text-right">
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">Withdrawable Balance</span>
                      <span className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{formatINR(ledger.availableForPayout)}</span>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="seller-payout-amount" className="text-xs font-semibold text-slate-700 dark:text-slate-300">Payout Amount (INR)</label>
                      {ledger.availableForPayout > 0 && (
                        <button type="button" onClick={() => setAmountInput(String(ledger.availableForPayout))} className="text-xs font-semibold text-[#2874F0] hover:underline cursor-pointer">
                          Use full balance ({formatINR(ledger.availableForPayout)})
                        </button>
                      )}
                    </div>
                    <input
                      id="seller-payout-amount"
                      type="number"
                      step="0.01"
                      min="1"
                      max={ledger.availableForPayout || undefined}
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder="0.00"
                      disabled={!isApproved || ledger.availableForPayout <= 0}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:border-[#2874F0] focus:outline-none disabled:opacity-50"
                      required
                    />
                  </div>

                  <div className="space-y-3 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Payout Destination Reference</span>
                      {savedMaskedRef && (
                        <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                          <button type="button" onClick={() => setUseSavedRef(true)} className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${useSavedRef ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs' : 'text-slate-600 dark:text-slate-400'}`}>Saved Reference</button>
                          <button type="button" onClick={() => setUseSavedRef(false)} className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${!useSavedRef ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs' : 'text-slate-600 dark:text-slate-400'}`}>Update Method</button>
                        </div>
                      )}
                    </div>

                    {useSavedRef && savedMaskedRef ? (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/70 px-4 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{savedMaskedRef}</p>
                          <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5">Status: Masked reference on file</p>
                        </div>
                        <Lock className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-2">
                          <button type="button" onClick={() => setPayoutChannel('upi')} className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold cursor-pointer ${payoutChannel === 'upi' ? 'border-[#2874F0] bg-blue-50/70 dark:bg-blue-950/40 text-[#2874F0]' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'}`}>
                            <Smartphone className="w-4 h-4" aria-hidden="true" />
                            UPI ID Reference
                          </button>
                          <button type="button" onClick={() => setPayoutChannel('bank')} className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold cursor-pointer ${payoutChannel === 'bank' ? 'border-[#2874F0] bg-blue-50/70 dark:bg-blue-950/40 text-[#2874F0]' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'}`}>
                            <Building2 className="w-4 h-4" aria-hidden="true" />
                            Bank Account Reference
                          </button>
                        </div>

                        {payoutChannel === 'upi' ? (
                          <div>
                            <label htmlFor="seller-payout-upi" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">UPI ID (Automatically Masked)</label>
                            <input id="seller-payout-upi" type="text" autoComplete="off" value={upiInput} onChange={(e) => setUpiInput(e.target.value)} placeholder="storename@okhdfcbank" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[#2874F0] focus:outline-none" required />
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input type="text" autoComplete="off" value={bankHolder} onChange={(e) => setBankHolder(e.target.value)} placeholder="Account Holder Name" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100" required />
                            <input type="text" autoComplete="off" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="Bank Name (e.g. HDFC Bank)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100" required />
                            <input type="text" autoComplete="off" maxLength={11} value={bankIfsc} onChange={(e) => setBankIfsc(e.target.value.toUpperCase())} placeholder="IFSC Code (e.g. HDFC0001234)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono uppercase text-slate-900 dark:text-slate-100" required />
                            <input type="text" inputMode="numeric" autoComplete="off" value={bankAccount} onChange={(e) => setBankAccount(e.target.value.replace(/[^0-9]/g, '').slice(0, 18))} placeholder="Account Number (last 4 saved)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100" required />
                          </div>
                        )}
                        {liveMaskedPreview && (
                          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 px-3.5 py-2.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                Stored Masked Reference Preview
                              </p>
                              <p className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                                {liveMaskedPreview}
                              </p>
                            </div>
                            <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
                    <input type="checkbox" checked={securityAck} onChange={(e) => setSecurityAck(e.target.checked)} className="mt-0.5 rounded border-slate-300 dark:border-slate-600 text-[#2874F0]" />
                    <span className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      I confirm this request contains only my payout reference and no bank password, OTP, or UPI PIN.
                    </span>
                  </label>

                  <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {securitySettings?.requireSellerPayout2FA ? 'Smart Basket verifies every payout before settlement.' : 'Settlements are reviewed by Smart Basket Finance.'}
                    </p>
                    <button type="submit" disabled={submitting || !isApproved || ledger.availableForPayout <= 0 || !securityAck} className="inline-flex items-center gap-2 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-45 cursor-pointer">
                      <ArrowDownToLine className="w-4 h-4" aria-hidden="true" />
                      {submitting ? 'Submitting...' : 'Submit Payout Request'}
                    </button>
                  </div>
                </form>
              )}
            </div>

            <aside className="lg:col-span-5 space-y-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 mb-3">Payable Balance Calculation</h4>
                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between"><dt className="text-slate-600 dark:text-slate-400">Verified Delivered Gross</dt><dd className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{formatINR(ledger.eligibleGrossTotal)}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-600 dark:text-slate-400">Less: Smart Basket Commission</dt><dd className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">−{formatINR(ledger.smartBasketCommission)}</dd></div>
                  {ledger.eligibleDeductions > 0 && (
                    <div className="flex justify-between"><dt className="text-slate-600 dark:text-slate-400">Less: Verified Order Adjustments</dt><dd className="font-mono text-amber-700 dark:text-amber-400 tabular-nums">−{formatINR(ledger.eligibleDeductions)}</dd></div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 dark:border-slate-800 pt-2"><dt className="font-semibold text-slate-900 dark:text-slate-100">Net Payable Earnings</dt><dd className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{formatINR(ledger.netPayableEarnings)}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-600 dark:text-slate-400">Less: Completed Payouts</dt><dd className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">−{formatINR(payoutSummary.completedPayoutsTotal)}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-600 dark:text-slate-400">Less: Pending Payout</dt><dd className="font-mono text-amber-700 dark:text-amber-400 tabular-nums">−{formatINR(payoutSummary.pendingPayoutTotal)}</dd></div>
                  <div className="flex justify-between border-t border-slate-200 dark:border-slate-800 pt-2.5"><dt className="font-bold text-slate-900 dark:text-slate-100">Available for Payout</dt><dd className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">{formatINR(ledger.availableForPayout)}</dd></div>
                </dl>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  <p className="font-bold text-slate-900 dark:text-slate-100 mb-1">Payout Credential Security</p>
                  <p>Smart Basket never stores bank passwords, OTPs, CVVs, or UPI PINs. Only your masked payout destination reference and verification status are saved.</p>
                </div>
              </div>
            </aside>
          </div>
        )}

        {activeTab === 'history' && (
          <div className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Seller Payout History</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Masked payout references and settlement statuses isolated to your store.</p>
              </div>
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    { key: 'all', label: 'All' },
                    { key: 'pending', label: 'Pending' },
                    { key: 'approved', label: 'Approved' },
                    { key: 'paid', label: 'Paid' },
                    { key: 'rejected', label: 'Rejected' },
                  ] as const
                ).map((item) => (
                  <button key={item.key} type="button" onClick={() => setHistoryFilter(item.key)} className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${historyFilter === item.key ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs' : 'text-slate-600 dark:text-slate-400'}`}>
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredHistory.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-500 dark:text-slate-400">
                No payout requests match this filter.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left border-collapse min-w-[700px]">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 text-xs font-semibold text-slate-600 dark:text-slate-400">
                      <th className="py-2.5 px-3.5">Request ID</th>
                      <th className="py-2.5 px-3.5">Requested On</th>
                      <th className="py-2.5 px-3.5">Masked Payout Reference</th>
                      <th className="py-2.5 px-3.5">Status &amp; Reference</th>
                      <th className="py-2.5 px-3.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {filteredHistory.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-3.5 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">{row.id}</td>
                        <td className="py-3 px-3.5 text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">{fmtDate(row.requestedAt, true)}</td>
                        <td className="py-3 px-3.5">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{row.maskedDestination}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{row.methodStatus}</div>
                        </td>
                        <td className="py-3 px-3.5">
                          {row.workflowStatus === 'paid' ? (
                            <div>
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Paid
                              </span>
                              {row.utrNumber && <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">UTR: {row.utrNumber}</div>}
                            </div>
                          ) : row.workflowStatus === 'approved' ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#2874F0]">
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              Approved · Awaiting Settlement
                            </span>
                          ) : row.workflowStatus === 'rejected' ? (
                            <div>
                              <span className="inline-flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-400">
                                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                Rejected
                              </span>
                              {row.rejectionReason && <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{row.rejectionReason}</div>}
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                              Pending Review
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatINR(row.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

export const SellerPayoutModule: React.FC<SellerPayoutModuleProps> = (props) => {
  if (props.role === 'admin') {
    return <AdminPayoutControlsView {...props} />;
  }
  return <SellerSelfPayoutView {...props} />;
};
