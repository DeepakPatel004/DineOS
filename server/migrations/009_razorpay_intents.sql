-- 009_razorpay_intents.sql
-- Adds optional gateway metadata to payment and tracks Razorpay checkout intents idempotently.

ALTER TABLE payment
  ADD COLUMN IF NOT EXISTS gateway_provider TEXT NOT NULL DEFAULT 'MANUAL'
    CHECK (gateway_provider IN ('MANUAL', 'RAZORPAY')),
  ADD COLUMN IF NOT EXISTS gateway_order_id TEXT,
  ADD COLUMN IF NOT EXISTS gateway_payment_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_gateway_payment_id
  ON payment (gateway_payment_id)
  WHERE gateway_payment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_gateway_intent (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id UUID NOT NULL REFERENCES outlet(id),
  bill_id UUID NOT NULL,
  order_id UUID NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('RAZORPAY')),
  gateway_order_id TEXT NOT NULL UNIQUE,
  gateway_payment_id TEXT UNIQUE,
  preferred_method TEXT NOT NULL DEFAULT 'UPI' CHECK (preferred_method IN ('UPI', 'CARD')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'CREATED' CHECK (status IN ('CREATED', 'CAPTURED', 'FAILED')),
  created_by UUID NOT NULL REFERENCES app_user(id),
  captured_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (bill_id, outlet_id) REFERENCES bill(id, outlet_id) ON DELETE CASCADE,
  FOREIGN KEY (order_id, outlet_id) REFERENCES orders(id, outlet_id)
);

CREATE INDEX IF NOT EXISTS idx_payment_gateway_intent_order
  ON payment_gateway_intent (order_id, created_at DESC);
