import bcrypt from 'bcrypt';
import { computeInitials, invalidateAuthCache } from '../../common/auth/authMiddleware.js';
import { withTransaction } from '../../common/db/pool.js';
import { badRequest, conflict, notFound } from '../../common/errors/AppError.js';

function mapUser(row) {
  return {
    id: row.id,
    brandId: row.brand_id,
    email: row.email,
    fullName: row.full_name,
    initials: computeInitials(row.full_name),
    role: row.role,
    isActive: row.is_active,
    hasPin: Boolean(row.has_pin),
    pinChangedByUser: Boolean(row.pin_changed_by_user),
    assignedOutletIds: row.assigned_outlet_ids || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createUsersService({ usersRepo, dbPool, env }) {
  const bcryptRounds = env.isTest ? 4 : 10;

  async function validateBrandOutlets(client, brandId, outletIds) {
    const unique = [...new Set(outletIds)];
    if (unique.length === 0) return [];
    const valid = await usersRepo.findBrandOutletsByIds(client, brandId, unique);
    if (valid.length !== unique.length) {
      throw badRequest('INVALID_OUTLETS', 'One or more assigned outlets do not exist in your brand.');
    }
    return unique;
  }

  return {
    async listUsers({ actor }) {
      const rows = await usersRepo.listByBrand(actor.brandId);
      return rows.map(mapUser);
    },

    async createUser({ actor, input }) {
      const passwordHash = await bcrypt.hash(input.password, bcryptRounds);
      const pinHash = input.pin ? await bcrypt.hash(input.pin, bcryptRounds) : null;

      return withTransaction(dbPool, async (client) => {
        const outletIds = await validateBrandOutlets(client, actor.brandId, input.assignedOutletIds);
        if (input.role !== 'BRAND_ADMIN' && outletIds.length === 0) {
          throw badRequest(
            'OUTLET_REQUIRED',
            'Outlet Staff and Kitchen Staff must be assigned to at least one outlet.'
          );
        }

        let newUserId;
        try {
          newUserId = await usersRepo.insertUser(client, {
            brandId: actor.brandId,
            email: input.email.toLowerCase(),
            passwordHash,
            pinHash,
            fullName: input.fullName,
            role: input.role,
            isActive: input.isActive,
          });
        } catch (err) {
          if (err.code === '23505') {
            throw conflict('EMAIL_ALREADY_EXISTS', 'A user with this email already exists.');
          }
          throw err;
        }

        await usersRepo.replaceUserOutlets(client, newUserId, outletIds);
        await usersRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'USER_CREATED',
          entityType: 'app_user',
          entityId: newUserId,
          metadata: { role: input.role, assignedOutletIds: outletIds },
        });

        const created = await usersRepo.findByIdInBrand(client, newUserId, actor.brandId);
        return mapUser(created);
      });
    },

    async updateUser({ actor, userId, input }) {
      if (userId === actor.id && input.isActive === false) {
        throw badRequest('CANNOT_SELF_DEACTIVATE', 'You cannot deactivate your own account.');
      }

      const passwordHash = input.password
        ? await bcrypt.hash(input.password, bcryptRounds)
        : undefined;
      const pinHash = input.pin !== undefined
        ? input.pin === null
          ? null
          : await bcrypt.hash(input.pin, bcryptRounds)
        : undefined;

      return withTransaction(dbPool, async (client) => {
        const existing = await usersRepo.findByIdInBrand(client, userId, actor.brandId);
        if (!existing || existing.role === 'SUPER_ADMIN') {
          throw notFound('User not found.');
        }

        const nextRole = input.role ?? existing.role;
        let nextOutlets = existing.assigned_outlet_ids || [];

        if (input.assignedOutletIds !== undefined) {
          nextOutlets = await validateBrandOutlets(client, actor.brandId, input.assignedOutletIds);
        }

        if (nextRole !== 'BRAND_ADMIN' && nextOutlets.length === 0) {
          throw badRequest(
            'OUTLET_REQUIRED',
            'Outlet Staff and Kitchen Staff must be assigned to at least one outlet.'
          );
        }

        await usersRepo.updateUser(client, userId, {
          fullName: input.fullName,
          role: input.role,
          isActive: input.isActive,
          passwordHash,
          pinHash,
        });

        if (input.assignedOutletIds !== undefined) {
          await usersRepo.replaceUserOutlets(client, userId, nextOutlets);
        }

        await usersRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'USER_UPDATED',
          entityType: 'app_user',
          entityId: userId,
          metadata: {
            fullName: input.fullName ?? existing.full_name,
            email: existing.email,
            isActive: input.isActive ?? existing.is_active,
            updatedFields: Object.keys(input),
            role: nextRole,
            assignedOutletIds: nextOutlets,
          },
        });

        const updated = await usersRepo.findByIdInBrand(client, userId, actor.brandId);
        invalidateAuthCache(userId);
        return mapUser(updated);
      });
    },

    async deleteUser({ actor, userId }) {
      if (userId === actor.id) {
        throw badRequest('CANNOT_SELF_DELETE', 'You cannot remove your own active account.');
      }
      return withTransaction(dbPool, async (client) => {
        const existing = await usersRepo.findByIdInBrand(client, userId, actor.brandId);
        if (!existing || existing.role === 'SUPER_ADMIN') {
          throw notFound('User not found.');
        }

        const hasRefs = await usersRepo.hasUserReferences(client, userId);
        let softDeactivated = hasRefs;
        if (!hasRefs) {
          await client.query('SAVEPOINT sp_user_delete');
          try {
            await usersRepo.deleteUserHard(client, userId, actor.brandId);
            await client.query('RELEASE SAVEPOINT sp_user_delete');
          } catch (err) {
            await client.query('ROLLBACK TO SAVEPOINT sp_user_delete');
            if (err.code === '23503') {
              softDeactivated = true;
            } else {
              throw err;
            }
          }
        }

        if (softDeactivated) {
          await usersRepo.updateUser(client, userId, { isActive: false });
          await usersRepo.writeAuditLog(client, {
            brandId: actor.brandId,
            actorUserId: actor.id,
            action: 'USER_DEACTIVATED',
            entityType: 'app_user',
            entityId: userId,
            metadata: { fullName: existing.full_name, email: existing.email, softDeleted: true },
          });
          invalidateAuthCache(userId);
          return { id: userId, deleted: false, deactivated: true };
        }

        await usersRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'USER_DELETED',
          entityType: 'app_user',
          entityId: userId,
          metadata: { fullName: existing.full_name, email: existing.email },
        });
        invalidateAuthCache(userId);
        return { id: userId, deleted: true, deactivated: false };
      });
    },

    async listAuditLogs({ actor, query }) {
      if (query.outletId && !actor.accessibleOutletIds.includes(query.outletId)) {
        throw notFound('Outlet not found.');
      }
      const rows = await usersRepo.listAuditLogs(actor.brandId, query);
      return rows.map((row) => ({
        id: row.id,
        brandId: row.brand_id,
        outletId: row.outlet_id,
        outletName: row.outlet_name,
        actorUserId: row.actor_user_id,
        actorName: row.actor_name || 'System',
        impersonatedBy: row.impersonated_by,
        action: row.action,
        entityType: row.entity_type,
        entityId: row.entity_id,
        metadata: row.metadata,
        createdAt: row.created_at,
      }));
    },
  };
}
