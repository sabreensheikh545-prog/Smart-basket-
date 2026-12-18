import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Clock,
  Copy,
  Download,
  FileImage,
  Filter,
  HelpCircle,
  History,
  ImagePlus,
  LifeBuoy,
  Lock,
  MessageSquare,
  Package,
  Paperclip,
  PlusCircle,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  Ticket,
  Trash2,
  TrendingUp,
  Upload,
  UserCheck,
  UserCog,
  Users,
  X,
  ZoomIn,
} from 'lucide-react';
import { auth, db, getFirestoreErrorMessage } from '../firebase';
import { Order, StoreSettings, User, formatINR } from '../types';

export type SupportModuleRole = 'customer' | 'seller' | 'admin';

export type SupportTicketLiveStatus =
  | 'Open'
  | 'In Progress'
  | 'Escalated'
  | 'Resolved'
  | 'Closed';

export type SupportTicketCategoryOption =
  | 'Order issue'
  | 'Payment issue'
  | 'Delivery issue'
  | 'Return and refund'
  | 'Product issue'
  | 'Account issue'
  | 'Seller complaint'
  | 'Other';

export type FaqCategoryKey =
  | 'All'
  | 'Orders'
  | 'Payments'
  | 'Delivery'
  | 'Returns/Refunds'
  | 'Account';

export interface TicketAttachment {
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
  uploadedAt: string;
}

export type TicketEscalationLevel =
  | 'Tier 2 Specialist'
  | 'Senior Operations'
  | 'Trust & Safety'
  | 'Executive Desk';

export type AdminReplyAudience = 'customer' | 'seller' | 'all';

export interface TicketThreadMessage {
  id: string;
  senderRole: 'customer' | 'seller' | 'admin' | 'system';
  senderName: string;
  senderId?: string;
  targetAudience?: AdminReplyAudience;
  body: string;
  attachment?: TicketAttachment | null;
  createdAt: string;
}

export interface TicketAuditEntry {
  id: string;
  action:
    | 'created'
    | 'assigned'
    | 'status_changed'
    | 'escalated'
    | 'replied'
    | 'seller_linked'
    | 'seller_reply_toggled';
  actorRole: 'customer' | 'seller' | 'admin' | 'system';
  actorName: string;
  actorId?: string;
  summary: string;
  details?: string;
  fromValue?: string;
  toValue?: string;
  createdAt: string;
}

export interface SupportTicketRecord {
  id: string;
  docId?: string;
  ticketId: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  sourceRole: SupportModuleRole;
  category: SupportTicketCategoryOption;
  subject: string;
  description: string;
  orderId?: number;
  orderReference?: string;
  status: SupportTicketLiveStatus;
  attachment?: TicketAttachment | null;
  messages: TicketThreadMessage[];
  adminReply?: string;
  repliedBy?: string;
  repliedAt?: string;
  resolvedAt?: string;
  sellerId?: string;
  sellerIds?: string[];
  sellerName?: string;
  sellerReplyAuthorized?: boolean;
  linkedProductNames?: string[];
  assignedStaff?: string;
  assignedBy?: string;
  assignedAt?: string;
  escalationReason?: string;
  escalationLevel?: TicketEscalationLevel;
  escalatedAt?: string;
  escalatedBy?: string;
  auditLog?: TicketAuditEntry[];
  createdAt: string;
  updatedAt: string;
  syncedToFirestore?: boolean;
}

export interface SupportTicketModuleProps {
  role: SupportModuleRole;
  currentUser: User | null;
  orders?: Order[];
  storeSettings?: StoreSettings;
  isVerifiedAdmin?: boolean;
  adminName?: string;
  onRequireLogin?: () => void;
  onNotify?: (message: string, type?: 'success' | 'error' | 'info') => void;
  isModal?: boolean;
  open?: boolean;
  onClose?: () => void;
}

const TICKET_CATEGORIES: ReadonlyArray<{
  value: SupportTicketCategoryOption;
  hint: string;
}> = [
  { value: 'Order issue', hint: 'Missing items, wrong item, order modification or invoice help' },
  { value: 'Payment issue', hint: 'Failed UPI/card charge, double debit, or promo code issue' },
  { value: 'Delivery issue', hint: 'Delayed shipment, rider coordination, or OTP verification' },
  { value: 'Return and refund', hint: '7-day return pickup, replacement status, or refund delay' },
  { value: 'Product issue', hint: 'Damaged, defective, expired, or quality concern' },
  { value: 'Account issue', hint: 'Login, password reset, 2FA, address book, or profile data' },
  { value: 'Seller complaint', hint: 'Seller conduct, counterfeit concern, or packaging dispute' },
  { value: 'Other', hint: 'General feedback, Smart Coins, or any other assistance' },
];

const ALL_STATUSES: ReadonlyArray<SupportTicketLiveStatus> = [
  'Open',
  'In Progress',
  'Escalated',
  'Resolved',
  'Closed',
];

const ACTIVE_STATUSES: ReadonlyArray<SupportTicketLiveStatus> = [
  'Open',
  'In Progress',
  'Escalated',
];

const HISTORY_STATUSES: ReadonlyArray<SupportTicketLiveStatus> = ['Resolved', 'Closed'];

const ORDER_RELATED_CATEGORIES = new Set<SupportTicketCategoryOption>([
  'Order issue',
  'Delivery issue',
  'Return and refund',
  'Product issue',
  'Seller complaint',
]);

const SUPPORT_STAFF_ROSTER: ReadonlyArray<{ name: string; team: string }> = [
  { name: 'Priya Sharma', team: 'Order Operations' },
  { name: 'Rohan Mehta', team: 'Payments & Refunds' },
  { name: 'Ananya Verma', team: 'Delivery & Logistics' },
  { name: 'Vikram Nair', team: 'Seller Relations' },
  { name: 'Kavita Joshi', team: 'Trust & Safety Lead' },
  { name: 'Senior Escalations Desk', team: 'Tier 2 Resolution' },
];

const ESCALATION_LEVELS: ReadonlyArray<{
  value: TicketEscalationLevel;
  hint: string;
}> = [
  { value: 'Tier 2 Specialist', hint: 'Complex order, refund, or logistics investigation' },
  { value: 'Senior Operations', hint: 'SLA breach, overdue pickup, or repeat delivery failure' },
  { value: 'Trust & Safety', hint: 'Seller misconduct, counterfeit, or fraud investigation' },
  { value: 'Executive Desk', hint: 'High-priority unresolved complaint requiring leadership action' },
];

const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024; // Strictly 2 MB
const ALLOWED_MIME_TYPES = new Set<string>(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_EXTENSIONS = new Set<string>(['.jpg', '.jpeg', '.png', '.webp']);

const LOCAL_TICKETS_STORAGE_KEY = 'sb_support_module_tickets_v1';
const LOCAL_THREADS_STORAGE_KEY = 'sb_support_module_threads_v1';
const LOCAL_ATTACHMENTS_STORAGE_KEY = 'sb_support_module_attachments_v1';
const LOCAL_META_STORAGE_KEY = 'sb_support_module_meta_v1';

interface FaqItem {
  id: string;
  category: Exclude<FaqCategoryKey, 'All'>;
  question: string;
  answer: string;
  keywords: string[];
  suggestedTicketCategory: SupportTicketCategoryOption;
}

const SMART_BASKET_FAQS: ReadonlyArray<FaqItem> = [
  // Orders
  {
    id: 'faq-ord-1',
    category: 'Orders',
    question: 'How do I track my Smart Basket order in real time?',
    answer:
      'Open "My Orders" from the top navigation bar or sidebar drawer and tap any order card to open the vertical tracking timeline. You can see every milestone from Confirmed and Packed to Out for Delivery along with courier tracking links and delivery OTP.',
    keywords: ['track', 'status', 'order', 'timeline', 'where', 'my orders'],
    suggestedTicketCategory: 'Order issue',
  },
  {
    id: 'faq-ord-2',
    category: 'Orders',
    question: 'Can I cancel or edit an order after placing it?',
    answer:
      'Orders can be cancelled directly from the Order Details screen before the seller packs or ships the package. Once an order is shipped, cancellation is locked—you can refuse delivery at the doorstep or submit a return request after delivery.',
    keywords: ['cancel', 'edit', 'modify', 'change address', 'placed'],
    suggestedTicketCategory: 'Order issue',
  },
  {
    id: 'faq-ord-3',
    category: 'Orders',
    question: 'Where can I download my GST tax invoice?',
    answer:
      'Visit "My Orders" and click "View Invoice" on any order, or scroll to the Invoice section at the bottom of your Orders page. You can print or save an itemized GST-compliant invoice with seller details anytime.',
    keywords: ['invoice', 'bill', 'gst', 'receipt', 'pdf', 'download'],
    suggestedTicketCategory: 'Order issue',
  },
  {
    id: 'faq-ord-4',
    category: 'Orders',
    question: 'What should I do if an item is missing or different from what I ordered?',
    answer:
      'Take a clear photo of the outer package label and received items within 48 hours of delivery, then raise a support ticket under "Order issue" or "Product issue" with your Order ID and attached photo for priority replacement or refund.',
    keywords: ['missing', 'wrong item', 'incomplete', 'damaged', 'mismatch'],
    suggestedTicketCategory: 'Product issue',
  },
  // Payments
  {
    id: 'faq-pay-1',
    category: 'Payments',
    question: 'Money was deducted via UPI/Card but my order shows Payment Pending or Failed.',
    answer:
      'If your bank debited the amount during a gateway timeout, Razorpay and your bank automatically reverse uncaptured payments within 3–5 business days. You can also retry payment safely from Order Details or raise a "Payment issue" ticket with your Order ID and payment screenshot.',
    keywords: ['upi', 'deducted', 'failed', 'razorpay', 'pending', 'bank', 'double charge'],
    suggestedTicketCategory: 'Payment issue',
  },
  {
    id: 'faq-pay-2',
    category: 'Payments',
    question: 'Which payment methods are accepted on Smart Basket?',
    answer:
      'Smart Basket supports UPI (GPay, PhonePe, Paytm, BHIM), Credit & Debit Cards, NetBanking via Razorpay, Smart Coins wallet redemption, and Cash on Delivery (COD) on eligible pincodes and orders.',
    keywords: ['cod', 'cash on delivery', 'upi', 'card', 'netbanking', 'wallet', 'smart coins'],
    suggestedTicketCategory: 'Payment issue',
  },
  {
    id: 'faq-pay-3',
    category: 'Payments',
    question: 'Why did my coupon or promo code not apply at checkout?',
    answer:
      'Promo codes may require a minimum cart subtotal, specific product categories, or an active validity window. Verify that the coupon has not expired or reached its per-user usage limit on the Cart screen before checkout.',
    keywords: ['coupon', 'promo', 'discount', 'code', 'offer', 'invalid'],
    suggestedTicketCategory: 'Payment issue',
  },
  {
    id: 'faq-pay-4',
    category: 'Payments',
    question: 'How do Smart Coins work on my orders?',
    answer:
      'You earn Smart Coins on eligible delivered orders and verified referrals. Toggle "Use Smart Coins" during checkout to redeem your available balance directly against your order total.',
    keywords: ['smart coins', 'rewards', 'cashback', 'referral', 'redeem'],
    suggestedTicketCategory: 'Payment issue',
  },
  // Delivery
  {
    id: 'faq-del-1',
    category: 'Delivery',
    question: 'How does doorstep Delivery OTP verification work?',
    answer:
      'When your order is Out for Delivery, a secure delivery OTP appears on your Order card and Order Details screen. Share this OTP with the Smart Basket delivery partner only after inspecting your package at the doorstep.',
    keywords: ['otp', 'rider', 'delivery boy', 'handover', 'verification', 'pin'],
    suggestedTicketCategory: 'Delivery issue',
  },
  {
    id: 'faq-del-2',
    category: 'Delivery',
    question: 'How can I check if Smart Basket delivers to my pincode?',
    answer:
      'Enter your 6-digit Indian pincode in the delivery estimator on any product page or inside your Address Book. We instantly display serviceability, estimated delivery window, and applicable delivery charges.',
    keywords: ['pincode', 'serviceable', 'location', 'area', 'city', 'zip'],
    suggestedTicketCategory: 'Delivery issue',
  },
  {
    id: 'faq-del-3',
    category: 'Delivery',
    question: 'My delivery is delayed past the estimated window. What happens next?',
    answer:
      'Weather, local traffic, or high sale volume can occasionally add a brief delay. Check live courier/rider updates inside Order Details—if your order has not moved for over 24 hours, raise a "Delivery issue" ticket so our logistics desk can escalate it immediately.',
    keywords: ['delay', 'late', 'not delivered', 'stuck', 'courier', 'express'],
    suggestedTicketCategory: 'Delivery issue',
  },
  {
    id: 'faq-del-4',
    category: 'Delivery',
    question: 'What if I miss the delivery attempt?',
    answer:
      'Our delivery partner will reach out via phone and attempt re-delivery on the next serviceable slot (up to 2 additional attempts). You can keep your phone reachable or raise a Delivery issue ticket to share preferred delivery timing.',
    keywords: ['missed', 'reattempt', 'reschedule', 'not home', 'unavailable'],
    suggestedTicketCategory: 'Delivery issue',
  },
  // Returns/Refunds
  {
    id: 'faq-ret-1',
    category: 'Returns/Refunds',
    question: 'What is Smart Basket’s return and replacement policy?',
    answer:
      'Most eligible items carry a 7-day return or replacement window from the date of delivery, provided the product is unused with original tags, accessories, and packaging intact. Open Order Details and click "Return / Replace" to submit a request.',
    keywords: ['return', 'replace', 'exchange', '7 day', 'policy', 'window'],
    suggestedTicketCategory: 'Return and refund',
  },
  {
    id: 'faq-ret-2',
    category: 'Returns/Refunds',
    question: 'How long does it take to receive my refund?',
    answer:
      'Once your returned item passes doorstep or hub quality check, prepaid UPI/Card/NetBanking refunds are initiated immediately and reflect in your original payment source within 3–7 business days. Cancelled prepaid orders are refunded within 2–5 business days.',
    keywords: ['refund', 'timeline', 'money back', 'bank', 'credit', 'how long'],
    suggestedTicketCategory: 'Return and refund',
  },
  {
    id: 'faq-ret-3',
    category: 'Returns/Refunds',
    question: 'My return pickup has not happened yet or was rejected. How can I escalate?',
    answer:
      'If pickup is overdue by more than 48 hours or you disagree with a return decision, you can raise a dispute directly on the return tracker or submit a "Return and refund" ticket with your Order ID and product photos for Admin review.',
    keywords: ['pickup', 'rejected', 'dispute', 'escalate', 'qc', 'return status'],
    suggestedTicketCategory: 'Return and refund',
  },
  {
    id: 'faq-ret-4',
    category: 'Returns/Refunds',
    question: 'Are grocery and perishable items eligible for return?',
    answer:
      'Fresh grocery and perishable goods cannot be returned after opening for safety reasons, but if you receive expired, spoiled, or damaged items, attach a clear photo in a "Return and refund" ticket within 24 hours for an instant refund or replacement.',
    keywords: ['grocery', 'perishable', 'expired', 'spoiled', 'food'],
    suggestedTicketCategory: 'Return and refund',
  },
  // Account
  {
    id: 'faq-acc-1',
    category: 'Account',
    question: 'How do I reset my password or enable Two-Factor Authentication (2FA)?',
    answer:
      'Use "Forgot Password" on the Login screen to receive an official password reset email. To add extra protection, go to My Account -> App Preferences & Security and enable Two-Factor Authentication (2FA) for sensitive account actions.',
    keywords: ['password', 'reset', '2fa', 'security', 'login', 'otp'],
    suggestedTicketCategory: 'Account issue',
  },
  {
    id: 'faq-acc-2',
    category: 'Account',
    question: 'How do I add, edit, or change my default delivery address?',
    answer:
      'Go to My Account -> Saved Addresses (or click Change Address on the Cart/Checkout page) to add multiple Home/Work addresses, detect your location via GPS, or set a new default delivery address.',
    keywords: ['address', 'default', 'gps', 'edit', 'add address', 'saved'],
    suggestedTicketCategory: 'Account issue',
  },
  {
    id: 'faq-acc-3',
    category: 'Account',
    question: 'How can I become a verified Seller or report a Seller issue?',
    answer:
      'Open the sidebar drawer and tap "Become a Seller" to complete KYC onboarding. If you experienced an issue with a marketplace seller, raise a ticket under "Seller complaint" with the Order ID and details for our Trust & Safety team.',
    keywords: ['seller', 'kyc', 'vendor', 'complaint', 'store', 'onboarding'],
    suggestedTicketCategory: 'Seller complaint',
  },
  {
    id: 'faq-acc-4',
    category: 'Account',
    question: 'How do I request account deletion or update my contact information?',
    answer:
      'You can update your name, phone number, and address directly under My Account -> Profile Settings. To submit a compliance account deletion request, use the Privacy & Account Deletion section at the bottom of your Account page.',
    keywords: ['delete account', 'privacy', 'phone', 'email', 'profile', 'update'],
    suggestedTicketCategory: 'Account issue',
  },
];

const FAQ_CATEGORIES: ReadonlyArray<FaqCategoryKey> = [
  'All',
  'Orders',
  'Payments',
  'Delivery',
  'Returns/Refunds',
  'Account',
];

function generateUniqueTicketId(existingIds: Set<string>): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 25; attempt++) {
    let code = '';
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      const buf = new Uint8Array(6);
      window.crypto.getRandomValues(buf);
      for (let i = 0; i < 6; i++) {
        code += alphabet[buf[i] % alphabet.length];
      }
    } else {
      for (let i = 0; i < 6; i++) {
        code += alphabet[Math.floor(Math.random() * alphabet.length)];
      }
    }
    const candidate = `SB-TKT-${code}`;
    if (!existingIds.has(candidate)) {
      return candidate;
    }
  }
  const fallback = Date.now().toString(36).toUpperCase().slice(-6).padStart(6, 'A');
  return `SB-TKT-${fallback}`;
}

function normalizeLiveStatus(raw: unknown, fallbackStatus?: unknown): SupportTicketLiveStatus {
  const candidates = [raw, fallbackStatus];
  for (const val of candidates) {
    if (typeof val !== 'string') continue;
    const cleaned = val.trim().toLowerCase();
    if (cleaned === 'open') return 'Open';
    if (cleaned === 'in progress' || cleaned === 'in_progress') return 'In Progress';
    if (cleaned === 'escalated') return 'Escalated';
    if (cleaned === 'resolved') return 'Resolved';
    if (cleaned === 'closed') return 'Closed';
  }
  return 'Open';
}

function toFirestoreCanonicalStatus(
  status: SupportTicketLiveStatus
): 'Open' | 'In Progress' | 'Resolved' {
  if (status === 'Open') return 'Open';
  if (status === 'In Progress' || status === 'Escalated') return 'In Progress';
  return 'Resolved';
}

function normalizeCategory(raw: unknown): SupportTicketCategoryOption {
  if (typeof raw === 'string') {
    const exact = TICKET_CATEGORIES.find(
      (c) => c.value.toLowerCase() === raw.trim().toLowerCase()
    );
    if (exact) return exact.value;
    const lower = raw.toLowerCase();
    if (lower.includes('payment') || lower.includes('upi')) return 'Payment issue';
    if (lower.includes('deliver') || lower.includes('ship')) return 'Delivery issue';
    if (lower.includes('return') || lower.includes('refund')) return 'Return and refund';
    if (lower.includes('product') || lower.includes('damage')) return 'Product issue';
    if (lower.includes('account') || lower.includes('login')) return 'Account issue';
    if (lower.includes('seller')) return 'Seller complaint';
    if (lower.includes('order')) return 'Order issue';
  }
  return 'Other';
}

function formatDateTime(iso?: string): string {
  if (!iso) return 'Just now';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getStatusBadgeClasses(status: SupportTicketLiveStatus): string {
  switch (status) {
    case 'Open':
      return 'bg-blue-50 text-[#2874F0] border-blue-200';
    case 'In Progress':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Escalated':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'Resolved':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Closed':
      return 'bg-slate-100 text-slate-700 border-slate-300';
  }
}

function getStatusDotClasses(status: SupportTicketLiveStatus): string {
  switch (status) {
    case 'Open':
      return 'bg-[#2874F0]';
    case 'In Progress':
      return 'bg-amber-500';
    case 'Escalated':
      return 'bg-rose-600';
    case 'Resolved':
      return 'bg-emerald-500';
    case 'Closed':
      return 'bg-slate-500';
  }
}

async function detectImageMagicBytes(
  file: File
): Promise<'image/jpeg' | 'image/png' | 'image/webp' | null> {
  try {
    const headerBuffer = await file.slice(0, 12).arrayBuffer();
    const bytes = new Uint8Array(headerBuffer);
    if (bytes.length < 4) return null;

    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return 'image/png';
    }

    // WEBP: RIFF....WEBP
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return 'image/webp';
    }

    return null;
  } catch {
    return null;
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read image data.'));
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

async function compressDataUrlForFirestore(
  dataUrl: string,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp'
): Promise<string> {
  // Keep Firestore document payloads well under 1 MiB limit while keeping clear visual proof
  if (dataUrl.length <= 280_000) return dataUrl;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return dataUrl.slice(0, 280_000);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 960;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const targetMime = mimeType === 'image/png' ? 'image/webp' : mimeType;
        const compressed = canvas.toDataURL(targetMime, 0.78);
        resolve(compressed.length < dataUrl.length ? compressed : dataUrl);
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function validateAndPrepareImageAttachment(
  file: File
): Promise<{ ok: true; attachment: TicketAttachment } | { ok: false; error: string }> {
  if (!file) {
    return { ok: false, error: 'No file selected.' };
  }

  if (file.size <= 0) {
    return { ok: false, error: 'Selected file is empty (0 bytes) and cannot be uploaded.' };
  }

  if (file.size > MAX_ATTACHMENT_BYTES) {
    return {
      ok: false,
      error: `File size (${formatFileSize(file.size)}) exceeds the 2 MB security limit. Please attach a smaller JPEG, PNG, or WEBP image.`,
    };
  }

  const normalizedMime = (file.type || '').toLowerCase().trim();
  if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
    return {
      ok: false,
      error: `Unsupported file type "${file.type || 'unknown'}". Security policy permits JPEG, PNG, and WEBP images only.`,
    };
  }

  const dotIdx = file.name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: `Invalid file extension "${ext || 'none'}". Only .jpg, .jpeg, .png, and .webp files are allowed.`,
    };
  }

  // Magic-byte binary signature check prevents renamed scripts/SVGs/executables
  const detectedMime = await detectImageMagicBytes(file);
  if (!detectedMime) {
    return {
      ok: false,
      error:
        'File signature verification failed. This file does not match a valid JPEG, PNG, or WEBP image header and was blocked for security.',
    };
  }

  if (detectedMime !== normalizedMime) {
    return {
      ok: false,
      error: `File header (${detectedMime}) does not match declared file type (${normalizedMime}). Upload blocked for security.`,
    };
  }

  try {
    const rawDataUrl = await readFileAsDataUrl(file);
    const safeDataUrl = await compressDataUrlForFirestore(rawDataUrl, detectedMime);
    const sanitizedName = file.name.replace(/[^\w.\-\s()]/g, '_').slice(0, 80);

    return {
      ok: true,
      attachment: {
        name: sanitizedName || `attachment${ext}`,
        mimeType: detectedMime,
        sizeBytes: file.size,
        dataUrl: safeDataUrl,
        uploadedAt: new Date().toISOString(),
      },
    };
  } catch {
    return { ok: false, error: 'Could not read image preview. Please choose another image.' };
  }
}

function readLocalTickets(): SupportTicketRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_TICKETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SupportTicketRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalTickets(tickets: SupportTicketRecord[]): void {
  try {
    // Store without oversized inline blobs if quota is tight
    localStorage.setItem(LOCAL_TICKETS_STORAGE_KEY, JSON.stringify(tickets.slice(0, 120)));
  } catch {
    try {
      const slim = tickets.slice(0, 60).map((t) => ({
        ...t,
        attachment: t.attachment ? { ...t.attachment, dataUrl: '' } : null,
        messages: t.messages.map((m) => ({
          ...m,
          attachment: m.attachment ? { ...m.attachment, dataUrl: '' } : null,
        })),
      }));
      localStorage.setItem(LOCAL_TICKETS_STORAGE_KEY, JSON.stringify(slim));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
}

function readLocalThreadsMap(): Record<string, TicketThreadMessage[]> {
  try {
    const raw = localStorage.getItem(LOCAL_THREADS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalThreadsMap(map: Record<string, TicketThreadMessage[]>): void {
  try {
    localStorage.setItem(LOCAL_THREADS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function readLocalAttachmentsMap(): Record<string, TicketAttachment> {
  try {
    const raw = localStorage.getItem(LOCAL_ATTACHMENTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalAttachment(ticketId: string, attachment: TicketAttachment): void {
  try {
    const existing = readLocalAttachmentsMap();
    const keys = Object.keys(existing);
    if (keys.length > 25) {
      delete existing[keys[0]];
    }
    existing[ticketId] = attachment;
    localStorage.setItem(LOCAL_ATTACHMENTS_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // Ignore quota limits
  }
}

interface LocalTicketMeta {
  status?: SupportTicketLiveStatus;
  resolvedAt?: string;
  sellerId?: string;
  sellerIds?: string[];
  sellerName?: string;
  sellerReplyAuthorized?: boolean;
  linkedProductNames?: string[];
  assignedStaff?: string;
  assignedBy?: string;
  assignedAt?: string;
  escalationReason?: string;
  escalationLevel?: TicketEscalationLevel;
  escalatedAt?: string;
  escalatedBy?: string;
  auditLog?: TicketAuditEntry[];
  updatedAt?: string;
}

function readLocalMetaMap(): Record<string, LocalTicketMeta> {
  try {
    const raw = localStorage.getItem(LOCAL_META_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, LocalTicketMeta>) : {};
  } catch {
    return {};
  }
}

function writeLocalMetaEntry(ticketId: string, patch: LocalTicketMeta): void {
  try {
    const map = readLocalMetaMap();
    const prev = map[ticketId] || {};
    map[ticketId] = {
      ...prev,
      ...patch,
      auditLog: mergeAuditLogs(prev.auditLog || [], patch.auditLog || []),
    };
    localStorage.setItem(LOCAL_META_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota limits
  }
}

function mergeAuditLogs(
  baseLog: TicketAuditEntry[],
  extraLog: TicketAuditEntry[]
): TicketAuditEntry[] {
  const byKey = new Map<string, TicketAuditEntry>();
  for (const entry of [...baseLog, ...extraLog]) {
    if (!entry || !entry.summary?.trim()) continue;
    const key = entry.id || `${entry.action}-${entry.createdAt}-${entry.summary.slice(0, 32)}`;
    if (!byKey.has(key)) {
      byKey.set(key, entry);
    }
  }
  return Array.from(byKey.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

function extractOrderSellerMeta(order: Order): {
  sellerIds: string[];
  productNames: string[];
} {
  const sellerSet = new Set<string>();
  const productSet = new Set<string>();
  const raw = order as unknown as Record<string, unknown>;

  if (Array.isArray(order.sellerIds)) {
    for (const sid of order.sellerIds) {
      if (typeof sid === 'string' && sid.trim()) sellerSet.add(sid.trim());
      else if (typeof sid === 'number') sellerSet.add(String(sid));
    }
  }
  if (typeof raw.sellerId === 'string' && raw.sellerId.trim()) {
    sellerSet.add(raw.sellerId.trim());
  } else if (typeof raw.sellerId === 'number') {
    sellerSet.add(String(raw.sellerId));
  }
  if (typeof raw.seller_id === 'string' && raw.seller_id.trim()) {
    sellerSet.add(raw.seller_id.trim());
  } else if (typeof raw.seller_id === 'number') {
    sellerSet.add(String(raw.seller_id));
  }

  const rawItems = raw.items ?? raw.orderItems ?? raw.products;
  if (Array.isArray(rawItems)) {
    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      for (const key of ['sellerId', 'seller_id', 'vendorId']) {
        const val = rec[key];
        if (typeof val === 'string' && val.trim()) sellerSet.add(val.trim());
        else if (typeof val === 'number') sellerSet.add(String(val));
      }
      for (const nameKey of ['name', 'title', 'productName', 'product_name']) {
        const nameVal = rec[nameKey];
        if (typeof nameVal === 'string' && nameVal.trim()) {
          productSet.add(nameVal.trim());
          break;
        }
      }
    }
  }

  return {
    sellerIds: Array.from(sellerSet),
    productNames: Array.from(productSet).slice(0, 6),
  };
}

function getTicketResolutionHours(ticket: SupportTicketRecord): number | null {
  if (ticket.status !== 'Resolved' && ticket.status !== 'Closed') return null;
  const startMs = new Date(ticket.createdAt).getTime();
  const endIso = ticket.resolvedAt || ticket.repliedAt || ticket.updatedAt;
  const endMs = new Date(endIso).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return null;
  return Math.max(0.05, (endMs - startMs) / (1000 * 60 * 60));
}

function formatDurationHours(hours: number | null): string {
  if (hours === null || !Number.isFinite(hours)) return '—';
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60));
    return `${mins} min${mins === 1 ? '' : 's'}`;
  }
  if (hours < 24) {
    return `${hours.toFixed(1)} hrs`;
  }
  const days = Math.floor(hours / 24);
  const remHours = Math.round(hours % 24);
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

function escapeCsvCell(value: unknown): string {
  const raw = value == null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildTicketsCsvContent(tickets: SupportTicketRecord[]): string {
  const headers = [
    'Ticket ID',
    'Status',
    'Category',
    'Subject',
    'Source Role',
    'Customer Name',
    'Customer Email',
    'Customer Phone',
    'Order Reference',
    'Linked Seller IDs',
    'Linked Products',
    'Seller Reply Authorized',
    'Assigned Staff',
    'Escalation Level',
    'Escalation Reason',
    'Escalated At',
    'Created At',
    'Updated At',
    'Resolved At',
    'Resolution Time (Hours)',
    'Messages Count',
    'Audit Events Count',
  ];

  const rows = tickets.map((t) => {
    const resHrs = getTicketResolutionHours(t);
    const sellerIdsStr =
      t.sellerIds && t.sellerIds.length > 0
        ? t.sellerIds.join('; ')
        : t.sellerId || '';
    return [
      t.ticketId,
      t.status,
      t.category,
      t.subject,
      t.sourceRole,
      t.customerName,
      t.customerEmail,
      t.customerPhone,
      t.orderReference || (t.orderId ? `#${t.orderId}` : ''),
      sellerIdsStr,
      (t.linkedProductNames || []).join('; '),
      t.sellerReplyAuthorized === false ? 'No' : sellerIdsStr ? 'Yes' : 'N/A',
      t.assignedStaff || 'Unassigned',
      t.escalationLevel || '',
      t.escalationReason || '',
      t.escalatedAt || '',
      t.createdAt,
      t.updatedAt,
      t.resolvedAt || '',
      resHrs !== null ? resHrs.toFixed(2) : '',
      t.messages.length,
      (t.auditLog || []).length,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return `\uFEFF${[headers.map(escapeCsvCell).join(','), ...rows].join('\r\n')}`;
}

function parseFirestoreTimestamp(value: unknown, fallbackIso?: string): string {
  if (typeof value === 'string' && value.trim()) return value;
  const ts = value as { toDate?: () => Date } | null | undefined;
  if (ts && typeof ts.toDate === 'function') {
    return ts.toDate().toISOString();
  }
  return fallbackIso || new Date().toISOString();
}

function mergeTicketMessages(
  baseMessages: TicketThreadMessage[],
  extraMessages: TicketThreadMessage[]
): TicketThreadMessage[] {
  const byKey = new Map<string, TicketThreadMessage>();
  for (const msg of [...baseMessages, ...extraMessages]) {
    if (!msg || !msg.body?.trim()) continue;
    const dedupKey = msg.id || `${msg.senderRole}-${msg.createdAt}-${msg.body.slice(0, 32)}`;
    if (!byKey.has(dedupKey)) {
      byKey.set(dedupKey, msg);
    }
  }
  return Array.from(byKey.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

function parseAuditLogFromUnknown(
  raw: unknown,
  fallbackCreated: {
    docId: string;
    createdAt: string;
    actorName: string;
    actorRole: 'customer' | 'seller' | 'admin';
    actorId?: string;
    category: SupportTicketCategoryOption;
  }
): TicketAuditEntry[] {
  const parsed: TicketAuditEntry[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const summary = typeof rec.summary === 'string' ? rec.summary.trim() : '';
      if (!summary) continue;
      const actionRaw = typeof rec.action === 'string' ? rec.action : 'status_changed';
      const validAction: TicketAuditEntry['action'] =
        actionRaw === 'created' ||
        actionRaw === 'assigned' ||
        actionRaw === 'status_changed' ||
        actionRaw === 'escalated' ||
        actionRaw === 'replied' ||
        actionRaw === 'seller_linked' ||
        actionRaw === 'seller_reply_toggled'
          ? actionRaw
          : 'status_changed';
      parsed.push({
        id: typeof rec.id === 'string' ? rec.id : `aud_${fallbackCreated.docId}_${parsed.length}`,
        action: validAction,
        actorRole:
          rec.actorRole === 'admin' ||
          rec.actorRole === 'seller' ||
          rec.actorRole === 'system'
            ? rec.actorRole
            : 'customer',
        actorName:
          typeof rec.actorName === 'string' && rec.actorName.trim()
            ? rec.actorName.trim()
            : 'Smart Basket System',
        actorId: typeof rec.actorId === 'string' ? rec.actorId : undefined,
        summary,
        details: typeof rec.details === 'string' ? rec.details : undefined,
        fromValue: typeof rec.fromValue === 'string' ? rec.fromValue : undefined,
        toValue: typeof rec.toValue === 'string' ? rec.toValue : undefined,
        createdAt: parseFirestoreTimestamp(rec.createdAt, fallbackCreated.createdAt),
      });
    }
  }
  if (parsed.length === 0) {
    parsed.push({
      id: `aud_init_${fallbackCreated.docId}`,
      action: 'created',
      actorRole: fallbackCreated.actorRole,
      actorName: fallbackCreated.actorName,
      actorId: fallbackCreated.actorId,
      summary: `Ticket raised under "${fallbackCreated.category}"`,
      createdAt: fallbackCreated.createdAt,
    });
  }
  return parsed;
}

function mapFirestoreDocToTicket(
  docId: string,
  data: Record<string, unknown>,
  localThreadsMap: Record<string, TicketThreadMessage[]>,
  localAttachmentsMap: Record<string, TicketAttachment>,
  localMetaMap: Record<string, LocalTicketMeta> = {}
): SupportTicketRecord {
  const ticketId =
    typeof data.ticketNumber === 'string' && data.ticketNumber.trim()
      ? data.ticketNumber.trim()
      : typeof data.ticketId === 'string' && data.ticketId.trim()
      ? data.ticketId.trim()
      : `SB-TKT-${docId.slice(0, 6).toUpperCase()}`;

  const localMeta = localMetaMap[ticketId] || localMetaMap[docId] || {};
  const createdAt = parseFirestoreTimestamp(data.created_at ?? data.createdAt);
  const updatedAt = parseFirestoreTimestamp(data.updatedAt ?? data.repliedAt, createdAt);
  const customerName =
    typeof data.customerName === 'string' && data.customerName.trim()
      ? data.customerName.trim()
      : 'Smart Basket Customer';
  const description =
    typeof data.description === 'string' && data.description.trim()
      ? data.description.trim()
      : typeof data.message === 'string'
      ? data.message.trim()
      : '';

  const rawAttachment = data.attachment as TicketAttachment | null | undefined;
  const attachment =
    rawAttachment && rawAttachment.dataUrl
      ? rawAttachment
      : localAttachmentsMap[ticketId] || null;

  const firestoreMessages: TicketThreadMessage[] = [];
  if (Array.isArray(data.messages) && data.messages.length > 0) {
    for (const entry of data.messages) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      firestoreMessages.push({
        id: typeof item.id === 'string' ? item.id : `msg_${createdAt}_${firestoreMessages.length}`,
        senderRole:
          item.senderRole === 'admin' ||
          item.senderRole === 'seller' ||
          item.senderRole === 'system'
            ? item.senderRole
            : 'customer',
        senderName:
          typeof item.senderName === 'string' && item.senderName.trim()
            ? item.senderName.trim()
            : customerName,
        senderId: typeof item.senderId === 'string' ? item.senderId : undefined,
        targetAudience:
          item.targetAudience === 'customer' ||
          item.targetAudience === 'seller' ||
          item.targetAudience === 'all'
            ? item.targetAudience
            : undefined,
        body: typeof item.body === 'string' ? item.body : '',
        attachment: (item.attachment as TicketAttachment | null) || null,
        createdAt: parseFirestoreTimestamp(item.createdAt, createdAt),
      });
    }
  } else {
    if (description) {
      firestoreMessages.push({
        id: `init_${docId}`,
        senderRole: data.sourceRole === 'seller' ? 'seller' : 'customer',
        senderName: customerName,
        senderId: typeof data.userId === 'string' ? data.userId : undefined,
        body: description,
        attachment,
        createdAt,
      });
    }
  }

  if (typeof data.adminReply === 'string' && data.adminReply.trim()) {
    const replyText = data.adminReply.trim();
    const alreadyInThread = firestoreMessages.some(
      (m) => m.senderRole === 'admin' && m.body.trim() === replyText
    );
    if (!alreadyInThread) {
      firestoreMessages.push({
        id: `admin_reply_${docId}`,
        senderRole: 'admin',
        senderName:
          typeof data.repliedBy === 'string' && data.repliedBy.trim()
            ? data.repliedBy.trim()
            : 'Smart Basket Support',
        body: replyText,
        createdAt: parseFirestoreTimestamp(data.repliedAt, updatedAt),
      });
    }
  }

  const localThread = localThreadsMap[ticketId] || localThreadsMap[docId] || [];
  const mergedMessages = mergeTicketMessages(firestoreMessages, localThread);

  const numericOrderId =
    typeof data.orderId === 'number' && Number.isFinite(data.orderId) ? data.orderId : undefined;
  const orderReference =
    typeof data.orderReference === 'string' && data.orderReference.trim()
      ? data.orderReference.trim()
      : numericOrderId
      ? `#${numericOrderId}`
      : undefined;

  const category = normalizeCategory(data.category);
  const sourceRole: SupportModuleRole =
    data.sourceRole === 'seller' || data.sourceRole === 'admin' ? data.sourceRole : 'customer';

  const rawSellerIds = new Set<string>();
  if (typeof data.sellerId === 'string' && data.sellerId.trim()) {
    rawSellerIds.add(data.sellerId.trim());
  }
  if (Array.isArray(data.sellerIds)) {
    for (const s of data.sellerIds) {
      if (typeof s === 'string' && s.trim()) rawSellerIds.add(s.trim());
    }
  }
  if (localMeta.sellerId) rawSellerIds.add(localMeta.sellerId);
  if (Array.isArray(localMeta.sellerIds)) {
    for (const s of localMeta.sellerIds) {
      if (s.trim()) rawSellerIds.add(s.trim());
    }
  }
  const mergedSellerIds = Array.from(rawSellerIds);

  const rawProductNames = Array.isArray(data.linkedProductNames)
    ? data.linkedProductNames.filter((x): x is string => typeof x === 'string' && Boolean(x.trim()))
    : [];
  const mergedProductNames =
    rawProductNames.length > 0 ? rawProductNames : localMeta.linkedProductNames;

  const firestoreAudit = parseAuditLogFromUnknown(data.auditLog, {
    docId,
    createdAt,
    actorName: customerName,
    actorRole: sourceRole,
    actorId: typeof data.userId === 'string' ? data.userId : undefined,
    category,
  });
  const mergedAudit = mergeAuditLogs(firestoreAudit, localMeta.auditLog || []);

  const firestoreStatus = normalizeLiveStatus(data.displayStatus, data.status);
  const localMetaNewer =
    Boolean(localMeta.updatedAt) &&
    new Date(localMeta.updatedAt!).getTime() > new Date(updatedAt).getTime();

  const resolvedStatus =
    localMetaNewer && localMeta.status ? localMeta.status : firestoreStatus;

  const rawEscalationLevel = data.escalationLevel ?? localMeta.escalationLevel;
  const escalationLevel: TicketEscalationLevel | undefined =
    rawEscalationLevel === 'Tier 2 Specialist' ||
    rawEscalationLevel === 'Senior Operations' ||
    rawEscalationLevel === 'Trust & Safety' ||
    rawEscalationLevel === 'Executive Desk'
      ? rawEscalationLevel
      : undefined;

  const finalUpdatedAt = [
    updatedAt,
    localMeta.updatedAt || '',
    mergedMessages.length > 0 ? mergedMessages[mergedMessages.length - 1].createdAt : '',
  ]
    .filter(Boolean)
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] || updatedAt;

  return {
    id: docId,
    docId,
    ticketId,
    userId: typeof data.userId === 'string' ? data.userId : '',
    customerName,
    customerEmail: typeof data.customerEmail === 'string' ? data.customerEmail : '',
    customerPhone: typeof data.customerPhone === 'string' ? data.customerPhone : '',
    sourceRole,
    category,
    subject:
      typeof data.subject === 'string' && data.subject.trim()
        ? data.subject.trim()
        : category,
    description,
    orderId: numericOrderId,
    orderReference,
    status: resolvedStatus,
    attachment,
    messages: mergedMessages,
    adminReply: typeof data.adminReply === 'string' ? data.adminReply : undefined,
    repliedBy: typeof data.repliedBy === 'string' ? data.repliedBy : undefined,
    repliedAt: typeof data.repliedAt === 'string' ? data.repliedAt : undefined,
    resolvedAt:
      typeof data.resolvedAt === 'string'
        ? data.resolvedAt
        : localMeta.resolvedAt,
    sellerId: mergedSellerIds[0],
    sellerIds: mergedSellerIds.length > 0 ? mergedSellerIds : undefined,
    sellerName:
      typeof data.sellerName === 'string' && data.sellerName.trim()
        ? data.sellerName.trim()
        : localMeta.sellerName,
    sellerReplyAuthorized:
      typeof data.sellerReplyAuthorized === 'boolean'
        ? data.sellerReplyAuthorized
        : typeof localMeta.sellerReplyAuthorized === 'boolean'
        ? localMeta.sellerReplyAuthorized
        : true,
    linkedProductNames: mergedProductNames,
    assignedStaff:
      typeof data.assignedStaff === 'string' && data.assignedStaff.trim()
        ? data.assignedStaff.trim()
        : localMeta.assignedStaff,
    assignedBy:
      typeof data.assignedBy === 'string' ? data.assignedBy : localMeta.assignedBy,
    assignedAt:
      typeof data.assignedAt === 'string' ? data.assignedAt : localMeta.assignedAt,
    escalationReason:
      typeof data.escalationReason === 'string' && data.escalationReason.trim()
        ? data.escalationReason.trim()
        : localMeta.escalationReason,
    escalationLevel,
    escalatedAt:
      typeof data.escalatedAt === 'string' ? data.escalatedAt : localMeta.escalatedAt,
    escalatedBy:
      typeof data.escalatedBy === 'string' ? data.escalatedBy : localMeta.escalatedBy,
    auditLog: mergedAudit,
    createdAt,
    updatedAt: finalUpdatedAt,
    syncedToFirestore: true,
  };
}

export const SupportTicketModule: React.FC<SupportTicketModuleProps> = ({
  role,
  currentUser,
  orders = [],
  storeSettings,
  isVerifiedAdmin = false,
  adminName,
  onRequireLogin,
  onNotify,
  isModal = false,
  open = true,
  onClose,
}) => {
  // Active customer/seller isolation ID
  const activeActorId = useMemo(() => {
    const firebaseUid = auth.currentUser?.uid?.trim();
    if (firebaseUid) return firebaseUid;
    if (currentUser?.uid?.trim()) return currentUser.uid.trim();
    if (currentUser?.docId?.trim()) return currentUser.docId.trim();
    if (currentUser?.id != null) return String(currentUser.id);
    return '';
  }, [currentUser?.uid, currentUser?.docId, currentUser?.id]);

  // All verified identifiers belonging to the currently signed-in seller
  const sellerIdentitySet = useMemo(() => {
    const set = new Set<string>();
    const candidates = [
      auth.currentUser?.uid,
      currentUser?.uid,
      currentUser?.docId,
      currentUser?.id != null ? String(currentUser.id) : '',
    ];
    for (const c of candidates) {
      if (typeof c === 'string' && c.trim()) {
        set.add(c.trim());
      }
    }
    return set;
  }, [currentUser?.uid, currentUser?.docId, currentUser?.id]);

  const isAdminActor = role === 'admin' && isVerifiedAdmin;
  const isSellerActor = role === 'seller';

  // Navigation Tabs inside module (Customer keeps 'faq' default; Seller & Admin land directly on ticket management)
  const defaultTab: 'faq' | 'create' | 'tracker' | 'summary' =
    role === 'admin' || role === 'seller' ? 'tracker' : 'faq';
  const [activeTab, setActiveTab] = useState<'faq' | 'create' | 'tracker' | 'summary'>(defaultTab);
  const [sectionExpanded, setSectionExpanded] = useState<boolean>(isModal);

  // FAQ State
  const [faqQuery, setFaqQuery] = useState('');
  const [faqCategory, setFaqCategory] = useState<FaqCategoryKey>('All');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(SMART_BASKET_FAQS[0].id);
  const [helpfulFaqs, setHelpfulFaqs] = useState<Record<string, boolean>>({});

  // Ticket State (Firestore + Resilient Local Isolation)
  const [firestoreTickets, setFirestoreTickets] = useState<SupportTicketRecord[]>([]);
  const [localTickets, setLocalTickets] = useState<SupportTicketRecord[]>(() => readLocalTickets());
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);

  // Create Ticket Form State
  const [draftTicketId, setDraftTicketId] = useState<string>(() =>
    generateUniqueTicketId(new Set())
  );
  const [category, setCategory] = useState<SupportTicketCategoryOption>('Order issue');
  const [selectedOrderKey, setSelectedOrderKey] = useState<string>('');
  const [manualOrderRef, setManualOrderRef] = useState<string>('');
  const [subject, setSubject] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [attachment, setAttachment] = useState<TicketAttachment | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [validatingFile, setValidatingFile] = useState(false);
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{
    ticketId: string;
    recordId: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Tracker, Filtering & Thread State
  const [trackerViewFilter, setTrackerViewFilter] = useState<
    'all' | 'active' | 'escalated' | 'unassigned' | 'history'
  >('all');
  const [statusFilter, setStatusFilter] = useState<'All' | SupportTicketLiveStatus>('All');
  const [categoryFilter, setCategoryFilter] = useState<'All' | SupportTicketCategoryOption>('All');
  const [staffFilter, setStaffFilter] = useState<string>('All');
  const [trackerSearch, setTrackerSearch] = useState('');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [detailSubTab, setDetailSubTab] = useState<'thread' | 'audit'>('thread');
  const [replyText, setReplyText] = useState('');
  const [adminReplyAudience, setAdminReplyAudience] = useState<AdminReplyAudience>('customer');
  const [replyAttachment, setReplyAttachment] = useState<TicketAttachment | null>(null);
  const [replyAttachmentError, setReplyAttachmentError] = useState<string | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [copiedTicketId, setCopiedTicketId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{
    src: string;
    name: string;
  } | null>(null);
  const replyFileInputRef = useRef<HTMLInputElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  // Admin Staff Assignment, Seller Linking & Escalation Controls State
  const [assignStaffValue, setAssignStaffValue] = useState<string>('');
  const [customStaffName, setCustomStaffName] = useState<string>('');
  const [assigningStaff, setAssigningStaff] = useState<boolean>(false);
  const [showEscalateForm, setShowEscalateForm] = useState<boolean>(false);
  const [escalationLevel, setEscalationLevel] =
    useState<TicketEscalationLevel>('Tier 2 Specialist');
  const [escalationReason, setEscalationReason] = useState<string>('');
  const [escalationAssignTo, setEscalationAssignTo] = useState<string>('Senior Escalations Desk');
  const [escalatingTicket, setEscalatingTicket] = useState<boolean>(false);
  const [sellerLinkInput, setSellerLinkInput] = useState<string>('');
  const [linkingSeller, setLinkingSeller] = useState<boolean>(false);

  // Lock body scroll in modal mode
  useEffect(() => {
    if (!isModal || !open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxImage) setLightboxImage(null);
        else onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isModal, open, onClose, lightboxImage]);

  // Index orders -> sellerIds & product names so complaints linked by orderId automatically resolve their seller & products
  const orderSellerIndex = useMemo(() => {
    const byOrderId = new Map<number, { sellerIds: string[]; productNames: string[] }>();
    const byOrderRef = new Map<string, { sellerIds: string[]; productNames: string[] }>();
    const sellerOrderIds = new Set<number>();
    const sellerOrderRefs = new Set<string>();

    for (const ord of orders || []) {
      const meta = extractOrderSellerMeta(ord);
      if (typeof ord.id === 'number') {
        byOrderId.set(ord.id, meta);
        byOrderRef.set(`#${ord.id}`.toLowerCase(), meta);
      }
      if (ord.orderNumber && ord.orderNumber.trim()) {
        byOrderRef.set(ord.orderNumber.trim().toLowerCase(), meta);
      }
      if (
        isSellerActor &&
        sellerIdentitySet.size > 0 &&
        meta.sellerIds.some((sid) => sellerIdentitySet.has(sid))
      ) {
        if (typeof ord.id === 'number') {
          sellerOrderIds.add(ord.id);
          sellerOrderRefs.add(`#${ord.id}`.toLowerCase());
        }
        if (ord.orderNumber && ord.orderNumber.trim()) {
          sellerOrderRefs.add(ord.orderNumber.trim().toLowerCase());
        }
      }
    }

    return { byOrderId, byOrderRef, sellerOrderIds, sellerOrderRefs };
  }, [orders, isSellerActor, sellerIdentitySet]);

  // Helper: check whether a ticket is an order-related complaint assigned/linked to the signed-in Seller ID
  const isTicketAssignedToCurrentSeller = useCallback(
    (ticket: SupportTicketRecord): boolean => {
      if (!isSellerActor || sellerIdentitySet.size === 0) return false;

      const directSellerMatch =
        (Boolean(ticket.sellerId) && sellerIdentitySet.has(ticket.sellerId!)) ||
        (Array.isArray(ticket.sellerIds) &&
          ticket.sellerIds.some((sid) => sellerIdentitySet.has(sid)));

      const orderMatch =
        (ticket.orderId != null && orderSellerIndex.sellerOrderIds.has(ticket.orderId)) ||
        (Boolean(ticket.orderReference) &&
          orderSellerIndex.sellerOrderRefs.has(ticket.orderReference!.trim().toLowerCase()));

      if (!directSellerMatch && !orderMatch) return false;

      // Enforce order-related complaints assigned/linked to seller products
      const isOrderComplaint =
        ORDER_RELATED_CATEGORIES.has(ticket.category) ||
        Boolean(ticket.orderId || ticket.orderReference) ||
        directSellerMatch;

      return isOrderComplaint;
    },
    [isSellerActor, sellerIdentitySet, orderSellerIndex]
  );

  // Real-time Firestore Subscription:
  // - Verified Admin: all support_tickets
  // - Seller: strictly isolated by sellerId / sellerIds array-contains (graceful fallback if rules restrict)
  // - Customer: strictly isolated by userId
  useEffect(() => {
    if (isModal && !open) return;
    if (!isModal && !sectionExpanded) return;
    if (role === 'admin' && !isVerifiedAdmin) {
      setFirestoreTickets([]);
      setLoadingTickets(false);
      return;
    }
    if (role === 'seller' && !currentUser) {
      setFirestoreTickets([]);
      setLoadingTickets(false);
      return;
    }

    if (!isAdminActor && !activeActorId) {
      setFirestoreTickets([]);
      setLoadingTickets(false);
      return;
    }

    setLoadingTickets(true);
    setSyncWarning(null);

    const ticketsRef = collection(db, 'support_tickets');

    if (isSellerActor) {
      const sellerDocsById = new Map<string, SupportTicketRecord>();
      const unsubscribes: Array<() => void> = [];
      let completedQueries = 0;

      const flushSellerDocs = () => {
        const sorted = Array.from(sellerDocsById.values()).sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
        setFirestoreTickets(sorted);
        setLoadingTickets(false);
      };

      const sellerQueryTargets = Array.from(sellerIdentitySet).slice(0, 2);
      const queriesToRun = sellerQueryTargets.flatMap((sid) => [
        query(ticketsRef, where('sellerId', '==', sid)),
        query(ticketsRef, where('sellerIds', 'array-contains', sid)),
      ]);

      if (queriesToRun.length === 0) {
        setFirestoreTickets([]);
        setLoadingTickets(false);
        return;
      }

      for (const sq of queriesToRun) {
        const unsub = onSnapshot(
          sq,
          (snapshot) => {
            const localThreads = readLocalThreadsMap();
            const localAttachments = readLocalAttachmentsMap();
            const localMeta = readLocalMetaMap();
            for (const snap of snapshot.docs) {
              const mapped = mapFirestoreDocToTicket(
                snap.id,
                snap.data() as Record<string, unknown>,
                localThreads,
                localAttachments,
                localMeta
              );
              sellerDocsById.set(snap.id, mapped);
            }
            completedQueries += 1;
            flushSellerDocs();
          },
          () => {
            completedQueries += 1;
            if (completedQueries >= queriesToRun.length) {
              setLoadingTickets(false);
            }
          }
        );
        unsubscribes.push(unsub);
      }

      return () => {
        for (const u of unsubscribes) u();
      };
    }

    const q = isAdminActor
      ? query(ticketsRef)
      : query(ticketsRef, where('userId', '==', activeActorId));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const localThreads = readLocalThreadsMap();
        const localAttachments = readLocalAttachmentsMap();
        const localMeta = readLocalMetaMap();
        const mapped = snapshot.docs
          .map((snap) =>
            mapFirestoreDocToTicket(
              snap.id,
              snap.data() as Record<string, unknown>,
              localThreads,
              localAttachments,
              localMeta
            )
          )
          .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

        setFirestoreTickets(mapped);
        setLoadingTickets(false);
        setSyncWarning(null);
      },
      (err) => {
        setLoadingTickets(false);
        setSyncWarning(getFirestoreErrorMessage(err));
      }
    );

    return () => unsubscribe();
  }, [role, isVerifiedAdmin, currentUser, isModal, open, sectionExpanded, isAdminActor, isSellerActor, activeActorId, sellerIdentitySet]);

  // Strict Role-Based Isolation:
  // - Admin: all support tickets enriched with order seller/product metadata
  // - Seller: strictly isolated by seller ID to order-related complaints assigned/linked to their products
  // - Customer: strictly isolated by customer userId
  const visibleTickets = useMemo<SupportTicketRecord[]>(() => {
    const localThreads = readLocalThreadsMap();
    const localAttachments = readLocalAttachmentsMap();
    const localMetaMap = readLocalMetaMap();

    const enrichTicket = (ticket: SupportTicketRecord): SupportTicketRecord => {
      const meta = localMetaMap[ticket.ticketId] || (ticket.docId ? localMetaMap[ticket.docId] : undefined);
      const orderMeta =
        (ticket.orderId != null ? orderSellerIndex.byOrderId.get(ticket.orderId) : undefined) ||
        (ticket.orderReference
          ? orderSellerIndex.byOrderRef.get(ticket.orderReference.trim().toLowerCase())
          : undefined);

      const mergedSellerIds = Array.from(
        new Set([
          ...(ticket.sellerId ? [ticket.sellerId] : []),
          ...(ticket.sellerIds || []),
          ...(meta?.sellerId ? [meta.sellerId] : []),
          ...(meta?.sellerIds || []),
          ...(orderMeta?.sellerIds || []),
        ])
      );

      const mergedProducts =
        ticket.linkedProductNames && ticket.linkedProductNames.length > 0
          ? ticket.linkedProductNames
          : meta?.linkedProductNames && meta.linkedProductNames.length > 0
          ? meta.linkedProductNames
          : orderMeta?.productNames;

      const baseAudit: TicketAuditEntry[] =
        ticket.auditLog && ticket.auditLog.length > 0
          ? ticket.auditLog
          : [
              {
                id: `aud_init_${ticket.ticketId}`,
                action: 'created',
                actorRole: ticket.sourceRole,
                actorName: ticket.customerName,
                actorId: ticket.userId || undefined,
                summary: `Ticket raised under "${ticket.category}"`,
                createdAt: ticket.createdAt,
              },
            ];

      const mergedAudit = mergeAuditLogs(baseAudit, meta?.auditLog || []);
      const metaIsNewer =
        Boolean(meta?.updatedAt) &&
        new Date(meta!.updatedAt!).getTime() > new Date(ticket.updatedAt).getTime();

      return {
        ...ticket,
        status: metaIsNewer && meta?.status ? meta.status : ticket.status,
        resolvedAt: ticket.resolvedAt || meta?.resolvedAt,
        sellerId: mergedSellerIds[0],
        sellerIds: mergedSellerIds.length > 0 ? mergedSellerIds : undefined,
        sellerName: ticket.sellerName || meta?.sellerName,
        sellerReplyAuthorized:
          typeof meta?.sellerReplyAuthorized === 'boolean' && metaIsNewer
            ? meta.sellerReplyAuthorized
            : typeof ticket.sellerReplyAuthorized === 'boolean'
            ? ticket.sellerReplyAuthorized
            : typeof meta?.sellerReplyAuthorized === 'boolean'
            ? meta.sellerReplyAuthorized
            : true,
        linkedProductNames: mergedProducts,
        assignedStaff:
          metaIsNewer && meta?.assignedStaff !== undefined
            ? meta.assignedStaff
            : ticket.assignedStaff || meta?.assignedStaff,
        assignedBy: ticket.assignedBy || meta?.assignedBy,
        assignedAt: ticket.assignedAt || meta?.assignedAt,
        escalationLevel:
          metaIsNewer && meta?.escalationLevel
            ? meta.escalationLevel
            : ticket.escalationLevel || meta?.escalationLevel,
        escalationReason:
          metaIsNewer && meta?.escalationReason
            ? meta.escalationReason
            : ticket.escalationReason || meta?.escalationReason,
        escalatedAt: ticket.escalatedAt || meta?.escalatedAt,
        escalatedBy: ticket.escalatedBy || meta?.escalatedBy,
        auditLog: mergedAudit,
        updatedAt: metaIsNewer && meta?.updatedAt ? meta.updatedAt : ticket.updatedAt,
      };
    };

    const byTicketKey = new Map<string, SupportTicketRecord>();

    const shouldIncludeTicket = (ticket: SupportTicketRecord): boolean => {
      if (isAdminActor) return true;
      if (isSellerActor) {
        return isTicketAssignedToCurrentSeller(ticket);
      }
      if (!activeActorId) return false;
      // Strictly isolate by customer ID in customer view
      return ticket.userId === activeActorId;
    };

    for (const ft of firestoreTickets) {
      const enriched = enrichTicket(ft);
      if (!shouldIncludeTicket(enriched)) continue;
      byTicketKey.set(enriched.ticketId, enriched);
    }

    for (const lt of localTickets) {
      const enriched = enrichTicket(lt);
      if (!shouldIncludeTicket(enriched)) continue;
      const existing = byTicketKey.get(enriched.ticketId);
      if (existing) {
        const mergedMessages = mergeTicketMessages(existing.messages, [
          ...enriched.messages,
          ...(localThreads[enriched.ticketId] || []),
        ]);
        const mergedAudit = mergeAuditLogs(existing.auditLog || [], enriched.auditLog || []);
        const latestLocalUpdated =
          new Date(enriched.updatedAt).getTime() > new Date(existing.updatedAt).getTime();
        byTicketKey.set(enriched.ticketId, {
          ...existing,
          status: latestLocalUpdated ? enriched.status : existing.status,
          resolvedAt: existing.resolvedAt || enriched.resolvedAt,
          assignedStaff: latestLocalUpdated
            ? enriched.assignedStaff ?? existing.assignedStaff
            : existing.assignedStaff ?? enriched.assignedStaff,
          assignedBy: existing.assignedBy || enriched.assignedBy,
          assignedAt: existing.assignedAt || enriched.assignedAt,
          escalationLevel: existing.escalationLevel || enriched.escalationLevel,
          escalationReason: existing.escalationReason || enriched.escalationReason,
          escalatedAt: existing.escalatedAt || enriched.escalatedAt,
          escalatedBy: existing.escalatedBy || enriched.escalatedBy,
          sellerId: existing.sellerId || enriched.sellerId,
          sellerIds:
            existing.sellerIds || enriched.sellerIds
              ? Array.from(
                  new Set([...(existing.sellerIds || []), ...(enriched.sellerIds || [])])
                )
              : undefined,
          sellerReplyAuthorized: latestLocalUpdated
            ? enriched.sellerReplyAuthorized
            : existing.sellerReplyAuthorized,
          linkedProductNames: existing.linkedProductNames || enriched.linkedProductNames,
          attachment:
            existing.attachment || enriched.attachment || localAttachments[enriched.ticketId] || null,
          messages: mergedMessages,
          auditLog: mergedAudit,
          updatedAt: latestLocalUpdated ? enriched.updatedAt : existing.updatedAt,
        });
      } else {
        const extraThread = localThreads[enriched.ticketId] || [];
        byTicketKey.set(enriched.ticketId, {
          ...enriched,
          attachment: enriched.attachment || localAttachments[enriched.ticketId] || null,
          messages: mergeTicketMessages(enriched.messages, extraThread),
        });
      }
    }

    return Array.from(byTicketKey.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }, [
    firestoreTickets,
    localTickets,
    isAdminActor,
    isSellerActor,
    activeActorId,
    isTicketAssignedToCurrentSeller,
    orderSellerIndex,
  ]);

  // Keep auto-generated Ticket ID strictly unique against known tickets
  useEffect(() => {
    const existingSet = new Set(visibleTickets.map((t) => t.ticketId));
    if (existingSet.has(draftTicketId)) {
      setDraftTicketId(generateUniqueTicketId(existingSet));
    }
  }, [visibleTickets, draftTicketId]);

  // Filter Orders belonging to the current actor for the optional Order ID dropdown
  const selectableOrders = useMemo(() => {
    if (!orders || orders.length === 0) return [];
    if (role === 'admin') return orders.slice(0, 40);
    if (!activeActorId && !currentUser) return [];
    return orders
      .filter((ord) => {
        if (role === 'customer') {
          if (ord.userId && activeActorId && ord.userId === activeActorId) return true;
          if (currentUser?.id && ord.user_id === currentUser.id) return true;
          if (
            currentUser?.email &&
            (ord.email?.toLowerCase() === currentUser.email.toLowerCase() ||
              ord.customerEmail?.toLowerCase() === currentUser.email.toLowerCase())
          ) {
            return true;
          }
          return false;
        }
        // Seller orders
        const meta = extractOrderSellerMeta(ord);
        return meta.sellerIds.some((sid) => sellerIdentitySet.has(sid));
      })
      .slice(0, 30);
  }, [orders, role, activeActorId, currentUser, sellerIdentitySet]);

  // Filtered FAQs
  const filteredFaqs = useMemo(() => {
    const q = faqQuery.trim().toLowerCase();
    return SMART_BASKET_FAQS.filter((item) => {
      if (faqCategory !== 'All' && item.category !== faqCategory) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [faqQuery, faqCategory]);

  // Tracker counts & summary metrics
  const ticketStats = useMemo(() => {
    const counts: Record<SupportTicketLiveStatus, number> = {
      Open: 0,
      'In Progress': 0,
      Escalated: 0,
      Resolved: 0,
      Closed: 0,
    };
    let unassigned = 0;
    for (const t of visibleTickets) {
      counts[t.status] = (counts[t.status] || 0) + 1;
      if (!t.assignedStaff && ACTIVE_STATUSES.includes(t.status)) {
        unassigned += 1;
      }
    }
    return {
      total: visibleTickets.length,
      active: counts.Open + counts['In Progress'] + counts.Escalated,
      history: counts.Resolved + counts.Closed,
      unassigned,
      counts,
    };
  }, [visibleTickets]);

  // Known assigned staff options for Admin filter dropdown
  const availableStaffFilterOptions = useMemo(() => {
    const names = new Set<string>(SUPPORT_STAFF_ROSTER.map((s) => s.name));
    if (adminName?.trim()) names.add(adminName.trim());
    for (const t of visibleTickets) {
      if (t.assignedStaff?.trim()) names.add(t.assignedStaff.trim());
    }
    return Array.from(names);
  }, [visibleTickets, adminName]);

  // Admin Support Performance Summary analytics
  const performanceSummary = useMemo(() => {
    const total = visibleTickets.length;
    const openCount = ticketStats.counts.Open;
    const inProgressCount = ticketStats.counts['In Progress'];
    const escalatedCount = ticketStats.counts.Escalated;
    const resolvedOnlyCount = ticketStats.counts.Resolved;
    const closedOnlyCount = ticketStats.counts.Closed;
    const totalResolved = resolvedOnlyCount + closedOnlyCount;
    const totalActive = openCount + inProgressCount + escalatedCount;

    const allResolutionDurations: number[] = [];
    for (const t of visibleTickets) {
      const hrs = getTicketResolutionHours(t);
      if (hrs !== null) allResolutionDurations.push(hrs);
    }
    const overallAvgResolutionHours =
      allResolutionDurations.length > 0
        ? allResolutionDurations.reduce((acc, v) => acc + v, 0) / allResolutionDurations.length
        : null;

    const byCategory = TICKET_CATEGORIES.map(({ value: cat }) => {
      const catTickets = visibleTickets.filter((t) => t.category === cat);
      const catOpen = catTickets.filter((t) => t.status === 'Open').length;
      const catInProgress = catTickets.filter((t) => t.status === 'In Progress').length;
      const catEscalated = catTickets.filter((t) => t.status === 'Escalated').length;
      const catResolved = catTickets.filter(
        (t) => t.status === 'Resolved' || t.status === 'Closed'
      ).length;
      const durations = catTickets
        .map((t) => getTicketResolutionHours(t))
        .filter((h): h is number => h !== null);
      const avgResolutionHours =
        durations.length > 0
          ? durations.reduce((acc, v) => acc + v, 0) / durations.length
          : null;
      const resolutionRatePct =
        catTickets.length > 0 ? Math.round((catResolved / catTickets.length) * 100) : 0;

      return {
        category: cat,
        total: catTickets.length,
        open: catOpen,
        inProgress: catInProgress,
        escalated: catEscalated,
        resolved: catResolved,
        resolutionRatePct,
        avgResolutionHours,
        timedCount: durations.length,
      };
    });

    const maxCategoryAvgHours = byCategory.reduce(
      (max, row) => (row.avgResolutionHours && row.avgResolutionHours > max ? row.avgResolutionHours : max),
      0
    );

    const staffBuckets = new Map<
      string,
      {
        staff: string;
        total: number;
        active: number;
        escalated: number;
        resolved: number;
        durations: number[];
      }
    >();
    for (const t of visibleTickets) {
      const key = t.assignedStaff?.trim() || 'Unassigned';
      const bucket = staffBuckets.get(key) || {
        staff: key,
        total: 0,
        active: 0,
        escalated: 0,
        resolved: 0,
        durations: [],
      };
      bucket.total += 1;
      if (ACTIVE_STATUSES.includes(t.status)) bucket.active += 1;
      if (t.status === 'Escalated') bucket.escalated += 1;
      if (HISTORY_STATUSES.includes(t.status)) {
        bucket.resolved += 1;
        const hrs = getTicketResolutionHours(t);
        if (hrs !== null) bucket.durations.push(hrs);
      }
      staffBuckets.set(key, bucket);
    }

    const byStaff = Array.from(staffBuckets.values())
      .map((b) => ({
        staff: b.staff,
        total: b.total,
        active: b.active,
        escalated: b.escalated,
        resolved: b.resolved,
        avgResolutionHours:
          b.durations.length > 0
            ? b.durations.reduce((acc, v) => acc + v, 0) / b.durations.length
            : null,
      }))
      .sort((a, b) => {
        if (a.staff === 'Unassigned') return 1;
        if (b.staff === 'Unassigned') return -1;
        return b.total - a.total;
      });

    return {
      total,
      openCount,
      inProgressCount,
      totalActive,
      escalatedCount,
      resolvedOnlyCount,
      closedOnlyCount,
      totalResolved,
      unassignedCount: ticketStats.unassigned,
      resolutionRatePct: total > 0 ? Math.round((totalResolved / total) * 100) : 0,
      escalationRatePct: total > 0 ? Math.round((escalatedCount / total) * 100) : 0,
      overallAvgResolutionHours,
      byCategory,
      maxCategoryAvgHours,
      byStaff,
    };
  }, [visibleTickets, ticketStats]);

  const filteredTickets = useMemo(() => {
    const q = trackerSearch.trim().toLowerCase();
    return visibleTickets.filter((t) => {
      if (trackerViewFilter === 'active' && !ACTIVE_STATUSES.includes(t.status)) return false;
      if (trackerViewFilter === 'escalated' && t.status !== 'Escalated') return false;
      if (
        trackerViewFilter === 'unassigned' &&
        (Boolean(t.assignedStaff) || !ACTIVE_STATUSES.includes(t.status))
      ) {
        return false;
      }
      if (trackerViewFilter === 'history' && !HISTORY_STATUSES.includes(t.status)) return false;
      if (statusFilter !== 'All' && t.status !== statusFilter) return false;
      if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
      if (isAdminActor && staffFilter !== 'All') {
        if (staffFilter === 'Unassigned' && t.assignedStaff) return false;
        if (staffFilter !== 'Unassigned' && t.assignedStaff !== staffFilter) return false;
      }
      if (!q) return true;
      return (
        t.ticketId.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        (t.orderReference || '').toLowerCase().includes(q) ||
        (t.orderId ? String(t.orderId).includes(q) : false) ||
        (t.linkedProductNames || []).some((p) => p.toLowerCase().includes(q)) ||
        (isAdminActor &&
          (t.customerName.toLowerCase().includes(q) ||
            t.customerEmail.toLowerCase().includes(q) ||
            (t.assignedStaff || '').toLowerCase().includes(q) ||
            (t.sellerId || '').toLowerCase().includes(q) ||
            (t.sellerIds || []).some((sid) => sid.toLowerCase().includes(q))))
      );
    });
  }, [
    visibleTickets,
    trackerViewFilter,
    statusFilter,
    categoryFilter,
    staffFilter,
    trackerSearch,
    isAdminActor,
  ]);

  const selectedTicket = useMemo(() => {
    if (!selectedTicketId) return null;
    return (
      visibleTickets.find(
        (t) => t.ticketId === selectedTicketId || t.id === selectedTicketId
      ) || null
    );
  }, [visibleTickets, selectedTicketId]);

  // Sync admin assignment/escalation draft fields when switching selected ticket
  useEffect(() => {
    if (!selectedTicket) return;
    setAssignStaffValue(selectedTicket.assignedStaff || '');
    setCustomStaffName('');
    setSellerLinkInput('');
    setShowEscalateForm(false);
    setEscalationReason(selectedTicket.escalationReason || '');
    setEscalationLevel(selectedTicket.escalationLevel || 'Tier 2 Specialist');
  }, [selectedTicket?.ticketId]);

  // Related complaint history for the selected ticket (same customer or same order) — Admin audit view
  const relatedComplaintHistory = useMemo(() => {
    if (!selectedTicket || !isAdminActor) return [];
    return visibleTickets
      .filter((t) => {
        if (t.ticketId === selectedTicket.ticketId) return false;
        const sameUser = Boolean(selectedTicket.userId && t.userId === selectedTicket.userId);
        const sameEmail = Boolean(
          selectedTicket.customerEmail &&
            t.customerEmail &&
            t.customerEmail.toLowerCase() === selectedTicket.customerEmail.toLowerCase()
        );
        const sameOrder = Boolean(
          (selectedTicket.orderId != null && t.orderId === selectedTicket.orderId) ||
            (selectedTicket.orderReference &&
              t.orderReference &&
              t.orderReference.toLowerCase() === selectedTicket.orderReference.toLowerCase())
        );
        return sameUser || sameEmail || sameOrder;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [selectedTicket, visibleTickets, isAdminActor]);

  // Seller authorization check for replying on a ticket
  const isSellerAuthorizedToReply = useCallback(
    (ticket: SupportTicketRecord | null): boolean => {
      if (!ticket || !isSellerActor) return false;
      if (!isTicketAssignedToCurrentSeller(ticket)) return false;
      if (ticket.sellerReplyAuthorized === false) return false;
      if (ticket.status === 'Closed' || ticket.status === 'Resolved') return false;
      return true;
    },
    [isSellerActor, isTicketAssignedToCurrentSeller]
  );

  // Unified local + Firestore mutation persister
  const persistTicketUpdate = useCallback(
    async (
      updatedTicket: SupportTicketRecord,
      metaPatch: LocalTicketMeta,
      firestorePatch?: Record<string, unknown>
    ) => {
      const threadsMap = readLocalThreadsMap();
      threadsMap[updatedTicket.ticketId] = updatedTicket.messages;
      writeLocalThreadsMap(threadsMap);

      writeLocalMetaEntry(updatedTicket.ticketId, {
        ...metaPatch,
        auditLog: updatedTicket.auditLog,
        updatedAt: updatedTicket.updatedAt,
      });

      const nextLocalList = [
        updatedTicket,
        ...readLocalTickets().filter((t) => t.ticketId !== updatedTicket.ticketId),
      ];
      writeLocalTickets(nextLocalList);
      setLocalTickets(nextLocalList);

      if (updatedTicket.docId && auth.currentUser && firestorePatch) {
        try {
          await updateDoc(doc(db, 'support_tickets', updatedTicket.docId), firestorePatch);
        } catch (err) {
          if (isAdminActor) {
            onNotify?.(getFirestoreErrorMessage(err), 'info');
          }
        }
      }
    },
    [isAdminActor, onNotify]
  );

  const handleCopyTicketId = useCallback(
    (code: string) => {
      navigator.clipboard?.writeText(code).catch(() => {});
      setCopiedTicketId(code);
      onNotify?.(`Copied Ticket ID ${code}`, 'info');
      window.setTimeout(() => {
        setCopiedTicketId((prev) => (prev === code ? null : prev));
      }, 2000);
    },
    [onNotify]
  );

  // Secure Image Handler for Create Form
  const handleSelectAttachmentFile = useCallback(async (file: File | null) => {
    setAttachmentError(null);
    if (!file) return;
    setValidatingFile(true);
    const result = await validateAndPrepareImageAttachment(file);
    setValidatingFile(false);
    if (result.ok === false) {
      setAttachment(null);
      setAttachmentError(result.error);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setAttachment(result.attachment);
  }, []);

  // Secure Image Handler for Thread Reply (Customer, Seller proof image, Admin)
  const handleSelectReplyAttachmentFile = useCallback(async (file: File | null) => {
    setReplyAttachmentError(null);
    if (!file) return;
    const result = await validateAndPrepareImageAttachment(file);
    if (result.ok === false) {
      setReplyAttachment(null);
      setReplyAttachmentError(result.error);
      if (replyFileInputRef.current) replyFileInputRef.current.value = '';
      return;
    }
    setReplyAttachment(result.attachment);
  }, []);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!activeActorId || !currentUser) {
      setFormError('Please sign in to your Smart Basket account to submit a support ticket.');
      return;
    }

    const cleanDescription = description.trim();
    if (cleanDescription.length < 10) {
      setFormError('Please describe your issue in at least 10 characters so our team can help quickly.');
      return;
    }
    if (cleanDescription.length > 1500) {
      setFormError('Description must be 1,500 characters or fewer.');
      return;
    }

    if (attachmentError) {
      setFormError('Please resolve or remove the invalid attachment before submitting.');
      return;
    }

    const existingIds = new Set(visibleTickets.map((t) => t.ticketId));
    const finalTicketId = existingIds.has(draftTicketId)
      ? generateUniqueTicketId(existingIds)
      : draftTicketId;

    // Resolve optional Order ID reference & linked seller/product metadata
    const matchedOrder = selectedOrderKey
      ? selectableOrders.find((o) => String(o.id) === selectedOrderKey)
      : undefined;
    const cleanManualOrderRef = manualOrderRef.trim();
    const resolvedOrderRef = matchedOrder
      ? matchedOrder.orderNumber || `#${matchedOrder.id}`
      : cleanManualOrderRef || undefined;
    const resolvedNumericOrderId = matchedOrder
      ? matchedOrder.id
      : /^\d+$/.test(cleanManualOrderRef.replace(/^#/, ''))
      ? Number(cleanManualOrderRef.replace(/^#/, ''))
      : undefined;

    const extractedOrderMeta = matchedOrder
      ? extractOrderSellerMeta(matchedOrder)
      : { sellerIds: [] as string[], productNames: [] as string[] };
    const linkedSellerIds =
      extractedOrderMeta.sellerIds.length > 0
        ? extractedOrderMeta.sellerIds
        : role === 'seller' && activeActorId
        ? [activeActorId]
        : [];
    const linkedProductNames = extractedOrderMeta.productNames;

    const cleanSubject =
      subject.trim().length >= 4
        ? subject.trim().slice(0, 160)
        : `${category}${resolvedOrderRef ? ` (${resolvedOrderRef})` : ' Request'}`.slice(0, 160);

    const nowIso = new Date().toISOString();
    const actorDisplayName =
      (role === 'seller' && currentUser.sellerStoreName
        ? `${currentUser.name} (${currentUser.sellerStoreName})`
        : currentUser.name) || 'Smart Basket Customer';

    const initialMessage: TicketThreadMessage = {
      id: `msg_${Date.now()}_init`,
      senderRole: role === 'seller' ? 'seller' : 'customer',
      senderName: actorDisplayName,
      senderId: activeActorId,
      body: cleanDescription,
      attachment: attachment || null,
      createdAt: nowIso,
    };

    const initialAudit: TicketAuditEntry = {
      id: `aud_${Date.now()}_init`,
      action: 'created',
      actorRole: role === 'seller' ? 'seller' : role === 'admin' ? 'admin' : 'customer',
      actorName: actorDisplayName,
      actorId: activeActorId,
      summary: `Ticket ${finalTicketId} created under "${category}"`,
      details: resolvedOrderRef ? `Linked Order: ${resolvedOrderRef}` : undefined,
      createdAt: nowIso,
    };

    const newLocalRecord: SupportTicketRecord = {
      id: `local_${finalTicketId}`,
      ticketId: finalTicketId,
      userId: activeActorId,
      customerName: actorDisplayName,
      customerEmail: currentUser.email || auth.currentUser?.email || '',
      customerPhone: currentUser.phone || currentUser.phoneNumber || '',
      sourceRole: role,
      category,
      subject: cleanSubject,
      description: cleanDescription,
      orderId: resolvedNumericOrderId,
      orderReference: resolvedOrderRef,
      status: 'Open',
      attachment: attachment || null,
      messages: [initialMessage],
      sellerId: linkedSellerIds[0],
      sellerIds: linkedSellerIds.length > 0 ? linkedSellerIds : undefined,
      sellerReplyAuthorized: true,
      linkedProductNames: linkedProductNames.length > 0 ? linkedProductNames : undefined,
      auditLog: [initialAudit],
      createdAt: nowIso,
      updatedAt: nowIso,
      syncedToFirestore: false,
    };

    setSubmittingTicket(true);

    let firestoreDocId: string | undefined;
    let firestoreSynced = false;

    try {
      if (auth.currentUser && auth.currentUser.uid === activeActorId) {
        // Strictly adhere to support_tickets Firestore rules
        const firestorePayload: Record<string, unknown> = {
          ticketNumber: finalTicketId,
          ticketId: finalTicketId,
          userId: auth.currentUser.uid,
          customerName: actorDisplayName,
          customerEmail: currentUser.email || auth.currentUser.email || '',
          customerPhone: currentUser.phone || currentUser.phoneNumber || '',
          sourceRole: role,
          category,
          subject: cleanSubject,
          message: cleanDescription,
          description: cleanDescription,
          status: 'Open',
          displayStatus: 'Open',
          sellerReplyAuthorized: true,
          auditLog: [initialAudit],
          created_at: nowIso,
          createdAt: serverTimestamp(),
          updatedAt: nowIso,
        };

        if (resolvedNumericOrderId !== undefined) {
          firestorePayload.orderId = resolvedNumericOrderId;
        }
        if (resolvedOrderRef) {
          firestorePayload.orderReference = resolvedOrderRef;
        }
        if (matchedOrder?.docId) {
          firestorePayload.orderDocId = matchedOrder.docId;
        }
        if (linkedSellerIds.length > 0) {
          firestorePayload.sellerId = linkedSellerIds[0];
          firestorePayload.sellerIds = linkedSellerIds;
        }
        if (linkedProductNames.length > 0) {
          firestorePayload.linkedProductNames = linkedProductNames;
        }

        // Only attach inline image to Firestore doc if comfortably below 1 MiB doc limit
        const firestoreSafeAttachment =
          attachment && attachment.dataUrl.length <= 360_000 ? attachment : null;
        if (firestoreSafeAttachment) {
          firestorePayload.attachment = firestoreSafeAttachment;
        }
        firestorePayload.messages = [
          {
            ...initialMessage,
            attachment: firestoreSafeAttachment,
          },
        ];

        const docRef = await addDoc(collection(db, 'support_tickets'), firestorePayload);
        firestoreDocId = docRef.id;
        firestoreSynced = true;
      }
    } catch (err) {
      // Fallback seamlessly to isolated local storage while informing console/sync notice
      setSyncWarning(
        `Saved locally under ${finalTicketId}. Cloud sync note: ${getFirestoreErrorMessage(err)}`
      );
    }

    const savedRecord: SupportTicketRecord = {
      ...newLocalRecord,
      id: firestoreDocId || newLocalRecord.id,
      docId: firestoreDocId,
      syncedToFirestore: firestoreSynced,
    };

    if (attachment) {
      writeLocalAttachment(finalTicketId, attachment);
    }

    const updatedLocal = [
      savedRecord,
      ...readLocalTickets().filter((t) => t.ticketId !== finalTicketId),
    ];
    writeLocalTickets(updatedLocal);
    setLocalTickets(updatedLocal);

    const threadsMap = readLocalThreadsMap();
    threadsMap[finalTicketId] = [initialMessage];
    writeLocalThreadsMap(threadsMap);

    writeLocalMetaEntry(finalTicketId, {
      status: 'Open',
      sellerId: linkedSellerIds[0],
      sellerIds: linkedSellerIds.length > 0 ? linkedSellerIds : undefined,
      sellerReplyAuthorized: true,
      linkedProductNames: linkedProductNames.length > 0 ? linkedProductNames : undefined,
      auditLog: [initialAudit],
      updatedAt: nowIso,
    });

    setCreatedBanner({ ticketId: finalTicketId, recordId: savedRecord.id });
    setSelectedOrderKey('');
    setManualOrderRef('');
    setSubject('');
    setDescription('');
    setAttachment(null);
    setAttachmentError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';

    const nextIds = new Set([...existingIds, finalTicketId]);
    setDraftTicketId(generateUniqueTicketId(nextIds));
    setSubmittingTicket(false);

    onNotify?.(`Support Ticket ${finalTicketId} created successfully.`, 'success');
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket) return;

    const cleanReply = replyText.trim();
    if (!cleanReply && !replyAttachment) return;
    if (replyAttachmentError) return;

    // Authorization check by role
    if (isSellerActor) {
      if (!isSellerAuthorizedToReply(selectedTicket)) {
        onNotify?.(
          'Replies are not currently authorized for this complaint. You can continue tracking resolution status.',
          'error'
        );
        return;
      }
    } else if (!isAdminActor && (!activeActorId || selectedTicket.userId !== activeActorId)) {
      onNotify?.('You can only reply to your own support tickets.', 'error');
      return;
    }

    setSendingReply(true);
    const nowIso = new Date().toISOString();
    const senderName = isAdminActor
      ? adminName?.trim() || currentUser?.name || 'Smart Basket Support'
      : isSellerActor
      ? currentUser?.sellerStoreName
        ? `${currentUser.name} (${currentUser.sellerStoreName})`
        : currentUser?.name || 'Verified Seller'
      : currentUser?.name || selectedTicket.customerName || 'Customer';

    const newMsg: TicketThreadMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      senderRole: isAdminActor ? 'admin' : isSellerActor ? 'seller' : 'customer',
      senderName,
      senderId: activeActorId || undefined,
      targetAudience: isAdminActor ? adminReplyAudience : undefined,
      body:
        cleanReply ||
        (replyAttachment
          ? `Attached supporting proof image: ${replyAttachment.name}`
          : ''),
      attachment: replyAttachment || null,
      createdAt: nowIso,
    };

    const replyAuditEntry: TicketAuditEntry = {
      id: `aud_${Date.now()}_reply`,
      action: 'replied',
      actorRole: isAdminActor ? 'admin' : isSellerActor ? 'seller' : 'customer',
      actorName: senderName,
      actorId: activeActorId || undefined,
      summary: isAdminActor
        ? `Admin replied (${
            adminReplyAudience === 'seller'
              ? 'to Seller'
              : adminReplyAudience === 'all'
              ? 'to Customer & Seller'
              : 'to Customer'
          })${replyAttachment ? ' with image attachment' : ''}`
        : isSellerActor
        ? `Seller submitted response${replyAttachment ? ' with supporting proof image' : ''}`
        : `Customer posted follow-up${replyAttachment ? ' with image attachment' : ''}`,
      details: newMsg.body.slice(0, 140),
      createdAt: nowIso,
    };

    const nextMessages = mergeTicketMessages(selectedTicket.messages, [newMsg]);
    const nextAuditLog = mergeAuditLogs(selectedTicket.auditLog || [], [replyAuditEntry]);
    const nextStatus: SupportTicketLiveStatus =
      isAdminActor && selectedTicket.status === 'Open' ? 'In Progress' : selectedTicket.status;

    const updatedTicket: SupportTicketRecord = {
      ...selectedTicket,
      status: nextStatus,
      messages: nextMessages,
      auditLog: nextAuditLog,
      adminReply: isAdminActor ? newMsg.body : selectedTicket.adminReply,
      repliedBy: isAdminActor ? senderName : selectedTicket.repliedBy,
      repliedAt: isAdminActor ? nowIso : selectedTicket.repliedAt,
      updatedAt: nowIso,
    };

    // Persist locally immediately
    const threadsMap = readLocalThreadsMap();
    threadsMap[selectedTicket.ticketId] = nextMessages;
    writeLocalThreadsMap(threadsMap);

    writeLocalMetaEntry(selectedTicket.ticketId, {
      status: nextStatus,
      auditLog: nextAuditLog,
      updatedAt: nowIso,
    });

    const nextLocalList = [
      updatedTicket,
      ...readLocalTickets().filter((t) => t.ticketId !== selectedTicket.ticketId),
    ];
    writeLocalTickets(nextLocalList);
    setLocalTickets(nextLocalList);

    // Sync to Firestore in compliance with support_tickets security rules
    if (selectedTicket.docId && auth.currentUser) {
      try {
        const ticketDocRef = doc(db, 'support_tickets', selectedTicket.docId);
        const firestoreSafeMessages = nextMessages.map((m) => ({
          ...m,
          attachment:
            m.attachment && m.attachment.dataUrl.length <= 250_000 ? m.attachment : null,
        }));

        if (isAdminActor) {
          await updateDoc(ticketDocRef, {
            status: toFirestoreCanonicalStatus(nextStatus),
            displayStatus: nextStatus,
            adminReply: newMsg.body.slice(0, 1500),
            repliedBy: senderName,
            repliedAt: nowIso,
            messages: firestoreSafeMessages,
            auditLog: nextAuditLog,
            updatedAt: nowIso,
          });
        } else if (isSellerActor) {
          await updateDoc(ticketDocRef, {
            messages: firestoreSafeMessages,
            auditLog: nextAuditLog,
            updatedAt: nowIso,
          });
        } else if (
          selectedTicket.status === 'Open' &&
          selectedTicket.userId === auth.currentUser.uid
        ) {
          // Matches customer update rule: affectedKeys().hasOnly(['message', 'updatedAt']) and size <= 1500
          const combined = `${selectedTicket.description}\n\n[Customer follow-up]: ${newMsg.body}`.slice(
            0,
            1500
          );
          if (combined.length >= 10) {
            await updateDoc(ticketDocRef, {
              message: combined,
              updatedAt: nowIso,
            });
          }
        }
      } catch {
        // Local thread remains safely persisted even if rule restricts editing non-Open customer/seller doc
      }
    }

    setReplyText('');
    setReplyAttachment(null);
    setReplyAttachmentError(null);
    if (replyFileInputRef.current) replyFileInputRef.current.value = '';
    setSendingReply(false);
    onNotify?.(
      isSellerActor
        ? 'Seller response and proof added to complaint thread.'
        : 'Reply added to ticket thread.',
      'success'
    );

    window.setTimeout(() => {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const handleAdminStatusChange = async (nextStatus: SupportTicketLiveStatus) => {
    if (!selectedTicket || !isAdminActor) return;
    if (selectedTicket.status === nextStatus) return;

    setUpdatingStatus(true);
    const nowIso = new Date().toISOString();
    const actorName = adminName?.trim() || currentUser?.name || 'Smart Basket Admin';
    const prevStatus = selectedTicket.status;

    const statusSystemMsg: TicketThreadMessage = {
      id: `sys_${Date.now()}`,
      senderRole: 'system',
      senderName: actorName,
      body: `Status updated from "${prevStatus}" to "${nextStatus}" by ${actorName}.`,
      createdAt: nowIso,
    };

    const auditEntry: TicketAuditEntry = {
      id: `aud_${Date.now()}_status`,
      action: nextStatus === 'Escalated' ? 'escalated' : 'status_changed',
      actorRole: 'admin',
      actorName,
      actorId: activeActorId || undefined,
      summary: `Status changed from "${prevStatus}" to "${nextStatus}"`,
      fromValue: prevStatus,
      toValue: nextStatus,
      createdAt: nowIso,
    };

    const nextMessages = mergeTicketMessages(selectedTicket.messages, [statusSystemMsg]);
    const nextAuditLog = mergeAuditLogs(selectedTicket.auditLog || [], [auditEntry]);
    const resolvedAt =
      nextStatus === 'Resolved' || nextStatus === 'Closed' ? nowIso : selectedTicket.resolvedAt;

    const updatedTicket: SupportTicketRecord = {
      ...selectedTicket,
      status: nextStatus,
      messages: nextMessages,
      auditLog: nextAuditLog,
      resolvedAt,
      updatedAt: nowIso,
    };

    await persistTicketUpdate(
      updatedTicket,
      { status: nextStatus, resolvedAt },
      {
        status: toFirestoreCanonicalStatus(nextStatus),
        displayStatus: nextStatus,
        messages: nextMessages.map((m) => ({
          ...m,
          attachment:
            m.attachment && m.attachment.dataUrl.length <= 250_000 ? m.attachment : null,
        })),
        auditLog: nextAuditLog,
        ...(resolvedAt ? { resolvedAt } : {}),
        updatedAt: nowIso,
      }
    );

    setUpdatingStatus(false);
    onNotify?.(`Ticket ${selectedTicket.ticketId} marked as ${nextStatus}.`, 'success');
  };

  // Admin: Assign ticket to support staff
  const handleAssignStaff = async (staffNameOverride?: string) => {
    if (!selectedTicket || !isAdminActor) return;
    const targetStaff = (
      staffNameOverride !== undefined
        ? staffNameOverride
        : assignStaffValue === '__custom__'
        ? customStaffName
        : assignStaffValue
    ).trim();

    if (!targetStaff) {
      onNotify?.('Select or enter a support staff member to assign.', 'error');
      return;
    }

    setAssigningStaff(true);
    const nowIso = new Date().toISOString();
    const actorName = adminName?.trim() || currentUser?.name || 'Smart Basket Admin';
    const prevStaff = selectedTicket.assignedStaff || 'Unassigned';

    const systemMsg: TicketThreadMessage = {
      id: `sys_${Date.now()}_assign`,
      senderRole: 'system',
      senderName: actorName,
      body: `Ticket assigned to ${targetStaff} by ${actorName}.`,
      createdAt: nowIso,
    };

    const auditEntry: TicketAuditEntry = {
      id: `aud_${Date.now()}_assign`,
      action: 'assigned',
      actorRole: 'admin',
      actorName,
      actorId: activeActorId || undefined,
      summary: `Assigned ticket to ${targetStaff}`,
      fromValue: prevStaff,
      toValue: targetStaff,
      createdAt: nowIso,
    };

    const nextMessages = mergeTicketMessages(selectedTicket.messages, [systemMsg]);
    const nextAuditLog = mergeAuditLogs(selectedTicket.auditLog || [], [auditEntry]);
    const nextStatus: SupportTicketLiveStatus =
      selectedTicket.status === 'Open' ? 'In Progress' : selectedTicket.status;

    const updatedTicket: SupportTicketRecord = {
      ...selectedTicket,
      status: nextStatus,
      assignedStaff: targetStaff,
      assignedBy: actorName,
      assignedAt: nowIso,
      messages: nextMessages,
      auditLog: nextAuditLog,
      updatedAt: nowIso,
    };

    await persistTicketUpdate(
      updatedTicket,
      {
        status: nextStatus,
        assignedStaff: targetStaff,
        assignedBy: actorName,
        assignedAt: nowIso,
      },
      {
        status: toFirestoreCanonicalStatus(nextStatus),
        displayStatus: nextStatus,
        assignedStaff: targetStaff,
        assignedBy: actorName,
        assignedAt: nowIso,
        messages: nextMessages.map((m) => ({
          ...m,
          attachment:
            m.attachment && m.attachment.dataUrl.length <= 250_000 ? m.attachment : null,
        })),
        auditLog: nextAuditLog,
        updatedAt: nowIso,
      }
    );

    setAssignStaffValue(targetStaff);
    setCustomStaffName('');
    setAssigningStaff(false);
    onNotify?.(`Ticket ${selectedTicket.ticketId} assigned to ${targetStaff}.`, 'success');
  };

  // Admin: Escalate unresolved complaint with full audit trail
  const handleEscalateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !isAdminActor) return;
    const cleanReason = escalationReason.trim();
    if (cleanReason.length < 6) {
      onNotify?.('Please enter a clear escalation reason (min 6 characters).', 'error');
      return;
    }

    setEscalatingTicket(true);
    const nowIso = new Date().toISOString();
    const actorName = adminName?.trim() || currentUser?.name || 'Smart Basket Admin';
    const prevStatus = selectedTicket.status;
    const assignedDesk = escalationAssignTo.trim() || selectedTicket.assignedStaff || 'Senior Escalations Desk';

    const systemMsg: TicketThreadMessage = {
      id: `sys_${Date.now()}_esc`,
      senderRole: 'system',
      senderName: actorName,
      body: `ESCALATED to ${escalationLevel} (${assignedDesk}) by ${actorName}. Reason: ${cleanReason}`,
      createdAt: nowIso,
    };

    const auditEntry: TicketAuditEntry = {
      id: `aud_${Date.now()}_esc`,
      action: 'escalated',
      actorRole: 'admin',
      actorName,
      actorId: activeActorId || undefined,
      summary: `Escalated complaint to ${escalationLevel}`,
      details: `${cleanReason}${assignedDesk ? ` · Routed to: ${assignedDesk}` : ''}`,
      fromValue: prevStatus,
      toValue: 'Escalated',
      createdAt: nowIso,
    };

    const nextMessages = mergeTicketMessages(selectedTicket.messages, [systemMsg]);
    const nextAuditLog = mergeAuditLogs(selectedTicket.auditLog || [], [auditEntry]);

    const updatedTicket: SupportTicketRecord = {
      ...selectedTicket,
      status: 'Escalated',
      escalationLevel,
      escalationReason: cleanReason,
      escalatedAt: nowIso,
      escalatedBy: actorName,
      assignedStaff: assignedDesk,
      assignedBy: actorName,
      assignedAt: nowIso,
      messages: nextMessages,
      auditLog: nextAuditLog,
      updatedAt: nowIso,
    };

    await persistTicketUpdate(
      updatedTicket,
      {
        status: 'Escalated',
        escalationLevel,
        escalationReason: cleanReason,
        escalatedAt: nowIso,
        escalatedBy: actorName,
        assignedStaff: assignedDesk,
        assignedBy: actorName,
        assignedAt: nowIso,
      },
      {
        status: toFirestoreCanonicalStatus('Escalated'),
        displayStatus: 'Escalated',
        escalationLevel,
        escalationReason: cleanReason,
        escalatedAt: nowIso,
        escalatedBy: actorName,
        assignedStaff: assignedDesk,
        assignedBy: actorName,
        assignedAt: nowIso,
        messages: nextMessages.map((m) => ({
          ...m,
          attachment:
            m.attachment && m.attachment.dataUrl.length <= 250_000 ? m.attachment : null,
        })),
        auditLog: nextAuditLog,
        updatedAt: nowIso,
      }
    );

    setShowEscalateForm(false);
    setEscalatingTicket(false);
    onNotify?.(`Ticket ${selectedTicket.ticketId} escalated to ${escalationLevel}.`, 'success');
  };

  // Admin: Link a Seller ID to an order complaint so Seller View isolates & displays it
  const handleLinkSellerToTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !isAdminActor) return;
    const cleanSellerId = sellerLinkInput.trim();
    if (!cleanSellerId) return;

    setLinkingSeller(true);
    const nowIso = new Date().toISOString();
    const actorName = adminName?.trim() || currentUser?.name || 'Smart Basket Admin';
    const nextSellerIds = Array.from(
      new Set([
        ...(selectedTicket.sellerId ? [selectedTicket.sellerId] : []),
        ...(selectedTicket.sellerIds || []),
        cleanSellerId,
      ])
    );

    const systemMsg: TicketThreadMessage = {
      id: `sys_${Date.now()}_sellerlink`,
      senderRole: 'system',
      senderName: actorName,
      body: `Linked Seller ID "${cleanSellerId}" to this complaint for seller investigation.`,
      createdAt: nowIso,
    };

    const auditEntry: TicketAuditEntry = {
      id: `aud_${Date.now()}_sellerlink`,
      action: 'seller_linked',
      actorRole: 'admin',
      actorName,
      actorId: activeActorId || undefined,
      summary: `Linked Seller ID ${cleanSellerId} to complaint`,
      toValue: cleanSellerId,
      createdAt: nowIso,
    };

    const nextMessages = mergeTicketMessages(selectedTicket.messages, [systemMsg]);
    const nextAuditLog = mergeAuditLogs(selectedTicket.auditLog || [], [auditEntry]);

    const updatedTicket: SupportTicketRecord = {
      ...selectedTicket,
      sellerId: nextSellerIds[0],
      sellerIds: nextSellerIds,
      sellerReplyAuthorized: selectedTicket.sellerReplyAuthorized ?? true,
      messages: nextMessages,
      auditLog: nextAuditLog,
      updatedAt: nowIso,
    };

    await persistTicketUpdate(
      updatedTicket,
      {
        sellerId: nextSellerIds[0],
        sellerIds: nextSellerIds,
        sellerReplyAuthorized: updatedTicket.sellerReplyAuthorized,
      },
      {
        sellerId: nextSellerIds[0],
        sellerIds: nextSellerIds,
        sellerReplyAuthorized: updatedTicket.sellerReplyAuthorized,
        messages: nextMessages.map((m) => ({
          ...m,
          attachment:
            m.attachment && m.attachment.dataUrl.length <= 250_000 ? m.attachment : null,
        })),
        auditLog: nextAuditLog,
        updatedAt: nowIso,
      }
    );

    setSellerLinkInput('');
    setLinkingSeller(false);
    onNotify?.(`Linked Seller ID ${cleanSellerId} to ${selectedTicket.ticketId}.`, 'success');
  };

  // Admin: Toggle whether the linked Seller is authorized to post replies & proof images
  const handleToggleSellerReplyAuth = async () => {
    if (!selectedTicket || !isAdminActor) return;
    const nextAllowed = selectedTicket.sellerReplyAuthorized === false;
    const nowIso = new Date().toISOString();
    const actorName = adminName?.trim() || currentUser?.name || 'Smart Basket Admin';

    const systemMsg: TicketThreadMessage = {
      id: `sys_${Date.now()}_sauth`,
      senderRole: 'system',
      senderName: actorName,
      body: nextAllowed
        ? `Seller reply & proof upload authorized by ${actorName}.`
        : `Seller replies paused by ${actorName} (read-only tracking mode).`,
      createdAt: nowIso,
    };

    const auditEntry: TicketAuditEntry = {
      id: `aud_${Date.now()}_sauth`,
      action: 'seller_reply_toggled',
      actorRole: 'admin',
      actorName,
      actorId: activeActorId || undefined,
      summary: nextAllowed
        ? 'Authorized seller replies & proof uploads'
        : 'Restricted seller replies (read-only)',
      fromValue: nextAllowed ? 'Restricted' : 'Authorized',
      toValue: nextAllowed ? 'Authorized' : 'Restricted',
      createdAt: nowIso,
    };

    const nextMessages = mergeTicketMessages(selectedTicket.messages, [systemMsg]);
    const nextAuditLog = mergeAuditLogs(selectedTicket.auditLog || [], [auditEntry]);

    const updatedTicket: SupportTicketRecord = {
      ...selectedTicket,
      sellerReplyAuthorized: nextAllowed,
      messages: nextMessages,
      auditLog: nextAuditLog,
      updatedAt: nowIso,
    };

    await persistTicketUpdate(
      updatedTicket,
      { sellerReplyAuthorized: nextAllowed },
      {
        sellerReplyAuthorized: nextAllowed,
        messages: nextMessages.map((m) => ({
          ...m,
          attachment:
            m.attachment && m.attachment.dataUrl.length <= 250_000 ? m.attachment : null,
        })),
        auditLog: nextAuditLog,
        updatedAt: nowIso,
      }
    );

    onNotify?.(
      nextAllowed
        ? `Seller replies authorized for ${selectedTicket.ticketId}.`
        : `Seller replies restricted for ${selectedTicket.ticketId}.`,
      'info'
    );
  };

  // Admin: Export Support Tickets Report as CSV
  const handleExportCsv = useCallback(
    (scope: 'all' | 'filtered' = 'all') => {
      if (!isAdminActor) return;
      const rowsToExport = scope === 'filtered' ? filteredTickets : visibleTickets;
      if (rowsToExport.length === 0) {
        onNotify?.('No support tickets available to export.', 'info');
        return;
      }
      const csvContent = buildTicketsCsvContent(rowsToExport);
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const dateSlug = new Date().toISOString().slice(0, 10);
      const fileName = `smart-basket-support-report-${scope}-${dateSlug}.csv`;

      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', fileName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      onNotify?.(
        `Exported ${rowsToExport.length} ticket${rowsToExport.length === 1 ? '' : 's'} to ${fileName}.`,
        'success'
      );
    },
    [isAdminActor, filteredTickets, visibleTickets, onNotify]
  );

  const jumpToCreateFromFaq = (suggestedCategory: SupportTicketCategoryOption, faqQuestion: string) => {
    setCategory(suggestedCategory);
    setSubject(faqQuestion.slice(0, 120));
    setCreatedBanner(null);
    setFormError(null);
    setActiveTab('create');
  };

  if (role === 'admin' && !isVerifiedAdmin) return null;
  if (role === 'seller' && !currentUser) return null;
  if (isModal && !open) return null;

  const roleHeading =
    role === 'admin'
      ? 'Admin Support Management Desk'
      : role === 'seller'
      ? 'Seller Order Complaints & Support'
      : 'Help & Support Center';

  const roleSubheading =
    role === 'admin'
      ? 'Search & filter all tickets, assign staff, reply to customers/sellers, escalate unresolved issues & export CSV.'
      : role === 'seller'
      ? 'Isolated to your Seller ID: view order complaints linked to your products, attach proof images & track resolution.'
      : 'Search instant FAQs, raise a support ticket with secure image proof, and track your tickets live.';

  const supportPhone = storeSettings?.supportPhone || '+91 8383892635';
  const supportEmail = storeSettings?.supportEmail || 'support@smartbasket.in';

  const hasActiveAdminFilters =
    statusFilter !== 'All' ||
    categoryFilter !== 'All' ||
    staffFilter !== 'All' ||
    trackerViewFilter !== 'all' ||
    Boolean(trackerSearch.trim());

  const coreContent = (
    <div className="flex flex-col h-full min-h-0 bg-[#F8FAFC] select-text">
      {/* Header Banner */}
      <div className="bg-[#2874F0] text-white px-4 sm:px-6 py-4 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
            <LifeBuoy className="w-5 h-5 text-[#FFE500]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight leading-tight">
                {roleHeading}
              </h2>
              <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#FFE500] text-[#0F172A]">
                Smart Basket
              </span>
            </div>
            <p className="text-xs text-blue-100 mt-0.5 truncate">{roleSubheading}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden md:flex items-center gap-2 text-[11px] bg-white/10 border border-white/15 rounded-lg px-3 py-1.5 text-blue-50">
            <ShieldCheck className="w-3.5 h-3.5 text-[#FFE500]" />
            <span>
              {isAdminActor
                ? 'Verified Admin Desk'
                : isSellerActor && activeActorId
                ? `Seller ID Isolated (${activeActorId.slice(0, 10)}${
                    activeActorId.length > 10 ? '…' : ''
                  })`
                : activeActorId
                ? 'Private Customer Isolation Active'
                : 'Sign in for Ticket Tracker'}
            </span>
          </div>
          {isModal && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Help and Support"
              className="w-9 h-9 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {isAdminActor ? (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('tracker')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'tracker'
                    ? 'bg-[#2874F0] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Ticket className="w-4 h-4" />
                <span>All Support Tickets</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-md font-extrabold tabular-nums ${
                    activeTab === 'tracker'
                      ? 'bg-white/20 text-white'
                      : ticketStats.active > 0
                      ? 'bg-blue-50 text-[#2874F0]'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {ticketStats.total}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('summary')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'summary'
                    ? 'bg-[#2874F0] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <BarChart3 className="w-4 h-4" />
                <span>Performance Summary</span>
                {performanceSummary.escalatedCount > 0 && (
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-md font-extrabold tabular-nums ${
                      activeTab === 'summary'
                        ? 'bg-[#FFE500] text-slate-900'
                        : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {performanceSummary.escalatedCount} esc
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setCreatedBanner(null);
                  setActiveTab('create');
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'create'
                    ? 'bg-[#2874F0] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <PlusCircle className="w-4 h-4" />
                <span>Log Ticket</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('faq')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'faq'
                    ? 'bg-[#2874F0] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <HelpCircle className="w-4 h-4" />
                <span>FAQs</span>
              </button>
            </>
          ) : isSellerActor ? (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('tracker')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'tracker'
                    ? 'bg-[#2874F0] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Store className="w-4 h-4" />
                <span>Order Complaints</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-md font-extrabold tabular-nums ${
                    activeTab === 'tracker'
                      ? 'bg-white/20 text-white'
                      : ticketStats.active > 0
                      ? 'bg-blue-50 text-[#2874F0]'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {ticketStats.total}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCreatedBanner(null);
                  setActiveTab('create');
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'create'
                    ? 'bg-[#2874F0] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <PlusCircle className="w-4 h-4" />
                <span>Raise Seller Ticket</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('faq')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'faq'
                    ? 'bg-[#2874F0] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <HelpCircle className="w-4 h-4" />
                <span>Seller FAQs</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('faq')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'faq'
                    ? 'bg-[#2874F0] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <HelpCircle className="w-4 h-4" />
                <span>Searchable FAQs</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-md font-extrabold ${
                    activeTab === 'faq'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {SMART_BASKET_FAQS.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCreatedBanner(null);
                  setActiveTab('create');
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'create'
                    ? 'bg-[#2874F0] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <PlusCircle className="w-4 h-4" />
                <span>Create Ticket</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('tracker')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'tracker'
                    ? 'bg-[#2874F0] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Ticket className="w-4 h-4" />
                <span>My Tickets & History</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-md font-extrabold tabular-nums ${
                    activeTab === 'tracker'
                      ? 'bg-white/20 text-white'
                      : ticketStats.active > 0
                      ? 'bg-blue-50 text-[#2874F0]'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {ticketStats.total}
                </span>
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2.5 text-[11px] text-slate-500">
          {isAdminActor ? (
            <button
              type="button"
              onClick={() => handleExportCsv('all')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-slate-700 hover:text-[#2874F0] text-xs font-extrabold transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          ) : (
            <div className="hidden sm:flex items-center gap-3">
              <span className="font-semibold text-slate-700">{supportPhone}</span>
              <span aria-hidden="true">·</span>
              <span>{supportEmail}</span>
            </div>
          )}
        </div>
      </div>

      {/* Main Scrollable Workspace */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {syncWarning && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span className="flex-1">{syncWarning}</span>
            <button
              type="button"
              onClick={() => setSyncWarning(null)}
              className="text-amber-700 hover:text-amber-900"
              aria-label="Dismiss notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* ==================== TAB 1: SEARCHABLE FAQ SECTION ==================== */}
        {activeTab === 'faq' && (
          <div className="space-y-5 max-w-4xl mx-auto">
            {/* Search Box & Quick Categories */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  How can we help you today?
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Search instant answers across Orders, Payments, Delivery, Returns/Refunds, and Account help.
                </p>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={faqQuery}
                  onChange={(e) => setFaqQuery(e.target.value)}
                  placeholder="Search FAQs (e.g., refund timeline, UPI failed, delivery OTP, cancel order, 2FA)..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50/70 focus:bg-white pl-10 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2874F0] focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
                />
                {faqQuery && (
                  <button
                    type="button"
                    onClick={() => setFaqQuery('')}
                    aria-label="Clear FAQ search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Category Tabs */}
              <div className="flex flex-wrap gap-1.5">
                {FAQ_CATEGORIES.map((cat) => {
                  const count =
                    cat === 'All'
                      ? SMART_BASKET_FAQS.length
                      : SMART_BASKET_FAQS.filter((f) => f.category === cat).length;
                  const active = faqCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setFaqCategory(cat)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                        active
                          ? 'bg-[#2874F0] text-white border-[#2874F0]'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:bg-blue-50/40'
                      }`}
                    >
                      {cat}{' '}
                      <span
                        className={`ml-1 text-[10px] ${
                          active ? 'text-blue-100' : 'text-slate-400'
                        }`}
                      >
                        ({count})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* FAQ Results List */}
            {filteredFaqs.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto">
                  <HelpCircle className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm font-extrabold text-slate-900">
                    No FAQ articles matched "{faqQuery}"
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Try another keyword or submit a support ticket directly to Smart Basket Help Desk.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setFaqQuery('');
                      setFaqCategory('All');
                    }}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Reset Search
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('create')}
                    className="px-4 py-2 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold cursor-pointer"
                  >
                    Create Support Ticket
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredFaqs.map((faq) => {
                  const isOpen = expandedFaqId === faq.id;
                  const markedHelpful = helpfulFaqs[faq.id];
                  return (
                    <div
                      key={faq.id}
                      className={`bg-white rounded-xl border transition overflow-hidden ${
                        isOpen ? 'border-[#2874F0]/50 shadow-xs' : 'border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedFaqId(isOpen ? null : faq.id)}
                        className="w-full px-4 py-3.5 text-left flex items-start justify-between gap-3 hover:bg-slate-50/70 transition cursor-pointer"
                      >
                        <div className="min-w-0 space-y-1">
                          <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-50 text-[#2874F0]">
                            {faq.category}
                          </span>
                          <p className="text-sm font-bold text-slate-900 leading-snug">
                            {faq.question}
                          </p>
                        </div>
                        <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                          {isOpen ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </span>
                      </button>

                      {isOpen && (
                        <div className="px-4 pb-4 pt-1 border-t border-slate-100 bg-slate-50/40 space-y-3">
                          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                            {faq.answer}
                          </p>
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] text-slate-500">Was this helpful?</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setHelpfulFaqs((prev) => ({ ...prev, [faq.id]: true }))
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold border transition cursor-pointer ${
                                  markedHelpful
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <Check className="w-3 h-3" />
                                <span>{markedHelpful ? 'Thanks for feedback' : 'Yes'}</span>
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                jumpToCreateFromFaq(faq.suggestedTicketCategory, faq.question)
                              }
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2874F0] hover:underline cursor-pointer"
                            >
                              <span>Still need help? Raise a Ticket</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Quick CTA Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2874F0] flex items-center justify-center shrink-0">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-slate-900">
                    Can’t find the answer you’re looking for?
                  </p>
                  <p className="text-xs text-slate-500">
                    Create a tracked support ticket with an auto-generated Ticket ID and live message thread.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('create')}
                className="px-4 py-2.5 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold shadow-xs transition cursor-pointer"
              >
                Create Support Ticket
              </button>
            </div>
          </div>
        )}

        {/* ==================== TAB 2: CREATE SUPPORT TICKET FORM ==================== */}
        {activeTab === 'create' && (
          <div className="max-w-3xl mx-auto space-y-4">
            {!currentUser || !activeActorId ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto">
                  <Lock className="w-6 h-6" />
                </div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Sign in to Create a Support Ticket
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                  Support tickets are strictly isolated to your customer account so your order details, attachments, and replies stay private.
                </p>
                {onRequireLogin && (
                  <button
                    type="button"
                    onClick={onRequireLogin}
                    className="px-5 py-2.5 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs sm:text-sm font-extrabold transition cursor-pointer"
                  >
                    Sign In / Register
                  </button>
                )}
              </div>
            ) : (
              <>
                {createdBanner && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-emerald-950">
                          Support Ticket Submitted Successfully
                        </p>
                        <p className="text-xs text-emerald-800 mt-0.5">
                          Your unique Ticket ID is{' '}
                          <span className="font-mono font-extrabold bg-white px-2 py-0.5 rounded border border-emerald-200">
                            {createdBanner.ticketId}
                          </span>
                          . Our support team will reply directly in your ticket thread.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyTicketId(createdBanner.ticketId)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-emerald-200 text-emerald-800 text-xs font-bold hover:bg-emerald-100/60 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>
                          {copiedTicketId === createdBanner.ticketId ? 'Copied' : 'Copy ID'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTicketId(createdBanner.ticketId);
                          setActiveTab('tracker');
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
                      >
                        <span>Open Ticket Thread</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                <form
                  onSubmit={handleCreateTicket}
                  className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
                >
                  {/* Ticket ID Preview Header */}
                  <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                        Create Support Ticket
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        A unique Ticket ID is automatically generated and tied privately to your account.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 bg-white border border-blue-200 rounded-xl px-3 py-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Auto Ticket ID
                      </span>
                      <span className="font-mono text-xs sm:text-sm font-extrabold text-[#2874F0]">
                        {draftTicketId}
                      </span>
                    </div>
                  </div>

                  <div className="p-5 space-y-5">
                    {formError && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>{formError}</span>
                      </div>
                    )}

                    {/* Category & Optional Order Reference */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="sb-ticket-category"
                          className="block text-xs font-extrabold text-slate-800 mb-1.5"
                        >
                          Issue Category <span className="text-rose-500">*</span>
                        </label>
                        <select
                          id="sb-ticket-category"
                          value={category}
                          onChange={(e) =>
                            setCategory(e.target.value as SupportTicketCategoryOption)
                          }
                          className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-[#2874F0] focus:outline-none focus:ring-2 focus:ring-blue-100"
                          required
                        >
                          {TICKET_CATEGORIES.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.value}
                            </option>
                          ))}
                        </select>
                        <p className="text-[11px] text-slate-500 mt-1">
                          {TICKET_CATEGORIES.find((c) => c.value === category)?.hint}
                        </p>
                      </div>

                      <div>
                        <label
                          htmlFor="sb-ticket-order-select"
                          className="block text-xs font-extrabold text-slate-800 mb-1.5"
                        >
                          Order ID Reference{' '}
                          <span className="text-slate-400 font-semibold">(Optional)</span>
                        </label>
                        {selectableOrders.length > 0 ? (
                          <div className="space-y-2">
                            <select
                              id="sb-ticket-order-select"
                              value={selectedOrderKey}
                              onChange={(e) => {
                                setSelectedOrderKey(e.target.value);
                                if (e.target.value) setManualOrderRef('');
                              }}
                              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none focus:ring-2 focus:ring-blue-100"
                            >
                              <option value="">No order linked / Enter manually</option>
                              {selectableOrders.map((ord) => (
                                <option key={ord.id} value={String(ord.id)}>
                                  {ord.orderNumber || `#${ord.id}`} · {ord.status} ·{' '}
                                  {formatINR(ord.total_amount)}
                                </option>
                              ))}
                            </select>
                            {!selectedOrderKey && (
                              <input
                                type="text"
                                value={manualOrderRef}
                                onChange={(e) => setManualOrderRef(e.target.value)}
                                maxLength={40}
                                placeholder="Or type an Order ID (e.g., #1042 or SB-ORD-2026)"
                                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2874F0] focus:outline-none focus:ring-2 focus:ring-blue-100"
                              />
                            )}
                          </div>
                        ) : (
                          <input
                            id="sb-ticket-order-select"
                            type="text"
                            value={manualOrderRef}
                            onChange={(e) => setManualOrderRef(e.target.value)}
                            maxLength={40}
                            placeholder="Optional Order ID (e.g., #1042)"
                            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2874F0] focus:outline-none focus:ring-2 focus:ring-blue-100"
                          />
                        )}
                      </div>
                    </div>

                    {/* Short Subject (Optional — auto-filled cleanly if blank) */}
                    <div>
                      <label
                        htmlFor="sb-ticket-subject"
                        className="block text-xs font-extrabold text-slate-800 mb-1.5"
                      >
                        Subject Summary{' '}
                        <span className="text-slate-400 font-semibold">(Optional)</span>
                      </label>
                      <input
                        id="sb-ticket-subject"
                        type="text"
                        maxLength={160}
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        placeholder={`e.g., ${category} — brief one-line summary`}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2874F0] focus:outline-none focus:ring-2 focus:ring-blue-100"
                      />
                    </div>

                    {/* Description */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="sb-ticket-description"
                          className="block text-xs font-extrabold text-slate-800"
                        >
                          Description <span className="text-rose-500">*</span>
                        </label>
                        <span
                          className={`text-[11px] tabular-nums ${
                            description.trim().length > 0 && description.trim().length < 10
                              ? 'text-amber-600 font-semibold'
                              : 'text-slate-400'
                          }`}
                        >
                          {description.length}/1500
                        </span>
                      </div>
                      <textarea
                        id="sb-ticket-description"
                        rows={4}
                        maxLength={1500}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Describe what happened, including product names, dates, payment UTR, or delivery details (min 10 characters)..."
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2874F0] focus:outline-none focus:ring-2 focus:ring-blue-100 resize-y"
                        required
                      />
                    </div>

                    {/* Secure Image Attachment Uploader */}
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <label className="block text-xs font-extrabold text-slate-800">
                          Image Attachment{' '}
                          <span className="text-slate-400 font-semibold">(Optional)</span>
                        </label>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>JPEG / PNG / WEBP only · Max 2 MB</span>
                        </span>
                      </div>

                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          void handleSelectAttachmentFile(file);
                        }}
                        className="hidden"
                      />

                      {!attachment ? (
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => fileInputRef.current?.click()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              fileInputRef.current?.click();
                            }
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setIsDraggingFile(true);
                          }}
                          onDragLeave={() => setIsDraggingFile(false)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setIsDraggingFile(false);
                            const file = e.dataTransfer.files?.[0] || null;
                            void handleSelectAttachmentFile(file);
                          }}
                          className={`rounded-xl border-2 border-dashed p-5 text-center transition cursor-pointer ${
                            isDraggingFile
                              ? 'border-[#2874F0] bg-blue-50/70'
                              : attachmentError
                              ? 'border-rose-300 bg-rose-50/40'
                              : 'border-slate-300 hover:border-[#2874F0] hover:bg-slate-50'
                          }`}
                        >
                          <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto mb-2">
                            {validatingFile ? (
                              <RefreshCw className="w-5 h-5 animate-spin" />
                            ) : (
                              <Upload className="w-5 h-5" />
                            )}
                          </div>
                          <p className="text-xs sm:text-sm font-bold text-slate-800">
                            {validatingFile
                              ? 'Verifying file signature & security limits...'
                              : 'Click to upload or drag & drop an image'}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-1">
                            Allowed formats: JPEG, PNG, WEBP · Strictly verified MIME, file header &amp; 2 MB size cap
                          </p>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxImage({
                                src: attachment.dataUrl,
                                name: attachment.name,
                              })
                            }
                            className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200 bg-white shrink-0 group cursor-pointer"
                            title="Preview full image"
                          >
                            <img
                              src={attachment.dataUrl}
                              alt={attachment.name}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition">
                              <ZoomIn className="w-4 h-4" />
                            </span>
                          </button>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-extrabold text-slate-900 truncate">
                              {attachment.name}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-white border border-emerald-200 text-emerald-700">
                                {attachment.mimeType.replace('image/', '')}
                              </span>
                              <span className="text-[11px] text-slate-600 tabular-nums">
                                {formatFileSize(attachment.sizeBytes)}
                              </span>
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                <ShieldCheck className="w-3.5 h-3.5" />
                                Security Verified
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setAttachment(null);
                              setAttachmentError(null);
                              if (fileInputRef.current) fileInputRef.current.value = '';
                            }}
                            aria-label="Remove attachment"
                            className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}

                      {attachmentError && (
                        <div className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 flex items-start gap-2">
                          <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          <span>{attachmentError}</span>
                        </div>
                      )}
                    </div>

                    {/* Submit Footer */}
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-[11px] text-slate-500">
                        Submitting as{' '}
                        <span className="font-bold text-slate-700">{currentUser.name}</span>
                        {currentUser.email ? ` (${currentUser.email})` : ''}
                      </p>
                      <button
                        type="submit"
                        disabled={submittingTicket || validatingFile || description.trim().length < 10}
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] disabled:opacity-50 disabled:cursor-not-allowed px-5 py-2.5 text-sm font-extrabold text-white shadow-xs transition cursor-pointer"
                      >
                        {submittingTicket ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            <span>Submitting Ticket...</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-4 h-4" />
                            <span>Submit Ticket ({draftTicketId})</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </form>
              </>
            )}
          </div>
        )}

        {/* ==================== TAB 3: TICKET TRACKER / SELLER & ADMIN VIEWS ==================== */}
        {activeTab === 'tracker' && (
          <div className="space-y-4">
            {role === 'admin' && !isVerifiedAdmin ? (
              <div className="max-w-xl mx-auto bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                  <Shield className="w-6 h-6" />
                </div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Admin Verification Required
                </h3>
                <p className="text-xs sm:text-sm text-slate-500">
                  Please sign in with a verified Smart Basket Administrator session to manage all customer &amp; seller support tickets.
                </p>
              </div>
            ) : !isAdminActor && (!currentUser || !activeActorId) ? (
              <div className="max-w-xl mx-auto bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto">
                  <Lock className="w-6 h-6" />
                </div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {isSellerActor ? 'Seller Complaint Desk' : 'Private Ticket Tracker'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-500">
                  {isSellerActor
                    ? 'Sign in with your verified Seller account to view order-related complaints linked to your products and submit supporting proof.'
                    : 'Sign in to view your personal support tickets, live statuses, message threads, and previous support history.'}
                </p>
                {onRequireLogin && (
                  <button
                    type="button"
                    onClick={onRequireLogin}
                    className="px-5 py-2.5 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs sm:text-sm font-extrabold transition cursor-pointer"
                  >
                    Sign In Now
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Seller Isolation Banner */}
                {isSellerActor && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-white border border-blue-200 text-[#2874F0] flex items-center justify-center shrink-0 mt-0.5">
                        <Store className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                            Seller-Isolated Order Complaints
                          </p>
                          <span className="font-mono text-[10px] font-bold bg-white border border-blue-200 text-[#2874F0] px-2 py-0.5 rounded">
                            Seller ID: {activeActorId}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          Showing only order-related complaints assigned or linked to your products. Reply where authorized, attach proof images (JPEG/PNG/WEBP, max 2 MB), and track live resolution.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-bold text-emerald-700 bg-white border border-emerald-200 px-2.5 py-1 rounded-lg shrink-0">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Strict Seller Isolation</span>
                    </div>
                  </div>
                )}

                {/* Admin Quick Performance Strip */}
                {isAdminActor && (
                  <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[#2874F0]" />
                        <span className="text-slate-500 font-semibold">Open:</span>
                        <span className="font-extrabold text-slate-900 tabular-nums">
                          {performanceSummary.openCount}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                        <span className="text-slate-500 font-semibold">Resolved/Closed:</span>
                        <span className="font-extrabold text-emerald-700 tabular-nums">
                          {performanceSummary.totalResolved}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-rose-600" />
                        <span className="text-slate-500 font-semibold">Escalated:</span>
                        <span className="font-extrabold text-rose-700 tabular-nums">
                          {performanceSummary.escalatedCount}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span className="text-slate-500 font-semibold">Avg Resolution:</span>
                        <span className="font-extrabold text-slate-900 tabular-nums">
                          {formatDurationHours(performanceSummary.overallAvgResolutionHours)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('summary')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2874F0] text-xs font-extrabold transition cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Performance Summary</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportCsv(hasActiveAdminFilters ? 'filtered' : 'all')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-blue-300 bg-white text-slate-700 hover:text-[#2874F0] text-xs font-bold transition cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{hasActiveAdminFilters ? 'Export Filtered CSV' : 'Export CSV'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Status Summary Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {ALL_STATUSES.map((st) => {
                    const isSelected = statusFilter === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStatusFilter(isSelected ? 'All' : st)}
                        className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50/70 border-[#2874F0] ring-1 ring-[#2874F0]/30'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                            <span
                              className={`w-2 h-2 rounded-full ${getStatusDotClasses(st)}`}
                            />
                            {st}
                          </span>
                          <span className="text-base font-extrabold text-slate-900 tabular-nums">
                            {ticketStats.counts[st]}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Tracker Filter Controls */}
                <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(isAdminActor
                        ? ([
                            { id: 'all', label: `All (${ticketStats.total})` },
                            { id: 'active', label: `Active (${ticketStats.active})` },
                            { id: 'escalated', label: `Escalated (${ticketStats.counts.Escalated})` },
                            { id: 'unassigned', label: `Unassigned (${ticketStats.unassigned})` },
                            { id: 'history', label: `Resolved (${ticketStats.history})` },
                          ] as const)
                        : ([
                            { id: 'all', label: `All (${ticketStats.total})` },
                            { id: 'active', label: `Active (${ticketStats.active})` },
                            { id: 'history', label: `Support History (${ticketStats.history})` },
                          ] as const)
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setTrackerViewFilter(tab.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                            trackerViewFilter === tab.id
                              ? tab.id === 'escalated'
                                ? 'bg-rose-600 text-white'
                                : 'bg-[#2874F0] text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 flex-1 sm:flex-initial min-w-[220px]">
                      <div className="relative flex-1 sm:w-72">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={trackerSearch}
                          onChange={(e) => setTrackerSearch(e.target.value)}
                          placeholder={
                            isAdminActor
                              ? 'Search Ticket ID (SB-TKT-...), Order, Customer, Seller...'
                              : isSellerActor
                              ? 'Search Ticket ID, Order ID, Product...'
                              : 'Search Ticket ID, category, Order ID...'
                          }
                          className="w-full rounded-lg border border-slate-300 bg-slate-50/70 focus:bg-white pl-8 pr-7 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2874F0] focus:outline-none"
                        />
                        {trackerSearch && (
                          <button
                            type="button"
                            onClick={() => setTrackerSearch('')}
                            aria-label="Clear ticket search"
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Admin & Seller Status / Category / Staff Filter Row */}
                  {(isAdminActor || isSellerActor) && (
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 mr-1">
                        <Filter className="w-3.5 h-3.5" />
                        Filters:
                      </span>

                      <select
                        aria-label="Filter by Status"
                        value={statusFilter}
                        onChange={(e) =>
                          setStatusFilter(e.target.value as 'All' | SupportTicketLiveStatus)
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#2874F0] focus:outline-none"
                      >
                        <option value="All">All Statuses</option>
                        {ALL_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st} ({ticketStats.counts[st]})
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Filter by Category"
                        value={categoryFilter}
                        onChange={(e) =>
                          setCategoryFilter(
                            e.target.value as 'All' | SupportTicketCategoryOption
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#2874F0] focus:outline-none"
                      >
                        <option value="All">All Categories</option>
                        {TICKET_CATEGORIES.filter((c) =>
                          isSellerActor ? ORDER_RELATED_CATEGORIES.has(c.value) : true
                        ).map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.value}
                          </option>
                        ))}
                      </select>

                      {isAdminActor && (
                        <select
                          aria-label="Filter by Assigned Staff"
                          value={staffFilter}
                          onChange={(e) => setStaffFilter(e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#2874F0] focus:outline-none"
                        >
                          <option value="All">All Support Staff</option>
                          <option value="Unassigned">Unassigned Only</option>
                          {availableStaffFilterOptions.map((staff) => (
                            <option key={staff} value={staff}>
                              {staff}
                            </option>
                          ))}
                        </select>
                      )}

                      {hasActiveAdminFilters && (
                        <button
                          type="button"
                          onClick={() => {
                            setStatusFilter('All');
                            setCategoryFilter('All');
                            setStaffFilter('All');
                            setTrackerViewFilter('all');
                            setTrackerSearch('');
                          }}
                          className="text-[11px] font-bold text-[#2874F0] hover:underline ml-auto cursor-pointer"
                        >
                          Reset all filters
                        </button>
                      )}
                    </div>
                  )}

                  {!isAdminActor && !isSellerActor && statusFilter !== 'All' && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setStatusFilter('All')}
                        className="text-[11px] font-bold text-[#2874F0] hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Clear filter
                      </button>
                    </div>
                  )}
                </div>

                {/* Master-Detail Split Layout */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  {/* Left: Ticket List */}
                  <div
                    className={`lg:col-span-5 space-y-2.5 ${
                      selectedTicket ? 'hidden lg:block' : 'block'
                    }`}
                  >
                    {loadingTickets ? (
                      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
                        <RefreshCw className="w-5 h-5 text-[#2874F0] animate-spin mx-auto mb-2" />
                        <p className="text-xs font-semibold text-slate-500">
                          {isSellerActor
                            ? 'Loading complaints assigned to your Seller ID...'
                            : 'Loading support tickets...'}
                        </p>
                      </div>
                    ) : filteredTickets.length === 0 ? (
                      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
                        <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                          {trackerViewFilter === 'history' ? (
                            <History className="w-5 h-5" />
                          ) : isSellerActor ? (
                            <Store className="w-5 h-5" />
                          ) : (
                            <Ticket className="w-5 h-5" />
                          )}
                        </div>
                        <div>
                          <p className="text-sm font-extrabold text-slate-800">
                            {trackerViewFilter === 'history'
                              ? 'No past resolved or closed tickets yet'
                              : isSellerActor
                              ? 'No order complaints linked to your products'
                              : 'No support tickets found'}
                          </p>
                          <p className="text-xs text-slate-500 mt-1">
                            {isAdminActor
                              ? hasActiveAdminFilters
                                ? 'Try clearing your Ticket ID search or status/category filters.'
                                : 'Tickets raised by customers or sellers will appear here in real time.'
                              : isSellerActor
                              ? 'When customers raise order, delivery, return, or product complaints linked to your Seller ID, they appear here automatically.'
                              : 'Need assistance with an order, payment, or delivery? Create your first ticket.'}
                          </p>
                        </div>
                        {!isAdminActor && !isSellerActor && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('create')}
                            className="px-4 py-2 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold cursor-pointer"
                          >
                            Create Support Ticket
                          </button>
                        )}
                      </div>
                    ) : (
                      filteredTickets.map((ticket) => {
                        const active = selectedTicket?.ticketId === ticket.ticketId;
                        const lastMsg = ticket.messages[ticket.messages.length - 1];
                        const sellerCanReplyCard = isSellerAuthorizedToReply(ticket);
                        return (
                          <button
                            key={ticket.ticketId}
                            type="button"
                            onClick={() => {
                              setSelectedTicketId(ticket.ticketId);
                              setDetailSubTab('thread');
                            }}
                            className={`w-full text-left rounded-xl border p-3.5 transition cursor-pointer ${
                              active
                                ? 'bg-blue-50/60 border-[#2874F0] shadow-xs'
                                : ticket.status === 'Escalated'
                                ? 'bg-white border-rose-200 hover:border-rose-400'
                                : 'bg-white border-slate-200 hover:border-blue-300'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                <span className="font-mono text-xs font-extrabold text-[#2874F0]">
                                  {ticket.ticketId}
                                </span>
                                {ticket.orderReference && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                                    <Package className="w-3 h-3" />
                                    {ticket.orderReference}
                                  </span>
                                )}
                                {ticket.escalationLevel && ticket.status === 'Escalated' && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">
                                    <AlertTriangle className="w-2.5 h-2.5" />
                                    {ticket.escalationLevel}
                                  </span>
                                )}
                              </div>
                              <span
                                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] font-extrabold shrink-0 ${getStatusBadgeClasses(
                                  ticket.status
                                )}`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${getStatusDotClasses(
                                    ticket.status
                                  )}`}
                                />
                                {ticket.status}
                              </span>
                            </div>

                            <p className="text-xs sm:text-sm font-bold text-slate-900 mt-2 line-clamp-1">
                              {ticket.subject}
                            </p>
                            <p className="text-[11px] font-semibold text-slate-500 mt-0.5">
                              {ticket.category}
                              {isAdminActor ? ` · ${ticket.customerName}` : ''}
                              {isSellerActor && ticket.linkedProductNames && ticket.linkedProductNames.length > 0
                                ? ` · ${ticket.linkedProductNames[0]}`
                                : ''}
                            </p>

                            {/* Role-specific metadata row */}
                            {(isAdminActor || isSellerActor) && (
                              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                {isAdminActor && (
                                  <span
                                    className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                      ticket.assignedStaff
                                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                                    }`}
                                  >
                                    <UserCog className="w-2.5 h-2.5" />
                                    {ticket.assignedStaff || 'Unassigned'}
                                  </span>
                                )}
                                {isAdminActor && ticket.sellerId && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded">
                                    <Store className="w-2.5 h-2.5" />
                                    Seller linked
                                  </span>
                                )}
                                {isSellerActor && (
                                  <span
                                    className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                      sellerCanReplyCard
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : 'bg-slate-100 text-slate-600 border-slate-200'
                                    }`}
                                  >
                                    {sellerCanReplyCard ? (
                                      <>
                                        <CheckCircle2 className="w-2.5 h-2.5" />
                                        Reply Authorized
                                      </>
                                    ) : (
                                      <>
                                        <Lock className="w-2.5 h-2.5" />
                                        {ticket.status === 'Resolved' || ticket.status === 'Closed'
                                          ? 'Resolution Finalized'
                                          : 'Tracking Only'}
                                      </>
                                    )}
                                  </span>
                                )}
                              </div>
                            )}

                            {lastMsg && (
                              <p className="text-xs text-slate-600 mt-1.5 line-clamp-2">
                                {lastMsg.body}
                              </p>
                            )}

                            <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {formatDateTime(ticket.updatedAt)}
                              </span>
                              <span className="inline-flex items-center gap-2 font-semibold text-slate-500">
                                {ticket.attachment && (
                                  <span className="inline-flex items-center gap-0.5 text-[#2874F0]">
                                    <Paperclip className="w-3 h-3" />
                                    Proof
                                  </span>
                                )}
                                <span className="inline-flex items-center gap-1">
                                  <MessageSquare className="w-3 h-3" />
                                  {ticket.messages.length}
                                </span>
                                {isAdminActor && ticket.auditLog && ticket.auditLog.length > 0 && (
                                  <span className="inline-flex items-center gap-0.5 text-slate-500">
                                    <ClipboardList className="w-3 h-3" />
                                    {ticket.auditLog.length}
                                  </span>
                                )}
                              </span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {/* Right: Selected Ticket Detail, Management Controls, Thread & Audit History */}
                  <div
                    className={`lg:col-span-7 ${
                      selectedTicket ? 'block' : 'hidden lg:block'
                    }`}
                  >
                    {!selectedTicket ? (
                      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2.5">
                        <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto">
                          <MessageSquare className="w-6 h-6" />
                        </div>
                        <p className="text-sm font-extrabold text-slate-900">
                          {isAdminActor
                            ? 'Select a support ticket to manage, assign, reply, or escalate'
                            : isSellerActor
                            ? 'Select an order complaint to review details, attach proof, & track resolution'
                            : 'Select a ticket to view live status & message thread'}
                        </p>
                        <p className="text-xs text-slate-500 max-w-sm mx-auto">
                          {isAdminActor
                            ? 'Click any ticket on the left to assign support staff, change status, review full audit & complaint history, or escalate unresolved cases.'
                            : isSellerActor
                            ? 'Click any complaint on the left to inspect customer order details, upload proof images (JPEG/PNG/WEBP, max 2 MB), and monitor resolution status.'
                            : 'Click any ticket on the left to read replies, check live progress, view attached photos, or post a follow-up message.'}
                        </p>
                      </div>
                    ) : (
                      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
                        {/* Mobile Back Bar */}
                        <div className="lg:hidden px-4 py-2.5 border-b border-slate-100 bg-slate-50">
                          <button
                            type="button"
                            onClick={() => setSelectedTicketId(null)}
                            className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#2874F0] cursor-pointer"
                          >
                            <ChevronLeft className="w-4 h-4" />
                            <span>Back to Tickets</span>
                          </button>
                        </div>

                        {/* Ticket Meta Header */}
                        <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-extrabold text-[#2874F0] bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">
                                  {selectedTicket.ticketId}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyTicketId(selectedTicket.ticketId)}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-[#2874F0] cursor-pointer"
                                >
                                  <Copy className="w-3 h-3" />
                                  <span>
                                    {copiedTicketId === selectedTicket.ticketId
                                      ? 'Copied'
                                      : 'Copy'}
                                  </span>
                                </button>
                                <span className="text-[11px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
                                  {selectedTicket.category}
                                </span>
                                {selectedTicket.orderReference && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                                    <Package className="w-3 h-3 text-amber-600" />
                                    Order {selectedTicket.orderReference}
                                  </span>
                                )}
                              </div>
                              <h4 className="text-sm sm:text-base font-extrabold text-slate-900 break-words">
                                {selectedTicket.subject}
                              </h4>
                              <p className="text-[11px] text-slate-500">
                                Raised {formatDateTime(selectedTicket.createdAt)}
                                {isAdminActor && (
                                  <>
                                    {' '}
                                    · Customer:{' '}
                                    <span className="font-semibold text-slate-700">
                                      {selectedTicket.customerName}
                                    </span>
                                    {selectedTicket.customerEmail
                                      ? ` (${selectedTicket.customerEmail})`
                                      : ''}
                                    {selectedTicket.customerPhone
                                      ? ` · ${selectedTicket.customerPhone}`
                                      : ''}
                                  </>
                                )}
                                {isSellerActor && (
                                  <>
                                    {' '}
                                    · Buyer:{' '}
                                    <span className="font-semibold text-slate-700">
                                      {selectedTicket.customerName}
                                    </span>
                                  </>
                                )}
                              </p>

                              {/* Linked Products & Assigned Staff Badges */}
                              {((selectedTicket.linkedProductNames &&
                                selectedTicket.linkedProductNames.length > 0) ||
                                selectedTicket.assignedStaff) && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                  {selectedTicket.assignedStaff && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                                      <UserCog className="w-3 h-3" />
                                      Staff: {selectedTicket.assignedStaff}
                                    </span>
                                  )}
                                  {selectedTicket.linkedProductNames?.map((prod) => (
                                    <span
                                      key={prod}
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md"
                                    >
                                      <Package className="w-3 h-3 text-slate-500" />
                                      {prod}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>

                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-extrabold shrink-0 ${getStatusBadgeClasses(
                                selectedTicket.status
                              )}`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full ${getStatusDotClasses(
                                  selectedTicket.status
                                )}`}
                              />
                              {selectedTicket.status}
                            </span>
                          </div>

                          {/* Escalation Alert Banner (visible when escalated) */}
                          {(selectedTicket.status === 'Escalated' || selectedTicket.escalationReason) && (
                            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 flex items-start gap-2.5">
                              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                              <div className="min-w-0 text-xs">
                                <p className="font-extrabold text-rose-900">
                                  Escalated Complaint
                                  {selectedTicket.escalationLevel
                                    ? ` · ${selectedTicket.escalationLevel}`
                                    : ''}
                                </p>
                                {selectedTicket.escalationReason && (
                                  <p className="text-rose-800 mt-0.5">
                                    {selectedTicket.escalationReason}
                                  </p>
                                )}
                                {(selectedTicket.escalatedBy || selectedTicket.escalatedAt) && (
                                  <p className="text-[11px] text-rose-700 mt-1">
                                    {selectedTicket.escalatedBy
                                      ? `Escalated by ${selectedTicket.escalatedBy}`
                                      : 'Escalated'}
                                    {selectedTicket.escalatedAt
                                      ? ` on ${formatDateTime(selectedTicket.escalatedAt)}`
                                      : ''}
                                  </p>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Live Status Timeline */}
                          <div className="pt-1">
                            <div className="grid grid-cols-5 gap-1">
                              {ALL_STATUSES.map((step, idx) => {
                                const currentIdx = ALL_STATUSES.indexOf(selectedTicket.status);
                                const reached = idx <= currentIdx;
                                const isCurrent = step === selectedTicket.status;
                                return (
                                  <div key={step} className="space-y-1">
                                    <div
                                      className={`h-1.5 rounded-full transition ${
                                        isCurrent
                                          ? step === 'Escalated'
                                            ? 'bg-rose-500'
                                            : step === 'Resolved'
                                            ? 'bg-emerald-500'
                                            : step === 'Closed'
                                            ? 'bg-slate-600'
                                            : 'bg-[#2874F0]'
                                          : reached
                                          ? 'bg-blue-300'
                                          : 'bg-slate-200'
                                      }`}
                                    />
                                    <p
                                      className={`text-[10px] truncate ${
                                        isCurrent
                                          ? 'font-extrabold text-slate-900'
                                          : 'font-medium text-slate-400'
                                      }`}
                                    >
                                      {step}
                                    </p>
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          {/* Resolution Summary Notice (Seller & Customer clarity) */}
                          {(selectedTicket.status === 'Resolved' ||
                            selectedTicket.status === 'Closed') && (
                            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-900">
                              <span className="inline-flex items-center gap-1.5 font-bold">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                Resolution Status: {selectedTicket.status}
                                {selectedTicket.resolvedAt
                                  ? ` · ${formatDateTime(selectedTicket.resolvedAt)}`
                                  : ''}
                              </span>
                              <span className="font-extrabold tabular-nums">
                                Resolution Time:{' '}
                                {formatDurationHours(getTicketResolutionHours(selectedTicket))}
                              </span>
                            </div>
                          )}

                          {/* Admin Management Controls: Status, Staff Assignment, Seller Link & Escalation */}
                          {isAdminActor && (
                            <div className="pt-3 border-t border-slate-100 space-y-3">
                              {/* Row 1: Update Status + Escalate Action */}
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wider mr-1">
                                    Status:
                                  </span>
                                  {ALL_STATUSES.map((st) => (
                                    <button
                                      key={st}
                                      type="button"
                                      disabled={updatingStatus || selectedTicket.status === st}
                                      onClick={() => handleAdminStatusChange(st)}
                                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer disabled:cursor-default ${
                                        selectedTicket.status === st
                                          ? getStatusBadgeClasses(st)
                                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                      }`}
                                    >
                                      {st}
                                    </button>
                                  ))}
                                </div>

                                {selectedTicket.status !== 'Resolved' &&
                                  selectedTicket.status !== 'Closed' && (
                                    <button
                                      type="button"
                                      onClick={() => setShowEscalateForm((prev) => !prev)}
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition cursor-pointer ${
                                        showEscalateForm
                                          ? 'bg-rose-600 text-white border-rose-600'
                                          : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                                      }`}
                                    >
                                      <AlertTriangle className="w-3.5 h-3.5" />
                                      <span>
                                        {selectedTicket.status === 'Escalated'
                                          ? 'Update Escalation'
                                          : 'Escalate Complaint'}
                                      </span>
                                    </button>
                                  )}
                              </div>

                              {/* Inline Escalation Drawer */}
                              {showEscalateForm && (
                                <form
                                  onSubmit={handleEscalateTicket}
                                  className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 space-y-2.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-xs font-extrabold text-rose-900 flex items-center gap-1.5">
                                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                                      Escalate Unresolved Complaint ({selectedTicket.ticketId})
                                    </p>
                                    <button
                                      type="button"
                                      onClick={() => setShowEscalateForm(false)}
                                      className="text-rose-700 hover:text-rose-900 cursor-pointer"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    <div>
                                      <label className="block text-[11px] font-bold text-rose-900 mb-1">
                                        Escalation Tier
                                      </label>
                                      <select
                                        value={escalationLevel}
                                        onChange={(e) =>
                                          setEscalationLevel(
                                            e.target.value as TicketEscalationLevel
                                          )
                                        }
                                        className="w-full rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-rose-500 focus:outline-none"
                                      >
                                        {ESCALATION_LEVELS.map((lvl) => (
                                          <option key={lvl.value} value={lvl.value}>
                                            {lvl.value}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    <div>
                                      <label className="block text-[11px] font-bold text-rose-900 mb-1">
                                        Route to Specialist
                                      </label>
                                      <select
                                        value={escalationAssignTo}
                                        onChange={(e) => setEscalationAssignTo(e.target.value)}
                                        className="w-full rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-rose-500 focus:outline-none"
                                      >
                                        {SUPPORT_STAFF_ROSTER.map((s) => (
                                          <option key={s.name} value={s.name}>
                                            {s.name} ({s.team})
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </div>

                                  <div>
                                    <label className="block text-[11px] font-bold text-rose-900 mb-1">
                                      Escalation Reason <span className="text-rose-600">*</span>
                                    </label>
                                    <textarea
                                      rows={2}
                                      maxLength={400}
                                      value={escalationReason}
                                      onChange={(e) => setEscalationReason(e.target.value)}
                                      placeholder="Explain why this complaint is being escalated (e.g., Seller non-responsive > 48h, high-value refund SLA breach)..."
                                      className="w-full rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-rose-500 focus:outline-none resize-none"
                                      required
                                    />
                                  </div>

                                  <div className="flex items-center justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setShowEscalateForm(false)}
                                      className="px-3 py-1.5 rounded-lg border border-rose-200 bg-white text-xs font-bold text-rose-800 hover:bg-rose-100/50 cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="submit"
                                      disabled={escalatingTicket || escalationReason.trim().length < 6}
                                      className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
                                    >
                                      {escalatingTicket ? 'Escalating...' : 'Confirm Escalation'}
                                    </button>
                                  </div>
                                </form>
                              )}

                              {/* Row 2: Assign Support Staff + Link/Authorize Seller */}
                              <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
                                {/* Assign Support Staff */}
                                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-extrabold text-slate-700 flex items-center gap-1">
                                      <UserCog className="w-3.5 h-3.5 text-[#2874F0]" />
                                      Assign Support Staff
                                    </span>
                                    <button
                                      type="button"
                                      disabled={assigningStaff}
                                      onClick={() =>
                                        handleAssignStaff(
                                          adminName?.trim() || currentUser?.name || 'Smart Basket Admin'
                                        )
                                      }
                                      className="text-[10px] font-extrabold text-[#2874F0] hover:underline cursor-pointer"
                                    >
                                      Assign to Me
                                    </button>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <select
                                      aria-label="Select support staff"
                                      value={assignStaffValue}
                                      onChange={(e) => setAssignStaffValue(e.target.value)}
                                      className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#2874F0] focus:outline-none"
                                    >
                                      <option value="">Select staff member...</option>
                                      {SUPPORT_STAFF_ROSTER.map((s) => (
                                        <option key={s.name} value={s.name}>
                                          {s.name} · {s.team}
                                        </option>
                                      ))}
                                      <option value="__custom__">Other / Custom staff name...</option>
                                    </select>
                                    <button
                                      type="button"
                                      disabled={
                                        assigningStaff ||
                                        (!assignStaffValue ||
                                          (assignStaffValue === '__custom__' &&
                                            !customStaffName.trim()))
                                      }
                                      onClick={() => handleAssignStaff()}
                                      className="px-3 py-1.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] disabled:opacity-50 text-white text-xs font-extrabold shrink-0 cursor-pointer"
                                    >
                                      {assigningStaff ? '...' : 'Assign'}
                                    </button>
                                  </div>
                                  {assignStaffValue === '__custom__' && (
                                    <input
                                      type="text"
                                      value={customStaffName}
                                      onChange={(e) => setCustomStaffName(e.target.value)}
                                      maxLength={60}
                                      placeholder="Enter staff name (e.g., Neha Kapoor)"
                                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2874F0] focus:outline-none"
                                    />
                                  )}
                                </div>

                                {/* Seller Linkage & Reply Authorization */}
                                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-extrabold text-slate-700 flex items-center gap-1">
                                      <Store className="w-3.5 h-3.5 text-[#2874F0]" />
                                      Seller Access &amp; Linking
                                    </span>
                                    {selectedTicket.sellerId && (
                                      <button
                                        type="button"
                                        onClick={handleToggleSellerReplyAuth}
                                        className={`px-2 py-0.5 rounded text-[10px] font-extrabold border transition cursor-pointer ${
                                          selectedTicket.sellerReplyAuthorized === false
                                            ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                                            : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                        }`}
                                      >
                                        {selectedTicket.sellerReplyAuthorized === false
                                          ? 'Seller Reply: Restricted'
                                          : 'Seller Reply: Authorized'}
                                      </button>
                                    )}
                                  </div>
                                  <form
                                    onSubmit={handleLinkSellerToTicket}
                                    className="flex items-center gap-1.5"
                                  >
                                    <input
                                      type="text"
                                      value={sellerLinkInput}
                                      onChange={(e) => setSellerLinkInput(e.target.value)}
                                      maxLength={80}
                                      placeholder={
                                        selectedTicket.sellerIds &&
                                        selectedTicket.sellerIds.length > 0
                                          ? `Linked: ${selectedTicket.sellerIds.join(', ')} (add ID)`
                                          : 'Link Seller ID for Seller View...'
                                      }
                                      className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2874F0] focus:outline-none"
                                    />
                                    <button
                                      type="submit"
                                      disabled={linkingSeller || !sellerLinkInput.trim()}
                                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:border-[#2874F0] hover:text-[#2874F0] disabled:opacity-50 text-slate-700 text-xs font-bold shrink-0 cursor-pointer"
                                    >
                                      {linkingSeller ? '...' : 'Link'}
                                    </button>
                                  </form>
                                </div>
                              </div>

                              {/* Admin Detail Sub-Tabs: Thread vs Full Audit & Complaint History */}
                              <div className="flex items-center gap-1.5 pt-1">
                                <button
                                  type="button"
                                  onClick={() => setDetailSubTab('thread')}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                                    detailSubTab === 'thread'
                                      ? 'bg-[#2874F0] text-white'
                                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                                  }`}
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  <span>Conversation ({selectedTicket.messages.length})</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDetailSubTab('audit')}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                                    detailSubTab === 'audit'
                                      ? 'bg-[#2874F0] text-white'
                                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                                  }`}
                                >
                                  <ClipboardList className="w-3.5 h-3.5" />
                                  <span>
                                    Audit &amp; Complaint History (
                                    {(selectedTicket.auditLog || []).length +
                                      relatedComplaintHistory.length}
                                    )
                                  </span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Body: Either Admin Audit & Complaint History OR Live Message Thread */}
                        {isAdminActor && detailSubTab === 'audit' ? (
                          <div className="p-4 sm:p-5 space-y-5 max-h-[460px] overflow-y-auto bg-slate-50/60">
                            {/* Section 1: Immutable Ticket Audit Trail */}
                            <div className="space-y-2.5">
                              <div className="flex items-center justify-between">
                                <h5 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                                  <ClipboardList className="w-4 h-4 text-[#2874F0]" />
                                  Full Ticket Audit Trail ({(selectedTicket.auditLog || []).length})
                                </h5>
                                <span className="text-[11px] font-semibold text-slate-500">
                                  Ticket {selectedTicket.ticketId}
                                </span>
                              </div>

                              <div className="space-y-2">
                                {(selectedTicket.auditLog || []).map((entry) => (
                                  <div
                                    key={entry.id}
                                    className="rounded-xl border border-slate-200 bg-white p-3 flex items-start justify-between gap-3"
                                  >
                                    <div className="min-w-0 space-y-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span
                                          className={`text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded ${
                                            entry.action === 'escalated'
                                              ? 'bg-rose-100 text-rose-700'
                                              : entry.action === 'assigned'
                                              ? 'bg-indigo-100 text-indigo-700'
                                              : entry.action === 'status_changed'
                                              ? 'bg-blue-100 text-[#2874F0]'
                                              : entry.action === 'seller_linked' ||
                                                entry.action === 'seller_reply_toggled'
                                              ? 'bg-amber-100 text-amber-800'
                                              : 'bg-slate-100 text-slate-700'
                                          }`}
                                        >
                                          {entry.action.replace(/_/g, ' ')}
                                        </span>
                                        <span className="text-xs font-extrabold text-slate-900">
                                          {entry.summary}
                                        </span>
                                      </div>

                                      {(entry.fromValue || entry.toValue) && (
                                        <p className="text-[11px] text-slate-600">
                                          {entry.fromValue ? (
                                            <>
                                              <span className="font-semibold text-slate-500">
                                                {entry.fromValue}
                                              </span>
                                              <span className="mx-1.5 text-slate-400">→</span>
                                            </>
                                          ) : null}
                                          {entry.toValue && (
                                            <span className="font-bold text-slate-900">
                                              {entry.toValue}
                                            </span>
                                          )}
                                        </p>
                                      )}

                                      {entry.details && (
                                        <p className="text-xs text-slate-600 break-words">
                                          {entry.details}
                                        </p>
                                      )}

                                      <p className="text-[10px] text-slate-400">
                                        By{' '}
                                        <span className="font-semibold text-slate-600">
                                          {entry.actorName}
                                        </span>{' '}
                                        ({entry.actorRole})
                                      </p>
                                    </div>
                                    <span className="text-[10px] font-semibold text-slate-400 whitespace-nowrap shrink-0">
                                      {formatDateTime(entry.createdAt)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>

                            {/* Section 2: Related Complaint History (Same Customer or Order) */}
                            <div className="space-y-2.5 pt-2 border-t border-slate-200">
                              <h5 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                                <History className="w-4 h-4 text-[#2874F0]" />
                                Related Customer &amp; Order Complaint History (
                                {relatedComplaintHistory.length})
                              </h5>

                              {relatedComplaintHistory.length === 0 ? (
                                <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500">
                                  No previous or duplicate complaints found for this customer or order.
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  {relatedComplaintHistory.map((hist) => (
                                    <div
                                      key={hist.ticketId}
                                      className="rounded-xl border border-slate-200 bg-white p-3 flex flex-wrap items-center justify-between gap-2"
                                    >
                                      <div className="min-w-0 space-y-0.5">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="font-mono text-xs font-extrabold text-[#2874F0]">
                                            {hist.ticketId}
                                          </span>
                                          <span
                                            className={`px-1.5 py-0.5 rounded border text-[10px] font-extrabold ${getStatusBadgeClasses(
                                              hist.status
                                            )}`}
                                          >
                                            {hist.status}
                                          </span>
                                          <span className="text-[11px] font-semibold text-slate-500">
                                            {hist.category}
                                          </span>
                                          {hist.orderReference && (
                                            <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                                              {hist.orderReference}
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-xs font-bold text-slate-900 truncate">
                                          {hist.subject}
                                        </p>
                                        <p className="text-[10px] text-slate-400">
                                          Created {formatDateTime(hist.createdAt)} ·{' '}
                                          {hist.messages.length} messages
                                        </p>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedTicketId(hist.ticketId);
                                          setDetailSubTab('thread');
                                        }}
                                        className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-[#2874F0] hover:bg-blue-100 text-xs font-bold cursor-pointer"
                                      >
                                        Open Ticket
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        ) : (
                          <>
                            {/* Message Thread */}
                            <div className="p-4 sm:p-5 space-y-3.5 max-h-[380px] overflow-y-auto bg-slate-50/60">
                              {selectedTicket.messages.map((msg) => {
                                if (msg.senderRole === 'system') {
                                  return (
                                    <div key={msg.id} className="text-center py-1">
                                      <span className="inline-block text-[11px] font-semibold text-slate-600 bg-slate-200/70 px-3 py-1 rounded-lg">
                                        {msg.body} · {formatDateTime(msg.createdAt)}
                                      </span>
                                    </div>
                                  );
                                }

                                const isSupportSide = msg.senderRole === 'admin';
                                const isSellerMsg = msg.senderRole === 'seller';
                                const alignRight = isAdminActor
                                  ? isSupportSide
                                  : isSellerActor
                                  ? isSellerMsg
                                  : !isSupportSide && !isSellerMsg;

                                return (
                                  <div
                                    key={msg.id}
                                    className={`flex ${alignRight ? 'justify-end' : 'justify-start'}`}
                                  >
                                    <div
                                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 border shadow-2xs space-y-1.5 ${
                                        isSupportSide
                                          ? 'bg-[#2874F0] text-white border-[#2874F0]'
                                          : isSellerMsg
                                          ? 'bg-amber-50/80 text-slate-900 border-amber-200'
                                          : 'bg-white text-slate-800 border-slate-200'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-3 text-[10px]">
                                        <span
                                          className={`font-extrabold flex items-center gap-1 flex-wrap ${
                                            isSupportSide
                                              ? 'text-[#FFE500]'
                                              : isSellerMsg
                                              ? 'text-amber-800'
                                              : 'text-[#2874F0]'
                                          }`}
                                        >
                                          {isSupportSide ? (
                                            <Sparkles className="w-3 h-3" />
                                          ) : isSellerMsg ? (
                                            <Store className="w-3 h-3" />
                                          ) : (
                                            <UserCheck className="w-3 h-3" />
                                          )}
                                          <span>
                                            {msg.senderName}
                                            {isSupportSide
                                              ? ' (Support Team)'
                                              : isSellerMsg
                                              ? ' (Seller)'
                                              : ' (Customer)'}
                                          </span>
                                          {isSupportSide && msg.targetAudience && (
                                            <span className="px-1.5 py-0.5 rounded bg-white/15 text-blue-50 text-[9px] font-bold">
                                              {msg.targetAudience === 'seller'
                                                ? 'To Seller'
                                                : msg.targetAudience === 'all'
                                                ? 'To Customer & Seller'
                                                : 'To Customer'}
                                            </span>
                                          )}
                                        </span>
                                        <span
                                          className={
                                            isSupportSide ? 'text-blue-100' : 'text-slate-400'
                                          }
                                        >
                                          {formatDateTime(msg.createdAt)}
                                        </span>
                                      </div>

                                      <p className="text-xs sm:text-sm whitespace-pre-wrap break-words leading-relaxed">
                                        {msg.body}
                                      </p>

                                      {msg.attachment && msg.attachment.dataUrl && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setLightboxImage({
                                              src: msg.attachment!.dataUrl,
                                              name: msg.attachment!.name,
                                            })
                                          }
                                          className="block mt-2 rounded-xl overflow-hidden border border-white/25 max-w-[220px] group relative cursor-pointer"
                                        >
                                          <img
                                            src={msg.attachment.dataUrl}
                                            alt={msg.attachment.name}
                                            className="w-full max-h-40 object-cover bg-white"
                                          />
                                          <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-bold flex items-center gap-1">
                                            <ZoomIn className="w-3 h-3" />
                                            View Proof
                                          </span>
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                              <div ref={threadEndRef} />
                            </div>

                            {/* Reply Composer (Role & Authorization Aware) */}
                            {isSellerActor && !isSellerAuthorizedToReply(selectedTicket) ? (
                              <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-start gap-2.5">
                                <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                                <p className="text-xs font-semibold text-slate-600">
                                  {selectedTicket.status === 'Resolved' ||
                                  selectedTicket.status === 'Closed'
                                    ? `This complaint is marked as ${selectedTicket.status}. Replies are closed—you can review the resolution timeline and proof images above.`
                                    : 'Seller replies are currently restricted by Admin for this ticket. You can continue tracking live resolution status updates here.'}
                                </p>
                              </div>
                            ) : selectedTicket.status === 'Closed' && !isAdminActor ? (
                              <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs font-semibold text-slate-600">
                                  This support ticket is closed. Need further help? Create a new ticket anytime.
                                </p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCategory(selectedTicket.category);
                                    setManualOrderRef(selectedTicket.orderReference || '');
                                    setActiveTab('create');
                                  }}
                                  className="px-3.5 py-1.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold cursor-pointer"
                                >
                                  New Follow-up Ticket
                                </button>
                              </div>
                            ) : (
                              <form
                                onSubmit={handleSendReply}
                                className="p-3.5 sm:p-4 border-t border-slate-200 bg-white space-y-2.5"
                              >
                                {/* Admin Target Audience Selector */}
                                {isAdminActor && (
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[11px] font-bold text-slate-500">
                                        Reply To:
                                      </span>
                                      {(
                                        [
                                          { id: 'customer', label: 'Customer' },
                                          { id: 'seller', label: 'Seller' },
                                          { id: 'all', label: 'Customer & Seller' },
                                        ] as const
                                      ).map((opt) => (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() => setAdminReplyAudience(opt.id)}
                                          className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition cursor-pointer ${
                                            adminReplyAudience === opt.id
                                              ? 'bg-blue-50 border-[#2874F0] text-[#2874F0]'
                                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                          }`}
                                        >
                                          {opt.label}
                                        </button>
                                      ))}
                                    </div>
                                    <span className="text-[10px] font-semibold text-slate-400">
                                      Proof attach: JPEG/PNG/WEBP · Max 2 MB
                                    </span>
                                  </div>
                                )}

                                {/* Seller Authorized Proof Upload Hint */}
                                {isSellerActor && (
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md">
                                      <ShieldCheck className="w-3.5 h-3.5" />
                                      Authorized Seller Reply
                                    </span>
                                    <span className="text-[11px] font-semibold text-slate-500">
                                      Attach dispatch/packaging proof · JPEG, PNG, WEBP (Max 2 MB)
                                    </span>
                                  </div>
                                )}

                                {replyAttachmentError && (
                                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800 flex items-center gap-2">
                                    <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                    <span className="flex-1">{replyAttachmentError}</span>
                                    <button
                                      type="button"
                                      onClick={() => setReplyAttachmentError(null)}
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}

                                {replyAttachment && (
                                  <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs">
                                    <FileImage className="w-4 h-4 text-emerald-700" />
                                    <span className="font-semibold text-slate-800 max-w-[180px] truncate">
                                      {replyAttachment.name}
                                    </span>
                                    <span className="text-[10px] text-slate-500">
                                      ({formatFileSize(replyAttachment.sizeBytes)})
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReplyAttachment(null);
                                        if (replyFileInputRef.current) {
                                          replyFileInputRef.current.value = '';
                                        }
                                      }}
                                      className="text-rose-600 hover:text-rose-800 cursor-pointer"
                                      aria-label="Remove reply attachment"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}

                                <div className="flex items-end gap-2">
                                  <input
                                    ref={replyFileInputRef}
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0] || null;
                                      void handleSelectReplyAttachmentFile(f);
                                    }}
                                    className="hidden"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => replyFileInputRef.current?.click()}
                                    title="Attach supporting proof image (JPEG, PNG, WEBP · Max 2 MB)"
                                    className="h-10 px-3 rounded-xl border border-slate-300 text-slate-600 hover:border-[#2874F0] hover:text-[#2874F0] inline-flex items-center justify-center gap-1.5 shrink-0 transition cursor-pointer"
                                  >
                                    <ImagePlus className="w-4 h-4" />
                                    {isSellerActor && (
                                      <span className="hidden sm:inline text-xs font-bold">
                                        Proof
                                      </span>
                                    )}
                                  </button>

                                  <textarea
                                    rows={2}
                                    maxLength={1500}
                                    value={replyText}
                                    onChange={(e) => setReplyText(e.target.value)}
                                    placeholder={
                                      isAdminActor
                                        ? adminReplyAudience === 'seller'
                                          ? 'Write an official support instruction to the Seller...'
                                          : adminReplyAudience === 'all'
                                          ? 'Write an official update visible to Customer & Seller...'
                                          : 'Write an official support reply to this Customer...'
                                        : isSellerActor
                                        ? 'Respond with dispatch/QC details or resolution notes and attach supporting proof...'
                                        : 'Type a reply in this ticket thread...'
                                    }
                                    className="flex-1 rounded-xl border border-slate-300 bg-slate-50/60 focus:bg-white px-3.5 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2874F0] focus:outline-none focus:ring-2 focus:ring-blue-100 resize-none"
                                  />

                                  <button
                                    type="submit"
                                    disabled={sendingReply || (!replyText.trim() && !replyAttachment)}
                                    className="h-10 px-4 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 transition cursor-pointer"
                                  >
                                    <Send className="w-3.5 h-3.5" />
                                    <span>{sendingReply ? 'Sending...' : 'Reply'}</span>
                                  </button>
                                </div>
                              </form>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ==================== TAB 4: ADMIN SUPPORT PERFORMANCE SUMMARY & CSV EXPORT ==================== */}
        {activeTab === 'summary' && isAdminActor && (
          <div className="space-y-5 max-w-6xl mx-auto">
            {/* Summary Header + CSV Export Controls */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-[#2874F0]" />
                  Admin Support Performance Summary
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Live overview of open, resolved, and escalated tickets with category-wise average resolution breakdown and CSV report export.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {hasActiveAdminFilters && (
                  <button
                    type="button"
                    onClick={() => handleExportCsv('filtered')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#2874F0] text-xs font-extrabold transition cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Export Filtered ({filteredTickets.length}) CSV</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExportCsv('all')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold shadow-xs transition cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Export Full Report CSV ({visibleTickets.length})</span>
                </button>
              </div>
            </div>

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500">Total Open Tickets</span>
                  <span className="w-8 h-8 rounded-lg bg-blue-50 text-[#2874F0] flex items-center justify-center">
                    <Ticket className="w-4 h-4" />
                  </span>
                </div>
                <p className="text-2xl font-black text-slate-900 tabular-nums">
                  {performanceSummary.openCount}
                </p>
                <p className="text-[11px] text-slate-500">
                  <span className="font-bold text-amber-700">
                    {performanceSummary.inProgressCount} In Progress
                  </span>{' '}
                  · {performanceSummary.totalActive} total active
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500">Total Resolved Tickets</span>
                  <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <CheckCircle2 className="w-4 h-4" />
                  </span>
                </div>
                <p className="text-2xl font-black text-emerald-700 tabular-nums">
                  {performanceSummary.totalResolved}
                </p>
                <p className="text-[11px] text-slate-500">
                  {performanceSummary.resolvedOnlyCount} Resolved · {performanceSummary.closedOnlyCount} Closed ·{' '}
                  <span className="font-bold text-emerald-700">
                    {performanceSummary.resolutionRatePct}% rate
                  </span>
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-rose-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-rose-700">Escalated Tickets</span>
                  <span className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
                    <AlertTriangle className="w-4 h-4" />
                  </span>
                </div>
                <p className="text-2xl font-black text-rose-700 tabular-nums">
                  {performanceSummary.escalatedCount}
                </p>
                <p className="text-[11px] text-slate-500">
                  {performanceSummary.escalationRatePct}% escalation rate ·{' '}
                  <span className="font-bold text-amber-700">
                    {performanceSummary.unassignedCount} unassigned
                  </span>
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500">Avg Resolution Time</span>
                  <span className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                    <TrendingUp className="w-4 h-4" />
                  </span>
                </div>
                <p className="text-2xl font-black text-slate-900 tabular-nums">
                  {formatDurationHours(performanceSummary.overallAvgResolutionHours)}
                </p>
                <p className="text-[11px] text-slate-500">
                  Across {performanceSummary.total} total ticket
                  {performanceSummary.total === 1 ? '' : 's'}
                </p>
              </div>
            </div>

            {/* Average Resolution Breakdown by Category */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900">
                    Average Resolution Breakdown by Category
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Click any category row to open and filter tickets in that category.
                  </p>
                </div>
                <span className="text-[11px] font-bold text-slate-500">
                  {TICKET_CATEGORIES.length} Support Categories
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-4">Category</th>
                      <th className="py-2.5 px-3 text-right">Total</th>
                      <th className="py-2.5 px-3 text-right">Open</th>
                      <th className="py-2.5 px-3 text-right">Escalated</th>
                      <th className="py-2.5 px-3 text-right">Resolved</th>
                      <th className="py-2.5 px-4">Resolution Rate</th>
                      <th className="py-2.5 px-4">Avg Resolution Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {performanceSummary.byCategory.map((row) => {
                      const avgBarPct =
                        row.avgResolutionHours !== null &&
                        performanceSummary.maxCategoryAvgHours > 0
                          ? Math.max(
                              12,
                              Math.round(
                                (row.avgResolutionHours / performanceSummary.maxCategoryAvgHours) *
                                  100
                              )
                            )
                          : 0;
                      return (
                        <tr
                          key={row.category}
                          onClick={() => {
                            setCategoryFilter(row.category);
                            setStatusFilter('All');
                            setTrackerViewFilter('all');
                            setActiveTab('tracker');
                          }}
                          className="hover:bg-blue-50/40 transition cursor-pointer"
                        >
                          <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">
                            {row.category}
                          </td>
                          <td className="py-3 px-3 text-right font-extrabold text-slate-800 tabular-nums">
                            {row.total}
                          </td>
                          <td className="py-3 px-3 text-right font-semibold text-[#2874F0] tabular-nums">
                            {row.open + row.inProgress}
                          </td>
                          <td className="py-3 px-3 text-right font-semibold tabular-nums">
                            <span
                              className={
                                row.escalated > 0 ? 'text-rose-600 font-extrabold' : 'text-slate-400'
                              }
                            >
                              {row.escalated}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-semibold text-emerald-700 tabular-nums">
                            {row.resolved}
                          </td>
                          <td className="py-3 px-4 min-w-[140px]">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-emerald-500 transition-all"
                                  style={{ width: `${row.resolutionRatePct}%` }}
                                />
                              </div>
                              <span className="text-[11px] font-bold text-slate-700 tabular-nums w-9 text-right">
                                {row.resolutionRatePct}%
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4 min-w-[160px]">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[#2874F0] transition-all"
                                  style={{ width: `${avgBarPct}%` }}
                                />
                              </div>
                              <span className="text-[11px] font-extrabold text-slate-800 tabular-nums whitespace-nowrap">
                                {formatDurationHours(row.avgResolutionHours)}
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Staff Workload & Assignment Summary */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#2874F0]" />
                  Support Staff Workload &amp; Resolution Speed
                </h4>
                <span className="text-[11px] font-semibold text-slate-500">
                  {performanceSummary.byStaff.length} Queue
                  {performanceSummary.byStaff.length === 1 ? '' : 's'}
                </span>
              </div>

              {performanceSummary.byStaff.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No tickets recorded yet. Staff workload metrics populate automatically as tickets are created and assigned.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4">
                  {performanceSummary.byStaff.map((item) => (
                    <button
                      key={item.staff}
                      type="button"
                      onClick={() => {
                        setStaffFilter(item.staff);
                        setActiveTab('tracker');
                      }}
                      className="text-left rounded-xl border border-slate-200 hover:border-[#2874F0] bg-slate-50/50 hover:bg-blue-50/30 p-3.5 transition space-y-2 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-900 truncate">
                          {item.staff}
                        </span>
                        <span className="text-xs font-black text-[#2874F0] tabular-nums">
                          {item.total}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="text-slate-600 font-semibold">
                          Active: <strong className="text-slate-900">{item.active}</strong>
                        </span>
                        <span className="text-rose-600 font-semibold">
                          Esc: <strong>{item.escalated}</strong>
                        </span>
                        <span className="text-emerald-700 font-semibold">
                          Resolved: <strong>{item.resolved}</strong>
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Avg Resolution:{' '}
                        <span className="font-bold text-slate-800">
                          {formatDurationHours(item.avgResolutionHours)}
                        </span>
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  // Fullscreen Attachment Preview Lightbox
  const lightboxNode = lightboxImage && (
    <div
      className="fixed inset-0 z-[80] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setLightboxImage(null)}
    >
      <div
        className="relative max-w-3xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
          <p className="text-xs font-extrabold text-slate-800 truncate">{lightboxImage.name}</p>
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            className="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="bg-slate-900 flex items-center justify-center max-h-[75vh] overflow-auto p-3">
          <img
            src={lightboxImage.src}
            alt={lightboxImage.name}
            className="max-w-full max-h-[70vh] object-contain rounded-lg"
          />
        </div>
      </div>
    </div>
  );

  // Modal Overlay Mode (used in Customer view when clicking "Help & Support")
  if (isModal) {
    return (
      <>
        <div
          className="fixed inset-0 z-[60] bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <div
            className="w-full h-full sm:h-[90vh] sm:max-w-5xl bg-white sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {coreContent}
          </div>
        </div>
        {lightboxNode}
      </>
    );
  }

  // Inline Collapsible Section Mode (used cleanly in Seller & Admin portals without altering existing UI)
  return (
    <>
      <section
        aria-label="Help and Support"
        className="max-w-6xl mx-auto px-4 sm:px-6 pb-10 pt-2 select-text"
      >
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {!sectionExpanded ? (
            <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2874F0] flex items-center justify-center shrink-0">
                  <LifeBuoy className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                      Help &amp; Support
                    </h2>
                    <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-50 text-[#2874F0] border border-blue-200">
                      {role === 'admin' ? 'Admin Desk' : 'Seller Support'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">{roleSubheading}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSectionExpanded(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs sm:text-sm font-extrabold shadow-xs transition cursor-pointer"
              >
                <LifeBuoy className="w-4 h-4" />
                <span>Open Help &amp; Support</span>
              </button>
            </div>
          ) : (
            <div>
              <div className="bg-slate-50 border-b border-slate-200 px-4 py-2 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600">
                  Smart Basket Help &amp; Support Module
                </span>
                <button
                  type="button"
                  onClick={() => setSectionExpanded(false)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900 px-2.5 py-1 rounded-lg hover:bg-slate-200/70 transition cursor-pointer"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>Collapse</span>
                </button>
              </div>
              <div className="max-h-[820px] flex flex-col overflow-hidden">{coreContent}</div>
            </div>
          )}
        </div>
      </section>
      {lightboxNode}
    </>
  );
};
