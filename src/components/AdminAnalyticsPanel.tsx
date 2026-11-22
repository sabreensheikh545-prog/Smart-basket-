import React, { useMemo, useState } from 'react';
import {
  Category,
  Order,
  Product,
  StoreSettings,
  formatINR,
  isOnlinePaidOrder,
} from '../types';
import { exportGstSalesReportCsv } from '../utils/csvExport';

interface Props {
  orders: Order[];
  products: Product[];
  categories: Category[];
  storeSettings: StoreSettings;
  showModal: (title: string, msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const AdminAnalyticsPanel: React.FC<Props> = ({
  orders,
  products,
  categories,
  storeSettings,
  showModal,
}) => {
  const [rangeFilter, setRangeFilter] = useState<'all' | '30d' | '7d'>('all');
  const [printReportOpen, setPrintReportOpen] = useState(false);

  const filteredOrders = useMemo(() => {
    if (rangeFilter === 'all') return orders;
    const days = rangeFilter === '7d' ? 7 : 30;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return orders.filter((o) => {
      const ts = new Date(o.created_at).getTime();
      return Number.isFinite(ts) && ts >= cutoff;
    });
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

    // GST breakdown (18% inclusive = 9% CGST + 9% SGST)
    const taxableValue = Math.round((totalRevenue / 1.18) * 100) / 100;
    const totalGst = Math.round((totalRevenue - taxableValue) * 100) / 100;
    const cgst = Math.round((totalGst / 2) * 100) / 100;
    const sgst = Math.round((totalGst - cgst) * 100) / 100;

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
  }, [filteredOrders, products, categories]);

  const handleDownloadGstCsv = () => {
    if (filteredOrders.length === 0) {
      showModal('No Orders Found', 'There are no orders in the selected period to export.', 'info');
      return;
    }
    exportGstSalesReportCsv(filteredOrders, `smart-basket-gst-sales-${rangeFilter}`);
    showModal(
      'GST Sales CSV Exported',
      `Downloaded itemized GST sales report for ${filteredOrders.length} orders (CGST 9% + SGST 9% split).`,
      'success'
    );
  };

  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-5">
      {/* Header + Period Filter + GST Export Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <i className="fa-solid fa-chart-line text-[#2874F0]"></i>
            <span>Sales, Revenue &amp; GST Analytics</span>
          </h2>
          <p className="text-xs text-slate-500">
            Live Firestore order analytics, top categories, payment mix &amp; GST compliance reports
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-bold">
            {(
              [
                { id: '7d', label: '7 Days' },
                { id: '30d', label: '30 Days' },
                { id: 'all', label: 'All Time' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRangeFilter(opt.id)}
                className={`px-2.5 py-1 rounded-md transition ${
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
            onClick={handleDownloadGstCsv}
            className="px-3 py-1.5 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <i className="fa-solid fa-file-csv"></i>
            <span>GST Sales CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setPrintReportOpen(true)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <i className="fa-solid fa-print"></i>
            <span>Print GST Report</span>
          </button>
        </div>
      </div>

      {/* KPI Row (4 Clean Metric Cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Gross Sales
          </p>
          <p className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-1">
            {formatINR(analytics.totalRevenue)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {analytics.activeOrdersCount} active · {analytics.deliveredCount} delivered
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Avg. Order Value
          </p>
          <p className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-1">
            {formatINR(Math.round(analytics.avgOrderValue))}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            Across {analytics.totalOrdersCount} total orders
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            GST Collected (18%)
          </p>
          <p className="text-xl sm:text-2xl font-extrabold text-[#2874F0] font-mono tabular-nums mt-1">
            {formatINR(analytics.totalGst)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            CGST {formatINR(analytics.cgst)} + SGST {formatINR(analytics.sgst)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Taxable Sales Base
          </p>
          <p className="text-xl sm:text-2xl font-extrabold text-[#2E7D32] font-mono tabular-nums mt-1">
            {formatINR(analytics.taxableValue)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {storeSettings.gstin?.trim()
              ? `GSTIN: ${storeSettings.gstin.trim()}`
              : 'Unregistered / Composition (No GSTIN)'}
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
            Excludes cancelled &amp; refunded orders. Export the full GST Sales CSV or printable A4 report for monthly GSTR-1 reconciliation.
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
                <span className="text-sm font-extrabold">Printable GST Sales Report</span>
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
                    GST Sales Summary Report
                  </p>
                  <p className="text-slate-600 mt-0.5">
                    Period:{' '}
                    <strong>
                      {rangeFilter === '7d'
                        ? 'Last 7 Days'
                        : rangeFilter === '30d'
                        ? 'Last 30 Days'
                        : 'All Time'}
                    </strong>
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
                  <p className="text-slate-500 font-semibold">CGST (9%)</p>
                  <p className="text-base font-extrabold font-mono tabular-nums mt-0.5">
                    {formatINR(analytics.cgst)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500 font-semibold">SGST (9%)</p>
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
                      <th className="px-3 py-2 text-right">GST (18%)</th>
                      <th className="px-3 py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.activeOrders.map((ord) => {
                      const tot = Number(ord.total_amount ?? ord.total ?? 0);
                      const taxBase = Math.round((tot / 1.18) * 100) / 100;
                      const gstAmt = Math.round((tot - taxBase) * 100) / 100;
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
