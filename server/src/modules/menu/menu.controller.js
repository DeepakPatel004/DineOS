import { sendSuccess } from '../../common/http/response.js';

export function createMenuController(menuService) {
  return {
    async listCategories(req, res, next) {
      try {
        const categories = await menuService.listCategories({
          actor: req.user,
          includeInactive: req.query.includeInactive,
        });
        return sendSuccess(res, categories);
      } catch (err) {
        return next(err);
      }
    },

    async createCategory(req, res, next) {
      try {
        const category = await menuService.createCategory({
          actor: req.user,
          input: req.body,
        });
        return sendSuccess(res, category, 201);
      } catch (err) {
        return next(err);
      }
    },

    async updateCategory(req, res, next) {
      try {
        const category = await menuService.updateCategory({
          actor: req.user,
          categoryId: req.params.categoryId,
          input: req.body,
        });
        return sendSuccess(res, category);
      } catch (err) {
        return next(err);
      }
    },

    async deleteCategory(req, res, next) {
      try {
        const result = await menuService.deleteCategory({
          actor: req.user,
          categoryId: req.params.categoryId,
        });
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },

    async listItems(req, res, next) {
      try {
        const items = await menuService.listItems({
          actor: req.user,
          query: req.query,
        });
        return sendSuccess(res, items);
      } catch (err) {
        return next(err);
      }
    },

    async getOutletMenuBundle(req, res, next) {
      try {
        const bundle = await menuService.getOutletMenuBundle({
          actor: req.user,
          outletId: req.outletId,
          search: req.query.search,
          onlyOrderable: req.query.onlyOrderable,
        });
        return sendSuccess(res, bundle);
      } catch (err) {
        return next(err);
      }
    },

    async getItem(req, res, next) {
      try {
        const item = await menuService.getItem({
          actor: req.user,
          itemId: req.params.itemId,
          outletId: req.query.outletId,
        });
        return sendSuccess(res, item);
      } catch (err) {
        return next(err);
      }
    },

    async createItem(req, res, next) {
      try {
        const item = await menuService.createItem({
          actor: req.user,
          input: req.body,
        });
        return sendSuccess(res, item, 201);
      } catch (err) {
        return next(err);
      }
    },

    async updateItem(req, res, next) {
      try {
        const item = await menuService.updateItem({
          actor: req.user,
          itemId: req.params.itemId,
          input: req.body,
        });
        return sendSuccess(res, item);
      } catch (err) {
        return next(err);
      }
    },

    async setAvailability(req, res, next) {
      try {
        const outletId = req.params.outletId || req.body.outletId;
        const item = await menuService.setOutletAvailability({
          actor: req.user,
          itemId: req.params.itemId,
          outletId,
          isAvailable: req.body.isAvailable,
        });
        return sendSuccess(res, item);
      } catch (err) {
        return next(err);
      }
    },

    async updateImage(req, res, next) {
      try {
        const item = await menuService.updateItemImage({
          actor: req.user,
          itemId: req.params.itemId,
          input: req.body,
        });
        return sendSuccess(res, item);
      } catch (err) {
        return next(err);
      }
    },

    async getImageUploadSignature(req, res, next) {
      try {
        const signature = await menuService.getImageUploadSignature({
          fileName: req.body?.fileName,
        });
        return sendSuccess(res, signature);
      } catch (err) {
        return next(err);
      }
    },

    async uploadDishImage(req, res, next) {
      try {
        const result = await menuService.uploadDishImage({
          actor: req.user,
          input: req.body,
        });
        return sendSuccess(res, result, 201);
      } catch (err) {
        return next(err);
      }
    },

    async deactivateItem(req, res, next) {
      try {
        const permanent =
          req.query?.permanent === 'true' || req.query?.permanent === true;
        const item = await menuService.deactivateItem({
          actor: req.user,
          itemId: req.params.itemId,
          permanent,
        });
        return sendSuccess(res, item);
      } catch (err) {
        return next(err);
      }
    },
  };
}
