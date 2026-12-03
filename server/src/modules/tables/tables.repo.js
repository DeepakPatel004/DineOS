export function createTablesRepo(dbPool) {
  return {
    async listFloorsByOutlet(outletId) {
      const { rows } = await dbPool.query(
        `SELECT
           dt.floor_name,
           COUNT(*)::int AS table_count,
           COUNT(*) FILTER (WHERE o.id IS NULL)::int AS available_count,
           COUNT(*) FILTER (WHERE o.status IN ('DRAFT', 'ACTIVE'))::int AS occupied_count,
           COUNT(*) FILTER (WHERE o.status = 'READY_FOR_BILLING')::int AS bill_pending_count
         FROM dining_table dt
         LEFT JOIN orders o
           ON o.table_id = dt.id
          AND o.order_type = 'DINE_IN'
          AND o.status IN ('DRAFT', 'ACTIVE', 'READY_FOR_BILLING')
         WHERE dt.outlet_id = $1 AND dt.is_active = TRUE
         GROUP BY dt.floor_name
         ORDER BY MIN(dt.table_number) ASC`,
        [outletId]
      );
      return rows;
    },

    async listTablesByOutlet(outletId, { includeInactive = false } = {}) {
      const filters = ['dt.outlet_id = $1'];
      if (!includeInactive) {
        filters.push('dt.is_active = TRUE');
      }

      const { rows } = await dbPool.query(
        `SELECT
           dt.id,
           dt.outlet_id,
           dt.table_number,
           dt.floor_name,
           dt.seating_capacity,
           dt.shape,
           dt.pos_x,
           dt.pos_y,
           dt.width,
           dt.height,
           dt.is_active,
           o.id AS order_id,
           o.order_number,
           o.order_type,
           o.status AS order_status,
           o.guest_count,
           o.opened_at,
           o.notes AS order_notes,
           o.discount_type AS order_discount_type,
           o.discount_value AS order_discount_value,
           b.bill_number,
           COALESCE(b.is_frozen, FALSE) AS bill_frozen,
           b.subtotal AS bill_subtotal,
           b.discount_amount AS bill_discount_amount,
           b.tax_amount AS bill_tax_amount,
           b.payable_amount AS bill_payable_amount,
           COALESCE(b.paid_amount, 0)::numeric(12,2) AS bill_paid_amount,
           u.full_name AS server_name,
           COALESCE(ol_agg.subtotal, 0)::numeric(12,2) AS order_subtotal,
           COALESCE(ol_agg.tax_amount, 0)::numeric(12,2) AS order_tax_amount,
           COALESCE(ol_agg.item_count, 0)::int AS order_item_count,
           COALESCE(ol_agg.items_json, '[]'::json) AS active_items_json,
           COALESCE(kot_agg.total_kots, 0)::int AS total_kots,
           COALESCE(kot_agg.pending_count, 0)::int AS pending_kots,
           COALESCE(kot_agg.preparing_count, 0)::int AS preparing_kots,
           COALESCE(kot_agg.ready_count, 0)::int AS ready_kots
         FROM dining_table dt
         LEFT JOIN orders o
           ON o.table_id = dt.id
          AND o.order_type = 'DINE_IN'
          AND o.status IN ('DRAFT', 'ACTIVE', 'READY_FOR_BILLING')
         LEFT JOIN app_user u ON u.id = o.created_by
         LEFT JOIN bill b ON b.order_id = o.id
         LEFT JOIN LATERAL (
           SELECT
             SUM((ol.quantity - ol.cancelled_quantity) * ol.unit_price_snapshot) AS subtotal,
             SUM(ROUND(((ol.quantity - ol.cancelled_quantity) * ol.unit_price_snapshot * ol.tax_rate_snapshot) / 100.0, 2)) AS tax_amount,
             SUM(ol.quantity - ol.cancelled_quantity) AS item_count,
             JSON_AGG(
               JSON_BUILD_OBJECT(
                 'id', ol.id,
                 'menuItemId', ol.menu_item_id,
                 'name', ol.item_name_snapshot,
                 'quantity', (ol.quantity - ol.cancelled_quantity),
                 'unitPrice', ol.unit_price_snapshot,
                 'taxRate', ol.tax_rate_snapshot,
                 'submittedQuantity', ol.submitted_quantity,
                 'status', CASE WHEN ol.submitted_quantity = 0 THEN 'DRAFT' ELSE 'SUBMITTED' END,
                 'notes', ol.notes
               )
               ORDER BY ol.created_at ASC, ol.id ASC
             ) FILTER (WHERE (ol.quantity - ol.cancelled_quantity) > 0) AS items_json
           FROM order_line ol
           WHERE ol.order_id = o.id
         ) ol_agg ON o.id IS NOT NULL
         LEFT JOIN LATERAL (
           SELECT
             COUNT(*) FILTER (WHERE k.status <> 'CANCELLED') AS total_kots,
             COUNT(*) FILTER (WHERE k.status = 'NEW') AS pending_count,
             COUNT(*) FILTER (WHERE k.status = 'PREPARING') AS preparing_count,
             COUNT(*) FILTER (WHERE k.status = 'READY') AS ready_count
           FROM kot k
           WHERE k.order_id = o.id
         ) kot_agg ON o.id IS NOT NULL
         WHERE ${filters.join(' AND ')}
         ORDER BY dt.table_number ASC`,
        [outletId]
      );
      return rows;
    },

    async findTableByIdInBrand(client, tableId, brandId) {
      const { rows } = await client.query(
        `SELECT
           dt.id,
           dt.outlet_id,
           o.brand_id,
           dt.table_number,
           dt.floor_name,
           dt.seating_capacity,
           dt.shape,
           dt.pos_x,
           dt.pos_y,
           dt.width,
           dt.height,
           dt.is_active,
           EXISTS (
             SELECT 1 FROM orders ord
             WHERE ord.table_id = dt.id
               AND ord.order_type = 'DINE_IN'
               AND ord.status IN ('DRAFT', 'ACTIVE', 'READY_FOR_BILLING')
           ) AS has_open_order
         FROM dining_table dt
         JOIN outlet o ON o.id = dt.outlet_id
         WHERE dt.id = $1 AND o.brand_id = $2`,
        [tableId, brandId]
      );
      return rows[0] || null;
    },

    async lockActiveFloorTables(client, outletId, floorName) {
      const { rows } = await client.query(
        `SELECT id, table_number, floor_name, pos_x, pos_y, width, height
         FROM dining_table
         WHERE outlet_id = $1 AND LOWER(floor_name) = LOWER($2) AND is_active = TRUE
         ORDER BY id ASC
         FOR UPDATE`,
        [outletId, floorName]
      );
      return rows;
    },

    async insertTable(client, { outletId, tableNumber, floorName, seatingCapacity, shape, posX, posY, width, height, isActive }) {
      const { rows } = await client.query(
        `INSERT INTO dining_table (
           outlet_id, table_number, floor_name, seating_capacity, shape, pos_x, pos_y, width, height, is_active
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, outlet_id, table_number, floor_name, seating_capacity, shape, pos_x, pos_y, width, height, is_active, created_at, updated_at`,
        [outletId, tableNumber, floorName, seatingCapacity, shape, posX, posY, width, height, isActive]
      );
      return rows[0];
    },

    async findTableByOutletFloorAndNumber(client, outletId, floorName, tableNumber) {
      const { rows } = await client.query(
        `SELECT id, outlet_id, table_number, floor_name, is_active
         FROM dining_table
         WHERE outlet_id = $1
           AND LOWER(floor_name) = LOWER($2)
           AND LOWER(table_number) = LOWER($3)
         LIMIT 1
         FOR UPDATE`,
        [outletId, floorName, tableNumber]
      );
      return rows[0] || null;
    },

    async updateTable(client, tableId, fields) {
      const sets = [];
      const params = [];
      let idx = 1;

      const map = {
        tableNumber: 'table_number',
        floorName: 'floor_name',
        seatingCapacity: 'seating_capacity',
        shape: 'shape',
        posX: 'pos_x',
        posY: 'pos_y',
        width: 'width',
        height: 'height',
        isActive: 'is_active',
      };

      for (const [key, column] of Object.entries(map)) {
        if (fields[key] !== undefined) {
          sets.push(`${column} = $${idx++}`);
          params.push(fields[key]);
        }
      }

      if (sets.length === 0) return null;

      params.push(tableId);
      const { rows } = await client.query(
        `UPDATE dining_table
         SET ${sets.join(', ')}
         WHERE id = $${idx}
         RETURNING id, outlet_id, table_number, floor_name, seating_capacity, shape, pos_x, pos_y, width, height, is_active, created_at, updated_at`,
        params
      );
      return rows[0];
    },

    async writeAuditLog(client, { brandId, outletId, actorUserId, action, entityType, entityId, metadata = {} }) {
      await client.query(
        `INSERT INTO audit_log (brand_id, outlet_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [brandId, outletId, actorUserId, action, entityType, entityId, JSON.stringify(metadata)]
      );
    },

    async hasTableOrderHistory(client, tableId) {
      const { rows } = await client.query(
        'SELECT EXISTS (SELECT 1 FROM orders WHERE table_id = $1) AS used',
        [tableId]
      );
      return rows[0].used;
    },

    async deleteTableHard(client, tableId) {
      await client.query('DELETE FROM dining_table WHERE id = $1', [tableId]);
    },

    async listOutletTablesRaw(client, outletId) {
      const { rows } = await client.query(
        `SELECT
           dt.id, dt.floor_name, dt.table_number, dt.is_active,
           EXISTS (
             SELECT 1 FROM orders ord
             WHERE ord.table_id = dt.id
               AND ord.order_type = 'DINE_IN'
               AND ord.status IN ('DRAFT', 'ACTIVE', 'READY_FOR_BILLING')
           ) AS has_open_order,
           EXISTS (SELECT 1 FROM orders ord WHERE ord.table_id = dt.id) AS has_history
         FROM dining_table dt
         WHERE dt.outlet_id = $1 AND dt.is_active = TRUE
         FOR UPDATE OF dt`,
        [outletId]
      );
      return rows;
    },

    async renameFloorTables(client, outletId, tableIds, newFloorName) {
      if (!tableIds || tableIds.length === 0) return;
      await client.query(
        `UPDATE dining_table
         SET floor_name = $2, updated_at = NOW()
         WHERE outlet_id = $1 AND id = ANY($3::uuid[])`,
        [outletId, newFloorName, tableIds]
      );
    },
  };
}
