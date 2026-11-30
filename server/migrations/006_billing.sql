-- 006_billing.sql
-- Bills, itemized bill lines with arithmetic checks, and simulated payments.

CREATE TABLE bill (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id UUID NOT NULL REFERENCES outlet(id),
  order_id UUID NOT NULL,
  bill_number TEXT NOT NULL,
  discount_type TEXT CHECK (discount_type IN ('FIXED', 'PERCENTAGE')),
  discount_value NUMERIC(12, 2) CHECK (discount_value >= 0),
  subtotal NUMERIC(12, 2) NOT NULL CHECK (subtotal >= 0),
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0 AND discount_amount <= subtotal),
  taxable_amount NUMERIC(12, 2) NOT NULL CHECK (taxable_amount >= 0),
  tax_amount NUMERIC(12, 2) NOT NULL CHECK (tax_amount >= 0),
  payable_amount NUMERIC(12, 2) NOT NULL CHECK (payable_amount >= 0),
  paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0 AND paid_amount <= payable_amount),
  is_frozen BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID NOT NULL REFERENCES app_user(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (order_id, outlet_id) REFERENCES orders(id, outlet_id),
  UNIQUE (order_id),
  UNIQUE (id, outlet_id),
  UNIQUE (outlet_id, bill_number),
  CHECK (taxable_amount = subtotal - discount_amount),
  CHECK (payable_amount = taxable_amount + tax_amount),
  CHECK (
    (discount_type IS NULL AND discount_value IS NULL) OR
    (discount_type = 'FIXED' AND discount_value IS NOT NULL) OR
    (discount_type = 'PERCENTAGE' AND discount_value IS NOT NULL AND discount_value <= 100)
  )
);

CREATE INDEX idx_bill_outlet_created ON bill (outlet_id, created_at DESC);

CREATE TABLE bill_line (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id UUID NOT NULL,
  outlet_id UUID NOT NULL,
  order_line_id UUID NOT NULL REFERENCES order_line(id),
  item_name_snapshot TEXT NOT NULL,
  chargeable_quantity INTEGER NOT NULL CHECK (chargeable_quantity > 0),
  unit_price_snapshot NUMERIC(12, 2) NOT NULL CHECK (unit_price_snapshot >= 0),
  tax_rate_snapshot NUMERIC(5, 2) NOT NULL CHECK (tax_rate_snapshot >= 0 AND tax_rate_snapshot <= 100),
  line_base NUMERIC(12, 2) NOT NULL CHECK (line_base >= 0),
  discount_share NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_share >= 0 AND discount_share <= line_base),
  net_base NUMERIC(12, 2) NOT NULL CHECK (net_base >= 0),
  tax_amount NUMERIC(12, 2) NOT NULL CHECK (tax_amount >= 0),
  line_total NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (bill_id, outlet_id) REFERENCES bill(id, outlet_id) ON DELETE CASCADE,
  CHECK (line_base = ROUND(chargeable_quantity * unit_price_snapshot, 2)),
  CHECK (net_base = line_base - discount_share),
  CHECK (line_total = net_base + tax_amount)
);

CREATE INDEX idx_bill_line_bill_id ON bill_line (bill_id);

CREATE TABLE payment (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id UUID NOT NULL REFERENCES outlet(id),
  bill_id UUID NOT NULL,
  order_id UUID NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('CASH', 'UPI', 'CARD')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  reference TEXT,
  recorded_by UUID NOT NULL REFERENCES app_user(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (bill_id, outlet_id) REFERENCES bill(id, outlet_id),
  FOREIGN KEY (order_id, outlet_id) REFERENCES orders(id, outlet_id)
);

CREATE INDEX idx_payment_outlet_created ON payment (outlet_id, created_at DESC);
CREATE INDEX idx_payment_bill_id ON payment (bill_id);
