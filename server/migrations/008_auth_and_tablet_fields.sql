-- 008_auth_and_tablet_fields.sql
-- Additive fields to support tablet POS workflows cleanly:
-- 1. Server-hashed 4-digit tablet lock PINs on app_user (never exposed in API responses).
-- 2. Dine-in guest_count and takeaway customer_label / customer_phone on orders.
-- 3. Optional tablet floor-map geometry on dining_table.

ALTER TABLE app_user
  ADD COLUMN IF NOT EXISTS pin_hash TEXT,
  ADD COLUMN IF NOT EXISTS pin_changed_by_user BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS guest_count INTEGER NOT NULL DEFAULT 1 CHECK (guest_count > 0),
  ADD COLUMN IF NOT EXISTS customer_label TEXT,
  ADD COLUMN IF NOT EXISTS customer_phone TEXT;

ALTER TABLE dining_table
  ADD COLUMN IF NOT EXISTS shape TEXT NOT NULL DEFAULT 'square'
    CHECK (shape IN ('round', 'square', 'rectangle', 'booth', 'bar-top')),
  ADD COLUMN IF NOT EXISTS pos_x INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pos_y INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS width INTEGER NOT NULL DEFAULT 120 CHECK (width > 0),
  ADD COLUMN IF NOT EXISTS height INTEGER NOT NULL DEFAULT 120 CHECK (height > 0);
