-- Record the actual time a COD payment is marked as collected.
-- Existing paid orders intentionally remain NULL because their collection date is unknown.
ALTER TABLE public.orders
ADD COLUMN IF NOT EXISTS payment_collected_at timestamptz;

COMMENT ON COLUMN public.orders.payment_collected_at IS
'Timestamp when an administrator recorded the COD payment as collected; NULL when pending or historical collection date is unknown.';
