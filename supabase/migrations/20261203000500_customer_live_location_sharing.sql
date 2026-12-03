create table if not exists public.customer_live_locations (
  order_id bigint primary key references public.orders(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  latitude double precision,
  longitude double precision,
  is_sharing boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint customer_live_locations_latitude_range
    check (latitude is null or latitude between -90 and 90),
  constraint customer_live_locations_longitude_range
    check (longitude is null or longitude between -180 and 180)
);

create index if not exists customer_live_locations_customer_id_idx
  on public.customer_live_locations(customer_id);

alter table public.customer_live_locations enable row level security;

grant select, insert, update on public.customer_live_locations to authenticated;

drop policy if exists "Customers read own live locations" on public.customer_live_locations;
create policy "Customers read own live locations"
on public.customer_live_locations
for select to authenticated
using (customer_id = (select auth.uid()));

drop policy if exists "Admins read shared live locations" on public.customer_live_locations;
create policy "Admins read shared live locations"
on public.customer_live_locations
for select to authenticated
using (
  exists (
    select 1 from public.admin_users
    where admin_users.user_id = (select auth.uid())
  )
);

drop policy if exists "Customers start own order location sharing" on public.customer_live_locations;
create policy "Customers start own order location sharing"
on public.customer_live_locations
for insert to authenticated
with check (
  customer_id = (select auth.uid())
  and exists (
    select 1 from public.orders
    where orders.id = customer_live_locations.order_id
      and orders.customer_id = (select auth.uid())
      and orders.status not in ('Delivered', 'Cancelled')
  )
);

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
      and orders.status not in ('Delivered', 'Cancelled')
  )
)
with check (
  customer_id = (select auth.uid())
  and exists (
    select 1 from public.orders
    where orders.id = customer_live_locations.order_id
      and orders.customer_id = (select auth.uid())
      and orders.status not in ('Delivered', 'Cancelled')
  )
);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'customer_live_locations'
  ) then
    alter publication supabase_realtime add table public.customer_live_locations;
  end if;
end $$;
