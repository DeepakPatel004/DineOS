import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  requireOutletAccess,
  requireRole,
} from '../../common/auth/authMiddleware.js';
import { validate } from '../../common/middleware/validate.js';
import { createOrdersController } from './orders.controller.js';
import { createOrdersRepo } from './orders.repo.js';
import { createOrdersService } from './orders.service.js';

const boolQuerySchema = z
  .enum(['true', 'false'])
  .optional()
  .transform((v) => v === 'true');

const listOrdersQuerySchema = z.object({
  outletId: z.string().uuid().optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'READY_FOR_BILLING', 'CLOSED', 'CANCELLED']).optional(),
  orderType: z.enum(['DINE_IN', 'TAKEAWAY']).optional(),
  activeOnly: boolQuerySchema,
});

const orderIdParamsSchema = z.object({
  orderId: z.string().uuid(),
});

const orderLineParamsSchema = z.object({
  orderId: z.string().uuid(),
  itemId: z.string().uuid(),
});

const initialItemSchema = z.object({
  menuItemId: z.string().uuid(),
  quantity: z.coerce.number().int().positive(),
  notes: z.string().trim().max(300).default(''),
});

// Support snake_case aliases from frontend Floor API as well as camelCase
const normalizeOrderCreate = z.preprocess((raw) => {
  if (!raw || typeof raw !== 'object') return raw;
  return {
    outletId: raw.outletId ?? raw.outlet_id,
    orderType: raw.orderType ?? raw.order_type,
    tableId: raw.tableId ?? raw.table_id,
    guestCount: raw.guestCount ?? raw.guest_count,
    customerLabel: raw.customerLabel ?? raw.customer_label,
    customerPhone: raw.customerPhone ?? raw.phone ?? raw.customer_phone,
    notes: raw.notes,
    items: raw.items,
  };
}, z.object({
  outletId: z.string().uuid().optional(),
  orderType: z.enum(['DINE_IN', 'TAKEAWAY']),
  tableId: z.string().uuid().nullable().optional(),
  guestCount: z.coerce.number().int().min(1).max(50).default(1),
  customerLabel: z.string().trim().max(120).optional(),
  customerPhone: z.string().trim().max(30).optional(),
  notes: z.string().trim().max(500).default(''),
  items: z.array(initialItemSchema).optional(),
}));

const updateOrderSchema = z
  .object({
    status: z.enum(['CANCELLED']).optional(),
    guestCount: z.coerce.number().int().min(1).max(50).optional(),
    customerLabel: z.string().trim().max(120).nullable().optional(),
    customerPhone: z.string().trim().max(30).nullable().optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided.' });

const addItemSchema = z.object({
  menuItemId: z.string().uuid(),
  quantity: z.coerce.number().int().positive(),
  notes: z.string().trim().max(300).default(''),
  enforceStockCheck: z.boolean().optional(),
});

const updateItemSchema = z
  .object({
    quantity: z.coerce.number().int().positive().optional(),
    notes: z.string().trim().max(300).optional(),
    enforceStockCheck: z.boolean().optional(),
  })
  .refine((d) => d.quantity !== undefined || d.notes !== undefined, {
    message: 'At least one field must be provided.',
  });

const cancelItemSchema = z.object({
  quantity: z.coerce.number().int().positive(),
  reason: z.string().trim().min(2).max(300),
  kotLineId: z.string().uuid().optional(),
});

function buildController(dbPool) {
  const repo = createOrdersRepo(dbPool);
  const service = createOrdersService({ ordersRepo: repo, dbPool });
  return createOrdersController(service);
}

export function createOrdersRouter({ env, dbPool }) {
  const router = Router();
  const controller = buildController(dbPool);

  router.use(
    authenticate({ env, dbPool }),
    requireRole('BRAND_ADMIN', 'OUTLET_STAFF')
  );

  router.get('/', validate({ query: listOrdersQuerySchema }), controller.listOrders);
  router.post(
    '/',
    validate({
      body: normalizeOrderCreate.refine((d) => Boolean(d.outletId), {
        message: 'outletId is required.',
        path: ['outletId'],
      }),
    }),
    controller.createOrder
  );

  router.get('/:orderId', validate({ params: orderIdParamsSchema }), controller.getOrder);
  router.patch(
    '/:orderId',
    validate({ params: orderIdParamsSchema, body: updateOrderSchema }),
    controller.updateOrder
  );
  router.get('/:orderId/history', validate({ params: orderIdParamsSchema }), controller.getOrderHistory);
  router.delete('/:orderId', validate({ params: orderIdParamsSchema }), controller.cancelEmptyOrder);

  router.post(
    '/:orderId/items',
    validate({ params: orderIdParamsSchema, body: addItemSchema }),
    controller.addItem
  );
  router.patch(
    '/:orderId/items/:itemId',
    validate({ params: orderLineParamsSchema, body: updateItemSchema }),
    controller.updateItem
  );
  router.delete(
    '/:orderId/items',
    validate({ params: orderIdParamsSchema }),
    controller.clearDraftItems
  );
  router.delete(
    '/:orderId/items/:itemId',
    validate({ params: orderLineParamsSchema }),
    controller.removeDraftItem
  );
  router.post(
    '/:orderId/items/:itemId/cancel',
    validate({ params: orderLineParamsSchema, body: cancelItemSchema }),
    controller.cancelSubmittedItem
  );
  router.post(
    '/:orderId/send-to-kitchen',
    validate({ params: orderIdParamsSchema }),
    controller.sendToKitchen
  );

  return router;
}

export function createOutletOrdersRouter({ env, dbPool }) {
  const router = Router({ mergeParams: true });
  const controller = buildController(dbPool);

  router.use(
    authenticate({ env, dbPool }),
    requireRole('BRAND_ADMIN', 'OUTLET_STAFF'),
    requireOutletAccess()
  );

  router.get('/', validate({ query: listOrdersQuerySchema }), controller.listOrders);
  router.post('/', validate({ body: normalizeOrderCreate }), controller.createOrder);

  return router;
}
