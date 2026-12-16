-- Teste da migration 20261216000200_pedidos_solicitacoes.sql (Postgres local descartável, dados fictícios).
-- Uso: createdb pedidos_test; psql -d pedidos_test -f este_arquivo (a migration é aplicada no meio).
\set ON_ERROR_STOP off
CREATE SCHEMA auth; CREATE SCHEMA private;
CREATE ROLE authenticated NOLOGIN; CREATE ROLE anon NOLOGIN; CREATE ROLE service_role NOLOGIN;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin','gerente','vendedor','tecnico');
CREATE TABLE public.stores (id uuid PRIMARY KEY, name text);
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE TABLE public.member_stores (user_id uuid, store_id uuid);
-- mesma regra da função real (migration 20261118020000)
CREATE FUNCTION public.app_store_access(p_store_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.user_roles where user_id = (select auth.uid()) and role::text = 'admin')
    or (p_store_id is not null and exists (select 1 from public.member_stores where user_id = (select auth.uid()) and store_id = p_store_id)))
$$;
GRANT USAGE ON SCHEMA public, private, auth TO authenticated;
GRANT SELECT ON public.user_roles, public.member_stores, public.stores TO authenticated;
INSERT INTO public.stores VALUES ('10000000-0000-0000-0000-000000000001','Loja A'), ('10000000-0000-0000-0000-000000000002','Loja B');
INSERT INTO public.user_roles VALUES
 ('a0000000-0000-0000-0000-000000000001','admin'),
 ('b0000000-0000-0000-0000-000000000001','vendedor'),
 ('b0000000-0000-0000-0000-000000000002','vendedor'),
 ('b0000000-0000-0000-0000-000000000003','gerente');
INSERT INTO public.member_stores VALUES
 ('b0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001'),
 ('b0000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002'),
 ('b0000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001');
\i supabase/migrations/20261216000200_pedidos_solicitacoes.sql

-- helper: roda um comando como o usuário e diz se passou (ok) ou foi barrado (bloqueado)
CREATE FUNCTION public.t(nome text, uid text, sql_text text, esperado text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text; n int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid, false);
  SET LOCAL ROLE authenticated;
  BEGIN
    EXECUTE sql_text;
    GET DIAGNOSTICS n = ROW_COUNT;
    r := CASE WHEN n = 0 AND sql_text ~* '^(update|delete)' THEN 'bloqueado' ELSE 'ok' END;
  EXCEPTION WHEN OTHERS THEN r := 'bloqueado'; END;
  RESET ROLE;
  RAISE NOTICE '% : %', CASE WHEN r = esperado THEN 'PASSOU' ELSE 'FALHOU' END, nome;
END $$;

SELECT public.t('vendedora A registra pedido na loja A', 'b0000000-0000-0000-0000-000000000001', $$insert into public.order_requests (store_id, created_by, item) values ('10000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','iPhone 13')$$, 'ok');
SELECT public.t('vendedora A tenta registrar na loja B', 'b0000000-0000-0000-0000-000000000001', $$insert into public.order_requests (store_id, created_by, item) values ('10000000-0000-0000-0000-000000000002','b0000000-0000-0000-0000-000000000001','iPhone 13')$$, 'bloqueado');
SELECT public.t('vendedora A registra em nome de outra pessoa', 'b0000000-0000-0000-0000-000000000001', $$insert into public.order_requests (store_id, created_by, item) values ('10000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000003','Capa')$$, 'bloqueado');
SELECT public.t('quantidade zero é recusada', 'b0000000-0000-0000-0000-000000000001', $$insert into public.order_requests (store_id, created_by, item, quantity) values ('10000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','Capa', 0)$$, 'bloqueado');
SELECT public.t('status inventado é recusado', 'b0000000-0000-0000-0000-000000000001', $$insert into public.order_requests (store_id, created_by, item, status) values ('10000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','Capa', 'xyz')$$, 'bloqueado');
DO $$ DECLARE n int; BEGIN
  PERFORM set_config('request.jwt.claim.sub','b0000000-0000-0000-0000-000000000002',false);
  SET LOCAL ROLE authenticated; SELECT count(*) INTO n FROM public.order_requests; RESET ROLE;
  RAISE NOTICE '% : vendedora B enxerga 0 pedidos da loja A (viu %)', CASE WHEN n = 0 THEN 'PASSOU' ELSE 'FALHOU' END, n;
END $$;
SELECT public.t('vendedora B não atualiza pedido da loja A', 'b0000000-0000-0000-0000-000000000002', $$update public.order_requests set status='ordered'$$, 'bloqueado');
SELECT public.t('vendedora B não apaga pedido da loja A', 'b0000000-0000-0000-0000-000000000002', $$delete from public.order_requests$$, 'bloqueado');
SELECT public.t('gerente da loja A marca como comprado', 'b0000000-0000-0000-0000-000000000003', $$update public.order_requests set status='ordered'$$, 'ok');
SELECT public.t('ninguém troca quem registrou', 'b0000000-0000-0000-0000-000000000003', $$update public.order_requests set created_by='b0000000-0000-0000-0000-000000000003'$$, 'bloqueado');
SELECT public.t('admin apaga pedido de qualquer loja', 'a0000000-0000-0000-0000-000000000001', $$delete from public.order_requests$$, 'ok');

-- conferências de dados (rodam como dono da tabela)
INSERT INTO public.order_requests (store_id, created_by, item) VALUES ('10000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','Fone');
SELECT set_config('request.jwt.claim.sub','b0000000-0000-0000-0000-000000000003',false);
UPDATE public.order_requests SET status = 'arrived';
SELECT CASE WHEN status_changed_at IS NOT NULL AND status_changed_by = 'b0000000-0000-0000-0000-000000000003' THEN 'PASSOU' ELSE 'FALHOU' END AS "status registra quem e quando mudou" FROM public.order_requests;
SELECT CASE WHEN has_table_privilege('anon', 'public.order_requests', 'select') THEN 'FALHOU' ELSE 'PASSOU' END AS "visitante sem login não lê";
