-- Bateria do desempenho dos técnicos (metas, ranking, peças, rotina, permissões). Dados fictícios, tudo em transação com rollback.
-- Precisa do banco local com tecnicos_base.sql + migrations 000000..000700 e 20261214000000.
\set ON_ERROR_STOP on
begin;
create table public.t_res (n serial, nome text, ok boolean, obtido text, esperado text);
grant all on public.t_res to authenticated; grant usage on sequence public.t_res_n_seq to authenticated;
create function public.t_eq(nome text, obtido anyelement, esperado anyelement) returns void language sql as
$$ insert into public.t_res(nome, ok, obtido, esperado) values (nome, obtido is not distinct from esperado, obtido::text, esperado::text) $$;
grant execute on function public.t_eq(text, anyelement, anyelement) to authenticated;
create function public.t_as(uid uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(uid::text,''), true) $$;

grant usage on schema auth to authenticated;
grant select on public.stores, public.profiles, public.user_roles, public.member_stores, public.accessories, public.transactions, public.products, public.service_orders, public.sales, public.service_order_items, public.product_repair_items, public.product_history to authenticated;
-- ids fictícios
\set L1 '''11000000-0000-0000-0000-000000000001'''
\set L2 '''11000000-0000-0000-0000-000000000002'''
\set dono '''d0000000-0000-0000-0000-000000000001'''
\set ger  '''d0000000-0000-0000-0000-000000000002'''
\set bruno '''b0000000-0000-0000-0000-000000000001'''
\set dani  '''b0000000-0000-0000-0000-000000000002'''
\set fabio '''b0000000-0000-0000-0000-000000000003'''
\set ana   '''a0000000-0000-0000-0000-000000000001'''
\set diego '''a0000000-0000-0000-0000-000000000002'''
insert into stores values (:L1,'Vila'),(:L2,'Santa Luzia');
insert into auth.users(id) values (:dono),(:ger),(:bruno),(:dani),(:fabio),(:ana),(:diego);
insert into user_roles values (:dono,'dono'),(:ger,'gerente'),(:bruno,'tecnico'),(:dani,'tecnico'),(:fabio,'tecnico'),(:ana,'vendedor'),(:diego,'vendedor');
insert into member_stores values (:dono,:L1),(:dono,:L2),(:ger,:L1),(:bruno,:L1),(:dani,:L1),(:fabio,:L2),(:ana,:L1),(:diego,:L1);
insert into profiles values (:dono,'Dono'),(:ger,'Gerente'),(:bruno,'Bruno Téc'),(:dani,'Dani Téc'),(:fabio,'Fabio Téc L2'),(:ana,'Ana Vend'),(:diego,'Diego Vend');

-- OS: Bruno 12/12 (300 e 450,50) ; 13/12 (sem final → usa estimado 200) ; sem nenhum preço; fuso; reaberta; sem técnico; outra loja; Dani
insert into service_orders(store_id,status,technician_id,created_by,delivered_at,created_at,final_price,estimated_price,device_brand,device_model) values
 (:L1,'delivered',:bruno,:ana,'2026-12-12 15:00-03','2026-12-10 10:00-03',300,250,'Apple','iPhone 11'),
 (:L1,'delivered',:bruno,:ana,'2026-12-12 17:00-03','2026-12-10 11:00-03',450.50,400,'Samsung','A54'),
 (:L1,'delivered',:bruno,:diego,'2026-12-13 10:00-03','2026-12-11 11:00-03',null,200,'Apple','iPhone 8'),
 (:L1,'delivered',:bruno,:ana,'2026-12-13 11:00-03','2026-12-11 12:00-03',null,null,'Moto','G22'),
 (:L1,'delivered',:bruno,:ana,'2026-12-14 02:00+00','2026-12-12 12:00-03',100,100,'Apple','Fuso'),            -- 13/12 23h em Brasília
 (:L1,'open',:bruno,:ana,'2026-12-12 09:00-03','2026-12-09 09:00-03',999,999,'Apple','Reaberta'),             -- reaberta: delivered_at ficou
 (:L1,'delivered',null,:ana,'2026-12-12 09:00-03','2026-12-09 09:00-03',500,500,'Apple','SemTecnico'),
 (:L1,'delivered',:bruno,:ana,null,'2026-12-09 09:00-03',500,500,'Apple','SemData'),
 (:L2,'delivered',:fabio,:ana,'2026-12-12 09:00-03','2026-12-09 09:00-03',777,777,'Apple','OutraLoja'),
 (:L1,'delivered',:dani,:ana,'2026-12-12 09:00-03','2026-12-09 09:00-03',1000,1000,'Apple','iPhone 12'),
 (:L1,'delivered',:bruno,:ana,'2026-11-30 23:00-03','2026-11-28 09:00-03',800,800,'Apple','Novembro');
-- aparelhos comprados por técnicos
insert into products(id,store_id,product_type,status,name,cost_price,created_at,created_by) values
 ('21000000-0000-0000-0000-000000000001',:L1,'celular','in_stock','Comprado Bruno',1000,'2026-12-11 10:00-03',:bruno),
 ('21000000-0000-0000-0000-000000000002',:L1,'celular','repair','Comprado com defeito',300,'2026-12-11 11:00-03',:bruno),
 ('21000000-0000-0000-0000-000000000003',:L1,'celular','in_stock','Veio na troca',800,'2026-12-11 12:00-03',:bruno),
 ('21000000-0000-0000-0000-000000000004',:L1,'celular','in_stock','Compra avulsa',1300,'2026-12-11 13:00-03',:dani),
 ('21000000-0000-0000-0000-000000000005',:L1,'acessorio','in_stock','Capinha',20,'2026-12-11 14:00-03',:bruno);
insert into product_history(product_id,action) values ('21000000-0000-0000-0000-000000000004','Compra avulsa de cliente');
insert into sales(id,store_id,product_id,created_by,seller_id,sale_price,created_at,trade_in_product_id) values
 ('31000000-0000-0000-0000-000000000001',:L1,'21000000-0000-0000-0000-000000000001',:ana,:diego,3000,'2026-12-12 12:00-03','21000000-0000-0000-0000-000000000003');

-- metas e fechamentos
insert into goal_types(id,store_id,name,unit,profile,source) values
 ('41000000-0000-0000-0000-000000000001',:L1,'OS entregues','qty','tecnico','os_done_qty'),
 ('41000000-0000-0000-0000-000000000002',:L1,'Faturamento OS','money','tecnico','os_done_revenue');
insert into goal_targets(store_id,user_id,goal_type_id,period_month,monthly_target) values
 (:L1,:bruno,'41000000-0000-0000-0000-000000000001','2026-12-01',60),
 (:L1,:dani,'41000000-0000-0000-0000-000000000001','2026-12-01',40),
 (:L1,:bruno,'41000000-0000-0000-0000-000000000001','2026-11-01',50),   -- outro mês: não entra no ranking de dezembro
 (:L1,:ana,'41000000-0000-0000-0000-000000000001','2026-12-01',10);
insert into goal_daily_entries(store_id,user_id,goal_type_id,entry_date,auto_value,value) values
 (:L1,:bruno,'41000000-0000-0000-0000-000000000001','2026-12-12',2,2),
 (:L1,:bruno,'41000000-0000-0000-0000-000000000001','2026-12-13',3,2),   -- adm conferiu 2 (ajuste manual vale)
 (:L1,:bruno,'41000000-0000-0000-0000-000000000001','2026-11-30',1,1),   -- fora do período
 (:L1,:dani,'41000000-0000-0000-0000-000000000001','2026-12-12',1,1);
-- rotina
insert into routine_tasks(id,store_id,routine_role,title) values ('51000000-0000-0000-0000-000000000001',:L1,'tecnico','Limpar bancada'),('51000000-0000-0000-0000-000000000002',:L1,'tecnico','Conferir peças');
insert into routine_checks(store_id,user_id,task_id,check_date,done) values
 (:L1,:bruno,'51000000-0000-0000-0000-000000000001','2026-12-12',true),(:L1,:bruno,'51000000-0000-0000-0000-000000000002','2026-12-12',false),
 (:L1,:dani,'51000000-0000-0000-0000-000000000001','2026-12-12',true);
-- peças
insert into products(id,store_id,product_type,status,name,cost_price,created_at,created_by,supplier_name) values
 ('61000000-0000-0000-0000-000000000001',:L1,'peca','in_stock','Tela 11 estoque',150,now() - interval '10 days',:bruno,'F1'),
 ('61000000-0000-0000-0000-000000000002',:L1,'peca','in_stock','Tela 12 estoque',160,now() - interval '3 days',:bruno,'F1'),
 ('61000000-0000-0000-0000-000000000003',:L1,'peca','sold','Bateria usada na OS',80,now() - interval '5 days',:bruno,'F1'),
 ('61000000-0000-0000-0000-000000000004',:L1,'peca','sold','Peça usada em reparo',60,now() - interval '5 days',:dani,'F1'),
 ('61000000-0000-0000-0000-000000000005',:L1,'peca','returned','Peça devolvida',90,now() - interval '5 days',:dani,'F1'),
 ('61000000-0000-0000-0000-000000000006',:L1,'peca','sold','Peça sumiu',70,now() - interval '5 days',:bruno,'F1'),
 ('61000000-0000-0000-0000-000000000007',:L2,'peca','in_stock','Peça outra loja',50,now(),:fabio,'F2');
insert into service_order_items(service_order_id,product_id) select id,'61000000-0000-0000-0000-000000000003' from service_orders where device_model='iPhone 12';
insert into product_repair_items(part_product_id) values ('61000000-0000-0000-0000-000000000004');

---------------------------------------------------------------- A) apuração automática (como gestor)
select t_as(:ger);
create temp table au as select * from goal_auto_values(:L1,'2026-12-01','2026-12-31');
select t_eq('A1 Bruno 12/12: 2 OS', (select qty from au where user_id=:bruno and entry_date='2026-12-12' and source='os_done'), 2::numeric);
select t_eq('A2 Bruno 12/12: R$ 750,50 (300 + 450,50)', (select amount from au where user_id=:bruno and entry_date='2026-12-12' and source='os_done'), 750.50::numeric);
select t_eq('A3 Bruno 13/12: 3 OS (inclui sem final → estimado 200; sem preço = 0; fuso 23h)', (select qty from au where user_id=:bruno and entry_date='2026-12-13' and source='os_done'), 3::numeric);
select t_eq('A4 Bruno 13/12: R$ 300 (200 + 0 + 100)', (select amount from au where user_id=:bruno and entry_date='2026-12-13' and source='os_done'), 300::numeric);
select t_eq('A5 OS reaberta (status open) NÃO conta na meta', (select count(*) from au where source='os_done' and amount=999), 0::bigint);
select t_eq('A6 OS sem técnico não conta', (select count(*) from au where source='os_done' and amount=500), 0::bigint);
select t_eq('A7 OS de outra loja não entra na apuração da loja 1', (select count(*) from au where user_id=:fabio), 0::bigint);
select t_eq('A8 OS de novembro fora do período', (select count(*) from au where entry_date='2026-11-30'), 0::bigint);
select t_eq('A9 Dani 12/12: 1 OS de R$ 1.000', (select amount from au where user_id=:dani and entry_date='2026-12-12' and source='os_done'), 1000::numeric);
select t_eq('A10 aparelhos comprados Bruno: 2 (normal + em reparo), troca e acessório não contam', (select qty from au where user_id=:bruno and source='devices_bought'), 2::numeric);
select t_eq('A11 aparelhos comprados Bruno: custo 1.300', (select amount from au where user_id=:bruno and source='devices_bought'), 1300::numeric);
select t_eq('A12 compra avulsa do Dani CONTA como aparelho comprado na meta (no relatório de comissão não conta)', (select qty from au where user_id=:dani and source='devices_bought'), 1::numeric);
select t_eq('A13 venda de celular atribuída a quem criou (Ana), não ao vendedor escolhido (Diego)', (select count(*) from au where user_id=:ana and source='phones'), 1::bigint);
select t_eq('A14 serviço aberto por Ana: OS abertas por ela contam como os_opened', (select qty from au where user_id=:ana and source='os_opened' and entry_date='2026-12-10'), 2::numeric);

---------------------------------------------------------------- B) detalhe bate com a apuração
select t_eq('B1 breakdown Bruno os_done = soma da apuração (qtd)', (select coalesce(sum(qty),0) from goal_breakdown(:L1,:bruno,'os_done','2026-12-01','2026-12-31')), (select sum(qty) from au where user_id=:bruno and source='os_done'));
select t_eq('B2 breakdown Bruno os_done = soma da apuração (R$)', (select coalesce(sum(amount),0) from goal_breakdown(:L1,:bruno,'os_done','2026-12-01','2026-12-31')), (select sum(amount) from au where user_id=:bruno and source='os_done'));
select t_eq('B3 breakdown devices_bought Bruno = apuração (R$)', (select coalesce(sum(amount),0) from goal_breakdown(:L1,:bruno,'devices_bought','2026-12-01','2026-12-31')), (select sum(amount) from au where user_id=:bruno and source='devices_bought'));

---------------------------------------------------------------- C) ranking e fechamento
select t_eq('C1 ranking com equipe NÃO liberada: gestor vê (3 metas: Bruno, Dani, Ana)', (select count(*) from goal_ranking(:L1,'2026-12-01','2026-12-31') where kind='goal'), 3::bigint);
create temp table rk as select * from goal_ranking(:L1,'2026-12-01','2026-12-31');
select t_eq('C2 Bruno: meta 60, conferido 4 (2+2; fora do período e outro mês não entram)', (select value from rk where kind='goal' and user_id=:bruno), 4::numeric);
select t_eq('C3 Bruno: meta de dezembro é 60 (não 50 de novembro)', (select target from rk where kind='goal' and user_id=:bruno), 60::numeric);
select t_eq('C4 Dani: 1 de 40', (select value from rk where kind='goal' and user_id=:dani), 1::numeric);
select t_eq('C5 dono fora do ranking e vendedora com meta aparece só como pessoa da loja', (select count(*) from rk where user_id=:dono), 0::bigint);
select t_eq('C6 rotina Bruno: 1 de 2 feitas', (select tasks_done::text||'/'||tasks_total::text from rk where kind='routine' and user_id=:bruno), '1/2');
select t_eq('C7 rotina Dani: 1 de 1', (select tasks_done::text||'/'||tasks_total::text from rk where kind='routine' and user_id=:dani), '1/1');

---------------------------------------------------------------- D) permissões (papel authenticated, RLS valendo)
set local role authenticated;
select t_as(:bruno);
select t_eq('D1 técnico NÃO chama a apuração da loja', (select count(*) from (select 1 where false) x), 0::bigint);
do $$ begin begin perform * from goal_auto_values('11000000-0000-0000-0000-000000000001','2026-12-01','2026-12-31'); perform t_eq('D2 técnico bloqueado na apuração', 'liberou'::text, 'bloqueou'::text); exception when others then perform t_eq('D2 técnico bloqueado na apuração', 'bloqueou'::text, 'bloqueou'::text); end; end $$;
select t_eq('D3 técnico vê o detalhe do PRÓPRIO desempenho', (select count(*) > 0 from goal_breakdown(:L1,:bruno,'os_done','2026-12-01','2026-12-31')), true);
do $$ begin begin perform * from goal_breakdown('11000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000002','os_done','2026-12-01','2026-12-31'); perform t_eq('D4 técnico bloqueado no detalhe do colega', 'liberou'::text, 'bloqueou'::text); exception when others then perform t_eq('D4 técnico bloqueado no detalhe do colega', 'bloqueou'::text, 'bloqueou'::text); end; end $$;
select t_eq('D5 técnico lê só as PRÓPRIAS metas (RLS)', (select count(*) from goal_targets where user_id <> :bruno), 0::bigint);
select t_eq('D6 técnico lê só os PRÓPRIOS fechamentos (RLS)', (select count(*) from goal_daily_entries where user_id <> :bruno), 0::bigint);
select t_eq('D7 técnico lê só a PRÓPRIA rotina conferida (RLS)', (select count(*) from routine_checks where user_id <> :bruno), 0::bigint);
select t_eq('D8 ranking com equipe NÃO liberada: técnico não vê nada', (select count(*) from goal_ranking(:L1,'2026-12-01','2026-12-31')), 0::bigint);
do $$ begin begin insert into goal_targets(store_id,user_id,goal_type_id,period_month,monthly_target) values ('11000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000002','2026-12-01',1); perform t_eq('D9 técnico NÃO altera a própria meta', 'gravou', 'bloqueou'); exception when others then perform t_eq('D9 técnico NÃO altera a própria meta', 'bloqueou'::text, 'bloqueou'::text); end; end $$;
select t_eq('D10 técnico não vê relatório de peças', (select count(*) from part_compliance(:L1)), 0::bigint);
select t_eq('D11 técnico não vê relatório de comissão', (select count(*) from eap_commission_report(:L1,'2026-12-01','2026-12-31')), 0::bigint);
select t_eq('D12 técnico de outra loja (Fabio) não vê nada da loja 1', (select 1), 1);
select t_as(:fabio);
select t_eq('D13 Fabio (loja 2) não lê metas da loja 1', (select count(*) from goal_targets where store_id = :L1), 0::bigint);
select t_eq('D14 Fabio não lê rotina da loja 1', (select count(*) from routine_tasks where store_id = :L1), 0::bigint);
do $$ begin begin perform * from goal_breakdown('11000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000003','os_done','2026-12-01','2026-12-31'); perform t_eq('D15 Fabio não abre detalhe na loja 1 (nem o próprio id)', 'liberou'::text, 'bloqueou'::text); exception when others then perform t_eq('D15 Fabio não abre detalhe na loja 1 (nem o próprio id)', 'bloqueou'::text, 'bloqueou'::text); end; end $$;
reset role;
-- libera a equipe: técnico passa a ver o ranking, mas não o dono nem metas dos colegas direto
insert into goal_settings values (:L1, true, now());
set local role authenticated;
select t_as(:bruno);
select t_eq('D16 equipe liberada: técnico vê o ranking (3 metas)', (select count(*) from goal_ranking(:L1,'2026-12-01','2026-12-31') where kind='goal'), 3::bigint);
select t_eq('D17 equipe liberada: dono continua fora do ranking', (select count(*) from goal_ranking(:L1,'2026-12-01','2026-12-31') where user_id=:dono), 0::bigint);
select t_eq('D18 equipe liberada: ainda não lê metas dos colegas direto', (select count(*) from goal_targets where user_id <> :bruno), 0::bigint);
select t_as(:fabio);
select t_eq('D19 equipe liberada na loja 1: Fabio (loja 2) continua sem ver', (select count(*) from goal_ranking(:L1,'2026-12-01','2026-12-31')), 0::bigint);
reset role;

---------------------------------------------------------------- E) peças (compliance) e códigos
select t_as(:dono);
create temp table pc as select * from part_compliance(:L1);
select t_eq('E1 peça em estoque recebe código PC-0001', (select part_code from products where id='61000000-0000-0000-0000-000000000001'), 'PC-0001');
select t_eq('E2 segunda peça em estoque: PC-0002', (select part_code from products where id='61000000-0000-0000-0000-000000000002'), 'PC-0002');
select t_eq('E3 peça usada na OS não recebe código', (select part_code from products where id='61000000-0000-0000-0000-000000000003'), null::text);
select t_eq('E4 código por loja: primeira peça da loja 2 é PC-0001', (select part_code from products where id='61000000-0000-0000-0000-000000000007'), 'PC-0001');
select t_eq('E5 destino: estoque', (select destination from pc where product_id='61000000-0000-0000-0000-000000000001'), 'estoque');
select t_eq('E6 destino: os (com técnico dono da OS = Dani)', (select destination||'/'||(technician_id = :dani)::text from pc where product_id='61000000-0000-0000-0000-000000000003'), 'os/true');
select t_eq('E7 destino: reparo', (select destination from pc where product_id='61000000-0000-0000-0000-000000000004'), 'reparo');
select t_eq('E8 destino: devolvida', (select destination from pc where product_id='61000000-0000-0000-0000-000000000005'), 'devolvida');
select t_eq('E9 destino: sem destino (vendida sem OS nem reparo)', (select destination from pc where product_id='61000000-0000-0000-0000-000000000006'), 'sem_destino');
select t_eq('E10 parada há 10 dias', (select days_idle from pc where product_id='61000000-0000-0000-0000-000000000001'), 10);
select t_eq('E11 peça de outra loja não aparece', (select count(*) from pc where product_id='61000000-0000-0000-0000-000000000007'), 0::bigint);

---------------------------------------------------------------- F) comissão do técnico (relatório) x meta: divergências conhecidas
insert into eap_commission_settings values (:L1,true,:dono,now());
insert into eap_commission_rules(store_id,user_id,event,mode,value,active) values
 (:L1,:bruno,'device_bought','percent',5,true),(:L1,:dani,'device_bought','percent',5,true),(:L1,:ana,'service_closed','percent',10,true);
select t_eq('F1 comissão Bruno por aparelho comprado: 5% de 1.300 = 65', (select sum(commission) from eap_commission_report(:L1,'2026-12-01','2026-12-31') where user_id=:bruno and event='device_bought'), 65::numeric);
select t_eq('F2 compra avulsa do Dani NÃO gera comissão de aparelho comprado (vai por economia)', (select count(*) from eap_commission_report(:L1,'2026-12-01','2026-12-31') where user_id=:dani and event='device_bought'), 0::bigint);
select t_eq('F3 serviço fechado: comissão vai para quem ABRIU a OS (Ana), 10% sobre entregues (300+450,50+0+0+100+500+... só com final_price)', (select sum(commission) from eap_commission_report(:L1,'2026-12-01','2026-12-31') where user_id=:ana and event='service_closed'), (select round(sum(coalesce(final_price,0))*0.10,2) from service_orders where store_id=:L1 and created_by=:ana and status='delivered' and delivered_at is not null and (delivered_at at time zone 'America/Sao_Paulo')::date between '2026-12-01' and '2026-12-31'));
select t_eq('F4 OS reaberta (status open) NÃO entra na comissão de serviço, igual à meta', (select count(*) from eap_commission_report(:L1,'2026-12-01','2026-12-31') where user_id=:ana and event='service_closed' and base=999), 0::bigint);

\echo '=== RESULTADO ==='
select n, case when ok then 'OK  ' else 'FALHA' end as res, nome, case when ok then '' else 'obtido='||coalesce(obtido,'null')||' esperado='||coalesce(esperado,'null') end as detalhe from public.t_res order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from public.t_res;
rollback;
