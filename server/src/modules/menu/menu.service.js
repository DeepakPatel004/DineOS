import { withTransaction } from '../../common/db/pool.js';
import { badRequest, conflict, notFound } from '../../common/errors/AppError.js';
import { resolveEffectiveMenuPricing } from '../../common/money/menuPricing.js';

function mapCategory(row) {
  return {
    id: row.id,
    brandId: row.brand_id,
    name: row.name,
    displayOrder: row.display_order,
    isActive: row.is_active,
    discountPercent: Number(row.discount_percent || 0),
    discountScope: row.discount_scope ?? 'ALL',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapOutletMenuItem(row) {
  const pricing = resolveEffectiveMenuPricing({
    basePrice: row.base_price,
    itemDiscountPercent: row.item_discount_percent,
    itemDiscountScope: row.item_discount_scope,
    categoryDiscountPercent: row.category_discount_percent,
    categoryDiscountScope: row.category_discount_scope,
    outletId: row.outlet_id,
  });

  return {
    id: row.id,
    outletId: row.outlet_id,
    brandId: row.brand_id,
    categoryId: row.category_id,
    categoryName: row.category_name,
    categoryDisplayOrder: row.category_display_order,
    name: row.name,
    description: row.description,
    basePrice: Number(row.base_price),
    effectivePrice: pricing.effectivePrice,
    appliedDiscountPercent: pricing.discountPercent,
    discountSource: pricing.discountSource,
    discountPercent: Number(row.item_discount_percent || 0),
    discountScope: row.item_discount_scope ?? 'ALL',
    taxRate: Number(row.tax_rate),
    imageUrl: row.image_url,
    isVeg: row.is_veg,
    isActive: row.is_active,
    categoryActive: row.category_active,
    outletAvailable: row.outlet_available,
    isOrderable: row.is_orderable,
  };
}

function mapBrandMenuItem(row) {
  return {
    id: row.id,
    brandId: row.brand_id,
    categoryId: row.category_id,
    categoryName: row.category_name,
    categoryDisplayOrder: row.category_display_order,
    categoryActive: row.category_active,
    name: row.name,
    description: row.description,
    basePrice: Number(row.base_price),
    taxRate: Number(row.tax_rate),
    imageUrl: row.image_url,
    isVeg: row.is_veg,
    isActive: row.is_active,
    discountPercent: Number(row.discount_percent || 0),
    discountScope: row.discount_scope ?? 'ALL',
    outletAvailability: row.outlet_availability || {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function isBrandManager(actor) {
  return actor?.role === 'BRAND_ADMIN' || actor?.role === 'SUPER_ADMIN';
}

export function createMenuService({ menuRepo, dbPool, imageStorage }) {
  return {
    async listCategories({ actor, includeInactive }) {
      const rows = await menuRepo.listCategories(actor.brandId, {
        includeInactive: isBrandManager(actor) && includeInactive,
      });
      return rows.map(mapCategory);
    },

    async createCategory({ actor, input }) {
      return withTransaction(dbPool, async (client) => {
        let created;
        try {
          created = await menuRepo.insertCategory(client, {
            brandId: actor.brandId,
            name: input.name,
            displayOrder: input.displayOrder,
            isActive: input.isActive,
            discountPercent: input.discountPercent ?? 0,
            discountScope: input.discountScope ?? 'ALL',
          });
        } catch (err) {
          if (err.code === '23505') {
            throw conflict('CATEGORY_EXISTS', 'A menu category with this name already exists.');
          }
          throw err;
        }

        await menuRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'CATEGORY_CREATED',
          entityType: 'menu_category',
          entityId: created.id,
          metadata: { name: created.name },
        });

        return mapCategory(created);
      });
    },

    async updateCategory({ actor, categoryId, input }) {
      return withTransaction(dbPool, async (client) => {
        let updated;
        try {
          updated = await menuRepo.updateCategory(client, categoryId, actor.brandId, input);
        } catch (err) {
          if (err.code === '23505') {
            throw conflict('CATEGORY_EXISTS', 'A menu category with this name already exists.');
          }
          throw err;
        }

        if (!updated) {
          throw notFound('Menu category not found.');
        }

        await menuRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'CATEGORY_UPDATED',
          entityType: 'menu_category',
          entityId: updated.id,
          metadata: {
            name: updated.name,
            discountPercent: Number(updated.discount_percent ?? 0),
            updatedFields: Object.keys(input),
            isActive: updated.is_active,
          },
        });

        return mapCategory(updated);
      });
    },

    async deleteCategory({ actor, categoryId }) {
      return withTransaction(dbPool, async (client) => {
        const existing = await menuRepo.findCategoryById(client, categoryId, actor.brandId);
        if (!existing) {
          throw notFound('Menu category not found.');
        }

        const dishCount = await menuRepo.countCategoryItems(client, categoryId, actor.brandId);
        if (dishCount > 0) {
          throw conflict(
            'CATEGORY_HAS_ITEMS',
            `Move or delete the ${dishCount} dish${dishCount === 1 ? '' : 'es'} in "${existing.name}" before deleting this category.`
          );
        }

        await menuRepo.deleteCategoryHard(client, categoryId, actor.brandId);
        await menuRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'CATEGORY_DELETED',
          entityType: 'menu_category',
          entityId: categoryId,
          metadata: { name: existing.name },
        });
        return { id: categoryId, deleted: true };
      });
    },

    async listItems({ actor, query }) {
      const { outletId, categoryId, search, onlyOrderable, includeInactive } = query;

      if (outletId) {
        if (!actor.accessibleOutletIds.includes(outletId)) {
          throw notFound('Outlet not found.');
        }
        const rows = await menuRepo.listOutletMenuItems({
          outletId,
          categoryId,
          search,
          onlyOrderable,
          includeInactive: isBrandManager(actor) && includeInactive,
        });
        return rows.map(mapOutletMenuItem);
      }

      if (isBrandManager(actor)) {
        const rows = await menuRepo.listBrandMenuItems({
          brandId: actor.brandId,
          categoryId,
          search,
          includeInactive,
        });
        return rows.map(mapBrandMenuItem);
      }

      // Outlet Staff without explicit outletId: scope to their primary assigned outlet
      const primaryOutletId = actor.accessibleOutletIds[0];
      if (!primaryOutletId) {
        return [];
      }
      const rows = await menuRepo.listOutletMenuItems({
        outletId: primaryOutletId,
        categoryId,
        search,
        onlyOrderable,
        includeInactive: false,
      });
      return rows.map(mapOutletMenuItem);
    },

    async getOutletMenuBundle({ actor, outletId, search, onlyOrderable }) {
      if (!actor.accessibleOutletIds.includes(outletId)) {
        throw notFound('Outlet not found.');
      }
      const [categories, items] = await Promise.all([
        menuRepo.listCategories(actor.brandId, { includeInactive: false }),
        menuRepo.listOutletMenuItems({
          outletId,
          search,
          onlyOrderable,
          includeInactive: false,
        }),
      ]);

      return {
        outletId,
        categories: categories.map(mapCategory),
        items: items.map(mapOutletMenuItem),
      };
    },

    async getItem({ actor, itemId, outletId }) {
      if (outletId) {
        if (!actor.accessibleOutletIds.includes(outletId)) {
          throw notFound('Outlet not found.');
        }
        const row = await menuRepo.findOutletMenuItemById(itemId, outletId);
        if (!row) {
          throw notFound('Menu item not found.');
        }
        return mapOutletMenuItem(row);
      }

      if (isBrandManager(actor)) {
        const row = await menuRepo.findBrandMenuItemById(dbPool, itemId, actor.brandId);
        if (!row) {
          throw notFound('Menu item not found.');
        }
        return mapBrandMenuItem(row);
      }

      const primaryOutletId = actor.accessibleOutletIds[0];
      if (!primaryOutletId) {
        throw notFound('Menu item not found.');
      }
      const row = await menuRepo.findOutletMenuItemById(itemId, primaryOutletId);
      if (!row) {
        throw notFound('Menu item not found.');
      }
      return mapOutletMenuItem(row);
    },

    async createItem({ actor, input }) {
      const normalizedImageUrl =
        input.imageUrl !== undefined
          ? await imageStorage.resolveDishImageInput({ imageUrl: input.imageUrl })
          : null;

      return withTransaction(dbPool, async (client) => {
        const category = await menuRepo.findCategoryById(client, input.categoryId, actor.brandId);
        if (!category) {
          throw badRequest('INVALID_CATEGORY', 'Category does not exist in your brand.');
        }

        const uniqueOutletIds = [...new Set(input.availableOutletIds || [])];
        if (uniqueOutletIds.length > 0) {
          const validOutlets = await menuRepo.findActiveOutletsInBrand(
            client,
            actor.brandId,
            uniqueOutletIds
          );
          if (validOutlets.length !== uniqueOutletIds.length) {
            throw badRequest('INVALID_OUTLETS', 'One or more outlets do not belong to your brand.');
          }
        }

        let itemId;
        try {
          itemId = await menuRepo.insertMenuItem(client, {
            brandId: actor.brandId,
            categoryId: input.categoryId,
            name: input.name,
            description: input.description,
            basePrice: input.basePrice.toFixed(2),
            taxRate: input.taxRate.toFixed(2),
            imageUrl: normalizedImageUrl,
            isVeg: input.isVeg,
            isActive: input.isActive,
            discountPercent: input.discountPercent,
            discountScope: input.discountScope,
          });
        } catch (err) {
          if (err.code === '23505') {
            throw conflict('MENU_ITEM_EXISTS', 'A menu item with this name already exists.');
          }
          throw err;
        }

        for (const outletId of uniqueOutletIds) {
          await menuRepo.upsertOutletAvailability(client, {
            outletId,
            menuItemId: itemId,
            brandId: actor.brandId,
            isAvailable: true,
          });
        }

        await menuRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'MENU_ITEM_CREATED',
          entityType: 'menu_item',
          entityId: itemId,
          metadata: {
            name: input.name,
            basePrice: input.basePrice,
            availableOutletIds: uniqueOutletIds,
          },
        });

        const created = await menuRepo.findBrandMenuItemById(client, itemId, actor.brandId);
        return mapBrandMenuItem(created);
      });
    },

    async updateItem({ actor, itemId, input }) {
      const normalizedImageUrl =
        input.imageUrl !== undefined
          ? await imageStorage.resolveDishImageInput({ imageUrl: input.imageUrl })
          : undefined;

      return withTransaction(dbPool, async (client) => {
        const existing = await menuRepo.findBrandMenuItemById(client, itemId, actor.brandId);
        if (!existing) {
          throw notFound('Menu item not found.');
        }

        if (input.categoryId !== undefined) {
          const category = await menuRepo.findCategoryById(client, input.categoryId, actor.brandId);
          if (!category) {
            throw badRequest('INVALID_CATEGORY', 'Category does not exist in your brand.');
          }
        }

        try {
          await menuRepo.updateMenuItem(client, itemId, actor.brandId, {
            categoryId: input.categoryId,
            name: input.name,
            description: input.description,
            basePrice: input.basePrice !== undefined ? input.basePrice.toFixed(2) : undefined,
            taxRate: input.taxRate !== undefined ? input.taxRate.toFixed(2) : undefined,
            imageUrl: normalizedImageUrl,
            isVeg: input.isVeg,
            isActive: input.isActive,
            discountPercent: input.discountPercent,
            discountScope: input.discountScope,
          });
        } catch (err) {
          if (err.code === '23505') {
            throw conflict('MENU_ITEM_EXISTS', 'A menu item with this name already exists.');
          }
          throw err;
        }

        const updated = await menuRepo.findBrandMenuItemById(client, itemId, actor.brandId);

        await menuRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'MENU_ITEM_UPDATED',
          entityType: 'menu_item',
          entityId: itemId,
          metadata: {
            name: updated?.name || input.name,
            basePrice: updated ? Number(updated.base_price) : input.basePrice,
            discountPercent: updated ? Number(updated.discount_percent ?? 0) : input.discountPercent,
            isActive: updated?.is_active,
            updatedFields: Object.keys(input),
          },
        });

        return mapBrandMenuItem(updated);
      });
    },

    async setOutletAvailability({ actor, itemId, outletId, isAvailable }) {
      if (!actor.accessibleOutletIds.includes(outletId)) {
        throw notFound('Outlet not found.');
      }

      return withTransaction(dbPool, async (client) => {
        const existing = await menuRepo.findBrandMenuItemById(client, itemId, actor.brandId);
        if (!existing) {
          throw notFound('Menu item not found.');
        }

        await menuRepo.upsertOutletAvailability(client, {
          outletId,
          menuItemId: itemId,
          brandId: actor.brandId,
          isAvailable,
        });

        await menuRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          outletId,
          actorUserId: actor.id,
          action: 'OUTLET_AVAILABILITY_UPDATED',
          entityType: 'menu_item',
          entityId: itemId,
          metadata: { itemName: existing.name, isAvailable },
        });

        const updated = await menuRepo.findBrandMenuItemById(client, itemId, actor.brandId);
        return mapBrandMenuItem(updated);
      });
    },

    async updateItemImage({ actor, itemId, input }) {
      const resolvedUrl = await imageStorage.resolveDishImageInput({
        imageUrl: input.imageUrl,
        imageDataUrl: input.imageDataUrl,
        hasBinaryUpload: Boolean(input.binaryUpload),
        fileName: input.fileName,
      });

      return withTransaction(dbPool, async (client) => {
        const existing = await menuRepo.findBrandMenuItemById(client, itemId, actor.brandId);
        if (!existing) {
          throw notFound('Menu item not found.');
        }

        await menuRepo.updateMenuItem(client, itemId, actor.brandId, {
          imageUrl: resolvedUrl,
        });

        await menuRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'MENU_ITEM_IMAGE_UPDATED',
          entityType: 'menu_item',
          entityId: itemId,
          metadata: { storageMode: imageStorage.mode, hasImage: Boolean(resolvedUrl) },
        });

        const updated = await menuRepo.findBrandMenuItemById(client, itemId, actor.brandId);
        return mapBrandMenuItem(updated);
      });
    },

    async getImageUploadSignature({ fileName } = {}) {
      return imageStorage.generateUploadSignature({ fileName });
    },

    async uploadDishImage({ actor, input }) {
      const uploaded = await imageStorage.uploadDataUrl({
        dataUrl: input.imageDataUrl,
        fileName: input.fileName || 'dish-photo',
      });

      await withTransaction(dbPool, async (client) => {
        await menuRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'DISH_IMAGE_UPLOADED',
          entityType: 'menu_image',
          metadata: {
            provider: 'CLOUDINARY',
            publicId: uploaded.publicId,
            bytes: uploaded.bytes,
            format: uploaded.format,
          },
        });
      });

      return uploaded;
    },

    async deactivateItem({ actor, itemId, permanent = false }) {
      return withTransaction(dbPool, async (client) => {
        const existing = await menuRepo.findBrandMenuItemById(client, itemId, actor.brandId);
        if (!existing) {
          throw notFound('Menu item not found.');
        }

        if (permanent) {
          const hasHistory = await menuRepo.hasMenuItemOrderHistory(client, itemId);
          if (!hasHistory) {
            await menuRepo.deleteMenuItemHard(client, itemId, actor.brandId);
            await menuRepo.writeAuditLog(client, {
              brandId: actor.brandId,
              actorUserId: actor.id,
              action: 'MENU_ITEM_DELETED',
              entityType: 'menu_item',
              entityId: itemId,
              metadata: { name: existing.name },
            });
            return {
              id: itemId,
              name: existing.name,
              isActive: false,
              deleted: true,
              archived: false,
            };
          }
        }

        await menuRepo.updateMenuItem(client, itemId, actor.brandId, {
          isActive: false,
        });

        await menuRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'MENU_ITEM_DEACTIVATED',
          entityType: 'menu_item',
          entityId: itemId,
          metadata: { name: existing.name, permanentRequested: permanent },
        });

        const updated = await menuRepo.findBrandMenuItemById(client, itemId, actor.brandId);
        return {
          ...mapBrandMenuItem(updated),
          deleted: false,
          archived: true,
        };
      });
    },
  };
}
