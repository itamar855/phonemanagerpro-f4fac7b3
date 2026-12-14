-- ============================================================
-- Comissão da ECONOMIA na compra de aparelho (Balcão): terceiro evento da estrutura do EAP.
--   economia = teto do simulador (offer_max) - valor combinado (agreed_value), mínimo 0
--   vale para aparelho comprado avulso do cliente e para aparelho recebido em troca
--   pessoa = quem fez a avaliação; só conta depois que o aparelho entrou no estoque
--     (troca: avaliação ligada a uma venda; compra avulsa: entrada "Compra avulsa de cliente" no histórico)
-- Continua DESLIGADO por padrão e só simula. NÃO paga nada e não mexe em settle_commissions.
-- Também: o "aparelho comprado" do técnico (device_bought) deixa de contar as compras avulsas do Balcão.
-- ============================================================

ALTER TABLE public.eap_commission_rules DROP CONSTRAINT IF EXISTS eap_commission_rules_event_check;
ALTER TABLE public.eap_commission_rules ADD CONSTRAINT eap_commission_rules_event_check
  CHECK (event IN ('service_closed', 'device_bought', 'trade_in_saving'));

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
