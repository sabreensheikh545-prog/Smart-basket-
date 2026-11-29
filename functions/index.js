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

    // 7. Track coupon usage & product orderCount once
    if (orderData.couponCode && Number(orderData.couponDiscount || 0) > 0 && !orderData.couponUsageRecorded && orderData.userId) {
      const safeCode = sanitizeId(String(orderData.couponCode).toUpperCase(), 32);
      if (safeCode) {
        const promoRef = db.collection('promo_codes').doc(safeCode);
        const safeUidKey = String(orderData.userId).replace(/[^a-zA-Z0-9_-]/g, '_');
        tx.set(
          promoRef,
          {
            usedCount: admin.firestore.FieldValue.increment(1),
            [`usageByUser.${safeUidKey}`]: admin.firestore.FieldValue.increment(1),
            updatedAt: nowIso,
          },
          { merge: true }
        );
        tx.update(orderRef, { couponUsageRecorded: true });
      }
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

    // Server-side promo code validation from Firestore `promo_codes`
    let couponCode = '';
    let couponDiscount = 0;
    const requestedCoupon = String(data.couponCode || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 32);

    if (requestedCoupon) {
      const promoSnap = await db.collection('promo_codes').doc(requestedCoupon).get();
      if (promoSnap.exists) {
        const promo = promoSnap.data() || {};
        const minOrder = Math.max(0, Number(promo.minOrderValue || 0));
        if (promo.active === true && subtotal >= minOrder) {
          couponCode = requestedCoupon;
          if (promo.discountType === 'percent') {
            const rawPct = Math.round((subtotal * Number(promo.discountValue || 0)) / 100);
            const maxCap = Number(promo.maxDiscount || 0);
            couponDiscount = maxCap > 0 ? Math.min(rawPct, maxCap) : rawPct;
          } else {
            couponDiscount = Math.round(Number(promo.discountValue || 0));
          }
          couponDiscount = Math.max(0, Math.min(couponDiscount, subtotal));
        }
      }
    }

    // Server-side Smart Coins redemption validation from Firestore `users/{uid}`
    const requestedCoins = Math.max(0, Math.floor(Number(data.smartCoinsUsed || 0)));
    const availableCoins = Math.max(0, Math.floor(Number(userData.smartCoinsBalance || 0)));
    const payableBeforeCoins = Math.max(0, subtotal - couponDiscount + deliveryFee + platformFee);
    // Keep at least ₹1 payable for online Razorpay checkout
    const maxRedeemableCoins = Math.max(0, Math.min(availableCoins, Math.floor(payableBeforeCoins - 1)));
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
    const amountInRupees = request.data?.amount ? Number(request.data.amount) : undefined;
    const notes = String(request.data?.reason || 'Smart Basket customer refund').slice(0, 200);

    if (!/^pay_[a-zA-Z0-9]+$/.test(paymentId)) {
      throw new HttpsError('invalid-argument', 'Valid Razorpay payment ID is required.');
    }

    const { client: razorpay } = getRazorpayClient();
    const refundPayload = {
      notes: { reason: notes, processedBy: callerEmail || request.auth.uid },
    };
    if (amountInRupees && Number.isFinite(amountInRupees) && amountInRupees > 0) {
      refundPayload.amount = Math.round(amountInRupees * 100);
    }

    const refund = await razorpay.payments.refund(paymentId, refundPayload);
    const nowIso = new Date().toISOString();

    await db
      .collection('payments')
      .doc(paymentId)
      .set(
        {
          status: 'REFUNDED',
          refundStatus: 'refunded',
          razorpayRefundId: refund.id,
          refundedAt: nowIso,
          updatedAt: nowIso,
        },
        { merge: true }
      );

    return {
      success: true,
      refundId: refund.id,
      status: refund.status,
      refundedAt: nowIso,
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

async function evaluateCouponOnServer({ couponCode, verifiedItems, subtotal, uid }) {
  const cleanCode = String(couponCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
  if (!cleanCode) {
    return { valid: false, code: '', discount: 0, eligibleSubtotal: subtotal, message: 'No coupon provided.' };
  }

  const promoSnap = await db.collection('promo_codes').doc(cleanCode).get();
  if (!promoSnap.exists) {
    return { valid: false, code: cleanCode, discount: 0, eligibleSubtotal: 0, message: `Promo code ${cleanCode} does not exist.` };
  }
  const promo = promoSnap.data() || {};
  if (promo.active !== true) {
    return { valid: false, code: cleanCode, discount: 0, eligibleSubtotal: 0, message: `Promo code ${cleanCode} is inactive.` };
  }

  if (typeof promo.expiresAt === 'string' && promo.expiresAt.trim()) {
    const rawExp = promo.expiresAt.trim();
    const expDate = /^\d{4}-\d{2}-\d{2}$/.test(rawExp) ? new Date(`${rawExp}T23:59:59.999Z`) : new Date(rawExp);
    if (!Number.isNaN(expDate.getTime()) && expDate.getTime() < Date.now()) {
      return { valid: false, code: cleanCode, discount: 0, eligibleSubtotal: 0, message: `Promo code ${cleanCode} has expired.` };
    }
  }

  const maxTotal = Math.max(0, Math.floor(Number(promo.maxTotalUses || 0)));
  const currentTotalUses = Math.max(0, Math.floor(Number(promo.usedCount || 0)));
  if (maxTotal > 0 && currentTotalUses >= maxTotal) {
    return {
      valid: false,
      code: cleanCode,
      discount: 0,
      eligibleSubtotal: 0,
      message: `Promo code ${cleanCode} has reached its maximum usage limit.`,
    };
  }

  const maxPerUser = Math.max(0, Math.floor(Number(promo.maxUsesPerUser || 0)));
  if (maxPerUser > 0 && uid) {
    const safeUidKey = String(uid).replace(/[^a-zA-Z0-9_-]/g, '_');
    const usageMap = promo.usageByUser && typeof promo.usageByUser === 'object' ? promo.usageByUser : {};
    const userUses = Math.max(
      0,
      Math.floor(Number(usageMap[uid] ?? usageMap[safeUidKey] ?? 0))
    );
    if (userUses >= maxPerUser) {
      return {
        valid: false,
        code: cleanCode,
        discount: 0,
        eligibleSubtotal: 0,
        message: `You have already used ${cleanCode} the maximum allowed times (${maxPerUser}).`,
      };
    }
  }

  const restrictedCats = Array.isArray(promo.categoryIds)
    ? promo.categoryIds.map((c) => Number(c)).filter((n) => Number.isFinite(n) && n > 0)
    : [];
  const restrictedSellers = Array.isArray(promo.sellerIds)
    ? promo.sellerIds.map((s) => String(s).trim()).filter(Boolean)
    : [];

  let eligibleSubtotal = subtotal;
  if (restrictedCats.length > 0 || restrictedSellers.length > 0) {
    eligibleSubtotal = verifiedItems.reduce((sum, item) => {
      const catOk = restrictedCats.length === 0 || restrictedCats.includes(Number(item.cat_id || 0));
      const sellerOk =
        restrictedSellers.length === 0 ||
        (item.sellerId && restrictedSellers.includes(String(item.sellerId)));
      return catOk && sellerOk ? sum + item.price * item.quantity : sum;
    }, 0);

    if (eligibleSubtotal <= 0) {
      return {
        valid: false,
        code: cleanCode,
        discount: 0,
        eligibleSubtotal: 0,
        message: `${cleanCode} is not applicable to the products in your cart.`,
      };
    }
  }

  const minOrder = Math.max(0, Number(promo.minOrderValue || 0));
  if (eligibleSubtotal < minOrder) {
    return {
      valid: false,
      code: cleanCode,
      discount: 0,
      eligibleSubtotal,
      message: `Minimum order value of ₹${minOrder} is required to apply ${cleanCode}.`,
    };
  }

  let discount = 0;
  if (promo.discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, Number(promo.discountValue || 0)));
    const rawPct = Math.round((eligibleSubtotal * pct) / 100);
    const cap = Number(promo.maxDiscount || 0);
    discount = cap > 0 ? Math.min(rawPct, cap) : rawPct;
  } else {
    discount = Math.round(Math.max(0, Number(promo.discountValue || 0)));
  }
  discount = Math.max(0, Math.min(eligibleSubtotal, discount));

  if (discount <= 0) {
    return { valid: false, code: cleanCode, discount: 0, eligibleSubtotal, message: `${cleanCode} produced zero discount.` };
  }

  return {
    valid: true,
    code: cleanCode,
    discount,
    eligibleSubtotal,
    message: `${cleanCode} applied! Saving ₹${discount}.`,
  };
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

    // Server-side coupon validation
    let couponCode = '';
    let couponDiscount = 0;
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
      couponDiscount = evalRes.discount;
    }

    // Server-side Smart Coins redemption validation
    const requestedCoins = Math.max(0, Math.floor(Number(data.smartCoinsUsed || 0)));
    const userCoinsBalance = Math.max(0, Math.floor(Number(userData.smartCoinsBalance || 0)));
    const maxRedeemableCoins = Math.min(
      userCoinsBalance,
      Math.floor(Math.max(0, subtotal - couponDiscount) * 0.2)
    );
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

        if (couponCode && couponDiscount > 0) {
          const safeUidKey = String(uid).replace(/[^a-zA-Z0-9_-]/g, '_');
          tx.set(
            db.collection('promo_codes').doc(couponCode),
            {
              usedCount: admin.firestore.FieldValue.increment(1),
              [`usageByUser.${safeUidKey}`]: admin.firestore.FieldValue.increment(1),
              updatedAt: nowIso,
            },
            { merge: true }
          );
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
          couponUsageRecorded: Boolean(couponCode && couponDiscount > 0),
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

    const batch = db.batch();
    batch.set(orderRef, {
      ...baseOrderDoc,
      paymentStatus: 'PENDING_PAYMENT',
      paymentVerified: false,
      status: 'Pending',
      stockDeducted: false,
      stockRestored: false,
      coinsDeducted: false,
      couponUsageRecorded: false,
      razorpayOrderId: rzpOrder.id,
      razorpay_order_id: rzpOrder.id,
    });
    subordersToCreate.forEach((sub) => {
      batch.set(db.collection('suborders').doc(sub.id), sub);
    });
    batch.set(db.collection('razorpay_order_map').doc(rzpOrder.id), {
      razorpayOrderId: rzpOrder.id,
      orderDocId,
      orderId: numericOrderId,
      userId: uid,
      amountPaise,
      createdAt: nowIso,
    });
    await batch.commit();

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

