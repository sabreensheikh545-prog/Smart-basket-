import React, { useMemo, useState } from 'react';
import {
  Category,
  DEFAULT_SELLER_COMMISSION_PERCENT,
  SellerFinanceLedger,
  SellerProfile,
  StoreSettings,
  formatINR,
  getOrderStatusLabel,
  sanitizeCategoryCommissions,
  sanitizeCommissionPercent,
} from '../types';
import { exportSellerSettlementStatementCsv } from '../utils/csvExport';

interface SellerEarningsPanelProps {
  sellerProfile: SellerProfile;
  ledger: SellerFinanceLedger;
  categories: Category[];
  storeSettings: StoreSettings;
  payoutAmountDraft: string;
  onChangePayoutAmountDraft: (val: string) => void;
  onRequestPayout: (
    requestedAmount: number,
    maxWithdrawableBalance: number,
    effectiveCommissionPercent: number
  ) => void;
  onEditPayoutAccount: () => void;
  onOpenOrder?: (orderId: number) => void;
  showModal: (opts: {
    title: string;
    message: string;
    type?: 'info' | 'success' | 'error';
    onConfirm?: () => void;
    confirmText?: string;
  }) => void;
}

type LedgerFilterTab = 'all' | 'delivered' | 'adjustments' | 'settlements';

function formatLedgerDate(iso?: string): string {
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

export const SellerEarningsPanel: React.FC<SellerEarningsPanelProps> = ({
  sellerProfile,
  ledger,
  categories,
  storeSettings,
  payoutAmountDraft,
  onChangePayoutAmountDraft,
  onRequestPayout,
  onEditPayoutAccount,
  onOpenOrder,
  showModal,
}) => {
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilterTab>('all');

  const globalRate = sanitizeCommissionPercent(
    storeSettings.defaultSellerCommissionPercent,
    DEFAULT_SELLER_COMMISSION_PERCENT
  );
  const categoryRates = useMemo(
    () => sanitizeCategoryCommissions(storeSettings.categoryCommissions),
    [storeSettings.categoryCommissions]
  );

  const activeCategoryRateRows = useMemo(() => {
    const catNameById = new Map(categories.map((c) => [String(c.id), c.name]));
    return Object.entries(categoryRates).map(([key, rate]) => ({
      key,
      label: catNameById.get(key) || key,
      rate,
    }));
  }, [categories, categoryRates]);

  const deliveredRows = useMemo(
    () => ledger.orderRows.filter((r) => r.entryType === 'delivered_credit'),
    [ledger.orderRows]
  );
  const adjustmentRows = useMemo(
    () => ledger.orderRows.filter((r) => r.entryType === 'refund_adjustment'),
    [ledger.orderRows]
  );

  const effectiveRequestedAmount =
    payoutAmountDraft.trim() !== ''
      ? Number(payoutAmountDraft)
      : ledger.availableForSettlement;

  const handleDownloadStatement = () => {
    const res = exportSellerSettlementStatementCsv({
      seller: sellerProfile,
      ledger,
      storeSettings,
    });
    showModal({
      title: 'Settlement Statement Downloaded',
      message: `Exported ${res.filename} with ${res.rowCount} ledger record${
        res.rowCount === 1 ? '' : 's'
      } and complete commission & refund reconciliation.`,
      type: 'success',
    });
  };

  return (
    <div className="space-y-5">
      {/* Header & CSV Statement Download */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">
            Earnings &amp; Finance Ledger
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Live reconciliation from Firestore orders ·{' '}
            {ledger.deliveredOrderCount} delivered ·{' '}
            {ledger.adjustmentOrderCount} voided/refunded ·{' '}
            {ledger.inProgressOrderCount} in progress
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadStatement}
          className="min-h-[42px] px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 transition whitespace-nowrap shrink-0"
        >
          <i className="fa-solid fa-file-csv text-[#FFE500] text-sm"></i>
          <span>Download Settlement Statement (CSV)</span>
        </button>
      </div>

      {/* 6 Real-Time Financial Ledger Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <p className="text-xs font-semibold text-slate-500">Total Sales</p>
          <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
            {formatINR(ledger.totalSales)}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {ledger.totalOrderCount} unique order{ledger.totalOrderCount === 1 ? '' : 's'} ·{' '}
            In progress {formatINR(ledger.inProgressSales)}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <p className="text-xs font-semibold text-slate-500">
            Gross Earnings (Delivered)
          </p>
          <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
            {formatINR(ledger.grossDeliveredEarnings)}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            From {ledger.deliveredOrderCount} delivered order
            {ledger.deliveredOrderCount === 1 ? '' : 's'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-rose-200 p-4 space-y-1">
          <p className="text-xs font-semibold text-rose-700">
            Platform Commission Deducted
          </p>
          <p className="text-2xl font-extrabold text-rose-700 font-mono tabular-nums">
            −{formatINR(ledger.platformCommissionDeducted)}
          </p>
          <p className="text-[11px] text-rose-700/80 tabular-nums">
            Effective {ledger.effectiveCommissionPercent}% ·{' '}
            {ledger.hasCustomSellerCommission
              ? 'Custom store rate'
              : ledger.usesCategoryCommissions
              ? 'Category-wise rates'
              : `Global default (${globalRate}%)`}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-amber-200 p-4 space-y-1">
          <p className="text-xs font-semibold text-amber-900">
            Refund / Cancellation Adjustments
          </p>
          <p className="text-2xl font-extrabold text-amber-800 font-mono tabular-nums">
            −{formatINR(ledger.refundCancellationAdjustments)}
          </p>
          <p className="text-[11px] text-amber-800/90 tabular-nums">
            {ledger.cancelledOrderCount} cancelled · {ledger.refundedOrderCount} refunded/returned (deduplicated)
          </p>
        </div>

        <div className="bg-white rounded-xl border border-blue-200 p-4 space-y-1">
          <p className="text-xs font-semibold text-[#2874F0]">
            Pending Settlement (Delivered)
          </p>
          <p className="text-2xl font-extrabold text-[#2874F0] font-mono tabular-nums">
            {formatINR(ledger.pendingSettlementTotal)}
          </p>
          <p className="text-[11px] text-slate-600 tabular-nums">
            Available {formatINR(ledger.availableForSettlement)} · In review{' '}
            {formatINR(ledger.pendingRequestedSettlement)}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-emerald-200 p-4 space-y-1">
          <p className="text-xs font-semibold text-[#1B5E20]">
            Completed Settlements
          </p>
          <p className="text-2xl font-extrabold text-[#2E7D32] font-mono tabular-nums">
            {formatINR(ledger.completedSettlements)}
          </p>
          <p className="text-[11px] text-emerald-800">
            {sellerProfile.lastPayoutPaidAt
              ? `Last settled ${new Date(sellerProfile.lastPayoutPaidAt).toLocaleDateString('en-IN')}`
              : 'Settled payouts approved by Master Admin'}
          </p>
        </div>
      </div>

      {/* Read-Only Commission Rate Schedule (Locked to Master Admin) */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
            <i className="fa-solid fa-lock text-slate-500"></i>
            <span>Active Commission Schedule (Locked by Master Admin)</span>
          </div>
          <p className="text-xs text-slate-600">
            {ledger.hasCustomSellerCommission ? (
              <>
                Your store has a fixed custom rate of{' '}
                <strong className="font-mono text-slate-900">
                  {ledger.effectiveCommissionPercent}%
                </strong>{' '}
                applied to delivered orders.
              </>
            ) : activeCategoryRateRows.length > 0 ? (
              <>
                Global default:{' '}
                <strong className="font-mono text-slate-900">{globalRate}%</strong> · Category rates:{' '}
                {activeCategoryRateRows.map((row, idx) => (
                  <span key={row.key}>
                    {idx > 0 ? ' · ' : ''}
                    {row.label}{' '}
                    <strong className="font-mono text-slate-900">{row.rate}%</strong>
                  </span>
                ))}
              </>
            ) : (
              <>
                Global platform commission rate:{' '}
                <strong className="font-mono text-slate-900">{globalRate}%</strong> on delivered orders.
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs shrink-0">
          <span className="text-slate-500">Payout UPI/Bank:</span>
          <span className="font-mono font-bold text-slate-900 max-w-[190px] truncate">
            {sellerProfile.payoutAccount || 'Not configured'}
          </span>
          <button
            type="button"
            onClick={onEditPayoutAccount}
            className="text-[#2874F0] font-bold hover:underline whitespace-nowrap"
          >
            Edit
          </button>
        </div>
      </div>

      {/* Settlement Withdrawal Control Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-extrabold text-slate-900">
            Request Settlement from Delivered Balance
          </p>
          <p className="text-xs text-slate-500">
            Net Delivered Earnings{' '}
            <strong className="font-mono text-slate-800">
              {formatINR(ledger.netDeliveredEarnings)}
            </strong>{' '}
            − Completed Settlements{' '}
            <strong className="font-mono text-slate-800">
              {formatINR(ledger.completedSettlements)}
            </strong>
            {ledger.pendingRequestedSettlement > 0 && (
              <>
                {' '}
                − Pending Review{' '}
                <strong className="font-mono text-amber-800">
                  {formatINR(ledger.pendingRequestedSettlement)}
                </strong>
              </>
            )}{' '}
            = Available{' '}
            <strong className="font-mono text-[#2E7D32]">
              {formatINR(ledger.availableForSettlement)}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center rounded-lg border border-slate-300 bg-slate-50 overflow-hidden h-10">
            <span className="px-2.5 text-xs font-bold text-slate-500">₹</span>
            <input
              type="number"
              min={1}
              max={Math.max(1, ledger.availableForSettlement)}
              step="0.01"
              disabled={ledger.availableForSettlement <= 0}
              value={
                payoutAmountDraft !== ''
                  ? payoutAmountDraft
                  : ledger.availableForSettlement > 0
                  ? String(ledger.availableForSettlement)
                  : ''
              }
              onChange={(e) => onChangePayoutAmountDraft(e.target.value)}
              placeholder="0.00"
              className="w-28 h-full bg-transparent text-xs font-mono font-bold text-slate-900 focus:outline-none disabled:opacity-50"
            />
            {ledger.availableForSettlement > 0 && (
              <button
                type="button"
                onClick={() => onChangePayoutAmountDraft(String(ledger.availableForSettlement))}
                className="px-2.5 h-full text-[11px] font-extrabold text-[#2874F0] hover:bg-blue-50 border-l border-slate-200"
              >
                MAX
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={ledger.availableForSettlement <= 0}
            onClick={() =>
              onRequestPayout(
                effectiveRequestedAmount,
                ledger.availableForSettlement,
                ledger.effectiveCommissionPercent
              )
            }
            className="min-h-[40px] px-4 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 transition whitespace-nowrap"
          >
            <i className="fa-solid fa-building-columns"></i>
            <span>
              {ledger.availableForSettlement > 0
                ? 'Request Settlement'
                : ledger.pendingRequestedSettlement > 0
                ? 'Settlement In Review'
                : 'Request Settlement'}
            </span>
          </button>
        </div>
      </div>

      {/* Itemized Finance Ledger Table */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/70">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">
              Order &amp; Settlement Ledger
            </h2>
            <p className="text-[11px] text-slate-500">
              Deduplicated order credits, commission fees, refund adjustments, and completed UTR settlements
            </p>
          </div>

          <div className="inline-flex flex-wrap items-center p-1 rounded-lg bg-slate-200/70 text-xs font-semibold gap-0.5">
            {(
              [
                {
                  id: 'all',
                  label: `All (${ledger.orderRows.length + ledger.payoutRows.length})`,
                },
                { id: 'delivered', label: `Delivered (${deliveredRows.length})` },
                { id: 'adjustments', label: `Refund / Cancel (${adjustmentRows.length})` },
                { id: 'settlements', label: `Settlements (${ledger.payoutRows.length})` },
              ] as { id: LedgerFilterTab; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLedgerFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md transition whitespace-nowrap ${
                  ledgerFilter === tab.id
                    ? 'bg-white text-[#2874F0] font-bold shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Orders / Adjustments Table */}
        {ledgerFilter !== 'settlements' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-[11px] font-bold text-slate-500">
                  <th className="py-3 px-4">Order &amp; Date</th>
                  <th className="py-3 px-4">Items &amp; Category</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Gross</th>
                  <th className="py-3 px-4 text-right">Commission</th>
                  <th className="py-3 px-4 text-right">Adjustment</th>
                  <th className="py-3 px-4 text-right">Net Impact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(() => {
                  const rows =
                    ledgerFilter === 'delivered'
                      ? deliveredRows
                      : ledgerFilter === 'adjustments'
                      ? adjustmentRows
                      : ledger.orderRows;
                  if (rows.length === 0) {
                    return (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-500">
                          No matching order ledger entries yet.
                        </td>
                      </tr>
                    );
                  }
                  return rows.map((row) => (
                    <tr key={row.orderKey} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        {onOpenOrder ? (
                          <button
                            type="button"
                            onClick={() => onOpenOrder(row.orderId)}
                            className="font-mono font-extrabold text-[#2874F0] hover:underline tabular-nums block"
                          >
                            #{row.orderId}
                          </button>
                        ) : (
                          <span className="font-mono font-extrabold text-slate-900 tabular-nums block">
                            #{row.orderId}
                          </span>
                        )}
                        <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {formatLedgerDate(row.date)}
                        </span>
                      </td>
                      <td className="py-3 px-4 max-w-[260px]">
                        <p className="font-semibold text-slate-900 truncate" title={row.itemsSummary}>
                          {row.itemsSummary || 'Store Order'}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {row.categoriesSummary} · {row.note}
                        </p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`font-bold ${
                            row.entryType === 'delivered_credit'
                              ? 'text-[#2E7D32]'
                              : row.entryType === 'refund_adjustment'
                              ? 'text-rose-700'
                              : 'text-[#2874F0]'
                          }`}
                        >
                          {getOrderStatusLabel(row.status)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatINR(row.grossAmount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {row.commissionDeducted > 0 ? (
                          <span className="text-rose-700 font-semibold">
                            −{formatINR(row.commissionDeducted)}{' '}
                            <span className="text-[10px] text-slate-400">
                              ({row.commissionPercent}%)
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-400">₹0</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {row.adjustmentDeducted > 0 ? (
                          <span className="text-amber-800 font-semibold">
                            −{formatINR(row.adjustmentDeducted)}
                          </span>
                        ) : (
                          <span className="text-slate-400">₹0</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-extrabold tabular-nums whitespace-nowrap">
                        {row.netImpact > 0 ? (
                          <span className="text-[#2E7D32]">+{formatINR(row.netImpact)}</span>
                        ) : (
                          <span className="text-slate-400">₹0</span>
                        )}
                      </td>
                    </tr>
                  ));
                })()}
              </tbody>
            </table>
          </div>
        )}

        {/* Settlements / Payouts Table */}
        {(ledgerFilter === 'all' || ledgerFilter === 'settlements') && (
          <div className={ledgerFilter === 'all' ? 'border-t border-slate-200' : ''}>
            {ledgerFilter === 'all' && (
              <div className="px-4 sm:px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 text-xs font-bold text-slate-700">
                Settlement Payouts &amp; Requests ({ledger.payoutRows.length})
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50 text-[11px] font-bold text-slate-500">
                    <th className="py-3 px-4">Reference ID</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">UPI / Bank Account</th>
                    <th className="py-3 px-4">Status &amp; UTR</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledger.payoutRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-7 text-center text-slate-500">
                        No payout requests or completed settlements yet.
                      </td>
                    </tr>
                  ) : (
                    ledger.payoutRows.map((rec) => (
                      <tr key={rec.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {rec.id}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                          {formatLedgerDate(rec.date)}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700">
                          {rec.payoutAccount}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`font-bold ${
                              rec.status === 'paid'
                                ? 'text-[#2E7D32]'
                                : rec.status === 'rejected'
                                ? 'text-rose-700'
                                : 'text-amber-800'
                            }`}
                          >
                            {rec.status === 'paid'
                              ? 'Completed Settlement'
                              : rec.status === 'rejected'
                              ? 'Rejected (Balance Restored)'
                              : 'Pending Master Admin Approval'}
                          </span>
                          {rec.utrNumber && (
                            <span className="text-[11px] text-slate-500 font-mono ml-2">
                              · UTR {rec.utrNumber}
                            </span>
                          )}
                          {rec.status === 'rejected' && rec.rejectionReason && (
                            <p className="text-[11px] text-rose-700 mt-0.5">
                              Reason: {rec.rejectionReason}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-extrabold tabular-nums whitespace-nowrap">
                          <span
                            className={
                              rec.status === 'paid'
                                ? 'text-[#2E7D32]'
                                : rec.status === 'rejected'
                                ? 'text-rose-600 line-through'
                                : 'text-amber-800'
                            }
                          >
                            {formatINR(rec.amount)}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
