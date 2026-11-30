import { sendSuccess } from '../../common/http/response.js';

export function createTablesController(tablesService) {
  return {
    async listFloors(req, res, next) {
      try {
        const floors = await tablesService.listFloors({ outletId: req.outletId });
        return sendSuccess(res, floors);
      } catch (err) {
        return next(err);
      }
    },

    async listTables(req, res, next) {
      try {
        const floorFilter = req.params.floorId || req.query.floorName;
        const includeInactive =
          req.user.role === 'BRAND_ADMIN' && req.query.includeInactive === true;

        const tables = await tablesService.listTables({
          outletId: req.outletId,
          floorFilter,
          includeInactive,
        });
        return sendSuccess(res, tables);
      } catch (err) {
        return next(err);
      }
    },

    async getTableActiveOrder(req, res, next) {
      try {
        const result = await tablesService.getTableActiveOrder({
          outletId: req.outletId,
          tableId: req.params.tableId,
        });
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },

    async createTable(req, res, next) {
      try {
        const table = await tablesService.createTable({
          actor: req.user,
          outletId: req.outletId,
          input: req.body,
        });
        return sendSuccess(res, table, 201);
      } catch (err) {
        return next(err);
      }
    },

    async updateTable(req, res, next) {
      try {
        const table = await tablesService.updateTable({
          actor: req.user,
          tableId: req.params.tableId,
          input: req.body,
        });
        return sendSuccess(res, table);
      } catch (err) {
        return next(err);
      }
    },

    async deleteTable(req, res, next) {
      try {
        const result = await tablesService.deleteTable({
          actor: req.user,
          tableId: req.params.tableId,
        });
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },

    async renameFloor(req, res, next) {
      try {
        const floor = await tablesService.renameFloor({
          actor: req.user,
          outletId: req.outletId,
          floorId: req.params.floorId,
          newName: req.body.name,
        });
        return sendSuccess(res, floor);
      } catch (err) {
        return next(err);
      }
    },

    async deleteFloor(req, res, next) {
      try {
        const result = await tablesService.deleteFloor({
          actor: req.user,
          outletId: req.outletId,
          floorId: req.params.floorId,
        });
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },
  };
}
