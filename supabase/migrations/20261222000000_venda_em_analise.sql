-- ==============================================================================
-- Venda de celular abaixo do valor sem juros: vira PEDIDO DE APROVAÇÃO.
--
-- A vendedora preenche a venda e envia o pedido. O aparelho fica 'reserved' e a venda NÃO existe
-- (sem caixa, comissão, meta ou baixa). Dono/admin/gerente da loja aprovam (a tela cria a venda
-- no nome da vendedora) ou recusam (o aparelho volta para o estoque).
--
-- Tudo por funções (SECURITY DEFINER): ninguém escreve direto na tabela.
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.sale_approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL,
  product_id uuid NOT NULL REFERENCES public.products(id),
  requested_by uuid NOT NULL,
  offered_price numeric(12,2) NOT NULL,
  floor_price numeric(12,2) NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reason text,
  decided_by uuid,
  decided_at timestamptz,
  sale_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- um aparelho só pode ter um pedido aberto
CREATE UNIQUE INDEX IF NOT EXISTS sale_approval_one_pending_per_product
  ON public.sale_approval_requests (product_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS sale_approval_store_status ON public.sale_approval_requests (store_id, status, created_at DESC);

ALTER TABLE public.sale_approval_requests ENABLE ROW LEVEL SECURITY;

-- quem pode decidir: dono, admin ou gerente (admin vê todas as lojas; os outros, as suas)
CREATE OR REPLACE FUNCTION private.can_decide_sale_approval(p_store uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text IN ('admin', 'dono', 'gerente'))
     AND public.app_store_access(p_store);
$function$;

DROP POLICY IF EXISTS sale_approval_select ON public.sale_approval_requests;
CREATE POLICY sale_approval_select ON public.sale_approval_requests
  FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR private.can_decide_sale_approval(store_id));

-- 1) envia o pedido e reserva o aparelho ---------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_sale_approval(p_product_id uuid, p_offered_price numeric, p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_status text;
  v_floor numeric;
  v_type text;
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;

  SELECT p.store_id, p.status, COALESCE(p.sale_price, 0), COALESCE(p.product_type, 'celular')
    INTO v_store, v_status, v_floor, v_type
  FROM public.products p WHERE p.id = p_product_id FOR UPDATE;

  IF v_store IS NULL THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND';
  END IF;
  IF NOT public.app_store_access(v_store) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_type <> 'celular' THEN
    RAISE EXCEPTION 'ONLY_PHONES';
  END IF;
  IF v_status <> 'in_stock' THEN
    RAISE EXCEPTION 'PRODUCT_UNAVAILABLE: o aparelho não está mais disponível no estoque';
  END IF;
  IF COALESCE(p_offered_price, 0) <= 0 THEN
    RAISE EXCEPTION 'INVALID_PRICE';
  END IF;

  UPDATE public.products SET status = 'reserved' WHERE id = p_product_id;

  INSERT INTO public.sale_approval_requests (store_id, product_id, requested_by, offered_price, floor_price, payload)
  VALUES (v_store, p_product_id, auth.uid(), p_offered_price, v_floor, p_payload)
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

-- 2) cancela (a própria vendedora) ou recusa (quem decide): o aparelho volta para o estoque ---
CREATE OR REPLACE FUNCTION public.close_sale_approval(p_id uuid, p_reject boolean, p_reason text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r public.sale_approval_requests%ROWTYPE;
  v_mgr boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;

  SELECT * INTO r FROM public.sale_approval_requests WHERE id = p_id FOR UPDATE;
  IF r.id IS NULL THEN
    RAISE EXCEPTION 'REQUEST_NOT_FOUND';
  END IF;
  IF r.status <> 'pending' THEN
    RAISE EXCEPTION 'REQUEST_NOT_PENDING: este pedido já foi decidido';
  END IF;

  v_mgr := private.can_decide_sale_approval(r.store_id);
  IF p_reject AND NOT v_mgr THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF NOT p_reject AND NOT (v_mgr OR r.requested_by = auth.uid()) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  UPDATE public.sale_approval_requests
     SET status = CASE WHEN p_reject THEN 'rejected' ELSE 'cancelled' END,
         reason = NULLIF(trim(COALESCE(p_reason, '')), ''),
         decided_by = auth.uid(), decided_at = now()
   WHERE id = p_id;

  UPDATE public.products SET status = 'in_stock' WHERE id = r.product_id AND status = 'reserved';
END;
$function$;

-- 3) a tela criou a venda: marca o pedido como aprovado ----------------------------------------
CREATE OR REPLACE FUNCTION public.finish_sale_approval(p_id uuid, p_sale_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r public.sale_approval_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;

  SELECT * INTO r FROM public.sale_approval_requests WHERE id = p_id FOR UPDATE;
  IF r.id IS NULL THEN
    RAISE EXCEPTION 'REQUEST_NOT_FOUND';
  END IF;
  IF NOT private.can_decide_sale_approval(r.store_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF r.status <> 'pending' THEN
    RAISE EXCEPTION 'REQUEST_NOT_PENDING: este pedido já foi decidido';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sales s WHERE s.id = p_sale_id AND s.product_id = r.product_id) THEN
    RAISE EXCEPTION 'SALE_MISMATCH';
  END IF;

  UPDATE public.sale_approval_requests
     SET status = 'approved', decided_by = auth.uid(), decided_at = now(), sale_id = p_sale_id
   WHERE id = p_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.request_sale_approval(uuid, numeric, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.close_sale_approval(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finish_sale_approval(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_sale_approval(uuid, numeric, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_sale_approval(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finish_sale_approval(uuid, uuid) TO authenticated;

COMMIT;
