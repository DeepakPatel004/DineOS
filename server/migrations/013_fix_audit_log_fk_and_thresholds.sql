-- 013: Allow deleting unused outlets cleanly by nullifying historical audit_log.outlet_id references on outlet deletion.

ALTER TABLE audit_log DROP CONSTRAINT IF EXISTS audit_log_outlet_id_fkey;
ALTER TABLE audit_log
  ADD CONSTRAINT audit_log_outlet_id_fkey
  FOREIGN KEY (outlet_id) REFERENCES outlet(id) ON DELETE SET NULL;
