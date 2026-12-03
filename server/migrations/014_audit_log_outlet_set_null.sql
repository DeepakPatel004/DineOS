-- 014: Keep audit_log strictly append-only while allowing FK ON DELETE SET NULL on outlet_id when deleting unused outlets.

CREATE OR REPLACE FUNCTION guard_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.id = OLD.id
     AND NEW.brand_id IS NOT DISTINCT FROM OLD.brand_id
     AND OLD.outlet_id IS NOT NULL
     AND NEW.outlet_id IS NULL
     AND NEW.actor_user_id IS NOT DISTINCT FROM OLD.actor_user_id
     AND NEW.impersonated_by IS NOT DISTINCT FROM OLD.impersonated_by
     AND NEW.action = OLD.action
     AND NEW.entity_type = OLD.entity_type
     AND NEW.entity_id IS NOT DISTINCT FROM OLD.entity_id
     AND NEW.metadata = OLD.metadata
     AND NEW.created_at = OLD.created_at THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'ORDER_INVALID_STATE: Table % is immutable and does not allow %', TG_TABLE_NAME, TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_log_immutable ON audit_log;
CREATE TRIGGER trg_audit_log_immutable
BEFORE UPDATE OR DELETE ON audit_log
FOR EACH ROW EXECUTE FUNCTION guard_audit_log_mutation();
