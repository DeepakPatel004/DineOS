-- Migration 015: Scope dining table numbers per (outlet_id, floor_name)
-- Two floors inside the same outlet can independently have T01, T02, etc. without affecting each other.

DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'dining_table'::regclass
      AND contype = 'u'
      AND (
        SELECT ARRAY_AGG(attname::text ORDER BY attnum)
        FROM pg_attribute
        WHERE attrelid = 'dining_table'::regclass
          AND attnum = ANY(conkey)
      ) = ARRAY['outlet_id', 'table_number']
  LOOP
    EXECUTE format('ALTER TABLE dining_table DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE dining_table
  DROP CONSTRAINT IF EXISTS dining_table_outlet_id_table_number_key;

DROP INDEX IF EXISTS uq_dining_table_outlet_floor_number_ci;

ALTER TABLE dining_table
  ADD CONSTRAINT uq_dining_table_outlet_floor_number UNIQUE (outlet_id, floor_name, table_number);

CREATE UNIQUE INDEX uq_dining_table_outlet_floor_number_ci
  ON dining_table (outlet_id, LOWER(floor_name), LOWER(table_number));
