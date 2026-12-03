import { computeInitials, invalidateAuthCache } from '../../common/auth/authMiddleware.js';
import { withTransaction } from '../../common/db/pool.js';
import { conflict, notFound } from '../../common/errors/AppError.js';

function mapOutlet(row) {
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
    createdAt: row.created_at,
  };
}

function mapUserSummary(row) {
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

export function createOutletsService(outletsRepo, dbPool) {
  return {
    async listAccessibleOutlets(user, { includeInactive = false } = {}) {
      if ((user.role === 'BRAND_ADMIN' || user.role === 'SUPER_ADMIN') && includeInactive) {
        const rows = await outletsRepo.listBrandOutlets(user.brandId, { includeInactive: true });
        return rows.map(mapOutlet);
      }
      const rows = await outletsRepo.listOutletsForIds(user.accessibleOutletIds);
      return rows.map(mapOutlet);
    },

    async getOutlet(outletId) {
      const row = await outletsRepo.findOutletById(outletId);
      if (!row) {
        throw notFound('Outlet not found.');
      }
      return mapOutlet(row);
    },

    async listOutletUsers(outletId) {
      const rows = await outletsRepo.listUsersByOutlet(outletId);
      return rows.map(mapUserSummary);
    },

    async createOutlet({ actor, input }) {
      return withTransaction(dbPool, async (client) => {
        let outletId;
        try {
          outletId = await outletsRepo.insertOutlet(client, {
            brandId: actor.brandId,
            name: input.name,
            code: input.code,
            address: input.address ?? input.city ?? '',
            isActive: input.isActive ?? true,
          });
        } catch (err) {
          if (err.code === '23505') {
            throw conflict('OUTLET_EXISTS', `Outlet code "${input.code.toUpperCase()}" already exists.`);
          }
          throw err;
        }

        await outletsRepo.initOutletStarterData(client, {
          brandId: actor.brandId,
          outletId,
        });

        await outletsRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          outletId,
          actorUserId: actor.id,
          action: 'OUTLET_CREATED',
          entityType: 'outlet',
          entityId: outletId,
          metadata: { name: input.name, code: input.code.toUpperCase() },
        });

        const created = await outletsRepo.findOutletWithClient(client, outletId);
        invalidateAuthCache();
        return mapOutlet(created);
      });
    },

    async updateOutlet({ actor, outletId, input }) {
      return withTransaction(dbPool, async (client) => {
        const existing = await outletsRepo.findOutletWithClient(client, outletId);
        if (!existing || existing.brand_id !== actor.brandId) {
          throw notFound('Outlet not found.');
        }

        if (input.isActive === false) {
          const openOrders = await outletsRepo.countOpenOrders(client, outletId);
          if (openOrders > 0) {
            throw conflict('OUTLET_HAS_OPEN_ORDERS', 'Close or cancel all open orders before deactivating this outlet.');
          }
        }

        try {
          await outletsRepo.updateOutlet(client, outletId, actor.brandId, {
            name: input.name,
            code: input.code,
            address: input.address ?? input.city,
            isActive: input.isActive,
          });
        } catch (err) {
          if (err.code === '23505') {
            throw conflict('OUTLET_EXISTS', `Outlet code "${input.code?.toUpperCase()}" already exists.`);
          }
          throw err;
        }

        const updated = await outletsRepo.findOutletWithClient(client, outletId);
        await outletsRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          outletId,
          actorUserId: actor.id,
          action: 'OUTLET_UPDATED',
          entityType: 'outlet',
          entityId: outletId,
          metadata: {
            name: updated?.name || existing.name,
            code: updated?.code || existing.code,
            isActive: updated?.is_active,
            updatedFields: Object.keys(input),
          },
        });

        invalidateAuthCache();
        return mapOutlet(updated);
      });
    },

    async deleteOutlet({ actor, outletId }) {
      return withTransaction(dbPool, async (client) => {
        const existing = await outletsRepo.findOutletWithClient(client, outletId);
        if (!existing || existing.brand_id !== actor.brandId) {
          throw notFound('Outlet not found.');
        }

        const activeCount = await outletsRepo.countBrandOutlets(client, actor.brandId);
        if (existing.is_active && activeCount <= 1) {
          throw conflict('LAST_OUTLET', 'At least one active outlet must remain in the brand.');
        }

        const openOrders = await outletsRepo.countOpenOrders(client, outletId);
        if (openOrders > 0) {
          throw conflict('OUTLET_HAS_OPEN_ORDERS', 'Cannot remove an outlet while open orders exist.');
        }

        const hasHistory = await outletsRepo.hasHistoricalRecords(client, outletId);
        if (hasHistory) {
          await outletsRepo.updateOutlet(client, outletId, actor.brandId, { isActive: false });
          await outletsRepo.writeAuditLog(client, {
            brandId: actor.brandId,
            outletId,
            actorUserId: actor.id,
            action: 'OUTLET_DEACTIVATED',
            entityType: 'outlet',
            entityId: outletId,
            metadata: { name: existing.name, softDeleted: true },
          });
          invalidateAuthCache();
          return { id: outletId, deleted: false, deactivated: true };
        }

        await outletsRepo.deleteOutletHard(client, outletId, actor.brandId);
        await outletsRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          actorUserId: actor.id,
          action: 'OUTLET_DELETED',
          entityType: 'outlet',
          entityId: outletId,
          metadata: { name: existing.name },
        });
        invalidateAuthCache();
        return { id: outletId, deleted: true, deactivated: false };
      });
    },
  };
}
