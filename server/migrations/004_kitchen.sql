-- 004_kitchen.sql
-- Kitchen Order Tickets (KOT), immutable submission lines, recipe snapshots, cancellations, status history, and idempotency records.

CREATE TABLE kot (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id UUID NOT NULL REFERENCES outlet(id),
  order_id UUID NOT NULL,
  kot_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'NEW'
    CHECK (status IN ('NEW', 'PREPARING', 'READY', 'CANCELLED')),
  stock_posted_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES app_user(id),
  started_by UUID REFERENCES app_user(id),
  ready_by UUID REFERENCES app_user(id),
  started_at TIMESTAMPTZ,
  ready_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (order_id, outlet_id) REFERENCES orders(id, outlet_id),
  UNIQUE (outlet_id, kot_number),
  UNIQUE (id, outlet_id)
);

CREATE INDEX idx_kot_outlet_status_created ON kot (outlet_id, status, created_at ASC);
CREATE INDEX idx_kot_order_id ON kot (order_id);

CREATE TABLE kot_line (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kot_id UUID NOT NULL,
  outlet_id UUID NOT NULL,
  order_id UUID NOT NULL,
  order_line_id UUID NOT NULL,
  menu_item_id UUID NOT NULL REFERENCES menu_item(id),
  item_name_snapshot TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  cancelled_quantity INTEGER NOT NULL DEFAULT 0 CHECK (cancelled_quantity >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (kot_id, outlet_id) REFERENCES kot(id, outlet_id) ON DELETE CASCADE,
  FOREIGN KEY (order_line_id, order_id, outlet_id) REFERENCES order_line(id, order_id, outlet_id),
  UNIQUE (id, kot_id, outlet_id),
  CHECK (cancelled_quantity <= quantity)
);

CREATE INDEX idx_kot_line_kot_id ON kot_line (kot_id);
CREATE INDEX idx_kot_line_order_line_id ON kot_line (order_line_id);

CREATE TABLE kot_recipe_snapshot (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kot_id UUID NOT NULL,
  kot_line_id UUID NOT NULL,
  outlet_id UUID NOT NULL,
  ingredient_id UUID NOT NULL REFERENCES ingredient(id),
  ingredient_name_snapshot TEXT NOT NULL,
  base_unit_snapshot TEXT NOT NULL CHECK (base_unit_snapshot IN ('g', 'ml', 'piece')),
  quantity_per_unit NUMERIC(14, 3) NOT NULL CHECK (quantity_per_unit > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (kot_line_id, kot_id, outlet_id) REFERENCES kot_line(id, kot_id, outlet_id) ON DELETE CASCADE,
  UNIQUE (kot_line_id, ingredient_id)
);

CREATE INDEX idx_kot_recipe_snapshot_kot_id ON kot_recipe_snapshot (kot_id);

CREATE TABLE order_line_cancellation (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id UUID NOT NULL REFERENCES outlet(id),
  order_id UUID NOT NULL,
  order_line_id UUID NOT NULL,
  kot_id UUID NOT NULL,
  kot_line_id UUID NOT NULL,
  cancelled_qty INTEGER NOT NULL CHECK (cancelled_qty > 0),
  reason TEXT NOT NULL CHECK (LENGTH(TRIM(reason)) > 0),
  cancelled_by UUID NOT NULL REFERENCES app_user(id),
  stock_reversed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (kot_line_id, kot_id, outlet_id) REFERENCES kot_line(id, kot_id, outlet_id),
  FOREIGN KEY (order_line_id, order_id, outlet_id) REFERENCES order_line(id, order_id, outlet_id)
);

CREATE INDEX idx_order_line_cancellation_order_id ON order_line_cancellation (order_id);
CREATE INDEX idx_order_line_cancellation_kot_line_id ON order_line_cancellation (kot_line_id);

CREATE TABLE kot_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kot_id UUID NOT NULL REFERENCES kot(id) ON DELETE CASCADE,
  from_status TEXT CHECK (from_status IN ('NEW', 'PREPARING', 'READY', 'CANCELLED')),
  to_status TEXT NOT NULL CHECK (to_status IN ('NEW', 'PREPARING', 'READY', 'CANCELLED')),
  changed_by UUID REFERENCES app_user(id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_kot_status_history_kot_id ON kot_status_history (kot_id, changed_at ASC);

CREATE TABLE idempotency_record (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id UUID NOT NULL REFERENCES outlet(id),
  scope TEXT NOT NULL CHECK (scope IN ('SEND_TO_KITCHEN', 'PAYMENT')),
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'COMPLETED')),
  response_status INTEGER,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (outlet_id, scope, idempotency_key)
);
