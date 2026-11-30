import { computeInitials } from '../../common/auth/authMiddleware.js';
import { notFound } from '../../common/errors/AppError.js';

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

export function createOutletsService(outletsRepo) {
  return {
    async listAccessibleOutlets(user) {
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
  };
}
