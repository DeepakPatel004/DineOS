import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  requireOutletAccess,
  requireRole,
} from '../../common/auth/authMiddleware.js';
import { validate } from '../../common/middleware/validate.js';
import { createInventoryController } from './inventory.controller.js';
import { createInventoryRepo } from './inventory.repo.js';
import { createInventoryService } from './inventory.service.js';

const boolQuerySchema = z
  .enum(['true', 'false'])
  .optional()
  .transform((v) => v === 'true');

const baseUnitSchema = z.enum(['g', 'ml', 'piece']);

const listStockQuerySchema = z.object({
  outletId: z.string().uuid().optional(),
  onlyLowStock: boolQuerySchema,
  search: z.string().trim().max(100).optional(),
});

const lowStockQuerySchema = z.object({
  outletId: z.string().uuid().optional(),
});

const listIngredientsQuerySchema = z.object({
  includeInactive: boolQuerySchema,
  search: z.string().trim().max(100).optional(),
});

const createIngredientSchema = z.object({
  name: z.string().trim().min(1).max(120),
  baseUnit: baseUnitSchema,
  lowStockThreshold: z.coerce.number().min(0).max(1_000_000).default(0),
  isActive: z.boolean().default(true),
  openingBalances: z
    .array(
      z.object({
        outletId: z.string().uuid(),
        quantity: z.coerce.number().min(0).max(10_000_000),
      })
    )
    .default([]),
});

const ingredientIdParamsSchema = z.object({
  id: z.string().uuid(),
});

const updateIngredientSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    baseUnit: baseUnitSchema.optional(),
    lowStockThreshold: z.coerce.number().min(0).max(1_000_000).nullable().optional(),
    outletId: z.string().uuid().optional(),
    preserveOutletOverrides: z.boolean().optional(),
    outletThresholds: z
      .array(
        z.object({
          outletId: z.string().uuid(),
          lowStockThreshold: z.coerce.number().min(0).max(1_000_000).nullable(),
        })
      )
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided.' })
  .refine((d) => !(d.lowStockThreshold === null && !d.outletId), {
    message: 'Global low-stock threshold cannot be null; provide an outletId to clear a single outlet override.',
    path: ['lowStockThreshold'],
  });

const listLedgerQuerySchema = z.object({
  outletId: z.string().uuid().optional(),
  ingredientId: z.string().uuid().optional(),
  movementType: z
    .enum(['OPENING', 'ADDITION', 'MANUAL_ADJUSTMENT', 'KOT_CONSUMPTION', 'CANCEL_REVERSAL'])
    .optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

const adjustStockSchema = z.object({
  outletId: z.string().uuid(),
  ingredientId: z.string().uuid(),
  movementType: z.enum(['OPENING', 'ADDITION', 'MANUAL_ADJUSTMENT']),
  quantityDelta: z.coerce.number().refine((v) => v !== 0, 'quantityDelta cannot be zero.'),
  reason: z.string().trim().min(2).max(300),
});

const itemIdParamsSchema = z.object({
  itemId: z.string().uuid(),
});

const putRecipeSchema = z.object({
  components: z.array(
    z.object({
      ingredientId: z.string().uuid(),
      quantityPerUnit: z.coerce.number().positive(),
    })
  ),
});

function buildController(dbPool) {
  const repo = createInventoryRepo(dbPool);
  const service = createInventoryService({ inventoryRepo: repo, dbPool });
  return createInventoryController(service);
}

export function createInventoryRouter({ env, dbPool }) {
  const router = Router();
  const controller = buildController(dbPool);

  router.use(authenticate({ env, dbPool }), requireRole('BRAND_ADMIN'));

  router.get('/', validate({ query: listStockQuerySchema }), controller.listStock);
  router.get('/low-stock', validate({ query: lowStockQuerySchema }), controller.listLowStock);
  router.get('/ingredients', validate({ query: listIngredientsQuerySchema }), controller.listIngredients);
  router.post('/ingredients', validate({ body: createIngredientSchema }), controller.createIngredient);
  router.patch(
    '/ingredients/:id',
    validate({ params: ingredientIdParamsSchema, body: updateIngredientSchema }),
    controller.updateIngredient
  );
  router.get('/ledger', validate({ query: listLedgerQuerySchema }), controller.listLedger);
  router.post('/adjustments', validate({ body: adjustStockSchema }), controller.adjustStock);
  router.get('/recipes', controller.listAllRecipes);
  router.get('/reconciliation', controller.checkReconciliation);

  return router;
}

export function createOutletInventoryRouter({ env, dbPool }) {
  const router = Router({ mergeParams: true });
  const controller = buildController(dbPool);

  router.use(
    authenticate({ env, dbPool }),
    requireRole('BRAND_ADMIN'),
    requireOutletAccess()
  );

  router.get('/', validate({ query: listStockQuerySchema }), controller.listStock);
  router.get('/low-stock', controller.listLowStock);
  router.get('/ledger', validate({ query: listLedgerQuerySchema }), controller.listLedger);

  return router;
}

export function createRecipeRouter({ env, dbPool }) {
  const router = Router({ mergeParams: true });
  const controller = buildController(dbPool);

  router.use(authenticate({ env, dbPool }), requireRole('BRAND_ADMIN'));

  router.get('/', validate({ params: itemIdParamsSchema }), controller.getItemRecipe);
  router.put(
    '/',
    validate({ params: itemIdParamsSchema, body: putRecipeSchema }),
    controller.putItemRecipe
  );

  return router;
}
