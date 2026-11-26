import React, { useMemo } from 'react';
import { Order, OrderStatus, Product, ProductReview, formatINR } from '../types';

interface Props {
  sellerProducts: Product[];
  sellerOrders: Order[];
  sellerReviews: ProductReview[];
  onEditProduct?: (product: Product) => void;
  onViewProducts?: () => void;
  onViewOrders?: () => void;
}

interface TopSellingItem {
  key: string;
  productId: number;
  productDocId?: string;
  name: string;
  image: string;
  unitsSold: number;
  revenue: number;
  orderCount: number;
  liveProduct: Product | null;
  avgRating: number | null;
  reviewCount: number;
}

const RETURN_STATUSES: OrderStatus[] = ['Return Requested', 'Return Approved', 'Refunded'];

export const SellerPerformanceCards: React.FC<Props> = ({
  sellerProducts,
  sellerOrders,
  sellerReviews,
  onEditProduct,
  onViewProducts,
  onViewOrders,
}) => {
  const metrics = useMemo(() => {
    const totalOrders = sellerOrders.length;
    const nonCancelledOrders = sellerOrders.filter(
      (o) => o.status !== 'Cancelled' && o.status !== 'Refunded'
    );
    const totalRevenue = nonCancelledOrders.reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);

    const deliveredOrders = sellerOrders.filter((o) => o.status === 'Delivered');
    const deliveredCount = deliveredOrders.length;
    const deliveredRevenue = deliveredOrders.reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);

    const returnedOrders = sellerOrders.filter((o) => RETURN_STATUSES.includes(o.status));
    const returnedCount = returnedOrders.length;
    const cancelledCount = sellerOrders.filter((o) => o.status === 'Cancelled').length;

    const fulfillmentRate =
      totalOrders > 0 ? Math.round((deliveredCount / totalOrders) * 1000) / 10 : null;

    const returnRateDenominator =
      deliveredCount + returnedCount > 0 ? deliveredCount + returnedCount : totalOrders;
    const returnRate =
      returnRateDenominator > 0
        ? Math.round((returnedCount / returnRateDenominator) * 1000) / 10
        : null;

    // Live verified product reviews strictly scoped to this seller's products
    const reviewCount = sellerReviews.length;
    const ratingSum = sellerReviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0);
    const averageRating =
      reviewCount > 0 ? Math.round((ratingSum / reviewCount) * 10) / 10 : null;

    // Index seller's catalog products & per-product review aggregates
    const productById = new Map<number, Product>();
    const productByDocId = new Map<string, Product>();
    sellerProducts.forEach((p) => {
      productById.set(p.id, p);
      if (p.docId) productByDocId.set(p.docId, p);
    });

    const reviewStatsByProductId = new Map<number, { sum: number; count: number }>();
    sellerReviews.forEach((rev) => {
      const current = reviewStatsByProductId.get(rev.productId) || { sum: 0, count: 0 };
      current.sum += Number(rev.rating) || 0;
      current.count += 1;
      reviewStatsByProductId.set(rev.productId, current);
    });

    // Aggregate Top-Selling Products from non-cancelled/non-refunded live seller orders
    const productSalesMap = new Map<
      string,
      {
        key: string;
        productId: number;
        productDocId?: string;
        name: string;
        image: string;
        unitsSold: number;
        revenue: number;
        orderIds: Set<number>;
      }
    >();

    nonCancelledOrders.forEach((ord) => {
      (ord.items || []).forEach((item) => {
        const key = item.product_doc_id
          ? `doc:${item.product_doc_id}`
          : item.product_id
          ? `id:${item.product_id}`
          : `name:${(item.product_name || '').trim().toLowerCase()}`;

        const qty = Math.max(1, Number(item.quantity) || 1);
        const lineRevenue = (Number(item.price) || 0) * qty;

        const existing = productSalesMap.get(key);
        if (existing) {
          existing.unitsSold += qty;
          existing.revenue += lineRevenue;
          existing.orderIds.add(ord.id);
        } else {
          productSalesMap.set(key, {
            key,
            productId: item.product_id,
            productDocId: item.product_doc_id,
            name: item.product_name || 'Product',
            image: item.product_image || '',
            unitsSold: qty,
            revenue: lineRevenue,
            orderIds: new Set<number>([ord.id]),
          });
        }
      });
    });

    const topProducts: TopSellingItem[] = Array.from(productSalesMap.values())
      .map((entry) => {
        const liveProduct =
          (entry.productDocId ? productByDocId.get(entry.productDocId) : undefined) ||
          productById.get(entry.productId) ||
          null;
        const resolvedId = liveProduct?.id ?? entry.productId;
        const revStat = reviewStatsByProductId.get(resolvedId);
        const avg = revStat && revStat.count > 0 ? Math.round((revStat.sum / revStat.count) * 10) / 10 : null;

        return {
          key: entry.key,
          productId: resolvedId,
          productDocId: liveProduct?.docId || entry.productDocId,
          name: liveProduct?.name || entry.name,
          image: liveProduct?.image || entry.image,
          unitsSold: entry.unitsSold,
          revenue: entry.revenue,
          orderCount: entry.orderIds.size,
          liveProduct,
          avgRating: avg,
          reviewCount: revStat?.count || 0,
        };
      })
      .sort((a, b) => {
        if (b.unitsSold !== a.unitsSold) return b.unitsSold - a.unitsSold;
        return b.revenue - a.revenue;
      })
      .slice(0, 5);

    const maxTopRevenue = topProducts.reduce((max, item) => Math.max(max, item.revenue), 0);

    return {
      totalOrders,
      nonCancelledCount: nonCancelledOrders.length,
      totalRevenue,
      deliveredCount,
      deliveredRevenue,
      returnedCount,
      cancelledCount,
      fulfillmentRate,
      returnRate,
      averageRating,
      reviewCount,
      topProducts,
      maxTopRevenue,
    };
  }, [sellerProducts, sellerOrders, sellerReviews]);

  const fulfillmentTone =
    metrics.fulfillmentRate === null
      ? { text: 'text-slate-700', bar: 'bg-slate-300', badge: 'bg-slate-100 text-slate-600', label: 'No Orders' }
      : metrics.fulfillmentRate >= 80
      ? { text: 'text-[#2E7D32]', bar: 'bg-[#388E3C]', badge: 'bg-emerald-50 text-[#2E7D32]', label: 'Strong' }
      : metrics.fulfillmentRate >= 50
      ? { text: 'text-[#2874F0]', bar: 'bg-[#2874F0]', badge: 'bg-blue-50 text-[#2874F0]', label: 'In Progress' }
      : { text: 'text-amber-700', bar: 'bg-amber-500', badge: 'bg-amber-50 text-amber-800', label: 'Needs Action' };

  const returnTone =
    metrics.returnRate === null
      ? { text: 'text-slate-700', bar: 'bg-slate-300', badge: 'bg-slate-100 text-slate-600', label: 'No Data' }
      : metrics.returnRate <= 5
      ? { text: 'text-[#2E7D32]', bar: 'bg-[#388E3C]', badge: 'bg-emerald-50 text-[#2E7D32]', label: 'Healthy' }
      : metrics.returnRate <= 15
      ? { text: 'text-amber-700', bar: 'bg-amber-500', badge: 'bg-amber-50 text-amber-800', label: 'Watch' }
      : { text: 'text-rose-700', bar: 'bg-rose-500', badge: 'bg-rose-50 text-rose-700', label: 'High' };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-[#2874F0]/10 text-[#2874F0] flex items-center justify-center">
            <i className="fa-solid fa-chart-simple text-xs"></i>
          </span>
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900">Store Performance</h2>
            <p className="text-[11px] text-slate-500">Live metrics calculated from your store orders &amp; verified buyer reviews</p>
          </div>
        </div>
        {onViewOrders && (
          <button
            type="button"
            onClick={onViewOrders}
            className="text-xs font-bold text-[#2874F0] hover:underline inline-flex items-center gap-1"
          >
            <span>View All Orders</span>
            <i className="fa-solid fa-chevron-right text-[10px]"></i>
          </button>
        )}
      </div>

      {/* 4 Core KPI Performance Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {/* 1. Total Revenue */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-2xs flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Total Revenue</p>
              <p className="mt-1 text-xl sm:text-2xl font-extrabold text-slate-900 font-mono tabular-nums truncate">
                {formatINR(metrics.totalRevenue)}
              </p>
            </div>
            <span className="w-10 h-10 rounded-xl bg-emerald-50 text-[#388E3C] flex items-center justify-center shrink-0">
              <i className="fa-solid fa-indian-rupee-sign text-base"></i>
            </span>
          </div>
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span className="truncate">
              Delivered: <strong className="font-mono text-slate-700">{formatINR(metrics.deliveredRevenue)}</strong>
            </span>
            <span className="font-semibold text-slate-600 shrink-0">
              {metrics.nonCancelledCount} {metrics.nonCancelledCount === 1 ? 'order' : 'orders'}
            </span>
          </div>
        </div>

        {/* 2. Fulfillment Rate */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-2xs flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Fulfillment Rate</p>
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${fulfillmentTone.badge}`}>
                  {fulfillmentTone.label}
                </span>
              </div>
              <p className={`mt-1 text-xl sm:text-2xl font-extrabold font-mono tabular-nums ${fulfillmentTone.text}`}>
                {metrics.fulfillmentRate !== null ? `${metrics.fulfillmentRate.toFixed(1)}%` : '—'}
              </p>
            </div>
            <span className="w-10 h-10 rounded-xl bg-blue-50 text-[#2874F0] flex items-center justify-center shrink-0">
              <i className="fa-solid fa-truck-fast text-base"></i>
            </span>
          </div>
          <div className="space-y-1.5 pt-1">
            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${fulfillmentTone.bar}`}
                style={{ width: `${Math.min(100, Math.max(0, metrics.fulfillmentRate ?? 0))}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-500">
              <strong className="font-mono text-slate-700">{metrics.deliveredCount}</strong> of{' '}
              <strong className="font-mono text-slate-700">{metrics.totalOrders}</strong> orders delivered
            </p>
          </div>
        </div>

        {/* 3. Return Rate % */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-2xs flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Return Rate</p>
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${returnTone.badge}`}>
                  {returnTone.label}
                </span>
              </div>
              <p className={`mt-1 text-xl sm:text-2xl font-extrabold font-mono tabular-nums ${returnTone.text}`}>
                {metrics.returnRate !== null ? `${metrics.returnRate.toFixed(1)}%` : '—'}
              </p>
            </div>
            <span className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <i className="fa-solid fa-rotate-left text-base"></i>
            </span>
          </div>
          <div className="space-y-1.5 pt-1">
            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${returnTone.bar}`}
                style={{ width: `${Math.min(100, Math.max(0, metrics.returnRate ?? 0))}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-500">
              <strong className="font-mono text-slate-700">{metrics.returnedCount}</strong> returned/refunded
              {metrics.cancelledCount > 0 ? ` · ${metrics.cancelledCount} cancelled` : ''}
            </p>
          </div>
        </div>

        {/* 4. Average Rating */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-2xs flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Average Rating</p>
              <div className="mt-1 flex items-baseline gap-1.5">
                <p className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
                  {metrics.averageRating !== null ? metrics.averageRating.toFixed(1) : '—'}
                </p>
                {metrics.averageRating !== null && (
                  <span className="text-xs font-bold text-slate-400">/ 5.0</span>
                )}
              </div>
            </div>
            <span className="w-10 h-10 rounded-xl bg-amber-50 text-amber-500 flex items-center justify-center shrink-0">
              <i className="fa-solid fa-star text-base"></i>
            </span>
          </div>
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-0.5 text-xs" aria-label="Average star rating">
              {[1, 2, 3, 4, 5].map((star) => {
                const filled = metrics.averageRating !== null && metrics.averageRating >= star - 0.25;
                const half =
                  !filled &&
                  metrics.averageRating !== null &&
                  metrics.averageRating >= star - 0.75;
                return (
                  <i
                    key={star}
                    className={
                      filled
                        ? 'fa-solid fa-star text-amber-400'
                        : half
                        ? 'fa-solid fa-star-half-stroke text-amber-400'
                        : 'fa-regular fa-star text-slate-300'
                    }
                  ></i>
                );
              })}
            </div>
            <span className="text-[11px] text-slate-500 truncate">
              {metrics.reviewCount > 0
                ? `${metrics.reviewCount} verified ${metrics.reviewCount === 1 ? 'review' : 'reviews'}`
                : 'No reviews yet'}
            </span>
          </div>
        </div>
      </div>

      {/* Top-Selling Products Card */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-[#FB641B]/10 text-[#FB641B] flex items-center justify-center shrink-0">
              <i className="fa-solid fa-fire text-sm"></i>
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Top-Selling Products</h3>
              <p className="text-[11px] text-slate-500">
                Ranked by units sold across non-cancelled store orders
              </p>
            </div>
          </div>
          {onViewProducts && (
            <button
              type="button"
              onClick={onViewProducts}
              className="text-xs font-bold text-[#2874F0] hover:underline inline-flex items-center gap-1"
            >
              <span>Manage Catalog</span>
              <i className="fa-solid fa-chevron-right text-[10px]"></i>
            </button>
          )}
        </div>

        {metrics.topProducts.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2.5">
              <i className="fa-solid fa-ranking-star text-lg"></i>
            </div>
            <p className="text-sm font-bold text-slate-800">No product sales recorded yet</p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Your best-performing products will appear here automatically as customers place orders for your catalog items.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {metrics.topProducts.map((item, idx) => {
              const rank = idx + 1;
              const rankBadgeClass =
                rank === 1
                  ? 'bg-amber-100 text-amber-800 border-amber-200'
                  : rank === 2
                  ? 'bg-slate-100 text-slate-700 border-slate-200'
                  : rank === 3
                  ? 'bg-orange-100 text-orange-800 border-orange-200'
                  : 'bg-slate-50 text-slate-500 border-slate-200';
              const sharePct =
                metrics.maxTopRevenue > 0
                  ? Math.max(8, Math.round((item.revenue / metrics.maxTopRevenue) * 100))
                  : 0;

              return (
                <div
                  key={item.key}
                  className="px-4 sm:px-5 py-3.5 flex items-center gap-3 sm:gap-4 hover:bg-slate-50/70 transition"
                >
                  <span
                    className={`w-7 h-7 rounded-lg border text-xs font-extrabold font-mono flex items-center justify-center shrink-0 ${rankBadgeClass}`}
                  >
                    #{rank}
                  </span>

                  <div className="w-11 h-11 rounded-lg bg-slate-100 border border-slate-200/80 overflow-hidden shrink-0 flex items-center justify-center">
                    {item.image ? (
                      <img
                        src={item.image}
                        alt={item.name}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <i className="fa-solid fa-box text-slate-400 text-sm"></i>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                          {item.name}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500">
                          <span className="font-semibold text-slate-700">
                            <span className="font-mono">{item.unitsSold}</span>{' '}
                            {item.unitsSold === 1 ? 'unit sold' : 'units sold'}
                          </span>
                          <span>·</span>
                          <span>
                            {item.orderCount} {item.orderCount === 1 ? 'order' : 'orders'}
                          </span>
                          {item.avgRating !== null && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#388E3C] text-white text-[10px] font-bold">
                                <span>{item.avgRating.toFixed(1)}</span>
                                <i className="fa-solid fa-star text-[8px]"></i>
                              </span>
                            </>
                          )}
                          {item.liveProduct && (
                            <>
                              <span>·</span>
                              <span
                                className={
                                  item.liveProduct.stock === 0
                                    ? 'text-rose-600 font-semibold'
                                    : item.liveProduct.stock <= 5
                                    ? 'text-amber-700 font-semibold'
                                    : 'text-slate-500'
                                }
                              >
                                {item.liveProduct.stock === 0
                                  ? 'Out of stock'
                                  : `${item.liveProduct.stock} in stock`}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0 flex items-center gap-2.5">
                        <div>
                          <p className="text-xs sm:text-sm font-extrabold text-slate-900 font-mono tabular-nums">
                            {formatINR(item.revenue)}
                          </p>
                          <p className="text-[10px] text-slate-400">Revenue</p>
                        </div>
                        {item.liveProduct && onEditProduct && (
                          <button
                            type="button"
                            onClick={() => onEditProduct(item.liveProduct!)}
                            aria-label={`Edit ${item.name}`}
                            className="w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-[#2874F0] hover:border-[#2874F0]/40 transition flex items-center justify-center shrink-0"
                          >
                            <i className="fa-solid fa-pen text-[11px]"></i>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#2874F0] transition-all duration-300"
                        style={{ width: `${sharePct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
