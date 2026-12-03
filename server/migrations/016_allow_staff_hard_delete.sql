-- 016_allow_staff_hard_delete.sql
-- Allow permanently deleting staff users (app_user) while preserving all historical
-- orders, KOTs, bills, payments, inventory movements, cancellations, and audit logs
-- by converting app_user foreign keys to ON DELETE SET NULL.

DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT
      c.conname,
      cls.relname AS table_name
    FROM pg_constraint c
    JOIN pg_class cls ON cls.oid = c.conrelid
    JOIN pg_class refcls ON refcls.oid = c.confrelid
    WHERE c.contype = 'f'
      AND refcls.relname = 'app_user'
      AND cls.relname IN (
        'audit_log',
        'orders',
        'kot',
        'order_line_cancellation',
        'kot_status_history',
        'inventory_movement',
        'bill',
        'payment',
        'payment_gateway_intent'
      )
  LOOP
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', rec.table_name, rec.conname);
  END LOOP;
END;
$$;

ALTER TABLE audit_log
  ADD CONSTRAINT audit_log_actor_user_id_fkey
    FOREIGN KEY (actor_user_id) REFERENCES app_user(id) ON DELETE SET NULL,
  ADD CONSTRAINT audit_log_impersonated_by_fkey
    FOREIGN KEY (impersonated_by) REFERENCES app_user(id) ON DELETE SET NULL;

ALTER TABLE orders
  ALTER COLUMN created_by DROP NOT NULL,
  ADD CONSTRAINT orders_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES app_user(id) ON DELETE SET NULL;

ALTER TABLE kot
  ALTER COLUMN created_by DROP NOT NULL,
  ADD CONSTRAINT kot_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES app_user(id) ON DELETE SET NULL,
  ADD CONSTRAINT kot_started_by_fkey
    FOREIGN KEY (started_by) REFERENCES app_user(id) ON DELETE SET NULL,
  ADD CONSTRAINT kot_ready_by_fkey
    FOREIGN KEY (ready_by) REFERENCES app_user(id) ON DELETE SET NULL;

ALTER TABLE order_line_cancellation
  ALTER COLUMN cancelled_by DROP NOT NULL,
  ADD CONSTRAINT order_line_cancellation_cancelled_by_fkey
    FOREIGN KEY (cancelled_by) REFERENCES app_user(id) ON DELETE SET NULL;

ALTER TABLE kot_status_history
  ADD CONSTRAINT kot_status_history_changed_by_fkey
    FOREIGN KEY (changed_by) REFERENCES app_user(id) ON DELETE SET NULL;

ALTER TABLE inventory_movement
  ADD CONSTRAINT inventory_movement_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES app_user(id) ON DELETE SET NULL;

ALTER TABLE bill
  ALTER COLUMN created_by DROP NOT NULL,
  ADD CONSTRAINT bill_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES app_user(id) ON DELETE SET NULL;

ALTER TABLE payment
  ALTER COLUMN recorded_by DROP NOT NULL,
  ADD CONSTRAINT payment_recorded_by_fkey
    FOREIGN KEY (recorded_by) REFERENCES app_user(id) ON DELETE SET NULL;

ALTER TABLE payment_gateway_intent
  ALTER COLUMN created_by DROP NOT NULL,
  ADD CONSTRAINT payment_gateway_intent_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES app_user(id) ON DELETE SET NULL;

-- Permit ON DELETE SET NULL from app_user deletion on immutable ledger/audit tables
CREATE OR REPLACE FUNCTION prevent_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_fk_col TEXT;
  v_old_uid TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_fk_col := CASE TG_TABLE_NAME
      WHEN 'order_line_cancellation' THEN 'cancelled_by'
      WHEN 'kot_status_history' THEN 'changed_by'
      WHEN 'inventory_movement' THEN 'created_by'
      WHEN 'payment' THEN 'recorded_by'
      ELSE NULL
    END;

    IF v_fk_col IS NOT NULL THEN
      v_old_uid := to_jsonb(OLD) ->> v_fk_col;
      IF (to_jsonb(NEW) ->> v_fk_col) IS NULL
         AND v_old_uid IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM app_user WHERE id = v_old_uid::uuid)
         AND (to_jsonb(NEW) - v_fk_col) = (to_jsonb(OLD) - v_fk_col) THEN
        RETURN NEW;
      END IF;
    END IF;
  END IF;

  RAISE EXCEPTION 'ORDER_INVALID_STATE: Table % is immutable and does not allow %', TG_TABLE_NAME, TG_OP;
END;
$$;

-- Permit ON DELETE SET NULL on audit_log.actor_user_id and audit_log.impersonated_by
-- (preserving 014_audit_log_outlet_set_null.sql behavior for outlet_id)
CREATE OR REPLACE FUNCTION guard_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.id = OLD.id
     AND NEW.brand_id IS NOT DISTINCT FROM OLD.brand_id
     AND NEW.action = OLD.action
     AND NEW.entity_type = OLD.entity_type
     AND NEW.entity_id IS NOT DISTINCT FROM OLD.entity_id
     AND NEW.metadata = OLD.metadata
     AND NEW.created_at = OLD.created_at
     AND (
       NEW.outlet_id IS NOT DISTINCT FROM OLD.outlet_id
       OR (OLD.outlet_id IS NOT NULL AND NEW.outlet_id IS NULL)
     )
     AND (
       NEW.actor_user_id IS NOT DISTINCT FROM OLD.actor_user_id
       OR (OLD.actor_user_id IS NOT NULL AND NEW.actor_user_id IS NULL AND NOT EXISTS (SELECT 1 FROM app_user WHERE id = OLD.actor_user_id))
     )
     AND (
       NEW.impersonated_by IS NOT DISTINCT FROM OLD.impersonated_by
       OR (OLD.impersonated_by IS NOT NULL AND NEW.impersonated_by IS NULL AND NOT EXISTS (SELECT 1 FROM app_user WHERE id = OLD.impersonated_by))
     ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'ORDER_INVALID_STATE: Table % is immutable and does not allow %', TG_TABLE_NAME, TG_OP;
END;
$$;

-- Permit ON DELETE SET NULL on orders.created_by even for CLOSED/CANCELLED historical orders
-- (preserving 012_allow_cancel_empty_orders.sql state transitions)
CREATE OR REPLACE FUNCTION guard_orders_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_bill RECORD;
  v_has_unsubmitted BOOLEAN;
  v_has_unready_kot BOOLEAN;
  v_has_active_items BOOLEAN;
  v_has_payments BOOLEAN;
  v_bill_frozen BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ORDER_INVALID_STATE: Orders cannot be deleted';
  END IF;

  IF NEW.created_by IS NULL
     AND OLD.created_by IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM app_user WHERE id = OLD.created_by)
     AND (to_jsonb(NEW) - ARRAY['created_by', 'updated_at']) = (to_jsonb(OLD) - ARRAY['created_by', 'updated_at']) THEN
    RETURN NEW;
  END IF;

  IF OLD.status IN ('CLOSED', 'CANCELLED') THEN
    RAISE EXCEPTION 'ORDER_CLOSED: Order in % status cannot be modified', OLD.status;
  END IF;

  IF NEW.outlet_id <> OLD.outlet_id OR NEW.brand_id <> OLD.brand_id OR NEW.order_type <> OLD.order_type THEN
    RAISE EXCEPTION 'ORDER_INVALID_STATE: Order outlet, brand, and type are immutable';
  END IF;

  SELECT is_frozen INTO v_bill_frozen FROM bill WHERE order_id = NEW.id;
  IF COALESCE(v_bill_frozen, FALSE) AND (
    NEW.discount_type IS DISTINCT FROM OLD.discount_type OR
    NEW.discount_value IS DISTINCT FROM OLD.discount_value
  ) THEN
    RAISE EXCEPTION 'BILL_FROZEN: Order discount cannot be modified after payment starts';
  END IF;

  IF NEW.status <> OLD.status THEN
    IF OLD.status = 'DRAFT' AND NEW.status NOT IN ('ACTIVE', 'CANCELLED') THEN
      RAISE EXCEPTION 'ORDER_INVALID_STATE: Invalid transition from DRAFT to %', NEW.status;
    ELSIF OLD.status = 'ACTIVE' AND NEW.status NOT IN ('READY_FOR_BILLING', 'CANCELLED') THEN
      RAISE EXCEPTION 'ORDER_INVALID_STATE: Invalid transition from ACTIVE to %', NEW.status;
    ELSIF OLD.status = 'READY_FOR_BILLING' AND NEW.status NOT IN ('ACTIVE', 'CLOSED', 'CANCELLED') THEN
      RAISE EXCEPTION 'ORDER_INVALID_STATE: Invalid transition from READY_FOR_BILLING to %', NEW.status;
    END IF;

    IF NEW.status = 'CANCELLED' THEN
      SELECT EXISTS (
        SELECT 1 FROM order_line ol
        WHERE ol.order_id = NEW.id AND (ol.quantity - ol.cancelled_quantity) > 0
      ) INTO v_has_active_items;

      IF v_has_active_items THEN
        RAISE EXCEPTION 'ORDER_INVALID_STATE: Cannot cancel order while active items remain';
      END IF;

      SELECT EXISTS (
        SELECT 1 FROM payment p WHERE p.order_id = NEW.id
      ) INTO v_has_payments;

      IF COALESCE(v_bill_frozen, FALSE) OR v_has_payments THEN
        RAISE EXCEPTION 'BILL_FROZEN: Cannot cancel order after payment has started';
      END IF;
    END IF;

    IF OLD.status = 'READY_FOR_BILLING' AND NEW.status = 'ACTIVE' AND COALESCE(v_bill_frozen, FALSE) THEN
      RAISE EXCEPTION 'BILL_FROZEN: Cannot reopen order after payment has started';
    END IF;

    IF NEW.status = 'CLOSED' THEN
      SELECT EXISTS (
        SELECT 1 FROM order_line ol
        WHERE ol.order_id = NEW.id AND ol.quantity > ol.submitted_quantity
      ) INTO v_has_unsubmitted;

      IF v_has_unsubmitted THEN
        RAISE EXCEPTION 'CLOSURE_BLOCKED: Order has unsubmitted draft items';
      END IF;

      SELECT EXISTS (
        SELECT 1
        FROM kot k
        JOIN kot_line kl ON kl.kot_id = k.id
        WHERE k.order_id = NEW.id
          AND (kl.quantity - kl.cancelled_quantity) > 0
          AND k.status <> 'READY'
      ) INTO v_has_unready_kot;

      IF v_has_unready_kot THEN
        RAISE EXCEPTION 'CLOSURE_BLOCKED: All active kitchen items must be READY before closing';
      END IF;

      SELECT id, paid_amount, payable_amount INTO v_bill
      FROM bill
      WHERE order_id = NEW.id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'CLOSURE_BLOCKED: A bill must be generated before closing the order';
      END IF;

      IF v_bill.paid_amount <> v_bill.payable_amount THEN
        RAISE EXCEPTION 'CLOSURE_BLOCKED: Outstanding balance remains before closing (paid %, payable %)',
          v_bill.paid_amount, v_bill.payable_amount;
      END IF;

      NEW.closed_at := COALESCE(NEW.closed_at, NOW());
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
