-- ============================================================
-- 1) Comissão ao vivo na avaliação (vendedor vê a PRÓPRIA regra, só com o módulo ligado)
-- 2) Comissão do desconto à vista: juros da maquineta embutido no preço de tabela que o vendedor conseguiu manter
--      juros embutido = preço de tabela x taxa da maquineta nas parcelas de referência (ex.: 12x)
--      preço à vista de referência = preço de tabela - juros
--      economizado = max(0, preço final - preço à vista de referência)   (dar o desconto inteiro = 0)
--    A economia é gravada na venda (sales.cash_saving) no momento da venda, para não mudar se a taxa mudar depois.
-- Continua DESLIGADO por padrão e só simula. NÃO paga nada e não mexe em settle_commissions.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.card_fee_settings (
  store_id UUID PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  ref_installments INTEGER NOT NULL DEFAULT 12 CHECK (ref_installments BETWEEN 1 AND 24),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.card_fee_rates (
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  installments INTEGER NOT NULL CHECK (installments BETWEEN 1 AND 24),
  fee_percent NUMERIC(5,2) NOT NULL CHECK (fee_percent >= 0 AND fee_percent <= 50),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, installments)
);
ALTER TABLE public.card_fee_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.card_fee_rates ENABLE ROW LEVEL SECURITY;
-- quem vende precisa ler a taxa da loja; só admin/dono altera
CREATE POLICY card_fee_settings_select ON public.card_fee_settings FOR SELECT TO authenticated
  USING (public.goal_is_owner(store_id) OR EXISTS (SELECT 1 FROM public.member_stores ms WHERE ms.user_id = auth.uid() AND ms.store_id = card_fee_settings.store_id));
CREATE POLICY card_fee_settings_write ON public.card_fee_settings FOR ALL TO authenticated
  USING (public.goal_is_owner(store_id)) WITH CHECK (public.goal_is_owner(store_id));
CREATE POLICY card_fee_rates_select ON public.card_fee_rates FOR SELECT TO authenticated
  USING (public.goal_is_owner(store_id) OR EXISTS (SELECT 1 FROM public.member_stores ms WHERE ms.user_id = auth.uid() AND ms.store_id = card_fee_rates.store_id));
CREATE POLICY card_fee_rates_write ON public.card_fee_rates FOR ALL TO authenticated
  USING (public.goal_is_owner(store_id)) WITH CHECK (public.goal_is_owner(store_id));
REVOKE ALL ON TABLE public.card_fee_settings, public.card_fee_rates FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.card_fee_settings, public.card_fee_rates TO authenticated;

-- economia à vista gravada na venda (nulas quando a taxa não está cadastrada)
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS cash_saving NUMERIC(12,2) CHECK (cash_saving IS NULL OR cash_saving >= 0);
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS ref_fee_percent NUMERIC(5,2);

ALTER TABLE public.eap_commission_rules DROP CONSTRAINT IF EXISTS eap_commission_rules_event_check;
ALTER TABLE public.eap_commission_rules ADD CONSTRAINT eap_commission_rules_event_check
  CHECK (event IN ('service_closed', 'device_bought', 'trade_in_saving', 'cash_discount_saving'));

-- A regra DA PRÓPRIA pessoa, só com o módulo ligado na loja (sem linha = não mostrar nada ao vendedor).
CREATE OR REPLACE FUNCTION public.eap_my_commission_rule(p_store UUID, p_event TEXT)
RETURNS TABLE (mode TEXT, value NUMERIC)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT r.mode, r.value
  FROM public.eap_commission_rules r
  JOIN public.eap_commission_settings s ON s.store_id = r.store_id AND s.enabled
  WHERE r.store_id = p_store AND r.user_id = auth.uid() AND r.event = p_event AND r.active
    AND EXISTS (SELECT 1 FROM public.member_stores ms WHERE ms.user_id = auth.uid() AND ms.store_id = p_store)
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.eap_my_commission_rule(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.eap_my_commission_rule(UUID, TEXT) TO authenticated;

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
    SELECT os.created_by AS uid, 'service_closed'::text AS ev,
           (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date AS d,
           trim(COALESCE(os.device_brand, '') || ' ' || COALESCE(os.device_model, '')) AS ref,
           COALESCE(os.final_price, 0)::numeric AS base
    FROM public.service_orders os
    WHERE os.store_id = p_store AND os.created_by IS NOT NULL AND os.delivered_at IS NOT NULL
      AND (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    UNION ALL
    SELECT p.created_by, 'device_bought',
           (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           COALESCE(NULLIF(trim(p.name), ''), trim(COALESCE(p.brand, '') || ' ' || COALESCE(p.model, ''))),
           COALESCE(p.cost_price, 0)::numeric
    FROM public.products p
    WHERE p.store_id = p_store AND p.product_type = 'celular' AND p.created_by IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.sales sl WHERE sl.trade_in_product_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM public.product_history h WHERE h.product_id = p.id AND h.action = 'Compra avulsa de cliente')
      AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    UNION ALL
    -- economia: avaliação aceita, com aparelho já no estoque (troca vendida ou compra avulsa registrada)
    SELECT e.created_by, 'trade_in_saving',
           (e.updated_at AT TIME ZONE 'America/Sao_Paulo')::date,
           trim(COALESCE(e.model, '') || ' ' || COALESCE(e.storage, '')),
           GREATEST(0, e.offer_max - e.agreed_value)::numeric
    FROM public.tradein_evaluations e
    WHERE e.store_id = p_store AND e.status = 'aceita' AND e.created_by IS NOT NULL AND e.agreed_value IS NOT NULL
      AND (
        e.sale_id IS NOT NULL
        OR EXISTS (
          SELECT 1 FROM public.products p JOIN public.product_history h ON h.product_id = p.id AND h.action = 'Compra avulsa de cliente'
          WHERE e.imei IS NOT NULL AND p.imei = e.imei AND p.store_id = e.store_id
        )
      )
      AND (e.updated_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    UNION ALL
    -- desconto à vista: juros embutido no preço de tabela que o vendedor conseguiu manter (gravado na venda)
    SELECT COALESCE(sl.seller_id, sl.created_by), 'cash_discount_saving',
           (sl.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           COALESCE(NULLIF(trim(sl.customer_name), ''), 'Venda'),
           sl.cash_saving::numeric
    FROM public.sales sl
    WHERE sl.store_id = p_store AND COALESCE(sl.cash_saving, 0) > 0 AND COALESCE(sl.seller_id, sl.created_by) IS NOT NULL
      AND (sl.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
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
