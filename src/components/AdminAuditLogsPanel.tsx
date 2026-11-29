import React, { useEffect, useMemo, useState } from 'react';
import { AdminAuditAction, AdminAuditCategory, AdminAuditLog } from '../types';

interface Props {
  logs: AdminAuditLog[];
  masterAdminEmail: string;
}

const ACTION_META: Record<
  AdminAuditAction,
  { label: string; icon: string; badgeClass: string }
> = {
  seller_approved: {
    label: 'Seller Approved',
    icon: 'fa-store',
    badgeClass: 'bg-emerald-50 text-[#2E7D32] border-emerald-200',
  },
  seller_reactivated: {
    label: 'Seller Reactivated',
    icon: 'fa-rotate-right',
    badgeClass: 'bg-emerald-50 text-[#2E7D32] border-emerald-200',
  },
  seller_rejected: {
    label: 'Seller Rejected',
    icon: 'fa-store-slash',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  seller_suspended: {
    label: 'Seller Suspended',
    icon: 'fa-ban',
    badgeClass: 'bg-slate-900 text-white border-slate-800',
  },
  payout_approved: {
    label: 'Payout Approved',
    icon: 'fa-money-bill-transfer',
    badgeClass: 'bg-emerald-50 text-[#1B5E20] border-emerald-300',
  },
  payout_rejected: {
    label: 'Payout Rejected',
    icon: 'fa-circle-xmark',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  order_cancelled: {
    label: 'Order Cancelled',
    icon: 'fa-ban',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  order_refunded: {
    label: 'Order Refunded',
    icon: 'fa-rotate-left',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  store_settings_updated: {
    label: 'Store Settings Updated',
    icon: 'fa-sliders',
    badgeClass: 'bg-blue-50 text-[#2874F0] border-blue-200',
  },
  checkout_settings_updated: {
    label: 'Checkout Settings Updated',
    icon: 'fa-credit-card',
    badgeClass: 'bg-blue-50 text-[#2874F0] border-blue-200',
  },
  promo_code_created: {
    label: 'Promo Code Created',
    icon: 'fa-ticket',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  promo_code_updated: {
    label: 'Promo Code Updated',
    icon: 'fa-pen-to-square',
    badgeClass: 'bg-blue-50 text-[#2874F0] border-blue-200',
  },
  promo_code_deleted: {
    label: 'Promo Code Deleted',
    icon: 'fa-trash',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  admin_role_updated: {
    label: 'Admin Access Updated',
    icon: 'fa-user-shield',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  security_updated: {
    label: 'Security Updated',
    icon: 'fa-shield-halved',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
  },
  banner_updated: {
    label: 'Banner Updated',
    icon: 'fa-images',
    badgeClass: 'bg-blue-50 text-[#2874F0] border-blue-200',
  },
  broadcast_sent: {
    label: 'Broadcast Sent',
    icon: 'fa-bullhorn',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  commission_updated: {
    label: 'Commission Updated',
    icon: 'fa-percent',
    badgeClass: 'bg-emerald-50 text-[#2E7D32] border-emerald-200',
  },
  dispute_investigated: {
    label: 'Dispute Investigated',
    icon: 'fa-gavel',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  delivery_booked: {
    label: 'Delivery Booked',
    icon: 'fa-truck-fast',
    badgeClass: 'bg-blue-50 text-[#2874F0] border-blue-200',
  },
  delivery_failed_logged: {
    label: 'Delivery Failure Logged',
    icon: 'fa-triangle-exclamation',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  delivery_reattempt_arranged: {
    label: 'Re-Attempt Arranged',
    icon: 'fa-rotate-right',
    badgeClass: 'bg-emerald-50 text-[#2E7D32] border-emerald-200',
  },
  logistics_provider_updated: {
    label: 'Logistics Config Updated',
    icon: 'fa-sliders',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
  },
  product_approved: {
    label: 'Product Approved',
    icon: 'fa-circle-check',
    badgeClass: 'bg-emerald-50 text-[#2E7D32] border-emerald-200',
  },
  product_rejected: {
    label: 'Product Rejected',
    icon: 'fa-circle-xmark',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  category_updated: {
    label: 'Category Updated',
    icon: 'fa-layer-group',
    badgeClass: 'bg-blue-50 text-[#2874F0] border-blue-200',
  },
  user_suspended: {
    label: 'Customer Suspended',
    icon: 'fa-user-slash',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  user_reactivated: {
    label: 'Customer Reactivated',
    icon: 'fa-user-check',
    badgeClass: 'bg-emerald-50 text-[#2E7D32] border-emerald-200',
  },
  support_ticket_updated: {
    label: 'Support Ticket Updated',
    icon: 'fa-headset',
    badgeClass: 'bg-blue-50 text-[#2874F0] border-blue-200',
  },
  product_featured_updated: {
    label: 'Featured Status Updated',
    icon: 'fa-star',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  product_visibility_updated: {
    label: 'Product Visibility Updated',
    icon: 'fa-eye',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  brand_updated: {
    label: 'Brand Catalog Updated',
    icon: 'fa-tag',
    badgeClass: 'bg-blue-50 text-[#2874F0] border-blue-200',
  },
};

const PAGE_SIZE = 15;

export const AdminAuditLogsPanel: React.FC<Props> = ({ logs, masterAdminEmail }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | AdminAuditCategory>('all');
  const [page, setPage] = useState(1);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  useEffect(() => {
    setPage(1);
    setVisibleLimit(PAGE_SIZE);
  }, [searchTerm, categoryFilter]);

  const filteredLogs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return logs.filter((log) => {
      if (categoryFilter !== 'all' && log.category !== categoryFilter) return false;
      if (!q) return true;
      const metaLabel = ACTION_META[log.action]?.label.toLowerCase() || '';
      return (
        log.adminEmail.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        metaLabel.includes(q) ||
        (log.targetId || '').toLowerCase().includes(q)
      );
    });
  }, [logs, searchTerm, categoryFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / visibleLimit));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * visibleLimit;
  const pageLogs = filteredLogs.slice(startIdx, startIdx + visibleLimit);

  const categoryCounts = useMemo(
    () => ({
      all: logs.length,
      seller: logs.filter((l) => l.category === 'seller').length,
      payout: logs.filter((l) => l.category === 'payout').length,
      order: logs.filter((l) => l.category === 'order').length,
      settings: logs.filter((l) => l.category === 'settings').length,
      promo: logs.filter((l) => l.category === 'promo').length,
      security: logs.filter((l) => l.category === 'security').length,
    }),
    [logs]
  );

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                Admin Activity Audit Logs
              </h2>
              <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[#2E7D32] text-[10px] font-extrabold uppercase">
                Immutable Firestore Trail
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Automatically logs Seller approvals/rejections, Payout approvals, Order cancellations/refunds, Store Settings updates, and Promo Code changes to{' '}
              <span className="font-mono font-semibold text-slate-700">admin_logs</span>. Strictly locked to{' '}
              <span className="font-mono font-semibold text-slate-700">{masterAdminEmail}</span> &amp; verified admins.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-extrabold tabular-nums">
            {filteredLogs.length} / {logs.length} Events
          </span>
        </div>

        {/* Search & Category Filter */}
        <div className="space-y-3">
          <div className="relative flex items-center">
            <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3.5 pointer-events-none"></i>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search audit logs by admin email, action, order ID, seller, or promo code..."
              className="w-full h-10 pl-9 pr-9 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#2874F0] focus:outline-none"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                aria-label="Clear audit log search"
                className="absolute right-2.5 text-slate-400 hover:text-slate-700"
              >
                <i className="fa-solid fa-xmark text-xs"></i>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All Activity', count: categoryCounts.all },
                { id: 'seller', label: 'Sellers', count: categoryCounts.seller },
                { id: 'payout', label: 'Payouts', count: categoryCounts.payout },
                { id: 'order', label: 'Orders', count: categoryCounts.order },
                { id: 'settings', label: 'Settings', count: categoryCounts.settings },
                { id: 'promo', label: 'Promos', count: categoryCounts.promo },
                { id: 'security', label: 'Security', count: categoryCounts.security },
              ] as { id: 'all' | AdminAuditCategory; label: string; count: number }[]
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition inline-flex items-center gap-1.5 ${
                  categoryFilter === cat.id
                    ? 'bg-[#2874F0] text-white border-[#2874F0]'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0]'
                }`}
              >
                <span>{cat.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded text-[10px] font-extrabold tabular-nums ${
                    categoryFilter === cat.id
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {cat.count}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Logs List / Table */}
        {filteredLogs.length === 0 ? (
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-8 text-center space-y-1.5">
            <i className="fa-solid fa-clipboard-list text-2xl text-slate-300"></i>
            <p className="text-sm font-bold text-slate-700">
              {logs.length === 0
                ? 'No admin activity logged yet'
                : 'No audit events match your filter'}
            </p>
            <p className="text-xs text-slate-500">
              {logs.length === 0
                ? 'Key actions like Seller approvals, Payout settlements, Order cancellations/refunds, Settings saves, and Promo creation appear here automatically.'
                : 'Try clearing the search query or switching to All Activity.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase">
                    <th className="py-2.5 px-3.5">Timestamp</th>
                    <th className="py-2.5 px-3.5">Action</th>
                    <th className="py-2.5 px-3.5">Admin Email</th>
                    <th className="py-2.5 px-3.5">Action Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageLogs.map((log) => {
                    const meta = ACTION_META[log.action] || {
                      label: log.action.replace(/_/g, ' '),
                      icon: 'fa-bolt',
                      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
                    };
                    return (
                      <tr key={log.docId || log.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-3.5 whitespace-nowrap text-[11px] font-mono text-slate-600 tabular-nums">
                          {new Date(log.timestamp).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10px] font-extrabold uppercase ${meta.badgeClass}`}
                          >
                            <i className={`fa-solid ${meta.icon} text-[10px]`}></i>
                            <span>{meta.label}</span>
                          </span>
                        </td>
                        <td className="py-3 px-3.5 whitespace-nowrap font-mono text-[11px] font-semibold text-slate-800">
                          {log.adminEmail}
                        </td>
                        <td className="py-3 px-3.5 text-slate-700 leading-relaxed">
                          <span>{log.summary}</span>
                          {log.targetId && (
                            <span className="ml-2 inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-mono text-[10px]">
                              Ref: {log.targetId}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden space-y-2.5">
              {pageLogs.map((log) => {
                const meta = ACTION_META[log.action] || {
                  label: log.action.replace(/_/g, ' '),
                  icon: 'fa-bolt',
                  badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
                };
                return (
                  <div
                    key={`mob-${log.docId || log.id}`}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10px] font-extrabold uppercase ${meta.badgeClass}`}
                      >
                        <i className={`fa-solid ${meta.icon} text-[10px]`}></i>
                        <span>{meta.label}</span>
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                        {new Date(log.timestamp).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-800 leading-relaxed">
                      {log.summary}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500 pt-1 border-t border-slate-200/70">
                      <span className="font-mono truncate">{log.adminEmail}</span>
                      {log.targetId && (
                        <span className="font-mono text-[10px] text-slate-400">
                          Ref: {log.targetId}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination & Load More Controls */}
            {filteredLogs.length > PAGE_SIZE && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                <p className="text-slate-500 font-medium tabular-nums">
                  Showing {startIdx + 1}–{Math.min(startIdx + visibleLimit, filteredLogs.length)} of{' '}
                  {filteredLogs.length} logs
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {startIdx + visibleLimit < filteredLogs.length && (
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                      className="px-3 py-1.5 rounded-lg bg-blue-50 text-[#2874F0] hover:bg-blue-100 font-bold transition"
                    >
                      Load More (+{PAGE_SIZE})
                    </button>
                  )}
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold disabled:opacity-45 hover:border-[#2874F0]"
                    >
                      Prev
                    </button>
                    <span className="px-2 font-mono text-[11px] font-bold text-slate-600 tabular-nums">
                      {safePage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold disabled:opacity-45 hover:border-[#2874F0]"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
