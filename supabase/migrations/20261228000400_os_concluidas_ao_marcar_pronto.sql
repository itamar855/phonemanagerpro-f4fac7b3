-- ==============================================================================
-- "Serviços concluídos" passa a contar quando o técnico marca PRONTO, não só quando o cliente retira.
-- Antes só contava OS com status 'delivered' (entregue). Quem concluiu o serviço e ainda não teve o aparelho
-- retirado ficava de fora do Painel, do Ranking e das faixas. Agora conta status 'ready' ou 'delivered',
-- na data de conclusão (completed_at; se não houver, a data da entrega), por quem concluiu (completed_by, senão o técnico).
-- Afeta: goal_auto_values (Painel/Fechamento), goal_breakdown (detalhe), team_ranking_counts (Ranking) e tech_tier_calc (bônus).
-- NÃO muda a comissão sobre o lucro do serviço, que continua só na entrega.
-- ==============================================================================

BEGIN;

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
         (COALESCE(os.completed_at, os.delivered_at) AT TIME ZONE 'America/Sao_Paulo')::date,
         'os_done'::text,
         COUNT(*)::numeric,
         COALESCE(SUM(COALESCE(os.final_price, os.estimated_price, 0)), 0)::numeric
  FROM public.service_orders os
  WHERE os.store_id = p_store_id
    AND os.status IN ('ready', 'delivered')
    AND COALESCE(os.completed_by, os.technician_id) IS NOT NULL
    AND COALESCE(os.completed_at, os.delivered_at) IS NOT NULL
    AND (COALESCE(os.completed_at, os.delivered_at) AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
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
    SELECT (COALESCE(os.completed_at, os.delivered_at) AT TIME ZONE 'America/Sao_Paulo')::date,
           trim(os.device_brand || ' ' || os.device_model),
           1::numeric, COALESCE(os.final_price, os.estimated_price, 0)::numeric
    FROM public.service_orders os
    WHERE os.store_id = p_store_id AND COALESCE(os.completed_by, os.technician_id) = p_user_id AND os.status IN ('ready', 'delivered')
      AND COALESCE(os.completed_at, os.delivered_at) IS NOT NULL
      AND (COALESCE(os.completed_at, os.delivered_at) AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY COALESCE(os.completed_at, os.delivered_at) DESC;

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

CREATE OR REPLACE FUNCTION public.team_ranking_counts(p_store uuid, p_from date, p_to date)
 RETURNS TABLE(user_id uuid, person_name text, user_role text, source text, qty numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH ok AS (
    SELECT public.goal_is_manager(p_store)
        OR (EXISTS (SELECT 1 FROM public.member_stores m WHERE m.user_id = auth.uid() AND m.store_id = p_store)
            AND COALESCE((SELECT s.team_visible FROM public.goal_settings s WHERE s.store_id = p_store), false)) AS allowed
  ), people AS (
    SELECT ms.user_id,
           COALESCE(NULLIF(pr.display_name, ''), 'Sem nome') AS name,
           (SELECT ur.role::text FROM public.user_roles ur WHERE ur.user_id = ms.user_id ORDER BY ur.role::text LIMIT 1) AS role
    FROM public.member_stores ms
    LEFT JOIN public.profiles pr ON pr.user_id = ms.user_id
    WHERE ms.store_id = p_store
      AND (
        NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = ms.user_id AND ur.role::text IN ('admin', 'dono'))
        OR ms.user_id = ANY (COALESCE((SELECT s.admins_as_sellers FROM public.goal_settings s WHERE s.store_id = p_store), '{}'::uuid[]))
      )
  ), raw AS (
    -- celulares vendidos (vendedor da venda; sem ele, quem lançou)
    SELECT COALESCE(s.seller_id, s.created_by) AS uid, 'phones'::text AS src, COUNT(*)::numeric AS q
    FROM public.sales s
    JOIN public.products p ON p.id = s.product_id
    WHERE s.store_id = p_store
      AND p.product_type = 'celular'
      AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    GROUP BY 1

    UNION ALL

    -- acessórios (premium x normal), 1 transação por carrinho
    SELECT x.seller, CASE WHEN a.is_premium THEN 'acc_premium' ELSE 'acc_normal' END, SUM((item->>'qty')::numeric)
    FROM (
      SELECT DISTINCT ON (t.created_by, t.metadata->'cart', date_trunc('minute', t.created_at))
             COALESCE(NULLIF(t.metadata->>'seller_id', '')::uuid, t.created_by) AS seller,
             t.metadata->'cart' AS cart
      FROM public.transactions t
      WHERE t.store_id = p_store
        AND t.type = 'income'
        AND t.category = 'acessorio'
        AND jsonb_typeof(t.metadata->'cart') = 'array'
        AND (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
      ORDER BY t.created_by, t.metadata->'cart', date_trunc('minute', t.created_at), t.created_at
    ) x
    CROSS JOIN LATERAL jsonb_array_elements(x.cart) AS item
    JOIN public.accessories a ON a.id = (item->>'id')::uuid
    GROUP BY 1, 2

    UNION ALL

    -- OS entregues, por quem concluiu o serviço (se não houver, o técnico da OS)
    SELECT COALESCE(os.completed_by, os.technician_id), 'os_done'::text, COUNT(*)::numeric
    FROM public.service_orders os
    WHERE os.store_id = p_store
      AND os.status IN ('ready', 'delivered')
      AND COALESCE(os.completed_by, os.technician_id) IS NOT NULL
      AND COALESCE(os.completed_at, os.delivered_at) IS NOT NULL
      AND (COALESCE(os.completed_at, os.delivered_at) AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    GROUP BY 1

    UNION ALL

    -- serviço fechado: OS aberta pelo login de quem fechou (base para comissionar)
    SELECT os.created_by, 'os_opened'::text, COUNT(*)::numeric
    FROM public.service_orders os
    WHERE os.store_id = p_store
      AND (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    GROUP BY 1
  )
  SELECT pe.user_id, pe.name, COALESCE(pe.role, 'vendedor'), r.src, SUM(r.q)::numeric
  FROM raw r
  JOIN people pe ON pe.user_id = r.uid
  WHERE (SELECT allowed FROM ok)
  GROUP BY pe.user_id, pe.name, pe.role, r.src;
$function$;
REVOKE ALL ON FUNCTION public.team_ranking_counts(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.team_ranking_counts(uuid, date, date) TO authenticated;

CREATE OR REPLACE FUNCTION private.tech_tier_calc(p_store uuid, p_month date)
RETURNS TABLE(user_id uuid, metric text, qty integer, from_qty integer, bonus numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  WITH rng AS (
    SELECT (p_month::timestamp AT TIME ZONE 'America/Sao_Paulo') AS a,
           ((p_month + interval '1 month')::timestamp AT TIME ZONE 'America/Sao_Paulo') AS b
  ), cnt AS (
    SELECT COALESCE(os.completed_by, os.technician_id) AS uid, 'os_done'::text AS metric, count(*)::int AS q
      FROM public.service_orders os, rng
     WHERE os.store_id = p_store AND os.status IN ('ready', 'delivered') AND COALESCE(os.completed_at, os.delivered_at) >= rng.a AND COALESCE(os.completed_at, os.delivered_at) < rng.b
       AND COALESCE(os.completed_by, os.technician_id) IS NOT NULL
     GROUP BY 1
    UNION ALL
    SELECT os.created_by, 'os_opened'::text, count(*)::int
      FROM public.service_orders os, rng
     WHERE os.store_id = p_store AND os.created_at >= rng.a AND os.created_at < rng.b AND os.created_by IS NOT NULL
     GROUP BY 1
  )
  SELECT c.uid, c.metric, c.q, t.from_qty, t.bonus_amount
    FROM cnt c
    JOIN LATERAL (
      SELECT r.from_qty, r.bonus_amount FROM public.tech_tier_rules r
       WHERE r.store_id = p_store AND r.metric = c.metric AND r.from_qty <= c.q
       ORDER BY r.from_qty DESC LIMIT 1
    ) t ON true
   WHERE EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = c.uid AND ur.role::text = 'tecnico')
     AND t.bonus_amount > 0;
$f$;
REVOKE ALL ON FUNCTION private.tech_tier_calc(uuid, date) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
