create table if not exists public.products (
  id text primary key,
  slug text not null unique,
  name text not null,
  category text not null default '',
  description text not null default '',
  price_cents integer not null check (price_cents >= 0),
  sizes text[] not null default '{}',
  stock integer not null default 0 check (stock >= 0),
  images text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.store_settings (
  key text primary key,
  value text not null default ''
);

create table if not exists public.orders (
  id uuid primary key,
  email text,
  customer text,
  items jsonb not null default '[]'::jsonb,
  subtotal_cents integer not null default 0,
  shipping_cents integer not null default 0,
  total_cents integer not null default 0,
  currency text not null default 'usd',
  status text not null default 'pending',
  paypal_order_id text unique,
  paypal_capture_id text,
  shipping_details jsonb,
  stock_reserved boolean not null default false,
  reserved_until timestamptz not null default (now() + interval '3 hours'),
  created_at timestamptz not null default now()
);

alter table public.orders
  add column if not exists paypal_order_id text unique,
  add column if not exists paypal_capture_id text,
  add column if not exists reserved_until timestamptz not null default (now() + interval '3 hours');

alter table public.products enable row level security;
alter table public.store_settings enable row level security;
alter table public.orders enable row level security;

create or replace function public.reserve_order_stock(order_id uuid, product_id text, quantity integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_count integer;
begin
  if quantity < 1 then
    return false;
  end if;

  update products
  set stock = stock - quantity, updated_at = now()
  where id = product_id and active = true and stock >= quantity;

  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    return false;
  end if;

  update orders set stock_reserved = true
  where id = order_id and status = 'pending';
  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    update products set stock = stock + quantity, updated_at = now() where id = product_id;
    return false;
  end if;
  return true;
end;
$$;

create or replace function public.release_reserved_order(order_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_order public.orders%rowtype;
  item jsonb;
begin
  select * into current_order from orders where id = order_id for update;
  if not found or current_order.status <> 'pending' or not current_order.stock_reserved then
    return false;
  end if;

  for item in select value from jsonb_array_elements(current_order.items)
  loop
    update products
    set stock = stock + (item->>'quantity')::integer, updated_at = now()
    where id = item->>'product_id';
  end loop;

  update orders set status = 'expired', stock_reserved = false where id = order_id;
  return true;
end;
$$;

create or replace function public.release_expired_orders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  expired_order record;
  released_count integer := 0;
begin
  for expired_order in
    select id from orders
    where status = 'pending' and stock_reserved = true and reserved_until <= now()
    order by reserved_until
    limit 100
  loop
    if release_reserved_order(expired_order.id) then
      released_count := released_count + 1;
    end if;
  end loop;
  return released_count;
end;
$$;

revoke all on function public.reserve_order_stock(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.release_reserved_order(uuid) from public, anon, authenticated;
revoke all on function public.release_expired_orders() from public, anon, authenticated;
grant execute on function public.reserve_order_stock(uuid, text, integer) to service_role;
grant execute on function public.release_reserved_order(uuid) to service_role;
grant execute on function public.release_expired_orders() to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-assets', 'store-assets', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
