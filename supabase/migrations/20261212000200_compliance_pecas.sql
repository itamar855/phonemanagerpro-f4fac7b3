-- ============================================================
-- MÓDULO: Compliance de peças.
-- Regra: peça paga tem que ir para algum lugar: usada na OS de um cliente,
-- usada em reparo de aparelho da loja, guardada no estoque COM CÓDIGO, ou devolvida.
-- Não mexe no fluxo de compra: só dá código às peças em estoque e cria um relatório.
-- ============================================================

ALTER TABLE public.products ADD COLUMN IF NOT EXISTS part_code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_products_part_code ON public.products (store_id, part_code) WHERE part_code IS NOT NULL;

-- contador de código por loja (PC-0001, PC-0002...)
CREATE TABLE IF NOT EXISTS public.part_code_counters (
  store_id UUID PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  last_n INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE public.part_code_counters ENABLE ROW LEVEL SECURITY;  -- sem policy: só a função (definer) mexe
REVOKE ALL ON TABLE public.part_code_counters FROM PUBLIC, anon, authenticated;

-- Peça que vai para o estoque ganha código. Peça usada direto na OS (nasce vendida) não precisa.
CREATE OR REPLACE FUNCTION public.assign_part_code() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  IF NEW.product_type = 'peca' AND NEW.status = 'in_stock' AND NEW.part_code IS NULL AND NEW.store_id IS NOT NULL THEN
    INSERT INTO public.part_code_counters (store_id, last_n) VALUES (NEW.store_id, 1)
    ON CONFLICT (store_id) DO UPDATE SET last_n = public.part_code_counters.last_n + 1
    RETURNING last_n INTO n;
    NEW.part_code := 'PC-' || lpad(n::text, 4, '0');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assign_part_code() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_assign_part_code ON public.products;
CREATE TRIGGER trg_assign_part_code BEFORE INSERT OR UPDATE OF status, product_type ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.assign_part_code();

-- Relatório: para onde foi cada peça comprada. Só gestor da loja (admin/gerente/dono).
-- destination: estoque | os | reparo | devolvida | sem_destino (vendida/baixada sem OS nem reparo)
CREATE OR REPLACE FUNCTION public.part_compliance(p_store UUID, p_from DATE DEFAULT NULL)
RETURNS TABLE (
  product_id UUID, part_code TEXT, name TEXT, cost_price NUMERIC, supplier_name TEXT,
  bought_at TIMESTAMPTZ, bought_by UUID, status TEXT, destination TEXT,
  service_order_id UUID, technician_id UUID, used_at TIMESTAMPTZ, days_idle INTEGER
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.part_code, p.name, p.cost_price, p.supplier_name, p.created_at, p.created_by, p.status,
         CASE WHEN p.status = 'returned' THEN 'devolvida'
              WHEN soi.service_order_id IS NOT NULL THEN 'os'
              WHEN pri.part_product_id IS NOT NULL THEN 'reparo'
              WHEN p.status = 'in_stock' THEN 'estoque'
              ELSE 'sem_destino' END,
         soi.service_order_id, os.technician_id,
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
$$;
REVOKE ALL ON FUNCTION public.part_compliance(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.part_compliance(UUID, DATE) TO authenticated;

-- Peças já em estoque ganham código (uma vez). Em ordem de entrada.
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM public.products WHERE product_type = 'peca' AND status = 'in_stock' AND part_code IS NULL ORDER BY created_at LOOP
    UPDATE public.products SET status = status WHERE id = r.id;
  END LOOP;
END $$;
