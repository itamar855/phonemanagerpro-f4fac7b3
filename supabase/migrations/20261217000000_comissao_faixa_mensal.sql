-- ==============================================================================
-- Comissão de vendas de celular por faixa mensal.
--
-- Regra: a faixa vale para TODAS as vendas de celular da pessoa no mês (fuso de Brasília),
-- não só as que passam do limite. Conta celulares vendidos por quem fez a venda (created_by,
-- o mesmo dono usado em settle_commissions), somando todas as lojas:
--   menos de 5 celulares  -> 0%
--   de 5 a 74             -> 10%
--   de 75 a 84            -> 12%
--   85 ou mais            -> 14%
-- Comissão da venda = (preço final - custo do aparelho) x % da faixa, mínimo 0.
-- "Sem comissão de vendas" na Equipe (commission_on_sales = false) segue valendo: 0%.
-- Comissão de técnico nas OS (35%) NÃO muda: nada aqui mexe em service_orders.
--
-- Como funciona: gatilho depois de inserir/editar/apagar venda recalcula o mês da pessoa.
-- Vendas JÁ liquidadas (commission_settlement_items) ficam congeladas.
-- Celular = produto cujo product_type não é peca/acessorio/outro (null conta como celular,
-- mesma regra do estoque). Venda de acessório no PDV é outra tabela e não entra.
--
-- Esta migração NÃO reescreve vendas antigas: o mês é recalculado na próxima venda/edição.
-- ==============================================================================

BEGIN;

-- 1) faixa pela quantidade de celulares ---------------------------------------
CREATE OR REPLACE FUNCTION private.commission_tier_percent(p_count integer)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN COALESCE(p_count, 0) >= 85 THEN 14
    WHEN COALESCE(p_count, 0) >= 75 THEN 12
    WHEN COALESCE(p_count, 0) >= 5  THEN 10
    ELSE 0
  END::numeric;
$function$;

-- 2) recalcula o mês de uma pessoa ---------------------------------------------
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
  WHERE s.created_by = p_user
    AND s.created_at >= v_start AND s.created_at < v_end
    AND COALESCE(p.product_type, 'celular') NOT IN ('peca', 'acessorio', 'outro');

  v_pct := CASE WHEN COALESCE(v_on, true) = false THEN 0 ELSE private.commission_tier_percent(v_count) END;

  UPDATE public.sales s
     SET commission_percent = v_pct,
         commission_value = GREATEST(0, round((COALESCE(s.sale_price, 0) - COALESCE(p.cost_price, 0)) * v_pct / 100, 2))
    FROM public.products p
   WHERE p.id = s.product_id
     AND s.created_by = p_user
     AND s.created_at >= v_start AND s.created_at < v_end
     AND COALESCE(p.product_type, 'celular') NOT IN ('peca', 'acessorio', 'outro')
     AND NOT EXISTS (SELECT 1 FROM public.commission_settlement_items i WHERE i.sale_id = s.id)
     AND (s.commission_percent IS DISTINCT FROM v_pct
          OR s.commission_value IS DISTINCT FROM GREATEST(0, round((COALESCE(s.sale_price, 0) - COALESCE(p.cost_price, 0)) * v_pct / 100, 2)));
END;
$function$;

-- 3) gatilho nas vendas ---------------------------------------------------------
CREATE OR REPLACE FUNCTION private.sales_recalc_commission()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  -- o próprio recálculo atualiza vendas: não deixa o gatilho se chamar de novo
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM private.recalc_seller_month_commission(OLD.created_by, OLD.created_at);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    -- no UPDATE, só recalcula de novo se mudou pessoa/mês (senão já foi feito acima)
    IF TG_OP = 'INSERT'
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR date_trunc('month', NEW.created_at AT TIME ZONE 'America/Sao_Paulo')
          IS DISTINCT FROM date_trunc('month', OLD.created_at AT TIME ZONE 'America/Sao_Paulo') THEN
      PERFORM private.recalc_seller_month_commission(NEW.created_by, NEW.created_at);
    END IF;
  END IF;
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_sales_recalc_commission_ins ON public.sales;
CREATE TRIGGER trg_sales_recalc_commission_ins
  AFTER INSERT ON public.sales
  FOR EACH ROW EXECUTE FUNCTION private.sales_recalc_commission();

DROP TRIGGER IF EXISTS trg_sales_recalc_commission_upd ON public.sales;
CREATE TRIGGER trg_sales_recalc_commission_upd
  AFTER UPDATE OF sale_price, product_id, created_at, created_by, commission_percent, commission_value ON public.sales
  FOR EACH ROW EXECUTE FUNCTION private.sales_recalc_commission();

DROP TRIGGER IF EXISTS trg_sales_recalc_commission_del ON public.sales;
CREATE TRIGGER trg_sales_recalc_commission_del
  AFTER DELETE ON public.sales
  FOR EACH ROW EXECUTE FUNCTION private.sales_recalc_commission();

-- 4) trava de comissão no INSERT: o teto passa a ser a maior faixa (14%) ---------
-- (a tela manda a faixa prevista, que pode passar do % cadastrado em Equipe; o gatilho
-- acima grava o valor certo logo depois do insert)
CREATE OR REPLACE FUNCTION private.enforce_sales_commission()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_role text;
  v_on boolean;
  v_allowed numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT ur.role::text, ur.commission_on_sales
    INTO v_role, v_on
  FROM public.user_roles ur
  WHERE ur.user_id = auth.uid()
  LIMIT 1;

  IF v_role IN ('admin', 'gerente') THEN
    RETURN NEW;
  END IF;

  v_allowed := CASE WHEN COALESCE(v_on, true) = false THEN 0 ELSE 14 END;

  IF COALESCE(NEW.commission_percent, 0) > v_allowed + 0.005 THEN
    RAISE EXCEPTION 'FORBIDDEN_COMMISSION_PERCENT: O percentual de comissão (%) passa do permitido para o seu usuário (%).',
      NEW.commission_percent, v_allowed;
  END IF;

  IF COALESCE(NEW.commission_value, 0) > (GREATEST(COALESCE(NEW.sale_price, 0), 0) * v_allowed / 100) + 0.01 THEN
    RAISE EXCEPTION 'FORBIDDEN_COMMISSION_VALUE: O valor da comissão passa do permitido para o seu usuário.';
  END IF;

  RETURN NEW;
END;
$function$;

-- 5) status do mês para a tela: quantos celulares e qual faixa ----------------------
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
  WHERE s.created_by = v_target
    AND s.created_at >= v_start AND s.created_at < v_end
    AND COALESCE(p.product_type, 'celular') NOT IN ('peca', 'acessorio', 'outro');

  RETURN jsonb_build_object(
    'phone_count', v_count,
    'percent', CASE WHEN COALESCE(v_on, true) = false THEN 0 ELSE private.commission_tier_percent(v_count) END,
    'commission_on_sales', COALESCE(v_on, true)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.commission_month_status(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_month_status(uuid, timestamptz) TO authenticated;

COMMIT;
