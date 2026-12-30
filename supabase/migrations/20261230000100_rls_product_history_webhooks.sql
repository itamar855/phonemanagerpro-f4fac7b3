-- Pente fino (30/12): product_history e webhooks estavam SEM RLS e com todas as permissões para anon:
-- qualquer pessoa sem login, só com a chave pública, lia, gravava e apagava (histórico de custos e URLs de webhook).
-- Agora: RLS ligado, anônimo sem acesso, e acesso só por loja (mesmo padrão de app_store_access das outras tabelas).
-- Triggers/funções SECURITY DEFINER e as edge functions (service_role) não são afetados.

BEGIN;

-- ── product_history: histórico de custo/entrada do aparelho. Só lê e insere (não se edita nem apaga histórico).
ALTER TABLE public.product_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_history FROM anon, PUBLIC;

DROP POLICY IF EXISTS product_history_select ON public.product_history;
CREATE POLICY product_history_select ON public.product_history
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_history.product_id AND public.app_store_access(p.store_id)));

DROP POLICY IF EXISTS product_history_insert ON public.product_history;
CREATE POLICY product_history_insert ON public.product_history
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_history.product_id AND public.app_store_access(p.store_id)));

REVOKE UPDATE, DELETE, TRUNCATE ON public.product_history FROM authenticated;

-- ── webhooks: só admin/gerente da loja gerencia.
ALTER TABLE public.webhooks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.webhooks FROM anon, PUBLIC;

DROP POLICY IF EXISTS webhooks_manage ON public.webhooks;
CREATE POLICY webhooks_manage ON public.webhooks
  FOR ALL TO authenticated
  USING (
    public.app_store_access(store_id)
    AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text IN ('admin', 'gerente'))
  )
  WITH CHECK (
    public.app_store_access(store_id)
    AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text IN ('admin', 'gerente'))
  );

COMMIT;
