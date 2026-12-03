drop policy if exists "Customers update own order location sharing" on public.customer_live_locations;
create policy "Customers update own order location sharing"
on public.customer_live_locations
for update to authenticated
using (
  customer_id = (select auth.uid())
  and exists (
    select 1 from public.orders
    where orders.id = customer_live_locations.order_id
      and orders.customer_id = (select auth.uid())
  )
)
with check (
  customer_id = (select auth.uid())
  and exists (
    select 1 from public.orders
    where orders.id = customer_live_locations.order_id
      and orders.customer_id = (select auth.uid())
      and (
        orders.status not in ('Delivered', 'Cancelled')
        or (
          customer_live_locations.is_sharing = false
          and customer_live_locations.latitude is null
          and customer_live_locations.longitude is null
        )
      )
  )
);