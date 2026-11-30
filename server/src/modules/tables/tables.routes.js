import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  requireOutletAccess,
  requireRole,
} from '../../common/auth/authMiddleware.js';
import { validate } from '../../common/middleware/validate.js';
import { createTablesController } from './tables.controller.js';
import { createTablesRepo } from './tables.repo.js';
import { createTablesService } from './tables.service.js';

const boolQuerySchema = z
  .enum(['true', 'false'])
  .optional()
  .transform((v) => v === 'true');

const listTablesQuerySchema = z.object({
  floorName: z.string().trim().max(80).optional(),
  includeInactive: boolQuerySchema,
});

const floorTablesParamsSchema = z.object({
  outletId: z.string().uuid(),
  floorId: z.string().trim().min(1).max(80),
});

const tableActiveOrderParamsSchema = z.object({
  outletId: z.string().uuid(),
  tableId: z.string().uuid(),
});

const tableShapeSchema = z.enum(['round', 'square', 'rectangle', 'booth', 'bar-top']);

const createTableSchema = z.object({
  tableNumber: z.string().trim().min(1).max(20),
  floorName: z.string().trim().min(1).max(80).default('Main Hall'),
  seatingCapacity: z.coerce.number().int().min(1).max(50),
  shape: tableShapeSchema.default('square'),
  posX: z.coerce.number().int().min(0).max(1400).optional(),
  posY: z.coerce.number().int().min(0).max(900).optional(),
  width: z.coerce.number().int().min(40).max(400).optional(),
  height: z.coerce.number().int().min(40).max(400).optional(),
  isActive: z.boolean().default(true),
});

const tableIdParamsSchema = z.object({
  tableId: z.string().uuid(),
});

const updateTableSchema = z
  .object({
    tableNumber: z.string().trim().min(1).max(20).optional(),
    floorName: z.string().trim().min(1).max(80).optional(),
    seatingCapacity: z.coerce.number().int().min(1).max(50).optional(),
    shape: tableShapeSchema.optional(),
    posX: z.coerce.number().int().min(0).max(1400).optional(),
    posY: z.coerce.number().int().min(0).max(900).optional(),
    width: z.coerce.number().int().min(40).max(400).optional(),
    height: z.coerce.number().int().min(40).max(400).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided.' });

function buildTablesController(dbPool) {
  const repo = createTablesRepo(dbPool);
  const service = createTablesService({ tablesRepo: repo, dbPool });
  return createTablesController(service);
}

export function createOutletTablesRouter({ env, dbPool }) {
  const router = Router({ mergeParams: true });
  const controller = buildTablesController(dbPool);

  router.use(
    authenticate({ env, dbPool }),
    requireRole('BRAND_ADMIN', 'OUTLET_STAFF'),
    requireOutletAccess()
  );

  router.get('/floors', controller.listFloors);
  router.patch(
    '/floors/:floorId',
    requireRole('BRAND_ADMIN'),
    validate({
      params: floorTablesParamsSchema,
      body: z.object({ name: z.string().trim().min(1).max(80) }),
    }),
    controller.renameFloor
  );
  router.delete(
    '/floors/:floorId',
    requireRole('BRAND_ADMIN'),
    validate({ params: floorTablesParamsSchema }),
    controller.deleteFloor
  );
  router.get(
    '/floors/:floorId/tables',
    validate({ params: floorTablesParamsSchema, query: listTablesQuerySchema }),
    controller.listTables
  );
  router.get('/tables', validate({ query: listTablesQuerySchema }), controller.listTables);
  router.get(
    '/tables/:tableId/active-order',
    validate({ params: tableActiveOrderParamsSchema }),
    controller.getTableActiveOrder
  );
  router.post(
    '/tables',
    requireRole('BRAND_ADMIN'),
    validate({ body: createTableSchema }),
    controller.createTable
  );

  return router;
}

export function createTablesRouter({ env, dbPool }) {
  const router = Router();
  const controller = buildTablesController(dbPool);

  router.use(authenticate({ env, dbPool }), requireRole('BRAND_ADMIN'));

  router.patch(
    '/:tableId',
    validate({ params: tableIdParamsSchema, body: updateTableSchema }),
    controller.updateTable
  );
  router.delete(
    '/:tableId',
    validate({ params: tableIdParamsSchema }),
    controller.deleteTable
  );

  return router;
}
