import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { errorHandler, notFoundHandler } from './common/errors/errorHandler.js';
import { requestLogger } from './common/middleware/requestLogger.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import {
  createOrderBillingRouter,
  createOutletPaymentsRouter,
  createPaymentsRouter,
} from './modules/billing/billing.routes.js';
import { createDashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { createHealthRouter } from './modules/health/health.routes.js';
import {
  createInventoryRouter,
  createOutletInventoryRouter,
  createRecipeRouter,
} from './modules/inventory/inventory.routes.js';
import { createKitchenRouter, createOutletKitchenRouter } from './modules/kitchen/kitchen.routes.js';
import { createMenuRouter, createOutletMenuRouter } from './modules/menu/menu.routes.js';
import { createOrdersRouter, createOutletOrdersRouter } from './modules/orders/orders.routes.js';
import { createOutletsRouter } from './modules/outlets/outlets.routes.js';
import { createOutletTablesRouter, createTablesRouter } from './modules/tables/tables.routes.js';
import { createAuditLogsRouter, createUsersRouter } from './modules/users/users.routes.js';

export function createApp({ env, dbPool, healthChecker, razorpayClient, imageStorage } = {}) {
  const app = express();
  const activeEnv = env || { nodeEnv: 'development' };

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: activeEnv.corsOrigin
        ? activeEnv.corsOrigin.split(',').map((origin) => origin.trim())
        : true,
      credentials: true,
    })
  );
  app.use('/api/menu/images/upload', express.json({ limit: '4mb' }));
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        if (req.originalUrl && req.originalUrl.startsWith('/api/payments/razorpay/webhook')) {
          req.rawBody = buf.toString('utf8');
        }
      },
    })
  );

  if (!activeEnv.isTest) {
    app.use(requestLogger);
  }

  app.use(
    '/api/health',
    createHealthRouter({
      dbPool,
      env: activeEnv,
      healthChecker,
    })
  );

  if (dbPool) {
    app.use('/api/auth', createAuthRouter({ env: activeEnv, dbPool }));
    app.use('/api/outlets', createOutletsRouter({ env: activeEnv, dbPool }));
    app.use('/api/outlets/:outletId/menu', createOutletMenuRouter({ env: activeEnv, dbPool, imageStorage }));
    app.use('/api/outlets/:outletId/orders', createOutletOrdersRouter({ env: activeEnv, dbPool }));
    app.use('/api/outlets/:outletId/kitchen', createOutletKitchenRouter({ env: activeEnv, dbPool }));
    app.use('/api/outlets/:outletId/inventory', createOutletInventoryRouter({ env: activeEnv, dbPool }));
    app.use('/api/outlets/:outletId/payments', createOutletPaymentsRouter({ env: activeEnv, dbPool, razorpayClient }));
    app.use('/api/outlets/:outletId', createOutletTablesRouter({ env: activeEnv, dbPool }));
    app.use('/api/menu/items/:itemId/recipe', createRecipeRouter({ env: activeEnv, dbPool }));
    app.use('/api/menu', createMenuRouter({ env: activeEnv, dbPool, imageStorage }));
    app.use('/api/inventory', createInventoryRouter({ env: activeEnv, dbPool }));
    app.use('/api/orders', createOrdersRouter({ env: activeEnv, dbPool }));
    app.use('/api/orders', createOrderBillingRouter({ env: activeEnv, dbPool, razorpayClient }));
    app.use('/api/payments', createPaymentsRouter({ env: activeEnv, dbPool, razorpayClient }));
    app.use('/api/kitchen', createKitchenRouter({ env: activeEnv, dbPool }));
    app.use('/api/tables', createTablesRouter({ env: activeEnv, dbPool }));
    app.use('/api/users', createUsersRouter({ env: activeEnv, dbPool }));
    app.use('/api/audit-logs', createAuditLogsRouter({ env: activeEnv, dbPool }));
    app.use('/api/dashboard', createDashboardRouter({ env: activeEnv, dbPool }));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
