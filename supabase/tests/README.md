# Bateria da comissão (banco local descartável)

Scripts com dados fictícios para conferir o relatório de comissão (`eap_commission_report`). Rodam em transação e terminam em `rollback` (não deixam dados).
Precisam de um Postgres local com as tabelas do módulo (o container `metas_pg_test` usado nos testes) e das migrations aplicadas até `20261214000000`.

    docker exec -i metas_pg_test psql -U supabase_admin -d postgres -q < supabase/tests/comissao_report.sql

- `comissao_report.sql`: dono, vendedora, técnico, marketing e adm com regras diferentes; confere cada linha e o total por pessoa.
- `comissao_drift.sql`: editar a avaliação meses depois não pode mudar o mês da comissão.
- `comissao_fixed.sql`: regra de valor fixo em economia não paga quando a economia é zero.

Rodar de novo antes de ligar o pagamento real da comissão.

## Técnicos, metas, ranking e peças

- `tecnicos_base.sql`: cria um banco `tech_test` com tabelas-esqueleto (só as colunas lidas). Depois aplicar as migrations `20261212000000` a `000700` e `20261214000000`.
- `tecnicos_bateria.sql`: 58 conferências (apuração de OS e aparelhos comprados, fuso, OS reaberta, ranking, permissões por papel e loja, código e destino de peças, comissão do técnico). Termina em `rollback`.

    MSYS_NO_PATHCONV=1 docker exec -i metas_pg_test psql -U supabase_admin -d tech_test -q < supabase/tests/tecnicos_bateria.sql
- `tecnicos_cenarios.sql`: 14 situações do dia a dia (virada de mês 23h30/00h10, OS reentregue, venda estornada, técnico que muda de loja).

## Vendas: criação segura e comissão travada

- `sales_insert_seguro.sql`: 12 casos (vendedora não cria venda no nome de outro, não grava comissão acima do cadastrado, admin/gerente livres). Rodar num Postgres local vazio: `createdb vendas_test` e `psql -d vendas_test -f supabase/tests/sales_insert_seguro.sql` (a primeira linha de cada teste imprime PASSOU/FALHOU).
- `pedidos_solicitacoes.sql`: 12 verificações da tabela de pedidos de mercadoria (cada loja só vê a sua, ninguém registra em nome de outro, status inválido e quantidade zero são recusados, só gerência/quem registrou apaga). Rodar num Postgres local vazio: `createdb pedidos_test` e `psql -d pedidos_test -f supabase/tests/pedidos_solicitacoes.sql`.
- `os_recebimento_sem_duplicar.sql`: 7 casos da trava de recebimento duplicado da OS (mesmo lançamento em menos de 2 min entra uma vez; formas de pagamento diferentes, vendas comuns e despesas não são tocadas). A corrida de duas chamadas simultâneas foi testada à mão com duas sessões do psql.
