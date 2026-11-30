-- 007_guards.sql
-- Database-level state machine guards, immutability triggers, race-safe payment checks, updated_at triggers, and reconciliation views.

-- 1. Generic updated_at touch trigger
CREATE OR REPLACE FUNCTION touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'brand', 'outlet', 'app_user', 'dining_table', 'menu_category', 'menu_item',
    'outlet_item_availability', 'orders', 'order_line', 'ingredient', 'recipe_component',
    'kot', 'idempotency_record', 'outlet_inventory_balance', 'bill'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_%I_touch_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()',
      t, t
    );
  END LOOP;
END;
$$;

-- 2. Generic append-only / immutability guard
CREATE OR REPLACE FUNCTION prevent_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'ORDER_INVALID_STATE: Table % is immutable and does not allow %', TG_TABLE_NAME, TG_OP;
END;
$$;

CREATE TRIGGER trg_kot_recipe_snapshot_immutable
BEFORE UPDATE OR DELETE ON kot_recipe_snapshot
FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

CREATE TRIGGER trg_order_line_cancellation_immutable
BEFORE UPDATE OR DELETE ON order_line_cancellation
FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

CREATE TRIGGER trg_kot_status_history_immutable
BEFORE UPDATE OR DELETE ON kot_status_history
FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

CREATE TRIGGER trg_inventory_movement_immutable
BEFORE UPDATE OR DELETE ON inventory_movement
FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

CREATE TRIGGER trg_payment_immutable
BEFORE UPDATE OR DELETE ON payment
FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

CREATE TRIGGER trg_audit_log_immutable
BEFORE UPDATE OR DELETE ON audit_log
FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

-- 3. Orderable item & order line guards
CREATE OR REPLACE FUNCTION guard_order_line_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_order_status TEXT;
  v_bill_frozen BOOLEAN;
  v_is_orderable BOOLEAN;
BEGIN
  SELECT status INTO v_order_status FROM orders WHERE id = NEW.order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_INVALID_STATE: Parent order does not exist';
  END IF;

  IF v_order_status IN ('CLOSED', 'CANCELLED') THEN
    RAISE EXCEPTION 'ORDER_CLOSED: Cannot add items to a % order', v_order_status;
  END IF;

  SELECT is_frozen INTO v_bill_frozen FROM bill WHERE order_id = NEW.order_id;
  IF COALESCE(v_bill_frozen, FALSE) THEN
    RAISE EXCEPTION 'BILL_FROZEN: Cannot add items once payment has started';
  END IF;

  SELECT is_orderable INTO v_is_orderable
  FROM v_outlet_menu
  WHERE outlet_id = NEW.outlet_id AND menu_item_id = NEW.menu_item_id;

  IF NOT COALESCE(v_is_orderable, FALSE) THEN
    RAISE EXCEPTION 'ITEM_UNAVAILABLE: Menu item is inactive or not available in this outlet';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_order_line_before_insert
BEFORE INSERT ON order_line
FOR EACH ROW EXECUTE FUNCTION guard_order_line_insert();

CREATE OR REPLACE FUNCTION guard_order_line_update_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_order_id UUID;
  v_order_status TEXT;
  v_bill_frozen BOOLEAN;
BEGIN
  v_order_id := COALESCE(NEW.order_id, OLD.order_id);

  SELECT status INTO v_order_status FROM orders WHERE id = v_order_id;
  IF v_order_status IN ('CLOSED', 'CANCELLED') THEN
    RAISE EXCEPTION 'ORDER_CLOSED: Cannot modify items on a % order', v_order_status;
  END IF;

  SELECT is_frozen INTO v_bill_frozen FROM bill WHERE order_id = v_order_id;
  IF COALESCE(v_bill_frozen, FALSE) THEN
    RAISE EXCEPTION 'BILL_FROZEN: Cannot modify order lines once payment has started';
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.submitted_quantity > 0 THEN
      RAISE EXCEPTION 'ORDER_INVALID_STATE: Submitted order lines cannot be deleted; cancel submitted quantities instead';
    END IF;
    RETURN OLD;
  END IF;

  -- Snapshots and item identity are immutable
  IF NEW.menu_item_id <> OLD.menu_item_id
     OR NEW.item_name_snapshot <> OLD.item_name_snapshot
     OR NEW.unit_price_snapshot <> OLD.unit_price_snapshot
     OR NEW.tax_rate_snapshot <> OLD.tax_rate_snapshot
     OR NEW.order_id <> OLD.order_id
     OR NEW.outlet_id <> OLD.outlet_id THEN
    RAISE EXCEPTION 'ORDER_INVALID_STATE: Order line item identity and price/tax snapshots cannot be changed';
  END IF;

  IF NEW.quantity < OLD.submitted_quantity THEN
    RAISE EXCEPTION 'ORDER_INVALID_STATE: Quantity cannot be reduced below submitted quantity';
  END IF;

  IF NEW.submitted_quantity < OLD.submitted_quantity THEN
    RAISE EXCEPTION 'ORDER_INVALID_STATE: Submitted quantity cannot decrease';
  END IF;

  IF NEW.cancelled_quantity < OLD.cancelled_quantity THEN
    RAISE EXCEPTION 'ORDER_INVALID_STATE: Cancelled quantity cannot decrease';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_order_line_before_update
BEFORE UPDATE ON order_line
FOR EACH ROW EXECUTE FUNCTION guard_order_line_update_delete();

CREATE TRIGGER trg_order_line_before_delete
BEFORE DELETE ON order_line
FOR EACH ROW EXECUTE FUNCTION guard_order_line_update_delete();

-- 4. Order state machine & closure prerequisites guard
CREATE OR REPLACE FUNCTION guard_orders_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_bill RECORD;
  v_has_unsubmitted BOOLEAN;
  v_has_unready_kot BOOLEAN;
  v_bill_frozen BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ORDER_INVALID_STATE: Orders cannot be deleted';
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
    ELSIF OLD.status = 'ACTIVE' AND NEW.status NOT IN ('READY_FOR_BILLING') THEN
      RAISE EXCEPTION 'ORDER_INVALID_STATE: Invalid transition from ACTIVE to %', NEW.status;
    ELSIF OLD.status = 'READY_FOR_BILLING' AND NEW.status NOT IN ('ACTIVE', 'CLOSED') THEN
      RAISE EXCEPTION 'ORDER_INVALID_STATE: Invalid transition from READY_FOR_BILLING to %', NEW.status;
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

CREATE TRIGGER trg_orders_before_mutation
BEFORE UPDATE OR DELETE ON orders
FOR EACH ROW EXECUTE FUNCTION guard_orders_mutation();

-- 5. KOT state machine, line immutability, and automatic status history
CREATE OR REPLACE FUNCTION guard_kot_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_active_qty INTEGER;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'KOT_INVALID_STATE: KOT records cannot be deleted';
  END IF;

  IF NEW.status <> OLD.status THEN
    IF OLD.status IN ('READY', 'CANCELLED') THEN
      RAISE EXCEPTION 'KOT_INVALID_STATE: KOT in % status cannot change', OLD.status;
    ELSIF OLD.status = 'NEW' AND NEW.status NOT IN ('PREPARING', 'CANCELLED') THEN
      RAISE EXCEPTION 'KOT_INVALID_STATE: Invalid KOT transition from NEW to %', NEW.status;
    ELSIF OLD.status = 'PREPARING' AND NEW.status NOT IN ('READY', 'CANCELLED') THEN
      RAISE EXCEPTION 'KOT_INVALID_STATE: Invalid KOT transition from PREPARING to %', NEW.status;
    END IF;

    SELECT COALESCE(SUM(quantity - cancelled_quantity), 0) INTO v_active_qty
    FROM kot_line
    WHERE kot_id = NEW.id;

    IF NEW.status = 'READY' THEN
      IF v_active_qty <= 0 THEN
        RAISE EXCEPTION 'KOT_INVALID_STATE: Cannot mark a KOT with no active quantities as READY';
      END IF;
      NEW.ready_at := COALESCE(NEW.ready_at, NOW());
    ELSIF NEW.status = 'PREPARING' THEN
      NEW.started_at := COALESCE(NEW.started_at, NOW());
    ELSIF NEW.status = 'CANCELLED' THEN
      IF v_active_qty > 0 THEN
        RAISE EXCEPTION 'KOT_INVALID_STATE: Cannot cancel KOT while active quantities remain';
      END IF;
      NEW.cancelled_at := COALESCE(NEW.cancelled_at, NOW());
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_kot_before_mutation
BEFORE UPDATE OR DELETE ON kot
FOR EACH ROW EXECUTE FUNCTION guard_kot_mutation();

CREATE OR REPLACE FUNCTION record_kot_status_history()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_actor UUID;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO kot_status_history (kot_id, from_status, to_status, changed_by)
    VALUES (NEW.id, NULL, NEW.status, NEW.created_by);
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_actor := CASE
      WHEN NEW.status = 'PREPARING' THEN NEW.started_by
      WHEN NEW.status = 'READY' THEN NEW.ready_by
      ELSE NULL
    END;
    INSERT INTO kot_status_history (kot_id, from_status, to_status, changed_by)
    VALUES (NEW.id, OLD.status, NEW.status, v_actor);
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_kot_status_history_insert
AFTER INSERT ON kot
FOR EACH ROW EXECUTE FUNCTION record_kot_status_history();

CREATE TRIGGER trg_kot_status_history_update
AFTER UPDATE ON kot
FOR EACH ROW EXECUTE FUNCTION record_kot_status_history();

CREATE OR REPLACE FUNCTION guard_kot_line_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_kot_status TEXT;
  v_bill_frozen BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'KOT_INVALID_STATE: KOT lines are immutable and cannot be deleted';
  END IF;

  IF NEW.kot_id <> OLD.kot_id
     OR NEW.outlet_id <> OLD.outlet_id
     OR NEW.order_id <> OLD.order_id
     OR NEW.order_line_id <> OLD.order_line_id
     OR NEW.menu_item_id <> OLD.menu_item_id
     OR NEW.item_name_snapshot <> OLD.item_name_snapshot
     OR NEW.quantity <> OLD.quantity
     OR NEW.notes <> OLD.notes THEN
    RAISE EXCEPTION 'KOT_INVALID_STATE: KOT line submission fields are immutable';
  END IF;

  IF NEW.cancelled_quantity < OLD.cancelled_quantity THEN
    RAISE EXCEPTION 'KOT_INVALID_STATE: KOT line cancelled quantity cannot decrease';
  END IF;

  IF NEW.cancelled_quantity > OLD.cancelled_quantity THEN
    SELECT status INTO v_kot_status FROM kot WHERE id = OLD.kot_id;
    IF v_kot_status NOT IN ('NEW', 'PREPARING') THEN
      RAISE EXCEPTION 'KOT_INVALID_STATE: Cannot cancel items on a % KOT', v_kot_status;
    END IF;

    SELECT is_frozen INTO v_bill_frozen FROM bill WHERE order_id = OLD.order_id;
    IF COALESCE(v_bill_frozen, FALSE) THEN
      RAISE EXCEPTION 'BILL_FROZEN: Cannot cancel items after payment has started';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_kot_line_before_mutation
BEFORE UPDATE OR DELETE ON kot_line
FOR EACH ROW EXECUTE FUNCTION guard_kot_line_mutation();

-- 6. Frozen bill & race-safe payment guards
CREATE OR REPLACE FUNCTION guard_bill_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_frozen THEN
      RAISE EXCEPTION 'BILL_FROZEN: Cannot delete a frozen bill';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.is_frozen THEN
    -- Only paid_amount advancing up to payable_amount (and updated_at) may change once frozen.
    IF NEW.is_frozen = FALSE
       OR NEW.bill_number <> OLD.bill_number
       OR NEW.order_id <> OLD.order_id
       OR NEW.outlet_id <> OLD.outlet_id
       OR NEW.discount_type IS DISTINCT FROM OLD.discount_type
       OR NEW.discount_value IS DISTINCT FROM OLD.discount_value
       OR NEW.subtotal <> OLD.subtotal
       OR NEW.discount_amount <> OLD.discount_amount
       OR NEW.taxable_amount <> OLD.taxable_amount
       OR NEW.tax_amount <> OLD.tax_amount
       OR NEW.payable_amount <> OLD.payable_amount
       OR NEW.paid_amount < OLD.paid_amount THEN
      RAISE EXCEPTION 'BILL_FROZEN: Frozen bill totals and discounts cannot be modified';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_bill_before_mutation
BEFORE UPDATE OR DELETE ON bill
FOR EACH ROW EXECUTE FUNCTION guard_bill_mutation();

CREATE OR REPLACE FUNCTION guard_bill_line_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_bill_id UUID;
  v_is_frozen BOOLEAN;
BEGIN
  v_bill_id := COALESCE(NEW.bill_id, OLD.bill_id);
  SELECT is_frozen INTO v_is_frozen FROM bill WHERE id = v_bill_id;

  IF COALESCE(v_is_frozen, FALSE) THEN
    RAISE EXCEPTION 'BILL_FROZEN: Frozen bill lines cannot be modified';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_bill_line_before_mutation
BEFORE INSERT OR UPDATE OR DELETE ON bill_line
FOR EACH ROW EXECUTE FUNCTION guard_bill_line_mutation();

CREATE OR REPLACE FUNCTION apply_payment_with_lock()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_bill RECORD;
  v_order_status TEXT;
  v_new_paid NUMERIC(12, 2);
BEGIN
  SELECT status INTO v_order_status FROM orders WHERE id = NEW.order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_INVALID_STATE: Order does not exist';
  END IF;

  IF v_order_status IN ('CLOSED', 'CANCELLED') THEN
    RAISE EXCEPTION 'ORDER_CLOSED: Cannot record payment for a % order', v_order_status;
  END IF;

  -- Lock the bill row so concurrent payments serialize cleanly.
  SELECT * INTO v_bill FROM bill WHERE id = NEW.bill_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_INVALID_STATE: Bill does not exist';
  END IF;

  IF v_bill.order_id <> NEW.order_id OR v_bill.outlet_id <> NEW.outlet_id THEN
    RAISE EXCEPTION 'ORDER_INVALID_STATE: Payment order/outlet does not match bill';
  END IF;

  v_new_paid := v_bill.paid_amount + NEW.amount;
  IF v_new_paid > v_bill.payable_amount THEN
    RAISE EXCEPTION 'OVERPAYMENT: Payment of % exceeds remaining balance of %',
      NEW.amount, (v_bill.payable_amount - v_bill.paid_amount);
  END IF;

  UPDATE bill
  SET paid_amount = v_new_paid,
      is_frozen = TRUE
  WHERE id = NEW.bill_id;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_payment_before_insert
BEFORE INSERT ON payment
FOR EACH ROW EXECUTE FUNCTION apply_payment_with_lock();

-- 7. Reconciliation views (must always return 0 rows)
CREATE OR REPLACE VIEW v_order_line_reconciliation AS
WITH kot_sums AS (
  SELECT
    order_line_id,
    COALESCE(SUM(quantity), 0)::INTEGER AS kot_qty_sum,
    COALESCE(SUM(cancelled_quantity), 0)::INTEGER AS kot_cancelled_sum
  FROM kot_line
  GROUP BY order_line_id
),
cancel_sums AS (
  SELECT
    order_line_id,
    COALESCE(SUM(cancelled_qty), 0)::INTEGER AS cancellation_log_sum
  FROM order_line_cancellation
  GROUP BY order_line_id
)
SELECT
  ol.id AS order_line_id,
  ol.order_id,
  ol.submitted_quantity,
  COALESCE(ks.kot_qty_sum, 0) AS kot_qty_sum,
  ol.cancelled_quantity,
  COALESCE(ks.kot_cancelled_sum, 0) AS kot_cancelled_sum,
  COALESCE(cs.cancellation_log_sum, 0) AS cancellation_log_sum
FROM order_line ol
LEFT JOIN kot_sums ks ON ks.order_line_id = ol.id
LEFT JOIN cancel_sums cs ON cs.order_line_id = ol.id
WHERE ol.submitted_quantity <> COALESCE(ks.kot_qty_sum, 0)
   OR ol.cancelled_quantity <> COALESCE(ks.kot_cancelled_sum, 0)
   OR ol.cancelled_quantity <> COALESCE(cs.cancellation_log_sum, 0);

CREATE OR REPLACE VIEW v_bill_reconciliation AS
WITH line_sums AS (
  SELECT
    bill_id,
    COALESCE(SUM(line_base), 0)::NUMERIC(12, 2) AS sum_line_base,
    COALESCE(SUM(discount_share), 0)::NUMERIC(12, 2) AS sum_discount_share,
    COALESCE(SUM(net_base), 0)::NUMERIC(12, 2) AS sum_net_base,
    COALESCE(SUM(tax_amount), 0)::NUMERIC(12, 2) AS sum_tax_amount,
    COALESCE(SUM(line_total), 0)::NUMERIC(12, 2) AS sum_line_total
  FROM bill_line
  GROUP BY bill_id
),
payment_sums AS (
  SELECT
    bill_id,
    COALESCE(SUM(amount), 0)::NUMERIC(12, 2) AS sum_paid
  FROM payment
  GROUP BY bill_id
)
SELECT
  b.id AS bill_id,
  b.order_id,
  b.subtotal,
  COALESCE(ls.sum_line_base, 0) AS sum_line_base,
  b.discount_amount,
  COALESCE(ls.sum_discount_share, 0) AS sum_discount_share,
  b.taxable_amount,
  COALESCE(ls.sum_net_base, 0) AS sum_net_base,
  b.tax_amount,
  COALESCE(ls.sum_tax_amount, 0) AS sum_tax_amount,
  b.payable_amount,
  COALESCE(ls.sum_line_total, 0) AS sum_line_total,
  b.paid_amount,
  COALESCE(ps.sum_paid, 0) AS sum_paid
FROM bill b
LEFT JOIN line_sums ls ON ls.bill_id = b.id
LEFT JOIN payment_sums ps ON ps.bill_id = b.id
WHERE b.subtotal <> COALESCE(ls.sum_line_base, 0)
   OR b.discount_amount <> COALESCE(ls.sum_discount_share, 0)
   OR b.taxable_amount <> COALESCE(ls.sum_net_base, 0)
   OR b.tax_amount <> COALESCE(ls.sum_tax_amount, 0)
   OR b.payable_amount <> COALESCE(ls.sum_line_total, 0)
   OR b.paid_amount <> COALESCE(ps.sum_paid, 0);
