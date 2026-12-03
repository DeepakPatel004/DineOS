export function createAuthRepo(dbPool) {
  return {
    async findUserByEmail(email) {
      const { rows } = await dbPool.query(
        `SELECT
           u.id,
           u.brand_id,
           u.email,
           u.password_hash,
           u.pin_hash,
           u.pin_changed_by_user,
           u.full_name,
           u.role,
           u.is_active,
           COALESCE(
             ARRAY_AGG(uo.outlet_id) FILTER (WHERE uo.outlet_id IS NOT NULL),
             ARRAY[]::uuid[]
           ) AS assigned_outlet_ids
         FROM app_user u
         LEFT JOIN user_outlet uo ON uo.user_id = u.id
         WHERE LOWER(u.email) = LOWER($1)
         GROUP BY u.id`,
        [email]
      );
      return rows[0] || null;
    },

    async findUserById(userId) {
      const { rows } = await dbPool.query(
        `SELECT
           u.id,
           u.brand_id,
           u.email,
           u.full_name,
           u.role,
           u.is_active,
           (u.pin_hash IS NOT NULL) AS has_pin,
           u.pin_changed_by_user,
           COALESCE(
             ARRAY_AGG(uo.outlet_id) FILTER (WHERE uo.outlet_id IS NOT NULL),
             ARRAY[]::uuid[]
           ) AS assigned_outlet_ids
         FROM app_user u
         LEFT JOIN user_outlet uo ON uo.user_id = u.id
         WHERE u.id = $1
         GROUP BY u.id`,
        [userId]
      );
      return rows[0] || null;
    },

    async listActiveBrandUsersForImpersonation(brandId) {
      const { rows } = await dbPool.query(
        `SELECT
           u.id,
           u.brand_id,
           u.email,
           u.full_name,
           u.role,
           u.is_active,
           (u.pin_hash IS NOT NULL) AS has_pin,
           u.pin_changed_by_user,
           COALESCE(
             ARRAY_AGG(uo.outlet_id) FILTER (WHERE uo.outlet_id IS NOT NULL),
             ARRAY[]::uuid[]
           ) AS assigned_outlet_ids
         FROM app_user u
         LEFT JOIN user_outlet uo ON uo.user_id = u.id
         WHERE u.brand_id = $1
           AND u.is_active = TRUE
           AND u.role <> 'SUPER_ADMIN'
         GROUP BY u.id
         ORDER BY
           CASE u.role
             WHEN 'BRAND_ADMIN' THEN 1
             WHEN 'OUTLET_STAFF' THEN 2
             WHEN 'KITCHEN_STAFF' THEN 3
             ELSE 4
           END,
           u.full_name ASC`,
        [brandId]
      );
      return rows;
    },

    async findUserPinById(userId) {
      const { rows } = await dbPool.query(
        `SELECT id, brand_id, pin_hash, pin_changed_by_user
         FROM app_user
         WHERE id = $1 AND is_active = TRUE`,
        [userId]
      );
      return rows[0] || null;
    },

    async findUserById(userId) {
      const { rows } = await dbPool.query(
        `SELECT
           u.id,
           u.brand_id,
           u.email,
           u.full_name,
           u.role,
           u.is_active,
           (u.pin_hash IS NOT NULL) AS has_pin,
           u.pin_changed_by_user,
           COALESCE(
             ARRAY_AGG(uo.outlet_id) FILTER (WHERE uo.outlet_id IS NOT NULL),
             ARRAY[]::uuid[]
           ) AS assigned_outlet_ids
         FROM app_user u
         LEFT JOIN user_outlet uo ON uo.user_id = u.id
         WHERE u.id = $1
         GROUP BY u.id`,
        [userId]
      );
      return rows[0] || null;
    },

    async listActiveBrandUsersForImpersonation(brandId) {
      const { rows } = await dbPool.query(
        `SELECT
           u.id,
           u.brand_id,
           u.email,
           u.full_name,
           u.role,
           u.is_active,
           (u.pin_hash IS NOT NULL) AS has_pin,
           u.pin_changed_by_user,
           COALESCE(
             ARRAY_AGG(uo.outlet_id) FILTER (WHERE uo.outlet_id IS NOT NULL),
             ARRAY[]::uuid[]
           ) AS assigned_outlet_ids
         FROM app_user u
         LEFT JOIN user_outlet uo ON uo.user_id = u.id
         WHERE u.brand_id = $1
           AND u.is_active = TRUE
           AND u.role <> 'SUPER_ADMIN'
         GROUP BY u.id
         ORDER BY
           CASE u.role
             WHEN 'BRAND_ADMIN' THEN 1
             WHEN 'OUTLET_STAFF' THEN 2
             WHEN 'KITCHEN_STAFF' THEN 3
             ELSE 4
           END,
           u.full_name ASC`,
        [brandId]
      );
      return rows;
    },

    async updateUserPin(userId, pinHash) {
      await dbPool.query(
        `UPDATE app_user
         SET pin_hash = $1,
             pin_changed_by_user = TRUE
         WHERE id = $2`,
        [pinHash, userId]
      );
    },

    async findOutletsByIds(outletIds) {
      if (!outletIds || outletIds.length === 0) {
        return [];
      }
      const { rows } = await dbPool.query(
        `SELECT
           o.id,
           o.brand_id,
           b.name AS brand_name,
           o.name,
           o.code,
           o.address,
           o.is_active
         FROM outlet o
         JOIN brand b ON b.id = o.brand_id
         WHERE o.id = ANY($1::uuid[]) AND o.is_active = TRUE
         ORDER BY o.code ASC`,
        [outletIds]
      );
      return rows;
    },

    async findActiveOutletsByBrand(brandId) {
      const { rows } = await dbPool.query(
        `SELECT
           o.id,
           o.brand_id,
           b.name AS brand_name,
           o.name,
           o.code,
           o.address,
           o.is_active
         FROM outlet o
         JOIN brand b ON b.id = o.brand_id
         WHERE o.brand_id = $1 AND o.is_active = TRUE
         ORDER BY o.code ASC`,
        [brandId]
      );
      return rows;
    },

    async writeAuditLog({ brandId, outletId = null, actorUserId, impersonatedBy = null, action, entityType, entityId = null, metadata = {} }) {
      await dbPool.query(
        `INSERT INTO audit_log (
           brand_id, outlet_id, actor_user_id, impersonated_by, action, entity_type, entity_id, metadata
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [brandId, outletId, actorUserId, impersonatedBy, action, entityType, entityId, JSON.stringify(metadata)]
      );
    },
  };
}
