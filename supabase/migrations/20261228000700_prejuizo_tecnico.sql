-- ==============================================================================
-- Prejuízo causado pelo técnico: dividido 50% técnico / 50% loja, lançado na OS.
--
-- A parte do técnico vira um DÉBITO no mesmo saldo dos adiantamentos (vale): aparece no aviso do Liquidar e é
-- descontado do jeito de sempre (o gestor informa quanto descontar; o resto continua em aberto).
-- A parte da loja é só registro (a loja absorve): nada é lançado no financeiro por aqui.
-- Só admin/dono/gerente com permissão financeira lança ou cancela (mesma regra dos adiantamentos).
-- Tudo por função (SECURITY DEFINER): ninguém escreve direto nas tabelas.
-- ==============================================================================

BEGIN;

ALTER TABLE public.employee_advances
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'vale' CHECK (kind IN ('vale', 'prejuizo')),
  ADD COLUMN IF NOT EXISTS loss_id uuid;

CREATE TABLE IF NOT EXISTS public.technician_losses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL,
  service_order_id uuid NOT NULL,
  user_id uuid NOT NULL,                       -- técnico que arca com a parte dele
  total_amount numeric(12,2) NOT NULL CHECK (total_amount > 0),
  tech_percent numeric(5,2) NOT NULL DEFAULT 50 CHECK (tech_percent >= 0 AND tech_percent <= 100),
  tech_amount numeric(12,2) NOT NULL CHECK (tech_amount >= 0),
  store_amount numeric(12,2) NOT NULL CHECK (store_amount >= 0),
  description text NOT NULL,
  advance_id uuid,                             -- o débito do técnico no saldo de adiantamentos
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (tech_amount + store_amount = total_amount)
);
CREATE INDEX IF NOT EXISTS technician_losses_os ON public.technician_losses (service_order_id);
CREATE INDEX IF NOT EXISTS technician_losses_user ON public.technician_losses (user_id, created_at DESC);
ALTER TABLE public.technician_losses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS technician_losses_select ON public.technician_losses;
CREATE POLICY technician_losses_select ON public.technician_losses
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR private.can_manage_advances(store_id));
REVOKE ALL ON TABLE public.technician_losses FROM anon, authenticated;
GRANT SELECT ON TABLE public.technician_losses TO authenticated;

-- 1) lança o prejuízo numa OS ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_technician_loss(
  p_service_order_id uuid, p_user_id uuid, p_total numeric, p_description text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_os record;
  v_tech numeric(12,2);
  v_store numeric(12,2);
  v_loss uuid;
  v_adv uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  SELECT os.id, os.store_id, os.order_number INTO v_os FROM public.service_orders os WHERE os.id = p_service_order_id;
  IF v_os.id IS NULL THEN RAISE EXCEPTION 'OS_NOT_FOUND'; END IF;
  IF NOT private.can_manage_advances(v_os.store_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: apenas administrador, dono ou gerente com permissão financeira';
  END IF;
  IF COALESCE(p_total, 0) <= 0 THEN RAISE EXCEPTION 'INVALID_AMOUNT: informe o valor do prejuízo'; END IF;
  IF COALESCE(btrim(p_description), '') = '' THEN RAISE EXCEPTION 'DESCRIPTION_REQUIRED: descreva o que aconteceu'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.member_stores ms WHERE ms.user_id = p_user_id AND ms.store_id = v_os.store_id) THEN
    RAISE EXCEPTION 'STORE_MISMATCH: o técnico não pertence a esta loja';
  END IF;

  -- 50% do técnico (arredonda para centavos); a loja fica com o resto, então a soma sempre fecha
  v_tech := round(p_total * 50 / 100, 2);
  v_store := p_total - v_tech;

  v_loss := gen_random_uuid();
  INSERT INTO public.employee_advances (store_id, user_id, amount, method, note, from_cash, kind, loss_id, created_by)
  VALUES (v_os.store_id, p_user_id, v_tech, 'outro',
          'Prejuízo na OS #' || v_os.order_number || ' (50% do técnico): ' || btrim(p_description),
          false, 'prejuizo', v_loss, auth.uid())
  RETURNING id INTO v_adv;

  INSERT INTO public.technician_losses (id, store_id, service_order_id, user_id, total_amount, tech_percent, tech_amount, store_amount, description, advance_id, created_by)
  VALUES (v_loss, v_os.store_id, p_service_order_id, p_user_id, p_total, 50, v_tech, v_store, btrim(p_description), v_adv, auth.uid());

  RETURN v_loss;
END;
$function$;

-- 2) cancela (só enquanto nada foi descontado do técnico) --------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_technician_loss(p_loss_id uuid, p_reason text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  l public.technician_losses%ROWTYPE;
  a public.employee_advances%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  SELECT * INTO l FROM public.technician_losses WHERE id = p_loss_id;
  IF l.id IS NULL THEN RAISE EXCEPTION 'LOSS_NOT_FOUND'; END IF;
  IF NOT private.can_manage_advances(l.store_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO a FROM public.employee_advances WHERE id = l.advance_id FOR UPDATE;
  IF a.id IS NULL OR a.status <> 'open' THEN RAISE EXCEPTION 'LOSS_ALREADY_CANCELLED: este prejuízo já foi cancelado'; END IF;
  IF EXISTS (SELECT 1 FROM public.employee_advance_deductions d WHERE d.advance_id = a.id) THEN
    RAISE EXCEPTION 'LOSS_ALREADY_DEDUCTED: parte do valor já foi descontada do técnico; não dá para cancelar';
  END IF;
  UPDATE public.employee_advances
     SET status = 'cancelled', cancel_reason = COALESCE(NULLIF(btrim(p_reason), ''), 'Prejuízo cancelado'), cancelled_at = now()
   WHERE id = a.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.register_technician_loss(uuid, uuid, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_technician_loss(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_technician_loss(uuid, uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_technician_loss(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
