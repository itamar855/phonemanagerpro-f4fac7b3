-- ==============================================================================
-- Metas de serviços (concluídos e fechados) passam a ser AUTOMÁTICAS no Painel, como as de celular.
-- Antes o Painel só somava dias "conferidos" no Fechamento: o técnico aparecia com 0/45 mesmo com 15 serviços.
-- Agora cada mudança numa OS fecha o dia sozinha (goal_daily_entries), para quem tem meta daquele tipo no mês.
--   os_done_qty / os_done_revenue     : OS pronta ou entregue, por quem concluiu (completed_by, senão o técnico), no dia da conclusão
--   os_opened_qty / os_opened_revenue : OS aberta, por quem abriu (created_by), no dia da abertura
-- Nunca sobrescreve um dia conferido à mão: só atualiza linhas 'Automático%' ou 'Importado%' (mesma regra dos celulares).
-- O gatilho nunca trava a OS (qualquer erro é ignorado). Não mexe em comissão nem em pagamento.
-- ==============================================================================

BEGIN;

-- tipos de serviço viram automáticos (só os que hoje são manuais e têm o nome padrão)
UPDATE public.goal_types SET source = 'os_done_qty'       WHERE source = 'manual' AND lower(name) IN ('serviços concluídos', 'servicos concluidos', 'os concluídas', 'os concluidas') AND unit = 'qty';
UPDATE public.goal_types SET source = 'os_done_revenue'   WHERE source = 'manual' AND lower(name) IN ('faturamento de serviços', 'faturamento de servicos') AND unit = 'money';
UPDATE public.goal_types SET source = 'os_opened_qty'     WHERE source = 'manual' AND lower(name) IN ('serviços fechados', 'servicos fechados') AND unit = 'qty';
UPDATE public.goal_types SET source = 'os_opened_revenue' WHERE source = 'manual' AND lower(name) IN ('valor de serviços fechados', 'valor de servicos fechados') AND unit = 'money';

-- fecha o dia de uma pessoa nas metas de serviço
CREATE OR REPLACE FUNCTION private.sync_os_goal_entries(p_user uuid, p_store uuid, p_day date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_month date;
  r record;
  v_done_qty numeric; v_done_amt numeric; v_open_qty numeric; v_open_amt numeric;
  v_val numeric;
BEGIN
  IF p_user IS NULL OR p_store IS NULL OR p_day IS NULL THEN RETURN; END IF;
  v_month := date_trunc('month', p_day)::date;

  SELECT count(*)::numeric, COALESCE(SUM(COALESCE(os.final_price, os.estimated_price, 0)), 0)::numeric
    INTO v_done_qty, v_done_amt
    FROM public.service_orders os
   WHERE os.store_id = p_store
     AND COALESCE(os.completed_by, os.technician_id) = p_user
     AND os.status IN ('ready', 'delivered')
     AND COALESCE(os.completed_at, os.delivered_at) IS NOT NULL
     AND (COALESCE(os.completed_at, os.delivered_at) AT TIME ZONE 'America/Sao_Paulo')::date = p_day;

  SELECT count(*)::numeric, COALESCE(SUM(COALESCE(os.final_price, os.estimated_price, 0)), 0)::numeric
    INTO v_open_qty, v_open_amt
    FROM public.service_orders os
   WHERE os.store_id = p_store AND os.created_by = p_user
     AND (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date = p_day;

  FOR r IN
    SELECT ty.id, ty.source
      FROM public.goal_types ty
      JOIN public.goal_targets g ON g.goal_type_id = ty.id AND g.user_id = p_user AND g.period_month = v_month
     WHERE ty.store_id = p_store AND ty.active
       AND ty.source IN ('os_done_qty', 'os_done_revenue', 'os_opened_qty', 'os_opened_revenue')
  LOOP
    v_val := CASE r.source
               WHEN 'os_done_qty' THEN v_done_qty WHEN 'os_done_revenue' THEN v_done_amt
               WHEN 'os_opened_qty' THEN v_open_qty ELSE v_open_amt END;
    IF v_val > 0 THEN
      INSERT INTO public.goal_daily_entries (store_id, user_id, goal_type_id, entry_date, auto_value, value, note, confirmed_by)
      VALUES (p_store, p_user, r.id, p_day, v_val, v_val, 'Automático (serviços do sistema)', NULL)
      ON CONFLICT (user_id, goal_type_id, entry_date) DO UPDATE
        SET auto_value = EXCLUDED.auto_value, value = EXCLUDED.value, note = EXCLUDED.note, confirmed_at = now()
        WHERE public.goal_daily_entries.note LIKE 'Automático%' OR public.goal_daily_entries.note LIKE 'Importado%';
    ELSE
      DELETE FROM public.goal_daily_entries e
       WHERE e.user_id = p_user AND e.goal_type_id = r.id AND e.entry_date = p_day
         AND (e.note LIKE 'Automático%' OR e.note LIKE 'Importado%');
    END IF;
  END LOOP;
END;
$function$;
REVOKE ALL ON FUNCTION private.sync_os_goal_entries(uuid, uuid, date) FROM PUBLIC, anon, authenticated;

-- refaz os dias de uma linha de OS (quem concluiu no dia da conclusão; quem abriu no dia da abertura)
CREATE OR REPLACE FUNCTION private.sync_os_goal_row(rec public.service_orders)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.sync_os_goal_entries(COALESCE(rec.completed_by, rec.technician_id), rec.store_id,
    (COALESCE(rec.completed_at, rec.delivered_at) AT TIME ZONE 'America/Sao_Paulo')::date);
  PERFORM private.sync_os_goal_entries(rec.created_by, rec.store_id, (rec.created_at AT TIME ZONE 'America/Sao_Paulo')::date);
END;
$function$;
REVOKE ALL ON FUNCTION private.sync_os_goal_row(public.service_orders) FROM PUBLIC, anon, authenticated;

-- gatilho: depois de mexer numa OS, refaz os dias afetados (antes e depois da mudança)
CREATE OR REPLACE FUNCTION private.service_orders_sync_goals()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN PERFORM private.sync_os_goal_row(OLD); END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN PERFORM private.sync_os_goal_row(NEW); END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- nunca pode travar a OS
  END;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION private.service_orders_sync_goals() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_service_orders_sync_goals ON public.service_orders;
CREATE TRIGGER trg_service_orders_sync_goals
  AFTER INSERT OR UPDATE OR DELETE ON public.service_orders
  FOR EACH ROW EXECUTE FUNCTION private.service_orders_sync_goals();

-- preenche o mês atual com o que já foi feito
DO $$
DECLARE
  r record;
  v_from date := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  FOR r IN
    SELECT DISTINCT COALESCE(os.completed_by, os.technician_id) AS u, os.store_id AS st,
           (COALESCE(os.completed_at, os.delivered_at) AT TIME ZONE 'America/Sao_Paulo')::date AS d
      FROM public.service_orders os
     WHERE os.status IN ('ready', 'delivered') AND COALESCE(os.completed_at, os.delivered_at) IS NOT NULL
       AND (COALESCE(os.completed_at, os.delivered_at) AT TIME ZONE 'America/Sao_Paulo')::date >= v_from
    UNION
    SELECT DISTINCT os.created_by, os.store_id, (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date
      FROM public.service_orders os
     WHERE (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= v_from
  LOOP
    BEGIN
      PERFORM private.sync_os_goal_entries(r.u, r.st, r.d);
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
