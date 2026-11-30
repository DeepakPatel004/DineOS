import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  requireOutletAccess,
  requireRole,
} from '../../common/auth/authMiddleware.js';
import { validate } from '../../common/middleware/validate.js';
import { createOutletsController } from './outlets.controller.js';
import { createOutletsRepo } from './outlets.repo.js';
import { createOutletsService } from './outlets.service.js';

const outletIdParamsSchema = z.object({
  outletId: z.string().uuid(),
});

const createOutletSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(2).max(16),
  city: z.string().trim().max(120).optional(),
  address: z.string().trim().max(300).optional(),
  isActive: z.boolean().default(true),
});

const updateOutletSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    code: z.string().trim().min(2).max(16).optional(),
    city: z.string().trim().max(120).optional(),
    address: z.string().trim().max(300).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided.' });

export function createOutletsRouter({ env, dbPool }) {
  const router = Router();
  const repo = createOutletsRepo(dbPool);
  const service = createOutletsService(repo, dbPool);
  const controller = createOutletsController(service);

  const requireAuth = authenticate({ env, dbPool });

  router.use(requireAuth);

  router.get('/', controller.listOutlets);
  router.post('/', requireRole('BRAND_ADMIN'), validate({ body: createOutletSchema }), controller.createOutlet);
  router.get('/:outletId', requireOutletAccess(), controller.getOutlet);
  router.patch(
    '/:outletId',
    requireRole('BRAND_ADMIN'),
    validate({ params: outletIdParamsSchema, body: updateOutletSchema }),
    controller.updateOutlet
  );
  router.delete(
    '/:outletId',
    requireRole('BRAND_ADMIN'),
    validate({ params: outletIdParamsSchema }),
    controller.deleteOutlet
  );
  router.get(
    '/:outletId/users',
    requireRole('BRAND_ADMIN'),
    requireOutletAccess(),
    controller.listOutletUsers
  );

  return router;
}
