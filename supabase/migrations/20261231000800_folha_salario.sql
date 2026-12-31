-- ==============================================================================
-- Folha de pagamento, Etapa 1 (banco): salário base por pessoa e pagamento de salário
-- com desconto de vale. Veja o plano "Folha de pagamento e vales" no cofre.
--
-- Regras já decididas pelo dono (31/12/2026):
--   * Só o DONO paga, anula e vê salário. Trava por USUÁRIO (private.is_agent_owner()), não por cargo.
--   * O salário sai da CONTA BANCÁRIA (nunca do Caixa) e vira despesa categoria 'salario'.
--   * O vale em aberto é descontado do salário; o que faltar sai da comissão (já existe).
--   * Um salário por pessoa por mês (competência). Pagar de novo exige anular o anterior.
--   * Anular devolve o saldo do vale e remove a despesa.
--
-- Tudo por funções (SECURITY DEFINER): ninguém escreve direto nas tabelas.
-- NÃO mexe em create_employee_advance (teto do vale entra na Etapa 2, junto com a tela).
-- ==============================================================================

BEGIN;

-- 1) Cadastro de pagamento por pessoa ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_pay_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL,
  user_id uuid NOT NULL,
  base_salary numeric(12,2) CHECK (base_salary IS NULL OR base_salary >= 0),   -- NULL = só comissão
  advance_cap numeric(12,2) CHECK (advance_cap IS NULL OR advance_cap >= 0),   -- NULL = usa o salário base
  pay_day smallint CHECK (pay_day IS NULL OR pay_day BETWEEN 1 AND 31),
  active boolean NOT NULL DEFAULT true,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, user_id)
);

-- 2) Pagamentos de salário -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.salary_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL,
  user_id uuid NOT NULL,
  competence date NOT NULL CHECK (EXTRACT(day FROM competence) = 1),           -- 1º dia do mês pago
  gross_amount numeric(12,2) NOT NULL CHECK (gross_amount > 0),
  advance_discount numeric(12,2) NOT NULL DEFAULT 0 CHECK (advance_discount >= 0),
  net_amount numeric(12,2) NOT NULL CHECK (net_amount >= 0),
  payment_method text NOT NULL CHECK (payment_method IN ('pix', 'transferencia')),
  source_account_id uuid NOT NULL,
  receipt_url text,
  notes text,
  transaction_id uuid,
  status text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'cancelled')),
  paid_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text,
  CONSTRAINT salary_payments_net_ok CHECK (advance_discount <= gross_amount AND net_amount = gross_amount - advance_discount)
);
-- só um pagamento "pago" por pessoa, loja e mês
CREATE UNIQUE INDEX IF NOT EXISTS salary_payments_one_paid_per_month
  ON public.salary_payments (store_id, user_id, competence) WHERE status = 'paid';
CREATE INDEX IF NOT EXISTS salary_payments_user ON public.salary_payments (user_id, competence DESC);

-- 3) O desconto do vale pode vir de uma liquidação de comissão OU de um pagamento de salário ----
ALTER TABLE public.employee_advance_deductions
  ADD COLUMN IF NOT EXISTS salary_payment_id uuid REFERENCES public.salary_payments(id);
ALTER TABLE public.employee_advance_deductions DROP CONSTRAINT IF EXISTS employee_advance_deductions_one_source;
ALTER TABLE public.employee_advance_deductions
  ADD CONSTRAINT employee_advance_deductions_one_source CHECK (num_nonnulls(settlement_id, salary_payment_id) <= 1);
CREATE INDEX IF NOT EXISTS employee_advance_deductions_salary ON public.employee_advance_deductions (salary_payment_id)
  WHERE salary_payment_id IS NOT NULL;

-- 4) Segurança: só o dono lê o cadastro; a pessoa vê só os próprios pagamentos; ninguém grava direto
ALTER TABLE public.employee_pay_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salary_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.employee_pay_profiles FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.salary_payments FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.employee_pay_profiles FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.salary_payments FROM authenticated;

DROP POLICY IF EXISTS employee_pay_profiles_select ON public.employee_pay_profiles;
CREATE POLICY employee_pay_profiles_select ON public.employee_pay_profiles
  FOR SELECT TO authenticated
  USING (private.is_agent_owner());

DROP POLICY IF EXISTS salary_payments_select ON public.salary_payments;
CREATE POLICY salary_payments_select ON public.salary_payments
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR private.is_agent_owner());

-- 5) Desconto do vale no salário (irmã de private.apply_advance_discount, que serve à comissão) ----
CREATE OR REPLACE FUNCTION private.apply_advance_discount_salary(p_store uuid, p_user uuid, p_amount numeric, p_salary uuid, p_caller uuid)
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
      INSERT INTO public.employee_advance_deductions (advance_id, amount, salary_payment_id, note, created_by)
      VALUES (v_adv.id, v_take, p_salary, 'Descontado no pagamento de salário', p_caller);
      v_left := v_left - v_take;
    END IF;
  END LOOP;
  IF v_left > 0 THEN
    RAISE EXCEPTION 'ADVANCE_DISCOUNT_EXCEEDS_BALANCE: O desconto (R$ %) é maior que o saldo de adiantamento em aberto (R$ %)', p_amount, v_total;
  END IF;
END $f$;
REVOKE ALL ON FUNCTION private.apply_advance_discount_salary(uuid, uuid, numeric, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 6) Cadastra ou atualiza o salário base de uma pessoa (só o dono) -----------------------------
CREATE OR REPLACE FUNCTION public.set_employee_pay_profile(
  p_store_id uuid, p_user_id uuid, p_base_salary numeric, p_advance_cap numeric, p_pay_day integer, p_active boolean DEFAULT true)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  IF NOT private.is_agent_owner() THEN
    RAISE EXCEPTION 'FORBIDDEN: apenas o dono cadastra salário';
  END IF;
  IF p_store_id IS NULL OR p_user_id IS NULL THEN RAISE EXCEPTION 'INVALID_ARGUMENTS: loja e pessoa são obrigatórias'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.member_stores WHERE user_id = auth.uid() AND store_id = p_store_id) THEN
    RAISE EXCEPTION 'STORE_MISMATCH: você não tem vínculo com esta loja';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.member_stores WHERE user_id = p_user_id AND store_id = p_store_id) THEN
    RAISE EXCEPTION 'STORE_MISMATCH: a pessoa não pertence a esta loja';
  END IF;
  IF p_base_salary IS NOT NULL AND p_base_salary < 0 THEN RAISE EXCEPTION 'INVALID_AMOUNT: salário negativo'; END IF;
  IF p_advance_cap IS NOT NULL AND p_advance_cap < 0 THEN RAISE EXCEPTION 'INVALID_AMOUNT: teto negativo'; END IF;
  IF p_pay_day IS NOT NULL AND p_pay_day NOT BETWEEN 1 AND 31 THEN RAISE EXCEPTION 'INVALID_PAY_DAY: dia entre 1 e 31'; END IF;

  INSERT INTO public.employee_pay_profiles (store_id, user_id, base_salary, advance_cap, pay_day, active, updated_by)
  VALUES (p_store_id, p_user_id, round(p_base_salary, 2), round(p_advance_cap, 2), p_pay_day, COALESCE(p_active, true), auth.uid())
  ON CONFLICT (store_id, user_id) DO UPDATE
     SET base_salary = EXCLUDED.base_salary, advance_cap = EXCLUDED.advance_cap, pay_day = EXCLUDED.pay_day,
         active = EXCLUDED.active, updated_by = auth.uid(), updated_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

-- 7) Paga o salário do mês, com desconto de vale (só o dono) ------------------------------------
CREATE OR REPLACE FUNCTION public.pay_salary(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_store uuid := (p_payload->>'store_id')::uuid;
  v_user uuid := (p_payload->>'user_id')::uuid;
  v_comp date;
  v_method text := p_payload->>'payment_method';
  v_account uuid := (p_payload->>'source_account_id')::uuid;
  v_receipt text := NULLIF(p_payload->>'receipt_url', '');
  v_notes text := NULLIF(trim(COALESCE(p_payload->>'notes', '')), '');
  v_prof public.employee_pay_profiles%ROWTYPE;
  v_gross numeric(12,2);
  v_disc numeric(12,2);
  v_net numeric(12,2);
  v_pay uuid;
  v_tx uuid := NULL;
  v_name text := 'Colaborador';
BEGIN
  IF v_caller IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED: Sessão inválida'; END IF;
  IF NOT private.is_agent_owner() THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: apenas o dono paga salário';
  END IF;
  IF v_store IS NULL OR v_user IS NULL OR NULLIF(p_payload->>'competence', '') IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENTS: store_id, user_id e competence são obrigatórios';
  END IF;
  v_comp := date_trunc('month', (p_payload->>'competence')::date)::date;

  IF v_method NOT IN ('pix', 'transferencia') THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_METHOD: salário é pago por pix ou transferência, saindo da conta bancária';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.member_stores WHERE user_id = v_caller AND store_id = v_store) THEN
    RAISE EXCEPTION 'STORE_MISMATCH: você não tem vínculo com a loja indicada';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.member_stores WHERE user_id = v_user AND store_id = v_store) THEN
    RAISE EXCEPTION 'STORE_MISMATCH: a pessoa não pertence à loja indicada';
  END IF;
  IF v_account IS NULL THEN RAISE EXCEPTION 'SOURCE_ACCOUNT_REQUIRED: informe a conta bancária de origem'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.store_bank_accounts WHERE id = v_account AND store_id = v_store AND COALESCE(is_cashbox, false) = false) THEN
    RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: conta bancária não pertence à loja (o salário não sai do Caixa)';
  END IF;

  -- trava o cadastro da pessoa para dois pagamentos simultâneos não passarem juntos
  SELECT * INTO v_prof FROM public.employee_pay_profiles WHERE store_id = v_store AND user_id = v_user FOR UPDATE;
  IF v_prof.id IS NULL OR NOT v_prof.active THEN
    RAISE EXCEPTION 'PAY_PROFILE_MISSING: a pessoa não tem salário cadastrado (ou está inativa)';
  END IF;

  IF EXISTS (SELECT 1 FROM public.salary_payments WHERE store_id = v_store AND user_id = v_user AND competence = v_comp AND status = 'paid') THEN
    RAISE EXCEPTION 'SALARY_ALREADY_PAID: o salário de % já foi pago; anule o pagamento antes de pagar de novo', to_char(v_comp, 'MM/YYYY');
  END IF;

  v_gross := round(COALESCE(NULLIF(p_payload->>'amount', '')::numeric, v_prof.base_salary), 2);
  IF v_gross IS NULL OR v_gross <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT: sem salário base cadastrado; informe o valor do pagamento';
  END IF;

  v_disc := round(COALESCE(NULLIF(p_payload->>'advance_discount', '')::numeric, 0), 2);
  IF v_disc < 0 THEN RAISE EXCEPTION 'INVALID_ADVANCE_DISCOUNT: o desconto de vale não pode ser negativo'; END IF;
  IF v_disc > v_gross THEN RAISE EXCEPTION 'ADVANCE_DISCOUNT_TOO_HIGH: o desconto de vale não pode passar do salário'; END IF;
  v_net := v_gross - v_disc;

  SELECT COALESCE(display_name, 'Colaborador') INTO v_name FROM public.profiles WHERE user_id = v_user;

  INSERT INTO public.salary_payments (store_id, user_id, competence, gross_amount, advance_discount, net_amount,
                                      payment_method, source_account_id, receipt_url, notes, created_by)
  VALUES (v_store, v_user, v_comp, v_gross, v_disc, v_net, v_method, v_account, v_receipt, v_notes, v_caller)
  RETURNING id INTO v_pay;

  IF v_disc > 0 THEN
    PERFORM private.apply_advance_discount_salary(v_store, v_user, v_disc, v_pay, v_caller);
  END IF;

  -- o que realmente sai da conta é o líquido (o vale já saiu antes, quando foi lançado)
  IF v_net > 0 THEN
    INSERT INTO public.transactions (type, category, amount, net_amount, description, store_id, created_by, status,
                                     reconciled, receipt_url, source_account_id, metadata)
    VALUES ('expense_pj', 'salario', v_net, v_net,
            'Salário de ' || v_name || ' (' || to_char(v_comp, 'MM/YYYY') || ', ' || upper(v_method) || ')',
            v_store, v_caller, 'completed', true, v_receipt, v_account,
            jsonb_build_object('source', 'salary_payment', 'salary_payment_id', v_pay))
    RETURNING id INTO v_tx;
    UPDATE public.salary_payments SET transaction_id = v_tx WHERE id = v_pay;
  END IF;

  RETURN jsonb_build_object('success', true, 'salary_payment_id', v_pay, 'user_name', v_name,
    'competence', v_comp, 'gross_amount', v_gross, 'advance_discount', v_disc, 'net_amount', v_net,
    'transaction_id', v_tx, 'payment_method', v_method);
END;
$function$;

-- 8) Anula um pagamento de salário (só o dono): devolve o saldo do vale e remove a despesa ------
CREATE OR REPLACE FUNCTION public.cancel_salary_payment(p_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_pay public.salary_payments%ROWTYPE;
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_released integer := 0;
BEGIN
  IF v_caller IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED: Sessão inválida'; END IF;
  IF NOT private.is_agent_owner() THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: apenas o dono anula pagamento de salário';
  END IF;
  IF v_reason = '' THEN RAISE EXCEPTION 'REASON_REQUIRED: informe o motivo da anulação'; END IF;

  SELECT * INTO v_pay FROM public.salary_payments WHERE id = p_id FOR UPDATE;
  IF v_pay.id IS NULL THEN RAISE EXCEPTION 'PAYMENT_NOT_FOUND: pagamento não encontrado'; END IF;
  IF v_pay.status = 'cancelled' THEN RAISE EXCEPTION 'PAYMENT_ALREADY_CANCELLED: este pagamento já foi anulado'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.member_stores WHERE user_id = v_caller AND store_id = v_pay.store_id) THEN
    RAISE EXCEPTION 'STORE_MISMATCH: você não tem vínculo com a loja deste pagamento';
  END IF;

  DELETE FROM public.employee_advance_deductions WHERE salary_payment_id = v_pay.id;
  GET DIAGNOSTICS v_released = ROW_COUNT;

  UPDATE public.salary_payments
     SET status = 'cancelled', cancelled_at = now(), cancelled_by = v_caller, cancel_reason = v_reason, transaction_id = NULL
   WHERE id = v_pay.id;

  IF v_pay.transaction_id IS NOT NULL THEN
    DELETE FROM public.transactions WHERE id = v_pay.transaction_id;
  END IF;

  RETURN jsonb_build_object('success', true, 'salary_payment_id', v_pay.id,
    'advance_returned', v_pay.advance_discount, 'deductions_released', v_released);
END;
$function$;

REVOKE ALL ON FUNCTION public.set_employee_pay_profile(uuid, uuid, numeric, numeric, integer, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pay_salary(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_salary_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_employee_pay_profile(uuid, uuid, numeric, numeric, integer, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pay_salary(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_salary_payment(uuid, text) TO authenticated;

COMMIT;
