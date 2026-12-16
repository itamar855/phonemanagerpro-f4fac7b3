-- ==============================================================================
-- Vendas: fecha a criação de venda "aberta" e trava a comissão que o vendedor grava.
--
-- Achado na revisão de 16/12:
--  1. A política "Authenticated users can insert sales" (WITH CHECK true) sobrepunha as outras
--     (auth.uid() = created_by): qualquer usuário logado criava venda em nome de OUTRA pessoa
--     (created_by arbitrário), levando a comissão para ela.
--  2. O percentual e o valor da comissão vêm da tela: quem não é admin/gerente podia gravar a
--     comissão que quisesse direto pela API.
--
-- Correção: (1) remove a política aberta (sobram sales_insert_own, sales_insert_authenticated e
-- "Authenticated can insert sales", todas com created_by = auth.uid()); (2) gatilho que, para quem
-- não é admin/gerente, limita o percentual ao cadastrado em Equipe (user_roles) e o valor da
-- comissão a esse percentual do preço da venda (o lucro nunca passa do preço, então é teto seguro).
-- Admin, gerente e service_role (auth.uid() nulo) seguem livres. Sem mudança para o fluxo normal:
-- a tela já grava o percentual cadastrado e o valor sobre o lucro.
-- ==============================================================================

BEGIN;

DROP POLICY IF EXISTS "Authenticated users can insert sales" ON public.sales;

CREATE OR REPLACE FUNCTION private.enforce_sales_commission()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_role text;
  v_on boolean;
  v_pct numeric;
  v_allowed numeric;
BEGIN
  -- service_role / sistema (sem usuário logado) não passa por aqui
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT ur.role::text, ur.commission_on_sales, ur.commission_sales_percent
    INTO v_role, v_on, v_pct
  FROM public.user_roles ur
  WHERE ur.user_id = auth.uid()
  LIMIT 1;

  IF v_role IN ('admin', 'gerente') THEN
    RETURN NEW;
  END IF;

  -- mesma regra da tela: sem comissão de vendas = 0; sem percentual cadastrado = 10
  v_allowed := CASE WHEN COALESCE(v_on, true) = false THEN 0 ELSE COALESCE(v_pct, 10) END;

  IF COALESCE(NEW.commission_percent, 0) > v_allowed + 0.005 THEN
    RAISE EXCEPTION 'FORBIDDEN_COMMISSION_PERCENT: O percentual de comissão (%) passa do cadastrado para o seu usuário (%).',
      NEW.commission_percent, v_allowed;
  END IF;

  IF COALESCE(NEW.commission_value, 0) > (GREATEST(COALESCE(NEW.sale_price, 0), 0) * v_allowed / 100) + 0.01 THEN
    RAISE EXCEPTION 'FORBIDDEN_COMMISSION_VALUE: O valor da comissão passa do permitido para o seu usuário.';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_sales_enforce_commission ON public.sales;
CREATE TRIGGER trg_sales_enforce_commission
  BEFORE INSERT ON public.sales
  FOR EACH ROW EXECUTE FUNCTION private.enforce_sales_commission();

COMMIT;
