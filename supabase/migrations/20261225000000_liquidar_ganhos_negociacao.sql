-- Etapa 3 (pagamento das vendedoras em Relatórios): paga os ganhos de negociação/metas (EAP) pelo Liquidar.
-- 1) o relatório EAP passa a devolver o id do fato (OS, aparelho, avaliação ou venda) para não pagar duas vezes
-- 2) razão de pagamentos (um fato só pode ser pago uma vez) e função de liquidação própria
-- 3) anular a liquidação devolve os fatos para "pendente"

ALTER TABLE public.commission_settlements ADD COLUMN IF NOT EXISTS total_eap_commission numeric(12,2) NOT NULL DEFAULT 0;

DROP FUNCTION IF EXISTS public.eap_commission_report(uuid, date, date);
CREATE OR REPLACE FUNCTION public.eap_commission_report(p_store uuid, p_from date, p_to date)
 RETURNS TABLE(user_id uuid, person_name text, event text, event_date date, ref text, base numeric, mode text, rule_value numeric, commission numeric, simulated boolean, source_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH ok AS (SELECT public.goal_is_manager(p_store) AS allowed),
  en AS (SELECT COALESCE((SELECT s.enabled FROM public.eap_commission_settings s WHERE s.store_id = p_store), false) AS enabled),
  occ AS (
    SELECT os.created_by AS uid, 'service_closed'::text AS ev,
           (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date AS d,
           trim(COALESCE(os.device_brand, '') || ' ' || COALESCE(os.device_model, '')) AS ref,
           COALESCE(os.final_price, 0)::numeric AS base, os.id AS sid
    FROM public.service_orders os
    WHERE os.store_id = p_store AND os.created_by IS NOT NULL AND os.delivered_at IS NOT NULL AND os.status = 'delivered'
      AND (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    UNION ALL
    SELECT p.created_by, 'device_bought',
           (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           COALESCE(NULLIF(trim(p.name), ''), trim(COALESCE(p.brand, '') || ' ' || COALESCE(p.model, ''))),
           COALESCE(p.cost_price, 0)::numeric, p.id
    FROM public.products p
    WHERE p.store_id = p_store AND p.product_type = 'celular' AND p.created_by IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.sales sl WHERE sl.trade_in_product_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM public.product_history h WHERE h.product_id = p.id AND h.action = 'Compra avulsa de cliente')
      AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    UNION ALL
    -- economia: avaliação aceita, com aparelho já no estoque (troca vendida ou compra avulsa registrada).
    -- A data é a do fato (data da venda ou do registro da compra), nunca o updated_at da avaliação:
    -- qualquer edição posterior (e-mail do cliente, observação) mudaria o mês da comissão e geraria pagamento em duplicidade.
    SELECT e.created_by, 'trade_in_saving',
           (COALESCE(sl.created_at, ph.at, e.updated_at) AT TIME ZONE 'America/Sao_Paulo')::date,
           trim(COALESCE(e.model, '') || ' ' || COALESCE(e.storage, '')),
           GREATEST(0, e.offer_max - e.agreed_value)::numeric, e.id
    FROM public.tradein_evaluations e
    LEFT JOIN public.sales sl ON sl.id = e.sale_id
    LEFT JOIN LATERAL (
      SELECT min(h.created_at) AS at
      FROM public.products p JOIN public.product_history h ON h.product_id = p.id AND h.action = 'Compra avulsa de cliente'
      WHERE e.imei IS NOT NULL AND p.imei = e.imei AND p.store_id = e.store_id
    ) ph ON true
    WHERE e.store_id = p_store AND e.status = 'aceita' AND e.created_by IS NOT NULL AND e.agreed_value IS NOT NULL
      AND (e.sale_id IS NOT NULL OR ph.at IS NOT NULL)
      AND (COALESCE(sl.created_at, ph.at, e.updated_at) AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    UNION ALL
    -- desconto à vista: juros embutido no preço de tabela que o vendedor conseguiu manter (gravado na venda)
    SELECT COALESCE(sl.seller_id, sl.created_by), 'cash_discount_saving',
           (sl.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           COALESCE(NULLIF(trim(sl.customer_name), ''), 'Venda'),
           sl.cash_saving::numeric, sl.id
    FROM public.sales sl
    WHERE sl.store_id = p_store AND COALESCE(sl.cash_saving, 0) > 0 AND COALESCE(sl.seller_id, sl.created_by) IS NOT NULL
      AND (sl.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  )
  SELECT o.uid, COALESCE(NULLIF(pr.display_name, ''), 'Sem nome'), o.ev, o.d, o.ref, o.base, r.mode, r.value,
         round(CASE
           -- economia sem economia (base 0) não paga nem o valor fixo (igual à tela do vendedor)
           WHEN o.ev IN ('trade_in_saving', 'cash_discount_saving') AND o.base <= 0 THEN 0
           WHEN r.mode = 'percent' THEN o.base * r.value / 100
           ELSE r.value END, 2),
         NOT (SELECT enabled FROM en), o.sid
  FROM occ o
  JOIN public.eap_commission_rules r ON r.user_id = o.uid AND r.store_id = p_store AND r.event = o.ev AND r.active
  LEFT JOIN public.profiles pr ON pr.user_id = o.uid
  WHERE (SELECT allowed FROM ok)
  ORDER BY o.d DESC, 2;
$function$;

GRANT EXECUTE ON FUNCTION public.eap_commission_report(uuid, date, date) TO authenticated;

CREATE TABLE IF NOT EXISTS public.eap_commission_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id uuid NOT NULL REFERENCES public.commission_settlements(id) ON DELETE RESTRICT,
  store_id uuid NOT NULL REFERENCES public.stores(id),
  user_id uuid NOT NULL,
  event text NOT NULL,
  source_id uuid NOT NULL,
  event_date date NOT NULL,
  ref text,
  base numeric(12,2) NOT NULL,
  mode text NOT NULL,
  rule_value numeric(12,2) NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event, source_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_eap_pay_settlement ON public.eap_commission_payments (settlement_id);
ALTER TABLE public.eap_commission_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY eap_pay_select ON public.eap_commission_payments FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.goal_is_manager(store_id));
REVOKE ALL ON TABLE public.eap_commission_payments FROM anon, authenticated;
GRANT SELECT ON TABLE public.eap_commission_payments TO authenticated;

-- anular a liquidação libera os fatos pagos
CREATE OR REPLACE FUNCTION private.eap_release_on_cancel() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    DELETE FROM public.eap_commission_payments WHERE settlement_id = NEW.id;
  END IF;
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS trg_eap_release_on_cancel ON public.commission_settlements;
CREATE TRIGGER trg_eap_release_on_cancel AFTER UPDATE OF status ON public.commission_settlements
  FOR EACH ROW EXECUTE FUNCTION private.eap_release_on_cancel();

-- Liquidação dos ganhos EAP. O valor nunca vem da tela: é recalculado aqui pelo relatório.
-- p_payload: store_id, user_id, period_start, period_end, payment_method, source_type, source_account_id,
--            cash_register_id, notes, receipt_url, items: [{event, source_id}]
CREATE OR REPLACE FUNCTION public.settle_eap_commissions(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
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
  IF jsonb_array_length(v_items) = 0 THEN RAISE EXCEPTION 'NO_ITEMS: Nenhum ganho informado para liquidação'; END IF;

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

  IF v_total <= 0 THEN RAISE EXCEPTION 'ZERO_AMOUNT: O montante total apurado da liquidação é zero'; END IF;

  IF v_method = 'dinheiro' THEN
    INSERT INTO public.cash_entries (cash_register_id, store_id, type, amount, description, payment_method, confirmed, created_by)
    VALUES (v_reg, v_store, 'saida', v_total, 'Liquidação de Comissão (negociação): ' || v_name, 'dinheiro', true, v_caller)
    RETURNING id INTO v_cash_entry;
    INSERT INTO public.transactions (type, category, amount, net_amount, description, store_id, created_by, status, reconciled, receipt_url, metadata)
    VALUES ('expense_pj', 'comissao', v_total, v_total, 'Comissão de negociação paga a ' || v_name || ' (Dinheiro)', v_store, v_caller, 'completed', true, v_receipt,
            jsonb_build_object('source', 'commission_settlement', 'kind', 'eap', 'settlement_id', v_settlement))
    RETURNING id INTO v_tx;
  ELSE
    INSERT INTO public.transactions (type, category, amount, net_amount, description, store_id, created_by, status, reconciled, receipt_url, source_account_id, metadata)
    VALUES ('expense_pj', 'comissao', v_total, v_total, 'Comissão de negociação (' || upper(v_method) || ') paga a ' || v_name, v_store, v_caller, 'completed', true, v_receipt, v_account,
            jsonb_build_object('source', 'commission_settlement', 'kind', 'eap', 'settlement_id', v_settlement))
    RETURNING id INTO v_tx;
  END IF;

  UPDATE public.commission_settlements
     SET total_eap_commission = v_total, total_amount = v_total, transaction_id = v_tx, cash_entry_id = v_cash_entry
   WHERE id = v_settlement;

  RETURN jsonb_build_object('success', true, 'settlement_id', v_settlement, 'user_name', v_name, 'total_amount', v_total,
    'total_eap_commission', v_total, 'items_count', v_count, 'cash_entry_id', v_cash_entry, 'transaction_id', v_tx, 'payment_method', v_method);
END
$fn$;

REVOKE ALL ON FUNCTION public.settle_eap_commissions(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_eap_commissions(jsonb) TO authenticated;
