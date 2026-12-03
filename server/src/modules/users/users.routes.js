import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../common/auth/authMiddleware.js';
import { validate } from '../../common/middleware/validate.js';
import { createUsersController } from './users.controller.js';
import { createUsersRepo } from './users.repo.js';
import { createUsersService } from './users.service.js';

const assignableRoles = z.enum(['BRAND_ADMIN', 'OUTLET_STAFF', 'KITCHEN_STAFF']);
const pinSchema = z.string().regex(/^\d{4}$/, 'Lock PIN must be 4 digits');

const createUserSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  fullName: z.string().trim().min(2).max(120),
  role: assignableRoles,
  assignedOutletIds: z.array(z.string().uuid()).default([]),
  pin: pinSchema.optional(),
  isActive: z.boolean().default(true),
});

const updateUserParamsSchema = z.object({
  id: z.string().uuid(),
});

const updateUserSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    role: assignableRoles.optional(),
    assignedOutletIds: z.array(z.string().uuid()).optional(),
    password: z.string().min(6).optional(),
    pin: pinSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update.',
  });

const auditQuerySchema = z.object({
  outletId: z.string().uuid().optional(),
  action: z.string().trim().min(1).optional(),
  range: z.enum(['TODAY', 'YESTERDAY', 'LAST_7_DAYS', 'LAST_30_DAYS', 'ALL']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export function createUsersRouter({ env, dbPool }) {
  const router = Router();
  const repo = createUsersRepo(dbPool);
  const service = createUsersService({ usersRepo: repo, dbPool, env });
  const controller = createUsersController(service);

  router.use(authenticate({ env, dbPool }), requireRole('BRAND_ADMIN'));

  router.get('/', controller.listUsers);
  router.post('/', validate({ body: createUserSchema }), controller.createUser);
  router.patch(
    '/:id',
    validate({ params: updateUserParamsSchema, body: updateUserSchema }),
    controller.updateUser
  );
  router.delete(
    '/:id',
    validate({ params: updateUserParamsSchema }),
    controller.deleteUser
  );

  return router;
}

export function createAuditLogsRouter({ env, dbPool }) {
  const router = Router();
  const repo = createUsersRepo(dbPool);
  const service = createUsersService({ usersRepo: repo, dbPool, env });
  const controller = createUsersController(service);

  router.use(authenticate({ env, dbPool }), requireRole('BRAND_ADMIN'));
  router.get('/', validate({ query: auditQuerySchema }), controller.listAuditLogs);

  return router;
}
