import { sendSuccess } from '../../common/http/response.js';

export function createOrdersController(ordersService) {
  return {
    async listOrders(req, res, next) {
      try {
        const outletId = req.outletId || req.query.outletId;
        const orders = await ordersService.listOrders({
          actor: req.user,
          query: { ...req.query, outletId },
        });
        return sendSuccess(res, orders);
      } catch (err) {
        return next(err);
      }
    },

    async getOrder(req, res, next) {
      try {
        const order = await ordersService.getOrder({
          actor: req.user,
          orderId: req.params.orderId,
        });
        return sendSuccess(res, order);
      } catch (err) {
        return next(err);
      }
    },

    async createOrder(req, res, next) {
      try {
        const outletId = req.outletId || req.body.outletId;
        const order = await ordersService.createOrder({
          actor: req.user,
          outletId,
          input: req.body,
        });
        return sendSuccess(res, order, 201);
      } catch (err) {
        return next(err);
      }
    },

    async updateOrder(req, res, next) {
      try {
        const order = await ordersService.updateOrder({
          actor: req.user,
          orderId: req.params.orderId,
          input: req.body,
        });
        return sendSuccess(res, order);
      } catch (err) {
        return next(err);
      }
    },

    async addItem(req, res, next) {
      try {
        const order = await ordersService.addItem({
          actor: req.user,
          orderId: req.params.orderId,
          input: req.body,
        });
        return sendSuccess(res, order, 201);
      } catch (err) {
        return next(err);
      }
    },

    async updateItem(req, res, next) {
      try {
        const order = await ordersService.updateItem({
          actor: req.user,
          orderId: req.params.orderId,
          lineId: req.params.itemId,
          input: req.body,
        });
        return sendSuccess(res, order);
      } catch (err) {
        return next(err);
      }
    },

    async removeDraftItem(req, res, next) {
      try {
        const order = await ordersService.removeDraftItem({
          actor: req.user,
          orderId: req.params.orderId,
          lineId: req.params.itemId,
        });
        return sendSuccess(res, order);
      } catch (err) {
        return next(err);
      }
    },

    async clearDraftItems(req, res, next) {
      try {
        const order = await ordersService.clearDraftItems({
          actor: req.user,
          orderId: req.params.orderId,
        });
        return sendSuccess(res, order);
      } catch (err) {
        return next(err);
      }
    },

    async sendToKitchen(req, res, next) {
      try {
        const idempotencyKey =
          req.get('Idempotency-Key') || req.body?.idempotencyKey || null;
        const result = await ordersService.sendToKitchen({
          actor: req.user,
          orderId: req.params.orderId,
          idempotencyKey,
          bodyPayload: req.body || {},
        });
        return sendSuccess(res, result.data, result.statusCode, {
          idempotentReplay: result.replayed,
        });
      } catch (err) {
        return next(err);
      }
    },

    async cancelSubmittedItem(req, res, next) {
      try {
        const order = await ordersService.cancelSubmittedItem({
          actor: req.user,
          orderId: req.params.orderId,
          lineId: req.params.itemId,
          input: req.body,
        });
        return sendSuccess(res, order);
      } catch (err) {
        return next(err);
      }
    },

    async getOrderHistory(req, res, next) {
      try {
        const history = await ordersService.getOrderHistory({
          actor: req.user,
          orderId: req.params.orderId,
        });
        return sendSuccess(res, history);
      } catch (err) {
        return next(err);
      }
    },

    async cancelEmptyOrder(req, res, next) {
      try {
        const result = await ordersService.cancelEmptyOrder({
          actor: req.user,
          orderId: req.params.orderId,
        });
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },
  };
}
