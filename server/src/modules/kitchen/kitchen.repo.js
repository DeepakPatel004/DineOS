export function createKitchenRepo(dbPool) {
  return {
    async listTickets(db, { outletIds, status, includeCancelled = true, window = null }) {
      const params = [outletIds];
      const filters = ['k.outlet_id = ANY($1::uuid[])'];

      if (status) {
        params.push(status);
        filters.push(`k.status = $${params.length}`);
      } else if (!includeCancelled) {
        filters.push(`k.status <> 'CANCELLED'`);
      }

      if (window === 'LIVE') {
        filters.push(
          `(k.status IN ('NEW', 'PREPARING') OR (k.status = 'READY' AND o.status <> 'CLOSED'))`
        );
      } else if (window === 'TODAY') {
        filters.push(
          `(k.status IN ('NEW', 'PREPARING') OR k.created_at >= (DATE_TRUNC('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'))`
        );
      } else if (window === 'LAST_7_DAYS') {
        filters.push(
          `k.created_at >= (DATE_TRUNC('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' - INTERVAL '6 days')`
        );
      } else if (window === 'LAST_30_DAYS') {
        filters.push(
          `k.created_at >= (DATE_TRUNC('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' - INTERVAL '29 days')`
        );
      }

      const { rows } = await db.query(
        `SELECT
           k.id,
           k.kot_number,
           k.outlet_id,
           outl.name AS outlet_name,
           outl.code AS outlet_code,
           k.order_id,
           o.order_number,
           o.order_type,
           o.status AS order_status,
           dt.table_number,
           dt.floor_name,
           o.customer_label,
           k.status,
           k.stock_posted_at,
           k.created_at,
           k.started_at,
           k.ready_at,
           k.cancelled_at,
           COALESCE((
             SELECT JSON_AGG(
               JSON_BUILD_OBJECT(
                 'id', kl.id,
                 'orderLineId', kl.order_line_id,
                 'itemId', kl.menu_item_id,
                 'nameSnapshot', kl.item_name_snapshot,
                 'quantity', kl.quantity,
                 'cancelledQuantity', kl.cancelled_quantity,
                 'activeQuantity', (kl.quantity - kl.cancelled_quantity),
                 'notes', kl.notes,
                 'recipeSnapshot', COALESCE((
                   SELECT JSON_AGG(
                     JSON_BUILD_OBJECT(
                       'ingredientId', krs.ingredient_id,
                       'ingredientName', krs.ingredient_name_snapshot,
                       'baseUnit', krs.base_unit_snapshot,
                       'quantityPerDish', krs.quantity_per_unit
                     ) ORDER BY krs.ingredient_name_snapshot ASC
                   )
                   FROM kot_recipe_snapshot krs
                   WHERE krs.kot_line_id = kl.id
                 ), '[]'::json)
               ) ORDER BY kl.created_at ASC
             )
             FROM kot_line kl
             WHERE kl.kot_id = k.id
           ), '[]'::json) AS lines_json
         FROM kot k
         JOIN outlet outl ON outl.id = k.outlet_id
         JOIN orders o ON o.id = k.order_id
         LEFT JOIN dining_table dt ON dt.id = o.table_id
         WHERE ${filters.join(' AND ')}
         ORDER BY k.created_at ASC`,
        params
      );

      return rows;
    },

    async getTicketDetail(db, ticketId) {
      const { rows } = await db.query(
        `SELECT
           k.id,
           k.kot_number,
           k.outlet_id,
           outl.name AS outlet_name,
           outl.code AS outlet_code,
           k.order_id,
           o.order_number,
           o.order_type,
           dt.table_number,
           dt.floor_name,
           o.customer_label,
           k.status,
           k.stock_posted_at,
           k.created_at,
           k.started_at,
           k.ready_at,
           k.cancelled_at,
           COALESCE((
             SELECT JSON_AGG(
               JSON_BUILD_OBJECT(
                 'id', kl.id,
                 'orderLineId', kl.order_line_id,
                 'itemId', kl.menu_item_id,
                 'nameSnapshot', kl.item_name_snapshot,
                 'quantity', kl.quantity,
                 'cancelledQuantity', kl.cancelled_quantity,
                 'activeQuantity', (kl.quantity - kl.cancelled_quantity),
                 'notes', kl.notes,
                 'recipeSnapshot', COALESCE((
                   SELECT JSON_AGG(
                     JSON_BUILD_OBJECT(
                       'ingredientId', krs.ingredient_id,
                       'ingredientName', krs.ingredient_name_snapshot,
                       'baseUnit', krs.base_unit_snapshot,
                       'quantityPerDish', krs.quantity_per_unit
                     ) ORDER BY krs.ingredient_name_snapshot ASC
                   )
                   FROM kot_recipe_snapshot krs
                   WHERE krs.kot_line_id = kl.id
                 ), '[]'::json)
               ) ORDER BY kl.created_at ASC
             )
             FROM kot_line kl
             WHERE kl.kot_id = k.id
           ), '[]'::json) AS lines_json,
           COALESCE((
             SELECT JSON_AGG(
               JSON_BUILD_OBJECT(
                 'id', ksh.id,
                 'fromStatus', ksh.from_status,
                 'toStatus', ksh.to_status,
                 'changedByName', COALESCE(u.full_name, 'System'),
                 'changedAt', ksh.changed_at
               ) ORDER BY ksh.changed_at ASC
             )
             FROM kot_status_history ksh
             LEFT JOIN app_user u ON u.id = ksh.changed_by
             WHERE ksh.kot_id = k.id
           ), '[]'::json) AS status_history_json
         FROM kot k
         JOIN outlet outl ON outl.id = k.outlet_id
         JOIN orders o ON o.id = k.order_id
         LEFT JOIN dining_table dt ON dt.id = o.table_id
         WHERE k.id = $1`,
        [ticketId]
      );
      return rows[0] || null;
    },

    async lockKotById(client, ticketId) {
      const { rows } = await client.query(
        `SELECT id, outlet_id, order_id, kot_number, status, stock_posted_at
         FROM kot
         WHERE id = $1
         FOR UPDATE`,
        [ticketId]
      );
      return rows[0] || null;
    },

    async findKotActiveRecipeNeeds(client, kotId) {
      const { rows } = await client.query(
        `SELECT
           kl.id AS kot_line_id,
           (kl.quantity - kl.cancelled_quantity)::int AS active_qty,
           krs.ingredient_id,
           krs.ingredient_name_snapshot,
           krs.base_unit_snapshot,
           krs.quantity_per_unit
         FROM kot_line kl
         LEFT JOIN kot_recipe_snapshot krs ON krs.kot_line_id = kl.id
         WHERE kl.kot_id = $1
           AND (kl.quantity - kl.cancelled_quantity) > 0
         ORDER BY krs.ingredient_id ASC NULLS LAST`,
        [kotId]
      );
      return rows;
    },

    async getKotActiveQuantitySum(client, kotId) {
      const { rows } = await client.query(
        `SELECT COALESCE(SUM(quantity - cancelled_quantity), 0)::int AS active_qty
         FROM kot_line
         WHERE kot_id = $1`,
        [kotId]
      );
      return rows[0].active_qty;
    },

    async lockBalancesInOrder(client, outletId, sortedIngredientIds) {
      if (sortedIngredientIds.length === 0) return [];
      // Ensure balance rows exist first in fixed order
      await client.query(
        `INSERT INTO outlet_inventory_balance (outlet_id, ingredient_id, balance)
         SELECT $1, id, 0
         FROM UNNEST($2::uuid[]) AS id
         ON CONFLICT (outlet_id, ingredient_id) DO NOTHING`,
        [outletId, sortedIngredientIds]
      );

      const { rows } = await client.query(
        `SELECT oib.ingredient_id, oib.balance, i.name AS ingredient_name, i.base_unit
         FROM outlet_inventory_balance oib
         JOIN ingredient i ON i.id = oib.ingredient_id
         WHERE oib.outlet_id = $1 AND oib.ingredient_id = ANY($2::uuid[])
         ORDER BY oib.ingredient_id ASC
         FOR UPDATE OF oib`,
        [outletId, sortedIngredientIds]
      );
      return rows;
    },

    async insertKotConsumptionMovementsBatch(client, { outletId, kotId, reason, createdBy, deductions }) {
      if (deductions.length === 0) return;
      await client.query(
        `INSERT INTO inventory_movement (
           outlet_id, ingredient_id, movement_type, quantity_delta, reason, kot_id, created_by
         )
         SELECT $1, u.ingredient_id, 'KOT_CONSUMPTION', u.quantity_delta, $2, $3, $4
         FROM UNNEST($5::uuid[], $6::numeric[]) AS u(ingredient_id, quantity_delta)`,
        [
          outletId,
          reason,
          kotId,
          createdBy,
          deductions.map((d) => d.ingredientId),
          deductions.map((d) => d.quantityDelta),
        ]
      );
    },

    async markKotPreparing(client, { kotId, startedBy }) {
      await client.query(
        `UPDATE kot
         SET status = 'PREPARING',
             started_by = $1,
             started_at = NOW(),
             stock_posted_at = NOW()
         WHERE id = $2`,
        [startedBy, kotId]
      );
    },

    async markKotReady(client, { kotId, readyBy }) {
      await client.query(
        `UPDATE kot
         SET status = 'READY',
             ready_by = $1,
             ready_at = NOW()
         WHERE id = $2`,
        [readyBy, kotId]
      );
    },

    async lockOrderAndCheckReadiness(client, orderId) {
      const { rows: [order] } = await client.query(
        'SELECT id, status FROM orders WHERE id = $1 FOR UPDATE',
        [orderId]
      );
      if (!order) return null;

      const { rows: [check] } = await client.query(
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

      return { order, check };
    },

    async markOrderReadyForBilling(client, orderId) {
      await client.query(
        `UPDATE orders SET status = 'READY_FOR_BILLING' WHERE id = $1`,
        [orderId]
      );
    },

    async getOutletPantrySnapshot(db, outletId) {
      const { rows: [outlet] } = await db.query(
        `SELECT id, brand_id, name, code FROM outlet WHERE id = $1`,
        [outletId]
      );
      if (!outlet) return null;

      const [ingResult, dishResult] = await Promise.all([
        db.query(
          `WITH promised AS (
             SELECT
               krs.ingredient_id,
               COALESCE(SUM((kl.quantity - kl.cancelled_quantity) * krs.quantity_per_unit), 0)::numeric(14, 3) AS promised_qty
             FROM kot k
             JOIN kot_line kl ON kl.kot_id = k.id
             JOIN kot_recipe_snapshot krs ON krs.kot_line_id = kl.id
             WHERE k.outlet_id = $1
               AND k.status = 'NEW'
               AND (kl.quantity - kl.cancelled_quantity) > 0
             GROUP BY krs.ingredient_id
           ),
           drafts AS (
             SELECT
               rc.ingredient_id,
               COALESCE(SUM((ol.quantity - ol.submitted_quantity) * rc.quantity_per_unit), 0)::numeric(14, 3) AS draft_qty
             FROM orders o
             JOIN order_line ol ON ol.order_id = o.id
             JOIN recipe_component rc ON rc.menu_item_id = ol.menu_item_id
             WHERE o.outlet_id = $1
               AND o.status IN ('DRAFT', 'ACTIVE', 'READY_FOR_BILLING')
               AND (ol.quantity - ol.submitted_quantity) > 0
             GROUP BY rc.ingredient_id
           )
           SELECT
             i.id AS ingredient_id,
             i.name AS ingredient_name,
             i.base_unit,
             COALESCE(oib.balance, 0)::numeric(14, 3) AS balance,
             COALESCE(oib.low_stock_threshold, i.low_stock_threshold)::numeric(14, 3) AS low_stock_threshold,
             COALESCE(p.promised_qty, 0)::numeric(14, 3) AS promised_in_new_kots,
             COALESCE(d.draft_qty, 0)::numeric(14, 3) AS draft_reserved_qty,
             oib.updated_at
           FROM ingredient i
           LEFT JOIN outlet_inventory_balance oib
             ON oib.outlet_id = $1 AND oib.ingredient_id = i.id
           LEFT JOIN promised p ON p.ingredient_id = i.id
           LEFT JOIN drafts d ON d.ingredient_id = i.id
           WHERE i.brand_id = $2 AND i.is_active = TRUE
           ORDER BY i.name ASC`,
          [outletId, outlet.brand_id]
        ),
        db.query(
          `SELECT
             vm.menu_item_id,
             vm.name AS dish_name,
             vm.category_name,
             vm.category_display_order,
             vm.is_orderable,
             vm.outlet_available,
             rc.ingredient_id,
             i.name AS ingredient_name,
             i.base_unit,
             rc.quantity_per_unit
           FROM v_outlet_menu vm
           LEFT JOIN recipe_component rc ON rc.menu_item_id = vm.menu_item_id
           LEFT JOIN ingredient i ON i.id = rc.ingredient_id AND i.is_active = TRUE
           WHERE vm.outlet_id = $1
             AND vm.item_active = TRUE
             AND vm.category_active = TRUE
           ORDER BY vm.category_display_order ASC, vm.name ASC, i.name ASC`,
          [outletId]
        ),
      ]);

      return {
        outlet,
        ingredientRows: ingResult.rows,
        dishRows: dishResult.rows,
      };
    },
  };
}
