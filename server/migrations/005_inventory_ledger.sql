-- 005_inventory_ledger.sql
-- Outlet-isolated inventory balances, append-only signed ledger movements, automatic balance sync trigger, and stock views.

CREATE TABLE outlet_inventory_balance (
  outlet_id UUID NOT NULL REFERENCES outlet(id),
  ingredient_id UUID NOT NULL REFERENCES ingredient(id),
  balance NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (outlet_id, ingredient_id)
);

CREATE TABLE inventory_movement (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id UUID NOT NULL REFERENCES outlet(id),
  ingredient_id UUID NOT NULL REFERENCES ingredient(id),
  movement_type TEXT NOT NULL
    CHECK (movement_type IN ('OPENING', 'ADDITION', 'MANUAL_ADJUSTMENT', 'KOT_CONSUMPTION', 'CANCEL_REVERSAL')),
  quantity_delta NUMERIC(14, 3) NOT NULL CHECK (quantity_delta <> 0),
  reason TEXT NOT NULL CHECK (LENGTH(TRIM(reason)) > 0),
  kot_id UUID REFERENCES kot(id),
  cancellation_id UUID REFERENCES order_line_cancellation(id),
  created_by UUID REFERENCES app_user(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (movement_type = 'OPENING' AND quantity_delta > 0) OR
    (movement_type = 'ADDITION' AND quantity_delta > 0) OR
    (movement_type = 'MANUAL_ADJUSTMENT') OR
    (movement_type = 'KOT_CONSUMPTION' AND quantity_delta < 0 AND kot_id IS NOT NULL) OR
    (movement_type = 'CANCEL_REVERSAL' AND quantity_delta > 0 AND cancellation_id IS NOT NULL)
  )
);

-- Exactly-once database guarantees for KOT stock deductions and cancellation reversals.
CREATE UNIQUE INDEX uq_inv_mov_kot_consumption
  ON inventory_movement (kot_id, ingredient_id)
  WHERE movement_type = 'KOT_CONSUMPTION';

CREATE UNIQUE INDEX uq_inv_mov_cancel_reversal
  ON inventory_movement (cancellation_id, ingredient_id)
  WHERE movement_type = 'CANCEL_REVERSAL';

CREATE INDEX idx_inventory_movement_outlet_ing_created
  ON inventory_movement (outlet_id, ingredient_id, created_at DESC);

CREATE OR REPLACE FUNCTION apply_inventory_movement()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_current_balance NUMERIC(14, 3);
  v_new_balance NUMERIC(14, 3);
  v_ing_name TEXT;
BEGIN
  -- Ensure a balance row exists and lock it to serialize concurrent deductions/adjustments.
  INSERT INTO outlet_inventory_balance (outlet_id, ingredient_id, balance)
  VALUES (NEW.outlet_id, NEW.ingredient_id, 0)
  ON CONFLICT (outlet_id, ingredient_id) DO NOTHING;

  SELECT balance INTO v_current_balance
  FROM outlet_inventory_balance
  WHERE outlet_id = NEW.outlet_id AND ingredient_id = NEW.ingredient_id
  FOR UPDATE;

  v_new_balance := v_current_balance + NEW.quantity_delta;

  IF v_new_balance < 0 THEN
    SELECT name INTO v_ing_name FROM ingredient WHERE id = NEW.ingredient_id;
    RAISE EXCEPTION 'INSUFFICIENT_STOCK: Insufficient stock for % (available: %, requested change: %)',
      COALESCE(v_ing_name, NEW.ingredient_id::text), v_current_balance, NEW.quantity_delta;
  END IF;

  UPDATE outlet_inventory_balance
  SET balance = v_new_balance,
      updated_at = NOW()
  WHERE outlet_id = NEW.outlet_id AND ingredient_id = NEW.ingredient_id;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_inventory_movement_apply
AFTER INSERT ON inventory_movement
FOR EACH ROW
EXECUTE FUNCTION apply_inventory_movement();

-- Live outlet stock view (real rows only; low stock when balance <= threshold).
CREATE OR REPLACE VIEW v_outlet_stock AS
SELECT
  oib.outlet_id,
  o.brand_id,
  i.id AS ingredient_id,
  i.name AS ingredient_name,
  i.base_unit,
  i.low_stock_threshold,
  i.is_active AS ingredient_active,
  oib.balance,
  (oib.balance <= i.low_stock_threshold) AS is_low_stock,
  oib.updated_at
FROM outlet_inventory_balance oib
JOIN outlet o ON o.id = oib.outlet_id
JOIN ingredient i ON i.id = oib.ingredient_id AND i.brand_id = o.brand_id;

-- Reconciliation view: must always return 0 rows.
CREATE OR REPLACE VIEW v_inventory_reconciliation AS
WITH ledger_totals AS (
  SELECT
    outlet_id,
    ingredient_id,
    COALESCE(SUM(quantity_delta), 0)::NUMERIC(14, 3) AS ledger_sum
  FROM inventory_movement
  GROUP BY outlet_id, ingredient_id
)
SELECT
  COALESCE(oib.outlet_id, lt.outlet_id) AS outlet_id,
  COALESCE(oib.ingredient_id, lt.ingredient_id) AS ingredient_id,
  COALESCE(oib.balance, 0)::NUMERIC(14, 3) AS balance,
  COALESCE(lt.ledger_sum, 0)::NUMERIC(14, 3) AS ledger_sum
FROM outlet_inventory_balance oib
FULL OUTER JOIN ledger_totals lt
  ON lt.outlet_id = oib.outlet_id AND lt.ingredient_id = oib.ingredient_id
WHERE COALESCE(oib.balance, 0) <> COALESCE(lt.ledger_sum, 0);
