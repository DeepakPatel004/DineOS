import { sendSuccess } from '../../common/http/response.js';

export function createOutletsController(outletsService) {
  return {
    async listOutlets(req, res, next) {
      try {
        const outlets = await outletsService.listAccessibleOutlets(req.user, {
          includeInactive: req.query.includeInactive === 'true',
        });
        return sendSuccess(res, outlets);
      } catch (err) {
        return next(err);
      }
    },

    async getOutlet(req, res, next) {
      try {
        const outlet = await outletsService.getOutlet(req.outletId);
        return sendSuccess(res, outlet);
      } catch (err) {
        return next(err);
      }
    },

    async listOutletUsers(req, res, next) {
      try {
        const users = await outletsService.listOutletUsers(req.outletId);
        return sendSuccess(res, users);
      } catch (err) {
        return next(err);
      }
    },

    async createOutlet(req, res, next) {
      try {
        const outlet = await outletsService.createOutlet({
          actor: req.user,
          input: req.body,
        });
        return sendSuccess(res, outlet, 201);
      } catch (err) {
        return next(err);
      }
    },

    async updateOutlet(req, res, next) {
      try {
        const outlet = await outletsService.updateOutlet({
          actor: req.user,
          outletId: req.params.outletId,
          input: req.body,
        });
        return sendSuccess(res, outlet);
      } catch (err) {
        return next(err);
      }
    },

    async deleteOutlet(req, res, next) {
      try {
        const result = await outletsService.deleteOutlet({
          actor: req.user,
          outletId: req.params.outletId,
        });
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },
  };
}
