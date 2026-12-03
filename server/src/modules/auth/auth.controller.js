import { sendSuccess } from '../../common/http/response.js';

export function createAuthController(authService) {
  return {
    async login(req, res, next) {
      try {
        const result = await authService.login(req.body);
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },

    async logout(req, res, next) {
      try {
        const result = await authService.logout({ user: req.user });
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },

    async me(req, res, next) {
      try {
        const result = await authService.getMe({ user: req.user });
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },

    async listTestAccounts(req, res, next) {
      try {
        const result = await authService.listTestAccounts({ user: req.user });
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },

    async impersonate(req, res, next) {
      try {
        const result = await authService.impersonateUser({
          user: req.user,
          targetUserId: req.body.userId,
        });
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },

    async verifyPin(req, res, next) {
      try {
        const result = await authService.verifyPin({
          user: req.user,
          pin: req.body.pin,
        });
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },

    async updatePin(req, res, next) {
      try {
        const result = await authService.updatePin({
          user: req.user,
          currentPin: req.body.currentPin,
          newPin: req.body.newPin,
        });
        return sendSuccess(res, result);
      } catch (err) {
        return next(err);
      }
    },
  };
}
