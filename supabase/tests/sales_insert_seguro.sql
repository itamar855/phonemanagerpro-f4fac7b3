-- Teste da migration 20261216000100_sales_insert_seguro.sql (Postgres local descartável, dados fictícios).
-- Uso: createdb vendas_test; psql -d vendas_test -f este_arquivo (a migration é aplicada no meio).
\set ON_ERROR_STOP off
CREATE SCHEMA auth; CREATE SCHEMA private;
CREATE ROLE authenticated NOLOGIN; CREATE ROLE anon NOLOGIN;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin','gerente','vendedor','tecnico');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role, commission_on_sales boolean, commission_sales_percent numeric);
CREATE TABLE public.sales (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, sale_price numeric, commission_percent numeric, commission_value numeric, created_by uuid, store_id uuid);
GRANT USAGE ON SCHEMA public, private, auth TO authenticated;
GRANT SELECT ON public.user_roles TO authenticated; GRANT SELECT, INSERT ON public.sales TO authenticated;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated can insert sales" ON public.sales FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);
CREATE POLICY "Authenticated users can insert sales" ON public.sales FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY sales_insert_own ON public.sales FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);
CREATE POLICY sel ON public.sales FOR SELECT TO authenticated USING (true);
INSERT INTO public.user_roles VALUES
 ('a0000000-0000-0000-0000-000000000001','admin',true,0),
 ('b0000000-0000-0000-0000-000000000001','vendedor',true,5),
 ('b0000000-0000-0000-0000-000000000002','vendedor',false,8),
 ('b0000000-0000-0000-0000-000000000003','gerente',true,0),
 ('b0000000-0000-0000-0000-000000000004','vendedor',true,NULL);
\i supabase/migrations/20261216000100_sales_insert_seguro.sql
SELECT pg_temp.t('vendedor 5%: venda normal (5%, R$ 50)', 'b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 5, 50, 'ok');
SELECT pg_temp.t('vendedor 5%: sem comissão (0%, R$ 0)', 'b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 0, 0, 'ok');
SELECT pg_temp.t('vendedor 5%: comissão sobre o lucro menor (5%, R$ 12)', 'b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 5, 12, 'ok');
SELECT pg_temp.t('vendedor 5%: grava 90%', 'b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 90, 900, 'bloqueado');
SELECT pg_temp.t('vendedor 5%: percentual certo, valor inflado', 'b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 5, 400, 'bloqueado');
SELECT pg_temp.t('vendedor cria venda em nome do admin', 'b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 5, 50, 'bloqueado');
SELECT pg_temp.t('sem comissão de vendas: 0% ok', 'b0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002', 0, 0, 'ok');
SELECT pg_temp.t('sem comissão de vendas: tenta 8%', 'b0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002', 8, 80, 'bloqueado');
SELECT pg_temp.t('sem percentual cadastrado: padrão 10% ok', 'b0000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000004', 10, 100, 'ok');
SELECT pg_temp.t('sem percentual cadastrado: 11%', 'b0000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000004', 11, 110, 'bloqueado');
SELECT pg_temp.t('admin grava o que quiser', 'a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 30, 300, 'ok');
SELECT pg_temp.t('gerente grava o que quiser', 'b0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000003', 30, 300, 'ok');
