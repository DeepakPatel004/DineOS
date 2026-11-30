-- 001_core_menu_auth.sql
-- Core multi-brand/multi-outlet entities, auth/roles, dining tables, central menu, per-outlet availability, and audit log.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE brand (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE outlet (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brand(id),
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brand_id, code),
  UNIQUE (id, brand_id)
);

CREATE TABLE app_user (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brand(id),
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN', 'BRAND_ADMIN', 'OUTLET_STAFF', 'KITCHEN_STAFF')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, brand_id)
);

CREATE UNIQUE INDEX uq_app_user_email_ci ON app_user (LOWER(email));
CREATE INDEX idx_app_user_brand_role ON app_user (brand_id, role);

CREATE TABLE user_outlet (
  user_id UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  outlet_id UUID NOT NULL REFERENCES outlet(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, outlet_id)
);

CREATE INDEX idx_user_outlet_outlet_id ON user_outlet (outlet_id);

CREATE TABLE dining_table (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id UUID NOT NULL REFERENCES outlet(id),
  table_number TEXT NOT NULL,
  floor_name TEXT NOT NULL DEFAULT 'Main Floor',
  seating_capacity INTEGER NOT NULL CHECK (seating_capacity > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (outlet_id, table_number),
  UNIQUE (id, outlet_id)
);

CREATE INDEX idx_dining_table_outlet_active ON dining_table (outlet_id, is_active);

CREATE TABLE menu_category (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brand(id),
  name TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brand_id, name),
  UNIQUE (id, brand_id)
);

CREATE INDEX idx_menu_category_brand_order ON menu_category (brand_id, display_order);

CREATE TABLE menu_item (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brand(id),
  category_id UUID NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  base_price NUMERIC(12, 2) NOT NULL CHECK (base_price >= 0),
  tax_rate NUMERIC(5, 2) NOT NULL CHECK (tax_rate >= 0 AND tax_rate <= 100),
  image_url TEXT,
  is_veg BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (category_id, brand_id) REFERENCES menu_category(id, brand_id),
  UNIQUE (brand_id, name),
  UNIQUE (id, brand_id)
);

CREATE INDEX idx_menu_item_brand_cat ON menu_item (brand_id, category_id, is_active);

CREATE TABLE outlet_item_availability (
  outlet_id UUID NOT NULL,
  menu_item_id UUID NOT NULL,
  brand_id UUID NOT NULL,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (outlet_id, menu_item_id),
  FOREIGN KEY (outlet_id, brand_id) REFERENCES outlet(id, brand_id) ON DELETE CASCADE,
  FOREIGN KEY (menu_item_id, brand_id) REFERENCES menu_item(id, brand_id) ON DELETE CASCADE
);

CREATE TABLE audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID REFERENCES brand(id),
  outlet_id UUID REFERENCES outlet(id),
  actor_user_id UUID REFERENCES app_user(id),
  impersonated_by UUID REFERENCES app_user(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_log_created_at ON audit_log (created_at DESC);
CREATE INDEX idx_audit_log_outlet_id ON audit_log (outlet_id, created_at DESC);

-- Single source of truth determining whether a menu item can be ordered at a given outlet.
-- Missing outlet_item_availability row defaults to unavailable (FALSE).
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
  (o.is_active AND mc.is_active AND mi.is_active AND COALESCE(oia.is_available, FALSE)) AS is_orderable
FROM outlet o
JOIN menu_item mi
  ON mi.brand_id = o.brand_id
JOIN menu_category mc
  ON mc.id = mi.category_id AND mc.brand_id = o.brand_id
LEFT JOIN outlet_item_availability oia
  ON oia.outlet_id = o.id AND oia.menu_item_id = mi.id;
