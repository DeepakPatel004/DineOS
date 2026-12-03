import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../common/auth/authMiddleware.js';
import { validate } from '../../common/middleware/validate.js';
import { createDashboardController } from './dashboard.controller.js';
import { createDashboardRepo } from './dashboard.repo.js';
import { createDashboardService } from './dashboard.service.js';

const outletScopeSchema = z.union([z.literal('ALL'), z.string().uuid()]).optional();

const metricsQuerySchema = z.object({
  outletId: outletScopeSchema,
  range: z.enum(['TODAY', 'YESTERDAY', 'LAST_7_DAYS', 'ALL']).default('TODAY'),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

const topItemsQuerySchema = z.object({
  outletId: outletScopeSchema,
  range: z.enum(['TODAY', 'YESTERDAY', 'LAST_7_DAYS', 'ALL']).default('TODAY'),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

function buildController(dbPool) {
  const repo = createDashboardRepo(dbPool);
  const service = createDashboardService({ dashboardRepo: repo, dbPool });
  return createDashboardController(service);
}

export function createDashboardRouter({ env, dbPool }) {
  const router = Router();
  const controller = buildController(dbPool);

  router.use(authenticate({ env, dbPool }), requireRole('BRAND_ADMIN'));

  router.get('/metrics', validate({ query: metricsQuerySchema }), controller.getMetrics);
  router.get('/summary', validate({ query: metricsQuerySchema }), controller.getMetrics);
  router.get('/top-items', validate({ query: topItemsQuerySchema }), controller.getTopItems);
  router.get('/staff-performance', validate({ query: metricsQuerySchema }), controller.getStaffPerformance);
  router.get('/reconciliation', controller.getReconciliation);

  return router;
}
