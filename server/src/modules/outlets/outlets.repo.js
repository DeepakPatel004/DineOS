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

    async listBrandOutlets(brandId, { includeInactive = false } = {}) {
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
         WHERE o.brand_id = $1
           ${includeInactive ? '' : 'AND o.is_active = TRUE'}
         ORDER BY o.code ASC`,
        [brandId]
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

    async insertOutlet(client, { brandId, name, code, address = '', isActive = true }) {
      const { rows } = await client.query(
        `INSERT INTO outlet (brand_id, name, code, address, is_active)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [brandId, name, code.toUpperCase(), address, isActive]
      );
      return rows[0].id;
    },

    async initOutletStarterData(client, { brandId, outletId }) {
      const starterTables = [
        { num: 'T01', cap: 2, shape: 'round', x: 180, y: 200, w: 100, h: 100 },
        { num: 'T02', cap: 4, shape: 'square', x: 380, y: 200, w: 108, h: 98 },
        { num: 'T03', cap: 4, shape: 'square', x: 580, y: 200, w: 108, h: 98 },
        { num: 'T04', cap: 6, shape: 'rectangle', x: 800, y: 200, w: 168, h: 94 },
      ];
      for (const t of starterTables) {
        await client.query(
          `INSERT INTO dining_table (
             outlet_id, table_number, floor_name, seating_capacity, shape, pos_x, pos_y, width, height
           )
           VALUES ($1, $2, 'Main Dining', $3, $4, $5, $6, $7, $8)
           ON CONFLICT DO NOTHING`,
          [outletId, t.num, t.cap, t.shape, t.x, t.y, t.w, t.h]
        );
      }

      await client.query(
        `INSERT INTO outlet_inventory_balance (outlet_id, ingredient_id, balance)
         SELECT $1, id, 0
         FROM ingredient
         WHERE brand_id = $2
         ON CONFLICT DO NOTHING`,
        [outletId, brandId]
      );
    },

    async updateOutlet(client, outletId, brandId, fields) {
      const sets = [];
      const params = [];
      let idx = 1;

      if (fields.name !== undefined) {
        sets.push(`name = $${idx++}`);
        params.push(fields.name);
      }
      if (fields.code !== undefined) {
        sets.push(`code = $${idx++}`);
        params.push(fields.code.toUpperCase());
      }
      if (fields.address !== undefined) {
        sets.push(`address = $${idx++}`);
        params.push(fields.address);
      }
      if (fields.isActive !== undefined) {
        sets.push(`is_active = $${idx++}`);
        params.push(fields.isActive);
      }

      if (sets.length === 0) return true;

      params.push(outletId, brandId);
      const { rowCount } = await client.query(
        `UPDATE outlet
         SET ${sets.join(', ')}, updated_at = NOW()
         WHERE id = $${idx++} AND brand_id = $${idx}`,
        params
      );
      return rowCount > 0;
    },

    async countOpenOrders(client, outletId) {
      const { rows } = await client.query(
        `SELECT COUNT(*)::int AS cnt
         FROM orders
         WHERE outlet_id = $1 AND status IN ('DRAFT', 'ACTIVE', 'READY_FOR_BILLING')`,
        [outletId]
      );
      return rows[0].cnt;
    },

    async countBrandOutlets(client, brandId) {
      const { rows } = await client.query(
        'SELECT COUNT(*)::int AS cnt FROM outlet WHERE brand_id = $1 AND is_active = TRUE',
        [brandId]
      );
      return rows[0].cnt;
    },

    async hasHistoricalRecords(client, outletId) {
      const { rows } = await client.query(
        `SELECT EXISTS (SELECT 1 FROM orders WHERE outlet_id = $1)
             OR EXISTS (SELECT 1 FROM inventory_movement WHERE outlet_id = $1) AS used`,
        [outletId]
      );
      return rows[0].used;
    },

    async deleteOutletHard(client, outletId, brandId) {
      await client.query('DELETE FROM dining_table WHERE outlet_id = $1', [outletId]);
      await client.query('DELETE FROM outlet_inventory_balance WHERE outlet_id = $1', [outletId]);
      await client.query('DELETE FROM outlet WHERE id = $1 AND brand_id = $2', [outletId, brandId]);
    },

    async findOutletWithClient(client, outletId) {
      const { rows } = await client.query(
        `SELECT
           o.id, o.brand_id, b.name AS brand_name, o.name, o.code, o.address, o.is_active, o.created_at
         FROM outlet o
         JOIN brand b ON b.id = o.brand_id
         WHERE o.id = $1`,
        [outletId]
      );
      return rows[0] || null;
    },

    async writeAuditLog(client, { brandId, outletId = null, actorUserId, action, entityType, entityId = null, metadata = {} }) {
      await client.query(
        `INSERT INTO audit_log (brand_id, outlet_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [brandId, outletId, actorUserId, action, entityType, entityId, JSON.stringify(metadata)]
      );
    },
  };
}
