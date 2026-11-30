import bcrypt from 'bcrypt';
import { computeInitials } from '../../common/auth/authMiddleware.js';
import { signAccessToken } from '../../common/auth/jwt.js';
import { badRequest, unauthorized } from '../../common/errors/AppError.js';

function formatOutletRow(row) {
  return {
    id: row.id,
    brandId: row.brand_id,
    brandName: row.brand_name,
    name: row.name,
    code: row.code,
    city: row.name,
    address: row.address,
    currency: 'INR',
    isActive: row.is_active,
  };
}

export function createAuthService({ authRepo, env }) {
  return {
    async login({ email, password }) {
      const user = await authRepo.findUserByEmail(email);
      if (!user) {
        throw unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
      }

      if (!user.is_active) {
        throw unauthorized('Your account has been deactivated. Contact Brand Admin.', 'USER_INACTIVE');
      }

      const passwordMatches = await bcrypt.compare(password, user.password_hash);
      if (!passwordMatches) {
        throw unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
      }

      const outlets =
        user.role === 'BRAND_ADMIN'
          ? await authRepo.findActiveOutletsByBrand(user.brand_id)
          : await authRepo.findOutletsByIds(user.assigned_outlet_ids);

      const accessibleOutletIds = outlets.map((o) => o.id);

      const token = signAccessToken(
        {
          sub: user.id,
          brandId: user.brand_id,
          role: user.role,
          outletIds: accessibleOutletIds,
        },
        {
          secret: env.jwtSecret,
          expiresIn: env.jwtExpiresIn,
        }
      );

      await authRepo.writeAuditLog({
        brandId: user.brand_id,
        actorUserId: user.id,
        action: 'USER_LOGIN',
        entityType: 'app_user',
        entityId: user.id,
        metadata: { role: user.role },
      });

      return {
        token,
        user: {
          id: user.id,
          brandId: user.brand_id,
          email: user.email,
          fullName: user.full_name,
          initials: computeInitials(user.full_name),
          role: user.role,
          assignedOutletIds: user.assigned_outlet_ids || [],
          accessibleOutletIds,
          outlets: outlets.map(formatOutletRow),
          hasPin: Boolean(user.pin_hash),
          pinChangedByUser: Boolean(user.pin_changed_by_user),
        },
      };
    },

    async logout({ user }) {
      await authRepo.writeAuditLog({
        brandId: user.brandId,
        actorUserId: user.id,
        action: 'USER_LOGOUT',
        entityType: 'app_user',
        entityId: user.id,
      });
      return { loggedOut: true };
    },

    async getMe({ user }) {
      const outlets =
        user.role === 'BRAND_ADMIN'
          ? await authRepo.findActiveOutletsByBrand(user.brandId)
          : await authRepo.findOutletsByIds(user.assignedOutletIds);

      return {
        user: {
          id: user.id,
          brandId: user.brandId,
          email: user.email,
          fullName: user.fullName,
          initials: user.initials,
          role: user.role,
          assignedOutletIds: user.assignedOutletIds,
          accessibleOutletIds: outlets.map((o) => o.id),
          outlets: outlets.map(formatOutletRow),
          hasPin: user.hasPin,
          pinChangedByUser: user.pinChangedByUser,
        },
      };
    },

    async verifyPin({ user, pin }) {
      const record = await authRepo.findUserPinById(user.id);
      if (!record || !record.pin_hash) {
        throw badRequest('PIN_NOT_SET', 'No lock PIN is configured for this account.');
      }

      const matches = await bcrypt.compare(pin, record.pin_hash);
      if (!matches) {
        throw unauthorized('Incorrect lock PIN.', 'INVALID_PIN');
      }

      return { verified: true };
    },

    async updatePin({ user, currentPin, newPin }) {
      const record = await authRepo.findUserPinById(user.id);
      if (!record) {
        throw unauthorized('User account not found.');
      }

      if (record.pin_hash) {
        if (!currentPin) {
          throw badRequest('CURRENT_PIN_REQUIRED', 'Current lock PIN is required.');
        }
        const matches = await bcrypt.compare(currentPin, record.pin_hash);
        if (!matches) {
          throw unauthorized('Current lock PIN is incorrect.', 'INVALID_PIN');
        }
      }

      const rounds = env.isTest ? 4 : 10;
      const newHash = await bcrypt.hash(newPin, rounds);
      await authRepo.updateUserPin(user.id, newHash);

      await authRepo.writeAuditLog({
        brandId: record.brand_id,
        actorUserId: user.id,
        action: 'PIN_UPDATED',
        entityType: 'app_user',
        entityId: user.id,
      });

      return {
        updated: true,
        hasPin: true,
        pinChangedByUser: true,
      };
    },
  };
}
