-- Man Mohan Dairy: create customer notifications when delivery progress changes.
-- Safe migration: does not create orders or change stock.

BEGIN;

CREATE OR REPLACE FUNCTION public.notify_customer_delivery_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_id uuid;
  v_title text;
  v_message text;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.delivery_status IS NOT DISTINCT FROM OLD.delivery_status THEN
    RETURN NEW;
  END IF;

  IF NEW.delivery_status = 'Assigned' THEN
    v_title := 'Delivery Assigned';
    v_message := format(
      'A delivery person has been assigned to your order #%s.',
      NEW.order_id
    );
  ELSIF NEW.delivery_status = 'Picked Up' THEN
    v_title := 'Order Picked Up';
    v_message := format(
      'Your order #%s has been picked up and is being prepared for delivery.',
      NEW.order_id
    );
  ELSIF NEW.delivery_status = 'Out for Delivery' THEN
    v_title := 'Out for Delivery';
    v_message := format(
      'Your order #%s is on its way.',
      NEW.order_id
    );
  ELSIF NEW.delivery_status = 'Delivered' THEN
    v_title := 'Order Delivered';
    v_message := format(
      'Your order #%s has been delivered. Thank you for choosing Man Mohan Dairy!',
      NEW.order_id
    );
  ELSIF NEW.delivery_status = 'Delivery Failed' THEN
    v_title := 'Delivery Update';
    v_message := format(
      'We could not complete delivery of order #%s. Please contact Man Mohan Dairy.',
      NEW.order_id
    );
  ELSE
    RETURN NEW;
  END IF;

  SELECT customer_id
    INTO v_customer_id
    FROM public.orders
   WHERE id = NEW.order_id;

  IF v_customer_id IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications
    (user_id, order_id, title, message, is_read, created_at)
  VALUES
    (v_customer_id, NEW.order_id, v_title, v_message, false, now());

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_customer_delivery_status_change
  ON public.deliveries;

CREATE TRIGGER trg_notify_customer_delivery_status_change
AFTER INSERT OR UPDATE OF delivery_status
ON public.deliveries
FOR EACH ROW
EXECUTE FUNCTION public.notify_customer_delivery_status_change();

REVOKE ALL ON FUNCTION public.notify_customer_delivery_status_change()
  FROM PUBLIC, anon, authenticated;

COMMIT;
