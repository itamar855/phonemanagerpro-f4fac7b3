-- ==============================================================================
-- Agente: ferramentas de LEITURA do chat do dono.
--
-- O chat não escreve SQL: a Edge Function só chama estas funções (e as que já existem:
-- agent_commission_overview, audit_findings). Cada uma devolve números e nomes de FUNCIONÁRIO
-- (nunca telefone, CPF, endereço ou nome de cliente) e só roda para o dono do agente.
-- Loja nula = todas as lojas.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.agent_period_summary(p_store uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_sales jsonb; v_os jsonb; v_fin jsonb; v_cash jsonb;
BEGIN
  IF NOT private.is_agent_owner() THEN
    RAISE EXCEPTION 'AGENT_OWNER_ONLY: Recurso exclusivo do dono do agente' USING ERRCODE = '42501';
  END IF;
  IF p_store IS NOT NULL AND NOT public.app_store_access(p_store) THEN
    RAISE EXCEPTION 'STORE_ACCESS_DENIED: Sem acesso à loja' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 400 THEN
    RAISE EXCEPTION 'INVALID_PERIOD: Período inválido';
  END IF;

  SELECT jsonb_build_object(
           'qtd', COALESCE(sum(q), 0), 'total', COALESCE(sum(t), 0),
           'por_vendedor', COALESCE(jsonb_agg(jsonb_build_object('nome', n, 'qtd', q, 'total', t) ORDER BY t DESC), '[]'::jsonb))
    INTO v_sales
    FROM (SELECT COALESCE(pr.display_name, 'Sem vendedor') AS n, count(*) AS q, round(sum(s.sale_price), 2) AS t
            FROM public.sales s LEFT JOIN public.profiles pr ON pr.user_id = COALESCE(s.seller_id, s.created_by)
           WHERE (p_store IS NULL OR s.store_id = p_store)
             AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
           GROUP BY 1) x;

  SELECT jsonb_build_object(
           'entregues_qtd', COALESCE(sum(q), 0), 'entregues_total', COALESCE(sum(t), 0),
           'por_tecnico', COALESCE(jsonb_agg(jsonb_build_object('nome', n, 'qtd', q, 'total', t) ORDER BY t DESC), '[]'::jsonb))
    INTO v_os
    FROM (SELECT COALESCE(pr.display_name, 'Sem técnico') AS n, count(*) AS q,
                 round(sum(COALESCE(o.final_price, o.estimated_price, 0)), 2) AS t
            FROM public.service_orders o LEFT JOIN public.profiles pr ON pr.user_id = COALESCE(o.completed_by, o.technician_id)
           WHERE (p_store IS NULL OR o.store_id = p_store) AND o.status = 'delivered' AND o.delivered_at IS NOT NULL
             AND (o.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
           GROUP BY 1) x;

  SELECT jsonb_build_object(
           'receitas_confirmadas', COALESCE(round(sum(amount) FILTER (WHERE type IN ('income', 'sale') AND status IN ('confirmed', 'completed')), 2), 0),
           'receitas_pendentes', COALESCE(round(sum(amount) FILTER (WHERE type IN ('income', 'sale') AND status = 'pending'), 2), 0),
           'despesas', COALESCE(round(sum(amount) FILTER (WHERE type LIKE 'expense%' AND status IN ('confirmed', 'completed')), 2), 0))
    INTO v_fin
    FROM public.transactions t
   WHERE (p_store IS NULL OR t.store_id = p_store)
     AND (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to;

  SELECT jsonb_build_object('fechamentos', count(*), 'diferenca_total', COALESCE(round(sum(c.difference), 2), 0))
    INTO v_cash
    FROM public.cash_registers c
   WHERE (p_store IS NULL OR c.store_id = p_store) AND c.status = 'closed' AND c.closed_at IS NOT NULL
     AND (c.closed_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to;

  RETURN jsonb_build_object('de', p_from, 'ate', p_to, 'vendas', v_sales, 'os', v_os, 'financeiro', v_fin, 'caixa', v_cash);
END;
$function$;

CREATE OR REPLACE FUNCTION public.agent_stock_summary(p_store uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_days int := COALESCE(private.audit_num('stock_stalled_days'), 60)::int;
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_res jsonb;
BEGIN
  IF NOT private.is_agent_owner() THEN
    RAISE EXCEPTION 'AGENT_OWNER_ONLY: Recurso exclusivo do dono do agente' USING ERRCODE = '42501';
  END IF;
  IF p_store IS NOT NULL AND NOT public.app_store_access(p_store) THEN
    RAISE EXCEPTION 'STORE_ACCESS_DENIED: Sem acesso à loja' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'celulares_em_estoque', count(*) FILTER (WHERE status = 'in_stock'),
    'custo_total', COALESCE(round(sum(cost_price) FILTER (WHERE status = 'in_stock'), 2), 0),
    'preco_total', COALESCE(round(sum(sale_price) FILTER (WHERE status = 'in_stock'), 2), 0),
    'em_reparo', count(*) FILTER (WHERE status = 'repair'),
    'parados', count(*) FILTER (WHERE status = 'in_stock' AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date < v_today - v_days),
    'dias_para_parado', v_days,
    'sem_custo', count(*) FILTER (WHERE status = 'in_stock' AND COALESCE(cost_price, 0) = 0))
  INTO v_res
  FROM public.products
  WHERE product_type = 'celular' AND (p_store IS NULL OR store_id = p_store);

  RETURN v_res;
END;
$function$;

CREATE OR REPLACE FUNCTION public.agent_advances_open(p_store uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_res jsonb;
BEGIN
  IF NOT private.is_agent_owner() THEN
    RAISE EXCEPTION 'AGENT_OWNER_ONLY: Recurso exclusivo do dono do agente' USING ERRCODE = '42501';
  END IF;
  IF p_store IS NOT NULL AND NOT public.app_store_access(p_store) THEN
    RAISE EXCEPTION 'STORE_ACCESS_DENIED: Sem acesso à loja' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
           'total_em_aberto', COALESCE(sum(bal), 0),
           'pessoas', COALESCE(jsonb_agg(jsonb_build_object('nome', n, 'saldo', bal) ORDER BY bal DESC), '[]'::jsonb))
    INTO v_res
    FROM (SELECT COALESCE(pr.display_name, 'Usuário') AS n,
                 round(sum(a.amount - COALESCE((SELECT sum(d.amount) FROM public.employee_advance_deductions d WHERE d.advance_id = a.id), 0)), 2) AS bal
            FROM public.employee_advances a LEFT JOIN public.profiles pr ON pr.user_id = a.user_id
           WHERE a.status = 'open' AND (p_store IS NULL OR a.store_id = p_store)
           GROUP BY 1) x
   WHERE bal > 0;

  RETURN v_res;
END;
$function$;

REVOKE ALL ON FUNCTION public.agent_period_summary(uuid, date, date), public.agent_stock_summary(uuid), public.agent_advances_open(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agent_period_summary(uuid, date, date), public.agent_stock_summary(uuid), public.agent_advances_open(uuid) TO authenticated;

-- Registro do que o dono perguntou (auditoria): só o dono lê e grava, por função.
CREATE TABLE IF NOT EXISTS public.agent_chat_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  question text NOT NULL,
  tools text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.agent_chat_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.agent_chat_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.agent_chat_log TO authenticated;
DROP POLICY IF EXISTS agent_chat_log_owner_select ON public.agent_chat_log;
CREATE POLICY agent_chat_log_owner_select ON public.agent_chat_log FOR SELECT TO authenticated USING (private.is_agent_owner());

CREATE OR REPLACE FUNCTION public.agent_log_chat(p_question text, p_tools text[])
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NOT private.is_agent_owner() THEN RAISE EXCEPTION 'AGENT_OWNER_ONLY: Recurso exclusivo do dono do agente' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.agent_chat_log (user_id, question, tools) VALUES (auth.uid(), left(COALESCE(p_question, ''), 1500), COALESCE(p_tools, '{}'));
END;
$function$;
REVOKE ALL ON FUNCTION public.agent_log_chat(text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agent_log_chat(text, text[]) TO authenticated;

COMMIT;
