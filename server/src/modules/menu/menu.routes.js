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

const discountScopeSchema = z.union([z.literal('ALL'), z.array(z.string().uuid())]);

const createCategorySchema = z.object({
  name: z.string().trim().min(1).max(80),
  displayOrder: z.coerce.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().default(true),
  discountPercent: z.coerce.number().min(0).max(90).default(0),
  discountScope: discountScopeSchema.default('ALL'),
});

const categoryIdParamsSchema = z.object({
  categoryId: z.string().uuid(),
});

const updateCategorySchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    displayOrder: z.coerce.number().int().min(0).max(9999).optional(),
    isActive: z.boolean().optional(),
    discountPercent: z.coerce.number().min(0).max(90).optional(),
    discountScope: discountScopeSchema.optional(),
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
  imageUrl: z.string().trim().max(3_000_000).nullable().optional(),
  isVeg: z.boolean().default(true),
  isActive: z.boolean().default(true),
  discountPercent: z.coerce.number().min(0).max(90).default(0),
  discountScope: discountScopeSchema.default('ALL'),
  availableOutletIds: z.array(z.string().uuid()).default([]),
});

const updateItemSchema = z
  .object({
    categoryId: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    basePrice: z.coerce.number().min(0).max(1_000_000).optional(),
    taxRate: z.coerce.number().min(0).max(100).optional(),
    imageUrl: z.string().trim().max(3_000_000).nullable().optional(),
    isVeg: z.boolean().optional(),
    isActive: z.boolean().optional(),
    discountPercent: z.coerce.number().min(0).max(90).optional(),
    discountScope: discountScopeSchema.optional(),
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
  imageUrl: z.string().trim().max(3_000_000).nullable().optional(),
  imageDataUrl: z.string().trim().max(3_000_000).optional(),
  fileName: z.string().trim().max(120).optional(),
  binaryUpload: z.boolean().optional(),
});

const uploadSignatureSchema = z
  .object({
    fileName: z.string().trim().max(120).optional(),
  })
  .optional();

const uploadImageSchema = z.object({
  imageDataUrl: z.string().trim().min(10).max(3_000_000),
  fileName: z.string().trim().max(120).optional(),
});

const outletMenuQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  onlyOrderable: boolQuerySchema,
});

function buildMenuController({ env, dbPool, imageStorage }) {
  const repo = createMenuRepo(dbPool);
  const resolvedStorage = imageStorage || createImageStorageProvider({ cloudinary: env?.cloudinary });
  const service = createMenuService({ menuRepo: repo, dbPool, imageStorage: resolvedStorage });
  return createMenuController(service);
}

export function createMenuRouter({ env, dbPool, imageStorage } = {}) {
  const router = Router();
  const controller = buildMenuController({ env, dbPool, imageStorage });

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
  router.delete(
    '/categories/:categoryId',
    requireRole('BRAND_ADMIN'),
    validate({ params: categoryIdParamsSchema }),
    controller.deleteCategory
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
    '/images/signature',
    requireRole('BRAND_ADMIN'),
    validate({ body: uploadSignatureSchema }),
    controller.getImageUploadSignature
  );
  router.post(
    '/images/upload',
    requireRole('BRAND_ADMIN'),
    validate({ body: uploadImageSchema }),
    controller.uploadDishImage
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

export function createOutletMenuRouter({ env, dbPool, imageStorage } = {}) {
  const router = Router({ mergeParams: true });
  const controller = buildMenuController({ env, dbPool, imageStorage });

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
