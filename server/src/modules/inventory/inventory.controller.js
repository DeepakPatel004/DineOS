import { sendSuccess } from '../../common/http/response.js';

export function createInventoryController(inventoryService) {
  return {
    async listStock(req, res, next) {
      try {
        const outletId = req.outletId || req.query.outletId;
        const data = await inventoryService.listStock({
          actor: req.user,
          query: { ...req.query, outletId },
        });
        return sendSuccess(res, data);
      } catch (err) {
        return next(err);
      }
    },

    async listLowStock(req, res, next) {
      try {
        const outletId = req.outletId || req.query.outletId;
        const data = await inventoryService.listLowStock({
          actor: req.user,
          outletId,
        });
        return sendSuccess(res, data);
      } catch (err) {
        return next(err);
      }
    },

    async listIngredients(req, res, next) {
      try {
        const data = await inventoryService.listIngredients({
          actor: req.user,
          query: req.query,
        });
        return sendSuccess(res, data);
      } catch (err) {
        return next(err);
      }
    },

    async createIngredient(req, res, next) {
      try {
        const data = await inventoryService.createIngredient({
          actor: req.user,
          input: req.body,
        });
        return sendSuccess(res, data, 201);
      } catch (err) {
        return next(err);
      }
    },

    async updateIngredient(req, res, next) {
      try {
        const data = await inventoryService.updateIngredient({
          actor: req.user,
          ingredientId: req.params.id,
          input: req.body,
        });
        return sendSuccess(res, data);
      } catch (err) {
        return next(err);
      }
    },

    async listLedger(req, res, next) {
      try {
        const outletId = req.outletId || req.query.outletId;
        const data = await inventoryService.listLedger({
          actor: req.user,
          query: { ...req.query, outletId },
        });
        return sendSuccess(res, data);
      } catch (err) {
        return next(err);
      }
    },

    async adjustStock(req, res, next) {
      try {
        const data = await inventoryService.adjustStock({
          actor: req.user,
          input: req.body,
        });
        return sendSuccess(res, data, 201);
      } catch (err) {
        return next(err);
      }
    },

    async listAllRecipes(req, res, next) {
      try {
        const data = await inventoryService.listAllRecipes({
          actor: req.user,
        });
        return sendSuccess(res, data);
      } catch (err) {
        return next(err);
      }
    },

    async getItemRecipe(req, res, next) {
      try {
        const data = await inventoryService.getItemRecipe({
          actor: req.user,
          itemId: req.params.itemId,
        });
        return sendSuccess(res, data);
      } catch (err) {
        return next(err);
      }
    },

    async putItemRecipe(req, res, next) {
      try {
        const data = await inventoryService.putItemRecipe({
          actor: req.user,
          itemId: req.params.itemId,
          components: req.body.components,
        });
        return sendSuccess(res, data);
      } catch (err) {
        return next(err);
      }
    },

    async checkReconciliation(req, res, next) {
      try {
        const data = await inventoryService.checkReconciliation({
          actor: req.user,
        });
        return sendSuccess(res, data);
      } catch (err) {
        return next(err);
      }
    },
  };
}
