import { sendSuccess } from '../../common/http/response.js';

export function createBillingController(billingService) {
  return {
    async getBill(req, res, next) {
      try {
        const bill = await billingService.getBill({
          actor: req.user,
          orderId: req.params.orderId,
        });
        sendSuccess(res, { bill });
      } catch (err) {
        next(err);
      }
    },

    async generateBill(req, res, next) {
      try {
        const bill = await billingService.generateBill({
          actor: req.user,
          orderId: req.params.orderId,
          input: req.body || {},
        });
        sendSuccess(res, { bill });
      } catch (err) {
        next(err);
      }
    },

    async applyDiscount(req, res, next) {
      try {
        const bill = await billingService.applyDiscount({
          actor: req.user,
          orderId: req.params.orderId,
          input: req.body,
        });
        sendSuccess(res, { bill });
      } catch (err) {
        next(err);
      }
    },

    async recordPayment(req, res, next) {
      try {
        const idempotencyKey = req.get('Idempotency-Key')?.trim() || null;
        const result = await billingService.recordManualPayment({
          actor: req.user,
          orderId: req.params.orderId,
          input: req.body,
          idempotencyKey,
        });
        sendSuccess(res, result.data, result.statusCode);
      } catch (err) {
        next(err);
      }
    },

    async createRazorpayOrder(req, res, next) {
      try {
        const data = await billingService.createRazorpayOrder({
          actor: req.user,
          orderId: req.params.orderId,
          input: req.body || {},
        });
        sendSuccess(res, data, 201);
      } catch (err) {
        next(err);
      }
    },

    async verifyRazorpayPayment(req, res, next) {
      try {
        const data = await billingService.verifyRazorpayPayment({
          actor: req.user,
          orderId: req.params.orderId,
          input: req.body,
        });
        sendSuccess(res, data);
      } catch (err) {
        next(err);
      }
    },

    async closeOrder(req, res, next) {
      try {
        const data = await billingService.closeOrder({
          actor: req.user,
          orderId: req.params.orderId,
        });
        sendSuccess(res, data);
      } catch (err) {
        next(err);
      }
    },

    async listPayments(req, res, next) {
      try {
        const payments = await billingService.listPayments({
          actor: req.user,
          outletId: req.params.outletId || null,
          query: req.query,
        });
        sendSuccess(res, { payments });
      } catch (err) {
        next(err);
      }
    },

    async handleRazorpayWebhook(req, res, next) {
      try {
        const signature = req.get('X-Razorpay-Signature') || '';
        const rawBody =
          typeof req.rawBody === 'string' ? req.rawBody : JSON.stringify(req.body || {});
        const result = await billingService.handleRazorpayWebhook({
          rawBody,
          signature,
          payload: req.body,
        });
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  };
}
