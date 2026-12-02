-- Man Mohan Dairy: notify customers when an order status changes.
-- Review this migration before running it in the Supabase SQL Editor.
-- This does not create test orders or change existing order/stock data.

BEGIN;

CREATE OR REPLACE FUNCTION public.notify_customer_order_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_title text;
  v_message text;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'Confirmed' THEN
    v_title := 'Order Confirmed';
    v_message := format(
      'Good news! Your order #%s has been confirmed by Man Mohan Dairy.',
      NEW.id
    );
  ELSIF NEW.status = 'Cancelled' THEN
    v_title := 'Order Cancelled';
    v_message := format(
      'Your order #%s has been cancelled. If you need help, please contact Man Mohan Dairy.',
      NEW.id
    );
  ELSIF NEW.status = 'Delivered' THEN
    v_title := 'Order Delivered';
    v_message := format(
      'Your order #%s has been marked as delivered. Thank you for choosing Man Mohan Dairy!',
      NEW.id
    );
  ELSE
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications
    (user_id, order_id, title, message, is_read, created_at)
  VALUES
    (NEW.customer_id, NEW.id, v_title, v_message, false, now());

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_customer_order_status_change ON public.orders;

CREATE TRIGGER trg_notify_customer_order_status_change
AFTER UPDATE OF status ON public.orders
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.notify_customer_order_status_change();

REVOKE ALL ON FUNCTION public.notify_customer_order_status_change() FROM PUBLIC, anon, authenticated;

COMMIT;
