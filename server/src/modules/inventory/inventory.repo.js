export function createInventoryRepo(dbPool) {
  return {
    async listOutletStock(db, { brandId, outletId, onlyLowStock = false, search }) {
      const params = [brandId];
      const filters = ['v.brand_id = $1', 'v.ingredient_active = TRUE'];

      if (outletId) {
        params.push(outletId);
        filters.push(`v.outlet_id = $${params.length}`);
      }
      if (onlyLowStock) {
        filters.push('v.is_low_stock = TRUE');
      }
      if (search) {
        params.push(`%${search}%`);
        filters.push(`v.ingredient_name ILIKE $${params.length}`);
      }

      const { rows } = await db.query(
        `SELECT
           v.outlet_id,
           o.name AS outlet_name,
           o.code AS outlet_code,
           v.brand_id,
           v.ingredient_id,
           v.ingredient_name,
           v.base_unit,
           v.low_stock_threshold,
           v.balance,
           v.is_low_stock,
           v.updated_at
         FROM v_outlet_stock v
         JOIN outlet o ON o.id = v.outlet_id
         WHERE ${filters.join(' AND ')}
         ORDER BY o.code ASC, v.ingredient_name ASC`,
        params
      );
      return rows;
    },

    async listIngredients(db, { brandId, includeInactive = false, search }) {
      const params = [brandId];
      const filters = ['i.brand_id = $1'];
      if (!includeInactive) {
        filters.push('i.is_active = TRUE');
      }
      if (search) {
        params.push(`%${search}%`);
        filters.push(`i.name ILIKE $${params.length}`);
      }

      const { rows } = await db.query(
        `SELECT
           i.id,
           i.brand_id,
           i.name,
           i.base_unit,
           i.low_stock_threshold,
           i.is_active,
           i.created_at,
           i.updated_at,
           COALESCE(
             (SELECT jsonb_object_agg(o.id::text, COALESCE(oib.balance, 0))
              FROM outlet o
              LEFT JOIN outlet_inventory_balance oib
                ON oib.outlet_id = o.id AND oib.ingredient_id = i.id
              WHERE o.brand_id = i.brand_id AND o.is_active = TRUE),
             '{}'::jsonb
           ) AS outlet_balances,
           COALESCE(
             (SELECT jsonb_object_agg(
                o.id::text,
                COALESCE(oib.low_stock_threshold, i.low_stock_threshold)
              )
              FROM outlet o
              LEFT JOIN outlet_inventory_balance oib
                ON oib.outlet_id = o.id AND oib.ingredient_id = i.id
              WHERE o.brand_id = i.brand_id AND o.is_active = TRUE),
             '{}'::jsonb
           ) AS outlet_thresholds,
            COALESCE(
              (SELECT jsonb_object_agg(o.id::text, oib.low_stock_threshold)
                 FILTER (WHERE oib.low_stock_threshold IS NOT NULL)
               FROM outlet o
               JOIN outlet_inventory_balance oib
                 ON oib.outlet_id = o.id AND oib.ingredient_id = i.id
               WHERE o.brand_id = i.brand_id AND o.is_active = TRUE),
              '{}'::jsonb
            ) AS outlet_threshold_overrides,
            COALESCE(
              (SELECT jsonb_object_agg(o.id::text, COALESCE(q.promised_qty, 0))
               FROM outlet o
               LEFT JOIN (
                 SELECT
                   k.outlet_id,
                   krs.ingredient_id,
                   SUM((kl.quantity - kl.cancelled_quantity) * krs.quantity_per_unit) AS promised_qty
                 FROM kot_recipe_snapshot krs
                 JOIN kot_line kl ON kl.id = krs.kot_line_id
                 JOIN kot k ON k.id = kl.kot_id
                 WHERE k.status = 'NEW'
                   AND k.stock_posted_at IS NULL
                   AND (kl.quantity - kl.cancelled_quantity) > 0
                 GROUP BY k.outlet_id, krs.ingredient_id
               ) q ON q.outlet_id = o.id AND q.ingredient_id = i.id
               WHERE o.brand_id = i.brand_id AND o.is_active = TRUE),
              '{}'::jsonb
            ) AS outlet_queued
          FROM ingredient i
          WHERE ${filters.join(' AND ')}
         ORDER BY i.name ASC`,
        params
      );
      return rows;
    },

    async findIngredientByIdInBrand(client, ingredientId, brandId) {
      const { rows } = await client.query(
        `SELECT
           i.id,
           i.brand_id,
           i.name,
           i.base_unit,
           i.low_stock_threshold,
           i.is_active,
           i.created_at,
           i.updated_at,
           COALESCE(
             (SELECT jsonb_object_agg(o.id::text, COALESCE(oib.balance, 0))
              FROM outlet o
              LEFT JOIN outlet_inventory_balance oib
                ON oib.outlet_id = o.id AND oib.ingredient_id = i.id
              WHERE o.brand_id = i.brand_id AND o.is_active = TRUE),
             '{}'::jsonb
           ) AS outlet_balances,
           COALESCE(
             (SELECT jsonb_object_agg(
                o.id::text,
                COALESCE(oib.low_stock_threshold, i.low_stock_threshold)
              )
              FROM outlet o
              LEFT JOIN outlet_inventory_balance oib
                ON oib.outlet_id = o.id AND oib.ingredient_id = i.id
              WHERE o.brand_id = i.brand_id AND o.is_active = TRUE),
             '{}'::jsonb
           ) AS outlet_thresholds,
           COALESCE(
             (SELECT jsonb_object_agg(o.id::text, oib.low_stock_threshold)
                FILTER (WHERE oib.low_stock_threshold IS NOT NULL)
              FROM outlet o
              JOIN outlet_inventory_balance oib
                ON oib.outlet_id = o.id AND oib.ingredient_id = i.id
              WHERE o.brand_id = i.brand_id AND o.is_active = TRUE),
             '{}'::jsonb
           ) AS outlet_threshold_overrides,
           COALESCE(
             (SELECT jsonb_object_agg(o.id::text, COALESCE(q.promised_qty, 0))
              FROM outlet o
              LEFT JOIN (
                SELECT
                  k.outlet_id,
                  krs.ingredient_id,
                  SUM((kl.quantity - kl.cancelled_quantity) * krs.quantity_per_unit) AS promised_qty
                FROM kot_recipe_snapshot krs
                JOIN kot_line kl ON kl.id = krs.kot_line_id
                JOIN kot k ON k.id = kl.kot_id
                WHERE k.status = 'NEW'
                  AND k.stock_posted_at IS NULL
                  AND (kl.quantity - kl.cancelled_quantity) > 0
                GROUP BY k.outlet_id, krs.ingredient_id
              ) q ON q.outlet_id = o.id AND q.ingredient_id = i.id
              WHERE o.brand_id = i.brand_id AND o.is_active = TRUE),
             '{}'::jsonb
           ) AS outlet_queued
         FROM ingredient i
         WHERE i.id = $1 AND i.brand_id = $2`,
        [ingredientId, brandId]
      );
      return rows[0] || null;
    },

    async findActiveOutletsInBrand(client, brandId, outletIds) {
      if (!outletIds || outletIds.length === 0) return [];
      const { rows } = await client.query(
        'SELECT id FROM outlet WHERE brand_id = $1 AND id = ANY($2::uuid[]) AND is_active = TRUE',
        [brandId, outletIds]
      );
      return rows.map((r) => r.id);
    },

    async listAllActiveBrandOutlets(client, brandId) {
      const { rows } = await client.query(
        'SELECT id FROM outlet WHERE brand_id = $1 AND is_active = TRUE',
        [brandId]
      );
      return rows.map((r) => r.id);
    },

    async insertIngredient(client, { brandId, name, baseUnit, lowStockThreshold, isActive }) {
      const { rows } = await client.query(
        `INSERT INTO ingredient (brand_id, name, base_unit, low_stock_threshold, is_active)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [brandId, name, baseUnit, lowStockThreshold, isActive]
      );
      return rows[0].id;
    },

    async ensureZeroBalanceRows(client, ingredientId, outletIds) {
      if (outletIds.length === 0) return;
      await client.query(
        `INSERT INTO outlet_inventory_balance (outlet_id, ingredient_id, balance)
         SELECT oid, $1, 0
         FROM UNNEST($2::uuid[]) AS oid
         ON CONFLICT (outlet_id, ingredient_id) DO NOTHING`,
        [ingredientId, outletIds]
      );
    },

    async findIngredientRecipeUsage(client, ingredientId) {
      const { rows } = await client.query(
        `SELECT mi.id, mi.name
         FROM recipe_component rc
         JOIN menu_item mi ON mi.id = rc.menu_item_id
         WHERE rc.ingredient_id = $1
         ORDER BY mi.name ASC`,
        [ingredientId]
      );
      return rows;
    },

    async hasIngredientMovements(client, ingredientId) {
      const { rows } = await client.query(
        `SELECT EXISTS (
           SELECT 1 FROM inventory_movement WHERE ingredient_id = $1
         ) AS used`,
        [ingredientId]
      );
      return Boolean(rows[0]?.used);
    },

    async updateIngredient(client, ingredientId, brandId, fields) {
      const sets = [];
      const params = [];
      let idx = 1;

      if (fields.name !== undefined) {
        sets.push(`name = $${idx++}`);
        params.push(fields.name);
      }
      if (fields.baseUnit !== undefined) {
        sets.push(`base_unit = $${idx++}`);
        params.push(fields.baseUnit);
      }
      if (fields.lowStockThreshold !== undefined) {
        sets.push(`low_stock_threshold = $${idx++}`);
        params.push(fields.lowStockThreshold);
      }
      if (fields.isActive !== undefined) {
        sets.push(`is_active = $${idx++}`);
        params.push(fields.isActive);
      }

      if (sets.length === 0) return true;

      params.push(ingredientId, brandId);
      const { rowCount } = await client.query(
        `UPDATE ingredient
         SET ${sets.join(', ')}
         WHERE id = $${idx++} AND brand_id = $${idx}`,
        params
      );
      return rowCount > 0;
    },

    async upsertOutletThreshold(client, { outletId, ingredientId, lowStockThreshold }) {
      await client.query(
        `INSERT INTO outlet_inventory_balance (outlet_id, ingredient_id, balance, low_stock_threshold)
         VALUES ($1, $2, 0, $3)
         ON CONFLICT (outlet_id, ingredient_id)
         DO UPDATE SET low_stock_threshold = EXCLUDED.low_stock_threshold`,
        [outletId, ingredientId, lowStockThreshold]
      );
    },

    async clearOutletThresholdOverrides(client, ingredientId, outletId = null) {
      if (outletId) {
        await client.query(
          `UPDATE outlet_inventory_balance
           SET low_stock_threshold = NULL
           WHERE ingredient_id = $1 AND outlet_id = $2`,
          [ingredientId, outletId]
        );
        return;
      }
      await client.query(
        `UPDATE outlet_inventory_balance
         SET low_stock_threshold = NULL
         WHERE ingredient_id = $1`,
        [ingredientId]
      );
    },

    async lockBalanceRow(client, outletId, ingredientId) {
      await client.query(
        `INSERT INTO outlet_inventory_balance (outlet_id, ingredient_id, balance)
         VALUES ($1, $2, 0)
         ON CONFLICT (outlet_id, ingredient_id) DO NOTHING`,
        [outletId, ingredientId]
      );
      const { rows } = await client.query(
        `SELECT balance
         FROM outlet_inventory_balance
         WHERE outlet_id = $1 AND ingredient_id = $2
         FOR UPDATE`,
        [outletId, ingredientId]
      );
      return rows[0] ? rows[0].balance : '0';
    },

    async insertMovement(client, { outletId, ingredientId, movementType, quantityDelta, reason, createdBy }) {
      const { rows } = await client.query(
        `INSERT INTO inventory_movement (
           outlet_id, ingredient_id, movement_type, quantity_delta, reason, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, outlet_id, ingredient_id, movement_type, quantity_delta, reason, created_at`,
        [outletId, ingredientId, movementType, quantityDelta, reason, createdBy]
      );
      return rows[0];
    },

    async getOutletStockItem(client, outletId, ingredientId) {
      const { rows } = await client.query(
        `SELECT
           v.outlet_id,
           o.name AS outlet_name,
           o.code AS outlet_code,
           v.brand_id,
           v.ingredient_id,
           v.ingredient_name,
           v.base_unit,
           v.low_stock_threshold,
           v.balance,
           v.is_low_stock,
           v.updated_at
         FROM v_outlet_stock v
         JOIN outlet o ON o.id = v.outlet_id
         WHERE v.outlet_id = $1 AND v.ingredient_id = $2`,
        [outletId, ingredientId]
      );
      return rows[0] || null;
    },

    async listLedger(db, { brandId, outletId, ingredientId, movementType, limit = 100 }) {
      const params = [brandId];
      const filters = ['o.brand_id = $1'];

      if (outletId) {
        params.push(outletId);
        filters.push(`b.outlet_id = $${params.length}`);
      }
      if (ingredientId) {
        params.push(ingredientId);
        filters.push(`b.ingredient_id = $${params.length}`);
      }
      if (movementType) {
        params.push(movementType);
        filters.push(`b.movement_type = $${params.length}`);
      }

      params.push(limit);
      const { rows } = await db.query(
        `WITH balances AS (
           SELECT
             im.id,
             im.outlet_id,
             im.ingredient_id,
             im.movement_type,
             im.quantity_delta,
             im.reason,
             im.kot_id,
             im.cancellation_id,
             im.created_by,
             im.created_at,
             SUM(im.quantity_delta) OVER (
               PARTITION BY im.outlet_id, im.ingredient_id
               ORDER BY im.created_at ASC, im.id ASC
             ) AS balance_after
           FROM inventory_movement im
           JOIN outlet ob ON ob.id = im.outlet_id
           WHERE ob.brand_id = $1
         )
         SELECT
           b.id,
           b.outlet_id,
           o.name AS outlet_name,
           o.code AS outlet_code,
           b.ingredient_id,
           i.name AS ingredient_name,
           i.base_unit,
           b.movement_type,
           b.quantity_delta,
           b.balance_after,
           b.reason,
           b.kot_id,
           k.kot_number,
           b.cancellation_id,
           COALESCE(u.full_name, 'System') AS actor_name,
           b.created_at
         FROM balances b
         JOIN outlet o ON o.id = b.outlet_id
         JOIN ingredient i ON i.id = b.ingredient_id
         LEFT JOIN kot k ON k.id = b.kot_id
         LEFT JOIN app_user u ON u.id = b.created_by
         WHERE ${filters.join(' AND ')}
         ORDER BY b.created_at DESC, b.id DESC
         LIMIT $${params.length}`,
        params
      );
      return rows;
    },

    async findMenuItemInBrand(client, menuItemId, brandId) {
      const { rows } = await client.query(
        'SELECT id, name FROM menu_item WHERE id = $1 AND brand_id = $2',
        [menuItemId, brandId]
      );
      return rows[0] || null;
    },

    async getRecipeByMenuItem(db, menuItemId) {
      const { rows } = await db.query(
        `SELECT
           rc.id,
           rc.menu_item_id,
           rc.ingredient_id,
           i.name AS ingredient_name,
           i.base_unit,
           rc.quantity_per_unit
         FROM recipe_component rc
         JOIN ingredient i ON i.id = rc.ingredient_id
         WHERE rc.menu_item_id = $1
         ORDER BY i.name ASC`,
        [menuItemId]
      );
      return rows;
    },

    async listAllRecipesInBrand(db, brandId) {
      const { rows } = await db.query(
        `SELECT
           rc.menu_item_id,
           mi.name AS menu_item_name,
           rc.ingredient_id,
           i.name AS ingredient_name,
           i.base_unit,
           rc.quantity_per_unit
         FROM recipe_component rc
         JOIN menu_item mi ON mi.id = rc.menu_item_id
         JOIN ingredient i ON i.id = rc.ingredient_id
         WHERE rc.brand_id = $1
         ORDER BY mi.name ASC, i.name ASC`,
        [brandId]
      );
      return rows;
    },

    async verifyIngredientsInBrand(client, brandId, ingredientIds) {
      if (ingredientIds.length === 0) return [];
      const { rows } = await client.query(
        'SELECT id FROM ingredient WHERE brand_id = $1 AND id = ANY($2::uuid[]) AND is_active = TRUE',
        [brandId, ingredientIds]
      );
      return rows.map((r) => r.id);
    },

    async replaceRecipe(client, { brandId, menuItemId, components }) {
      await client.query('DELETE FROM recipe_component WHERE menu_item_id = $1', [menuItemId]);
      if (components.length === 0) return;

      await client.query(
        `INSERT INTO recipe_component (brand_id, menu_item_id, ingredient_id, quantity_per_unit)
         SELECT $1, $2, u.ingredient_id, u.qty
         FROM UNNEST($3::uuid[], $4::numeric[]) AS u(ingredient_id, qty)`,
        [
          brandId,
          menuItemId,
          components.map((c) => c.ingredientId),
          components.map((c) => c.quantityPerUnit),
        ]
      );
    },

    async getInventoryReconciliation(db, brandId) {
      const { rows } = await db.query(
        `SELECT r.*
         FROM v_inventory_reconciliation r
         JOIN outlet o ON o.id = r.outlet_id
         WHERE o.brand_id = $1`,
        [brandId]
      );
      return rows;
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
