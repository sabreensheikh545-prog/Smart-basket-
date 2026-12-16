import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  getCountFromServer,
  getDocs,
  limit,
  query,
} from 'firebase/firestore';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Filter,
  Lock,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { auth, db, getFirestoreErrorMessage } from '../firebase';
import { verifyAdminAccessFirestore } from '../services/firestoreService';
import {
  AdminRecord,
  Category,
  DEFAULT_SELLER_COMMISSION_PERCENT,
  ORDER_STATUS_OPTIONS,
  Order,
  OrderStatus,
  PaymentAuditLog,
  PaymentLedgerRecord,
  PaymentStatus,
  Product,
  ReturnRequest,
  SellerProfile,
  StoreSettings,
  User,
  calculateSellerOrderCommission,
  formatINR,
  getEffectiveProductApprovalStatus,
  isOnlinePaidOrder,
  normalizeOrderStatus,
  normalizeSellerStatus,
  sanitizeCommissionPercent,
} from '../types';

export interface AdminAnalyticsDashboardProps {
  orders: Order[];
  users: User[];
  sellers: SellerProfile[];
  products: Product[];
  categories: Category[];
  paymentLogs?: PaymentAuditLog[];
  storeSettings?: StoreSettings;
  isAdminVerified: boolean;
  verifiedAdminRecord?: AdminRecord | null;
  activeAdminEmail?: string;
  activeAdminDisplayName?: string;
  activeAdminRoleLabel?: string;
  showModal?: (opts: {
    title: string;
    message: string;
    type?: 'info' | 'success' | 'error';
  }) => void;
}

type ReportKey =
  | 'daily_sales'
  | 'weekly_sales'
  | 'monthly_sales'
  | 'seller_performance'
  | 'category_performance'
  | 'product_performance'
  | 'order_status'
  | 'payment_report'
  | 'refund_report'
  | 'commission_report'
  | 'customer_registration';

type DatePreset = 'all' | 'today' | '7d' | '30d' | 'this_month' | 'custom';

interface RawFirestoreCounts {
  users: number | null;
  sellers: number | null;
  products: number | null;
  orders: number | null;
  payments: number | null;
  paymentAuditLogs: number | null;
  returnRequests: number | null;
  checkedAt: string | null;
  errors: string[];
}

interface ReportDefinition {
  id: ReportKey;
  label: string;
  group: 'Sales Trends' | 'Marketplace' | 'Operations & Finance';
  subtitle: string;
}

const REPORT_DEFINITIONS: ReportDefinition[] = [
  {
    id: 'daily_sales',
    label: 'Daily Sales',
    group: 'Sales Trends',
    subtitle: 'Day-by-day marketplace GMV, discounts, refunds, net sales, and order volume',
  },
  {
    id: 'weekly_sales',
    label: 'Weekly Sales',
    group: 'Sales Trends',
    subtitle: 'ISO week-over-week marketplace sales trend and fulfillment performance',
  },
  {
    id: 'monthly_sales',
    label: 'Monthly Sales',
    group: 'Sales Trends',
    subtitle: 'Monthly marketplace GMV, net sales, and order trajectory',
  },
  {
    id: 'seller_performance',
    label: 'Seller Performance',
    group: 'Marketplace',
    subtitle: 'Seller-level GMV, delivery rate, net payable, and separated platform commission',
  },
  {
    id: 'category_performance',
    label: 'Category Performance',
    group: 'Marketplace',
    subtitle: 'Catalog depth, units sold, and gross/net sales contribution by category',
  },
  {
    id: 'product_performance',
    label: 'Product Performance',
    group: 'Marketplace',
    subtitle: 'Item-level units sold, gross sales, stock posture, and approval status',
  },
  {
    id: 'order_status',
    label: 'Order Status',
    group: 'Operations & Finance',
    subtitle: 'Fulfillment stage distribution across pending, delivered, returned, and cancelled orders',
  },
  {
    id: 'payment_report',
    label: 'Payment Report',
    group: 'Operations & Finance',
    subtitle: 'Sanitized payment success, failure, COD, and verification ledger summary',
  },
  {
    id: 'refund_report',
    label: 'Refund Report',
    group: 'Operations & Finance',
    subtitle: 'Refunded orders, return requests, refund amounts, and root-cause breakdown',
  },
  {
    id: 'commission_report',
    label: 'Commission Report',
    group: 'Operations & Finance',
    subtitle: 'Platform profit ledger strictly isolated from seller/marketplace GMV',
  },
  {
    id: 'customer_registration',
    label: 'Customer Registration',
    group: 'Operations & Finance',
    subtitle: 'Customer signup velocity and sanitized cohort activity',
  },
];

const PAYMENT_STATUS_OPTIONS: Array<{ value: 'all' | PaymentStatus; label: string }> = [
  { value: 'all', label: 'All Payment Statuses' },
  { value: 'PAID', label: 'Paid (Online)' },
  { value: 'COD', label: 'Cash on Delivery (COD)' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'PENDING_PAYMENT', label: 'Pending Payment' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'REFUNDED', label: 'Refunded' },
];

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

function parseDateSafe(input?: unknown): Date | null {
  if (!input) return null;
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === 'object' && input !== null && 'toDate' in input) {
    const fn = (input as { toDate?: () => Date }).toDate;
    if (typeof fn === 'function') {
      const d = fn();
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  if (typeof input === 'number') {
    const d = new Date(input);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return null;
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function toDateInputValue(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDayKey(d: Date): string {
  return toDateInputValue(d);
}

function formatMonthKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatIsoWeekKey(d: Date): string {
  const copy = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = copy.getUTCDay() || 7;
  copy.setUTCDate(copy.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(copy.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((copy.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${copy.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function formatShortDate(input?: string | Date | null): string {
  const d = parseDateSafe(input);
  if (!d) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function maskEmail(email?: string): string {
  const clean = (email || '').trim();
  const at = clean.indexOf('@');
  if (at <= 0) return 'Hidden';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function maskName(name?: string, fallbackId?: string | number): string {
  const clean = (name || '').trim();
  if (!clean) return fallbackId ? `Account #${fallbackId}` : 'Anonymous';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return `${parts[0].slice(0, 2)}${parts[0].length > 2 ? '***' : ''}`;
  }
  return `${parts[0]} ${parts[parts.length - 1].slice(0, 1)}.`;
}

function sanitizeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  str = str.replace(/\r?\n/g, ' ').trim();
  // Prevent CSV spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function resolveOrderPaymentStatus(order: Order): PaymentStatus {
  const statusNorm = normalizeOrderStatus(order.status);
  if (order.paymentStatus) {
    const raw = String(order.paymentStatus).toUpperCase();
    if (
      raw === 'PAID' ||
      raw === 'PENDING' ||
      raw === 'PENDING_PAYMENT' ||
      raw === 'COD' ||
      raw === 'FAILED' ||
      raw === 'REFUNDED'
    ) {
      return raw as PaymentStatus;
    }
  }
  if (statusNorm === 'Refunded' || order.refundStatus === 'refunded') {
    return 'REFUNDED';
  }
  if (isOnlinePaidOrder(order)) {
    return 'PAID';
  }
  const pm = (order.paymentMethod || '').toLowerCase();
  if (pm.includes('cod') || pm.includes('cash')) {
    return 'COD';
  }
  return 'PENDING';
}

function resolveOrderFinancials(order: Order) {
  const status = normalizeOrderStatus(order.status);
  const payStatus = resolveOrderPaymentStatus(order);
  const isCancelled = status === 'Cancelled';
  const isFailedUnpaid = payStatus === 'FAILED' && status !== 'Delivered';
  const isRefunded =
    status === 'Refunded' ||
    order.refundStatus === 'refunded' ||
    payStatus === 'REFUNDED';

  const totalAmount = Math.max(0, round2(Number(order.total_amount ?? order.total ?? 0)));
  const couponDisc = Math.max(0, round2(Number(order.couponDiscount || 0)));
  const coinsDisc = Math.max(0, round2(Number(order.smartCoinsDiscount || 0)));
  const discounts = round2(couponDisc + coinsDisc);

  // Gross Sales (GMV) before order-level discounts (cancelled/failed unpaid orders excluded from GMV)
  const grossSales = isCancelled || isFailedUnpaid ? 0 : round2(totalAmount + discounts);
  const effectiveDiscounts = isCancelled || isFailedUnpaid ? 0 : discounts;
  const refundAmount = isRefunded
    ? Math.min(
        grossSales > 0 ? round2(grossSales - effectiveDiscounts) : totalAmount,
        Math.max(0, round2(Number(order.refundedAmount || totalAmount)))
      )
    : 0;
  const netSales = Math.max(0, round2(grossSales - effectiveDiscounts - refundAmount));

  return {
    status,
    payStatus,
    isCancelled,
    isFailedUnpaid,
    isRefunded,
    totalAmount,
    grossSales,
    discounts: effectiveDiscounts,
    refundAmount,
    netSales,
  };
}

function isPendingFulfillmentStatus(status: OrderStatus): boolean {
  return (
    status === 'Pending' ||
    status === 'Placed' ||
    status === 'Confirmed' ||
    status === 'Processing' ||
    status === 'Packed' ||
    status === 'Shipped' ||
    status === 'Dispatched' ||
    status === 'Out for Delivery'
  );
}

function isCustomerUserRecord(u: User): boolean {
  const role = (u.role || 'customer').toLowerCase();
  return role === 'customer' || (!u.role && !u.isSeller);
}

function getOrderSellerKeys(order: Order, productById: Map<number, Product>): string[] {
  const keys = new Set<string>();
  (order.sellerIds || []).forEach((s) => {
    const clean = String(s || '').trim();
    if (clean) keys.add(clean);
  });
  (order.items || []).forEach((it) => {
    if (it.sellerId && it.sellerId.trim()) {
      keys.add(it.sellerId.trim());
    } else {
      const prod = productById.get(it.product_id);
      if (prod?.sellerId && prod.sellerId.trim()) {
        keys.add(prod.sellerId.trim());
      } else {
        keys.add('platform_direct');
      }
    }
  });
  if (keys.size === 0) keys.add('platform_direct');
  return Array.from(keys);
}

function getOrderCategoryIds(order: Order, productById: Map<number, Product>): number[] {
  const ids = new Set<number>();
  (order.items || []).forEach((it) => {
    const prod = productById.get(it.product_id);
    if (prod && typeof prod.cat_id === 'number') {
      ids.add(prod.cat_id);
    }
  });
  return Array.from(ids);
}

interface BarChartDatum {
  label: string;
  primary: number;
  secondary?: number;
  count?: number;
}

const CleanBarChart: React.FC<{
  data: BarChartDatum[];
  primaryLabel: string;
  secondaryLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  valueFormatter?: (v: number) => string;
  emptyMessage: string;
}> = ({
  data,
  primaryLabel,
  secondaryLabel,
  primaryColor = '#2874F0',
  secondaryColor = '#0F766E',
  valueFormatter = formatINR,
  emptyMessage,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="h-56 flex flex-col items-center justify-center text-center px-6 border border-dashed border-slate-200 rounded-lg bg-slate-50/60">
        <BarChart3 className="w-7 h-7 text-slate-400 mb-2" />
        <p className="text-sm font-semibold text-slate-700">No chart data for current filters</p>
        <p className="text-xs text-slate-500 mt-1 max-w-md">{emptyMessage}</p>
      </div>
    );
  }

  const displayData = data.slice(-14);
  const maxVal = Math.max(
    1,
    ...displayData.map((d) => Math.max(d.primary, d.secondary || 0))
  );

  const svgWidth = 760;
  const svgHeight = 230;
  const padLeft = 64;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 38;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;
  const slotW = plotW / displayData.length;
  const hasSecondary = Boolean(secondaryLabel);
  const barW = Math.max(
    8,
    Math.min(hasSecondary ? 18 : 30, (slotW * (hasSecondary ? 0.36 : 0.56)))
  );

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    ratio,
    value: maxVal * ratio,
    y: padTop + plotH - plotH * ratio,
  }));

  const hoveredItem = hoveredIdx !== null ? displayData[hoveredIdx] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span
              className="w-2.5 h-2.5 rounded-xs inline-block"
              style={{ backgroundColor: primaryColor }}
            />
            {primaryLabel}
          </span>
          {secondaryLabel && (
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span
                className="w-2.5 h-2.5 rounded-xs inline-block"
                style={{ backgroundColor: secondaryColor }}
              />
              {secondaryLabel}
            </span>
          )}
        </div>
        <div className="font-mono tabular-nums text-xs text-slate-700 min-h-[18px]">
          {hoveredItem ? (
            <span>
              <strong className="font-semibold text-slate-900">{hoveredItem.label}</strong>
              {' · '}
              {primaryLabel}: {valueFormatter(hoveredItem.primary)}
              {secondaryLabel && hoveredItem.secondary !== undefined
                ? ` · ${secondaryLabel}: ${valueFormatter(hoveredItem.secondary)}`
                : ''}
              {hoveredItem.count !== undefined ? ` · Count: ${hoveredItem.count}` : ''}
            </span>
          ) : (
            <span className="text-slate-400">Hover any bar to inspect exact figures</span>
          )}
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full min-w-[540px] h-56 select-none"
          role="img"
          aria-label={`${primaryLabel} chart`}
        >
          {ticks.map((t, i) => (
            <g key={i}>
              <line
                x1={padLeft}
                x2={svgWidth - padRight}
                y1={t.y}
                y2={t.y}
                stroke="#E2E8F0"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={t.y + 3.5}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono"
              >
                {t.value >= 100000
                  ? `${(t.value / 100000).toFixed(1)}L`
                  : t.value >= 1000
                  ? `${(t.value / 1000).toFixed(1)}k`
                  : Math.round(t.value)}
              </text>
            </g>
          ))}

          {displayData.map((d, idx) => {
            const centerX = padLeft + idx * slotW + slotW / 2;
            const h1 = Math.max(d.primary > 0 ? 3 : 0, (d.primary / maxVal) * plotH);
            const y1 = padTop + plotH - h1;
            const h2 =
              hasSecondary && d.secondary !== undefined
                ? Math.max(d.secondary > 0 ? 3 : 0, (d.secondary / maxVal) * plotH)
                : 0;
            const y2 = padTop + plotH - h2;
            const isHovered = hoveredIdx === idx;

            return (
              <g
                key={`${d.label}-${idx}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                <rect
                  x={padLeft + idx * slotW}
                  y={padTop}
                  width={slotW}
                  height={plotH}
                  fill={isHovered ? 'rgba(40, 116, 240, 0.06)' : 'transparent'}
                />
                {hasSecondary ? (
                  <>
                    <rect
                      x={centerX - barW - 1.5}
                      y={y1}
                      width={barW}
                      height={h1}
                      rx="2"
                      fill={primaryColor}
                      opacity={isHovered ? 1 : 0.88}
                    />
                    <rect
                      x={centerX + 1.5}
                      y={y2}
                      width={barW}
                      height={h2}
                      rx="2"
                      fill={secondaryColor}
                      opacity={isHovered ? 1 : 0.88}
                    />
                  </>
                ) : (
                  <rect
                    x={centerX - barW / 2}
                    y={y1}
                    width={barW}
                    height={h1}
                    rx="2"
                    fill={primaryColor}
                    opacity={isHovered ? 1 : 0.88}
                  />
                )}
                <text
                  x={centerX}
                  y={svgHeight - 14}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] font-mono"
                >
                  {d.label.length > 10 ? `${d.label.slice(0, 9)}…` : d.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

const HorizontalRankChart: React.FC<{
  items: Array<{ label: string; value: number; sublabel?: string; color?: string }>;
  valueFormatter?: (v: number) => string;
  emptyMessage: string;
}> = ({ items, valueFormatter = formatINR, emptyMessage }) => {
  if (items.length === 0) {
    return (
      <div className="h-44 flex flex-col items-center justify-center text-center px-6 border border-dashed border-slate-200 rounded-lg bg-slate-50/60">
        <TrendingUp className="w-6 h-6 text-slate-400 mb-2" />
        <p className="text-sm font-semibold text-slate-700">No ranked records available</p>
        <p className="text-xs text-slate-500 mt-1 max-w-md">{emptyMessage}</p>
      </div>
    );
  }

  const top = items.slice(0, 8);
  const maxVal = Math.max(1, ...top.map((i) => i.value));

  return (
    <div className="space-y-2.5">
      {top.map((item, idx) => {
        const pct = Math.max(item.value > 0 ? 2 : 0, Math.round((item.value / maxVal) * 100));
        return (
          <div key={`${item.label}-${idx}`} className="space-y-1">
            <div className="flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0 truncate">
                <span className="font-semibold text-slate-800">{item.label}</span>
                {item.sublabel && (
                  <span className="text-slate-500 ml-2 font-mono tabular-nums">{item.sublabel}</span>
                )}
              </div>
              <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                {valueFormatter(item.value)}
              </span>
            </div>
            <div className="w-full h-2 bg-slate-100 rounded-xs overflow-hidden">
              <div
                className="h-full rounded-xs transition-all duration-200"
                style={{
                  width: `${pct}%`,
                  backgroundColor: item.color || '#2874F0',
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const AdminAnalyticsDashboard: React.FC<AdminAnalyticsDashboardProps> = ({
  orders,
  users,
  sellers,
  products,
  categories,
  paymentLogs = [],
  storeSettings,
  isAdminVerified,
  verifiedAdminRecord,
  activeAdminEmail,
  activeAdminDisplayName,
  activeAdminRoleLabel,
  showModal,
}) => {
  // Independent Admin Role Guard verification (never rely solely on UI tab visibility)
  const [roleGuardState, setRoleGuardState] = useState<'checking' | 'authorized' | 'denied'>(
    isAdminVerified ? 'checking' : 'denied'
  );
  const [roleGuardReason, setRoleGuardReason] = useState<string>('');

  // Multi-criteria filters
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [sellerFilter, setSellerFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | OrderStatus>('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | PaymentStatus>('all');

  // Active report tab
  const [activeReport, setActiveReport] = useState<ReportKey>('daily_sales');

  // Direct read-only Firestore supplements (payments ledger, return_requests, raw counts)
  const [rawPayments, setRawPayments] = useState<PaymentLedgerRecord[]>([]);
  const [rawReturnRequests, setRawReturnRequests] = useState<ReturnRequest[]>([]);
  const [rawCounts, setRawCounts] = useState<RawFirestoreCounts>({
    users: null,
    sellers: null,
    products: null,
    orders: null,
    payments: null,
    paymentAuditLogs: null,
    returnRequests: null,
    checkedAt: null,
    errors: [],
  });
  const [reconciling, setReconciling] = useState<boolean>(false);
  const [integrityOpen, setIntegrityOpen] = useState<boolean>(false);
  const [simulateZeroState, setSimulateZeroState] = useState<boolean>(false);

  // Verify admin role against Firestore directly (matches existing Admin role checks)
  useEffect(() => {
    let mounted = true;
    const currentUser = auth.currentUser;
    if (!isAdminVerified || !currentUser) {
      setRoleGuardState('denied');
      setRoleGuardReason(
        'Access to Analytics & Reports is restricted to verified Firebase Admin accounts.'
      );
      return;
    }

    setRoleGuardState('checking');
    verifyAdminAccessFirestore({
      uid: currentUser.uid,
      email: currentUser.email,
      displayName: currentUser.displayName,
    })
      .then((res) => {
        if (!mounted) return;
        if (res.isAdmin) {
          setRoleGuardState('authorized');
          setRoleGuardReason('');
        } else {
          setRoleGuardState('denied');
          setRoleGuardReason(
            res.reason || 'Verified Admin role in Firestore is required to view Analytics & Reports.'
          );
        }
      })
      .catch((err) => {
        if (!mounted) return;
        setRoleGuardState('denied');
        setRoleGuardReason(getFirestoreErrorMessage(err));
      });

    return () => {
      mounted = false;
    };
  }, [isAdminVerified, verifiedAdminRecord?.uid, activeAdminEmail]);

  const runFirestoreReconciliation = useCallback(async () => {
    if (roleGuardState !== 'authorized') return;
    setReconciling(true);
    const errors: string[] = [];

    const safeCount = async (colName: string): Promise<number | null> => {
      try {
        const snap = await getCountFromServer(collection(db, colName));
        return snap.data().count;
      } catch (err) {
        errors.push(`${colName}: ${getFirestoreErrorMessage(err)}`);
        return null;
      }
    };

    const safeReadPayments = async (): Promise<PaymentLedgerRecord[]> => {
      try {
        const snap = await getDocs(query(collection(db, 'payments'), limit(1000)));
        return snap.docs.map((d) => ({
          ...(d.data() as PaymentLedgerRecord),
          id: (d.data() as PaymentLedgerRecord).id || d.id,
          docId: d.id,
        }));
      } catch (err) {
        errors.push(`payments read: ${getFirestoreErrorMessage(err)}`);
        return [];
      }
    };

    const safeReadReturns = async (): Promise<ReturnRequest[]> => {
      try {
        const snap = await getDocs(query(collection(db, 'return_requests'), limit(1000)));
        return snap.docs.map((d) => ({
          ...(d.data() as ReturnRequest),
          id: (d.data() as ReturnRequest).id || d.id,
          docId: d.id,
        }));
      } catch (err) {
        errors.push(`return_requests read: ${getFirestoreErrorMessage(err)}`);
        return [];
      }
    };

    const [
      usersCount,
      sellersCount,
      productsCount,
      ordersCount,
      paymentsCount,
      auditLogsCount,
      returnsCount,
      paymentDocs,
      returnDocs,
    ] = await Promise.all([
      safeCount('users'),
      safeCount('sellers'),
      safeCount('products'),
      safeCount('orders'),
      safeCount('payments'),
      safeCount('payment_audit_logs'),
      safeCount('return_requests'),
      safeReadPayments(),
      safeReadReturns(),
    ]);

    setRawPayments(paymentDocs);
    setRawReturnRequests(returnDocs);
    setRawCounts({
      users: usersCount,
      sellers: sellersCount,
      products: productsCount,
      orders: ordersCount,
      payments: paymentsCount,
      paymentAuditLogs: auditLogsCount,
      returnRequests: returnsCount,
      checkedAt: new Date().toISOString(),
      errors,
    });
    setReconciling(false);
  }, [roleGuardState]);

  useEffect(() => {
    if (roleGuardState === 'authorized') {
      runFirestoreReconciliation();
    }
  }, [roleGuardState, runFirestoreReconciliation]);

  // Apply date preset helper
  const handleDatePresetChange = (preset: DatePreset) => {
    setDatePreset(preset);
    const now = new Date();
    const todayStr = toDateInputValue(now);
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === 'today') {
      setDateFrom(todayStr);
      setDateTo(todayStr);
    } else if (preset === '7d') {
      const start = new Date(now);
      start.setDate(start.getDate() - 6);
      setDateFrom(toDateInputValue(start));
      setDateTo(todayStr);
    } else if (preset === '30d') {
      const start = new Date(now);
      start.setDate(start.getDate() - 29);
      setDateFrom(toDateInputValue(start));
      setDateTo(todayStr);
    } else if (preset === 'this_month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      setDateFrom(toDateInputValue(start));
      setDateTo(todayStr);
    }
  };

  const resetAllFilters = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setSellerFilter('all');
    setCategoryFilter('all');
    setOrderStatusFilter('all');
    setPaymentStatusFilter('all');
    setSimulateZeroState(false);
  };

  // Effective input arrays (respecting zero-state preview toggle for self-verification)
  const effectiveOrders = useMemo(() => (simulateZeroState ? [] : orders), [orders, simulateZeroState]);
  const effectiveUsers = useMemo(() => (simulateZeroState ? [] : users), [users, simulateZeroState]);
  const effectiveSellers = useMemo(() => (simulateZeroState ? [] : sellers), [sellers, simulateZeroState]);
  const effectiveProducts = useMemo(() => (simulateZeroState ? [] : products), [products, simulateZeroState]);
  const effectivePaymentLogs = useMemo(
    () => (simulateZeroState ? [] : paymentLogs),
    [paymentLogs, simulateZeroState]
  );
  const effectiveRawPayments = useMemo(
    () => (simulateZeroState ? [] : rawPayments),
    [rawPayments, simulateZeroState]
  );
  const effectiveReturnRequests = useMemo(
    () => (simulateZeroState ? [] : rawReturnRequests),
    [rawReturnRequests, simulateZeroState]
  );

  // Lookup maps
  const productById = useMemo(() => {
    const map = new Map<number, Product>();
    effectiveProducts.forEach((p) => map.set(p.id, p));
    return map;
  }, [effectiveProducts]);

  const categoryById = useMemo(() => {
    const map = new Map<number, Category>();
    categories.forEach((c) => map.set(c.id, c));
    return map;
  }, [categories]);

  const sellerByKey = useMemo(() => {
    const map = new Map<string, SellerProfile>();
    effectiveSellers.forEach((s) => {
      if (s.id) map.set(s.id, s);
      if (s.uid) map.set(s.uid, s);
      if (s.docId) map.set(s.docId, s);
      if (s.email) map.set(s.email.trim().toLowerCase(), s);
    });
    return map;
  }, [effectiveSellers]);

  const sellerOptions = useMemo(() => {
    const map = new Map<string, string>();
    effectiveSellers.forEach((s) => {
      const key = s.uid || s.id || s.docId || '';
      if (key) {
        map.set(key, s.storeName || `Seller ${key.slice(0, 6)}`);
      }
    });
    map.set('platform_direct', 'Platform Direct / Unassigned');
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [effectiveSellers]);

  const globalCommissionPercent = sanitizeCommissionPercent(
    storeSettings?.defaultSellerCommissionPercent,
    DEFAULT_SELLER_COMMISSION_PERCENT
  );
  const categoryCommissions = storeSettings?.categoryCommissions || {};

  // Date bounds
  const dateBounds = useMemo(() => {
    const start = dateFrom ? new Date(`${dateFrom}T00:00:00.000`) : null;
    const end = dateTo ? new Date(`${dateTo}T23:59:59.999`) : null;
    return {
      startMs: start && !Number.isNaN(start.getTime()) ? start.getTime() : null,
      endMs: end && !Number.isNaN(end.getTime()) ? end.getTime() : null,
    };
  }, [dateFrom, dateTo]);

  const matchesDateRange = useCallback(
    (rawDate?: unknown): boolean => {
      if (dateBounds.startMs === null && dateBounds.endMs === null) return true;
      const d = parseDateSafe(rawDate);
      if (!d) return false;
      const ts = d.getTime();
      if (dateBounds.startMs !== null && ts < dateBounds.startMs) return false;
      if (dateBounds.endMs !== null && ts > dateBounds.endMs) return false;
      return true;
    },
    [dateBounds]
  );

  // Filtered Orders matching ALL 5 multi-criteria filters
  const filteredOrders = useMemo(() => {
    return effectiveOrders.filter((ord) => {
      if (!matchesDateRange(ord.created_at || ord.createdAt)) return false;

      if (sellerFilter !== 'all') {
        const orderSellerKeys = getOrderSellerKeys(ord, productById);
        const selectedSeller = sellerByKey.get(sellerFilter);
        const sellerCandidates = new Set<string>([sellerFilter]);
        if (selectedSeller?.id) sellerCandidates.add(selectedSeller.id);
        if (selectedSeller?.uid) sellerCandidates.add(selectedSeller.uid);
        if (selectedSeller?.docId) sellerCandidates.add(selectedSeller.docId);
        const matchesSeller =
          orderSellerKeys.some((k) => sellerCandidates.has(k)) ||
          (selectedSeller?.email &&
            (ord.sellerEmails || []).some(
              (em) => em.trim().toLowerCase() === selectedSeller.email.trim().toLowerCase()
            ));
        if (!matchesSeller) return false;
      }

      if (categoryFilter !== 'all') {
        const targetCatId = Number(categoryFilter);
        const catIds = getOrderCategoryIds(ord, productById);
        if (!catIds.includes(targetCatId)) return false;
      }

      if (orderStatusFilter !== 'all') {
        if (normalizeOrderStatus(ord.status) !== orderStatusFilter) return false;
      }

      if (paymentStatusFilter !== 'all') {
        if (resolveOrderPaymentStatus(ord) !== paymentStatusFilter) return false;
      }

      return true;
    });
  }, [
    effectiveOrders,
    matchesDateRange,
    sellerFilter,
    categoryFilter,
    orderStatusFilter,
    paymentStatusFilter,
    productById,
    sellerByKey,
  ]);

  // Filtered Customers (Date Range applies to registration date)
  const filteredCustomers = useMemo(() => {
    return effectiveUsers.filter(
      (u) => isCustomerUserRecord(u) && matchesDateRange(u.created_at)
    );
  }, [effectiveUsers, matchesDateRange]);

  // Filtered Products (Seller + Category filters apply)
  const filteredProducts = useMemo(() => {
    return effectiveProducts.filter((p) => {
      if (categoryFilter !== 'all' && p.cat_id !== Number(categoryFilter)) return false;
      if (sellerFilter !== 'all') {
        if (sellerFilter === 'platform_direct') {
          if (p.sellerId && p.sellerId.trim()) return false;
        } else {
          const selectedSeller = sellerByKey.get(sellerFilter);
          const sellerCandidates = new Set<string>([sellerFilter]);
          if (selectedSeller?.id) sellerCandidates.add(selectedSeller.id);
          if (selectedSeller?.uid) sellerCandidates.add(selectedSeller.uid);
          if (selectedSeller?.docId) sellerCandidates.add(selectedSeller.docId);
          const matched =
            (p.sellerId && sellerCandidates.has(p.sellerId)) ||
            (selectedSeller?.email &&
              p.sellerEmail &&
              p.sellerEmail.trim().toLowerCase() === selectedSeller.email.trim().toLowerCase());
          if (!matched) return false;
        }
      }
      return true;
    });
  }, [effectiveProducts, categoryFilter, sellerFilter, sellerByKey]);

  // Commission per order calculation (strictly isolated from Marketplace GMV)
  const orderCommissionMap = useMemo(() => {
    const map = new Map<
      string,
      {
        commissionAmount: number;
        effectiveCommissionPercent: number;
        sellingPrice: number;
        sellerNetShare: number;
        rateSources: string[];
        eligible: boolean;
      }
    >();

    filteredOrders.forEach((ord) => {
      const key = ord.docId || String(ord.id);
      const fin = resolveOrderFinancials(ord);
      // Platform commission is earned on non-cancelled, non-refunded, non-failed orders
      const eligible = !fin.isCancelled && !fin.isRefunded && !fin.isFailedUnpaid;
      if (!eligible) {
        map.set(key, {
          commissionAmount: 0,
          effectiveCommissionPercent: 0,
          sellingPrice: fin.netSales,
          sellerNetShare: fin.netSales,
          rateSources: [],
          eligible: false,
        });
        return;
      }

      const primarySellerId = getOrderSellerKeys(ord, productById)[0];
      const sellerObj =
        primarySellerId && primarySellerId !== 'platform_direct'
          ? sellerByKey.get(primarySellerId) || null
          : null;

      const breakdown = calculateSellerOrderCommission(ord, {
        products: effectiveProducts,
        categories,
        seller: sellerObj,
        globalCommissionPercent,
        categoryCommissions,
      });

      map.set(key, {
        commissionAmount: breakdown.commissionAmount,
        effectiveCommissionPercent: breakdown.effectiveCommissionPercent,
        sellingPrice: breakdown.sellingPrice,
        sellerNetShare: breakdown.netEarnings,
        rateSources: breakdown.rateSources,
        eligible: true,
      });
    });

    return map;
  }, [
    filteredOrders,
    productById,
    sellerByKey,
    effectiveProducts,
    categories,
    globalCommissionPercent,
    categoryCommissions,
  ]);

  // Unified Payment Records (sanitized, deduplicated across orders, payments collection, payment_audit_logs)
  const unifiedPaymentRows = useMemo(() => {
    interface SanitizedPaymentRow {
      id: string;
      orderRef: string;
      date: string;
      method: string;
      status: 'SUCCESS' | 'FAILED' | 'PENDING' | 'COD' | 'REFUNDED';
      rawStatus: string;
      amount: number;
      source: 'Order' | 'Payment Ledger' | 'Audit Log';
      customerMasked: string;
      note: string;
    }

    const rows: SanitizedPaymentRow[] = [];
    const seenOrderIds = new Set<string>();

    filteredOrders.forEach((ord) => {
      const payStatus = resolveOrderPaymentStatus(ord);
      const orderStatus = normalizeOrderStatus(ord.status);
      const orderRef = ord.orderNumber || `#${ord.id}`;
      seenOrderIds.add(String(ord.id));
      if (ord.docId) seenOrderIds.add(ord.docId);

      let normalizedOutcome: SanitizedPaymentRow['status'] = 'PENDING';
      if (payStatus === 'FAILED') normalizedOutcome = 'FAILED';
      else if (payStatus === 'REFUNDED' || orderStatus === 'Refunded') normalizedOutcome = 'REFUNDED';
      else if (payStatus === 'PAID') normalizedOutcome = 'SUCCESS';
      else if (payStatus === 'COD') {
        normalizedOutcome = orderStatus === 'Delivered' || ord.codCashCollected ? 'SUCCESS' : 'COD';
      }

      rows.push({
        id: `ord-${ord.docId || ord.id}`,
        orderRef,
        date: ord.created_at || ord.createdAt || '',
        method: ord.paymentMethod || (payStatus === 'COD' ? 'Cash on Delivery' : 'Online'),
        status: normalizedOutcome,
        rawStatus: payStatus,
        amount: round2(Number(ord.total_amount ?? ord.total ?? 0)),
        source: 'Order',
        customerMasked: maskName(ord.name, ord.user_id),
        note:
          payStatus === 'FAILED'
            ? ord.paymentErrorDescription || 'Payment authorization failed'
            : payStatus === 'COD' && normalizedOutcome === 'SUCCESS'
            ? 'COD collected on delivery'
            : payStatus === 'PAID'
            ? 'Online payment verified'
            : orderStatus,
      });
    });

    // Include standalone failed/verified payment ledger docs not already captured in filteredOrders
    const hasOrderSpecificFilter =
      sellerFilter !== 'all' || categoryFilter !== 'all' || orderStatusFilter !== 'all';

    if (!hasOrderSpecificFilter) {
      effectiveRawPayments.forEach((p) => {
        if (!matchesDateRange(p.timestamp)) return;
        const orderKey = p.orderDocId || (p.orderId ? String(p.orderId) : '');
        if (orderKey && seenOrderIds.has(orderKey)) return;
        const rawSt = String(p.status || '').toUpperCase();
        if (paymentStatusFilter !== 'all' && rawSt !== paymentStatusFilter) return;

        let outcome: SanitizedPaymentRow['status'] = 'PENDING';
        if (rawSt === 'FAILED' || rawSt === 'CANCELLED') outcome = 'FAILED';
        else if (rawSt === 'PAID' || rawSt === 'VERIFIED') outcome = 'SUCCESS';
        else if (rawSt === 'REFUNDED') outcome = 'REFUNDED';
        else if (rawSt === 'COD') outcome = 'COD';

        rows.push({
          id: `pay-${p.docId || p.id}`,
          orderRef: p.orderId ? `#${p.orderId}` : 'Unlinked',
          date: p.timestamp,
          method: p.method || 'Online',
          status: outcome,
          rawStatus: rawSt || 'PENDING',
          amount: round2(Number(p.amount || 0)),
          source: 'Payment Ledger',
          customerMasked: maskEmail(p.userEmail),
          note: p.failureReason || (outcome === 'SUCCESS' ? 'Captured in payments ledger' : rawSt),
        });
        if (orderKey) seenOrderIds.add(orderKey);
      });

      effectivePaymentLogs.forEach((log) => {
        if (!matchesDateRange(log.created_at)) return;
        const orderKey = log.orderDocId || (log.orderId ? String(log.orderId) : '');
        if (orderKey && seenOrderIds.has(orderKey)) return;
        const rawSt = String(log.verificationStatus || '').toUpperCase();
        const mappedPayStatus: PaymentStatus =
          rawSt === 'FAILED'
            ? 'FAILED'
            : rawSt === 'VERIFIED'
            ? 'PAID'
            : rawSt === 'COD_PENDING'
            ? 'COD'
            : 'PENDING';
        if (paymentStatusFilter !== 'all' && mappedPayStatus !== paymentStatusFilter) return;

        rows.push({
          id: `audit-${log.docId || log.id}`,
          orderRef: log.orderId ? `#${log.orderId}` : 'Unlinked',
          date: log.created_at,
          method: log.provider === 'cod' ? 'Cash on Delivery' : 'Razorpay',
          status:
            rawSt === 'FAILED'
              ? 'FAILED'
              : rawSt === 'VERIFIED'
              ? 'SUCCESS'
              : rawSt === 'COD_PENDING'
              ? 'COD'
              : 'PENDING',
          rawStatus: rawSt,
          amount: round2(Number(log.amount || 0)),
          source: 'Audit Log',
          customerMasked: maskEmail(log.userEmail),
          note: log.verificationMessage || rawSt,
        });
      });
    }

    return rows.sort((a, b) => {
      const ta = parseDateSafe(a.date)?.getTime() || 0;
      const tb = parseDateSafe(b.date)?.getTime() || 0;
      return tb - ta;
    });
  }, [
    filteredOrders,
    effectiveRawPayments,
    effectivePaymentLogs,
    sellerFilter,
    categoryFilter,
    orderStatusFilter,
    paymentStatusFilter,
    matchesDateRange,
  ]);

  // Master KPI Summary Calculation
  const kpis = useMemo(() => {
    const totalRegisteredCustomers = effectiveUsers.filter(isCustomerUserRecord).length;
    const totalRegisteredSellers = effectiveSellers.length;
    const pendingSellerApplications = effectiveSellers.filter(
      (s) => normalizeSellerStatus(s.status) === 'pending'
    ).length;
    const totalProducts = filteredProducts.length;
    const pendingProductApprovals = filteredProducts.filter(
      (p) => getEffectiveProductApprovalStatus(p) === 'pending'
    ).length;

    let totalOrders = 0;
    let pendingOrders = 0;
    let exactPendingStatusOrders = 0;
    let deliveredOrders = 0;
    let cancelledOrders = 0;
    let returnOrRefundedOrders = 0;

    let grossSales = 0;
    let discounts = 0;
    let refunds = 0;
    let netSales = 0;
    let commissionEarned = 0;

    filteredOrders.forEach((ord) => {
      totalOrders += 1;
      const fin = resolveOrderFinancials(ord);
      if (fin.status === 'Delivered') deliveredOrders += 1;
      else if (fin.status === 'Cancelled') cancelledOrders += 1;
      else if (
        fin.status === 'Return Requested' ||
        fin.status === 'Return Approved' ||
        fin.status === 'Refunded'
      ) {
        returnOrRefundedOrders += 1;
      } else if (isPendingFulfillmentStatus(fin.status)) {
        pendingOrders += 1;
        if (fin.status === 'Pending') exactPendingStatusOrders += 1;
      }

      grossSales += fin.grossSales;
      discounts += fin.discounts;
      refunds += fin.refundAmount;
      netSales += fin.netSales;

      const comm = orderCommissionMap.get(ord.docId || String(ord.id));
      if (comm && comm.eligible) {
        commissionEarned += comm.commissionAmount;
      }
    });

    const paymentSuccessCount = unifiedPaymentRows.filter((r) => r.status === 'SUCCESS').length;
    const paymentFailureCount = unifiedPaymentRows.filter((r) => r.status === 'FAILED').length;
    const paymentPendingCodCount = unifiedPaymentRows.filter(
      (r) => r.status === 'PENDING' || r.status === 'COD'
    ).length;

    return {
      totalRegisteredCustomers,
      filteredCustomersCount: filteredCustomers.length,
      totalRegisteredSellers,
      pendingSellerApplications,
      totalProducts,
      pendingProductApprovals,
      totalOrders,
      pendingOrders,
      exactPendingStatusOrders,
      deliveredOrders,
      cancelledOrders,
      returnOrRefundedOrders,
      grossSales: round2(grossSales),
      discounts: round2(discounts),
      refunds: round2(refunds),
      netSales: round2(netSales),
      commissionEarned: round2(commissionEarned),
      paymentSuccessCount,
      paymentFailureCount,
      paymentPendingCodCount,
    };
  }, [
    effectiveUsers,
    effectiveSellers,
    filteredProducts,
    filteredOrders,
    filteredCustomers.length,
    orderCommissionMap,
    unifiedPaymentRows,
  ]);

  // ==================== 11 REPORT DATA BUILDERS ====================

  // 1, 2, 3: Daily, Weekly, Monthly Sales
  const salesTrends = useMemo(() => {
    const buildSeries = (bucketFn: (d: Date) => string) => {
      const map = new Map<
        string,
        {
          period: string;
          orders: number;
          delivered: number;
          cancelled: number;
          grossSales: number;
          discounts: number;
          refunds: number;
          netSales: number;
        }
      >();

      filteredOrders.forEach((ord) => {
        const d = parseDateSafe(ord.created_at || ord.createdAt);
        if (!d) return;
        const key = bucketFn(d);
        const fin = resolveOrderFinancials(ord);
        const entry = map.get(key) || {
          period: key,
          orders: 0,
          delivered: 0,
          cancelled: 0,
          grossSales: 0,
          discounts: 0,
          refunds: 0,
          netSales: 0,
        };
        entry.orders += 1;
        if (fin.status === 'Delivered') entry.delivered += 1;
        if (fin.status === 'Cancelled') entry.cancelled += 1;
        entry.grossSales = round2(entry.grossSales + fin.grossSales);
        entry.discounts = round2(entry.discounts + fin.discounts);
        entry.refunds = round2(entry.refunds + fin.refundAmount);
        entry.netSales = round2(entry.netSales + fin.netSales);
        map.set(key, entry);
      });

      return Array.from(map.values()).sort((a, b) => a.period.localeCompare(b.period));
    };

    return {
      daily: buildSeries(formatDayKey),
      weekly: buildSeries(formatIsoWeekKey),
      monthly: buildSeries(formatMonthKey),
    };
  }, [filteredOrders]);

  // 4: Seller Performance
  const sellerPerformanceRows = useMemo(() => {
    const map = new Map<
      string,
      {
        sellerKey: string;
        storeName: string;
        status: string;
        orders: number;
        delivered: number;
        unitsSold: number;
        grossSales: number;
        netSales: number;
        commissionEarned: number;
        sellerNetPayable: number;
      }
    >();

    // Seed with registered sellers if no seller filter excludes them
    effectiveSellers.forEach((s) => {
      const key = s.uid || s.id || s.docId || '';
      if (!key) return;
      if (sellerFilter !== 'all' && key !== sellerFilter && s.id !== sellerFilter && s.uid !== sellerFilter) {
        return;
      }
      map.set(key, {
        sellerKey: key,
        storeName: s.storeName || `Seller ${key.slice(0, 6)}`,
        status: normalizeSellerStatus(s.status),
        orders: 0,
        delivered: 0,
        unitsSold: 0,
        grossSales: 0,
        netSales: 0,
        commissionEarned: 0,
        sellerNetPayable: 0,
      });
    });

    filteredOrders.forEach((ord) => {
      const fin = resolveOrderFinancials(ord);
      const sellerKeys = getOrderSellerKeys(ord, productById);
      const items = Array.isArray(ord.items) ? ord.items : [];
      const orderComm = orderCommissionMap.get(ord.docId || String(ord.id));

      sellerKeys.forEach((sKey) => {
        const matchedSeller = sellerByKey.get(sKey);
        const canonicalKey = matchedSeller?.uid || matchedSeller?.id || matchedSeller?.docId || sKey;
        if (sellerFilter !== 'all' && canonicalKey !== sellerFilter && sKey !== sellerFilter) {
          return;
        }
        const entry = map.get(canonicalKey) || {
          sellerKey: canonicalKey,
          storeName:
            matchedSeller?.storeName ||
            (canonicalKey === 'platform_direct'
              ? 'Platform Direct / Storefront'
              : `Seller ${canonicalKey.slice(0, 6)}`),
          status: matchedSeller ? normalizeSellerStatus(matchedSeller.status) : 'direct',
          orders: 0,
          delivered: 0,
          unitsSold: 0,
          grossSales: 0,
          netSales: 0,
          commissionEarned: 0,
          sellerNetPayable: 0,
        };

        const sellerItems =
          sellerKeys.length === 1
            ? items
            : items.filter((it) => {
                const prod = productById.get(it.product_id);
                const itKey = it.sellerId || prod?.sellerId || 'platform_direct';
                return itKey === sKey || itKey === canonicalKey;
              });

        const shareUnits = sellerItems.reduce((acc, it) => acc + Math.max(1, Number(it.quantity || 1)), 0);
        const totalItemsGross = items.reduce(
          (acc, it) => acc + Number(it.price || 0) * Math.max(1, Number(it.quantity || 1)),
          0
        );
        const sellerItemsGross = sellerItems.reduce(
          (acc, it) => acc + Number(it.price || 0) * Math.max(1, Number(it.quantity || 1)),
          0
        );
        const ratio =
          sellerKeys.length === 1
            ? 1
            : totalItemsGross > 0
            ? sellerItemsGross / totalItemsGross
            : 1 / sellerKeys.length;

        const grossPart = round2(fin.grossSales * ratio);
        const netPart = round2(fin.netSales * ratio);
        const commPart = orderComm?.eligible ? round2(orderComm.commissionAmount * ratio) : 0;

        entry.orders += 1;
        if (fin.status === 'Delivered') entry.delivered += 1;
        entry.unitsSold += shareUnits;
        entry.grossSales = round2(entry.grossSales + grossPart);
        entry.netSales = round2(entry.netSales + netPart);
        entry.commissionEarned = round2(entry.commissionEarned + commPart);
        entry.sellerNetPayable = Math.max(0, round2(entry.netSales - entry.commissionEarned));
        map.set(canonicalKey, entry);
      });
    });

    return Array.from(map.values()).sort((a, b) => b.grossSales - a.grossSales || b.orders - a.orders);
  }, [effectiveSellers, filteredOrders, sellerFilter, productById, sellerByKey, orderCommissionMap]);

  // 5: Category Performance
  const categoryPerformanceRows = useMemo(() => {
    const map = new Map<
      number,
      {
        categoryId: number;
        categoryName: string;
        productCount: number;
        orderIds: Set<string>;
        unitsSold: number;
        grossSales: number;
        netSales: number;
      }
    >();

    categories.forEach((cat) => {
      if (categoryFilter !== 'all' && cat.id !== Number(categoryFilter)) return;
      map.set(cat.id, {
        categoryId: cat.id,
        categoryName: cat.name,
        productCount: filteredProducts.filter((p) => p.cat_id === cat.id).length,
        orderIds: new Set<string>(),
        unitsSold: 0,
        grossSales: 0,
        netSales: 0,
      });
    });

    filteredOrders.forEach((ord) => {
      const fin = resolveOrderFinancials(ord);
      const items = Array.isArray(ord.items) ? ord.items : [];
      const orderLineTotal = items.reduce(
        (acc, it) => acc + Number(it.price || 0) * Math.max(1, Number(it.quantity || 1)),
        0
      );

      items.forEach((it) => {
        const prod = productById.get(it.product_id);
        const catId = prod?.cat_id ?? -1;
        if (categoryFilter !== 'all' && catId !== Number(categoryFilter)) return;
        const catName =
          catId === -1 ? 'Uncategorized' : categoryById.get(catId)?.name || `Category #${catId}`;

        const entry = map.get(catId) || {
          categoryId: catId,
          categoryName: catName,
          productCount: filteredProducts.filter((p) => p.cat_id === catId).length,
          orderIds: new Set<string>(),
          unitsSold: 0,
          grossSales: 0,
          netSales: 0,
        };

        const qty = Math.max(1, Number(it.quantity || 1));
        const lineGross = Number(it.price || 0) * qty;
        const ratio = orderLineTotal > 0 ? lineGross / orderLineTotal : 1 / Math.max(1, items.length);

        entry.orderIds.add(ord.docId || String(ord.id));
        if (!fin.isCancelled && !fin.isFailedUnpaid) {
          entry.unitsSold += qty;
          entry.grossSales = round2(entry.grossSales + fin.grossSales * ratio);
          entry.netSales = round2(entry.netSales + fin.netSales * ratio);
        }
        map.set(catId, entry);
      });
    });

    const list = Array.from(map.values()).map((r) => ({
      categoryId: r.categoryId,
      categoryName: r.categoryName,
      productCount: r.productCount,
      orders: r.orderIds.size,
      unitsSold: r.unitsSold,
      grossSales: r.grossSales,
      netSales: r.netSales,
    }));

    const totalGross = list.reduce((acc, r) => acc + r.grossSales, 0);
    return list
      .map((r) => ({
        ...r,
        sharePercent: totalGross > 0 ? round2((r.grossSales / totalGross) * 100) : 0,
      }))
      .sort((a, b) => b.grossSales - a.grossSales || b.productCount - a.productCount);
  }, [categories, categoryFilter, filteredProducts, filteredOrders, productById, categoryById]);

  // 6: Product Performance
  const productPerformanceRows = useMemo(() => {
    const map = new Map<
      number,
      {
        productId: number;
        name: string;
        categoryName: string;
        sellerName: string;
        stock: number;
        approvalStatus: string;
        unitsSold: number;
        orders: number;
        grossSales: number;
      }
    >();

    filteredProducts.forEach((p) => {
      const sellerObj = p.sellerId ? sellerByKey.get(p.sellerId) : undefined;
      map.set(p.id, {
        productId: p.id,
        name: p.name,
        categoryName: categoryById.get(p.cat_id)?.name || `Category #${p.cat_id}`,
        sellerName: sellerObj?.storeName || p.sellerName || 'Platform Direct',
        stock: Number(p.stock || 0),
        approvalStatus: getEffectiveProductApprovalStatus(p),
        unitsSold: 0,
        orders: 0,
        grossSales: 0,
      });
    });

    filteredOrders.forEach((ord) => {
      const fin = resolveOrderFinancials(ord);
      if (fin.isCancelled || fin.isFailedUnpaid) return;
      const seenInOrder = new Set<number>();

      (ord.items || []).forEach((it) => {
        const prod = productById.get(it.product_id);
        const catId = prod?.cat_id;
        if (categoryFilter !== 'all' && catId !== Number(categoryFilter)) return;

        const existing = map.get(it.product_id) || {
          productId: it.product_id,
          name: it.product_name || `Product #${it.product_id}`,
          categoryName:
            catId !== undefined ? categoryById.get(catId)?.name || `Category #${catId}` : 'Uncategorized',
          sellerName: it.sellerName || 'Platform Direct',
          stock: prod?.stock ?? 0,
          approvalStatus: prod ? getEffectiveProductApprovalStatus(prod) : 'approved',
          unitsSold: 0,
          orders: 0,
          grossSales: 0,
        };

        const qty = Math.max(1, Number(it.quantity || 1));
        existing.unitsSold += qty;
        existing.grossSales = round2(existing.grossSales + Number(it.price || 0) * qty);
        if (!seenInOrder.has(it.product_id)) {
          existing.orders += 1;
          seenInOrder.add(it.product_id);
        }
        map.set(it.product_id, existing);
      });
    });

    return Array.from(map.values())
      .map((r) => ({
        ...r,
        avgSellingPrice: r.unitsSold > 0 ? round2(r.grossSales / r.unitsSold) : 0,
      }))
      .sort((a, b) => b.grossSales - a.grossSales || b.unitsSold - a.unitsSold);
  }, [filteredProducts, filteredOrders, productById, categoryById, sellerByKey, categoryFilter]);

  // 7: Order Status Report
  const orderStatusRows = useMemo(() => {
    const map = new Map<OrderStatus, { status: OrderStatus; count: number; totalValue: number }>();
    ORDER_STATUS_OPTIONS.forEach((opt) => {
      map.set(opt.value, { status: opt.value, count: 0, totalValue: 0 });
    });

    filteredOrders.forEach((ord) => {
      const st = normalizeOrderStatus(ord.status);
      const entry = map.get(st) || { status: st, count: 0, totalValue: 0 };
      entry.count += 1;
      entry.totalValue = round2(entry.totalValue + Number(ord.total_amount ?? ord.total ?? 0));
      map.set(st, entry);
    });

    const totalCount = filteredOrders.length;
    return Array.from(map.values())
      .filter((r) => r.count > 0)
      .map((r) => ({
        ...r,
        sharePercent: totalCount > 0 ? round2((r.count / totalCount) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);
  }, [filteredOrders]);

  // 8: Payment Report (aggregated chart buckets + sanitized table rows)
  const paymentSummaryBuckets = useMemo(() => {
    const counts = {
      SUCCESS: { label: 'Success / Verified', count: 0, amount: 0, color: '#16A34A' },
      COD: { label: 'COD (Pending Collection)', count: 0, amount: 0, color: '#2874F0' },
      PENDING: { label: 'Pending Authorization', count: 0, amount: 0, color: '#D97706' },
      FAILED: { label: 'Failed Payments', count: 0, amount: 0, color: '#DC2626' },
      REFUNDED: { label: 'Refunded', count: 0, amount: 0, color: '#64748B' },
    };

    unifiedPaymentRows.forEach((row) => {
      counts[row.status].count += 1;
      counts[row.status].amount = round2(counts[row.status].amount + row.amount);
    });

    return Object.values(counts).filter((b) => b.count > 0);
  }, [unifiedPaymentRows]);

  // 9: Refund Report (orders + return_requests deduplicated)
  const refundReportRows = useMemo(() => {
    interface RefundRow {
      id: string;
      orderRef: string;
      date: string;
      status: string;
      reason: string;
      method: string;
      amount: number;
      customerMasked: string;
    }

    const rows: RefundRow[] = [];
    const coveredOrders = new Set<string>();

    filteredOrders.forEach((ord) => {
      const fin = resolveOrderFinancials(ord);
      const st = fin.status;
      const isRefundRelated =
        fin.isRefunded ||
        st === 'Return Requested' ||
        st === 'Return Approved' ||
        (ord.refundStatus && ord.refundStatus !== 'none');

      if (!isRefundRelated) return;
      coveredOrders.add(String(ord.id));
      if (ord.docId) coveredOrders.add(ord.docId);

      rows.push({
        id: `ord-ref-${ord.docId || ord.id}`,
        orderRef: ord.orderNumber || `#${ord.id}`,
        date: ord.refundedAt || ord.returnRequestedAt || ord.created_at || '',
        status: fin.isRefunded ? 'Refunded' : ord.refundStatus || st,
        reason: ord.refundReason || ord.returnReason || 'Customer Return / Refund',
        method: ord.paymentMethod || 'Original Method',
        amount: fin.isRefunded ? fin.refundAmount : round2(Number(ord.total_amount ?? 0)),
        customerMasked: maskName(ord.name, ord.user_id),
      });
    });

    const hasOrderSpecificFilter =
      sellerFilter !== 'all' ||
      categoryFilter !== 'all' ||
      orderStatusFilter !== 'all' ||
      paymentStatusFilter !== 'all';

    if (!hasOrderSpecificFilter) {
      effectiveReturnRequests.forEach((rr) => {
        if (!matchesDateRange(rr.refundCompletedAt || rr.created_at)) return;
        if (coveredOrders.has(String(rr.orderId))) return;
        rows.push({
          id: `rr-${rr.docId || rr.id}`,
          orderRef: `#${rr.orderId}`,
          date: rr.refundCompletedAt || rr.created_at || '',
          status: String(rr.status || 'Requested'),
          reason: rr.reason || 'Return Request',
          method: rr.refundMethodUsed || rr.paymentMethod || 'Original Method',
          amount: round2(Number(rr.refundNetAmount ?? rr.totalAmount ?? 0)),
          customerMasked: maskName(rr.customerName, rr.userId),
        });
      });
    }

    return rows.sort((a, b) => {
      const ta = parseDateSafe(a.date)?.getTime() || 0;
      const tb = parseDateSafe(b.date)?.getTime() || 0;
      return tb - ta;
    });
  }, [
    filteredOrders,
    effectiveReturnRequests,
    sellerFilter,
    categoryFilter,
    orderStatusFilter,
    paymentStatusFilter,
    matchesDateRange,
  ]);

  const refundReasonBuckets = useMemo(() => {
    const map = new Map<string, { reason: string; count: number; amount: number }>();
    refundReportRows.forEach((r) => {
      const key = r.reason || 'Unspecified';
      const entry = map.get(key) || { reason: key, count: 0, amount: 0 };
      entry.count += 1;
      entry.amount = round2(entry.amount + r.amount);
      map.set(key, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }, [refundReportRows]);

  // 10: Commission Report (Platform Profit strictly isolated from Seller Sales / GMV)
  const commissionReportRows = useMemo(() => {
    return filteredOrders
      .map((ord) => {
        const key = ord.docId || String(ord.id);
        const comm = orderCommissionMap.get(key);
        if (!comm || !comm.eligible) return null;
        const primarySellerKey = getOrderSellerKeys(ord, productById)[0];
        const sellerObj =
          primarySellerKey && primarySellerKey !== 'platform_direct'
            ? sellerByKey.get(primarySellerKey)
            : undefined;
        return {
          id: key,
          orderRef: ord.orderNumber || `#${ord.id}`,
          date: ord.created_at || ord.createdAt || '',
          sellerName: sellerObj?.storeName || 'Platform Direct',
          status: normalizeOrderStatus(ord.status),
          gmvSellingPrice: comm.sellingPrice,
          effectiveRatePercent: comm.effectiveCommissionPercent,
          commissionEarned: comm.commissionAmount,
          sellerNetShare: comm.sellerNetShare,
          rateSource: comm.rateSources.join(', ') || 'global',
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort((a, b) => {
        const ta = parseDateSafe(a.date)?.getTime() || 0;
        const tb = parseDateSafe(b.date)?.getTime() || 0;
        return tb - ta;
      });
  }, [filteredOrders, orderCommissionMap, productById, sellerByKey]);

  // 11: Customer Registration Report (sanitized PII)
  const customerRegistrationSeries = useMemo(() => {
    const map = new Map<string, { period: string; registrations: number }>();
    filteredCustomers.forEach((u) => {
      const d = parseDateSafe(u.created_at);
      if (!d) return;
      const key = formatMonthKey(d);
      const entry = map.get(key) || { period: key, registrations: 0 };
      entry.registrations += 1;
      map.set(key, entry);
    });
    return Array.from(map.values()).sort((a, b) => a.period.localeCompare(b.period));
  }, [filteredCustomers]);

  const customerDirectoryRows = useMemo(() => {
    const orderStatsByCustomer = new Map<string, { count: number; spend: number }>();
    filteredOrders.forEach((ord) => {
      const fin = resolveOrderFinancials(ord);
      const keys = [
        ord.userId,
        ord.user_id !== undefined ? String(ord.user_id) : undefined,
        ord.email?.trim().toLowerCase(),
        ord.customerEmail?.trim().toLowerCase(),
      ].filter(Boolean) as string[];

      const primaryKey = keys[0];
      if (!primaryKey) return;
      keys.forEach((k) => {
        const cur = orderStatsByCustomer.get(k) || { count: 0, spend: 0 };
        cur.count += 1;
        cur.spend = round2(cur.spend + fin.netSales);
        orderStatsByCustomer.set(k, cur);
      });
    });

    return filteredCustomers
      .map((u) => {
        const stats =
          (u.uid && orderStatsByCustomer.get(u.uid)) ||
          orderStatsByCustomer.get(String(u.id)) ||
          (u.email && orderStatsByCustomer.get(u.email.trim().toLowerCase())) || {
            count: 0,
            spend: 0,
          };
        return {
          refId: `CUST-${String(u.id || u.docId || '0').slice(-6).toUpperCase()}`,
          maskedName: maskName(u.name, u.id),
          maskedEmail: maskEmail(u.email),
          registeredAt: u.created_at,
          status: u.status || 'active',
          orderCount: stats.count,
          netSpend: stats.spend,
        };
      })
      .sort((a, b) => {
        const ta = parseDateSafe(a.registeredAt)?.getTime() || 0;
        const tb = parseDateSafe(b.registeredAt)?.getTime() || 0;
        return tb - ta;
      });
  }, [filteredCustomers, filteredOrders]);

  // ==================== SELF-VERIFICATION / INTEGRITY CHECKS ====================
  const integrityAudit = useMemo(() => {
    // 1. Order status partition reconciliation
    const statusSum =
      kpis.pendingOrders +
      kpis.deliveredOrders +
      kpis.cancelledOrders +
      kpis.returnOrRefundedOrders;
    const statusPartitionMatches = statusSum === kpis.totalOrders;

    // 2. Financial identity reconciliation: Gross Sales - Discounts - Refunds === Net Sales
    const expectedNet = Math.max(0, round2(kpis.grossSales - kpis.discounts - kpis.refunds));
    const financialIdentityMatches = Math.abs(expectedNet - kpis.netSales) <= 0.05;

    // 3. Commission isolation check: Commission is strictly calculated separately from GMV
    const commissionSumFromReport = round2(
      commissionReportRows.reduce((acc, r) => acc + r.commissionEarned, 0)
    );
    const commissionMatchesLedger = Math.abs(commissionSumFromReport - kpis.commissionEarned) <= 0.05;

    // 4. Filter integrity audit: verify zero filtered orders violate active predicates
    let filterViolations = 0;
    filteredOrders.forEach((ord) => {
      if (!matchesDateRange(ord.created_at || ord.createdAt)) filterViolations += 1;
      if (orderStatusFilter !== 'all' && normalizeOrderStatus(ord.status) !== orderStatusFilter) {
        filterViolations += 1;
      }
      if (paymentStatusFilter !== 'all' && resolveOrderPaymentStatus(ord) !== paymentStatusFilter) {
        filterViolations += 1;
      }
      if (categoryFilter !== 'all') {
        const cats = getOrderCategoryIds(ord, productById);
        if (!cats.includes(Number(categoryFilter))) filterViolations += 1;
      }
    });

    // 5. Raw Firestore doc count comparisons (against unfiltered props)
    const firestoreComparisons = [
      {
        collection: 'users',
        firestoreCount: rawCounts.users,
        loadedCount: users.length,
        match: rawCounts.users === null ? null : rawCounts.users === users.length,
      },
      {
        collection: 'sellers',
        firestoreCount: rawCounts.sellers,
        loadedCount: sellers.length,
        match: rawCounts.sellers === null ? null : rawCounts.sellers === sellers.length,
      },
      {
        collection: 'products',
        firestoreCount: rawCounts.products,
        loadedCount: products.length,
        match: rawCounts.products === null ? null : rawCounts.products === products.length,
      },
      {
        collection: 'orders',
        firestoreCount: rawCounts.orders,
        loadedCount: orders.length,
        match: rawCounts.orders === null ? null : rawCounts.orders === orders.length,
      },
      {
        collection: 'payments',
        firestoreCount: rawCounts.payments,
        loadedCount: rawPayments.length,
        match: rawCounts.payments === null ? null : rawCounts.payments === rawPayments.length,
      },
      {
        collection: 'return_requests',
        firestoreCount: rawCounts.returnRequests,
        loadedCount: rawReturnRequests.length,
        match:
          rawCounts.returnRequests === null
            ? null
            : rawCounts.returnRequests === rawReturnRequests.length,
      },
    ];

    const allFirestoreMatched = firestoreComparisons.every((c) => c.match !== false);
    const allChecksPass =
      statusPartitionMatches &&
      financialIdentityMatches &&
      commissionMatchesLedger &&
      filterViolations === 0 &&
      allFirestoreMatched;

    return {
      statusSum,
      statusPartitionMatches,
      expectedNet,
      financialIdentityMatches,
      commissionSumFromReport,
      commissionMatchesLedger,
      filterViolations,
      firestoreComparisons,
      allChecksPass,
    };
  }, [
    kpis,
    commissionReportRows,
    filteredOrders,
    matchesDateRange,
    orderStatusFilter,
    paymentStatusFilter,
    categoryFilter,
    productById,
    rawCounts,
    users.length,
    sellers.length,
    products.length,
    orders.length,
    rawPayments.length,
    rawReturnRequests.length,
  ]);

  // ==================== SANITIZED CSV EXPORT & PRINT/PDF ====================
  const buildActiveReportCsv = (): { filename: string; headers: string[]; rows: Array<Array<string | number>> } => {
    const stamp = toDateInputValue(new Date());
    switch (activeReport) {
      case 'daily_sales':
        return {
          filename: `smart-basket-daily-sales-${stamp}.csv`,
          headers: ['Date', 'Orders', 'Delivered', 'Cancelled', 'Gross Sales (INR)', 'Discounts (INR)', 'Refunds (INR)', 'Net Sales (INR)'],
          rows: salesTrends.daily.map((r) => [
            r.period,
            r.orders,
            r.delivered,
            r.cancelled,
            r.grossSales,
            r.discounts,
            r.refunds,
            r.netSales,
          ]),
        };
      case 'weekly_sales':
        return {
          filename: `smart-basket-weekly-sales-${stamp}.csv`,
          headers: ['ISO Week', 'Orders', 'Delivered', 'Cancelled', 'Gross Sales (INR)', 'Discounts (INR)', 'Refunds (INR)', 'Net Sales (INR)'],
          rows: salesTrends.weekly.map((r) => [
            r.period,
            r.orders,
            r.delivered,
            r.cancelled,
            r.grossSales,
            r.discounts,
            r.refunds,
            r.netSales,
          ]),
        };
      case 'monthly_sales':
        return {
          filename: `smart-basket-monthly-sales-${stamp}.csv`,
          headers: ['Month', 'Orders', 'Delivered', 'Cancelled', 'Gross Sales (INR)', 'Discounts (INR)', 'Refunds (INR)', 'Net Sales (INR)'],
          rows: salesTrends.monthly.map((r) => [
            r.period,
            r.orders,
            r.delivered,
            r.cancelled,
            r.grossSales,
            r.discounts,
            r.refunds,
            r.netSales,
          ]),
        };
      case 'seller_performance':
        return {
          filename: `smart-basket-seller-performance-${stamp}.csv`,
          headers: [
            'Seller Store',
            'Status',
            'Orders',
            'Delivered Orders',
            'Units Sold',
            'Gross Sales / GMV (INR)',
            'Net Sales (INR)',
            'Platform Commission Earned (INR)',
            'Seller Net Payable (INR)',
          ],
          rows: sellerPerformanceRows.map((r) => [
            r.storeName,
            r.status,
            r.orders,
            r.delivered,
            r.unitsSold,
            r.grossSales,
            r.netSales,
            r.commissionEarned,
            r.sellerNetPayable,
          ]),
        };
      case 'category_performance':
        return {
          filename: `smart-basket-category-performance-${stamp}.csv`,
          headers: ['Category', 'Products', 'Orders', 'Units Sold', 'Gross Sales (INR)', 'Net Sales (INR)', 'GMV Share (%)'],
          rows: categoryPerformanceRows.map((r) => [
            r.categoryName,
            r.productCount,
            r.orders,
            r.unitsSold,
            r.grossSales,
            r.netSales,
            r.sharePercent,
          ]),
        };
      case 'product_performance':
        return {
          filename: `smart-basket-product-performance-${stamp}.csv`,
          headers: ['Product', 'Category', 'Seller', 'Approval Status', 'Stock', 'Orders', 'Units Sold', 'Gross Sales (INR)', 'Avg Price (INR)'],
          rows: productPerformanceRows.map((r) => [
            r.name,
            r.categoryName,
            r.sellerName,
            r.approvalStatus,
            r.stock,
            r.orders,
            r.unitsSold,
            r.grossSales,
            r.avgSellingPrice,
          ]),
        };
      case 'order_status':
        return {
          filename: `smart-basket-order-status-${stamp}.csv`,
          headers: ['Order Status', 'Order Count', 'Share (%)', 'Total Value (INR)'],
          rows: orderStatusRows.map((r) => [r.status, r.count, r.sharePercent, r.totalValue]),
        };
      case 'payment_report':
        return {
          filename: `smart-basket-payment-report-${stamp}.csv`,
          headers: ['Order Ref', 'Date', 'Customer (Sanitized)', 'Method', 'Outcome', 'Amount (INR)', 'Source', 'Note'],
          rows: unifiedPaymentRows.map((r) => [
            r.orderRef,
            formatShortDate(r.date),
            r.customerMasked,
            r.method,
            r.status,
            r.amount,
            r.source,
            r.note,
          ]),
        };
      case 'refund_report':
        return {
          filename: `smart-basket-refund-report-${stamp}.csv`,
          headers: ['Order Ref', 'Date', 'Customer (Sanitized)', 'Status', 'Reason', 'Method', 'Amount (INR)'],
          rows: refundReportRows.map((r) => [
            r.orderRef,
            formatShortDate(r.date),
            r.customerMasked,
            r.status,
            r.reason,
            r.method,
            r.amount,
          ]),
        };
      case 'commission_report':
        return {
          filename: `smart-basket-commission-report-${stamp}.csv`,
          headers: [
            'Order Ref',
            'Date',
            'Seller Store',
            'Order Status',
            'Selling Price / GMV (INR)',
            'Effective Rate (%)',
            'Platform Commission Earned (INR)',
            'Seller Net Share (INR)',
            'Rate Source',
          ],
          rows: commissionReportRows.map((r) => [
            r.orderRef,
            formatShortDate(r.date),
            r.sellerName,
            r.status,
            r.gmvSellingPrice,
            r.effectiveRatePercent,
            r.commissionEarned,
            r.sellerNetShare,
            r.rateSource,
          ]),
        };
      case 'customer_registration':
        return {
          filename: `smart-basket-customer-registrations-${stamp}.csv`,
          headers: ['Customer Ref', 'Name (Masked)', 'Email (Masked)', 'Registered Date', 'Account Status', 'Orders', 'Net Spend (INR)'],
          rows: customerDirectoryRows.map((r) => [
            r.refId,
            r.maskedName,
            r.maskedEmail,
            formatShortDate(r.registeredAt),
            r.status,
            r.orderCount,
            r.netSpend,
          ]),
        };
    }
  };

  const handleExportCsv = () => {
    if (roleGuardState !== 'authorized') {
      showModal?.({
        title: 'Export Restricted',
        message: 'Only verified Admin accounts can export analytics reports.',
        type: 'error',
      });
      return;
    }

    const { filename, headers, rows } = buildActiveReportCsv();
    const metaHeader = [
      ['Report', REPORT_DEFINITIONS.find((r) => r.id === activeReport)?.label || activeReport],
      ['Generated At', new Date().toISOString()],
      ['Exported By', `${activeAdminDisplayName || 'Admin'} (${activeAdminRoleLabel || 'Verified Admin'})`],
      ['Privacy Notice', 'Sanitized export — raw customer/seller credentials and secrets are excluded.'],
      ['Date Range', dateFrom || dateTo ? `${dateFrom || 'Start'} to ${dateTo || 'Present'}` : 'All Time'],
      ['KPI Snapshot — Gross Sales (GMV)', kpis.grossSales],
      ['KPI Snapshot — Discounts', kpis.discounts],
      ['KPI Snapshot — Refunds', kpis.refunds],
      ['KPI Snapshot — Net Sales (GMV)', kpis.netSales],
      ['KPI Snapshot — Commission Earned (Platform Profit — Separate)', kpis.commissionEarned],
      [],
    ];

    const csvLines = [
      ...metaHeader.map((line) => line.map(sanitizeCsvCell).join(',')),
      headers.map(sanitizeCsvCell).join(','),
      ...rows.map((row) => row.map(sanitizeCsvCell).join(',')),
    ];

    const blob = new Blob([`\uFEFF${csvLines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showModal?.({
      title: 'Sanitized CSV Exported',
      message: `Downloaded ${filename} with ${rows.length} sanitized row${rows.length === 1 ? '' : 's'}. Private customer and seller credentials were excluded.`,
      type: 'success',
    });
  };

  const handlePrintPdf = () => {
    if (roleGuardState !== 'authorized') {
      showModal?.({
        title: 'Print Restricted',
        message: 'Only verified Admin accounts can print or save PDF reports.',
        type: 'error',
      });
      return;
    }

    const cleanup = () => {
      document.body.classList.remove('sb-printing-invoice');
      window.removeEventListener('afterprint', cleanup);
    };
    document.body.classList.add('sb-printing-invoice');
    window.addEventListener('afterprint', cleanup);
    window.setTimeout(() => {
      window.print();
      window.setTimeout(cleanup, 1200);
    }, 80);
  };

  // ==================== ROLE GUARD RENDER ====================
  if (roleGuardState === 'checking') {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-3">
        <RefreshCw className="w-6 h-6 text-[#2874F0] animate-spin mx-auto" />
        <h2 className="text-base font-bold text-slate-900">Verifying Admin Access</h2>
        <p className="text-xs text-slate-500">
          Confirming verified Firebase Admin permissions before loading analytics &amp; reports…
        </p>
      </div>
    );
  }

  if (roleGuardState !== 'authorized') {
    return (
      <div className="bg-white rounded-xl border border-rose-200 p-8 text-center space-y-3">
        <div className="w-11 h-11 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" />
        </div>
        <h2 className="text-base font-bold text-slate-900">Admin Role Required</h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          {roleGuardReason ||
            'Access to Analytics & Reports and data exports is strictly restricted to verified Admin accounts.'}
        </p>
      </div>
    );
  }

  const activeReportMeta =
    REPORT_DEFINITIONS.find((r) => r.id === activeReport) || REPORT_DEFINITIONS[0];

  const activeFilterSummary = [
    dateFrom || dateTo ? `Date: ${dateFrom || 'Any'} to ${dateTo || 'Today'}` : 'Date: All Time',
    sellerFilter === 'all'
      ? 'Seller: All'
      : `Seller: ${sellerOptions.find(([k]) => k === sellerFilter)?.[1] || sellerFilter}`,
    categoryFilter === 'all'
      ? 'Category: All'
      : `Category: ${categoryById.get(Number(categoryFilter))?.name || categoryFilter}`,
    orderStatusFilter === 'all' ? 'Order Status: All' : `Order Status: ${orderStatusFilter}`,
    paymentStatusFilter === 'all'
      ? 'Payment Status: All'
      : `Payment Status: ${paymentStatusFilter}`,
  ];

  const hasActiveFilters =
    datePreset !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    sellerFilter !== 'all' ||
    categoryFilter !== 'all' ||
    orderStatusFilter !== 'all' ||
    paymentStatusFilter !== 'all' ||
    simulateZeroState;

  return (
    <div className="sb-print-invoice-root space-y-6">
      {/* Header & Authorized Export Actions */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
            Analytics &amp; Reports
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span>Verified Admin: {activeAdminDisplayName || 'Administrator'}</span>
            <span aria-hidden="true">·</span>
            <span>{activeAdminRoleLabel || 'Admin'}</span>
            <span aria-hidden="true">·</span>
            <span>Live Firestore Records</span>
            <span aria-hidden="true">·</span>
            <span>Sanitized Reporting</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
          <button
            type="button"
            onClick={runFirestoreReconciliation}
            disabled={reconciling}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
            {reconciling ? 'Syncing…' : 'Sync Firestore'}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2874F0] text-white text-xs font-semibold hover:bg-[#1e60cf] transition whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {/* Multi-Criteria Filter Bar */}
      <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Filter className="w-4 h-4 text-slate-500" />
            <span>Multi-Criteria Filters</span>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: 'All Time' },
                { id: 'today', label: 'Today' },
                { id: '7d', label: '7 Days' },
                { id: '30d', label: '30 Days' },
                { id: 'this_month', label: 'This Month' },
              ] as Array<{ id: DatePreset; label: string }>
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleDatePresetChange(preset.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition whitespace-nowrap shrink-0 ${
                  datePreset === preset.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">From Date</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setDatePreset('custom');
              }}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">To Date</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setDatePreset('custom');
              }}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Seller</label>
            <select
              value={sellerFilter}
              onChange={(e) => setSellerFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-900"
            >
              <option value="all">All Sellers</option>
              {sellerOptions.map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Product Category</label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-900"
            >
              <option value="all">All Categories</option>
              {categories.map((cat) => (
                <option key={cat.id} value={String(cat.id)}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Order Status</label>
            <select
              value={orderStatusFilter}
              onChange={(e) => setOrderStatusFilter(e.target.value as 'all' | OrderStatus)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-900"
            >
              <option value="all">All Statuses</option>
              {ORDER_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Payment Status</label>
            <select
              value={paymentStatusFilter}
              onChange={(e) => setPaymentStatusFilter(e.target.value as 'all' | PaymentStatus)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-900"
            >
              {PAYMENT_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {activeFilterSummary.map((segment, idx) => (
              <React.Fragment key={segment}>
                {idx > 0 && <span aria-hidden="true">·</span>}
                <span>{segment}</span>
              </React.Fragment>
            ))}
            {simulateZeroState && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-amber-700">Zero-Data Preview Active</span>
              </>
            )}
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2874F0] hover:underline whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Filters
            </button>
          )}
        </div>
      </section>

      {/* Print-only Filter Context */}
      <div className="hidden print:block text-xs text-slate-600 border-b border-slate-200 pb-2">
        {activeFilterSummary.join(' · ')}
      </div>

      {/* 1. KPI Summary Cards */}
      <section className="space-y-4">
        {/* Directory, Catalog & Orders Grid */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Marketplace Accounts, Catalog &amp; Orders</h2>
            <span className="text-xs text-slate-500">
              {kpis.totalOrders === 0 ? 'No matching orders in current window' : `${kpis.totalOrders} matching orders`}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
            <div className="p-4">
              <p className="text-xs text-slate-500">Registered Customers</p>
              <p className="mt-1.5 text-xl font-bold text-slate-900 font-mono tabular-nums">
                {kpis.totalRegisteredCustomers.toLocaleString('en-IN')}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {kpis.filteredCustomersCount} in selected date range
              </p>
            </div>

            <div className="p-4">
              <p className="text-xs text-slate-500">Registered Sellers</p>
              <p className="mt-1.5 text-xl font-bold text-slate-900 font-mono tabular-nums">
                {kpis.totalRegisteredSellers.toLocaleString('en-IN')}
              </p>
              <p className="mt-1 text-xs text-amber-700 font-medium tabular-nums">
                {kpis.pendingSellerApplications} pending applications
              </p>
            </div>

            <div className="p-4">
              <p className="text-xs text-slate-500">Total Products</p>
              <p className="mt-1.5 text-xl font-bold text-slate-900 font-mono tabular-nums">
                {kpis.totalProducts.toLocaleString('en-IN')}
              </p>
              <p className="mt-1 text-xs text-amber-700 font-medium tabular-nums">
                {kpis.pendingProductApprovals} pending approvals
              </p>
            </div>

            <div className="p-4">
              <p className="text-xs text-slate-500">Orders Overview</p>
              <p className="mt-1.5 text-xl font-bold text-slate-900 font-mono tabular-nums">
                {kpis.totalOrders.toLocaleString('en-IN')}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {kpis.pendingOrders} pending · {kpis.deliveredOrders} delivered
              </p>
            </div>

            <div className="p-4">
              <p className="text-xs text-slate-500">Cancelled &amp; Returns</p>
              <p className="mt-1.5 text-xl font-bold text-rose-700 font-mono tabular-nums">
                {kpis.cancelledOrders.toLocaleString('en-IN')}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {kpis.returnOrRefundedOrders} return / refunded
              </p>
            </div>
          </div>

          {/* Dedicated Order Status Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-slate-100 divide-x divide-slate-100 bg-slate-50/50">
            <div className="px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-xs text-slate-600">Total Orders</span>
              <span className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                {kpis.totalOrders.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-xs text-slate-600">Pending Orders</span>
              <span className="text-sm font-bold text-amber-700 font-mono tabular-nums">
                {kpis.pendingOrders.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-xs text-slate-600">Delivered Orders</span>
              <span className="text-sm font-bold text-emerald-700 font-mono tabular-nums">
                {kpis.deliveredOrders.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-xs text-slate-600">Cancelled Orders</span>
              <span className="text-sm font-bold text-rose-700 font-mono tabular-nums">
                {kpis.cancelledOrders.toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        </div>

        {/* Strict Separation: Marketplace GMV vs. Platform Commission Profit & Payment Health */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Marketplace GMV Ledger (8 cols) */}
          <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col justify-between">
            <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Marketplace Sales Ledger (GMV)</h2>
                <p className="text-xs text-slate-500">
                  Customer order volume and seller merchandise sales — strictly excludes platform commission profit
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500">Gross − Discounts − Refunds = Net</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 flex-1">
              <div className="p-4 flex flex-col justify-between">
                <p className="text-xs text-slate-500">Gross Sales (GMV)</p>
                <p className="mt-2 text-lg sm:text-xl font-bold text-slate-900 font-mono tabular-nums">
                  {formatINR(kpis.grossSales)}
                </p>
                <p className="mt-1 text-xs text-slate-500">Pre-discount order value</p>
              </div>

              <div className="p-4 flex flex-col justify-between">
                <p className="text-xs text-slate-500">Discounts</p>
                <p className="mt-2 text-lg sm:text-xl font-bold text-amber-700 font-mono tabular-nums">
                  {formatINR(kpis.discounts)}
                </p>
                <p className="mt-1 text-xs text-slate-500">Coupons &amp; Smart Coins</p>
              </div>

              <div className="p-4 flex flex-col justify-between">
                <p className="text-xs text-slate-500">Refunds</p>
                <p className="mt-2 text-lg sm:text-xl font-bold text-rose-700 font-mono tabular-nums">
                  {formatINR(kpis.refunds)}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  {refundReportRows.length} refund / return records
                </p>
              </div>

              <div className="p-4 flex flex-col justify-between bg-slate-50/70">
                <p className="text-xs font-semibold text-slate-700">Net Sales (GMV)</p>
                <p className="mt-2 text-lg sm:text-xl font-bold text-[#2874F0] font-mono tabular-nums">
                  {formatINR(kpis.netSales)}
                </p>
                <p className="mt-1 text-xs text-slate-500">Merchandise net volume</p>
              </div>
            </div>
          </div>

          {/* Platform Commission Profit & Payment Health (4 cols — strictly separated from GMV) */}
          <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col justify-between">
            <div className="px-5 py-3.5 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-900">Platform Profit &amp; Payment Health</h2>
              <p className="text-xs text-slate-500">
                Platform commission isolated from seller sales
              </p>
            </div>

            <div className="divide-y divide-slate-100 flex-1 flex flex-col justify-between">
              <div className="p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs font-semibold text-emerald-800">Commission Earned (Platform Profit)</p>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    Default {globalCommissionPercent}%
                  </span>
                </div>
                <p className="mt-1.5 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
                  {formatINR(kpis.commissionEarned)}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  Across {commissionReportRows.length} eligible order
                  {commissionReportRows.length === 1 ? '' : 's'} · Never mixed into GMV
                </p>
              </div>

              <div className="p-4 grid grid-cols-2 divide-x divide-slate-100">
                <div className="pr-3">
                  <p className="text-xs text-slate-500">Payment Success</p>
                  <p className="mt-1 text-lg font-bold text-emerald-700 font-mono tabular-nums">
                    {kpis.paymentSuccessCount.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {kpis.paymentPendingCodCount} pending / COD
                  </p>
                </div>
                <div className="pl-3">
                  <p className="text-xs text-slate-500">Payment Failures</p>
                  <p className="mt-1 text-lg font-bold text-rose-700 font-mono tabular-nums">
                    {kpis.paymentFailureCount.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {kpis.paymentSuccessCount + kpis.paymentFailureCount > 0
                      ? `${Math.round(
                          (kpis.paymentSuccessCount /
                            (kpis.paymentSuccessCount + kpis.paymentFailureCount)) *
                            100
                        )}% success rate`
                      : 'No completed attempts'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. 11 Interactive Reports Workspace */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {/* Report Selector Bar */}
        <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-slate-200 space-y-3 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Interactive Reports (11 Views)</h2>
              <p className="text-xs text-slate-500">{activeReportMeta.subtitle}</p>
            </div>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {REPORT_DEFINITIONS.findIndex((r) => r.id === activeReport) + 1} / 11
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {REPORT_DEFINITIONS.map((rep) => {
              const active = rep.id === activeReport;
              return (
                <button
                  key={rep.id}
                  type="button"
                  onClick={() => setActiveReport(rep.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 border ${
                    active
                      ? 'bg-[#2874F0] text-white border-[#2874F0]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {rep.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Report Body */}
        <div className="p-4 sm:p-5 space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">{activeReportMeta.label} Report</h3>
              <p className="text-xs text-slate-500 mt-0.5">{activeReportMeta.subtitle}</p>
            </div>
            <span className="text-xs text-slate-500 font-mono">
              Section: {activeReportMeta.group}
            </span>
          </div>

          {/* REPORT 1: DAILY SALES */}
          {activeReport === 'daily_sales' && (
            <div className="space-y-6">
              <CleanBarChart
                data={salesTrends.daily.map((r) => ({
                  label: r.period.slice(5),
                  primary: r.grossSales,
                  secondary: r.netSales,
                  count: r.orders,
                }))}
                primaryLabel="Gross Sales (GMV)"
                secondaryLabel="Net Sales"
                emptyMessage="Daily sales will appear once orders are recorded within the selected filter criteria."
              />
              <SalesTrendTable rows={salesTrends.daily} periodHeading="Date" />
            </div>
          )}

          {/* REPORT 2: WEEKLY SALES */}
          {activeReport === 'weekly_sales' && (
            <div className="space-y-6">
              <CleanBarChart
                data={salesTrends.weekly.map((r) => ({
                  label: r.period,
                  primary: r.grossSales,
                  secondary: r.netSales,
                  count: r.orders,
                }))}
                primaryLabel="Weekly Gross GMV"
                secondaryLabel="Weekly Net Sales"
                emptyMessage="Weekly sales buckets appear once orders match the active date and status filters."
              />
              <SalesTrendTable rows={salesTrends.weekly} periodHeading="ISO Week" />
            </div>
          )}

          {/* REPORT 3: MONTHLY SALES */}
          {activeReport === 'monthly_sales' && (
            <div className="space-y-6">
              <CleanBarChart
                data={salesTrends.monthly.map((r) => ({
                  label: r.period,
                  primary: r.grossSales,
                  secondary: r.netSales,
                  count: r.orders,
                }))}
                primaryLabel="Monthly Gross GMV"
                secondaryLabel="Monthly Net Sales"
                emptyMessage="Monthly sales aggregates appear once orders are recorded in Firestore."
              />
              <SalesTrendTable rows={salesTrends.monthly} periodHeading="Month" />
            </div>
          )}

          {/* REPORT 4: SELLER PERFORMANCE */}
          {activeReport === 'seller_performance' && (
            <div className="space-y-6">
              <HorizontalRankChart
                items={sellerPerformanceRows
                  .filter((r) => r.grossSales > 0 || r.orders > 0)
                  .map((r) => ({
                    label: r.storeName,
                    value: r.grossSales,
                    sublabel: `${r.orders} orders · ${r.unitsSold} units`,
                  }))}
                emptyMessage="No seller sales records match the current filter criteria."
              />

              {sellerPerformanceRows.length === 0 ? (
                <EmptyTableNotice message="No seller profiles or seller orders found for the selected filters." />
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-3">Seller Store</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Orders</th>
                        <th className="py-2.5 px-3 text-right">Delivered</th>
                        <th className="py-2.5 px-3 text-right">Units</th>
                        <th className="py-2.5 px-3 text-right">Gross Sales (GMV)</th>
                        <th className="py-2.5 px-3 text-right">Platform Commission</th>
                        <th className="py-2.5 px-3 text-right">Seller Net Payable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sellerPerformanceRows.map((row) => (
                        <tr key={row.sellerKey} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-semibold text-slate-900">{row.storeName}</td>
                          <td className="py-2.5 px-3 capitalize text-slate-600">{row.status}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.orders}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                            {row.delivered}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.unitsSold}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatINR(row.grossSales)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                            {formatINR(row.commissionEarned)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-800">
                            {formatINR(row.sellerNetPayable)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* REPORT 5: CATEGORY PERFORMANCE */}
          {activeReport === 'category_performance' && (
            <div className="space-y-6">
              <HorizontalRankChart
                items={categoryPerformanceRows
                  .filter((r) => r.grossSales > 0)
                  .map((r) => ({
                    label: r.categoryName,
                    value: r.grossSales,
                    sublabel: `${r.sharePercent}% share · ${r.unitsSold} units`,
                  }))}
                emptyMessage="No category revenue found for the active filters."
              />

              {categoryPerformanceRows.length === 0 ? (
                <EmptyTableNotice message="No categories match the current filters." />
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-3">Category</th>
                        <th className="py-2.5 px-3 text-right">Products</th>
                        <th className="py-2.5 px-3 text-right">Orders</th>
                        <th className="py-2.5 px-3 text-right">Units Sold</th>
                        <th className="py-2.5 px-3 text-right">Gross Sales</th>
                        <th className="py-2.5 px-3 text-right">Net Sales</th>
                        <th className="py-2.5 px-3 text-right">Share %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {categoryPerformanceRows.map((row) => (
                        <tr key={row.categoryId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-semibold text-slate-900">{row.categoryName}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.productCount}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.orders}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.unitsSold}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatINR(row.grossSales)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#2874F0]">
                            {formatINR(row.netSales)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {row.sharePercent.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* REPORT 6: PRODUCT PERFORMANCE */}
          {activeReport === 'product_performance' && (
            <div className="space-y-6">
              <HorizontalRankChart
                items={productPerformanceRows
                  .filter((r) => r.grossSales > 0)
                  .map((r) => ({
                    label: r.name,
                    value: r.grossSales,
                    sublabel: `${r.unitsSold} sold · ${r.categoryName}`,
                  }))}
                emptyMessage="No product sales recorded for the selected filters."
              />

              {productPerformanceRows.length === 0 ? (
                <EmptyTableNotice message="No products match the active seller or category filters." />
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-3">Product</th>
                        <th className="py-2.5 px-3">Category</th>
                        <th className="py-2.5 px-3">Seller</th>
                        <th className="py-2.5 px-3">Approval</th>
                        <th className="py-2.5 px-3 text-right">Stock</th>
                        <th className="py-2.5 px-3 text-right">Units Sold</th>
                        <th className="py-2.5 px-3 text-right">Avg Price</th>
                        <th className="py-2.5 px-3 text-right">Gross Sales</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {productPerformanceRows.slice(0, 50).map((row) => (
                        <tr key={row.productId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-semibold text-slate-900 max-w-[240px] truncate">
                            {row.name}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{row.categoryName}</td>
                          <td className="py-2.5 px-3 text-slate-600">{row.sellerName}</td>
                          <td className="py-2.5 px-3 capitalize text-slate-600">{row.approvalStatus}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.stock}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.unitsSold}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatINR(row.avgSellingPrice)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatINR(row.grossSales)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* REPORT 7: ORDER STATUS */}
          {activeReport === 'order_status' && (
            <div className="space-y-6">
              <HorizontalRankChart
                items={orderStatusRows.map((r) => ({
                  label: r.status,
                  value: r.count,
                  sublabel: `${r.sharePercent}% · ${formatINR(r.totalValue)}`,
                  color:
                    r.status === 'Delivered'
                      ? '#16A34A'
                      : r.status === 'Cancelled' || r.status === 'Refunded'
                      ? '#DC2626'
                      : '#2874F0',
                }))}
                valueFormatter={(v) => `${v} orders`}
                emptyMessage="No orders match the selected filters to display status distribution."
              />

              {orderStatusRows.length === 0 ? (
                <EmptyTableNotice message="Zero orders match the current filter selection." />
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-3">Order Status</th>
                        <th className="py-2.5 px-3 text-right">Order Count</th>
                        <th className="py-2.5 px-3 text-right">Share %</th>
                        <th className="py-2.5 px-3 text-right">Order Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {orderStatusRows.map((row) => (
                        <tr key={row.status} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-semibold text-slate-900">{row.status}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.count}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {row.sharePercent.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatINR(row.totalValue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* REPORT 8: PAYMENT REPORT */}
          {activeReport === 'payment_report' && (
            <div className="space-y-6">
              <HorizontalRankChart
                items={paymentSummaryBuckets.map((b) => ({
                  label: b.label,
                  value: b.count,
                  sublabel: formatINR(b.amount),
                  color: b.color,
                }))}
                valueFormatter={(v) => `${v} txns`}
                emptyMessage="No payment records match the current date or payment status filters."
              />

              {unifiedPaymentRows.length === 0 ? (
                <EmptyTableNotice message="No payment transactions found for the current filters." />
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-3">Order Ref</th>
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Customer (Sanitized)</th>
                        <th className="py-2.5 px-3">Method</th>
                        <th className="py-2.5 px-3">Outcome</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                        <th className="py-2.5 px-3">Source · Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {unifiedPaymentRows.slice(0, 60).map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                            {row.orderRef}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                            {formatShortDate(row.date)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">{row.customerMasked}</td>
                          <td className="py-2.5 px-3 text-slate-700">{row.method}</td>
                          <td
                            className={`py-2.5 px-3 font-semibold ${
                              row.status === 'SUCCESS'
                                ? 'text-emerald-700'
                                : row.status === 'FAILED'
                                ? 'text-rose-700'
                                : row.status === 'REFUNDED'
                                ? 'text-slate-600'
                                : 'text-amber-700'
                            }`}
                          >
                            {row.status}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatINR(row.amount)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-500 max-w-[220px] truncate">
                            {row.source} · {row.note}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* REPORT 9: REFUND REPORT */}
          {activeReport === 'refund_report' && (
            <div className="space-y-6">
              <HorizontalRankChart
                items={refundReasonBuckets.map((b) => ({
                  label: b.reason,
                  value: b.amount,
                  sublabel: `${b.count} case${b.count === 1 ? '' : 's'}`,
                  color: '#DC2626',
                }))}
                emptyMessage="No refunds or return-refund requests match the active filters."
              />

              {refundReportRows.length === 0 ? (
                <EmptyTableNotice message="Zero refund or return records found in the selected timeframe." />
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-3">Order Ref</th>
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Customer (Sanitized)</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3">Reason</th>
                        <th className="py-2.5 px-3">Method</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {refundReportRows.slice(0, 60).map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                            {row.orderRef}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                            {formatShortDate(row.date)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">{row.customerMasked}</td>
                          <td className="py-2.5 px-3 font-medium text-rose-700">{row.status}</td>
                          <td className="py-2.5 px-3 text-slate-700 max-w-[220px] truncate">{row.reason}</td>
                          <td className="py-2.5 px-3 text-slate-600">{row.method}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-rose-700">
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

          {/* REPORT 10: COMMISSION REPORT */}
          {activeReport === 'commission_report' && (
            <div className="space-y-6">
              <CleanBarChart
                data={sellerPerformanceRows
                  .filter((s) => s.commissionEarned > 0 || s.sellerNetPayable > 0)
                  .slice(0, 10)
                  .map((s) => ({
                    label: s.storeName,
                    primary: s.commissionEarned,
                    secondary: s.sellerNetPayable,
                    count: s.orders,
                  }))}
                primaryLabel="Platform Commission Earned (Profit)"
                secondaryLabel="Seller Net Share (GMV Payable)"
                primaryColor="#16A34A"
                secondaryColor="#2874F0"
                emptyMessage="Commission earnings will appear once eligible non-cancelled orders exist."
              />

              {commissionReportRows.length === 0 ? (
                <EmptyTableNotice message="No commission-eligible orders match the selected filters." />
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-3">Order Ref</th>
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Seller Store</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Order GMV</th>
                        <th className="py-2.5 px-3 text-right">Rate %</th>
                        <th className="py-2.5 px-3 text-right">Platform Commission</th>
                        <th className="py-2.5 px-3 text-right">Seller Net Share</th>
                        <th className="py-2.5 px-3">Rule Source</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {commissionReportRows.slice(0, 60).map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                            {row.orderRef}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                            {formatShortDate(row.date)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-800">{row.sellerName}</td>
                          <td className="py-2.5 px-3 text-slate-600">{row.status}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                            {formatINR(row.gmvSellingPrice)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {row.effectiveRatePercent.toFixed(2)}%
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-700">
                            {formatINR(row.commissionEarned)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                            {formatINR(row.sellerNetShare)}
                          </td>
                          <td className="py-2.5 px-3 capitalize text-slate-500">{row.rateSource}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* REPORT 11: CUSTOMER REGISTRATION REPORT */}
          {activeReport === 'customer_registration' && (
            <div className="space-y-6">
              <CleanBarChart
                data={customerRegistrationSeries.map((r) => ({
                  label: r.period,
                  primary: r.registrations,
                }))}
                primaryLabel="New Customer Registrations"
                valueFormatter={(v) => `${Math.round(v)} signups`}
                emptyMessage="Customer registration trends will display once customers register within the selected date range."
              />

              {customerDirectoryRows.length === 0 ? (
                <EmptyTableNotice message="No customer registrations found for the selected date range." />
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-3">Customer Ref</th>
                        <th className="py-2.5 px-3">Name (Masked)</th>
                        <th className="py-2.5 px-3">Email (Masked)</th>
                        <th className="py-2.5 px-3">Registered</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Orders</th>
                        <th className="py-2.5 px-3 text-right">Net Spend</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {customerDirectoryRows.slice(0, 60).map((row) => (
                        <tr key={row.refId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                            {row.refId}
                          </td>
                          <td className="py-2.5 px-3 text-slate-800">{row.maskedName}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-600">{row.maskedEmail}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                            {formatShortDate(row.registeredAt)}
                          </td>
                          <td className="py-2.5 px-3 capitalize text-slate-600">{row.status}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.orderCount}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatINR(row.netSpend)}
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

      {/* 5. Collapsible Self-Verification Panel ("Data & Filter Integrity Check") */}
      <footer className="bg-white rounded-xl border border-slate-200 overflow-hidden print:hidden">
        <button
          type="button"
          onClick={() => setIntegrityOpen((prev) => !prev)}
          aria-expanded={integrityOpen}
          className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {integrityAudit.allChecksPass ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span className="text-sm font-bold text-slate-900">Data &amp; Filter Integrity Check</span>
            <span className="text-xs text-slate-500 hidden sm:inline">
              · {integrityAudit.allChecksPass ? 'All KPI & filter assertions verified' : 'Review reconciliation details'}
            </span>
          </div>
          <span className="text-slate-500 shrink-0">
            {integrityOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>

        {integrityOpen && (
          <div className="px-5 pb-5 pt-2 border-t border-slate-100 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Reconciles displayed KPI totals against raw Firestore document counts, verifies financial &amp; filter math, and tests zero-data empty states.
                {rawCounts.checkedAt ? ` Last reconciled: ${new Date(rawCounts.checkedAt).toLocaleTimeString('en-IN')}` : ''}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSimulateZeroState((prev) => !prev)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                    simulateZeroState
                      ? 'border-amber-300 bg-amber-50 text-amber-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {simulateZeroState ? 'Exit Zero-Data Preview' : 'Verify Zero-Data Empty States'}
                </button>
                <button
                  type="button"
                  onClick={runFirestoreReconciliation}
                  disabled={reconciling}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
                  Re-run Reconciliation
                </button>
              </div>
            </div>

            {/* Assertion Checks */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <CheckCircle2
                    className={`w-3.5 h-3.5 ${
                      integrityAudit.statusPartitionMatches ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  />
                  Order Count Partition
                </div>
                <p className="text-slate-600 font-mono tabular-nums">
                  Sum {integrityAudit.statusSum} / Total {kpis.totalOrders}
                </p>
                <p className="text-slate-500">
                  {integrityAudit.statusPartitionMatches ? 'Passed — exact match' : 'Mismatch detected'}
                </p>
              </div>

              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <CheckCircle2
                    className={`w-3.5 h-3.5 ${
                      integrityAudit.financialIdentityMatches ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  />
                  GMV Financial Identity
                </div>
                <p className="text-slate-600 font-mono tabular-nums">
                  {formatINR(integrityAudit.expectedNet)} vs {formatINR(kpis.netSales)}
                </p>
                <p className="text-slate-500">Gross − Discounts − Refunds = Net</p>
              </div>

              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <CheckCircle2
                    className={`w-3.5 h-3.5 ${
                      integrityAudit.commissionMatchesLedger ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  />
                  Commission Isolation
                </div>
                <p className="text-slate-600 font-mono tabular-nums">
                  Ledger {formatINR(integrityAudit.commissionSumFromReport)}
                </p>
                <p className="text-slate-500">Strictly separated from GMV</p>
              </div>

              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <CheckCircle2
                    className={`w-3.5 h-3.5 ${
                      integrityAudit.filterViolations === 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  />
                  Date &amp; Status Filters
                </div>
                <p className="text-slate-600 font-mono tabular-nums">
                  {integrityAudit.filterViolations} predicate violations
                </p>
                <p className="text-slate-500">
                  Empty-state guards active across all 11 reports
                </p>
              </div>
            </div>

            {/* Raw Firestore Document Count Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2 px-3">Firestore Collection</th>
                    <th className="py-2 px-3 text-right">Raw Server Count</th>
                    <th className="py-2 px-3 text-right">Loaded in Dashboard</th>
                    <th className="py-2 px-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {integrityAudit.firestoreComparisons.map((item) => (
                    <tr key={item.collection}>
                      <td className="py-2 px-3 font-mono text-slate-800">{item.collection}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900">
                        {item.firestoreCount === null ? 'Unavailable' : item.firestoreCount.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                        {item.loadedCount.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold">
                        {item.match === null ? (
                          <span className="text-slate-500">Pending</span>
                        ) : item.match ? (
                          <span className="text-emerald-700">Reconciled</span>
                        ) : (
                          <span className="text-amber-700">Delta ({item.firestoreCount! - item.loadedCount})</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {rawCounts.errors.length > 0 && (
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
                <p className="font-semibold">Firestore Reconciliation Notes</p>
                {rawCounts.errors.map((err, i) => (
                  <p key={i} className="font-mono text-[11px]">
                    {err}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </footer>
    </div>
  );
};

const EmptyTableNotice: React.FC<{ message: string }> = ({ message }) => (
  <div className="py-8 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
    <p className="text-sm font-semibold text-slate-700">No Records Found</p>
    <p className="text-xs text-slate-500 mt-1">{message}</p>
  </div>
);

const SalesTrendTable: React.FC<{
  rows: Array<{
    period: string;
    orders: number;
    delivered: number;
    cancelled: number;
    grossSales: number;
    discounts: number;
    refunds: number;
    netSales: number;
  }>;
  periodHeading: string;
}> = ({ rows, periodHeading }) => {
  if (rows.length === 0) {
    return (
      <EmptyTableNotice message="No sales periods match the current filter criteria. Adjust date range or status filters to inspect historical periods." />
    );
  }

  return (
    <div className="overflow-x-auto border border-slate-200 rounded-lg">
      <table className="w-full text-left border-collapse text-xs">
        <thead>
          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
            <th className="py-2.5 px-3">{periodHeading}</th>
            <th className="py-2.5 px-3 text-right">Orders</th>
            <th className="py-2.5 px-3 text-right">Delivered</th>
            <th className="py-2.5 px-3 text-right">Cancelled</th>
            <th className="py-2.5 px-3 text-right">Gross Sales (GMV)</th>
            <th className="py-2.5 px-3 text-right">Discounts</th>
            <th className="py-2.5 px-3 text-right">Refunds</th>
            <th className="py-2.5 px-3 text-right">Net Sales</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {[...rows].reverse().map((row) => (
            <tr key={row.period} className="hover:bg-slate-50/70">
              <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">{row.period}</td>
              <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.orders}</td>
              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                {row.delivered}
              </td>
              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700">
                {row.cancelled}
              </td>
              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                {formatINR(row.grossSales)}
              </td>
              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                {formatINR(row.discounts)}
              </td>
              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700">
                {formatINR(row.refunds)}
              </td>
              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#2874F0]">
                {formatINR(row.netSales)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
