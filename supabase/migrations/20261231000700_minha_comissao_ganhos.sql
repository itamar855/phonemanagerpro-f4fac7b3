-- Minha comissão: a própria pessoa vê os ganhos de EAP do período (OS fechadas, compra de aparelho,
-- economia na troca e desconto à vista), item por item, e o que já foi pago.
-- Função NOVA e só de leitura. Não altera eap_commission_report (que continua restrita a gerente).
-- Mesma regra de cálculo do eap_commission_report, filtrada para auth.uid().

CREATE OR REPLACE FUNCTION public.my_eap_earnings(p_from date, p_to date)
RETURNS TABLE(store_id uuid, event text, event_date date, ref text, base numeric, mode text, rule_value numeric, commission numeric, paid boolean, source_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH me AS (SELECT auth.uid() AS uid),
  st AS (
    SELECT DISTINCT r.store_id
    FROM public.eap_commission_rules r
    JOIN public.eap_commission_settings s ON s.store_id = r.store_id AND s.enabled
    WHERE r.user_id = (SELECT uid FROM me) AND r.active
  ),
  occ AS (
    SELECT os.store_id AS sid, os.created_by AS uid, 'service_closed'::text AS ev,
           (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date AS d,
           trim(COALESCE(os.device_brand, '') || ' ' || COALESCE(os.device_model, '')) AS ref,
           COALESCE(os.final_price, 0)::numeric AS base, os.id AS src
    FROM public.service_orders os
    WHERE os.store_id IN (SELECT store_id FROM st) AND os.created_by = (SELECT uid FROM me)
      AND os.delivered_at IS NOT NULL AND os.status = 'delivered'
      AND (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    UNION ALL
    SELECT p.store_id, p.created_by, 'device_bought',
           (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           COALESCE(NULLIF(trim(p.name), ''), trim(COALESCE(p.brand, '') || ' ' || COALESCE(p.model, ''))),
           COALESCE(p.cost_price, 0)::numeric, p.id
    FROM public.products p
    WHERE p.store_id IN (SELECT store_id FROM st) AND p.product_type = 'celular' AND p.created_by = (SELECT uid FROM me)
      AND NOT EXISTS (SELECT 1 FROM public.sales sl WHERE sl.trade_in_product_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM public.product_history h WHERE h.product_id = p.id AND h.action = 'Compra avulsa de cliente')
      AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    UNION ALL
    SELECT e.store_id, e.created_by, 'trade_in_saving',
           (COALESCE(sl.created_at, ph.at, e.updated_at) AT TIME ZONE 'America/Sao_Paulo')::date,
           trim(COALESCE(e.model, '') || ' ' || COALESCE(e.storage, '')),
           GREATEST(0, e.offer_max - e.agreed_value)::numeric, e.id
    FROM public.tradein_evaluations e
    LEFT JOIN public.sales sl ON sl.id = e.sale_id
    LEFT JOIN LATERAL (
      SELECT min(h.created_at) AS at
      FROM public.products p JOIN public.product_history h ON h.product_id = p.id AND h.action = 'Compra avulsa de cliente'
      WHERE e.imei IS NOT NULL AND p.imei = e.imei AND p.store_id = e.store_id
    ) ph ON true
    WHERE e.store_id IN (SELECT store_id FROM st) AND e.status = 'aceita' AND e.created_by = (SELECT uid FROM me)
      AND e.agreed_value IS NOT NULL
      AND (e.sale_id IS NOT NULL OR ph.at IS NOT NULL)
      AND (COALESCE(sl.created_at, ph.at, e.updated_at) AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    UNION ALL
    SELECT sl.store_id, COALESCE(sl.seller_id, sl.created_by), 'cash_discount_saving',
           (sl.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           COALESCE(NULLIF(trim(sl.customer_name), ''), 'Venda'),
           sl.cash_saving::numeric, sl.id
    FROM public.sales sl
    WHERE sl.store_id IN (SELECT store_id FROM st) AND COALESCE(sl.cash_saving, 0) > 0
      AND COALESCE(sl.seller_id, sl.created_by) = (SELECT uid FROM me)
      AND (sl.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  ),
  calc AS (
    SELECT o.sid, o.ev, o.d, o.ref, o.base, r.mode, r.value AS rule_value, o.src, o.uid,
           round(CASE
             WHEN o.ev IN ('trade_in_saving', 'cash_discount_saving') AND o.base <= 0 THEN 0
             WHEN r.mode = 'percent' THEN o.base * r.value / 100
             ELSE r.value END, 2) AS commission
    FROM occ o
    JOIN public.eap_commission_rules r ON r.user_id = o.uid AND r.store_id = o.sid AND r.event = o.ev AND r.active
  )
  SELECT c.sid, c.ev, c.d, c.ref, c.base, c.mode, c.rule_value, c.commission,
         EXISTS (SELECT 1 FROM public.eap_commission_payments pay
                 WHERE pay.event = c.ev AND pay.source_id = c.src AND pay.user_id = c.uid),
         c.src
  FROM calc c
  WHERE c.commission > 0
  ORDER BY c.d DESC, c.ev;
$function$;

REVOKE ALL ON FUNCTION public.my_eap_earnings(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_eap_earnings(date, date) TO authenticated;
