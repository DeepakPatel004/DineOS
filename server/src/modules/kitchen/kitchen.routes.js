import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  requireOutletAccess,
  requireRole,
} from '../../common/auth/authMiddleware.js';
import { validate } from '../../common/middleware/validate.js';
import { createKitchenController } from './kitchen.controller.js';
import { createKitchenRepo } from './kitchen.repo.js';
import { createKitchenService } from './kitchen.service.js';

const boolQueryDefaultTrue = z
  .enum(['true', 'false'])
  .optional()
  .transform((v) => v !== 'false');

const listTicketsQuerySchema = z.object({
  outletId: z.string().uuid().optional(),
  status: z.enum(['NEW', 'PREPARING', 'READY', 'CANCELLED']).optional(),
  includeCancelled: boolQueryDefaultTrue,
  window: z.enum(['LIVE', 'TODAY', 'LAST_7_DAYS', 'LAST_30_DAYS', 'ALL']).optional(),
});

const pantryQuerySchema = z.object({
  outletId: z.string().uuid().optional(),
});

const ticketIdParamsSchema = z.object({
  ticketId: z.string().uuid(),
});

const updateStatusBodySchema = z.object({
  status: z.enum(['PREPARING', 'READY']),
});

function buildController(dbPool) {
  const repo = createKitchenRepo(dbPool);
  const service = createKitchenService({ kitchenRepo: repo, dbPool });
  return createKitchenController(service);
}

export function createKitchenRouter({ env, dbPool }) {
  const router = Router();
  const controller = buildController(dbPool);

  router.use(authenticate({ env, dbPool }));

  router.get(
    '/tickets',
    requireRole('BRAND_ADMIN', 'KITCHEN_STAFF', 'OUTLET_STAFF'),
    validate({ query: listTicketsQuerySchema }),
    controller.listTickets
  );
  router.get(
    '/pantry',
    requireRole('BRAND_ADMIN', 'KITCHEN_STAFF', 'OUTLET_STAFF'),
    validate({ query: pantryQuerySchema }),
    controller.getPantry
  );
  router.get(
    '/tickets/:ticketId',
    requireRole('BRAND_ADMIN', 'KITCHEN_STAFF', 'OUTLET_STAFF'),
    validate({ params: ticketIdParamsSchema }),
    controller.getTicket
  );
  router.patch(
    '/tickets/:ticketId/status',
    requireRole('BRAND_ADMIN', 'KITCHEN_STAFF'),
    validate({ params: ticketIdParamsSchema, body: updateStatusBodySchema }),
    controller.updateTicketStatus
  );

  return router;
}

export function createOutletKitchenRouter({ env, dbPool }) {
  const router = Router({ mergeParams: true });
  const controller = buildController(dbPool);

  router.use(
    authenticate({ env, dbPool }),
    requireRole('BRAND_ADMIN', 'KITCHEN_STAFF', 'OUTLET_STAFF'),
    requireOutletAccess()
  );

  router.get('/tickets', validate({ query: listTicketsQuerySchema }), controller.listTickets);
  router.get('/pantry', controller.getPantry);

  return router;
}
