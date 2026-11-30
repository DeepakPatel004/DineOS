-- 003_recipes.sql
-- Brand-level ingredients with normalized base units and menu item recipe components.

CREATE TABLE ingredient (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brand(id),
  name TEXT NOT NULL,
  base_unit TEXT NOT NULL CHECK (base_unit IN ('g', 'ml', 'piece')),
  low_stock_threshold NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (low_stock_threshold >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brand_id, name),
  UNIQUE (id, brand_id)
);

CREATE INDEX idx_ingredient_brand_active ON ingredient (brand_id, is_active);

CREATE TABLE recipe_component (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brand(id),
  menu_item_id UUID NOT NULL,
  ingredient_id UUID NOT NULL,
  quantity_per_unit NUMERIC(14, 3) NOT NULL CHECK (quantity_per_unit > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (menu_item_id, brand_id) REFERENCES menu_item(id, brand_id) ON DELETE CASCADE,
  FOREIGN KEY (ingredient_id, brand_id) REFERENCES ingredient(id, brand_id),
  UNIQUE (menu_item_id, ingredient_id)
);

CREATE INDEX idx_recipe_component_item ON recipe_component (menu_item_id);
