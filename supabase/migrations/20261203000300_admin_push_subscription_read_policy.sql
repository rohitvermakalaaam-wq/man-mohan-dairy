-- Allow authorised admins to view push-device registration metadata.
-- Subscription endpoints and credentials are not rendered in the admin UI.
BEGIN;

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can view push device registrations" ON public.push_subscriptions;

CREATE POLICY "Admins can view push device registrations"
ON public.push_subscriptions
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.admin_users au
    WHERE au.user_id = (SELECT auth.uid())
  )
);

COMMIT;
