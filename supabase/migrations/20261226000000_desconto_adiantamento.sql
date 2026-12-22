-- Etapa 4: desconto do adiantamento (vale) direto no pagamento da comissão.
-- O valor que sai do caixa/banco é o total da comissão menos o desconto; o saldo do vale é abatido
-- (mais antigo primeiro). Anular a liquidação devolve o saldo do vale.

ALTER TABLE public.commission_settlements ADD COLUMN IF NOT EXISTS advance_discount numeric(12,2) NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION private.apply_advance_discount(p_store uuid, p_user uuid, p_amount numeric, p_settlement uuid, p_caller uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_left numeric(12,2) := p_amount; v_adv record; v_bal numeric(12,2); v_take numeric(12,2); v_total numeric(12,2) := 0;
BEGIN
  FOR v_adv IN
    SELECT a.id, a.amount - COALESCE((SELECT sum(d.amount) FROM public.employee_advance_deductions d WHERE d.advance_id = a.id), 0) AS bal
      FROM public.employee_advances a
     WHERE a.store_id = p_store AND a.user_id = p_user AND a.status = 'open'
     ORDER BY a.advance_date, a.created_at
     FOR UPDATE OF a
  LOOP
    v_bal := v_adv.bal;
    v_total := v_total + GREATEST(v_bal, 0);
    IF v_left > 0 AND v_bal > 0 THEN
      v_take := LEAST(v_left, v_bal);
      INSERT INTO public.employee_advance_deductions (advance_id, amount, settlement_id, note, created_by)
      VALUES (v_adv.id, v_take, p_settlement, 'Descontado na liquidação de comissão', p_caller);
      v_left := v_left - v_take;
    END IF;
  END LOOP;
  IF v_left > 0 THEN
    RAISE EXCEPTION 'ADVANCE_DISCOUNT_EXCEEDS_BALANCE: O desconto (R$ %) é maior que o saldo de adiantamento em aberto (R$ %)', p_amount, v_total;
  END IF;
END $f$;
REVOKE ALL ON FUNCTION private.apply_advance_discount(uuid, uuid, numeric, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- anular a liquidação também devolve o saldo do vale
CREATE OR REPLACE FUNCTION private.eap_release_on_cancel() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    DELETE FROM public.eap_commission_payments WHERE settlement_id = NEW.id;
    DELETE FROM public.employee_advance_deductions WHERE settlement_id = NEW.id;
  END IF;
  RETURN NEW;
END $f$;

CREATE OR REPLACE FUNCTION public.settle_commissions(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_caller_id UUID;
    v_caller_role TEXT;
    v_caller_perms pg_catalog.jsonb;
    v_is_admin BOOLEAN;
    v_has_finance_perm BOOLEAN;

    v_store_id UUID;
    v_user_id UUID;
    v_period_start DATE;
    v_period_end DATE;
    v_payment_method TEXT;
    v_source_type TEXT;
    v_source_account_id UUID;
    v_notes TEXT;
    v_receipt_url TEXT;

    v_sales_ids pg_catalog.jsonb;
    v_os_ids pg_catalog.jsonb;
    v_elem pg_catalog.jsonb;
    v_current_id UUID;

    v_total_sales_comm NUMERIC(12,2) := 0;
    v_total_service_comm NUMERIC(12,2) := 0;
    v_total_amount NUMERIC(12,2) := 0;

    v_settlement_id UUID;
    v_cash_reg_id UUID := NULL;
    v_cash_entry_id UUID := NULL;
    v_transaction_id UUID := NULL;

    v_user_name TEXT := 'Colaborador';

    v_sale_rec RECORD;
    v_os_rec RECORD;
    v_sale_date DATE;
    v_os_date DATE;
    v_os_parts_cost NUMERIC(12,2);
    v_os_gross NUMERIC(12,2);
    v_os_profit NUMERIC(12,2);
    v_os_comm_pct NUMERIC(5,2);
    v_os_comm_amt NUMERIC(12,2);
    v_os_comm_on_services BOOLEAN;
    v_open_regs_count INTEGER;
    v_last_reopen_at TIMESTAMPTZ;
    v_confirmed_entries INTEGER;
    v_unconfirmed_entries INTEGER;

    v_items_count INTEGER := 0;
    v_adv_discount NUMERIC(12,2) := 0;
    v_net NUMERIC(12,2) := 0;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Sessão inválida ou usuário não autenticado';
    END IF;

    v_store_id := (p_payload->>'store_id')::UUID;
    v_user_id := (p_payload->>'user_id')::UUID;
    v_period_start := (p_payload->>'period_start')::DATE;
    v_period_end := (p_payload->>'period_end')::DATE;
    v_payment_method := p_payload->>'payment_method';
    v_source_type := p_payload->>'source_type';
    v_source_account_id := (p_payload->>'source_account_id')::UUID;
    v_notes := p_payload->>'notes';
    v_receipt_url := p_payload->>'receipt_url';
    v_sales_ids := COALESCE(p_payload->'sale_ids', '[]'::pg_catalog.jsonb);
    v_os_ids := COALESCE(p_payload->'service_order_ids', '[]'::pg_catalog.jsonb);

    IF v_store_id IS NULL OR v_user_id IS NULL OR v_period_start IS NULL OR v_period_end IS NULL THEN
        RAISE EXCEPTION 'INVALID_ARGUMENTS: store_id, user_id, period_start e period_end são obrigatórios';
    END IF;

    IF v_payment_method NOT IN ('dinheiro', 'pix', 'transferencia') THEN
        RAISE EXCEPTION 'INVALID_PAYMENT_METHOD: Método de pagamento % inválido. Métodos aceitos: dinheiro, pix, transferencia', v_payment_method;
    END IF;

    IF v_source_type NOT IN ('caixa', 'banco') THEN
        RAISE EXCEPTION 'INVALID_SOURCE_TYPE: source_type deve ser "caixa" ou "banco"';
    END IF;

    SELECT ur.role, ur.permissions INTO v_caller_role, v_caller_perms
    FROM public.user_roles ur
    WHERE ur.user_id = v_caller_id
    LIMIT 1;

    v_is_admin := (v_caller_role = 'admin');
    v_has_finance_perm := (v_caller_perms->>'gerenciar_financeiro')::boolean IS TRUE;

    IF NOT (v_is_admin OR (v_caller_role = 'gerente' AND v_has_finance_perm)) THEN
        RAISE EXCEPTION 'PERMISSION_DENIED: Apenas administradores ou gerentes com permissão gerenciar_financeiro podem liquidar comissões';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.member_stores ms
        WHERE ms.user_id = v_caller_id AND ms.store_id = v_store_id
    ) THEN
        RAISE EXCEPTION 'STORE_MISMATCH: O operador solicitante não possui vínculo ativo (member_stores) com a loja indicada';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.member_stores WHERE user_id = v_user_id AND store_id = v_store_id
    ) THEN
        RAISE EXCEPTION 'STORE_MISMATCH: O colaborador beneficiário não possui vínculo (member_stores) com a loja indicada';
    END IF;

    SELECT COALESCE(display_name, 'Colaborador') INTO v_user_name
    FROM public.profiles
    WHERE user_id = v_user_id;

    IF v_payment_method = 'dinheiro' THEN
        IF v_source_type != 'caixa' THEN
            RAISE EXCEPTION 'INVALID_SOURCE: Pagamentos em dinheiro devem ter source_type = "caixa"';
        END IF;

        v_cash_reg_id := (p_payload->>'cash_register_id')::UUID;

        IF v_cash_reg_id IS NOT NULL THEN
            IF NOT EXISTS (
                SELECT 1 FROM public.cash_registers
                WHERE id = v_cash_reg_id AND store_id = v_store_id AND status = 'open'
            ) THEN
                RAISE EXCEPTION 'INVALID_CASH_REGISTER: Caixa informado % não está aberto ou não pertence à loja indicada', v_cash_reg_id;
            END IF;
        ELSE
            SELECT pg_catalog.count(id) INTO v_open_regs_count
            FROM public.cash_registers
            WHERE store_id = v_store_id AND status = 'open';

            IF v_open_regs_count = 0 THEN
                RAISE EXCEPTION 'NO_OPEN_CASH_REGISTER: Não há caixa aberto na loja indicada para efetuar pagamento em dinheiro';
            ELSIF v_open_regs_count = 1 THEN
                SELECT id INTO v_cash_reg_id
                FROM public.cash_registers
                WHERE store_id = v_store_id AND status = 'open'
                LIMIT 1;
            ELSE
                RAISE EXCEPTION 'MULTIPLE_OPEN_CASH_REGISTERS: Existem % caixas abertos na loja. É obrigatório selecionar explicitamente o cash_register_id a ser debitado', v_open_regs_count;
            END IF;
        END IF;
    ELSE
        IF v_source_type != 'banco' THEN
            RAISE EXCEPTION 'INVALID_SOURCE: Pagamentos via % devem ter source_type = "banco"', v_payment_method;
        END IF;

        IF v_source_account_id IS NULL THEN
            RAISE EXCEPTION 'SOURCE_ACCOUNT_REQUIRED: Conta bancária de origem é obrigatória para pagamento via %', v_payment_method;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM public.store_bank_accounts
            WHERE id = v_source_account_id AND store_id = v_store_id
        ) THEN
            RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: Conta bancária selecionada não pertence à loja da liquidação ou não existe';
        END IF;
    END IF;

    IF pg_catalog.jsonb_array_length(v_sales_ids) = 0 AND pg_catalog.jsonb_array_length(v_os_ids) = 0 THEN
        RAISE EXCEPTION 'NO_ITEMS: Nenhuma venda ou OS informada para liquidação';
    END IF;

    INSERT INTO public.commission_settlements (
        store_id, user_id, period_start, period_end,
        total_sales_commission, total_service_commission, total_amount,
        payment_method, source_type, cash_register_id,
        source_account_id, status, paid_at, receipt_url,
        notes, created_by
    ) VALUES (
        v_store_id, v_user_id, v_period_start, v_period_end,
        0, 0, 0,
        v_payment_method, v_source_type, v_cash_reg_id,
        v_source_account_id, 'paid', pg_catalog.now(), v_receipt_url,
        v_notes, v_caller_id
    ) RETURNING id INTO v_settlement_id;

    -- PROCESSAR VENDAS
    FOR v_elem IN SELECT * FROM pg_catalog.jsonb_array_elements(v_sales_ids)
    LOOP
        v_current_id := (v_elem#>>'{}')::UUID;

        IF EXISTS (SELECT 1 FROM public.commission_settlement_items WHERE sale_id = v_current_id) THEN
            RAISE EXCEPTION 'SALE_ALREADY_SETTLED: A venda % já foi liquidada anteriormente', v_current_id;
        END IF;

        SELECT s.id, s.store_id, s.created_by, s.seller_id, s.sale_price, s.discount,
               s.commission_percent, s.commission_value, s.product_id, s.created_at
        INTO v_sale_rec
        FROM public.sales s
        WHERE s.id = v_current_id
        FOR UPDATE;

        IF v_sale_rec.id IS NULL THEN
            RAISE EXCEPTION 'SALE_NOT_FOUND: Venda % não encontrada', v_current_id;
        END IF;

        IF v_sale_rec.store_id != v_store_id THEN
            RAISE EXCEPTION 'STORE_MISMATCH: Venda % pertence a outra loja', v_current_id;
        END IF;

        IF COALESCE(v_sale_rec.seller_id, v_sale_rec.created_by) != v_user_id THEN
            RAISE EXCEPTION 'OWNER_MISMATCH: Venda % pertence a outro colaborador', v_current_id;
        END IF;

        v_sale_date := (v_sale_rec.created_at AT TIME ZONE 'America/Sao_Paulo')::DATE;
        IF v_sale_date < v_period_start OR v_sale_date > v_period_end THEN
            RAISE EXCEPTION 'SALE_OUTSIDE_PERIOD: A venda % (data Brasília: %) está fora do período de apuração (% a %)',
                v_current_id, v_sale_date, v_period_start, v_period_end;
        END IF;

        IF COALESCE(v_sale_rec.commission_value, 0) <= 0 THEN
            RAISE EXCEPTION 'SALE_COMMISSION_ZERO: Venda % não possui comissão positiva elegível (commission_value: %)',
                v_current_id, COALESCE(v_sale_rec.commission_value, 0);
        END IF;

        INSERT INTO public.commission_settlement_items (
            settlement_id, item_type, sale_id,
            gross_amount, cost_amount, profit_amount,
            commission_percent, commission_amount
        ) VALUES (
            v_settlement_id, 'sale', v_sale_rec.id,
            COALESCE(v_sale_rec.sale_price, 0),
            NULL,
            NULL,
            COALESCE(v_sale_rec.commission_percent, 0),
            COALESCE(v_sale_rec.commission_value, 0)
        );

        v_total_sales_comm := v_total_sales_comm + COALESCE(v_sale_rec.commission_value, 0);
        v_items_count := v_items_count + 1;
    END LOOP;

    -- PROCESSAR ORDENS DE SERVIÇO
    FOR v_elem IN SELECT * FROM pg_catalog.jsonb_array_elements(v_os_ids)
    LOOP
        v_current_id := (v_elem#>>'{}')::UUID;

        IF EXISTS (SELECT 1 FROM public.commission_settlement_items WHERE service_order_id = v_current_id) THEN
            RAISE EXCEPTION 'OS_ALREADY_SETTLED: A OS % já foi liquidada anteriormente', v_current_id;
        END IF;

        SELECT os.id, os.order_number, os.store_id, os.technician_id, os.completed_by, os.status,
               os.final_price, os.estimated_price, os.delivered_at, os.internal_notes
        INTO v_os_rec
        FROM public.service_orders os
        WHERE os.id = v_current_id
        FOR UPDATE;

        IF v_os_rec.id IS NULL THEN
            RAISE EXCEPTION 'OS_NOT_FOUND: Ordem de serviço % não encontrada', v_current_id;
        END IF;

        IF v_os_rec.store_id != v_store_id THEN
            RAISE EXCEPTION 'STORE_MISMATCH: OS % pertence a outra loja', v_current_id;
        END IF;

        IF COALESCE(v_os_rec.completed_by, v_os_rec.technician_id) IS NULL OR COALESCE(v_os_rec.completed_by, v_os_rec.technician_id) != v_user_id THEN
            RAISE EXCEPTION 'OWNER_MISMATCH: OS % não foi concluída pelo técnico selecionado', v_current_id;
        END IF;

        IF v_os_rec.status != 'delivered' THEN
            RAISE EXCEPTION 'OS_NOT_DELIVERED: OS % não está com status delivered', v_current_id;
        END IF;

        IF v_os_rec.delivered_at IS NULL THEN
            RAISE EXCEPTION 'OS_MISSING_DELIVERED_AT: OS % não possui data de entrega (delivered_at)', v_current_id;
        END IF;

        -- Salvaguarda Server-Side 1: Comissão expressamente anulada pela gestão
        IF COALESCE(v_os_rec.internal_notes, '') ILIKE '%[COMISSAO_ANULADA%' THEN
            RAISE EXCEPTION 'OS_COMMISSION_WAIVED: A comissão da OS #% (%) foi expressamente anulada pela gestão', v_os_rec.order_number, v_current_id;
        END IF;

        v_os_date := (v_os_rec.delivered_at AT TIME ZONE 'America/Sao_Paulo')::DATE;
        IF v_os_date < v_period_start OR v_os_date > v_period_end THEN
            RAISE EXCEPTION 'OS_OUTSIDE_PERIOD: A OS % (entregue em Brasília: %) está fora do período de apuração (% a %)',
                v_current_id, v_os_date, v_period_start, v_period_end;
        END IF;

        v_os_gross := COALESCE(v_os_rec.final_price, v_os_rec.estimated_price, 0);

        -- Salvaguarda Server-Side 2: Checa entradas do Caixa (confirmed=false bloqueia qualquer data; ausência de entrada bloqueia a partir de 01/11/2026)
        IF v_os_gross > 0 THEN
            SELECT pg_catalog.max(h.created_at) INTO v_last_reopen_at
            FROM public.service_order_history h
            WHERE h.service_order_id = v_os_rec.id
              AND h.old_status = 'delivered'
              AND h.new_status <> 'delivered';

            SELECT
                pg_catalog.count(*) FILTER (WHERE ce.confirmed IS TRUE),
                pg_catalog.count(*) FILTER (WHERE COALESCE(ce.confirmed, FALSE) IS FALSE)
            INTO v_confirmed_entries, v_unconfirmed_entries
            FROM public.cash_entries ce
            WHERE ce.type = 'entrada'
              AND (v_last_reopen_at IS NULL OR ce.created_at > v_last_reopen_at)
              AND (
                  ce.reference_id = v_os_rec.id
                  OR (
                      ce.reference_id IS NULL
                      AND (ce.store_id IS NULL OR ce.store_id = v_os_rec.store_id)
                      AND COALESCE(ce.description, '') NOT LIKE 'PDV:%'
                      AND COALESCE(ce.description, '') NOT LIKE 'Venda:%'
                      AND ce.description ~* ('\mOS\s*#?\s*' || v_os_rec.order_number || '\M')
                  )
              );

            IF COALESCE(v_unconfirmed_entries, 0) > 0
               OR (COALESCE(v_confirmed_entries, 0) = 0 AND v_os_rec.delivered_at >= '2026-11-01 00:00:00+00'::TIMESTAMPTZ) THEN
                RAISE EXCEPTION 'OS_FINANCIAL_PENDING: A OS #% (%) ainda não possui recebimento confirmado no Caixa', v_os_rec.order_number, v_current_id;
            END IF;
        END IF;

        SELECT COALESCE(pg_catalog.sum(unit_cost * COALESCE(quantity, 1)), 0) INTO v_os_parts_cost
        FROM public.service_order_items
        WHERE service_order_id = v_os_rec.id;

        SELECT
            COALESCE(commission_on_services, false),
            COALESCE(commission_services_percent, 0)
        INTO v_os_comm_on_services, v_os_comm_pct
        FROM public.user_roles
        WHERE user_id = v_user_id
        LIMIT 1;

        IF v_os_comm_on_services IS NOT TRUE THEN
            RAISE EXCEPTION 'SERVICE_COMMISSION_DISABLED: O técnico % não possui comissão sobre serviços habilitada (commission_on_services = false)', v_user_id;
        END IF;

        IF v_os_comm_pct <= 0 THEN
            RAISE EXCEPTION 'SERVICE_COMMISSION_PERCENT_ZERO: O técnico % possui percentual de comissão de serviços zero ou negativo (% %%)', v_user_id, v_os_comm_pct;
        END IF;

        v_os_profit := v_os_gross - v_os_parts_cost;

        IF v_os_profit <= 0 THEN
            RAISE EXCEPTION 'SERVICE_ORDER_ZERO_PROFIT: OS % possui margem/lucro zero ou negativo (R$ %) após custo de peças, gerando comissão nula', v_current_id, v_os_profit;
        END IF;

        v_os_comm_amt := (v_os_profit * v_os_comm_pct) / 100.0;

        IF v_os_comm_amt <= 0 THEN
            RAISE EXCEPTION 'SERVICE_ORDER_COMMISSION_ZERO: OS % gerou valor de comissão zero ou negativo', v_current_id;
        END IF;

        INSERT INTO public.commission_settlement_items (
            settlement_id, item_type, service_order_id,
            gross_amount, cost_amount, profit_amount,
            commission_percent, commission_amount
        ) VALUES (
            v_settlement_id, 'service_order', v_os_rec.id,
            v_os_gross, v_os_parts_cost, v_os_profit,
            v_os_comm_pct, v_os_comm_amt
        );

        v_total_service_comm := v_total_service_comm + v_os_comm_amt;
        v_items_count := v_items_count + 1;
    END LOOP;

    v_total_amount := v_total_sales_comm + v_total_service_comm;

    IF v_total_amount <= 0 THEN
        RAISE EXCEPTION 'ZERO_AMOUNT: O montante total apurado da liquidação é zero';
    END IF;

    -- desconto de adiantamento (vale): reduz o valor pago e abate o saldo do colaborador
    v_adv_discount := COALESCE((p_payload->>'advance_discount')::numeric, 0);
    IF v_adv_discount < 0 THEN
        RAISE EXCEPTION 'INVALID_ADVANCE_DISCOUNT: O desconto de adiantamento não pode ser negativo';
    END IF;
    IF v_adv_discount >= v_total_amount THEN
        RAISE EXCEPTION 'ADVANCE_DISCOUNT_TOO_HIGH: O desconto de adiantamento precisa ser menor que o total da comissão';
    END IF;
    v_net := v_total_amount - v_adv_discount;
    IF v_adv_discount > 0 THEN
        PERFORM private.apply_advance_discount(v_store_id, v_user_id, v_adv_discount, v_settlement_id, v_caller_id);
    END IF;

    IF v_payment_method = 'dinheiro' THEN
        INSERT INTO public.cash_entries (
            cash_register_id, store_id, type, amount,
            description, payment_method, confirmed, created_by
        ) VALUES (
            v_cash_reg_id, v_store_id, 'saida', v_net,
            'Liquidação de Comissão: ' || v_user_name,
            'dinheiro', true, v_caller_id
        ) RETURNING id INTO v_cash_entry_id;

        INSERT INTO public.transactions (
            type, category, amount, net_amount,
            description, store_id, created_by, status,
            reconciled, receipt_url, metadata
        ) VALUES (
            'expense_pj', 'comissao', v_net, v_net,
            'Comissão paga a ' || v_user_name || ' (Dinheiro)',
            v_store_id, v_caller_id, 'completed',
            true, v_receipt_url,
            pg_catalog.jsonb_build_object(
                'source', 'commission_settlement',
                'settlement_id', v_settlement_id
            )
        ) RETURNING id INTO v_transaction_id;
    ELSE
        INSERT INTO public.transactions (
            type, category, amount, net_amount,
            description, store_id, created_by, status,
            reconciled, receipt_url, source_account_id, metadata
        ) VALUES (
            'expense_pj', 'comissao', v_net, v_net,
            'Comissão (' || pg_catalog.upper(v_payment_method) || ') paga a ' || v_user_name,
            v_store_id, v_caller_id, 'completed',
            true, v_receipt_url, v_source_account_id,
            pg_catalog.jsonb_build_object(
                'source', 'commission_settlement',
                'settlement_id', v_settlement_id
            )
        ) RETURNING id INTO v_transaction_id;
    END IF;

    UPDATE public.commission_settlements
    SET total_sales_commission = v_total_sales_comm,
        total_service_commission = v_total_service_comm,
        total_amount = v_net,
        advance_discount = v_adv_discount,
        transaction_id = v_transaction_id,
        cash_entry_id = v_cash_entry_id
    WHERE id = v_settlement_id;

    RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'settlement_id', v_settlement_id,
        'user_name', v_user_name,
        'total_amount', v_net,
        'advance_discount', v_adv_discount,
        'total_sales_commission', v_total_sales_comm,
        'total_service_commission', v_total_service_comm,
        'items_count', v_items_count,
        'cash_entry_id', v_cash_entry_id,
        'transaction_id', v_transaction_id,
        'payment_method', v_payment_method
    );
END;
$function$;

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
  v_adv_discount numeric(12,2) := 0; v_net numeric(12,2) := 0;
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
$fn$;
