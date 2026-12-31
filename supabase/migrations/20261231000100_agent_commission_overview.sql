-- ==============================================================================
-- Agente: painel "Comissão por pessoa" (SÓ LEITURA, só o dono do agente).
--
-- Para cada pessoa da loja no período: quanto tem a receber (vendas e OS que o banco aceitaria
-- liquidar agora), quanto "falta lançar" (OS entregue sem recebimento confirmado no Caixa, que
-- bloqueia a liquidação), quanto já foi pago no período e quanto de vale está em aberto.
--
-- As regras espelham `settle_commissions` (mesma conta que o banco usa para pagar): venda com
-- comissão > 0 ainda não liquidada; OS entregue, com técnico que tem comissão de serviço, sem
-- "[COMISSAO_ANULADA", lucro > 0 e recebimento confirmado no Caixa.
--
-- Não escreve nada. Quem não é o dono do agente recebe erro.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.agent_commission_overview(p_store uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  IF NOT private.is_agent_owner() THEN
    RAISE EXCEPTION 'AGENT_OWNER_ONLY: Recurso exclusivo do dono do agente' USING ERRCODE = '42501';
  END IF;
  IF NOT public.app_store_access(p_store) THEN
    RAISE EXCEPTION 'STORE_ACCESS_DENIED: Sem acesso à loja' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN
    RAISE EXCEPTION 'INVALID_PERIOD: Período inválido';
  END IF;

  WITH sale_pend AS (
    SELECT COALESCE(s.seller_id, s.created_by) AS uid,
           count(*) AS n, COALESCE(sum(s.commission_value), 0) AS total
      FROM public.sales s
     WHERE s.store_id = p_store
       AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
       AND COALESCE(s.commission_value, 0) > 0
       AND NOT EXISTS (SELECT 1 FROM public.commission_settlement_items i WHERE i.sale_id = s.id)
     GROUP BY 1
  ),
  os_base AS (
    SELECT os.id, os.order_number, COALESCE(os.completed_by, os.technician_id) AS uid,
           COALESCE(os.final_price, os.estimated_price, 0) AS gross,
           COALESCE((SELECT sum(it.unit_cost * COALESCE(it.quantity, 1)) FROM public.service_order_items it WHERE it.service_order_id = os.id), 0) AS parts,
           (SELECT max(h.created_at) FROM public.service_order_history h
             WHERE h.service_order_id = os.id AND h.old_status = 'delivered' AND h.new_status <> 'delivered') AS reopen_at,
           os.delivered_at, os.store_id
      FROM public.service_orders os
     WHERE os.store_id = p_store
       AND os.status = 'delivered'
       AND os.delivered_at IS NOT NULL
       AND (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
       AND COALESCE(os.completed_by, os.technician_id) IS NOT NULL
       AND COALESCE(os.internal_notes, '') NOT ILIKE '%[COMISSAO_ANULADA%'
       AND NOT EXISTS (SELECT 1 FROM public.commission_settlement_items i WHERE i.service_order_id = os.id)
  ),
  os_calc AS (
    SELECT b.*,
           ur.commission_services_percent AS pct,
           (b.gross - b.parts) AS profit,
           (SELECT count(*) FILTER (WHERE ce.confirmed IS TRUE) FROM public.cash_entries ce
             WHERE ce.type = 'entrada' AND (b.reopen_at IS NULL OR ce.created_at > b.reopen_at)
               AND (ce.reference_id = b.id
                    OR (ce.reference_id IS NULL AND (ce.store_id IS NULL OR ce.store_id = b.store_id)
                        AND COALESCE(ce.description, '') NOT LIKE 'PDV:%' AND COALESCE(ce.description, '') NOT LIKE 'Venda:%'
                        AND ce.description ~* ('\mOS\s*#?\s*' || b.order_number || '\M'))))  AS confirmed_n,
           (SELECT count(*) FILTER (WHERE COALESCE(ce.confirmed, false) IS FALSE) FROM public.cash_entries ce
             WHERE ce.type = 'entrada' AND (b.reopen_at IS NULL OR ce.created_at > b.reopen_at)
               AND (ce.reference_id = b.id
                    OR (ce.reference_id IS NULL AND (ce.store_id IS NULL OR ce.store_id = b.store_id)
                        AND COALESCE(ce.description, '') NOT LIKE 'PDV:%' AND COALESCE(ce.description, '') NOT LIKE 'Venda:%'
                        AND ce.description ~* ('\mOS\s*#?\s*' || b.order_number || '\M'))))  AS unconfirmed_n
      FROM os_base b
      JOIN public.user_roles ur ON ur.user_id = b.uid
     WHERE ur.commission_on_services IS TRUE AND COALESCE(ur.commission_services_percent, 0) > 0
       AND b.gross > 0 AND (b.gross - b.parts) > 0
  ),
  os_split AS (
    SELECT uid, order_number, round((profit * pct) / 100.0, 2) AS comm,
           (COALESCE(unconfirmed_n, 0) > 0
            OR (COALESCE(confirmed_n, 0) = 0 AND delivered_at >= '2026-11-01 00:00:00+00'::timestamptz)) AS blocked
      FROM os_calc
  ),
  os_pend AS (
    SELECT uid,
           count(*) FILTER (WHERE NOT blocked) AS n, COALESCE(sum(comm) FILTER (WHERE NOT blocked), 0) AS total,
           count(*) FILTER (WHERE blocked) AS blocked_n, COALESCE(sum(comm) FILTER (WHERE blocked), 0) AS blocked_total
      FROM os_split GROUP BY 1
  ),
  paid AS (
    SELECT cs.user_id AS uid, COALESCE(sum(cs.total_amount), 0) AS paid_total, COALESCE(sum(cs.advance_discount), 0) AS discounted
      FROM public.commission_settlements cs
     WHERE cs.store_id = p_store AND cs.status = 'paid'
       AND (cs.paid_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
     GROUP BY 1
  ),
  vale AS (
    SELECT a.user_id AS uid,
           COALESCE(sum(a.amount - COALESCE((SELECT sum(d.amount) FROM public.employee_advance_deductions d WHERE d.advance_id = a.id), 0)), 0) AS balance
      FROM public.employee_advances a
     WHERE a.store_id = p_store AND a.status = 'open'
     GROUP BY 1
  ),
  people AS (
    SELECT uid FROM sale_pend UNION SELECT uid FROM os_pend UNION SELECT uid FROM paid UNION SELECT uid FROM vale
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'user_id', pe.uid,
           'name', COALESCE(pr.display_name, 'Usuário'),
           'sales_pending', COALESCE(sp.total, 0), 'sales_pending_count', COALESCE(sp.n, 0),
           'os_pending', COALESCE(op.total, 0), 'os_pending_count', COALESCE(op.n, 0),
           'os_blocked', COALESCE(op.blocked_total, 0), 'os_blocked_count', COALESCE(op.blocked_n, 0),
           'paid_total', COALESCE(pd.paid_total, 0), 'advance_discounted', COALESCE(pd.discounted, 0),
           'advance_balance', COALESCE(v.balance, 0)
         ) ORDER BY COALESCE(pr.display_name, 'Usuário')), '[]'::jsonb)
    INTO v_result
    FROM people pe
    LEFT JOIN public.profiles pr ON pr.user_id = pe.uid
    LEFT JOIN sale_pend sp ON sp.uid = pe.uid
    LEFT JOIN os_pend op ON op.uid = pe.uid
    LEFT JOIN paid pd ON pd.uid = pe.uid
    LEFT JOIN vale v ON v.uid = pe.uid;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.agent_commission_overview(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agent_commission_overview(uuid, date, date) TO authenticated;

COMMIT;
