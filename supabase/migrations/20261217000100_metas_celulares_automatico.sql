-- ==============================================================================
-- Performance: metas "Celulares vendidos no mês: faixa ..." passam a ser automáticas.
--
-- Antes: tipo "manual" (alguém lançava o número no Fechamento do dia).
-- Agora: tipo phones_qty, e um gatilho em `sales` mantém o fechamento do dia sozinho
-- (quantidade de celulares vendidos pela pessoa, na loja, naquele dia de Brasília), para
-- quem tem meta no mês. O Painel só lê goal_daily_entries, então é isso que o atualiza.
--
-- Regras:
--  * só mexe em linhas que ainda não existem ou que o próprio automático escreveu
--    (nota começando com "Automático" ou "Importado"): um valor conferido/ajustado por
--    um adm (outra nota) nunca é sobrescrito;
--  * dia sem venda: apaga a linha automática daquele dia;
--  * falha aqui NUNCA bloqueia uma venda (bloco com EXCEPTION).
--  * confirmed_by fica nulo nas linhas automáticas (ninguém conferiu).
-- Celular = product_type 'celular' (mesma regra de goal_auto_values).
-- ==============================================================================

BEGIN;

-- 1) tipos das metas de faixa viram automáticos ---------------------------------
UPDATE public.goal_types
   SET source = 'phones_qty'
 WHERE source = 'manual'
   AND name LIKE 'Celulares vendidos no m%'
   AND name LIKE '%faixa%';

-- 2) sincroniza o fechamento de um dia ------------------------------------------
CREATE OR REPLACE FUNCTION private.sync_phone_goal_entries(p_user uuid, p_store uuid, p_day date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_qty numeric;
  v_month date;
  r record;
BEGIN
  IF p_user IS NULL OR p_store IS NULL OR p_day IS NULL THEN
    RETURN;
  END IF;

  v_month := date_trunc('month', p_day)::date;

  SELECT count(*)::numeric INTO v_qty
  FROM public.sales s
  JOIN public.products p ON p.id = s.product_id
  WHERE s.created_by = p_user
    AND s.store_id = p_store
    AND p.product_type = 'celular'
    AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date = p_day;

  FOR r IN
    SELECT ty.id
    FROM public.goal_types ty
    JOIN public.goal_targets g
      ON g.goal_type_id = ty.id AND g.user_id = p_user AND g.period_month = v_month
    WHERE ty.store_id = p_store AND ty.source = 'phones_qty' AND ty.active
  LOOP
    IF v_qty > 0 THEN
      INSERT INTO public.goal_daily_entries
        (store_id, user_id, goal_type_id, entry_date, auto_value, value, note, confirmed_by)
      VALUES
        (p_store, p_user, r.id, p_day, v_qty, v_qty, 'Automático (vendas do sistema)', NULL)
      ON CONFLICT (user_id, goal_type_id, entry_date) DO UPDATE
        SET auto_value = EXCLUDED.auto_value,
            value = EXCLUDED.value,
            note = EXCLUDED.note,
            confirmed_at = now()
        WHERE public.goal_daily_entries.note LIKE 'Automático%'
           OR public.goal_daily_entries.note LIKE 'Importado%';
    ELSE
      DELETE FROM public.goal_daily_entries e
       WHERE e.user_id = p_user AND e.goal_type_id = r.id AND e.entry_date = p_day
         AND (e.note LIKE 'Automático%' OR e.note LIKE 'Importado%');
    END IF;
  END LOOP;
END;
$function$;

-- 3) gatilho de vendas: comissão (como antes) + fechamento automático ---------------
CREATE OR REPLACE FUNCTION private.sales_recalc_commission()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  -- o próprio recálculo atualiza vendas: não deixa o gatilho se chamar de novo
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM private.recalc_seller_month_commission(OLD.created_by, OLD.created_at);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    IF TG_OP = 'INSERT'
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR date_trunc('month', NEW.created_at AT TIME ZONE 'America/Sao_Paulo')
          IS DISTINCT FROM date_trunc('month', OLD.created_at AT TIME ZONE 'America/Sao_Paulo') THEN
      PERFORM private.recalc_seller_month_commission(NEW.created_by, NEW.created_at);
    END IF;
  END IF;

  -- fechamento do dia das metas de celular: nunca pode travar a venda
  BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
      PERFORM private.sync_phone_goal_entries(OLD.created_by, OLD.store_id,
        (OLD.created_at AT TIME ZONE 'America/Sao_Paulo')::date);
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      PERFORM private.sync_phone_goal_entries(NEW.created_by, NEW.store_id,
        (NEW.created_at AT TIME ZONE 'America/Sao_Paulo')::date);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN NULL;
END;
$function$;

-- 4) preenche o mês atual com o que já foi vendido -----------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT DISTINCT s.created_by AS u, s.store_id AS st,
           (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS d
    FROM public.sales s
    WHERE (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date
          >= date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date
  LOOP
    PERFORM private.sync_phone_goal_entries(r.u, r.st, r.d);
  END LOOP;
END;
$$;

COMMIT;
