-- ==============================================================================
-- OS: trava contra recebimento duplicado.
--
-- Caso de 16/12: a OS #162 foi entregue e o recebimento (PIX R$ 220) entrou 2 vezes no Caixa e no
-- Financeiro, com 0,5 s de diferença (duas chamadas de "entregar" ao mesmo tempo: duplo toque ou duas
-- abas). Antes de lançar, a tela confere se já existe lançamento, mas a conferência e o lançamento são
-- passos separados, então duas chamadas simultâneas passam juntas. Já tinha acontecido nas OS #117,
-- #106 e #100.
--
-- Regra no banco (vale para qualquer tela): o lançamento de recebimento de OS idêntico a outro feito
-- há menos de 2 minutos é ignorado em silêncio (o segundo não entra). Um lock por lançamento faz a
-- segunda chamada esperar a primeira terminar, então a checagem enxerga o que a primeira gravou.
--  - Caixa: entrada com reference_id da OS, descrição "OS #..." , mesmo caixa, forma e valor
--  - Financeiro: receita "OS #...", mesma loja, descrição e valor
-- Reabrir a OS apaga/estorna os lançamentos, e uma nova entrega depois de 2 min entra normalmente.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION private.skip_duplicate_os_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_dup boolean;
BEGIN
  IF COALESCE(NEW.description, '') NOT LIKE 'OS #%' OR COALESCE(NEW.amount, 0) <= 0 THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'cash_entries' THEN
    IF NEW.type IS DISTINCT FROM 'entrada' OR NEW.reference_id IS NULL THEN
      RETURN NEW;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('os-cash|' || NEW.reference_id::text || '|' || COALESCE(NEW.payment_method, '') || '|' || NEW.amount::text, 0));
    SELECT EXISTS (
      SELECT 1 FROM public.cash_entries c
      WHERE c.type = 'entrada'
        AND c.reference_id = NEW.reference_id
        AND c.cash_register_id IS NOT DISTINCT FROM NEW.cash_register_id
        AND c.payment_method IS NOT DISTINCT FROM NEW.payment_method
        AND c.amount = NEW.amount
        AND c.description IS NOT DISTINCT FROM NEW.description
        AND c.created_at > now() - interval '2 minutes'
    ) INTO v_dup;
  ELSE
    IF NEW.type IS DISTINCT FROM 'income' THEN
      RETURN NEW;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('os-tx|' || COALESCE(NEW.store_id::text, '') || '|' || NEW.description || '|' || NEW.amount::text, 0));
    SELECT EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.type = 'income'
        AND t.store_id IS NOT DISTINCT FROM NEW.store_id
        AND t.description = NEW.description
        AND t.amount = NEW.amount
        AND t.created_at > now() - interval '2 minutes'
    ) INTO v_dup;
  END IF;

  IF v_dup THEN
    RETURN NULL; -- já lançado há instantes: ignora o repetido
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_cash_entries_skip_duplicate_os ON public.cash_entries;
CREATE TRIGGER trg_cash_entries_skip_duplicate_os
  BEFORE INSERT ON public.cash_entries
  FOR EACH ROW EXECUTE FUNCTION private.skip_duplicate_os_payment();

DROP TRIGGER IF EXISTS trg_transactions_skip_duplicate_os ON public.transactions;
CREATE TRIGGER trg_transactions_skip_duplicate_os
  BEFORE INSERT ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION private.skip_duplicate_os_payment();

COMMIT;
