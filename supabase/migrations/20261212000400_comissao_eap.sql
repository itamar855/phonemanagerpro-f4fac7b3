-- ============================================================
-- Comissões novas do EAP: estrutura DESLIGADA, só configuração e relatório (simulação).
--   * serviço fechado (OS aberta pelo login do vendedor, já entregue)
--   * aparelho comprado para a loja (cadastrado no Estoque pelo técnico)
-- NÃO paga nada e NÃO mexe na liquidação atual (settle_commissions) nem na comissão de vendas/OS existente.
-- Quando o dono ligar, o relatório passa de "simulação" para "a pagar"; o pagamento em si é outra etapa.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.eap_commission_settings (
  store_id UUID PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  updated_by UUID REFERENCES auth.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.eap_commission_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event TEXT NOT NULL CHECK (event IN ('service_closed', 'device_bought')),
  mode TEXT NOT NULL CHECK (mode IN ('percent', 'fixed')),   -- percent: % da base | fixed: R$ por ocorrência
  value NUMERIC(12,2) NOT NULL CHECK (value >= 0),
  active BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID REFERENCES auth.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, event),
  CHECK (mode <> 'percent' OR value <= 100)
);
CREATE INDEX IF NOT EXISTS idx_eap_commission_rules_store ON public.eap_commission_rules (store_id);

ALTER TABLE public.eap_commission_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eap_commission_rules ENABLE ROW LEVEL SECURITY;

-- Só admin/dono configura. O gerente lê (para o relatório) mas não altera. Colaborador não lê nada daqui.
CREATE POLICY eap_comm_settings_select ON public.eap_commission_settings FOR SELECT TO authenticated USING (public.goal_is_manager(store_id));
CREATE POLICY eap_comm_settings_write ON public.eap_commission_settings FOR ALL TO authenticated
  USING (public.goal_is_owner(store_id)) WITH CHECK (public.goal_is_owner(store_id));
CREATE POLICY eap_comm_rules_select ON public.eap_commission_rules FOR SELECT TO authenticated USING (public.goal_is_manager(store_id));
CREATE POLICY eap_comm_rules_write ON public.eap_commission_rules FOR ALL TO authenticated
  USING (public.goal_is_owner(store_id)) WITH CHECK (public.goal_is_owner(store_id));

REVOKE ALL ON TABLE public.eap_commission_settings, public.eap_commission_rules FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.eap_commission_settings, public.eap_commission_rules TO authenticated;

-- Relatório: uma linha por ocorrência que tem regra ativa. Só admin/dono/gerente da loja.
-- simulated = true enquanto o módulo estiver desligado (nada é devido, é só "quanto seria").
CREATE OR REPLACE FUNCTION public.eap_commission_report(p_store UUID, p_from DATE, p_to DATE)
RETURNS TABLE (
  user_id UUID, person_name TEXT, event TEXT, event_date DATE, ref TEXT,
  base NUMERIC, mode TEXT, rule_value NUMERIC, commission NUMERIC, simulated BOOLEAN
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH ok AS (SELECT public.goal_is_manager(p_store) AS allowed),
  en AS (SELECT COALESCE((SELECT s.enabled FROM public.eap_commission_settings s WHERE s.store_id = p_store), false) AS enabled),
  occ AS (
    -- serviço fechado: OS aberta pelo vendedor e já entregue; vale pela data da entrega
    SELECT os.created_by AS uid, 'service_closed'::text AS ev,
           (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date AS d,
           trim(COALESCE(os.device_brand, '') || ' ' || COALESCE(os.device_model, '')) AS ref,
           COALESCE(os.final_price, 0)::numeric AS base
    FROM public.service_orders os
    WHERE os.store_id = p_store AND os.created_by IS NOT NULL AND os.delivered_at IS NOT NULL
      AND (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    UNION ALL
    -- aparelho comprado para a loja: cadastrado no Estoque (sem aparelho recebido em troca)
    SELECT p.created_by, 'device_bought',
           (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           COALESCE(NULLIF(trim(p.name), ''), trim(COALESCE(p.brand, '') || ' ' || COALESCE(p.model, ''))),
           COALESCE(p.cost_price, 0)::numeric
    FROM public.products p
    WHERE p.store_id = p_store AND p.product_type = 'celular' AND p.created_by IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.sales sl WHERE sl.trade_in_product_id = p.id)
      AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  )
  SELECT o.uid, COALESCE(NULLIF(pr.display_name, ''), 'Sem nome'), o.ev, o.d, o.ref, o.base, r.mode, r.value,
         round(CASE WHEN r.mode = 'percent' THEN o.base * r.value / 100 ELSE r.value END, 2),
         NOT (SELECT enabled FROM en)
  FROM occ o
  JOIN public.eap_commission_rules r ON r.user_id = o.uid AND r.store_id = p_store AND r.event = o.ev AND r.active
  LEFT JOIN public.profiles pr ON pr.user_id = o.uid
  WHERE (SELECT allowed FROM ok)
  ORDER BY o.d DESC, 2;
$$;
REVOKE ALL ON FUNCTION public.eap_commission_report(UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.eap_commission_report(UUID, DATE, DATE) TO authenticated;
