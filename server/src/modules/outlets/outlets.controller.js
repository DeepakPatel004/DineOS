import { sendSuccess } from '../../common/http/response.js';

export function createOutletsController(outletsService) {
  return {
    async listOutlets(req, res, next) {
      try {
        const outlets = await outletsService.listAccessibleOutlets(req.user);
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
  };
}
