-- ==============================================================================
-- Agente: vigia diário (SÓ LEITURA sobre os dados do negócio; só o dono do agente vê e mexe).
--
-- Todo dia (06:30 de Brasília) o banco roda as regras abaixo, grava os problemas em
-- `audit_findings` (sem duplicar), fecha sozinho os que sumiram e reabre os que voltaram.
-- Nada do negócio é alterado: o vigia só aponta.
--
-- Regras do negócio (data de corte `audit_start_date`, padrão 01/01/2027):
--   os_sem_lancamento, venda_sem_transacao, caixa_diferenca, aparelho_custo_zero
-- Regras de estado (olham como está HOJE, sem data de corte):
--   caixa_aberto_antigo, os_parada, os_pronta_nao_retirada, aparelho_parado
-- Regras do EAP (Performance):
--   eap_loja_sem_regra, meta_mes_sem_alvo, troca_aceita_sem_venda
--
-- Limites ajustáveis em `audit_settings` (só o dono altera, por função).
-- ==============================================================================

BEGIN;

-- 1) configurações ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_settings (
  key text PRIMARY KEY,
  label text NOT NULL,
  unit text NOT NULL DEFAULT '',
  value_num numeric,
  value_date date,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.audit_settings (key, label, unit, value_num, value_date) VALUES
  ('audit_start_date',    'Conferir lançamentos a partir de', 'data', NULL, DATE '2027-01-01'),
  ('cash_diff_limit',     'Diferença de caixa acima de',      'R$',   5,    NULL),
  ('os_stalled_days',     'OS parada há mais de',             'dias', 7,    NULL),
  ('ready_not_picked_days','OS pronta e não retirada há mais de','dias',7,   NULL),
  ('stock_stalled_days',  'Aparelho parado no estoque há mais de','dias',60, NULL),
  ('tradein_accepted_days','Troca aceita sem venda há mais de','dias', 3,    NULL)
ON CONFLICT (key) DO NOTHING;

-- 2) achados e rodadas -----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid,
  check_key text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('alta', 'media', 'baixa')),
  ref_type text NOT NULL,
  ref_id uuid,
  title text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  fingerprint text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'ignored', 'resolved')),
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  ignored_reason text,
  ignored_at timestamptz,
  ignored_by uuid
);
CREATE INDEX IF NOT EXISTS audit_findings_status ON public.audit_findings (status, severity, last_seen DESC);

CREATE TABLE IF NOT EXISTS public.audit_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  duration_ms integer,
  found integer,
  opened integer,
  resolved integer,
  error text
);

ALTER TABLE public.audit_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.audit_settings, public.audit_findings, public.audit_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.audit_settings, public.audit_findings, public.audit_runs TO authenticated;

DROP POLICY IF EXISTS audit_settings_owner_select ON public.audit_settings;
CREATE POLICY audit_settings_owner_select ON public.audit_settings FOR SELECT TO authenticated USING (private.is_agent_owner());
DROP POLICY IF EXISTS audit_findings_owner_select ON public.audit_findings;
CREATE POLICY audit_findings_owner_select ON public.audit_findings FOR SELECT TO authenticated USING (private.is_agent_owner());
DROP POLICY IF EXISTS audit_runs_owner_select ON public.audit_runs;
CREATE POLICY audit_runs_owner_select ON public.audit_runs FOR SELECT TO authenticated USING (private.is_agent_owner());

-- 3) as regras -------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.audit_num(p_key text)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$ SELECT value_num FROM public.audit_settings WHERE key = p_key $f$;

CREATE OR REPLACE FUNCTION private.audit_collect()
 RETURNS TABLE (check_key text, severity text, store_id uuid, ref_type text, ref_id uuid, title text, detail jsonb)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_start date := COALESCE((SELECT value_date FROM public.audit_settings WHERE key = 'audit_start_date'), DATE '2027-01-01');
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_month date := date_trunc('month', (now() AT TIME ZONE 'America/Sao_Paulo'))::date;
  v_cash numeric := COALESCE(private.audit_num('cash_diff_limit'), 5);
  v_os_days int := COALESCE(private.audit_num('os_stalled_days'), 7);
  v_ready_days int := COALESCE(private.audit_num('ready_not_picked_days'), 7);
  v_stock_days int := COALESCE(private.audit_num('stock_stalled_days'), 60);
  v_trade_days int := COALESCE(private.audit_num('tradein_accepted_days'), 3);
BEGIN
  -- OS entregue com valor sem nenhuma entrada no Caixa nem lançamento no Financeiro (alta)
  RETURN QUERY
  SELECT 'os_sem_lancamento'::text, 'alta'::text, o.store_id, 'service_order'::text, o.id,
         format('OS #%s entregue sem lançamento no Caixa/Financeiro (R$ %s)', o.order_number, to_char(COALESCE(o.final_price, o.estimated_price, 0), 'FM999G990D00')),
         jsonb_build_object('order_number', o.order_number, 'valor', COALESCE(o.final_price, o.estimated_price, 0), 'entregue_em', o.delivered_at)
    FROM public.service_orders o
   WHERE o.status = 'delivered' AND o.delivered_at IS NOT NULL
     AND (o.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date >= v_start
     AND (o.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date < v_today
     AND COALESCE(o.final_price, o.estimated_price, 0) > 0
     AND NOT EXISTS (SELECT 1 FROM public.cash_entries ce WHERE ce.reference_id = o.id
                      OR (ce.reference_id IS NULL AND (ce.store_id IS NULL OR ce.store_id = o.store_id)
                          AND COALESCE(ce.description, '') NOT LIKE 'PDV:%' AND COALESCE(ce.description, '') NOT LIKE 'Venda:%'
                          AND ce.description ~* ('\mOS\s*#?\s*' || o.order_number || '\M')))
     AND NOT EXISTS (SELECT 1 FROM public.transactions t WHERE t.store_id = o.store_id
                      AND t.description ~* ('\mOS\s*#?\s*' || o.order_number || '\M'));

  -- Venda sem nenhuma transação ligada (alta)
  RETURN QUERY
  SELECT 'venda_sem_transacao'::text, 'alta'::text, s.store_id, 'sale'::text, s.id,
         format('Venda de R$ %s sem transação no Financeiro (%s)', to_char(s.sale_price, 'FM999G990D00'), to_char(s.created_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM')),
         jsonb_build_object('valor', s.sale_price, 'data', s.created_at)
    FROM public.sales s
   WHERE (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= v_start
     AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date < v_today
     AND NOT EXISTS (SELECT 1 FROM public.transactions t WHERE t.sale_id = s.id);

  -- Diferença de caixa acima do limite no fechamento (média)
  RETURN QUERY
  SELECT 'caixa_diferenca'::text, 'media'::text, c.store_id, 'cash_register'::text, c.id,
         format('Caixa fechado em %s com diferença de R$ %s', to_char(c.closed_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM'), to_char(c.difference, 'FM999G990D00')),
         jsonb_build_object('diferenca', c.difference, 'motivo', c.difference_reason, 'fechado_em', c.closed_at)
    FROM public.cash_registers c
   WHERE c.status = 'closed' AND c.closed_at IS NOT NULL
     AND (c.closed_at AT TIME ZONE 'America/Sao_Paulo')::date >= v_start
     AND abs(COALESCE(c.difference, 0)) > v_cash;

  -- Aparelho vendido com custo zero (alta)
  RETURN QUERY
  SELECT 'aparelho_custo_zero'::text, 'alta'::text, s.store_id, 'sale'::text, s.id,
         format('Aparelho vendido com custo R$ 0 (%s %s)', COALESCE(p.brand, ''), COALESCE(p.model, p.name)),
         jsonb_build_object('produto_id', p.id, 'venda', s.sale_price)
    FROM public.sales s JOIN public.products p ON p.id = s.product_id
   WHERE p.product_type = 'celular' AND COALESCE(p.cost_price, 0) = 0
     AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= v_start;

  -- Caixa aberto de um dia para o outro (média, estado de hoje)
  RETURN QUERY
  SELECT 'caixa_aberto_antigo'::text, 'media'::text, c.store_id, 'cash_register'::text, c.id,
         format('Caixa aberto desde %s e ainda não fechado', to_char(c.opened_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM')),
         jsonb_build_object('aberto_em', c.opened_at)
    FROM public.cash_registers c
   WHERE c.status = 'open' AND (c.opened_at AT TIME ZONE 'America/Sao_Paulo')::date < v_today;

  -- OS parada (média, estado de hoje)
  RETURN QUERY
  SELECT 'os_parada'::text, 'media'::text, o.store_id, 'service_order'::text, o.id,
         format('OS #%s parada há %s dias (%s)', o.order_number, (v_today - (o.updated_at AT TIME ZONE 'America/Sao_Paulo')::date), o.status),
         jsonb_build_object('order_number', o.order_number, 'status', o.status, 'atualizada_em', o.updated_at)
    FROM public.service_orders o
   WHERE o.status NOT IN ('delivered', 'cancelled', 'ready')
     AND (o.updated_at AT TIME ZONE 'America/Sao_Paulo')::date < v_today - v_os_days;

  -- OS pronta e não retirada (média, estado de hoje)
  RETURN QUERY
  SELECT 'os_pronta_nao_retirada'::text, 'media'::text, o.store_id, 'service_order'::text, o.id,
         format('OS #%s pronta e não retirada há %s dias', o.order_number, (v_today - (COALESCE(o.completed_at, o.updated_at) AT TIME ZONE 'America/Sao_Paulo')::date)),
         jsonb_build_object('order_number', o.order_number, 'pronta_em', COALESCE(o.completed_at, o.updated_at))
    FROM public.service_orders o
   WHERE o.status = 'ready'
     AND (COALESCE(o.completed_at, o.updated_at) AT TIME ZONE 'America/Sao_Paulo')::date < v_today - v_ready_days;

  -- Aparelho parado no estoque (baixa, estado de hoje)
  RETURN QUERY
  SELECT 'aparelho_parado'::text, 'baixa'::text, p.store_id, 'product'::text, p.id,
         format('%s %s parado no estoque há %s dias', COALESCE(p.brand, ''), COALESCE(p.model, p.name), (v_today - (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date)),
         jsonb_build_object('custo', p.cost_price, 'preco', p.sale_price, 'entrou_em', p.created_at)
    FROM public.products p
   WHERE p.product_type = 'celular' AND p.status = 'in_stock'
     AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date < v_today - v_stock_days;

  -- EAP ligado na loja, mas sem nenhuma regra de comissão ativa (média)
  RETURN QUERY
  SELECT 'eap_loja_sem_regra'::text, 'media'::text, st.store_id, 'store'::text, st.store_id,
         format('EAP ligado em %s, mas sem nenhuma regra de comissão ativa', COALESCE(l.name, 'loja')),
         jsonb_build_object('loja', l.name)
    FROM public.eap_commission_settings st
    LEFT JOIN public.stores l ON l.id = st.store_id
   WHERE st.enabled IS TRUE
     AND NOT EXISTS (SELECT 1 FROM public.eap_commission_rules r WHERE r.store_id = st.store_id AND r.active IS TRUE);

  -- Meta do mês sem alvo para quem tinha no mês passado (média)
  RETURN QUERY
  SELECT 'meta_mes_sem_alvo'::text, 'media'::text, g.store_id, ('meta_' || to_char(v_month, 'YYYY-MM'))::text, g.user_id,
         format('%s está sem meta definida para %s', COALESCE(pr.display_name, 'Pessoa'), to_char(v_month, 'MM/YYYY')),
         jsonb_build_object('mes', v_month, 'pessoa', pr.display_name)
    FROM (SELECT DISTINCT gt.store_id, gt.user_id FROM public.goal_targets gt
           WHERE gt.period_month = (v_month - INTERVAL '1 month')::date) g
    LEFT JOIN public.profiles pr ON pr.user_id = g.user_id
   WHERE NOT EXISTS (SELECT 1 FROM public.goal_targets c WHERE c.store_id = g.store_id AND c.user_id = g.user_id AND c.period_month = v_month);

  -- Troca aceita que não virou venda (média)
  RETURN QUERY
  SELECT 'troca_aceita_sem_venda'::text, 'media'::text, e.store_id, 'tradein'::text, e.id,
         format('Troca aceita (%s %s) há %s dias sem venda ligada', COALESCE(e.brand, ''), COALESCE(e.model, ''), (v_today - (e.updated_at AT TIME ZONE 'America/Sao_Paulo')::date)),
         jsonb_build_object('valor_acordado', e.agreed_value, 'aceita_em', e.updated_at)
    FROM public.tradein_evaluations e
   WHERE e.status = 'aceita' AND e.sale_id IS NULL
     AND (e.updated_at AT TIME ZONE 'America/Sao_Paulo')::date < v_today - v_trade_days;
END;
$function$;

-- 4) a rodada: grava, fecha o que sumiu, reabre o que voltou ---------------------------------
CREATE OR REPLACE FUNCTION private.audit_run()
 RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_run uuid;
  v_t0 timestamptz := clock_timestamp();
  v_found int := 0; v_opened int := 0; v_resolved int := 0;
BEGIN
  SET LOCAL statement_timeout = '60s';
  INSERT INTO public.audit_runs DEFAULT VALUES RETURNING id INTO v_run;
  BEGIN
    DROP TABLE IF EXISTS _audit_now;
    CREATE TEMP TABLE _audit_now ON COMMIT DROP AS
      SELECT c.*, (c.check_key || ':' || c.ref_type || ':' || COALESCE(c.ref_id::text, '-')) AS fp FROM private.audit_collect() c;
    SELECT count(*) INTO v_found FROM _audit_now;

    WITH up AS (
      INSERT INTO public.audit_findings AS f (store_id, check_key, severity, ref_type, ref_id, title, detail, fingerprint)
      SELECT n.store_id, n.check_key, n.severity, n.ref_type, n.ref_id, n.title, n.detail, n.fp FROM _audit_now n
      ON CONFLICT (fingerprint) DO UPDATE
        SET last_seen = now(), title = EXCLUDED.title, detail = EXCLUDED.detail, severity = EXCLUDED.severity,
            status = CASE WHEN f.status = 'resolved' THEN 'open' ELSE f.status END,
            resolved_at = CASE WHEN f.status = 'resolved' THEN NULL ELSE f.resolved_at END,
            first_seen = CASE WHEN f.status = 'resolved' THEN now() ELSE f.first_seen END
      RETURNING (xmax = 0) AS is_new, (f.status = 'open' AND f.first_seen >= v_t0) AS reopened
    )
    SELECT count(*) FILTER (WHERE is_new OR reopened) INTO v_opened FROM up;

    UPDATE public.audit_findings f SET status = 'resolved', resolved_at = now()
     WHERE f.status IN ('open', 'ignored') AND NOT EXISTS (SELECT 1 FROM _audit_now n WHERE n.fp = f.fingerprint);
    GET DIAGNOSTICS v_resolved = ROW_COUNT;

    UPDATE public.audit_runs SET finished_at = now(), duration_ms = (extract(epoch FROM clock_timestamp() - v_t0) * 1000)::int,
           found = v_found, opened = v_opened, resolved = v_resolved WHERE id = v_run;
  EXCEPTION WHEN OTHERS THEN
    UPDATE public.audit_runs SET finished_at = now(), duration_ms = (extract(epoch FROM clock_timestamp() - v_t0) * 1000)::int,
           error = left(SQLERRM, 500) WHERE id = v_run;
    RETURN jsonb_build_object('ok', false, 'error', left(SQLERRM, 500));
  END;
  RETURN jsonb_build_object('ok', true, 'found', v_found, 'opened', v_opened, 'resolved', v_resolved);
END;
$function$;

REVOKE ALL ON FUNCTION private.audit_num(text), private.audit_collect(), private.audit_run() FROM PUBLIC, anon, authenticated;

-- 5) ações do dono (rodar agora, ignorar, ajustar limite) ------------------------------------
CREATE OR REPLACE FUNCTION public.agent_run_audit()
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NOT private.is_agent_owner() THEN RAISE EXCEPTION 'AGENT_OWNER_ONLY: Recurso exclusivo do dono do agente' USING ERRCODE = '42501'; END IF;
  RETURN private.audit_run();
END;
$function$;

CREATE OR REPLACE FUNCTION public.agent_ignore_finding(p_id uuid, p_reason text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NOT private.is_agent_owner() THEN RAISE EXCEPTION 'AGENT_OWNER_ONLY: Recurso exclusivo do dono do agente' USING ERRCODE = '42501'; END IF;
  IF COALESCE(btrim(p_reason), '') = '' THEN RAISE EXCEPTION 'REASON_REQUIRED: Diga o motivo para ignorar'; END IF;
  UPDATE public.audit_findings SET status = 'ignored', ignored_reason = left(btrim(p_reason), 300), ignored_at = now(), ignored_by = auth.uid()
   WHERE id = p_id AND status = 'open';
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: Achado não encontrado ou já tratado'; END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.agent_set_audit_setting(p_key text, p_num numeric DEFAULT NULL, p_date date DEFAULT NULL)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_unit text;
BEGIN
  IF NOT private.is_agent_owner() THEN RAISE EXCEPTION 'AGENT_OWNER_ONLY: Recurso exclusivo do dono do agente' USING ERRCODE = '42501'; END IF;
  SELECT unit INTO v_unit FROM public.audit_settings WHERE key = p_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'UNKNOWN_SETTING: Configuração desconhecida'; END IF;
  IF v_unit = 'data' THEN
    IF p_date IS NULL THEN RAISE EXCEPTION 'INVALID_VALUE: Informe a data'; END IF;
    UPDATE public.audit_settings SET value_date = p_date, updated_at = now() WHERE key = p_key;
  ELSE
    IF p_num IS NULL OR p_num < 0 OR p_num > 100000 THEN RAISE EXCEPTION 'INVALID_VALUE: Valor inválido'; END IF;
    UPDATE public.audit_settings SET value_num = p_num, updated_at = now() WHERE key = p_key;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.agent_run_audit(), public.agent_ignore_finding(uuid, text), public.agent_set_audit_setting(text, numeric, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agent_run_audit(), public.agent_ignore_finding(uuid, text), public.agent_set_audit_setting(text, numeric, date) TO authenticated;

-- 6) agenda: todo dia às 06:30 de Brasília (09:30 UTC) ---------------------------------------
DO $cron$
BEGIN
  PERFORM cron.unschedule('agente-vigia') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'agente-vigia');
  PERFORM cron.schedule('agente-vigia', '30 9 * * *', 'SELECT private.audit_run()');
END
$cron$;

COMMIT;
