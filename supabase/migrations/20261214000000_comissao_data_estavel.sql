-- Relatório de comissão do EAP: data estável para a economia na troca/compra.
-- Antes usava tradein_evaluations.updated_at, que muda a cada edição da avaliação (trigger de updated_at):
-- a comissão podia migrar de mês e ser paga duas vezes. Agora usa a data da venda ou do registro da compra.
-- Também: regra de valor fixo em evento de economia não paga quando a economia é zero.
-- Só substitui a função (mesma assinatura e mesmas permissões). Sem mudança de dados.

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
    WHERE os.store_id = p_store AND os.created_by IS NOT NULL AND os.delivered_at IS NOT NULL AND os.status = 'delivered'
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
    -- economia: avaliação aceita, com aparelho já no estoque (troca vendida ou compra avulsa registrada).
    -- A data é a do fato (data da venda ou do registro da compra), nunca o updated_at da avaliação:
    -- qualquer edição posterior (e-mail do cliente, observação) mudaria o mês da comissão e geraria pagamento em duplicidade.
    SELECT e.created_by, 'trade_in_saving',
           (COALESCE(sl.created_at, ph.at, e.updated_at) AT TIME ZONE 'America/Sao_Paulo')::date,
           trim(COALESCE(e.model, '') || ' ' || COALESCE(e.storage, '')),
           GREATEST(0, e.offer_max - e.agreed_value)::numeric
    FROM public.tradein_evaluations e
    LEFT JOIN public.sales sl ON sl.id = e.sale_id
    LEFT JOIN LATERAL (
      SELECT min(h.created_at) AS at
      FROM public.products p JOIN public.product_history h ON h.product_id = p.id AND h.action = 'Compra avulsa de cliente'
      WHERE e.imei IS NOT NULL AND p.imei = e.imei AND p.store_id = e.store_id
    ) ph ON true
    WHERE e.store_id = p_store AND e.status = 'aceita' AND e.created_by IS NOT NULL AND e.agreed_value IS NOT NULL
      AND (e.sale_id IS NOT NULL OR ph.at IS NOT NULL)
      AND (COALESCE(sl.created_at, ph.at, e.updated_at) AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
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
         round(CASE
           -- economia sem economia (base 0) não paga nem o valor fixo (igual à tela do vendedor)
           WHEN o.ev IN ('trade_in_saving', 'cash_discount_saving') AND o.base <= 0 THEN 0
           WHEN r.mode = 'percent' THEN o.base * r.value / 100
           ELSE r.value END, 2),
         NOT (SELECT enabled FROM en)
  FROM occ o
  JOIN public.eap_commission_rules r ON r.user_id = o.uid AND r.store_id = p_store AND r.event = o.ev AND r.active
  LEFT JOIN public.profiles pr ON pr.user_id = o.uid
  WHERE (SELECT allowed FROM ok)
  ORDER BY o.d DESC, 2;
$$;
REVOKE ALL ON FUNCTION public.eap_commission_report(UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.eap_commission_report(UUID, DATE, DATE) TO authenticated;
