import {
  Order,
  User,
  extractPincodeFromAddress,
  isOnlinePaidOrder,
} from '../types';

export type FraudRiskLevel = 'HIGH' | 'MEDIUM' | 'LOW' | 'CLEAR';

export interface FraudRiskAssessment {
  level: FraudRiskLevel;
  score: number;
  flagged: boolean;
  reasons: string[];
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const FIVE_MINUTES_MS = 5 * 60 * 1000;

export function evaluateOrderFraudRisk(
  order: Order,
  allOrders: Order[],
  users: User[],
  blockedPincodes: string[] = []
): FraudRiskAssessment {
  if (order.fraudReviewStatus === 'cleared') {
    return {
      level: 'CLEAR',
      score: 0,
      flagged: false,
      reasons: ['Cleared as safe by Admin review'],
    };
  }

  let score = 0;
  const reasons: string[] = [];

  const orderTotal = Number(order.total_amount ?? order.total ?? 0);
  const isCod = !isOnlinePaidOrder(order);
  const cleanPhone = (order.phone || '').replace(/\D/g, '').slice(-10);
  const cleanEmail = (order.email || '').trim().toLowerCase();
  const pincode = extractPincodeFromAddress(order.address, order.pincode);

  // 1. Repeated failed Delivery OTP attempts
  const failedOtpCount = Number(order.failedOtpAttempts || 0);
  if (failedOtpCount >= 2) {
    score += failedOtpCount >= 3 ? 45 : 30;
    reasons.push(`Repeated failed Delivery OTP (${failedOtpCount} failed attempts)`);
  }

  // 2. Blocked or unserviceable/invalid pincode check
  const normalizedBlockedPins = new Set(
    blockedPincodes.map((p) => p.replace(/\D/g, '').slice(0, 6)).filter((p) => p.length === 6)
  );
  if (!pincode || !/^[1-9]\d{5}$/.test(pincode)) {
    score += 35;
    reasons.push('Unserviceable or invalid 6-digit delivery pincode');
  } else if (normalizedBlockedPins.has(pincode)) {
    score += 55;
    reasons.push(`Delivery pincode ${pincode} is blocked / unserviceable`);
  }

  // 3. Blocked user account check & new account age check
  const matchedUser = users.find(
    (u) =>
      (order.userId && (u.uid === order.userId || u.docId === order.userId)) ||
      (cleanEmail && u.email?.toLowerCase() === cleanEmail) ||
      (cleanPhone.length === 10 && u.phone?.replace(/\D/g, '').slice(-10) === cleanPhone)
  );

  if (matchedUser?.status === 'blocked') {
    score += 60;
    reasons.push('Order linked to a Blocked customer account');
  }

  const orderTimeMs = new Date(order.created_at).getTime() || Date.now();
  const userCreatedMs = matchedUser?.created_at ? new Date(matchedUser.created_at).getTime() : NaN;
  const isNewAccount =
    !matchedUser ||
    (!Number.isNaN(userCreatedMs) && orderTimeMs - userCreatedMs <= SEVEN_DAYS_MS);

  // Related orders from same buyer (uid, email, or phone)
  const sameBuyerOrders = allOrders.filter((other) => {
    if (order.userId && other.userId && order.userId === other.userId) return true;
    if (cleanEmail && other.email && other.email.trim().toLowerCase() === cleanEmail) return true;
    if (
      cleanPhone.length === 10 &&
      other.phone &&
      other.phone.replace(/\D/g, '').slice(-10) === cleanPhone
    ) {
      return true;
    }
    return false;
  });

  const isFirstTimeBuyer = sameBuyerOrders.length <= 1 || isNewAccount;

  // 4. High-value first-time COD or multiple new-account COD orders
  const codOrdersFromBuyer = sameBuyerOrders.filter(
    (o) => !isOnlinePaidOrder(o) && o.status !== 'Cancelled'
  );
  if (isCod && isFirstTimeBuyer && orderTotal >= 5000) {
    score += 35;
    reasons.push(
      `High-value first-time COD order (₹${orderTotal.toLocaleString('en-IN')})`
    );
  }
  if (isCod && isNewAccount && codOrdersFromBuyer.length >= 2) {
    score += 35;
    reasons.push(
      `Multiple COD orders (${codOrdersFromBuyer.length}) placed by a new account`
    );
  }

  // 5. Rapid duplicate order within 5 minutes (same customer/phone/email)
  const rapidDuplicates = sameBuyerOrders.filter((other) => {
    const isSameOrder =
      (order.docId && other.docId && order.docId === other.docId) || other.id === order.id;
    if (isSameOrder || other.status === 'Cancelled') return false;
    const t = new Date(other.created_at).getTime();
    return !Number.isNaN(t) && Math.abs(orderTimeMs - t) <= FIVE_MINUTES_MS;
  });
  if (rapidDuplicates.length > 0) {
    const exactAmountMatch = rapidDuplicates.some(
      (other) => Math.round(Number(other.total_amount ?? other.total ?? 0)) === Math.round(orderTotal)
    );
    score += exactAmountMatch ? 45 : 35;
    reasons.push(
      exactAmountMatch
        ? `Rapid duplicate order within 5 minutes (identical ₹${orderTotal.toLocaleString('en-IN')} amount)`
        : `Rapid duplicate order within 5 minutes (${rapidDuplicates.length + 1} orders from same buyer)`
    );
  }

  // 6. High-velocity rapid orders within 1 hour
  const recentBurst = sameBuyerOrders.filter((other) => {
    const t = new Date(other.created_at).getTime();
    return !Number.isNaN(t) && Math.abs(orderTimeMs - t) <= ONE_HOUR_MS;
  });
  if (recentBurst.length >= 3) {
    score += 30;
    reasons.push(`Rapid order burst (${recentBurst.length} orders within 1 hour)`);
  }

  // 7. High cancellation / return abuse ratio
  const cancelledCount = sameBuyerOrders.filter((o) => o.status === 'Cancelled').length;
  if (cancelledCount >= 3) {
    score += 25;
    reasons.push(`Repeat cancellations (${cancelledCount} cancelled orders on account)`);
  }

  // 7. Manual Admin flag
  if (order.fraudReviewStatus === 'under_review' || order.fraudReviewStatus === 'blocked') {
    score = Math.max(score, 65);
    if (reasons.length === 0) {
      reasons.push(order.fraudReviewNote || 'Flagged by Admin for fraud review');
    }
  }

  const cappedScore = Math.min(100, score);
  const level: FraudRiskLevel =
    cappedScore >= 55 ? 'HIGH' : cappedScore >= 30 ? 'MEDIUM' : cappedScore > 0 ? 'LOW' : 'CLEAR';

  return {
    level,
    score: cappedScore,
    flagged: level === 'HIGH' || level === 'MEDIUM',
    reasons,
  };
}
