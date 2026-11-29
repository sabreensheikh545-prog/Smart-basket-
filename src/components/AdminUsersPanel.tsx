import React, { useEffect, useMemo, useState } from 'react';
import {
  Order,
  User,
  formatINR,
  getOrderStatusLabel,
  isOnlinePaidOrder,
  isUserAccountSuspended,
} from '../types';

const USERS_PAGE_SIZE = 12;

const SUSPEND_REASON_PRESETS = [
  'Repeated COD order refusal / fake orders',
  'Suspected payment or promo abuse',
  'Abusive conduct toward delivery partner or seller',
  'Account security review requested',
];

const REACTIVATE_REASON_PRESETS = [
  'Issue resolved and verified by Master Admin',
  'Customer identity confirmed — restriction lifted',
  'Temporary hold completed',
];

interface Props {
  users: User[];
  orders: Order[];
  onToggleUserBlock: (user: User, reason: string) => void | Promise<void>;
  onDeleteUser: (user: User) => void;
  onOpenOrder?: (orderId: number) => void;
}

interface EnrichedCustomerRow {
  user: User;
  customerOrders: Order[];
  orderCount: number;
  totalSpent: number;
  lastOrderDate?: string;
}

export const AdminUsersPanel: React.FC<Props> = ({
  users,
  orders,
  onToggleUserBlock,
  onDeleteUser,
  onOpenOrder,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'blocked'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(USERS_PAGE_SIZE);

  // Order History Modal state
  const [historyRow, setHistoryRow] = useState<EnrichedCustomerRow | null>(null);

  // Suspend / Reactivate Modal state
  const [statusActionUser, setStatusActionUser] = useState<User | null>(null);
  const [statusReasonDraft, setStatusReasonDraft] = useState('');
  const [statusActionError, setStatusActionError] = useState('');
  const [statusActionBusy, setStatusActionBusy] = useState(false);

  useEffect(() => {
    setPage(1);
    setPageSize(USERS_PAGE_SIZE);
  }, [searchTerm, statusFilter]);

  const enrichedCustomers = useMemo<EnrichedCustomerRow[]>(() => {
    // Merge registered Firestore/local users with any customer found in orders
    const byKey = new Map<string, User>();
    const normalizeKey = (uid?: string, email?: string, numericId?: number) => {
      if (uid && uid.trim()) return `uid:${uid.trim().toLowerCase()}`;
      if (email && email.trim()) return `email:${email.trim().toLowerCase()}`;
      return `id:${numericId || 0}`;
    };

    users.forEach((u) => {
      const k = normalizeKey(u.uid || u.docId, u.email, u.id);
      byKey.set(k, u);
    });

    orders.forEach((ord) => {
      const emailLower = (ord.email || '').trim().toLowerCase();
      const matched = Array.from(byKey.values()).find(
        (u) =>
          (ord.userId && (u.uid === ord.userId || u.docId === ord.userId || String(u.id) === ord.userId)) ||
          (emailLower && (u.email || '').trim().toLowerCase() === emailLower) ||
          (ord.user_id && u.id === ord.user_id)
      );
      if (!matched) {
        const synthKey = normalizeKey(ord.userId, ord.email, ord.user_id);
        if (!byKey.has(synthKey)) {
          byKey.set(synthKey, {
            id: ord.user_id || ord.id,
            uid: ord.userId,
            docId: ord.userId,
            name: ord.name || 'Customer',
            email: emailLower,
            phone: ord.phone || '',
            address: ord.address || '',
            status: 'active',
            created_at: ord.created_at,
            role: 'customer',
          });
        }
      }
    });

    return Array.from(byKey.values())
      .map((u) => {
        const emailLower = (u.email || '').trim().toLowerCase();
        const matchingOrders = orders
          .filter(
            (o) =>
              (o.userId && (o.userId === u.uid || o.userId === u.docId || o.userId === String(u.id))) ||
              (emailLower && (o.email || '').trim().toLowerCase() === emailLower) ||
              (u.id && o.user_id === u.id)
          )
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        const totalSpent = matchingOrders
          .filter((o) => o.status !== 'Cancelled' && o.status !== 'Refunded')
          .reduce((sum, o) => sum + Number(o.total_amount ?? o.total ?? 0), 0);

        return {
          user: u,
          customerOrders: matchingOrders,
          orderCount: matchingOrders.length,
          totalSpent,
          lastOrderDate: matchingOrders[0]?.created_at,
        };
      })
      .sort((a, b) => {
        if (b.orderCount !== a.orderCount) return b.orderCount - a.orderCount;
        return new Date(b.user.created_at).getTime() - new Date(a.user.created_at).getTime();
      });
  }, [users, orders]);

  const activeCount = enrichedCustomers.filter((r) => !isUserAccountSuspended(r.user)).length;
  const suspendedCount = enrichedCustomers.filter((r) => isUserAccountSuspended(r.user)).length;

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enrichedCustomers.filter(({ user }) => {
      const suspended = isUserAccountSuspended(user);
      if (statusFilter === 'active' && suspended) return false;
      if (statusFilter === 'blocked' && !suspended) return false;
      if (!q) return true;
      return (
        user.name.toLowerCase().includes(q) ||
        (user.email || '').toLowerCase().includes(q) ||
        (user.phone || '').toLowerCase().includes(q) ||
        (user.suspensionReason || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedCustomers, searchTerm, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const paginatedRows = filteredRows.slice(startIdx, startIdx + pageSize);

  const openStatusActionModal = (user: User) => {
    setStatusActionUser(user);
    setStatusReasonDraft('');
    setStatusActionError('');
  };

  const submitStatusAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusActionUser || statusActionBusy) return;
    const cleanReason = statusReasonDraft.trim();
    if (cleanReason.length < 3) {
      setStatusActionError('Please enter a mandatory reason (at least 3 characters).');
      return;
    }
    setStatusActionError('');
    setStatusActionBusy(true);
    try {
      await onToggleUserBlock(statusActionUser, cleanReason);
      setStatusActionUser(null);
      setStatusReasonDraft('');
    } finally {
      setStatusActionBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Metrics */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">
            Users Management
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {enrichedCustomers.length} Customers · {activeCount} Active · {suspendedCount} Suspended
          </p>
        </div>

        {/* Status Segmented Control */}
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-white border border-slate-200 self-start sm:self-auto max-w-full overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: `All (${enrichedCustomers.length})` },
              { id: 'active', label: `Active (${activeCount})` },
              { id: 'blocked', label: `Suspended (${suspendedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-bold transition whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-[#2874F0] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Search Input */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-3">
        <div className="relative flex items-center">
          <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3.5 pointer-events-none"></i>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search customers by name, email, phone, or suspension reason..."
            className="w-full h-10 pl-9 pr-9 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#2874F0] focus:outline-none"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Clear search"
              className="absolute right-2.5 text-slate-400 hover:text-slate-700"
            >
              <i className="fa-solid fa-xmark text-xs"></i>
            </button>
          )}
        </div>
      </div>

      {/* Customer Directory Table / Mobile Cards */}
      {filteredRows.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200/80 p-10 text-center space-y-1.5">
          <i className="fa-solid fa-users-slash text-2xl text-slate-300"></i>
          <p className="text-sm font-bold text-slate-700">No matching customers found</p>
          <p className="text-xs text-slate-500">
            {searchTerm ? 'Try a different name, email, or mobile number.' : 'Registered customers will appear here automatically.'}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
          {/* Desktop Table Header */}
          <div className="hidden md:grid md:grid-cols-12 gap-3 px-4 py-3 bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            <div className="col-span-3">Customer</div>
            <div className="col-span-3">Contact</div>
            <div className="col-span-2 text-center">Orders &amp; Spend</div>
            <div className="col-span-4 text-right">Status &amp; Controls</div>
          </div>

          <div className="divide-y divide-slate-100">
            {paginatedRows.map((row) => {
              const { user, orderCount, totalSpent } = row;
              const isSuspended = isUserAccountSuspended(user);
              const initials = (user.name || 'C')
                .split(' ')
                .map((w) => w[0])
                .join('')
                .slice(0, 2)
                .toUpperCase();

              return (
                <div
                  key={user.docId || user.uid || user.email || user.id}
                  className={`p-4 md:grid md:grid-cols-12 md:items-center gap-3 transition ${
                    isSuspended ? 'bg-rose-50/40' : 'hover:bg-slate-50/70'
                  }`}
                >
                  {/* Name & Suspension Reason */}
                  <div className="md:col-span-3 flex items-start gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-lg font-extrabold text-xs flex items-center justify-center shrink-0 mt-0.5 ${
                        isSuspended
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-blue-50 text-[#2874F0]'
                      }`}
                    >
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-bold text-slate-900 truncate">{user.name}</p>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase whitespace-nowrap ${
                            isSuspended
                              ? 'bg-rose-100 text-rose-700 border border-rose-200'
                              : 'bg-emerald-50 text-[#2E7D32] border border-emerald-200'
                          }`}
                        >
                          {isSuspended ? 'Suspended' : 'Active'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                        Joined{' '}
                        {new Date(user.created_at).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </p>
                      {isSuspended && user.suspensionReason && (
                        <p className="mt-1 text-[11px] font-medium text-rose-700 bg-rose-100/70 border border-rose-200 rounded px-2 py-0.5 line-clamp-2">
                          <i className="fa-solid fa-ban mr-1 text-[10px]"></i>
                          {user.suspensionReason}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Contact (Email & Phone) */}
                  <div className="md:col-span-3 mt-2 md:mt-0 min-w-0 space-y-0.5">
                    <p className="text-xs font-medium text-slate-700 break-all">
                      <span className="md:hidden text-[10px] font-bold uppercase text-slate-400 mr-1.5">
                        Email:
                      </span>
                      {user.email || '—'}
                    </p>
                    <p className="text-xs font-mono text-slate-600 tabular-nums">
                      <span className="md:hidden text-[10px] font-bold uppercase text-slate-400 mr-1.5">
                        Phone:
                      </span>
                      {user.phone ? `+91 ${user.phone}` : '—'}
                    </p>
                  </div>

                  {/* Orders & Spend */}
                  <div className="md:col-span-2 mt-2 md:mt-0 md:text-center">
                    <div className="inline-flex md:flex md:flex-col items-baseline md:items-center gap-2 md:gap-0.5">
                      <span className="text-sm font-extrabold text-slate-900 font-mono tabular-nums">
                        {orderCount} order{orderCount === 1 ? '' : 's'}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500 font-mono tabular-nums">
                        {formatINR(totalSpent)} spent
                      </span>
                    </div>
                  </div>

                  {/* Actions: Order History + Suspend/Reactivate + Delete */}
                  <div className="md:col-span-4 mt-3 md:mt-0 flex flex-wrap items-center justify-start md:justify-end gap-2 pt-2.5 md:pt-0 border-t md:border-t-0 border-slate-100">
                    <button
                      type="button"
                      onClick={() => setHistoryRow(row)}
                      className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2874F0] text-xs font-bold transition whitespace-nowrap inline-flex items-center gap-1.5"
                    >
                      <i className="fa-solid fa-clock-rotate-left text-[11px]"></i>
                      <span>Order History ({orderCount})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openStatusActionModal(user)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap inline-flex items-center gap-1.5 ${
                        isSuspended
                          ? 'bg-emerald-50 hover:bg-emerald-100 text-[#2E7D32] border border-emerald-200'
                          : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                      }`}
                    >
                      <i
                        className={`fa-solid ${
                          isSuspended ? 'fa-user-check' : 'fa-user-slash'
                        } text-[11px]`}
                      ></i>
                      <span>{isSuspended ? 'Reactivate' : 'Suspend'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteUser(user)}
                      aria-label={`Delete ${user.name}`}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 text-xs font-semibold transition whitespace-nowrap"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {filteredRows.length > USERS_PAGE_SIZE && (
            <div className="px-4 py-3 bg-slate-50/80 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-600 font-medium tabular-nums">
                Showing {startIdx + 1}–{Math.min(startIdx + pageSize, filteredRows.length)} of{' '}
                {filteredRows.length} users
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {startIdx + pageSize < filteredRows.length && (
                  <button
                    type="button"
                    onClick={() => setPageSize((s) => s + USERS_PAGE_SIZE)}
                    className="px-3 py-1.5 rounded-lg bg-blue-50 text-[#2874F0] hover:bg-blue-100 font-bold transition"
                  >
                    Load More (+{USERS_PAGE_SIZE})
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

      {/* Customer Order History Modal */}
      {historyRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/80">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-slate-900 truncate">
                  Order History — {historyRow.user.name}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 truncate tabular-nums">
                  {historyRow.user.email || historyRow.user.phone || 'Customer'} ·{' '}
                  {historyRow.orderCount} order{historyRow.orderCount === 1 ? '' : 's'} ·{' '}
                  {formatINR(historyRow.totalSpent)} net spend
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryRow(null)}
                aria-label="Close order history"
                className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-200/70 flex items-center justify-center shrink-0"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3">
              {historyRow.customerOrders.length === 0 ? (
                <div className="py-10 text-center space-y-1.5">
                  <i className="fa-solid fa-bag-shopping text-2xl text-slate-300"></i>
                  <p className="text-sm font-bold text-slate-700">No orders placed yet</p>
                  <p className="text-xs text-slate-500">
                    Orders placed by this customer will appear here in real time.
                  </p>
                </div>
              ) : (
                historyRow.customerOrders.map((ord) => {
                  const isPaidOnline = isOnlinePaidOrder(ord);
                  const statusLabel = getOrderStatusLabel(ord.status);
                  const statusBadge =
                    ord.status === 'Delivered'
                      ? 'bg-emerald-50 text-[#2E7D32] border-emerald-200'
                      : ord.status === 'Cancelled' || ord.status === 'Refunded'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-blue-50 text-[#2874F0] border-blue-200';
                  return (
                    <div
                      key={ord.docId || ord.id}
                      className="rounded-xl border border-slate-200 p-3.5 hover:border-[#2874F0]/50 transition space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-extrabold text-slate-900">
                            Order #{ord.id}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-extrabold uppercase ${statusBadge}`}
                          >
                            {statusLabel}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                            {isPaidOnline ? 'Prepaid (Online)' : 'Cash on Delivery'}
                          </span>
                        </div>
                        <span className="font-mono text-sm font-extrabold text-slate-900 tabular-nums">
                          {formatINR(ord.total_amount ?? ord.total ?? 0)}
                        </span>
                      </div>

                      <p className="text-[11px] text-slate-500 tabular-nums">
                        Placed{' '}
                        {new Date(ord.created_at).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {ord.pincode ? ` · PIN ${ord.pincode}` : ''}
                      </p>

                      <div className="text-xs text-slate-700 bg-slate-50 rounded-lg px-3 py-2 space-y-1">
                        {(ord.items || []).map((it, idx) => (
                          <div key={`${ord.id}-${idx}`} className="flex items-center justify-between gap-2">
                            <span className="truncate">
                              {it.product_name} × {it.quantity}
                            </span>
                            <span className="font-mono text-[11px] font-bold text-slate-800 shrink-0 tabular-nums">
                              {formatINR(Number(it.price) * Number(it.quantity))}
                            </span>
                          </div>
                        ))}
                      </div>

                      {onOpenOrder && (
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setHistoryRow(null);
                              onOpenOrder(ord.id);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] transition"
                          >
                            Inspect Full Order <i className="fa-solid fa-arrow-right ml-1"></i>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Suspend / Reactivate Account Modal (Mandatory Reason) */}
      {statusActionUser && (() => {
        const currentlySuspended = isUserAccountSuspended(statusActionUser);
        const presets = currentlySuspended ? REACTIVATE_REASON_PRESETS : SUSPEND_REASON_PRESETS;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
            <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    {currentlySuspended ? 'Reactivate Customer Account' : 'Suspend Customer Account'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {statusActionUser.name} ({statusActionUser.email || statusActionUser.phone || 'Customer'})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStatusActionUser(null)}
                  aria-label="Close modal"
                  className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center"
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>

              <form onSubmit={submitStatusAction} className="p-5 space-y-4">
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                    currentlySuspended
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {currentlySuspended
                    ? 'Reactivating this account immediately restores their ability to place new orders on Smart Basket.'
                    : 'Suspending this account immediately blocks them from placing any new COD or online orders (enforced in Checkout and Firestore Rules).'}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Mandatory Reason <span className="text-rose-600">*</span>
                  </label>
                  <textarea
                    rows={3}
                    value={statusReasonDraft}
                    onChange={(e) => {
                      setStatusReasonDraft(e.target.value);
                      if (statusActionError) setStatusActionError('');
                    }}
                    required
                    minLength={3}
                    placeholder={
                      currentlySuspended
                        ? 'Explain why this customer account is being reactivated...'
                        : 'Explain why this customer account is being suspended...'
                    }
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                  {statusActionError && (
                    <p className="mt-1 text-xs font-semibold text-rose-600">{statusActionError}</p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {presets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setStatusReasonDraft(preset);
                          setStatusActionError('');
                        }}
                        className="px-2 py-1 rounded-md bg-slate-100 hover:bg-blue-50 hover:text-[#2874F0] text-[11px] font-medium text-slate-600 transition text-left"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {statusActionUser.statusHistory && statusActionUser.statusHistory.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-1.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Account Status History ({statusActionUser.statusHistory.length})
                    </p>
                    <div className="max-h-28 overflow-y-auto space-y-1.5">
                      {[...statusActionUser.statusHistory].reverse().map((entry, idx) => (
                        <div
                          key={`${entry.timestamp}-${idx}`}
                          className="text-[11px] bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`font-extrabold uppercase ${
                                entry.status === 'active' ? 'text-[#2E7D32]' : 'text-rose-700'
                              }`}
                            >
                              {entry.status === 'active' ? 'Reactivated' : 'Suspended'}
                            </span>
                            <span className="text-[10px] text-slate-400 tabular-nums">
                              {new Date(entry.timestamp).toLocaleString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <p className="text-slate-700 mt-0.5">{entry.reason}</p>
                          <p className="text-[10px] text-slate-400">By {entry.actor}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setStatusActionUser(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={statusActionBusy}
                    className={`px-4 py-2 rounded-xl text-white text-xs font-extrabold transition disabled:opacity-50 ${
                      currentlySuspended
                        ? 'bg-[#2E7D32] hover:bg-emerald-800'
                        : 'bg-rose-600 hover:bg-rose-700'
                    }`}
                  >
                    {statusActionBusy
                      ? 'Saving...'
                      : currentlySuspended
                      ? 'Confirm Reactivation'
                      : 'Confirm Suspension'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

