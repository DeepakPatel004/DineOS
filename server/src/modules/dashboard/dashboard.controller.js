import { sendSuccess } from '../../common/http/response.js';

export function createDashboardController(dashboardService) {
  return {
    async getMetrics(req, res, next) {
      try {
        const metrics = await dashboardService.getMetrics({
          actor: req.user,
          query: req.query,
        });
        sendSuccess(res, metrics);
      } catch (err) {
        next(err);
      }
    },

    async getTopItems(req, res, next) {
      try {
        const items = await dashboardService.getTopItems({
          actor: req.user,
          query: req.query,
        });
        sendSuccess(res, { items });
      } catch (err) {
        next(err);
      }
    },

    async getReconciliation(_req, res, next) {
      try {
        const reconciliation = await dashboardService.getReconciliation();
        sendSuccess(res, reconciliation);
      } catch (err) {
        next(err);
      }
    },

    async getStaffPerformance(req, res, next) {
      try {
        const staff = await dashboardService.getStaffPerformance({
          actor: req.user,
          query: req.query,
        });
        sendSuccess(res, { staff });
      } catch (err) {
        next(err);
      }
    },
  };
}
