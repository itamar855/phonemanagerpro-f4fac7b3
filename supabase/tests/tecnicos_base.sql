-- (F4 agora confere que a OS reaberta NÃO entra na comissão)
-- Esquema mínimo (só as colunas que as funções de metas, ranking, peças e comissão leem) para testar em banco local descartável.
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
end $$;
create table public.stores (id uuid primary key, name text);
create table public.profiles (user_id uuid primary key, display_name text);
create table public.user_roles (user_id uuid, role text);
create table public.member_stores (user_id uuid, store_id uuid);
create table public.accessories (id uuid primary key, name text, store_id uuid);
create table public.transactions (id uuid primary key default gen_random_uuid(), store_id uuid, type text, category text, metadata jsonb, created_at timestamptz default now(), created_by uuid);
create table public.products (id uuid primary key default gen_random_uuid(), store_id uuid, product_type text, status text default 'in_stock', name text, brand text, model text, imei text, cost_price numeric, supplier_name text, created_at timestamptz default now(), created_by uuid);
create table public.service_orders (id uuid primary key default gen_random_uuid(), store_id uuid, status text, technician_id uuid, created_by uuid, delivered_at timestamptz, created_at timestamptz default now(), final_price numeric, estimated_price numeric, device_brand text default '', device_model text default '');
create table public.sales (id uuid primary key default gen_random_uuid(), store_id uuid, product_id uuid, created_by uuid, seller_id uuid, sale_price numeric, created_at timestamptz default now(), trade_in_product_id uuid, customer_name text);
create table public.service_order_items (id uuid primary key default gen_random_uuid(), service_order_id uuid, product_id uuid, created_at timestamptz default now());
create table public.product_repair_items (id uuid primary key default gen_random_uuid(), part_product_id uuid, created_at timestamptz default now());
create table public.product_history (id uuid primary key default gen_random_uuid(), product_id uuid, action text, created_at timestamptz default now());
create table public.tradein_evaluations (id uuid primary key default gen_random_uuid(), store_id uuid, created_by uuid, status text, model text, storage text, offer_max numeric, agreed_value numeric, imei text, sale_id uuid, updated_at timestamptz default now());
