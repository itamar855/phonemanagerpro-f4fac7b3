-- ==============================================================================
-- Solicitação de Pedidos: a equipe registra a mercadoria que o cliente procurou e a loja não tinha.
-- A lista serve de base para a hora de comprar (agrupada por produto) e para avisar o cliente quando chegar.
--
-- Regras de acesso:
--  - ler / alterar: quem é da loja do pedido (public.app_store_access; admin vê todas)
--  - criar: só em nome de si mesmo (created_by = auth.uid()) e na própria loja
--  - apagar: quem registrou ou admin/gerente
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.order_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid(),
  item text NOT NULL CHECK (char_length(btrim(item)) BETWEEN 2 AND 200),
  category text NOT NULL DEFAULT 'outro' CHECK (category IN ('aparelho', 'acessorio', 'peca', 'outro')),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 999),
  customer_name text CHECK (customer_name IS NULL OR char_length(customer_name) <= 120),
  customer_phone text CHECK (customer_phone IS NULL OR char_length(customer_phone) <= 30),
  notify_customer boolean NOT NULL DEFAULT true,
  notes text CHECK (notes IS NULL OR char_length(notes) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ordered', 'arrived', 'notified', 'cancelled')),
  status_changed_at timestamptz,
  status_changed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS order_requests_store_status_idx ON public.order_requests (store_id, status, created_at DESC);

CREATE OR REPLACE FUNCTION private.order_requests_touch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'FORBIDDEN: quem registrou o pedido não pode ser trocado.';
  END IF;
  NEW.updated_at := now();
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.status_changed_at := now();
    NEW.status_changed_by := auth.uid();
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_order_requests_touch ON public.order_requests;
CREATE TRIGGER trg_order_requests_touch
  BEFORE UPDATE ON public.order_requests
  FOR EACH ROW EXECUTE FUNCTION private.order_requests_touch();

ALTER TABLE public.order_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS order_requests_select ON public.order_requests;
CREATE POLICY order_requests_select ON public.order_requests FOR SELECT TO authenticated
  USING (public.app_store_access(store_id));

DROP POLICY IF EXISTS order_requests_insert ON public.order_requests;
CREATE POLICY order_requests_insert ON public.order_requests FOR INSERT TO authenticated
  WITH CHECK (created_by = (SELECT auth.uid()) AND public.app_store_access(store_id));

DROP POLICY IF EXISTS order_requests_update ON public.order_requests;
CREATE POLICY order_requests_update ON public.order_requests FOR UPDATE TO authenticated
  USING (public.app_store_access(store_id))
  WITH CHECK (public.app_store_access(store_id));

DROP POLICY IF EXISTS order_requests_delete ON public.order_requests;
CREATE POLICY order_requests_delete ON public.order_requests FOR DELETE TO authenticated
  USING (
    public.app_store_access(store_id)
    AND (
      created_by = (SELECT auth.uid())
      OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role::text IN ('admin', 'gerente'))
    )
  );

REVOKE ALL ON public.order_requests FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_requests TO authenticated, service_role;

COMMIT;
