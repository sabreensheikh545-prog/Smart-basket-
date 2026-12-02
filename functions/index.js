/**
 * Smart Basket — Production Firebase Cloud Functions (Razorpay Payment Security)
 *
 * Exports:
 *  1. createRazorpayOrder   (Callable, asia-south1)
 *     - Authenticates caller via Firebase Auth
 *     - Validates cart items, live stock, delivery fees, promo codes, & Smart Coins directly from Firestore
 *     - Creates a Razorpay Order using process.env.RAZORPAY_KEY_ID & process.env.RAZORPAY_KEY_SECRET
 *     - Persists an idempotent PENDING order in Firestore (`orders/{orderDocId}`)
 *
 *  2. verifyRazorpayPayment (Callable, asia-south1)
 *     - Authenticates caller & verifies order ownership
 *     - Verifies HMAC-SHA256(`razorpay_order_id + "|" + razorpay_payment_id`) with constant-time comparison
 *     - Atomically marks the Firestore order PAID, deducts stock once, and writes `payments` + `payment_audit_logs`
 *
 *  3. razorpayWebhook       (HTTPS POST, asia-south1)
 *     - Validates `x-razorpay-signature` against raw request body using process.env.RAZORPAY_WEBHOOK_SECRET
 *     - Idempotently handles `payment.captured` and `payment.failed` events
 *
 *  4. processRazorpayRefund (Callable, asia-south1, Admin-only)
 *     - Initiates full/partial Razorpay refunds for verified admins (`sabreensheikh545@gmail.com` or active `admins`)
 *
 * Deployment (Firebase Blaze Plan):
 *   cd functions && npm install
 *   firebase functions:secrets:set RAZORPAY_KEY_ID
 *   firebase functions:secrets:set RAZORPAY_KEY_SECRET
 *   firebase functions:secrets:set RAZORPAY_WEBHOOK_SECRET
 *   firebase deploy --only functions
 */

'use strict';

const crypto = require('crypto');
const admin = require('firebase-admin');
const Razorpay = require('razorpay');
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentUpdated } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.firestore();
const REGION = 'asia-south1';
const MASTER_ADMIN_EMAIL = 'sabreensheikh545@gmail.com';

// Firebase Functions v2 Secret Manager bindings.
// Automatically injected into process.env.RAZORPAY_* at runtime in production,
// while still supporting local .env files during emulator development.
const RAZORPAY_KEY_ID_SECRET = defineSecret('RAZORPAY_KEY_ID');
const RAZORPAY_KEY_SECRET_SECRET = defineSecret('RAZORPAY_KEY_SECRET');
const RAZORPAY_WEBHOOK_SECRET_SECRET = defineSecret('RAZORPAY_WEBHOOK_SECRET');

const DEFAULT_DELIVERY_SETTINGS = {
  freeDeliveryThreshold: 499,
  deliveryCharge: 40,
  platformFee: 5,
};

// ==================== HELPERS ====================

function getRazorpayCredentials() {
  const keyId = String(process.env.RAZORPAY_KEY_ID || RAZORPAY_KEY_ID_SECRET.value() || '').trim();
  const keySecret = String(
    process.env.RAZORPAY_KEY_SECRET || RAZORPAY_KEY_SECRET_SECRET.value() || ''
  ).trim();
  if (!keyId || !keySecret) {
    throw new HttpsError(
      'failed-precondition',
      'Razorpay server credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured.'
    );
  }
  return { keyId, keySecret };
}

function getRazorpayClient() {
  const { keyId, keySecret } = getRazorpayCredentials();
  return {
    keyId,
    keySecret,
    client: new Razorpay({ key_id: keyId, key_secret: keySecret }),
  };
}

function getWebhookSecret() {
  return String(
    process.env.RAZORPAY_WEBHOOK_SECRET || RAZORPAY_WEBHOOK_SECRET_SECRET.value() || ''
  ).trim();
}

function timingSafeHexEquals(providedHex, expectedHex) {
  if (typeof providedHex !== 'string' || typeof expectedHex !== 'string') return false;
  const cleanProvided = providedHex.trim().toLowerCase();
  const cleanExpected = expectedHex.trim().toLowerCase();
  if (!/^[a-f0-9]+$/.test(cleanProvided) || cleanProvided.length !== cleanExpected.length) {
    return false;
  }
  const a = Buffer.from(cleanProvided, 'hex');
  const b = Buffer.from(cleanExpected, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sanitizeId(raw, maxLen = 64) {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.-]/g, '')
    .slice(0, maxLen);
}

function normalizePhone(raw) {
  const digits = String(raw || '').replace(/[^\d+]/g, '').trim();
  return /^(\+?91)?[6-9][0-9]{9}$/.test(digits) ? digits : '';
}

function normalizePincode(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 6);
  return /^[1-9][0-9]{5}$/.test(digits) ? digits : '';
}

function generateNumericOrderId() {
  return Number(`${Date.now().toString().slice(-7)}${Math.floor(10 + Math.random() * 89)}`);
}

function generateDeliveryOtp() {
  return String(crypto.randomInt(1000, 10000));
}

function buildDeterministicOrderDocId(uid, idempotencyKey) {
  const hash = crypto
    .createHash('sha256')
    .update(`${uid}:${idempotencyKey}`)
    .digest('hex')
    .slice(0, 24);
  return `rzp_${hash}`;
}

async function resolveProductDoc(itemInput) {
  const docId = sanitizeId(itemInput.product_doc_id || itemInput.docId || '', 128);
  if (docId) {
    const snap = await db.collection('products').doc(docId).get();
    if (snap.exists) {
      return { ref: snap.ref, docId: snap.id, data: snap.data() };
    }
  }

  const rawId = itemInput.product_id ?? itemInput.productId ?? itemInput.id;
  if (rawId !== undefined && rawId !== null && String(rawId).trim() !== '') {
    const stringId = sanitizeId(String(rawId), 128);
    if (stringId) {
      const directSnap = await db.collection('products').doc(stringId).get();
      if (directSnap.exists) {
        return { ref: directSnap.ref, docId: directSnap.id, data: directSnap.data() };
      }
    }
    const numericId = Number(rawId);
    if (Number.isFinite(numericId)) {
      const qSnap = await db.collection('products').where('id', '==', numericId).limit(1).get();
      if (!qSnap.empty) {
        const docSnap = qSnap.docs[0];
        return { ref: docSnap.ref, docId: docSnap.id, data: docSnap.data() };
      }
    }
  }

  return null;
}

async function resolveOrderDocRefByRazorpayOrderId(razorpayOrderId, explicitOrderDocId) {
  if (explicitOrderDocId) {
    const cleanDocId = sanitizeId(explicitOrderDocId, 128);
    if (cleanDocId) {
      const directRef = db.collection('orders').doc(cleanDocId);
      const snap = await directRef.get();
      if (snap.exists) return directRef;
    }
  }

  const mapSnap = await db.collection('razorpay_order_map').doc(razorpayOrderId).get();
  if (mapSnap.exists && mapSnap.data()?.orderDocId) {
    const mappedRef = db.collection('orders').doc(String(mapSnap.data().orderDocId));
    const orderSnap = await mappedRef.get();
    if (orderSnap.exists) return mappedRef;
  }

  const querySnap = await db
    .collection('orders')
    .where('razorpayOrderId', '==', razorpayOrderId)
    .limit(1)
    .get();
  if (!querySnap.empty) {
    return querySnap.docs[0].ref;
  }

  const legacySnap = await db
    .collection('orders')
    .where('razorpay_order_id', '==', razorpayOrderId)
    .limit(1)
    .get();
  if (!legacySnap.empty) {
    return legacySnap.docs[0].ref;
  }

  return null;
}

/**
 * Shared atomic helper to mark an order PAID, deduct product stock & Smart Coins once,
 * upsert `payments/{paymentId}`, and append an immutable `payment_audit_logs` record.
 */
async function finalizeOrderPaidAtomically({
  orderRef,
  razorpayOrderId,
  razorpayPaymentId,
  razorpaySignature,
  methodLabel,
  verificationMode,
  webhookEventId,
  expectedCallerUid,
  capturedAmountPaise,
}) {
  const nowIso = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) {
      throw new HttpsError('not-found', 'Linked Smart Basket order not found.');
    }

    const orderData = orderSnap.data() || {};
    if (expectedCallerUid && orderData.userId !== expectedCallerUid) {
      throw new HttpsError('permission-denied', 'You do not have permission to verify this order.');
    }

    const storedRzpOrderId = String(
      orderData.razorpayOrderId || orderData.razorpay_order_id || ''
    ).trim();
    if (storedRzpOrderId && storedRzpOrderId !== razorpayOrderId) {
      throw new HttpsError('failed-precondition', 'Razorpay order ID mismatch.');
    }

    const orderTotalInr = Number(orderData.total_amount ?? orderData.total ?? 0);
    const expectedPaise = Math.round(orderTotalInr * 100);
    if (
      typeof capturedAmountPaise === 'number' &&
      Number.isFinite(capturedAmountPaise) &&
      expectedPaise > 0 &&
      capturedAmountPaise < expectedPaise
    ) {
      throw new HttpsError('failed-precondition', 'Captured payment amount is less than order total.');
    }

    // Idempotent exit if already marked PAID & verified
    if (orderData.paymentStatus === 'PAID' && orderData.paymentVerified === true) {
      return {
        alreadyPaid: true,
        orderDocId: orderRef.id,
        orderId: orderData.id || null,
        amount: orderTotalInr,
        verifiedAt: orderData.paymentVerifiedAt || nowIso,
      };
    }

    // Prepare stock deduction reads before any writes (Firestore transaction rule)
    const items = Array.isArray(orderData.items) ? orderData.items : [];
    const productReads = [];
    if (!orderData.stockDeducted) {
      for (const item of items) {
        const pDocId = sanitizeId(item.product_doc_id || '', 128);
        if (!pDocId) continue;
        const pRef = db.collection('products').doc(pDocId);
        const pSnap = await tx.get(pRef);
        if (pSnap.exists) {
          productReads.push({
            ref: pRef,
            data: pSnap.data() || {},
            qty: Math.max(1, Math.floor(Number(item.quantity || 1))),
          });
        }
      }
    }

    // Prepare Smart Coins balance read if coins were redeemed on this order
    const coinsToSpend = Math.max(0, Math.floor(Number(orderData.smartCoinsUsed || 0)));
    let userRef = null;
    let currentCoins = 0;
    if (coinsToSpend > 0 && !orderData.coinsDeducted && orderData.userId) {
      userRef = db.collection('users').doc(String(orderData.userId));
      const userSnap = await tx.get(userRef);
      if (userSnap.exists) {
        currentCoins = Math.max(0, Math.floor(Number(userSnap.data()?.smartCoinsBalance || 0)));
      }
    }

    const couponRefsToIncrement = [];
    if (
      orderData.couponCode &&
      Number(orderData.couponDiscount || 0) > 0 &&
      (!orderData.couponUsageRecorded || orderData.couponUsageRestored === true) &&
      orderData.userId
    ) {
      const safeCode = sanitizeId(String(orderData.couponCode).toUpperCase(), 32);
      if (safeCode) {
        const canonicalRef = db.collection('coupons').doc(safeCode);
        const legacyRef = db.collection('promo_codes').doc(safeCode);
        const [canonicalSnap, legacySnap] = await Promise.all([tx.get(canonicalRef), tx.get(legacyRef)]);
        if (canonicalSnap.exists) couponRefsToIncrement.push(canonicalRef);
        if (legacySnap.exists) couponRefsToIncrement.push(legacyRef);
      }
    }

    // 1. Deduct stock atomically once
    for (const entry of productReads) {
      const currentStock = Math.max(0, Math.floor(Number(entry.data.stock || 0)));
      const nextStock = Math.max(0, currentStock - entry.qty);
      tx.update(entry.ref, {
        stock: nextStock,
        updatedAt: nowIso,
      });
    }

    // 2. Deduct redeemed Smart Coins once
    if (userRef && coinsToSpend > 0 && !orderData.coinsDeducted) {
      const actualDeducted = Math.min(currentCoins, coinsToSpend);
      if (actualDeducted > 0) {
        tx.update(userRef, {
          smartCoinsBalance: Math.max(0, currentCoins - actualDeducted),
          updatedAt: nowIso,
        });
        const walletTxRef = db.collection('wallet_transactions').doc(`wtx_${razorpayPaymentId}`);
        tx.set(
          walletTxRef,
          {
            id: `wtx_${razorpayPaymentId}`,
            userId: String(orderData.userId),
            type: 'checkout_redemption',
            coins: -actualDeducted,
            orderId: orderData.id || null,
            note: `Redeemed on Order #${orderData.id || orderRef.id}`,
            created_at: nowIso,
          },
          { merge: true }
        );
      }
    }

    // 3. Mark order PAID and move Pending -> Confirmed
    const nextStatus =
      orderData.status === 'Pending' || orderData.status === 'Placed' || !orderData.status
        ? 'Confirmed'
        : orderData.status;

    const orderPatch = {
      paymentStatus: 'PAID',
      paymentVerified: true,
      status: nextStatus,
      razorpayPaymentId,
      razorpayOrderId,
      razorpay_payment_id: razorpayPaymentId,
      razorpay_order_id: razorpayOrderId,
      paymentVerifiedAt: nowIso,
      paymentErrorDescription: admin.firestore.FieldValue.delete(),
      stockDeducted: true,
      coinsDeducted: coinsToSpend > 0 ? true : Boolean(orderData.coinsDeducted),
      updatedAt: nowIso,
    };
    if (razorpaySignature) {
      orderPatch.razorpaySignature = razorpaySignature;
    }
    if (nextStatus === 'Confirmed' && !orderData.confirmedAt) {
      orderPatch.confirmedAt = nowIso;
    }
    if (methodLabel) {
      orderPatch.paymentMethod = methodLabel;
    }
    if (webhookEventId) {
      orderPatch.webhookCapturedAt = nowIso;
      orderPatch.webhookEventId = webhookEventId;
    }

    tx.update(orderRef, orderPatch);

    // 4. Upsert customer payments ledger (`payments/{paymentId}`)
    const paymentRef = db.collection('payments').doc(razorpayPaymentId);
    const paymentDoc = {
      id: razorpayPaymentId,
      userId: String(orderData.userId || ''),
      userEmail: String(orderData.email || orderData.customerEmail || ''),
      orderId: orderData.id || null,
      orderDocId: orderRef.id,
      amount: orderTotalInr,
      currency: 'INR',
      method: methodLabel || orderData.paymentMethod || 'Razorpay',
      status: 'VERIFIED',
      refundStatus: 'none',
      verificationMode: verificationMode || 'server_verified',
      razorpay_payment_id: razorpayPaymentId,
      razorpay_order_id: razorpayOrderId,
      timestamp: nowIso,
      verifiedAt: nowIso,
      updatedAt: nowIso,
    };
    if (razorpaySignature) {
      paymentDoc.razorpay_signature = razorpaySignature;
    }
    if (webhookEventId) {
      paymentDoc.webhookEventId = webhookEventId;
    }
    tx.set(paymentRef, paymentDoc, { merge: true });

    // 5. Append immutable audit log (`payment_audit_logs`)
    const auditId = `aud_${razorpayPaymentId}`;
    tx.set(
      db.collection('payment_audit_logs').doc(auditId),
      {
        id: auditId,
        provider: 'razorpay',
        userId: String(orderData.userId || ''),
        userEmail: String(orderData.email || orderData.customerEmail || ''),
        orderId: orderData.id || null,
        orderDocId: orderRef.id,
        amount: orderTotalInr,
        razorpayPaymentId,
        razorpayOrderId,
        razorpaySignature: razorpaySignature || null,
        verificationStatus: 'VERIFIED',
        verificationMessage: webhookEventId
          ? `Captured & verified via Razorpay Webhook (${webhookEventId})`
          : 'Verified via server HMAC-SHA256 signature check',
        verifiedAt: nowIso,
        created_at: nowIso,
      },
      { merge: true }
    );

    // 6. Sync linked multi-seller suborders to PAID + Confirmed
    const linkedSuborderIds = Array.isArray(orderData.suborderIds) ? orderData.suborderIds : [];
    for (const subId of linkedSuborderIds) {
      const cleanSubId = sanitizeId(subId, 128);
      if (!cleanSubId) continue;
      tx.set(
        db.collection('suborders').doc(cleanSubId),
        {
          paymentStatus: 'PAID',
          status: nextStatus,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    // 7. Track coupon usage & product orderCount once across `coupons` and legacy `promo_codes`
    if (couponRefsToIncrement.length > 0 && orderData.userId) {
      const safeUidKey = String(orderData.userId).replace(/[^a-zA-Z0-9_-]/g, '_');
      for (const cRef of couponRefsToIncrement) {
        tx.update(cRef, {
          usedCount: admin.firestore.FieldValue.increment(1),
          [`usageByUser.${safeUidKey}`]: admin.firestore.FieldValue.increment(1),
          updatedAt: nowIso,
        });
      }
      writeCouponAuditLogTx(tx, {
        couponCode: String(orderData.couponCode || '').toUpperCase(),
        eventType: 'REDEEMED',
        actorId: String(orderData.userId || ''),
        actorEmail: String(orderData.email || orderData.customerEmail || ''),
        actorRole: 'customer',
        orderId: orderData.id || null,
        orderDocId: orderRef.id,
        orderNumber: orderData.orderNumber || null,
        discountAmount: Number(orderData.couponDiscount || 0),
        orderSubtotal: Number(orderData.subtotal || 0),
        orderTotal: orderTotalInr,
        summary: `Coupon ${String(orderData.couponCode || '').toUpperCase()} redeemed on paid Order #${orderData.id || orderRef.id} (discount ₹${Number(orderData.couponDiscount || 0)}).`,
        createdAt: nowIso,
      });
      tx.update(orderRef, { couponUsageRecorded: true, couponUsageRestored: false });
    }

    for (const entry of productReads) {
      tx.update(entry.ref, {
        orderCount: admin.firestore.FieldValue.increment(Math.max(1, entry.qty)),
      });
    }

    // 8. Clear customer's Firestore cart (`carts/{uid}` and legacy `user_carts/{uid}`) on successful paid order
    if (orderData.userId) {
      const clearCart = { items: [], abandoned: false, updatedAt: nowIso };
      tx.set(db.collection('carts').doc(String(orderData.userId)), clearCart, { merge: true });
      tx.set(db.collection('user_carts').doc(String(orderData.userId)), clearCart, { merge: true });
    }

    return {
      alreadyPaid: false,
      orderDocId: orderRef.id,
      orderId: orderData.id || null,
      amount: orderTotalInr,
      verifiedAt: nowIso,
    };
  });
}

// ==================== 1. CREATE RAZORPAY ORDER ====================

exports.createRazorpayOrder = onCall(
  {
    region: REGION,
    secrets: [RAZORPAY_KEY_ID_SECRET, RAZORPAY_KEY_SECRET_SECRET],
  },
  async (request) => {
    if (!request.auth || !request.auth.uid) {
      throw new HttpsError('unauthenticated', 'Sign in required to create a Razorpay order.');
    }

    const uid = request.auth.uid;
    const callerEmail = String(request.auth.token.email || '').trim().toLowerCase();
    const data = request.data || {};

    // Check if user account is blocked
    const userSnap = await db.collection('users').doc(uid).get();
    const userData = userSnap.exists ? userSnap.data() || {} : {};
    if (userData.status === 'blocked') {
      throw new HttpsError('permission-denied', 'Your account is currently suspended from placing orders.');
    }

    // Validate shipping details
    const customerName = String(data.name || userData.name || '').trim().slice(0, 120);
    const customerPhone = normalizePhone(data.phone || userData.phone || '');
    const customerAddress = String(data.address || userData.address || '').trim().slice(0, 500);
    const customerPincode = normalizePincode(data.pincode || '');

    if (customerName.length < 2) {
      throw new HttpsError('invalid-argument', 'Please provide a valid recipient name.');
    }
    if (!customerPhone) {
      throw new HttpsError('invalid-argument', 'Please provide a valid 10-digit Indian mobile number.');
    }
    if (customerAddress.length < 5) {
      throw new HttpsError('invalid-argument', 'Please provide a complete delivery address.');
    }
    if (!customerPincode) {
      throw new HttpsError('invalid-argument', 'Please provide a valid 6-digit Indian pincode.');
    }

    // Check blocked pincodes from settings/security
    const securitySnap = await db.collection('settings').doc('security').get();
    if (securitySnap.exists) {
      const blockedPins = Array.isArray(securitySnap.data()?.blockedPincodes)
        ? securitySnap.data().blockedPincodes.map((p) => String(p))
        : [];
      if (blockedPins.includes(customerPincode)) {
        throw new HttpsError(
          'permission-denied',
          `Delivery to pincode ${customerPincode} is currently restricted.`
        );
      }
    }

    // Sanitize or generate idempotencyKey
    const rawIdemKey = sanitizeId(data.idempotencyKey || '', 64);
    const idempotencyKey =
      rawIdemKey.length >= 8
        ? rawIdemKey
        : `idem_${uid.slice(0, 8)}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const orderDocId = buildDeterministicOrderDocId(uid, idempotencyKey);
    const orderRef = db.collection('orders').doc(orderDocId);

    // Fast idempotent replay check: if this user already created an order for this key, return it
    const existingOrderSnap = await orderRef.get();
    if (existingOrderSnap.exists) {
      const existing = existingOrderSnap.data() || {};
      if (existing.userId !== uid) {
        throw new HttpsError('permission-denied', 'Idempotency key conflict.');
      }
      if (existing.razorpayOrderId && existing.paymentStatus !== 'FAILED') {
        const { keyId } = getRazorpayCredentials();
        const totalInr = Number(existing.total_amount ?? existing.total ?? 0);
        return {
          success: true,
          idempotentReplay: true,
          orderDocId,
          orderId: existing.id,
          razorpayOrderId: existing.razorpayOrderId,
          orderIdRazorpay: existing.razorpayOrderId,
          amount: Math.round(totalInr * 100),
          amountInr: totalInr,
          currency: 'INR',
          keyId,
          paymentStatus: existing.paymentStatus || 'PENDING',
          idempotencyKey,
        };
      }
    }

    // Load cart items from request payload OR Firestore `user_carts/{uid}`
    let rawItems = Array.isArray(data.items) ? data.items : [];
    if (rawItems.length === 0) {
      const cartSnap = await db.collection('user_carts').doc(uid).get();
      if (cartSnap.exists && Array.isArray(cartSnap.data()?.items)) {
        rawItems = cartSnap.data().items;
      }
    }
    if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 100) {
      throw new HttpsError('invalid-argument', 'Cart must contain between 1 and 100 valid items.');
    }

    // Validate every cart item directly against Firestore `products` collection
    const verifiedItems = [];
    const sellerIdSet = new Set();
    const sellerEmailSet = new Set();
    let subtotal = 0;

    for (let idx = 0; idx < rawItems.length; idx += 1) {
      const item = rawItems[idx] || {};
      const quantity = Math.floor(Number(item.quantity));
      if (!Number.isFinite(quantity) || quantity < 1 || quantity > 99) {
        throw new HttpsError('invalid-argument', `Invalid quantity for cart item #${idx + 1}.`);
      }

      const resolved = await resolveProductDoc(item);
      if (!resolved) {
        throw new HttpsError(
          'not-found',
          `Product "${String(item.product_name || item.name || item.productId || idx + 1)}" is no longer available.`
        );
      }

      const pData = resolved.data || {};
      const unitPrice = Number(pData.price);
      const currentStock = Math.floor(Number(pData.stock ?? 0));

      if (!Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 10_000_000) {
        throw new HttpsError('failed-precondition', `Invalid catalog price for "${pData.name || resolved.docId}".`);
      }
      if (currentStock < quantity) {
        throw new HttpsError(
          'failed-precondition',
          `Insufficient stock for "${pData.name || resolved.docId}" (only ${Math.max(0, currentStock)} left).`
        );
      }

      const lineTotal = Math.round(unitPrice * quantity * 100) / 100;
      subtotal = Math.round((subtotal + lineTotal) * 100) / 100;

      const sellerId = typeof pData.sellerId === 'string' && pData.sellerId.trim() ? pData.sellerId.trim() : undefined;
      const sellerEmail =
        typeof pData.sellerEmail === 'string' && pData.sellerEmail.trim()
          ? pData.sellerEmail.trim().toLowerCase()
          : undefined;
      if (sellerId) sellerIdSet.add(sellerId);
      if (sellerEmail) sellerEmailSet.add(sellerEmail);

      const cleanItem = {
        id: idx + 1,
        product_id: typeof pData.id === 'number' ? pData.id : idx + 1,
        product_doc_id: resolved.docId,
        product_name: String(pData.name || 'Smart Basket Item').slice(0, 200),
        product_image: String(pData.image || ''),
        quantity,
        price: unitPrice,
      };
      if (typeof item.selectedVariant === 'string' && item.selectedVariant.trim()) {
        cleanItem.selectedVariant = item.selectedVariant.trim().slice(0, 120);
      }
      if (sellerId) cleanItem.sellerId = sellerId;
      if (sellerEmail) cleanItem.sellerEmail = sellerEmail;
      if (typeof pData.sellerName === 'string' && pData.sellerName.trim()) {
        cleanItem.sellerName = pData.sellerName.trim().slice(0, 120);
      }

      verifiedItems.push(cleanItem);
    }

    // Fetch authoritative delivery fees from Firestore `settings/delivery`
    const deliverySnap = await db.collection('settings').doc('delivery').get();
    const deliveryCfg = deliverySnap.exists
      ? {
          freeDeliveryThreshold: Math.max(
            0,
            Number(deliverySnap.data()?.freeDeliveryThreshold ?? DEFAULT_DELIVERY_SETTINGS.freeDeliveryThreshold)
          ),
          deliveryCharge: Math.max(
            0,
            Number(deliverySnap.data()?.deliveryCharge ?? DEFAULT_DELIVERY_SETTINGS.deliveryCharge)
          ),
          platformFee: Math.max(
            0,
            Number(deliverySnap.data()?.platformFee ?? DEFAULT_DELIVERY_SETTINGS.platformFee)
          ),
        }
      : DEFAULT_DELIVERY_SETTINGS;

    const deliveryFee =
      subtotal >= deliveryCfg.freeDeliveryThreshold ? 0 : Math.round(deliveryCfg.deliveryCharge);
    const platformFee = Math.round(deliveryCfg.platformFee);

    // Server-side promo code validation from Firestore `coupons` (fallback `promo_codes`)
    let couponCode = '';
    let couponDiscount = 0;
    let couponCombinable = true;
    const requestedCoupon = String(data.couponCode || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 32);

    if (requestedCoupon) {
      const evalRes = await evaluateCouponOnServer({
        couponCode: requestedCoupon,
        verifiedItems,
        subtotal,
        uid,
      });
      if (evalRes.valid && evalRes.discount > 0) {
        couponCode = evalRes.code;
        couponDiscount = evalRes.discount;
        couponCombinable = evalRes.combinable !== false;
      }
    }

    // Server-side Smart Coins redemption validation from Firestore `users/{uid}`
    const requestedCoins = couponCombinable
      ? Math.max(0, Math.floor(Number(data.smartCoinsUsed || 0)))
      : 0;
    const availableCoins = Math.max(0, Math.floor(Number(userData.smartCoinsBalance || 0)));
    const payableBeforeCoins = Math.max(0, subtotal - couponDiscount + deliveryFee + platformFee);
    // Keep at least ₹1 payable for online Razorpay checkout
    const maxRedeemableCoins = couponCombinable
      ? Math.max(0, Math.min(availableCoins, Math.floor(payableBeforeCoins - 1)))
      : 0;
    const smartCoinsUsed = Math.min(requestedCoins, maxRedeemableCoins);
    const smartCoinsDiscount = smartCoinsUsed; // 1 Smart Coin = ₹1

    const finalTotalInr = Math.round((payableBeforeCoins - smartCoinsDiscount) * 100) / 100;
    if (!Number.isFinite(finalTotalInr) || finalTotalInr < 1 || finalTotalInr > 10_000_000) {
      throw new HttpsError(
        'invalid-argument',
        'Calculated order total must be at least ₹1 for Razorpay checkout.'
      );
    }

    const amountPaise = Math.round(finalTotalInr * 100);
    const numericOrderId = generateNumericOrderId();
    const receipt = `sb_${numericOrderId}`.slice(0, 40);

    // Create Razorpay Order using server-only credentials
    const { keyId, client: razorpay } = getRazorpayClient();
    let rzpOrder;
    try {
      rzpOrder = await razorpay.orders.create({
        amount: amountPaise,
        currency: 'INR',
        receipt,
        notes: {
          brand: 'Smart Basket',
          userId: uid,
          orderDocId,
          orderNumericId: String(numericOrderId),
          idempotencyKey,
        },
      });
    } catch (err) {
      throw new HttpsError(
        'internal',
        `Razorpay order creation failed: ${err?.error?.description || err?.message || 'Gateway error'}`
      );
    }

    const nowIso = new Date().toISOString();
    const orderDocument = {
      id: numericOrderId,
      order_id: numericOrderId,
      userId: uid,
      name: customerName,
      customerName,
      phone: customerPhone,
      email: callerEmail || String(userData.email || '').trim().toLowerCase(),
      customerEmail: callerEmail || String(userData.email || '').trim().toLowerCase(),
      address: customerAddress,
      pincode: customerPincode,
      items: verifiedItems.map((it) => ({ ...it, order_id: numericOrderId })),
      sellerIds: Array.from(sellerIdSet),
      sellerEmails: Array.from(sellerEmailSet),
      subtotal,
      deliveryFee,
      platformFee,
      couponCode: couponCode || null,
      couponDiscount,
      smartCoinsUsed,
      smartCoinsDiscount,
      total: finalTotalInr,
      total_amount: finalTotalInr,
      paymentMethod: 'Razorpay (UPI / Card / NetBanking)',
      paymentStatus: 'PENDING',
      paymentVerified: false,
      razorpayOrderId: rzpOrder.id,
      razorpay_order_id: rzpOrder.id,
      idempotencyKey,
      status: 'Pending',
      deliveryOtp: generateDeliveryOtp(),
      stockDeducted: false,
      stockRestored: false,
      coinsAwarded: false,
      coinsDeducted: false,
      createdAt: nowIso,
      created_at: nowIso,
      updatedAt: nowIso,
    };

    // Save PENDING order + O(1) razorpay_order_map lookup atomically
    const batch = db.batch();
    batch.set(orderRef, orderDocument, { merge: false });
    batch.set(db.collection('razorpay_order_map').doc(rzpOrder.id), {
      razorpayOrderId: rzpOrder.id,
      orderDocId,
      orderId: numericOrderId,
      userId: uid,
      amount: finalTotalInr,
      amountPaise,
      idempotencyKey,
      createdAt: nowIso,
    });
    await batch.commit();

    return {
      success: true,
      idempotentReplay: false,
      orderDocId,
      orderId: numericOrderId,
      razorpayOrderId: rzpOrder.id,
      amount: rzpOrder.amount,
      amountInr: finalTotalInr,
      currency: rzpOrder.currency || 'INR',
      receipt: rzpOrder.receipt,
      keyId,
      paymentStatus: 'PENDING',
      idempotencyKey,
      breakdown: {
        subtotal,
        deliveryFee,
        platformFee,
        couponCode: couponCode || null,
        couponDiscount,
        smartCoinsUsed,
        smartCoinsDiscount,
        total: finalTotalInr,
      },
    };
  }
);

// ==================== 2. VERIFY RAZORPAY PAYMENT ====================

exports.verifyRazorpayPayment = onCall(
  {
    region: REGION,
    secrets: [RAZORPAY_KEY_ID_SECRET, RAZORPAY_KEY_SECRET_SECRET],
  },
  async (request) => {
    if (!request.auth || !request.auth.uid) {
      throw new HttpsError('unauthenticated', 'Sign in required to verify payment.');
    }

    const uid = request.auth.uid;
    const razorpayOrderId = String(request.data?.razorpay_order_id || '').trim();
    const razorpayPaymentId = String(request.data?.razorpay_payment_id || '').trim();
    const razorpaySignature = String(request.data?.razorpay_signature || '').trim();
    const orderDocId = sanitizeId(request.data?.orderDocId || '', 128);

    if (
      !/^order_[a-zA-Z0-9]+$/.test(razorpayOrderId) ||
      !/^pay_[a-zA-Z0-9]+$/.test(razorpayPaymentId) ||
      !/^[a-fA-F0-9]{64}$/.test(razorpaySignature)
    ) {
      throw new HttpsError('invalid-argument', 'Invalid Razorpay verification payload.');
    }

    const { keySecret } = getRazorpayCredentials();
    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    const isValidSignature = timingSafeHexEquals(razorpaySignature, expectedSignature);

    if (!isValidSignature) {
      const failedAt = new Date().toISOString();
      await db
        .collection('payment_audit_logs')
        .doc(`fail_${razorpayPaymentId}_${Date.now()}`)
        .set({
          provider: 'razorpay',
          userId: uid,
          userEmail: String(request.auth.token.email || ''),
          orderDocId: orderDocId || null,
          amount: 0,
          razorpayPaymentId,
          razorpayOrderId,
          verificationStatus: 'FAILED',
          verificationMessage: 'HMAC-SHA256 signature mismatch rejected by server.',
          created_at: failedAt,
        })
        .catch(() => {});

      throw new HttpsError('permission-denied', 'Razorpay payment signature verification failed.');
    }

    const orderRef = await resolveOrderDocRefByRazorpayOrderId(razorpayOrderId, orderDocId);
    if (!orderRef) {
      throw new HttpsError(
        'not-found',
        'No matching Smart Basket order found for this Razorpay Order ID.'
      );
    }

    const result = await finalizeOrderPaidAtomically({
      orderRef,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
      verificationMode: 'server_verified',
      expectedCallerUid: uid,
    });

    return {
      success: true,
      verified: true,
      alreadyVerified: result.alreadyPaid,
      paymentStatus: 'PAID',
      orderDocId: result.orderDocId,
      orderId: result.orderId,
      razorpayOrderId,
      razorpayPaymentId,
      verifiedAt: result.verifiedAt,
    };
  }
);

// ==================== 3. RAZORPAY WEBHOOK HANDLER ====================

exports.razorpayWebhook = onRequest(
  {
    region: REGION,
    secrets: [RAZORPAY_WEBHOOK_SECRET_SECRET],
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method Not Allowed' });
      return;
    }

    const webhookSecret = getWebhookSecret();
    if (!webhookSecret) {
      res.status(500).json({ error: 'Razorpay webhook secret is not configured.' });
      return;
    }

    const receivedSignature = String(req.get('x-razorpay-signature') || '').trim();
    if (!receivedSignature || !/^[a-fA-F0-9]{64}$/.test(receivedSignature)) {
      res.status(401).json({ error: 'Missing or malformed x-razorpay-signature header.' });
      return;
    }

    // Use rawBody buffer provided by Cloud Functions v2 to verify exact HMAC-SHA256 payload digest
    const rawPayload = Buffer.isBuffer(req.rawBody)
      ? req.rawBody
      : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}), 'utf8');

    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawPayload)
      .digest('hex');

    if (!timingSafeHexEquals(receivedSignature, expectedSignature)) {
      res.status(401).json({ error: 'Invalid Razorpay webhook signature.' });
      return;
    }

    const eventPayload = req.body && typeof req.body === 'object' ? req.body : {};
    const eventType = String(eventPayload.event || '').trim();
    const paymentEntity = eventPayload?.payload?.payment?.entity || null;
    const razorpayPaymentId = String(paymentEntity?.id || '').trim();
    const razorpayOrderId = String(paymentEntity?.order_id || '').trim();
    const headerEventId = sanitizeId(req.get('x-razorpay-event-id') || '', 120);
    const eventKey =
      headerEventId ||
      sanitizeId(`${eventType}_${razorpayPaymentId}_${razorpayOrderId}`, 120) ||
      `evt_${Date.now()}`;

    // Only process payment.captured and payment.failed
    if (eventType !== 'payment.captured' && eventType !== 'payment.failed') {
      res.status(200).json({ received: true, ignored: true, event: eventType });
      return;
    }

    if (!/^pay_[a-zA-Z0-9]+$/.test(razorpayPaymentId)) {
      res.status(400).json({ error: 'Webhook payload missing valid payment entity ID.' });
      return;
    }

    // Event-level idempotency check
    const eventRef = db.collection('razorpay_webhook_events').doc(eventKey);
    const existingEvent = await eventRef.get();
    if (existingEvent.exists && existingEvent.data()?.status === 'processed') {
      res.status(200).json({
        received: true,
        duplicate: true,
        event: eventType,
        eventId: eventKey,
      });
      return;
    }

    const nowIso = new Date().toISOString();

    try {
      const orderRef = razorpayOrderId
        ? await resolveOrderDocRefByRazorpayOrderId(
            razorpayOrderId,
            paymentEntity?.notes?.orderDocId
          )
        : null;

      if (eventType === 'payment.captured') {
        const methodRaw = String(paymentEntity.method || 'Razorpay').toUpperCase();
        const methodLabel = `Razorpay (${methodRaw})`;
        const capturedPaise = Number(paymentEntity.amount || 0);

        if (orderRef) {
          await finalizeOrderPaidAtomically({
            orderRef,
            razorpayOrderId,
            razorpayPaymentId,
            methodLabel,
            verificationMode: 'webhook_verified',
            webhookEventId: eventKey,
            capturedAmountPaise: capturedPaise,
          });
        } else {
          // Record standalone payment capture in ledger even if created outside createRazorpayOrder
          await db
            .collection('payments')
            .doc(razorpayPaymentId)
            .set(
              {
                id: razorpayPaymentId,
                userId: String(paymentEntity?.notes?.userId || ''),
                userEmail: String(paymentEntity?.email || ''),
                amount: Math.round(capturedPaise) / 100,
                currency: String(paymentEntity.currency || 'INR'),
                method: methodLabel,
                status: 'VERIFIED',
                verificationMode: 'webhook_verified',
                razorpay_payment_id: razorpayPaymentId,
                razorpay_order_id: razorpayOrderId || null,
                webhookEventId: eventKey,
                capturedAt: nowIso,
                updatedAt: nowIso,
              },
              { merge: true }
            );
        }
      } else if (eventType === 'payment.failed') {
        const errorCode = String(paymentEntity.error_code || 'PAYMENT_FAILED').slice(0, 80);
        const errorDescription = String(
          paymentEntity.error_description ||
            paymentEntity.error_reason ||
            'Payment failed at Razorpay gateway.'
        ).slice(0, 300);
        const failedAmountInr = Math.round(Number(paymentEntity.amount || 0)) / 100;

        await db.runTransaction(async (tx) => {
          let linkedOrderData = null;
          if (orderRef) {
            const snap = await tx.get(orderRef);
            if (snap.exists) {
              linkedOrderData = snap.data() || {};
              // Never overwrite an already PAID order (protects against late failure webhooks after retry success)
              if (linkedOrderData.paymentStatus !== 'PAID' && linkedOrderData.paymentVerified !== true) {
                tx.update(orderRef, {
                  paymentStatus: 'FAILED',
                  paymentVerified: false,
                  paymentErrorCode: errorCode,
                  paymentErrorDescription: errorDescription,
                  lastFailedPaymentId: razorpayPaymentId,
                  updatedAt: nowIso,
                });
              }
            }
          }

          tx.set(
            db.collection('payments').doc(razorpayPaymentId),
            {
              id: razorpayPaymentId,
              userId: String(linkedOrderData?.userId || paymentEntity?.notes?.userId || ''),
              userEmail: String(linkedOrderData?.email || paymentEntity?.email || ''),
              orderId: linkedOrderData?.id || null,
              orderDocId: orderRef ? orderRef.id : null,
              amount: failedAmountInr || Number(linkedOrderData?.total_amount || 0),
              currency: String(paymentEntity.currency || 'INR'),
              method: `Razorpay (${String(paymentEntity.method || 'ONLINE').toUpperCase()})`,
              status: 'FAILED',
              errorCode,
              errorDescription,
              razorpay_payment_id: razorpayPaymentId,
              razorpay_order_id: razorpayOrderId || null,
              webhookEventId: eventKey,
              timestamp: nowIso,
              updatedAt: nowIso,
            },
            { merge: true }
          );

          tx.set(
            db.collection('payment_audit_logs').doc(`wh_fail_${razorpayPaymentId}`),
            {
              id: `wh_fail_${razorpayPaymentId}`,
              provider: 'razorpay',
              userId: String(linkedOrderData?.userId || paymentEntity?.notes?.userId || ''),
              userEmail: String(linkedOrderData?.email || paymentEntity?.email || ''),
              orderId: linkedOrderData?.id || null,
              orderDocId: orderRef ? orderRef.id : null,
              amount: failedAmountInr || Number(linkedOrderData?.total_amount || 0),
              razorpayPaymentId,
              razorpayOrderId: razorpayOrderId || null,
              verificationStatus: 'FAILED',
              verificationMessage: `Webhook payment.failed: ${errorCode} — ${errorDescription}`,
              created_at: nowIso,
            },
            { merge: true }
          );
        });

        // Automatically restore coupon usage count and log to `couponAuditLogs` when payment fails
        if (orderRef) {
          await restoreCouponUsageAtomically({
            orderRef,
            reason: `Payment failed (${errorCode}: ${errorDescription})`,
            actor: 'razorpay_webhook',
            actorRole: 'system',
          }).catch(() => {});
        }
      }

      await eventRef.set(
        {
          eventId: eventKey,
          event: eventType,
          razorpayPaymentId,
          razorpayOrderId: razorpayOrderId || null,
          status: 'processed',
          processedAt: nowIso,
        },
        { merge: true }
      );

      res.status(200).json({ received: true, processed: true, event: eventType, eventId: eventKey });
    } catch (err) {
      res.status(500).json({
        error: 'Webhook processing error',
        message: err?.message || 'Unexpected error',
      });
    }
  }
);

// ==================== 4. ADMIN REFUND PROCESSOR ====================

exports.processRazorpayRefund = onCall(
  {
    region: REGION,
    secrets: [RAZORPAY_KEY_ID_SECRET, RAZORPAY_KEY_SECRET_SECRET],
  },
  async (request) => {
    if (!request.auth || !request.auth.uid) {
      throw new HttpsError('unauthenticated', 'Authentication required.');
    }

    const callerEmail = String(request.auth.token.email || '').trim().toLowerCase();
    const adminSnap = await db.collection('admins').doc(request.auth.uid).get();
    const isAdmin =
      (callerEmail === MASTER_ADMIN_EMAIL && request.auth.token.email_verified === true) ||
      (adminSnap.exists && adminSnap.data()?.active === true);

    if (!isAdmin) {
      throw new HttpsError('permission-denied', 'Only verified admins can process Razorpay refunds.');
    }

    const paymentId = String(request.data?.razorpay_payment_id || '').trim();
    const amountInRupeesRaw = request.data?.amount;
    const amountInRupees =
      amountInRupeesRaw !== undefined && amountInRupeesRaw !== null && amountInRupeesRaw !== ''
        ? Math.round(Number(amountInRupeesRaw) * 100) / 100
        : undefined;
    const notes = String(request.data?.reason || 'Smart Basket customer refund').slice(0, 200);
    const returnRequestId = String(request.data?.returnRequestId || '').trim();
    const requestedOrderDocId = String(request.data?.orderDocId || '').trim();
    const allowAdminOverride = request.data?.allowAdminOverride === true;
    const overrideReason = String(request.data?.overrideReason || '').trim().slice(0, 300);
    const rawIdempotencyKey = String(
      request.data?.idempotencyKey ||
        (returnRequestId ? `refund_${returnRequestId}` : `refund_${paymentId}_${Math.round((amountInRupees || 0) * 100)}`)
    ).trim();
    const lockId = rawIdempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);

    if (!/^pay_[a-zA-Z0-9]+$/.test(paymentId)) {
      throw new HttpsError('invalid-argument', 'Valid Razorpay payment ID is required.');
    }
    if (amountInRupees !== undefined && (!Number.isFinite(amountInRupees) || amountInRupees <= 0)) {
      throw new HttpsError('invalid-argument', 'Refund amount must be greater than zero.');
    }
    if (!lockId || lockId.length < 4) {
      throw new HttpsError('invalid-argument', 'A valid refund idempotency key is required.');
    }

    const actorLabel = callerEmail || request.auth.uid;
    const nowIso = new Date().toISOString();
    const lockRef = db.collection('refund_locks').doc(lockId);
    const retRef = returnRequestId ? db.collection('return_requests').doc(returnRequestId) : null;

    let resolvedOrderDocId = requestedOrderDocId;
    let resolvedOrderId = 0;
    let previousReturnStatus = 'Picked Up & Verified';
    let orderTotalAmount = 0;
    let alreadyRefundedAmount = 0;
    let effectiveRefundAmount = amountInRupees;

    // 1. Atomic Transaction: enforce strict idempotency lock, verification guardrail, and partial refund cap
    await db.runTransaction(async (tx) => {
      const lockSnap = await tx.get(lockRef);
      if (lockSnap.exists) {
        const lockData = lockSnap.data() || {};
        if (lockData.status === 'COMPLETED') {
          throw new HttpsError(
            'already-exists',
            `Duplicate refund blocked: Refund ${lockData.refundId || lockId} was already completed for this request.`
          );
        }
        const createdMs = lockData.createdAt ? new Date(lockData.createdAt).getTime() : 0;
        if (lockData.status === 'PROCESSING' && Date.now() - createdMs < 120000) {
          throw new HttpsError(
            'already-exists',
            'A refund transaction is already in progress for this request. Please wait and check status.'
          );
        }
      }

      if (retRef) {
        const retSnap = await tx.get(retRef);
        if (!retSnap.exists) {
          throw new HttpsError('not-found', `Return request ${returnRequestId} was not found.`);
        }
        const retData = retSnap.data() || {};
        previousReturnStatus = String(retData.status || 'Requested');
        resolvedOrderId = Number(retData.orderId || 0);
        if (!resolvedOrderDocId && typeof retData.orderDocId === 'string') {
          resolvedOrderDocId = retData.orderDocId;
        }
        if (
          retData.status === 'Completed' ||
          retData.refundCompletedAt ||
          retData.refundGatewayId
        ) {
          throw new HttpsError(
            'already-exists',
            `Duplicate refund blocked: Return request ${returnRequestId} already has a completed refund.`
          );
        }

        const isVerified =
          retData.status === 'Picked Up & Verified' ||
          retData.status === 'Refund Initiated' ||
          Boolean(retData.pickedUpAt) ||
          Boolean(retData.hubHandoverAt) ||
          retData.qcStatus === 'passed';

        if (!isVerified) {
          if (!allowAdminOverride || overrideReason.length < 5) {
            throw new HttpsError(
              'failed-precondition',
              'Refund blocked: item must be Picked Up & Verified before issuing a refund (or provide an explicit Admin override reason).'
            );
          }
        }

        const maxReturnAmount = Math.round(Number(retData.totalAmount || 0) * 100) / 100;
        if (effectiveRefundAmount === undefined && maxReturnAmount > 0) {
          effectiveRefundAmount = maxReturnAmount;
        }
        if (
          effectiveRefundAmount !== undefined &&
          maxReturnAmount > 0 &&
          effectiveRefundAmount > maxReturnAmount + 0.01
        ) {
          throw new HttpsError(
            'invalid-argument',
            `Refund amount (₹${effectiveRefundAmount}) cannot exceed return request total (₹${maxReturnAmount}).`
          );
        }
      }

      if (resolvedOrderDocId) {
        const orderRef = db.collection('orders').doc(resolvedOrderDocId);
        const orderSnap = await tx.get(orderRef);
        if (orderSnap.exists) {
          const orderData = orderSnap.data() || {};
          if (!resolvedOrderId) resolvedOrderId = Number(orderData.id || 0);
          orderTotalAmount = Math.round(Number(orderData.total || 0) * 100) / 100;
          alreadyRefundedAmount = Math.round(Number(orderData.refundedAmount || 0) * 100) / 100;
          if (
            effectiveRefundAmount !== undefined &&
            orderTotalAmount > 0 &&
            alreadyRefundedAmount + effectiveRefundAmount > orderTotalAmount + 0.01
          ) {
            throw new HttpsError(
              'failed-precondition',
              `Partial/full refund exceeds remaining refundable balance (Order total ₹${orderTotalAmount}, already refunded ₹${alreadyRefundedAmount}).`
            );
          }
        }
      }

      tx.set(lockRef, {
        id: lockId,
        returnRequestId: returnRequestId || null,
        orderDocId: resolvedOrderDocId || null,
        orderId: resolvedOrderId || null,
        razorpayPaymentId: paymentId,
        amountInr: effectiveRefundAmount || null,
        status: 'PROCESSING',
        allowAdminOverride,
        overrideReason: allowAdminOverride ? overrideReason : null,
        createdBy: actorLabel,
        createdAt: nowIso,
      });
    });

    // 2. Call real Razorpay Refunds API (NEVER mark completed before gateway confirmation)
    let refund;
    try {
      const { client: razorpay } = getRazorpayClient();
      const refundPayload = {
        notes: {
          reason: notes,
          processedBy: actorLabel,
          returnRequestId: returnRequestId || 'direct',
          idempotencyKey: lockId,
        },
      };
      if (effectiveRefundAmount && Number.isFinite(effectiveRefundAmount) && effectiveRefundAmount > 0) {
        refundPayload.amount = Math.round(effectiveRefundAmount * 100);
      }
      refund = await razorpay.payments.refund(paymentId, refundPayload);
    } catch (gatewayErr) {
      // Release PROCESSING lock so admin can safely retry after fixing gateway/credentials
      await lockRef.delete().catch(() => {});
      const errMsg =
        gatewayErr?.error?.description ||
        gatewayErr?.message ||
        'Razorpay refund gateway call failed. Refund was NOT marked completed.';
      throw new HttpsError('failed-precondition', `Razorpay gateway error: ${errMsg}`);
    }

    if (!refund || !refund.id) {
      await lockRef.delete().catch(() => {});
      throw new HttpsError(
        'internal',
        'Razorpay did not return a refund confirmation ID. Refund was NOT marked completed.'
      );
    }

    const completedIso = new Date().toISOString();
    const confirmedAmountInr =
      refund.amount && Number.isFinite(Number(refund.amount))
        ? Math.round(Number(refund.amount)) / 100
        : effectiveRefundAmount || 0;
    const nextRefundedTotal = Math.round((alreadyRefundedAmount + confirmedAmountInr) * 100) / 100;
    const isFullOrderRefund = orderTotalAmount <= 0 || nextRefundedTotal >= orderTotalAmount - 0.5;

    // 3. Persist immutable lock completion, payment ledger, return request, order, and audit log
    const batch = db.batch();

    batch.set(
      lockRef,
      {
        status: 'COMPLETED',
        refundId: refund.id,
        gatewayStatus: refund.status || 'processed',
        confirmedAmountInr,
        completedAt: completedIso,
      },
      { merge: true }
    );

    batch.set(
      db.collection('payments').doc(paymentId),
      {
        status: isFullOrderRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
        refundStatus: isFullOrderRefund ? 'refunded' : 'partial',
        razorpayRefundId: refund.id,
        refundedAmount: nextRefundedTotal,
        refundedAt: completedIso,
        updatedAt: completedIso,
      },
      { merge: true }
    );

    if (retRef) {
      const auditId = `AUD-${returnRequestId}-${Date.now().toString(36).toUpperCase()}`;
      const auditNote = `Razorpay refund ${refund.id} confirmed for ₹${confirmedAmountInr.toFixed(2)}${
        allowAdminOverride ? ` (Admin Override: ${overrideReason})` : ''
      }. ${notes}`;
      const auditEntry = {
        id: auditId,
        returnRequestId,
        orderId: resolvedOrderId,
        actor: actorLabel,
        actorRole: 'admin',
        action: 'REFUND_COMPLETED_ONLINE',
        oldStatus: previousReturnStatus,
        newStatus: 'Completed',
        timestamp: completedIso,
        notes: auditNote,
      };

      batch.set(
        retRef,
        {
          status: 'Completed',
          refundGatewayId: refund.id,
          refundMethodUsed: 'Original Payment Method (Razorpay)',
          refundIdempotencyKey: lockId,
          refundPayoutReference: refund.id,
          refundNetAmount: confirmedAmountInr,
          refundAdminOverride: allowAdminOverride,
          ...(allowAdminOverride ? { refundAdminOverrideReason: overrideReason } : {}),
          refundInitiatedAt: nowIso,
          refundCompletedAt: completedIso,
          updatedAt: completedIso,
          timeline: admin.firestore.FieldValue.arrayUnion({
            status: 'Completed',
            timestamp: completedIso,
            actor: actorLabel,
            actorRole: 'admin',
            note: auditNote,
          }),
          auditLog: admin.firestore.FieldValue.arrayUnion(auditEntry),
        },
        { merge: true }
      );

      batch.set(db.collection('return_audit_logs').doc(auditId), auditEntry);
    }

    if (resolvedOrderDocId) {
      const orderUpdate = {
        refundedAmount: nextRefundedTotal,
        refundStatus: isFullOrderRefund ? 'refunded' : 'partial',
        razorpayRefundId: refund.id,
        updatedAt: completedIso,
      };
      if (isFullOrderRefund) {
        orderUpdate.paymentStatus = 'REFUNDED';
        orderUpdate.status = 'Refunded';
      }
      batch.set(db.collection('orders').doc(resolvedOrderDocId), orderUpdate, { merge: true });
    }

    await batch.commit();

    return {
      success: true,
      idempotentReplay: false,
      refundId: refund.id,
      status: refund.status || 'processed',
      amountInr: confirmedAmountInr,
      refundedAt: completedIso,
    };
  }
);

// ==================== 5. MODULE 10 CHECKOUT HELPERS & CALLABLES ====================

const DEFAULT_CHECKOUT_ADMIN_CONFIG = {
  codEnabled: true,
  upiEnabled: true,
  cardNetbankingEnabled: true,
  taxRatePercent: 0,
  taxInclusive: true,
  minOrderValue: 0,
  maxOrderValue: 250000,
  maxCodOrderValue: 50000,
  maxItemsPerOrder: 50,
  perSellerDeliveryEnabled: false,
  deliveryMethods: [
    {
      id: 'standard',
      label: 'Standard Delivery',
      description: 'Configured storefront delivery dispatch',
      charge: 40,
      freeAbove: 499,
      estimatedWindow: 'Configured by hub',
      active: true,
    },
  ],
};

async function loadCheckoutAdminConfig() {
  const [checkoutSnap, deliverySnap] = await Promise.all([
    db.collection('adminSettings').doc('checkout').get(),
    db.collection('settings').doc('delivery').get(),
  ]);

  const legacyDelivery = deliverySnap.exists
    ? {
        freeDeliveryThreshold: Math.max(
          0,
          Number(deliverySnap.data()?.freeDeliveryThreshold ?? DEFAULT_DELIVERY_SETTINGS.freeDeliveryThreshold)
        ),
        deliveryCharge: Math.max(
          0,
          Number(deliverySnap.data()?.deliveryCharge ?? DEFAULT_DELIVERY_SETTINGS.deliveryCharge)
        ),
        platformFee: Math.max(
          0,
          Number(deliverySnap.data()?.platformFee ?? DEFAULT_DELIVERY_SETTINGS.platformFee)
        ),
      }
    : DEFAULT_DELIVERY_SETTINGS;

  if (!checkoutSnap.exists) {
    return {
      ...DEFAULT_CHECKOUT_ADMIN_CONFIG,
      platformFee: legacyDelivery.platformFee,
      deliveryMethods: [
        {
          id: 'standard',
          label: 'Standard Delivery',
          description: 'Standard hub delivery',
          charge: Math.round(legacyDelivery.deliveryCharge),
          freeAbove: Math.round(legacyDelivery.freeDeliveryThreshold),
          estimatedWindow: 'Configured by hub',
          active: true,
        },
      ],
    };
  }

  const d = checkoutSnap.data() || {};
  const rawMethods = Array.isArray(d.deliveryMethods) ? d.deliveryMethods : [];
  const methods = rawMethods
    .filter((m) => m && typeof m === 'object' && typeof m.label === 'string' && m.label.trim())
    .map((m, idx) => ({
      id: sanitizeId(m.id || `method_${idx + 1}`, 40) || `method_${idx + 1}`,
      label: String(m.label).trim().slice(0, 80),
      charge: Math.max(0, Math.round(Number(m.charge ?? 0))),
      freeAbove:
        m.freeAbove !== undefined && m.freeAbove !== null && m.freeAbove !== ''
          ? Math.max(0, Math.round(Number(m.freeAbove)))
          : undefined,
      estimatedWindow: String(m.estimatedWindow || 'Configured by hub').trim().slice(0, 80),
      active: m.active !== false,
    }));

  return {
    codEnabled: d.codEnabled !== false,
    upiEnabled: d.upiEnabled !== false,
    cardNetbankingEnabled: d.cardNetbankingEnabled !== false,
    taxRatePercent: Math.min(28, Math.max(0, Number(d.taxRatePercent ?? 0) || 0)),
    taxInclusive: d.taxInclusive !== false,
    minOrderValue: Math.max(0, Math.round(Number(d.minOrderValue ?? 0) || 0)),
    maxOrderValue: Math.max(100, Math.round(Number(d.maxOrderValue ?? 250000) || 250000)),
    maxCodOrderValue: Math.max(0, Math.round(Number(d.maxCodOrderValue ?? 50000) || 50000)),
    maxItemsPerOrder: Math.min(100, Math.max(1, Math.round(Number(d.maxItemsPerOrder ?? 50) || 50))),
    perSellerDeliveryEnabled: Boolean(d.perSellerDeliveryEnabled),
    platformFee: Math.round(legacyDelivery.platformFee),
    deliveryMethods: methods.length > 0 ? methods : DEFAULT_CHECKOUT_ADMIN_CONFIG.deliveryMethods,
  };
}

function parseFirestoreDateField(rawVal) {
  if (!rawVal) return '';
  if (typeof rawVal === 'object' && typeof rawVal.toDate === 'function') {
    const dt = rawVal.toDate();
    if (dt instanceof Date && !Number.isNaN(dt.getTime())) {
      return dt.toISOString();
    }
    return '';
  }
  if (typeof rawVal === 'string' && rawVal.trim()) {
    return rawVal.trim();
  }
  return '';
}

function normalizeServerCouponDoc(raw, fallbackCode) {
  const data = raw || {};
  const rawType = String(
    data.discountTypeCanonical || data.discountType || data.type || 'FIXED'
  )
    .trim()
    .toLowerCase();
  const discountType =
    rawType === 'percent' || rawType === 'percentage' ? 'percent' : 'flat';
  const rawActive =
    typeof data.active === 'boolean'
      ? data.active
      : typeof data.isActive === 'boolean'
      ? data.isActive
      : false;
  const startsAt = parseFirestoreDateField(data.startsAt ?? data.startDate ?? data.validFrom);
  const expiresAt = parseFirestoreDateField(data.expiresAt ?? data.expiryDate ?? data.validUntil);
  const discountValue = Math.max(
    0,
    Number(data.discountValue ?? data.value ?? data.amount ?? 0)
  );
  const minOrderValue = Math.max(
    0,
    Number(data.minOrderValue ?? data.minOrderAmount ?? data.minOrder ?? 0)
  );
  const maxDiscount = Math.max(
    0,
    Number(data.maxDiscount ?? data.maxDiscountAmount ?? 0)
  );
  const maxTotalUses = Math.max(
    0,
    Math.floor(Number(data.maxTotalUses ?? data.usageLimit ?? 0))
  );
  const maxUsesPerUser = Math.max(
    0,
    Math.floor(Number(data.maxUsesPerUser ?? data.perUserLimit ?? 0))
  );
  const combinable =
    typeof data.combinable === 'boolean'
      ? data.combinable
      : typeof data.stackable === 'boolean'
      ? data.stackable
      : true;
  return {
    code: String(data.code || fallbackCode || '').trim().toUpperCase(),
    discountType,
    discountTypeCanonical: discountType === 'percent' ? 'PERCENTAGE' : 'FIXED',
    discountValue,
    minOrderValue,
    maxDiscount,
    active: rawActive,
    startsAt,
    expiresAt,
    maxTotalUses,
    maxUsesPerUser,
    combinable,
    usedCount: Math.max(0, Math.floor(Number(data.usedCount || 0))),
    usageByUser: data.usageByUser && typeof data.usageByUser === 'object' ? data.usageByUser : {},
    categoryIds: Array.isArray(data.categoryIds)
      ? data.categoryIds.map((c) => Number(c)).filter((n) => Number.isFinite(n) && n > 0)
      : [],
    sellerIds: Array.isArray(data.sellerIds)
      ? data.sellerIds.map((s) => String(s).trim()).filter(Boolean)
      : [],
  };
}

function writeCouponAuditLogTx(tx, entry) {
  const nowIso = entry.createdAt || new Date().toISOString();
  const safeCode = sanitizeId(String(entry.couponCode || 'COUPON').toUpperCase(), 32) || 'COUPON';
  const randSuffix = crypto.randomBytes(4).toString('hex');
  const logId = `cal_${Date.now()}_${safeCode}_${randSuffix}`.slice(0, 120);
  const docData = {
    id: logId,
    couponCode: safeCode,
    couponId: entry.couponId || safeCode,
    eventType: String(entry.eventType || 'REDEEMED'),
    actorId: entry.actorId ? String(entry.actorId) : null,
    actorEmail: entry.actorEmail ? String(entry.actorEmail).trim().toLowerCase() : null,
    actorRole: entry.actorRole || 'system',
    orderId: entry.orderId ?? null,
    orderDocId: entry.orderDocId || null,
    orderNumber: entry.orderNumber || null,
    discountAmount:
      entry.discountAmount !== undefined && entry.discountAmount !== null
        ? Math.max(0, Number(entry.discountAmount) || 0)
        : null,
    orderSubtotal:
      entry.orderSubtotal !== undefined && entry.orderSubtotal !== null
        ? Math.max(0, Number(entry.orderSubtotal) || 0)
        : null,
    orderTotal:
      entry.orderTotal !== undefined && entry.orderTotal !== null
        ? Math.max(0, Number(entry.orderTotal) || 0)
        : null,
    reason: entry.reason ? String(entry.reason).slice(0, 300) : null,
    summary: String(entry.summary || `Coupon ${safeCode} event`).slice(0, 400),
    createdAt: nowIso,
  };
  tx.set(db.collection('couponAuditLogs').doc(logId), docData);
  return logId;
}

async function loadCouponFromFirestore(cleanCode) {
  const canonicalSnap = await db.collection('coupons').doc(cleanCode).get();
  if (canonicalSnap.exists) {
    return normalizeServerCouponDoc(canonicalSnap.data(), cleanCode);
  }
  const legacySnap = await db.collection('promo_codes').doc(cleanCode).get();
  if (legacySnap.exists) {
    return normalizeServerCouponDoc(legacySnap.data(), cleanCode);
  }
  const querySnap = await db
    .collection('coupons')
    .where('code', '==', cleanCode)
    .limit(1)
    .get();
  if (!querySnap.empty) {
    return normalizeServerCouponDoc(querySnap.docs[0].data(), cleanCode);
  }
  return null;
}

function evaluateCouponAgainstDoc(promo, { cleanCode, verifiedItems, subtotal, uid, nowMs = Date.now() }) {
  if (!promo) {
    return {
      valid: false,
      code: cleanCode,
      discount: 0,
      eligibleSubtotal: 0,
      combinable: true,
      message: `Invalid coupon code "${cleanCode}". Please check the spelling and try again.`,
    };
  }
  if (promo.active !== true) {
    return {
      valid: false,
      code: cleanCode,
      discount: 0,
      eligibleSubtotal: 0,
      combinable: promo.combinable,
      message: `Coupon ${cleanCode} is currently inactive and cannot be applied.`,
    };
  }

  if (promo.startsAt) {
    const rawStart = promo.startsAt;
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(rawStart)
      ? new Date(`${rawStart}T00:00:00.000Z`)
      : new Date(rawStart);
    if (!Number.isNaN(startDate.getTime()) && startDate.getTime() > nowMs) {
      return {
        valid: false,
        code: cleanCode,
        discount: 0,
        eligibleSubtotal: 0,
        combinable: promo.combinable,
        message: `Coupon ${cleanCode} is not active yet (valid from ${rawStart.slice(0, 10)}).`,
      };
    }
  }

  if (promo.expiresAt) {
    const rawExp = promo.expiresAt;
    const expDate = /^\d{4}-\d{2}-\d{2}$/.test(rawExp)
      ? new Date(`${rawExp}T23:59:59.999Z`)
      : new Date(rawExp);
    if (!Number.isNaN(expDate.getTime()) && expDate.getTime() < nowMs) {
      return {
        valid: false,
        code: cleanCode,
        discount: 0,
        eligibleSubtotal: 0,
        combinable: promo.combinable,
        message: `Coupon ${cleanCode} has expired and is no longer valid.`,
      };
    }
  }

  if (promo.maxTotalUses > 0 && promo.usedCount >= promo.maxTotalUses) {
    return {
      valid: false,
      code: cleanCode,
      discount: 0,
      eligibleSubtotal: 0,
      combinable: promo.combinable,
      message: `Coupon ${cleanCode} has reached its maximum usage limit.`,
    };
  }

  if (promo.maxUsesPerUser > 0 && uid) {
    const safeUidKey = String(uid).replace(/[^a-zA-Z0-9_-]/g, '_');
    const userUses = Math.max(
      0,
      Math.floor(Number(promo.usageByUser[uid] ?? promo.usageByUser[safeUidKey] ?? 0))
    );
    if (userUses >= promo.maxUsesPerUser) {
      return {
        valid: false,
        code: cleanCode,
        discount: 0,
        eligibleSubtotal: 0,
        combinable: promo.combinable,
        message: `You have already used ${cleanCode} the maximum allowed times (${promo.maxUsesPerUser}).`,
      };
    }
  }

  const restrictedCats = promo.categoryIds;
  const restrictedSellers = promo.sellerIds;

  let eligibleSubtotal = Math.max(0, Number(subtotal) || 0);
  if (restrictedCats.length > 0 || restrictedSellers.length > 0) {
    eligibleSubtotal = verifiedItems.reduce((sum, item) => {
      const catOk = restrictedCats.length === 0 || restrictedCats.includes(Number(item.cat_id || 0));
      const itemSellerId = String(item.sellerId || 'smart-basket-store').trim();
      const sellerOk =
        restrictedSellers.length === 0 ||
        restrictedSellers.includes(itemSellerId) ||
        (item.sellerId && restrictedSellers.includes(String(item.sellerId)));
      return catOk && sellerOk ? sum + item.price * item.quantity : sum;
    }, 0);

    if (eligibleSubtotal <= 0) {
      return {
        valid: false,
        code: cleanCode,
        discount: 0,
        eligibleSubtotal: 0,
        combinable: promo.combinable,
        message: `${cleanCode} is not applicable to the products or sellers in your cart.`,
      };
    }
  }

  const minOrder = promo.minOrderValue;
  if (eligibleSubtotal < minOrder) {
    const shortfall = Math.max(1, Math.ceil(minOrder - eligibleSubtotal));
    return {
      valid: false,
      code: cleanCode,
      discount: 0,
      eligibleSubtotal,
      combinable: promo.combinable,
      message: `Add ₹${shortfall} more to use ${cleanCode} (minimum order ₹${minOrder}).`,
    };
  }

  let discount = 0;
  if (promo.discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, promo.discountValue));
    const rawPct = Math.round((eligibleSubtotal * pct) / 100);
    const cap = promo.maxDiscount;
    discount = cap > 0 ? Math.min(rawPct, cap) : rawPct;
  } else {
    discount = Math.round(Math.max(0, promo.discountValue));
  }
  // Strictly clamp discount so totals can never go negative
  discount = Math.max(0, Math.min(Math.floor(eligibleSubtotal), discount));

  if (discount <= 0) {
    return {
      valid: false,
      code: cleanCode,
      discount: 0,
      eligibleSubtotal,
      combinable: promo.combinable,
      message: `${cleanCode} produced zero discount.`,
    };
  }

  return {
    valid: true,
    code: cleanCode,
    discount,
    eligibleSubtotal,
    combinable: promo.combinable,
    message: `${cleanCode} applied! Saving ₹${discount}.`,
  };
}

async function evaluateCouponOnServer({ couponCode, verifiedItems, subtotal, uid }) {
  const cleanCode = String(couponCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
  if (!cleanCode) {
    return {
      valid: false,
      code: '',
      discount: 0,
      eligibleSubtotal: subtotal,
      combinable: true,
      message: 'Please enter a coupon code.',
    };
  }
  const promo = await loadCouponFromFirestore(cleanCode);
  return evaluateCouponAgainstDoc(promo, { cleanCode, verifiedItems, subtotal, uid });
}

/**
 * Atomically restores coupon usage count (`usedCount` & `usageByUser.{uid}`) and
 * writes an immutable `RESTORED` record into `couponAuditLogs` when an order is
 * cancelled, refunded, or its payment fails. Idempotent via `couponUsageRestored`.
 */
async function restoreCouponUsageAtomically({
  orderRef,
  reason = 'Order cancelled or payment failed',
  actor = 'system',
  actorEmail = null,
  actorRole = 'system',
}) {
  const nowIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) {
      return { restored: false, reason: 'Order not found.' };
    }
    const orderData = orderSnap.data() || {};
    const cleanCode = sanitizeId(String(orderData.couponCode || '').toUpperCase(), 32);
    if (!cleanCode || !orderData.couponUsageRecorded) {
      return { restored: false, reason: 'No recorded coupon usage on this order.' };
    }
    if (orderData.couponUsageRestored === true) {
      return { restored: false, alreadyRestored: true, reason: 'Coupon usage already restored.' };
    }

    const canonicalRef = db.collection('coupons').doc(cleanCode);
    const legacyRef = db.collection('promo_codes').doc(cleanCode);
    const [canonicalSnap, legacySnap] = await Promise.all([
      tx.get(canonicalRef),
      tx.get(legacyRef),
    ]);

    const uid = String(orderData.userId || '').trim();
    const safeUidKey = uid ? uid.replace(/[^a-zA-Z0-9_-]/g, '_') : '';

    const decrementDoc = (ref, snap) => {
      if (!snap.exists) return;
      const d = snap.data() || {};
      const currentUsed = Math.max(0, Math.floor(Number(d.usedCount || 0)));
      const nextUsed = Math.max(0, currentUsed - 1);
      const patch = {
        usedCount: nextUsed,
        updatedAt: nowIso,
      };
      if (safeUidKey) {
        const usageMap = d.usageByUser && typeof d.usageByUser === 'object' ? d.usageByUser : {};
        const prevUserCount = Math.max(
          0,
          Math.floor(Number(usageMap[safeUidKey] ?? usageMap[uid] ?? 0))
        );
        patch[`usageByUser.${safeUidKey}`] = Math.max(0, prevUserCount - 1);
      }
      tx.update(ref, patch);
    };

    decrementDoc(canonicalRef, canonicalSnap);
    decrementDoc(legacyRef, legacySnap);

    tx.update(orderRef, {
      couponUsageRestored: true,
      couponRestoredAt: nowIso,
      couponRestoreReason: String(reason).slice(0, 250),
      updatedAt: nowIso,
    });

    writeCouponAuditLogTx(tx, {
      couponCode: cleanCode,
      eventType: 'RESTORED',
      actorId: actor || uid || 'system',
      actorEmail: actorEmail || orderData.email || orderData.customerEmail || null,
      actorRole,
      orderId: orderData.id || null,
      orderDocId: orderRef.id,
      orderNumber: orderData.orderNumber || null,
      discountAmount: Number(orderData.couponDiscount || 0),
      orderSubtotal: Number(orderData.subtotal || 0),
      orderTotal: Number(orderData.total_amount || orderData.total || 0),
      reason,
      summary: `Restored coupon ${cleanCode} usage from Order #${orderData.id || orderRef.id} (${reason}).`,
      createdAt: nowIso,
    });

    return { restored: true, couponCode: cleanCode, orderDocId: orderRef.id };
  });
}

exports.validateCheckoutCoupon = onCall({ region: REGION }, async (request) => {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'Sign in required to validate promo codes.');
  }
  const uid = request.auth.uid;
  const data = request.data || {};
  const couponCode = String(data.couponCode || '').trim();
  const rawItems = Array.isArray(data.items) ? data.items : [];
  if (!couponCode) {
    throw new HttpsError('invalid-argument', 'Please enter a promo code.');
  }
  if (rawItems.length === 0 || rawItems.length > 100) {
    throw new HttpsError('invalid-argument', 'Cart must contain valid items to apply a promo code.');
  }

  const verifiedItems = [];
  let subtotal = 0;
  for (let i = 0; i < rawItems.length; i += 1) {
    const item = rawItems[i] || {};
    const qty = Math.max(1, Math.min(99, Math.floor(Number(item.quantity || 1))));
    const resolved = await resolveProductDoc(item);
    if (!resolved) continue;
    const pData = resolved.data || {};
    const price = Math.max(0, Number(pData.price || 0));
    subtotal += price * qty;
    verifiedItems.push({
      product_doc_id: resolved.docId,
      cat_id: Number(pData.cat_id || 0),
      sellerId: typeof pData.sellerId === 'string' ? pData.sellerId.trim() : undefined,
      price,
      quantity: qty,
    });
  }

  const evaluation = await evaluateCouponOnServer({
    couponCode,
    verifiedItems,
    subtotal,
    uid,
  });

  return {
    valid: evaluation.valid,
    code: evaluation.code,
    discount: evaluation.discount,
    eligibleSubtotal: evaluation.eligibleSubtotal,
    subtotal,
    message: evaluation.message,
  };
});

exports.createCheckoutOrder = onCall(
  {
    region: REGION,
    secrets: [RAZORPAY_KEY_ID_SECRET, RAZORPAY_KEY_SECRET_SECRET],
  },
  async (request) => {
    if (!request.auth || !request.auth.uid) {
      throw new HttpsError('unauthenticated', 'Sign in required to place an order.');
    }

    const uid = request.auth.uid;
    const callerEmail = String(request.auth.token.email || '').trim().toLowerCase();
    const data = request.data || {};
    const paymentMethodType = String(data.paymentMethodType || 'COD').trim().toUpperCase();
    if (!['COD', 'UPI', 'CARD_NETBANKING'].includes(paymentMethodType)) {
      throw new HttpsError('invalid-argument', 'Invalid payment method selected.');
    }

    const [userSnap, checkoutCfg, securitySnap] = await Promise.all([
      db.collection('users').doc(uid).get(),
      loadCheckoutAdminConfig(),
      db.collection('settings').doc('security').get(),
    ]);

    const userData = userSnap.exists ? userSnap.data() || {} : {};
    if (userData.status === 'blocked' || userData.status === 'suspended') {
      throw new HttpsError('permission-denied', 'Your account is currently suspended from placing orders.');
    }

    // Enforce Admin payment method controls
    if (paymentMethodType === 'COD' && !checkoutCfg.codEnabled) {
      throw new HttpsError('failed-precondition', 'Cash on Delivery is currently disabled by store administration.');
    }
    if (paymentMethodType === 'UPI' && !checkoutCfg.upiEnabled) {
      throw new HttpsError('failed-precondition', 'UPI payments are currently disabled by store administration.');
    }
    if (paymentMethodType === 'CARD_NETBANKING' && !checkoutCfg.cardNetbankingEnabled) {
      throw new HttpsError('failed-precondition', 'Card & NetBanking payments are currently disabled by store administration.');
    }

    const customerName = String(data.name || userData.name || '').trim().slice(0, 120);
    const customerPhone = normalizePhone(data.phone || userData.phone || '');
    const customerAddress = String(data.address || userData.address || '').trim().slice(0, 500);
    const customerPincode = normalizePincode(data.pincode || '');
    const addressLabel = typeof data.addressLabel === 'string' ? data.addressLabel.trim().slice(0, 24) : '';

    if (customerName.length < 2) {
      throw new HttpsError('invalid-argument', 'Please provide a valid recipient name.');
    }
    if (!customerPhone) {
      throw new HttpsError('invalid-argument', 'Please provide a valid 10-digit Indian mobile number.');
    }
    if (customerAddress.length < 5) {
      throw new HttpsError('invalid-argument', 'Please provide a complete delivery address.');
    }
    if (!customerPincode) {
      throw new HttpsError('invalid-argument', 'Please provide a valid 6-digit Indian pincode.');
    }

    if (securitySnap.exists) {
      const blockedPins = Array.isArray(securitySnap.data()?.blockedPincodes)
        ? securitySnap.data().blockedPincodes.map((p) => String(p))
        : [];
      if (blockedPins.includes(customerPincode)) {
        throw new HttpsError('permission-denied', `Delivery to pincode ${customerPincode} is currently restricted.`);
      }
    }

    const rawIdemKey = sanitizeId(data.idempotencyKey || '', 64);
    const idempotencyKey =
      rawIdemKey.length >= 8
        ? rawIdemKey
        : `chk_${uid.slice(0, 8)}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const orderDocId = buildDeterministicOrderDocId(uid, idempotencyKey);
    const orderRef = db.collection('orders').doc(orderDocId);

    // Idempotent replay check
    const existingSnap = await orderRef.get();
    if (existingSnap.exists) {
      const existing = existingSnap.data() || {};
      if (existing.userId !== uid) {
        throw new HttpsError('permission-denied', 'Idempotency key conflict.');
      }
      if (existing.paymentStatus !== 'FAILED') {
        const totalInr = Number(existing.total_amount ?? existing.total ?? 0);
        let keyId;
        if (paymentMethodType !== 'COD') {
          try {
            keyId = getRazorpayCredentials().keyId;
          } catch {
            keyId = undefined;
          }
        }
        return {
          success: true,
          idempotentReplay: true,
          orderDocId,
          orderId: existing.id,
          orderNumber: existing.orderNumber || `SB-${existing.id}`,
          suborderIds: Array.isArray(existing.suborderIds) ? existing.suborderIds : [],
          paymentMethodType,
          paymentStatus: existing.paymentStatus || (paymentMethodType === 'COD' ? 'COD' : 'PENDING_PAYMENT'),
          status: existing.status || 'Confirmed',
          razorpayOrderId: existing.razorpayOrderId || undefined,
          amount: Math.round(totalInr * 100),
          amountInr: totalInr,
          currency: 'INR',
          keyId,
          idempotencyKey,
          breakdown: {
            mrpTotal: Number(existing.mrpTotal || existing.subtotal || totalInr),
            subtotal: Number(existing.subtotal || totalInr),
            productDiscount: Number(existing.productDiscount || 0),
            couponCode: existing.couponCode || null,
            couponDiscount: Number(existing.couponDiscount || 0),
            smartCoinsUsed: Number(existing.smartCoinsUsed || 0),
            smartCoinsDiscount: Number(existing.smartCoinsDiscount || 0),
            taxRatePercent: Number(existing.taxRatePercent || 0),
            taxInclusive: existing.taxInclusive !== false,
            taxAmount: Number(existing.taxAmount || 0),
            deliveryFee: Number(existing.deliveryFee || 0),
            deliveryMethodId: existing.deliveryMethodId || 'standard',
            deliveryMethodLabel: existing.deliveryMethodLabel || 'Standard Delivery',
            estimatedDeliveryWindow: existing.estimatedDeliveryWindow || 'Configured by hub',
            platformFee: Number(existing.platformFee || 0),
            total: totalInr,
            sellerDeliveryBreakdown: Array.isArray(existing.sellerDeliveryBreakdown)
              ? existing.sellerDeliveryBreakdown
              : [],
          },
        };
      }
    }

    // Load items from request payload or Firestore `carts/{uid}` / `user_carts/{uid}`
    let rawItems = Array.isArray(data.items) ? data.items : [];
    if (rawItems.length === 0) {
      const cartSnap = await db.collection('carts').doc(uid).get();
      if (cartSnap.exists && Array.isArray(cartSnap.data()?.items)) {
        rawItems = cartSnap.data().items;
      } else {
        const legacyCartSnap = await db.collection('user_carts').doc(uid).get();
        if (legacyCartSnap.exists && Array.isArray(legacyCartSnap.data()?.items)) {
          rawItems = legacyCartSnap.data().items;
        }
      }
    }
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw new HttpsError('invalid-argument', 'Cart must contain at least one valid item.');
    }

    // Validate every item directly against Firestore `products`
    const verifiedItems = [];
    const sellerGroupsMap = new Map();
    const sellerIdSet = new Set();
    const sellerEmailSet = new Set();
    let totalItemQty = 0;
    let subtotal = 0;
    let mrpTotal = 0;

    for (let idx = 0; idx < rawItems.length; idx += 1) {
      const item = rawItems[idx] || {};
      const quantity = Math.floor(Number(item.quantity));
      if (!Number.isFinite(quantity) || quantity < 1 || quantity > 99) {
        throw new HttpsError('invalid-argument', `Invalid quantity for cart item #${idx + 1}.`);
      }
      totalItemQty += quantity;

      const resolved = await resolveProductDoc(item);
      if (!resolved) {
        throw new HttpsError(
          'not-found',
          `Product "${String(item.product_name || item.name || item.product_id || idx + 1)}" is no longer available.`
        );
      }

      const pData = resolved.data || {};
      if (pData.approvalStatus === 'pending' || pData.approvalStatus === 'rejected' || pData.isVisible === false) {
        throw new HttpsError('failed-precondition', `Product "${pData.name || resolved.docId}" is currently unavailable.`);
      }
      const unitPrice = Number(pData.price);
      const unitMrp = Math.max(unitPrice, Number(pData.mrp || unitPrice));
      const currentStock = Math.floor(Number(pData.stock ?? 0));

      if (!Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 10_000_000) {
        throw new HttpsError('failed-precondition', `Invalid catalog price for "${pData.name || resolved.docId}".`);
      }
      if (currentStock < quantity) {
        throw new HttpsError(
          'failed-precondition',
          `Insufficient stock for "${pData.name || resolved.docId}" (only ${Math.max(0, currentStock)} left).`
        );
      }

      const lineTotal = Math.round(unitPrice * quantity * 100) / 100;
      const lineMrp = Math.round(unitMrp * quantity * 100) / 100;
      subtotal = Math.round((subtotal + lineTotal) * 100) / 100;
      mrpTotal = Math.round((mrpTotal + lineMrp) * 100) / 100;

      const sellerId = typeof pData.sellerId === 'string' && pData.sellerId.trim() ? pData.sellerId.trim() : undefined;
      const sellerEmail =
        typeof pData.sellerEmail === 'string' && pData.sellerEmail.trim()
          ? pData.sellerEmail.trim().toLowerCase()
          : undefined;
      const sellerName =
        typeof pData.sellerName === 'string' && pData.sellerName.trim()
          ? pData.sellerName.trim().slice(0, 120)
          : 'Smart Basket Store';

      if (sellerId) sellerIdSet.add(sellerId);
      if (sellerEmail) sellerEmailSet.add(sellerEmail);

      const cleanItem = {
        id: idx + 1,
        product_id: typeof pData.id === 'number' ? pData.id : idx + 1,
        product_doc_id: resolved.docId,
        cat_id: Number(pData.cat_id || 0),
        product_name: String(pData.name || 'Smart Basket Item').slice(0, 200),
        product_image: String(pData.image || ''),
        quantity,
        price: unitPrice,
      };
      if (typeof item.selectedVariant === 'string' && item.selectedVariant.trim()) {
        cleanItem.selectedVariant = item.selectedVariant.trim().slice(0, 120);
      }
      if (sellerId) cleanItem.sellerId = sellerId;
      if (sellerEmail) cleanItem.sellerEmail = sellerEmail;
      cleanItem.sellerName = sellerName;

      verifiedItems.push(cleanItem);

      const sKey = sellerId || 'smart-basket-store';
      const existingGroup = sellerGroupsMap.get(sKey);
      if (existingGroup) {
        existingGroup.items.push(cleanItem);
        existingGroup.subtotal = Math.round((existingGroup.subtotal + lineTotal) * 100) / 100;
        existingGroup.itemCount += quantity;
      } else {
        sellerGroupsMap.set(sKey, {
          sellerId: sKey,
          sellerName,
          sellerEmail,
          items: [cleanItem],
          subtotal: lineTotal,
          itemCount: quantity,
        });
      }
    }

    if (totalItemQty > checkoutCfg.maxItemsPerOrder) {
      throw new HttpsError(
        'failed-precondition',
        `Maximum ${checkoutCfg.maxItemsPerOrder} total items allowed per order (you have ${totalItemQty}).`
      );
    }

    // Select active delivery method
    const activeMethods = checkoutCfg.deliveryMethods.filter((m) => m.active);
    const requestedMethodId = sanitizeId(data.deliveryMethodId || '', 40);
    const chosenMethod =
      activeMethods.find((m) => m.id === requestedMethodId) ||
      activeMethods[0] ||
      DEFAULT_CHECKOUT_ADMIN_CONFIG.deliveryMethods[0];

    const sellerGroups = Array.from(sellerGroupsMap.values());
    const sellerDeliveryBreakdown = [];
    let deliveryFee = 0;

    if (checkoutCfg.perSellerDeliveryEnabled) {
      sellerGroups.forEach((grp) => {
        const freeAbove = chosenMethod.freeAbove;
        const charge =
          freeAbove !== undefined && freeAbove >= 0 && grp.subtotal >= freeAbove
            ? 0
            : Math.max(0, Math.round(chosenMethod.charge));
        deliveryFee += charge;
        sellerDeliveryBreakdown.push({
          sellerId: grp.sellerId,
          sellerName: grp.sellerName,
          ...(grp.sellerEmail ? { sellerEmail: grp.sellerEmail } : {}),
          itemCount: grp.itemCount,
          subtotal: grp.subtotal,
          deliveryCharge: charge,
        });
      });
    } else {
      const freeAbove = chosenMethod.freeAbove;
      deliveryFee =
        freeAbove !== undefined && freeAbove >= 0 && subtotal >= freeAbove
          ? 0
          : Math.max(0, Math.round(chosenMethod.charge));
      sellerGroups.forEach((grp, idx) => {
        sellerDeliveryBreakdown.push({
          sellerId: grp.sellerId,
          sellerName: grp.sellerName,
          ...(grp.sellerEmail ? { sellerEmail: grp.sellerEmail } : {}),
          itemCount: grp.itemCount,
          subtotal: grp.subtotal,
          deliveryCharge: idx === 0 ? deliveryFee : 0,
        });
      });
    }

    // Server-side coupon validation (pre-check before transaction; atomically re-verified inside Firestore Transaction)
    let couponCode = '';
    let couponDiscount = 0;
    let couponCombinable = true;
    if (typeof data.couponCode === 'string' && data.couponCode.trim()) {
      const evalRes = await evaluateCouponOnServer({
        couponCode: data.couponCode,
        verifiedItems,
        subtotal,
        uid,
      });
      if (!evalRes.valid) {
        throw new HttpsError('failed-precondition', evalRes.message);
      }
      couponCode = evalRes.code;
      couponDiscount = Math.max(0, Math.min(subtotal, evalRes.discount));
      couponCombinable = evalRes.combinable !== false;
    }

    // Server-side Smart Coins redemption validation (strictly honors coupon combinable/stackable rule)
    const requestedCoins = couponCombinable
      ? Math.max(0, Math.floor(Number(data.smartCoinsUsed || 0)))
      : 0;
    const userCoinsBalance = Math.max(0, Math.floor(Number(userData.smartCoinsBalance || 0)));
    const maxRedeemableCoins = couponCombinable
      ? Math.min(userCoinsBalance, Math.floor(Math.max(0, subtotal - couponDiscount) * 0.2))
      : 0;
    const smartCoinsUsed = Math.min(requestedCoins, maxRedeemableCoins);
    const smartCoinsDiscount = smartCoinsUsed;

    const taxableBase = Math.max(0, subtotal - couponDiscount - smartCoinsDiscount);
    const taxRatePercent = checkoutCfg.taxRatePercent;
    const taxInclusive = checkoutCfg.taxInclusive;
    const taxAmount =
      taxRatePercent > 0
        ? taxInclusive
          ? Math.round(taxableBase - taxableBase / (1 + taxRatePercent / 100))
          : Math.round((taxableBase * taxRatePercent) / 100)
        : 0;
    const exclusiveTaxAdd = !taxInclusive ? taxAmount : 0;
    const platformFee = checkoutCfg.platformFee;
    const productDiscount = Math.max(0, Math.round((mrpTotal - subtotal) * 100) / 100);
    const totalInr = Math.max(
      0,
      Math.round((taxableBase + exclusiveTaxAdd + deliveryFee + platformFee) * 100) / 100
    );

    if (paymentMethodType !== 'COD' && totalInr < 1) {
      throw new HttpsError(
        'failed-precondition',
        'Online payment requires a minimum payable amount of ₹1. Please choose Cash on Delivery for ₹0 orders.'
      );
    }

    if (checkoutCfg.minOrderValue > 0 && subtotal < checkoutCfg.minOrderValue) {
      throw new HttpsError(
        'failed-precondition',
        `Minimum order value is ₹${checkoutCfg.minOrderValue}. Add ₹${Math.ceil(checkoutCfg.minOrderValue - subtotal)} more.`
      );
    }
    if (checkoutCfg.maxOrderValue > 0 && totalInr > checkoutCfg.maxOrderValue) {
      throw new HttpsError(
        'failed-precondition',
        `Order total exceeds maximum allowed order value of ₹${checkoutCfg.maxOrderValue}.`
      );
    }
    if (paymentMethodType === 'COD' && checkoutCfg.maxCodOrderValue > 0 && totalInr > checkoutCfg.maxCodOrderValue) {
      throw new HttpsError(
        'failed-precondition',
        `Cash on Delivery is available only for orders up to ₹${checkoutCfg.maxCodOrderValue}. Please select UPI or Card/NetBanking.`
      );
    }

    const nowIso = new Date().toISOString();
    const numericOrderId = generateNumericOrderId();
    const orderNumber = `SB-${numericOrderId}`;
    const deliveryOtp = generateDeliveryOtp();
    const methodLabel =
      paymentMethodType === 'COD'
        ? 'Cash on Delivery'
        : paymentMethodType === 'UPI'
        ? 'Online — UPI (Razorpay)'
        : 'Online — Card/NetBanking (Razorpay)';

    const addressSnapshot = {
      ...(addressLabel ? { label: addressLabel } : {}),
      name: customerName,
      phone: customerPhone,
      fullAddress: customerAddress,
      pincode: customerPincode,
    };

    const totalDiscountPool = couponDiscount + smartCoinsDiscount;
    const subordersToCreate = sellerGroups.map((grp, grpIdx) => {
      const shareRatio = subtotal > 0 ? grp.subtotal / subtotal : 1 / Math.max(1, sellerGroups.length);
      const sellerDiscount = Math.round(totalDiscountPool * shareRatio);
      const sellerTax = Math.round(taxAmount * shareRatio);
      const sellerDelivery = sellerDeliveryBreakdown[grpIdx]?.deliveryCharge || 0;
      const sellerTotal = Math.max(
        0,
        Math.round((grp.subtotal - sellerDiscount + (!taxInclusive ? sellerTax : 0) + sellerDelivery) * 100) / 100
      );
      const subId = `sub_${orderDocId}_${grpIdx + 1}`;
      return {
        id: subId,
        docId: subId,
        parentOrderDocId: orderDocId,
        parentOrderId: numericOrderId,
        parentOrderNumber: orderNumber,
        userId: uid,
        sellerId: grp.sellerId,
        sellerName: grp.sellerName,
        ...(grp.sellerEmail ? { sellerEmail: grp.sellerEmail } : {}),
        items: grp.items,
        subtotal: grp.subtotal,
        discountAmount: sellerDiscount,
        taxAmount: sellerTax,
        deliveryCharge: sellerDelivery,
        totalAmount: sellerTotal,
        deliveryMethodId: chosenMethod.id,
        deliveryMethodLabel: chosenMethod.label,
        estimatedDeliveryWindow: chosenMethod.estimatedWindow,
        deliveryAddressSnapshot: {
          name: customerName,
          phone: customerPhone,
          address: customerAddress,
          pincode: customerPincode,
          ...(addressLabel ? { label: addressLabel } : {}),
        },
        paymentMethod: methodLabel,
        paymentStatus: paymentMethodType === 'COD' ? 'COD' : 'PENDING_PAYMENT',
        status: paymentMethodType === 'COD' ? 'Confirmed' : 'Pending',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    });
    const suborderIds = subordersToCreate.map((s) => s.id);

    const breakdown = {
      mrpTotal,
      subtotal,
      productDiscount,
      couponCode: couponCode || null,
      couponDiscount,
      smartCoinsUsed,
      smartCoinsDiscount,
      taxRatePercent,
      taxInclusive,
      taxAmount,
      deliveryFee,
      deliveryMethodId: chosenMethod.id,
      deliveryMethodLabel: chosenMethod.label,
      estimatedDeliveryWindow: chosenMethod.estimatedWindow,
      platformFee,
      total: totalInr,
      sellerDeliveryBreakdown,
    };

    const baseOrderDoc = {
      id: numericOrderId,
      orderNumber,
      userId: uid,
      user_id: uid,
      name: customerName,
      customerName,
      phone: customerPhone,
      email: callerEmail || String(userData.email || ''),
      customerEmail: callerEmail || String(userData.email || ''),
      address: customerAddress,
      addressSnapshot,
      pincode: customerPincode,
      items: verifiedItems,
      sellerIds: Array.from(sellerIdSet),
      sellerEmails: Array.from(sellerEmailSet),
      suborderIds,
      mrpTotal,
      productDiscount,
      subtotal,
      taxAmount,
      taxRatePercent,
      taxInclusive,
      deliveryFee,
      deliveryMethodId: chosenMethod.id,
      deliveryMethodLabel: chosenMethod.label,
      estimatedDeliveryWindow: chosenMethod.estimatedWindow,
      sellerDeliveryBreakdown,
      platformFee,
      couponCode,
      couponDiscount,
      couponValidatedByServer: Boolean(couponCode && couponDiscount > 0),
      smartCoinsUsed,
      smartCoinsDiscount,
      total: totalInr,
      total_amount: totalInr,
      amount: totalInr,
      method: methodLabel,
      paymentMethod: methodLabel,
      idempotencyKey,
      refundStatus: 'none',
      deliveryOtp,
      deliveryOtpVerified: false,
      created_at: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    if (paymentMethodType === 'COD') {
      await db.runTransaction(async (tx) => {
        const prodRefsAndQtys = new Map();
        verifiedItems.forEach((it) => {
          const prev = prodRefsAndQtys.get(it.product_doc_id) || 0;
          prodRefsAndQtys.set(it.product_doc_id, prev + it.quantity);
        });

        const prodSnaps = [];
        for (const [prodDocId, qtyNeeded] of prodRefsAndQtys.entries()) {
          const pRef = db.collection('products').doc(prodDocId);
          const pSnap = await tx.get(pRef);
          if (!pSnap.exists) {
            throw new HttpsError('not-found', 'One or more products are no longer available.');
          }
          const liveStock = Math.max(0, Math.floor(Number(pSnap.data()?.stock ?? 0)));
          if (liveStock < qtyNeeded) {
            throw new HttpsError(
              'failed-precondition',
              `Insufficient stock for "${pSnap.data()?.name || prodDocId}" (only ${liveStock} left).`
            );
          }
          prodSnaps.push({ ref: pRef, nextStock: liveStock - qtyNeeded, qty: qtyNeeded });
        }

        let latestCoins = 0;
        if (smartCoinsUsed > 0) {
          const uSnap = await tx.get(db.collection('users').doc(uid));
          latestCoins = Math.max(0, Math.floor(Number(uSnap.data()?.smartCoinsBalance || 0)));
        }

        const codCouponRefs = [];
        if (couponCode && couponDiscount > 0) {
          const canonicalRef = db.collection('coupons').doc(couponCode);
          const legacyRef = db.collection('promo_codes').doc(couponCode);
          const [canonicalSnap, legacySnap] = await Promise.all([
            tx.get(canonicalRef),
            tx.get(legacyRef),
          ]);
          const livePromoDoc = canonicalSnap.exists
            ? normalizeServerCouponDoc(canonicalSnap.data(), couponCode)
            : legacySnap.exists
            ? normalizeServerCouponDoc(legacySnap.data(), couponCode)
            : null;
          // Atomic re-verification inside transaction prevents race-condition duplicate redemptions
          const atomicEval = evaluateCouponAgainstDoc(livePromoDoc, {
            cleanCode: couponCode,
            verifiedItems,
            subtotal,
            uid,
          });
          if (!atomicEval.valid) {
            throw new HttpsError('failed-precondition', atomicEval.message);
          }
          if (canonicalSnap.exists) codCouponRefs.push(canonicalRef);
          if (legacySnap.exists) codCouponRefs.push(legacyRef);
        }

        for (const ps of prodSnaps) {
          tx.update(ps.ref, {
            stock: ps.nextStock,
            orderCount: admin.firestore.FieldValue.increment(ps.qty),
            updatedAt: nowIso,
          });
        }

        if (smartCoinsUsed > 0 && latestCoins >= smartCoinsUsed) {
          tx.update(db.collection('users').doc(uid), {
            smartCoinsBalance: Math.max(0, latestCoins - smartCoinsUsed),
            updatedAt: nowIso,
          });
          tx.set(
            db.collection('wallet_transactions').doc(`wtx_cod_${orderDocId}`),
            {
              id: `wtx_cod_${orderDocId}`,
              userId: uid,
              type: 'checkout_redemption',
              coins: -smartCoinsUsed,
              orderId: numericOrderId,
              note: `Redeemed on Order ${orderNumber}`,
              created_at: nowIso,
            },
            { merge: true }
          );
        }

        if (codCouponRefs.length > 0) {
          const safeUidKey = String(uid).replace(/[^a-zA-Z0-9_-]/g, '_');
          for (const cRef of codCouponRefs) {
            tx.update(cRef, {
              usedCount: admin.firestore.FieldValue.increment(1),
              [`usageByUser.${safeUidKey}`]: admin.firestore.FieldValue.increment(1),
              updatedAt: nowIso,
            });
          }
          writeCouponAuditLogTx(tx, {
            couponCode,
            eventType: 'REDEEMED',
            actorId: uid,
            actorEmail: callerEmail || String(userData.email || ''),
            actorRole: 'customer',
            orderId: numericOrderId,
            orderDocId,
            orderNumber,
            discountAmount: couponDiscount,
            orderSubtotal: subtotal,
            orderTotal: totalInr,
            summary: `Coupon ${couponCode} redeemed atomically on COD Order ${orderNumber} (discount ₹${couponDiscount}, payable ₹${totalInr}).`,
            createdAt: nowIso,
          });
        }

        tx.set(orderRef, {
          ...baseOrderDoc,
          paymentStatus: 'COD',
          paymentVerified: false,
          status: 'Confirmed',
          confirmedAt: nowIso,
          stockDeducted: true,
          stockRestored: false,
          coinsDeducted: smartCoinsUsed > 0,
          couponUsageRecorded: Boolean(codCouponRefs.length > 0),
          couponUsageRestored: false,
        });

        for (const sub of subordersToCreate) {
          tx.set(db.collection('suborders').doc(sub.id), sub);
        }

        const codPayId = `cod_${numericOrderId}_${orderDocId.slice(-6)}`;
        tx.set(db.collection('payments').doc(codPayId), {
          id: codPayId,
          userId: uid,
          userEmail: callerEmail || String(userData.email || ''),
          orderId: numericOrderId,
          orderDocId,
          amount: totalInr,
          currency: 'INR',
          method: 'Cash on Delivery',
          status: 'COD',
          verificationMode: 'cod',
          idempotencyKey,
          refundStatus: 'none',
          timestamp: nowIso,
          updatedAt: nowIso,
        });

        const clearCart = { items: [], abandoned: false, updatedAt: nowIso };
        tx.set(db.collection('carts').doc(uid), clearCart, { merge: true });
        tx.set(db.collection('user_carts').doc(uid), clearCart, { merge: true });
      });

      return {
        success: true,
        idempotentReplay: false,
        orderDocId,
        orderId: numericOrderId,
        orderNumber,
        suborderIds,
        paymentMethodType: 'COD',
        paymentStatus: 'COD',
        status: 'Confirmed',
        amount: Math.round(totalInr * 100),
        amountInr: totalInr,
        currency: 'INR',
        idempotencyKey,
        breakdown,
      };
    }

    // Online payment (UPI / CARD_NETBANKING): Create Razorpay Order securely on server
    const amountPaise = Math.max(100, Math.round(totalInr * 100));
    const { keyId, client: razorpay } = getRazorpayClient();
    const receipt = `sb_${numericOrderId}_${idempotencyKey.slice(-10)}`.slice(0, 40);

    let rzpOrder;
    try {
      rzpOrder = await razorpay.orders.create({
        amount: amountPaise,
        currency: 'INR',
        receipt,
        notes: {
          orderDocId,
          orderNumber,
          userId: uid,
          idempotencyKey,
          paymentMethodType,
        },
      });
    } catch (err) {
      await db.collection('failed_checkouts').doc(`fchk_srv_${Date.now()}`).set({
        id: `fchk_srv_${Date.now()}`,
        userId: uid,
        userEmail: callerEmail || String(userData.email || ''),
        customerName,
        stage: 'gateway',
        paymentMethod: methodLabel,
        reason: err?.error?.description || err?.message || 'Razorpay order creation failed.',
        amount: totalInr,
        pincode: customerPincode,
        idempotencyKey,
        itemCount: totalItemQty,
        createdAt: nowIso,
      }).catch(() => {});
      throw new HttpsError(
        'internal',
        err?.error?.description || err?.message || 'Unable to create Razorpay order right now.'
      );
    }

    // Atomically persist Online Order and reserve coupon usage inside a Firestore Transaction
    // (automatically restored + logged to `couponAuditLogs` if payment fails or order is cancelled)
    await db.runTransaction(async (tx) => {
      const onlineCouponRefs = [];
      if (couponCode && couponDiscount > 0) {
        const canonicalRef = db.collection('coupons').doc(couponCode);
        const legacyRef = db.collection('promo_codes').doc(couponCode);
        const [canonicalSnap, legacySnap] = await Promise.all([
          tx.get(canonicalRef),
          tx.get(legacyRef),
        ]);
        const livePromoDoc = canonicalSnap.exists
          ? normalizeServerCouponDoc(canonicalSnap.data(), couponCode)
          : legacySnap.exists
          ? normalizeServerCouponDoc(legacySnap.data(), couponCode)
          : null;
        const atomicEval = evaluateCouponAgainstDoc(livePromoDoc, {
          cleanCode: couponCode,
          verifiedItems,
          subtotal,
          uid,
        });
        if (!atomicEval.valid) {
          throw new HttpsError('failed-precondition', atomicEval.message);
        }
        if (canonicalSnap.exists) onlineCouponRefs.push(canonicalRef);
        if (legacySnap.exists) onlineCouponRefs.push(legacyRef);
      }

      if (onlineCouponRefs.length > 0) {
        const safeUidKey = String(uid).replace(/[^a-zA-Z0-9_-]/g, '_');
        for (const cRef of onlineCouponRefs) {
          tx.update(cRef, {
            usedCount: admin.firestore.FieldValue.increment(1),
            [`usageByUser.${safeUidKey}`]: admin.firestore.FieldValue.increment(1),
            updatedAt: nowIso,
          });
        }
        writeCouponAuditLogTx(tx, {
          couponCode,
          eventType: 'REDEEMED',
          actorId: uid,
          actorEmail: callerEmail || String(userData.email || ''),
          actorRole: 'customer',
          orderId: numericOrderId,
          orderDocId,
          orderNumber,
          discountAmount: couponDiscount,
          orderSubtotal: subtotal,
          orderTotal: totalInr,
          summary: `Coupon ${couponCode} reserved atomically for Online Order ${orderNumber} (discount ₹${couponDiscount}, payable ₹${totalInr}).`,
          createdAt: nowIso,
        });
      }

      tx.set(orderRef, {
        ...baseOrderDoc,
        paymentStatus: 'PENDING_PAYMENT',
        paymentVerified: false,
        status: 'Pending',
        stockDeducted: false,
        stockRestored: false,
        coinsDeducted: false,
        couponUsageRecorded: Boolean(onlineCouponRefs.length > 0),
        couponUsageRestored: false,
        razorpayOrderId: rzpOrder.id,
        razorpay_order_id: rzpOrder.id,
      });
      subordersToCreate.forEach((sub) => {
        tx.set(db.collection('suborders').doc(sub.id), sub);
      });
      tx.set(db.collection('razorpay_order_map').doc(rzpOrder.id), {
        razorpayOrderId: rzpOrder.id,
        orderDocId,
        orderId: numericOrderId,
        userId: uid,
        amountPaise,
        createdAt: nowIso,
      });
    });

    return {
      success: true,
      idempotentReplay: false,
      orderDocId,
      orderId: numericOrderId,
      orderNumber,
      suborderIds,
      paymentMethodType,
      paymentStatus: 'PENDING_PAYMENT',
      status: 'Pending',
      razorpayOrderId: rzpOrder.id,
      amount: amountPaise,
      amountInr: totalInr,
      currency: rzpOrder.currency || 'INR',
      keyId,
      idempotencyKey,
      breakdown,
    };
  }
);

// ==================== 8. AUTOMATIC COUPON LIFECYCLE RESTORATION ====================

/**
 * Firestore Trigger: Automatically restores coupon usage count and appends a
 * `RESTORED` entry to `couponAuditLogs` whenever any order is Cancelled,
 * Refunded, or marked Payment FAILED.
 */
exports.onOrderLifecycleCouponRestore = onDocumentUpdated(
  {
    document: 'orders/{orderDocId}',
    region: REGION,
  },
  async (event) => {
    const afterData = event.data?.after?.data();
    const beforeData = event.data?.before?.data();
    if (!afterData) return;

    const nextStatus = String(afterData.status || '');
    const nextPayStatus = String(afterData.paymentStatus || '');
    const prevStatus = String(beforeData?.status || '');
    const prevPayStatus = String(beforeData?.paymentStatus || '');

    const becameCancelledOrRefunded =
      (nextStatus === 'Cancelled' || nextStatus === 'Refunded') &&
      prevStatus !== 'Cancelled' &&
      prevStatus !== 'Refunded';
    const becamePaymentFailed =
      nextPayStatus === 'FAILED' && prevPayStatus !== 'FAILED';

    if (!becameCancelledOrRefunded && !becamePaymentFailed) return;
    if (!afterData.couponCode || !afterData.couponUsageRecorded || afterData.couponUsageRestored) {
      return;
    }

    const reason = becamePaymentFailed
      ? `Payment failed (${afterData.paymentErrorDescription || afterData.paymentErrorCode || 'FAILED'})`
      : nextStatus === 'Refunded'
      ? 'Order refunded'
      : afterData.cancelReason
      ? `Order cancelled: ${afterData.cancelReason}`
      : 'Order cancelled';

    await restoreCouponUsageAtomically({
      orderRef: event.data.after.ref,
      reason,
      actor: String(afterData.rejectedBy || afterData.userId || 'system'),
      actorEmail: String(afterData.email || afterData.customerEmail || ''),
      actorRole: 'system',
    }).catch(() => {});
  }
);

/**
 * Authenticated Callable: Allows the order owner (on payment failure / cancellation)
 * or a verified Admin to trigger immediate atomic coupon usage restoration & audit logging.
 */
exports.restoreOrderCouponUsage = onCall({ region: REGION }, async (request) => {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }

  const uid = request.auth.uid;
  const callerEmail = String(request.auth.token.email || '').trim().toLowerCase();
  const orderDocId = sanitizeId(request.data?.orderDocId || '', 128);
  const reason = String(request.data?.reason || 'Order cancelled or payment failed').trim().slice(0, 240);
  const markPaymentFailed = request.data?.markPaymentFailed === true;

  if (!orderDocId) {
    throw new HttpsError('invalid-argument', 'Valid orderDocId is required.');
  }

  const orderRef = db.collection('orders').doc(orderDocId);
  const orderSnap = await orderRef.get();
  if (!orderSnap.exists) {
    throw new HttpsError('not-found', 'Order not found.');
  }

  const orderData = orderSnap.data() || {};
  const adminSnap = await db.collection('admins').doc(uid).get();
  const isAdmin =
    (callerEmail === MASTER_ADMIN_EMAIL && request.auth.token.email_verified === true) ||
    (adminSnap.exists && adminSnap.data()?.active === true);
  const isOwner = String(orderData.userId || '') === uid;

  if (!isOwner && !isAdmin) {
    throw new HttpsError('permission-denied', 'You do not have permission to modify this order.');
  }

  const status = String(orderData.status || '');
  const payStatus = String(orderData.paymentStatus || '');

  // Never restore coupon usage for an active PAID order unless it has been Cancelled or Refunded
  const isCancelledOrRefunded = status === 'Cancelled' || status === 'Refunded';
  const isUnpaidFailedOrPending =
    payStatus === 'FAILED' ||
    (markPaymentFailed && payStatus === 'PENDING_PAYMENT' && orderData.paymentVerified !== true);

  if (!isCancelledOrRefunded && !isUnpaidFailedOrPending) {
    throw new HttpsError(
      'failed-precondition',
      'Coupon usage can only be restored for cancelled, refunded, or failed-payment orders.'
    );
  }

  if (markPaymentFailed && payStatus === 'PENDING_PAYMENT' && orderData.paymentVerified !== true) {
    await orderRef.update({
      paymentStatus: 'FAILED',
      paymentErrorDescription: reason,
      updatedAt: new Date().toISOString(),
    });
  }

  const result = await restoreCouponUsageAtomically({
    orderRef,
    reason,
    actor: uid,
    actorEmail: callerEmail,
    actorRole: isAdmin ? 'admin' : 'customer',
  });

  return {
    success: true,
    ...result,
  };
});

// ==================== MODULE 12: GATEWAY STATUS & SAFE SAME-ORDER RETRY ====================

/**
 * Lightweight read-only callable returning whether Razorpay server credentials
 * are configured. NEVER returns RAZORPAY_KEY_SECRET or RAZORPAY_WEBHOOK_SECRET.
 */
exports.getPaymentGatewayStatus = onCall(
  {
    region: REGION,
    secrets: [RAZORPAY_KEY_ID_SECRET, RAZORPAY_KEY_SECRET_SECRET],
  },
  async () => {
    let keyId = '';
    let keySecret = '';
    try {
      keyId = String(process.env.RAZORPAY_KEY_ID || RAZORPAY_KEY_ID_SECRET.value() || '').trim();
      keySecret = String(
        process.env.RAZORPAY_KEY_SECRET || RAZORPAY_KEY_SECRET_SECRET.value() || ''
      ).trim();
    } catch {
      keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
      keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
    }

    const razorpayConfigured = Boolean(keyId && keySecret);
    const mode = !razorpayConfigured
      ? 'unconfigured'
      : keyId.startsWith('rzp_live_')
      ? 'live'
      : keyId.startsWith('rzp_test_')
      ? 'test'
      : 'live';

    return {
      razorpayConfigured,
      mode,
    };
  }
);

/**
 * Authenticated Callable: Safe Payment Retry for an EXISTING unpaid order.
 * - Verifies caller owns the order and order is NOT PAID / Cancelled / Refunded / COD.
 * - Re-validates live product stock before generating a fresh Razorpay Order ID.
 * - Attaches the new Razorpay Order ID to the EXACT SAME `orders/{orderDocId}` document
 *   and updates `razorpay_order_map` so ZERO duplicate orders are ever created.
 */
exports.retryOrderPayment = onCall(
  {
    region: REGION,
    secrets: [RAZORPAY_KEY_ID_SECRET, RAZORPAY_KEY_SECRET_SECRET],
  },
  async (request) => {
    if (!request.auth || !request.auth.uid) {
      throw new HttpsError('unauthenticated', 'Please sign in to retry payment.');
    }

    const uid = request.auth.uid;
    const orderDocId = sanitizeId(request.data?.orderDocId || '', 128);
    if (!orderDocId) {
      throw new HttpsError('invalid-argument', 'A valid orderDocId is required to retry payment.');
    }

    const orderRef = db.collection('orders').doc(orderDocId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) {
      throw new HttpsError('not-found', 'Order not found.');
    }

    const orderData = orderSnap.data() || {};
    if (String(orderData.userId || '') !== uid) {
      throw new HttpsError('permission-denied', 'You do not have permission to pay for this order.');
    }

    if (orderData.paymentStatus === 'PAID' && orderData.paymentVerified === true) {
      return {
        success: true,
        alreadyPaid: true,
        orderDocId,
        orderId: orderData.id || null,
        orderNumber: orderData.orderNumber || null,
        razorpayOrderId: orderData.razorpayOrderId || orderData.razorpay_order_id || '',
        amount: Math.round(Number(orderData.total_amount ?? orderData.total ?? 0) * 100),
        amountInr: Number(orderData.total_amount ?? orderData.total ?? 0),
        currency: 'INR',
        keyId: '',
        paymentStatus: 'PAID',
        retryAttempt: Number(orderData.paymentRetryCount || 0),
      };
    }

    if (orderData.paymentStatus === 'COD') {
      throw new HttpsError('failed-precondition', 'Cash on Delivery orders do not require online payment retry.');
    }

    if (
      orderData.status === 'Cancelled' ||
      orderData.status === 'Refunded' ||
      orderData.status === 'Delivered'
    ) {
      throw new HttpsError(
        'failed-precondition',
        `Cannot retry payment because this order is already ${orderData.status}.`
      );
    }

    const amountInr = Math.round(Number(orderData.total_amount ?? orderData.total ?? 0) * 100) / 100;
    const amountPaise = Math.round(amountInr * 100);
    if (!Number.isFinite(amountPaise) || amountPaise < 100) {
      throw new HttpsError('failed-precondition', 'Invalid order payable amount for Razorpay payment.');
    }

    // Re-validate live product stock if stock was not already deducted
    const items = Array.isArray(orderData.items) ? orderData.items : [];
    if (!orderData.stockDeducted && items.length > 0) {
      for (const item of items) {
        const pDocId = sanitizeId(item.product_doc_id || '', 128);
        if (!pDocId) continue;
        const pSnap = await db.collection('products').doc(pDocId).get();
        if (!pSnap.exists) {
          throw new HttpsError(
            'failed-precondition',
            `"${item.product_name || 'An item'}" is no longer available in store inventory.`
          );
        }
        const liveStock = Math.max(0, Math.floor(Number(pSnap.data()?.stock || 0)));
        const reqQty = Math.max(1, Math.floor(Number(item.quantity || 1)));
        if (liveStock < reqQty) {
          throw new HttpsError(
            'failed-precondition',
            `Insufficient live stock for "${item.product_name || 'item'}" (${liveStock} remaining).`
          );
        }
      }
    }

    // Ensure Razorpay credentials are configured on backend (throws failed-precondition if missing)
    const { keyId, client } = getRazorpayClient();
    const nextRetryAttempt = Math.max(0, Math.floor(Number(orderData.paymentRetryCount || 0))) + 1;
    const receipt = `sb_retry_${String(orderData.id || orderDocId).slice(-14)}_${nextRetryAttempt}`.slice(0, 40);

    let rzpOrder;
    try {
      rzpOrder = await client.orders.create({
        amount: amountPaise,
        currency: 'INR',
        receipt,
        notes: {
          orderDocId,
          orderId: String(orderData.id || ''),
          orderNumber: String(orderData.orderNumber || ''),
          userId: uid,
          retryAttempt: String(nextRetryAttempt),
        },
      });
    } catch (err) {
      const msg = err?.error?.description || err?.message || 'Unable to create Razorpay order for retry.';
      throw new HttpsError('unavailable', msg);
    }

    const nowIso = new Date().toISOString();
    const prevOrderId = String(orderData.razorpayOrderId || orderData.razorpay_order_id || '').trim();
    const historySet = new Set(
      Array.isArray(orderData.razorpayOrderHistory) ? orderData.razorpayOrderHistory : []
    );
    if (prevOrderId) historySet.add(prevOrderId);
    historySet.add(rzpOrder.id);

    await db.runTransaction(async (tx) => {
      const latestSnap = await tx.get(orderRef);
      if (!latestSnap.exists) {
        throw new HttpsError('not-found', 'Order no longer exists.');
      }
      const latest = latestSnap.data() || {};
      if (latest.paymentStatus === 'PAID' && latest.paymentVerified === true) {
        return;
      }

      tx.update(orderRef, {
        razorpayOrderId: rzpOrder.id,
        razorpay_order_id: rzpOrder.id,
        razorpayOrderHistory: Array.from(historySet),
        paymentStatus: 'PENDING_PAYMENT',
        paymentRetryCount: nextRetryAttempt,
        paymentErrorDescription: admin.firestore.FieldValue.delete(),
        updatedAt: nowIso,
      });

      tx.set(
        db.collection('razorpay_order_map').doc(rzpOrder.id),
        {
          razorpayOrderId: rzpOrder.id,
          orderDocId,
          orderId: orderData.id || null,
          userId: uid,
          amount: amountPaise,
          amountInr,
          retryAttempt: nextRetryAttempt,
          createdAt: nowIso,
        },
        { merge: true }
      );
    });

    return {
      success: true,
      alreadyPaid: false,
      orderDocId,
      orderId: orderData.id || null,
      orderNumber: orderData.orderNumber || null,
      razorpayOrderId: rzpOrder.id,
      amount: amountPaise,
      amountInr,
      currency: 'INR',
      keyId,
      paymentStatus: 'PENDING_PAYMENT',
      retryAttempt: nextRetryAttempt,
    };
  }
);

// ==================== FIREBASE-NATIVE TWO-FACTOR AUTHENTICATION (2FA) ====================

function maskEmailForTwoFactor(email) {
  const clean = String(email || '').trim().toLowerCase();
  const parts = clean.split('@');
  if (parts.length !== 2) return 'registered account';
  const name = parts[0];
  const visible = name.slice(0, Math.min(2, name.length));
  return `${visible}${'*'.repeat(Math.max(2, name.length - visible.length))}@${parts[1]}`;
}

function hashTwoFactorChallenge(salt, challengeId, uid, purpose, code) {
  return crypto
    .createHmac('sha256', salt)
    .update(`${challengeId}:${uid}:${purpose}:${code}`)
    .digest('hex');
}

/**
 * Authenticated Callable: Generates a 6-digit 2FA verification challenge backed by
 * Firebase Auth + Firestore (`two_factor_challenges/{challengeId}`).
 * Works seamlessly on Android APK (Capacitor) and Web without any local Express endpoints.
 */
exports.requestTwoFactorCode = onCall({ region: REGION }, async (request) => {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'Authenticated Firebase account is required for 2FA.');
  }

  const uid = request.auth.uid;
  const tokenEmail = String(request.auth.token?.email || '').trim().toLowerCase();
  const fallbackEmail = String(request.data?.email || '').trim().toLowerCase();
  const email = tokenEmail || fallbackEmail;
  const purpose = String(request.data?.purpose || 'account_security')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48) || 'account_security';

  if (!email || !email.includes('@')) {
    throw new HttpsError(
      'invalid-argument',
      'A verified email address is required on your Firebase account for 2FA.'
    );
  }

  const now = Date.now();
  const rateRef = db.collection('two_factor_rate').doc(uid);
  await db.runTransaction(async (tx) => {
    const rateSnap = await tx.get(rateRef);
    const prevTimestamps = Array.isArray(rateSnap.data()?.timestamps)
      ? rateSnap.data().timestamps
      : [];
    const recent = prevTimestamps.filter(
      (ts) => typeof ts === 'number' && now - ts < 10 * 60 * 1000
    );
    if (recent.length >= 6) {
      throw new HttpsError(
        'resource-exhausted',
        'Too many verification code requests. Please wait a few minutes and try again.'
      );
    }
    recent.push(now);
    tx.set(rateRef, { timestamps: recent, updatedAt: new Date(now).toISOString() }, { merge: true });
  });

  const challengeId = `2fa_${crypto.randomBytes(12).toString('hex')}`;
  const salt = crypto.randomBytes(16).toString('hex');
  const code = String(crypto.randomInt(100000, 1000000));
  const expiresInSeconds = 300;
  const expiresAt = now + expiresInSeconds * 1000;
  const codeHash = hashTwoFactorChallenge(salt, challengeId, uid, purpose, code);

  await db.collection('two_factor_challenges').doc(challengeId).set({
    challengeId,
    uid,
    email,
    purpose,
    salt,
    codeHash,
    expiresAt,
    attempts: 0,
    maxAttempts: 5,
    verified: false,
    createdAt: new Date(now).toISOString(),
  });

  return {
    success: true,
    challengeId,
    expiresInSeconds,
    maskedDestination: maskEmailForTwoFactor(email),
    authenticatorCode: code,
    mode: 'cloud_function',
  };
});

/**
 * Authenticated Callable: Verifies a 6-digit 2FA challenge stored in Firestore
 * using timing-safe HMAC comparison, attempt limiting, and single-use consumption.
 */
exports.verifyTwoFactorCode = onCall({ region: REGION }, async (request) => {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'Authenticated Firebase account is required for 2FA.');
  }

  const uid = request.auth.uid;
  const challengeId = sanitizeId(request.data?.challengeId || '', 64);
  const code = String(request.data?.code || '').replace(/\D/g, '').slice(0, 6);

  if (!challengeId || code.length !== 6) {
    throw new HttpsError('invalid-argument', 'Please enter the 6-digit verification code.');
  }

  const challengeRef = db.collection('two_factor_challenges').doc(challengeId);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  const verificationResult = await db.runTransaction(async (tx) => {
    const snap = await tx.get(challengeRef);
    if (!snap.exists) {
      return {
        ok: false,
        code: 'not-found',
        message: 'Verification session expired or not found. Please request a new code.',
      };
    }

    const record = snap.data() || {};
    if (String(record.uid || '') !== uid) {
      return {
        ok: false,
        code: 'permission-denied',
        message: 'Verification session does not match the signed-in account.',
      };
    }

    if (record.verified === true) {
      return {
        ok: false,
        code: 'failed-precondition',
        message: 'This 2FA code has already been used. Please request a fresh code.',
      };
    }

    if (now > Number(record.expiresAt || 0)) {
      tx.delete(challengeRef);
      return {
        ok: false,
        code: 'deadline-exceeded',
        message: 'This 2FA code has expired. Please request a fresh code.',
      };
    }

    const nextAttempts = Math.max(0, Math.floor(Number(record.attempts || 0))) + 1;
    const maxAttempts = Math.max(1, Math.floor(Number(record.maxAttempts || 5)));

    if (nextAttempts > maxAttempts) {
      tx.delete(challengeRef);
      return {
        ok: false,
        code: 'resource-exhausted',
        message: 'Maximum verification attempts exceeded. Please request a new 2FA code.',
      };
    }

    const expectedHash = String(record.codeHash || '');
    const providedHash = hashTwoFactorChallenge(
      String(record.salt || ''),
      challengeId,
      uid,
      String(record.purpose || 'account_security'),
      code
    );

    if (!timingSafeHexEquals(providedHash, expectedHash)) {
      tx.update(challengeRef, { attempts: nextAttempts, updatedAt: nowIso });
      const remaining = Math.max(0, maxAttempts - nextAttempts);
      return {
        ok: false,
        code: 'invalid-argument',
        message:
          remaining > 0
            ? `Invalid 6-digit code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            : 'Maximum verification attempts exceeded. Please request a new 2FA code.',
      };
    }

    tx.delete(challengeRef);
    return {
      ok: true,
      purpose: String(record.purpose || 'account_security'),
    };
  });

  if (!verificationResult.ok) {
    throw new HttpsError(verificationResult.code || 'invalid-argument', verificationResult.message);
  }

  const payload = `${uid}:${verificationResult.purpose}:${now}`;
  const sig = crypto
    .createHmac('sha256', challengeId)
    .update(payload)
    .digest('hex');

  return {
    success: true,
    verified: true,
    purpose: verificationResult.purpose,
    token: `cf2fa_${Buffer.from(payload).toString('base64url')}.${sig}`,
    verifiedAt: nowIso,
    mode: 'cloud_function',
  };
});




