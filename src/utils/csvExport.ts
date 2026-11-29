import {
  Category,
  DEFAULT_SELLER_COMMISSION_PERCENT,
  Order,
  Product,
  PromoCode,
  SellerFinanceLedger,
  SellerProfile,
  StoreSettings,
  User,
  WarehouseHub,
  extractPincodeFromAddress,
  getOrderDeliveryReportStatus,
  getOrderStatusLabel,
  isOnlinePaidOrder,
  normalizeSellerStatus,
  sanitizeCommissionPercent,
} from '../types';

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function buildOrdersCsvContent(
  orders: Order[],
  commissionPercent: number = DEFAULT_SELLER_COMMISSION_PERCENT
): string {
  const cleanPct = sanitizeCommissionPercent(commissionPercent, DEFAULT_SELLER_COMMISSION_PERCENT);
  const headers = [
    'Order ID',
    'Date',
    'Customer Name',
    'Pincode',
    'Items',
    'Payment Mode',
    'Payment Status',
    'Payment Ref ID',
    'Subtotal (INR)',
    `Platform Commission ${cleanPct}% (INR)`,
    'Delivery Fee (INR)',
    'Final Total (INR)',
    'Order Status',
  ];

  const rows = orders.map((ord) => {
    const itemsSubtotal =
      typeof ord.subtotal === 'number'
        ? roundMoney(ord.subtotal)
        : roundMoney(
            (ord.items || []).reduce(
              (sum, it) => sum + Number(it.price || 0) * Number(it.quantity || 0),
              0
            )
          );

    const isDelivered = ord.status === 'Delivered';

    const commission = isDelivered
      ? roundMoney(itemsSubtotal * (cleanPct / 100))
      : 0;

    const deliveryFee = roundMoney(Number(ord.deliveryFee || 0));
    const finalTotal = roundMoney(Number(ord.total_amount ?? ord.total ?? itemsSubtotal));
    const pincode = extractPincodeFromAddress(ord.address, ord.pincode) || '110039';
    const onlinePaid = isOnlinePaidOrder(ord);
    const paymentMode = onlinePaid ? 'Razorpay Online' : 'COD';
    const paymentStatus =
      ord.paymentStatus ||
      (ord.status === 'Refunded'
        ? 'REFUNDED'
        : onlinePaid
        ? 'PAID'
        : isDelivered
        ? 'PAID'
        : 'COD');
    const paymentRefId = ord.razorpayPaymentId || ord.razorpay_payment_id || '-';
    const itemsSummary = (ord.items || [])
      .map((it) => `${it.product_name} x${it.quantity}`)
      .join(' | ');

    const formattedDate = new Date(ord.created_at).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    return [
      `#${ord.id}`,
      formattedDate,
      ord.name || 'Customer',
      pincode,
      itemsSummary,
      paymentMode,
      paymentStatus,
      paymentRefId,
      itemsSubtotal.toFixed(2),
      commission.toFixed(2),
      deliveryFee.toFixed(2),
      finalTotal.toFixed(2),
      getOrderStatusLabel(ord.status),
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  // Prepend UTF-8 BOM so Microsoft Excel & Google Sheets open Indian text cleanly
  return '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function exportOrdersToCsv(
  orders: Order[],
  filenamePrefix = 'smart-basket-orders',
  commissionPercent: number = DEFAULT_SELLER_COMMISSION_PERCENT
): {
  exportedCount: number;
  filename: string;
} {
  const csv = buildOrdersCsvContent(orders, commissionPercent);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `${filenamePrefix}-${dateStamp}.csv`;

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { exportedCount: orders.length, filename };
}

export function buildGstSalesCsvContent(orders: Order[]): string {
  const headers = [
    'Invoice Number',
    'Order ID',
    'Order Date',
    'Customer Name',
    'Delivery Pincode',
    'Payment Mode',
    'Razorpay Payment ID',
    'Taxable Value (INR)',
    'CGST 9% (INR)',
    'SGST 9% (INR)',
    'Total GST 18% (INR)',
    'Grand Total (INR)',
    'Order Status',
  ];

  const rows = orders.map((ord) => {
    const grandTotal = roundMoney(Number(ord.total_amount ?? ord.total ?? 0));
    const isVoided = ord.status === 'Cancelled' || ord.status === 'Refunded';
    const taxableValue = isVoided ? 0 : roundMoney(grandTotal / 1.18);
    const totalGst = isVoided ? 0 : roundMoney(grandTotal - taxableValue);
    const cgst = isVoided ? 0 : roundMoney(totalGst / 2);
    const sgst = isVoided ? 0 : roundMoney(totalGst - cgst);
    const pincode = extractPincodeFromAddress(ord.address, ord.pincode) || '110039';
    const paymentMode = isOnlinePaidOrder(ord) ? 'Razorpay Online' : 'COD';

    const formattedDate = new Date(ord.created_at).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    return [
      `INV-SB-${ord.id}`,
      `#${ord.id}`,
      formattedDate,
      ord.name || 'Customer',
      pincode,
      paymentMode,
      ord.razorpayPaymentId || '-',
      taxableValue.toFixed(2),
      cgst.toFixed(2),
      sgst.toFixed(2),
      totalGst.toFixed(2),
      (isVoided ? 0 : grandTotal).toFixed(2),
      getOrderStatusLabel(ord.status),
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function exportGstSalesReportCsv(
  orders: Order[],
  filenamePrefix = 'smart-basket-gst-sales-report'
): { exportedCount: number; filename: string } {
  const csv = buildGstSalesCsvContent(orders);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `${filenamePrefix}-${dateStamp}.csv`;

  triggerDownload(csv, filename, 'text/csv;charset=utf-8;');

  return { exportedCount: orders.length, filename };
}

export function exportProductsToCsv(
  products: Product[],
  categories: Category[] = [],
  warehouses: WarehouseHub[] = []
): { exportedCount: number; filename: string } {
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const whNameMap = new Map(warehouses.map((w) => [w.id, w.name]));

  const headers = [
    'Product ID',
    'Name',
    'Category',
    'Price (INR)',
    'MRP (INR)',
    'Total Stock',
    'Warehouse Allocation',
    'Seller',
    'Rating',
    'Reviews',
    'Created At',
  ];

  const rows = products.map((p) => {
    const whSummary = p.warehouseStock
      ? Object.entries(p.warehouseStock)
          .map(([id, qty]) => `${whNameMap.get(id) || id}: ${qty}`)
          .join(' | ')
      : `Bawana Main Hub - 110039: ${p.stock}`;
    return [
      p.id,
      p.name,
      catMap.get(p.cat_id) || `Cat #${p.cat_id}`,
      roundMoney(p.price).toFixed(2),
      p.mrp ? roundMoney(p.mrp).toFixed(2) : '',
      p.stock,
      whSummary,
      p.sellerName || p.sellerEmail || 'Smart Basket Official',
      p.rating || 0,
      p.reviews || 0,
      p.created_at,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  const csv = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `smart-basket-products-${dateStamp}.csv`;
  triggerDownload(csv, filename, 'text/csv;charset=utf-8;');
  return { exportedCount: products.length, filename };
}

export function exportSellersToCsv(
  sellers: SellerProfile[]
): { exportedCount: number; filename: string } {
  const headers = [
    'Seller ID',
    'Store Name',
    'Owner Name',
    'Email',
    'Phone',
    'GST / PAN',
    'Pickup Address',
    'Pickup Pincode',
    'Payout Account',
    'Status',
    'Total Paid Out (INR)',
    'Pending Payout (INR)',
    'Joined On',
  ];

  const rows = sellers.map((s) =>
    [
      s.id,
      s.storeName,
      s.ownerName,
      s.email,
      s.phone,
      s.gstOrPan || '',
      s.pickupAddress,
      s.pickupPincode || '',
      s.payoutAccount || '',
      normalizeSellerStatus(s.status),
      roundMoney(s.totalPaidOut || 0).toFixed(2),
      roundMoney(s.pendingPayoutAmount || 0).toFixed(2),
      s.created_at,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csv = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `smart-basket-sellers-${dateStamp}.csv`;
  triggerDownload(csv, filename, 'text/csv;charset=utf-8;');
  return { exportedCount: sellers.length, filename };
}

export function exportUsersToCsv(users: User[]): { exportedCount: number; filename: string } {
  const headers = [
    'User ID',
    'Name',
    'Email',
    'Phone',
    'Role',
    'Status',
    'Smart Coins',
    'Referral Code',
    'Address',
    'Joined On',
  ];

  const rows = users.map((u) =>
    [
      u.uid || u.id,
      u.name,
      u.email,
      u.phone,
      u.role || 'customer',
      u.status || 'active',
      u.smartCoinsBalance || 0,
      u.referralCode || '',
      u.address || '',
      u.created_at,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csv = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `smart-basket-customers-${dateStamp}.csv`;
  triggerDownload(csv, filename, 'text/csv;charset=utf-8;');
  return { exportedCount: users.length, filename };
}

export function exportFullStoreBackupJson(payload: {
  storeSettings?: StoreSettings;
  warehouses: WarehouseHub[];
  categories: Category[];
  products: Product[];
  orders: Order[];
  sellers: SellerProfile[];
  users: User[];
  promos?: PromoCode[];
}): { filename: string; recordCount: number } {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `smart-basket-full-backup-${dateStamp}.json`;
  const bundle = {
    schemaVersion: '1.0',
    brand: 'Smart Basket (Bawana, Delhi - 110039)',
    exportedAt: new Date().toISOString(),
    counts: {
      warehouses: payload.warehouses.length,
      categories: payload.categories.length,
      products: payload.products.length,
      orders: payload.orders.length,
      sellers: payload.sellers.length,
      customers: payload.users.length,
      promos: payload.promos?.length || 0,
    },
    data: payload,
  };

  triggerDownload(JSON.stringify(bundle, null, 2), filename, 'application/json;charset=utf-8;');
  const recordCount =
    payload.products.length +
    payload.orders.length +
    payload.sellers.length +
    payload.users.length;
  return { filename, recordCount };
}

export function exportSellerSettlementStatementCsv(params: {
  seller: SellerProfile;
  ledger: SellerFinanceLedger;
  storeSettings?: StoreSettings;
}): { filename: string; rowCount: number } {
  const { seller, ledger } = params;
  const generatedIso = new Date().toISOString();
  const generatedLabel = new Date(generatedIso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const summaryLines: string[][] = [
    ['Smart Basket — Seller Settlement Statement (Bawana, Delhi - 110039)'],
    ['Store Name', seller.storeName, 'Owner Name', seller.ownerName],
    [
      'Seller Application ID',
      seller.applicationId || seller.id,
      'Payout UPI / Bank',
      seller.payoutAccount || 'Not Configured',
    ],
    ['Generated On', generatedLabel, 'Effective Commission %', `${ledger.effectiveCommissionPercent}%`],
    [],
    ['Summary Metric', 'Amount (INR)', 'Notes'],
    ['Total Sales (All Orders)', ledger.totalSales.toFixed(2), `${ledger.totalOrderCount} unique order(s)`],
    [
      'Gross Earnings (Delivered)',
      ledger.grossDeliveredEarnings.toFixed(2),
      `${ledger.deliveredOrderCount} delivered order(s)`,
    ],
    [
      'Platform Commission Deducted',
      ledger.platformCommissionDeducted.toFixed(2),
      ledger.hasCustomSellerCommission
        ? `Custom Seller Rate (${ledger.effectiveCommissionPercent}%)`
        : ledger.usesCategoryCommissions
        ? 'Category-Wise Commission Applied'
        : `Global Rate (${ledger.effectiveCommissionPercent}%)`,
    ],
    [
      'Refund / Cancellation Adjustments',
      ledger.refundCancellationAdjustments.toFixed(2),
      `${ledger.adjustmentOrderCount} unique voided/refunded order(s) (deduplicated)`,
    ],
    ['Net Delivered Earnings', ledger.netDeliveredEarnings.toFixed(2), 'Gross Delivered - Commission'],
    [
      'Pending Settlement (Delivered)',
      ledger.pendingSettlementTotal.toFixed(2),
      `Available: INR ${ledger.availableForSettlement.toFixed(2)} | Requested: INR ${ledger.pendingRequestedSettlement.toFixed(2)}`,
    ],
    ['Completed Settlements', ledger.completedSettlements.toFixed(2), 'Verified payouts settled by Master Admin'],
    [],
    [
      'Date',
      'Entry Type',
      'Reference / Order ID',
      'Status',
      'Items / Account',
      'Categories',
      'Gross Amount (INR)',
      'Commission %',
      'Commission Deducted (INR)',
      'Refund / Cancel Adjustment (INR)',
      'Net Seller Impact (INR)',
      'Settlement Ref / Notes',
    ],
  ];

  const orderCsvRows: string[][] = ledger.orderRows.map((row) => [
    new Date(row.date).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    row.entryType === 'delivered_credit'
      ? 'Delivered Order Credit'
      : row.entryType === 'refund_adjustment'
      ? 'Refund / Cancellation Adjustment'
      : 'In-Progress Order',
    `#${row.orderId}`,
    getOrderStatusLabel(row.status),
    row.itemsSummary,
    row.categoriesSummary,
    row.grossAmount.toFixed(2),
    `${row.commissionPercent}%`,
    row.commissionDeducted.toFixed(2),
    row.adjustmentDeducted.toFixed(2),
    row.netImpact.toFixed(2),
    row.note,
  ]);

  const payoutCsvRows: string[][] = ledger.payoutRows.map((rec) => [
    new Date(rec.date).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    rec.status === 'paid'
      ? 'Completed Settlement'
      : rec.status === 'rejected'
      ? 'Rejected Payout Request'
      : 'Pending Payout Request',
    rec.id,
    rec.status.toUpperCase(),
    rec.payoutAccount,
    'Settlement',
    '0.00',
    '0%',
    '0.00',
    '0.00',
    rec.status === 'paid' ? `-${rec.amount.toFixed(2)}` : '0.00',
    rec.utrNumber
      ? `UTR: ${rec.utrNumber}`
      : rec.rejectionReason
      ? `Rejected: ${rec.rejectionReason}`
      : 'Pending Master Admin approval',
  ]);

  const allLines = [...summaryLines, ...orderCsvRows, ...payoutCsvRows];
  const csv = '\uFEFF' + allLines.map((cols) => cols.map(escapeCsvCell).join(',')).join('\r\n');
  const slug =
    seller.storeName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'seller';
  const dateStamp = generatedIso.slice(0, 10);
  const filename = `smart-basket-${slug}-settlement-statement-${dateStamp}.csv`;

  triggerDownload(csv, filename, 'text/csv;charset=utf-8;');
  return { filename, rowCount: orderCsvRows.length + payoutCsvRows.length };
}

export function exportDeliveryLogsToCsv(
  orders: Order[],
  filterLabel: string = 'all'
): { filename: string; rowCount: number } {
  const headers = [
    'Order ID',
    'Order Date',
    'Customer Name',
    'Delivery Pincode',
    'Delivery Milestone Status',
    'Order Status',
    'Delivery Provider',
    'Booking Mode',
    'Booking ID',
    'Tracking / AWB ID',
    'Assigned Rider',
    'Delivery Charge (INR)',
    'OTP Verified',
    'Failed Attempts',
    'Latest Failure Status',
    'Picked Up At',
    'Out for Delivery At',
    'Delivered At',
    'Latest Delivery Event',
    'Latest Delivery Timestamp',
  ];

  const fmtTs = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const rows = orders.map((order) => {
    const reportStatus = getOrderDeliveryReportStatus(order) || 'Unassigned';
    const history = Array.isArray(order.deliveryActivityHistory)
      ? order.deliveryActivityHistory
      : [];
    const latestEvent = history.length > 0 ? history[history.length - 1] : null;
    const provider =
      order.providerName ||
      order.courierName ||
      (order.deliveryBoyName ? 'In-House Delivery Partners' : 'Unassigned');
    const modeLabel =
      order.deliveryBookingMode === 'manual_external'
        ? 'Manual External'
        : order.deliveryBookingMode === 'in_house' || order.dispatchMode === 'rider'
        ? 'In-House (QR+OTP)'
        : order.dispatchMode === 'courier'
        ? 'Manual External'
        : 'Not Booked';
    const attemptsCount = Array.isArray(order.deliveryAttempts)
      ? order.deliveryAttempts.length
      : 0;
    const failureLabel =
      order.deliveryFailureStatus || order.lastFailedAttemptReason || '';

    return [
      `#${order.id}`,
      fmtTs(order.created_at),
      order.name || '',
      extractPincodeFromAddress(order.address, order.pincode),
      reportStatus,
      getOrderStatusLabel(order.status),
      provider,
      modeLabel,
      order.bookingId || '',
      order.trackingId || '',
      order.deliveryBoyName || '',
      roundMoney(order.deliveryCharge ?? order.deliveryFee ?? 0).toFixed(2),
      order.deliveryOtpVerified ? 'Yes' : 'No',
      String(attemptsCount),
      failureLabel,
      fmtTs(order.pickupScannedAt || order.readyForPickupAt),
      fmtTs(order.deliveryOutForDeliveryAt),
      fmtTs(order.deliveredAt),
      latestEvent ? `${latestEvent.label}${latestEvent.note ? ` (${latestEvent.note})` : ''}` : (order.trackingNote || ''),
      fmtTs(latestEvent?.timestamp || order.deliveredAt || order.deliveryOutForDeliveryAt || order.shippedAt || order.deliveryBookedAt),
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  const csv = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
  const slug = filterLabel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'all';
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `smart-basket-delivery-logs-${slug}-${dateStamp}.csv`;

  triggerDownload(csv, filename, 'text/csv;charset=utf-8;');
  return { filename, rowCount: rows.length };
}


