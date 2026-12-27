-- ==============================================================================
-- Ranking por categoria (celulares, acessórios premium/normais e serviços fechados e concluídos).
--
-- goal_auto_values só abre para gestor. Esta função devolve APENAS QUANTIDADES por pessoa (sem valores em R$),
-- com a mesma regra de acesso do goal_ranking: gestor, ou membro da loja quando "Liberar para a equipe" está ligado.
-- Mesmas fontes de goal_auto_values (celulares, acessórios e OS abertas e OS entregues). Não altera nada existente.
-- ==============================================================================

BEGIN;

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
      AND os.status = 'delivered'
      AND COALESCE(os.completed_by, os.technician_id) IS NOT NULL
      AND os.delivered_at IS NOT NULL
      AND (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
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

COMMIT;
