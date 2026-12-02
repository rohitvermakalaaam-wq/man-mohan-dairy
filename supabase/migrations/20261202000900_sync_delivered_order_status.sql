-- Man Mohan Dairy: keep the main order status in sync with delivery completion.
-- When a delivery is marked Delivered, mark its non-cancelled order Delivered too.
-- This also activates the existing order-status customer notification trigger.

BEGIN;

CREATE OR REPLACE FUNCTION public.sync_order_status_after_delivery()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.delivery_status = 'Delivered' THEN
    UPDATE public.orders
       SET status = 'Delivered'
     WHERE id = NEW.order_id
       AND status IN ('Pending', 'Confirmed');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_order_status_after_delivery
  ON public.deliveries;

CREATE TRIGGER trg_sync_order_status_after_delivery
AFTER INSERT OR UPDATE OF delivery_status
ON public.deliveries
FOR EACH ROW
WHEN (NEW.delivery_status = 'Delivered')
EXECUTE FUNCTION public.sync_order_status_after_delivery();

REVOKE ALL ON FUNCTION public.sync_order_status_after_delivery()
  FROM PUBLIC, anon, authenticated;

COMMIT;
