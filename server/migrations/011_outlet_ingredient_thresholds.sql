-- 011_outlet_ingredient_thresholds.sql
-- Supports optional per-outlet low-stock alert threshold overrides on outlet_inventory_balance.
-- When NULL, the outlet inherits ingredient.low_stock_threshold automatically.

ALTER TABLE outlet_inventory_balance
  ADD COLUMN IF NOT EXISTS low_stock_threshold NUMERIC(14, 3)
    CHECK (low_stock_threshold IS NULL OR low_stock_threshold >= 0);

CREATE OR REPLACE VIEW v_outlet_stock AS
SELECT
  oib.outlet_id,
  o.brand_id,
  i.id AS ingredient_id,
  i.name AS ingredient_name,
  i.base_unit,
  COALESCE(oib.low_stock_threshold, i.low_stock_threshold) AS low_stock_threshold,
  i.is_active AS ingredient_active,
  oib.balance,
  (oib.balance <= COALESCE(oib.low_stock_threshold, i.low_stock_threshold)) AS is_low_stock,
  oib.updated_at
FROM outlet_inventory_balance oib
JOIN outlet o ON o.id = oib.outlet_id
JOIN ingredient i ON i.id = oib.ingredient_id AND i.brand_id = o.brand_id;
