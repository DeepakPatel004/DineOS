import { sendSuccess } from '../../common/http/response.js';

export function createKitchenController(kitchenService) {
  return {
    async listTickets(req, res, next) {
      try {
        const outletId = req.outletId || req.query.outletId;
        const tickets = await kitchenService.listTickets({
          actor: req.user,
          query: { ...req.query, outletId },
        });
        return sendSuccess(res, tickets);
      } catch (err) {
        return next(err);
      }
    },

    async getPantry(req, res, next) {
      try {
        const outletId = req.outletId || req.query.outletId;
        const pantry = await kitchenService.getPantry({
          actor: req.user,
          query: { ...req.query, outletId },
        });
        return sendSuccess(res, pantry);
      } catch (err) {
        return next(err);
      }
    },

    async getTicket(req, res, next) {
      try {
        const ticket = await kitchenService.getTicket({
          actor: req.user,
          ticketId: req.params.ticketId,
        });
        return sendSuccess(res, ticket);
      } catch (err) {
        return next(err);
      }
    },

    async updateTicketStatus(req, res, next) {
      try {
        const ticket = await kitchenService.updateTicketStatus({
          actor: req.user,
          ticketId: req.params.ticketId,
          targetStatus: req.body.status,
        });
        return sendSuccess(res, ticket);
      } catch (err) {
        return next(err);
      }
    },
  };
}
