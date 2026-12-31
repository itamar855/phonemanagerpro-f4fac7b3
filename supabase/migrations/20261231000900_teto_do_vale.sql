-- ==============================================================================
-- Folha de pagamento, Etapa 2b: teto do vale.
--
-- Regra decidida pelo dono (31/12/2026): o saldo de vales em aberto de uma pessoa não passa do teto
-- dela (o que o dono definiu ou, na falta, o salário base). Passou do teto, ou a pessoa não tem teto
-- cadastrado: o sistema barra e SÓ O DONO pode liberar, confirmando. A liberação fica gravada no vale.
--
-- Muda só a função create_employee_advance: ganha o parâmetro p_confirm_above_cap (padrão false).
-- Chamadas antigas continuam funcionando; só passam a ser barradas quando passam do teto.
-- Conta só vales (kind = 'vale'); prejuízo de técnico não é um adiantamento escolhido na hora.
-- ==============================================================================

BEGIN;

ALTER TABLE public.employee_advances
  ADD COLUMN IF NOT EXISTS cap_override_by uuid,          -- quem liberou acima do teto (dono)
  ADD COLUMN IF NOT EXISTS cap_at_creation numeric(12,2); -- teto que valia na hora (NULL = não tinha teto)

DROP FUNCTION IF EXISTS public.create_employee_advance(uuid, uuid, numeric, date, text, text, text, boolean, uuid);

CREATE OR REPLACE FUNCTION public.create_employee_advance(
  p_store_id uuid, p_user_id uuid, p_amount numeric, p_date date, p_method text,
  p_note text, p_receipt_url text, p_from_cash boolean, p_cash_register_id uuid DEFAULT NULL,
  p_confirm_above_cap boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_id uuid;
  v_name text;
  v_reg uuid := p_cash_register_id;
  v_regs integer;
  v_cash_entry uuid := NULL;
  v_tx uuid := NULL;
  v_owner boolean;
  v_cap numeric(12,2) := NULL;
  v_open numeric(12,2) := 0;
  v_override boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  IF NOT private.can_manage_advances(p_store_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: apenas administrador, dono ou gerente com permissão financeira';
  END IF;
  IF COALESCE(p_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT';
  END IF;
  IF p_method NOT IN ('dinheiro', 'pix', 'transferencia', 'outro') THEN
    RAISE EXCEPTION 'INVALID_METHOD';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.member_stores ms WHERE ms.user_id = p_user_id AND ms.store_id = p_store_id) THEN
    RAISE EXCEPTION 'STORE_MISMATCH: o colaborador não pertence a esta loja';
  END IF;

  -- teto do vale: o que o dono definiu ou o salário base; sem nenhum dos dois = sem teto cadastrado
  v_owner := private.is_agent_owner();
  SELECT COALESCE(pp.advance_cap, CASE WHEN pp.base_salary > 0 THEN pp.base_salary END)
    INTO v_cap
    FROM public.employee_pay_profiles pp
   WHERE pp.store_id = p_store_id AND pp.user_id = p_user_id AND pp.active
   FOR UPDATE;  -- dois vales ao mesmo tempo para a mesma pessoa não passam juntos do teto
  SELECT COALESCE(sum(a.amount - COALESCE((SELECT sum(d.amount) FROM public.employee_advance_deductions d WHERE d.advance_id = a.id), 0)), 0)
    INTO v_open
    FROM public.employee_advances a
   WHERE a.store_id = p_store_id AND a.user_id = p_user_id AND a.status = 'open' AND a.kind = 'vale';

  IF v_cap IS NULL OR v_open + p_amount > v_cap + 0.005 THEN
    IF NOT COALESCE(p_confirm_above_cap, false) THEN
      IF v_cap IS NULL THEN
        RAISE EXCEPTION 'ADVANCE_NO_CAP: esta pessoa não tem teto de vale cadastrado. Só o dono pode liberar o vale.';
      ELSIF v_owner THEN
        RAISE EXCEPTION 'ADVANCE_ABOVE_CAP: com este vale o saldo em aberto vai a R$ % e o teto é R$ %.', round(v_open + p_amount, 2), v_cap;
      ELSE
        RAISE EXCEPTION 'ADVANCE_ABOVE_CAP: este vale passa do teto da pessoa. Só o dono pode liberar o vale.';
      END IF;
    END IF;
    IF NOT v_owner THEN
      RAISE EXCEPTION 'FORBIDDEN: apenas o dono libera vale acima do teto';
    END IF;
    v_override := true;
  END IF;

  SELECT COALESCE(display_name, 'Colaborador') INTO v_name FROM public.profiles WHERE user_id = p_user_id;

  IF p_from_cash THEN
    IF p_method <> 'dinheiro' THEN
      RAISE EXCEPTION 'CASH_REQUIRES_DINHEIRO: saída do caixa só vale para dinheiro em espécie';
    END IF;
    IF v_reg IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.cash_registers WHERE id = v_reg AND store_id = p_store_id AND status = 'open') THEN
        RAISE EXCEPTION 'INVALID_CASH_REGISTER: o caixa informado não está aberto nesta loja';
      END IF;
    ELSE
      SELECT count(*) INTO v_regs FROM public.cash_registers WHERE store_id = p_store_id AND status = 'open';
      IF v_regs = 0 THEN
        RAISE EXCEPTION 'NO_OPEN_CASH_REGISTER: não há caixa aberto nesta loja para registrar a saída';
      ELSIF v_regs > 1 THEN
        RAISE EXCEPTION 'MULTIPLE_OPEN_CASH_REGISTERS: há mais de um caixa aberto; escolha qual debitar';
      END IF;
      SELECT id INTO v_reg FROM public.cash_registers WHERE store_id = p_store_id AND status = 'open' LIMIT 1;
    END IF;

    INSERT INTO public.cash_entries (cash_register_id, store_id, type, amount, description, payment_method, confirmed, created_by, receipt_url)
    VALUES (v_reg, p_store_id, 'saida', p_amount, 'Adiantamento: ' || v_name, 'dinheiro', true, auth.uid(), NULLIF(p_receipt_url, ''))
    RETURNING id INTO v_cash_entry;

    INSERT INTO public.transactions (type, category, amount, net_amount, description, store_id, created_by, status, reconciled, receipt_url, metadata)
    VALUES ('expense_pj', 'adiantamento', p_amount, p_amount, 'Adiantamento pago a ' || v_name || ' (Dinheiro)', p_store_id, auth.uid(), 'completed', true,
            NULLIF(p_receipt_url, ''), jsonb_build_object('source', 'employee_advance'))
    RETURNING id INTO v_tx;
  END IF;

  INSERT INTO public.employee_advances (store_id, user_id, amount, advance_date, method, note, receipt_url, from_cash, cash_entry_id, transaction_id, created_by,
                                        cap_override_by, cap_at_creation)
  VALUES (p_store_id, p_user_id, p_amount, COALESCE(p_date, (now() AT TIME ZONE 'America/Sao_Paulo')::date), p_method,
          NULLIF(trim(COALESCE(p_note, '')), ''), NULLIF(p_receipt_url, ''), COALESCE(p_from_cash, false), v_cash_entry, v_tx, auth.uid(),
          CASE WHEN v_override THEN auth.uid() END, v_cap)
  RETURNING id INTO v_id;

  -- liga a transação ao vale (para achar depois)
  IF v_tx IS NOT NULL THEN
    UPDATE public.transactions SET metadata = metadata || jsonb_build_object('advance_id', v_id) WHERE id = v_tx;
  END IF;

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_employee_advance(uuid, uuid, numeric, date, text, text, text, boolean, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_employee_advance(uuid, uuid, numeric, date, text, text, text, boolean, uuid, boolean) TO authenticated;

COMMIT;
