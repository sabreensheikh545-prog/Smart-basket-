import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { auth, db, getFirestoreErrorMessage } from '../firebase';
import {
  PRIMARY_STORE_OWNER_EMAIL,
  cancelAccountDeletionRequestFirestore,
  requestAccountDeletionFirestore,
} from '../services/firestoreService';
import {
  FailedCheckoutLog,
  Order,
  PaymentAuditLog,
  PromoCode,
  SellerProfile,
  User,
  formatINR,
  isUserAccountSuspended,
  normalizeOrderStatus,
  normalizeSellerStatus,
} from '../types';

// ============================================================================
// Shared Types & Local Persistence Mirrors
// ============================================================================

export type FraudFlagCategory =
  | 'failed_payments'
  | 'rapid_orders'
  | 'coupon_abuse'
  | 'seller_cancellations';

export type FraudFlagSeverity = 'high' | 'medium';

export type FraudFlagReviewState = 'pending' | 'reviewed' | 'account_flagged';

export interface FraudReviewRecord {
  flagId: string;
  status: FraudFlagReviewState;
  reviewedBy: string;
  reviewedAt: string;
  note?: string;
  accountFlagged?: boolean;
  accountSuspended?: boolean;
  targetType: 'customer' | 'seller';
  targetId: string;
  targetLabel: string;
  category: FraudFlagCategory;
}

export interface DetectedFraudFlag {
  id: string;
  category: FraudFlagCategory;
  severity: FraudFlagSeverity;
  title: string;
  summary: string;
  evidence: string[];
  targetType: 'customer' | 'seller';
  targetId: string;
  targetName: string;
  targetEmail?: string;
  targetPhone?: string;
  matchedUser?: User;
  matchedSeller?: SellerProfile;
  affectedOrderIds: number[];
  metricLabel: string;
  metricValue: string;
  detectedAt: string;
  isTargetAlreadyRestricted: boolean;
}

interface PrivacyDeletionRequestDoc {
  id: string;
  userId: string;
  accountType?: 'customer' | 'seller';
  email?: string;
  phone?: string;
  name?: string;
  storeName?: string;
  reason?: string;
  status: 'requested' | 'processed' | 'cancelled';
  personalDataAnonymized?: boolean;
  financialRecordsRetainedForCompliance?: boolean;
  anonymizedToken?: string;
  requestedAt?: string;
  processedAt?: string;
  updatedAt?: string;
}

const FRAUD_REVIEWS_LS_KEY = 'sb_fraud_monitoring_reviews_v1';

function loadFraudReviewsLocal(): Record<string, FraudReviewRecord> {
  try {
    const raw = localStorage.getItem(FRAUD_REVIEWS_LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, FraudReviewRecord>) : {};
  } catch {
    return {};
  }
}

function saveFraudReviewsLocal(map: Record<string, FraudReviewRecord>) {
  try {
    localStorage.setItem(FRAUD_REVIEWS_LS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function sanitizeDocKey(raw: string): string {
  return (raw || 'unknown')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 96);
}

function normalizePhone10(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function parseTimestampMs(raw?: string): number {
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function formatDateTimeIN(raw?: string): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildAnonymizedToken(seed: string): string {
  const clean = (seed || 'USER').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const suffix = (clean.slice(-6) || '000000').padStart(6, 'X');
  return `ANON-${suffix}`;
}

function clearLocalPersonalCachesForUser(uid?: string) {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k) continue;
      const lower = k.toLowerCase();
      if (
        lower.includes('saved_addresses') ||
        lower.includes('addresses') ||
        lower.includes('recent_search') ||
        lower.includes('recently_viewed') ||
        lower.includes('wishlist') ||
        lower.includes('cart') ||
        (uid && k.includes(uid))
      ) {
        // Never remove accounting/order audit caches
        if (
          !lower.includes('order') &&
          !lower.includes('payment') &&
          !lower.includes('payout') &&
          !lower.includes('audit') &&
          !lower.includes('invoice')
        ) {
          keysToRemove.push(k);
        }
      }
    }
    keysToRemove.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        // ignore
      }
    });
  } catch {
    // ignore storage access issues
  }
}

async function writeSecurityAuditLogSafe(params: {
  adminEmail: string;
  adminUid?: string;
  summary: string;
  targetId?: string;
}) {
  const nowIso = new Date().toISOString();
  const logId = `fraud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await setDoc(doc(db, 'admin_logs', logId), {
      id: logId,
      action: 'security_updated',
      category: 'security',
      adminEmail: (params.adminEmail || PRIMARY_STORE_OWNER_EMAIL).trim().toLowerCase(),
      adminUid: params.adminUid || auth.currentUser?.uid || '',
      summary: params.summary,
      targetId: params.targetId || '',
      timestamp: nowIso,
    });
  } catch {
    // non-fatal audit write
  }
}

// ============================================================================
// Pure Automated Fraud Monitoring Engine (4 Core Risk Signals)
// ============================================================================

export function detectFraudMonitoringFlags(params: {
  orders: Order[];
  users: User[];
  sellers: SellerProfile[];
  paymentLogs: PaymentAuditLog[];
  failedCheckouts: FailedCheckoutLog[];
  promos: PromoCode[];
}): DetectedFraudFlag[] {
  const { orders, users, sellers, paymentLogs, failedCheckouts, promos } = params;
  const flags: DetectedFraudFlag[] = [];

  const findUserByIdentity = (uid?: string, email?: string, phone?: string): User | undefined => {
    const cleanUid = (uid || '').trim();
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanPhone = normalizePhone10(phone);
    return users.find(
      (u) =>
        (cleanUid && (u.uid === cleanUid || u.docId === cleanUid || String(u.id) === cleanUid)) ||
        (cleanEmail && (u.email || '').trim().toLowerCase() === cleanEmail) ||
        (cleanPhone.length === 10 && normalizePhone10(u.phone || u.phoneNumber) === cleanPhone)
    );
  };

  const resolveAccountKey = (uid?: string, email?: string, phone?: string): string => {
    const matched = findUserByIdentity(uid, email, phone);
    if (matched) return matched.uid || matched.docId || matched.email.toLowerCase() || String(matched.id);
    if (uid && uid.trim()) return uid.trim();
    if (email && email.trim()) return email.trim().toLowerCase();
    const p10 = normalizePhone10(phone);
    if (p10) return `phone_${p10}`;
    return '';
  };

  // --------------------------------------------------------------------------
  // 1. Repeated Failed Payment Attempts
  // --------------------------------------------------------------------------
  interface FailedPaymentBucket {
    key: string;
    uid?: string;
    email?: string;
    phone?: string;
    name?: string;
    attemptCount: number;
    totalAmount: number;
    latestAt: string;
    reasons: Set<string>;
    orderIds: Set<number>;
  }

  const failedPaymentMap = new Map<string, FailedPaymentBucket>();
  const ensureFailedBucket = (
    key: string,
    meta: { uid?: string; email?: string; phone?: string; name?: string }
  ): FailedPaymentBucket => {
    let bucket = failedPaymentMap.get(key);
    if (!bucket) {
      bucket = {
        key,
        uid: meta.uid,
        email: meta.email,
        phone: meta.phone,
        name: meta.name,
        attemptCount: 0,
        totalAmount: 0,
        latestAt: '',
        reasons: new Set<string>(),
        orderIds: new Set<number>(),
      };
      failedPaymentMap.set(key, bucket);
    } else {
      if (!bucket.uid && meta.uid) bucket.uid = meta.uid;
      if (!bucket.email && meta.email) bucket.email = meta.email;
      if (!bucket.phone && meta.phone) bucket.phone = meta.phone;
      if (!bucket.name && meta.name) bucket.name = meta.name;
    }
    return bucket;
  };

  const countedPaymentEventIds = new Set<string>();

  paymentLogs.forEach((log) => {
    if (log.verificationStatus !== 'FAILED') return;
    const key = resolveAccountKey(log.userId, log.userEmail);
    if (!key) return;
    const dedupe = log.razorpayPaymentId || log.razorpayOrderId || log.id;
    if (dedupe && countedPaymentEventIds.has(`pl_${dedupe}`)) return;
    if (dedupe) countedPaymentEventIds.add(`pl_${dedupe}`);

    const bucket = ensureFailedBucket(key, { uid: log.userId, email: log.userEmail });
    bucket.attemptCount += 1;
    bucket.totalAmount += Math.max(0, Number(log.amount || 0));
    if (log.orderId) bucket.orderIds.add(log.orderId);
    if (log.verificationMessage) bucket.reasons.add(log.verificationMessage);
    if (parseTimestampMs(log.created_at) >= parseTimestampMs(bucket.latestAt)) {
      bucket.latestAt = log.created_at;
    }
  });

  failedCheckouts.forEach((fc) => {
    if (fc.stage !== 'payment' && fc.stage !== 'gateway') return;
    const key = resolveAccountKey(fc.userId, fc.userEmail);
    if (!key) return;
    const dedupe = fc.razorpayPaymentId || fc.razorpayOrderId || fc.id;
    if (dedupe && countedPaymentEventIds.has(`pl_${dedupe}`)) return;
    if (dedupe) countedPaymentEventIds.add(`fc_${dedupe}`);

    const bucket = ensureFailedBucket(key, {
      uid: fc.userId,
      email: fc.userEmail,
      name: fc.customerName,
    });
    bucket.attemptCount += 1;
    bucket.totalAmount += Math.max(0, Number(fc.amount || 0));
    if (fc.reason) bucket.reasons.add(fc.reason);
    if (parseTimestampMs(fc.createdAt) >= parseTimestampMs(bucket.latestAt)) {
      bucket.latestAt = fc.createdAt;
    }
  });

  orders.forEach((ord) => {
    const retryCount = Math.max(0, Number(ord.paymentRetryCount || 0));
    const isFailedOrder = ord.paymentStatus === 'FAILED';
    if (!isFailedOrder && retryCount < 2) return;
    const key = resolveAccountKey(ord.userId, ord.email || ord.customerEmail, ord.phone);
    if (!key) return;

    const bucket = ensureFailedBucket(key, {
      uid: ord.userId,
      email: ord.email || ord.customerEmail,
      phone: ord.phone,
      name: ord.name,
    });
    const addedAttempts = Math.max(isFailedOrder ? 1 : 0, retryCount);
    if (!bucket.orderIds.has(ord.id)) {
      bucket.attemptCount += addedAttempts;
      bucket.totalAmount += Math.max(0, Number(ord.total_amount ?? ord.total ?? 0));
      bucket.orderIds.add(ord.id);
    }
    if (ord.paymentErrorDescription) bucket.reasons.add(ord.paymentErrorDescription);
    const ts = ord.created_at || ord.createdAt || '';
    if (parseTimestampMs(ts) >= parseTimestampMs(bucket.latestAt)) {
      bucket.latestAt = ts;
    }
  });

  failedPaymentMap.forEach((bucket) => {
    if (bucket.attemptCount < 2) return;
    const matchedUser = findUserByIdentity(bucket.uid, bucket.email, bucket.phone);
    const displayName = matchedUser?.name || bucket.name || bucket.email || 'Customer Account';
    const severity: FraudFlagSeverity =
      bucket.attemptCount >= 3 || bucket.totalAmount >= 10000 ? 'high' : 'medium';
    const orderIds = Array.from(bucket.orderIds).slice(0, 8);
    const reasonsArr = Array.from(bucket.reasons).slice(0, 3);
    const evidence: string[] = [
      `${bucket.attemptCount} failed payment / gateway verification attempts totaling ${formatINR(bucket.totalAmount)}.`,
      ...reasonsArr.map((r) => `Gateway error: ${r}`),
    ];
    if (orderIds.length > 0) {
      evidence.push(`Linked Orders: ${orderIds.map((id) => `#${id}`).join(', ')}`);
    }

    flags.push({
      id: `failed_payments__${sanitizeDocKey(bucket.key)}`,
      category: 'failed_payments',
      severity,
      title: 'Repeated Failed Payment Attempts',
      summary: `${displayName} recorded ${bucket.attemptCount} failed payment attempts (${formatINR(bucket.totalAmount)}).`,
      evidence,
      targetType: 'customer',
      targetId: matchedUser?.uid || matchedUser?.docId || bucket.key,
      targetName: displayName,
      targetEmail: matchedUser?.email || bucket.email,
      targetPhone: matchedUser?.phone || bucket.phone,
      matchedUser,
      affectedOrderIds: orderIds,
      metricLabel: 'Failed Attempts',
      metricValue: `${bucket.attemptCount}x`,
      detectedAt: bucket.latestAt || new Date().toISOString(),
      isTargetAlreadyRestricted: isUserAccountSuspended(matchedUser),
    });
  });

  // --------------------------------------------------------------------------
  // 2. Rapid Multiple Orders from Same Account
  // --------------------------------------------------------------------------
  const ordersByAccount = new Map<string, Order[]>();
  orders.forEach((ord) => {
    const key = resolveAccountKey(ord.userId, ord.email || ord.customerEmail, ord.phone);
    if (!key) return;
    const list = ordersByAccount.get(key) || [];
    list.push(ord);
    ordersByAccount.set(key, list);
  });

  const TEN_MIN_MS = 10 * 60 * 1000;
  const ONE_HOUR_MS = 60 * 60 * 1000;
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  ordersByAccount.forEach((acctOrders, key) => {
    const activeOrders = acctOrders
      .filter((o) => normalizeOrderStatus(o.status) !== 'Cancelled')
      .map((o) => ({ order: o, ts: parseTimestampMs(o.created_at || o.createdAt) }))
      .filter((x) => x.ts > 0)
      .sort((a, b) => a.ts - b.ts);

    if (activeOrders.length < 2) return;

    let bestBurst: { orders: Order[]; windowLabel: string; severity: FraudFlagSeverity } | null = null;

    // Sliding window check: >= 2 in 10 mins, >= 3 in 1 hr, >= 5 in 24 hrs
    for (let i = 0; i < activeOrders.length; i += 1) {
      const startTs = activeOrders[i].ts;
      const within10m = activeOrders.filter((x) => x.ts >= startTs && x.ts - startTs <= TEN_MIN_MS);
      const within1h = activeOrders.filter((x) => x.ts >= startTs && x.ts - startTs <= ONE_HOUR_MS);
      const within24h = activeOrders.filter((x) => x.ts >= startTs && x.ts - startTs <= ONE_DAY_MS);

      if (within10m.length >= 2) {
        const candidate = {
          orders: within10m.map((x) => x.order),
          windowLabel: '10 minutes',
          severity: (within10m.length >= 3 ? 'high' : 'medium') as FraudFlagSeverity,
        };
        if (!bestBurst || candidate.orders.length > bestBurst.orders.length) {
          bestBurst = candidate;
        }
      }
      if (within1h.length >= 3) {
        const candidate = {
          orders: within1h.map((x) => x.order),
          windowLabel: '1 hour',
          severity: (within1h.length >= 4 ? 'high' : 'medium') as FraudFlagSeverity,
        };
        if (!bestBurst || candidate.orders.length > bestBurst.orders.length) {
          bestBurst = candidate;
        }
      }
      if (within24h.length >= 5) {
        const candidate = {
          orders: within24h.map((x) => x.order),
          windowLabel: '24 hours',
          severity: 'high' as FraudFlagSeverity,
        };
        if (!bestBurst || candidate.orders.length > bestBurst.orders.length) {
          bestBurst = candidate;
        }
      }
    }

    if (!bestBurst) return;

    const latestOrder = bestBurst.orders[bestBurst.orders.length - 1];
    const matchedUser = findUserByIdentity(
      latestOrder.userId,
      latestOrder.email || latestOrder.customerEmail,
      latestOrder.phone
    );
    const displayName = matchedUser?.name || latestOrder.name || latestOrder.email || 'Customer';
    const combinedValue = bestBurst.orders.reduce(
      (sum, o) => sum + Math.max(0, Number(o.total_amount ?? o.total ?? 0)),
      0
    );
    const codCount = bestBurst.orders.filter(
      (o) => o.paymentStatus === 'COD' || (o.paymentMethod || '').toLowerCase().includes('cod')
    ).length;

    flags.push({
      id: `rapid_orders__${sanitizeDocKey(key)}`,
      category: 'rapid_orders',
      severity: bestBurst.severity,
      title: 'Rapid Multiple Orders from Same Account',
      summary: `${displayName} placed ${bestBurst.orders.length} orders within ${bestBurst.windowLabel} totaling ${formatINR(combinedValue)}.`,
      evidence: [
        `${bestBurst.orders.length} orders detected in a ${bestBurst.windowLabel} burst window.`,
        `Combined burst value: ${formatINR(combinedValue)}${codCount > 0 ? ` (${codCount} COD order${codCount === 1 ? '' : 's'})` : ''}.`,
        `Order IDs: ${bestBurst.orders.map((o) => `#${o.id}`).join(', ')}`,
      ],
      targetType: 'customer',
      targetId: matchedUser?.uid || matchedUser?.docId || key,
      targetName: displayName,
      targetEmail: matchedUser?.email || latestOrder.email || latestOrder.customerEmail,
      targetPhone: matchedUser?.phone || latestOrder.phone,
      matchedUser,
      affectedOrderIds: bestBurst.orders.map((o) => o.id),
      metricLabel: 'Burst Velocity',
      metricValue: `${bestBurst.orders.length} / ${bestBurst.windowLabel}`,
      detectedAt: latestOrder.created_at || latestOrder.createdAt || new Date().toISOString(),
      isTargetAlreadyRestricted: isUserAccountSuspended(matchedUser),
    });
  });

  // --------------------------------------------------------------------------
  // 3. High Coupon Abuse
  // --------------------------------------------------------------------------
  interface CouponUsageBucket {
    key: string;
    uid?: string;
    email?: string;
    phone?: string;
    name?: string;
    couponCounts: Record<string, number>;
    totalCouponOrders: number;
    cancelledCouponOrders: number;
    rejectedCouponAttempts: number;
    totalDiscountSaved: number;
    orderIds: Set<number>;
    latestAt: string;
    limitBreaches: string[];
  }

  const couponMap = new Map<string, CouponUsageBucket>();
  const ensureCouponBucket = (
    key: string,
    meta: { uid?: string; email?: string; phone?: string; name?: string }
  ): CouponUsageBucket => {
    let b = couponMap.get(key);
    if (!b) {
      b = {
        key,
        uid: meta.uid,
        email: meta.email,
        phone: meta.phone,
        name: meta.name,
        couponCounts: {},
        totalCouponOrders: 0,
        cancelledCouponOrders: 0,
        rejectedCouponAttempts: 0,
        totalDiscountSaved: 0,
        orderIds: new Set<number>(),
        latestAt: '',
        limitBreaches: [],
      };
      couponMap.set(key, b);
    }
    return b;
  };

  orders.forEach((ord) => {
    const code = (ord.couponCode || '').trim().toUpperCase();
    const discount = Math.max(0, Number(ord.couponDiscount || 0));
    if (!code && discount <= 0) return;
    const key = resolveAccountKey(ord.userId, ord.email || ord.customerEmail, ord.phone);
    if (!key) return;
    const b = ensureCouponBucket(key, {
      uid: ord.userId,
      email: ord.email || ord.customerEmail,
      phone: ord.phone,
      name: ord.name,
    });
    const normStatus = normalizeOrderStatus(ord.status);
    b.totalCouponOrders += 1;
    b.totalDiscountSaved += discount;
    if (code) {
      b.couponCounts[code] = (b.couponCounts[code] || 0) + 1;
    }
    if (normStatus === 'Cancelled' || normStatus === 'Refunded') {
      b.cancelledCouponOrders += 1;
    }
    b.orderIds.add(ord.id);
    const ts = ord.created_at || ord.createdAt || '';
    if (parseTimestampMs(ts) >= parseTimestampMs(b.latestAt)) {
      b.latestAt = ts;
    }
  });

  failedCheckouts.forEach((fc) => {
    if (fc.stage !== 'coupon') return;
    const key = resolveAccountKey(fc.userId, fc.userEmail);
    if (!key) return;
    const b = ensureCouponBucket(key, {
      uid: fc.userId,
      email: fc.userEmail,
      name: fc.customerName,
    });
    b.rejectedCouponAttempts += 1;
    if (parseTimestampMs(fc.createdAt) >= parseTimestampMs(b.latestAt)) {
      b.latestAt = fc.createdAt;
    }
  });

  promos.forEach((promo) => {
    const code = (promo.code || '').trim().toUpperCase();
    const maxPerUser = Number(promo.maxUsesPerUser || 0);
    if (!promo.usageByUser || !code) return;
    Object.entries(promo.usageByUser).forEach(([rawUid, rawCount]) => {
      const count = Math.max(0, Number(rawCount || 0));
      if (count < 2 && !(maxPerUser > 0 && count > maxPerUser)) return;
      const key = resolveAccountKey(rawUid);
      if (!key) return;
      const b = ensureCouponBucket(key, { uid: rawUid });
      b.couponCounts[code] = Math.max(b.couponCounts[code] || 0, count);
      if (maxPerUser > 0 && count > maxPerUser) {
        b.limitBreaches.push(`${code} used ${count}x (per-user cap: ${maxPerUser})`);
      }
    });
  });

  couponMap.forEach((b) => {
    const repeatedCodes = Object.entries(b.couponCounts).filter(([, count]) => count >= 2);
    const highCouponVolume = b.totalCouponOrders >= 3 || b.totalDiscountSaved >= 1000;
    const couponCancelLoop = b.cancelledCouponOrders >= 2;
    const couponProbing = b.rejectedCouponAttempts >= 3;
    const breachedCap = b.limitBreaches.length > 0;

    if (
      repeatedCodes.length === 0 &&
      !highCouponVolume &&
      !couponCancelLoop &&
      !couponProbing &&
      !breachedCap
    ) {
      return;
    }

    const matchedUser = findUserByIdentity(b.uid, b.email, b.phone);
    const displayName = matchedUser?.name || b.name || b.email || 'Customer Account';
    const severity: FraudFlagSeverity =
      breachedCap || couponCancelLoop || b.totalDiscountSaved >= 2000 || b.totalCouponOrders >= 5
        ? 'high'
        : 'medium';

    const evidence: string[] = [];
    if (breachedCap) {
      evidence.push(...b.limitBreaches);
    }
    if (repeatedCodes.length > 0) {
      evidence.push(
        `Repeated code redemptions: ${repeatedCodes.map(([c, n]) => `${c} (${n}x)`).join(', ')}.`
      );
    }
    if (b.totalCouponOrders > 0) {
      evidence.push(
        `${b.totalCouponOrders} coupon-discounted order${b.totalCouponOrders === 1 ? '' : 's'} totaling ${formatINR(b.totalDiscountSaved)} in promo savings.`
      );
    }
    if (couponCancelLoop) {
      evidence.push(
        `${b.cancelledCouponOrders} coupon-applied orders were subsequently cancelled/refunded.`
      );
    }
    if (couponProbing) {
      evidence.push(`${b.rejectedCouponAttempts} rejected coupon validation attempts at checkout.`);
    }

    flags.push({
      id: `coupon_abuse__${sanitizeDocKey(b.key)}`,
      category: 'coupon_abuse',
      severity,
      title: 'High Coupon Abuse Activity',
      summary: `${displayName} triggered promo abuse checks (${b.totalCouponOrders} coupon orders · ${formatINR(b.totalDiscountSaved)} discount).`,
      evidence,
      targetType: 'customer',
      targetId: matchedUser?.uid || matchedUser?.docId || b.key,
      targetName: displayName,
      targetEmail: matchedUser?.email || b.email,
      targetPhone: matchedUser?.phone || b.phone,
      matchedUser,
      affectedOrderIds: Array.from(b.orderIds).slice(0, 8),
      metricLabel: 'Promo Savings',
      metricValue:
        b.totalDiscountSaved > 0
          ? formatINR(b.totalDiscountSaved)
          : `${b.rejectedCouponAttempts} Probing`,
      detectedAt: b.latestAt || new Date().toISOString(),
      isTargetAlreadyRestricted: isUserAccountSuspended(matchedUser),
    });
  });

  // --------------------------------------------------------------------------
  // 4. Suspicious Seller Cancellations
  // --------------------------------------------------------------------------
  interface SellerCancelBucket {
    sellerKey: string;
    seller?: SellerProfile;
    sellerName: string;
    sellerEmail?: string;
    totalOrders: number;
    sellerCancelledOrders: number;
    allCancelledOrders: number;
    cancelledValue: number;
    orderIds: Set<number>;
    reasons: Set<string>;
    latestAt: string;
  }

  const sellerCancelMap = new Map<string, SellerCancelBucket>();

  const findSellerMatch = (sellerId?: string, sellerEmail?: string): SellerProfile | undefined => {
    const cleanId = (sellerId || '').trim();
    const cleanEmail = (sellerEmail || '').trim().toLowerCase();
    return sellers.find(
      (s) =>
        (cleanId && (s.id === cleanId || s.uid === cleanId || s.docId === cleanId)) ||
        (cleanEmail &&
          ((s.email || '').trim().toLowerCase() === cleanEmail ||
            (s.businessEmail || '').trim().toLowerCase() === cleanEmail))
    );
  };

  orders.forEach((ord) => {
    const involvedKeys = new Map<string, { id?: string; email?: string; name?: string }>();
    (ord.sellerIds || []).forEach((sid, idx) => {
      const semail = ord.sellerEmails?.[idx];
      const matched = findSellerMatch(sid, semail);
      const key = matched?.docId || matched?.uid || matched?.id || sid || semail || '';
      if (key) {
        involvedKeys.set(key, {
          id: matched?.id || sid,
          email: matched?.email || semail,
          name: matched?.storeName,
        });
      }
    });
    (ord.items || []).forEach((it) => {
      const sid = it.sellerId;
      const semail = it.sellerEmail;
      if (!sid && !semail) return;
      const matched = findSellerMatch(sid, semail);
      const key = matched?.docId || matched?.uid || matched?.id || sid || semail || '';
      if (key && !involvedKeys.has(key)) {
        involvedKeys.set(key, {
          id: matched?.id || sid,
          email: matched?.email || semail,
          name: matched?.storeName || it.sellerName,
        });
      }
    });

    const normStatus = normalizeOrderStatus(ord.status);
    const isCancelled = normStatus === 'Cancelled';
    const cancelReasonLower = (ord.cancelReason || '').toLowerCase();
    const isSellerInitiatedCancel =
      Boolean(ord.rejectedBySeller) ||
      Boolean(ord.rejectedBy) ||
      (isCancelled &&
        (cancelReasonLower.includes('seller') ||
          cancelReasonLower.includes('out of stock') ||
          cancelReasonLower.includes('stock') ||
          cancelReasonLower.includes('rejected') ||
          cancelReasonLower.includes('unable to fulfill')));

    involvedKeys.forEach((meta, key) => {
      const matchedSeller = findSellerMatch(meta.id, meta.email);
      let bucket = sellerCancelMap.get(key);
      if (!bucket) {
        bucket = {
          sellerKey: key,
          seller: matchedSeller,
          sellerName: matchedSeller?.storeName || meta.name || meta.email || 'Seller Store',
          sellerEmail: matchedSeller?.email || meta.email,
          totalOrders: 0,
          sellerCancelledOrders: 0,
          allCancelledOrders: 0,
          cancelledValue: 0,
          orderIds: new Set<number>(),
          reasons: new Set<string>(),
          latestAt: '',
        };
        sellerCancelMap.set(key, bucket);
      }
      bucket.totalOrders += 1;
      if (isCancelled) {
        bucket.allCancelledOrders += 1;
        if (isSellerInitiatedCancel) {
          bucket.sellerCancelledOrders += 1;
        }
        bucket.cancelledValue += Math.max(0, Number(ord.total_amount ?? ord.total ?? 0));
        bucket.orderIds.add(ord.id);
        if (ord.cancelReason) bucket.reasons.add(ord.cancelReason);
        const ts = ord.cancelledAt || ord.created_at || ord.createdAt || '';
        if (parseTimestampMs(ts) >= parseTimestampMs(bucket.latestAt)) {
          bucket.latestAt = ts;
        }
      }
    });
  });

  sellerCancelMap.forEach((b) => {
    const cancelRate = b.totalOrders > 0 ? Math.round((b.allCancelledOrders / b.totalOrders) * 100) : 0;
    const suspicious =
      b.sellerCancelledOrders >= 2 ||
      (b.allCancelledOrders >= 2 && cancelRate >= 25) ||
      b.allCancelledOrders >= 3;
    if (!suspicious) return;

    const severity: FraudFlagSeverity =
      b.sellerCancelledOrders >= 3 || cancelRate >= 40 ? 'high' : 'medium';
    const evidence: string[] = [
      `${b.sellerCancelledOrders} seller-rejected / stock cancellations (${b.allCancelledOrders} total cancelled out of ${b.totalOrders} orders · ${cancelRate}% rate).`,
      `Cancelled order GMV impact: ${formatINR(b.cancelledValue)}.`,
    ];
    const reasonsArr = Array.from(b.reasons).slice(0, 3);
    if (reasonsArr.length > 0) {
      evidence.push(`Cancellation reasons: ${reasonsArr.join(' · ')}`);
    }

    const sellerNormStatus = b.seller ? normalizeSellerStatus(b.seller.status) : 'approved';
    flags.push({
      id: `seller_cancellations__${sanitizeDocKey(b.sellerKey)}`,
      category: 'seller_cancellations',
      severity,
      title: 'Suspicious Seller Cancellations',
      summary: `${b.sellerName} has a ${cancelRate}% cancellation rate (${b.allCancelledOrders}/${b.totalOrders} orders · ${b.sellerCancelledOrders} seller-initiated).`,
      evidence,
      targetType: 'seller',
      targetId: b.seller?.docId || b.seller?.uid || b.seller?.id || b.sellerKey,
      targetName: b.sellerName,
      targetEmail: b.sellerEmail,
      targetPhone: b.seller?.phone,
      matchedSeller: b.seller,
      affectedOrderIds: Array.from(b.orderIds).slice(0, 8),
      metricLabel: 'Cancel Rate',
      metricValue: `${cancelRate}% (${b.allCancelledOrders})`,
      detectedAt: b.latestAt || new Date().toISOString(),
      isTargetAlreadyRestricted: sellerNormStatus === 'suspended' || sellerNormStatus === 'rejected',
    });
  });

  // Sort High severity first, then newest timestamp
  return flags.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'high' ? -1 : 1;
    return parseTimestampMs(b.detectedAt) - parseTimestampMs(a.detectedAt);
  });
}

// ============================================================================
// 1. ADMIN VIEW — Fraud Monitoring Flags & Privacy Audit Panel
// ============================================================================

export interface AdminFraudMonitoringPanelProps {
  orders: Order[];
  users: User[];
  sellers: SellerProfile[];
  paymentLogs: PaymentAuditLog[];
  promos: PromoCode[];
  adminEmail: string;
  adminUid?: string;
  onFlagCustomerAccount?: (user: User, reason: string) => Promise<void>;
  onFlagSellerAccount?: (seller: SellerProfile, reason: string) => Promise<void>;
  onOpenOrder?: (orderId: number) => void;
  onToast?: (message: string, type?: 'info' | 'success' | 'error') => void;
}

const CATEGORY_META: Record<
  FraudFlagCategory,
  { label: string; icon: string; badgeClass: string }
> = {
  failed_payments: {
    label: 'Failed Payments',
    icon: 'fa-credit-card',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  rapid_orders: {
    label: 'Rapid Orders',
    icon: 'fa-bolt',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  coupon_abuse: {
    label: 'Coupon Abuse',
    icon: 'fa-ticket',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  seller_cancellations: {
    label: 'Seller Cancellations',
    icon: 'fa-store-slash',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
};

export const AdminFraudMonitoringPanel: React.FC<AdminFraudMonitoringPanelProps> = ({
  orders,
  users,
  sellers,
  paymentLogs,
  promos,
  adminEmail,
  adminUid,
  onFlagCustomerAccount,
  onFlagSellerAccount,
  onOpenOrder,
  onToast,
}) => {
  const [subView, setSubView] = useState<'fraud_flags' | 'privacy_requests'>('fraud_flags');
  const [categoryFilter, setCategoryFilter] = useState<'all' | FraudFlagCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | FraudFlagReviewState>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [failedCheckouts, setFailedCheckouts] = useState<FailedCheckoutLog[]>([]);
  const [reviewsMap, setReviewsMap] = useState<Record<string, FraudReviewRecord>>(() =>
    loadFraudReviewsLocal()
  );
  const [deletionRequests, setDeletionRequests] = useState<PrivacyDeletionRequestDoc[]>([]);

  const [busyFlagId, setBusyFlagId] = useState<string | null>(null);
  const [activeActionModal, setActiveActionModal] = useState<{
    flag: DetectedFraudFlag;
    action: 'review' | 'flag_account';
  } | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [alsoSuspendAccount, setAlsoSuspendAccount] = useState(true);

  // Live Firestore listeners (gracefully degrade if rules restrict read)
  useEffect(() => {
    const unsubFailed = onSnapshot(
      collection(db, 'failed_checkouts'),
      (snap) => {
        const list: FailedCheckoutLog[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: String(data.id || d.id),
            docId: d.id,
            userId: String(data.userId || ''),
            userEmail: data.userEmail ? String(data.userEmail) : undefined,
            customerName: data.customerName ? String(data.customerName) : undefined,
            stage: (data.stage as FailedCheckoutLog['stage']) || 'payment',
            paymentMethod: String(data.paymentMethod || 'Online'),
            reason: String(data.reason || 'Checkout failed'),
            amount: Number(data.amount || 0),
            pincode: data.pincode ? String(data.pincode) : undefined,
            razorpayOrderId: data.razorpayOrderId ? String(data.razorpayOrderId) : undefined,
            razorpayPaymentId: data.razorpayPaymentId ? String(data.razorpayPaymentId) : undefined,
            itemCount: Number(data.itemCount || 0),
            createdAt: String(data.createdAt || new Date().toISOString()),
          };
        });
        setFailedCheckouts(list);
      },
      () => {
        // graceful fallback if collection unavailable
      }
    );

    const unsubReviews = onSnapshot(
      collection(db, 'fraud_monitoring_reviews'),
      (snap) => {
        const next: Record<string, FraudReviewRecord> = { ...loadFraudReviewsLocal() };
        snap.docs.forEach((d) => {
          const data = d.data() as Partial<FraudReviewRecord>;
          if (!data.flagId && !d.id) return;
          const flagId = data.flagId || d.id;
          next[flagId] = {
            flagId,
            status: (data.status as FraudFlagReviewState) || 'pending',
            reviewedBy: String(data.reviewedBy || ''),
            reviewedAt: String(data.reviewedAt || ''),
            note: data.note ? String(data.note) : undefined,
            accountFlagged: Boolean(data.accountFlagged),
            accountSuspended: Boolean(data.accountSuspended),
            targetType: data.targetType === 'seller' ? 'seller' : 'customer',
            targetId: String(data.targetId || ''),
            targetLabel: String(data.targetLabel || ''),
            category: (data.category as FraudFlagCategory) || 'failed_payments',
          };
        });
        saveFraudReviewsLocal(next);
        setReviewsMap(next);
      },
      () => {
        // local cache remains active
      }
    );

    const unsubPrivacy = onSnapshot(
      collection(db, 'account_deletion_requests'),
      (snap) => {
        const list: PrivacyDeletionRequestDoc[] = snap.docs
          .map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              userId: String(data.userId || d.id),
              accountType: data.accountType === 'seller' ? 'seller' : 'customer',
              email: data.email ? String(data.email) : undefined,
              phone: data.phone ? String(data.phone) : undefined,
              name: data.name ? String(data.name) : undefined,
              storeName: data.storeName ? String(data.storeName) : undefined,
              reason: data.reason ? String(data.reason) : undefined,
              status:
                data.status === 'processed' || data.status === 'cancelled'
                  ? data.status
                  : 'requested',
              personalDataAnonymized: Boolean(data.personalDataAnonymized),
              financialRecordsRetainedForCompliance:
                data.financialRecordsRetainedForCompliance !== false,
              anonymizedToken: data.anonymizedToken ? String(data.anonymizedToken) : undefined,
              requestedAt: data.requestedAt ? String(data.requestedAt) : undefined,
              processedAt: data.processedAt ? String(data.processedAt) : undefined,
              updatedAt: data.updatedAt ? String(data.updatedAt) : undefined,
            } as PrivacyDeletionRequestDoc;
          })
          .sort(
            (a, b) =>
              parseTimestampMs(b.updatedAt || b.requestedAt) -
              parseTimestampMs(a.updatedAt || a.requestedAt)
          );
        setDeletionRequests(list);
      },
      () => {
        // fallback derived from users array below
      }
    );

    return () => {
      unsubFailed();
      unsubReviews();
      unsubPrivacy();
    };
  }, []);

  const detectedFlags = useMemo(
    () =>
      detectFraudMonitoringFlags({
        orders,
        users,
        sellers,
        paymentLogs,
        failedCheckouts,
        promos,
      }),
    [orders, users, sellers, paymentLogs, failedCheckouts, promos]
  );

  const getFlagState = (flagId: string): FraudFlagReviewState =>
    reviewsMap[flagId]?.status || 'pending';

  const kpis = useMemo(() => {
    let pending = 0;
    let highRiskPending = 0;
    let reviewed = 0;
    let flaggedAccounts = 0;
    detectedFlags.forEach((f) => {
      const st = getFlagState(f.id);
      if (st === 'pending') {
        pending += 1;
        if (f.severity === 'high') highRiskPending += 1;
      } else if (st === 'reviewed') {
        reviewed += 1;
      } else if (st === 'account_flagged') {
        flaggedAccounts += 1;
      }
    });
    return {
      total: detectedFlags.length,
      pending,
      highRiskPending,
      reviewed,
      flaggedAccounts,
    };
  }, [detectedFlags, reviewsMap]);

  const filteredFlags = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return detectedFlags.filter((flag) => {
      if (categoryFilter !== 'all' && flag.category !== categoryFilter) return false;
      const st = getFlagState(flag.id);
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (q) {
        const hay = [
          flag.title,
          flag.summary,
          flag.targetName,
          flag.targetEmail || '',
          flag.targetPhone || '',
          ...flag.evidence,
          ...flag.affectedOrderIds.map((id) => `#${id}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [detectedFlags, categoryFilter, statusFilter, searchQuery, reviewsMap]);

  // Combine Firestore account_deletion_requests with any user records that have deletionRequested
  const mergedPrivacyRequests = useMemo(() => {
    const map = new Map<string, PrivacyDeletionRequestDoc>();
    deletionRequests.forEach((req) => map.set(req.userId, req));
    users.forEach((u) => {
      const uid = u.uid || u.docId || String(u.id);
      if ((u.deletionRequested || u.deletionStatus === 'requested' || u.deletionStatus === 'processed') && !map.has(uid)) {
        map.set(uid, {
          id: uid,
          userId: uid,
          accountType: u.isSeller || u.role === 'seller' ? 'seller' : 'customer',
          email: u.email,
          phone: u.phone,
          name: u.name,
          reason: u.deletionReason,
          status: u.deletionStatus === 'processed' ? 'processed' : 'requested',
          personalDataAnonymized: u.deletionStatus === 'processed',
          financialRecordsRetainedForCompliance: true,
          requestedAt: u.deletionRequestedAt,
        });
      }
    });
    return Array.from(map.values()).sort(
      (a, b) =>
        parseTimestampMs(b.updatedAt || b.requestedAt) -
        parseTimestampMs(a.updatedAt || a.requestedAt)
    );
  }, [deletionRequests, users]);

  const pendingPrivacyCount = useMemo(
    () => mergedPrivacyRequests.filter((r) => r.status === 'requested').length,
    [mergedPrivacyRequests]
  );

  const persistReviewDecision = async (record: FraudReviewRecord) => {
    const updatedMap = { ...reviewsMap, [record.flagId]: record };
    setReviewsMap(updatedMap);
    saveFraudReviewsLocal(updatedMap);
    try {
      await setDoc(doc(db, 'fraud_monitoring_reviews', sanitizeDocKey(record.flagId)), record, {
        merge: true,
      });
    } catch {
      // local mirror already saved
    }
  };

  const handleMarkReviewed = async (flag: DetectedFraudFlag, note?: string) => {
    setBusyFlagId(flag.id);
    const nowIso = new Date().toISOString();
    const record: FraudReviewRecord = {
      flagId: flag.id,
      status: 'reviewed',
      reviewedBy: adminEmail || PRIMARY_STORE_OWNER_EMAIL,
      reviewedAt: nowIso,
      note: (note || '').trim() || 'Reviewed and cleared by admin',
      accountFlagged: false,
      targetType: flag.targetType,
      targetId: flag.targetId,
      targetLabel: flag.targetName,
      category: flag.category,
    };
    await persistReviewDecision(record);
    await writeSecurityAuditLogSafe({
      adminEmail,
      adminUid,
      summary: `Fraud flag marked reviewed (${CATEGORY_META[flag.category].label}) for ${flag.targetName} — ${record.note}`,
      targetId: flag.targetId,
    });
    setBusyFlagId(null);
    setActiveActionModal(null);
    setActionNote('');
    onToast?.(`Marked "${flag.title}" for ${flag.targetName} as Reviewed.`, 'success');
  };

  const handleReopenFlag = async (flag: DetectedFraudFlag) => {
    setBusyFlagId(flag.id);
    const nowIso = new Date().toISOString();
    const record: FraudReviewRecord = {
      flagId: flag.id,
      status: 'pending',
      reviewedBy: adminEmail || PRIMARY_STORE_OWNER_EMAIL,
      reviewedAt: nowIso,
      note: 'Reopened for human review',
      accountFlagged: false,
      targetType: flag.targetType,
      targetId: flag.targetId,
      targetLabel: flag.targetName,
      category: flag.category,
    };
    await persistReviewDecision(record);
    setBusyFlagId(null);
    onToast?.(`Reopened fraud flag for ${flag.targetName}.`, 'info');
  };

  const handleConfirmFlagAccount = async (flag: DetectedFraudFlag) => {
    const cleanEmail = (flag.targetEmail || '').trim().toLowerCase();
    if (cleanEmail && cleanEmail === PRIMARY_STORE_OWNER_EMAIL) {
      onToast?.(
        `Primary Store Owner account (${PRIMARY_STORE_OWNER_EMAIL}) cannot be flagged or suspended.`,
        'error'
      );
      return;
    }

    const reasonText =
      actionNote.trim() || `Fraud monitoring flag (${CATEGORY_META[flag.category].label}): ${flag.summary}`;

    setBusyFlagId(flag.id);
    const nowIso = new Date().toISOString();

    try {
      // 1. Mark fraud flag metadata directly on customer or seller Firestore document
      if (flag.targetType === 'customer' && flag.matchedUser) {
        const userDocId = flag.matchedUser.docId || flag.matchedUser.uid;
        if (userDocId) {
          await setDoc(
            doc(db, 'users', userDocId),
            {
              fraudFlagged: true,
              fraudFlagCategory: flag.category,
              fraudFlagReason: reasonText,
              fraudFlaggedAt: nowIso,
              fraudFlaggedBy: adminEmail || PRIMARY_STORE_OWNER_EMAIL,
              updatedAt: nowIso,
            },
            { merge: true }
          ).catch(() => {});
        }
        if (alsoSuspendAccount && !isUserAccountSuspended(flag.matchedUser) && onFlagCustomerAccount) {
          await onFlagCustomerAccount(flag.matchedUser, reasonText);
        }
      } else if (flag.targetType === 'seller' && flag.matchedSeller) {
        const sellerDocId = flag.matchedSeller.docId || flag.matchedSeller.uid || flag.matchedSeller.id;
        if (sellerDocId) {
          await setDoc(
            doc(db, 'sellers', sellerDocId),
            {
              fraudFlagged: true,
              fraudFlagCategory: flag.category,
              fraudFlagReason: reasonText,
              fraudFlaggedAt: nowIso,
              fraudFlaggedBy: adminEmail || PRIMARY_STORE_OWNER_EMAIL,
              updatedAt: nowIso,
            },
            { merge: true }
          ).catch(() => {});
        }
        if (
          alsoSuspendAccount &&
          normalizeSellerStatus(flag.matchedSeller.status) !== 'suspended' &&
          onFlagSellerAccount
        ) {
          await onFlagSellerAccount(flag.matchedSeller, reasonText);
        }
      }

      // 2. Persist review status & audit log
      const record: FraudReviewRecord = {
        flagId: flag.id,
        status: 'account_flagged',
        reviewedBy: adminEmail || PRIMARY_STORE_OWNER_EMAIL,
        reviewedAt: nowIso,
        note: reasonText,
        accountFlagged: true,
        accountSuspended: alsoSuspendAccount,
        targetType: flag.targetType,
        targetId: flag.targetId,
        targetLabel: flag.targetName,
        category: flag.category,
      };
      await persistReviewDecision(record);
      await writeSecurityAuditLogSafe({
        adminEmail,
        adminUid,
        summary: `Flagged ${flag.targetType} account "${flag.targetName}" (${CATEGORY_META[flag.category].label})${
          alsoSuspendAccount ? ' & suspended access' : ''
        } — ${reasonText}`,
        targetId: flag.targetId,
      });

      setActiveActionModal(null);
      setActionNote('');
      onToast?.(
        `${flag.targetType === 'seller' ? 'Seller' : 'Customer'} account "${flag.targetName}" has been flagged${
          alsoSuspendAccount ? ' and restricted' : ''
        }.`,
        'success'
      );
    } finally {
      setBusyFlagId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Sub-view Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
            <i className="fa-solid fa-shield-halved text-[#2874F0]"></i>
            <span>Fraud Monitoring &amp; Privacy Compliance</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Automated human-review flags for failed payments, rapid order bursts, coupon abuse &amp; seller cancellations.
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-200/80 p-1 text-xs font-extrabold self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSubView('fraud_flags')}
            className={`px-3 py-2 rounded-lg transition inline-flex items-center gap-1.5 ${
              subView === 'fraud_flags'
                ? 'bg-white text-[#2874F0] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <i className="fa-solid fa-triangle-exclamation text-[11px]"></i>
            <span>Fraud Flags ({kpis.pending} Open)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('privacy_requests')}
            className={`px-3 py-2 rounded-lg transition inline-flex items-center gap-1.5 ${
              subView === 'privacy_requests'
                ? 'bg-white text-[#2874F0] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <i className="fa-solid fa-user-shield text-[11px]"></i>
            <span>Privacy Requests ({pendingPrivacyCount})</span>
          </button>
        </div>
      </div>

      {subView === 'fraud_flags' ? (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Pending Human Review
              </p>
              <p className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
                {kpis.pending}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Out of {kpis.total} detected signal{kpis.total === 1 ? '' : 's'}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-rose-200 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600">
                High-Risk Open Flags
              </p>
              <p className="mt-1 text-2xl font-extrabold text-rose-700 tabular-nums">
                {kpis.highRiskPending}
              </p>
              <p className="text-[11px] text-rose-600/80 mt-0.5">
                Requires priority verification
              </p>
            </div>
            <div className="bg-white rounded-xl border border-emerald-200 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                Marked Reviewed
              </p>
              <p className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">
                {kpis.reviewed}
              </p>
              <p className="text-[11px] text-emerald-700/80 mt-0.5">
                Cleared by human review
              </p>
            </div>
            <div className="bg-white rounded-xl border border-amber-200 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                Accounts Flagged
              </p>
              <p className="mt-1 text-2xl font-extrabold text-amber-800 tabular-nums">
                {kpis.flaggedAccounts}
              </p>
              <p className="text-[11px] text-amber-700 mt-0.5">
                Customers &amp; sellers escalated
              </p>
            </div>
          </div>

          {/* Filter & Search Bar */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All Signals' },
                    { id: 'failed_payments', label: 'Failed Payments' },
                    { id: 'rapid_orders', label: 'Rapid Orders' },
                    { id: 'coupon_abuse', label: 'Coupon Abuse' },
                    { id: 'seller_cancellations', label: 'Seller Cancellations' },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                      categoryFilter === cat.id
                        ? 'bg-[#2874F0] text-white border-[#2874F0]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | FraudFlagReviewState)}
                  className="h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 focus:outline-none focus:border-[#2874F0]"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending Review</option>
                  <option value="reviewed">Marked Reviewed</option>
                  <option value="account_flagged">Account Flagged</option>
                </select>
                <div className="relative flex-1 min-w-[200px]">
                  <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3 top-1/2 -translate-y-1/2"></i>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search account, order #, coupon..."
                    className="w-full h-9 pl-8 pr-3 rounded-lg bg-slate-50 border border-slate-200 text-xs focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Detected Fraud Flags List */}
          {filteredFlags.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                <i className="fa-solid fa-shield-check text-xl"></i>
              </div>
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  No Matching Fraud Monitoring Flags
                </h2>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto leading-relaxed">
                  All automated risk detectors are actively scanning live orders, payment logs, promo redemptions, and seller cancellations in real time.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1 text-[11px] font-semibold text-slate-600">
                <span className="px-2.5 py-1 rounded-md bg-slate-100">2+ Failed Payments</span>
                <span className="px-2.5 py-1 rounded-md bg-slate-100">Rapid Order Bursts</span>
                <span className="px-2.5 py-1 rounded-md bg-slate-100">Repeated / Abusive Coupons</span>
                <span className="px-2.5 py-1 rounded-md bg-slate-100">Seller Cancel Spikes</span>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredFlags.map((flag) => {
                const review = reviewsMap[flag.id];
                const reviewStatus: FraudFlagReviewState = review?.status || 'pending';
                const catMeta = CATEGORY_META[flag.category];
                const isBusy = busyFlagId === flag.id;

                return (
                  <div
                    key={flag.id}
                    className={`bg-white rounded-xl border p-4 sm:p-5 space-y-3.5 transition ${
                      reviewStatus === 'account_flagged'
                        ? 'border-rose-300 bg-rose-50/20'
                        : reviewStatus === 'reviewed'
                        ? 'border-emerald-200 bg-emerald-50/15'
                        : flag.severity === 'high'
                        ? 'border-rose-200'
                        : 'border-amber-200'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-extrabold inline-flex items-center gap-1 ${catMeta.badgeClass}`}
                          >
                            <i className={`fa-solid ${catMeta.icon}`}></i>
                            <span>{catMeta.label}</span>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                              flag.severity === 'high'
                                ? 'bg-rose-600 text-white'
                                : 'bg-amber-500 text-white'
                            }`}
                          >
                            {flag.severity} Risk
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold uppercase">
                            {flag.targetType === 'seller' ? 'Seller Account' : 'Customer Account'}
                          </span>
                          {reviewStatus === 'reviewed' && (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold inline-flex items-center gap-1">
                              <i className="fa-solid fa-circle-check"></i>
                              <span>Reviewed</span>
                            </span>
                          )}
                          {reviewStatus === 'account_flagged' && (
                            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-extrabold inline-flex items-center gap-1">
                              <i className="fa-solid fa-flag"></i>
                              <span>Account Flagged</span>
                            </span>
                          )}
                          {flag.isTargetAlreadyRestricted && (
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-white text-[10px] font-extrabold">
                              Account Restricted
                            </span>
                          )}
                        </div>

                        <h3 className="text-sm font-extrabold text-slate-900">{flag.title}</h3>
                        <p className="text-xs text-slate-700 leading-relaxed">{flag.summary}</p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 pt-0.5">
                          <span>
                            <strong className="text-slate-800">Account:</strong> {flag.targetName}
                          </span>
                          {flag.targetEmail && (
                            <span>
                              <strong className="text-slate-800">Email:</strong> {flag.targetEmail}
                            </span>
                          )}
                          {flag.targetPhone && (
                            <span>
                              <strong className="text-slate-800">Phone:</strong> {flag.targetPhone}
                            </span>
                          )}
                          <span>
                            <strong className="text-slate-800">Detected:</strong>{' '}
                            {formatDateTimeIN(flag.detectedAt)}
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0 sm:text-right flex sm:flex-col items-center sm:items-end justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          {flag.metricLabel}
                        </span>
                        <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                          {flag.metricValue}
                        </span>
                      </div>
                    </div>

                    {/* Evidence Bullet Details */}
                    <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 space-y-1">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                        Automated Signals Detected
                      </p>
                      <ul className="space-y-1 text-xs text-slate-700 list-disc list-inside">
                        {flag.evidence.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                      {flag.affectedOrderIds.length > 0 && onOpenOrder && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
                          <span className="text-[11px] font-semibold text-slate-500">Inspect Orders:</span>
                          {flag.affectedOrderIds.map((oid) => (
                            <button
                              key={oid}
                              type="button"
                              onClick={() => onOpenOrder(oid)}
                              className="px-2 py-0.5 rounded bg-white border border-blue-200 text-[#2874F0] text-[11px] font-bold hover:bg-blue-50 transition"
                            >
                              #{oid}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Human Review Trail if already actioned */}
                    {review && review.status !== 'pending' && (
                      <div className="rounded-lg bg-white border border-slate-200 px-3 py-2 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <strong className="text-slate-800">
                            {review.status === 'account_flagged' ? 'Flagged' : 'Reviewed'} by{' '}
                            {review.reviewedBy}
                          </strong>{' '}
                          on {formatDateTimeIN(review.reviewedAt)}
                          {review.note ? ` · Note: ${review.note}` : ''}
                        </span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReopenFlag(flag)}
                          className="text-[#2874F0] font-bold hover:underline disabled:opacity-50"
                        >
                          Reopen
                        </button>
                      </div>
                    )}

                    {/* Primary Human Review Actions */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {reviewStatus !== 'reviewed' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setActionNote('');
                            setActiveActionModal({ flag, action: 'review' });
                          }}
                          className="px-3.5 min-h-[38px] rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition inline-flex items-center gap-1.5 disabled:opacity-60"
                        >
                          <i className="fa-solid fa-check"></i>
                          <span>Mark Reviewed</span>
                        </button>
                      )}
                      {reviewStatus !== 'account_flagged' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setActionNote(
                              `Flagged via Fraud Monitor (${catMeta.label}): ${flag.summary}`
                            );
                            setAlsoSuspendAccount(flag.severity === 'high');
                            setActiveActionModal({ flag, action: 'flag_account' });
                          }}
                          className="px-3.5 min-h-[38px] rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold transition inline-flex items-center gap-1.5 disabled:opacity-60"
                        >
                          <i className="fa-solid fa-flag"></i>
                          <span>Flag Account</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* Privacy & Account Deletion Audit Trail (Admin Read-Only Overview) */
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                User Privacy &amp; Account Deletion Requests
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Audit trail of customer &amp; seller personal data deletion requests. Financial, GST/tax, and order records remain preserved.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold">
              {mergedPrivacyRequests.length} Record{mergedPrivacyRequests.length === 1 ? '' : 's'}
            </span>
          </div>

          {mergedPrivacyRequests.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No account deletion or personal data anonymization requests recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {mergedPrivacyRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold text-slate-900">
                        {req.name || req.anonymizedToken || req.userId}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold uppercase">
                        {req.accountType || 'customer'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                          req.status === 'processed'
                            ? 'bg-emerald-100 text-emerald-800'
                            : req.status === 'cancelled'
                            ? 'bg-slate-200 text-slate-600'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {req.status === 'processed'
                          ? 'Personal Data Anonymized'
                          : req.status === 'cancelled'
                          ? 'Cancelled'
                          : 'Pending Review'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      {req.email || 'Anonymized'} {req.storeName ? `· Store: ${req.storeName}` : ''}
                    </p>
                    {req.reason && (
                      <p className="text-[11px] text-slate-500">Reason: {req.reason}</p>
                    )}
                    <p className="text-[10px] text-emerald-700 font-semibold">
                      <i className="fa-solid fa-file-invoice mr-1"></i>
                      Order &amp; accounting audit records preserved for statutory compliance
                    </p>
                  </div>
                  <div className="text-[11px] text-slate-500 sm:text-right shrink-0">
                    <div>Requested: {formatDateTimeIN(req.requestedAt)}</div>
                    {req.processedAt && <div>Anonymized: {formatDateTimeIN(req.processedAt)}</div>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Confirmation Modal for Mark Reviewed / Flag Account */}
      {activeActionModal && (
        <div
          onClick={() => setActiveActionModal(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div
              className={`px-5 py-4 text-white flex items-center justify-between ${
                activeActionModal.action === 'flag_account' ? 'bg-rose-600' : 'bg-emerald-600'
              }`}
            >
              <div className="flex items-center gap-2">
                <i
                  className={`fa-solid ${
                    activeActionModal.action === 'flag_account' ? 'fa-flag' : 'fa-circle-check'
                  }`}
                ></i>
                <h2 className="text-sm font-extrabold">
                  {activeActionModal.action === 'flag_account'
                    ? 'Flag Account for Fraud'
                    : 'Mark Fraud Signal Reviewed'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveActionModal(null)}
                className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                <p className="font-extrabold text-slate-900">
                  {activeActionModal.flag.targetName}{' '}
                  <span className="font-semibold text-slate-500">
                    ({activeActionModal.flag.targetType})
                  </span>
                </p>
                <p className="text-slate-600">{activeActionModal.flag.summary}</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {activeActionModal.action === 'flag_account'
                    ? 'Audit Reason (Required for Compliance Log)'
                    : 'Review Note (Optional)'}
                </label>
                <textarea
                  rows={3}
                  value={actionNote}
                  onChange={(e) => setActionNote(e.target.value)}
                  placeholder={
                    activeActionModal.action === 'flag_account'
                      ? 'Document why this account is being flagged...'
                      : 'e.g. Verified genuine customer purchase / false positive'
                  }
                  className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>

              {activeActionModal.action === 'flag_account' && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alsoSuspendAccount}
                    onChange={(e) => setAlsoSuspendAccount(e.target.checked)}
                    className="mt-0.5 rounded border-rose-300 text-rose-600"
                  />
                  <span className="text-xs text-rose-900 leading-relaxed">
                    <strong>Also suspend this {activeActionModal.flag.targetType} account immediately</strong>{' '}
                    to block new checkouts or store operations until cleared by an Admin.
                  </span>
                </label>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setActiveActionModal(null)}
                  className="px-4 h-10 rounded-lg border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busyFlagId === activeActionModal.flag.id}
                  onClick={() => {
                    if (activeActionModal.action === 'review') {
                      handleMarkReviewed(activeActionModal.flag, actionNote);
                    } else {
                      handleConfirmFlagAccount(activeActionModal.flag);
                    }
                  }}
                  className={`px-4 h-10 rounded-lg text-white text-xs font-extrabold transition disabled:opacity-60 ${
                    activeActionModal.action === 'flag_account'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  {busyFlagId === activeActionModal.flag.id
                    ? 'Saving...'
                    : activeActionModal.action === 'flag_account'
                    ? 'Confirm Flag Account'
                    : 'Confirm Mark Reviewed'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 2. CUSTOMER & SELLER PROFILE — Privacy & Account Deletion Request Card
// ============================================================================

export interface UserPrivacyDeletionCardProps {
  accountType: 'customer' | 'seller';
  user: User;
  sellerProfile?: SellerProfile | null;
  onUserUpdated?: (updatedUser: User) => void;
  onAccountAnonymized?: () => void;
  onNotify?: (opts: { title: string; message: string; type?: 'info' | 'success' | 'error' }) => void;
}

const DELETION_REASONS = [
  'Privacy & personal data concerns',
  'No longer using Smart Basket',
  'Closing business / seller store',
  'Created a duplicate account',
  'Other reason',
];

export const UserPrivacyDeletionCard: React.FC<UserPrivacyDeletionCardProps> = ({
  accountType,
  user,
  sellerProfile,
  onUserUpdated,
  onAccountAnonymized,
  onNotify,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [executionMode, setExecutionMode] = useState<'anonymize_now' | 'request_review'>(
    'anonymize_now'
  );
  const [selectedReason, setSelectedReason] = useState(DELETION_REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [ackChecked, setAckChecked] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const cleanEmail = (user.email || sellerProfile?.email || auth.currentUser?.email || '')
    .trim()
    .toLowerCase();
  const isMasterAdminOwner = cleanEmail === PRIMARY_STORE_OWNER_EMAIL;
  const isPendingRequest =
    (user.deletionRequested || user.deletionStatus === 'requested') &&
    user.deletionStatus !== 'processed';
  const isAlreadyProcessed = user.deletionStatus === 'processed';

  const finalReason =
    selectedReason === 'Other reason'
      ? customReason.trim() || 'User requested account & personal data deletion'
      : customReason.trim()
      ? `${selectedReason} — ${customReason.trim()}`
      : selectedReason;

  const openDeletionModal = () => {
    setErrorMsg('');
    setExecutionMode('anonymize_now');
    setSelectedReason(
      accountType === 'seller' ? 'Closing business / seller store' : DELETION_REASONS[0]
    );
    setCustomReason('');
    setAckChecked(false);
    setConfirmPhrase('');
    setModalOpen(true);
  };

  const handleCancelPendingRequest = async () => {
    if (busy) return;
    setBusy(true);
    const res = await cancelAccountDeletionRequestFirestore(user);
    setBusy(false);
    if (res.success) {
      onUserUpdated?.({
        ...user,
        deletionRequested: false,
        deletionStatus: 'none',
      });
      onNotify?.({
        title: 'Deletion Request Cancelled',
        message: res.message,
        type: 'success',
      });
    } else {
      onNotify?.({
        title: 'Unable to Update Request',
        message: res.message,
        type: 'error',
      });
    }
  };

  const handleSubmitDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (isMasterAdminOwner) {
      setErrorMsg(
        `Primary Store Owner account (${PRIMARY_STORE_OWNER_EMAIL}) is protected from self-deletion.`
      );
      return;
    }

    if (!ackChecked) {
      setErrorMsg(
        'Please confirm you understand that order, payment, and tax accounting audit records are preserved.'
      );
      return;
    }

    if (confirmPhrase.trim().toUpperCase() !== 'DELETE') {
      setErrorMsg('Please type DELETE in the confirmation box to proceed.');
      return;
    }

    const uid = auth.currentUser?.uid || user.uid || user.docId;
    if (!uid) {
      setErrorMsg('Please sign in again to process your account privacy request.');
      return;
    }

    setBusy(true);
    const nowIso = new Date().toISOString();

    try {
      if (executionMode === 'request_review') {
        const res = await requestAccountDeletionFirestore({
          user,
          reason: finalReason,
        });
        if (!res.success) {
          setErrorMsg(res.message);
          setBusy(false);
          return;
        }
        // Enrich compliance request record with accountType/storeName
        await setDoc(
          doc(db, 'account_deletion_requests', uid),
          {
            accountType,
            storeName: sellerProfile?.storeName || '',
            financialRecordsRetainedForCompliance: true,
            updatedAt: nowIso,
          },
          { merge: true }
        ).catch(() => {});

        onUserUpdated?.({
          ...user,
          deletionRequested: true,
          deletionRequestedAt: res.requestedAt || nowIso,
          deletionReason: finalReason,
          deletionStatus: 'requested',
        });
        setModalOpen(false);
        onNotify?.({
          title: 'Account Deletion Request Submitted',
          message:
            'Your request has been logged. Personal data will be anonymized upon processing while statutory order and accounting records remain intact.',
          type: 'success',
        });
        return;
      }

      // Immediate safe personal data anonymization & clearing
      const anonToken = buildAnonymizedToken(uid);
      const anonEmail = `deleted_${anonToken.toLowerCase()}@anonymized.smartbasket.local`;

      // 1. Anonymize personal fields on users/{uid} while keeping uid/id/accounting links intact
      await setDoc(
        doc(db, 'users', uid),
        {
          name: `Deleted User (${anonToken})`,
          email: anonEmail,
          phone: '',
          phoneNumber: '',
          address: '',
          recentlyViewedIds: [],
          recentSearches: [],
          status: 'suspended',
          suspensionReason: 'Account closed & personal data anonymized by user privacy request',
          deletionRequested: true,
          deletionRequestedAt: user.deletionRequestedAt || nowIso,
          deletionProcessedAt: nowIso,
          deletionReason: finalReason,
          deletionStatus: 'processed',
          personalDataAnonymized: true,
          anonymizedToken: anonToken,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      // 2. If Seller account, anonymize personal/KYC fields on sellers/{docId} while preserving payout & commission audit history
      if (sellerProfile) {
        const sellerDocId = sellerProfile.docId || sellerProfile.uid || sellerProfile.id;
        if (sellerDocId) {
          await setDoc(
            doc(db, 'sellers', sellerDocId),
            {
              ownerName: `Anonymized Owner (${anonToken})`,
              email: anonEmail,
              businessEmail: anonEmail,
              phone: '',
              whatsappNumber: '',
              pickupAddress: '[Personal Address Cleared]',
              idProofPhoto: '',
              idProofLabel: '',
              shopLogo: '',
              status: 'suspended',
              deletionRequested: true,
              deletionStatus: 'processed',
              personalDataAnonymized: true,
              anonymizedAt: nowIso,
              updatedAt: nowIso,
            },
            { merge: true }
          ).catch(() => {});
        }
      }

      // 3. Record immutable compliance entry in account_deletion_requests/{uid}
      // Note: Orders, payments, GST/tax invoices & seller payouts are intentionally untouched.
      await setDoc(
        doc(db, 'account_deletion_requests', uid),
        {
          userId: uid,
          accountType,
          name: `Deleted User (${anonToken})`,
          email: anonEmail,
          phone: '',
          storeName: sellerProfile?.storeName || '',
          reason: finalReason,
          status: 'processed',
          personalDataAnonymized: true,
          anonymizedToken: anonToken,
          financialRecordsRetainedForCompliance: true,
          requestedAt: user.deletionRequestedAt || nowIso,
          processedAt: nowIso,
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});

      // 4. Clear personal browser caches (addresses, search history, wishlist, cart) without removing audit caches
      clearLocalPersonalCachesForUser(uid);

      const anonymizedUser: User = {
        ...user,
        name: `Deleted User (${anonToken})`,
        email: anonEmail,
        phone: '',
        phoneNumber: '',
        address: '',
        recentlyViewedIds: [],
        recentSearches: [],
        status: 'suspended',
        deletionRequested: true,
        deletionRequestedAt: user.deletionRequestedAt || nowIso,
        deletionReason: finalReason,
        deletionStatus: 'processed',
      };
      onUserUpdated?.(anonymizedUser);
      setModalOpen(false);
      onNotify?.({
        title: 'Personal Data Anonymized & Account Closed',
        message:
          'Your personal profile details, phone, and saved addresses have been safely cleared. Required order, GST/tax invoice, and accounting audit records remain archived for legal compliance.',
        type: 'success',
      });
      onAccountAnonymized?.();
    } catch (err) {
      setErrorMsg(getFirestoreErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <i className="fa-solid fa-user-shield text-rose-600"></i>
            <span>Privacy &amp; Account Data Deletion</span>
          </h2>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            Control your personal information on Smart Basket. Deleting your{' '}
            {accountType === 'seller' ? 'seller & personal' : 'customer'} account safely clears and
            anonymizes personal details (name, phone, email, saved addresses
            {accountType === 'seller' ? ', and uploaded KYC proof' : ''}) while preserving required
            order, GST/tax invoice, and accounting audit records.
          </p>
        </div>
      </div>

      {/* Clear Retention vs. Anonymization Summary */}
      <div className="grid sm:grid-cols-2 gap-2.5 text-[11px]">
        <div className="rounded-lg bg-rose-50/70 border border-rose-200/80 p-3 space-y-1">
          <p className="font-extrabold text-rose-900 flex items-center gap-1.5">
            <i className="fa-solid fa-eraser"></i>
            <span>Cleared / Anonymized Safely</span>
          </p>
          <p className="text-rose-800 leading-relaxed">
            Full name, personal email, mobile number, saved addresses, search/view history
            {accountType === 'seller' ? ', pickup street address & ID proof photo' : ''}.
          </p>
        </div>
        <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1">
          <p className="font-extrabold text-slate-800 flex items-center gap-1.5">
            <i className="fa-solid fa-scale-balanced text-[#2874F0]"></i>
            <span>Preserved for Legal &amp; Tax Audit</span>
          </p>
          <p className="text-slate-600 leading-relaxed">
            Completed orders, Razorpay/COD payment logs, refund ledgers, GST/tax invoices
            {accountType === 'seller' ? ', commission & payout settlement records' : ''}.
          </p>
        </div>
      </div>

      {isMasterAdminOwner ? (
        <p className="text-xs font-semibold text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
          Master Admin store owner account ({PRIMARY_STORE_OWNER_EMAIL}) is protected from self-deletion.
        </p>
      ) : isAlreadyProcessed ? (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
          <p className="font-extrabold flex items-center gap-1.5">
            <i className="fa-solid fa-circle-check"></i>
            <span>Personal Data Anonymized</span>
          </p>
          <p className="text-[11px] text-emerald-800">
            Personal profile information has been cleared while order and accounting audit records remain preserved.
          </p>
        </div>
      ) : isPendingRequest ? (
        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 space-y-2.5">
          <div className="text-xs text-amber-900 space-y-1">
            <p className="font-bold flex items-center gap-1.5">
              <i className="fa-solid fa-clock"></i>
              <span>Account Deletion Request Pending</span>
            </p>
            {user.deletionRequestedAt && (
              <p className="text-[11px] text-amber-800">
                Submitted on {formatDateTimeIN(user.deletionRequestedAt)}
              </p>
            )}
            <p className="text-[11px] text-amber-800">
              You can cancel this request or proceed with immediate personal data anonymization below.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleCancelPendingRequest}
              className="px-3.5 min-h-[38px] rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-bold hover:bg-amber-100 transition disabled:opacity-60"
            >
              {busy ? 'Updating...' : 'Cancel Deletion Request'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={openDeletionModal}
              className="px-3.5 min-h-[38px] rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition disabled:opacity-60"
            >
              Anonymize &amp; Delete Now
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={openDeletionModal}
          className="px-4 min-h-[40px] rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold transition inline-flex items-center gap-2"
        >
          <i className="fa-solid fa-trash-can"></i>
          <span>Delete My Account &amp; Personal Data</span>
        </button>
      )}

      {/* Privacy & Account Deletion Confirmation Modal */}
      {modalOpen && (
        <div
          onClick={() => !busy && setModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            <div className="px-5 py-4 bg-rose-600 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <i className="fa-solid fa-user-slash"></i>
                <h3 className="text-sm font-extrabold">Delete My Account &amp; Personal Data</h3>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSubmitDeletion} className="p-5 space-y-4 overflow-y-auto">
              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-start gap-2">
                  <i className="fa-solid fa-circle-exclamation mt-0.5 shrink-0"></i>
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Choose Immediate Anonymization vs Scheduled Review Request */}
              <div className="space-y-2">
                <label className="block text-xs font-extrabold text-slate-800">
                  Choose Deletion Method
                </label>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setExecutionMode('anonymize_now')}
                    className={`p-3 rounded-xl border text-left transition ${
                      executionMode === 'anonymize_now'
                        ? 'border-rose-500 bg-rose-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs font-extrabold text-slate-900">
                      Anonymize &amp; Clear Now
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Immediately clears PII, closes account access, and signs you out safely.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExecutionMode('request_review')}
                    className={`p-3 rounded-xl border text-left transition ${
                      executionMode === 'request_review'
                        ? 'border-[#2874F0] bg-blue-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs font-extrabold text-slate-900">
                      Submit Deletion Request
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Queues your account for compliance review; cancellable before processing.
                    </p>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Reason for Leaving
                </label>
                <select
                  value={selectedReason}
                  onChange={(e) => setSelectedReason(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                >
                  {DELETION_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Additional Details <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <textarea
                  rows={2}
                  value={customReason}
                  onChange={(e) => setCustomReason(e.target.value)}
                  placeholder="Share any feedback or notes for our privacy team..."
                  className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-700 leading-relaxed space-y-1">
                <p className="font-extrabold text-slate-900">Audit &amp; Statutory Retention Notice</p>
                <p>
                  Personal identifiers (name, contact phone, email, saved addresses
                  {accountType === 'seller' ? ', pickup street address, and ID proof photos' : ''})
                  will be wiped/anonymized. However, <strong>order history, payment transactions,
                  refunds, GST/tax invoices{accountType === 'seller' ? ', and seller payout ledgers' : ''}</strong>{' '}
                  are preserved strictly as required by Indian accounting and tax laws.
                </p>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ackChecked}
                  onChange={(e) => setAckChecked(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-rose-600"
                />
                <span>
                  I understand my personal data will be anonymized/cleared and required accounting
                  &amp; order audit records will be retained for legal compliance.
                </span>
              </label>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Type <span className="font-mono text-rose-600">DELETE</span> to confirm
                </label>
                <input
                  type="text"
                  value={confirmPhrase}
                  onChange={(e) => setConfirmPhrase(e.target.value)}
                  placeholder="Type DELETE"
                  className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono font-bold uppercase focus:bg-white focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setModalOpen(false)}
                  className="px-4 h-10 rounded-lg border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !ackChecked || confirmPhrase.trim().toUpperCase() !== 'DELETE'}
                  className="px-4 h-10 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold transition disabled:opacity-50"
                >
                  {busy
                    ? 'Processing...'
                    : executionMode === 'anonymize_now'
                    ? 'Anonymize & Delete My Account'
                    : 'Submit Deletion Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
