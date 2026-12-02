-- Allow authorised admins to view customer notification history.
-- Read-only: this policy does not let admins alter customer notification read states.

BEGIN;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can view customer notifications" ON public.notifications;

CREATE POLICY "Admins can view customer notifications"
ON public.notifications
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
