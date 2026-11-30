import { Router } from 'express';
import {
  authenticate,
  requireOutletAccess,
  requireRole,
} from '../../common/auth/authMiddleware.js';
import { createOutletsController } from './outlets.controller.js';
import { createOutletsRepo } from './outlets.repo.js';
import { createOutletsService } from './outlets.service.js';

export function createOutletsRouter({ env, dbPool }) {
  const router = Router();
  const repo = createOutletsRepo(dbPool);
  const service = createOutletsService(repo);
  const controller = createOutletsController(service);

  const requireAuth = authenticate({ env, dbPool });

  router.use(requireAuth);

  router.get('/', controller.listOutlets);
  router.get('/:outletId', requireOutletAccess(), controller.getOutlet);
  router.get(
    '/:outletId/users',
    requireRole('BRAND_ADMIN'),
    requireOutletAccess(),
    controller.listOutletUsers
  );

  return router;
}
