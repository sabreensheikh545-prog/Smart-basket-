/**
 * Smart Basket — Optional Firebase Cloud Functions (Blaze Plan Ready)
 *
 * This template provides server-side Razorpay `orders.create`, HMAC-SHA256
 * payment signature verification, and optional refund initiation.
 *
 * Current Spark Plan Mode:
 *   The Smart Basket app works directly on Firebase Spark right now without
 *   deploying these functions. When you upgrade to Firebase Blaze, set your
 *   secrets securely and deploy:
 *
 *     cd functions && npm install
 *     firebase functions:secrets:set RAZORPAY_KEY_ID
 *     firebase functions:secrets:set RAZORPAY_KEY_SECRET
 *     firebase deploy --only functions
 */

const crypto = require('crypto');
const admin = require('firebase-admin');
const Razorpay = require('razorpay');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.firestore();
const RAZORPAY_KEY_ID = defineSecret('RAZORPAY_KEY_ID');
const RAZORPAY_KEY_SECRET = defineSecret('RAZORPAY_KEY_SECRET');

function getRazorpayClient() {
  const keyId = (RAZORPAY_KEY_ID.value() || '').trim();
  const keySecret = (RAZORPAY_KEY_SECRET.value() || '').trim();
  if (!keyId || !keySecret) {
    throw new HttpsError(
      'failed-precondition',
      'Razorpay secrets are not configured in Firebase Functions Secret Manager.'
    );
  }
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

/**
 * 1. Create a server-side Razorpay Order (`orders.create`)
 *    Callable by authenticated Smart Basket customers.
 */
exports.createRazorpayOrder = onCall(
  {
    region: 'asia-south1',
    secrets: [RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET],
  },
  async (request) => {
    if (!request.auth || !request.auth.uid) {
      throw new HttpsError('unauthenticated', 'Sign in required to create a payment order.');
    }

    const rawAmount = Number(request.data?.amount);
    const currency = String(request.data?.currency || 'INR').trim().toUpperCase();
    const idempotencyKey = String(request.data?.idempotencyKey || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 64);
    const receipt = String(request.data?.receipt || `sb_${Date.now()}`)
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 40);

    if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 10_000_000) {
      throw new HttpsError('invalid-argument', 'Invalid payment amount.');
    }
    if (currency !== 'INR') {
      throw new HttpsError('invalid-argument', 'Only INR currency is supported.');
    }

    const razorpay = getRazorpayClient();
    const order = await razorpay.orders.create({
      amount: Math.round(rawAmount * 100), // paise
      currency: 'INR',
      receipt,
      notes: {
        brand: 'Smart Basket',
        userId: request.auth.uid,
        idempotencyKey,
      },
    });

    return {
      success: true,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      receipt: order.receipt,
      keyId: RAZORPAY_KEY_ID.value().trim(),
    };
  }
);

/**
 * 2. Verify Razorpay HMAC-SHA256 payment signature & update Firestore `orders` + `payments`
 */
exports.verifyRazorpayPayment = onCall(
  {
    region: 'asia-south1',
    secrets: [RAZORPAY_KEY_SECRET],
  },
  async (request) => {
    if (!request.auth || !request.auth.uid) {
      throw new HttpsError('unauthenticated', 'Sign in required to verify payment.');
    }

    const razorpayOrderId = String(request.data?.razorpay_order_id || '').trim();
    const razorpayPaymentId = String(request.data?.razorpay_payment_id || '').trim();
    const razorpaySignature = String(request.data?.razorpay_signature || '').trim();
    const orderDocId = String(request.data?.orderDocId || '').trim();

    if (
      !/^order_[a-zA-Z0-9]+$/.test(razorpayOrderId) ||
      !/^pay_[a-zA-Z0-9]+$/.test(razorpayPaymentId) ||
      !/^[a-fA-F0-9]{64}$/.test(razorpaySignature)
    ) {
      throw new HttpsError('invalid-argument', 'Invalid Razorpay verification payload.');
    }

    const keySecret = (RAZORPAY_KEY_SECRET.value() || '').trim();
    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    const providedBuf = Buffer.from(razorpaySignature.toLowerCase(), 'utf8');
    const expectedBuf = Buffer.from(expectedSignature.toLowerCase(), 'utf8');
    const isValid =
      providedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(providedBuf, expectedBuf);

    if (!isValid) {
      throw new HttpsError('permission-denied', 'Razorpay signature verification failed.');
    }

    const verifiedAt = new Date().toISOString();
    const batch = db.batch();

    // Update `payments/{paymentId}` ledger record
    batch.set(
      db.collection('payments').doc(razorpayPaymentId),
      {
        razorpay_payment_id: razorpayPaymentId,
        razorpay_order_id: razorpayOrderId,
        razorpay_signature: razorpaySignature,
        status: 'VERIFIED',
        verificationMode: 'server_verified',
        verifiedAt,
        updatedAt: verifiedAt,
      },
      { merge: true }
    );

    // Optionally mark linked Firestore order as server-verified
    if (orderDocId) {
      const orderRef = db.collection('orders').doc(orderDocId);
      const orderSnap = await orderRef.get();
      if (orderSnap.exists && orderSnap.data()?.userId === request.auth.uid) {
        batch.update(orderRef, {
          paymentStatus: 'PAID',
          paymentVerified: true,
          razorpayPaymentId,
          razorpayOrderId,
          razorpaySignature,
          razorpay_payment_id: razorpayPaymentId,
          razorpay_order_id: razorpayOrderId,
          paymentVerifiedAt: verifiedAt,
          updatedAt: verifiedAt,
        });
      }
    }

    await batch.commit();

    return {
      success: true,
      verified: true,
      paymentStatus: 'PAID',
      razorpayOrderId,
      razorpayPaymentId,
      verifiedAt,
    };
  }
);

/**
 * 3. Optional Server-Side Refund Processor (Admin-only on Blaze Plan)
 */
exports.processRazorpayRefund = onCall(
  {
    region: 'asia-south1',
    secrets: [RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET],
  },
  async (request) => {
    if (!request.auth || !request.auth.uid) {
      throw new HttpsError('unauthenticated', 'Authentication required.');
    }

    const callerEmail = String(request.auth.token.email || '').toLowerCase();
    const adminSnap = await db.collection('admins').doc(request.auth.uid).get();
    const isAdmin =
      (callerEmail === 'sabreensheikh545@gmail.com' && request.auth.token.email_verified === true) ||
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

    const razorpay = getRazorpayClient();
    const refundPayload = {
      notes: { reason: notes, processedBy: callerEmail || request.auth.uid },
    };
    if (amountInRupees && Number.isFinite(amountInRupees) && amountInRupees > 0) {
      refundPayload.amount = Math.round(amountInRupees * 100);
    }

    const refund = await razorpay.payments.refund(paymentId, refundPayload);
    const nowIso = new Date().toISOString();

    await db.collection('payments').doc(paymentId).set(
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
