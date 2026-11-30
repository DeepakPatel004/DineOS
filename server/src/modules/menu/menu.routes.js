import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  requireOutletAccess,
  requireRole,
} from '../../common/auth/authMiddleware.js';
import { validate } from '../../common/middleware/validate.js';
import { createImageStorageProvider } from '../../common/storage/imageStorage.js';
import { createMenuController } from './menu.controller.js';
import { createMenuRepo } from './menu.repo.js';
import { createMenuService } from './menu.service.js';

const boolQuerySchema = z
  .enum(['true', 'false'])
  .optional()
  .transform((v) => v === 'true');

const listCategoriesQuerySchema = z.object({
  includeInactive: boolQuerySchema,
});

const createCategorySchema = z.object({
  name: z.string().trim().min(1).max(80),
  displayOrder: z.coerce.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().default(true),
});

const categoryIdParamsSchema = z.object({
  categoryId: z.string().uuid(),
});

const updateCategorySchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    displayOrder: z.coerce.number().int().min(0).max(9999).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided.' });

const listItemsQuerySchema = z.object({
  outletId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
  onlyOrderable: boolQuerySchema,
  includeInactive: boolQuerySchema,
});

const itemIdParamsSchema = z.object({
  itemId: z.string().uuid(),
});

const getItemQuerySchema = z.object({
  outletId: z.string().uuid().optional(),
});

const createItemSchema = z.object({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).default(''),
  basePrice: z.coerce.number().min(0).max(1_000_000),
  taxRate: z.coerce.number().min(0).max(100),
  imageUrl: z.string().trim().max(1000).nullable().optional(),
  isVeg: z.boolean().default(true),
  isActive: z.boolean().default(true),
  availableOutletIds: z.array(z.string().uuid()).default([]),
});

const updateItemSchema = z
  .object({
    categoryId: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    basePrice: z.coerce.number().min(0).max(1_000_000).optional(),
    taxRate: z.coerce.number().min(0).max(100).optional(),
    imageUrl: z.string().trim().max(1000).nullable().optional(),
    isVeg: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided.' });

const availabilitySchema = z.object({
  outletId: z.string().uuid(),
  isAvailable: z.boolean(),
});

const outletAvailabilityParamsSchema = z.object({
  outletId: z.string().uuid(),
  itemId: z.string().uuid(),
});

const outletAvailabilityBodySchema = z.object({
  isAvailable: z.boolean(),
});

const imageUpdateSchema = z.object({
  imageUrl: z.string().trim().max(1000).nullable().optional(),
  binaryUpload: z.boolean().optional(),
});

const outletMenuQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  onlyOrderable: boolQuerySchema,
});

function buildMenuController(dbPool) {
  const repo = createMenuRepo(dbPool);
  const imageStorage = createImageStorageProvider();
  const service = createMenuService({ menuRepo: repo, dbPool, imageStorage });
  return createMenuController(service);
}

export function createMenuRouter({ env, dbPool }) {
  const router = Router();
  const controller = buildMenuController(dbPool);

  router.use(
    authenticate({ env, dbPool }),
    requireRole('BRAND_ADMIN', 'OUTLET_STAFF')
  );

  // Categories
  router.get('/categories', validate({ query: listCategoriesQuerySchema }), controller.listCategories);
  router.post(
    '/categories',
    requireRole('BRAND_ADMIN'),
    validate({ body: createCategorySchema }),
    controller.createCategory
  );
  router.patch(
    '/categories/:categoryId',
    requireRole('BRAND_ADMIN'),
    validate({ params: categoryIdParamsSchema, body: updateCategorySchema }),
    controller.updateCategory
  );

  // Items
  router.get('/items', validate({ query: listItemsQuerySchema }), controller.listItems);
  router.get(
    '/items/:itemId',
    validate({ params: itemIdParamsSchema, query: getItemQuerySchema }),
    controller.getItem
  );
  router.post(
    '/items',
    requireRole('BRAND_ADMIN'),
    validate({ body: createItemSchema }),
    controller.createItem
  );
  router.patch(
    '/items/:itemId',
    requireRole('BRAND_ADMIN'),
    validate({ params: itemIdParamsSchema, body: updateItemSchema }),
    controller.updateItem
  );
  router.patch(
    '/items/:itemId/availability',
    requireRole('BRAND_ADMIN'),
    validate({ params: itemIdParamsSchema, body: availabilitySchema }),
    controller.setAvailability
  );
  router.post(
    '/items/:itemId/image',
    requireRole('BRAND_ADMIN'),
    validate({ params: itemIdParamsSchema, body: imageUpdateSchema }),
    controller.updateImage
  );
  router.delete(
    '/items/:itemId',
    requireRole('BRAND_ADMIN'),
    validate({ params: itemIdParamsSchema }),
    controller.deactivateItem
  );

  return router;
}

export function createOutletMenuRouter({ env, dbPool }) {
  const router = Router({ mergeParams: true });
  const controller = buildMenuController(dbPool);

  router.use(
    authenticate({ env, dbPool }),
    requireRole('BRAND_ADMIN', 'OUTLET_STAFF'),
    requireOutletAccess()
  );

  router.get('/', validate({ query: outletMenuQuerySchema }), controller.getOutletMenuBundle);
  router.patch(
    '/items/:itemId/availability',
    requireRole('BRAND_ADMIN'),
    validate({ params: outletAvailabilityParamsSchema, body: outletAvailabilityBodySchema }),
    controller.setAvailability
  );

  return router;
}
