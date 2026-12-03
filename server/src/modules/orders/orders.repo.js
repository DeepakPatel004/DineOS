export function createOrdersRepo(dbPool) {
  return {
    async findOutletForOrderCreation(client, outletId) {
      const { rows } = await client.query(
        'SELECT id, brand_id, code, name, is_active FROM outlet WHERE id = $1',
        [outletId]
      );
      return rows[0] || null;
    },

    async findTableInOutlet(client, tableId, outletId) {
      const { rows } = await client.query(
        'SELECT id, outlet_id, table_number, seating_capacity, is_active FROM dining_table WHERE id = $1 AND outlet_id = $2',
        [tableId, outletId]
      );
      return rows[0] || null;
    },

    async nextCounter(client, outletId, counterType, periodKey) {
      const { rows } = await client.query(
        'SELECT next_outlet_counter($1, $2, $3) AS val',
        [outletId, counterType, periodKey]
      );
      return rows[0].val;
    },

    async insertOrder(client, {
      brandId,
      outletId,
      orderNumber,
      orderType,
      tableId,
      guestCount,
      customerLabel,
      customerPhone,
      notes,
      createdBy,
    }) {
      const { rows } = await client.query(
        `INSERT INTO orders (
           brand_id, outlet_id, order_number, order_type, table_id, status,
           guest_count, customer_label, customer_phone, notes, created_by
         )
         VALUES ($1, $2, $3, $4, $5, 'DRAFT', $6, $7, $8, $9, $10)
         RETURNING id`,
        [
          brandId,
          outletId,
          orderNumber,
          orderType,
          tableId,
          guestCount,
          customerLabel || null,
          customerPhone || null,
          notes || '',
          createdBy,
        ]
      );
      return rows[0].id;
    },

    async findOrderOutlet(client, orderId) {
      const { rows } = await client.query(
        'SELECT id, outlet_id, brand_id FROM orders WHERE id = $1',
        [orderId]
      );
      return rows[0] || null;
    },

    async lockOrderById(client, orderId) {
      const { rows } = await client.query(
        `SELECT
           o.*,
           outl.code AS outlet_code,
           b.is_frozen AS bill_frozen
         FROM orders o
         JOIN outlet outl ON outl.id = o.outlet_id
         LEFT JOIN bill b ON b.order_id = o.id
         WHERE o.id = $1
         FOR UPDATE OF o`,
        [orderId]
      );
      return rows[0] || null;
    },

    async findOrderableMenuItemsByIds(client, outletId, menuItemIds) {
      if (menuItemIds.length === 0) return [];
      const { rows } = await client.query(
        `SELECT menu_item_id, name, is_orderable
         FROM v_outlet_menu
         WHERE outlet_id = $1 AND menu_item_id = ANY($2::uuid[])`,
        [outletId, menuItemIds]
      );
      return rows;
    },

    async clearDraftOrderLines(client, orderId) {
      await client.query(
        'DELETE FROM order_line WHERE order_id = $1 AND submitted_quantity = 0',
        [orderId]
      );
      await client.query(
        `UPDATE order_line
         SET quantity = submitted_quantity
         WHERE order_id = $1 AND quantity > submitted_quantity AND submitted_quantity > 0`,
        [orderId]
      );
    },

    async findOrderableMenuItem(client, outletId, menuItemId) {
      const { rows } = await client.query(
        `SELECT
           menu_item_id, name, base_price, tax_rate, is_orderable,
           item_discount_percent, item_discount_scope,
           category_discount_percent, category_discount_scope
         FROM v_outlet_menu
         WHERE outlet_id = $1 AND menu_item_id = $2`,
        [outletId, menuItemId]
      );
      return rows[0] || null;
    },

    async insertOrderLine(client, { orderId, outletId, menuItemId, itemName, unitPrice, taxRate, quantity, notes }) {
      const { rows } = await client.query(
        `INSERT INTO order_line (
           order_id, outlet_id, menu_item_id, item_name_snapshot,
           unit_price_snapshot, tax_rate_snapshot, quantity, notes
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [orderId, outletId, menuItemId, itemName, unitPrice, taxRate, quantity, notes || '']
      );
      return rows[0].id;
    },

    async lockOrderLines(client, orderId) {
      const { rows } = await client.query(
        `SELECT * FROM order_line WHERE order_id = $1 ORDER BY created_at ASC, id ASC FOR UPDATE`,
        [orderId]
      );
      return rows;
    },

    async lockOrderLineById(client, orderId, lineId) {
      const { rows } = await client.query(
        `SELECT * FROM order_line WHERE id = $1 AND order_id = $2 FOR UPDATE`,
        [lineId, orderId]
      );
      return rows[0] || null;
    },

    async updateOrderLine(client, lineId, { quantity, notes }) {
      const sets = [];
      const params = [];
      let idx = 1;
      if (quantity !== undefined) {
        sets.push(`quantity = $${idx++}`);
        params.push(quantity);
      }
      if (notes !== undefined) {
        sets.push(`notes = $${idx++}`);
        params.push(notes);
      }
      if (sets.length === 0) return;
      params.push(lineId);
      await client.query(`UPDATE order_line SET ${sets.join(', ')} WHERE id = $${idx}`, params);
    },

    async deleteOrderLine(client, lineId) {
      await client.query('DELETE FROM order_line WHERE id = $1', [lineId]);
    },

    async updateOrderFields(client, orderId, fields) {
      const sets = [];
      const params = [];
      let idx = 1;
      const map = {
        status: 'status',
        notes: 'notes',
        guestCount: 'guest_count',
        customerLabel: 'customer_label',
        customerPhone: 'customer_phone',
      };
      for (const [k, col] of Object.entries(map)) {
        if (fields[k] !== undefined) {
          sets.push(`${col} = $${idx++}`);
          params.push(fields[k]);
        }
      }
      if (sets.length === 0) return;
      params.push(orderId);
      await client.query(`UPDATE orders SET ${sets.join(', ')} WHERE id = $${idx}`, params);
    },

    async findRecipeComponentsForItems(client, menuItemIds) {
      if (menuItemIds.length === 0) return [];
      const { rows } = await client.query(
        `SELECT
           rc.menu_item_id,
           rc.ingredient_id,
           rc.quantity_per_unit,
           i.name AS ingredient_name,
           i.base_unit,
           i.low_stock_threshold
         FROM recipe_component rc
         JOIN ingredient i ON i.id = rc.ingredient_id
         WHERE rc.menu_item_id = ANY($1::uuid[])
         ORDER BY rc.ingredient_id ASC`,
        [menuItemIds]
      );
      return rows;
    },

    async lockIngredientBalancesAndPromised(client, outletId, ingredientIds) {
      if (ingredientIds.length === 0) return [];
      const sortedIds = [...new Set(ingredientIds)].sort();
      // Ensure balance rows exist in deterministic order before locking
      await client.query(
        `INSERT INTO outlet_inventory_balance (outlet_id, ingredient_id, balance)
         SELECT $1, id, 0
         FROM UNNEST($2::uuid[]) AS id
         ON CONFLICT (outlet_id, ingredient_id) DO NOTHING`,
        [outletId, sortedIds]
      );
      // Lock real balance rows in sorted order
      await client.query(
        `SELECT ingredient_id, balance
         FROM outlet_inventory_balance
         WHERE outlet_id = $1 AND ingredient_id = ANY($2::uuid[])
         ORDER BY ingredient_id ASC
         FOR UPDATE`,
        [outletId, sortedIds]
      );

      const { rows } = await client.query(
        `SELECT
           i.id AS ingredient_id,
           i.name AS ingredient_name,
           i.base_unit,
           COALESCE(oib.low_stock_threshold, i.low_stock_threshold)::numeric(14,3) AS low_stock_threshold,
           COALESCE(oib.balance, 0)::numeric(14,3) AS balance,
           COALESCE((
             SELECT SUM((kl.quantity - kl.cancelled_quantity) * krs.quantity_per_unit)
             FROM kot k
             JOIN kot_line kl ON kl.kot_id = k.id
             JOIN kot_recipe_snapshot krs ON krs.kot_line_id = kl.id
             WHERE k.outlet_id = $1
               AND k.status = 'NEW'
               AND krs.ingredient_id = i.id
               AND (kl.quantity - kl.cancelled_quantity) > 0
           ), 0)::numeric(14,3) AS promised_in_new_kots
         FROM ingredient i
         LEFT JOIN outlet_inventory_balance oib
           ON oib.outlet_id = $1 AND oib.ingredient_id = i.id
         WHERE i.id = ANY($2::uuid[])
         ORDER BY i.id ASC`,
        [outletId, sortedIds]
      );
      return rows;
    },

    async insertKot(client, { outletId, orderId, kotNumber, createdBy }) {
      const { rows } = await client.query(
        `INSERT INTO kot (outlet_id, order_id, kot_number, status, created_by)
         VALUES ($1, $2, $3, 'NEW', $4)
         RETURNING id, kot_number, status, created_at`,
        [outletId, orderId, kotNumber, createdBy]
      );
      return rows[0];
    },

    async insertKotLinesBatch(client, { kotId, outletId, orderId, items }) {
      if (items.length === 0) return [];
      const { rows } = await client.query(
        `INSERT INTO kot_line (
           kot_id, outlet_id, order_id, order_line_id, menu_item_id, item_name_snapshot, quantity, notes
         )
         SELECT $1, $2, $3, u.order_line_id, u.menu_item_id, u.item_name, u.quantity, u.notes
         FROM UNNEST($4::uuid[], $5::uuid[], $6::text[], $7::int[], $8::text[])
           AS u(order_line_id, menu_item_id, item_name, quantity, notes)
         RETURNING id, order_line_id, menu_item_id`,
        [
          kotId,
          outletId,
          orderId,
          items.map((i) => i.orderLineId),
          items.map((i) => i.menuItemId),
          items.map((i) => i.itemName),
          items.map((i) => i.quantity),
          items.map((i) => i.notes || ''),
        ]
      );
      return rows;
    },

    async insertKotRecipeSnapshotsBatch(client, { kotId, outletId, snapshots }) {
      if (snapshots.length === 0) return;
      await client.query(
        `INSERT INTO kot_recipe_snapshot (
           kot_id, kot_line_id, outlet_id, ingredient_id, ingredient_name_snapshot, base_unit_snapshot, quantity_per_unit
         )
         SELECT $1, u.kot_line_id, $2, u.ingredient_id, u.ingredient_name, u.base_unit, u.quantity_per_unit
         FROM UNNEST($3::uuid[], $4::uuid[], $5::text[], $6::text[], $7::numeric[])
           AS u(kot_line_id, ingredient_id, ingredient_name, base_unit, quantity_per_unit)`,
        [
          kotId,
          outletId,
          snapshots.map((s) => s.kotLineId),
          snapshots.map((s) => s.ingredientId),
          snapshots.map((s) => s.ingredientName),
          snapshots.map((s) => s.baseUnit),
          snapshots.map((s) => s.quantityPerUnit),
        ]
      );
    },

    async incrementOrderLinesSubmittedBatch(client, updates) {
      if (updates.length === 0) return;
      await client.query(
        `UPDATE order_line ol
         SET submitted_quantity = ol.submitted_quantity + u.delta
         FROM UNNEST($1::uuid[], $2::int[]) AS u(order_line_id, delta)
         WHERE ol.id = u.order_line_id`,
        [updates.map((u) => u.orderLineId), updates.map((u) => u.delta)]
      );
    },

    async findCancellableKotLines(client, orderId, orderLineId, kotLineId = null) {
      const params = [orderId, orderLineId];
      let extraFilter = '';
      if (kotLineId) {
        params.push(kotLineId);
        extraFilter = 'AND kl.id = $3';
      }

      const { rows } = await client.query(
        `SELECT
           kl.id AS kot_line_id,
           kl.kot_id,
           kl.quantity,
           kl.cancelled_quantity,
           (kl.quantity - kl.cancelled_quantity) AS active_qty,
           k.status AS kot_status,
           k.stock_posted_at
         FROM kot_line kl
         JOIN kot k ON k.id = kl.kot_id
         WHERE kl.order_id = $1
           AND kl.order_line_id = $2
           AND k.status IN ('NEW', 'PREPARING')
           AND (kl.quantity - kl.cancelled_quantity) > 0
           ${extraFilter}
         ORDER BY (CASE WHEN k.status = 'NEW' THEN 0 ELSE 1 END), kl.created_at ASC
         FOR UPDATE OF kl, k`,
        params
      );
      return rows;
    },

    async incrementKotLineCancelled(client, kotLineId, delta) {
      await client.query(
        'UPDATE kot_line SET cancelled_quantity = cancelled_quantity + $1 WHERE id = $2',
        [delta, kotLineId]
      );
    },

    async incrementOrderLineCancelled(client, orderLineId, delta) {
      await client.query(
        'UPDATE order_line SET cancelled_quantity = cancelled_quantity + $1 WHERE id = $2',
        [delta, orderLineId]
      );
    },

    async insertOrderLineCancellation(client, { outletId, orderId, orderLineId, kotId, kotLineId, cancelledQty, reason, cancelledBy, stockReversed }) {
      const { rows } = await client.query(
        `INSERT INTO order_line_cancellation (
           outlet_id, order_id, order_line_id, kot_id, kot_line_id,
           cancelled_qty, reason, cancelled_by, stock_reversed
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [outletId, orderId, orderLineId, kotId, kotLineId, cancelledQty, reason, cancelledBy, stockReversed]
      );
      return rows[0].id;
    },

    async findKotLineRecipeSnapshots(client, kotLineId) {
      const { rows } = await client.query(
        `SELECT ingredient_id, ingredient_name_snapshot, base_unit_snapshot, quantity_per_unit
         FROM kot_recipe_snapshot
         WHERE kot_line_id = $1
         ORDER BY ingredient_id ASC`,
        [kotLineId]
      );
      return rows;
    },

    async insertCancelReversalMovement(client, { outletId, ingredientId, quantityDelta, reason, cancellationId, createdBy }) {
      await client.query(
        `INSERT INTO inventory_movement (
           outlet_id, ingredient_id, movement_type, quantity_delta, reason, cancellation_id, created_by
         )
         VALUES ($1, $2, 'CANCEL_REVERSAL', $3, $4, $5, $6)`,
        [outletId, ingredientId, quantityDelta, reason, cancellationId, createdBy]
      );
    },

    async getKotActiveRemaining(client, kotId) {
      const { rows } = await client.query(
        `SELECT COALESCE(SUM(quantity - cancelled_quantity), 0)::int AS remaining
         FROM kot_line
         WHERE kot_id = $1`,
        [kotId]
      );
      return rows[0].remaining;
    },

    async markKotCancelled(client, kotId) {
      await client.query(`UPDATE kot SET status = 'CANCELLED' WHERE id = $1`, [kotId]);
    },

    async checkOrderReadyForBilling(client, orderId) {
      const { rows } = await client.query(
        `SELECT
           EXISTS (SELECT 1 FROM order_line WHERE order_id = $1 AND quantity > submitted_quantity) AS has_unsubmitted,
           EXISTS (
             SELECT 1 FROM kot k JOIN kot_line kl ON kl.kot_id = k.id
             WHERE k.order_id = $1 AND (kl.quantity - kl.cancelled_quantity) > 0 AND k.status <> 'READY'
           ) AS has_unready,
           EXISTS (
             SELECT 1 FROM order_line WHERE order_id = $1 AND (quantity - cancelled_quantity) > 0
           ) AS has_active_items`,
        [orderId]
      );
      return rows[0];
    },

    async listOrders(db, { outletIds, status, orderType, activeOnly }) {
      const params = [outletIds];
      const filters = ['o.outlet_id = ANY($1::uuid[])'];

      if (status) {
        params.push(status);
        filters.push(`o.status = $${params.length}`);
      }
      if (orderType) {
        params.push(orderType);
        filters.push(`o.order_type = $${params.length}`);
      }
      if (activeOnly) {
        filters.push(`o.status IN ('DRAFT', 'ACTIVE', 'READY_FOR_BILLING')`);
      }

      const { rows } = await db.query(
        `SELECT
           o.id,
           o.outlet_id,
           o.order_number,
           o.order_type,
           o.table_id,
           dt.table_number,
           dt.floor_name,
           o.status,
           o.guest_count,
           o.customer_label,
           o.customer_phone,
           o.discount_type,
           o.discount_value,
           o.notes,
           o.opened_at,
           o.closed_at,
           u.full_name AS server_name,
           COALESCE(b.is_frozen, FALSE) AS bill_frozen,
           b.bill_number,
           b.subtotal AS bill_subtotal,
           b.discount_amount AS bill_discount_amount,
           b.tax_amount AS bill_tax_amount,
           b.payable_amount AS bill_payable_amount,
           COALESCE(b.paid_amount, 0)::numeric(12,2) AS bill_paid_amount,
           COALESCE(ol_agg.subtotal, 0)::numeric(12,2) AS subtotal,
           COALESCE(ol_agg.tax_amount, 0)::numeric(12,2) AS tax_amount,
           COALESCE(ol_agg.item_count, 0)::int AS item_count,
           COALESCE(ol_agg.calc_lines_json, '[]'::json) AS calc_lines_json
         FROM orders o
         LEFT JOIN dining_table dt ON dt.id = o.table_id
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
                 'itemNameSnapshot', ol.item_name_snapshot,
                 'quantity', (ol.quantity - ol.cancelled_quantity),
                 'cancelledQuantity', 0,
                 'unitPriceSnapshot', ol.unit_price_snapshot,
                 'taxRateSnapshot', ol.tax_rate_snapshot
               )
               ORDER BY ol.created_at ASC, ol.id ASC
             ) FILTER (WHERE (ol.quantity - ol.cancelled_quantity) > 0) AS calc_lines_json
           FROM order_line ol
           WHERE ol.order_id = o.id
         ) ol_agg ON TRUE
         WHERE ${filters.join(' AND ')}
         ORDER BY o.opened_at DESC
         LIMIT 100`,
        params
      );
      return rows;
    },

    async getOrderDetail(client, orderId) {
      const { rows } = await client.query(
        `SELECT
           o.*,
           dt.table_number,
           dt.floor_name,
           u.full_name AS server_name,
           b.id AS bill_id,
           b.bill_number,
           b.payable_amount,
           b.paid_amount,
           COALESCE(b.is_frozen, FALSE) AS bill_frozen,
           COALESCE((
             SELECT JSON_AGG(line_obj ORDER BY line_obj->>'created_at' ASC, line_obj->>'id' ASC)
             FROM (
               SELECT JSON_BUILD_OBJECT(
                 'id', ol.id,
                 'order_id', ol.order_id,
                 'menu_item_id', ol.menu_item_id,
                 'item_name_snapshot', ol.item_name_snapshot,
                 'unit_price_snapshot', ol.unit_price_snapshot,
                 'tax_rate_snapshot', ol.tax_rate_snapshot,
                 'quantity', ol.quantity,
                 'submitted_quantity', ol.submitted_quantity,
                 'cancelled_quantity', ol.cancelled_quantity,
                 'notes', ol.notes,
                 'created_at', ol.created_at,
                 'kot_stage', COALESCE((
                   SELECT CASE
                     WHEN BOOL_OR(k.status = 'NEW') THEN 'NEW'
                     WHEN BOOL_OR(k.status = 'PREPARING') THEN 'PREPARING'
                     WHEN BOOL_OR(k.status = 'READY') THEN 'READY'
                     ELSE 'NONE'
                   END
                   FROM kot_line kl
                   JOIN kot k ON k.id = kl.kot_id
                   WHERE kl.order_line_id = ol.id AND (kl.quantity - kl.cancelled_quantity) > 0
                 ), 'NONE'),
                 'unready_cancellable_qty', COALESCE((
                   SELECT SUM(kl.quantity - kl.cancelled_quantity)::int
                   FROM kot_line kl
                   JOIN kot k ON k.id = kl.kot_id
                   WHERE kl.order_line_id = ol.id
                     AND k.status IN ('NEW', 'PREPARING')
                     AND (kl.quantity - kl.cancelled_quantity) > 0
                 ), 0)
               ) AS line_obj
               FROM order_line ol
               WHERE ol.order_id = o.id
             ) sub_lines
           ), '[]'::json) AS lines_json,
           COALESCE((
             SELECT JSON_AGG(kot_obj ORDER BY kot_obj->>'created_at' ASC)
             FROM (
               SELECT JSON_BUILD_OBJECT(
                 'id', k.id,
                 'kot_number', k.kot_number,
                 'status', k.status,
                 'stock_posted_at', k.stock_posted_at,
                 'created_at', k.created_at,
                 'started_at', k.started_at,
                 'ready_at', k.ready_at,
                 'cancelled_at', k.cancelled_at,
                 'lines', COALESCE(
                   JSON_AGG(
                     JSON_BUILD_OBJECT(
                       'id', kl.id,
                       'orderLineId', kl.order_line_id,
                       'menuItemId', kl.menu_item_id,
                       'itemName', kl.item_name_snapshot,
                       'quantity', kl.quantity,
                       'cancelledQuantity', kl.cancelled_quantity,
                       'activeQuantity', (kl.quantity - kl.cancelled_quantity),
                       'notes', kl.notes
                     ) ORDER BY kl.created_at ASC
                   ) FILTER (WHERE kl.id IS NOT NULL),
                   '[]'::json
                 )
               ) AS kot_obj
               FROM kot k
               LEFT JOIN kot_line kl ON kl.kot_id = k.id
               WHERE k.order_id = o.id
               GROUP BY k.id
             ) sub_kots
           ), '[]'::json) AS kots_json,
           COALESCE((
             SELECT JSON_AGG(
               JSON_BUILD_OBJECT(
                 'id', olc.id,
                 'order_line_id', olc.order_line_id,
                 'kot_id', olc.kot_id,
                 'kot_line_id', olc.kot_line_id,
                 'cancelled_qty', olc.cancelled_qty,
                 'reason', olc.reason,
                 'stock_reversed', olc.stock_reversed,
                 'created_at', olc.created_at,
                 'cancelled_by_name', cu.full_name
               ) ORDER BY olc.created_at ASC
             )
             FROM order_line_cancellation olc
             LEFT JOIN app_user cu ON cu.id = olc.cancelled_by
             WHERE olc.order_id = o.id
           ), '[]'::json) AS cancellations_json
         FROM orders o
         LEFT JOIN dining_table dt ON dt.id = o.table_id
         LEFT JOIN app_user u ON u.id = o.created_by
         LEFT JOIN bill b ON b.order_id = o.id
         WHERE o.id = $1`,
        [orderId]
      );

      const order = rows[0];
      if (!order) return null;

      return {
        order,
        lines: order.lines_json || [],
        kots: order.kots_json || [],
        cancellations: order.cancellations_json || [],
      };
    },

    async getOrderHistory(db, orderId) {
      const statusHist = await db.query(
        `SELECT
           k.kot_number,
           ksh.id,
           ksh.kot_id,
           ksh.from_status,
           ksh.to_status,
           ksh.changed_at,
           u.full_name AS changed_by_name
         FROM kot_status_history ksh
         JOIN kot k ON k.id = ksh.kot_id
         LEFT JOIN app_user u ON u.id = ksh.changed_by
         WHERE k.order_id = $1
         ORDER BY ksh.changed_at ASC`,
        [orderId]
      );

      const cancellations = await db.query(
        `SELECT
           olc.*,
           ol.item_name_snapshot,
           u.full_name AS cancelled_by_name
         FROM order_line_cancellation olc
         JOIN order_line ol ON ol.id = olc.order_line_id
         LEFT JOIN app_user u ON u.id = olc.cancelled_by
         WHERE olc.order_id = $1
         ORDER BY olc.created_at ASC`,
        [orderId]
      );

      const payments = await db.query(
        `SELECT p.*, u.full_name AS recorded_by_name
         FROM payment p
         LEFT JOIN app_user u ON u.id = p.recorded_by
         WHERE p.order_id = $1
         ORDER BY p.created_at ASC`,
        [orderId]
      );

      return {
        kotStatusHistory: statusHist.rows,
        cancellations: cancellations.rows,
        payments: payments.rows,
      };
    },

    async deleteUnfrozenBill(client, orderId) {
      await client.query(
        'DELETE FROM bill WHERE order_id = $1 AND is_frozen = FALSE',
        [orderId]
      );
    },

    async hasOrderPayments(client, orderId) {
      const { rows } = await client.query(
        'SELECT EXISTS (SELECT 1 FROM payment WHERE order_id = $1) AS has_payments',
        [orderId]
      );
      return Boolean(rows[0]?.has_payments);
    },

    async cancelEmptyOrderStatus(client, orderId) {
      await client.query(
        `UPDATE kot SET status = 'CANCELLED' WHERE order_id = $1 AND status <> 'CANCELLED'`,
        [orderId]
      );
      await client.query(
        `UPDATE orders SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1`,
        [orderId]
      );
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
