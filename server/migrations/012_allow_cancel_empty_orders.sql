-- 012: Allow cancelling ACTIVE / READY_FOR_BILLING orders once all items have been removed/cancelled and no payment exists.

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
        SELECT 1 FROM kot k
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
