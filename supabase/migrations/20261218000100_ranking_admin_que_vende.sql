-- Ranking das metas: admin/dono que vende e tem meta no mês entra no ranking.
-- Antes todo admin/dono ficava de fora; a Istephani (admin) também vende. O dono, sem metas, continua fora.
CREATE OR REPLACE FUNCTION public.goal_ranking(p_store UUID, p_from DATE, p_to DATE)
RETURNS TABLE (
  kind TEXT, user_id UUID, person_name TEXT,
  goal_type_id UUID, type_name TEXT, unit TEXT, profile TEXT,
  target NUMERIC, value NUMERIC, tasks_done INTEGER, tasks_total INTEGER
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH ok AS (
    SELECT public.goal_is_manager(p_store)
        OR (EXISTS (SELECT 1 FROM public.member_stores m WHERE m.user_id = auth.uid() AND m.store_id = p_store)
            AND COALESCE((SELECT s.team_visible FROM public.goal_settings s WHERE s.store_id = p_store), false)) AS allowed
  ), people AS (
    SELECT ms.user_id, COALESCE(NULLIF(pr.display_name, ''), 'Sem nome') AS name
    FROM public.member_stores ms
    LEFT JOIN public.profiles pr ON pr.user_id = ms.user_id
    WHERE ms.store_id = p_store
      AND (
        NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = ms.user_id AND ur.role IN ('admin', 'dono'))
        OR EXISTS (SELECT 1 FROM public.goal_targets gt0
                   WHERE gt0.user_id = ms.user_id AND gt0.store_id = p_store
                     AND gt0.period_month = date_trunc('month', p_from)::date AND gt0.monthly_target > 0)
      )
  )
  SELECT 'goal'::text, pe.user_id, pe.name, gt.id, gt.name, gt.unit, gt.profile, t.monthly_target,
         COALESCE((SELECT sum(e.value) FROM public.goal_daily_entries e
                   WHERE e.user_id = pe.user_id AND e.goal_type_id = gt.id AND e.store_id = p_store
                     AND e.entry_date BETWEEN p_from AND p_to), 0)::numeric,
         NULL::integer, NULL::integer
  FROM people pe
  JOIN public.goal_targets t ON t.user_id = pe.user_id AND t.store_id = p_store AND t.period_month = date_trunc('month', p_from)::date
  JOIN public.goal_types gt ON gt.id = t.goal_type_id AND gt.active
  WHERE (SELECT allowed FROM ok) AND t.monthly_target > 0
  UNION ALL
  SELECT 'routine'::text, pe.user_id, pe.name, NULL::uuid, NULL::text, NULL::text, NULL::text, NULL::numeric, NULL::numeric,
         (count(*) FILTER (WHERE c.done))::integer, count(*)::integer
  FROM people pe
  JOIN public.routine_checks c ON c.user_id = pe.user_id AND c.store_id = p_store AND c.check_date BETWEEN p_from AND p_to
  WHERE (SELECT allowed FROM ok)
  GROUP BY pe.user_id, pe.name;
$$;
REVOKE ALL ON FUNCTION public.goal_ranking(UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.goal_ranking(UUID, DATE, DATE) TO authenticated;
