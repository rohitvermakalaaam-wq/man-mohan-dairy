-- Ensure a customer can attach only their own order to a support ticket.
BEGIN;

DROP POLICY IF EXISTS "Customers create own support tickets"
  ON public.support_tickets;

CREATE POLICY "Customers create own support tickets"
ON public.support_tickets
FOR INSERT
TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND (
    order_id IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = support_tickets.order_id
        AND o.customer_id = (SELECT auth.uid())
    )
  )
);

COMMIT;
