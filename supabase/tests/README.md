# Bateria da comissão (banco local descartável)

Scripts com dados fictícios para conferir o relatório de comissão (`eap_commission_report`). Rodam em transação e terminam em `rollback` (não deixam dados).
Precisam de um Postgres local com as tabelas do módulo (o container `metas_pg_test` usado nos testes) e das migrations aplicadas até `20261214000000`.

    docker exec -i metas_pg_test psql -U supabase_admin -d postgres -q < supabase/tests/comissao_report.sql

- `comissao_report.sql`: dono, vendedora, técnico, marketing e adm com regras diferentes; confere cada linha e o total por pessoa.
- `comissao_drift.sql`: editar a avaliação meses depois não pode mudar o mês da comissão.
- `comissao_fixed.sql`: regra de valor fixo em economia não paga quando a economia é zero.

Rodar de novo antes de ligar o pagamento real da comissão.
