import React, { useEffect, useMemo, useState } from 'react';
import {
  DeliveryBoy,
  DeliveryFailureStatus,
  DeliveryProviderConfig,
  DeliveryProviderKey,
  DeliveryReportStatus,
  LogisticsProvidersConfig,
  Order,
  STRUCTURED_DELIVERY_FAILURE_STATUSES,
  extractPincodeFromAddress,
  formatINR,
  getOrderDeliveryReportStatus,
  getOrderStatusLabel,
} from '../types';
import {
  bookOrderDeliveryViaAdapter,
  getDeliveryProviderAdapter,
  hasAnyConfiguredExternalApi,
  saveLogisticsConfigFirestore,
} from '../services/deliveryProviderService';
import {
  PRIMARY_STORE_OWNER_EMAIL,
  arrangeDeliveryReattemptFirestore,
  bookOrderLogisticsFirestore,
  logFailedDeliveryAttemptFirestore,
} from '../services/firestoreService';
import { exportDeliveryLogsToCsv } from '../utils/csvExport';

interface Props {
  orders: Order[];
  activeApprovedRiders: DeliveryBoy[];
  logisticsConfig: LogisticsProvidersConfig;
  isMasterOwnerSignedIn: boolean;
  adminEmail: string;
  onLogisticsConfigUpdated: (next: LogisticsProvidersConfig) => void;
  onOrderPatched: () => void;
  showLoader: (text?: string) => void;
  hideLoader: () => void;
  showModal: (opts: { title: string; message: string; type: 'success' | 'error' | 'info' }) => void;
}

type LogisticsSubTab = 'dispatch' | 'failures' | 'reports' | 'providers';
type DispatchFilter = 'needs_booking' | 'booked' | 'all_active';
type ReportStatusFilter = 'All' | DeliveryReportStatus;
type ReattemptActionType = 'reattempt_same' | 'reassign_rider' | 'reassign_provider';

const DELIVERY_REPORT_STATUS_STYLES: Record<DeliveryReportStatus, string> = {
  Assigned: 'bg-blue-50 text-[#2874F0] border-blue-200',
  'Picked Up': 'bg-indigo-50 text-indigo-800 border-indigo-200',
  'In Transit': 'bg-amber-50 text-amber-900 border-amber-200',
  Delivered: 'bg-emerald-50 text-[#2E7D32] border-emerald-200',
  Failed: 'bg-rose-50 text-rose-700 border-rose-200',
};

const FAILURE_STATUS_STYLES: Record<DeliveryFailureStatus, string> = {
  'Customer Unavailable': 'bg-amber-50 text-amber-900 border-amber-300',
  'Incorrect Address': 'bg-rose-50 text-rose-800 border-rose-300',
  'Provider Cancelled': 'bg-slate-100 text-slate-800 border-slate-300',
};

export const AdminLogisticsPanel: React.FC<Props> = ({
  orders,
  activeApprovedRiders,
  logisticsConfig,
  isMasterOwnerSignedIn,
  adminEmail,
  onLogisticsConfigUpdated,
  onOrderPatched,
  showLoader,
  hideLoader,
  showModal,
}) => {
  const [subTab, setSubTab] = useState<LogisticsSubTab>('dispatch');
  const [dispatchFilter, setDispatchFilter] = useState<DispatchFilter>('needs_booking');
  const [searchQuery, setSearchQuery] = useState('');
  const [reportStatusFilter, setReportStatusFilter] = useState<ReportStatusFilter>('All');
  const [reportSearchQuery, setReportSearchQuery] = useState('');
  const [expandedReportOrderId, setExpandedReportOrderId] = useState<number | null>(null);

  // Provider Config Draft State
  const [draftConfig, setDraftConfig] = useState<LogisticsProvidersConfig>(logisticsConfig);
  const [savingConfig, setSavingConfig] = useState(false);

  useEffect(() => {
    setDraftConfig(logisticsConfig);
  }, [logisticsConfig]);

  // Booking Modal State
  const [bookingOrder, setBookingOrder] = useState<Order | null>(null);
  const [bookingAllowReassign, setBookingAllowReassign] = useState(false);
  const [selectedProviderKey, setSelectedProviderKey] = useState<DeliveryProviderKey>(
    logisticsConfig.defaultProvider || 'in_house'
  );
  const [selectedRiderId, setSelectedRiderId] = useState('');
  const [manualTrackingId, setManualTrackingId] = useState('');
  const [manualTrackingUrl, setManualTrackingUrl] = useState('');
  const [bookingChargeInput, setBookingChargeInput] = useState('0');
  const [bookingNote, setBookingNote] = useState('');
  const [submittingBooking, setSubmittingBooking] = useState(false);

  // Log Delivery Failure Modal State
  const [failureModalOrder, setFailureModalOrder] = useState<Order | null>(null);
  const [failureStatusInput, setFailureStatusInput] =
    useState<DeliveryFailureStatus>('Customer Unavailable');
  const [failureNoteInput, setFailureNoteInput] = useState('');
  const [submittingFailure, setSubmittingFailure] = useState(false);

  // Re-Attempt / Reassign Modal State
  const [reattemptOrder, setReattemptOrder] = useState<Order | null>(null);
  const [reattemptAction, setReattemptAction] = useState<ReattemptActionType>('reattempt_same');
  const [reattemptRiderId, setReattemptRiderId] = useState('');
  const [reattemptProviderKey, setReattemptProviderKey] =
    useState<DeliveryProviderKey>('shiprocket');
  const [reattemptTrackingId, setReattemptTrackingId] = useState('');
  const [reattemptTrackingUrl, setReattemptTrackingUrl] = useState('');
  const [reattemptCharge, setReattemptCharge] = useState('49');
  const [reattemptNote, setReattemptNote] = useState('');
  const [submittingReattempt, setSubmittingReattempt] = useState(false);

  const anyExternalApiConfigured = useMemo(
    () => hasAnyConfiguredExternalApi(logisticsConfig),
    [logisticsConfig]
  );

  const enabledProviders = useMemo(
    () => logisticsConfig.providers.filter((p) => p.enabled),
    [logisticsConfig.providers]
  );

  const externalEnabledProviders = useMemo(
    () => enabledProviders.filter((p) => p.id !== 'in_house'),
    [enabledProviders]
  );

  // Active undelivered/non-cancelled orders eligible for logistics management
  const activeLogisticsOrders = useMemo(() => {
    return orders.filter(
      (o) =>
        o.status !== 'Delivered' &&
        o.status !== 'Cancelled' &&
        o.status !== 'Refunded' &&
        o.status !== 'Return Approved'
    );
  }, [orders]);

  const unbookedOrdersCount = useMemo(
    () => activeLogisticsOrders.filter((o) => !o.deliveryBooked).length,
    [activeLogisticsOrders]
  );

  const bookedOrdersCount = useMemo(
    () => activeLogisticsOrders.filter((o) => Boolean(o.deliveryBooked)).length,
    [activeLogisticsOrders]
  );

  const failedDeliveryOrders = useMemo(() => {
    return orders
      .filter(
        (o) =>
          o.deliveryAttemptState === 'failed' ||
          Boolean(o.deliveryFailureStatus) ||
          (Array.isArray(o.deliveryAttempts) && o.deliveryAttempts.length > 0 && o.status !== 'Delivered' && o.status !== 'Cancelled')
      )
      .sort((a, b) => {
        const aActive = a.deliveryAttemptState === 'failed' || Boolean(a.deliveryFailureStatus) ? 1 : 0;
        const bActive = b.deliveryAttemptState === 'failed' || Boolean(b.deliveryFailureStatus) ? 1 : 0;
        if (aActive !== bActive) return bActive - aActive;
        const aTime = new Date(a.lastFailedAttemptAt || a.created_at).getTime();
        const bTime = new Date(b.lastFailedAttemptAt || b.created_at).getTime();
        return bTime - aTime;
      });
  }, [orders]);

  const openFailureCount = useMemo(
    () =>
      failedDeliveryOrders.filter(
        (o) => o.deliveryAttemptState === 'failed' || Boolean(o.deliveryFailureStatus)
      ).length,
    [failedDeliveryOrders]
  );

  // Delivery Reports & Audit Logs dataset (all orders that have entered a delivery milestone)
  const reportTrackedOrders = useMemo(() => {
    return orders
      .map((ord) => ({
        order: ord,
        reportStatus: getOrderDeliveryReportStatus(ord),
      }))
      .filter(
        (entry): entry is { order: Order; reportStatus: DeliveryReportStatus } =>
          entry.reportStatus !== null
      )
      .sort((a, b) => {
        const aTs = new Date(
          a.order.deliveredAt ||
            a.order.lastFailedAttemptAt ||
            a.order.deliveryOutForDeliveryAt ||
            a.order.shippedAt ||
            a.order.deliveryBookedAt ||
            a.order.created_at
        ).getTime();
        const bTs = new Date(
          b.order.deliveredAt ||
            b.order.lastFailedAttemptAt ||
            b.order.deliveryOutForDeliveryAt ||
            b.order.shippedAt ||
            b.order.deliveryBookedAt ||
            b.order.created_at
        ).getTime();
        return bTs - aTs;
      });
  }, [orders]);

  const reportStatusCounts = useMemo(() => {
    const counts: Record<ReportStatusFilter, number> = {
      All: reportTrackedOrders.length,
      Assigned: 0,
      'Picked Up': 0,
      'In Transit': 0,
      Delivered: 0,
      Failed: 0,
    };
    reportTrackedOrders.forEach(({ reportStatus }) => {
      counts[reportStatus] += 1;
    });
    return counts;
  }, [reportTrackedOrders]);

  const filteredReportEntries = useMemo(() => {
    const q = reportSearchQuery.trim().toLowerCase();
    return reportTrackedOrders.filter(({ order: o, reportStatus }) => {
      if (reportStatusFilter !== 'All' && reportStatus !== reportStatusFilter) return false;
      if (!q) return true;
      return (
        String(o.id).includes(q) ||
        (o.name || '').toLowerCase().includes(q) ||
        (o.phone || '').toLowerCase().includes(q) ||
        (o.address || '').toLowerCase().includes(q) ||
        extractPincodeFromAddress(o.address, o.pincode).includes(q) ||
        (o.bookingId || '').toLowerCase().includes(q) ||
        (o.trackingId || '').toLowerCase().includes(q) ||
        (o.providerName || o.courierName || '').toLowerCase().includes(q) ||
        (o.deliveryBoyName || '').toLowerCase().includes(q) ||
        (o.deliveryFailureStatus || '').toLowerCase().includes(q)
      );
    });
  }, [reportTrackedOrders, reportStatusFilter, reportSearchQuery]);

  const handleExportDeliveryCsv = () => {
    if (filteredReportEntries.length === 0) {
      showModal({
        title: 'No Delivery Logs to Export',
        message: 'Adjust your status filter or search query so at least one delivery record is visible.',
        type: 'info',
      });
      return;
    }
    const { filename, rowCount } = exportDeliveryLogsToCsv(
      filteredReportEntries.map((e) => e.order),
      reportStatusFilter
    );
    showModal({
      title: 'Delivery Logs CSV Exported',
      message: `Downloaded ${rowCount} delivery log record${rowCount === 1 ? '' : 's'} to ${filename}.`,
      type: 'success',
    });
  };

  const filteredDispatchOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeLogisticsOrders.filter((o) => {
      if (dispatchFilter === 'needs_booking' && o.deliveryBooked) return false;
      if (dispatchFilter === 'booked' && !o.deliveryBooked) return false;
      if (!q) return true;
      return (
        String(o.id).includes(q) ||
        (o.name || '').toLowerCase().includes(q) ||
        (o.address || '').toLowerCase().includes(q) ||
        (o.pincode || '').toLowerCase().includes(q) ||
        (o.bookingId || '').toLowerCase().includes(q) ||
        (o.trackingId || '').toLowerCase().includes(q) ||
        (o.providerName || o.courierName || '').toLowerCase().includes(q) ||
        (o.deliveryBoyName || '').toLowerCase().includes(q)
      );
    });
  }, [activeLogisticsOrders, dispatchFilter, searchQuery]);

  const openBookingModal = (order: Order, allowReassign = false) => {
    if (order.deliveryBooked && !allowReassign) {
      showModal({
        title: 'Duplicate Booking Blocked',
        message: `Order #${order.id} is already booked (${order.bookingId || order.providerName || 'Booked'}). Use Reassign if you intentionally need to replace the partner.`,
        type: 'info',
      });
      return;
    }
    const defaultKey =
      (order.providerKey && enabledProviders.some((p) => p.id === order.providerKey)
        ? order.providerKey
        : logisticsConfig.defaultProvider) || 'in_house';
    const provider =
      enabledProviders.find((p) => p.id === defaultKey) || enabledProviders[0] || logisticsConfig.providers[0];

    setBookingOrder(order);
    setBookingAllowReassign(allowReassign);
    setSelectedProviderKey(provider.id);
    setSelectedRiderId(
      order.deliveryBoyId || activeApprovedRiders[0]?.docId || activeApprovedRiders[0]?.id || ''
    );
    setManualTrackingId(order.dispatchMode === 'courier' ? order.trackingId || '' : '');
    setManualTrackingUrl(order.trackingUrl || '');
    setBookingChargeInput(
      String(
        typeof order.deliveryCharge === 'number'
          ? order.deliveryCharge
          : provider.defaultCharge ?? order.deliveryFee ?? 0
      )
    );
    setBookingNote('');
  };

  const handleProviderSelectionChange = (key: DeliveryProviderKey) => {
    setSelectedProviderKey(key);
    const cfg = logisticsConfig.providers.find((p) => p.id === key);
    if (cfg) {
      setBookingChargeInput(String(cfg.defaultCharge));
    }
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingOrder || submittingBooking) return;

    const providerCfg =
      logisticsConfig.providers.find((p) => p.id === selectedProviderKey) ||
      logisticsConfig.providers[0];
    const chosenRider =
      selectedProviderKey === 'in_house'
        ? activeApprovedRiders.find((r) => (r.docId || r.id) === selectedRiderId) || null
        : null;
    const parsedCharge = Number(bookingChargeInput);

    const prepared = bookOrderDeliveryViaAdapter({
      order: bookingOrder,
      providerConfig: providerCfg,
      rider: chosenRider,
      manualTrackingId,
      manualTrackingUrl,
      deliveryCharge: Number.isFinite(parsedCharge) ? parsedCharge : 0,
      note: bookingNote,
      allowReassign: bookingAllowReassign,
    });

    if (!prepared.success || !prepared.booking) {
      showModal({ title: 'Booking Validation', message: prepared.message, type: 'error' });
      return;
    }

    setSubmittingBooking(true);
    showLoader(`Booking Order #${bookingOrder.id} via ${prepared.booking.providerName}...`);
    try {
      const res = await bookOrderLogisticsFirestore({
        order: bookingOrder,
        booking: prepared.booking,
        rider: chosenRider,
        allowReassign: bookingAllowReassign,
        adminEmail,
      });

      if (!res.success) {
        showModal({ title: 'Booking Failed', message: res.message, type: 'error' });
        return;
      }

      setBookingOrder(null);
      onOrderPatched();
      showModal({
        title: bookingAllowReassign ? 'Delivery Reassigned' : 'Delivery Booked',
        message: res.message,
        type: 'success',
      });
    } finally {
      hideLoader();
      setSubmittingBooking(false);
    }
  };

  const openLogFailureModal = (order: Order) => {
    setFailureModalOrder(order);
    setFailureStatusInput('Customer Unavailable');
    setFailureNoteInput('');
  };

  const handleSubmitFailure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!failureModalOrder || submittingFailure) return;
    const cleanNote = failureNoteInput.trim();
    if (cleanNote.length < 5) {
      showModal({
        title: 'Reason Note Required',
        message: 'Please enter a clear failure reason note (at least 5 characters) for Customer & Seller logs.',
        type: 'error',
      });
      return;
    }

    setSubmittingFailure(true);
    showLoader(`Logging delivery failure for Order #${failureModalOrder.id}...`);
    try {
      const res = await logFailedDeliveryAttemptFirestore(failureModalOrder, {
        reason: failureStatusInput,
        note: cleanNote,
        actorRole: 'admin',
        actorName: adminEmail || PRIMARY_STORE_OWNER_EMAIL,
      });

      if (!res.success) {
        showModal({ title: 'Error', message: res.message, type: 'error' });
        return;
      }

      setFailureModalOrder(null);
      setFailureNoteInput('');
      onOrderPatched();
      showModal({
        title: 'Delivery Failure Logged',
        message: res.message,
        type: 'info',
      });
    } finally {
      hideLoader();
      setSubmittingFailure(false);
    }
  };

  const openReattemptModal = (order: Order, defaultAction: ReattemptActionType) => {
    if (!isMasterOwnerSignedIn) {
      showModal({
        title: 'Master Admin Required',
        message: `Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can arrange delivery re-attempts or reassign failed orders.`,
        type: 'error',
      });
      return;
    }
    setReattemptOrder(order);
    setReattemptAction(defaultAction);
    const alternateRider =
      activeApprovedRiders.find((r) => (r.docId || r.id) !== order.deliveryBoyId) ||
      activeApprovedRiders[0];
    setReattemptRiderId(alternateRider?.docId || alternateRider?.id || '');
    const extProvider = externalEnabledProviders[0]?.id || 'shiprocket';
    setReattemptProviderKey(extProvider);
    const extCfg = logisticsConfig.providers.find((p) => p.id === extProvider);
    setReattemptCharge(String(extCfg?.defaultCharge ?? 49));
    setReattemptTrackingId('');
    setReattemptTrackingUrl('');
    setReattemptNote('');
  };

  const handleSubmitReattempt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reattemptOrder || submittingReattempt) return;
    if (!isMasterOwnerSignedIn) {
      showModal({
        title: 'Master Admin Required',
        message: `Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can arrange re-attempts.`,
        type: 'error',
      });
      return;
    }

    const cleanNote = reattemptNote.trim();
    if (cleanNote.length < 3) {
      showModal({
        title: 'Instruction Note Required',
        message: 'Add a short re-attempt or reassignment instruction note.',
        type: 'error',
      });
      return;
    }

    let chosenRider: DeliveryBoy | null = null;
    let newBookingPayload: Parameters<typeof arrangeDeliveryReattemptFirestore>[0]['newBooking'];

    if (reattemptAction === 'reassign_rider') {
      chosenRider =
        activeApprovedRiders.find((r) => (r.docId || r.id) === reattemptRiderId) || null;
      if (!chosenRider) {
        showModal({
          title: 'Select Delivery Partner',
          message: 'Please select an active approved In-House Delivery Partner.',
          type: 'error',
        });
        return;
      }
      const inHouseCfg =
        logisticsConfig.providers.find((p) => p.id === 'in_house') || logisticsConfig.providers[0];
      const prep = bookOrderDeliveryViaAdapter({
        order: reattemptOrder,
        providerConfig: inHouseCfg,
        rider: chosenRider,
        deliveryCharge: Number(reattemptOrder.deliveryCharge ?? inHouseCfg.defaultCharge ?? 0),
        note: cleanNote,
        allowReassign: true,
      });
      if (!prep.success || !prep.booking) {
        showModal({ title: 'Validation Error', message: prep.message, type: 'error' });
        return;
      }
      newBookingPayload = prep.booking;
    } else if (reattemptAction === 'reassign_provider') {
      const extCfg =
        logisticsConfig.providers.find((p) => p.id === reattemptProviderKey) ||
        logisticsConfig.providers[1];
      const prep = bookOrderDeliveryViaAdapter({
        order: reattemptOrder,
        providerConfig: extCfg,
        manualTrackingId: reattemptTrackingId,
        manualTrackingUrl: reattemptTrackingUrl,
        deliveryCharge: Number(reattemptCharge) || 0,
        note: cleanNote,
        allowReassign: true,
      });
      if (!prep.success || !prep.booking) {
        showModal({ title: 'Validation Error', message: prep.message, type: 'error' });
        return;
      }
      newBookingPayload = prep.booking;
    }

    setSubmittingReattempt(true);
    showLoader(`Updating re-attempt for Order #${reattemptOrder.id}...`);
    try {
      const res = await arrangeDeliveryReattemptFirestore({
        order: reattemptOrder,
        actionType: reattemptAction,
        newRider: chosenRider,
        newBooking: newBookingPayload,
        note: cleanNote,
      });

      if (!res.success) {
        showModal({ title: 'Re-Attempt Failed', message: res.message, type: 'error' });
        return;
      }

      setReattemptOrder(null);
      setReattemptNote('');
      onOrderPatched();
      showModal({
        title: 'Re-Attempt Arranged',
        message: res.message,
        type: 'success',
      });
    } finally {
      hideLoader();
      setSubmittingReattempt(false);
    }
  };

  const updateDraftProvider = (
    id: DeliveryProviderKey,
    patch: Partial<DeliveryProviderConfig>
  ) => {
    setDraftConfig((prev) => ({
      ...prev,
      providers: prev.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  };

  const handleSaveProvidersConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMasterOwnerSignedIn) {
      showModal({
        title: 'Master Admin Required',
        message: `Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can save logistics provider settings.`,
        type: 'error',
      });
      return;
    }
    if (savingConfig) return;
    setSavingConfig(true);
    showLoader('Saving logistics provider configuration...');
    try {
      const res = await saveLogisticsConfigFirestore(draftConfig);
      onLogisticsConfigUpdated(res.config);
      showModal({
        title: res.success ? 'Logistics Settings Saved' : 'Saved Locally',
        message: res.message,
        type: res.success ? 'success' : 'info',
      });
    } finally {
      hideLoader();
      setSavingConfig(false);
    }
  };

  const activeBookingProviderCfg =
    logisticsConfig.providers.find((p) => p.id === selectedProviderKey) ||
    logisticsConfig.providers[0];
  const activeBookingAdapter = getDeliveryProviderAdapter(activeBookingProviderCfg.id);

  return (
    <div className="space-y-4">
      {/* Transparent Booking Mode Banner (Never shows fake API availability or fake live GPS) */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#2874F0]/10 text-[#2874F0] flex items-center justify-center shrink-0">
            <i className="fa-solid fa-truck-ramp-box text-sm"></i>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-extrabold text-slate-900">
                {anyExternalApiConfigured
                  ? 'Hybrid Logistics Mode'
                  : 'Manual / In-House Booking Mode'}
              </h2>
              <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[#2874F0] text-[11px] font-bold whitespace-nowrap">
                In-House QR + 4-Digit OTP Default
              </span>
              {!anyExternalApiConfigured && (
                <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold whitespace-nowrap">
                  External APIs: Manual Booking Only
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 mt-1">
              In-House Delivery Partners use Parcel QR scan &amp; 4-digit doorstep OTP. External couriers (Shiprocket, Delhivery, Porter) run in transparent Manual Booking mode until API credentials are configured — no simulated API status or fake GPS.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4 text-right shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100">
          <div>
            <p className="text-[11px] font-semibold text-slate-500">Unbooked</p>
            <p className="text-lg font-extrabold text-[#2874F0] font-mono tabular-nums">
              {unbookedOrdersCount}
            </p>
          </div>
          <div className="h-7 w-px bg-slate-200" />
          <div>
            <p className="text-[11px] font-semibold text-slate-500">Booked</p>
            <p className="text-lg font-extrabold text-[#2E7D32] font-mono tabular-nums">
              {bookedOrdersCount}
            </p>
          </div>
          <div className="h-7 w-px bg-slate-200" />
          <div>
            <p className="text-[11px] font-semibold text-slate-500">Open Failures</p>
            <p
              className={`text-lg font-extrabold font-mono tabular-nums ${
                openFailureCount > 0 ? 'text-rose-600' : 'text-slate-700'
              }`}
            >
              {openFailureCount}
            </p>
          </div>
        </div>
      </div>

      {/* Logistics Navigation Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setSubTab('dispatch')}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition inline-flex items-center gap-1.5 ${
            subTab === 'dispatch'
              ? 'bg-[#2874F0] text-white'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <i className="fa-solid fa-boxes-packing"></i>
          <span>Dispatch &amp; Booking ({activeLogisticsOrders.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('failures')}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition inline-flex items-center gap-1.5 ${
            subTab === 'failures'
              ? 'bg-[#2874F0] text-white'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <i className="fa-solid fa-triangle-exclamation"></i>
          <span>Failed Deliveries &amp; Re-Attempts ({openFailureCount})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('reports')}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition inline-flex items-center gap-1.5 ${
            subTab === 'reports'
              ? 'bg-[#2874F0] text-white'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <i className="fa-solid fa-file-csv"></i>
          <span>Delivery Reports &amp; Logs ({reportTrackedOrders.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('providers')}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition inline-flex items-center gap-1.5 ${
            subTab === 'providers'
              ? 'bg-[#2874F0] text-white'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <i className="fa-solid fa-sliders"></i>
          <span>Delivery Providers ({enabledProviders.length})</span>
        </button>
      </div>

      {/* ==================== TAB 1: DISPATCH & BOOKING DESK ==================== */}
      {subTab === 'dispatch' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'needs_booking', label: `Needs Booking (${unbookedOrdersCount})` },
                  { id: 'booked', label: `Booked (${bookedOrdersCount})` },
                  { id: 'all_active', label: `All Active (${activeLogisticsOrders.length})` },
                ] as { id: DispatchFilter; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setDispatchFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                    dispatchFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3 top-1/2 -translate-y-1/2"></i>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search order #, booking ID, AWB, pincode..."
                className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-[#2874F0]"
              />
            </div>
          </div>

          {filteredDispatchOrders.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No active orders match this dispatch filter.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredDispatchOrders.slice(0, 30).map((ord) => {
                const isBooked = Boolean(ord.deliveryBooked);
                const hasOpenFailure =
                  ord.deliveryAttemptState === 'failed' || Boolean(ord.deliveryFailureStatus);
                return (
                  <div
                    key={ord.docId || ord.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70 transition"
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-extrabold text-sm text-slate-900 tabular-nums">
                          #{ord.id}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 text-[11px] font-bold">
                          {getOrderStatusLabel(ord.status)}
                        </span>
                        {isBooked ? (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[#2E7D32] text-[11px] font-bold inline-flex items-center gap-1">
                            <i className="fa-solid fa-lock text-[10px]"></i>
                            <span>
                              Booked · {ord.providerName || ord.courierName || 'Logistics'}
                            </span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                            Not Booked
                          </span>
                        )}
                        {hasOpenFailure && (
                          <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
                            Failed: {ord.deliveryFailureStatus || ord.lastFailedAttemptReason}
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-slate-700 flex flex-wrap gap-x-3 gap-y-0.5">
                        <span className="font-semibold">{ord.name}</span>
                        <span className="text-slate-500 truncate max-w-md">{ord.address}</span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          {formatINR(ord.total_amount ?? ord.total ?? 0)}
                        </span>
                      </div>

                      {isBooked && (
                        <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 font-mono">
                          {ord.bookingId && <span>Booking: {ord.bookingId}</span>}
                          {ord.trackingId && <span>Tracking/AWB: {ord.trackingId}</span>}
                          <span>Charge: {formatINR(ord.deliveryCharge ?? ord.deliveryFee ?? 0)}</span>
                          {ord.deliveryBoyName && (
                            <span className="font-sans font-semibold text-[#2874F0]">
                              Rider: {ord.deliveryBoyName}
                              {ord.deliveryOtp ? ` · OTP ${ord.deliveryOtp}` : ''}
                            </span>
                          )}
                          {ord.deliveryBookingMode === 'manual_external' && (
                            <span className="font-sans text-amber-800 font-semibold">
                              Manual External Booking
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!isBooked ? (
                        <button
                          type="button"
                          onClick={() => openBookingModal(ord, false)}
                          className="px-3.5 py-2 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition"
                        >
                          <i className="fa-solid fa-paper-plane"></i>
                          <span>Book Delivery</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled
                            title="Duplicate booking lock active"
                            className="px-3 py-2 rounded-lg bg-slate-100 text-slate-400 text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 cursor-not-allowed"
                          >
                            <i className="fa-solid fa-lock"></i>
                            <span>Booked</span>
                          </button>
                          {isMasterOwnerSignedIn && (
                            <button
                              type="button"
                              onClick={() => openBookingModal(ord, true)}
                              className="px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold whitespace-nowrap transition"
                            >
                              Reassign
                            </button>
                          )}
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => openLogFailureModal(ord)}
                        className="px-3 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition"
                      >
                        <i className="fa-solid fa-circle-exclamation"></i>
                        <span>Log Failure</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: FAILED DELIVERIES & RE-ATTEMPTS ==================== */}
      {subTab === 'failures' && (
        <div className="space-y-3">
          {!isMasterOwnerSignedIn && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 font-medium">
              Re-attempt scheduling and partner reassignment are restricted to Master Admin ({PRIMARY_STORE_OWNER_EMAIL}).
            </div>
          )}

          {failedDeliveryOrders.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-2">
              <i className="fa-solid fa-circle-check text-2xl text-[#2E7D32]"></i>
              <p className="text-sm font-bold text-slate-900">No Failed Delivery Attempts</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                When a rider or admin marks a delivery failed (Customer Unavailable, Incorrect Address, or Provider Cancelled), both Customer and Seller are notified without duplicates and the order appears here for re-attempt or reassignment.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {failedDeliveryOrders.map((ord) => {
                const attempts = Array.isArray(ord.deliveryAttempts) ? ord.deliveryAttempts : [];
                const isScheduled = ord.deliveryAttemptState === 'reattempt_scheduled';
                const statusBadge: DeliveryFailureStatus =
                  ord.deliveryFailureStatus ||
                  (ord.lastFailedAttemptReason === 'Incorrect Address'
                    ? 'Incorrect Address'
                    : ord.lastFailedAttemptReason === 'Provider Cancelled'
                    ? 'Provider Cancelled'
                    : 'Customer Unavailable');

                return (
                  <div
                    key={ord.docId || ord.id}
                    className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-extrabold text-sm text-slate-900 tabular-nums">
                            Order #{ord.id}
                          </span>
                          {isScheduled ? (
                            <span className="px-2.5 py-0.5 rounded border bg-blue-50 border-blue-200 text-[#2874F0] text-[11px] font-extrabold">
                              Re-Attempt Scheduled
                            </span>
                          ) : (
                            <span
                              className={`px-2.5 py-0.5 rounded border text-[11px] font-extrabold ${FAILURE_STATUS_STYLES[statusBadge]}`}
                            >
                              {statusBadge}
                            </span>
                          )}
                          <span className="text-[11px] font-mono font-bold text-slate-500">
                            {attempts.length} attempt{attempts.length === 1 ? '' : 's'}
                          </span>
                          {ord.bookingId && (
                            <span className="text-[11px] font-mono text-slate-500">
                              Ref: {ord.bookingId}
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-slate-700">
                          <span className="font-bold">{ord.name}</span> ({ord.phone}) · {ord.address}
                        </p>

                        <p className="text-xs text-slate-600">
                          Provider:{' '}
                          <span className="font-semibold text-slate-900">
                            {ord.providerName || ord.courierName || 'In-House Delivery Partners'}
                          </span>
                          {ord.deliveryBoyName ? ` · Rider: ${ord.deliveryBoyName}` : ''}
                          {ord.trackingId ? ` · Tracking: ${ord.trackingId}` : ''}
                        </p>

                        {ord.deliveryFailureNote && !isScheduled && (
                          <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5">
                            <span className="font-bold">Failure Note:</span> {ord.deliveryFailureNote}
                          </p>
                        )}

                        {isScheduled && ord.reattemptNote && (
                          <p className="text-xs text-[#2874F0] bg-blue-50 border border-blue-200 rounded-lg px-3 py-1.5">
                            <span className="font-bold">Re-Attempt Instruction:</span>{' '}
                            {ord.reattemptNote}
                            {ord.reattemptScheduledAt
                              ? ` (${new Date(ord.reattemptScheduledAt).toLocaleString('en-IN')})`
                              : ''}
                          </p>
                        )}
                      </div>

                      {/* Master Admin Re-Attempt / Reassignment Controls */}
                      {isMasterOwnerSignedIn && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => openReattemptModal(ord, 'reattempt_same')}
                            className="px-3 py-2 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold whitespace-nowrap transition"
                          >
                            Arrange Re-Attempt
                          </button>
                          <button
                            type="button"
                            onClick={() => openReattemptModal(ord, 'reassign_rider')}
                            className="px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold whitespace-nowrap transition"
                          >
                            Reassign Rider
                          </button>
                          {externalEnabledProviders.length > 0 && (
                            <button
                              type="button"
                              onClick={() => openReattemptModal(ord, 'reassign_provider')}
                              className="px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold whitespace-nowrap transition"
                            >
                              Switch Courier
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Attempt History Audit Strip */}
                    {attempts.length > 0 && (
                      <div className="border-t border-slate-100 pt-2.5 space-y-1">
                        <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                          Attempt Log (Customer &amp; Seller Notified)
                        </p>
                        <div className="space-y-1">
                          {attempts.map((att) => (
                            <div
                              key={`${ord.id}_att_${att.attemptNumber}_${att.attemptedAt}`}
                              className="text-xs text-slate-600 flex flex-wrap items-baseline justify-between gap-2 bg-slate-50 rounded-lg px-3 py-1.5"
                            >
                              <span>
                                <span className="font-mono font-bold text-slate-900">
                                  #{att.attemptNumber}
                                </span>{' '}
                                <span className="font-semibold text-rose-700">{att.reason}</span>
                                {att.note ? ` — ${att.note}` : ''}
                                {att.riderName ? ` (${att.riderName})` : ''}
                              </span>
                              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                                {new Date(att.attemptedAt).toLocaleString('en-IN')}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: DELIVERY REPORTS & CSV EXPORT ==================== */}
      {subTab === 'reports' && (
        <div className="space-y-4">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {(
              ['Assigned', 'Picked Up', 'In Transit', 'Delivered', 'Failed'] as DeliveryReportStatus[]
            ).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() =>
                  setReportStatusFilter((prev) => (prev === st ? 'All' : st))
                }
                className={`text-left rounded-xl border p-3 transition ${
                  reportStatusFilter === st
                    ? 'border-[#2874F0] bg-blue-50/50'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <p className="text-[11px] font-bold text-slate-500">{st}</p>
                <p
                  className={`text-lg font-extrabold font-mono tabular-nums mt-0.5 ${
                    st === 'Delivered'
                      ? 'text-[#2E7D32]'
                      : st === 'Failed'
                      ? 'text-rose-600'
                      : 'text-slate-900'
                  }`}
                >
                  {reportStatusCounts[st]}
                </p>
              </button>
            ))}
          </div>

          {/* Filter Bar + Search + CSV Export */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      'All',
                      'Assigned',
                      'Picked Up',
                      'In Transit',
                      'Delivered',
                      'Failed',
                    ] as ReportStatusFilter[]
                  ).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setReportStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                        reportStatusFilter === st
                          ? 'bg-[#2874F0] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {st} ({reportStatusCounts[st]})
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleExportDeliveryCsv}
                  className="px-3.5 py-2 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition"
                >
                  <i className="fa-solid fa-file-arrow-down"></i>
                  <span>Export Delivery Logs (CSV)</span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="relative w-full sm:w-80">
                  <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3 top-1/2 -translate-y-1/2"></i>
                  <input
                    type="text"
                    value={reportSearchQuery}
                    onChange={(e) => setReportSearchQuery(e.target.value)}
                    placeholder="Search order #, customer, pincode, rider, AWB..."
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-[#2874F0]"
                  />
                </div>
                <p className="text-[11px] font-medium text-slate-500">
                  Showing <span className="font-mono font-bold text-slate-900">{filteredReportEntries.length}</span> of{' '}
                  <span className="font-mono font-bold text-slate-900">{reportTrackedOrders.length}</span> tracked deliveries
                </p>
              </div>
            </div>

            {filteredReportEntries.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No delivery logs match this status filter or search query.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredReportEntries.slice(0, 50).map(({ order: ord, reportStatus }) => {
                  const history = Array.isArray(ord.deliveryActivityHistory)
                    ? ord.deliveryActivityHistory
                    : [];
                  const isExpanded = expandedReportOrderId === ord.id;
                  const latestEvent = history.length > 0 ? history[history.length - 1] : null;
                  const pincode = extractPincodeFromAddress(ord.address, ord.pincode);

                  return (
                    <div key={ord.docId || ord.id} className="p-4 space-y-2.5 hover:bg-slate-50/70 transition">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-extrabold text-sm text-slate-900 tabular-nums">
                              #{ord.id}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-extrabold ${DELIVERY_REPORT_STATUS_STYLES[reportStatus]}`}
                            >
                              {reportStatus}
                            </span>
                            <span className="text-[11px] font-semibold text-slate-600">
                              Order: {getOrderStatusLabel(ord.status)}
                            </span>
                            {ord.deliveryOtpVerified && (
                              <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[#2E7D32] text-[10px] font-bold">
                                OTP Verified
                              </span>
                            )}
                          </div>

                          <div className="text-xs text-slate-700 flex flex-wrap gap-x-3 gap-y-0.5">
                            <span className="font-bold">{ord.name}</span>
                            <span className="font-mono text-slate-500">PIN {pincode || '110039'}</span>
                            <span>
                              Provider:{' '}
                              <span className="font-semibold text-slate-900">
                                {ord.providerName || ord.courierName || 'In-House Delivery Partners'}
                              </span>
                            </span>
                            {ord.deliveryBoyName && (
                              <span className="text-[#2874F0] font-semibold">
                                Rider: {ord.deliveryBoyName}
                              </span>
                            )}
                          </div>

                          <div className="text-[11px] font-mono text-slate-500 flex flex-wrap gap-x-4 gap-y-0.5">
                            {ord.bookingId && <span>Booking: {ord.bookingId}</span>}
                            {ord.trackingId && <span>AWB/Tracking: {ord.trackingId}</span>}
                            <span>Charge: {formatINR(ord.deliveryCharge ?? ord.deliveryFee ?? 0)}</span>
                            {latestEvent && (
                              <span className="font-sans text-slate-600">
                                Latest: <strong className="text-slate-800">{latestEvent.label}</strong> (
                                {new Date(latestEvent.timestamp).toLocaleString('en-IN')})
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedReportOrderId(isExpanded ? null : ord.id)
                            }
                            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition"
                          >
                            <i
                              className={`fa-solid ${
                                isExpanded ? 'fa-chevron-up' : 'fa-clock-rotate-left'
                              } text-[11px]`}
                            ></i>
                            <span>
                              Audit Log ({history.length})
                            </span>
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5">
                          <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
                            deliveryActivityHistory · Order #{ord.id}
                          </p>
                          {history.length === 0 ? (
                            <p className="text-xs text-slate-500">
                              No granular delivery audit events recorded yet for this order. Current note:{' '}
                              {ord.trackingNote || 'N/A'}
                            </p>
                          ) : (
                            <div className="space-y-1">
                              {[...history]
                                .sort(
                                  (a, b) =>
                                    new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
                                )
                                .map((ev, idx) => (
                                  <div
                                    key={`${ord.id}_dlv_ev_${idx}_${ev.timestamp}`}
                                    className="bg-white rounded border border-slate-200/80 px-2.5 py-1.5 flex flex-wrap items-baseline justify-between gap-2 text-xs"
                                  >
                                    <div>
                                      <span className="font-bold text-slate-900">{ev.label}</span>
                                      <span className="text-slate-500 ml-1.5 text-[11px]">
                                        by {ev.actor} ({ev.actorRole})
                                      </span>
                                      {ev.note && (
                                        <p className="text-[11px] text-slate-600 mt-0.5">{ev.note}</p>
                                      )}
                                    </div>
                                    <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                                      {new Date(ev.timestamp).toLocaleString('en-IN')}
                                    </span>
                                  </div>
                                ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 4: DELIVERY PROVIDERS CONFIG ==================== */}
      {subTab === 'providers' && (
        <form onSubmit={handleSaveProvidersConfig} className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Delivery Providers &amp; Booking Adapter Settings
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure In-House Delivery Partners (default QR + 4-digit OTP) and external couriers (Shiprocket, Delhivery, Porter). External couriers run in Manual Booking mode unless API credentials are configured externally.
                </p>
              </div>
              {isMasterOwnerSignedIn && (
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="px-4 py-2 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap transition"
                >
                  {savingConfig ? 'Saving...' : 'Save Logistics Config'}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {draftConfig.providers.map((provider) => {
                const isInHouse = provider.id === 'in_house';
                const adapter = getDeliveryProviderAdapter(provider.id);
                const isDefault = draftConfig.defaultProvider === provider.id;

                return (
                  <div
                    key={provider.id}
                    className={`rounded-xl border p-4 space-y-3 ${
                      isDefault ? 'border-[#2874F0] bg-blue-50/25' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-extrabold text-slate-900">{provider.name}</h4>
                          {isDefault && (
                            <span className="px-2 py-0.5 rounded bg-[#2874F0] text-white text-[10px] font-extrabold uppercase">
                              Default
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-semibold text-slate-600 mt-0.5">
                          {adapter.getModeLabel(provider)}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                          <input
                            type="checkbox"
                            checked={provider.enabled}
                            disabled={isInHouse || !isMasterOwnerSignedIn}
                            onChange={(e) => {
                              const nextEnabled = e.target.checked;
                              updateDraftProvider(provider.id, { enabled: nextEnabled });
                              if (!nextEnabled && draftConfig.defaultProvider === provider.id) {
                                setDraftConfig((prev) => ({
                                  ...prev,
                                  defaultProvider: 'in_house',
                                }));
                              }
                            }}
                            className="rounded border-slate-300 text-[#2874F0]"
                          />
                          <span>{isInHouse ? 'Always On' : 'Enabled'}</span>
                        </label>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Default Delivery Charge (₹)
                        </label>
                        <input
                          type="number"
                          min={0}
                          disabled={!isMasterOwnerSignedIn}
                          value={provider.defaultCharge}
                          onChange={(e) =>
                            updateDraftProvider(provider.id, {
                              defaultCharge: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono tabular-nums focus:outline-none focus:border-[#2874F0] disabled:bg-slate-50"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Pickup Hub Pincode
                        </label>
                        <input
                          type="text"
                          maxLength={6}
                          disabled={!isMasterOwnerSignedIn}
                          value={provider.pickupHubPincode}
                          onChange={(e) =>
                            updateDraftProvider(provider.id, {
                              pickupHubPincode: e.target.value.replace(/\D/g, '').slice(0, 6),
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono tabular-nums focus:outline-none focus:border-[#2874F0] disabled:bg-slate-50"
                        />
                      </div>
                    </div>

                    {!isInHouse && (
                      <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
                        <span className="font-bold">Manual / In-House Booking Mode:</span> No external {provider.name} API key is configured. Create shipments in your {provider.name} portal and enter the AWB/Tracking ID when booking an order.
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        disabled={!isMasterOwnerSignedIn || !provider.enabled || isDefault}
                        onClick={() =>
                          setDraftConfig((prev) => ({
                            ...prev,
                            defaultProvider: provider.id,
                          }))
                        }
                        className="text-xs font-bold text-[#2874F0] hover:underline disabled:text-slate-400 disabled:no-underline"
                      >
                        {isDefault ? 'Active Default Provider' : 'Set as Default Provider'}
                      </button>
                      <span className="text-[11px] font-mono text-slate-400">
                        Prefix: {adapter.bookingPrefix}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </form>
      )}

      {/* ==================== MODAL: BOOK / REASSIGN DELIVERY ==================== */}
      {bookingOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {bookingAllowReassign
                    ? `Reassign Delivery · Order #${bookingOrder.id}`
                    : `Book Delivery · Order #${bookingOrder.id}`}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {bookingOrder.name} · {bookingOrder.address}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBookingOrder(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleConfirmBooking} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Delivery Provider
                </label>
                <select
                  value={selectedProviderKey}
                  onChange={(e) =>
                    handleProviderSelectionChange(e.target.value as DeliveryProviderKey)
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold focus:outline-none focus:border-[#2874F0]"
                >
                  {enabledProviders.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({getDeliveryProviderAdapter(p.id).getModeLabel(p)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-700">
                <span className="font-bold text-slate-900">Booking Mode: </span>
                {activeBookingAdapter.getModeLabel(activeBookingProviderCfg)}
                {selectedProviderKey !== 'in_house' && (
                  <span className="block text-amber-800 mt-0.5">
                    External API credentials not configured — saving as Manual / In-House Booking with duplicate-booking lock.
                  </span>
                )}
              </div>

              {selectedProviderKey === 'in_house' ? (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Assign In-House Delivery Partner (QR + 4-Digit OTP)
                  </label>
                  <select
                    value={selectedRiderId}
                    onChange={(e) => setSelectedRiderId(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold focus:outline-none focus:border-[#2874F0]"
                  >
                    <option value="">-- Select Approved Active Rider --</option>
                    {activeApprovedRiders.map((r) => (
                      <option key={r.docId || r.id} value={r.docId || r.id}>
                        {r.name} ({r.riderId}) · {r.vehicleArea}
                      </option>
                    ))}
                  </select>
                  {activeApprovedRiders.length === 0 && (
                    <p className="text-[11px] text-rose-600 mt-1">
                      No active approved riders found. Approve or add a rider in Fleet KYC &amp; COD Ledger.
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Manual AWB / Waybill Tracking ID <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={manualTrackingId}
                      onChange={(e) => setManualTrackingId(e.target.value)}
                      placeholder={`Enter ${activeBookingProviderCfg.name} AWB / Waybill number`}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono focus:outline-none focus:border-[#2874F0]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Tracking URL (optional — auto-built if blank)
                    </label>
                    <input
                      type="url"
                      value={manualTrackingUrl}
                      onChange={(e) => setManualTrackingUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-[#2874F0]"
                    />
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Delivery Charge (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={bookingChargeInput}
                    onChange={(e) => setBookingChargeInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono tabular-nums focus:outline-none focus:border-[#2874F0]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Dispatch Note (optional)
                  </label>
                  <input
                    type="text"
                    value={bookingNote}
                    onChange={(e) => setBookingNote(e.target.value)}
                    placeholder="e.g., Main Dispatch Hub morning batch"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-[#2874F0]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setBookingOrder(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingBooking}
                  className="px-4 py-2 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] disabled:opacity-60 text-white text-xs font-bold"
                >
                  {submittingBooking
                    ? 'Booking...'
                    : bookingAllowReassign
                    ? 'Confirm Reassignment'
                    : 'Confirm Booking'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: LOG STRUCTURED DELIVERY FAILURE ==================== */}
      {failureModalOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Log Failed Delivery · Order #{failureModalOrder.id}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Customer &amp; Seller(s) will be notified automatically without duplicate alerts.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFailureModalOrder(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSubmitFailure} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Failed Delivery Status
                </label>
                <div className="space-y-2">
                  {STRUCTURED_DELIVERY_FAILURE_STATUSES.map((statusOption) => (
                    <label
                      key={statusOption}
                      className={`flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer text-xs font-bold ${
                        failureStatusInput === statusOption
                          ? 'border-[#2874F0] bg-blue-50/50 text-slate-900'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="structuredFailureStatus"
                        checked={failureStatusInput === statusOption}
                        onChange={() => setFailureStatusInput(statusOption)}
                        className="text-[#2874F0]"
                      />
                      <span>{statusOption}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Reason Note <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={failureNoteInput}
                  onChange={(e) => setFailureNoteInput(e.target.value)}
                  placeholder="Describe what happened at doorstep or with courier..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-[#2874F0]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setFailureModalOrder(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingFailure}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold"
                >
                  {submittingFailure ? 'Logging...' : 'Log Failure & Notify'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: MASTER ADMIN RE-ATTEMPT / REASSIGN ==================== */}
      {reattemptOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Re-Attempt &amp; Reassignment · Order #{reattemptOrder.id}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Master Admin Action · Last Failure:{' '}
                  <span className="font-bold text-rose-700">
                    {reattemptOrder.deliveryFailureStatus ||
                      reattemptOrder.lastFailedAttemptReason ||
                      'Failed Attempt'}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReattemptOrder(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSubmitReattempt} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    { id: 'reattempt_same', label: 'Same Partner Re-Attempt' },
                    { id: 'reassign_rider', label: 'Reassign Rider (OTP)' },
                    { id: 'reassign_provider', label: 'Switch Courier' },
                  ] as { id: ReattemptActionType; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={opt.id === 'reassign_provider' && externalEnabledProviders.length === 0}
                    onClick={() => setReattemptAction(opt.id)}
                    className={`px-3 py-2 rounded-lg border text-xs font-bold transition ${
                      reattemptAction === opt.id
                        ? 'bg-[#2874F0] text-white border-[#2874F0]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 disabled:opacity-40'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {reattemptAction === 'reassign_rider' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    New In-House Delivery Partner
                  </label>
                  <select
                    value={reattemptRiderId}
                    onChange={(e) => setReattemptRiderId(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold focus:outline-none focus:border-[#2874F0]"
                  >
                    <option value="">-- Select Approved Active Rider --</option>
                    {activeApprovedRiders.map((r) => (
                      <option key={r.docId || r.id} value={r.docId || r.id}>
                        {r.name} ({r.riderId}) · {r.vehicleArea}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {reattemptAction === 'reassign_provider' && (
                <div className="space-y-3 rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      External Courier (Manual Booking Mode)
                    </label>
                    <select
                      value={reattemptProviderKey}
                      onChange={(e) => {
                        const key = e.target.value as DeliveryProviderKey;
                        setReattemptProviderKey(key);
                        const cfg = logisticsConfig.providers.find((p) => p.id === key);
                        if (cfg) setReattemptCharge(String(cfg.defaultCharge));
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold bg-white"
                    >
                      {externalEnabledProviders.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (Manual Booking)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        New AWB / Tracking ID <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={reattemptTrackingId}
                        onChange={(e) => setReattemptTrackingId(e.target.value)}
                        placeholder="Enter AWB / Waybill"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Delivery Charge (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        required
                        value={reattemptCharge}
                        onChange={(e) => setReattemptCharge(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Tracking URL (optional)
                    </label>
                    <input
                      type="url"
                      value={reattemptTrackingUrl}
                      onChange={(e) => setReattemptTrackingUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Re-Attempt / Reassignment Instruction <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={reattemptNote}
                  onChange={(e) => setReattemptNote(e.target.value)}
                  placeholder="e.g. Verified landmark with customer; retry between 4 PM – 6 PM."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-[#2874F0]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setReattemptOrder(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingReattempt}
                  className="px-4 py-2 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] disabled:opacity-60 text-white text-xs font-bold"
                >
                  {submittingReattempt ? 'Saving...' : 'Confirm Re-Attempt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
