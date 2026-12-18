import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  History,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  PublicSellerDirectoryItem,
  doesOrderMatchUser,
  subscribeAllOrdersFirestore,
  subscribeAllSellersFirestore,
  subscribeSellerOrdersFirestore,
  subscribeSellerProfileFirestore,
} from '../services/firestoreService';
import {
  Category,
  Order,
  OrderItem,
  Product,
  SellerProfile,
  StoreSettings,
  User,
  formatINR,
} from '../types';

export type InvoiceModuleRole = 'admin' | 'seller' | 'customer';

export interface TaxRateConfig {
  id: string;
  label: string;
  ratePercent: number;
  description?: string;
}

export interface ProductTaxClassification {
  id: string;
  scope: 'product' | 'category';
  targetId: string;
  targetName: string;
  classificationName: string;
  hsnSacCode: string;
  taxRatePercent: number;
}

export interface SellerGstProfile {
  sellerKey: string;
  sellerId?: string;
  sellerEmail?: string;
  storeName: string;
  legalBusinessName: string;
  ownerName?: string;
  phone?: string;
  email?: string;
  address: string;
  city?: string;
  state: string;
  pincode?: string;
  gstRegistered: boolean;
  gstin: string;
  gstScheme: 'regular' | 'composition';
  pricingMode: 'tax_inclusive' | 'tax_exclusive';
  defaultTaxRatePercent: number;
  deliveryTaxRatePercent: number;
  taxRates: TaxRateConfig[];
  productClassifications: ProductTaxClassification[];
  updatedAt: string;
}

export interface OriginalInvoiceSnapshot {
  invoiceNumber: string;
  orderId: number;
  orderDisplayId: string;
  invoiceDateIso: string;
  sellerName: string;
  sellerGstin: string;
  customerName: string;
  itemsCount: number;
  itemsSubtotal: number;
  totalDiscounts: number;
  deliveryCharges: number;
  totalTaxableValue: number;
  totalTaxAmount: number;
  totalPayableAmount: number;
  capturedAt: string;
}

export interface PersistedInvoiceRecord {
  invoiceKey: string;
  invoiceNumber: string;
  financialYear: string;
  sequenceNumber: number;
  orderId: number;
  orderDocId?: string;
  sellerScopeKey: string;
  generatedAt: string;
  originalSnapshot?: OriginalInvoiceSnapshot;
}

interface InvoiceRegistryStore {
  byKey: Record<string, PersistedInvoiceRecord>;
  seqByFy: Record<string, number>;
}

export interface AdminInvoiceSettings {
  invoicePrefix: string;
  creditNotePrefix: string;
  defaultGstScheme: 'regular' | 'composition';
  defaultPricingMode: 'tax_inclusive' | 'tax_exclusive';
  defaultGstRatePercent: number;
  defaultDeliveryTaxRatePercent: number;
  footerNote: string;
  updatedAt: string;
  updatedBy: string;
}

export type InvoiceAdjustmentType = 'credit_note' | 'correction_note';

export const ADJUSTMENT_REASON_OPTIONS = [
  'Sales Return / Refund',
  'Post-Sale Discount / Price Reduction',
  'Tax Rate / HSN Correction',
  'Billing Details Correction',
  'Damaged / Short Supply',
  'Other Adjustment',
] as const;

export interface InvoiceAdjustmentRecord {
  id: string;
  noteNumber: string;
  type: InvoiceAdjustmentType;
  originalInvoiceKey: string;
  originalInvoiceNumber: string;
  orderId: number;
  orderDisplayId: string;
  sellerKey: string;
  sellerName: string;
  customerName: string;
  originalTotalPayable: number;
  originalTaxAmount: number;
  adjustmentAmount: number;
  taxAdjustmentAmount: number;
  revisedNetPayable: number;
  reason: string;
  notes: string;
  createdAt: string;
  createdBy: string;
  createdByEmail: string;
  originalSnapshot: OriginalInvoiceSnapshot;
}

export type InvoiceAuditAction =
  | 'viewed'
  | 'modified'
  | 'exported'
  | 'credit_note_issued'
  | 'correction_issued'
  | 'pdf_downloaded'
  | 'printed';

export type InvoiceAuditCategory =
  | 'invoice'
  | 'admin_settings'
  | 'seller_gst'
  | 'credit_note'
  | 'report_export';

export interface InvoiceAuditLogEntry {
  id: string;
  timestamp: string;
  action: InvoiceAuditAction;
  category: InvoiceAuditCategory;
  actorName: string;
  actorEmail: string;
  actorRole: InvoiceModuleRole;
  targetRef: string;
  details: string;
}

export interface ComputedInvoiceLine {
  index: number;
  productId: number;
  productName: string;
  variant?: string;
  quantity: number;
  unitPrice: number;
  grossAmount: number;
  itemDiscount: number;
  taxableValue: number;
  classificationLabel: string;
  hsnSacCode: string;
  taxRatePercent: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTaxAmount: number;
  lineTotal: number;
}

export interface TaxSlabBreakup {
  classificationLabel: string;
  hsnSacCode: string;
  ratePercent: number;
  taxableValue: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  totalTax: number;
}

export interface ComputedInvoiceData {
  invoiceKey: string;
  invoiceNumber: string | null;
  isEligibleCompleted: boolean;
  isCancelled: boolean;
  eligibilityReason: string;
  documentTitle: 'TAX INVOICE' | 'BILL OF SUPPLY' | 'RETAIL INVOICE' | 'PROFORMA SUMMARY';
  order: Order;
  orderDisplayId: string;
  invoiceDateLabel: string;
  invoiceDateIso: string;
  sellerProfile: SellerGstProfile;
  customerBilling: {
    name: string;
    phone: string;
    email: string;
    address: string;
    pincode: string;
    state: string;
  };
  placeOfSupply: string;
  supplyType: 'intra_state' | 'inter_state' | 'non_gst';
  isGstApplicable: boolean;
  lines: ComputedInvoiceLine[];
  taxBreakup: TaxSlabBreakup[];
  itemsGrossSubtotal: number;
  productDiscount: number;
  couponCode: string;
  couponDiscount: number;
  smartCoinsDiscount: number;
  totalDiscounts: number;
  deliveryCharges: number;
  deliveryTaxAmount: number;
  platformFee: number;
  totalTaxableValue: number;
  totalCgst: number;
  totalSgst: number;
  totalIgst: number;
  totalTaxAmount: number;
  totalPayableAmount: number;
  amountInWords: string;
  isPartialSellerView: boolean;
}

const INVOICE_REGISTRY_STORAGE_KEY = 'smart_basket_invoice_registry_v1';
const SELLER_GST_PROFILES_STORAGE_KEY = 'smart_basket_seller_gst_profiles_v1';
const ADMIN_INVOICE_SETTINGS_STORAGE_KEY = 'smart_basket_admin_invoice_settings_v1';
const INVOICE_ADJUSTMENTS_STORAGE_KEY = 'smart_basket_invoice_adjustments_v1';
const INVOICE_AUDIT_LOG_STORAGE_KEY = 'smart_basket_invoice_audit_log_v1';

const GST_PROFILES_EVENT = 'smart-basket-gst-profiles-updated';
const INVOICE_REGISTRY_EVENT = 'smart-basket-invoice-registry-updated';
const ADMIN_SETTINGS_EVENT = 'smart-basket-admin-invoice-settings-updated';
const ADJUSTMENTS_EVENT = 'smart-basket-invoice-adjustments-updated';
const AUDIT_LOG_EVENT = 'smart-basket-invoice-audit-log-updated';

const DEFAULT_ADMIN_INVOICE_SETTINGS: AdminInvoiceSettings = {
  invoicePrefix: 'SB-INV',
  creditNotePrefix: 'SB-CN',
  defaultGstScheme: 'regular',
  defaultPricingMode: 'tax_inclusive',
  defaultGstRatePercent: 18,
  defaultDeliveryTaxRatePercent: 0,
  footerNote:
    'Thank you for shopping with Smart Basket. Goods once sold are governed by Smart Basket return and warranty policies.',
  updatedAt: '',
  updatedBy: 'System Default',
};

const INDIAN_GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const INDIAN_STATES: readonly string[] = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  'Andaman and Nicobar Islands',
  'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Jammu and Kashmir',
  'Ladakh',
  'Lakshadweep',
  'Puducherry',
];

const DEFAULT_TAX_RATES: TaxRateConfig[] = [
  { id: 'gst-0', label: 'Exempt / Nil Rated', ratePercent: 0, description: 'Unprocessed groceries, fresh produce, essential items' },
  { id: 'gst-5', label: 'Essential Goods GST', ratePercent: 5, description: 'Packaged staples, basic apparel & household essentials' },
  { id: 'gst-12', label: 'Standard Reduced GST', ratePercent: 12, description: 'Processed foods, mid-tier apparel & home goods' },
  { id: 'gst-18', label: 'Standard GST', ratePercent: 18, description: 'Electronics, mobiles, personal care & general merchandise' },
  { id: 'gst-28', label: 'Luxury / Demerit GST', ratePercent: 28, description: 'Premium appliances & high-bracket goods' },
];

function roundCurrency(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

function normalizeText(value?: string | null): string {
  return String(value || '').trim().toLowerCase();
}

export function isValidIndianGstin(gstin: string): boolean {
  return INDIAN_GSTIN_REGEX.test(gstin.trim().toUpperCase());
}

export function isOrderCancelled(order: Pick<Order, 'status' | 'cancelledAt'>): boolean {
  const status = normalizeText(order.status);
  return status === 'cancelled' || status === 'canceled' || Boolean(order.cancelledAt);
}

export function isOrderEligibleForInvoice(order: Order): boolean {
  if (isOrderCancelled(order)) return false;
  const paymentStatus = normalizeText(order.paymentStatus);
  if (paymentStatus === 'failed' || paymentStatus === 'pending_payment') return false;
  const status = normalizeText(order.status);
  if (status === 'delivered' || status === 'completed') return true;
  if (order.deliveredAt && status !== 'cancelled' && status !== 'canceled') return true;
  return false;
}

function getIndianFinancialYearCode(isoDate: string): string {
  const parsed = new Date(isoDate);
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  const startYearShort = String(startYear % 100).padStart(2, '0');
  return `FY${startYearShort}${endYearShort}`;
}

function formatInvoiceDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function detectIndianStateFromAddress(address?: string, fallbackState = ''): string {
  const lower = normalizeText(address);
  if (lower) {
    for (const st of INDIAN_STATES) {
      if (lower.includes(st.toLowerCase())) {
        return st;
      }
    }
    if (lower.includes('new delhi') || lower.includes('ncr')) return 'Delhi';
    if (lower.includes('mumbai') || lower.includes('pune') || lower.includes('nagpur')) return 'Maharashtra';
    if (lower.includes('bengaluru') || lower.includes('bangalore') || lower.includes('mysuru')) return 'Karnataka';
    if (lower.includes('chennai') || lower.includes('coimbatore')) return 'Tamil Nadu';
    if (lower.includes('hyderabad') || lower.includes('secunderabad')) return 'Telangana';
    if (lower.includes('kolkata') || lower.includes('howrah')) return 'West Bengal';
    if (lower.includes('ahmedabad') || lower.includes('surat') || lower.includes('vadodara')) return 'Gujarat';
    if (lower.includes('jaipur') || lower.includes('udaipur')) return 'Rajasthan';
    if (lower.includes('lucknow') || lower.includes('noida') || lower.includes('kanpur')) return 'Uttar Pradesh';
    if (lower.includes('gurugram') || lower.includes('gurgaon') || lower.includes('faridabad')) return 'Haryana';
    if (lower.includes('kochi') || lower.includes('thiruvananthapuram')) return 'Kerala';
    if (lower.includes('chandigarh')) return 'Chandigarh';
    if (lower.includes('patna')) return 'Bihar';
    if (lower.includes('bhopal') || lower.includes('indore')) return 'Madhya Pradesh';
  }
  return fallbackState.trim();
}

function numberToIndianWords(amount: number): string {
  const rounded = Math.max(0, Math.round(amount));
  if (rounded === 0) return 'Rupees Zero Only';

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const convertTwoDigits = (n: number): string => {
    if (n < 20) return ones[n];
    return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`.trim();
  };

  const convertThreeDigits = (n: number): string => {
    if (n === 0) return '';
    const hundreds = Math.floor(n / 100);
    const rest = n % 100;
    const parts: string[] = [];
    if (hundreds > 0) parts.push(`${ones[hundreds]} Hundred`);
    if (rest > 0) parts.push(convertTwoDigits(rest));
    return parts.join(' ');
  };

  let remaining = rounded;
  const crore = Math.floor(remaining / 10000000);
  remaining %= 10000000;
  const lakh = Math.floor(remaining / 100000);
  remaining %= 100000;
  const thousand = Math.floor(remaining / 1000);
  remaining %= 1000;

  const segments: string[] = [];
  if (crore > 0) segments.push(`${convertThreeDigits(crore)} Crore`);
  if (lakh > 0) segments.push(`${convertTwoDigits(lakh)} Lakh`);
  if (thousand > 0) segments.push(`${convertTwoDigits(thousand)} Thousand`);
  if (remaining > 0) segments.push(convertThreeDigits(remaining));

  const paise = Math.round((Math.max(0, amount) - Math.floor(Math.max(0, amount))) * 100);
  if (paise > 0) {
    return `Rupees ${segments.join(' ')} and ${convertTwoDigits(paise)} Paise Only`;
  }
  return `Rupees ${segments.join(' ')} Only`;
}

function loadInvoiceRegistry(): InvoiceRegistryStore {
  try {
    const raw = localStorage.getItem(INVOICE_REGISTRY_STORAGE_KEY);
    if (!raw) return { byKey: {}, seqByFy: {} };
    const parsed = JSON.parse(raw) as Partial<InvoiceRegistryStore>;
    return {
      byKey: parsed.byKey && typeof parsed.byKey === 'object' ? parsed.byKey : {},
      seqByFy: parsed.seqByFy && typeof parsed.seqByFy === 'object' ? parsed.seqByFy : {},
    };
  } catch {
    return { byKey: {}, seqByFy: {} };
  }
}

function saveInvoiceRegistry(store: InvoiceRegistryStore): void {
  try {
    localStorage.setItem(INVOICE_REGISTRY_STORAGE_KEY, JSON.stringify(store));
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent(INVOICE_REGISTRY_EVENT));
    }, 0);
  } catch {
    // Ignore storage quota errors
  }
}

function loadSellerGstProfiles(): Record<string, SellerGstProfile> {
  try {
    const raw = localStorage.getItem(SELLER_GST_PROFILES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, SellerGstProfile>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveSellerGstProfiles(profiles: Record<string, SellerGstProfile>): void {
  try {
    localStorage.setItem(SELLER_GST_PROFILES_STORAGE_KEY, JSON.stringify(profiles));
    window.dispatchEvent(new CustomEvent(GST_PROFILES_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

function sanitizePrefix(raw: string, fallback: string): string {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 14);
  return cleaned || fallback;
}

function loadAdminInvoiceSettings(): AdminInvoiceSettings {
  try {
    const raw = localStorage.getItem(ADMIN_INVOICE_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ADMIN_INVOICE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AdminInvoiceSettings>;
    return {
      invoicePrefix: sanitizePrefix(parsed.invoicePrefix || '', DEFAULT_ADMIN_INVOICE_SETTINGS.invoicePrefix),
      creditNotePrefix: sanitizePrefix(
        parsed.creditNotePrefix || '',
        DEFAULT_ADMIN_INVOICE_SETTINGS.creditNotePrefix
      ),
      defaultGstScheme:
        parsed.defaultGstScheme === 'composition' ? 'composition' : 'regular',
      defaultPricingMode:
        parsed.defaultPricingMode === 'tax_exclusive' ? 'tax_exclusive' : 'tax_inclusive',
      defaultGstRatePercent: Number.isFinite(Number(parsed.defaultGstRatePercent))
        ? Math.max(0, Math.min(100, Number(parsed.defaultGstRatePercent)))
        : DEFAULT_ADMIN_INVOICE_SETTINGS.defaultGstRatePercent,
      defaultDeliveryTaxRatePercent: Number.isFinite(Number(parsed.defaultDeliveryTaxRatePercent))
        ? Math.max(0, Math.min(100, Number(parsed.defaultDeliveryTaxRatePercent)))
        : DEFAULT_ADMIN_INVOICE_SETTINGS.defaultDeliveryTaxRatePercent,
      footerNote:
        typeof parsed.footerNote === 'string' && parsed.footerNote.trim()
          ? parsed.footerNote.trim()
          : DEFAULT_ADMIN_INVOICE_SETTINGS.footerNote,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : 'System Default',
    };
  } catch {
    return { ...DEFAULT_ADMIN_INVOICE_SETTINGS };
  }
}

function saveAdminInvoiceSettings(settings: AdminInvoiceSettings): void {
  try {
    localStorage.setItem(ADMIN_INVOICE_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(new CustomEvent(ADMIN_SETTINGS_EVENT));
  } catch {
    // Ignore storage errors
  }
}

function loadInvoiceAdjustments(): InvoiceAdjustmentRecord[] {
  try {
    const raw = localStorage.getItem(INVOICE_ADJUSTMENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as InvoiceAdjustmentRecord[]) : [];
  } catch {
    return [];
  }
}

function saveInvoiceAdjustments(records: InvoiceAdjustmentRecord[]): void {
  try {
    localStorage.setItem(INVOICE_ADJUSTMENTS_STORAGE_KEY, JSON.stringify(records));
    window.dispatchEvent(new CustomEvent(ADJUSTMENTS_EVENT));
  } catch {
    // Ignore storage errors
  }
}

function loadInvoiceAuditLogs(): InvoiceAuditLogEntry[] {
  try {
    const raw = localStorage.getItem(INVOICE_AUDIT_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as InvoiceAuditLogEntry[]) : [];
  } catch {
    return [];
  }
}

function appendInvoiceAuditLog(
  entry: Omit<InvoiceAuditLogEntry, 'id' | 'timestamp'>
): InvoiceAuditLogEntry {
  const fullEntry: InvoiceAuditLogEntry = {
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  try {
    const existing = loadInvoiceAuditLogs();
    const updated = [fullEntry, ...existing].slice(0, 500);
    localStorage.setItem(INVOICE_AUDIT_LOG_STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent(AUDIT_LOG_EVENT));
  } catch {
    // Ignore storage errors
  }
  void setDoc(
    doc(db, 'invoice_audit_logs', sanitizeFirestoreDocId(fullEntry.id)),
    fullEntry
  ).catch(() => {
    // Non-blocking fallback
  });
  return fullEntry;
}

function formatAuditTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso || '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function sanitizeFirestoreDocId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'default';
}

function resolveSellerScopeKey(
  sellerId?: string,
  sellerEmail?: string,
  sellerName?: string
): string {
  const cleanId = String(sellerId || '').trim();
  if (cleanId) return cleanId;
  const cleanEmail = normalizeText(sellerEmail);
  if (cleanEmail) return `email:${cleanEmail}`;
  const cleanName = normalizeText(sellerName);
  if (cleanName) return `store:${cleanName}`;
  return 'smart_basket_store';
}

function getOrGenerateUniqueInvoiceRecord(
  order: Order,
  sellerScopeKey: string,
  isPartialSellerView: boolean,
  invoicePrefixOverride?: string
): PersistedInvoiceRecord | null {
  if (!isOrderEligibleForInvoice(order)) return null;

  const orderKey = order.docId || `order_${order.id}`;
  const invoiceKey = isPartialSellerView ? `${orderKey}::${sellerScopeKey}` : orderKey;

  const registry = loadInvoiceRegistry();
  const existing = registry.byKey[invoiceKey];
  // Strictly preserve original historical invoice number once issued
  if (existing && existing.invoiceNumber) {
    return existing;
  }

  const adminConfig = loadAdminInvoiceSettings();
  const prefix = sanitizePrefix(
    invoicePrefixOverride || adminConfig.invoicePrefix,
    DEFAULT_ADMIN_INVOICE_SETTINGS.invoicePrefix
  );

  const invoiceIso = order.deliveredAt || order.created_at || order.createdAt || new Date().toISOString();
  const financialYear = getIndianFinancialYearCode(invoiceIso);
  const usedNumbers = new Set(Object.values(registry.byKey).map((r) => r.invoiceNumber));

  let seq = Number(registry.seqByFy[financialYear] || 0) + 1;
  const sellerSuffix = isPartialSellerView
    ? `-S${Math.abs(
        sellerScopeKey.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 997, 7)
      )
        .toString()
        .padStart(3, '0')}`
    : '';

  let candidate = `${prefix}-${financialYear}-${String(seq).padStart(5, '0')}${sellerSuffix}`;
  while (usedNumbers.has(candidate)) {
    seq += 1;
    candidate = `${prefix}-${financialYear}-${String(seq).padStart(5, '0')}${sellerSuffix}`;
  }

  const record: PersistedInvoiceRecord = {
    invoiceKey,
    invoiceNumber: candidate,
    financialYear,
    sequenceNumber: seq,
    orderId: order.id,
    orderDocId: order.docId,
    sellerScopeKey,
    generatedAt: invoiceIso,
  };

  registry.byKey[invoiceKey] = record;
  registry.seqByFy[financialYear] = seq;
  saveInvoiceRegistry(registry);

  // Best-effort Firestore persistence (non-blocking; silently falls back if security rules disallow custom collections)
  void setDoc(
    doc(db, 'invoices', sanitizeFirestoreDocId(invoiceKey)),
    {
      ...record,
      orderNumber: order.orderNumber || `#${order.id}`,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  ).catch(() => {
    // Fallback already persisted in localStorage registry
  });

  return record;
}

function ensureOriginalSnapshotPreserved(invoice: ComputedInvoiceData): OriginalInvoiceSnapshot {
  const registry = loadInvoiceRegistry();
  const existing = registry.byKey[invoice.invoiceKey];
  if (existing?.originalSnapshot) {
    return existing.originalSnapshot;
  }

  const snapshot: OriginalInvoiceSnapshot = {
    invoiceNumber: invoice.invoiceNumber || `ORDER-${invoice.order.id}`,
    orderId: invoice.order.id,
    orderDisplayId: invoice.orderDisplayId,
    invoiceDateIso: invoice.invoiceDateIso,
    sellerName: invoice.sellerProfile.legalBusinessName || invoice.sellerProfile.storeName,
    sellerGstin: invoice.sellerProfile.gstRegistered ? invoice.sellerProfile.gstin : '',
    customerName: invoice.customerBilling.name,
    itemsCount: invoice.lines.length,
    itemsSubtotal: invoice.itemsGrossSubtotal,
    totalDiscounts: invoice.totalDiscounts,
    deliveryCharges: invoice.deliveryCharges,
    totalTaxableValue: invoice.totalTaxableValue,
    totalTaxAmount: invoice.totalTaxAmount,
    totalPayableAmount: invoice.totalPayableAmount,
    capturedAt: new Date().toISOString(),
  };

  if (existing) {
    registry.byKey[invoice.invoiceKey] = {
      ...existing,
      originalSnapshot: snapshot,
    };
    saveInvoiceRegistry(registry);
  }

  return snapshot;
}

function csvSafeCell(value: string | number | boolean | null | undefined): string {
  let str = String(value ?? '');
  // Neutralize spreadsheet formula injection on untrusted text
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerCsvDownload(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const csvLines = [
    headers.map(csvSafeCell).join(','),
    ...rows.map((row) => row.map(csvSafeCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${csvLines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function buildDefaultSellerGstProfile(params: {
  sellerKey: string;
  sellerRecord?: SellerProfile | null;
  publicSeller?: PublicSellerDirectoryItem | null;
  storeSettings: StoreSettings;
  fallbackStoreName?: string;
  fallbackEmail?: string;
}): SellerGstProfile {
  const { sellerKey, sellerRecord, publicSeller, storeSettings, fallbackStoreName, fallbackEmail } = params;

  const isPlatformFallback = sellerKey === 'smart_basket_store';
  const rawSellerGstin = (sellerRecord?.gstOrPan || '').trim().toUpperCase();
  const rawPlatformGstin = (storeSettings.gstin || '').trim().toUpperCase();

  // Only treat as GST-registered if a genuine 15-char GSTIN actually exists on the seller record (or platform settings for direct store orders).
  // Never invent or assume a GSTIN for sellers who haven't registered one.
  const verifiedGstin = isPlatformFallback
    ? isValidIndianGstin(rawPlatformGstin)
      ? rawPlatformGstin
      : ''
    : isValidIndianGstin(rawSellerGstin)
    ? rawSellerGstin
    : '';

  const address =
    sellerRecord?.pickupAddress ||
    (publicSeller?.city ? `${publicSeller.city}` : '') ||
    (isPlatformFallback ? storeSettings.businessAddress : '');

  const storeName =
    sellerRecord?.storeName ||
    publicSeller?.storeName ||
    fallbackStoreName ||
    storeSettings.storeName ||
    'Smart Basket';

  const adminDefaults = loadAdminInvoiceSettings();

  return {
    sellerKey,
    sellerId: sellerRecord?.uid || sellerRecord?.id || publicSeller?.uid || publicSeller?.id || (isPlatformFallback ? 'smart_basket_store' : undefined),
    sellerEmail: sellerRecord?.email || fallbackEmail || (isPlatformFallback ? storeSettings.supportEmail : ''),
    storeName,
    legalBusinessName: storeName,
    ownerName: sellerRecord?.ownerName || '',
    phone: sellerRecord?.phone || (isPlatformFallback ? storeSettings.supportPhone : ''),
    email: sellerRecord?.businessEmail || sellerRecord?.email || fallbackEmail || (isPlatformFallback ? storeSettings.supportEmail : ''),
    address,
    city: sellerRecord?.city || publicSeller?.city || '',
    state: detectIndianStateFromAddress(`${address} ${sellerRecord?.city || publicSeller?.city || ''}`),
    pincode: sellerRecord?.pickupPincode || '',
    gstRegistered: Boolean(verifiedGstin),
    gstin: verifiedGstin,
    gstScheme: adminDefaults.defaultGstScheme,
    pricingMode: adminDefaults.defaultPricingMode,
    defaultTaxRatePercent: verifiedGstin ? adminDefaults.defaultGstRatePercent : 0,
    deliveryTaxRatePercent: verifiedGstin ? adminDefaults.defaultDeliveryTaxRatePercent : 0,
    taxRates: DEFAULT_TAX_RATES.map((r) => ({ ...r })),
    productClassifications: [],
    updatedAt: new Date().toISOString(),
  };
}

function doesItemBelongToSeller(
  item: OrderItem,
  sellerIdentities: {
    ids: Set<string>;
    emails: Set<string>;
    productIds: Set<number>;
  }
): boolean {
  const itemSellerId = String(item.sellerId || '').trim();
  const itemSellerEmail = normalizeText(item.sellerEmail);
  if (itemSellerId && sellerIdentities.ids.has(itemSellerId)) return true;
  if (itemSellerEmail && sellerIdentities.emails.has(itemSellerEmail)) return true;
  if (sellerIdentities.productIds.has(item.product_id)) return true;
  return false;
}

function resolveItemClassification(
  item: OrderItem,
  product: Product | undefined,
  category: Category | undefined,
  sellerProfile: SellerGstProfile
): { label: string; hsnSacCode: string; taxRatePercent: number } {
  // If seller is not GST-registered or is under Composition scheme, GST charged to customer is 0%
  if (!sellerProfile.gstRegistered || !sellerProfile.gstin.trim() || sellerProfile.gstScheme === 'composition') {
    return {
      label:
        sellerProfile.gstRegistered && sellerProfile.gstScheme === 'composition'
          ? 'Composition Scheme (No GST Charged)'
          : 'Non-GST / Unregistered Supply',
      hsnSacCode: '—',
      taxRatePercent: 0,
    };
  }

  // 1. Exact product-level classification match
  const productMatch = sellerProfile.productClassifications.find(
    (c) =>
      c.scope === 'product' &&
      (c.targetId === String(item.product_id) ||
        (item.product_doc_id && c.targetId === item.product_doc_id))
  );
  if (productMatch) {
    return {
      label: productMatch.classificationName || 'Classified Goods',
      hsnSacCode: productMatch.hsnSacCode || '—',
      taxRatePercent: Math.max(0, Number(productMatch.taxRatePercent || 0)),
    };
  }

  // 2. Category-level classification match
  if (product && product.cat_id) {
    const catMatch = sellerProfile.productClassifications.find(
      (c) => c.scope === 'category' && c.targetId === String(product.cat_id)
    );
    if (catMatch) {
      return {
        label: catMatch.classificationName || category?.name || 'Category Goods',
        hsnSacCode: catMatch.hsnSacCode || '—',
        taxRatePercent: Math.max(0, Number(catMatch.taxRatePercent || 0)),
      };
    }
  }

  // 3. Fallback to seller's configured default rate
  const fallbackRate = Math.max(0, Number(sellerProfile.defaultTaxRatePercent || 0));
  const matchingSlab = sellerProfile.taxRates.find((r) => r.ratePercent === fallbackRate);
  return {
    label: matchingSlab?.label || category?.name || 'Standard Taxable Goods',
    hsnSacCode: '—',
    taxRatePercent: fallbackRate,
  };
}

function computeInvoiceData(params: {
  order: Order;
  scopedItems: OrderItem[];
  isPartialSellerView: boolean;
  sellerProfile: SellerGstProfile;
  products: Product[];
  categories: Category[];
  invoiceRecord: PersistedInvoiceRecord | null;
}): ComputedInvoiceData {
  const {
    order,
    scopedItems,
    isPartialSellerView,
    sellerProfile,
    products,
    categories,
    invoiceRecord,
  } = params;

  const cancelled = isOrderCancelled(order);
  const eligible = isOrderEligibleForInvoice(order);
  const eligibilityReason = cancelled
    ? 'Excluded — Cancelled orders do not generate invoices.'
    : eligible
    ? 'Eligible completed order.'
    : `Pending completion (${order.status}) — Invoice number auto-generates once Delivered.`;

  const allOrderItems = Array.isArray(order.items) ? order.items : [];
  const fullItemsGross = allOrderItems.reduce(
    (sum, it) => sum + Math.max(0, Number(it.price || 0)) * Math.max(1, Number(it.quantity || 1)),
    0
  );
  const scopedItemsGross = scopedItems.reduce(
    (sum, it) => sum + Math.max(0, Number(it.price || 0)) * Math.max(1, Number(it.quantity || 1)),
    0
  );
  const shareRatio =
    isPartialSellerView && fullItemsGross > 0
      ? Math.min(1, Math.max(0, scopedItemsGross / fullItemsGross))
      : 1;

  const rawProductDiscount = roundCurrency(Math.max(0, Number(order.productDiscount || 0)) * shareRatio);
  const rawCouponDiscount = roundCurrency(Math.max(0, Number(order.couponDiscount || 0)) * shareRatio);
  const rawSmartCoinsDiscount = roundCurrency(Math.max(0, Number(order.smartCoinsDiscount || 0)) * shareRatio);

  // Delivery charges (use seller-specific delivery breakdown if present in partial seller view)
  let deliveryCharges = roundCurrency(
    Math.max(0, Number(order.deliveryFee ?? order.deliveryCharge ?? 0)) * shareRatio
  );
  if (isPartialSellerView && Array.isArray(order.sellerDeliveryBreakdown) && order.sellerDeliveryBreakdown.length > 0) {
    const matchedDelivery = order.sellerDeliveryBreakdown.find(
      (b) =>
        (sellerProfile.sellerId && b.sellerId === sellerProfile.sellerId) ||
        normalizeText(b.sellerName) === normalizeText(sellerProfile.storeName)
    );
    if (matchedDelivery) {
      deliveryCharges = roundCurrency(Math.max(0, Number(matchedDelivery.deliveryCharge || 0)));
    }
  }
  const platformFee = roundCurrency(Math.max(0, Number(order.platformFee || 0)) * shareRatio);

  const customerAddress = order.addressSnapshot?.fullAddress || order.address || '—';
  const customerPincode = order.addressSnapshot?.pincode || order.pincode || '';
  const customerState = detectIndianStateFromAddress(customerAddress, sellerProfile.state || '');

  const isGstApplicable =
    sellerProfile.gstRegistered &&
    isValidIndianGstin(sellerProfile.gstin) &&
    sellerProfile.gstScheme === 'regular';

  const sellerStateClean = normalizeText(sellerProfile.state);
  const customerStateClean = normalizeText(customerState);
  const supplyType: 'intra_state' | 'inter_state' | 'non_gst' = !isGstApplicable
    ? 'non_gst'
    : sellerStateClean && customerStateClean && sellerStateClean !== customerStateClean
    ? 'inter_state'
    : 'intra_state';

  const orderLevelDiscountForAllocation = roundCurrency(rawCouponDiscount + rawSmartCoinsDiscount);
  const productById = new Map(products.map((p) => [p.id, p]));
  const categoryById = new Map(categories.map((c) => [c.id, c]));

  const lines: ComputedInvoiceLine[] = scopedItems.map((item, idx) => {
    const qty = Math.max(1, Number(item.quantity || 1));
    const unitPrice = Math.max(0, Number(item.price || 0));
    const grossAmount = roundCurrency(unitPrice * qty);
    const prod = productById.get(item.product_id);
    const cat = prod ? categoryById.get(prod.cat_id) : undefined;

    const lineShare = scopedItemsGross > 0 ? grossAmount / scopedItemsGross : 0;
    const allocatedDiscount = roundCurrency(orderLevelDiscountForAllocation * lineShare);
    const netAfterDiscount = Math.max(0, roundCurrency(grossAmount - allocatedDiscount));

    const classification = resolveItemClassification(item, prod, cat, sellerProfile);
    const rate = isGstApplicable ? classification.taxRatePercent : 0;

    let taxableValue = netAfterDiscount;
    let totalTaxAmount = 0;
    let lineTotal = netAfterDiscount;

    if (isGstApplicable && rate > 0) {
      if (sellerProfile.pricingMode === 'tax_inclusive') {
        taxableValue = roundCurrency(netAfterDiscount / (1 + rate / 100));
        totalTaxAmount = roundCurrency(netAfterDiscount - taxableValue);
        lineTotal = netAfterDiscount;
      } else {
        taxableValue = netAfterDiscount;
        totalTaxAmount = roundCurrency(taxableValue * (rate / 100));
        lineTotal = roundCurrency(taxableValue + totalTaxAmount);
      }
    }

    const cgstAmount =
      supplyType === 'intra_state' ? roundCurrency(totalTaxAmount / 2) : 0;
    const sgstAmount =
      supplyType === 'intra_state' ? roundCurrency(totalTaxAmount - cgstAmount) : 0;
    const igstAmount = supplyType === 'inter_state' ? totalTaxAmount : 0;

    return {
      index: idx + 1,
      productId: item.product_id,
      productName: item.product_name,
      variant: item.selectedVariant,
      quantity: qty,
      unitPrice,
      grossAmount,
      itemDiscount: allocatedDiscount,
      taxableValue,
      classificationLabel: classification.label,
      hsnSacCode: classification.hsnSacCode,
      taxRatePercent: rate,
      cgstAmount,
      sgstAmount,
      igstAmount,
      totalTaxAmount,
      lineTotal,
    };
  });

  // Delivery tax (only if seller is GST-registered and configured delivery tax rate > 0)
  let deliveryTaxable = deliveryCharges;
  let deliveryTaxAmount = 0;
  const deliveryRate = isGstApplicable ? Math.max(0, Number(sellerProfile.deliveryTaxRatePercent || 0)) : 0;
  if (isGstApplicable && deliveryCharges > 0 && deliveryRate > 0) {
    if (sellerProfile.pricingMode === 'tax_inclusive') {
      deliveryTaxable = roundCurrency(deliveryCharges / (1 + deliveryRate / 100));
      deliveryTaxAmount = roundCurrency(deliveryCharges - deliveryTaxable);
    } else {
      deliveryTaxable = deliveryCharges;
      deliveryTaxAmount = roundCurrency(deliveryCharges * (deliveryRate / 100));
    }
  }

  // Group tax breakup by classification + HSN + rate
  const slabMap = new Map<string, TaxSlabBreakup>();
  for (const line of lines) {
    const key = `${line.classificationLabel}::${line.hsnSacCode}::${line.taxRatePercent}`;
    const existing = slabMap.get(key);
    if (existing) {
      existing.taxableValue = roundCurrency(existing.taxableValue + line.taxableValue);
      existing.cgstAmount = roundCurrency(existing.cgstAmount + line.cgstAmount);
      existing.sgstAmount = roundCurrency(existing.sgstAmount + line.sgstAmount);
      existing.igstAmount = roundCurrency(existing.igstAmount + line.igstAmount);
      existing.totalTax = roundCurrency(existing.totalTax + line.totalTaxAmount);
    } else {
      slabMap.set(key, {
        classificationLabel: line.classificationLabel,
        hsnSacCode: line.hsnSacCode,
        ratePercent: line.taxRatePercent,
        taxableValue: line.taxableValue,
        cgstRate: supplyType === 'intra_state' ? line.taxRatePercent / 2 : 0,
        cgstAmount: line.cgstAmount,
        sgstRate: supplyType === 'intra_state' ? line.taxRatePercent / 2 : 0,
        sgstAmount: line.sgstAmount,
        igstRate: supplyType === 'inter_state' ? line.taxRatePercent : 0,
        igstAmount: line.igstAmount,
        totalTax: line.totalTaxAmount,
      });
    }
  }

  if (deliveryCharges > 0 && deliveryTaxAmount > 0) {
    const delCgst = supplyType === 'intra_state' ? roundCurrency(deliveryTaxAmount / 2) : 0;
    const delSgst = supplyType === 'intra_state' ? roundCurrency(deliveryTaxAmount - delCgst) : 0;
    const delIgst = supplyType === 'inter_state' ? deliveryTaxAmount : 0;
    slabMap.set(`Delivery Charges::996812::${deliveryRate}`, {
      classificationLabel: 'Delivery & Logistics Service',
      hsnSacCode: '996812',
      ratePercent: deliveryRate,
      taxableValue: deliveryTaxable,
      cgstRate: supplyType === 'intra_state' ? deliveryRate / 2 : 0,
      cgstAmount: delCgst,
      sgstRate: supplyType === 'intra_state' ? deliveryRate / 2 : 0,
      sgstAmount: delSgst,
      igstRate: supplyType === 'inter_state' ? deliveryRate : 0,
      igstAmount: delIgst,
      totalTax: deliveryTaxAmount,
    });
  }

  const taxBreakup = Array.from(slabMap.values()).sort((a, b) => a.ratePercent - b.ratePercent);

  const totalTaxableValue = roundCurrency(
    taxBreakup.reduce((s, r) => s + r.taxableValue, 0)
  );
  const totalCgst = roundCurrency(taxBreakup.reduce((s, r) => s + r.cgstAmount, 0));
  const totalSgst = roundCurrency(taxBreakup.reduce((s, r) => s + r.sgstAmount, 0));
  const totalIgst = roundCurrency(taxBreakup.reduce((s, r) => s + r.igstAmount, 0));
  const totalTaxAmount = roundCurrency(totalCgst + totalSgst + totalIgst);

  const itemsTotalSum = roundCurrency(lines.reduce((s, l) => s + l.lineTotal, 0));
  const deliveryAdded =
    sellerProfile.pricingMode === 'tax_exclusive'
      ? roundCurrency(deliveryCharges + deliveryTaxAmount)
      : deliveryCharges;

  const computedTotalPayable = roundCurrency(itemsTotalSum + deliveryAdded + platformFee);

  // For full-order tax-inclusive orders, honor exact recorded order total_amount if within small rounding delta
  const recordedTotal = Number(order.total_amount ?? order.total ?? 0);
  const totalPayableAmount =
    !isPartialSellerView &&
    sellerProfile.pricingMode === 'tax_inclusive' &&
    recordedTotal > 0 &&
    Math.abs(recordedTotal - computedTotalPayable) <= 2
      ? roundCurrency(recordedTotal)
      : computedTotalPayable;

  const invoiceDateIso =
    invoiceRecord?.generatedAt ||
    order.deliveredAt ||
    order.created_at ||
    order.createdAt ||
    new Date().toISOString();

  const documentTitle: ComputedInvoiceData['documentTitle'] = !eligible
    ? 'PROFORMA SUMMARY'
    : isGstApplicable
    ? 'TAX INVOICE'
    : sellerProfile.gstRegistered && sellerProfile.gstScheme === 'composition'
    ? 'BILL OF SUPPLY'
    : 'RETAIL INVOICE';

  return {
    invoiceKey: invoiceRecord?.invoiceKey || `${order.docId || order.id}::${sellerProfile.sellerKey}`,
    invoiceNumber: eligible && invoiceRecord ? invoiceRecord.invoiceNumber : null,
    isEligibleCompleted: eligible,
    isCancelled: cancelled,
    eligibilityReason,
    documentTitle,
    order,
    orderDisplayId: order.orderNumber || `#${order.id}`,
    invoiceDateLabel: formatInvoiceDate(invoiceDateIso),
    invoiceDateIso,
    sellerProfile,
    customerBilling: {
      name: order.addressSnapshot?.name || order.name || 'Customer',
      phone: order.addressSnapshot?.phone || order.phone || '—',
      email: order.email || order.customerEmail || '',
      address: customerAddress,
      pincode: customerPincode,
      state: customerState || '—',
    },
    placeOfSupply: customerState || sellerProfile.state || 'Local Delivery Zone',
    supplyType,
    isGstApplicable,
    lines,
    taxBreakup,
    itemsGrossSubtotal: roundCurrency(scopedItemsGross),
    productDiscount: rawProductDiscount,
    couponCode: (order.couponCode || '').trim(),
    couponDiscount: rawCouponDiscount,
    smartCoinsDiscount: rawSmartCoinsDiscount,
    totalDiscounts: roundCurrency(rawProductDiscount + rawCouponDiscount + rawSmartCoinsDiscount),
    deliveryCharges,
    deliveryTaxAmount,
    platformFee,
    totalTaxableValue,
    totalCgst,
    totalSgst,
    totalIgst,
    totalTaxAmount,
    totalPayableAmount,
    amountInWords: numberToIndianWords(totalPayableAmount),
    isPartialSellerView,
  };
}

// ============================================================================
// Pure TypeScript PDF 1.4 Generator (Zero external deps, valid binary .pdf)
// ============================================================================
function pdfSafeText(raw: string): string {
  return String(raw || '')
    .replace(/₹/g, 'Rs. ')
    .replace(/[–—]/g, '-')
    .replace(/[•·]/g, '|')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .trim();
}

function pdfCurrency(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return `Rs. ${num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function wrapLineText(text: string, maxChars: number): string[] {
  const clean = pdfSafeText(text);
  if (!clean) return [''];
  const words = clean.split(/\s+/);
  const out: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word.slice(0, maxChars);
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      out.push(current);
      current = word.slice(0, maxChars);
    }
  }
  if (current) out.push(current);
  return out;
}

function buildInvoicePdfBlob(invoice: ComputedInvoiceData, storeSettings: StoreSettings): Blob {
  const pageWidth = 595; // A4 width in pt
  const pageHeight = 842; // A4 height in pt
  const marginX = 36;
  const contentWidth = pageWidth - marginX * 2;
  const pages: string[][] = [[]];
  let currentPage = pages[0];
  let y = pageHeight - 40;

  const ensureSpace = (needed: number) => {
    if (y - needed < 48) {
      currentPage = [];
      pages.push(currentPage);
      y = pageHeight - 40;
    }
  };

  const drawText = (
    text: string,
    x: number,
    yPos: number,
    size = 9,
    bold = false,
    rgb: [number, number, number] = [0.09, 0.13, 0.2]
  ) => {
    const fontKey = bold ? 'F2' : 'F1';
    currentPage.push(
      `BT /${fontKey} ${size} Tf ${rgb[0]} ${rgb[1]} ${rgb[2]} rg ${x.toFixed(1)} ${yPos.toFixed(1)} Td (${pdfSafeText(text)}) Tj ET`
    );
  };

  const drawRightText = (
    text: string,
    rightX: number,
    yPos: number,
    size = 9,
    bold = false,
    rgb: [number, number, number] = [0.09, 0.13, 0.2]
  ) => {
    const safe = pdfSafeText(text);
    const approxCharWidth = size * (bold ? 0.54 : 0.5);
    const estWidth = safe.length * approxCharWidth;
    drawText(text, Math.max(marginX, rightX - estWidth), yPos, size, bold, rgb);
  };

  const drawRect = (
    x: number,
    yBottom: number,
    w: number,
    h: number,
    fillRgb?: [number, number, number],
    strokeRgb?: [number, number, number]
  ) => {
    const ops: string[] = ['q'];
    if (fillRgb) ops.push(`${fillRgb[0]} ${fillRgb[1]} ${fillRgb[2]} rg`);
    if (strokeRgb) ops.push(`${strokeRgb[0]} ${strokeRgb[1]} ${strokeRgb[2]} RG 0.6 w`);
    ops.push(`${x.toFixed(1)} ${yBottom.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re`);
    ops.push(fillRgb && strokeRgb ? 'B' : fillRgb ? 'f' : 'S');
    ops.push('Q');
    currentPage.push(ops.join(' '));
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, gray = 0.84) => {
    currentPage.push(`q ${gray} ${gray} ${gray} RG 0.6 w ${x1.toFixed(1)} ${y1.toFixed(1)} m ${x2.toFixed(1)} ${y2.toFixed(1)} l S Q`);
  };

  // Top Header Band (Smart Basket Branding)
  drawRect(marginX, y - 48, contentWidth, 54, [0.157, 0.455, 0.941]);
  drawText(storeSettings.storeName || 'Smart Basket', marginX + 14, y - 18, 16, true, [1, 1, 1]);
  drawText(
    [storeSettings.supportEmail, storeSettings.supportPhone].filter(Boolean).join('  |  ') ||
      'Smart Basket Marketplace',
    marginX + 14,
    y - 34,
    8.5,
    false,
    [0.88, 0.93, 1]
  );
  drawRightText(invoice.documentTitle, pageWidth - marginX - 14, y - 18, 13, true, [1, 1, 1]);
  drawRightText(
    invoice.invoiceNumber ? `Invoice No: ${invoice.invoiceNumber}` : 'Proforma Order Summary',
    pageWidth - marginX - 14,
    y - 34,
    8.5,
    false,
    [0.88, 0.93, 1]
  );
  y -= 66;

  // Metadata Strip
  drawText(`Order ID: ${invoice.orderDisplayId}`, marginX, y, 9, true);
  drawText(`Invoice Date: ${invoice.invoiceDateLabel}`, marginX + 160, y, 9, false);
  drawText(`Payment: ${invoice.order.paymentMethod || 'Prepaid'} (${invoice.order.paymentStatus || 'Verified'})`, marginX + 315, y, 9, false);
  y -= 14;
  drawText(`Place of Supply: ${invoice.placeOfSupply}`, marginX, y, 8.5, false, [0.35, 0.4, 0.48]);
  if (invoice.order.razorpayPaymentId) {
    drawText(`Transaction Ref: ${invoice.order.razorpayPaymentId}`, marginX + 240, y, 8.5, false, [0.35, 0.4, 0.48]);
  }
  y -= 12;
  drawLine(marginX, y, pageWidth - marginX, y);
  y -= 16;

  // Two-column Seller & Customer Billing Details
  const colMid = marginX + contentWidth / 2 + 8;
  const startPartyY = y;

  drawText('SOLD BY (SELLER DETAILS)', marginX, y, 8, true, [0.157, 0.455, 0.941]);
  let leftY = y - 13;
  drawText(invoice.sellerProfile.legalBusinessName || invoice.sellerProfile.storeName, marginX, leftY, 9.5, true);
  leftY -= 12;
  if (invoice.sellerProfile.ownerName) {
    drawText(`Proprietor: ${invoice.sellerProfile.ownerName}`, marginX, leftY, 8.5, false, [0.3, 0.35, 0.42]);
    leftY -= 11;
  }
  for (const addrLine of wrapLineText(invoice.sellerProfile.address || 'Registered Marketplace Seller', 44)) {
    drawText(addrLine, marginX, leftY, 8.5, false, [0.3, 0.35, 0.42]);
    leftY -= 11;
  }
  if (invoice.sellerProfile.state || invoice.sellerProfile.pincode) {
    drawText(
      `${invoice.sellerProfile.city ? `${invoice.sellerProfile.city}, ` : ''}${invoice.sellerProfile.state}${invoice.sellerProfile.pincode ? ` - ${invoice.sellerProfile.pincode}` : ''}`,
      marginX,
      leftY,
      8.5,
      false,
      [0.3, 0.35, 0.42]
    );
    leftY -= 11;
  }
  if (invoice.sellerProfile.phone || invoice.sellerProfile.email) {
    drawText(
      `${invoice.sellerProfile.phone || ''}${invoice.sellerProfile.phone && invoice.sellerProfile.email ? ' | ' : ''}${invoice.sellerProfile.email || ''}`,
      marginX,
      leftY,
      8,
      false,
      [0.35, 0.4, 0.48]
    );
    leftY -= 11;
  }
  if (invoice.sellerProfile.gstRegistered && invoice.sellerProfile.gstin) {
    drawText(
      `GSTIN: ${invoice.sellerProfile.gstin} (${invoice.sellerProfile.gstScheme === 'composition' ? 'Composition' : 'Regular'})`,
      marginX,
      leftY,
      8.5,
      true,
      [0.06, 0.45, 0.25]
    );
    leftY -= 12;
  } else {
    drawText('GST Status: Not GST-Registered (No GST Charged)', marginX, leftY, 8, false, [0.42, 0.47, 0.54]);
    leftY -= 12;
  }

  drawText('BILLED TO (CUSTOMER DETAILS)', colMid, startPartyY, 8, true, [0.157, 0.455, 0.941]);
  let rightY = startPartyY - 13;
  drawText(invoice.customerBilling.name, colMid, rightY, 9.5, true);
  rightY -= 12;
  for (const addrLine of wrapLineText(invoice.customerBilling.address, 42)) {
    drawText(addrLine, colMid, rightY, 8.5, false, [0.3, 0.35, 0.42]);
    rightY -= 11;
  }
  drawText(
    `State: ${invoice.customerBilling.state}${invoice.customerBilling.pincode ? `  |  PIN: ${invoice.customerBilling.pincode}` : ''}`,
    colMid,
    rightY,
    8.5,
    false,
    [0.3, 0.35, 0.42]
  );
  rightY -= 11;
  drawText(
    `Phone: ${invoice.customerBilling.phone}${invoice.customerBilling.email ? ` | ${invoice.customerBilling.email}` : ''}`,
    colMid,
    rightY,
    8,
    false,
    [0.35, 0.4, 0.48]
  );
  rightY -= 12;

  y = Math.min(leftY, rightY) - 8;
  drawLine(marginX, y, pageWidth - marginX, y);
  y -= 16;

  // Items Table Header
  const drawItemsHeader = () => {
    drawRect(marginX, y - 16, contentWidth, 20, [0.95, 0.96, 0.98], [0.85, 0.88, 0.92]);
    drawText('#', marginX + 6, y - 9, 8, true);
    drawText('Product & Tax Classification', marginX + 22, y - 9, 8, true);
    drawRightText('Qty', marginX + 235, y - 9, 8, true);
    drawRightText('Price', marginX + 288, y - 9, 8, true);
    drawRightText('Disc.', marginX + 340, y - 9, 8, true);
    drawRightText('Taxable', marginX + 398, y - 9, 8, true);
    drawRightText('Tax', marginX + 458, y - 9, 8, true);
    drawRightText('Total', pageWidth - marginX - 6, y - 9, 8, true);
    y -= 24;
  };

  drawItemsHeader();

  for (const line of invoice.lines) {
    const nameLines = wrapLineText(
      `${line.productName}${line.variant ? ` (${line.variant})` : ''}`,
      32
    );
    const rowHeight = Math.max(26, nameLines.length * 11 + 14);
    if (y - rowHeight < 64) {
      currentPage = [];
      pages.push(currentPage);
      y = pageHeight - 40;
      drawItemsHeader();
    }

    drawText(String(line.index), marginX + 6, y - 4, 8.5, false);
    nameLines.forEach((nl, idx) => {
      drawText(nl, marginX + 22, y - 4 - idx * 10, 8.5, idx === 0);
    });
    drawText(
      `${line.classificationLabel}${line.hsnSacCode !== '—' ? ` | HSN ${line.hsnSacCode}` : ''} (${line.taxRatePercent}%)`,
      marginX + 22,
      y - 4 - nameLines.length * 10,
      7.2,
      false,
      [0.42, 0.47, 0.54]
    );

    drawRightText(String(line.quantity), marginX + 235, y - 4, 8.5, false);
    drawRightText(pdfCurrency(line.unitPrice), marginX + 288, y - 4, 7.8, false);
    drawRightText(
      line.itemDiscount > 0 ? `-${pdfCurrency(line.itemDiscount)}` : '-',
      marginX + 340,
      y - 4,
      7.8,
      false
    );
    drawRightText(pdfCurrency(line.taxableValue), marginX + 398, y - 4, 7.8, false);
    drawRightText(
      invoice.isGstApplicable ? `${pdfCurrency(line.totalTaxAmount)}` : 'Rs. 0.00',
      marginX + 458,
      y - 4,
      7.8,
      false
    );
    drawRightText(pdfCurrency(line.lineTotal), pageWidth - marginX - 6, y - 4, 8.5, true);

    y -= rowHeight;
    drawLine(marginX, y + 4, pageWidth - marginX, y + 4, 0.91);
  }

  y -= 10;

  // Tax Breakup Section
  ensureSpace(110);
  drawText('TAX BREAKUP SUMMARY', marginX, y, 8.5, true, [0.157, 0.455, 0.941]);
  y -= 14;
  if (!invoice.isGstApplicable) {
    drawText(
      invoice.sellerProfile.gstRegistered && invoice.sellerProfile.gstScheme === 'composition'
        ? 'Composition Taxpayer (Bill of Supply) - Not eligible to collect GST on supplies. Total GST: Rs. 0.00.'
        : 'Seller is not GST-registered - No CGST, SGST, or IGST charged on this invoice. Total GST: Rs. 0.00.',
      marginX,
      y,
      8,
      false,
      [0.35, 0.4, 0.48]
    );
    y -= 18;
  } else {
    drawRect(marginX, y - 14, contentWidth, 18, [0.96, 0.97, 0.99], [0.85, 0.88, 0.92]);
    drawText('Classification / Slab', marginX + 6, y - 8, 7.5, true);
    drawRightText('Taxable Amt', marginX + 250, y - 8, 7.5, true);
    drawRightText('CGST', marginX + 325, y - 8, 7.5, true);
    drawRightText('SGST', marginX + 395, y - 8, 7.5, true);
    drawRightText('IGST', marginX + 460, y - 8, 7.5, true);
    drawRightText('Total Tax', pageWidth - marginX - 6, y - 8, 7.5, true);
    y -= 22;

    for (const slab of invoice.taxBreakup) {
      ensureSpace(18);
      drawText(`${slab.classificationLabel} (${slab.ratePercent}%)`, marginX + 6, y, 7.8, false);
      drawRightText(pdfCurrency(slab.taxableValue), marginX + 250, y, 7.8, false);
      drawRightText(pdfCurrency(slab.cgstAmount), marginX + 325, y, 7.8, false);
      drawRightText(pdfCurrency(slab.sgstAmount), marginX + 395, y, 7.8, false);
      drawRightText(pdfCurrency(slab.igstAmount), marginX + 460, y, 7.8, false);
      drawRightText(pdfCurrency(slab.totalTax), pageWidth - marginX - 6, y, 7.8, true);
      y -= 14;
    }
    y -= 6;
  }

  // Totals Summary Box
  ensureSpace(130);
  const summaryLeft = pageWidth - marginX - 240;
  const drawSummaryRow = (label: string, value: string, bold = false, accent = false) => {
    drawText(label, summaryLeft, y, bold ? 9.5 : 8.5, bold, accent ? [0.157, 0.455, 0.941] : [0.2, 0.25, 0.32]);
    drawRightText(value, pageWidth - marginX - 6, y, bold ? 10 : 8.5, bold, accent ? [0.157, 0.455, 0.941] : [0.09, 0.13, 0.2]);
    y -= bold ? 16 : 13;
  };

  drawSummaryRow('Items Subtotal:', pdfCurrency(invoice.itemsGrossSubtotal));
  if (invoice.productDiscount > 0) {
    drawSummaryRow('Product Discount:', `- ${pdfCurrency(invoice.productDiscount)}`);
  }
  if (invoice.couponDiscount > 0) {
    drawSummaryRow(
      `Coupon Discount${invoice.couponCode ? ` (${invoice.couponCode})` : ''}:`,
      `- ${pdfCurrency(invoice.couponDiscount)}`
    );
  }
  if (invoice.smartCoinsDiscount > 0) {
    drawSummaryRow('Smart Coins Discount:', `- ${pdfCurrency(invoice.smartCoinsDiscount)}`);
  }
  drawSummaryRow(
    'Delivery Charges:',
    invoice.deliveryCharges > 0 ? pdfCurrency(invoice.deliveryCharges) : 'FREE (Rs. 0.00)'
  );
  if (invoice.platformFee > 0) {
    drawSummaryRow('Platform Handling Fee:', pdfCurrency(invoice.platformFee));
  }
  drawSummaryRow(
    invoice.isGstApplicable
      ? invoice.sellerProfile.pricingMode === 'tax_inclusive'
        ? 'Total GST (Included in Prices):'
        : 'Total GST Added:'
      : 'Total GST:',
    pdfCurrency(invoice.totalTaxAmount)
  );
  drawLine(summaryLeft, y + 6, pageWidth - marginX, y + 6, 0.72);
  y -= 4;
  drawSummaryRow('Total Payable Amount:', pdfCurrency(invoice.totalPayableAmount), true, true);

  const adminCfg = loadAdminInvoiceSettings();
  y -= 4;
  for (const wordLine of wrapLineText(`Amount in Words: ${invoice.amountInWords}`, 92)) {
    ensureSpace(14);
    drawText(wordLine, marginX, y, 8, false, [0.3, 0.35, 0.42]);
    y -= 11;
  }
  y -= 8;
  drawLine(marginX, y + 8, pageWidth - marginX, y + 8, 0.88);
  for (const footLine of wrapLineText(adminCfg.footerNote, 96)) {
    ensureSpace(14);
    drawText(footLine, marginX, y - 4, 7.5, false, [0.38, 0.43, 0.52]);
    y -= 10;
  }
  drawText(
    `Computer-generated ${invoice.documentTitle.toLowerCase()} issued via ${storeSettings.storeName || 'Smart Basket'}. Read-only verified copy.`,
    marginX,
    y - 4,
    7.2,
    false,
    [0.48, 0.53, 0.6]
  );

  // Assemble PDF objects with exact byte offsets
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj(''); // 1
  const pagesId = addObj(''); // 2
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); // 3
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'); // 4

  const pageIds: number[] = [];
  for (const streamLines of pages) {
    const streamContent = streamLines.join('\n');
    const contentId = addObj(
      `<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream`
    );
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return new Blob([pdf], { type: 'application/pdf' });
}

function downloadInvoicePdf(invoice: ComputedInvoiceData, storeSettings: StoreSettings): void {
  const blob = buildInvoicePdfBlob(invoice, storeSettings);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const fileBase = (invoice.invoiceNumber || `SB-PROFORMA-${invoice.order.id}`).replace(/[^a-zA-Z0-9_-]/g, '-');
  a.href = url;
  a.download = `${fileBase}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function printInvoiceDocument(invoice: ComputedInvoiceData, storeSettings: StoreSettings): void {
  const rowsHtml = invoice.lines
    .map(
      (l) => `
      <tr>
        <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:center;">${l.index}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;">
          <div style="font-weight:600;color:#0f172a;">${escapeHtml(l.productName)}${l.variant ? ` <span style="color:#64748b;font-weight:400;">(${escapeHtml(l.variant)})</span>` : ''}</div>
          <div style="font-size:11px;color:#64748b;margin-top:2px;">${escapeHtml(l.classificationLabel)}${l.hsnSacCode !== '—' ? ` · HSN/SAC ${escapeHtml(l.hsnSacCode)}` : ''}</div>
        </td>
        <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums;">${l.quantity}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(formatINR(l.unitPrice))}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums;">${l.itemDiscount > 0 ? `-${escapeHtml(formatINR(l.itemDiscount))}` : '—'}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(formatINR(l.taxableValue))}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums;">${l.taxRatePercent}%</td>
        <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(formatINR(l.totalTaxAmount))}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;font-variant-numeric:tabular-nums;">${escapeHtml(formatINR(l.lineTotal))}</td>
      </tr>`
    )
    .join('');

  const taxRowsHtml = invoice.isGstApplicable
    ? invoice.taxBreakup
        .map(
          (s) => `
          <tr>
            <td style="padding:6px;border-bottom:1px solid #e2e8f0;">${escapeHtml(s.classificationLabel)} (${s.ratePercent}%)</td>
            <td style="padding:6px;border-bottom:1px solid #e2e8f0;text-align:center;">${escapeHtml(s.hsnSacCode)}</td>
            <td style="padding:6px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(formatINR(s.taxableValue))}</td>
            <td style="padding:6px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums;">${s.cgstRate}% · ${escapeHtml(formatINR(s.cgstAmount))}</td>
            <td style="padding:6px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums;">${s.sgstRate}% · ${escapeHtml(formatINR(s.sgstAmount))}</td>
            <td style="padding:6px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums;">${s.igstRate}% · ${escapeHtml(formatINR(s.igstAmount))}</td>
            <td style="padding:6px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;font-variant-numeric:tabular-nums;">${escapeHtml(formatINR(s.totalTax))}</td>
          </tr>`
        )
        .join('')
    : '';

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(invoice.invoiceNumber || `Smart-Basket-Order-${invoice.order.id}`)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0f172a; font-size: 12px; line-height: 1.45; }
    table { width: 100%; border-collapse: collapse; }
    .header { background: #2874F0; color: #fff; padding: 18px 20px; border-radius: 8px; display: flex; justify-content: space-between; align-items: center; }
    .grid { display: flex; gap: 20px; margin-top: 16px; }
    .col { flex: 1; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; }
    .label { font-size: 10px; font-weight: 700; color: #2874F0; letter-spacing: 0.04em; text-transform: uppercase; margin-bottom: 6px; }
    .summary { width: 290px; margin-left: auto; margin-top: 16px; }
    .summary-row { display: flex; justify-content: space-between; padding: 4px 0; font-variant-numeric: tabular-nums; }
    .grand { border-top: 2px solid #0f172a; margin-top: 6px; padding-top: 8px; font-size: 14px; font-weight: 700; color: #2874F0; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div style="font-size:20px;font-weight:800;">${escapeHtml(storeSettings.storeName || 'Smart Basket')}</div>
      <div style="font-size:11px;opacity:0.9;margin-top:2px;">${escapeHtml(storeSettings.supportEmail)} · ${escapeHtml(storeSettings.supportPhone)}</div>
    </div>
    <div style="text-align:right;">
      <div style="font-size:15px;font-weight:800;">${escapeHtml(invoice.documentTitle)}</div>
      <div style="font-size:11px;opacity:0.92;margin-top:2px;">${invoice.invoiceNumber ? `Invoice No: ${escapeHtml(invoice.invoiceNumber)}` : 'Proforma Summary'}</div>
    </div>
  </div>

  <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:12px 2px;border-bottom:1px solid #e2e8f0;">
    <div><strong>Order ID:</strong> ${escapeHtml(invoice.orderDisplayId)}</div>
    <div><strong>Invoice Date:</strong> ${escapeHtml(invoice.invoiceDateLabel)}</div>
    <div><strong>Place of Supply:</strong> ${escapeHtml(invoice.placeOfSupply)}</div>
    <div><strong>Payment:</strong> ${escapeHtml(invoice.order.paymentMethod || 'Prepaid')}</div>
  </div>

  <div class="grid">
    <div class="col">
      <div class="label">Sold By (Seller)</div>
      <div style="font-weight:700;font-size:13px;">${escapeHtml(invoice.sellerProfile.legalBusinessName || invoice.sellerProfile.storeName)}</div>
      ${invoice.sellerProfile.ownerName ? `<div style="color:#475569;">${escapeHtml(invoice.sellerProfile.ownerName)}</div>` : ''}
      <div style="color:#475569;margin-top:3px;">${escapeHtml(invoice.sellerProfile.address || 'Registered Marketplace Seller')}</div>
      ${invoice.sellerProfile.state || invoice.sellerProfile.pincode ? `<div style="color:#475569;">${escapeHtml([invoice.sellerProfile.city, invoice.sellerProfile.state, invoice.sellerProfile.pincode].filter(Boolean).join(', '))}</div>` : ''}
      ${invoice.sellerProfile.phone || invoice.sellerProfile.email ? `<div style="color:#64748b;margin-top:3px;">${escapeHtml([invoice.sellerProfile.phone, invoice.sellerProfile.email].filter(Boolean).join(' · '))}</div>` : ''}
      <div style="margin-top:6px;font-weight:600;color:${invoice.sellerProfile.gstRegistered && invoice.sellerProfile.gstin ? '#047857' : '#64748b'};">
        ${invoice.sellerProfile.gstRegistered && invoice.sellerProfile.gstin ? `GSTIN: ${escapeHtml(invoice.sellerProfile.gstin)} (${invoice.sellerProfile.gstScheme === 'composition' ? 'Composition' : 'Regular'})` : 'GST Status: Not GST-Registered (No GST Charged)'}
      </div>
    </div>
    <div class="col">
      <div class="label">Billed To (Customer)</div>
      <div style="font-weight:700;font-size:13px;">${escapeHtml(invoice.customerBilling.name)}</div>
      <div style="color:#475569;margin-top:3px;">${escapeHtml(invoice.customerBilling.address)}</div>
      <div style="color:#475569;">State: ${escapeHtml(invoice.customerBilling.state)}${invoice.customerBilling.pincode ? ` · PIN: ${escapeHtml(invoice.customerBilling.pincode)}` : ''}</div>
      <div style="color:#64748b;margin-top:3px;">Phone: ${escapeHtml(invoice.customerBilling.phone)}${invoice.customerBilling.email ? ` · ${escapeHtml(invoice.customerBilling.email)}` : ''}</div>
    </div>
  </div>

  <table style="margin-top:16px;">
    <thead>
      <tr style="background:#f8fafc;border-top:1px solid #cbd5e1;border-bottom:1px solid #cbd5e1;">
        <th style="padding:8px 6px;text-align:center;">#</th>
        <th style="padding:8px 6px;text-align:left;">Product &amp; Tax Class</th>
        <th style="padding:8px 6px;text-align:right;">Qty</th>
        <th style="padding:8px 6px;text-align:right;">Price</th>
        <th style="padding:8px 6px;text-align:right;">Discount</th>
        <th style="padding:8px 6px;text-align:right;">Taxable</th>
        <th style="padding:8px 6px;text-align:right;">Tax %</th>
        <th style="padding:8px 6px;text-align:right;">Tax Amt</th>
        <th style="padding:8px 6px;text-align:right;">Total</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div style="margin-top:16px;">
    <div class="label">Tax Breakup</div>
    ${
      invoice.isGstApplicable
        ? `<table>
            <thead>
              <tr style="background:#f8fafc;border-top:1px solid #cbd5e1;border-bottom:1px solid #cbd5e1;">
                <th style="padding:6px;text-align:left;">Tax Slab</th>
                <th style="padding:6px;text-align:center;">HSN/SAC</th>
                <th style="padding:6px;text-align:right;">Taxable Value</th>
                <th style="padding:6px;text-align:right;">CGST</th>
                <th style="padding:6px;text-align:right;">SGST</th>
                <th style="padding:6px;text-align:right;">IGST</th>
                <th style="padding:6px;text-align:right;">Total Tax</th>
              </tr>
            </thead>
            <tbody>${taxRowsHtml}</tbody>
          </table>`
        : `<div style="padding:8px 10px;border:1px solid #e2e8f0;border-radius:6px;color:#475569;">${
            invoice.sellerProfile.gstRegistered && invoice.sellerProfile.gstScheme === 'composition'
              ? 'Composition Taxpayer (Bill of Supply) — Not eligible to collect GST. Total GST: ₹0.00.'
              : 'Seller is not GST-registered — No GST charged on this supply. Total GST: ₹0.00.'
          }</div>`
    }
  </div>

  <div class="summary">
    <div class="summary-row"><span>Items Subtotal</span><span>${escapeHtml(formatINR(invoice.itemsGrossSubtotal))}</span></div>
    ${invoice.productDiscount > 0 ? `<div class="summary-row"><span>Product Discount</span><span>-${escapeHtml(formatINR(invoice.productDiscount))}</span></div>` : ''}
    ${invoice.couponDiscount > 0 ? `<div class="summary-row"><span>Coupon${invoice.couponCode ? ` (${escapeHtml(invoice.couponCode)})` : ''}</span><span>-${escapeHtml(formatINR(invoice.couponDiscount))}</span></div>` : ''}
    ${invoice.smartCoinsDiscount > 0 ? `<div class="summary-row"><span>Smart Coins Discount</span><span>-${escapeHtml(formatINR(invoice.smartCoinsDiscount))}</span></div>` : ''}
    <div class="summary-row"><span>Delivery Charges</span><span>${invoice.deliveryCharges > 0 ? escapeHtml(formatINR(invoice.deliveryCharges)) : 'FREE'}</span></div>
    ${invoice.platformFee > 0 ? `<div class="summary-row"><span>Platform Fee</span><span>${escapeHtml(formatINR(invoice.platformFee))}</span></div>` : ''}
    <div class="summary-row"><span>Total Tax (${invoice.isGstApplicable ? (invoice.sellerProfile.pricingMode === 'tax_inclusive' ? 'Inclusive' : 'Exclusive') : 'Non-GST'})</span><span>${escapeHtml(formatINR(invoice.totalTaxAmount))}</span></div>
    <div class="summary-row grand"><span>Total Payable Amount</span><span>${escapeHtml(formatINR(invoice.totalPayableAmount))}</span></div>
  </div>

  <div style="margin-top:14px;padding-top:10px;border-top:1px solid #e2e8f0;font-size:11px;color:#475569;">
    <strong>Amount in Words:</strong> ${escapeHtml(invoice.amountInWords)}
  </div>
  <div style="margin-top:8px;font-size:10.5px;color:#334155;">
    ${escapeHtml(loadAdminInvoiceSettings().footerNote || DEFAULT_ADMIN_INVOICE_SETTINGS.footerNote)}
  </div>
  <div style="margin-top:6px;font-size:10px;color:#64748b;">
    Computer-generated invoice via ${escapeHtml(storeSettings.storeName || 'Smart Basket')}. Read-only verified copy.
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const frameDoc = iframe.contentWindow?.document;
  if (!frameDoc) {
    document.body.removeChild(iframe);
    return;
  }

  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 1000);
    }
  }, 200);
}

// ============================================================================
// Reusable Invoice Document Preview Component (Read-Only)
// ============================================================================
const InvoiceDocumentView: React.FC<{
  invoice: ComputedInvoiceData;
  storeSettings: StoreSettings;
  readOnlyLabel?: string;
}> = ({ invoice, storeSettings, readOnlyLabel }) => {
  return (
    <div className="bg-white text-slate-900 rounded-xl border border-slate-200 overflow-hidden select-text">
      {/* Smart Basket Brand Header */}
      <div className="bg-[#2874F0] text-white px-5 sm:px-7 py-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="text-xl sm:text-2xl font-extrabold tracking-tight">
              {storeSettings.storeName || 'Smart Basket'}
            </span>
          </div>
          <p className="text-xs text-blue-100 mt-1">
            {storeSettings.businessAddress || 'Smart Basket Marketplace'}
          </p>
          <p className="text-xs text-blue-100/90 mt-0.5">
            {storeSettings.supportEmail}
            {storeSettings.supportPhone ? ` · ${storeSettings.supportPhone}` : ''}
          </p>
        </div>

        <div className="text-left sm:text-right">
          <p className="text-base sm:text-lg font-extrabold tracking-tight">
            {invoice.documentTitle}
          </p>
          <p className="text-xs text-blue-100 font-mono tabular-nums mt-1">
            {invoice.invoiceNumber
              ? `Invoice No: ${invoice.invoiceNumber}`
              : 'Invoice Pending Delivery Completion'}
          </p>
          {readOnlyLabel && (
            <p className="text-[11px] text-blue-100/90 mt-1 inline-flex items-center gap-1">
              <Lock className="w-3 h-3" />
              <span>{readOnlyLabel}</span>
            </p>
          )}
        </div>
      </div>

      {/* Key Metadata Strip */}
      <div className="px-5 sm:px-7 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600">
        <div>
          <span className="text-slate-500">Order ID: </span>
          <span className="font-semibold text-slate-900 font-mono tabular-nums">
            {invoice.orderDisplayId}
          </span>
        </div>
        <span aria-hidden="true" className="text-slate-300">·</span>
        <div>
          <span className="text-slate-500">Invoice Date: </span>
          <span className="font-semibold text-slate-900 tabular-nums">
            {invoice.invoiceDateLabel}
          </span>
        </div>
        <span aria-hidden="true" className="text-slate-300">·</span>
        <div>
          <span className="text-slate-500">Place of Supply: </span>
          <span className="font-semibold text-slate-900">{invoice.placeOfSupply}</span>
        </div>
        <span aria-hidden="true" className="text-slate-300">·</span>
        <div>
          <span className="text-slate-500">Payment: </span>
          <span className="font-semibold text-slate-900">
            {invoice.order.paymentMethod || 'Prepaid'}
            {invoice.order.paymentStatus ? ` (${invoice.order.paymentStatus})` : ''}
          </span>
        </div>
      </div>

      <div className="p-5 sm:p-7 space-y-6">
        {invoice.isPartialSellerView && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
            Seller-scoped invoice view: showing only items, proportional discounts, delivery share, and tax breakup attributable to{' '}
            <span className="font-semibold text-slate-900">{invoice.sellerProfile.storeName}</span>.
          </div>
        )}

        {/* Seller & Customer Details */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-1.5">
            <h4 className="text-xs font-bold text-[#2874F0]">Sold By (Seller Details)</h4>
            <p className="text-sm font-bold text-slate-900">
              {invoice.sellerProfile.legalBusinessName || invoice.sellerProfile.storeName}
            </p>
            {invoice.sellerProfile.ownerName && (
              <p className="text-xs text-slate-600">
                Proprietor: {invoice.sellerProfile.ownerName}
              </p>
            )}
            <p className="text-xs text-slate-600 leading-relaxed">
              {invoice.sellerProfile.address || 'Registered Smart Basket Marketplace Seller'}
            </p>
            {(invoice.sellerProfile.city || invoice.sellerProfile.state || invoice.sellerProfile.pincode) && (
              <p className="text-xs text-slate-600">
                {[invoice.sellerProfile.city, invoice.sellerProfile.state, invoice.sellerProfile.pincode]
                  .filter(Boolean)
                  .join(', ')}
              </p>
            )}
            {(invoice.sellerProfile.phone || invoice.sellerProfile.email) && (
              <p className="text-xs text-slate-500">
                {[invoice.sellerProfile.phone, invoice.sellerProfile.email].filter(Boolean).join(' · ')}
              </p>
            )}
            <div className="pt-1 text-xs">
              {invoice.sellerProfile.gstRegistered && invoice.sellerProfile.gstin ? (
                <p className="font-semibold text-emerald-700 font-mono tabular-nums">
                  GSTIN: {invoice.sellerProfile.gstin}{' '}
                  <span className="font-sans font-normal text-slate-500">
                    ({invoice.sellerProfile.gstScheme === 'composition' ? 'Composition' : 'Regular'})
                  </span>
                </p>
              ) : (
                <p className="text-slate-500">
                  GST Registration: Not GST-Registered (No GST Charged)
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1.5 md:border-l md:border-slate-100 md:pl-6">
            <h4 className="text-xs font-bold text-[#2874F0]">Billed To (Customer Billing Details)</h4>
            <p className="text-sm font-bold text-slate-900">{invoice.customerBilling.name}</p>
            <p className="text-xs text-slate-600 leading-relaxed">
              {invoice.customerBilling.address}
            </p>
            <p className="text-xs text-slate-600">
              State: {invoice.customerBilling.state}
              {invoice.customerBilling.pincode ? ` · PIN: ${invoice.customerBilling.pincode}` : ''}
            </p>
            <p className="text-xs text-slate-500">
              Phone: {invoice.customerBilling.phone}
              {invoice.customerBilling.email ? ` · ${invoice.customerBilling.email}` : ''}
            </p>
            {invoice.order.razorpayPaymentId && (
              <p className="text-[11px] text-slate-500 font-mono pt-1">
                Payment Ref: {invoice.order.razorpayPaymentId}
              </p>
            )}
          </div>
        </div>

        {/* Itemized Line Items Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-3 text-center w-10">#</th>
                <th className="py-2.5 px-3">Product &amp; Tax Classification</th>
                <th className="py-2.5 px-3 text-right">Qty</th>
                <th className="py-2.5 px-3 text-right">Item Price</th>
                <th className="py-2.5 px-3 text-right">Discount</th>
                <th className="py-2.5 px-3 text-right">Taxable Value</th>
                <th className="py-2.5 px-3 text-right">Tax %</th>
                <th className="py-2.5 px-3 text-right">Tax Amt</th>
                <th className="py-2.5 px-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {invoice.lines.map((line) => (
                <tr key={`${line.index}-${line.productId}`}>
                  <td className="py-3 px-3 text-center text-slate-500 tabular-nums">
                    {line.index}
                  </td>
                  <td className="py-3 px-3">
                    <p className="font-semibold text-slate-900">
                      {line.productName}
                      {line.variant ? (
                        <span className="font-normal text-slate-500"> ({line.variant})</span>
                      ) : null}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {line.classificationLabel}
                      {line.hsnSacCode !== '—' ? ` · HSN/SAC ${line.hsnSacCode}` : ''}
                    </p>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                    {line.quantity}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                    {formatINR(line.unitPrice)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700">
                    {line.itemDiscount > 0 ? `-${formatINR(line.itemDiscount)}` : '—'}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                    {formatINR(line.taxableValue)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                    {line.taxRatePercent}%
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                    {formatINR(line.totalTaxAmount)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {formatINR(line.lineTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Tax Breakup + Financial Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-800">Tax Breakup</h4>
              <span className="text-[11px] text-slate-500">
                {invoice.supplyType === 'intra_state'
                  ? 'Intra-State Supply (CGST + SGST)'
                  : invoice.supplyType === 'inter_state'
                  ? 'Inter-State Supply (IGST)'
                  : 'Non-GST / Exempt Supply'}
              </span>
            </div>

            {invoice.isGstApplicable ? (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-2 px-2.5">Slab / Class</th>
                      <th className="py-2 px-2 text-right">Taxable</th>
                      <th className="py-2 px-2 text-right">CGST</th>
                      <th className="py-2 px-2 text-right">SGST</th>
                      <th className="py-2 px-2 text-right">IGST</th>
                      <th className="py-2 px-2.5 text-right">Total Tax</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoice.taxBreakup.map((slab) => (
                      <tr key={`${slab.classificationLabel}-${slab.ratePercent}`}>
                        <td className="py-2 px-2.5 text-slate-700">
                          {slab.classificationLabel} ({slab.ratePercent}%)
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-800">
                          {formatINR(slab.taxableValue)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700">
                          {formatINR(slab.cgstAmount)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700">
                          {formatINR(slab.sgstAmount)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700">
                          {formatINR(slab.igstAmount)}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatINR(slab.totalTax)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                {invoice.sellerProfile.gstRegistered && invoice.sellerProfile.gstScheme === 'composition'
                  ? 'Composition Scheme Taxpayer — Bill of Supply issued without collecting GST from the customer (Total GST: ₹0.00).'
                  : 'This seller is not GST-registered. No GST (CGST / SGST / IGST) has been charged on this invoice (Total GST: ₹0.00).'}
              </div>
            )}

            <p className="text-xs text-slate-600 pt-1">
              <span className="font-semibold text-slate-800">Amount in Words: </span>
              {invoice.amountInWords}
            </p>
          </div>

          <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between text-slate-700">
              <span>Items Subtotal</span>
              <span className="font-mono tabular-nums font-medium">
                {formatINR(invoice.itemsGrossSubtotal)}
              </span>
            </div>

            {invoice.productDiscount > 0 && (
              <div className="flex items-center justify-between text-emerald-700">
                <span>Product Discount</span>
                <span className="font-mono tabular-nums">
                  -{formatINR(invoice.productDiscount)}
                </span>
              </div>
            )}

            {invoice.couponDiscount > 0 && (
              <div className="flex items-center justify-between text-emerald-700">
                <span>
                  Coupon Discount{invoice.couponCode ? ` (${invoice.couponCode})` : ''}
                </span>
                <span className="font-mono tabular-nums">
                  -{formatINR(invoice.couponDiscount)}
                </span>
              </div>
            )}

            {invoice.smartCoinsDiscount > 0 && (
              <div className="flex items-center justify-between text-emerald-700">
                <span>Smart Coins Discount</span>
                <span className="font-mono tabular-nums">
                  -{formatINR(invoice.smartCoinsDiscount)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between text-slate-700">
              <span>Delivery Charges</span>
              <span className="font-mono tabular-nums">
                {invoice.deliveryCharges > 0 ? formatINR(invoice.deliveryCharges) : 'FREE'}
              </span>
            </div>

            {invoice.platformFee > 0 && (
              <div className="flex items-center justify-between text-slate-700">
                <span>Platform Handling Fee</span>
                <span className="font-mono tabular-nums">
                  {formatINR(invoice.platformFee)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between text-slate-700">
              <span>
                {invoice.isGstApplicable
                  ? invoice.sellerProfile.pricingMode === 'tax_inclusive'
                    ? 'Total GST (Included)'
                    : 'Total GST Added'
                  : 'Total GST'}
              </span>
              <span className="font-mono tabular-nums">{formatINR(invoice.totalTaxAmount)}</span>
            </div>

            <div className="pt-2.5 mt-1 border-t border-slate-300 flex items-center justify-between text-sm font-extrabold text-slate-900">
              <span>Total Payable Amount</span>
              <span className="font-mono tabular-nums text-[#2874F0] text-base">
                {formatINR(invoice.totalPayableAmount)}
              </span>
            </div>
          </div>
        </div>

        {/* Linked Credit Notes / Corrections Reference (Original Invoice Preserved Intact) */}
        {(() => {
          const linkedNotes = loadInvoiceAdjustments().filter(
            (adj) =>
              adj.originalInvoiceKey === invoice.invoiceKey ||
              (invoice.invoiceNumber && adj.originalInvoiceNumber === invoice.invoiceNumber)
          );
          if (linkedNotes.length === 0) return null;
          return (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 space-y-2">
              <p className="text-xs font-bold text-amber-900">
                Linked Correction / Credit Notes ({linkedNotes.length}) — Original Historical Invoice Preserved
              </p>
              <div className="space-y-1.5">
                {linkedNotes.map((note) => (
                  <div
                    key={note.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900/90 border-t border-amber-200/70 pt-1.5"
                  >
                    <span>
                      <span className="font-mono font-bold">{note.noteNumber}</span>
                      {' · '}
                      {note.type === 'credit_note' ? 'Credit Note' : 'Correction Note'}
                      {' · '}
                      {note.reason}
                    </span>
                    <span className="font-mono tabular-nums font-semibold">
                      Adjustment: -{formatINR(note.adjustmentAmount)} · Net:{' '}
                      {formatINR(note.revisedNetPayable)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* Footer Declaration */}
        <div className="pt-4 border-t border-slate-100 space-y-1.5 text-[11px] text-slate-500">
          <p className="text-slate-600">
            {loadAdminInvoiceSettings().footerNote || DEFAULT_ADMIN_INVOICE_SETTINGS.footerNote}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Computer-generated {invoice.documentTitle.toLowerCase()} issued via{' '}
              {storeSettings.storeName || 'Smart Basket'}.
            </span>
            <span>Authorized Seller: {invoice.sellerProfile.storeName}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Customer Read-Only Invoice Modal (Drop-in for Order View / Download / Print)
// ============================================================================
export interface CustomerInvoiceModalProps {
  order: Order | null;
  currentUser?: User | null;
  products: Product[];
  categories: Category[];
  storeSettings: StoreSettings;
  publicSellers: PublicSellerDirectoryItem[];
  onClose: () => void;
}

export const CustomerInvoiceModal: React.FC<CustomerInvoiceModalProps> = ({
  order,
  currentUser,
  products,
  categories,
  storeSettings,
  publicSellers,
  onClose,
}) => {
  const [gstProfiles, setGstProfiles] = useState<Record<string, SellerGstProfile>>(() =>
    loadSellerGstProfiles()
  );
  const [, setSettingsRefreshTick] = useState(0);

  useEffect(() => {
    const refreshGst = () => setGstProfiles(loadSellerGstProfiles());
    const refreshOther = () => setSettingsRefreshTick((t) => t + 1);
    window.addEventListener(GST_PROFILES_EVENT, refreshGst);
    window.addEventListener(ADMIN_SETTINGS_EVENT, refreshOther);
    window.addEventListener(ADJUSTMENTS_EVENT, refreshOther);
    return () => {
      window.removeEventListener(GST_PROFILES_EVENT, refreshGst);
      window.removeEventListener(ADMIN_SETTINGS_EVENT, refreshOther);
      window.removeEventListener(ADJUSTMENTS_EVENT, refreshOther);
    };
  }, []);

  // Hydrate seller's GST profile from Firestore when viewing order modal across devices
  useEffect(() => {
    if (!order) return;
    const firstItem = order.items?.[0];
    const matchedProduct = firstItem ? products.find((p) => p.id === firstItem.product_id) : undefined;
    const sellerId = firstItem?.sellerId || matchedProduct?.sellerId || order.sellerIds?.[0] || '';
    const sellerEmail = firstItem?.sellerEmail || matchedProduct?.sellerEmail || order.sellerEmails?.[0] || '';
    const sellerName = firstItem?.sellerName || matchedProduct?.sellerName || '';
    const sellerKey = resolveSellerScopeKey(sellerId, sellerEmail, sellerName);
    let active = true;
    void getDoc(doc(db, 'seller_gst_profiles', sanitizeFirestoreDocId(sellerKey)))
      .then((snap) => {
        if (!active || !snap.exists()) return;
        const remote = snap.data() as SellerGstProfile;
        if (remote && typeof remote.sellerKey === 'string') {
          const merged = { ...loadSellerGstProfiles(), [remote.sellerKey]: remote };
          saveSellerGstProfiles(merged);
          setGstProfiles(merged);
        }
      })
      .catch(() => {
        // Silent fallback to local profiles
      });
    return () => {
      active = false;
    };
  }, [order, products]);

  const computed = useMemo<ComputedInvoiceData | null>(() => {
    if (!order) return null;

    // Customer RBAC guard: ensure signed-in customer can only view their own order
    if (currentUser && !doesOrderMatchUser(order, currentUser)) {
      return null;
    }

    const firstItem = order.items?.[0];
    const matchedProduct = firstItem ? products.find((p) => p.id === firstItem.product_id) : undefined;
    const sellerId = firstItem?.sellerId || matchedProduct?.sellerId || order.sellerIds?.[0] || '';
    const sellerEmail = firstItem?.sellerEmail || matchedProduct?.sellerEmail || order.sellerEmails?.[0] || '';
    const sellerName = firstItem?.sellerName || matchedProduct?.sellerName || '';
    const sellerKey = resolveSellerScopeKey(sellerId, sellerEmail, sellerName);

    const matchedPublicSeller = publicSellers.find(
      (s) =>
        (sellerId && (s.uid === sellerId || s.id === sellerId || s.docId === sellerId)) ||
        (sellerName && normalizeText(s.storeName) === normalizeText(sellerName))
    );

    const savedProfile = gstProfiles[sellerKey];
    const sellerProfile =
      savedProfile ||
      buildDefaultSellerGstProfile({
        sellerKey,
        publicSeller: matchedPublicSeller,
        storeSettings,
        fallbackStoreName: sellerName,
        fallbackEmail: sellerEmail,
      });

    const record = getOrGenerateUniqueInvoiceRecord(order, sellerKey, false);

    return computeInvoiceData({
      order,
      scopedItems: order.items || [],
      isPartialSellerView: false,
      sellerProfile,
      products,
      categories,
      invoiceRecord: record,
    });
  }, [order, currentUser, products, categories, storeSettings, publicSellers, gstProfiles]);

  // Log customer view audit trail when modal opens for an eligible invoice
  useEffect(() => {
    if (!computed || computed.isCancelled) return;
    if (computed.isEligibleCompleted) {
      ensureOriginalSnapshotPreserved(computed);
    }
    appendInvoiceAuditLog({
      action: 'viewed',
      category: 'invoice',
      actorName: currentUser?.name || computed.customerBilling.name || 'Customer',
      actorEmail: currentUser?.email || computed.customerBilling.email || '',
      actorRole: 'customer',
      targetRef: computed.invoiceNumber || computed.orderDisplayId,
      details: `Opened read-only customer invoice modal for Order ${computed.orderDisplayId}.`,
    });
  }, [computed?.invoiceKey, computed?.invoiceNumber]);

  if (!order) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Smart Basket Customer Invoice"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {computed?.invoiceNumber
                ? `Invoice ${computed.invoiceNumber}`
                : `Order ${order.orderNumber || `#${order.id}`} Invoice`}
            </h3>
            <p className="text-xs text-slate-500">
              Read-only customer invoice copy · {storeSettings.storeName || 'Smart Basket'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {computed && !computed.isCancelled && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    downloadInvoicePdf(computed, storeSettings);
                    appendInvoiceAuditLog({
                      action: 'pdf_downloaded',
                      category: 'invoice',
                      actorName: currentUser?.name || computed.customerBilling.name || 'Customer',
                      actorEmail: currentUser?.email || computed.customerBilling.email || '',
                      actorRole: 'customer',
                      targetRef: computed.invoiceNumber || computed.orderDisplayId,
                      details: `Customer downloaded PDF copy of ${computed.invoiceNumber || computed.orderDisplayId}.`,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    printInvoiceDocument(computed, storeSettings);
                    appendInvoiceAuditLog({
                      action: 'printed',
                      category: 'invoice',
                      actorName: currentUser?.name || computed.customerBilling.name || 'Customer',
                      actorEmail: currentUser?.email || computed.customerBilling.email || '',
                      actorRole: 'customer',
                      targetRef: computed.invoiceNumber || computed.orderDisplayId,
                      details: `Customer triggered print for ${computed.invoiceNumber || computed.orderDisplayId}.`,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice modal"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto bg-[#F1F3F6]">
          {!computed ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-2">
              <Lock className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">Access Restricted</p>
              <p className="text-xs text-slate-500">
                You can only view invoices belonging to your signed-in account.
              </p>
            </div>
          ) : computed.isCancelled ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-2.5">
              <FileText className="w-9 h-9 text-rose-500 mx-auto" />
              <h4 className="text-base font-bold text-slate-900">
                Invoice Unavailable for Cancelled Order
              </h4>
              <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
                Order {computed.orderDisplayId} was cancelled. Per Smart Basket invoicing rules,
                cancelled orders are strictly excluded and do not generate invoice numbers.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {!computed.isEligibleCompleted && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                  Order status is <span className="font-semibold">{order.status}</span>. An
                  official unique invoice number automatically generates once the order is
                  completed (Delivered). Below is a read-only proforma summary.
                </div>
              )}
              <InvoiceDocumentView
                invoice={computed}
                storeSettings={storeSettings}
                readOnlyLabel="Read-Only Customer Copy"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Main Modular Component: SMART BASKET – INVOICE AND GST MANAGEMENT MODULE
// ============================================================================
export interface InvoiceModuleProps {
  role: InvoiceModuleRole;
  currentUser: User | null;
  orders: Order[];
  products: Product[];
  categories: Category[];
  storeSettings: StoreSettings;
  publicSellers: PublicSellerDirectoryItem[];
  isVerifiedAdmin?: boolean;
}

export const InvoiceModule: React.FC<InvoiceModuleProps> = ({
  role,
  currentUser,
  orders: propOrders,
  products,
  categories,
  storeSettings,
  publicSellers,
  isVerifiedAdmin = false,
}) => {
  const isReadOnlyCustomer = role === 'customer';
  const isAdminRole = role === 'admin' && Boolean(isVerifiedAdmin);
  const canManageGst = role === 'seller' || isAdminRole;

  const [activeTab, setActiveTab] = useState<
    'invoices' | 'credit_notes' | 'admin_settings' | 'gst_settings' | 'audit_log'
  >('invoices');
  const [searchQuery, setSearchQuery] = useState('');
  const [orderIdSearch, setOrderIdSearch] = useState('');
  const [sellerFilterKey, setSellerFilterKey] = useState<string>('all');
  const [gstFilter, setGstFilter] = useState<'all' | 'gst' | 'non_gst'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedInvoiceKey, setSelectedInvoiceKey] = useState<string | null>(null);

  // Live role-scoped Firestore subscriptions
  const [adminOrders, setAdminOrders] = useState<Order[]>([]);
  const [adminSellers, setAdminSellers] = useState<SellerProfile[]>([]);
  const [sellerProfileDoc, setSellerProfileDoc] = useState<SellerProfile | null>(null);
  const [sellerOrders, setSellerOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(role !== 'customer');

  // Local + Firestore-synced GST profiles, Admin Invoice Settings, Credit/Correction Notes & Audit Logs
  const [gstProfiles, setGstProfiles] = useState<Record<string, SellerGstProfile>>(() =>
    loadSellerGstProfiles()
  );
  const [adminSettings, setAdminSettings] = useState<AdminInvoiceSettings>(() =>
    loadAdminInvoiceSettings()
  );
  const [draftAdminSettings, setDraftAdminSettings] = useState<AdminInvoiceSettings>(() =>
    loadAdminInvoiceSettings()
  );
  const [adminSettingsFeedback, setAdminSettingsFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [adjustments, setAdjustments] = useState<InvoiceAdjustmentRecord[]>(() =>
    loadInvoiceAdjustments()
  );
  const [auditLogs, setAuditLogs] = useState<InvoiceAuditLogEntry[]>(() =>
    loadInvoiceAuditLogs()
  );
  const [, setRegistryTick] = useState(0);

  // Credit Note / Invoice Correction Composer State (Admin Only)
  const [adjInvoiceKey, setAdjInvoiceKey] = useState<string>('');
  const [adjType, setAdjType] = useState<InvoiceAdjustmentType>('credit_note');
  const [adjAmount, setAdjAmount] = useState<string>('');
  const [adjTaxAmount, setAdjTaxAmount] = useState<string>('0');
  const [adjReason, setAdjReason] = useState<string>(ADJUSTMENT_REASON_OPTIONS[0]);
  const [adjNotes, setAdjNotes] = useState<string>('');
  const [adjFeedback, setAdjFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [selectedAdjustmentId, setSelectedAdjustmentId] = useState<string | null>(null);
  const [adjSearchQuery, setAdjSearchQuery] = useState('');
  const [adjSellerFilterKey, setAdjSellerFilterKey] = useState<string>('all');

  // Audit Log Filter State (Admin Only)
  const [auditActionFilter, setAuditActionFilter] = useState<'all' | InvoiceAuditAction>('all');
  const [auditRoleFilter, setAuditRoleFilter] = useState<'all' | InvoiceModuleRole>('all');
  const [auditSearchQuery, setAuditSearchQuery] = useState('');

  // GST Settings Editor State
  const [editingSellerKey, setEditingSellerKey] = useState<string>('');
  const [draftProfile, setDraftProfile] = useState<SellerGstProfile | null>(null);
  const [settingsFeedback, setSettingsFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [newRateLabel, setNewRateLabel] = useState('');
  const [newRatePercent, setNewRatePercent] = useState('');
  const [newClassScope, setNewClassScope] = useState<'product' | 'category'>('category');
  const [newClassTargetId, setNewClassTargetId] = useState('');
  const [newClassName, setNewClassName] = useState('');
  const [newClassHsn, setNewClassHsn] = useState('');
  const [newClassRate, setNewClassRate] = useState('18');

  const actorName =
    currentUser?.name?.trim() ||
    sellerProfileDoc?.ownerName?.trim() ||
    (role === 'admin' ? 'Smart Basket Admin' : role === 'seller' ? 'Seller' : 'Customer');
  const actorEmail = currentUser?.email?.trim() || sellerProfileDoc?.email?.trim() || '';

  const recordAudit = useCallback(
    (
      action: InvoiceAuditAction,
      category: InvoiceAuditCategory,
      targetRef: string,
      details: string
    ) => {
      const entry = appendInvoiceAuditLog({
        action,
        category,
        actorName,
        actorEmail,
        actorRole: role,
        targetRef,
        details,
      });
      setAuditLogs((prev) => [entry, ...prev.filter((e) => e.id !== entry.id)].slice(0, 500));
    },
    [actorName, actorEmail, role]
  );

  // Enforce role-safe activeTab whenever role changes (customers are strictly read-only)
  useEffect(() => {
    if (role === 'customer' && activeTab !== 'invoices') {
      setActiveTab('invoices');
    } else if (
      role === 'seller' &&
      activeTab !== 'invoices' &&
      activeTab !== 'gst_settings'
    ) {
      setActiveTab('invoices');
    }
  }, [role, activeTab]);

  // Keep synced with updates across tabs/modals
  useEffect(() => {
    const onGstUpdate = () => setGstProfiles(loadSellerGstProfiles());
    const onRegUpdate = () => setRegistryTick((t) => t + 1);
    const onAdminSettingsUpdate = () => {
      const fresh = loadAdminInvoiceSettings();
      setAdminSettings(fresh);
      setDraftAdminSettings(fresh);
    };
    const onAdjUpdate = () => setAdjustments(loadInvoiceAdjustments());
    const onAuditUpdate = () => setAuditLogs(loadInvoiceAuditLogs());

    window.addEventListener(GST_PROFILES_EVENT, onGstUpdate);
    window.addEventListener(INVOICE_REGISTRY_EVENT, onRegUpdate);
    window.addEventListener(ADMIN_SETTINGS_EVENT, onAdminSettingsUpdate);
    window.addEventListener(ADJUSTMENTS_EVENT, onAdjUpdate);
    window.addEventListener(AUDIT_LOG_EVENT, onAuditUpdate);
    return () => {
      window.removeEventListener(GST_PROFILES_EVENT, onGstUpdate);
      window.removeEventListener(INVOICE_REGISTRY_EVENT, onRegUpdate);
      window.removeEventListener(ADMIN_SETTINGS_EVENT, onAdminSettingsUpdate);
      window.removeEventListener(ADJUSTMENTS_EVENT, onAdjUpdate);
      window.removeEventListener(AUDIT_LOG_EVENT, onAuditUpdate);
    };
  }, []);

  // Hydrate Admin Invoice Settings from Firestore for all roles (silent fallback to localStorage)
  useEffect(() => {
    let active = true;
    void getDoc(doc(db, 'settings', 'invoice_admin_config'))
      .then((snap) => {
        if (!active || !snap.exists()) return;
        const remote = snap.data() as Partial<AdminInvoiceSettings>;
        if (remote && typeof remote.invoicePrefix === 'string') {
          const merged: AdminInvoiceSettings = {
            ...loadAdminInvoiceSettings(),
            ...remote,
            invoicePrefix: sanitizePrefix(
              remote.invoicePrefix,
              DEFAULT_ADMIN_INVOICE_SETTINGS.invoicePrefix
            ),
            creditNotePrefix: sanitizePrefix(
              remote.creditNotePrefix || '',
              DEFAULT_ADMIN_INVOICE_SETTINGS.creditNotePrefix
            ),
          };
          saveAdminInvoiceSettings(merged);
          setAdminSettings(merged);
          setDraftAdminSettings(merged);
        }
      })
      .catch(() => {
        // Silent fallback to localStorage
      });
    return () => {
      active = false;
    };
  }, []);

  // Hydrate Credit Notes / Invoice Corrections & Compliance Audit Logs from Firestore for Admin
  useEffect(() => {
    if (!isAdminRole) return;
    let active = true;

    void getDocs(collection(db, 'invoice_adjustments'))
      .then((snap) => {
        if (!active || snap.empty) return;
        const remoteItems = snap.docs
          .map((d) => d.data() as InvoiceAdjustmentRecord)
          .filter((r) => Boolean(r && typeof r.id === 'string' && typeof r.noteNumber === 'string'));
        if (remoteItems.length === 0) return;
        const mergedMap = new Map<string, InvoiceAdjustmentRecord>();
        for (const item of [...loadInvoiceAdjustments(), ...remoteItems]) {
          mergedMap.set(item.id, item);
        }
        const mergedList = Array.from(mergedMap.values()).sort(
          (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
        );
        saveInvoiceAdjustments(mergedList);
        setAdjustments(mergedList);
      })
      .catch(() => {
        // Silent fallback to localStorage
      });

    void getDocs(collection(db, 'invoice_audit_logs'))
      .then((snap) => {
        if (!active || snap.empty) return;
        const remoteLogs = snap.docs
          .map((d) => d.data() as InvoiceAuditLogEntry)
          .filter((r) => Boolean(r && typeof r.id === 'string' && typeof r.action === 'string'));
        if (remoteLogs.length === 0) return;
        const mergedMap = new Map<string, InvoiceAuditLogEntry>();
        for (const item of [...loadInvoiceAuditLogs(), ...remoteLogs]) {
          mergedMap.set(item.id, item);
        }
        const mergedList = Array.from(mergedMap.values())
          .sort((a, b) => Date.parse(b.timestamp || '') - Date.parse(a.timestamp || ''))
          .slice(0, 500);
        try {
          localStorage.setItem(INVOICE_AUDIT_LOG_STORAGE_KEY, JSON.stringify(mergedList));
        } catch {
          // Ignore storage quota errors
        }
        setAuditLogs(mergedList);
      })
      .catch(() => {
        // Silent fallback to localStorage
      });

    return () => {
      active = false;
    };
  }, [isAdminRole]);

  // Admin subscriptions (strictly gated on verified admin session)
  useEffect(() => {
    if (role !== 'admin' || !isVerifiedAdmin) {
      if (role === 'admin') {
        setAdminOrders([]);
        setAdminSellers([]);
        setLoadingOrders(false);
      }
      return;
    }
    setLoadingOrders(true);
    const unsubOrders = subscribeAllOrdersFirestore(
      (list) => {
        setAdminOrders(list);
        setLoadingOrders(false);
      },
      () => setLoadingOrders(false)
    );
    const unsubSellers = subscribeAllSellersFirestore((list) => {
      setAdminSellers(list);
    });
    return () => {
      unsubOrders();
      unsubSellers();
    };
  }, [role, isVerifiedAdmin]);

  // Seller subscriptions (strictly scoped to signed-in seller)
  useEffect(() => {
    if (role !== 'seller') return;
    if (!currentUser) {
      setSellerProfileDoc(null);
      setSellerOrders([]);
      setLoadingOrders(false);
      return;
    }
    const unsubProfile = subscribeSellerProfileFirestore(
      currentUser.uid,
      currentUser.email,
      (profile) => setSellerProfileDoc(profile)
    );
    return () => unsubProfile();
  }, [role, currentUser]);

  const currentSellerIdentities = useMemo(() => {
    const ids = new Set<string>();
    const emails = new Set<string>();
    const productIds = new Set<number>();

    if (role === 'seller' && currentUser) {
      if (currentUser.uid) ids.add(currentUser.uid);
      if (currentUser.docId) ids.add(currentUser.docId);
      if (sellerProfileDoc?.uid) ids.add(sellerProfileDoc.uid);
      if (sellerProfileDoc?.id) ids.add(sellerProfileDoc.id);
      if (sellerProfileDoc?.docId) ids.add(sellerProfileDoc.docId);

      if (currentUser.email) emails.add(normalizeText(currentUser.email));
      if (sellerProfileDoc?.email) emails.add(normalizeText(sellerProfileDoc.email));
      if (sellerProfileDoc?.businessEmail) emails.add(normalizeText(sellerProfileDoc.businessEmail));

      for (const p of products) {
        const pSid = String(p.sellerId || '').trim();
        const pEmail = normalizeText(p.sellerEmail);
        if ((pSid && ids.has(pSid)) || (pEmail && emails.has(pEmail))) {
          productIds.add(p.id);
        }
      }
    }

    return { ids, emails, productIds };
  }, [role, currentUser, sellerProfileDoc, products]);

  useEffect(() => {
    if (role !== 'seller') return;
    const primarySellerId =
      sellerProfileDoc?.uid || sellerProfileDoc?.id || currentUser?.uid || '';
    const primaryEmail = sellerProfileDoc?.email || currentUser?.email || '';
    if (!primarySellerId && !primaryEmail) {
      setSellerOrders([]);
      setLoadingOrders(false);
      return;
    }

    setLoadingOrders(true);
    const prodIds = Array.from(currentSellerIdentities.productIds);
    const unsub = subscribeSellerOrdersFirestore(
      primarySellerId,
      primaryEmail,
      prodIds,
      (list) => {
        setSellerOrders(list);
        setLoadingOrders(false);
      },
      () => setLoadingOrders(false)
    );
    return () => unsub();
  }, [role, sellerProfileDoc, currentUser, currentSellerIdentities.productIds]);

  // Helper to resolve SellerGstProfile for any sellerKey
  const resolveProfileForKey = useCallback(
    (
      sellerKey: string,
      hint?: {
        sellerRecord?: SellerProfile | null;
        publicSeller?: PublicSellerDirectoryItem | null;
        fallbackStoreName?: string;
        fallbackEmail?: string;
      }
    ): SellerGstProfile => {
      const saved = gstProfiles[sellerKey];
      if (saved) return saved;

      const matchedSeller =
        hint?.sellerRecord ||
        adminSellers.find(
          (s) =>
            s.uid === sellerKey ||
            s.id === sellerKey ||
            s.docId === sellerKey ||
            `email:${normalizeText(s.email)}` === sellerKey
        ) ||
        (role === 'seller' && sellerProfileDoc ? sellerProfileDoc : null);

      const matchedPublic =
        hint?.publicSeller ||
        publicSellers.find(
          (s) => s.uid === sellerKey || s.id === sellerKey || s.docId === sellerKey
        );

      return buildDefaultSellerGstProfile({
        sellerKey,
        sellerRecord: matchedSeller,
        publicSeller: matchedPublic,
        storeSettings,
        fallbackStoreName: hint?.fallbackStoreName,
        fallbackEmail: hint?.fallbackEmail,
      });
    },
    [gstProfiles, adminSellers, publicSellers, role, sellerProfileDoc, storeSettings]
  );

  // Current seller's canonical key (for role === 'seller')
  const ownSellerKey = useMemo(() => {
    if (role !== 'seller') return '';
    return resolveSellerScopeKey(
      sellerProfileDoc?.uid || sellerProfileDoc?.id || currentUser?.uid,
      sellerProfileDoc?.email || currentUser?.email,
      sellerProfileDoc?.storeName || currentUser?.name
    );
  }, [role, sellerProfileDoc, currentUser]);

  // Try hydrating seller's GST profile from Firestore once (silent fallback)
  useEffect(() => {
    if (!canManageGst) return;
    const keyToHydrate = role === 'seller' ? ownSellerKey : editingSellerKey;
    if (!keyToHydrate) return;
    let active = true;
    void getDoc(doc(db, 'seller_gst_profiles', sanitizeFirestoreDocId(keyToHydrate)))
      .then((snap) => {
        if (!active || !snap.exists()) return;
        const remote = snap.data() as SellerGstProfile;
        if (remote && typeof remote.sellerKey === 'string') {
          const merged = { ...loadSellerGstProfiles(), [remote.sellerKey]: remote };
          saveSellerGstProfiles(merged);
          setGstProfiles(merged);
        }
      })
      .catch(() => {
        // Silent fallback to local profiles
      });
    return () => {
      active = false;
    };
  }, [canManageGst, role, ownSellerKey, editingSellerKey]);

  // Build role-scoped orders list
  const roleScopedRawOrders = useMemo<Order[]>(() => {
    if (role === 'admin') {
      return adminOrders.length > 0 ? adminOrders : propOrders;
    }
    if (role === 'seller') {
      if (!currentUser) return [];
      return sellerOrders;
    }
    // Customer role: strictly filter to logged-in customer's own orders
    if (!currentUser) return [];
    return propOrders.filter((ord) => doesOrderMatchUser(ord, currentUser));
  }, [role, adminOrders, sellerOrders, propOrders, currentUser]);

  // Hydrate Firestore seller GST profiles referenced by visible orders (for customers & admins across devices)
  useEffect(() => {
    if (role === 'seller' || roleScopedRawOrders.length === 0) return;
    const productById = new Map(products.map((p) => [p.id, p]));
    const sellerKeys = new Set<string>();
    for (const order of roleScopedRawOrders) {
      const firstItem = order.items?.[0];
      const prod = firstItem ? productById.get(firstItem.product_id) : undefined;
      const sId = firstItem?.sellerId || prod?.sellerId || order.sellerIds?.[0] || '';
      const sEmail = firstItem?.sellerEmail || prod?.sellerEmail || order.sellerEmails?.[0] || '';
      const sName = firstItem?.sellerName || prod?.sellerName || '';
      sellerKeys.add(resolveSellerScopeKey(sId, sEmail, sName));
    }
    let active = true;
    const existing = loadSellerGstProfiles();
    const keysToFetch = Array.from(sellerKeys).filter((k) => !existing[k]);
    if (keysToFetch.length === 0) return;

    void Promise.all(
      keysToFetch.map((k) =>
        getDoc(doc(db, 'seller_gst_profiles', sanitizeFirestoreDocId(k)))
          .then((snap) => (snap.exists() ? (snap.data() as SellerGstProfile) : null))
          .catch(() => null)
      )
    ).then((fetched) => {
      if (!active) return;
      const valid = fetched.filter(
        (p): p is SellerGstProfile => Boolean(p && typeof p.sellerKey === 'string')
      );
      if (valid.length === 0) return;
      const merged = { ...loadSellerGstProfiles() };
      for (const prof of valid) {
        merged[prof.sellerKey] = prof;
      }
      saveSellerGstProfiles(merged);
      setGstProfiles(merged);
    });

    return () => {
      active = false;
    };
  }, [role, roleScopedRawOrders, products]);

  // Compute eligible completed invoices & excluded/pending counts
  const { invoices, excludedCancelledCount, pendingCompletionCount } = useMemo(() => {
    let cancelledCount = 0;
    let pendingCount = 0;
    const computedList: ComputedInvoiceData[] = [];
    const productById = new Map(products.map((p) => [p.id, p]));

    for (const order of roleScopedRawOrders) {
      // For seller role, enforce item-level RBAC so a seller ONLY sees their own items
      let scopedItems = Array.isArray(order.items) ? order.items : [];
      let isPartialSellerView = false;

      if (role === 'seller') {
        const ownItems = scopedItems.filter((it) =>
          doesItemBelongToSeller(it, currentSellerIdentities)
        );
        if (ownItems.length === 0) {
          continue; // Never leak orders without this seller's items
        }
        isPartialSellerView = ownItems.length < scopedItems.length;
        scopedItems = ownItems;
      }

      if (isOrderCancelled(order)) {
        cancelledCount += 1;
        continue; // Requirement 1: Strictly exclude cancelled orders
      }

      if (!isOrderEligibleForInvoice(order)) {
        pendingCount += 1;
        continue; // Requirement 1: Only eligible completed orders auto-generate invoice numbers
      }

      let sellerKey: string;
      let fallbackStoreName = '';
      let fallbackEmail = '';

      if (role === 'seller') {
        sellerKey = ownSellerKey;
        fallbackStoreName = sellerProfileDoc?.storeName || currentUser?.name || '';
        fallbackEmail = sellerProfileDoc?.email || currentUser?.email || '';
      } else {
        const firstItem = scopedItems[0];
        const prod = firstItem ? productById.get(firstItem.product_id) : undefined;
        const sId = firstItem?.sellerId || prod?.sellerId || order.sellerIds?.[0] || '';
        const sEmail = firstItem?.sellerEmail || prod?.sellerEmail || order.sellerEmails?.[0] || '';
        fallbackStoreName = firstItem?.sellerName || prod?.sellerName || '';
        fallbackEmail = sEmail;
        sellerKey = resolveSellerScopeKey(sId, sEmail, fallbackStoreName);
      }

      const sellerProfile = resolveProfileForKey(sellerKey, {
        sellerRecord: role === 'seller' ? sellerProfileDoc : undefined,
        fallbackStoreName,
        fallbackEmail,
      });

      const invoiceRecord = getOrGenerateUniqueInvoiceRecord(
        order,
        sellerKey,
        isPartialSellerView
      );

      if (!invoiceRecord) continue;

      computedList.push(
        computeInvoiceData({
          order,
          scopedItems,
          isPartialSellerView,
          sellerProfile,
          products,
          categories,
          invoiceRecord,
        })
      );
    }

    return {
      invoices: computedList,
      excludedCancelledCount: cancelledCount,
      pendingCompletionCount: pendingCount,
    };
  }, [
    roleScopedRawOrders,
    role,
    currentSellerIdentities,
    ownSellerKey,
    sellerProfileDoc,
    currentUser,
    products,
    categories,
    resolveProfileForKey,
  ]);

  // Available seller choices for Admin filter & GST Settings editor
  const availableSellerOptions = useMemo(() => {
    const map = new Map<string, { sellerKey: string; storeName: string; email: string }>();

    if (role === 'seller' && ownSellerKey) {
      map.set(ownSellerKey, {
        sellerKey: ownSellerKey,
        storeName: sellerProfileDoc?.storeName || currentUser?.name || 'My Seller Store',
        email: sellerProfileDoc?.email || currentUser?.email || '',
      });
      return Array.from(map.values());
    }

    // Platform store profile option for direct store orders
    map.set('smart_basket_store', {
      sellerKey: 'smart_basket_store',
      storeName: `${storeSettings.storeName || 'Smart Basket'} (Direct Store)`,
      email: storeSettings.supportEmail || '',
    });

    for (const s of adminSellers) {
      const k = resolveSellerScopeKey(s.uid || s.id, s.email, s.storeName);
      map.set(k, { sellerKey: k, storeName: s.storeName || s.ownerName || 'Seller', email: s.email || '' });
    }
    for (const ps of publicSellers) {
      const k = resolveSellerScopeKey(ps.uid || ps.id, '', ps.storeName);
      if (!map.has(k)) {
        map.set(k, { sellerKey: k, storeName: ps.storeName, email: '' });
      }
    }
    for (const inv of invoices) {
      if (!map.has(inv.sellerProfile.sellerKey)) {
        map.set(inv.sellerProfile.sellerKey, {
          sellerKey: inv.sellerProfile.sellerKey,
          storeName: inv.sellerProfile.storeName,
          email: inv.sellerProfile.email || '',
        });
      }
    }
    return Array.from(map.values());
  }, [role, ownSellerKey, sellerProfileDoc, currentUser, adminSellers, publicSellers, invoices, storeSettings]);

  // Initialize GST Settings editor target seller
  useEffect(() => {
    if (!canManageGst) return;
    if (role === 'seller') {
      if (ownSellerKey && editingSellerKey !== ownSellerKey) {
        setEditingSellerKey(ownSellerKey);
      }
    } else if (role === 'admin' && !editingSellerKey && availableSellerOptions.length > 0) {
      setEditingSellerKey(availableSellerOptions[0].sellerKey);
    }
  }, [canManageGst, role, ownSellerKey, editingSellerKey, availableSellerOptions]);

  useEffect(() => {
    if (!canManageGst || !editingSellerKey) return;
    const base = resolveProfileForKey(editingSellerKey);
    setDraftProfile({
      ...base,
      taxRates: base.taxRates.length > 0 ? base.taxRates.map((r) => ({ ...r })) : DEFAULT_TAX_RATES.map((r) => ({ ...r })),
      productClassifications: base.productClassifications.map((c) => ({ ...c })),
    });
    setSettingsFeedback(null);
  }, [canManageGst, editingSellerKey, resolveProfileForKey]);

  // Map adjustments by invoiceKey for fast lookup
  const adjustmentsByInvoiceKey = useMemo(() => {
    const map = new Map<string, InvoiceAdjustmentRecord[]>();
    for (const adj of adjustments) {
      const list = map.get(adj.originalInvoiceKey) || [];
      list.push(adj);
      map.set(adj.originalInvoiceKey, list);
    }
    return map;
  }, [adjustments]);

  // Seller-wise invoice count map for Admin dropdown
  const sellerInvoiceCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const inv of invoices) {
      counts.set(inv.sellerProfile.sellerKey, (counts.get(inv.sellerProfile.sellerKey) || 0) + 1);
    }
    return counts;
  }, [invoices]);

  // Filtered invoices for list display (supports dedicated Order ID search + seller-wise filter + date range + general search)
  const filteredInvoices = useMemo(() => {
    const q = normalizeText(searchQuery);
    const ordQ = normalizeText(orderIdSearch).replace(/^#/, '');
    const fromMs = dateFrom ? Date.parse(`${dateFrom}T00:00:00`) : NaN;
    const toMs = dateTo ? Date.parse(`${dateTo}T23:59:59.999`) : NaN;
    return invoices.filter((inv) => {
      if (role === 'admin' && sellerFilterKey !== 'all' && inv.sellerProfile.sellerKey !== sellerFilterKey) {
        return false;
      }
      if (gstFilter === 'gst' && !inv.isGstApplicable) return false;
      if (gstFilter === 'non_gst' && inv.isGstApplicable) return false;
      if (role === 'admin' && (Number.isFinite(fromMs) || Number.isFinite(toMs))) {
        const invMs = Date.parse(inv.invoiceDateIso);
        if (Number.isFinite(invMs)) {
          if (Number.isFinite(fromMs) && invMs < fromMs) return false;
          if (Number.isFinite(toMs) && invMs > toMs) return false;
        }
      }
      if (ordQ) {
        const orderTargets = [
          String(inv.order.id),
          normalizeText(inv.orderDisplayId).replace(/^#/, ''),
          normalizeText(inv.order.orderNumber).replace(/^#/, ''),
          normalizeText(inv.order.docId),
        ];
        if (!orderTargets.some((t) => t.includes(ordQ))) {
          return false;
        }
      }
      if (!q) return true;
      const haystack = [
        inv.invoiceNumber || '',
        inv.orderDisplayId,
        String(inv.order.id),
        inv.customerBilling.name,
        inv.customerBilling.phone,
        inv.sellerProfile.storeName,
        inv.sellerProfile.gstin,
        ...inv.lines.map((l) => l.productName),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [invoices, role, sellerFilterKey, gstFilter, dateFrom, dateTo, searchQuery, orderIdSearch]);

  const selectedInvoice = useMemo(
    () => filteredInvoices.find((i) => i.invoiceKey === selectedInvoiceKey) || null,
    [filteredInvoices, selectedInvoiceKey]
  );

  // Filtered credit notes / corrections for Admin Credit Notes tab
  const filteredAdjustments = useMemo(() => {
    const q = normalizeText(adjSearchQuery);
    return adjustments.filter((adj) => {
      if (adjSellerFilterKey !== 'all' && adj.sellerKey !== adjSellerFilterKey) return false;
      if (!q) return true;
      const hay = [
        adj.noteNumber,
        adj.originalInvoiceNumber,
        adj.orderDisplayId,
        String(adj.orderId),
        adj.sellerName,
        adj.customerName,
        adj.reason,
        adj.notes,
        adj.createdBy,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [adjustments, adjSearchQuery, adjSellerFilterKey]);

  const selectedTargetAdjustmentSummary = useMemo(() => {
    if (!adjInvoiceKey) return null;
    const inv = invoices.find((i) => i.invoiceKey === adjInvoiceKey);
    if (!inv) return null;
    const prior = adjustments.filter((a) => a.originalInvoiceKey === inv.invoiceKey);
    const priorTotal = roundCurrency(prior.reduce((s, a) => s + a.adjustmentAmount, 0));
    const remaining = Math.max(0, roundCurrency(inv.totalPayableAmount - priorTotal));
    return {
      invoice: inv,
      priorCount: prior.length,
      priorTotal,
      remaining,
    };
  }, [adjInvoiceKey, invoices, adjustments]);

  // Filtered audit logs for Admin Audit Log tab
  const filteredAuditLogs = useMemo(() => {
    const q = normalizeText(auditSearchQuery);
    return auditLogs.filter((entry) => {
      if (auditActionFilter !== 'all' && entry.action !== auditActionFilter) return false;
      if (auditRoleFilter !== 'all' && entry.actorRole !== auditRoleFilter) return false;
      if (!q) return true;
      const hay = [
        entry.actorName,
        entry.actorEmail,
        entry.actorRole,
        entry.action,
        entry.targetRef,
        entry.details,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [auditLogs, auditActionFilter, auditRoleFilter, auditSearchQuery]);

  // Scoped products for product tax classification dropdown (Sellers see only their own products)
  const classificationProducts = useMemo(() => {
    if (role === 'seller') {
      return products.filter((p) => currentSellerIdentities.productIds.has(p.id));
    }
    if (!editingSellerKey || editingSellerKey === 'smart_basket_store') {
      return products;
    }
    const matching = products.filter(
      (p) =>
        p.sellerId === editingSellerKey ||
        `email:${normalizeText(p.sellerEmail)}` === editingSellerKey
    );
    return matching.length > 0 ? matching : products;
  }, [role, products, currentSellerIdentities.productIds, editingSellerKey]);

  // Metrics
  const summaryStats = useMemo(() => {
    const totalBilled = roundCurrency(
      filteredInvoices.reduce((sum, inv) => sum + inv.totalPayableAmount, 0)
    );
    const totalTaxCollected = roundCurrency(
      filteredInvoices.reduce((sum, inv) => sum + inv.totalTaxAmount, 0)
    );
    const gstInvoicesCount = filteredInvoices.filter((inv) => inv.isGstApplicable).length;
    return {
      totalInvoices: filteredInvoices.length,
      totalBilled,
      totalTaxCollected,
      gstInvoicesCount,
    };
  }, [filteredInvoices]);

  // Handlers for Seller GST Settings
  const handleSaveGstProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftProfile || !canManageGst) return;

    // RBAC guard: Seller may only save their own sellerKey
    if (role === 'seller' && draftProfile.sellerKey !== ownSellerKey) {
      setSettingsFeedback({
        type: 'error',
        text: 'Access denied: Sellers can only update their own tax profile.',
      });
      return;
    }

    const cleanedGstin = draftProfile.gstRegistered
      ? draftProfile.gstin.trim().toUpperCase()
      : '';

    if (draftProfile.gstRegistered) {
      if (!cleanedGstin) {
        setSettingsFeedback({
          type: 'error',
          text: 'Please enter a valid 15-character GSTIN or uncheck GST-Registered.',
        });
        return;
      }
      if (!isValidIndianGstin(cleanedGstin)) {
        setSettingsFeedback({
          type: 'error',
          text: 'Invalid GSTIN format. Expected 15 characters (e.g. 27ABCDE1234F1Z5).',
        });
        return;
      }
    }

    const sanitizedProfile: SellerGstProfile = {
      ...draftProfile,
      gstin: cleanedGstin, // Strictly stored ONLY when gstRegistered is true
      defaultTaxRatePercent: draftProfile.gstRegistered
        ? Math.max(0, Math.min(100, Number(draftProfile.defaultTaxRatePercent || 0)))
        : 0,
      deliveryTaxRatePercent: draftProfile.gstRegistered
        ? Math.max(0, Math.min(100, Number(draftProfile.deliveryTaxRatePercent || 0)))
        : 0,
      updatedAt: new Date().toISOString(),
    };

    const existingAll = loadSellerGstProfiles();
    const updatedAll = {
      ...existingAll,
      [sanitizedProfile.sellerKey]: sanitizedProfile,
    };
    saveSellerGstProfiles(updatedAll);
    setGstProfiles(updatedAll);
    setDraftProfile(sanitizedProfile);

    // Best-effort Firestore persistence (non-blocking)
    void setDoc(
      doc(db, 'seller_gst_profiles', sanitizeFirestoreDocId(sanitizedProfile.sellerKey)),
      sanitizedProfile,
      { merge: true }
    ).catch(() => {
      // Already saved locally
    });

    recordAudit(
      'modified',
      'seller_gst',
      sanitizedProfile.storeName,
      sanitizedProfile.gstRegistered
        ? `Updated seller tax profile (GSTIN ${sanitizedProfile.gstin}, ${sanitizedProfile.gstScheme}, default ${sanitizedProfile.defaultTaxRatePercent}%).`
        : `Updated seller tax profile to Non-GST (no GSTIN stored, 0% GST).`
    );

    setSettingsFeedback({
      type: 'success',
      text: sanitizedProfile.gstRegistered
        ? `Saved GST profile for ${sanitizedProfile.storeName} (GSTIN ${sanitizedProfile.gstin}).`
        : `Saved Non-GST profile for ${sanitizedProfile.storeName} (no GSTIN stored, 0% GST charged).`,
    });
  };

  // Admin Invoice Settings Save Handler (prefix, default tax config, footer note)
  const handleSaveAdminSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminRole) return;

    const cleanPrefix = sanitizePrefix(draftAdminSettings.invoicePrefix, '');
    const cleanCreditPrefix = sanitizePrefix(draftAdminSettings.creditNotePrefix, '');
    if (!cleanPrefix) {
      setAdminSettingsFeedback({
        type: 'error',
        text: 'Please provide a valid alphanumeric invoice prefix (e.g. SB-INV).',
      });
      return;
    }
    if (!cleanCreditPrefix) {
      setAdminSettingsFeedback({
        type: 'error',
        text: 'Please provide a valid alphanumeric credit note prefix (e.g. SB-CN).',
      });
      return;
    }

    const sanitized: AdminInvoiceSettings = {
      ...draftAdminSettings,
      invoicePrefix: cleanPrefix,
      creditNotePrefix: cleanCreditPrefix,
      defaultGstRatePercent: Math.max(
        0,
        Math.min(100, Number(draftAdminSettings.defaultGstRatePercent || 0))
      ),
      defaultDeliveryTaxRatePercent: Math.max(
        0,
        Math.min(100, Number(draftAdminSettings.defaultDeliveryTaxRatePercent || 0))
      ),
      footerNote:
        draftAdminSettings.footerNote.trim() || DEFAULT_ADMIN_INVOICE_SETTINGS.footerNote,
      updatedAt: new Date().toISOString(),
      updatedBy: actorName,
    };

    saveAdminInvoiceSettings(sanitized);
    setAdminSettings(sanitized);
    setDraftAdminSettings(sanitized);

    void setDoc(doc(db, 'settings', 'invoice_admin_config'), sanitized, { merge: true }).catch(
      () => {
        // Already saved locally
      }
    );

    recordAudit(
      'modified',
      'admin_settings',
      'Admin Invoice Settings',
      `Updated prefix to "${sanitized.invoicePrefix}", credit prefix to "${sanitized.creditNotePrefix}", default GST ${sanitized.defaultGstRatePercent}% (${sanitized.defaultPricingMode}), and invoice footer note.`
    );

    setAdminSettingsFeedback({
      type: 'success',
      text: `Saved Admin Invoice Settings. New invoices will use prefix "${sanitized.invoicePrefix}" while all historical invoice numbers remain preserved.`,
    });
  };

  // Admin Credit Note / Invoice Correction Handler (strictly preserves original historical invoice)
  const handleCreateAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminRole) return;

    const targetInvoice = invoices.find((inv) => inv.invoiceKey === adjInvoiceKey);
    if (!targetInvoice || !targetInvoice.invoiceNumber) {
      setAdjFeedback({
        type: 'error',
        text: 'Select an eligible completed invoice to issue a credit or correction note.',
      });
      return;
    }

    const parsedAmount = roundCurrency(Number(adjAmount));
    const parsedTax = roundCurrency(Math.max(0, Number(adjTaxAmount || 0)));

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setAdjFeedback({
        type: 'error',
        text: 'Enter a valid adjustment / credit amount greater than ₹0.',
      });
      return;
    }

    if (parsedTax > parsedAmount) {
      setAdjFeedback({
        type: 'error',
        text: 'Tax component adjusted cannot exceed the total credit / adjustment amount.',
      });
      return;
    }

    const existingForInvoice = adjustments.filter(
      (a) => a.originalInvoiceKey === targetInvoice.invoiceKey
    );
    const priorAdjustedTotal = roundCurrency(
      existingForInvoice.reduce((s, a) => s + a.adjustmentAmount, 0)
    );
    if (priorAdjustedTotal + parsedAmount > targetInvoice.totalPayableAmount + 0.01) {
      setAdjFeedback({
        type: 'error',
        text: `Cumulative credit/correction (${formatINR(priorAdjustedTotal + parsedAmount)}) cannot exceed original invoice payable (${formatINR(targetInvoice.totalPayableAmount)}).`,
      });
      return;
    }

    // Preserve immutable historical snapshot of the original invoice before appending the note
    const preservedSnapshot = ensureOriginalSnapshotPreserved(targetInvoice);

    const fy = getIndianFinancialYearCode(new Date().toISOString());
    const prefix = sanitizePrefix(
      adminSettings.creditNotePrefix,
      DEFAULT_ADMIN_INVOICE_SETTINGS.creditNotePrefix
    );
    const usedNoteNumbers = new Set(adjustments.map((a) => a.noteNumber));
    const typeTag = adjType === 'correction_note' ? '-CORR' : '';
    let seq = adjustments.length + 1;
    let noteNumber = `${prefix}-${fy}-${String(seq).padStart(5, '0')}${typeTag}`;
    while (usedNoteNumbers.has(noteNumber)) {
      seq += 1;
      noteNumber = `${prefix}-${fy}-${String(seq).padStart(5, '0')}${typeTag}`;
    }

    const revisedNet = Math.max(
      0,
      roundCurrency(targetInvoice.totalPayableAmount - priorAdjustedTotal - parsedAmount)
    );

    const record: InvoiceAdjustmentRecord = {
      id: `adj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      noteNumber,
      type: adjType,
      originalInvoiceKey: targetInvoice.invoiceKey,
      originalInvoiceNumber: targetInvoice.invoiceNumber,
      orderId: targetInvoice.order.id,
      orderDisplayId: targetInvoice.orderDisplayId,
      sellerKey: targetInvoice.sellerProfile.sellerKey,
      sellerName: targetInvoice.sellerProfile.storeName,
      customerName: targetInvoice.customerBilling.name,
      originalTotalPayable: preservedSnapshot.totalPayableAmount,
      originalTaxAmount: preservedSnapshot.totalTaxAmount,
      adjustmentAmount: parsedAmount,
      taxAdjustmentAmount: parsedTax,
      revisedNetPayable: revisedNet,
      reason: adjReason,
      notes: adjNotes.trim(),
      createdAt: new Date().toISOString(),
      createdBy: actorName,
      createdByEmail: actorEmail,
      originalSnapshot: preservedSnapshot,
    };

    const nextList = [record, ...adjustments];
    saveInvoiceAdjustments(nextList);
    setAdjustments(nextList);

    void setDoc(doc(db, 'invoice_adjustments', sanitizeFirestoreDocId(record.id)), record).catch(
      () => {
        // Local persistence already completed
      }
    );

    recordAudit(
      adjType === 'credit_note' ? 'credit_note_issued' : 'correction_issued',
      'credit_note',
      `${noteNumber} -> ${targetInvoice.invoiceNumber}`,
      `Issued ${adjType === 'credit_note' ? 'Credit Note' : 'Correction Note'} of ${formatINR(parsedAmount)} (Tax adj: ${formatINR(parsedTax)}) for Order ${targetInvoice.orderDisplayId} — Reason: ${adjReason}. Original invoice preserved.`
    );

    setAdjAmount('');
    setAdjTaxAmount('0');
    setAdjNotes('');
    setSelectedAdjustmentId(record.id);
    setAdjFeedback({
      type: 'success',
      text: `Issued ${noteNumber} linked to ${targetInvoice.invoiceNumber}. Original historical invoice record preserved intact.`,
    });
  };

  // Authorized Admin CSV Report Exports
  const handleExportAuthorizedCsv = () => {
    if (!isAdminRole) return;
    const headers = [
      'Invoice Number',
      'Order ID',
      'Invoice Date',
      'Document Type',
      'Seller Store',
      'Seller GSTIN',
      'GST Status',
      'Customer Name',
      'Customer Phone',
      'Place of Supply',
      'Supply Type',
      'Items Count',
      'Items Subtotal',
      'Total Discounts',
      'Delivery Charges',
      'Platform Fee',
      'Taxable Value',
      'CGST',
      'SGST',
      'IGST',
      'Total Tax',
      'Total Payable',
      'Credit/Correction Total',
      'Net Effective Payable',
      'Payment Method',
      'Payment Status',
    ];

    const rows = filteredInvoices.map((inv) => {
      const linked = adjustmentsByInvoiceKey.get(inv.invoiceKey) || [];
      const credited = roundCurrency(linked.reduce((s, a) => s + a.adjustmentAmount, 0));
      const netEffective = Math.max(0, roundCurrency(inv.totalPayableAmount - credited));
      return [
        inv.invoiceNumber || '',
        inv.orderDisplayId,
        inv.invoiceDateLabel,
        inv.documentTitle,
        inv.sellerProfile.storeName,
        inv.sellerProfile.gstRegistered && inv.sellerProfile.gstin ? inv.sellerProfile.gstin : 'Unregistered',
        inv.isGstApplicable ? 'GST Applicable' : 'Non-GST',
        inv.customerBilling.name,
        inv.customerBilling.phone,
        inv.placeOfSupply,
        inv.supplyType === 'intra_state'
          ? 'Intra-State (CGST+SGST)'
          : inv.supplyType === 'inter_state'
          ? 'Inter-State (IGST)'
          : 'Non-GST',
        inv.lines.length,
        inv.itemsGrossSubtotal.toFixed(2),
        inv.totalDiscounts.toFixed(2),
        inv.deliveryCharges.toFixed(2),
        inv.platformFee.toFixed(2),
        inv.totalTaxableValue.toFixed(2),
        inv.totalCgst.toFixed(2),
        inv.totalSgst.toFixed(2),
        inv.totalIgst.toFixed(2),
        inv.totalTaxAmount.toFixed(2),
        inv.totalPayableAmount.toFixed(2),
        credited.toFixed(2),
        netEffective.toFixed(2),
        inv.order.paymentMethod || 'Prepaid',
        inv.order.paymentStatus || 'Verified',
      ];
    });

    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `smart-basket-invoices-report-${dateStamp}.csv`;
    triggerCsvDownload(filename, headers, rows);

    const sellerLabel =
      sellerFilterKey === 'all'
        ? 'All Sellers'
        : availableSellerOptions.find((s) => s.sellerKey === sellerFilterKey)?.storeName ||
          sellerFilterKey;

    const dateRangeSummary =
      dateFrom || dateTo ? `; Date: ${dateFrom || 'Start'} to ${dateTo || 'Today'}` : '';

    recordAudit(
      'exported',
      'report_export',
      filename,
      `Exported authorized CSV invoice report (${rows.length} invoices; Seller filter: ${sellerLabel}; GST filter: ${gstFilter}${orderIdSearch ? `; Order ID: ${orderIdSearch}` : ''}${dateRangeSummary}).`
    );
  };

  const handleExportAdjustmentsCsv = () => {
    if (!isAdminRole) return;
    const headers = [
      'Note Number',
      'Record Type',
      'Issued At',
      'Original Invoice Number',
      'Order ID',
      'Seller Name',
      'Seller GSTIN',
      'Customer Name',
      'Reason',
      'Original Total Payable',
      'Original Tax',
      'Adjustment Amount',
      'Tax Component Adjusted',
      'Revised Net Payable',
      'Issued By',
      'Audit Remarks',
    ];
    const rows = filteredAdjustments.map((adj) => [
      adj.noteNumber,
      adj.type === 'credit_note' ? 'Credit Note' : 'Correction Note',
      formatAuditTimestamp(adj.createdAt),
      adj.originalInvoiceNumber,
      adj.orderDisplayId,
      adj.sellerName,
      adj.originalSnapshot.sellerGstin || 'Unregistered',
      adj.customerName,
      adj.reason,
      adj.originalTotalPayable.toFixed(2),
      adj.originalTaxAmount.toFixed(2),
      adj.adjustmentAmount.toFixed(2),
      adj.taxAdjustmentAmount.toFixed(2),
      adj.revisedNetPayable.toFixed(2),
      adj.createdByEmail ? `${adj.createdBy} (${adj.createdByEmail})` : adj.createdBy,
      adj.notes || '',
    ]);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `smart-basket-credit-correction-notes-${dateStamp}.csv`;
    triggerCsvDownload(filename, headers, rows);
    recordAudit(
      'exported',
      'report_export',
      filename,
      `Exported authorized credit/correction notes CSV (${rows.length} records).`
    );
  };

  const handleExportAuditCsv = () => {
    if (!isAdminRole) return;
    const headers = [
      'Timestamp',
      'Action',
      'Category',
      'Actor Name',
      'Actor Email',
      'Role',
      'Target Reference',
      'Details',
    ];
    const rows = filteredAuditLogs.map((entry) => [
      formatAuditTimestamp(entry.timestamp),
      entry.action,
      entry.category,
      entry.actorName,
      entry.actorEmail,
      entry.actorRole,
      entry.targetRef,
      entry.details,
    ]);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `smart-basket-invoice-audit-log-${dateStamp}.csv`;
    triggerCsvDownload(filename, headers, rows);
    recordAudit(
      'exported',
      'report_export',
      filename,
      `Exported invoice audit log CSV (${rows.length} entries).`
    );
  };

  const handleToggleInvoicePreview = (inv: ComputedInvoiceData) => {
    const isCurrentlyOpen = selectedInvoiceKey === inv.invoiceKey;
    setSelectedInvoiceKey(isCurrentlyOpen ? null : inv.invoiceKey);
    if (!isCurrentlyOpen) {
      ensureOriginalSnapshotPreserved(inv);
      recordAudit(
        'viewed',
        'invoice',
        inv.invoiceNumber || inv.orderDisplayId,
        `Viewed invoice details for Order ${inv.orderDisplayId} (${inv.sellerProfile.storeName}).`
      );
    }
  };

  const handleDownloadPdfWithAudit = (inv: ComputedInvoiceData) => {
    ensureOriginalSnapshotPreserved(inv);
    downloadInvoicePdf(inv, storeSettings);
    recordAudit(
      'pdf_downloaded',
      'invoice',
      inv.invoiceNumber || inv.orderDisplayId,
      `Downloaded PDF for Order ${inv.orderDisplayId} (${formatINR(inv.totalPayableAmount)}).`
    );
  };

  const handlePrintWithAudit = (inv: ComputedInvoiceData) => {
    ensureOriginalSnapshotPreserved(inv);
    printInvoiceDocument(inv, storeSettings);
    recordAudit(
      'printed',
      'invoice',
      inv.invoiceNumber || inv.orderDisplayId,
      `Printed invoice for Order ${inv.orderDisplayId}.`
    );
  };

  const handleAddTaxRate = () => {
    if (!draftProfile) return;
    const label = newRateLabel.trim();
    const rate = Number(newRatePercent);
    if (!label || !Number.isFinite(rate) || rate < 0 || rate > 100) {
      setSettingsFeedback({
        type: 'error',
        text: 'Enter a valid tax slab name and percentage between 0 and 100.',
      });
      return;
    }
    const nextRate: TaxRateConfig = {
      id: `rate-${Date.now()}`,
      label,
      ratePercent: roundCurrency(rate),
    };
    setDraftProfile({
      ...draftProfile,
      taxRates: [...draftProfile.taxRates, nextRate],
    });
    setNewRateLabel('');
    setNewRatePercent('');
    setSettingsFeedback(null);
  };

  const handleRemoveTaxRate = (rateId: string) => {
    if (!draftProfile || draftProfile.taxRates.length <= 1) return;
    const remaining = draftProfile.taxRates.filter((r) => r.id !== rateId);
    const hasCurrentDefault = remaining.some(
      (r) => r.ratePercent === draftProfile.defaultTaxRatePercent
    );
    const nextDefaultRate = hasCurrentDefault
      ? draftProfile.defaultTaxRatePercent
      : remaining[0]?.ratePercent ?? 0;

    setDraftProfile({
      ...draftProfile,
      taxRates: remaining,
      defaultTaxRatePercent: nextDefaultRate,
    });
    if (!remaining.some((r) => String(r.ratePercent) === newClassRate)) {
      setNewClassRate(String(nextDefaultRate));
    }
  };

  const handleAddProductClassification = () => {
    if (!draftProfile) return;
    if (!newClassTargetId) {
      setSettingsFeedback({
        type: 'error',
        text: `Please select a ${newClassScope} to classify.`,
      });
      return;
    }
    const targetName =
      newClassScope === 'category'
        ? categories.find((c) => String(c.id) === newClassTargetId)?.name || 'Category'
        : classificationProducts.find((p) => String(p.id) === newClassTargetId)?.name || 'Product';

    const rateVal = Math.max(0, Math.min(100, Number(newClassRate || 0)));
    const entry: ProductTaxClassification = {
      id: `cls-${Date.now()}`,
      scope: newClassScope,
      targetId: newClassTargetId,
      targetName,
      classificationName: newClassName.trim() || `${targetName} (${rateVal}% GST)`,
      hsnSacCode: newClassHsn.trim().toUpperCase(),
      taxRatePercent: roundCurrency(rateVal),
    };

    // Replace existing rule for same scope + targetId if any
    const filtered = draftProfile.productClassifications.filter(
      (c) => !(c.scope === entry.scope && c.targetId === entry.targetId)
    );

    setDraftProfile({
      ...draftProfile,
      productClassifications: [entry, ...filtered],
    });
    setNewClassTargetId('');
    setNewClassName('');
    setNewClassHsn('');
    setSettingsFeedback(null);
  };

  const handleRemoveClassification = (id: string) => {
    if (!draftProfile) return;
    setDraftProfile({
      ...draftProfile,
      productClassifications: draftProfile.productClassifications.filter((c) => c.id !== id),
    });
  };

  // Unverified Admin Guard
  if (role === 'admin' && !isVerifiedAdmin) {
    return null;
  }

  // Unauthenticated Seller Guard
  if (role === 'seller' && !currentUser) {
    return null;
  }

  // Unauthenticated Customer Guard
  if (role === 'customer' && !currentUser) {
    return null;
  }

  return (
    <section
      aria-label="Smart Basket Invoice and GST Management Module"
      className={
        role === 'customer'
          ? 'mt-6 select-text'
          : 'max-w-6xl mx-auto px-4 sm:px-6 pb-12 pt-2 select-text'
      }
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Module Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-[#2874F0] shrink-0" />
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                {role === 'customer'
                  ? 'My Order Invoices'
                  : role === 'seller'
                  ? 'Seller Invoices & GST Management'
                  : 'Smart Basket Invoice & GST Management'}
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {role === 'customer'
                ? 'Read-only verified invoices auto-generated for your delivered orders. Cancelled orders are excluded.'
                : role === 'seller'
                ? `Scoped strictly to ${sellerProfileDoc?.storeName || currentUser?.name || 'your store'} · Auto-generated unique invoice numbers & optional GST profile.`
                : 'Marketplace-wide auto-generated invoices for completed orders (cancelled excluded) & seller-wise GST settings.'}
            </p>
          </div>

          {canManageGst ? (
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('invoices')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'invoices'
                    ? 'bg-white text-[#2874F0] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Invoices ({invoices.length})</span>
              </button>
              {isAdminRole && (
                <button
                  type="button"
                  onClick={() => setActiveTab('credit_notes')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'credit_notes'
                      ? 'bg-white text-[#2874F0] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Credit Notes ({adjustments.length})</span>
                </button>
              )}
              {isAdminRole && (
                <button
                  type="button"
                  onClick={() => setActiveTab('admin_settings')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'admin_settings'
                      ? 'bg-white text-[#2874F0] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Admin Settings</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTab('gst_settings')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'gst_settings'
                    ? 'bg-white text-[#2874F0] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>{isAdminRole ? 'Seller GST' : 'GST & Tax Settings'}</span>
              </button>
              {isAdminRole && (
                <button
                  type="button"
                  onClick={() => setActiveTab('audit_log')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'audit_log'
                      ? 'bg-white text-[#2874F0] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Audit Log ({auditLogs.length})</span>
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap">
              <Lock className="w-3.5 h-3.5 text-slate-400" />
              <span>Read-Only Access</span>
            </div>
          )}
        </div>

        {/* Summary Metrics Strip */}
        {activeTab === 'invoices' && (
          <div className="px-5 sm:px-6 py-3.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
              <div>
                <span className="text-slate-500">Eligible Invoices: </span>
                <span className="font-bold text-slate-900 font-mono tabular-nums">
                  {summaryStats.totalInvoices}
                </span>
              </div>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <div>
                <span className="text-slate-500">Total Billed: </span>
                <span className="font-bold text-slate-900 font-mono tabular-nums">
                  {formatINR(summaryStats.totalBilled)}
                </span>
              </div>
              {!isReadOnlyCustomer && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <div>
                    <span className="text-slate-500">GST Collected: </span>
                    <span className="font-bold text-slate-900 font-mono tabular-nums">
                      {formatINR(summaryStats.totalTaxCollected)}
                    </span>
                  </div>
                </>
              )}
              <span aria-hidden="true" className="text-slate-300">·</span>
              <div className="text-slate-500">
                Excluded Cancelled:{' '}
                <span className="font-semibold text-slate-700 font-mono tabular-nums">
                  {excludedCancelledCount}
                </span>
                {pendingCompletionCount > 0 ? (
                  <>
                    {' · '}Pending Delivery:{' '}
                    <span className="font-semibold text-slate-700 font-mono tabular-nums">
                      {pendingCompletionCount}
                    </span>
                  </>
                ) : null}
              </div>
            </div>

            {role === 'seller' && (
              <div className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <ShieldCheck className="w-3.5 h-3.5 text-[#2874F0]" />
                <span>Seller-Only Data Isolation Active</span>
              </div>
            )}
          </div>
        )}

        {/* TAB 1: INVOICES LIST & PREVIEW */}
        {activeTab === 'invoices' && (
          <div className="p-5 sm:p-6 space-y-5">
            {/* Search & Filter Controls */}
            <div className="flex flex-wrap items-center gap-3">
              {isAdminRole && (
                <div className="relative w-full sm:w-44">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    aria-label="Search by Order ID"
                    value={orderIdSearch}
                    onChange={(e) => setOrderIdSearch(e.target.value)}
                    placeholder="Order ID (e.g. 1042)"
                    className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-2 text-xs sm:text-sm font-mono text-slate-900 placeholder:text-slate-400 placeholder:font-sans focus:border-[#2874F0] focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                </div>
              )}

              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isAdminRole
                      ? 'Search invoice number, customer, seller, or product...'
                      : 'Search by invoice number, order ID, product, or customer...'
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2874F0] focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>

              {isAdminRole && (
                <select
                  aria-label="Filter by seller"
                  value={sellerFilterKey}
                  onChange={(e) => setSellerFilterKey(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-800 focus:border-[#2874F0] focus:outline-none"
                >
                  <option value="all">All Sellers ({invoices.length})</option>
                  {availableSellerOptions.map((opt) => (
                    <option key={opt.sellerKey} value={opt.sellerKey}>
                      {opt.storeName} ({sellerInvoiceCounts.get(opt.sellerKey) || 0})
                    </option>
                  ))}
                </select>
              )}

              {!isReadOnlyCustomer && (
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { key: 'all', label: 'All' },
                      { key: 'gst', label: 'GST Tax Invoice' },
                      { key: 'non_gst', label: 'Non-GST' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setGstFilter(opt.key)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        gstFilter === opt.key
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              {isAdminRole && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    aria-label="Filter invoices from date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 focus:border-[#2874F0] focus:outline-none"
                  />
                  <span className="text-xs text-slate-400">to</span>
                  <input
                    type="date"
                    aria-label="Filter invoices to date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
              )}

              {isAdminRole &&
                (orderIdSearch ||
                  searchQuery ||
                  sellerFilterKey !== 'all' ||
                  gstFilter !== 'all' ||
                  dateFrom ||
                  dateTo) && (
                  <button
                    type="button"
                    onClick={() => {
                      setOrderIdSearch('');
                      setSearchQuery('');
                      setSellerFilterKey('all');
                      setGstFilter('all');
                      setDateFrom('');
                      setDateTo('');
                    }}
                    className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-600 cursor-pointer whitespace-nowrap"
                  >
                    Clear Filters
                  </button>
                )}

              {isAdminRole && (
                <button
                  type="button"
                  disabled={filteredInvoices.length === 0}
                  onClick={handleExportAuthorizedCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-white px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Export CSV ({filteredInvoices.length})</span>
                </button>
              )}
            </div>

            {/* Invoices Table */}
            {loadingOrders ? (
              <div className="py-10 text-center text-xs text-slate-500">
                Loading eligible completed order invoices...
              </div>
            ) : filteredInvoices.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 py-10 px-6 text-center space-y-2">
                <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-800">
                  No eligible completed order invoices found
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Unique invoice numbers are automatically generated as soon as an order is
                  completed (Delivered). Cancelled orders ({excludedCancelledCount}) are strictly
                  excluded.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse min-w-[740px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      <th className="py-3 px-4">Invoice Number</th>
                      <th className="py-3 px-3">Order &amp; Date</th>
                      <th className="py-3 px-3">
                        {role === 'customer' ? 'Seller' : 'Customer & Seller'}
                      </th>
                      <th className="py-3 px-3">Tax Type</th>
                      <th className="py-3 px-3 text-right">Tax</th>
                      <th className="py-3 px-3 text-right">Payable</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredInvoices.map((inv) => {
                      const isSelected = selectedInvoiceKey === inv.invoiceKey;
                      return (
                        <tr
                          key={inv.invoiceKey}
                          className={`transition-colors ${
                            isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <td className="py-3 px-4">
                            <p className="font-mono font-bold text-slate-900 tabular-nums">
                              {inv.invoiceNumber}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {inv.lines.length} {inv.lines.length === 1 ? 'item' : 'items'}
                            </p>
                          </td>
                          <td className="py-3 px-3">
                            <p className="font-semibold text-slate-800 font-mono tabular-nums">
                              {inv.orderDisplayId}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                              {inv.invoiceDateLabel}
                            </p>
                          </td>
                          <td className="py-3 px-3">
                            {role === 'customer' ? (
                              <>
                                <p className="font-semibold text-slate-900">
                                  {inv.sellerProfile.storeName}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  {inv.sellerProfile.gstRegistered && inv.sellerProfile.gstin
                                    ? `GSTIN ${inv.sellerProfile.gstin}`
                                    : 'Non-GST Seller'}
                                </p>
                              </>
                            ) : (
                              <>
                                <p className="font-semibold text-slate-900">
                                  {inv.customerBilling.name}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  {inv.sellerProfile.storeName}
                                  {inv.sellerProfile.gstRegistered && inv.sellerProfile.gstin
                                    ? ` · GSTIN ${inv.sellerProfile.gstin}`
                                    : ' · Unregistered'}
                                </p>
                              </>
                            )}
                          </td>
                          <td className="py-3 px-3 text-slate-700">
                            <p className="font-medium">{inv.documentTitle}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {inv.supplyType === 'intra_state'
                                ? 'CGST + SGST'
                                : inv.supplyType === 'inter_state'
                                ? 'IGST'
                                : 'No GST'}
                            </p>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                            {formatINR(inv.totalTaxAmount)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                            {formatINR(inv.totalPayableAmount)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleToggleInvoicePreview(inv)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{isSelected ? 'Hide' : 'View'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadPdfWithAudit(inv)}
                                title="Download PDF"
                                className="inline-flex items-center gap-1 rounded-md bg-[#2874F0] hover:bg-[#1e60d5] px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>PDF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePrintWithAudit(inv)}
                                title="Print Invoice"
                                className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white hover:bg-slate-100 p-1.5 text-slate-700 transition-colors cursor-pointer"
                                aria-label={`Print invoice ${inv.invoiceNumber}`}
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                              {isAdminRole && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdjInvoiceKey(inv.invoiceKey);
                                    setAdjFeedback(null);
                                    setActiveTab('credit_notes');
                                  }}
                                  title="Issue Credit / Correction Note"
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 px-2 py-1.5 text-[11px] font-semibold text-amber-900 transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>
                                    {(adjustmentsByInvoiceKey.get(inv.invoiceKey)?.length || 0) > 0
                                      ? `CN (${adjustmentsByInvoiceKey.get(inv.invoiceKey)?.length})`
                                      : 'Credit'}
                                  </span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Expanded Inline Invoice Preview */}
            {selectedInvoice && (
              <div className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Invoice Preview · {selectedInvoice.invoiceNumber}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleDownloadPdfWithAudit(selectedInvoice)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrintWithAudit(selectedInvoice)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print Invoice</span>
                    </button>
                    {isAdminRole && (
                      <button
                        type="button"
                        onClick={() => {
                          setAdjInvoiceKey(selectedInvoice.invoiceKey);
                          setAdjFeedback(null);
                          setActiveTab('credit_notes');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Issue Credit / Correction Note</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedInvoiceKey(null)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
                <InvoiceDocumentView
                  invoice={selectedInvoice}
                  storeSettings={storeSettings}
                  readOnlyLabel={
                    role === 'customer'
                      ? 'Read-Only Customer Copy'
                      : role === 'seller'
                      ? 'Seller Copy'
                      : 'Admin Audit Copy'
                  }
                />
              </div>
            )}
          </div>
        )}

        {/* TAB 2: OPTIONAL SELLER GST SETTINGS (Seller & Admin Only — Never Customers) */}
        {activeTab === 'gst_settings' && canManageGst && draftProfile && (
          <form onSubmit={handleSaveGstProfile} className="p-5 sm:p-6 space-y-6">
            {settingsFeedback && (
              <div
                className={`rounded-xl px-4 py-3 text-xs font-semibold border flex items-center gap-2 ${
                  settingsFeedback.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border-rose-200'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{settingsFeedback.text}</span>
              </div>
            )}

            {/* Admin Seller Switcher */}
            {role === 'admin' && availableSellerOptions.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#2874F0]" />
                  <div>
                    <p className="text-xs font-bold text-slate-900">Select Seller Tax Profile</p>
                    <p className="text-[11px] text-slate-500">
                      Each seller maintains an independent optional GST registration &amp; tax classification setup.
                    </p>
                  </div>
                </div>
                <select
                  value={editingSellerKey}
                  onChange={(e) => setEditingSellerKey(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-900 focus:border-[#2874F0] focus:outline-none min-w-[240px]"
                >
                  {availableSellerOptions.map((opt) => (
                    <option key={opt.sellerKey} value={opt.sellerKey}>
                      {opt.storeName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Section 1: Seller-wise Tax Profile (Optional GST Registration) */}
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  1. Seller-Wise Tax Profile (Optional GST)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  GST registration is optional. Store a GSTIN only if this seller is officially
                  GST-registered; unregistered sellers automatically issue Non-GST Retail Invoices
                  with ₹0.00 GST.
                </p>
              </div>

              <label className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftProfile.gstRegistered}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setDraftProfile({
                      ...draftProfile,
                      gstRegistered: checked,
                      gstin: checked ? draftProfile.gstin : '',
                      defaultTaxRatePercent: checked
                        ? draftProfile.defaultTaxRatePercent || 18
                        : 0,
                    });
                    setSettingsFeedback(null);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2874F0] focus:ring-[#2874F0]"
                />
                <div>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 block">
                    Seller is GST-Registered
                  </span>
                  <span className="text-xs text-slate-500 block mt-0.5">
                    Leave unchecked if not GST-registered. No GSTIN will be stored or displayed on
                    invoices.
                  </span>
                </div>
              </label>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Legal Business / Trade Name
                  </label>
                  <input
                    type="text"
                    value={draftProfile.legalBusinessName}
                    onChange={(e) =>
                      setDraftProfile({ ...draftProfile, legalBusinessName: e.target.value })
                    }
                    placeholder="Enter seller business name"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Seller State / UT (for CGST+SGST vs IGST)
                  </label>
                  <select
                    value={draftProfile.state}
                    onChange={(e) => setDraftProfile({ ...draftProfile, state: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  >
                    <option value="">Select state...</option>
                    {INDIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Seller Billing / Pickup Address
                  </label>
                  <input
                    type="text"
                    value={draftProfile.address}
                    onChange={(e) => setDraftProfile({ ...draftProfile, address: e.target.value })}
                    placeholder="Shop / warehouse address printed on invoices"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  />
                </div>

                {draftProfile.gstRegistered && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        15-Character GSTIN (Required when GST-Registered)
                      </label>
                      <input
                        type="text"
                        maxLength={15}
                        value={draftProfile.gstin}
                        onChange={(e) =>
                          setDraftProfile({
                            ...draftProfile,
                            gstin: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                          })
                        }
                        placeholder="Enter real 15-character GSTIN"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm font-mono uppercase text-slate-900 focus:border-[#2874F0] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        GST Scheme
                      </label>
                      <select
                        value={draftProfile.gstScheme}
                        onChange={(e) =>
                          setDraftProfile({
                            ...draftProfile,
                            gstScheme: e.target.value as 'regular' | 'composition',
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none"
                      >
                        <option value="regular">Regular Scheme (Tax Invoice with CGST/SGST/IGST)</option>
                        <option value="composition">Composition Scheme (Bill of Supply, 0% GST Charged)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Product Pricing Tax Mode
                      </label>
                      <select
                        value={draftProfile.pricingMode}
                        onChange={(e) =>
                          setDraftProfile({
                            ...draftProfile,
                            pricingMode: e.target.value as 'tax_inclusive' | 'tax_exclusive',
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none"
                      >
                        <option value="tax_inclusive">Tax-Inclusive Prices (MRP includes GST)</option>
                        <option value="tax_exclusive">Tax-Exclusive Prices (GST added over base price)</option>
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Default GST Rate (%)
                        </label>
                        <select
                          value={String(draftProfile.defaultTaxRatePercent)}
                          onChange={(e) =>
                            setDraftProfile({
                              ...draftProfile,
                              defaultTaxRatePercent: Number(e.target.value),
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none"
                        >
                          {draftProfile.taxRates.map((r) => (
                            <option key={r.id} value={String(r.ratePercent)}>
                              {r.ratePercent}% ({r.label})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Delivery Tax (%)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={28}
                          step="0.5"
                          value={draftProfile.deliveryTaxRatePercent}
                          onChange={(e) =>
                            setDraftProfile({
                              ...draftProfile,
                              deliveryTaxRatePercent: Math.max(0, Number(e.target.value || 0)),
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm font-mono tabular-nums text-slate-900 focus:border-[#2874F0] focus:outline-none"
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Section 2: Configurable Tax Rates */}
            <div className="pt-5 border-t border-slate-200 space-y-3.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">2. Configurable Tax Rates</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure applicable GST rate slabs used across product tax classifications.
                </p>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-2 px-3">Slab Name</th>
                      <th className="py-2 px-3 text-right">Rate %</th>
                      <th className="py-2 px-3 text-right w-20">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {draftProfile.taxRates.map((rate) => (
                      <tr key={rate.id}>
                        <td className="py-2 px-3 font-medium text-slate-800">{rate.label}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {rate.ratePercent}%
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            disabled={draftProfile.taxRates.length <= 1}
                            onClick={() => handleRemoveTaxRate(rate.id)}
                            className="inline-flex items-center justify-center text-rose-600 hover:text-rose-700 disabled:opacity-30 cursor-pointer p-1"
                            aria-label={`Remove tax slab ${rate.label}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="text"
                  value={newRateLabel}
                  onChange={(e) => setNewRateLabel(e.target.value)}
                  placeholder="Custom slab label (e.g. Precious Metals)"
                  className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#2874F0] focus:outline-none"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={newRatePercent}
                  onChange={(e) => setNewRatePercent(e.target.value)}
                  placeholder="Rate %"
                  className="w-24 rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 focus:border-[#2874F0] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddTaxRate}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Rate</span>
                </button>
              </div>
            </div>

            {/* Section 3: Product Tax Classifications */}
            <div className="pt-5 border-t border-slate-200 space-y-3.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  3. Product Tax Classifications
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Assign HSN/SAC codes and tax rates to specific categories or products. Product
                  overrides take priority over category rules.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                <select
                  value={newClassScope}
                  onChange={(e) => {
                    setNewClassScope(e.target.value as 'product' | 'category');
                    setNewClassTargetId('');
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#2874F0] focus:outline-none"
                >
                  <option value="category">By Category</option>
                  <option value="product">By Product</option>
                </select>

                <select
                  value={newClassTargetId}
                  onChange={(e) => setNewClassTargetId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#2874F0] focus:outline-none"
                >
                  <option value="">
                    {newClassScope === 'category' ? 'Select category...' : 'Select product...'}
                  </option>
                  {newClassScope === 'category'
                    ? categories.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name}
                        </option>
                      ))
                    : classificationProducts.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {p.name}
                        </option>
                      ))}
                </select>

                <input
                  type="text"
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  placeholder="Classification label"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#2874F0] focus:outline-none"
                />

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={10}
                    value={newClassHsn}
                    onChange={(e) => setNewClassHsn(e.target.value)}
                    placeholder="HSN/SAC"
                    className="w-1/2 rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  />
                  <select
                    value={newClassRate}
                    onChange={(e) => setNewClassRate(e.target.value)}
                    className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs font-mono text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  >
                    {draftProfile.taxRates.map((r) => (
                      <option key={r.id} value={String(r.ratePercent)}>
                        {r.ratePercent}%
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={handleAddProductClassification}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Assign Rule</span>
                </button>
              </div>

              {draftProfile.productClassifications.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  No custom product or category tax classifications configured yet. Default seller
                  rate ({draftProfile.gstRegistered ? `${draftProfile.defaultTaxRatePercent}%` : '0% Non-GST'}) applies.
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2 px-3">Scope &amp; Target</th>
                        <th className="py-2 px-3">Tax Classification</th>
                        <th className="py-2 px-3">HSN/SAC</th>
                        <th className="py-2 px-3 text-right">Rate %</th>
                        <th className="py-2 px-3 text-right w-16">Remove</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {draftProfile.productClassifications.map((cls) => (
                        <tr key={cls.id}>
                          <td className="py-2 px-3 text-slate-800">
                            <span className="text-slate-500 capitalize">{cls.scope} · </span>
                            <span className="font-medium">{cls.targetName}</span>
                          </td>
                          <td className="py-2 px-3 text-slate-700">{cls.classificationName}</td>
                          <td className="py-2 px-3 font-mono text-slate-600">
                            {cls.hsnSacCode || '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {cls.taxRatePercent}%
                          </td>
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleRemoveClassification(cls.id)}
                              className="inline-flex items-center justify-center text-rose-600 hover:text-rose-700 cursor-pointer p-1"
                              aria-label={`Remove classification ${cls.classificationName}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Save Action */}
            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Changes apply immediately to invoice tax breakups and customer PDFs for this seller.
              </p>
              <button
                type="submit"
                className="inline-flex items-center justify-center rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
              >
                Save Tax Profile
              </button>
            </div>
          </form>
        )}

        {/* TAB 3: ADMIN INVOICE SETTINGS (Prefix, Default Tax Config, Footer Note) */}
        {activeTab === 'admin_settings' && isAdminRole && (
          <form onSubmit={handleSaveAdminSettings} className="p-5 sm:p-6 space-y-6">
            {adminSettingsFeedback && (
              <div
                className={`rounded-xl px-4 py-3 text-xs font-semibold border flex items-center gap-2 ${
                  adminSettingsFeedback.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border-rose-200'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{adminSettingsFeedback.text}</span>
              </div>
            )}

            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  1. Invoice Numbering Prefix
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure the prefix for newly generated invoices and credit/correction notes.
                  Existing historical invoice numbers are strictly immutable and never overwritten.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Invoice Prefix
                  </label>
                  <input
                    type="text"
                    maxLength={14}
                    value={draftAdminSettings.invoicePrefix}
                    onChange={(e) =>
                      setDraftAdminSettings({
                        ...draftAdminSettings,
                        invoicePrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''),
                      })
                    }
                    placeholder="SB-INV"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm font-mono uppercase text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                    Next format preview:{' '}
                    {sanitizePrefix(draftAdminSettings.invoicePrefix, 'SB-INV')}-
                    {getIndianFinancialYearCode(new Date().toISOString())}-00001
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Credit / Correction Note Prefix
                  </label>
                  <input
                    type="text"
                    maxLength={14}
                    value={draftAdminSettings.creditNotePrefix}
                    onChange={(e) =>
                      setDraftAdminSettings({
                        ...draftAdminSettings,
                        creditNotePrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''),
                      })
                    }
                    placeholder="SB-CN"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm font-mono uppercase text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                    Credit note format:{' '}
                    {sanitizePrefix(draftAdminSettings.creditNotePrefix, 'SB-CN')}-
                    {getIndianFinancialYearCode(new Date().toISOString())}-00001
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-5 border-t border-slate-200 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  2. Default Tax Configuration
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Platform-wide defaults applied to newly onboarded GST-registered sellers (sellers
                  without GSTIN remain Non-GST with ₹0.00 tax).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Default GST Scheme
                  </label>
                  <select
                    value={draftAdminSettings.defaultGstScheme}
                    onChange={(e) =>
                      setDraftAdminSettings({
                        ...draftAdminSettings,
                        defaultGstScheme: e.target.value as 'regular' | 'composition',
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  >
                    <option value="regular">Regular GST</option>
                    <option value="composition">Composition Scheme</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Default Pricing Mode
                  </label>
                  <select
                    value={draftAdminSettings.defaultPricingMode}
                    onChange={(e) =>
                      setDraftAdminSettings({
                        ...draftAdminSettings,
                        defaultPricingMode: e.target.value as 'tax_inclusive' | 'tax_exclusive',
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  >
                    <option value="tax_inclusive">Tax-Inclusive (MRP)</option>
                    <option value="tax_exclusive">Tax-Exclusive</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Default GST Rate (%)
                  </label>
                  <select
                    value={String(draftAdminSettings.defaultGstRatePercent)}
                    onChange={(e) =>
                      setDraftAdminSettings({
                        ...draftAdminSettings,
                        defaultGstRatePercent: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-mono text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  >
                    {[0, 5, 12, 18, 28].map((r) => (
                      <option key={r} value={String(r)}>
                        {r}%
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Default Delivery Tax (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={28}
                    step="0.5"
                    value={draftAdminSettings.defaultDeliveryTaxRatePercent}
                    onChange={(e) =>
                      setDraftAdminSettings({
                        ...draftAdminSettings,
                        defaultDeliveryTaxRatePercent: Math.max(0, Number(e.target.value || 0)),
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm font-mono tabular-nums text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="pt-5 border-t border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">3. Invoice Footer Note</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Printed at the bottom of all Smart Basket invoices, print copies, and customer PDFs.
                  </p>
                </div>
                <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                  {draftAdminSettings.footerNote.length}/400
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={400}
                value={draftAdminSettings.footerNote}
                onChange={(e) =>
                  setDraftAdminSettings({ ...draftAdminSettings, footerNote: e.target.value })
                }
                placeholder="Enter terms, return policy reference, or compliance declaration..."
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none resize-y"
              />
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                {adminSettings.updatedAt
                  ? `Last updated ${formatAuditTimestamp(adminSettings.updatedAt)} by ${adminSettings.updatedBy}`
                  : 'Using default Smart Basket invoice configuration.'}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDraftAdminSettings({ ...DEFAULT_ADMIN_INVOICE_SETTINGS });
                    setAdminSettingsFeedback(null);
                  }}
                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Reset Defaults
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                >
                  Save Admin Invoice Settings
                </button>
              </div>
            </div>
          </form>
        )}

        {/* TAB 4: CREDIT NOTES & INVOICE CORRECTIONS (Preserving Original Historical Invoices) */}
        {activeTab === 'credit_notes' && isAdminRole && (
          <div className="p-5 sm:p-6 space-y-6">
            <form
              onSubmit={handleCreateAdjustment}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4"
            >
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Issue Credit Note or Invoice Correction
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Original historical invoice records are permanently preserved and never altered.
                  Every adjustment generates a linked sequential Credit Note or Correction Note.
                </p>
              </div>

              {adjFeedback && (
                <div
                  className={`rounded-lg px-3.5 py-2.5 text-xs font-semibold border ${
                    adjFeedback.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border-rose-200'
                  }`}
                >
                  {adjFeedback.text}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Target Historical Invoice
                  </label>
                  <select
                    value={adjInvoiceKey}
                    onChange={(e) => {
                      setAdjInvoiceKey(e.target.value);
                      setAdjFeedback(null);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  >
                    <option value="">Select eligible completed invoice...</option>
                    {invoices.map((inv) => (
                      <option key={inv.invoiceKey} value={inv.invoiceKey}>
                        {inv.invoiceNumber} · Order {inv.orderDisplayId} · {inv.customerBilling.name} ·{' '}
                        {formatINR(inv.totalPayableAmount)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Record Type
                  </label>
                  <select
                    value={adjType}
                    onChange={(e) => setAdjType(e.target.value as InvoiceAdjustmentType)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  >
                    <option value="credit_note">Credit Note (Refund / Discount)</option>
                    <option value="correction_note">Invoice Correction Record</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Credit / Adjustment Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={adjAmount}
                    onChange={(e) => setAdjAmount(e.target.value)}
                    placeholder="e.g. 250.00"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-mono tabular-nums text-slate-900 focus:border-[#2874F0] focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Tax Component Adjusted (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={adjTaxAmount}
                    onChange={(e) => setAdjTaxAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-mono tabular-nums text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Reason
                  </label>
                  <select
                    value={adjReason}
                    onChange={(e) => setAdjReason(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  >
                    {ADJUSTMENT_REASON_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Correction / Audit Remarks (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={adjNotes}
                    onChange={(e) => setAdjNotes(e.target.value)}
                    placeholder="Reference return ID, item correction note, or approval remarks..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
              </div>

              {selectedTargetAdjustmentSummary && (
                <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-slate-600 font-mono tabular-nums">
                    <span>
                      Original:{' '}
                      <strong className="text-slate-900">
                        {formatINR(selectedTargetAdjustmentSummary.invoice.totalPayableAmount)}
                      </strong>
                    </span>
                    <span>
                      Prior Notes ({selectedTargetAdjustmentSummary.priorCount}):{' '}
                      <strong className="text-rose-700">
                        -{formatINR(selectedTargetAdjustmentSummary.priorTotal)}
                      </strong>
                    </span>
                    <span>
                      Remaining Adjustable:{' '}
                      <strong className="text-emerald-700">
                        {formatINR(selectedTargetAdjustmentSummary.remaining)}
                      </strong>
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Original invoice snapshot remains immutable
                  </span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!adjInvoiceKey || !adjAmount}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] disabled:opacity-40 disabled:cursor-not-allowed px-4 py-2 text-xs sm:text-sm font-bold text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Record {adjType === 'credit_note' ? 'Credit Note' : 'Correction'}</span>
                </button>
              </div>
            </form>

            {/* Recorded Credit Notes & Corrections Ledger */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Recorded Credit Notes &amp; Corrections ({filteredAdjustments.length}
                    {filteredAdjustments.length !== adjustments.length
                      ? ` of ${adjustments.length}`
                      : ''}
                    )
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Append-only ledger · Original historical invoice snapshots permanently preserved
                  </p>
                </div>
                <button
                  type="button"
                  disabled={filteredAdjustments.length === 0}
                  onClick={handleExportAdjustmentsCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Export Notes CSV ({filteredAdjustments.length})</span>
                </button>
              </div>

              {adjustments.length > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={adjSearchQuery}
                      onChange={(e) => setAdjSearchQuery(e.target.value)}
                      placeholder="Search by note number, invoice number, Order ID, or reason..."
                      className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2874F0] focus:outline-none"
                    />
                  </div>
                  <select
                    aria-label="Filter credit notes by seller"
                    value={adjSellerFilterKey}
                    onChange={(e) => setAdjSellerFilterKey(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-800 focus:border-[#2874F0] focus:outline-none"
                  >
                    <option value="all">All Sellers</option>
                    {availableSellerOptions.map((opt) => (
                      <option key={opt.sellerKey} value={opt.sellerKey}>
                        {opt.storeName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {filteredAdjustments.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 py-8 px-4 text-center text-xs text-slate-500">
                  {adjustments.length === 0
                    ? 'No credit notes or invoice corrections have been issued yet.'
                    : 'No credit notes or corrections match the current search or seller filter.'}
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse min-w-[760px] text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                        <th className="py-2.5 px-3.5">Note No. &amp; Type</th>
                        <th className="py-2.5 px-3">Original Invoice &amp; Order</th>
                        <th className="py-2.5 px-3">Seller &amp; Customer</th>
                        <th className="py-2.5 px-3">Reason</th>
                        <th className="py-2.5 px-3 text-right">Original Total</th>
                        <th className="py-2.5 px-3 text-right">Adjustment</th>
                        <th className="py-2.5 px-3 text-right">Revised Net</th>
                        <th className="py-2.5 px-3.5 text-right">Snapshot</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAdjustments.map((adj) => {
                        const expanded = selectedAdjustmentId === adj.id;
                        return (
                          <React.Fragment key={adj.id}>
                            <tr className={expanded ? 'bg-blue-50/50' : 'hover:bg-slate-50/80'}>
                              <td className="py-3 px-3.5">
                                <p className="font-mono font-bold text-slate-900 tabular-nums">
                                  {adj.noteNumber}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  {adj.type === 'credit_note' ? 'Credit Note' : 'Correction Note'} ·{' '}
                                  {formatAuditTimestamp(adj.createdAt)}
                                </p>
                              </td>
                              <td className="py-3 px-3">
                                <p className="font-mono font-semibold text-slate-800 tabular-nums">
                                  {adj.originalInvoiceNumber}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  Order {adj.orderDisplayId}
                                </p>
                              </td>
                              <td className="py-3 px-3">
                                <p className="font-medium text-slate-900">{adj.sellerName}</p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  {adj.customerName}
                                </p>
                              </td>
                              <td className="py-3 px-3 text-slate-700">
                                <p className="font-medium">{adj.reason}</p>
                                {adj.notes && (
                                  <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[200px]">
                                    {adj.notes}
                                  </p>
                                )}
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                                {formatINR(adj.originalTotalPayable)}
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-rose-700">
                                -{formatINR(adj.adjustmentAmount)}
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                                {formatINR(adj.revisedNetPayable)}
                              </td>
                              <td className="py-3 px-3.5 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedAdjustmentId((prev) =>
                                      prev === adj.id ? null : adj.id
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>{expanded ? 'Hide' : 'Original'}</span>
                                </button>
                              </td>
                            </tr>
                            {expanded && (
                              <tr className="bg-slate-50/90">
                                <td colSpan={8} className="px-4 py-3 text-xs text-slate-700">
                                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                                    <span className="font-bold text-slate-900">
                                      Preserved Original Historical Invoice Snapshot (
                                      {adj.originalSnapshot.invoiceNumber})
                                    </span>
                                    <span className="text-[11px] text-slate-500">
                                      Issued by {adj.createdBy}
                                      {adj.createdByEmail ? ` (${adj.createdByEmail})` : ''} ·
                                      Snapshot locked {formatAuditTimestamp(adj.originalSnapshot.capturedAt)}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap gap-x-6 gap-y-1.5 text-[11px] text-slate-600 font-mono tabular-nums">
                                    <span>Seller: {adj.originalSnapshot.sellerName}</span>
                                    <span>
                                      GSTIN: {adj.originalSnapshot.sellerGstin || 'Unregistered'}
                                    </span>
                                    <span>Items: {adj.originalSnapshot.itemsCount}</span>
                                    <span>
                                      Subtotal: {formatINR(adj.originalSnapshot.itemsSubtotal)}
                                    </span>
                                    <span>
                                      Discounts: {formatINR(adj.originalSnapshot.totalDiscounts)}
                                    </span>
                                    <span>
                                      Delivery: {formatINR(adj.originalSnapshot.deliveryCharges)}
                                    </span>
                                    <span>
                                      Taxable: {formatINR(adj.originalSnapshot.totalTaxableValue)}
                                    </span>
                                    <span>
                                      Orig Tax: {formatINR(adj.originalSnapshot.totalTaxAmount)}
                                    </span>
                                    <span className="font-bold text-slate-900">
                                      Orig Payable: {formatINR(adj.originalSnapshot.totalPayableAmount)}
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 5: IMMUTABLE AUDIT LOG (Who Viewed / Modified / Exported) */}
        {activeTab === 'audit_log' && isAdminRole && (
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Invoice &amp; GST Compliance Audit Log
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Append-only record tracking who viewed, printed, downloaded, modified settings,
                  issued credit notes, or exported invoice reports.
                </p>
              </div>
              <button
                type="button"
                disabled={filteredAuditLogs.length === 0}
                onClick={handleExportAuditCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Export Audit CSV ({filteredAuditLogs.length})</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={auditSearchQuery}
                  onChange={(e) => setAuditSearchQuery(e.target.value)}
                  placeholder="Search by actor, email, invoice number, or event details..."
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2874F0] focus:outline-none"
                />
              </div>

              <select
                aria-label="Filter audit role"
                value={auditRoleFilter}
                onChange={(e) =>
                  setAuditRoleFilter(e.target.value as 'all' | InvoiceModuleRole)
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-800 focus:border-[#2874F0] focus:outline-none"
              >
                <option value="all">All Roles</option>
                <option value="admin">Admin</option>
                <option value="seller">Seller</option>
                <option value="customer">Customer</option>
              </select>

              <select
                aria-label="Filter audit action"
                value={auditActionFilter}
                onChange={(e) =>
                  setAuditActionFilter(e.target.value as 'all' | InvoiceAuditAction)
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-800 focus:border-[#2874F0] focus:outline-none"
              >
                <option value="all">All Actions ({auditLogs.length})</option>
                <option value="viewed">Viewed</option>
                <option value="modified">Modified Settings / GST</option>
                <option value="exported">Exported Reports</option>
                <option value="credit_note_issued">Credit Notes Issued</option>
                <option value="correction_issued">Corrections Issued</option>
                <option value="pdf_downloaded">PDF Downloaded</option>
                <option value="printed">Printed</option>
              </select>
            </div>

            {filteredAuditLogs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 py-10 px-6 text-center text-xs text-slate-500">
                No audit log events recorded yet for this filter. Actions such as viewing,
                modifying settings, issuing credit notes, or exporting CSV reports are logged
                automatically.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse min-w-[760px] text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      <th className="py-2.5 px-3.5">Timestamp</th>
                      <th className="py-2.5 px-3">Actor &amp; Role</th>
                      <th className="py-2.5 px-3">Action</th>
                      <th className="py-2.5 px-3">Target</th>
                      <th className="py-2.5 px-3.5">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAuditLogs.map((entry) => (
                      <tr key={entry.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3.5 font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap">
                          {formatAuditTimestamp(entry.timestamp)}
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-slate-900">{entry.actorName}</p>
                          <p className="text-[11px] text-slate-500">
                            <span className="capitalize">{entry.actorRole}</span>
                            {entry.actorEmail ? ` · ${entry.actorEmail}` : ''}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-800 whitespace-nowrap">
                          {entry.action === 'viewed'
                            ? 'Viewed'
                            : entry.action === 'modified'
                            ? 'Modified'
                            : entry.action === 'exported'
                            ? 'Exported CSV'
                            : entry.action === 'credit_note_issued'
                            ? 'Credit Note'
                            : entry.action === 'correction_issued'
                            ? 'Correction'
                            : entry.action === 'pdf_downloaded'
                            ? 'PDF Download'
                            : 'Printed'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] font-semibold text-slate-800 whitespace-nowrap">
                          {entry.targetRef}
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-600 leading-relaxed">
                          {entry.details}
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
  );
};

export default InvoiceModule;
