-- Meta de aparelhos negociados: aparelho recebido em troca conta para quem fez a venda.
-- * novas fontes de meta devices_traded_qty / devices_traded_cost
-- * private.trade_in_entries: um aparelho por linha (vinculado à venda por trade_in_product_id OU com histórico
--   'Entrada por Trade-in'), creditado ao vendedor da venda (ou a quem registrou a entrada) no dia da venda
-- * goal_auto_values / goal_breakdown: novo item e "comprados" passa a excluir também os aparelhos com histórico de troca
-- Não mexe em comissão, vendas nem dados existentes. Corpo das funções = migration 20261218000000 + os trechos acima.
BEGIN;

ALTER TABLE public.goal_types DROP CONSTRAINT IF EXISTS goal_types_source_check;
ALTER TABLE public.goal_types ADD CONSTRAINT goal_types_source_check CHECK (source IN (
  'phones_qty', 'phones_revenue',
  'acc_premium_qty', 'acc_premium_revenue',
  'acc_normal_qty', 'acc_normal_revenue',
  'os_done_qty', 'os_done_revenue',
  'os_opened_qty', 'os_opened_revenue',
  'devices_bought_qty', 'devices_bought_cost',
  'devices_traded_qty', 'devices_traded_cost',
  'manual'
));

CREATE OR REPLACE FUNCTION private.trade_in_entries(p_store_id uuid, p_from date, p_to date)
 RETURNS TABLE(product_id uuid, uid uuid, d date, label text, cost numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT x.product_id, x.uid, x.d, x.label, x.cost
  FROM (
    SELECT DISTINCT ON (p.id)
           p.id AS product_id,
           COALESCE(sl.seller_id, sl.created_by, h.created_by) AS uid,
           (COALESCE(sl.created_at, h.created_at) AT TIME ZONE 'America/Sao_Paulo')::date AS d,
           COALESCE(NULLIF(trim(p.name), ''), trim(p.brand || ' ' || p.model)) AS label,
           p.cost_price::numeric AS cost
    FROM public.products p
    LEFT JOIN public.sales sl ON sl.trade_in_product_id = p.id
    LEFT JOIN public.product_history h ON h.product_id = p.id AND h.action = 'Entrada por Trade-in'
    WHERE p.store_id = p_store_id AND p.product_type = 'celular'
      AND (sl.id IS NOT NULL OR h.id IS NOT NULL)
    ORDER BY p.id, sl.created_at NULLS LAST, h.created_at
  ) x
  WHERE x.uid IS NOT NULL AND x.d BETWEEN p_from AND p_to;
$function$;
REVOKE ALL ON FUNCTION private.trade_in_entries(uuid, date, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.goal_auto_values(p_store_id uuid, p_from date, p_to date)
 RETURNS TABLE(user_id uuid, entry_date date, source text, qty numeric, amount numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.goal_is_manager(p_store_id) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: apenas administrador ou gerente da loja';
  END IF;

  RETURN QUERY
  -- celulares vendidos
  SELECT COALESCE(s.seller_id, s.created_by),
         (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
         'phones'::text,
         COUNT(*)::numeric,
         COALESCE(SUM(s.sale_price), 0)::numeric
  FROM public.sales s
  JOIN public.products p ON p.id = s.product_id
  WHERE s.store_id = p_store_id
    AND p.product_type = 'celular'
    AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  GROUP BY 1, 2

  UNION ALL

  -- acessórios (premium x normal), 1 transação por carrinho
  SELECT x.seller, x.d,
         CASE WHEN a.is_premium THEN 'acc_premium' ELSE 'acc_normal' END,
         SUM((item->>'qty')::numeric),
         SUM((item->>'qty')::numeric * (item->>'price')::numeric)
  FROM (
    SELECT DISTINCT ON (t.created_by, t.metadata->'cart',
                        date_trunc('minute', t.created_at))
           COALESCE(NULLIF(t.metadata->>'seller_id', '')::uuid, t.created_by) AS seller,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS d,
           t.metadata->'cart' AS cart
    FROM public.transactions t
    WHERE t.store_id = p_store_id
      AND t.type = 'income'
      AND t.category = 'acessorio'
      AND jsonb_typeof(t.metadata->'cart') = 'array'
      AND (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY t.created_by, t.metadata->'cart', date_trunc('minute', t.created_at), t.created_at
  ) x
  CROSS JOIN LATERAL jsonb_array_elements(x.cart) AS item
  JOIN public.accessories a ON a.id = (item->>'id')::uuid
  GROUP BY 1, 2, 3

  UNION ALL

  -- OS entregues por quem concluiu o serviço (se não houver, o técnico da OS)
  SELECT COALESCE(os.completed_by, os.technician_id),
         (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date,
         'os_done'::text,
         COUNT(*)::numeric,
         COALESCE(SUM(COALESCE(os.final_price, os.estimated_price, 0)), 0)::numeric
  FROM public.service_orders os
  WHERE os.store_id = p_store_id
    AND os.status = 'delivered'
    AND COALESCE(os.completed_by, os.technician_id) IS NOT NULL
    AND os.delivered_at IS NOT NULL
    AND (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  GROUP BY 1, 2

  UNION ALL

  -- Serviço fechado pelo vendedor: OS aberta pelo login dele (o técnico responsável vai em technician_id)
  SELECT os.created_by,
         (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
         'os_opened'::text,
         COUNT(*)::numeric,
         COALESCE(SUM(COALESCE(os.final_price, os.estimated_price, 0)), 0)::numeric
  FROM public.service_orders os
  WHERE os.store_id = p_store_id
    AND (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  GROUP BY 1, 2

  UNION ALL

  -- Aparelho comprado para a loja: cadastrado no Estoque pelo login do técnico
  -- (com defeito ou não; o que vai para Reparo também conta). Aparelho recebido em troca não conta.
  SELECT p.created_by,
         (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
         'devices_bought'::text,
         COUNT(*)::numeric,
         COALESCE(SUM(p.cost_price), 0)::numeric
  FROM public.products p
  WHERE p.store_id = p_store_id
    AND p.product_type = 'celular'
    AND NOT EXISTS (SELECT 1 FROM public.sales sl WHERE sl.trade_in_product_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.product_history h WHERE h.product_id = p.id AND h.action = 'Entrada por Trade-in')
    AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  GROUP BY 1, 2

  UNION ALL

  -- Aparelho recebido em troca (negociado): conta para quem fez a venda, no dia da venda
  SELECT t.uid, t.d, 'devices_traded'::text, COUNT(*)::numeric, COALESCE(SUM(t.cost), 0)::numeric
  FROM private.trade_in_entries(p_store_id, p_from, p_to) t
  GROUP BY 1, 2;
END;
$function$;

CREATE OR REPLACE FUNCTION public.goal_breakdown(p_store_id uuid, p_user_id uuid, p_source text, p_from date, p_to date)
 RETURNS TABLE(entry_date date, label text, qty numeric, amount numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.goal_is_manager(p_store_id) OR p_user_id = auth.uid()) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED';
  END IF;
  -- colaborador só enxerga a própria loja
  IF NOT public.goal_is_manager(p_store_id) AND NOT EXISTS (
    SELECT 1 FROM public.member_stores ms WHERE ms.user_id = auth.uid() AND ms.store_id = p_store_id
  ) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED';
  END IF;

  IF p_source = 'phones' THEN
    RETURN QUERY
    SELECT (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           COALESCE(NULLIF(trim(p.name), ''), trim(p.brand || ' ' || p.model)),
           1::numeric, COALESCE(s.sale_price, 0)::numeric
    FROM public.sales s
    JOIN public.products p ON p.id = s.product_id
    WHERE s.store_id = p_store_id AND COALESCE(s.seller_id, s.created_by) = p_user_id AND p.product_type = 'celular'
      AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY s.created_at DESC;

  ELSIF p_source IN ('acc_premium', 'acc_normal') THEN
    RETURN QUERY
    SELECT x.d, a.name, SUM((item->>'qty')::numeric),
           SUM((item->>'qty')::numeric * (item->>'price')::numeric)
    FROM (
      SELECT DISTINCT ON (t.created_by, t.metadata->'cart', date_trunc('minute', t.created_at))
             (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS d,
             t.metadata->'cart' AS cart,
             COALESCE(NULLIF(t.metadata->>'seller_id', '')::uuid, t.created_by) AS seller
      FROM public.transactions t
      WHERE t.store_id = p_store_id AND t.type = 'income' AND t.category = 'acessorio'
        AND jsonb_typeof(t.metadata->'cart') = 'array'
        AND (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
      ORDER BY t.created_by, t.metadata->'cart', date_trunc('minute', t.created_at), t.created_at
    ) x
    CROSS JOIN LATERAL jsonb_array_elements(x.cart) AS item
    JOIN public.accessories a ON a.id = (item->>'id')::uuid
    WHERE x.seller = p_user_id
      AND a.is_premium = (p_source = 'acc_premium')
    GROUP BY x.d, a.name
    ORDER BY x.d DESC, a.name;

  ELSIF p_source = 'os_done' THEN
    RETURN QUERY
    SELECT (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date,
           trim(os.device_brand || ' ' || os.device_model),
           1::numeric, COALESCE(os.final_price, os.estimated_price, 0)::numeric
    FROM public.service_orders os
    WHERE os.store_id = p_store_id AND COALESCE(os.completed_by, os.technician_id) = p_user_id AND os.status = 'delivered'
      AND os.delivered_at IS NOT NULL
      AND (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY os.delivered_at DESC;

  ELSIF p_source = 'os_opened' THEN
    RETURN QUERY
    SELECT (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           trim(os.device_brand || ' ' || os.device_model),
           1::numeric, COALESCE(os.final_price, os.estimated_price, 0)::numeric
    FROM public.service_orders os
    WHERE os.store_id = p_store_id AND os.created_by = p_user_id
      AND (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY os.created_at DESC;

  ELSIF p_source = 'devices_bought' THEN
    RETURN QUERY
    SELECT (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           COALESCE(NULLIF(trim(p.name), ''), trim(p.brand || ' ' || p.model))
             || CASE WHEN p.status = 'repair' THEN ' (em reparo)' ELSE '' END,
           1::numeric, COALESCE(p.cost_price, 0)::numeric
    FROM public.products p
    WHERE p.store_id = p_store_id AND p.created_by = p_user_id AND p.product_type = 'celular'
      AND NOT EXISTS (SELECT 1 FROM public.sales sl WHERE sl.trade_in_product_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM public.product_history h WHERE h.product_id = p.id AND h.action = 'Entrada por Trade-in')
      AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY p.created_at DESC;

  ELSIF p_source = 'devices_traded' THEN
    RETURN QUERY
    SELECT t.d, t.label, 1::numeric, COALESCE(t.cost, 0)::numeric
    FROM private.trade_in_entries(p_store_id, p_from, p_to) t
    WHERE t.uid = p_user_id
    ORDER BY t.d DESC, t.label;
  END IF;
END;
$function$;

NOTIFY pgrst, 'reload schema';

COMMIT;
