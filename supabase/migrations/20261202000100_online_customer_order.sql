-- Man Mohan Dairy: create Online Payment orders without changing COD checkout.
-- This wrapper reuses the existing, tested order-creation function in the same
-- database transaction, preserving product locks, order_items, stock deductions,
-- milk triggers, and rollback behavior.

BEGIN;

CREATE OR REPLACE FUNCTION public.create_online_customer_order(
  p_items jsonb,
  p_delivery_instructions text
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id uuid;
  v_order_id bigint;
BEGIN
  v_user_id := auth.uid();

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Please login before placing an order';
  END IF;

  -- Reuse the existing order flow. Any failure below rolls back this call too.
  v_order_id := public.create_customer_order(
    p_items,
    p_delivery_instructions
  );

  -- Convert this newly-created order to Online Payment before transaction commit.
  UPDATE public.orders
  SET payment_method = 'Online Payment'
  WHERE id = v_order_id
    AND customer_id = v_user_id
    AND status = 'Pending'
    AND payment_status = 'Pending';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Could not prepare the online payment order';
  END IF;

  RETURN v_order_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_online_customer_order(jsonb, text)
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.create_online_customer_order(jsonb, text)
  TO authenticated;

COMMIT;
