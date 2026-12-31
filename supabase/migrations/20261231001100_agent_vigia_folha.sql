-- ==============================================================================
-- Vigia do Agente: regras da folha de pagamento (Etapa 5 do plano "Folha de pagamento e vales").
-- SÓ LEITURA: as regras só devolvem linhas; quem grava os achados é private.audit_run (já existente).
-- Só o dono do agente vê os achados (a trava continua em audit_findings), então salário não vaza.
--
-- Regras novas:
--   salario_sem_pagamento   (média) salário do mês passou do dia de pagar (+ tolerância) e não foi pago
--   vale_parado             (baixa) vale em aberto há muitos dias sem nenhum desconto recente
--   vale_maior_que_salario  (média) saldo de vale maior que o salário base da pessoa
--   desconto_nao_bate       (alta)  desconto do vale que não bate com o saldo, ou pagamento sem despesa
--
-- Como entra: a função atual private.audit_collect() vira private.audit_collect_base() (sem mudar uma
-- linha) e uma nova audit_collect() devolve a base mais as regras da folha.
-- Só olha competências a partir de audit_start_date (padrão 01/01/2027), para não acusar dezembro.
-- ==============================================================================

BEGIN;

INSERT INTO public.audit_settings (key, label, unit, value_num, value_date) VALUES
  ('salary_late_days',     'Salário atrasado após o dia de pagar há mais de', 'dias', 2,  NULL),
  ('advance_stalled_days', 'Vale em aberto sem desconto há mais de',          'dias', 45, NULL)
ON CONFLICT (key) DO NOTHING;

-- 1) a função atual passa a se chamar audit_collect_base (mesmo corpo, mesmas permissões) ------------
DO $r$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'private' AND p.proname = 'audit_collect')
     AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'private' AND p.proname = 'audit_collect_base') THEN
    ALTER FUNCTION private.audit_collect() RENAME TO audit_collect_base;
  END IF;
END
$r$;

-- 2) as regras da folha ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.audit_collect_payroll()
 RETURNS TABLE (check_key text, severity text, store_id uuid, ref_type text, ref_id uuid, title text, detail jsonb)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_start date := COALESCE((SELECT value_date FROM public.audit_settings WHERE key = 'audit_start_date'), DATE '2027-01-01');
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_month date := date_trunc('month', (now() AT TIME ZONE 'America/Sao_Paulo'))::date;
  v_late int := COALESCE(private.audit_num('salary_late_days'), 2);
  v_stalled int := COALESCE(private.audit_num('advance_stalled_days'), 45);
BEGIN
  -- Salário do mês sem pagamento, depois do dia de pagar + tolerância (média).
  -- Dia de pagar = o cadastrado, ou dia 5 quando não tem. Olha o mês atual e os 2 anteriores, nunca antes do início da auditoria.
  RETURN QUERY
  SELECT 'salario_sem_pagamento'::text, 'media'::text, pp.store_id, ('salario_' || to_char(m.competence, 'YYYY-MM'))::text, pp.user_id,
         format('Salário de %s (%s) ainda não foi pago; venceu em %s', COALESCE(pr.display_name, 'Pessoa'), to_char(m.competence, 'MM/YYYY'),
                to_char(m.due, 'DD/MM')),
         jsonb_build_object('competencia', m.competence, 'vencimento', m.due, 'pessoa', pr.display_name)
    FROM public.employee_pay_profiles pp
    CROSS JOIN LATERAL (
      SELECT g.competence::date AS competence,
             (g.competence::date + (LEAST(COALESCE(pp.pay_day, 5), EXTRACT(day FROM (g.competence + INTERVAL '1 month - 1 day'))::int) - 1))::date AS due
        FROM generate_series(v_month - INTERVAL '2 months', v_month, INTERVAL '1 month') AS g(competence)
    ) m
    LEFT JOIN public.profiles pr ON pr.user_id = pp.user_id
   WHERE pp.active AND COALESCE(pp.base_salary, 0) > 0
     AND m.competence >= date_trunc('month', v_start)::date
     AND v_today > m.due + v_late
     AND NOT EXISTS (SELECT 1 FROM public.salary_payments sp
                      WHERE sp.store_id = pp.store_id AND sp.user_id = pp.user_id AND sp.competence = m.competence AND sp.status = 'paid');

  -- Vale em aberto, parado: o mais antigo com saldo tem mais de N dias e nenhum desconto recente (baixa).
  RETURN QUERY
  SELECT 'vale_parado'::text, 'baixa'::text, x.store_id, 'vale_pessoa'::text, x.user_id,
         format('%s tem R$ %s de vale em aberto há %s dias, sem nenhum desconto', COALESCE(pr.display_name, 'Pessoa'),
                to_char(x.open_balance, 'FM999G990D00'), (v_today - x.oldest)),
         jsonb_build_object('saldo', x.open_balance, 'mais_antigo', x.oldest, 'pessoa', pr.display_name)
    FROM (
      SELECT a.store_id, a.user_id,
             sum(b.bal) AS open_balance,
             min(a.advance_date) AS oldest,
             max(COALESCE(b.last_ded, a.advance_date)) AS last_move
        FROM public.employee_advances a
        CROSS JOIN LATERAL (
          SELECT a.amount - COALESCE(sum(d.amount), 0) AS bal,
                 (max(d.created_at AT TIME ZONE 'America/Sao_Paulo'))::date AS last_ded
            FROM public.employee_advance_deductions d WHERE d.advance_id = a.id
        ) b
       WHERE a.status = 'open' AND a.kind = 'vale' AND b.bal > 0.005
       GROUP BY a.store_id, a.user_id
    ) x
    LEFT JOIN public.profiles pr ON pr.user_id = x.user_id
   WHERE x.open_balance > 0.005 AND v_today - x.last_move > v_stalled;

  -- Vale maior que o salário base: o salário do mês não cobre (média).
  RETURN QUERY
  SELECT 'vale_maior_que_salario'::text, 'media'::text, x.store_id, 'vale_salario'::text, x.user_id,
         format('%s deve R$ %s de vale, mais que o salário base de R$ %s', COALESCE(pr.display_name, 'Pessoa'),
                to_char(x.open_balance, 'FM999G990D00'), to_char(pp.base_salary, 'FM999G990D00')),
         jsonb_build_object('saldo', x.open_balance, 'salario', pp.base_salary, 'pessoa', pr.display_name)
    FROM (
      SELECT a.store_id, a.user_id, sum(a.amount - COALESCE((SELECT sum(d.amount) FROM public.employee_advance_deductions d WHERE d.advance_id = a.id), 0)) AS open_balance
        FROM public.employee_advances a
       WHERE a.status = 'open' AND a.kind = 'vale'
       GROUP BY a.store_id, a.user_id
    ) x
    JOIN public.employee_pay_profiles pp ON pp.store_id = x.store_id AND pp.user_id = x.user_id AND pp.active AND COALESCE(pp.base_salary, 0) > 0
    LEFT JOIN public.profiles pr ON pr.user_id = x.user_id
   WHERE x.open_balance > pp.base_salary + 0.005;

  -- Desconto que não bate (alta): (a) salário pago cujo desconto difere da soma das baixas de vale ligadas a ele;
  -- (b) vale com mais baixas do que o valor; (c) salário pago com líquido sem despesa, ou despesa de valor diferente.
  RETURN QUERY
  SELECT 'desconto_nao_bate'::text, 'alta'::text, sp.store_id, 'salario_desconto'::text, sp.id,
         format('Salário de %s (%s): desconto de vale R$ %s, mas as baixas ligadas somam R$ %s', COALESCE(pr.display_name, 'Pessoa'),
                to_char(sp.competence, 'MM/YYYY'), to_char(sp.advance_discount, 'FM999G990D00'), to_char(COALESCE(s.total, 0), 'FM999G990D00')),
         jsonb_build_object('desconto', sp.advance_discount, 'baixas', COALESCE(s.total, 0), 'pagamento', sp.id)
    FROM public.salary_payments sp
    LEFT JOIN LATERAL (SELECT sum(d.amount) AS total FROM public.employee_advance_deductions d WHERE d.salary_payment_id = sp.id) s ON true
    LEFT JOIN public.profiles pr ON pr.user_id = sp.user_id
   WHERE sp.status = 'paid' AND abs(sp.advance_discount - COALESCE(s.total, 0)) > 0.005;

  RETURN QUERY
  SELECT 'desconto_nao_bate'::text, 'alta'::text, a.store_id, 'vale_excedido'::text, a.id,
         format('Vale de R$ %s de %s tem R$ %s em baixas (mais do que o valor)', to_char(a.amount, 'FM999G990D00'), COALESCE(pr.display_name, 'Pessoa'),
                to_char(s.total, 'FM999G990D00')),
         jsonb_build_object('vale', a.amount, 'baixas', s.total, 'pessoa', pr.display_name)
    FROM public.employee_advances a
    JOIN LATERAL (SELECT sum(d.amount) AS total FROM public.employee_advance_deductions d WHERE d.advance_id = a.id) s ON true
    LEFT JOIN public.profiles pr ON pr.user_id = a.user_id
   WHERE s.total > a.amount + 0.005;

  RETURN QUERY
  SELECT 'desconto_nao_bate'::text, 'alta'::text, sp.store_id, 'salario_despesa'::text, sp.id,
         format('Salário de %s (%s): líquido R$ %s sem a despesa correspondente no Financeiro', COALESCE(pr.display_name, 'Pessoa'),
                to_char(sp.competence, 'MM/YYYY'), to_char(sp.net_amount, 'FM999G990D00')),
         jsonb_build_object('liquido', sp.net_amount, 'despesa', t.amount, 'pagamento', sp.id)
    FROM public.salary_payments sp
    LEFT JOIN public.transactions t ON t.id = sp.transaction_id
    LEFT JOIN public.profiles pr ON pr.user_id = sp.user_id
   WHERE sp.status = 'paid' AND sp.net_amount > 0 AND (t.id IS NULL OR abs(t.amount - sp.net_amount) > 0.005);
END;
$function$;

-- 3) a coleta passa a juntar a base e a folha -------------------------------------------------------
CREATE OR REPLACE FUNCTION private.audit_collect()
 RETURNS TABLE (check_key text, severity text, store_id uuid, ref_type text, ref_id uuid, title text, detail jsonb)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  RETURN QUERY SELECT * FROM private.audit_collect_base();
  RETURN QUERY SELECT * FROM private.audit_collect_payroll();
END;
$function$;

REVOKE ALL ON FUNCTION private.audit_collect(), private.audit_collect_base(), private.audit_collect_payroll() FROM PUBLIC, anon, authenticated;

COMMIT;
