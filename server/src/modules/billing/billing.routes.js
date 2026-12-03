import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  requireOutletAccess,
  requireRole,
} from '../../common/auth/authMiddleware.js';
import { validate } from '../../common/middleware/validate.js';
import { createBillingController } from './billing.controller.js';
import { createBillingRepo } from './billing.repo.js';
import { createBillingService } from './billing.service.js';
import { createRazorpayClient } from './razorpay.client.js';

const orderIdParamsSchema = z.object({
  orderId: z.string().uuid(),
});

const discountBodySchema = z.object({
  discountType: z.enum(['NONE', 'FIXED', 'PERCENT', 'PERCENTAGE']).nullable(),
  discountValue: z.coerce.number().min(0).nullable().optional(),
});

const optionalBillBodySchema = z
  .object({
    discountType: z.enum(['NONE', 'FIXED', 'PERCENT', 'PERCENTAGE']).nullable().optional(),
    discountValue: z.coerce.number().min(0).nullable().optional(),
  })
  .optional();

const recordPaymentBodySchema = z.object({
  method: z.enum(['CASH', 'UPI', 'CARD']),
  amount: z.coerce.number().positive(),
  reference: z.string().trim().max(120).nullable().optional(),
});

const createRazorpayOrderBodySchema = z
  .object({
    method: z.enum(['UPI', 'CARD']).default('UPI'),
    amount: z.coerce.number().positive().optional(),
  })
  .optional();

const verifyRazorpayBodySchema = z.preprocess(
  (raw) => {
    if (!raw || typeof raw !== 'object') return raw;
    return {
      razorpayOrderId: raw.razorpayOrderId ?? raw.razorpay_order_id,
      razorpayPaymentId: raw.razorpayPaymentId ?? raw.razorpay_payment_id,
      razorpaySignature: raw.razorpaySignature ?? raw.razorpay_signature,
      method: raw.method,
    };
  },
  z.object({
    razorpayOrderId: z.string().trim().min(1),
    razorpayPaymentId: z.string().trim().min(1),
    razorpaySignature: z.string().trim().min(1),
    method: z.enum(['UPI', 'CARD']).optional(),
  })
);

const listPaymentsQuerySchema = z.object({
  outletId: z.string().uuid().optional(),
  orderId: z.string().uuid().optional(),
  method: z.enum(['CASH', 'UPI', 'CARD']).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(250).default(100),
});

function buildController({ env, dbPool, razorpayClient }) {
  const repo = createBillingRepo(dbPool);
  const gwClient = razorpayClient || createRazorpayClient({ env });
  const service = createBillingService({
    billingRepo: repo,
    dbPool,
    razorpayClient: gwClient,
  });
  return createBillingController(service);
}

export function createOrderBillingRouter({ env, dbPool, razorpayClient } = {}) {
  const router = Router();
  const controller = buildController({ env, dbPool, razorpayClient });

  router.use(
    authenticate({ env, dbPool }),
    requireRole('BRAND_ADMIN', 'OUTLET_STAFF')
  );

  router.get('/:orderId/bill', validate({ params: orderIdParamsSchema }), controller.getBill);
  router.post(
    '/:orderId/bill',
    validate({ params: orderIdParamsSchema, body: optionalBillBodySchema }),
    controller.generateBill
  );

  router.patch(
    '/:orderId/discount',
    requireRole('BRAND_ADMIN'),
    validate({ params: orderIdParamsSchema, body: discountBodySchema }),
    controller.applyDiscount
  );
  router.post(
    '/:orderId/discount',
    requireRole('BRAND_ADMIN'),
    validate({ params: orderIdParamsSchema, body: discountBodySchema }),
    controller.applyDiscount
  );

  router.post(
    '/:orderId/payments',
    validate({ params: orderIdParamsSchema, body: recordPaymentBodySchema }),
    controller.recordPayment
  );
  router.post(
    '/:orderId/payments/razorpay/order',
    validate({ params: orderIdParamsSchema, body: createRazorpayOrderBodySchema }),
    controller.createRazorpayOrder
  );
  router.post(
    '/:orderId/payments/razorpay/verify',
    validate({ params: orderIdParamsSchema, body: verifyRazorpayBodySchema }),
    controller.verifyRazorpayPayment
  );

  router.post('/:orderId/close', validate({ params: orderIdParamsSchema }), controller.closeOrder);

  return router;
}

export function createOutletPaymentsRouter({ env, dbPool, razorpayClient } = {}) {
  const router = Router({ mergeParams: true });
  const controller = buildController({ env, dbPool, razorpayClient });

  router.use(
    authenticate({ env, dbPool }),
    requireRole('BRAND_ADMIN', 'OUTLET_STAFF'),
    requireOutletAccess()
  );

  router.get('/', validate({ query: listPaymentsQuerySchema }), controller.listPayments);
  return router;
}

export function createPaymentsRouter({ env, dbPool, razorpayClient } = {}) {
  const router = Router();
  const controller = buildController({ env, dbPool, razorpayClient });

  // Signed webhook endpoint verified with RAZORPAY_WEBHOOK_SECRET HMAC-SHA256
  router.post('/razorpay/webhook', controller.handleRazorpayWebhook);

  router.get(
    '/',
    authenticate({ env, dbPool }),
    requireRole('BRAND_ADMIN', 'OUTLET_STAFF'),
    validate({ query: listPaymentsQuerySchema }),
    controller.listPayments
  );

  return router;
}
