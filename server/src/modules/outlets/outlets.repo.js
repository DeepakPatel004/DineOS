export function createOutletsRepo(dbPool) {
  return {
    async listOutletsForIds(outletIds) {
      if (!outletIds || outletIds.length === 0) return [];
      const { rows } = await dbPool.query(
        `SELECT
           o.id,
           o.brand_id,
           b.name AS brand_name,
           o.name,
           o.code,
           o.address,
           o.is_active,
           o.created_at
         FROM outlet o
         JOIN brand b ON b.id = o.brand_id
         WHERE o.id = ANY($1::uuid[])
         ORDER BY o.code ASC`,
        [outletIds]
      );
      return rows;
    },

    async findOutletById(outletId) {
      const { rows } = await dbPool.query(
        `SELECT
           o.id,
           o.brand_id,
           b.name AS brand_name,
           o.name,
           o.code,
           o.address,
           o.is_active,
           o.created_at
         FROM outlet o
         JOIN brand b ON b.id = o.brand_id
         WHERE o.id = $1`,
        [outletId]
      );
      return rows[0] || null;
    },

    async listUsersByOutlet(outletId) {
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
             ARRAY_AGG(uo2.outlet_id) FILTER (WHERE uo2.outlet_id IS NOT NULL),
             ARRAY[]::uuid[]
           ) AS assigned_outlet_ids
         FROM app_user u
         JOIN user_outlet uo ON uo.user_id = u.id AND uo.outlet_id = $1
         LEFT JOIN user_outlet uo2 ON uo2.user_id = u.id
         GROUP BY u.id
         ORDER BY u.role ASC, u.full_name ASC`,
        [outletId]
      );
      return rows;
    },
  };
}
