import { sendSuccess } from '../../common/http/response.js';

export function createUsersController(usersService) {
  return {
    async listUsers(req, res, next) {
      try {
        const users = await usersService.listUsers({ actor: req.user });
        return sendSuccess(res, users);
      } catch (err) {
        return next(err);
      }
    },

    async createUser(req, res, next) {
      try {
        const user = await usersService.createUser({
          actor: req.user,
          input: req.body,
        });
        return sendSuccess(res, user, 201);
      } catch (err) {
        return next(err);
      }
    },

    async updateUser(req, res, next) {
      try {
        const user = await usersService.updateUser({
          actor: req.user,
          userId: req.params.id,
          input: req.body,
        });
        return sendSuccess(res, user);
      } catch (err) {
        return next(err);
      }
    },

    async deleteUser(req, res, next) {
      try {
        const result = await usersService.deleteUser({
          actor: req.user,
          userId: req.params.id,
        });
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },

    async listAuditLogs(req, res, next) {
      try {
        const logs = await usersService.listAuditLogs({
          actor: req.user,
          query: req.query,
        });
        return sendSuccess(res, logs);
      } catch (err) {
        return next(err);
      }
    },
  };
}
