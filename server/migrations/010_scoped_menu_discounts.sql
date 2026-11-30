-- 010_scoped_menu_discounts.sql
-- Outlet-scoped category and menu-item promotional percentage discounts.

ALTER TABLE menu_category
  ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0
    CHECK (discount_percent >= 0 AND discount_percent <= 90),
  ADD COLUMN IF NOT EXISTS discount_scope JSONB NOT NULL DEFAULT '"ALL"'::jsonb;

ALTER TABLE menu_item
  ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0
    CHECK (discount_percent >= 0 AND discount_percent <= 90),
  ADD COLUMN IF NOT EXISTS discount_scope JSONB NOT NULL DEFAULT '"ALL"'::jsonb;

CREATE OR REPLACE VIEW v_outlet_menu AS
SELECT
  o.id AS outlet_id,
  o.brand_id,
  mi.id AS menu_item_id,
  mc.id AS category_id,
  mc.name AS category_name,
  mc.display_order AS category_display_order,
  mi.name,
  mi.description,
  mi.base_price,
  mi.tax_rate,
  mi.image_url,
  mi.is_veg,
  mi.is_active AS item_active,
  mc.is_active AS category_active,
  o.is_active AS outlet_active,
  COALESCE(oia.is_available, FALSE) AS outlet_available,
  (o.is_active AND mc.is_active AND mi.is_active AND COALESCE(oia.is_available, FALSE)) AS is_orderable,
  mi.discount_percent AS item_discount_percent,
  mi.discount_scope AS item_discount_scope,
  mc.discount_percent AS category_discount_percent,
  mc.discount_scope AS category_discount_scope
FROM outlet o
JOIN menu_item mi
  ON mi.brand_id = o.brand_id
JOIN menu_category mc
  ON mc.id = mi.category_id AND mc.brand_id = o.brand_id
LEFT JOIN outlet_item_availability oia
  ON oia.outlet_id = o.id AND oia.menu_item_id = mi.id;
