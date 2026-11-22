import React from 'react';
import {
  Category,
  Product,
  ProductReview,
  formatINR,
  getDiscountPercent,
  getEffectiveMrp,
} from '../types';

interface Props {
  open: boolean;
  products: Product[];
  categories: Category[];
  productReviewStats: Map<number, { avg: number; count: number; items: ProductReview[] }>;
  onClose: () => void;
  onRemove: (productId: number) => void;
  onClearAll: () => void;
  onAddToCart: (product: Product) => void;
  onOpenProduct: (product: Product) => void;
}

export const CompareProductsModal: React.FC<Props> = ({
  open,
  products,
  categories,
  productReviewStats,
  onClose,
  onRemove,
  onClearAll,
  onAddToCart,
  onOpenProduct,
}) => {
  if (!open) return null;

  const getCategoryName = (catId: number) =>
    categories.find((c) => c.id === catId)?.name || 'General';

  return (
    <div
      className="fixed inset-0 z-[105] bg-slate-950/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <i className="fa-solid fa-code-compare text-[#2874F0]"></i>
              <span>Compare Products</span>
              <span className="text-xs font-bold text-slate-500 tabular-nums">
                ({products.length}/4)
              </span>
            </h2>
            <p className="text-[11px] text-slate-500">
              Side-by-side comparison of price, ratings, seller, stock &amp; specifications
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {products.length > 0 && (
              <button
                type="button"
                onClick={onClearAll}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-rose-600 hover:bg-rose-50 transition"
              >
                Clear All
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close comparison"
              className="w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 flex items-center justify-center"
            >
              <i className="fa-solid fa-xmark text-sm"></i>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto p-4 sm:p-5">
          {products.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 mx-auto flex items-center justify-center">
                <i className="fa-solid fa-code-compare text-lg"></i>
              </div>
              <p className="text-sm font-bold text-slate-800">No products selected to compare</p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Tap the Compare button on any product card to inspect price, seller, rating, and specs side by side.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 align-top">
                    <th className="w-32 sm:w-40 py-3 pr-3 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                      Product
                    </th>
                    {products.map((prod) => (
                      <th key={prod.docId || prod.id} className="p-2.5 min-w-[175px] align-top">
                        <div className="relative rounded-xl border border-slate-200 p-2.5 bg-slate-50/40 space-y-2">
                          <button
                            type="button"
                            onClick={() => onRemove(prod.id)}
                            aria-label={`Remove ${prod.name}`}
                            className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-rose-600 flex items-center justify-center text-[10px]"
                          >
                            <i className="fa-solid fa-xmark"></i>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenProduct(prod);
                            }}
                            className="block w-full text-left space-y-2 group"
                          >
                            <div className="aspect-square w-full max-w-[120px] mx-auto rounded-lg bg-white p-1.5 overflow-hidden border border-slate-100">
                              <img
                                src={prod.image}
                                alt={prod.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-contain group-hover:scale-105 transition"
                              />
                            </div>
                            <p className="text-xs font-bold text-slate-900 line-clamp-2 leading-snug group-hover:text-[#2874F0]">
                              {prod.name}
                            </p>
                          </button>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {/* Selling Price & Discount */}
                  <tr>
                    <td className="py-3 pr-3 font-bold text-slate-500">Price &amp; Discount</td>
                    {products.map((prod) => {
                      const mrp = getEffectiveMrp(prod.price, prod.mrp);
                      const discount = getDiscountPercent(prod.price, mrp);
                      return (
                        <td key={`price-${prod.id}`} className="p-2.5 align-top">
                          <div className="flex flex-wrap items-baseline gap-x-1.5">
                            <span className="text-sm font-extrabold text-slate-900 font-mono tabular-nums">
                              {formatINR(prod.price)}
                            </span>
                            {mrp > prod.price && (
                              <span className="text-[11px] text-slate-400 line-through font-mono tabular-nums">
                                {formatINR(mrp)}
                              </span>
                            )}
                          </div>
                          {discount > 0 ? (
                            <span className="text-[11px] font-extrabold text-[#2E7D32] tabular-nums">
                              {discount}% off
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">Best Price</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {/* Rating */}
                  <tr>
                    <td className="py-3 pr-3 font-bold text-slate-500">Customer Rating</td>
                    {products.map((prod) => {
                      const stats = productReviewStats.get(prod.id);
                      const avg = stats && stats.count > 0 ? stats.avg : Number(prod.rating || 0);
                      const count = stats ? stats.count : Number(prod.reviews || 0);
                      return (
                        <td key={`rate-${prod.id}`} className="p-2.5 align-top">
                          {count > 0 && avg > 0 ? (
                            <div className="flex items-center gap-1.5">
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-[#388E3C] text-white text-[11px] font-bold tabular-nums">
                                {avg.toFixed(1)}
                                <i className="fa-solid fa-star text-[8px]"></i>
                              </span>
                              <span className="text-[11px] text-slate-500 tabular-nums">
                                ({count.toLocaleString('en-IN')})
                              </span>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">No ratings yet</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {/* Brand / Category */}
                  <tr>
                    <td className="py-3 pr-3 font-bold text-slate-500">Category / Brand</td>
                    {products.map((prod) => (
                      <td key={`cat-${prod.id}`} className="p-2.5 align-top text-slate-800 font-semibold">
                        <p>{getCategoryName(prod.cat_id)}</p>
                        <p className="text-[11px] font-normal text-slate-500 mt-0.5">
                          {prod.sellerName || prod.name.split(' ').slice(0, 2).join(' ')}
                        </p>
                      </td>
                    ))}
                  </tr>

                  {/* Seller */}
                  <tr>
                    <td className="py-3 pr-3 font-bold text-slate-500">Seller</td>
                    {products.map((prod) => (
                      <td key={`seller-${prod.id}`} className="p-2.5 align-top">
                        <span className="font-bold text-[#2874F0]">
                          {prod.sellerName?.trim() || 'Smart Basket Assured'}
                        </span>
                      </td>
                    ))}
                  </tr>

                  {/* Availability */}
                  <tr>
                    <td className="py-3 pr-3 font-bold text-slate-500">Availability</td>
                    {products.map((prod) => (
                      <td key={`stock-${prod.id}`} className="p-2.5 align-top">
                        {prod.stock <= 0 ? (
                          <span className="font-bold text-rose-600">Out of Stock</span>
                        ) : prod.stock <= 5 ? (
                          <span className="font-bold text-amber-600 tabular-nums">
                            Only {prod.stock} left
                          </span>
                        ) : (
                          <span className="font-bold text-[#2E7D32] tabular-nums">
                            In Stock ({prod.stock})
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>

                  {/* Variants */}
                  <tr>
                    <td className="py-3 pr-3 font-bold text-slate-500">Variants</td>
                    {products.map((prod) => (
                      <td key={`var-${prod.id}`} className="p-2.5 align-top text-slate-700">
                        {prod.variants && prod.variants.length > 0 ? (
                          <div className="space-y-1">
                            {prod.variants.map((v) => (
                              <p key={v.label} className="text-[11px]">
                                <strong className="text-slate-900">{v.label}:</strong>{' '}
                                {v.options.join(', ')}
                              </p>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400">Standard</span>
                        )}
                      </td>
                    ))}
                  </tr>

                  {/* Key Specifications / Highlights */}
                  <tr>
                    <td className="py-3 pr-3 font-bold text-slate-500">Specifications</td>
                    {products.map((prod) => {
                      const bullets =
                        prod.highlights && prod.highlights.length > 0
                          ? prod.highlights.slice(0, 4)
                          : prod.description
                              .split(/[.,;\n]/)
                              .map((s) => s.trim())
                              .filter((s) => s.length > 5)
                              .slice(0, 3);
                      return (
                        <td key={`spec-${prod.id}`} className="p-2.5 align-top">
                          {bullets.length > 0 ? (
                            <ul className="space-y-1 text-[11px] text-slate-600">
                              {bullets.map((b, i) => (
                                <li key={i} className="flex items-start gap-1.5">
                                  <span className="text-[#2874F0] font-bold">•</span>
                                  <span>{b}</span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              7-Day Replacement · GST Invoice
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {/* Actions */}
                  <tr>
                    <td className="py-3 pr-3 font-bold text-slate-500">Action</td>
                    {products.map((prod) => (
                      <td key={`act-${prod.id}`} className="p-2.5 align-top">
                        <div className="flex flex-col gap-1.5">
                          <button
                            type="button"
                            disabled={prod.stock <= 0}
                            onClick={() => onAddToCart(prod)}
                            className="w-full py-2 rounded-lg bg-[#FFC200] hover:bg-[#f2b800] text-slate-950 text-xs font-extrabold disabled:opacity-45 transition"
                          >
                            {prod.stock <= 0 ? 'Out of Stock' : 'Add to Cart'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenProduct(prod);
                            }}
                            className="w-full py-1.5 rounded-lg border border-slate-200 text-[#2874F0] hover:bg-blue-50 text-[11px] font-bold transition"
                          >
                            View Details
                          </button>
                        </div>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
