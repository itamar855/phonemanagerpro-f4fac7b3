-- ==============================================================================
-- Comissão de venda de celular: o DONO passa a ser o VENDEDOR DA VENDA.
--
-- Dono = COALESCE(seller_id, created_by). Antes era só created_by (quem lançou): uma venda
-- lançada por uma admin no nome da Gabriely contava e pagava para a admin.
-- (O EAP, 'eap_commission_report', já usava seller_id ?? created_by para desconto à vista.)
--
-- Mexe em:
--  * contagem da faixa mensal e recálculo (private.recalc_seller_month_commission);
--  * gatilho de vendas: também dispara quando seller_id muda (troca de vendedor na edição);
--  * fechamento automático das metas de celular (private.sync_phone_goal_entries);
--  * status do mês para a tela (commission_month_status);
--  * liquidação: settle_commissions aceita a venda de quem é o vendedor da venda
--    (a verificação OWNER_MISMATCH passa a olhar seller_id ?? created_by). Resto da função IGUAL;
--  * goal_auto_values / goal_breakdown (aparelhos vendidos) por vendedor da venda.
-- Vendas JÁ liquidadas não são tocadas. Reaplica o mês atual das pessoas afetadas.
-- ==============================================================================

BEGIN;

-- 1) recálculo do mês de uma pessoa --------------------------------------------
CREATE OR REPLACE FUNCTION private.recalc_seller_month_commission(p_user uuid, p_ref timestamptz)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_start timestamptz;
  v_end timestamptz;
  v_on boolean;
  v_count integer;
  v_pct numeric;
BEGIN
  IF p_user IS NULL OR p_ref IS NULL THEN
    RETURN;
  END IF;

  v_start := date_trunc('month', p_ref AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
  v_end := (date_trunc('month', p_ref AT TIME ZONE 'America/Sao_Paulo') + interval '1 month') AT TIME ZONE 'America/Sao_Paulo';

  SELECT ur.commission_on_sales INTO v_on
  FROM public.user_roles ur
  WHERE ur.user_id = p_user
  LIMIT 1;

  SELECT count(*) INTO v_count
  FROM public.sales s
  JOIN public.products p ON p.id = s.product_id
  WHERE COALESCE(s.seller_id, s.created_by) = p_user
    AND s.created_at >= v_start AND s.created_at < v_end
    AND COALESCE(p.product_type, 'celular') NOT IN ('peca', 'acessorio', 'outro');

  v_pct := CASE WHEN COALESCE(v_on, true) = false THEN 0 ELSE private.commission_tier_percent(v_count) END;

  UPDATE public.sales s
     SET commission_percent = v_pct,
         commission_value = GREATEST(0, round((COALESCE(s.sale_price, 0) - COALESCE(p.cost_price, 0)) * v_pct / 100, 2))
    FROM public.products p
   WHERE p.id = s.product_id
     AND COALESCE(s.seller_id, s.created_by) = p_user
     AND s.created_at >= v_start AND s.created_at < v_end
     AND COALESCE(p.product_type, 'celular') NOT IN ('peca', 'acessorio', 'outro')
     AND NOT EXISTS (SELECT 1 FROM public.commission_settlement_items i WHERE i.sale_id = s.id)
     AND (s.commission_percent IS DISTINCT FROM v_pct
          OR s.commission_value IS DISTINCT FROM GREATEST(0, round((COALESCE(s.sale_price, 0) - COALESCE(p.cost_price, 0)) * v_pct / 100, 2)));
END;
$function$;

-- 2) fechamento automático das metas de celular (dono = vendedor da venda) -------------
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
  WHERE COALESCE(s.seller_id, s.created_by) = p_user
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

-- 3) gatilho de vendas ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.sales_recalc_commission()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_old_owner uuid;
  v_new_owner uuid;
BEGIN
  -- o próprio recálculo atualiza vendas: não deixa o gatilho se chamar de novo
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old_owner := COALESCE(OLD.seller_id, OLD.created_by);
    PERFORM private.recalc_seller_month_commission(v_old_owner, OLD.created_at);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new_owner := COALESCE(NEW.seller_id, NEW.created_by);
    -- no UPDATE, só recalcula de novo se mudou o dono ou o mês (senão já foi feito acima)
    IF TG_OP = 'INSERT'
       OR v_new_owner IS DISTINCT FROM v_old_owner
       OR date_trunc('month', NEW.created_at AT TIME ZONE 'America/Sao_Paulo')
          IS DISTINCT FROM date_trunc('month', OLD.created_at AT TIME ZONE 'America/Sao_Paulo') THEN
      PERFORM private.recalc_seller_month_commission(v_new_owner, NEW.created_at);
    END IF;
  END IF;

  -- fechamento do dia das metas de celular: nunca pode travar a venda
  BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
      PERFORM private.sync_phone_goal_entries(v_old_owner, OLD.store_id,
        (OLD.created_at AT TIME ZONE 'America/Sao_Paulo')::date);
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      PERFORM private.sync_phone_goal_entries(v_new_owner, NEW.store_id,
        (NEW.created_at AT TIME ZONE 'America/Sao_Paulo')::date);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_sales_recalc_commission_upd ON public.sales;
CREATE TRIGGER trg_sales_recalc_commission_upd
  AFTER UPDATE OF sale_price, product_id, created_at, created_by, seller_id, commission_percent, commission_value ON public.sales
  FOR EACH ROW EXECUTE FUNCTION private.sales_recalc_commission();

-- 4) status do mês para a tela ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.commission_month_status(p_user uuid DEFAULT NULL, p_ref timestamptz DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_target uuid := COALESCE(p_user, auth.uid());
  v_role text;
  v_start timestamptz;
  v_end timestamptz;
  v_on boolean;
  v_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;

  IF v_target IS DISTINCT FROM auth.uid() THEN
    SELECT ur.role::text INTO v_role FROM public.user_roles ur WHERE ur.user_id = auth.uid() LIMIT 1;
    IF v_role IS NULL OR v_role NOT IN ('admin', 'gerente', 'dono') THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  v_start := date_trunc('month', p_ref AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
  v_end := (date_trunc('month', p_ref AT TIME ZONE 'America/Sao_Paulo') + interval '1 month') AT TIME ZONE 'America/Sao_Paulo';

  SELECT ur.commission_on_sales INTO v_on FROM public.user_roles ur WHERE ur.user_id = v_target LIMIT 1;

  SELECT count(*) INTO v_count
  FROM public.sales s
  JOIN public.products p ON p.id = s.product_id
  WHERE COALESCE(s.seller_id, s.created_by) = v_target
    AND s.created_at >= v_start AND s.created_at < v_end
    AND COALESCE(p.product_type, 'celular') NOT IN ('peca', 'acessorio', 'outro');

  RETURN jsonb_build_object(
    'phone_count', v_count,
    'percent', CASE WHEN COALESCE(v_on, true) = false THEN 0 ELSE private.commission_tier_percent(v_count) END,
    'commission_on_sales', COALESCE(v_on, true)
  );
END;
$function$;

-- 5) liquidação: dono da venda = vendedor da venda (função igual à de produção, só 2 linhas mudam) ----------------------------------------------------------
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

    IF v_payment_method = 'dinheiro' THEN
        INSERT INTO public.cash_entries (
            cash_register_id, store_id, type, amount,
            description, payment_method, confirmed, created_by
        ) VALUES (
            v_cash_reg_id, v_store_id, 'saida', v_total_amount,
            'Liquidação de Comissão: ' || v_user_name,
            'dinheiro', true, v_caller_id
        ) RETURNING id INTO v_cash_entry_id;

        INSERT INTO public.transactions (
            type, category, amount, net_amount,
            description, store_id, created_by, status,
            reconciled, receipt_url, metadata
        ) VALUES (
            'expense_pj', 'comissao', v_total_amount, v_total_amount,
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
            'expense_pj', 'comissao', v_total_amount, v_total_amount,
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
        total_amount = v_total_amount,
        transaction_id = v_transaction_id,
        cash_entry_id = v_cash_entry_id
    WHERE id = v_settlement_id;

    RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'settlement_id', v_settlement_id,
        'user_name', v_user_name,
        'total_amount', v_total_amount,
        'total_sales_commission', v_total_sales_comm,
        'total_service_commission', v_total_service_comm,
        'items_count', v_items_count,
        'cash_entry_id', v_cash_entry_id,
        'transaction_id', v_transaction_id,
        'payment_method', v_payment_method
    );
END;
$function$;
-- 6) metas: aparelhos vendidos por vendedor da venda ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.goal_auto_values(p_store_id uuid, p_from date, p_to date)
 RETURNS TABLE(user_id uuid, entry_date date, source text, qty numeric, amount numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.goal_is_manager(p_store_id) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: apenas administrador ou gerente da loja';
  END IF;

  RETURN QUERY
  -- celulares vendidos
  SELECT COALESCE(s.seller_id, s.created_by),
         (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
         'phones'::text,
         COUNT(*)::numeric,
         COALESCE(SUM(s.sale_price), 0)::numeric
  FROM public.sales s
  JOIN public.products p ON p.id = s.product_id
  WHERE s.store_id = p_store_id
    AND p.product_type = 'celular'
    AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  GROUP BY 1, 2

  UNION ALL

  -- acessórios (premium x normal), 1 transação por carrinho
  SELECT x.seller, x.d,
         CASE WHEN a.is_premium THEN 'acc_premium' ELSE 'acc_normal' END,
         SUM((item->>'qty')::numeric),
         SUM((item->>'qty')::numeric * (item->>'price')::numeric)
  FROM (
    SELECT DISTINCT ON (t.created_by, t.metadata->'cart',
                        date_trunc('minute', t.created_at))
           COALESCE(NULLIF(t.metadata->>'seller_id', '')::uuid, t.created_by) AS seller,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS d,
           t.metadata->'cart' AS cart
    FROM public.transactions t
    WHERE t.store_id = p_store_id
      AND t.type = 'income'
      AND t.category = 'acessorio'
      AND jsonb_typeof(t.metadata->'cart') = 'array'
      AND (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY t.created_by, t.metadata->'cart', date_trunc('minute', t.created_at), t.created_at
  ) x
  CROSS JOIN LATERAL jsonb_array_elements(x.cart) AS item
  JOIN public.accessories a ON a.id = (item->>'id')::uuid
  GROUP BY 1, 2, 3

  UNION ALL

  -- OS entregues por quem concluiu o serviço (se não houver, o técnico da OS)
  SELECT COALESCE(os.completed_by, os.technician_id),
         (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date,
         'os_done'::text,
         COUNT(*)::numeric,
         COALESCE(SUM(COALESCE(os.final_price, os.estimated_price, 0)), 0)::numeric
  FROM public.service_orders os
  WHERE os.store_id = p_store_id
    AND os.status = 'delivered'
    AND COALESCE(os.completed_by, os.technician_id) IS NOT NULL
    AND os.delivered_at IS NOT NULL
    AND (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  GROUP BY 1, 2

  UNION ALL

  -- Serviço fechado pelo vendedor: OS aberta pelo login dele (o técnico responsável vai em technician_id)
  SELECT os.created_by,
         (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
         'os_opened'::text,
         COUNT(*)::numeric,
         COALESCE(SUM(COALESCE(os.final_price, os.estimated_price, 0)), 0)::numeric
  FROM public.service_orders os
  WHERE os.store_id = p_store_id
    AND (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  GROUP BY 1, 2

  UNION ALL

  -- Aparelho comprado para a loja: cadastrado no Estoque pelo login do técnico
  -- (com defeito ou não; o que vai para Reparo também conta). Aparelho recebido em troca não conta.
  SELECT p.created_by,
         (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
         'devices_bought'::text,
         COUNT(*)::numeric,
         COALESCE(SUM(p.cost_price), 0)::numeric
  FROM public.products p
  WHERE p.store_id = p_store_id
    AND p.product_type = 'celular'
    AND NOT EXISTS (SELECT 1 FROM public.sales sl WHERE sl.trade_in_product_id = p.id)
    AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  GROUP BY 1, 2;
END;
$function$;

-- 7) metas: detalhe dos aparelhos ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.goal_breakdown(p_store_id uuid, p_user_id uuid, p_source text, p_from date, p_to date)
 RETURNS TABLE(entry_date date, label text, qty numeric, amount numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.goal_is_manager(p_store_id) OR p_user_id = auth.uid()) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED';
  END IF;
  -- colaborador só enxerga a própria loja
  IF NOT public.goal_is_manager(p_store_id) AND NOT EXISTS (
    SELECT 1 FROM public.member_stores ms WHERE ms.user_id = auth.uid() AND ms.store_id = p_store_id
  ) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED';
  END IF;

  IF p_source = 'phones' THEN
    RETURN QUERY
    SELECT (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           COALESCE(NULLIF(trim(p.name), ''), trim(p.brand || ' ' || p.model)),
           1::numeric, COALESCE(s.sale_price, 0)::numeric
    FROM public.sales s
    JOIN public.products p ON p.id = s.product_id
    WHERE s.store_id = p_store_id AND COALESCE(s.seller_id, s.created_by) = p_user_id AND p.product_type = 'celular'
      AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY s.created_at DESC;

  ELSIF p_source IN ('acc_premium', 'acc_normal') THEN
    RETURN QUERY
    SELECT x.d, a.name, SUM((item->>'qty')::numeric),
           SUM((item->>'qty')::numeric * (item->>'price')::numeric)
    FROM (
      SELECT DISTINCT ON (t.created_by, t.metadata->'cart', date_trunc('minute', t.created_at))
             (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS d,
             t.metadata->'cart' AS cart,
             COALESCE(NULLIF(t.metadata->>'seller_id', '')::uuid, t.created_by) AS seller
      FROM public.transactions t
      WHERE t.store_id = p_store_id AND t.type = 'income' AND t.category = 'acessorio'
        AND jsonb_typeof(t.metadata->'cart') = 'array'
        AND (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
      ORDER BY t.created_by, t.metadata->'cart', date_trunc('minute', t.created_at), t.created_at
    ) x
    CROSS JOIN LATERAL jsonb_array_elements(x.cart) AS item
    JOIN public.accessories a ON a.id = (item->>'id')::uuid
    WHERE x.seller = p_user_id
      AND a.is_premium = (p_source = 'acc_premium')
    GROUP BY x.d, a.name
    ORDER BY x.d DESC, a.name;

  ELSIF p_source = 'os_done' THEN
    RETURN QUERY
    SELECT (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date,
           trim(os.device_brand || ' ' || os.device_model),
           1::numeric, COALESCE(os.final_price, os.estimated_price, 0)::numeric
    FROM public.service_orders os
    WHERE os.store_id = p_store_id AND COALESCE(os.completed_by, os.technician_id) = p_user_id AND os.status = 'delivered'
      AND os.delivered_at IS NOT NULL
      AND (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY os.delivered_at DESC;

  ELSIF p_source = 'os_opened' THEN
    RETURN QUERY
    SELECT (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           trim(os.device_brand || ' ' || os.device_model),
           1::numeric, COALESCE(os.final_price, os.estimated_price, 0)::numeric
    FROM public.service_orders os
    WHERE os.store_id = p_store_id AND os.created_by = p_user_id
      AND (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY os.created_at DESC;

  ELSIF p_source = 'devices_bought' THEN
    RETURN QUERY
    SELECT (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           COALESCE(NULLIF(trim(p.name), ''), trim(p.brand || ' ' || p.model))
             || CASE WHEN p.status = 'repair' THEN ' (em reparo)' ELSE '' END,
           1::numeric, COALESCE(p.cost_price, 0)::numeric
    FROM public.products p
    WHERE p.store_id = p_store_id AND p.created_by = p_user_id AND p.product_type = 'celular'
      AND NOT EXISTS (SELECT 1 FROM public.sales sl WHERE sl.trade_in_product_id = p.id)
      AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY p.created_at DESC;
  END IF;
END;
$function$;

-- 8) reaplica o mês atual para quem foi afetado (venda com vendedor diferente de quem lançou) ---
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT s.created_by, s.seller_id, s.store_id, s.created_at,
           (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS d
    FROM public.sales s
    WHERE s.seller_id IS NOT NULL AND s.seller_id <> s.created_by
      AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date
          >= date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date
  LOOP
    PERFORM private.recalc_seller_month_commission(r.created_by, r.created_at);
    PERFORM private.recalc_seller_month_commission(r.seller_id, r.created_at);
    PERFORM private.sync_phone_goal_entries(r.created_by, r.store_id, r.d);
    PERFORM private.sync_phone_goal_entries(r.seller_id, r.store_id, r.d);
  END LOOP;
END;
$$;

COMMIT;
