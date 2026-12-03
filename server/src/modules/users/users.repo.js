export function createUsersRepo(dbPool) {
  return {
    async listByBrand(brandId) {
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
           u.created_at,
           u.updated_at,
           COALESCE(
             ARRAY_AGG(uo.outlet_id) FILTER (WHERE uo.outlet_id IS NOT NULL),
             ARRAY[]::uuid[]
           ) AS assigned_outlet_ids
         FROM app_user u
         LEFT JOIN user_outlet uo ON uo.user_id = u.id
         WHERE u.brand_id = $1
           AND u.role <> 'SUPER_ADMIN'
         GROUP BY u.id
         ORDER BY u.role ASC, u.full_name ASC`,
        [brandId]
      );
      return rows;
    },

    async findByIdInBrand(client, userId, brandId) {
      const { rows } = await client.query(
        `SELECT
           u.id,
           u.brand_id,
           u.email,
           u.full_name,
           u.role,
           u.is_active,
           (u.pin_hash IS NOT NULL) AS has_pin,
           u.pin_changed_by_user,
           u.created_at,
           u.updated_at,
           COALESCE(
             ARRAY_AGG(uo.outlet_id) FILTER (WHERE uo.outlet_id IS NOT NULL),
             ARRAY[]::uuid[]
           ) AS assigned_outlet_ids
         FROM app_user u
         LEFT JOIN user_outlet uo ON uo.user_id = u.id
         WHERE u.id = $1 AND u.brand_id = $2
         GROUP BY u.id`,
        [userId, brandId]
      );
      return rows[0] || null;
    },

    async findBrandOutletsByIds(client, brandId, outletIds) {
      if (!outletIds || outletIds.length === 0) return [];
      const { rows } = await client.query(
        'SELECT id FROM outlet WHERE brand_id = $1 AND id = ANY($2::uuid[]) AND is_active = TRUE',
        [brandId, outletIds]
      );
      return rows.map((r) => r.id);
    },

    async insertUser(client, { brandId, email, passwordHash, pinHash, fullName, role, isActive }) {
      const { rows } = await client.query(
        `INSERT INTO app_user (brand_id, email, password_hash, pin_hash, full_name, role, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [brandId, email, passwordHash, pinHash || null, fullName, role, isActive]
      );
      return rows[0].id;
    },

    async updateUser(client, userId, fields) {
      const sets = [];
      const values = [];
      let idx = 1;

      if (fields.fullName !== undefined) {
        sets.push(`full_name = $${idx++}`);
        values.push(fields.fullName);
      }
      if (fields.role !== undefined) {
        sets.push(`role = $${idx++}`);
        values.push(fields.role);
      }
      if (fields.isActive !== undefined) {
        sets.push(`is_active = $${idx++}`);
        values.push(fields.isActive);
      }
      if (fields.passwordHash !== undefined) {
        sets.push(`password_hash = $${idx++}`);
        values.push(fields.passwordHash);
      }
      if (fields.pinHash !== undefined) {
        sets.push(`pin_hash = $${idx++}`);
        values.push(fields.pinHash);
        sets.push('pin_changed_by_user = FALSE');
      }

      if (sets.length === 0) return;

      values.push(userId);
      await client.query(
        `UPDATE app_user SET ${sets.join(', ')} WHERE id = $${idx}`,
        values
      );
    },

    async replaceUserOutlets(client, userId, outletIds) {
      await client.query('DELETE FROM user_outlet WHERE user_id = $1', [userId]);
      if (outletIds.length > 0) {
        await client.query(
          `INSERT INTO user_outlet (user_id, outlet_id)
           SELECT $1, UNNEST($2::uuid[])
           ON CONFLICT DO NOTHING`,
          [userId, outletIds]
        );
      }
    },

    async hasUserReferences(client, userId) {
      const { rows } = await client.query(
        `SELECT EXISTS (SELECT 1 FROM orders WHERE created_by = $1)
             OR EXISTS (SELECT 1 FROM inventory_movement WHERE created_by = $1)
             OR EXISTS (SELECT 1 FROM payment WHERE recorded_by = $1)
             OR EXISTS (SELECT 1 FROM kot WHERE created_by = $1 OR started_by = $1 OR ready_by = $1)
             OR EXISTS (SELECT 1 FROM kot_status_history WHERE changed_by = $1)
             OR EXISTS (SELECT 1 FROM order_line_cancellation WHERE cancelled_by = $1)
             OR EXISTS (SELECT 1 FROM bill WHERE created_by = $1)
             OR EXISTS (SELECT 1 FROM audit_log WHERE actor_user_id = $1 OR impersonated_by = $1) AS used`,
        [userId]
      );
      return rows[0].used;
    },

    async deleteUserHard(client, userId, brandId) {
      await client.query('DELETE FROM user_outlet WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM app_user WHERE id = $1 AND brand_id = $2', [userId, brandId]);
    },

    async writeAuditLog(client, { brandId, outletId = null, actorUserId, action, entityType, entityId = null, metadata = {} }) {
      await client.query(
        `INSERT INTO audit_log (brand_id, outlet_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [brandId, outletId, actorUserId, action, entityType, entityId, JSON.stringify(metadata)]
      );
    },

    async listAuditLogs(brandId, { outletId, action, range = 'ALL', limit = 50 }) {
      const params = [brandId];
      const filters = ['al.brand_id = $1'];

      if (outletId) {
        params.push(outletId);
        filters.push(`(al.outlet_id = $${params.length} OR al.outlet_id IS NULL)`);
      }
      if (action) {
        params.push(action);
        filters.push(`al.action = $${params.length}`);
      }
      if (range === 'TODAY') {
        filters.push(
          `al.created_at >= (DATE_TRUNC('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`
        );
      } else if (range === 'YESTERDAY') {
        filters.push(
          `al.created_at >= (DATE_TRUNC('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' - INTERVAL '1 day')
           AND al.created_at < (DATE_TRUNC('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`
        );
      } else if (range === 'LAST_7_DAYS') {
        filters.push(
          `al.created_at >= (DATE_TRUNC('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' - INTERVAL '6 days')`
        );
      } else if (range === 'LAST_30_DAYS') {
        filters.push(
          `al.created_at >= (DATE_TRUNC('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' - INTERVAL '29 days')`
        );
      }

      params.push(limit);

      const { rows } = await dbPool.query(
        `SELECT
           al.id,
           al.brand_id,
           al.outlet_id,
           o.name AS outlet_name,
           al.actor_user_id,
           au.full_name AS actor_name,
           al.impersonated_by,
           al.action,
           al.entity_type,
           al.entity_id,
           al.metadata,
           al.created_at
         FROM audit_log al
         LEFT JOIN outlet o ON o.id = al.outlet_id
         LEFT JOIN app_user au ON au.id = al.actor_user_id
         WHERE ${filters.join(' AND ')}
         ORDER BY al.created_at DESC
         LIMIT $${params.length}`,
        params
      );
      return rows;
    },
  };
}
