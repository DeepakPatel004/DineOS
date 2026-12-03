import bcrypt from 'bcrypt';
import { computeInitials } from '../../common/auth/authMiddleware.js';
import { signAccessToken } from '../../common/auth/jwt.js';
import { badRequest, forbidden, notFound, unauthorized } from '../../common/errors/AppError.js';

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
  function assertCanImpersonate(user) {
    if (user?.role === 'SUPER_ADMIN') {
      return {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
      };
    }
    if (user?.superAdminSession?.id) {
      return user.superAdminSession;
    }
    throw forbidden('Only Super Admin can switch directly into another account.');
  }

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
        user.role === 'BRAND_ADMIN' || user.role === 'SUPER_ADMIN'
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
          superAdminSession: null,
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
        user.role === 'BRAND_ADMIN' || user.role === 'SUPER_ADMIN'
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
          superAdminSession: user.superAdminSession ?? null,
        },
      };
    },

    async listTestAccounts({ user }) {
      assertCanImpersonate(user);
      const [rows, brandOutlets] = await Promise.all([
        authRepo.listActiveBrandUsersForImpersonation(user.brandId),
        authRepo.findActiveOutletsByBrand(user.brandId),
      ]);
      const outlets = brandOutlets.map(formatOutletRow);
      return {
        outlets,
        accounts: rows.map((r) => ({
          id: r.id,
          brandId: r.brand_id,
          email: r.email,
          fullName: r.full_name,
          initials: computeInitials(r.full_name),
          role: r.role,
          assignedOutletIds: r.assigned_outlet_ids || [],
          accessibleOutletIds:
            r.role === 'BRAND_ADMIN' ? outlets.map((o) => o.id) : r.assigned_outlet_ids || [],
          hasPin: Boolean(r.has_pin),
          pinChangedByUser: Boolean(r.pin_changed_by_user),
          isActive: r.is_active,
        })),
      };
    },

    async impersonateUser({ user, targetUserId }) {
      const superAdmin = assertCanImpersonate(user);
      const target = await authRepo.findUserById(targetUserId);
      if (!target || target.brand_id !== user.brandId || !target.is_active) {
        throw notFound('Target user account not found or inactive.');
      }

      const outlets =
        target.role === 'BRAND_ADMIN' || target.role === 'SUPER_ADMIN'
          ? await authRepo.findActiveOutletsByBrand(target.brand_id)
          : await authRepo.findOutletsByIds(target.assigned_outlet_ids);
      const accessibleOutletIds = outlets.map((o) => o.id);
      const isReturningToSelf = target.id === superAdmin.id;

      const token = signAccessToken(
        {
          sub: target.id,
          brandId: target.brand_id,
          role: target.role,
          outletIds: accessibleOutletIds,
          ...(isReturningToSelf ? {} : { impersonatedBy: superAdmin.id }),
        },
        {
          secret: env.jwtSecret,
          expiresIn: env.jwtExpiresIn,
        }
      );

      await authRepo.writeAuditLog({
        brandId: target.brand_id,
        actorUserId: target.id,
        impersonatedBy: isReturningToSelf ? null : superAdmin.id,
        action: isReturningToSelf ? 'SUPER_ADMIN_RESTORED' : 'SUPER_ADMIN_IMPERSONATE',
        entityType: 'app_user',
        entityId: target.id,
        metadata: { targetRole: target.role, targetEmail: target.email },
      });

      return {
        token,
        user: {
          id: target.id,
          brandId: target.brand_id,
          email: target.email,
          fullName: target.full_name,
          initials: computeInitials(target.full_name),
          role: target.role,
          assignedOutletIds: target.assigned_outlet_ids || [],
          accessibleOutletIds,
          outlets: outlets.map(formatOutletRow),
          hasPin: Boolean(target.has_pin),
          pinChangedByUser: Boolean(target.pin_changed_by_user),
          superAdminSession: isReturningToSelf ? null : superAdmin,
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
        impersonatedBy: user.superAdminSession?.id || null,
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
