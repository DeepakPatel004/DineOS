-- 002_orders.sql
-- Per-outlet sequential counters, orders, partial unique table occupancy index, and order lines with price/tax snapshots.

CREATE TABLE outlet_counter (
  outlet_id UUID NOT NULL REFERENCES outlet(id) ON DELETE CASCADE,
  counter_type TEXT NOT NULL CHECK (counter_type IN ('ORDER', 'KOT', 'BILL')),
  period_key TEXT NOT NULL,
  last_value INTEGER NOT NULL DEFAULT 0 CHECK (last_value >= 0),
  PRIMARY KEY (outlet_id, counter_type, period_key)
);

CREATE OR REPLACE FUNCTION next_outlet_counter(
  p_outlet_id UUID,
  p_counter_type TEXT,
  p_period_key TEXT
) RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_next INTEGER;
BEGIN
  INSERT INTO outlet_counter (outlet_id, counter_type, period_key, last_value)
  VALUES (p_outlet_id, p_counter_type, p_period_key, 1)
  ON CONFLICT (outlet_id, counter_type, period_key)
  DO UPDATE SET last_value = outlet_counter.last_value + 1
  RETURNING last_value INTO v_next;

  RETURN v_next;
END;
$$;

CREATE TABLE orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brand(id),
  outlet_id UUID NOT NULL,
  order_number TEXT NOT NULL,
  order_type TEXT NOT NULL CHECK (order_type IN ('DINE_IN', 'TAKEAWAY')),
  table_id UUID,
  status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'ACTIVE', 'READY_FOR_BILLING', 'CLOSED', 'CANCELLED')),
  discount_type TEXT CHECK (discount_type IN ('FIXED', 'PERCENTAGE')),
  discount_value NUMERIC(12, 2) CHECK (discount_value >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES app_user(id),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (outlet_id, brand_id) REFERENCES outlet(id, brand_id),
  FOREIGN KEY (table_id, outlet_id) REFERENCES dining_table(id, outlet_id),
  UNIQUE (outlet_id, order_number),
  UNIQUE (id, outlet_id),
  CHECK (
    (order_type = 'DINE_IN' AND table_id IS NOT NULL) OR
    (order_type = 'TAKEAWAY' AND table_id IS NULL)
  ),
  CHECK (
    (discount_type IS NULL AND discount_value IS NULL) OR
    (discount_type = 'FIXED' AND discount_value IS NOT NULL) OR
    (discount_type = 'PERCENTAGE' AND discount_value IS NOT NULL AND discount_value <= 100)
  )
);

-- Enforces at most one open dine-in order per table even under concurrent requests.
CREATE UNIQUE INDEX uq_orders_open_table
  ON orders (table_id)
  WHERE order_type = 'DINE_IN' AND status IN ('DRAFT', 'ACTIVE', 'READY_FOR_BILLING');

CREATE INDEX idx_orders_outlet_status ON orders (outlet_id, status, opened_at DESC);
CREATE INDEX idx_orders_outlet_created ON orders (outlet_id, created_at DESC);

CREATE TABLE order_line (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL,
  outlet_id UUID NOT NULL,
  menu_item_id UUID NOT NULL REFERENCES menu_item(id),
  item_name_snapshot TEXT NOT NULL,
  unit_price_snapshot NUMERIC(12, 2) NOT NULL CHECK (unit_price_snapshot >= 0),
  tax_rate_snapshot NUMERIC(5, 2) NOT NULL CHECK (tax_rate_snapshot >= 0 AND tax_rate_snapshot <= 100),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  submitted_quantity INTEGER NOT NULL DEFAULT 0 CHECK (submitted_quantity >= 0),
  cancelled_quantity INTEGER NOT NULL DEFAULT 0 CHECK (cancelled_quantity >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (order_id, outlet_id) REFERENCES orders(id, outlet_id) ON DELETE CASCADE,
  UNIQUE (id, order_id, outlet_id),
  CHECK (cancelled_quantity <= submitted_quantity AND submitted_quantity <= quantity)
);

CREATE INDEX idx_order_line_order_id ON order_line (order_id);
