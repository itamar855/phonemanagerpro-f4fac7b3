-- ==============================================================================
-- Adiantamentos (vales) dos colaboradores.
--
-- O dono lança quanto a pessoa pegou, com comprovante. O saldo em aberto aparece na hora de
-- pagar a comissão. Se o dinheiro saiu do Caixa, o lançamento registra a saída no Caixa aberto
-- (e a despesa em Transações), igual à liquidação de comissão. Sem essa marca, é só controle
-- (nada entra no financeiro).
--
-- Tudo por funções (SECURITY DEFINER): ninguém escreve direto nas tabelas.
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.employee_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL,
  user_id uuid NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  advance_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date),
  method text NOT NULL DEFAULT 'dinheiro' CHECK (method IN ('dinheiro', 'pix', 'transferencia', 'outro')),
  note text,
  receipt_url text,
  from_cash boolean NOT NULL DEFAULT false,
  cash_entry_id uuid,
  transaction_id uuid,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'cancelled')),
  cancel_reason text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
CREATE INDEX IF NOT EXISTS employee_advances_user ON public.employee_advances (user_id, status);
CREATE INDEX IF NOT EXISTS employee_advances_store ON public.employee_advances (store_id, created_at DESC);

-- descontos/devoluções: abatem o saldo do adiantamento
CREATE TABLE IF NOT EXISTS public.employee_advance_deductions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advance_id uuid NOT NULL REFERENCES public.employee_advances(id),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  settlement_id uuid,
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS employee_advance_deductions_adv ON public.employee_advance_deductions (advance_id);

ALTER TABLE public.employee_advances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_advance_deductions ENABLE ROW LEVEL SECURITY;

-- quem gerencia: admin, dono, ou gerente com permissão financeira (mesma regra da liquidação)
CREATE OR REPLACE FUNCTION private.can_manage_advances(p_store uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = auth.uid()
          AND (ur.role::text IN ('admin', 'dono')
               OR (ur.role::text = 'gerente' AND (ur.permissions->>'gerenciar_financeiro')::boolean IS TRUE))
     )
     AND public.app_store_access(p_store);
$function$;

DROP POLICY IF EXISTS employee_advances_select ON public.employee_advances;
CREATE POLICY employee_advances_select ON public.employee_advances
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR private.can_manage_advances(store_id));

DROP POLICY IF EXISTS employee_advance_deductions_select ON public.employee_advance_deductions;
CREATE POLICY employee_advance_deductions_select ON public.employee_advance_deductions
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.employee_advances a
     WHERE a.id = advance_id AND (a.user_id = auth.uid() OR private.can_manage_advances(a.store_id))
  ));

-- 1) lança o adiantamento --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_employee_advance(
  p_store_id uuid, p_user_id uuid, p_amount numeric, p_date date, p_method text,
  p_note text, p_receipt_url text, p_from_cash boolean, p_cash_register_id uuid DEFAULT NULL)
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

  INSERT INTO public.employee_advances (store_id, user_id, amount, advance_date, method, note, receipt_url, from_cash, cash_entry_id, transaction_id, created_by)
  VALUES (p_store_id, p_user_id, p_amount, COALESCE(p_date, (now() AT TIME ZONE 'America/Sao_Paulo')::date), p_method,
          NULLIF(trim(COALESCE(p_note, '')), ''), NULLIF(p_receipt_url, ''), COALESCE(p_from_cash, false), v_cash_entry, v_tx, auth.uid())
  RETURNING id INTO v_id;

  -- liga a transação ao vale (para achar depois)
  IF v_tx IS NOT NULL THEN
    UPDATE public.transactions SET metadata = metadata || jsonb_build_object('advance_id', v_id) WHERE id = v_tx;
  END IF;

  RETURN v_id;
END;
$function$;

-- 2) abate o saldo (descontou no pagamento, devolveu em dinheiro, etc.) -------------------------
CREATE OR REPLACE FUNCTION public.add_advance_deduction(p_advance_id uuid, p_amount numeric, p_note text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  a public.employee_advances%ROWTYPE;
  v_left numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  SELECT * INTO a FROM public.employee_advances WHERE id = p_advance_id FOR UPDATE;
  IF a.id IS NULL THEN
    RAISE EXCEPTION 'ADVANCE_NOT_FOUND';
  END IF;
  IF NOT private.can_manage_advances(a.store_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF a.status <> 'open' THEN
    RAISE EXCEPTION 'ADVANCE_CANCELLED: este adiantamento foi cancelado';
  END IF;
  IF COALESCE(p_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT';
  END IF;
  v_left := a.amount - COALESCE((SELECT sum(d.amount) FROM public.employee_advance_deductions d WHERE d.advance_id = a.id), 0);
  IF p_amount > v_left + 0.005 THEN
    RAISE EXCEPTION 'AMOUNT_ABOVE_BALANCE: o valor passa do saldo em aberto (R$ %)', v_left;
  END IF;

  INSERT INTO public.employee_advance_deductions (advance_id, amount, note, created_by)
  VALUES (a.id, p_amount, NULLIF(trim(COALESCE(p_note, '')), ''), auth.uid());
END;
$function$;

-- 3) cancela (lançamento errado). Se saiu do caixa, o estorno é feito pelo Caixa -----------------
CREATE OR REPLACE FUNCTION public.cancel_employee_advance(p_advance_id uuid, p_reason text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  a public.employee_advances%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  SELECT * INTO a FROM public.employee_advances WHERE id = p_advance_id FOR UPDATE;
  IF a.id IS NULL THEN
    RAISE EXCEPTION 'ADVANCE_NOT_FOUND';
  END IF;
  IF NOT private.can_manage_advances(a.store_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF a.status <> 'open' THEN
    RAISE EXCEPTION 'ADVANCE_CANCELLED: já cancelado';
  END IF;
  IF a.from_cash THEN
    RAISE EXCEPTION 'CASH_LINKED: este adiantamento saiu do Caixa; o estorno precisa ser feito pelo Caixa e pelas Transações';
  END IF;
  IF EXISTS (SELECT 1 FROM public.employee_advance_deductions d WHERE d.advance_id = a.id) THEN
    RAISE EXCEPTION 'HAS_DEDUCTIONS: já houve desconto neste adiantamento';
  END IF;

  UPDATE public.employee_advances
     SET status = 'cancelled', cancel_reason = NULLIF(trim(COALESCE(p_reason, '')), ''), cancelled_at = now()
   WHERE id = a.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_employee_advance(uuid, uuid, numeric, date, text, text, text, boolean, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.add_advance_deduction(uuid, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_employee_advance(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_employee_advance(uuid, uuid, numeric, date, text, text, text, boolean, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_advance_deduction(uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_employee_advance(uuid, text) TO authenticated;

COMMIT;
