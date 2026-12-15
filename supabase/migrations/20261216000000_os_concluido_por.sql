-- ==============================================================================
-- OS: registra QUEM CONCLUIU o serviço (completed_by), além de quem abriu/lançou.
--
-- Quem lançou o aparelho continua em technician_id (responsável) e created_by (quem abriu).
-- Ao marcar "Pronto", a tela pergunta quem fez o serviço e grava em completed_by.
-- Metas, ranking, conformidade de peças e comissão passam a contar por
-- COALESCE(completed_by, technician_id): OS antigas, sem completed_by, seguem iguais.
-- Sem backfill. Sem mudança de políticas (RLS); só a trava de colunas e 4 funções.
-- ==============================================================================

BEGIN;

ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS completed_by uuid;
COMMENT ON COLUMN public.service_orders.completed_by IS 'Quem concluiu o serviço (escolhido ao marcar Pronto). Vazio = vale technician_id.';

CREATE OR REPLACE FUNCTION private.enforce_service_orders_invariants()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    -- =========================================================================
    -- RAMO 1: INSERT (Nunca referencia OLD)
    -- =========================================================================
    IF TG_OP = 'INSERT' THEN
        IF NEW.technician_id IS NOT NULL THEN
            IF auth.uid() IS NOT NULL THEN
                -- Técnico também pode atribuir técnico na criação da OS
                IF NOT EXISTS (
                    SELECT 1 FROM public.user_roles ur
                    WHERE ur.user_id = auth.uid()
                      AND ur.role::text IN ('admin', 'gerente', 'tecnico')
                ) THEN
                    RAISE EXCEPTION 'FORBIDDEN_INSERT_TECHNICIAN_ASSIGNMENT: Apenas admin, gerente ou técnico podem atribuir técnico na criação da OS.';
                END IF;
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM public.member_stores ms
                WHERE ms.user_id = NEW.technician_id AND ms.store_id = NEW.store_id
            ) THEN
                RAISE EXCEPTION 'FORBIDDEN_TECHNICIAN_TARGET: O técnico atribuído não possui membership na loja da OS.';
            END IF;
        END IF;

    -- =========================================================================
    -- RAMO 2: UPDATE
    -- =========================================================================
    ELSIF TG_OP = 'UPDATE' THEN
        -- 1. Campos imutáveis para qualquer operador (inclusive service_role)
        IF NEW.id IS DISTINCT FROM OLD.id THEN
            RAISE EXCEPTION 'IMMUTABLE_FIELD_MODIFIED: O identificador id da OS não pode ser alterado.';
        END IF;

        IF NEW.order_number IS DISTINCT FROM OLD.order_number THEN
            RAISE EXCEPTION 'IMMUTABLE_FIELD_MODIFIED: O número da OS (order_number) não pode ser alterado.';
        END IF;

        IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'IMMUTABLE_FIELD_MODIFIED: O registro created_at da OS não pode ser alterado.';
        END IF;

        IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
            RAISE EXCEPTION 'IMMUTABLE_FIELD_MODIFIED: O autor da OS (created_by) não pode ser alterado.';
        END IF;

        -- 2. Tratamento explícito de papéis para operadores humanos autenticados
        IF auth.uid() IS NOT NULL THEN
            IF EXISTS (
                SELECT 1 FROM public.user_roles ur
                WHERE ur.user_id = auth.uid()
                  AND ur.role::text IN ('admin', 'gerente')
            ) THEN
                NULL;
            ELSIF EXISTS (
                SELECT 1 FROM public.user_roles ur
                WHERE ur.user_id = auth.uid()
                  AND ur.role::text = 'tecnico'
            ) THEN
                -- Técnico: colunas técnicas + pagamentos/valor final/comprovante + técnico
                IF (to_jsonb(NEW) - ARRAY[
                    'status', 'completed_at', 'delivered_at', 'exit_checklist',
                    'warranty_end_date', 'updated_at',
                    'payment_cash', 'payment_card', 'payment_pix', 'payment_other',
                    'payment_notes', 'final_price', 'receipt_url', 'technician_id', 'completed_by',
                    'service_performed', 'services_performed', 'discount_amount'
                ]) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY[
                    'status', 'completed_at', 'delivered_at', 'exit_checklist',
                    'warranty_end_date', 'updated_at',
                    'payment_cash', 'payment_card', 'payment_pix', 'payment_other',
                    'payment_notes', 'final_price', 'receipt_url', 'technician_id', 'completed_by',
                    'service_performed', 'services_performed', 'discount_amount'
                ]) THEN
                    RAISE EXCEPTION 'FORBIDDEN_TECHNICIAN_COLUMN_UPDATE: Técnicos só podem atualizar colunas operacionais técnicas autorizadas.';
                END IF;
            ELSIF EXISTS (
                SELECT 1 FROM public.user_roles ur
                WHERE ur.user_id = auth.uid()
                  AND ur.role::text = 'vendedor'
            ) THEN
                -- Vendedor: pagamentos, valor final e comprovante
                IF (to_jsonb(NEW) - ARRAY[
                    'updated_at',
                    'payment_cash', 'payment_card', 'payment_pix', 'payment_other',
                    'payment_notes', 'final_price', 'receipt_url',
                    'service_performed', 'services_performed', 'discount_amount'
                ]) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY[
                    'updated_at',
                    'payment_cash', 'payment_card', 'payment_pix', 'payment_other',
                    'payment_notes', 'final_price', 'receipt_url',
                    'service_performed', 'services_performed', 'discount_amount'
                ]) THEN
                    RAISE EXCEPTION 'FORBIDDEN_VENDEDOR_COLUMN_UPDATE: Vendedores só podem atualizar colunas financeiras (pagamentos, valor final e comprovante).';
                END IF;
            ELSE
                RAISE EXCEPTION 'FORBIDDEN_ROLE_UPDATE: Papel não autorizado a atualizar ordens de serviço.';
            END IF;

            -- 3. Transferência de Loja (Autorizações do operador humano)
            IF NEW.store_id IS DISTINCT FROM OLD.store_id THEN
                IF NOT EXISTS (
                    SELECT 1 FROM public.user_roles ur
                    WHERE ur.user_id = auth.uid()
                      AND ur.role::text IN ('admin', 'gerente')
                ) THEN
                    RAISE EXCEPTION 'FORBIDDEN_STORE_TRANSFER: Apenas admin ou gerente podem transferir OS entre lojas.';
                END IF;

                IF NOT EXISTS (
                    SELECT 1 FROM public.member_stores ms
                    WHERE ms.user_id = auth.uid() AND ms.store_id = OLD.store_id
                ) THEN
                    RAISE EXCEPTION 'FORBIDDEN_STORE_TRANSFER: O operador não possui membership na loja de origem (OLD.store_id).';
                END IF;

                IF NOT EXISTS (
                    SELECT 1 FROM public.member_stores ms
                    WHERE ms.user_id = auth.uid() AND ms.store_id = NEW.store_id
                ) THEN
                    RAISE EXCEPTION 'FORBIDDEN_STORE_TRANSFER: O operador não possui membership na loja de destino (NEW.store_id).';
                END IF;
            END IF;

            -- 4. Reatribuição de Técnico
            -- Técnico pode transferir a OS que é dele (OLD.technician_id = auth.uid())
            IF NEW.technician_id IS DISTINCT FROM OLD.technician_id THEN
                IF NOT EXISTS (
                    SELECT 1 FROM public.user_roles ur
                    WHERE ur.user_id = auth.uid()
                      AND ur.role::text IN ('admin', 'gerente')
                ) AND NOT (
                    OLD.technician_id = auth.uid()
                    AND EXISTS (
                        SELECT 1 FROM public.user_roles ur
                        WHERE ur.user_id = auth.uid()
                          AND ur.role::text = 'tecnico'
                    )
                ) THEN
                    RAISE EXCEPTION 'FORBIDDEN_TECHNICIAN_REASSIGNMENT: Apenas admin, gerente ou o técnico atual da OS podem alterar atribuição de técnico.';
                END IF;
            END IF;
        END IF;

        -- 5. Invariante Estrutural de Peças Vinculadas em Transferência de Loja (inclusive service_role)
        IF NEW.store_id IS DISTINCT FROM OLD.store_id THEN
            IF EXISTS (
                SELECT 1
                FROM public.service_order_items soi
                JOIN public.products p ON p.id = soi.product_id
                WHERE soi.service_order_id = OLD.id
                  AND p.store_id IS DISTINCT FROM NEW.store_id
            ) THEN
                RAISE EXCEPTION
                  'FORBIDDEN_STORE_TRANSFER_ITEM_MISMATCH: A OS possui peças vinculadas que não pertencem à loja de destino.';
            END IF;
        END IF;

        -- 5b. Quem concluiu o serviço (completed_by) precisa ser membro da loja da OS
        IF NEW.completed_by IS NOT NULL
           AND (NEW.completed_by IS DISTINCT FROM OLD.completed_by OR NEW.store_id IS DISTINCT FROM OLD.store_id) THEN
            IF NOT EXISTS (
                SELECT 1 FROM public.member_stores ms
                WHERE ms.user_id = NEW.completed_by AND ms.store_id = NEW.store_id
            ) THEN
                RAISE EXCEPTION 'FORBIDDEN_COMPLETED_BY_TARGET: Quem concluiu o serviço não possui membership na loja da OS.';
            END IF;
        END IF;

        -- 6. Revalidar pertinência do técnico se store_id ou technician_id mudou (inclusive service_role)
        IF (NEW.store_id IS DISTINCT FROM OLD.store_id) OR (NEW.technician_id IS DISTINCT FROM OLD.technician_id) THEN
            IF NEW.technician_id IS NOT NULL THEN
                IF NOT EXISTS (
                    SELECT 1 FROM public.member_stores ms
                    WHERE ms.user_id = NEW.technician_id AND ms.store_id = NEW.store_id
                ) THEN
                    RAISE EXCEPTION 'FORBIDDEN_TECHNICIAN_TARGET: O técnico atribuído não possui membership na loja da OS.';
                END IF;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$function$
;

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
  SELECT s.created_by,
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
$function$
;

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
    WHERE s.store_id = p_store_id AND s.created_by = p_user_id AND p.product_type = 'celular'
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
$function$
;

CREATE OR REPLACE FUNCTION public.part_compliance(p_store uuid, p_from date DEFAULT NULL::date)
 RETURNS TABLE(product_id uuid, part_code text, name text, cost_price numeric, supplier_name text, bought_at timestamp with time zone, bought_by uuid, status text, destination text, service_order_id uuid, technician_id uuid, used_at timestamp with time zone, days_idle integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.id, p.part_code, p.name, p.cost_price, p.supplier_name, p.created_at, p.created_by, p.status,
         CASE WHEN p.status = 'returned' THEN 'devolvida'
              WHEN soi.service_order_id IS NOT NULL THEN 'os'
              WHEN pri.part_product_id IS NOT NULL THEN 'reparo'
              WHEN p.status = 'in_stock' THEN 'estoque'
              ELSE 'sem_destino' END,
         soi.service_order_id, COALESCE(os.completed_by, os.technician_id),
         COALESCE(soi.created_at, pri.created_at),
         CASE WHEN p.status = 'in_stock' AND soi.service_order_id IS NULL AND pri.part_product_id IS NULL
              THEN GREATEST(0, (now() AT TIME ZONE 'America/Sao_Paulo')::date - (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date) END
  FROM public.products p
  LEFT JOIN LATERAL (SELECT i.service_order_id, i.created_at FROM public.service_order_items i WHERE i.product_id = p.id ORDER BY i.created_at DESC LIMIT 1) soi ON true
  LEFT JOIN public.service_orders os ON os.id = soi.service_order_id
  LEFT JOIN LATERAL (SELECT r.part_product_id, r.created_at FROM public.product_repair_items r WHERE r.part_product_id = p.id ORDER BY r.created_at DESC LIMIT 1) pri ON true
  WHERE p.store_id = p_store AND p.product_type = 'peca'
    AND public.goal_is_manager(p_store)
    AND (p_from IS NULL OR p.created_at >= p_from OR p.status = 'in_stock')
  ORDER BY p.created_at DESC;
$function$
;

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

        SELECT s.id, s.store_id, s.created_by, s.sale_price, s.discount,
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

        IF v_sale_rec.created_by != v_user_id THEN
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
$function$
;

COMMIT;
