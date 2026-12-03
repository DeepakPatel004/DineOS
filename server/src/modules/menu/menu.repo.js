export function createMenuRepo(dbPool) {
  return {
    async listCategories(brandId, { includeInactive = false } = {}) {
      const filters = ['brand_id = $1'];
      if (!includeInactive) {
        filters.push('is_active = TRUE');
      }
      const { rows } = await dbPool.query(
        `SELECT id, brand_id, name, display_order, is_active, discount_percent, discount_scope, created_at, updated_at
         FROM menu_category
         WHERE ${filters.join(' AND ')}
         ORDER BY display_order ASC, name ASC`,
        [brandId]
      );
      return rows;
    },

    async findCategoryById(client, categoryId, brandId) {
      const { rows } = await client.query(
        `SELECT id, brand_id, name, display_order, is_active, discount_percent, discount_scope, created_at, updated_at
         FROM menu_category
         WHERE id = $1 AND brand_id = $2`,
        [categoryId, brandId]
      );
      return rows[0] || null;
    },

    async insertCategory(client, { brandId, name, displayOrder, isActive, discountPercent = 0, discountScope = 'ALL' }) {
      const { rows } = await client.query(
        `INSERT INTO menu_category (brand_id, name, display_order, is_active, discount_percent, discount_scope)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)
         RETURNING id, brand_id, name, display_order, is_active, discount_percent, discount_scope, created_at, updated_at`,
        [brandId, name, displayOrder, isActive, discountPercent, JSON.stringify(discountScope)]
      );
      return rows[0];
    },

    async updateCategory(client, categoryId, brandId, fields) {
      const sets = [];
      const params = [];
      let idx = 1;

      if (fields.name !== undefined) {
        sets.push(`name = $${idx++}`);
        params.push(fields.name);
      }
      if (fields.displayOrder !== undefined) {
        sets.push(`display_order = $${idx++}`);
        params.push(fields.displayOrder);
      }
      if (fields.isActive !== undefined) {
        sets.push(`is_active = $${idx++}`);
        params.push(fields.isActive);
      }
      if (fields.discountPercent !== undefined) {
        sets.push(`discount_percent = $${idx++}`);
        params.push(fields.discountPercent);
      }
      if (fields.discountScope !== undefined) {
        sets.push(`discount_scope = $${idx++}::jsonb`);
        params.push(JSON.stringify(fields.discountScope));
      }

      if (sets.length === 0) {
        return this.findCategoryById(client, categoryId, brandId);
      }

      params.push(categoryId, brandId);
      const { rows } = await client.query(
        `UPDATE menu_category
         SET ${sets.join(', ')}
         WHERE id = $${idx++} AND brand_id = $${idx}
         RETURNING id, brand_id, name, display_order, is_active, discount_percent, discount_scope, created_at, updated_at`,
        params
      );
      return rows[0] || null;
    },

    async countCategoryItems(client, categoryId, brandId) {
      const { rows } = await client.query(
        'SELECT COUNT(*)::int AS cnt FROM menu_item WHERE category_id = $1 AND brand_id = $2',
        [categoryId, brandId]
      );
      return rows[0]?.cnt ?? 0;
    },

    async deleteCategoryHard(client, categoryId, brandId) {
      const { rowCount } = await client.query(
        'DELETE FROM menu_category WHERE id = $1 AND brand_id = $2',
        [categoryId, brandId]
      );
      return rowCount > 0;
    },

    async listOutletMenuItems({ outletId, categoryId, search, onlyOrderable = false, includeInactive = false }) {
      const params = [outletId];
      const filters = ['outlet_id = $1'];

      if (!includeInactive) {
        filters.push('item_active = TRUE', 'category_active = TRUE');
      }
      if (onlyOrderable) {
        filters.push('is_orderable = TRUE');
      }
      if (categoryId) {
        params.push(categoryId);
        filters.push(`category_id = $${params.length}`);
      }
      if (search) {
        params.push(`%${search}%`);
        filters.push(`(name ILIKE $${params.length} OR description ILIKE $${params.length})`);
      }

      const { rows } = await dbPool.query(
        `SELECT
           outlet_id,
           brand_id,
           menu_item_id AS id,
           category_id,
           category_name,
           category_display_order,
           name,
           description,
           base_price,
           tax_rate,
           image_url,
           is_veg,
           item_active AS is_active,
           category_active,
           outlet_available,
           is_orderable,
           item_discount_percent,
           item_discount_scope,
           category_discount_percent,
           category_discount_scope
         FROM v_outlet_menu
         WHERE ${filters.join(' AND ')}
         ORDER BY category_display_order ASC, name ASC`,
        params
      );
      return rows;
    },

    async listBrandMenuItems({ brandId, categoryId, search, includeInactive = false }) {
      const params = [brandId];
      const filters = ['mi.brand_id = $1'];

      if (!includeInactive) {
        filters.push('mi.is_active = TRUE', 'mc.is_active = TRUE');
      }
      if (categoryId) {
        params.push(categoryId);
        filters.push(`mi.category_id = $${params.length}`);
      }
      if (search) {
        params.push(`%${search}%`);
        filters.push(`(mi.name ILIKE $${params.length} OR mi.description ILIKE $${params.length})`);
      }

      const { rows } = await dbPool.query(
        `SELECT
           mi.id,
           mi.brand_id,
           mi.category_id,
           mc.name AS category_name,
           mc.display_order AS category_display_order,
           mc.is_active AS category_active,
           mi.name,
           mi.description,
           mi.base_price,
           mi.tax_rate,
           mi.image_url,
           mi.is_veg,
           mi.is_active,
           mi.discount_percent,
           mi.discount_scope,
           mi.created_at,
           mi.updated_at,
           COALESCE(
             (SELECT jsonb_object_agg(o.id::text, COALESCE(oia.is_available, FALSE))
              FROM outlet o
              LEFT JOIN outlet_item_availability oia
                ON oia.outlet_id = o.id AND oia.menu_item_id = mi.id
              WHERE o.brand_id = mi.brand_id AND o.is_active = TRUE),
             '{}'::jsonb
           ) AS outlet_availability
         FROM menu_item mi
         JOIN menu_category mc ON mc.id = mi.category_id
         WHERE ${filters.join(' AND ')}
         ORDER BY mc.display_order ASC, mi.name ASC`,
        params
      );
      return rows;
    },

    async findBrandMenuItemById(client, itemId, brandId) {
      const { rows } = await client.query(
        `SELECT
           mi.id,
           mi.brand_id,
           mi.category_id,
           mc.name AS category_name,
           mc.display_order AS category_display_order,
           mc.is_active AS category_active,
           mi.name,
           mi.description,
           mi.base_price,
           mi.tax_rate,
           mi.image_url,
           mi.is_veg,
           mi.is_active,
           mi.discount_percent,
           mi.discount_scope,
           mi.created_at,
           mi.updated_at,
           COALESCE(
             (SELECT jsonb_object_agg(o.id::text, COALESCE(oia.is_available, FALSE))
              FROM outlet o
              LEFT JOIN outlet_item_availability oia
                ON oia.outlet_id = o.id AND oia.menu_item_id = mi.id
              WHERE o.brand_id = mi.brand_id AND o.is_active = TRUE),
             '{}'::jsonb
           ) AS outlet_availability
         FROM menu_item mi
         JOIN menu_category mc ON mc.id = mi.category_id
         WHERE mi.id = $1 AND mi.brand_id = $2`,
        [itemId, brandId]
      );
      return rows[0] || null;
    },

    async findOutletMenuItemById(itemId, outletId) {
      const { rows } = await dbPool.query(
        `SELECT
           outlet_id,
           brand_id,
           menu_item_id AS id,
           category_id,
           category_name,
           category_display_order,
           name,
           description,
           base_price,
           tax_rate,
           image_url,
           is_veg,
           item_active AS is_active,
           category_active,
           outlet_available,
           is_orderable,
           item_discount_percent,
           item_discount_scope,
           category_discount_percent,
           category_discount_scope
         FROM v_outlet_menu
         WHERE menu_item_id = $1 AND outlet_id = $2`,
        [itemId, outletId]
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

    async insertMenuItem(client, { brandId, categoryId, name, description, basePrice, taxRate, imageUrl, isVeg, isActive, discountPercent = 0, discountScope = 'ALL' }) {
      const { rows } = await client.query(
        `INSERT INTO menu_item (
           brand_id, category_id, name, description, base_price, tax_rate, image_url, is_veg, is_active,
           discount_percent, discount_scope
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
         RETURNING id`,
        [brandId, categoryId, name, description, basePrice, taxRate, imageUrl, isVeg, isActive, discountPercent, JSON.stringify(discountScope)]
      );
      return rows[0].id;
    },

    async updateMenuItem(client, itemId, brandId, fields) {
      const sets = [];
      const params = [];
      let idx = 1;

      if (fields.categoryId !== undefined) {
        sets.push(`category_id = $${idx++}`);
        params.push(fields.categoryId);
      }
      if (fields.name !== undefined) {
        sets.push(`name = $${idx++}`);
        params.push(fields.name);
      }
      if (fields.description !== undefined) {
        sets.push(`description = $${idx++}`);
        params.push(fields.description);
      }
      if (fields.basePrice !== undefined) {
        sets.push(`base_price = $${idx++}`);
        params.push(fields.basePrice);
      }
      if (fields.taxRate !== undefined) {
        sets.push(`tax_rate = $${idx++}`);
        params.push(fields.taxRate);
      }
      if (fields.imageUrl !== undefined) {
        sets.push(`image_url = $${idx++}`);
        params.push(fields.imageUrl);
      }
      if (fields.isVeg !== undefined) {
        sets.push(`is_veg = $${idx++}`);
        params.push(fields.isVeg);
      }
      if (fields.isActive !== undefined) {
        sets.push(`is_active = $${idx++}`);
        params.push(fields.isActive);
      }
      if (fields.discountPercent !== undefined) {
        sets.push(`discount_percent = $${idx++}`);
        params.push(fields.discountPercent);
      }
      if (fields.discountScope !== undefined) {
        sets.push(`discount_scope = $${idx++}::jsonb`);
        params.push(JSON.stringify(fields.discountScope));
      }

      if (sets.length === 0) return true;

      params.push(itemId, brandId);
      const { rowCount } = await client.query(
        `UPDATE menu_item
         SET ${sets.join(', ')}
         WHERE id = $${idx++} AND brand_id = $${idx}`,
        params
      );
      return rowCount > 0;
    },

    async upsertOutletAvailability(client, { outletId, menuItemId, brandId, isAvailable }) {
      await client.query(
        `INSERT INTO outlet_item_availability (outlet_id, menu_item_id, brand_id, is_available)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (outlet_id, menu_item_id)
         DO UPDATE SET is_available = EXCLUDED.is_available`,
        [outletId, menuItemId, brandId, isAvailable]
      );
    },

    async hasMenuItemOrderHistory(client, itemId) {
      const { rows } = await client.query(
        'SELECT EXISTS (SELECT 1 FROM order_line WHERE menu_item_id = $1) AS used',
        [itemId]
      );
      return Boolean(rows[0]?.used);
    },

    async deleteMenuItemHard(client, itemId, brandId) {
      await client.query('DELETE FROM recipe_component WHERE menu_item_id = $1', [itemId]);
      await client.query('DELETE FROM outlet_item_availability WHERE menu_item_id = $1 AND brand_id = $2', [
        itemId,
        brandId,
      ]);
      const { rowCount } = await client.query('DELETE FROM menu_item WHERE id = $1 AND brand_id = $2', [
        itemId,
        brandId,
      ]);
      return rowCount > 0;
    },

    async writeAuditLog(client, { brandId, outletId = null, actorUserId, action, entityType, entityId = null, metadata = {} }) {
      await client.query(
        `INSERT INTO audit_log (brand_id, outlet_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [brandId, outletId, actorUserId, action, entityType, entityId, JSON.stringify(metadata)]
      );
    },

    async getOutletDishStockContext(outletId, brandId) {
      const [ingResult, recipeResult] = await Promise.all([
        dbPool.query(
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
             COALESCE(p.promised_qty, 0)::numeric(14, 3) AS promised_qty,
             COALESCE(d.draft_qty, 0)::numeric(14, 3) AS draft_qty
           FROM ingredient i
           LEFT JOIN outlet_inventory_balance oib
             ON oib.outlet_id = $1 AND oib.ingredient_id = i.id
           LEFT JOIN promised p ON p.ingredient_id = i.id
           LEFT JOIN drafts d ON d.ingredient_id = i.id
           WHERE i.brand_id = $2 AND i.is_active = TRUE`,
          [outletId, brandId]
        ),
        dbPool.query(
          `SELECT
             rc.menu_item_id,
             rc.ingredient_id,
             rc.quantity_per_unit
           FROM recipe_component rc
           JOIN ingredient i ON i.id = rc.ingredient_id
           WHERE rc.brand_id = $1 AND i.is_active = TRUE
           ORDER BY i.name ASC`,
          [brandId]
        ),
      ]);

      return {
        ingredientRows: ingResult.rows,
        recipeRows: recipeResult.rows,
      };
    },
  };
}
