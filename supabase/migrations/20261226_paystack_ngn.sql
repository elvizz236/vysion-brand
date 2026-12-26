-- Run once in Supabase SQL Editor before enabling Paystack checkout.
-- Existing product prices were USD cents. Mark them USD until manually repriced in NGN.
alter table public.products add column if not exists price_currency text;
update public.products set price_currency='USD' where price_currency is null;
alter table public.products alter column price_currency set default 'NGN';
alter table public.products alter column price_currency set not null;
alter table public.products drop constraint if exists products_price_currency_check;
alter table public.products add constraint products_price_currency_check check (price_currency in ('NGN','USD'));
alter table public.orders add column if not exists paystack_reference text;
alter table public.orders add column if not exists paystack_transaction_id text;
create unique index if not exists orders_paystack_reference_unique on public.orders(paystack_reference) where paystack_reference is not null;
create unique index if not exists orders_paystack_transaction_id_unique on public.orders(paystack_transaction_id) where paystack_transaction_id is not null;
alter table public.orders alter column currency set default 'NGN';
-- Old shippingFee values were USD; clear them to prevent charging USD amounts as naira.
update public.store_settings set value='' where key='shippingFee';
