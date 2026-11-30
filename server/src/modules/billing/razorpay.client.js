import crypto from 'node:crypto';
import { AppError } from '../../common/errors/AppError.js';

function timingSafeEqualHex(expectedHex, providedHex) {
  if (typeof expectedHex !== 'string' || typeof providedHex !== 'string') {
    return false;
  }
  const cleanExpected = expectedHex.trim().toLowerCase();
  const cleanProvided = providedHex.trim().toLowerCase();
  if (!cleanExpected || cleanExpected.length !== cleanProvided.length) {
    return false;
  }
  if (!/^[0-9a-f]+$/.test(cleanExpected) || !/^[0-9a-f]+$/.test(cleanProvided)) {
    return false;
  }
  return crypto.timingSafeEqual(
    Buffer.from(cleanExpected, 'hex'),
    Buffer.from(cleanProvided, 'hex')
  );
}

export function createRazorpayClient({ env, fetchImpl = fetch } = {}) {
  const keyId = env?.razorpayKeyId || null;
  const keySecret = env?.razorpayKeySecret || null;
  const webhookSecret = env?.razorpayWebhookSecret || null;

  return {
    get keyId() {
      return keyId;
    },

    isConfigured() {
      return Boolean(keyId && keySecret);
    },

    isWebhookConfigured() {
      return Boolean(webhookSecret);
    },

    async createOrder({ amountPaise, currency = 'INR', receipt, notes = {} }) {
      if (!keyId || !keySecret) {
        throw new AppError(
          503,
          'PAYMENT_GATEWAY_UNCONFIGURED',
          'Razorpay credentials are not configured on the server.'
        );
      }

      const authHeader = Buffer.from(`${keyId}:${keySecret}`, 'utf8').toString('base64');
      let response;
      try {
        response = await fetchImpl('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: amountPaise,
            currency,
            receipt,
            notes,
          }),
        });
      } catch (err) {
        throw new AppError(
          502,
          'PAYMENT_GATEWAY_UNAVAILABLE',
          'Unable to reach Razorpay Orders API.'
        );
      }

      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.id) {
        const gatewayMessage = body?.error?.description || 'Razorpay order creation failed.';
        throw new AppError(502, 'PAYMENT_GATEWAY_ERROR', gatewayMessage);
      }

      return {
        id: body.id,
        amount: body.amount,
        currency: body.currency || currency,
        receipt: body.receipt || receipt,
        status: body.status || 'created',
      };
    },

    verifyPaymentSignature({ razorpayOrderId, razorpayPaymentId, razorpaySignature }) {
      if (!keySecret) {
        return false;
      }
      const payload = `${razorpayOrderId}|${razorpayPaymentId}`;
      const expected = crypto
        .createHmac('sha256', keySecret)
        .update(payload, 'utf8')
        .digest('hex');
      return timingSafeEqualHex(expected, razorpaySignature);
    },

    verifyWebhookSignature({ rawBody, signature }) {
      if (!webhookSecret || !rawBody || !signature) {
        return false;
      }
      const expected = crypto
        .createHmac('sha256', webhookSecret)
        .update(rawBody, 'utf8')
        .digest('hex');
      return timingSafeEqualHex(expected, signature);
    },
  };
}
