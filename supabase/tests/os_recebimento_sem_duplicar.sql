-- Teste da migration 20261216000300_os_recebimento_sem_duplicar.sql (Postgres local descartável, dados fictícios).
-- Uso: createdb os_dup_test; psql -d os_dup_test -f este_arquivo
\set ON_ERROR_STOP off
CREATE SCHEMA private;
CREATE TABLE public.cash_entries (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, cash_register_id uuid, store_id uuid, type text, amount numeric, description text, payment_method text, reference_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.transactions (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, store_id uuid, type text, amount numeric, description text, created_at timestamptz DEFAULT now());
\i supabase/migrations/20261216000300_os_recebimento_sem_duplicar.sql

CREATE FUNCTION pg_temp.ck(nome text, ok boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RAISE NOTICE '% : %', CASE WHEN ok THEN 'PASSOU' ELSE 'FALHOU' END, nome; END $$;

-- Caixa: o mesmo recebimento duas vezes seguidas
INSERT INTO cash_entries (cash_register_id, store_id, type, amount, description, payment_method, reference_id) VALUES
 ('c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','entrada',220,'OS #162 — Troca de Tela (Ana)','pix','d0000000-0000-0000-0000-000000000162'),
 ('c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','entrada',220,'OS #162 — Troca de Tela (Ana)','pix','d0000000-0000-0000-0000-000000000162');
SELECT pg_temp.ck('caixa: recebimento repetido entra só uma vez', (SELECT count(*) FROM cash_entries WHERE reference_id='d0000000-0000-0000-0000-000000000162') = 1);

-- formas de pagamento diferentes da mesma OS entram as duas
INSERT INTO cash_entries (cash_register_id, store_id, type, amount, description, payment_method, reference_id) VALUES
 ('c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','entrada',100,'OS #163 — X (Bia)','dinheiro','d0000000-0000-0000-0000-000000000163'),
 ('c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','entrada',100,'OS #163 — X (Bia)','pix','d0000000-0000-0000-0000-000000000163');
SELECT pg_temp.ck('caixa: dinheiro + pix da mesma OS entram', (SELECT count(*) FROM cash_entries WHERE reference_id='d0000000-0000-0000-0000-000000000163') = 2);

-- entrada que não é de OS não é tocada (duas vendas iguais seguidas)
INSERT INTO cash_entries (cash_register_id, store_id, type, amount, description, payment_method, reference_id) VALUES
 ('c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','entrada',50,'Venda PDV','pix','d0000000-0000-0000-0000-000000000999'),
 ('c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','entrada',50,'Venda PDV','pix','d0000000-0000-0000-0000-000000000999');
SELECT pg_temp.ck('caixa: venda comum repetida não é bloqueada', (SELECT count(*) FROM cash_entries WHERE reference_id='d0000000-0000-0000-0000-000000000999') = 2);

-- entrega de novo depois de 2 min (reabriu e entregou) entra
UPDATE cash_entries SET created_at = now() - interval '5 minutes' WHERE reference_id='d0000000-0000-0000-0000-000000000162';
INSERT INTO cash_entries (cash_register_id, store_id, type, amount, description, payment_method, reference_id) VALUES
 ('c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','entrada',220,'OS #162 — Troca de Tela (Ana)','pix','d0000000-0000-0000-0000-000000000162');
SELECT pg_temp.ck('caixa: nova entrega depois de 2 min entra', (SELECT count(*) FROM cash_entries WHERE reference_id='d0000000-0000-0000-0000-000000000162') = 2);

-- Financeiro
INSERT INTO transactions (store_id, type, amount, description) VALUES
 ('10000000-0000-0000-0000-000000000001','income',220,'OS #162 — Troca de Tela (Ana) [PIX]'),
 ('10000000-0000-0000-0000-000000000001','income',220,'OS #162 — Troca de Tela (Ana) [PIX]');
SELECT pg_temp.ck('financeiro: receita repetida entra só uma vez', (SELECT count(*) FROM transactions WHERE description LIKE 'OS #162%') = 1);
INSERT INTO transactions (store_id, type, amount, description) VALUES
 ('10000000-0000-0000-0000-000000000001','income',100,'Venda balcão'),
 ('10000000-0000-0000-0000-000000000001','income',100,'Venda balcão');
SELECT pg_temp.ck('financeiro: receita comum repetida não é bloqueada', (SELECT count(*) FROM transactions WHERE description = 'Venda balcão') = 2);
INSERT INTO transactions (store_id, type, amount, description) VALUES
 ('10000000-0000-0000-0000-000000000001','expense_pj',77,'Compra de Peça Avulsa (OS #162): Tela'),
 ('10000000-0000-0000-0000-000000000001','expense_pj',77,'Compra de Peça Avulsa (OS #162): Tela');
SELECT pg_temp.ck('financeiro: despesa não é tocada', (SELECT count(*) FROM transactions WHERE type='expense_pj') = 2);
