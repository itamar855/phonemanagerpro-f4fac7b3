\set ON_ERROR_STOP on
begin;
-- IDs fictícios
\set loja '''aaaaaaaa-0000-0000-0000-000000000001'''
\set outra '''aaaaaaaa-0000-0000-0000-000000000002'''
\set dono '''d0000000-0000-0000-0000-000000000001'''
\set ana '''a0000000-0000-0000-0000-000000000001'''
\set bruno '''b0000000-0000-0000-0000-000000000001'''
\set carla '''c0000000-0000-0000-0000-000000000001'''
\set diego '''e0000000-0000-0000-0000-000000000001'''
insert into stores values (:loja,'Loja Teste'),(:outra,'Outra Loja');
insert into auth.users(id) values (:dono),(:ana),(:bruno),(:carla),(:diego);
insert into user_roles values (:dono,'dono'),(:ana,'vendedor'),(:bruno,'tecnico'),(:carla,'vendedor'),(:diego,'vendedor');
insert into member_stores values (:dono,:loja),(:ana,:loja),(:bruno,:loja),(:carla,:loja),(:diego,:loja);
insert into profiles values (:ana,'Ana Vendas'),(:bruno,'Bruno Técnico'),(:carla,'Carla Marketing'),(:diego,'Diego Adm');
insert into eap_commission_rules(id,store_id,user_id,event,mode,value,active) values
 (gen_random_uuid(),:loja,:bruno,'service_closed','percent',10,true),
 (gen_random_uuid(),:loja,:bruno,'device_bought','percent',5,true),
 (gen_random_uuid(),:loja,:ana,'trade_in_saving','percent',20,true),
 (gen_random_uuid(),:loja,:ana,'cash_discount_saving','percent',15,true),
 (gen_random_uuid(),:loja,:ana,'device_bought','fixed',10,true),
 (gen_random_uuid(),:loja,:carla,'cash_discount_saving','percent',30,true),
 (gen_random_uuid(),:loja,:diego,'trade_in_saving','fixed',25,true),
 (gen_random_uuid(),:loja,:diego,'cash_discount_saving','percent',10,true),
 (gen_random_uuid(),:loja,:ana,'service_closed','percent',10,false); -- regra inativa: não conta
-- OS: Bruno 300 e 450,50 entregues em dez/2026; uma não entregue; uma fora do período; uma da Ana (tem regra inativa)
insert into service_orders values
 (gen_random_uuid(),:loja,:bruno,'2026-12-10 15:00-03','Apple','iPhone 11',300),
 (gen_random_uuid(),:loja,:bruno,'2026-12-12 15:00-03','Samsung','A54',450.50),
 (gen_random_uuid(),:loja,:bruno,null,'Apple','iPhone 8',999),
 (gen_random_uuid(),:loja,:bruno,'2026-11-30 23:59-03','Apple','iPhone 7',800),
 (gen_random_uuid(),:loja,:ana,'2026-12-11 10:00-03','Apple','iPhone X',500),
 (gen_random_uuid(),:outra,:bruno,'2026-12-11 10:00-03','Apple','OutraLoja',777);
-- Produtos: compra comum do Bruno (conta), acessório (não), da troca (não), compra avulsa (não, conta como economia), Ana com fixo 10
insert into products values
 ('11111111-0000-0000-0000-000000000001','celular','iPhone 12','Apple','12','111111111111111',:loja,:bruno,1000,'2026-12-09 12:00-03'),
 ('11111111-0000-0000-0000-000000000002','acessorio','Capinha',null,null,null,:loja,:bruno,20,'2026-12-09 12:00-03'),
 ('11111111-0000-0000-0000-000000000003','celular','Veio na troca','Apple','11','222222222222222',:loja,:ana,800,'2026-12-09 12:00-03'),
 ('11111111-0000-0000-0000-000000000004','celular','Compra avulsa','Apple','13','333333333333333',:loja,:diego,1300,'2026-12-09 12:00-03'),
 ('11111111-0000-0000-0000-000000000005','celular','Ana comprou','Apple','14','444444444444444',:loja,:ana,2000,'2026-12-09 12:00-03');
insert into product_history values (gen_random_uuid(),'11111111-0000-0000-0000-000000000004','Compra avulsa de cliente');
-- Vendas: troca (produto 3), economia à vista
insert into sales values
 ('55555555-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000003',:loja,:ana,:ana,'Cliente Troca','2026-12-10 12:00-03',0,null),
 (gen_random_uuid(),null,:loja,:ana,:ana,'Cliente A','2026-12-10 12:00-03',200,14.35),
 (gen_random_uuid(),null,:loja,:ana,:ana,'Cliente Arred','2026-12-10 13:00-03',33.33,14.35),
 (gen_random_uuid(),null,:loja,:carla,:carla,'Cliente B','2026-12-11 12:00-03',510,14.35),
 (gen_random_uuid(),null,:loja,:diego,:ana,'Cliente Diego','2026-12-11 14:00-03',100,14.35),
 (gen_random_uuid(),null,:loja,:ana,:ana,'Sem economia','2026-12-11 15:00-03',0,14.35),
 (gen_random_uuid(),null,:loja,:ana,:ana,'Fuso','2026-12-14 02:00+00',80,14.35),      -- 13/12 23:00 em Brasília
 (gen_random_uuid(),null,:loja,:ana,:ana,'Fora do periodo','2026-12-20 12:00-03',999,14.35);
-- Avaliações: Ana economiza 300 (com venda); outra sem economia; não aceita; aceita sem destino; Diego compra avulsa 1500→1300
insert into tradein_evaluations values
 (gen_random_uuid(),:loja,:ana,'aceita','iPhone 11','128 GB',2000,1700,'222222222222222','55555555-0000-0000-0000-000000000001','2026-12-10 12:00-03'),
 (gen_random_uuid(),:loja,:ana,'aceita','iPhone 12','128 GB',1500,1600,null,'55555555-0000-0000-0000-000000000001','2026-12-10 12:30-03'),
 (gen_random_uuid(),:loja,:ana,'recusada','iPhone 13','128 GB',2500,2000,null,null,'2026-12-10 13:00-03'),
 (gen_random_uuid(),:loja,:ana,'aceita','iPhone 14','128 GB',3000,2500,'999999999999999',null,'2026-12-10 13:00-03'),
 (gen_random_uuid(),:loja,:diego,'aceita','iPhone 13','256 GB',1500,1300,'333333333333333',null,'2026-12-11 09:00-03');

select set_config('request.jwt.claim.sub', :dono, true);
\echo '=== módulo DESLIGADO: tudo simulado ==='
select count(*) as linhas, bool_and(simulated) as todas_simuladas from eap_commission_report(:loja,'2026-12-01','2026-12-31');
insert into eap_commission_settings values (:loja,true,:dono,now());
\echo '=== módulo LIGADO: relatório completo ==='
select person_name, event, event_date, ref, base, mode, rule_value, commission, simulated from eap_commission_report(:loja,'2026-12-01','2026-12-31') order by person_name, event, event_date, ref;
\echo '=== TOTAL por pessoa ==='
select person_name, sum(commission) total from eap_commission_report(:loja,'2026-12-01','2026-12-31') group by 1 order by 1;
\echo '=== vendedor comum não vê relatório ==='
select set_config('request.jwt.claim.sub', :ana, true);
select count(*) as vendedor_ve from eap_commission_report(:loja,'2026-12-01','2026-12-31');
rollback;
