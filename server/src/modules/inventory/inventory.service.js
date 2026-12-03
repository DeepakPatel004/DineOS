import { withTransaction } from '../../common/db/pool.js';
import { badRequest, conflict, notFound } from '../../common/errors/AppError.js';
import { toDecimal } from '../../common/money/money.js';

function mapStockRow(row) {
  return {
    outletId: row.outlet_id,
    outletName: row.outlet_name,
    outletCode: row.outlet_code,
    ingredientId: row.ingredient_id,
    ingredientName: row.ingredient_name,
    baseUnit: row.base_unit,
    lowStockThreshold: Number(row.low_stock_threshold),
    balance: Number(row.balance),
    isLowStock: Boolean(row.is_low_stock),
    updatedAt: row.updated_at,
  };
}

function mapIngredient(row) {
  const balances = {};
  for (const [oid, val] of Object.entries(row.outlet_balances || {})) {
    balances[oid] = Number(val);
  }
  const thresholds = {};
  for (const [oid, val] of Object.entries(row.outlet_thresholds || {})) {
    thresholds[oid] = Number(val);
  }
  const overrides = {};
  for (const [oid, val] of Object.entries(row.outlet_threshold_overrides || {})) {
    if (val !== null && val !== undefined) {
      overrides[oid] = Number(val);
    }
  }
  const queued = {};
  for (const [oid, val] of Object.entries(row.outlet_queued || {})) {
    queued[oid] = Number(val);
  }
  return {
    id: row.id,
    brandId: row.brand_id,
    name: row.name,
    baseUnit: row.base_unit,
    lowStockThreshold: Number(row.low_stock_threshold),
    isActive: row.is_active,
    outletBalances: balances,
    outletQueued: queued,
    outletThresholds: thresholds,
    outletThresholdOverrides: overrides,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMovement(row) {
  return {
    id: row.id,
    outletId: row.outlet_id,
    outletName: row.outlet_name,
    outletCode: row.outlet_code,
    ingredientId: row.ingredient_id,
    ingredientName: row.ingredient_name,
    baseUnit: row.base_unit,
    movementType: row.movement_type,
    quantityDelta: Number(row.quantity_delta),
    balanceAfter:
      row.balance_after !== null && row.balance_after !== undefined
        ? Number(row.balance_after)
        : undefined,
    reason: row.reason,
    kotId: row.kot_id,
    kotNumber: row.kot_number,
    cancellationId: row.cancellation_id,
    actorName: row.actor_name,
    createdAt: row.created_at,
  };
}

export function createInventoryService({ inventoryRepo, dbPool }) {
  return {
    async listStock({ actor, query }) {
      if (query.outletId && !actor.accessibleOutletIds.includes(query.outletId)) {
        throw notFound('Outlet not found.');
      }
      const rows = await inventoryRepo.listOutletStock(dbPool, {
        brandId: actor.brandId,
        outletId: query.outletId,
        onlyLowStock: query.onlyLowStock,
        search: query.search,
      });
      return rows.map(mapStockRow);
    },

    async listLowStock({ actor, outletId }) {
      if (outletId && !actor.accessibleOutletIds.includes(outletId)) {
        throw notFound('Outlet not found.');
      }
      const rows = await inventoryRepo.listOutletStock(dbPool, {
        brandId: actor.brandId,
        outletId,
        onlyLowStock: true,
      });
      return rows.map(mapStockRow);
    },

    async listIngredients({ actor, query }) {
      const rows = await inventoryRepo.listIngredients(dbPool, {
        brandId: actor.brandId,
        includeInactive: query.includeInactive,
        search: query.search,
      });
      return rows.map(mapIngredient);
    },

    async createIngredient({ actor, input }) {
      return withTransaction(dbPool, async (client) => {
        const allOutletIds = await inventoryRepo.listAllActiveBrandOutlets(client, actor.brandId);
        const openingList = input.openingBalances || [];
        const uniqueOutletIds = [...new Set(openingList.map((b) => b.outletId))];

        if (uniqueOutletIds.length !== openingList.length) {
          throw badRequest('DUPLICATE_OUTLET', 'Duplicate outletId in openingBalances.');
        }

        if (uniqueOutletIds.length > 0) {
          const valid = await inventoryRepo.findActiveOutletsInBrand(
            client,
            actor.brandId,
            uniqueOutletIds
          );
          if (valid.length !== uniqueOutletIds.length) {
            throw notFound('One or more specified outlets were not found.');
          }
        }

        let ingredientId;
        try {
          ingredientId = await inventoryRepo.insertIngredient(client, {
            brandId: actor.brandId,
            name: input.name,
            baseUnit: input.baseUnit,
            lowStockThreshold: input.lowStockThreshold.toFixed(3),
            isActive: input.isActive,
          });
        } catch (err) {
          if (err.code === '23505') {
            throw conflict('INGREDIENT_EXISTS', 'An ingredient with this name already exists.');
          }
          throw err;
        }

        await inventoryRepo.ensureZeroBalanceRows(client, ingredientId, allOutletIds);

        for (const entry of openingList) {
          if (entry.quantity > 0) {
            await inventoryRepo.insertMovement(client, {
              outletId: entry.outletId,
              ingredientId,
              movementType: 'OPENING',
              quantityDelta: entry.quantity.toFixed(3),
              reason: 'Initial opening stock',
              createdBy: actor.id,
            });
          }
        }

        await inventoryRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'INGREDIENT_CREATED',
          entityType: 'ingredient',
          entityId: ingredientId,
          metadata: { name: input.name, baseUnit: input.baseUnit },
        });

        const created = await inventoryRepo.findIngredientByIdInBrand(
          client,
          ingredientId,
          actor.brandId
        );
        return mapIngredient(created);
      });
    },

    async updateIngredient({ actor, ingredientId, input }) {
      return withTransaction(dbPool, async (client) => {
        const existing = await inventoryRepo.findIngredientByIdInBrand(
          client,
          ingredientId,
          actor.brandId
        );
        if (!existing) {
          throw notFound('Ingredient not found.');
        }

        if (input.outletId) {
          const valid = await inventoryRepo.findActiveOutletsInBrand(
            client,
            actor.brandId,
            [input.outletId]
          );
          if (valid.length === 0) {
            throw notFound('Outlet not found.');
          }
        }

        const isOutletScopedThreshold =
          Boolean(input.outletId) && input.lowStockThreshold !== undefined;

        if (input.isActive === false) {
          const recipeUsage = await inventoryRepo.findIngredientRecipeUsage(client, ingredientId);
          if (recipeUsage.length > 0) {
            const dishSample = recipeUsage.slice(0, 3).map((d) => d.name).join(', ');
            const suffix = recipeUsage.length > 3 ? ` (+${recipeUsage.length - 3} more)` : '';
            throw conflict(
              'INGREDIENT_IN_RECIPE',
              `Remove ${existing.name} from dish recipes (${dishSample}${suffix}) before deactivating it.`
            );
          }
        }

        if (input.baseUnit && input.baseUnit !== existing.base_unit) {
          const [recipeUsage, hasMovements] = await Promise.all([
            inventoryRepo.findIngredientRecipeUsage(client, ingredientId),
            inventoryRepo.hasIngredientMovements(client, ingredientId),
          ]);
          if (recipeUsage.length > 0 || hasMovements) {
            throw conflict(
              'INGREDIENT_IN_USE',
              `Cannot change base unit for ${existing.name} once recipes or stock movements exist.`
            );
          }
        }

        if (Array.isArray(input.outletThresholds) && input.outletThresholds.length > 0) {
          const validIds = await inventoryRepo.findActiveOutletsInBrand(
            client,
            actor.brandId,
            input.outletThresholds.map((entry) => entry.outletId)
          );
          if (validIds.length !== new Set(input.outletThresholds.map((e) => e.outletId)).size) {
            throw notFound('One or more outlets were not found.');
          }
        }

        try {
          await inventoryRepo.updateIngredient(client, ingredientId, actor.brandId, {
            name: input.name,
            baseUnit: input.baseUnit,
            lowStockThreshold:
              !isOutletScopedThreshold &&
              input.lowStockThreshold !== undefined &&
              input.lowStockThreshold !== null
                ? input.lowStockThreshold.toFixed(3)
                : undefined,
            isActive: input.isActive,
          });
        } catch (err) {
          if (err.code === '23505') {
            throw conflict('INGREDIENT_EXISTS', 'An ingredient with this name already exists.');
          }
          throw err;
        }

        if (isOutletScopedThreshold) {
          if (input.lowStockThreshold === null) {
            await inventoryRepo.clearOutletThresholdOverrides(client, ingredientId, input.outletId);
          } else {
            await inventoryRepo.upsertOutletThreshold(client, {
              outletId: input.outletId,
              ingredientId,
              lowStockThreshold: input.lowStockThreshold.toFixed(3),
            });
          }
        } else if (
          input.lowStockThreshold !== undefined &&
          input.lowStockThreshold !== null &&
          !input.preserveOutletOverrides
        ) {
          await inventoryRepo.clearOutletThresholdOverrides(client, ingredientId);
        }

        if (Array.isArray(input.outletThresholds)) {
          for (const entry of input.outletThresholds) {
            if (entry.lowStockThreshold === null) {
              await inventoryRepo.clearOutletThresholdOverrides(client, ingredientId, entry.outletId);
            } else {
              await inventoryRepo.upsertOutletThreshold(client, {
                outletId: entry.outletId,
                ingredientId,
                lowStockThreshold: entry.lowStockThreshold.toFixed(3),
              });
            }
          }
        }

        await inventoryRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          outletId: input.outletId ?? null,
          actorUserId: actor.id,
          action: 'INGREDIENT_UPDATED',
          entityType: 'ingredient',
          entityId: ingredientId,
          metadata: {
            ingredientName: input.name ?? existing.name,
            lowStockThreshold: input.lowStockThreshold,
            outletThresholdsCount: input.outletThresholds?.length ?? 0,
            scope: input.outletId
              ? 'OUTLET'
              : input.preserveOutletOverrides
              ? 'DEFAULT_AND_OVERRIDES'
              : 'ALL_OUTLETS',
            updatedFields: Object.keys(input),
          },
        });

        const updated = await inventoryRepo.findIngredientByIdInBrand(
          client,
          ingredientId,
          actor.brandId
        );
        return mapIngredient(updated);
      });
    },

    async listLedger({ actor, query }) {
      if (query.outletId && !actor.accessibleOutletIds.includes(query.outletId)) {
        throw notFound('Outlet not found.');
      }
      const rows = await inventoryRepo.listLedger(dbPool, {
        brandId: actor.brandId,
        outletId: query.outletId,
        ingredientId: query.ingredientId,
        movementType: query.movementType,
        limit: query.limit,
      });
      return rows.map(mapMovement);
    },

    async adjustStock({ actor, input }) {
      if (!actor.accessibleOutletIds.includes(input.outletId)) {
        throw notFound('Outlet not found.');
      }

      if (input.quantityDelta === 0) {
        throw badRequest('INVALID_QUANTITY', 'Stock movement quantityDelta cannot be zero.');
      }

      if (
        (input.movementType === 'OPENING' || input.movementType === 'ADDITION') &&
        input.quantityDelta < 0
      ) {
        throw badRequest(
          'INVALID_MOVEMENT_SIGN',
          `${input.movementType} movements must have a positive quantityDelta.`
        );
      }

      return withTransaction(dbPool, async (client) => {
        const ingredient = await inventoryRepo.findIngredientByIdInBrand(
          client,
          input.ingredientId,
          actor.brandId
        );
        if (!ingredient) {
          throw notFound('Ingredient not found.');
        }

        const currentBal = toDecimal(
          await inventoryRepo.lockBalanceRow(client, input.outletId, input.ingredientId)
        );
        const delta = toDecimal(input.quantityDelta);
        const nextBal = currentBal.plus(delta);

        if (nextBal.lt(0)) {
          throw conflict(
            'INSUFFICIENT_STOCK',
            `Cannot reduce ${ingredient.name} below zero (current: ${currentBal.toFixed(3)} ${ingredient.base_unit}, delta: ${delta.toFixed(3)} ${ingredient.base_unit}).`
          );
        }

        const movement = await inventoryRepo.insertMovement(client, {
          outletId: input.outletId,
          ingredientId: input.ingredientId,
          movementType: input.movementType,
          quantityDelta: delta.toFixed(3),
          reason: input.reason,
          createdBy: actor.id,
        });

        await inventoryRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          outletId: input.outletId,
          actorUserId: actor.id,
          action: 'INVENTORY_ADJUSTMENT',
          entityType: 'inventory_movement',
          entityId: movement.id,
          metadata: {
            ingredientName: ingredient.name,
            movementType: input.movementType,
            quantityDelta: Number(delta.toFixed(3)),
            reason: input.reason,
          },
        });

        const updatedStock = await inventoryRepo.getOutletStockItem(
          client,
          input.outletId,
          input.ingredientId
        );

        return {
          stock: mapStockRow(updatedStock),
          movement: {
            id: movement.id,
            outletId: movement.outlet_id,
            ingredientId: movement.ingredient_id,
            movementType: movement.movement_type,
            quantityDelta: Number(movement.quantity_delta),
            reason: movement.reason,
            createdAt: movement.created_at,
          },
        };
      });
    },

    async getItemRecipe({ actor, itemId }) {
      const item = await inventoryRepo.findMenuItemInBrand(dbPool, itemId, actor.brandId);
      if (!item) {
        throw notFound('Menu item not found.');
      }
      const rows = await inventoryRepo.getRecipeByMenuItem(dbPool, itemId);
      return {
        menuItemId: item.id,
        itemName: item.name,
        components: rows.map((r) => ({
          id: r.id,
          ingredientId: r.ingredient_id,
          ingredientName: r.ingredient_name,
          baseUnit: r.base_unit,
          quantityPerUnit: Number(r.quantity_per_unit),
        })),
      };
    },

    async listAllRecipes({ actor }) {
      const rows = await inventoryRepo.listAllRecipesInBrand(dbPool, actor.brandId);
      const grouped = new Map();
      for (const r of rows) {
        if (!grouped.has(r.menu_item_id)) {
          grouped.set(r.menu_item_id, {
            menuItemId: r.menu_item_id,
            itemName: r.menu_item_name,
            components: [],
          });
        }
        grouped.get(r.menu_item_id).components.push({
          ingredientId: r.ingredient_id,
          ingredientName: r.ingredient_name,
          baseUnit: r.base_unit,
          quantityPerUnit: Number(r.quantity_per_unit),
        });
      }
      return Array.from(grouped.values());
    },

    async putItemRecipe({ actor, itemId, components }) {
      const uniqueIds = [...new Set(components.map((c) => c.ingredientId))];
      if (uniqueIds.length !== components.length) {
        throw badRequest('DUPLICATE_INGREDIENT', 'Recipe cannot repeat the same ingredient.');
      }

      return withTransaction(dbPool, async (client) => {
        const item = await inventoryRepo.findMenuItemInBrand(client, itemId, actor.brandId);
        if (!item) {
          throw notFound('Menu item not found.');
        }

        if (uniqueIds.length > 0) {
          const validIds = await inventoryRepo.verifyIngredientsInBrand(
            client,
            actor.brandId,
            uniqueIds
          );
          if (validIds.length !== uniqueIds.length) {
            throw badRequest(
              'INVALID_INGREDIENT',
              'One or more ingredients do not exist or are inactive in your brand.'
            );
          }
        }

        await inventoryRepo.replaceRecipe(client, {
          brandId: actor.brandId,
          menuItemId: itemId,
          components: components.map((c) => ({
            ingredientId: c.ingredientId,
            quantityPerUnit: Number(c.quantityPerUnit).toFixed(3),
          })),
        });

        await inventoryRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'RECIPE_UPDATED',
          entityType: 'menu_item',
          entityId: itemId,
          metadata: { itemName: item.name, componentCount: components.length },
        });

        const updatedRows = await inventoryRepo.getRecipeByMenuItem(client, itemId);
        return {
          menuItemId: item.id,
          itemName: item.name,
          components: updatedRows.map((r) => ({
            id: r.id,
            ingredientId: r.ingredient_id,
            ingredientName: r.ingredient_name,
            baseUnit: r.base_unit,
            quantityPerUnit: Number(r.quantity_per_unit),
          })),
        };
      });
    },

    async checkReconciliation({ actor }) {
      const rows = await inventoryRepo.getInventoryReconciliation(dbPool, actor.brandId);
      return {
        healthy: rows.length === 0,
        discrepancies: rows,
      };
    },
  };
}
