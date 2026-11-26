import React, { useMemo, useState } from 'react';
import {
  Category,
  DEFAULT_SELLER_COMMISSION_PERCENT,
  DeliveryBoy,
  Order,
  Product,
  SellerProfile,
  StoreSettings,
  User,
  formatINR,
  isOnlinePaidOrder,
  normalizeSellerStatus,
} from '../types';
import { exportGstSalesReportCsv, exportOrdersToCsv } from '../utils/csvExport';

type AnalyticsTimeframe = 'daily' | 'weekly' | 'monthly' | 'yearly';

interface Props {
  orders: Order[];
  products: Product[];
  categories: Category[];
  users: User[];
  sellers: SellerProfile[];
  deliveryBoys: DeliveryBoy[];
  storeSettings: StoreSettings;
  showModal: (title: string, msg: string, type?: 'success' | 'error' | 'info') => void;
}

interface ChartBucket {
  key: string;
  label: string;
  revenue: number;
  ordersCount: number;
}

const TIMEFRAME_OPTIONS: { id: AnalyticsTimeframe; label: string; subtitle: string }[] = [
  { id: 'daily', label: 'Daily', subtitle: 'Today (24h)' },
  { id: 'weekly', label: 'Weekly', subtitle: 'Last 7 Days' },
  { id: 'monthly', label: 'Monthly', subtitle: 'Last 30 Days' },
  { id: 'yearly', label: 'Yearly', subtitle: 'Last 12 Months' },
];

function formatCompactINR(amount: number): string {
  const n = Math.round(Number(amount) || 0);
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}k`;
  return `₹${n}`;
}

export const AdminAnalyticsPanel: React.FC<Props> = ({
  orders,
  products,
  categories,
  users,
  sellers,
  deliveryBoys,
  storeSettings,
  showModal,
}) => {
  const [rangeFilter, setRangeFilter] = useState<AnalyticsTimeframe>('monthly');
  const [chartMetric, setChartMetric] = useState<'revenue' | 'orders'>('revenue');
  const [printReportOpen, setPrintReportOpen] = useState(false);

  const isGstRegistered = Boolean((storeSettings.gstin || '').trim());
  const globalCommissionPercent =
    storeSettings.defaultSellerCommissionPercent ?? DEFAULT_SELLER_COMMISSION_PERCENT;

  const { filteredOrders, chartBuckets, periodLabel } = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let cutoffMs = startOfToday.getTime();
    let label = 'Today';

    if (rangeFilter === 'weekly') {
      const start = new Date(startOfToday);
      start.setDate(start.getDate() - 6);
      cutoffMs = start.getTime();
      label = 'Last 7 Days';
    } else if (rangeFilter === 'monthly') {
      const start = new Date(startOfToday);
      start.setDate(start.getDate() - 29);
      cutoffMs = start.getTime();
      label = 'Last 30 Days';
    } else if (rangeFilter === 'yearly') {
      const start = new Date(now.getFullYear(), now.getMonth() - 11, 1);
      cutoffMs = start.getTime();
      label = 'Last 12 Months';
    }

    const inPeriod = orders.filter((o) => {
      const ts = new Date(o.created_at).getTime();
      return Number.isFinite(ts) && ts >= cutoffMs;
    });

    const activeInPeriod = inPeriod.filter(
      (o) => o.status !== 'Cancelled' && o.status !== 'Refunded'
    );

    const buckets: ChartBucket[] = [];

    if (rangeFilter === 'daily') {
      const slots = [
        { start: 0, end: 4, label: '12a–4a' },
        { start: 4, end: 8, label: '4a–8a' },
        { start: 8, end: 12, label: '8a–12p' },
        { start: 12, end: 16, label: '12p–4p' },
        { start: 16, end: 20, label: '4p–8p' },
        { start: 20, end: 24, label: '8p–12a' },
      ];
      slots.forEach((slot) => {
        buckets.push({
          key: `h-${slot.start}`,
          label: slot.label,
          revenue: 0,
          ordersCount: 0,
        });
      });
      activeInPeriod.forEach((o) => {
        const d = new Date(o.created_at);
        const idx = Math.min(5, Math.max(0, Math.floor(d.getHours() / 4)));
        buckets[idx].revenue += Number(o.total_amount ?? o.total ?? 0);
        buckets[idx].ordersCount += 1;
      });
    } else if (rangeFilter === 'weekly') {
      const bucketMap = new Map<string, ChartBucket>();
      for (let i = 6; i >= 0; i -= 1) {
        const d = new Date(startOfToday);
        d.setDate(d.getDate() - i);
        const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
        const bucket: ChartBucket = {
          key,
          label: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }),
          revenue: 0,
          ordersCount: 0,
        };
        buckets.push(bucket);
        bucketMap.set(key, bucket);
      }
      activeInPeriod.forEach((o) => {
        const d = new Date(o.created_at);
        const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
        const bucket = bucketMap.get(key);
        if (bucket) {
          bucket.revenue += Number(o.total_amount ?? o.total ?? 0);
          bucket.ordersCount += 1;
        }
      });
    } else if (rangeFilter === 'monthly') {
      // 6 clean 5-day intervals covering the last 30 days
      const baseStart = new Date(startOfToday);
      baseStart.setDate(baseStart.getDate() - 29);
      for (let i = 0; i < 6; i += 1) {
        const slotStart = new Date(baseStart);
        slotStart.setDate(baseStart.getDate() + i * 5);
        const slotEnd = new Date(slotStart);
        slotEnd.setDate(slotStart.getDate() + 4);
        buckets.push({
          key: `m-${i}`,
          label: `${slotStart.getDate()} ${slotStart.toLocaleDateString('en-IN', { month: 'short' })}`,
          revenue: 0,
          ordersCount: 0,
        });
        void slotEnd;
      }
      const baseMs = baseStart.getTime();
      activeInPeriod.forEach((o) => {
        const ts = new Date(o.created_at).getTime();
        const dayOffset = Math.floor((ts - baseMs) / (24 * 60 * 60 * 1000));
        const idx = Math.min(5, Math.max(0, Math.floor(dayOffset / 5)));
        buckets[idx].revenue += Number(o.total_amount ?? o.total ?? 0);
        buckets[idx].ordersCount += 1;
      });
    } else {
      // Yearly: 12 monthly buckets
      const bucketMap = new Map<string, ChartBucket>();
      for (let i = 11; i >= 0; i -= 1) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${d.getMonth()}`;
        const bucket: ChartBucket = {
          key,
          label: d.toLocaleDateString('en-IN', { month: 'short' }),
          revenue: 0,
          ordersCount: 0,
        };
        buckets.push(bucket);
        bucketMap.set(key, bucket);
      }
      activeInPeriod.forEach((o) => {
        const d = new Date(o.created_at);
        const key = `${d.getFullYear()}-${d.getMonth()}`;
        const bucket = bucketMap.get(key);
        if (bucket) {
          bucket.revenue += Number(o.total_amount ?? o.total ?? 0);
          bucket.ordersCount += 1;
        }
      });
    }

    return { filteredOrders: inPeriod, chartBuckets: buckets, periodLabel: label };
  }, [orders, rangeFilter]);

  const analytics = useMemo(() => {
    const activeOrders = filteredOrders.filter(
      (o) => o.status !== 'Cancelled' && o.status !== 'Refunded'
    );
    const deliveredOrders = filteredOrders.filter((o) => o.status === 'Delivered');

    const totalRevenue = activeOrders.reduce(
      (sum, o) => sum + Number(o.total_amount ?? o.total ?? 0),
      0
    );
    const avgOrderValue = activeOrders.length > 0 ? totalRevenue / activeOrders.length : 0;

    // Real Firestore Customer, Seller & Delivery Partner counts
    const activeCustomersTotal = users.filter((u) => u.status !== 'blocked').length;
    const orderingBuyersInPeriod = new Set(
      filteredOrders
        .map((o) => (o.userId || o.email || o.phone || '').trim().toLowerCase())
        .filter(Boolean)
    ).size;

    const approvedSellersCount = sellers.filter(
      (s) => normalizeSellerStatus(s.status) === 'approved'
    ).length;

    const activeDeliveryPartnersCount = deliveryBoys.filter(
      (r) => r.kycStatus === 'approved' && r.status !== 'inactive'
    ).length;

    // GST breakdown follows Store Settings: ₹0 tax when GSTIN is empty, 18% inclusive when registered
    const taxableValue = isGstRegistered
      ? Math.round((totalRevenue / 1.18) * 100) / 100
      : Math.round(totalRevenue * 100) / 100;
    const totalGst = isGstRegistered ? Math.round((totalRevenue - taxableValue) * 100) / 100 : 0;
    const cgst = isGstRegistered ? Math.round((totalGst / 2) * 100) / 100 : 0;
    const sgst = isGstRegistered ? Math.round((totalGst - cgst) * 100) / 100 : 0;

    // COD vs Razorpay Online split
    let onlineCount = 0;
    let onlineRevenue = 0;
    let codCount = 0;
    let codRevenue = 0;
    activeOrders.forEach((o) => {
      const amt = Number(o.total_amount ?? o.total ?? 0);
      if (isOnlinePaidOrder(o)) {
        onlineCount += 1;
        onlineRevenue += amt;
      } else {
        codCount += 1;
        codRevenue += amt;
      }
    });

    const onlinePct =
      activeOrders.length > 0 ? Math.round((onlineCount / activeOrders.length) * 100) : 0;
    const codPct = activeOrders.length > 0 ? 100 - onlinePct : 0;

    // Top Categories by Revenue & Units
    const productCatMap = new Map<number, number>();
    products.forEach((p) => productCatMap.set(p.id, p.cat_id));
    const catNameMap = new Map<number, string>();
    categories.forEach((c) => catNameMap.set(c.id, c.name));

    const catStats = new Map<string, { name: string; revenue: number; units: number }>();
    activeOrders.forEach((o) => {
      o.items.forEach((it) => {
        const catId = productCatMap.get(it.product_id);
        const catName = (catId ? catNameMap.get(catId) : undefined) || 'Uncategorized';
        const prev = catStats.get(catName) || { name: catName, revenue: 0, units: 0 };
        prev.revenue += Number(it.price || 0) * Number(it.quantity || 1);
        prev.units += Number(it.quantity || 1);
        catStats.set(catName, prev);
      });
    });

    const topCategories = Array.from(catStats.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);
    const maxCatRev = topCategories.reduce((m, c) => Math.max(m, c.revenue), 1);

    return {
      totalOrdersCount: filteredOrders.length,
      activeOrdersCount: activeOrders.length,
      deliveredCount: deliveredOrders.length,
      totalRevenue,
      avgOrderValue,
      activeCustomersTotal,
      orderingBuyersInPeriod,
      approvedSellersCount,
      totalSellersCount: sellers.length,
      activeDeliveryPartnersCount,
      totalDeliveryPartnersCount: deliveryBoys.length,
      taxableValue,
      totalGst,
      cgst,
      sgst,
      onlineCount,
      onlineRevenue,
      codCount,
      codRevenue,
      onlinePct,
      codPct,
      topCategories,
      maxCatRev,
      activeOrders,
    };
  }, [filteredOrders, products, categories, users, sellers, deliveryBoys, isGstRegistered]);

  const maxChartVal = useMemo(() => {
    const vals = chartBuckets.map((b) => (chartMetric === 'revenue' ? b.revenue : b.ordersCount));
    return Math.max(1, ...vals);
  }, [chartBuckets, chartMetric]);

  const hasAnyChartData = useMemo(
    () => chartBuckets.some((b) => b.revenue > 0 || b.ordersCount > 0),
    [chartBuckets]
  );

  const handleDownloadOrdersCsv = () => {
    if (filteredOrders.length === 0) {
      showModal('No Orders Found', 'There are no orders in the selected timeframe to export.', 'info');
      return;
    }
    const res = exportOrdersToCsv(
      filteredOrders,
      `smart-basket-sales-orders-${rangeFilter}`,
      globalCommissionPercent
    );
    showModal(
      'Sales & Orders CSV Exported',
      `Downloaded ${res.filename} with ${res.exportedCount} order record${
        res.exportedCount === 1 ? '' : 's'
      } (${periodLabel}, ${globalCommissionPercent}% default commission).`,
      'success'
    );
  };

  const handleDownloadGstCsv = () => {
    if (filteredOrders.length === 0) {
      showModal('No Orders Found', 'There are no orders in the selected timeframe to export.', 'info');
      return;
    }
    exportGstSalesReportCsv(filteredOrders, `smart-basket-gst-sales-${rangeFilter}`);
    showModal(
      'GST Sales CSV Exported',
      `Downloaded itemized GST sales report for ${filteredOrders.length} orders (${periodLabel}).`,
      'success'
    );
  };

  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-5">
      {/* Header + Daily / Weekly / Monthly / Yearly Toggle + Export Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <i className="fa-solid fa-chart-column text-[#2874F0]"></i>
            <span>Real-Time Store Analytics</span>
          </h2>
          <p className="text-xs text-slate-500">
            Live Firestore revenue, orders, customers, sellers &amp; delivery partners ({periodLabel})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 text-xs font-bold">
            {TIMEFRAME_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRangeFilter(opt.id)}
                className={`px-3 py-1.5 rounded-md transition ${
                  rangeFilter === opt.id
                    ? 'bg-white text-[#2874F0] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleDownloadOrdersCsv}
            className="px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <i className="fa-solid fa-file-csv text-[#FFE500]"></i>
            <span>Export Sales &amp; Orders CSV</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadGstCsv}
            className="px-3 py-1.5 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <i className="fa-solid fa-file-invoice-dollar"></i>
            <span>GST CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setPrintReportOpen(true)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <i className="fa-solid fa-print"></i>
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* 5 Live Firestore KPI Cards: Revenue, Orders, Active Customers, Sellers, Delivery Partners */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#1B5E20]">
            Revenue ({periodLabel})
          </p>
          <p className="text-xl font-extrabold text-slate-900 font-mono tabular-nums mt-1">
            {formatINR(analytics.totalRevenue)}
          </p>
          <p className="text-[11px] text-emerald-800 mt-0.5 tabular-nums">
            AOV: <strong className="font-mono">{formatINR(Math.round(analytics.avgOrderValue))}</strong>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Orders ({periodLabel})
          </p>
          <p className="text-xl font-extrabold text-slate-900 font-mono tabular-nums mt-1">
            {analytics.totalOrdersCount}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {analytics.activeOrdersCount} active · {analytics.deliveredCount} delivered
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Active Customers
          </p>
          <p className="text-xl font-extrabold text-[#2874F0] font-mono tabular-nums mt-1">
            {analytics.activeCustomersTotal}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {analytics.orderingBuyersInPeriod} ordered in period
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Sellers
          </p>
          <p className="text-xl font-extrabold text-slate-900 font-mono tabular-nums mt-1">
            {analytics.approvedSellersCount}
            <span className="text-xs font-semibold text-slate-400"> / {analytics.totalSellersCount}</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Approved active stores
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 col-span-2 md:col-span-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Delivery Partners
          </p>
          <p className="text-xl font-extrabold text-slate-900 font-mono tabular-nums mt-1">
            {analytics.activeDeliveryPartnersCount}
            <span className="text-xs font-semibold text-slate-400"> / {analytics.totalDeliveryPartnersCount}</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Verified active riders
          </p>
        </div>
      </div>

      {/* Live Visual Sales Chart (Real Firestore Orders Only — Zero Dummy Data) */}
      <div className="rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
              {chartMetric === 'revenue' ? 'Sales Revenue Trend' : 'Order Volume Trend'} · {periodLabel}
            </h3>
            <p className="text-[11px] text-slate-500">
              Strictly computed from live non-cancelled Firestore orders
            </p>
          </div>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setChartMetric('revenue')}
              className={`px-2.5 py-1 rounded-md transition ${
                chartMetric === 'revenue'
                  ? 'bg-white text-[#2874F0] shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Revenue (₹)
            </button>
            <button
              type="button"
              onClick={() => setChartMetric('orders')}
              className={`px-2.5 py-1 rounded-md transition ${
                chartMetric === 'orders'
                  ? 'bg-white text-[#2874F0] shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Orders (#)
            </button>
          </div>
        </div>

        {!hasAnyChartData ? (
          <div className="h-44 rounded-lg bg-slate-50 border border-dashed border-slate-200 flex flex-col items-center justify-center text-center px-4">
            <i className="fa-solid fa-chart-simple text-2xl text-slate-300 mb-2"></i>
            <p className="text-xs font-bold text-slate-600">
              No completed or active orders recorded in {periodLabel} yet.
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Switch to Monthly or Yearly to view earlier Firestore sales data.
            </p>
          </div>
        ) : (
          <div className="pt-2">
            <div className="h-48 flex items-end justify-between gap-1.5 sm:gap-2.5 px-1 border-b border-slate-200 pb-1">
              {chartBuckets.map((bucket) => {
                const rawVal = chartMetric === 'revenue' ? bucket.revenue : bucket.ordersCount;
                const pct = rawVal > 0 ? Math.max(8, Math.round((rawVal / maxChartVal) * 100)) : 2;
                return (
                  <div
                    key={bucket.key}
                    className="flex-1 h-full flex flex-col items-center justify-end gap-1 group min-w-0"
                    title={`${bucket.label}: ${formatINR(bucket.revenue)} (${bucket.ordersCount} orders)`}
                  >
                    <span className="text-[10px] font-mono font-bold text-slate-600 tabular-nums truncate max-w-full">
                      {rawVal > 0
                        ? chartMetric === 'revenue'
                          ? formatCompactINR(rawVal)
                          : `${rawVal}`
                        : ''}
                    </span>
                    <div className="w-full max-w-[44px] h-[140px] flex items-end justify-center">
                      <div
                        className={`w-full rounded-t-md transition-all duration-300 ${
                          rawVal > 0
                            ? chartMetric === 'revenue'
                              ? 'bg-[#2874F0] group-hover:bg-[#1e60d5]'
                              : 'bg-[#2E7D32] group-hover:bg-emerald-800'
                            : 'bg-slate-200/80'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-1.5 sm:gap-2.5 px-1 pt-2">
              {chartBuckets.map((bucket) => (
                <span
                  key={`${bucket.key}-lbl`}
                  className="flex-1 text-center text-[10px] font-semibold text-slate-500 truncate"
                >
                  {bucket.label}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* GST Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {isGstRegistered ? 'GST Collected (18%)' : 'GST Tax (No GSTIN)'}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {isGstRegistered
                ? `CGST ${formatINR(analytics.cgst)} + SGST ${formatINR(analytics.sgst)}`
                : 'Retail Bill of Supply (₹0 GST)'}
            </p>
          </div>
          <p className="text-lg font-extrabold text-[#2874F0] font-mono tabular-nums">
            {formatINR(analytics.totalGst)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Taxable Sales Base
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isGstRegistered
                ? `GSTIN: ${storeSettings.gstin.trim()}`
                : 'Unregistered / Composition (No GSTIN)'}
            </p>
          </div>
          <p className="text-lg font-extrabold text-[#2E7D32] font-mono tabular-nums">
            {formatINR(analytics.taxableValue)}
          </p>
        </div>
      </div>

      {/* Split Breakdown Row: Top Categories + COD vs Razorpay Mix */}
      <div className="grid lg:grid-cols-12 gap-4">
        {/* Top Categories */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
              Top Categories by Revenue
            </h3>
            <span className="text-[11px] text-slate-400">Live Firestore Orders</span>
          </div>

          {analytics.topCategories.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">
              No category revenue data in this period yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {analytics.topCategories.map((cat) => {
                const widthPct = Math.max(6, Math.round((cat.revenue / analytics.maxCatRev) * 100));
                return (
                  <div key={cat.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800 truncate">{cat.name}</span>
                      <span className="font-mono font-extrabold text-slate-900 tabular-nums shrink-0">
                        {formatINR(cat.revenue)}{' '}
                        <span className="text-[11px] font-sans font-semibold text-slate-400">
                          ({cat.units} units)
                        </span>
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#2874F0] transition-all"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* COD vs Razorpay Online Split */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 p-4 space-y-3.5 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                COD vs Razorpay Online Split
              </h3>
              <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                {analytics.activeOrdersCount} orders
              </span>
            </div>

            {/* Dual Progress Bar */}
            <div className="h-3.5 rounded-full bg-slate-100 overflow-hidden flex">
              <div
                className="h-full bg-[#2E7D32] transition-all"
                style={{ width: `${analytics.onlinePct}%` }}
                title={`Razorpay Online: ${analytics.onlinePct}%`}
              />
              <div
                className="h-full bg-[#FB641B] transition-all"
                style={{ width: `${analytics.codPct}%` }}
                title={`Cash on Delivery: ${analytics.codPct}%`}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 p-2.5">
                <p className="text-[11px] font-bold text-[#2E7D32] flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#2E7D32]"></span>
                  <span>Razorpay Prepaid</span>
                </p>
                <p className="text-base font-extrabold text-slate-900 font-mono tabular-nums mt-1">
                  {formatINR(analytics.onlineRevenue)}
                </p>
                <p className="text-[11px] text-slate-600 tabular-nums">
                  {analytics.onlineCount} orders ({analytics.onlinePct}%)
                </p>
              </div>

              <div className="rounded-lg border border-amber-200/80 bg-amber-50/40 p-2.5">
                <p className="text-[11px] font-bold text-[#c2410c] flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#FB641B]"></span>
                  <span>Cash on Delivery</span>
                </p>
                <p className="text-base font-extrabold text-slate-900 font-mono tabular-nums mt-1">
                  {formatINR(analytics.codRevenue)}
                </p>
                <p className="text-[11px] text-slate-600 tabular-nums">
                  {analytics.codCount} orders ({analytics.codPct}%)
                </p>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed pt-2 border-t border-slate-100">
            Excludes cancelled &amp; refunded orders. Export the full Sales &amp; Orders CSV or printable A4 report for reconciliation.
          </p>
        </div>
      </div>

      {/* Printable GST Sales Report Modal */}
      {printReportOpen && (
        <div
          className="fixed inset-0 z-[120] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
          onClick={() => setPrintReportOpen(false)}
        >
          <div
            className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-3 print:hidden">
              <div className="flex items-center gap-2">
                <i className="fa-solid fa-file-invoice-dollar text-amber-400"></i>
                <span className="text-sm font-extrabold">Printable Sales &amp; GST Report</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-1.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <i className="fa-solid fa-print"></i>
                  <span>Print / Save PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintReportOpen(false)}
                  className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center"
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>
            </div>

            <div className="p-6 max-h-[80vh] overflow-y-auto space-y-5 text-slate-900">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
                <div>
                  <h2 className="text-xl font-extrabold text-[#2874F0]">
                    {storeSettings.storeName}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">{storeSettings.businessAddress}</p>
                  <p className="text-xs font-mono text-slate-700 mt-0.5">
                    {storeSettings.gstin?.trim() ? (
                      <>
                        GSTIN: <strong>{storeSettings.gstin.trim()}</strong>
                      </>
                    ) : (
                      <strong>Unregistered / Composition (No GSTIN)</strong>
                    )}
                  </p>
                </div>
                <div className="text-right text-xs">
                  <p className="text-sm font-extrabold uppercase tracking-wide">
                    Sales Summary Report
                  </p>
                  <p className="text-slate-600 mt-0.5">
                    Period: <strong>{periodLabel}</strong>
                  </p>
                  <p className="text-slate-500">
                    Generated: {new Date().toLocaleDateString('en-IN')}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500 font-semibold">Taxable Value</p>
                  <p className="text-base font-extrabold font-mono tabular-nums mt-0.5">
                    {formatINR(analytics.taxableValue)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500 font-semibold">CGST ({isGstRegistered ? '9%' : '0%'})</p>
                  <p className="text-base font-extrabold font-mono tabular-nums mt-0.5">
                    {formatINR(analytics.cgst)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500 font-semibold">SGST ({isGstRegistered ? '9%' : '0%'})</p>
                  <p className="text-base font-extrabold font-mono tabular-nums mt-0.5">
                    {formatINR(analytics.sgst)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
                  <p className="text-[#2874F0] font-bold">Total Gross Sales</p>
                  <p className="text-base font-extrabold font-mono tabular-nums mt-0.5 text-slate-900">
                    {formatINR(analytics.totalRevenue)}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2">Invoice #</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Customer</th>
                      <th className="px-3 py-2">Payment</th>
                      <th className="px-3 py-2 text-right">Taxable</th>
                      <th className="px-3 py-2 text-right">GST ({isGstRegistered ? '18%' : '0%'})</th>
                      <th className="px-3 py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.activeOrders.map((ord) => {
                      const tot = Number(ord.total_amount ?? ord.total ?? 0);
                      const taxBase = isGstRegistered ? Math.round((tot / 1.18) * 100) / 100 : tot;
                      const gstAmt = isGstRegistered ? Math.round((tot - taxBase) * 100) / 100 : 0;
                      return (
                        <tr key={ord.docId || ord.id}>
                          <td className="px-3 py-2 font-mono font-bold">INV-SB-{ord.id}</td>
                          <td className="px-3 py-2 tabular-nums">
                            {new Date(ord.created_at).toLocaleDateString('en-IN')}
                          </td>
                          <td className="px-3 py-2">{ord.name}</td>
                          <td className="px-3 py-2">
                            {isOnlinePaidOrder(ord) ? 'Razorpay Paid' : 'COD'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatINR(taxBase)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatINR(gstAmt)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                            {formatINR(tot)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
