import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../common/auth/authMiddleware.js';
import { createRateLimiter } from '../../common/middleware/rateLimit.js';
import { validate } from '../../common/middleware/validate.js';
import { createAuthController } from './auth.controller.js';
import { createAuthRepo } from './auth.repo.js';
import { createAuthService } from './auth.service.js';

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const pinRegex = /^\d{4}$/;

const verifyPinSchema = z.object({
  pin: z.string().regex(pinRegex, 'PIN must be exactly 4 digits'),
});

const updatePinSchema = z.object({
  currentPin: z.string().regex(pinRegex, 'Current PIN must be 4 digits').optional(),
  newPin: z.string().regex(pinRegex, 'New PIN must be exactly 4 digits'),
});

const impersonateSchema = z.object({
  userId: z.string().uuid(),
});

export function createAuthRouter({ env, dbPool }) {
  const router = Router();
  const authRepo = createAuthRepo(dbPool);
  const authService = createAuthService({ authRepo, env });
  const controller = createAuthController(authService);
  const requireAuth = authenticate({ env, dbPool });
  const authRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 100,
    keyPrefix: 'auth',
    enabled: !env?.isTest,
  });

  router.post('/login', authRateLimit, validate({ body: loginSchema }), controller.login);
  router.post('/logout', requireAuth, controller.logout);
  router.get('/me', requireAuth, controller.me);
  router.get('/test-accounts', requireAuth, controller.listTestAccounts);
  router.post('/impersonate', requireAuth, validate({ body: impersonateSchema }), controller.impersonate);
  router.post('/verify-pin', authRateLimit, requireAuth, validate({ body: verifyPinSchema }), controller.verifyPin);
  router.patch('/pin', requireAuth, validate({ body: updatePinSchema }), controller.updatePin);

  return router;
}
