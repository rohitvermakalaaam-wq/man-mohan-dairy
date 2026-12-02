-- Notify customers whenever an admin replies to a support ticket.
-- Uses the existing notifications table and its INSERT webhook for push delivery.

BEGIN;

CREATE OR REPLACE FUNCTION public.notify_customer_support_reply()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_order_id bigint;
  v_subject text;
BEGIN
  IF NEW.sender_role <> 'admin' THEN
    RETURN NEW;
  END IF;

  SELECT user_id, order_id, subject
    INTO v_user_id, v_order_id, v_subject
    FROM public.support_tickets
   WHERE id = NEW.ticket_id;

  IF v_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications
    (user_id, order_id, title, message, is_read, created_at)
  VALUES
    (
      v_user_id,
      v_order_id,
      'New Support Reply',
      format(
        'Man Mohan Dairy replied to your support request #%s: %s',
        NEW.ticket_id,
        left(NEW.message, 300)
      ),
      false,
      now()
    );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_customer_support_reply
  ON public.support_messages;

CREATE TRIGGER trg_notify_customer_support_reply
AFTER INSERT ON public.support_messages
FOR EACH ROW
EXECUTE FUNCTION public.notify_customer_support_reply();

REVOKE ALL ON FUNCTION public.notify_customer_support_reply()
  FROM PUBLIC, anon, authenticated;

COMMIT;
