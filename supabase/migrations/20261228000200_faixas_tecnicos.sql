-- ==============================================================================
-- Faixas de metas dos técnicos: quanto mais serviços concluídos / fechados no mês, maior a recompensa.
-- Duas métricas independentes: os_done (serviços concluídos, por quem executou) e os_opened (serviços fechados).
-- Cada faixa: a partir de quantos serviços no mês (from_qty), bônus fixo em R$ e % extra sobre o lucro dos serviços.
-- Vale a MAIOR faixa atingida (não soma faixas). Só configuração e acompanhamento: NÃO paga nada sozinha.
-- Todo mundo da loja lê (o técnico precisa ver o que falta); só admin/dono altera.
-- ==============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.tech_tier_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  metric TEXT NOT NULL CHECK (metric IN ('os_done', 'os_opened')),
  from_qty INTEGER NOT NULL CHECK (from_qty >= 1),
  bonus_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (bonus_amount >= 0),
  extra_percent NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (extra_percent >= 0 AND extra_percent <= 100),
  updated_by UUID REFERENCES auth.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (store_id, metric, from_qty)
);
CREATE INDEX IF NOT EXISTS idx_tech_tier_rules_store ON public.tech_tier_rules (store_id);

ALTER TABLE public.tech_tier_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY tech_tier_rules_select ON public.tech_tier_rules FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.member_stores m WHERE m.user_id = auth.uid() AND m.store_id = tech_tier_rules.store_id));
CREATE POLICY tech_tier_rules_write ON public.tech_tier_rules FOR ALL TO authenticated
  USING (public.goal_is_owner(store_id)) WITH CHECK (public.goal_is_owner(store_id));

REVOKE ALL ON TABLE public.tech_tier_rules FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tech_tier_rules TO authenticated;

COMMIT;
