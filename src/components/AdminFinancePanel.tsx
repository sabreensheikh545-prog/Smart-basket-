import React, { useEffect, useMemo, useState } from 'react';
import { filterOrderForSeller } from '../services/firestoreService';
import {
  Category,
  DEFAULT_SELLER_COMMISSION_PERCENT,
  DEFAULT_STORE_SETTINGS,
  DeliveryBoy,
  Order,
  PaymentAuditLog,
  PayoutRequest,
  Product,
  SellerProfile,
  calculateSellerFinanceLedger,
  calculateSellerOrderCommission,
  formatINR,
  getOrderStatusLabel,
  isOnlinePaidOrder,
  isVerifiedRazorpayOrder,
  normalizeOrderStatus,
  normalizeSellerStatus,
  sanitizeCategoryCommissions,
  sanitizeCommissionPercent,
} from '../types';
import { exportOrdersToCsv } from '../utils/csvExport';

export type AdminDisputeActionType =
  | 'note_logged'
  | 'approve_return'
  | 'mark_refunded'
  | 'cancel_order'
  | 'resolve_dispute';

interface Props {
  orders: Order[];
  sellers: SellerProfile[];
  products: Product[];
  categories: Category[];
  deliveryBoys: DeliveryBoy[];
  payoutRequests: PayoutRequest[];
  paymentLogs?: PaymentAuditLog[];
  adminUsername: string;
  globalCommissionPercent: number;
  categoryCommissions: Record<string, number>;
  isMasterAdmin: boolean;
  onSaveGlobalCommission: (percent: number) => Promise<void> | void;
  onSaveCategoryCommissions: (map: Record<string, number>) => Promise<void> | void;
  onSaveSellerCommission: (
    seller: SellerProfile,
    percent: number | null
  ) => Promise<void> | void;
  onInvestigateDispute: (params: {
    order: Order;
    resolutionNote: string;
    actionTaken: AdminDisputeActionType;
  }) => Promise<boolean | void> | void;
  onMarkPayoutPaid: (
    seller: SellerProfile,
    amount: number,
    options: { utrNumber: string; requestId?: string }
  ) => Promise<void> | void;
  onRejectPayout: (
    seller: SellerProfile,
    request: PayoutRequest,
    reason: string
  ) => Promise<void> | void;
  onSettleRiderCod: (rider: DeliveryBoy, note: string) => Promise<void> | void;
  showModal: (opts: {
    title: string;
    message: string;
    type?: 'info' | 'success' | 'error';
    onConfirm?: () => void;
    confirmText?: string;
  }) => void;
}

function roundMoney(v: number): number {
  return Math.round((Number(v) || 0) * 100) / 100;
}

function formatShortDate(iso?: string): string {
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

export const AdminFinancePanel: React.FC<Props> = ({
  orders,
  sellers,
  products,
  categories,
  deliveryBoys,
  payoutRequests,
  paymentLogs = [],
  adminUsername,
  globalCommissionPercent,
  categoryCommissions,
  isMasterAdmin,
  onSaveGlobalCommission,
  onSaveCategoryCommissions,
  onSaveSellerCommission,
  onInvestigateDispute,
  onMarkPayoutPaid,
  onRejectPayout,
  onSettleRiderCod,
  showModal,
}) => {
  const safeGlobalCommission = sanitizeCommissionPercent(
    globalCommissionPercent,
    DEFAULT_SELLER_COMMISSION_PERCENT
  );
  const safeCategoryCommissions = useMemo(
    () => sanitizeCategoryCommissions(categoryCommissions),
    [categoryCommissions]
  );
  const [payoutSubTab, setPayoutSubTab] = useState<
    'pending' | 'settled' | 'rejected' | 'sellers' | 'seller_orders' | 'disputes'
  >('pending');
  const [csvExportFilter, setCsvExportFilter] = useState<'all' | 'delivered' | 'prepaid' | 'cod'>('all');
  const [utrByKey, setUtrByKey] = useState<Record<string, string>>({});
  const [handoverNoteByRider, setHandoverNoteByRider] = useState<Record<string, string>>({});
  const [globalCommissionInput, setGlobalCommissionInput] = useState<string>(
    String(safeGlobalCommission)
  );
  const [savingGlobalCommission, setSavingGlobalCommission] = useState(false);
  const [categoryDraftById, setCategoryDraftById] = useState<Record<string, string>>({});
  const [savingCategoryCommissions, setSavingCategoryCommissions] = useState(false);
  const [sellerCommissionDraftById, setSellerCommissionDraftById] = useState<Record<string, string>>({});
  const [savingSellerCommissionKey, setSavingSellerCommissionKey] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<{
    request: PayoutRequest;
    seller: SellerProfile | null;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectSubmitting, setRejectSubmitting] = useState(false);

  // All Seller Orders filters
  const [sellerOrderFilterSellerKey, setSellerOrderFilterSellerKey] = useState<string>('all');
  const [sellerOrderFilterStatus, setSellerOrderFilterStatus] = useState<string>('all');
  const [sellerOrderSearch, setSellerOrderSearch] = useState<string>('');

  // Disputes & Returns investigation state
  const [disputeFilter, setDisputeFilter] = useState<'all' | 'returns' | 'cancelled' | 'flagged'>('all');
  const [investigateOrderId, setInvestigateOrderId] = useState<number | null>(null);
  const [disputeNoteDraft, setDisputeNoteDraft] = useState('');
  const [disputeSubmitting, setDisputeSubmitting] = useState(false);

  // Payment Split Ledger state (strictly read-only for online verification; no manual paid overrides)
  const [paymentSplitTab, setPaymentSplitTab] = useState<'razorpay' | 'cod' | 'failed'>('razorpay');
  const [paymentSplitSearch, setPaymentSplitSearch] = useState('');

  useEffect(() => {
    setGlobalCommissionInput(String(safeGlobalCommission));
  }, [safeGlobalCommission]);

  useEffect(() => {
    const nextDrafts: Record<string, string> = {};
    categories.forEach((cat) => {
      const idKey = String(cat.id);
      if (typeof safeCategoryCommissions[idKey] === 'number') {
        nextDrafts[idKey] = String(safeCategoryCommissions[idKey]);
      } else if (typeof safeCategoryCommissions[cat.name] === 'number') {
        nextDrafts[idKey] = String(safeCategoryCommissions[cat.name]);
      } else {
        nextDrafts[idKey] = '';
      }
    });
    setCategoryDraftById(nextDrafts);
  }, [categories, safeCategoryCommissions]);

  const effectiveStoreSettings = useMemo(
    () => ({
      ...DEFAULT_STORE_SETTINGS,
      defaultSellerCommissionPercent: safeGlobalCommission,
      categoryCommissions: safeCategoryCommissions,
    }),
    [safeGlobalCommission, safeCategoryCommissions]
  );

  // 0. Payment Split Ledger (Verified Razorpay Online vs COD vs Failed/Unverified vs Refunds)
  const paymentSplit = useMemo(() => {
    const verifiedOnlineOrders = orders
      .filter((o) => isVerifiedRazorpayOrder(o))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const codOrders = orders
      .filter((o) => {
        if (o.paymentStatus === 'FAILED' || o.paymentStatus === 'PENDING') return false;
        if (isVerifiedRazorpayOrder(o)) return false;
        const pm = (o.paymentMethod || '').trim().toLowerCase();
        return (
          o.paymentStatus === 'COD' ||
          pm.includes('cash on delivery') ||
          pm === 'cod' ||
          pm.includes('(cod)') ||
          !isOnlinePaidOrder(o)
        );
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const failedPaymentLogs = paymentLogs
      .filter((l) => l.verificationStatus === 'FAILED' || l.verificationStatus === 'UNVERIFIED')
      .sort(
        (a, b) =>
          new Date(b.verifiedAt || b.created_at).getTime() -
          new Date(a.verifiedAt || a.created_at).getTime()
      );

    const failedOrUnverifiedOrders = orders
      .filter((o) => {
        if (o.paymentStatus === 'FAILED') return true;
        if (o.paymentStatus === 'PENDING') return true;
        // Flag any online-method order missing verified Razorpay confirmation (excluding doorstep COD UPI)
        if (
          isOnlinePaidOrder(o) &&
          !isVerifiedRazorpayOrder(o) &&
          o.codCollectionMode !== 'UPI'
        ) {
          return true;
        }
        return false;
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const verifiedOnlineTotal = roundMoney(
      verifiedOnlineOrders
        .filter((o) => {
          const st = normalizeOrderStatus(o.status);
          return st !== 'Cancelled' && st !== 'Refunded';
        })
        .reduce((sum, o) => sum + Number(o.total_amount ?? o.total ?? 0), 0)
    );

    const codActiveTotal = roundMoney(
      codOrders
        .filter((o) => {
          const st = normalizeOrderStatus(o.status);
          return st !== 'Cancelled' && st !== 'Refunded';
        })
        .reduce((sum, o) => sum + Number(o.total_amount ?? o.total ?? 0), 0)
    );

    const failedAmountTotal = roundMoney(
      failedPaymentLogs.reduce((sum, l) => sum + Number(l.amount || 0), 0) +
        failedOrUnverifiedOrders
          .filter(
            (o) =>
              !failedPaymentLogs.some(
                (l) => l.orderId === o.id || (o.docId && l.orderDocId === o.docId)
              )
          )
          .reduce((sum, o) => sum + Number(o.total_amount ?? o.total ?? 0), 0)
    );

    const refundedOrders = orders.filter(
      (o) => normalizeOrderStatus(o.status) === 'Refunded' || o.refundStatus === 'refunded'
    );
    const pendingRefundOrders = orders.filter(
      (o) =>
        normalizeOrderStatus(o.status) === 'Return Requested' ||
        o.refundStatus === 'requested' ||
        o.refundStatus === 'processing'
    );
    const refundedAmountTotal = roundMoney(
      refundedOrders.reduce((sum, o) => sum + Number(o.total_amount ?? o.total ?? 0), 0)
    );

    const queryText = paymentSplitSearch.trim().toLowerCase();
    const matchesOrderQuery = (o: Order) => {
      if (!queryText) return true;
      const rzp = (o.razorpayPaymentId || o.razorpay_payment_id || '').toLowerCase();
      return (
        String(o.id).includes(queryText) ||
        (o.name || '').toLowerCase().includes(queryText) ||
        (o.phone || '').toLowerCase().includes(queryText) ||
        rzp.includes(queryText) ||
        (o.paymentMethod || '').toLowerCase().includes(queryText)
      );
    };

    const matchesLogQuery = (l: PaymentAuditLog) => {
      if (!queryText) return true;
      return (
        String(l.orderId || '').includes(queryText) ||
        (l.userEmail || '').toLowerCase().includes(queryText) ||
        (l.razorpayPaymentId || '').toLowerCase().includes(queryText) ||
        (l.razorpayOrderId || '').toLowerCase().includes(queryText) ||
        (l.verificationMessage || '').toLowerCase().includes(queryText)
      );
    };

    return {
      verifiedOnlineOrders: verifiedOnlineOrders.filter(matchesOrderQuery),
      verifiedOnlineCount: verifiedOnlineOrders.length,
      verifiedOnlineTotal,
      codOrders: codOrders.filter(matchesOrderQuery),
      codCount: codOrders.length,
      codActiveTotal,
      failedPaymentLogs: failedPaymentLogs.filter(matchesLogQuery),
      failedOrUnverifiedOrders: failedOrUnverifiedOrders.filter(matchesOrderQuery),
      failedTotalCount:
        failedPaymentLogs.length +
        failedOrUnverifiedOrders.filter(
          (o) =>
            !failedPaymentLogs.some(
              (l) => l.orderId === o.id || (o.docId && l.orderDocId === o.docId)
            )
        ).length,
      failedAmountTotal,
      refundedCount: refundedOrders.length,
      pendingRefundCount: pendingRefundOrders.length,
      refundedAmountTotal,
    };
  }, [orders, paymentLogs, paymentSplitSearch]);

  // 1. Real-time Accounting Metrics strictly calculated from Firestore "Delivered" orders only
  //    using category-wise + per-seller commission rules & deduplicated refund adjustments
  const ledger = useMemo(() => {
    const deliveredOrders = orders.filter((o) => normalizeOrderStatus(o.status) === 'Delivered');
    const cancelledOrReturnedOrders = orders.filter((o) =>
      ['Cancelled', 'Return Requested', 'Return Approved', 'Refunded'].includes(
        normalizeOrderStatus(o.status)
      )
    );

    const gmvDelivered = roundMoney(
      deliveredOrders.reduce((sum, o) => sum + Number(o.total_amount ?? o.total ?? 0), 0)
    );

    const deliveredItemSubtotal = roundMoney(
      deliveredOrders.reduce((sum, o) => {
        const sub =
          typeof o.subtotal === 'number'
            ? o.subtotal
            : (o.items || []).reduce((s, it) => s + Number(it.price || 0) * Number(it.quantity || 0), 0);
        return sum + sub;
      }, 0)
    );

    // Per-seller real ledger (category-wise commissions + deduplicated refund adjustments)
    const sellerRows = sellers.map((seller) => {
      const sEmail = seller.email.trim().toLowerCase();
      const sId = seller.docId || seller.uid || seller.id;
      const sellerProds = products.filter(
        (p) =>
          (p.sellerEmail && p.sellerEmail.trim().toLowerCase() === sEmail) ||
          (p.sellerId && (p.sellerId === sId || p.sellerId === seller.uid || p.sellerId === seller.id))
      );
      const sellerProdIds = new Set(sellerProds.map((p) => p.id));

      const scopedOrders: Order[] = [];
      orders.forEach((ord) => {
        const scoped = filterOrderForSeller(ord, sId, sEmail, sellerProdIds);
        if (scoped) {
          scopedOrders.push(scoped);
        }
      });

      const sellerPayouts = payoutRequests.filter(
        (req) =>
          req.sellerEmail.trim().toLowerCase() === sEmail ||
          req.sellerId === sId ||
          req.sellerId === seller.uid ||
          req.sellerId === seller.id
      );

      const financeLedger = calculateSellerFinanceLedger({
        orders: scopedOrders,
        products: sellerProds.length > 0 ? sellerProds : products,
        categories,
        seller,
        storeSettings: effectiveStoreSettings,
        payoutRequests: sellerPayouts,
      });

      return {
        seller,
        deliveredSellerOrders: financeLedger.deliveredOrderCount,
        deliveredSellerSubtotal: financeLedger.grossDeliveredEarnings,
        financeLedger,
        earnings: {
          grossDelivered: financeLedger.grossDeliveredEarnings,
          commissionPercent: financeLedger.effectiveCommissionPercent,
          hasCustomCommission: financeLedger.hasCustomSellerCommission,
          usesCategoryCommissions: financeLedger.usesCategoryCommissions,
          platformFee: financeLedger.platformCommissionDeducted,
          refundAdjustments: financeLedger.refundCancellationAdjustments,
          netEarnings: financeLedger.netDeliveredEarnings,
          totalPaidOut: financeLedger.completedSettlements,
          pendingPayout: financeLedger.pendingRequestedSettlement,
          withdrawableBalance: financeLedger.availableForSettlement,
        },
      };
    });

    const totalSellerDeliveredSales = roundMoney(
      sellerRows.reduce((sum, row) => sum + row.earnings.grossDelivered, 0)
    );
    const platformCommissionEarned = roundMoney(
      sellerRows.reduce((sum, row) => sum + row.earnings.platformFee, 0)
    );
    const netSellerPayableTotal = roundMoney(
      sellerRows.reduce((sum, row) => sum + row.earnings.netEarnings, 0)
    );
    const totalSellerPaidOut = roundMoney(
      sellers.reduce((sum, s) => sum + Number(s.totalPaidOut || 0), 0)
    );
    const totalSellerUnpaidRemaining = Math.max(
      0,
      roundMoney(
        sellerRows.reduce(
          (sum, row) => sum + row.earnings.withdrawableBalance + row.earnings.pendingPayout,
          0
        )
      )
    );

    // Collections split: Razorpay Prepaid vs COD
    const deliveredPrepaidTotal = roundMoney(
      deliveredOrders
        .filter((o) => isOnlinePaidOrder(o))
        .reduce((sum, o) => sum + Number(o.total_amount ?? o.total ?? 0), 0)
    );
    const allActivePrepaidTotal = roundMoney(
      orders
        .filter(
          (o) =>
            isOnlinePaidOrder(o) &&
            !['Cancelled', 'Refunded'].includes(normalizeOrderStatus(o.status))
        )
        .reduce((sum, o) => sum + Number(o.total_amount ?? o.total ?? 0), 0)
    );
    const deliveredCodTotal = roundMoney(
      deliveredOrders
        .filter((o) => !isOnlinePaidOrder(o))
        .reduce((sum, o) => sum + Number(o.total_amount ?? o.total ?? 0), 0)
    );

    const pendingCodWithRiders = roundMoney(
      deliveryBoys.reduce((sum, r) => sum + Math.max(0, Number(r.codCashInHand || 0)), 0)
    );
    const totalCodHandedOver = roundMoney(
      deliveryBoys.reduce((sum, r) => sum + Math.max(0, Number(r.totalCodSettled || 0)), 0)
    );

    return {
      deliveredCount: deliveredOrders.length,
      voidedCount: cancelledOrReturnedOrders.length,
      gmvDelivered,
      deliveredItemSubtotal,
      totalSellerDeliveredSales,
      platformCommissionEarned,
      netSellerPayableTotal,
      totalSellerPaidOut,
      totalSellerUnpaidRemaining,
      deliveredPrepaidTotal,
      allActivePrepaidTotal,
      deliveredCodTotal,
      pendingCodWithRiders,
      totalCodHandedOver,
      sellerRows,
    };
  }, [orders, sellers, products, categories, deliveryBoys, payoutRequests, effectiveStoreSettings]);

  // Seller-scoped Order Oversight list (all seller orders across the marketplace)
  const sellerOrderOversightRows = useMemo(() => {
    const productById = new Map(products.map((p) => [p.id, p]));
    const sellerByKey = new Map<string, SellerProfile>();
    sellers.forEach((s) => {
      if (s.docId) sellerByKey.set(s.docId, s);
      if (s.uid) sellerByKey.set(s.uid, s);
      if (s.id) sellerByKey.set(s.id, s);
      if (s.email) sellerByKey.set(s.email.trim().toLowerCase(), s);
    });

    const rows: Array<{
      rowKey: string;
      order: Order;
      seller: SellerProfile | null;
      sellerKey: string;
      sellerStoreName: string;
      scopedItemsCount: number;
      gross: number;
      effectiveCommissionPercent: number;
      commissionFee: number;
      netSellerPayable: number;
      categoriesLabel: string;
      rateSourceLabel: string;
    }> = [];

    orders.forEach((ord) => {
      let matchedAnySeller = false;
      sellers.forEach((seller) => {
        const sEmail = seller.email.trim().toLowerCase();
        const sId = seller.docId || seller.uid || seller.id;
        const sellerProdIds = new Set(
          products
            .filter(
              (p) =>
                (p.sellerEmail && p.sellerEmail.trim().toLowerCase() === sEmail) ||
                (p.sellerId &&
                  (p.sellerId === sId || p.sellerId === seller.uid || p.sellerId === seller.id))
            )
            .map((p) => p.id)
        );
        const scoped = filterOrderForSeller(ord, sId, sEmail, sellerProdIds);
        if (!scoped) return;
        matchedAnySeller = true;
        const breakdown = calculateSellerOrderCommission(scoped, {
          products,
          categories,
          seller,
          globalCommissionPercent: safeGlobalCommission,
          categoryCommissions: safeCategoryCommissions,
        });
        const rateSourceLabel = breakdown.rateSources.includes('seller')
          ? 'Custom Seller'
          : breakdown.rateSources.includes('category')
          ? 'Category Rate'
          : 'Global Rate';
        rows.push({
          rowKey: `${ord.docId || ord.id}_${sId}`,
          order: ord,
          seller,
          sellerKey: sId,
          sellerStoreName: seller.storeName,
          scopedItemsCount: scoped.items.reduce((s, it) => s + Number(it.quantity || 0), 0),
          gross: breakdown.sellingPrice,
          effectiveCommissionPercent: breakdown.effectiveCommissionPercent,
          commissionFee: breakdown.commissionAmount,
          netSellerPayable: breakdown.netEarnings,
          categoriesLabel:
            breakdown.categoryNames.length > 0 ? breakdown.categoryNames.join(', ') : 'General',
          rateSourceLabel,
        });
      });

      if (!matchedAnySeller) {
        // Fallback if order items carry sellerName/sellerEmail directly even without matching seller doc
        const itemSellerEmail = (ord.items || [])
          .map((it) => it.sellerEmail || productById.get(it.product_id)?.sellerEmail)
          .find(Boolean);
        const itemSellerName = (ord.items || [])
          .map((it) => it.sellerName || productById.get(it.product_id)?.sellerName)
          .find(Boolean);
        if (itemSellerEmail || itemSellerName) {
          const matchedSeller = itemSellerEmail
            ? sellerByKey.get(itemSellerEmail.trim().toLowerCase()) || null
            : null;
          const breakdown = calculateSellerOrderCommission(ord, {
            products,
            categories,
            seller: matchedSeller,
            globalCommissionPercent: safeGlobalCommission,
            categoryCommissions: safeCategoryCommissions,
          });
          rows.push({
            rowKey: `${ord.docId || ord.id}_direct`,
            order: ord,
            seller: matchedSeller,
            sellerKey: matchedSeller ? matchedSeller.docId || matchedSeller.uid || matchedSeller.id : 'direct',
            sellerStoreName: matchedSeller?.storeName || itemSellerName || itemSellerEmail || 'Seller Store',
            scopedItemsCount: (ord.items || []).reduce((s, it) => s + Number(it.quantity || 0), 0),
            gross: breakdown.sellingPrice,
            effectiveCommissionPercent: breakdown.effectiveCommissionPercent,
            commissionFee: breakdown.commissionAmount,
            netSellerPayable: breakdown.netEarnings,
            categoriesLabel:
              breakdown.categoryNames.length > 0 ? breakdown.categoryNames.join(', ') : 'General',
            rateSourceLabel: breakdown.rateSources.includes('category') ? 'Category Rate' : 'Global Rate',
          });
        }
      }
    });

    return rows.sort(
      (a, b) => new Date(b.order.created_at).getTime() - new Date(a.order.created_at).getTime()
    );
  }, [orders, sellers, products, categories, safeGlobalCommission, safeCategoryCommissions]);

  const filteredSellerOrderRows = useMemo(() => {
    const q = sellerOrderSearch.trim().toLowerCase();
    return sellerOrderOversightRows.filter((row) => {
      if (sellerOrderFilterSellerKey !== 'all' && row.sellerKey !== sellerOrderFilterSellerKey) {
        return false;
      }
      if (
        sellerOrderFilterStatus !== 'all' &&
        normalizeOrderStatus(row.order.status) !== sellerOrderFilterStatus
      ) {
        return false;
      }
      if (!q) return true;
      return (
        String(row.order.id).includes(q) ||
        row.sellerStoreName.toLowerCase().includes(q) ||
        (row.order.name || '').toLowerCase().includes(q) ||
        row.categoriesLabel.toLowerCase().includes(q)
      );
    });
  }, [
    sellerOrderOversightRows,
    sellerOrderFilterSellerKey,
    sellerOrderFilterStatus,
    sellerOrderSearch,
  ]);

  // Disputes, Returns, Seller Rejections & Flagged Orders Queue
  const disputeOrders = useMemo(() => {
    return orders
      .filter((ord) => {
        const norm = normalizeOrderStatus(ord.status);
        const isReturn =
          norm === 'Return Requested' || norm === 'Return Approved' || norm === 'Refunded';
        const isCancelledOrRejected = norm === 'Cancelled' || Boolean(ord.rejectedBySeller);
        const isFlagged =
          Number(ord.failedOtpAttempts || 0) >= 2 ||
          Boolean(ord.fraudReviewStatus && ord.fraudReviewStatus !== 'cleared') ||
          (Array.isArray(ord.activityHistory) &&
            ord.activityHistory.some((a) => a.actorRole === 'admin'));
        return isReturn || isCancelledOrRejected || isFlagged;
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [orders]);

  const filteredDisputeOrders = useMemo(() => {
    return disputeOrders.filter((ord) => {
      const norm = normalizeOrderStatus(ord.status);
      if (disputeFilter === 'returns') {
        return norm === 'Return Requested' || norm === 'Return Approved' || norm === 'Refunded';
      }
      if (disputeFilter === 'cancelled') {
        return norm === 'Cancelled' || Boolean(ord.rejectedBySeller);
      }
      if (disputeFilter === 'flagged') {
        return (
          Number(ord.failedOtpAttempts || 0) >= 2 ||
          Boolean(ord.fraudReviewStatus && ord.fraudReviewStatus !== 'cleared')
        );
      }
      return true;
    });
  }, [disputeOrders, disputeFilter]);

  const activeInvestigateOrder = useMemo(
    () => (investigateOrderId !== null ? orders.find((o) => o.id === investigateOrderId) || null : null),
    [orders, investigateOrderId]
  );

  // 2. Unified Payout Requests (separated cleanly into pending, paid/settled, and rejected)
  const { pendingRequests, settledRequests, rejectedRequests } = useMemo(() => {
    const bySellerEmail = new Map<string, SellerProfile>();
    sellers.forEach((s) => {
      bySellerEmail.set(s.email.trim().toLowerCase(), s);
    });

    const pending: { request: PayoutRequest; seller: SellerProfile | null }[] = [];
    const settled: PayoutRequest[] = [];
    const rejected: PayoutRequest[] = [];
    const pendingSellerEmails = new Set<string>();

    payoutRequests.forEach((req) => {
      const emailKey = req.sellerEmail.trim().toLowerCase();
      const matchedSeller =
        bySellerEmail.get(emailKey) ||
        sellers.find(
          (s) => s.docId === req.sellerId || s.uid === req.sellerId || s.id === req.sellerId
        ) ||
        null;

      if (req.status === 'pending') {
        pendingSellerEmails.add(emailKey);
        pending.push({ request: req, seller: matchedSeller });
      } else if (req.status === 'rejected') {
        rejected.push(req);
      } else {
        settled.push(req);
      }
    });

    // Include any seller with pendingPayoutAmount > 0 who hasn't yet got a row in payout_requests
    sellers.forEach((s) => {
      const emailKey = s.email.trim().toLowerCase();
      const pendingAmt = roundMoney(Number(s.pendingPayoutAmount || 0));
      if (pendingAmt > 0 && !pendingSellerEmails.has(emailKey)) {
        pending.push({
          seller: s,
          request: {
            id: `LEGACY-${s.id}`,
            sellerId: s.docId || s.uid || s.id,
            sellerEmail: s.email,
            storeName: s.storeName,
            ownerName: s.ownerName,
            phone: s.phone,
            payoutAccount: s.payoutAccount || 'Not Set',
            amount: pendingAmt,
            status: 'pending',
            requestedAt: s.payoutRequestedAt || s.created_at,
          },
        });
      }
    });

    return {
      pendingRequests: pending.sort(
        (a, b) =>
          new Date(b.request.requestedAt).getTime() - new Date(a.request.requestedAt).getTime()
      ),
      settledRequests: settled.sort(
        (a, b) =>
          new Date(b.paidAt || b.requestedAt).getTime() -
          new Date(a.paidAt || a.requestedAt).getTime()
      ),
      rejectedRequests: rejected.sort(
        (a, b) =>
          new Date(b.rejectedAt || b.requestedAt).getTime() -
          new Date(a.rejectedAt || a.requestedAt).getTime()
      ),
    };
  }, [payoutRequests, sellers]);

  // 3. Per-Rider COD Collection & Handover rows
  const riderCodRows = useMemo(() => {
    const deliveredCodOrders = orders.filter(
      (o) => o.status === 'Delivered' && !isOnlinePaidOrder(o)
    );
    return deliveryBoys
      .filter((r) => r.kycStatus === 'approved' || Number(r.codCashInHand || 0) > 0 || Number(r.totalCodSettled || 0) > 0)
      .map((rider) => {
        const riderKey = (rider.docId || rider.id).toLowerCase();
        const riderEmail = (rider.email || '').trim().toLowerCase();
        const matchedCodOrders = deliveredCodOrders.filter((ord) => {
          const ordRiderId = (ord.deliveryBoyId || '').toLowerCase();
          const ordRiderEmail = (ord.deliveryBoyEmail || '').trim().toLowerCase();
          return (
            (ordRiderId && (ordRiderId === riderKey || ordRiderId === rider.id.toLowerCase())) ||
            (ordRiderEmail && riderEmail && ordRiderEmail === riderEmail)
          );
        });
        const codDeliveredVolume = roundMoney(
          matchedCodOrders.reduce((sum, o) => sum + Number(o.total_amount ?? o.total ?? 0), 0)
        );
        return {
          rider,
          codDeliveredCount: matchedCodOrders.length,
          codDeliveredVolume,
          pendingCash: roundMoney(Math.max(0, Number(rider.codCashInHand || 0))),
          totalSettled: roundMoney(Math.max(0, Number(rider.totalCodSettled || 0))),
        };
      })
      .sort((a, b) => b.pendingCash - a.pendingCash || b.codDeliveredVolume - a.codDeliveredVolume);
  }, [deliveryBoys, orders]);

  const filteredOrdersForCsv = useMemo(() => {
    if (csvExportFilter === 'delivered') {
      return orders.filter((o) => o.status === 'Delivered');
    }
    if (csvExportFilter === 'prepaid') {
      return orders.filter((o) => isOnlinePaidOrder(o));
    }
    if (csvExportFilter === 'cod') {
      return orders.filter((o) => !isOnlinePaidOrder(o));
    }
    return orders;
  }, [orders, csvExportFilter]);

  const handleExportCsv = () => {
    if (filteredOrdersForCsv.length === 0) {
      showModal({
        title: 'No Matching Orders',
        message: 'No orders match the selected CSV filter yet.',
        type: 'info',
      });
      return;
    }
    const res = exportOrdersToCsv(
      filteredOrdersForCsv,
      `smart-basket-sales-orders-${csvExportFilter}`,
      safeGlobalCommission
    );
    showModal({
      title: 'Sales & Orders CSV Exported',
      message: `Downloaded ${res.filename} with ${res.exportedCount} filtered order & payment record${
        res.exportedCount === 1 ? '' : 's'
      } (${safeGlobalCommission}% default commission).`,
      type: 'success',
    });
  };

  const handleSaveGlobalCommissionClick = async () => {
    if (!isMasterAdmin) {
      showModal({
        title: 'Master Admin Only',
        message: 'Only the Master Admin can update the global platform commission rate.',
        type: 'error',
      });
      return;
    }
    const parsed = Number(globalCommissionInput);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 50) {
      showModal({
        title: 'Invalid Commission %',
        message: 'Enter a commission percentage between 0% and 50%.',
        type: 'error',
      });
      return;
    }
    setSavingGlobalCommission(true);
    try {
      await onSaveGlobalCommission(Math.round(parsed * 100) / 100);
    } finally {
      setSavingGlobalCommission(false);
    }
  };

  const handleSaveCategoryCommissionsClick = async () => {
    if (!isMasterAdmin) {
      showModal({
        title: 'Master Admin Only',
        message: 'Only the Master Admin can update category-wise commission rates.',
        type: 'error',
      });
      return;
    }
    const nextMap: Record<string, number> = {};
    for (const cat of categories) {
      const idKey = String(cat.id);
      const raw = (categoryDraftById[idKey] ?? '').trim();
      if (raw === '') continue;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 50) {
        showModal({
          title: 'Invalid Category Commission %',
          message: `Commission for "${cat.name}" must be between 0% and 50% (or left blank to use global ${safeGlobalCommission}%).`,
          type: 'error',
        });
        return;
      }
      nextMap[idKey] = Math.round(parsed * 100) / 100;
    }
    setSavingCategoryCommissions(true);
    try {
      await onSaveCategoryCommissions(nextMap);
    } finally {
      setSavingCategoryCommissions(false);
    }
  };

  const handleResetAllCategoryCommissions = async () => {
    if (!isMasterAdmin) return;
    setSavingCategoryCommissions(true);
    try {
      await onSaveCategoryCommissions({});
    } finally {
      setSavingCategoryCommissions(false);
    }
  };

  const handleSubmitDisputeAction = async (actionTaken: AdminDisputeActionType) => {
    if (!activeInvestigateOrder || disputeSubmitting) return;
    const cleanNote = disputeNoteDraft.trim();
    if (cleanNote.length < 4) {
      showModal({
        title: 'Investigation Note Required',
        message: 'Enter a brief investigation note (at least 4 characters) to record in admin_logs.',
        type: 'error',
      });
      return;
    }
    setDisputeSubmitting(true);
    try {
      const ok = await onInvestigateDispute({
        order: activeInvestigateOrder,
        resolutionNote: cleanNote,
        actionTaken,
      });
      if (ok !== false) {
        setDisputeNoteDraft('');
        if (actionTaken !== 'note_logged') {
          setInvestigateOrderId(null);
        }
      }
    } finally {
      setDisputeSubmitting(false);
    }
  };

  const handleSaveSellerCommissionClick = async (
    seller: SellerProfile,
    resetToGlobal = false
  ) => {
    if (!isMasterAdmin) {
      showModal({
        title: 'Master Admin Only',
        message: 'Only the Master Admin can set per-seller commission overrides.',
        type: 'error',
      });
      return;
    }
    const key = seller.docId || seller.uid || seller.id;
    let nextPercent: number | null = null;
    if (!resetToGlobal) {
      const raw = (sellerCommissionDraftById[key] ?? '').trim();
      if (raw !== '') {
        const parsed = Number(raw);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 50) {
          showModal({
            title: 'Invalid Seller Commission %',
            message: 'Commission percentage must be between 0% and 50% (or click Global to clear override).',
            type: 'error',
          });
          return;
        }
        nextPercent = Math.round(parsed * 100) / 100;
      }
    }
    setSavingSellerCommissionKey(key);
    try {
      await onSaveSellerCommission(seller, nextPercent);
      setSellerCommissionDraftById((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    } finally {
      setSavingSellerCommissionKey(null);
    }
  };

  const handleSettlePayoutClick = (
    key: string,
    seller: SellerProfile | null,
    amount: number,
    account: string,
    requestId?: string
  ) => {
    if (!isMasterAdmin) {
      showModal({
        title: 'Master Admin Only',
        message: 'Only the Master Admin can approve and settle seller payouts.',
        type: 'error',
      });
      return;
    }
    if (!seller) {
      showModal({
        title: 'Seller Profile Missing',
        message: 'Could not locate the matching seller record for this payout request.',
        type: 'error',
      });
      return;
    }
    const utr = (utrByKey[key] || '').trim();
    if (utr.length < 4) {
      showModal({
        title: 'UTR / Transaction Ref Required',
        message: 'Please enter a valid Bank UTR or UPI Transaction Reference ID (at least 4 characters) before marking Paid.',
        type: 'error',
      });
      return;
    }
    showModal({
      title: 'Confirm Seller Payout Settlement',
      message: `Mark ${formatINR(amount)} as Paid ✓ to ${seller.storeName} (${account}) with UTR/Ref: ${utr}?`,
      type: 'info',
      confirmText: 'Mark Paid ✓',
      onConfirm: async () => {
        await onMarkPayoutPaid(seller, amount, {
          utrNumber: utr,
          requestId: requestId && !requestId.startsWith('LEGACY-') ? requestId : undefined,
        });
        setUtrByKey((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      },
    });
  };

  const handleConfirmRejectPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    if (!isMasterAdmin) {
      showModal({
        title: 'Master Admin Only',
        message: 'Only the Master Admin can reject seller payout requests.',
        type: 'error',
      });
      return;
    }
    if (!rejectTarget.seller) {
      showModal({
        title: 'Seller Profile Missing',
        message: 'Could not locate the matching seller record for this payout request.',
        type: 'error',
      });
      return;
    }
    const cleanReason = rejectReason.trim();
    if (cleanReason.length < 4) {
      showModal({
        title: 'Rejection Reason Required',
        message: 'Please enter a short reason (at least 4 characters) so the seller knows why the payout was rejected.',
        type: 'error',
      });
      return;
    }
    setRejectSubmitting(true);
    try {
      await onRejectPayout(rejectTarget.seller, rejectTarget.request, cleanReason);
      setRejectTarget(null);
      setRejectReason('');
    } finally {
      setRejectSubmitting(false);
    }
  };

  const handleRiderHandoverClick = (rider: DeliveryBoy, pendingCash: number) => {
    if (pendingCash <= 0) return;
    const riderKey = rider.docId || rider.id;
    const customNote = (handoverNoteByRider[riderKey] || '').trim();
    const finalNote = customNote
      ? `${customNote} (Verified by ${adminUsername})`
      : `COD Cash Handover verified by ${adminUsername}`;

    showModal({
      title: 'Confirm COD Cash Handover',
      message: `Confirm you have received ${formatINR(pendingCash)} cash from ${rider.name} (${rider.riderId}) and reset their pending cash-in-hand to ₹0?`,
      type: 'info',
      confirmText: 'Mark Settled ✓',
      onConfirm: async () => {
        await onSettleRiderCod(rider, finalNote);
        setHandoverNoteByRider((prev) => {
          const next = { ...prev };
          delete next[riderKey];
          return next;
        });
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Header & One-Click CSV Report Export */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Finance &amp; Settlements</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time accounting ledger from Delivered Firestore orders, configurable seller commission, payouts &amp; rider COD reconciliation
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={csvExportFilter}
            onChange={(e) =>
              setCsvExportFilter(e.target.value as 'all' | 'delivered' | 'prepaid' | 'cod')
            }
            aria-label="Filter orders for CSV export"
            className="h-10 px-3 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-800 focus:border-[#2874F0] focus:outline-none"
          >
            <option value="all">All Orders ({orders.length})</option>
            <option value="delivered">Delivered Only ({ledger.deliveredCount})</option>
            <option value="prepaid">Razorpay Prepaid</option>
            <option value="cod">Cash on Delivery (COD)</option>
          </select>
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 transition shrink-0"
          >
            <i className="fa-solid fa-file-csv text-[#FFE500] text-sm"></i>
            <span>Export Sales &amp; Orders CSV ({filteredOrdersForCsv.length})</span>
          </button>
        </div>
      </div>

      {/* Global Platform Commission Rate Control (Master Admin) */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-[#2E7D32] flex items-center justify-center shrink-0">
            <i className="fa-solid fa-sliders text-base"></i>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-extrabold text-slate-900">
                Global Seller Platform Commission
              </h2>
              <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[#2E7D32] font-mono text-[11px] font-extrabold">
                Active Default: {safeGlobalCommission}%
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Applied automatically to Delivered seller orders unless a per-seller custom rate is configured below. Default is 0%.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative">
            <input
              type="number"
              min={0}
              max={50}
              step={0.5}
              value={globalCommissionInput}
              disabled={!isMasterAdmin || savingGlobalCommission}
              onChange={(e) => setGlobalCommissionInput(e.target.value)}
              className="h-9 w-28 pl-3 pr-7 rounded-lg bg-slate-50 border border-slate-300 text-xs font-mono font-bold text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none disabled:opacity-60"
            />
            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
              %
            </span>
          </div>
          <button
            type="button"
            disabled={!isMasterAdmin || savingGlobalCommission}
            onClick={handleSaveGlobalCommissionClick}
            className="h-9 px-4 rounded-lg bg-[#2874F0] hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-extrabold transition inline-flex items-center gap-1.5"
          >
            <i className="fa-solid fa-floppy-disk"></i>
            <span>{savingGlobalCommission ? 'Saving...' : 'Save Global %'}</span>
          </button>
          {!isMasterAdmin && (
            <span className="text-[11px] font-semibold text-amber-700">
              Master Admin only
            </span>
          )}
        </div>
      </div>

      {/* Category-Wise Platform Commission Rates (Master Admin) */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-50 text-[#2874F0] flex items-center justify-center shrink-0">
              <i className="fa-solid fa-layer-group text-base"></i>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-extrabold text-slate-900">
                  Category-Wise Commission Rates
                </h2>
                <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 font-mono text-[11px] font-bold tabular-nums">
                  {Object.keys(safeCategoryCommissions).length} Custom Categor
                  {Object.keys(safeCategoryCommissions).length === 1 ? 'y' : 'ies'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Leave blank to inherit Global Default ({safeGlobalCommission}%). Locked in Firestore — sellers can never edit their commission percentage.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isMasterAdmin && Object.keys(safeCategoryCommissions).length > 0 && (
              <button
                type="button"
                disabled={savingCategoryCommissions}
                onClick={handleResetAllCategoryCommissions}
                className="h-9 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
              >
                Reset All to Global
              </button>
            )}
            <button
              type="button"
              disabled={!isMasterAdmin || savingCategoryCommissions}
              onClick={handleSaveCategoryCommissionsClick}
              className="h-9 px-4 rounded-lg bg-[#2874F0] hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-extrabold transition inline-flex items-center gap-1.5"
            >
              <i className="fa-solid fa-floppy-disk"></i>
              <span>{savingCategoryCommissions ? 'Saving...' : 'Save Category Rates'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {categories.map((cat) => {
            const idKey = String(cat.id);
            const savedRate = safeCategoryCommissions[idKey];
            const hasSaved = typeof savedRate === 'number';
            return (
              <div
                key={cat.id}
                className={`rounded-lg border p-2.5 flex items-center justify-between gap-2 ${
                  hasSaved ? 'border-blue-200 bg-blue-50/40' : 'border-slate-200/80 bg-slate-50/50'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">{cat.name}</p>
                  <p className="text-[10px] font-mono text-slate-500">
                    {hasSaved ? `Active: ${savedRate}%` : `Global: ${safeGlobalCommission}%`}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <div className="relative">
                    <input
                      type="number"
                      min={0}
                      max={50}
                      step={0.5}
                      value={categoryDraftById[idKey] ?? ''}
                      disabled={!isMasterAdmin || savingCategoryCommissions}
                      placeholder={String(safeGlobalCommission)}
                      onChange={(e) =>
                        setCategoryDraftById((prev) => ({
                          ...prev,
                          [idKey]: e.target.value,
                        }))
                      }
                      aria-label={`${cat.name} commission percentage`}
                      className="h-8 w-20 pl-2 pr-5 rounded-md bg-white border border-slate-300 text-xs font-mono font-bold text-slate-900 focus:border-[#2874F0] focus:outline-none disabled:opacity-60 tabular-nums"
                    />
                    <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">
                      %
                    </span>
                  </div>
                  {isMasterAdmin && (categoryDraftById[idKey] ?? '') !== '' && (
                    <button
                      type="button"
                      title="Clear category rate to use Global %"
                      onClick={() =>
                        setCategoryDraftById((prev) => ({
                          ...prev,
                          [idKey]: '',
                        }))
                      }
                      className="w-7 h-8 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center"
                    >
                      <i className="fa-solid fa-xmark text-xs"></i>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 1. Real Accounting KPI Ledger */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Delivered GMV
            </span>
            <span className="w-8 h-8 rounded-lg bg-blue-50 text-[#2874F0] flex items-center justify-center">
              <i className="fa-solid fa-chart-line text-sm"></i>
            </span>
          </div>
          <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
            {formatINR(ledger.gmvDelivered)}
          </p>
          <p className="text-[11px] text-slate-500">
            {ledger.deliveredCount} delivered order{ledger.deliveredCount === 1 ? '' : 's'}
            {ledger.voidedCount > 0 ? ` · ${ledger.voidedCount} voided/returned excluded` : ''}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-emerald-200 p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-[#1B5E20]">
              Platform Commission Earned
            </span>
            <span className="w-8 h-8 rounded-lg bg-emerald-50 text-[#2E7D32] flex items-center justify-center">
              <i className="fa-solid fa-percent text-sm"></i>
            </span>
          </div>
          <p className="text-2xl font-extrabold text-[#2E7D32] font-mono tabular-nums">
            {formatINR(ledger.platformCommissionEarned)}
          </p>
          <p className="text-[11px] text-emerald-800">
            Default {safeGlobalCommission}% across {formatINR(ledger.totalSellerDeliveredSales)} delivered seller sales
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Net Payable to Sellers
            </span>
            <span className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <i className="fa-solid fa-building-columns text-sm"></i>
            </span>
          </div>
          <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
            {formatINR(ledger.netSellerPayableTotal)}
          </p>
          <p className="text-[11px] text-slate-500">
            Paid: <strong className="font-mono text-slate-700">{formatINR(ledger.totalSellerPaidOut)}</strong> · Due:{' '}
            <strong className="font-mono text-amber-700">{formatINR(ledger.totalSellerUnpaidRemaining)}</strong>
          </p>
        </div>

        <div className="bg-white rounded-xl border border-amber-200/90 p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-amber-900">
              Razorpay vs. Pending Rider COD
            </span>
            <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
              <i className="fa-solid fa-money-bill-transfer text-sm"></i>
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2 pt-0.5">
            <div>
              <p className="text-[10px] font-bold uppercase text-slate-400">Prepaid Razorpay</p>
              <p className="text-base font-extrabold text-[#2874F0] font-mono tabular-nums">
                {formatINR(ledger.allActivePrepaidTotal)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-bold uppercase text-amber-700">Rider COD Held</p>
              <p className="text-base font-extrabold text-amber-700 font-mono tabular-nums">
                {formatINR(ledger.pendingCodWithRiders)}
              </p>
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            Delivered COD: <strong className="font-mono">{formatINR(ledger.deliveredCodTotal)}</strong> · Handed Over:{' '}
            <strong className="font-mono text-[#2E7D32]">{formatINR(ledger.totalCodHandedOver)}</strong>
          </p>
        </div>
      </div>

      {/* 1.5 Payment Split Ledger (Verified Razorpay Online vs COD vs Failed vs Settlements vs Refunds) */}
      <section className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
              <i className="fa-solid fa-scale-balanced text-[#2874F0]"></i>
              <span>Payment Split Ledger</span>
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Strict separation of Verified Razorpay Online Payments, Cash on Delivery (COD), Failed / Unverified Attempts, Seller Settlements, and Refunds/Disputes.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3 top-1/2 -translate-y-1/2"></i>
            <input
              type="text"
              value={paymentSplitSearch}
              onChange={(e) => setPaymentSplitSearch(e.target.value)}
              placeholder="Search order #, Razorpay ID, customer..."
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-white border border-slate-200 text-xs focus:border-[#2874F0] focus:outline-none"
            />
          </div>
        </div>

        {/* 5-Way Payment Split Summary Strip */}
        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 border-b border-slate-100 bg-slate-50/30">
          <button
            type="button"
            onClick={() => setPaymentSplitTab('razorpay')}
            className={`text-left rounded-xl p-3.5 border transition ${
              paymentSplitTab === 'razorpay'
                ? 'border-[#2874F0] bg-blue-50/60 ring-1 ring-[#2874F0]/20'
                : 'border-slate-200 bg-white hover:border-[#2874F0]/50'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#2874F0]">
                Verified Online (Razorpay)
              </span>
              <i className="fa-solid fa-shield-check text-[#2E7D32] text-xs"></i>
            </div>
            <p className="text-lg font-extrabold text-slate-900 font-mono tabular-nums mt-1">
              {formatINR(paymentSplit.verifiedOnlineTotal)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {paymentSplit.verifiedOnlineCount} verified order{paymentSplit.verifiedOnlineCount === 1 ? '' : 's'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setPaymentSplitTab('cod')}
            className={`text-left rounded-xl p-3.5 border transition ${
              paymentSplitTab === 'cod'
                ? 'border-amber-500 bg-amber-50/70 ring-1 ring-amber-400/30'
                : 'border-slate-200 bg-white hover:border-amber-400/60'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800">
                Cash on Delivery (COD)
              </span>
              <i className="fa-solid fa-money-bill-wave text-amber-600 text-xs"></i>
            </div>
            <p className="text-lg font-extrabold text-slate-900 font-mono tabular-nums mt-1">
              {formatINR(paymentSplit.codActiveTotal)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {paymentSplit.codCount} COD order{paymentSplit.codCount === 1 ? '' : 's'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setPaymentSplitTab('failed')}
            className={`text-left rounded-xl p-3.5 border transition ${
              paymentSplitTab === 'failed'
                ? 'border-rose-500 bg-rose-50/70 ring-1 ring-rose-400/30'
                : 'border-slate-200 bg-white hover:border-rose-400/60'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-700">
                Failed / Unverified
              </span>
              <i className="fa-solid fa-circle-xmark text-rose-600 text-xs"></i>
            </div>
            <p className="text-lg font-extrabold text-rose-700 font-mono tabular-nums mt-1">
              {formatINR(paymentSplit.failedAmountTotal)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {paymentSplit.failedTotalCount} failed/unverified log{paymentSplit.failedTotalCount === 1 ? '' : 's'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setPayoutSubTab('pending')}
            className="text-left rounded-xl p-3.5 border border-slate-200 bg-white hover:border-indigo-400 transition"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700">
                Seller Settlements
              </span>
              <i className="fa-solid fa-wallet text-indigo-600 text-xs"></i>
            </div>
            <p className="text-lg font-extrabold text-slate-900 font-mono tabular-nums mt-1">
              {formatINR(ledger.totalSellerUnpaidRemaining)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {pendingRequests.length} pending · Paid {formatINR(ledger.totalSellerPaidOut)}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setPayoutSubTab('disputes')}
            className="text-left rounded-xl p-3.5 border border-slate-200 bg-white hover:border-rose-400 transition"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-700">
                Refunds &amp; Disputes
              </span>
              <i className="fa-solid fa-rotate-left text-rose-600 text-xs"></i>
            </div>
            <p className="text-lg font-extrabold text-slate-900 font-mono tabular-nums mt-1">
              {formatINR(paymentSplit.refundedAmountTotal)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {paymentSplit.refundedCount} refunded · {paymentSplit.pendingRefundCount} open request{paymentSplit.pendingRefundCount === 1 ? '' : 's'}
            </p>
          </button>
        </div>

        {/* Active Payment Split Ledger Table */}
        <div className="p-4 space-y-3">
          {paymentSplitTab === 'razorpay' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <p className="font-bold text-slate-800">
                  Verified Online Payments — Razorpay ({paymentSplit.verifiedOnlineOrders.length})
                </p>
                <span className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1">
                  <i className="fa-solid fa-lock text-[10px]"></i>
                  Only transactions with verified Razorpay Payment IDs appear here
                </span>
              </div>
              {paymentSplit.verifiedOnlineOrders.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6 text-center text-xs text-slate-500">
                  No verified Razorpay online orders match this filter yet.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase">
                        <th className="py-2.5 px-3">Order</th>
                        <th className="py-2.5 px-3">Customer</th>
                        <th className="py-2.5 px-3">Razorpay Payment ID</th>
                        <th className="py-2.5 px-3">Verification</th>
                        <th className="py-2.5 px-3">Order Status</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                        <th className="py-2.5 px-3">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paymentSplit.verifiedOnlineOrders.slice(0, 25).map((ord) => {
                        const rzpId = ord.razorpayPaymentId || ord.razorpay_payment_id || '—';
                        return (
                          <tr key={ord.docId || ord.id} className="hover:bg-slate-50/60">
                            <td className="py-2.5 px-3 font-mono font-extrabold text-slate-900 whitespace-nowrap">
                              #{ord.id}
                            </td>
                            <td className="py-2.5 px-3">
                              <p className="font-bold text-slate-800">{ord.name}</p>
                              <p className="text-[10px] text-slate-500">{ord.pincode || '110039'}</p>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[11px] text-[#2874F0] whitespace-nowrap">
                              {rzpId}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-[#2E7D32] border border-emerald-200 text-[10px] font-extrabold uppercase">
                                <i className="fa-solid fa-circle-check text-[9px]"></i>
                                {ord.paymentVerified ? 'Razorpay Verified' : 'Razorpay Live Paid'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-[11px] font-bold text-slate-700 whitespace-nowrap">
                              {getOrderStatusLabel(ord.status)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-extrabold text-slate-900 whitespace-nowrap">
                              {formatINR(Number(ord.total_amount ?? ord.total ?? 0))}
                            </td>
                            <td className="py-2.5 px-3 text-[11px] text-slate-500 whitespace-nowrap">
                              {formatShortDate(ord.created_at)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {paymentSplitTab === 'cod' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <p className="font-bold text-slate-800">
                  Cash on Delivery (COD) Orders ({paymentSplit.codOrders.length})
                </p>
                <span className="text-[11px] text-amber-800 font-semibold">
                  Delivered COD: {formatINR(ledger.deliveredCodTotal)} · Handed Over: {formatINR(ledger.totalCodHandedOver)}
                </span>
              </div>
              {paymentSplit.codOrders.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6 text-center text-xs text-slate-500">
                  No Cash on Delivery orders match this filter.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase">
                        <th className="py-2.5 px-3">Order</th>
                        <th className="py-2.5 px-3">Customer</th>
                        <th className="py-2.5 px-3">Delivery Partner</th>
                        <th className="py-2.5 px-3">COD Collection</th>
                        <th className="py-2.5 px-3">Order Status</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                        <th className="py-2.5 px-3">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paymentSplit.codOrders.slice(0, 25).map((ord) => {
                        const norm = normalizeOrderStatus(ord.status);
                        const collected = Boolean(ord.codCashCollected || norm === 'Delivered');
                        return (
                          <tr key={ord.docId || ord.id} className="hover:bg-slate-50/60">
                            <td className="py-2.5 px-3 font-mono font-extrabold text-slate-900 whitespace-nowrap">
                              #{ord.id}
                            </td>
                            <td className="py-2.5 px-3">
                              <p className="font-bold text-slate-800">{ord.name}</p>
                              <p className="text-[10px] text-slate-500">{ord.pincode || '110039'}</p>
                            </td>
                            <td className="py-2.5 px-3 text-[11px] text-slate-700">
                              {ord.deliveryBoyName || ord.providerName || 'Unassigned'}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {norm === 'Cancelled' || norm === 'Refunded' ? (
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase">
                                  Cancelled / Void
                                </span>
                              ) : collected ? (
                                <span className="px-2 py-0.5 rounded bg-emerald-50 text-[#2E7D32] border border-emerald-200 text-[10px] font-extrabold uppercase">
                                  {ord.codCollectionMode === 'UPI' ? 'Collected (Doorstep UPI)' : 'Cash Collected'}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-extrabold uppercase">
                                  Pending Delivery
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-[11px] font-bold text-slate-700 whitespace-nowrap">
                              {getOrderStatusLabel(ord.status)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-extrabold text-slate-900 whitespace-nowrap">
                              {formatINR(Number(ord.total_amount ?? ord.total ?? 0))}
                            </td>
                            <td className="py-2.5 px-3 text-[11px] text-slate-500 whitespace-nowrap">
                              {formatShortDate(ord.created_at)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {paymentSplitTab === 'failed' && (
            <>
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 flex items-start gap-2.5 text-xs text-rose-900">
                <i className="fa-solid fa-shield-halved text-rose-600 mt-0.5 shrink-0"></i>
                <div>
                  <p className="font-extrabold">
                    Payment Verification Integrity Lock (Read-Only Audit)
                  </p>
                  <p className="text-[11px] text-rose-800 mt-0.5">
                    Failed or unverified online payments can never be manually marked as Paid or Successful by any admin. Customers must complete a genuine Razorpay checkout to generate a verified payment record.
                  </p>
                </div>
              </div>

              {paymentSplit.failedPaymentLogs.length === 0 &&
              paymentSplit.failedOrUnverifiedOrders.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6 text-center text-xs text-slate-500">
                  <i className="fa-solid fa-circle-check text-xl text-emerald-500 mb-1.5 block"></i>
                  Zero failed or unverified online payment attempts recorded.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase">
                        <th className="py-2.5 px-3">Source / Ref</th>
                        <th className="py-2.5 px-3">Customer / Email</th>
                        <th className="py-2.5 px-3">Gateway ID</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3">Failure / Audit Reason</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                        <th className="py-2.5 px-3">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paymentSplit.failedPaymentLogs.map((log) => (
                        <tr key={`log_${log.docId || log.id}`} className="hover:bg-rose-50/30">
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-800 whitespace-nowrap">
                            {log.orderId ? `Order #${log.orderId}` : 'Checkout Attempt'}
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-slate-700">
                            {log.userEmail || log.userId || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                            {log.razorpayPaymentId || log.razorpayOrderId || 'None'}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-extrabold uppercase">
                              {log.verificationStatus}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-slate-600 max-w-xs truncate">
                            {log.verificationMessage || 'Gateway verification did not succeed'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-extrabold text-rose-700 whitespace-nowrap">
                            {formatINR(Number(log.amount || 0))}
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-slate-500 whitespace-nowrap">
                            {formatShortDate(log.verifiedAt || log.created_at)}
                          </td>
                        </tr>
                      ))}
                      {paymentSplit.failedOrUnverifiedOrders
                        .filter(
                          (o) =>
                            !paymentSplit.failedPaymentLogs.some(
                              (l) => l.orderId === o.id || (o.docId && l.orderDocId === o.docId)
                            )
                        )
                        .map((ord) => (
                          <tr key={`ord_${ord.docId || ord.id}`} className="hover:bg-rose-50/30">
                            <td className="py-2.5 px-3 font-mono font-bold text-slate-800 whitespace-nowrap">
                              Order #{ord.id}
                            </td>
                            <td className="py-2.5 px-3 text-[11px] text-slate-700">
                              {ord.name}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                              {ord.razorpayPaymentId || ord.razorpay_payment_id || 'Missing'}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-extrabold uppercase">
                                {ord.paymentStatus || 'UNVERIFIED'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-[11px] text-slate-600">
                              Unverified online payment (locked from manual approval)
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-extrabold text-rose-700 whitespace-nowrap">
                              {formatINR(Number(ord.total_amount ?? ord.total ?? 0))}
                            </td>
                            <td className="py-2.5 px-3 text-[11px] text-slate-500 whitespace-nowrap">
                              {formatShortDate(ord.created_at)}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* 2. Seller Payout Requests & Settlement Queue */}
      <section className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
              <i className="fa-solid fa-wallet text-[#2874F0]"></i>
              <span>Seller Payout Requests &amp; Settlement</span>
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Verify seller UPI/Bank details, enter Bank UTR / Transaction Ref ID to Approve &amp; Pay ✓, or Reject with reason
            </p>
          </div>

          <div className="inline-flex flex-wrap items-center p-1 rounded-lg bg-slate-200/70 text-xs font-bold gap-0.5">
            <button
              type="button"
              onClick={() => setPayoutSubTab('pending')}
              className={`px-3 py-1.5 rounded-md transition inline-flex items-center gap-1.5 ${
                payoutSubTab === 'pending'
                  ? 'bg-white text-[#2874F0] shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Pending Requests</span>
              {pendingRequests.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold tabular-nums">
                  {pendingRequests.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setPayoutSubTab('settled')}
              className={`px-3 py-1.5 rounded-md transition ${
                payoutSubTab === 'settled'
                  ? 'bg-white text-[#2874F0] shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Settled ({settledRequests.length})
            </button>
            <button
              type="button"
              onClick={() => setPayoutSubTab('rejected')}
              className={`px-3 py-1.5 rounded-md transition ${
                payoutSubTab === 'rejected'
                  ? 'bg-white text-rose-600 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Rejected ({rejectedRequests.length})
            </button>
            <button
              type="button"
              onClick={() => setPayoutSubTab('sellers')}
              className={`px-3 py-1.5 rounded-md transition ${
                payoutSubTab === 'sellers'
                  ? 'bg-white text-[#2874F0] shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Seller Balances
            </button>
            <button
              type="button"
              onClick={() => setPayoutSubTab('seller_orders')}
              className={`px-3 py-1.5 rounded-md transition ${
                payoutSubTab === 'seller_orders'
                  ? 'bg-white text-[#2874F0] shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Seller Orders ({sellerOrderOversightRows.length})
            </button>
            <button
              type="button"
              onClick={() => setPayoutSubTab('disputes')}
              className={`px-3 py-1.5 rounded-md transition inline-flex items-center gap-1.5 ${
                payoutSubTab === 'disputes'
                  ? 'bg-white text-rose-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Disputes &amp; Returns</span>
              {disputeOrders.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-rose-100 text-rose-700 text-[10px] font-extrabold tabular-nums">
                  {disputeOrders.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {payoutSubTab === 'pending' && (
          <div className="divide-y divide-slate-100">
            {pendingRequests.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <i className="fa-solid fa-circle-check text-2xl text-emerald-400 mb-2 block"></i>
                No pending seller payout requests right now.
              </div>
            ) : (
              pendingRequests.map(({ request, seller }) => {
                const key = request.id;
                return (
                  <div
                    key={key}
                    className="p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 hover:bg-slate-50/50 transition"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900">
                          {request.id}
                        </span>
                        <p className="text-sm font-extrabold text-slate-900 truncate">
                          {request.storeName}
                        </p>
                        <span className="text-xs text-slate-500">({request.ownerName})</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>
                          <i className="fa-solid fa-building-columns text-[#2874F0] mr-1.5"></i>
                          <strong className="font-mono text-slate-900 select-text">
                            {request.payoutAccount || seller?.payoutAccount || 'UPI/Bank not set'}
                          </strong>
                        </span>
                        <span>
                          <i className="fa-regular fa-clock text-slate-400 mr-1"></i>
                          {formatShortDate(request.requestedAt)}
                        </span>
                        {request.phone && (
                          <span className="font-mono text-slate-500">+91 {request.phone}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
                      <div className="sm:text-right sm:mr-1">
                        <p className="text-[10px] font-bold uppercase text-slate-400">Requested</p>
                        <p className="text-lg font-extrabold font-mono text-[#2E7D32] tabular-nums">
                          {formatINR(request.amount)}
                        </p>
                      </div>
                      <input
                        type="text"
                        value={utrByKey[key] || ''}
                        disabled={!isMasterAdmin}
                        onChange={(e) =>
                          setUtrByKey((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        placeholder="Enter UTR / Txn Ref ID"
                        className="h-10 w-full sm:w-48 px-3 rounded-lg bg-slate-50 border border-slate-300 text-xs font-mono font-semibold text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none disabled:opacity-60"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!isMasterAdmin}
                          onClick={() =>
                            handleSettlePayoutClick(
                              key,
                              seller,
                              request.amount,
                              request.payoutAccount || seller?.payoutAccount || '',
                              request.id
                            )
                          }
                          className="h-10 px-4 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-extrabold whitespace-nowrap transition inline-flex items-center justify-center gap-1.5"
                        >
                          <i className="fa-solid fa-check"></i>
                          <span>Approve &amp; Pay ✓</span>
                        </button>
                        <button
                          type="button"
                          disabled={!isMasterAdmin}
                          onClick={() => {
                            setRejectTarget({ request, seller });
                            setRejectReason('');
                          }}
                          className="h-10 px-3.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50 text-rose-700 text-xs font-extrabold whitespace-nowrap transition inline-flex items-center justify-center gap-1.5"
                        >
                          <i className="fa-solid fa-xmark"></i>
                          <span>Reject</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {payoutSubTab === 'settled' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Request ID</th>
                  <th className="py-3 px-4">Seller Store</th>
                  <th className="py-3 px-4">UPI / Bank Account</th>
                  <th className="py-3 px-4">UTR / Ref ID</th>
                  <th className="py-3 px-4 text-right">Amount Paid</th>
                  <th className="py-3 px-4 text-right">Settled On</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {settledRequests.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No settled payouts logged yet.
                    </td>
                  </tr>
                ) : (
                  settledRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono font-bold text-slate-700">{req.id}</td>
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900">{req.storeName}</p>
                        <p className="text-[11px] text-slate-500">{req.ownerName}</p>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">{req.payoutAccount}</td>
                      <td className="py-3 px-4">
                        {req.utrNumber ? (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 font-mono font-bold text-[#2E7D32]">
                            {req.utrNumber}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-extrabold text-[#2E7D32] tabular-nums">
                        {formatINR(req.amount)}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-500 whitespace-nowrap">
                        {formatShortDate(req.paidAt || req.requestedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {payoutSubTab === 'rejected' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Request ID</th>
                  <th className="py-3 px-4">Seller Store</th>
                  <th className="py-3 px-4">UPI / Bank Account</th>
                  <th className="py-3 px-4">Rejection Reason</th>
                  <th className="py-3 px-4 text-right">Amount Returned</th>
                  <th className="py-3 px-4 text-right">Rejected On</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rejectedRequests.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No rejected payout requests.
                    </td>
                  </tr>
                ) : (
                  rejectedRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono font-bold text-slate-700">{req.id}</td>
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900">{req.storeName}</p>
                        <p className="text-[11px] text-slate-500">{req.ownerName}</p>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">{req.payoutAccount}</td>
                      <td className="py-3 px-4 text-rose-700 font-medium max-w-xs">
                        {req.rejectionReason || 'Rejected by Master Admin'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-extrabold text-rose-600 tabular-nums">
                        {formatINR(req.amount)}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-500 whitespace-nowrap">
                        {formatShortDate(req.rejectedAt || req.requestedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {payoutSubTab === 'sellers' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Seller &amp; UPI/Bank</th>
                  <th className="py-3 px-4">Commission %</th>
                  <th className="py-3 px-4 text-right">Delivered Sales</th>
                  <th className="py-3 px-4 text-right">Commission Fee</th>
                  <th className="py-3 px-4 text-right">Net Earned</th>
                  <th className="py-3 px-4 text-right">Paid Out</th>
                  <th className="py-3 px-4 text-right">Available + Pending</th>
                  <th className="py-3 px-4 text-right">Direct Settle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledger.sellerRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No registered sellers yet.
                    </td>
                  </tr>
                ) : (
                  ledger.sellerRows.map(({ seller, deliveredSellerOrders, earnings }) => {
                    const settleAmt = roundMoney(
                      earnings.pendingPayout > 0
                        ? earnings.pendingPayout
                        : earnings.withdrawableBalance
                    );
                    const sellerKey = seller.docId || seller.uid || seller.id;
                    const key = `seller_${sellerKey}`;
                    const statusNorm = normalizeSellerStatus(seller.status);
                    const draftVal =
                      sellerCommissionDraftById[sellerKey] ??
                      (earnings.hasCustomCommission ? String(earnings.commissionPercent) : '');
                    const isSavingComm = savingSellerCommissionKey === sellerKey;
                    return (
                      <tr key={key} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5">
                            <p className="font-bold text-slate-900">{seller.storeName}</p>
                            <span
                              className={`px-1.5 py-0.2 rounded text-[9px] font-extrabold uppercase ${
                                statusNorm === 'approved'
                                  ? 'bg-emerald-50 text-[#2E7D32]'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {statusNorm}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono text-slate-500">
                            {seller.payoutAccount || 'UPI/Bank not added'}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-col gap-1">
                            <span
                              className={`inline-flex w-fit items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold font-mono ${
                                earnings.hasCustomCommission
                                  ? 'bg-blue-50 text-[#2874F0] border border-blue-200'
                                  : earnings.usesCategoryCommissions
                                  ? 'bg-emerald-50 text-[#2E7D32] border border-emerald-200'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {earnings.commissionPercent}%{' '}
                              {earnings.hasCustomCommission
                                ? 'Custom'
                                : earnings.usesCategoryCommissions
                                ? 'Category'
                                : 'Global'}
                            </span>
                            {isMasterAdmin && (
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={50}
                                  step={0.5}
                                  value={draftVal}
                                  placeholder={`${safeGlobalCommission}`}
                                  onChange={(e) =>
                                    setSellerCommissionDraftById((prev) => ({
                                      ...prev,
                                      [sellerKey]: e.target.value,
                                    }))
                                  }
                                  className="h-7 w-16 px-1.5 rounded bg-slate-50 border border-slate-300 text-[11px] font-mono"
                                />
                                <button
                                  type="button"
                                  disabled={isSavingComm}
                                  onClick={() => handleSaveSellerCommissionClick(seller, false)}
                                  className="h-7 px-2 rounded bg-[#2874F0] hover:bg-blue-700 text-white text-[10px] font-bold"
                                >
                                  {isSavingComm ? '...' : 'Save'}
                                </button>
                                {earnings.hasCustomCommission && (
                                  <button
                                    type="button"
                                    disabled={isSavingComm}
                                    onClick={() => handleSaveSellerCommissionClick(seller, true)}
                                    title="Reset to Global Commission %"
                                    className="h-7 px-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-bold"
                                  >
                                    Global
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-800 tabular-nums">
                          <div>{formatINR(earnings.grossDelivered)}</div>
                          <div className="text-[10px] text-slate-400">
                            {deliveredSellerOrders} delivered
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-rose-600 tabular-nums">
                          -{formatINR(earnings.platformFee)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {formatINR(earnings.netEarnings)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-[#2E7D32] font-bold tabular-nums">
                          {formatINR(earnings.totalPaidOut)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-extrabold text-amber-800 tabular-nums">
                          {formatINR(earnings.withdrawableBalance + earnings.pendingPayout)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {settleAmt > 0 ? (
                            <div className="flex items-center justify-end gap-1.5">
                              <input
                                type="text"
                                value={utrByKey[key] || ''}
                                disabled={!isMasterAdmin}
                                onChange={(e) =>
                                  setUtrByKey((prev) => ({ ...prev, [key]: e.target.value }))
                                }
                                placeholder="UTR / Ref"
                                className="h-8 w-28 px-2 rounded bg-slate-50 border border-slate-300 text-[11px] font-mono disabled:opacity-60"
                              />
                              <button
                                type="button"
                                disabled={!isMasterAdmin}
                                onClick={() =>
                                  handleSettlePayoutClick(
                                    key,
                                    seller,
                                    settleAmt,
                                    seller.payoutAccount || 'Registered UPI/Bank'
                                  )
                                }
                                className="h-8 px-2.5 rounded bg-[#2E7D32] hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-[11px] font-bold whitespace-nowrap"
                              >
                                Paid ✓
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-400">Settled</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {payoutSubTab === 'seller_orders' && (
          <div className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
                <input
                  type="text"
                  value={sellerOrderSearch}
                  onChange={(e) => setSellerOrderSearch(e.target.value)}
                  placeholder="Search Order #, Seller Store, Buyer, or Category..."
                  className="w-full h-9 pl-8 pr-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>
              <select
                value={sellerOrderFilterSellerKey}
                onChange={(e) => setSellerOrderFilterSellerKey(e.target.value)}
                aria-label="Filter by seller store"
                className="h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-700 focus:border-[#2874F0] focus:outline-none"
              >
                <option value="all">All Sellers ({sellers.length})</option>
                {sellers.map((s) => {
                  const key = s.docId || s.uid || s.id;
                  return (
                    <option key={key} value={key}>
                      {s.storeName}
                    </option>
                  );
                })}
              </select>
              <select
                value={sellerOrderFilterStatus}
                onChange={(e) => setSellerOrderFilterStatus(e.target.value)}
                aria-label="Filter by order status"
                className="h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-700 focus:border-[#2874F0] focus:outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="Pending">Pending</option>
                <option value="Confirmed">Confirmed / Accepted</option>
                <option value="Processing">Processing</option>
                <option value="Packed">Ready for Pickup</option>
                <option value="Shipped">Shipped</option>
                <option value="Out for Delivery">Out for Delivery</option>
                <option value="Delivered">Delivered</option>
                <option value="Cancelled">Cancelled</option>
                <option value="Return Requested">Return Requested</option>
                <option value="Return Approved">Return Approved</option>
                <option value="Refunded">Refunded</option>
              </select>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    <th className="py-2.5 px-3.5">Order &amp; Date</th>
                    <th className="py-2.5 px-3.5">Seller Store</th>
                    <th className="py-2.5 px-3.5">Categories / Units</th>
                    <th className="py-2.5 px-3.5">Status</th>
                    <th className="py-2.5 px-3.5 text-right">Gross</th>
                    <th className="py-2.5 px-3.5 text-right">Commission</th>
                    <th className="py-2.5 px-3.5 text-right">Net Seller</th>
                    <th className="py-2.5 px-3.5 text-right">Oversight</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSellerOrderRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500">
                        No seller orders match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredSellerOrderRows.slice(0, 60).map((row) => {
                      const normStatus = normalizeOrderStatus(row.order.status);
                      const isVoided =
                        normStatus === 'Cancelled' ||
                        normStatus === 'Refunded' ||
                        normStatus === 'Return Approved';
                      return (
                        <tr key={row.rowKey} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3.5 whitespace-nowrap">
                            <p className="font-mono font-extrabold text-slate-900">
                              #{row.order.id}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              {formatShortDate(row.order.created_at)}
                            </p>
                          </td>
                          <td className="py-2.5 px-3.5">
                            <p className="font-bold text-slate-900">{row.sellerStoreName}</p>
                            <p className="text-[10px] text-slate-500">Buyer: {row.order.name}</p>
                          </td>
                          <td className="py-2.5 px-3.5">
                            <p className="font-medium text-slate-800 max-w-[180px] truncate">
                              {row.categoriesLabel}
                            </p>
                            <p className="text-[10px] text-slate-500 font-mono">
                              {row.scopedItemsCount} unit{row.scopedItemsCount === 1 ? '' : 's'}
                            </p>
                          </td>
                          <td className="py-2.5 px-3.5 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                                normStatus === 'Delivered'
                                  ? 'bg-emerald-50 text-[#2E7D32]'
                                  : isVoided
                                  ? 'bg-rose-50 text-rose-700'
                                  : normStatus === 'Return Requested'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-blue-50 text-[#2874F0]'
                              }`}
                            >
                              {getOrderStatusLabel(row.order.status)}
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                            {formatINR(row.gross)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums">
                            <p className="font-bold text-rose-600">
                              {isVoided ? '₹0' : `−${formatINR(row.commissionFee)}`}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {row.effectiveCommissionPercent}% · {row.rateSourceLabel}
                            </p>
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono font-extrabold tabular-nums">
                            <span className={isVoided ? 'text-slate-400 line-through' : 'text-[#2E7D32]'}>
                              {formatINR(row.netSellerPayable)}
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setInvestigateOrderId(row.order.id);
                                setDisputeNoteDraft('');
                              }}
                              className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-[#2874F0] text-slate-700 text-[11px] font-bold transition inline-flex items-center gap-1"
                            >
                              <i className="fa-solid fa-gavel text-[10px]"></i>
                              <span>Investigate</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {payoutSubTab === 'disputes' && (
          <div className="space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `All Cases (${disputeOrders.length})` },
                    { id: 'returns', label: 'Returns & Refunds' },
                    { id: 'cancelled', label: 'Cancelled / Rejected' },
                    { id: 'flagged', label: 'OTP / Fraud Flagged' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDisputeFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                      disputeFilter === tab.id
                        ? 'bg-[#2874F0] text-white border-[#2874F0]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">
                Every investigation note and resolution action is logged permanently in <span className="font-mono font-bold">admin_logs</span>.
              </p>
            </div>

            {filteredDisputeOrders.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-8 text-center text-xs text-slate-500">
                <i className="fa-solid fa-shield-check text-2xl text-emerald-500 mb-2 block"></i>
                No dispute, return, or flagged order cases match this filter.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {filteredDisputeOrders.map((ord) => {
                  const normStatus = normalizeOrderStatus(ord.status);
                  const adminNotesCount = (ord.activityHistory || []).filter(
                    (e) => e.actorRole === 'admin'
                  ).length;
                  return (
                    <div
                      key={ord.docId || ord.id}
                      className="p-4 bg-white hover:bg-slate-50/60 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-extrabold text-slate-900">
                            Order #{ord.id}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                              normStatus === 'Return Requested'
                                ? 'bg-amber-100 text-amber-900'
                                : normStatus === 'Refunded'
                                ? 'bg-indigo-100 text-indigo-800'
                                : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {getOrderStatusLabel(ord.status)}
                          </span>
                          {ord.rejectedBySeller && (
                            <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-bold">
                              Seller Rejected
                            </span>
                          )}
                          {Number(ord.failedOtpAttempts || 0) >= 2 && (
                            <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                              {ord.failedOtpAttempts} Failed OTPs
                            </span>
                          )}
                          {adminNotesCount > 0 && (
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-[#2874F0] text-[10px] font-bold">
                              {adminNotesCount} Admin Log{adminNotesCount === 1 ? '' : 's'}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-700">
                          <strong>{ord.name}</strong> ·{' '}
                          <span className="font-mono font-bold">{formatINR(ord.total_amount)}</span> ·{' '}
                          <span className="text-slate-500">{formatShortDate(ord.created_at)}</span>
                        </p>
                        {(ord.returnReason || ord.cancelReason) && (
                          <p className="text-xs text-rose-700 line-clamp-2">
                            <strong>Reason:</strong> {ord.returnReason || ord.cancelReason}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setInvestigateOrderId(ord.id);
                            setDisputeNoteDraft('');
                          }}
                          className="h-9 px-3.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                        >
                          <i className="fa-solid fa-magnifying-glass-chart text-[#FFE500]"></i>
                          <span>Open Investigation</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 3. Delivery Partner COD Cash Collection & Handover Ledger */}
      <section className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
              <i className="fa-solid fa-motorcycle text-[#FB641B]"></i>
              <span>Delivery Partner COD Cash Collection &amp; Handover Ledger</span>
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Track exact COD cash collected per rider and reconcile cash handovers to reset pending balance
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 font-bold text-amber-900">
              Pending Cash: <strong className="font-mono">{formatINR(ledger.pendingCodWithRiders)}</strong>
            </span>
            <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 font-bold text-[#2E7D32]">
              Handed Over: <strong className="font-mono">{formatINR(ledger.totalCodHandedOver)}</strong>
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Delivery Partner</th>
                <th className="py-3 px-4 text-right">Delivered COD Orders</th>
                <th className="py-3 px-4 text-right">Total Settled</th>
                <th className="py-3 px-4 text-right">Pending Cash in Hand</th>
                <th className="py-3 px-4 text-right">COD Cash Handover</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {riderCodRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No approved delivery partners with COD activity yet.
                  </td>
                </tr>
              ) : (
                riderCodRows.map(({ rider, codDeliveredCount, codDeliveredVolume, pendingCash, totalSettled }) => {
                  const riderKey = rider.docId || rider.id;
                  return (
                    <tr key={riderKey} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-extrabold text-slate-900">
                          {rider.name}{' '}
                          <span className="font-mono text-[11px] font-semibold text-slate-500">
                            ({rider.riderId})
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          +91 {rider.phone}
                          {rider.areaPincode ? ` · Pincode ${rider.areaPincode}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <p className="font-bold text-slate-900">{formatINR(codDeliveredVolume)}</p>
                        <p className="text-[10px] text-slate-400">
                          {codDeliveredCount} COD deliver{codDeliveredCount === 1 ? 'y' : 'ies'}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <p className="font-bold text-[#2E7D32]">{formatINR(totalSettled)}</p>
                        {rider.lastCashSettledAt && (
                          <p className="text-[10px] text-slate-400">
                            Last: {new Date(rider.lastCashSettledAt).toLocaleDateString('en-IN')}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-md font-mono font-extrabold tabular-nums ${
                            pendingCash > 0
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {formatINR(pendingCash)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {pendingCash > 0 ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <input
                              type="text"
                              value={handoverNoteByRider[riderKey] || ''}
                              onChange={(e) =>
                                setHandoverNoteByRider((prev) => ({
                                  ...prev,
                                  [riderKey]: e.target.value,
                                }))
                              }
                              placeholder="Receipt / Note (opt.)"
                              className="h-8 w-32 px-2 rounded bg-slate-50 border border-slate-300 text-[11px]"
                            />
                            <button
                              type="button"
                              onClick={() => handleRiderHandoverClick(rider, pendingCash)}
                              className="h-8 px-3 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 text-white text-[11px] font-extrabold whitespace-nowrap transition inline-flex items-center gap-1"
                            >
                              <i className="fa-solid fa-hand-holding-dollar"></i>
                              <span>Settled ✓</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] font-bold text-[#2E7D32] inline-flex items-center gap-1">
                            <i className="fa-solid fa-circle-check"></i>
                            <span>Settled</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Reject Seller Payout Reason Modal */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => !rejectSubmitting && setRejectTarget(null)}
        >
          <div
            className="bg-white rounded-xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 bg-rose-50/70 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <i className="fa-solid fa-circle-xmark text-rose-600"></i>
                <h3 className="text-sm font-extrabold text-slate-900">Reject Payout Request</h3>
              </div>
              <button
                type="button"
                disabled={rejectSubmitting}
                onClick={() => setRejectTarget(null)}
                className="w-7 h-7 rounded-md hover:bg-rose-100 text-slate-500 flex items-center justify-center"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </div>
            <form onSubmit={handleConfirmRejectPayout} className="p-5 space-y-4">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
                <p className="font-bold text-slate-900">
                  {rejectTarget.request.storeName}{' '}
                  <span className="font-mono text-slate-500">({rejectTarget.request.id})</span>
                </p>
                <p className="text-slate-600">
                  Amount: <strong className="font-mono text-rose-700">{formatINR(rejectTarget.request.amount)}</strong> · UPI/Bank:{' '}
                  <strong className="font-mono">{rejectTarget.request.payoutAccount}</strong>
                </p>
                <p className="text-[11px] text-slate-500">
                  Rejecting returns this pending amount back to the seller&apos;s Available Balance so they can correct details and re-request.
                </p>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Rejection Reason (visible to seller) *
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={220}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="e.g. UPI ID verification failed. Please update your UPI/Bank details and resubmit."
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:bg-white focus:border-rose-500 focus:outline-none resize-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={rejectSubmitting}
                  onClick={() => setRejectTarget(null)}
                  className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={rejectSubmitting || rejectReason.trim().length < 4}
                  className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <i className="fa-solid fa-ban"></i>
                  <span>{rejectSubmitting ? 'Rejecting...' : 'Confirm Reject'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Master Admin Dispute & Order Investigation Modal */}
      {activeInvestigateOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => !disputeSubmitting && setInvestigateOrderId(null)}
        >
          <div
            className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 bg-[#0F172A] text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold flex items-center gap-2">
                  <i className="fa-solid fa-gavel text-[#FFE500]"></i>
                  <span>Dispute Investigation · Order #{activeInvestigateOrder.id}</span>
                </h3>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Buyer: {activeInvestigateOrder.name} · Amount: {formatINR(activeInvestigateOrder.total_amount)} · Status:{' '}
                  {getOrderStatusLabel(activeInvestigateOrder.status)}
                </p>
              </div>
              <button
                type="button"
                disabled={disputeSubmitting}
                onClick={() => setInvestigateOrderId(null)}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Key Dispute Details & Proof */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">
                    Payment: {isOnlinePaidOrder(activeInvestigateOrder) ? 'Prepaid Online (Razorpay)' : 'Cash on Delivery (COD)'}
                  </span>
                  <span className="font-mono text-slate-600">
                    Placed {formatShortDate(activeInvestigateOrder.created_at)}
                  </span>
                </div>
                {activeInvestigateOrder.returnReason && (
                  <p className="text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    <strong>Return / Refund Reason:</strong> {activeInvestigateOrder.returnReason}
                  </p>
                )}
                {activeInvestigateOrder.cancelReason && (
                  <p className="text-rose-900 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                    <strong>
                      {activeInvestigateOrder.rejectedBySeller ? 'Seller Rejection Reason:' : 'Cancellation Reason:'}
                    </strong>{' '}
                    {activeInvestigateOrder.cancelReason}
                  </p>
                )}
                {activeInvestigateOrder.returnProofPhoto && (
                  <div className="pt-1">
                    <p className="text-[11px] font-bold text-slate-600 mb-1">Buyer Uploaded Proof Photo:</p>
                    <img
                      src={activeInvestigateOrder.returnProofPhoto}
                      alt="Return dispute proof"
                      className="max-h-40 rounded-lg border border-slate-200 object-contain bg-white"
                    />
                  </div>
                )}
              </div>

              {/* Order Activity Audit Timeline */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
                  Order Activity &amp; Investigation Trail ({(activeInvestigateOrder.activityHistory || []).length})
                </p>
                {Array.isArray(activeInvestigateOrder.activityHistory) &&
                activeInvestigateOrder.activityHistory.length > 0 ? (
                  <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-44 overflow-y-auto">
                    {[...activeInvestigateOrder.activityHistory]
                      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
                      .map((ev, idx) => (
                        <div key={`${ev.timestamp}_${idx}`} className="px-3 py-2 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900">
                              {ev.label}{' '}
                              <span className="text-[10px] font-mono uppercase text-slate-500">
                                ({ev.actorRole}: {ev.actor})
                              </span>
                            </p>
                            {ev.note && <p className="text-slate-600 mt-0.5">{ev.note}</p>}
                          </div>
                          <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap shrink-0">
                            {formatShortDate(ev.timestamp)}
                          </span>
                        </div>
                      ))}
                  </div>
                ) : (
                  <p className="text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
                    No activity entries recorded yet.
                  </p>
                )}
              </div>

              {/* Admin Investigation Note & Actions */}
              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-800">
                  Master Admin Investigation Note (logged to Firestore <span className="font-mono">admin_logs</span>) *
                </label>
                <textarea
                  rows={3}
                  value={disputeNoteDraft}
                  onChange={(e) => setDisputeNoteDraft(e.target.value)}
                  maxLength={350}
                  placeholder="Enter verification findings, buyer/seller contact summary, or refund decision (min. 4 characters)..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none resize-none"
                />
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={disputeSubmitting || disputeNoteDraft.trim().length < 4}
                    onClick={() => void handleSubmitDisputeAction('note_logged')}
                    className="h-9 px-3.5 rounded-lg bg-[#2874F0] hover:bg-blue-700 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                  >
                    <i className="fa-solid fa-clipboard-check"></i>
                    <span>Log Note</span>
                  </button>
                  <button
                    type="button"
                    disabled={disputeSubmitting || disputeNoteDraft.trim().length < 4}
                    onClick={() => void handleSubmitDisputeAction('resolve_dispute')}
                    className="h-9 px-3.5 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                  >
                    <i className="fa-solid fa-check-double"></i>
                    <span>Resolve Dispute</span>
                  </button>
                  {normalizeOrderStatus(activeInvestigateOrder.status) === 'Return Requested' && (
                    <button
                      type="button"
                      disabled={disputeSubmitting || disputeNoteDraft.trim().length < 4}
                      onClick={() => void handleSubmitDisputeAction('approve_return')}
                      className="h-9 px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                    >
                      <i className="fa-solid fa-rotate-left"></i>
                      <span>Approve Return</span>
                    </button>
                  )}
                  {normalizeOrderStatus(activeInvestigateOrder.status) !== 'Refunded' && (
                    <button
                      type="button"
                      disabled={disputeSubmitting || disputeNoteDraft.trim().length < 4}
                      onClick={() => void handleSubmitDisputeAction('mark_refunded')}
                      className="h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                    >
                      <i className="fa-solid fa-money-bill-wave"></i>
                      <span>Mark Refunded</span>
                    </button>
                  )}
                  {!['Cancelled', 'Refunded'].includes(normalizeOrderStatus(activeInvestigateOrder.status)) && (
                    <button
                      type="button"
                      disabled={disputeSubmitting || disputeNoteDraft.trim().length < 4}
                      onClick={() => void handleSubmitDisputeAction('cancel_order')}
                      className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"
                    >
                      <i className="fa-solid fa-ban"></i>
                      <span>Cancel Order</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
