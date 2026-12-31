-- ==============================================================================
-- Folha de pagamento: devolução de vale em dinheiro volta ao Caixa.
--
-- Hoje "Abater" só baixa o saldo do vale; se a pessoa devolve o dinheiro na mão, o Caixa não sabe.
-- Esta função faz as duas coisas juntas, na mesma transação: baixa o saldo do vale E registra a
-- entrada em dinheiro no Caixa aberto (com a receita em Transações, como o Suprimento do Caixa).
-- O vale que saiu do Caixa faz o caminho inverso: saída ao lançar, entrada ao devolver.
--
-- Não muda "Abater" (add_advance_deduction), que continua só baixando o saldo sem mexer em dinheiro.
-- ==============================================================================

BEGIN;

ALTER TABLE public.employee_advance_deductions
  ADD COLUMN IF NOT EXISTS cash_entry_id uuid,    -- entrada no Caixa da devolução em dinheiro
  ADD COLUMN IF NOT EXISTS transaction_id uuid;   -- receita registrada em Transações

CREATE OR REPLACE FUNCTION public.return_advance_cash(
  p_advance_id uuid, p_amount numeric, p_note text DEFAULT NULL, p_cash_register_id uuid DEFAULT NULL)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  a public.employee_advances%ROWTYPE;
  v_left numeric;
  v_name text;
  v_reg uuid := p_cash_register_id;
  v_regs integer;
  v_entry uuid;
  v_tx uuid;
  v_ded uuid;
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  SELECT * INTO a FROM public.employee_advances WHERE id = p_advance_id FOR UPDATE;
  IF a.id IS NULL THEN
    RAISE EXCEPTION 'ADVANCE_NOT_FOUND';
  END IF;
  IF NOT private.can_manage_advances(a.store_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: apenas administrador, dono ou gerente com permissão financeira';
  END IF;
  IF a.status <> 'open' THEN
    RAISE EXCEPTION 'ADVANCE_CANCELLED: este adiantamento foi cancelado';
  END IF;
  IF COALESCE(p_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT';
  END IF;
  p_amount := round(p_amount, 2);
  v_left := a.amount - COALESCE((SELECT sum(d.amount) FROM public.employee_advance_deductions d WHERE d.advance_id = a.id), 0);
  IF p_amount > v_left + 0.005 THEN
    RAISE EXCEPTION 'AMOUNT_ABOVE_BALANCE: o valor passa do saldo em aberto (R$ %)', v_left;
  END IF;

  IF v_reg IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.cash_registers WHERE id = v_reg AND store_id = a.store_id AND status = 'open') THEN
      RAISE EXCEPTION 'INVALID_CASH_REGISTER: o caixa informado não está aberto nesta loja';
    END IF;
  ELSE
    SELECT count(*) INTO v_regs FROM public.cash_registers WHERE store_id = a.store_id AND status = 'open';
    IF v_regs = 0 THEN
      RAISE EXCEPTION 'NO_OPEN_CASH_REGISTER: não há caixa aberto nesta loja para registrar a entrada';
    ELSIF v_regs > 1 THEN
      RAISE EXCEPTION 'MULTIPLE_OPEN_CASH_REGISTERS: há mais de um caixa aberto; escolha qual usar';
    END IF;
    SELECT id INTO v_reg FROM public.cash_registers WHERE store_id = a.store_id AND status = 'open' LIMIT 1;
  END IF;

  SELECT COALESCE(display_name, 'Colaborador') INTO v_name FROM public.profiles WHERE user_id = a.user_id;

  INSERT INTO public.cash_entries (cash_register_id, store_id, type, amount, description, payment_method, confirmed, created_by)
  VALUES (v_reg, a.store_id, 'entrada', p_amount, 'Devolução de adiantamento: ' || v_name, 'dinheiro', true, auth.uid())
  RETURNING id INTO v_entry;

  INSERT INTO public.transactions (type, category, amount, net_amount, description, store_id, created_by, status, reconciled, metadata)
  VALUES ('income', 'devolucao_vale', p_amount, p_amount, 'Devolução de adiantamento por ' || v_name || ' (Dinheiro)', a.store_id, auth.uid(), 'completed', true,
          jsonb_build_object('source', 'employee_advance_return', 'advance_id', a.id))
  RETURNING id INTO v_tx;

  INSERT INTO public.employee_advance_deductions (advance_id, amount, note, created_by, cash_entry_id, transaction_id)
  VALUES (a.id, p_amount, COALESCE(v_note, 'Devolvido em dinheiro'), auth.uid(), v_entry, v_tx)
  RETURNING id INTO v_ded;

  RETURN v_ded;
END;
$function$;

REVOKE ALL ON FUNCTION public.return_advance_cash(uuid, numeric, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.return_advance_cash(uuid, numeric, text, uuid) TO authenticated;

COMMIT;
