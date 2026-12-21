-- Venda de celular exige preço de custo (a comissão é sobre o lucro; sem custo ela sai errada).
-- Só INSERT: não impede editar vendas antigas cujo aparelho está sem custo. Peça/acessório/outro ficam de fora.
BEGIN;

CREATE OR REPLACE FUNCTION private.require_sale_cost()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_cost numeric;
  v_type text;
BEGIN
  IF NEW.product_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT p.cost_price, p.product_type INTO v_cost, v_type FROM public.products p WHERE p.id = NEW.product_id;
  IF FOUND AND COALESCE(v_type, 'celular') NOT IN ('peca', 'acessorio', 'outro') AND COALESCE(v_cost, 0) <= 0 THEN
    RAISE EXCEPTION 'CUSTO_OBRIGATORIO: o aparelho está sem preço de custo; informe o custo antes de vender' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.require_sale_cost() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sales_require_cost ON public.sales;
CREATE TRIGGER trg_sales_require_cost BEFORE INSERT ON public.sales
  FOR EACH ROW EXECUTE FUNCTION private.require_sale_cost();

COMMIT;
