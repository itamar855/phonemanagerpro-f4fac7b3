-- Vigia do Agente: nova regra "aparelho de troca ou compra avulsa que entrou no estoque incompleto" (31/12/2026).
-- Complementa a trava da venda (PR 172): pega o que entrou por outro caminho (cadastro manual, edição) sem IMEI válido, cor ou bateria (iPhone).
-- Só olha aparelhos criados a partir do início da auditoria (audit_start_date). Somente leitura: a função só devolve linhas; quem grava é audit_run.
-- O corpo abaixo é o de private.audit_collect da migration 20261231000200 com a regra nova no final.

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

  -- Aparelho de troca/compra avulsa que entrou no estoque incompleto: IMEI inválido (vazio, curto, só zeros), sem cor ou iPhone sem bateria (média)
  RETURN QUERY
  SELECT 'aparelho_troca_incompleto'::text, 'media'::text, p.store_id, 'product'::text, p.id,
         format('Aparelho de troca %s %s entrou incompleto: falta %s', COALESCE(p.brand, ''), COALESCE(p.model, p.name),
                concat_ws(', ',
                  CASE WHEN length(regexp_replace(COALESCE(p.imei, ''), '\D', '', 'g')) NOT BETWEEN 14 AND 16
                         OR regexp_replace(COALESCE(p.imei, ''), '\D', '', 'g') ~ '^(\d)\1+$' THEN 'IMEI válido' END,
                  CASE WHEN btrim(COALESCE(p.color, '')) = '' THEN 'cor' END,
                  CASE WHEN p.battery_percentage IS NULL AND (COALESCE(p.brand, '') || ' ' || COALESCE(p.model, '') || ' ' || COALESCE(p.name, '')) ~* '(apple|iphone)' THEN 'bateria' END)),
         jsonb_build_object('produto_id', p.id, 'entrou_em', p.created_at, 'status', p.status)
    FROM public.products p
   WHERE p.product_type = 'celular'
     AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= v_start
     AND EXISTS (SELECT 1 FROM public.product_history h WHERE h.product_id = p.id AND (h.action = 'Entrada por Trade-in' OR h.action = 'Compra avulsa de cliente'))
     AND (
       length(regexp_replace(COALESCE(p.imei, ''), '\D', '', 'g')) NOT BETWEEN 14 AND 16
       OR regexp_replace(COALESCE(p.imei, ''), '\D', '', 'g') ~ '^(\d)\1+$'
       OR btrim(COALESCE(p.color, '')) = ''
       OR (p.battery_percentage IS NULL AND (COALESCE(p.brand, '') || ' ' || COALESCE(p.model, '') || ' ' || COALESCE(p.name, '')) ~* '(apple|iphone)')
     );
END;
$function$;
