-- ==============================================================================
-- Paga também o "% EXTRA" das faixas dos técnicos (além do bônus fixo), pelo Liquidar.
-- % extra = percentual da faixa sobre o LUCRO dos serviços do mês: soma, por OS contada na métrica, de
--   (valor final ou estimado) - (custo das peças: service_order_items.unit_cost * quantity), nunca negativo.
-- OS com comissão anulada ([COMISSAO_ANULADA] nas notas internas) ficam fora, como na comissão normal.
-- Prêmio da faixa = bônus fixo + (lucro do mês * % extra / 100). Mês fechado, uma vez por pessoa/mês/métrica,
-- valor sempre calculado aqui. Só técnico. Depende de 20261228000300 e 20261228000400.
-- ==============================================================================

BEGIN;

ALTER TABLE public.tech_tier_payments
  ADD COLUMN IF NOT EXISTS bonus numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS base numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS percent numeric(5,2) NOT NULL DEFAULT 0;
-- pagamentos feitos antes desta migration eram só bônus fixo
UPDATE public.tech_tier_payments SET bonus = amount WHERE bonus = 0 AND base = 0 AND percent = 0;

-- o formato de retorno muda: precisa recriar
DROP FUNCTION IF EXISTS public.tech_tier_pending(uuid, uuid);
DROP FUNCTION IF EXISTS private.tech_tier_calc(uuid, date);

CREATE OR REPLACE FUNCTION private.tech_tier_calc(p_store uuid, p_month date)
RETURNS TABLE(user_id uuid, metric text, qty integer, from_qty integer, bonus numeric, percent numeric, base numeric, extra numeric, total numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  WITH rng AS (
    SELECT (p_month::timestamp AT TIME ZONE 'America/Sao_Paulo') AS a,
           ((p_month + interval '1 month')::timestamp AT TIME ZONE 'America/Sao_Paulo') AS b
  ), os_all AS (
    SELECT os.id, os.created_at, os.completed_by, os.technician_id, os.created_by, os.status,
           COALESCE(os.completed_at, os.delivered_at) AS done_at,
           GREATEST(
             COALESCE(os.final_price, os.estimated_price, 0)
             - COALESCE((SELECT sum(i.unit_cost * COALESCE(i.quantity, 1)) FROM public.service_order_items i WHERE i.service_order_id = os.id), 0),
             0) AS profit
      FROM public.service_orders os
     WHERE os.store_id = p_store
       AND COALESCE(os.internal_notes, '') NOT LIKE '%[COMISSAO_ANULADA%'
  ), cnt AS (
    SELECT COALESCE(o.completed_by, o.technician_id) AS uid, 'os_done'::text AS metric, count(*)::int AS q, COALESCE(sum(o.profit), 0) AS prof
      FROM os_all o, rng
     WHERE o.status IN ('ready', 'delivered') AND o.done_at >= rng.a AND o.done_at < rng.b
       AND COALESCE(o.completed_by, o.technician_id) IS NOT NULL
     GROUP BY 1
    UNION ALL
    SELECT o.created_by, 'os_opened'::text, count(*)::int, COALESCE(sum(o.profit), 0)
      FROM os_all o, rng
     WHERE o.created_at >= rng.a AND o.created_at < rng.b AND o.created_by IS NOT NULL
     GROUP BY 1
  )
  SELECT c.uid, c.metric, c.q, t.from_qty, t.bonus_amount, t.extra_percent, round(c.prof, 2),
         round(c.prof * t.extra_percent / 100, 2),
         round(t.bonus_amount + c.prof * t.extra_percent / 100, 2)
    FROM cnt c
    JOIN LATERAL (
      SELECT r.from_qty, r.bonus_amount, r.extra_percent FROM public.tech_tier_rules r
       WHERE r.store_id = p_store AND r.metric = c.metric AND r.from_qty <= c.q
       ORDER BY r.from_qty DESC LIMIT 1
    ) t ON true
   WHERE EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = c.uid AND ur.role::text = 'tecnico')
     AND round(t.bonus_amount + c.prof * t.extra_percent / 100, 2) > 0;
$f$;
REVOKE ALL ON FUNCTION private.tech_tier_calc(uuid, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tech_tier_pending(p_store uuid, p_user uuid DEFAULT NULL)
RETURNS TABLE(month date, user_id uuid, person_name text, metric text, qty integer, from_qty integer, bonus numeric, percent numeric, base numeric, extra numeric, total numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  SELECT m.month, c.user_id, COALESCE(NULLIF(pr.display_name, ''), 'Sem nome'), c.metric, c.qty, c.from_qty, c.bonus, c.percent, c.base, c.extra, c.total
    FROM (SELECT (date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') - (g || ' month')::interval)::date AS month
            FROM generate_series(1, 12) g) m
   CROSS JOIN LATERAL private.tech_tier_calc(p_store, m.month) c
    LEFT JOIN public.profiles pr ON pr.user_id = c.user_id
   WHERE public.goal_is_manager(p_store)
     AND (p_user IS NULL OR c.user_id = p_user)
     AND NOT EXISTS (SELECT 1 FROM public.tech_tier_payments p WHERE p.store_id = p_store AND p.user_id = c.user_id AND p.month = m.month AND p.metric = c.metric)
   ORDER BY m.month DESC, c.total DESC;
$f$;
REVOKE ALL ON FUNCTION public.tech_tier_pending(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tech_tier_pending(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.settle_eap_commissions(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_role text; v_perms jsonb;
  v_store uuid := (p_payload->>'store_id')::uuid;
  v_user uuid := (p_payload->>'user_id')::uuid;
  v_from date := (p_payload->>'period_start')::date;
  v_to date := (p_payload->>'period_end')::date;
  v_method text := p_payload->>'payment_method';
  v_source text := p_payload->>'source_type';
  v_account uuid := (p_payload->>'source_account_id')::uuid;
  v_notes text := p_payload->>'notes';
  v_receipt text := p_payload->>'receipt_url';
  v_items jsonb := COALESCE(p_payload->'items', '[]'::jsonb);
  v_elem jsonb; v_line record;
  v_reg uuid; v_regs int; v_cash_entry uuid; v_tx uuid; v_settlement uuid;
  v_total numeric(12,2) := 0; v_count int := 0; v_name text := 'Colaborador';
  v_adv_discount numeric(12,2) := 0; v_net numeric(12,2) := 0;
  v_acc_months jsonb := COALESCE(p_payload->'accessory_months', '[]'::jsonb); v_mon text; v_acc record; v_month date;
  v_tech_months jsonb := COALESCE(p_payload->'tech_tier_months', '[]'::jsonb); v_tk text; v_tech record; v_tmonth date; v_tmetric text;
BEGIN
  IF v_caller IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED: Sessão inválida'; END IF;
  IF v_store IS NULL OR v_user IS NULL OR v_from IS NULL OR v_to IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENTS: store_id, user_id, period_start e period_end são obrigatórios'; END IF;
  IF v_method NOT IN ('dinheiro', 'pix', 'transferencia') THEN RAISE EXCEPTION 'INVALID_PAYMENT_METHOD: %', v_method; END IF;
  IF v_source NOT IN ('caixa', 'banco') THEN RAISE EXCEPTION 'INVALID_SOURCE_TYPE: source_type deve ser caixa ou banco'; END IF;

  SELECT ur.role, ur.permissions INTO v_role, v_perms FROM public.user_roles ur WHERE ur.user_id = v_caller LIMIT 1;
  IF NOT (v_role = 'admin' OR (v_role = 'gerente' AND (v_perms->>'gerenciar_financeiro')::boolean IS TRUE)) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: Apenas administradores ou gerentes com permissão gerenciar_financeiro podem liquidar comissões'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.member_stores WHERE user_id = v_caller AND store_id = v_store) THEN
    RAISE EXCEPTION 'STORE_MISMATCH: O operador não possui vínculo com a loja indicada'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.member_stores WHERE user_id = v_user AND store_id = v_store) THEN
    RAISE EXCEPTION 'STORE_MISMATCH: O colaborador não possui vínculo com a loja indicada'; END IF;
  IF jsonb_array_length(v_items) = 0 AND jsonb_array_length(v_acc_months) = 0 AND jsonb_array_length(v_tech_months) = 0 THEN RAISE EXCEPTION 'NO_ITEMS: Nenhum ganho informado para liquidação'; END IF;

  SELECT COALESCE(display_name, 'Colaborador') INTO v_name FROM public.profiles WHERE user_id = v_user;

  IF v_method = 'dinheiro' THEN
    IF v_source <> 'caixa' THEN RAISE EXCEPTION 'INVALID_SOURCE: Pagamentos em dinheiro devem sair do caixa'; END IF;
    v_reg := (p_payload->>'cash_register_id')::uuid;
    IF v_reg IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.cash_registers WHERE id = v_reg AND store_id = v_store AND status = 'open') THEN
        RAISE EXCEPTION 'INVALID_CASH_REGISTER: Caixa informado não está aberto ou não pertence à loja'; END IF;
    ELSE
      SELECT count(id) INTO v_regs FROM public.cash_registers WHERE store_id = v_store AND status = 'open';
      IF v_regs = 0 THEN RAISE EXCEPTION 'NO_OPEN_CASH_REGISTER: Não há caixa aberto na loja';
      ELSIF v_regs > 1 THEN RAISE EXCEPTION 'MULTIPLE_OPEN_CASH_REGISTERS: Selecione o caixa a ser debitado';
      ELSE SELECT id INTO v_reg FROM public.cash_registers WHERE store_id = v_store AND status = 'open' LIMIT 1; END IF;
    END IF;
  ELSE
    IF v_source <> 'banco' THEN RAISE EXCEPTION 'INVALID_SOURCE: Pagamentos via % devem sair do banco', v_method; END IF;
    IF v_account IS NULL THEN RAISE EXCEPTION 'SOURCE_ACCOUNT_REQUIRED: Conta bancária de origem é obrigatória'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.store_bank_accounts WHERE id = v_account AND store_id = v_store) THEN
      RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: Conta bancária não pertence à loja'; END IF;
  END IF;

  INSERT INTO public.commission_settlements (
    store_id, user_id, period_start, period_end, total_sales_commission, total_service_commission, total_amount,
    payment_method, source_type, cash_register_id, source_account_id, status, paid_at, receipt_url, notes, created_by
  ) VALUES (v_store, v_user, v_from, v_to, 0, 0, 0, v_method, v_source, v_reg, v_account, 'paid', now(), v_receipt,
            COALESCE(v_notes, '') , v_caller) RETURNING id INTO v_settlement;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(v_items) LOOP
    SELECT r.* INTO v_line
      FROM public.eap_commission_report(v_store, v_from, v_to) r
     WHERE r.user_id = v_user AND r.event = (v_elem->>'event') AND r.source_id = (v_elem->>'source_id')::uuid
     LIMIT 1;
    IF v_line.source_id IS NULL THEN
      RAISE EXCEPTION 'EAP_ITEM_NOT_FOUND: Ganho % não encontrado no período (ou sem permissão)', v_elem; END IF;
    IF v_line.simulated THEN
      RAISE EXCEPTION 'EAP_DISABLED: As comissões de negociação estão desligadas nesta loja'; END IF;
    IF COALESCE(v_line.commission, 0) <= 0 THEN
      RAISE EXCEPTION 'EAP_ITEM_ZERO: Ganho % não tem valor a pagar', v_elem; END IF;
    IF EXISTS (SELECT 1 FROM public.eap_commission_payments p WHERE p.event = v_line.event AND p.source_id = v_line.source_id AND p.user_id = v_user) THEN
      RAISE EXCEPTION 'EAP_ALREADY_SETTLED: Este ganho (% de %) já foi liquidado', v_line.event, v_line.ref; END IF;
    INSERT INTO public.eap_commission_payments (settlement_id, store_id, user_id, event, source_id, event_date, ref, base, mode, rule_value, amount)
    VALUES (v_settlement, v_store, v_user, v_line.event, v_line.source_id, v_line.event_date, v_line.ref, v_line.base, v_line.mode, v_line.rule_value, v_line.commission);
    v_total := v_total + v_line.commission; v_count := v_count + 1;
  END LOOP;

  -- faixa mensal de acessórios: só mês fechado, uma vez por pessoa/mês, valor calculado aqui
  FOR v_mon IN SELECT jsonb_array_elements_text(v_acc_months) LOOP
    v_month := v_mon::date;
    IF v_month <> date_trunc('month', v_month)::date THEN
      RAISE EXCEPTION 'ACCESSORY_INVALID_MONTH: Informe o primeiro dia do mês (%)', v_mon; END IF;
    IF v_month >= date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
      RAISE EXCEPTION 'ACCESSORY_MONTH_OPEN: O mês % ainda não fechou; a faixa só vale com o mês fechado', to_char(v_month, 'MM/YYYY'); END IF;
    SELECT * INTO v_acc FROM private.accessory_commission_calc(v_store, v_month) c WHERE c.user_id = v_user;
    IF v_acc.user_id IS NULL OR COALESCE(v_acc.commission, 0) <= 0 THEN
      RAISE EXCEPTION 'ACCESSORY_ITEM_ZERO: Acessórios de % não geram comissão', to_char(v_month, 'MM/YYYY'); END IF;
    IF EXISTS (SELECT 1 FROM public.accessory_commission_payments p WHERE p.store_id = v_store AND p.user_id = v_user AND p.month = v_month) THEN
      RAISE EXCEPTION 'ACCESSORY_ALREADY_SETTLED: Acessórios de % já foram liquidados', to_char(v_month, 'MM/YYYY'); END IF;
    INSERT INTO public.accessory_commission_payments (settlement_id, store_id, user_id, month, base, percent, amount)
    VALUES (v_settlement, v_store, v_user, v_month, v_acc.total, v_acc.percent, v_acc.commission);
    v_total := v_total + v_acc.commission; v_count := v_count + 1;
  END LOOP;

  -- bônus das faixas dos técnicos: só mês fechado, uma vez por pessoa/mês/métrica, valor calculado aqui
  FOR v_tk IN SELECT jsonb_array_elements_text(v_tech_months) LOOP
    v_tmonth := split_part(v_tk, '|', 1)::date;
    v_tmetric := split_part(v_tk, '|', 2);
    IF v_tmonth <> date_trunc('month', v_tmonth)::date THEN
      RAISE EXCEPTION 'TECH_TIER_INVALID_MONTH: Informe o primeiro dia do mês (%)', v_tk; END IF;
    IF v_tmetric NOT IN ('os_done', 'os_opened') THEN
      RAISE EXCEPTION 'TECH_TIER_INVALID_METRIC: Métrica inválida (%)', v_tk; END IF;
    IF v_tmonth >= date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
      RAISE EXCEPTION 'TECH_TIER_MONTH_OPEN: O mês % ainda não fechou; a premiação só vale com o mês fechado', to_char(v_tmonth, 'MM/YYYY'); END IF;
    SELECT * INTO v_tech FROM private.tech_tier_calc(v_store, v_tmonth) c WHERE c.user_id = v_user AND c.metric = v_tmetric;
    IF v_tech.user_id IS NULL OR COALESCE(v_tech.total, 0) <= 0 THEN
      RAISE EXCEPTION 'TECH_TIER_ITEM_ZERO: Sem bônus de faixa em % (%)', to_char(v_tmonth, 'MM/YYYY'), v_tmetric; END IF;
    IF EXISTS (SELECT 1 FROM public.tech_tier_payments p WHERE p.store_id = v_store AND p.user_id = v_user AND p.month = v_tmonth AND p.metric = v_tmetric) THEN
      RAISE EXCEPTION 'TECH_TIER_ALREADY_SETTLED: Bônus de % (%) já foi liquidado', to_char(v_tmonth, 'MM/YYYY'), v_tmetric; END IF;
    INSERT INTO public.tech_tier_payments (settlement_id, store_id, user_id, month, metric, qty, from_qty, amount, bonus, base, percent)
    VALUES (v_settlement, v_store, v_user, v_tmonth, v_tmetric, v_tech.qty, v_tech.from_qty, v_tech.total, v_tech.bonus, v_tech.base, v_tech.percent);
    v_total := v_total + v_tech.total; v_count := v_count + 1;
  END LOOP;

  IF v_total <= 0 THEN RAISE EXCEPTION 'ZERO_AMOUNT: O montante total apurado da liquidação é zero'; END IF;

  v_adv_discount := COALESCE((p_payload->>'advance_discount')::numeric, 0);
  IF v_adv_discount < 0 THEN RAISE EXCEPTION 'INVALID_ADVANCE_DISCOUNT: O desconto de adiantamento não pode ser negativo'; END IF;
  IF v_adv_discount >= v_total THEN RAISE EXCEPTION 'ADVANCE_DISCOUNT_TOO_HIGH: O desconto de adiantamento precisa ser menor que o total'; END IF;
  v_net := v_total - v_adv_discount;
  IF v_adv_discount > 0 THEN
    PERFORM private.apply_advance_discount(v_store, v_user, v_adv_discount, v_settlement, v_caller);
  END IF;

  IF v_method = 'dinheiro' THEN
    INSERT INTO public.cash_entries (cash_register_id, store_id, type, amount, description, payment_method, confirmed, created_by)
    VALUES (v_reg, v_store, 'saida', v_net, 'Liquidação de Comissão (negociação): ' || v_name, 'dinheiro', true, v_caller)
    RETURNING id INTO v_cash_entry;
    INSERT INTO public.transactions (type, category, amount, net_amount, description, store_id, created_by, status, reconciled, receipt_url, metadata)
    VALUES ('expense_pj', 'comissao', v_net, v_net, 'Comissão de negociação paga a ' || v_name || ' (Dinheiro)', v_store, v_caller, 'completed', true, v_receipt,
            jsonb_build_object('source', 'commission_settlement', 'kind', 'eap', 'settlement_id', v_settlement))
    RETURNING id INTO v_tx;
  ELSE
    INSERT INTO public.transactions (type, category, amount, net_amount, description, store_id, created_by, status, reconciled, receipt_url, source_account_id, metadata)
    VALUES ('expense_pj', 'comissao', v_net, v_net, 'Comissão de negociação (' || upper(v_method) || ') paga a ' || v_name, v_store, v_caller, 'completed', true, v_receipt, v_account,
            jsonb_build_object('source', 'commission_settlement', 'kind', 'eap', 'settlement_id', v_settlement))
    RETURNING id INTO v_tx;
  END IF;

  UPDATE public.commission_settlements
     SET total_eap_commission = v_total, total_amount = v_net, advance_discount = v_adv_discount, transaction_id = v_tx, cash_entry_id = v_cash_entry
   WHERE id = v_settlement;

  RETURN jsonb_build_object('success', true, 'settlement_id', v_settlement, 'user_name', v_name, 'total_amount', v_net, 'advance_discount', v_adv_discount,
    'total_eap_commission', v_total, 'items_count', v_count, 'cash_entry_id', v_cash_entry, 'transaction_id', v_tx, 'payment_method', v_method);
END
$function$;

NOTIFY pgrst, 'reload schema';

COMMIT;
