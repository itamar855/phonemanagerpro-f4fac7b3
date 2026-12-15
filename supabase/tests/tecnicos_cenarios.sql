-- Cenários de dia a dia (técnico muda de loja, estorno, virada de mês, OS reentregue, vendedor com meta e comissão).
-- Banco local tech_test (ver tecnicos_base.sql). Termina em rollback.
\set ON_ERROR_STOP on
begin;
create table public.t_res (n serial, nome text, ok boolean, obtido text, esperado text);
create function public.t_eq(nome text, obtido anyelement, esperado anyelement) returns void language sql as
$$ insert into public.t_res(nome, ok, obtido, esperado) values (nome, obtido is not distinct from esperado, obtido::text, esperado::text) $$;
create function public.t_as(uid uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(uid::text,''), true) $$;
\set L1 '''11000000-0000-0000-0000-000000000001'''
\set L2 '''11000000-0000-0000-0000-000000000002'''
\set dono '''d0000000-0000-0000-0000-000000000001'''
\set bruno '''b0000000-0000-0000-0000-000000000001'''
\set ana   '''a0000000-0000-0000-0000-000000000001'''
insert into stores values (:L1,'Vila'),(:L2,'Santa Luzia');
insert into auth.users(id) values (:dono),(:bruno),(:ana);
insert into user_roles values (:dono,'dono'),(:bruno,'tecnico'),(:ana,'vendedor');
insert into member_stores values (:dono,:L1),(:dono,:L2),(:bruno,:L1),(:ana,:L1);
insert into profiles values (:dono,'Dono'),(:bruno,'Bruno'),(:ana,'Ana');
insert into goal_types(id,store_id,name,unit,profile,source) values ('41000000-0000-0000-0000-000000000001',:L1,'OS','qty','tecnico','os_done_qty'),('41000000-0000-0000-0000-000000000002',:L1,'Celulares','qty','vendedor','phones_qty');
insert into goal_targets(store_id,user_id,goal_type_id,period_month,monthly_target) values
 (:L1,:bruno,'41000000-0000-0000-0000-000000000001','2026-12-01',60),(:L1,:bruno,'41000000-0000-0000-0000-000000000001','2027-01-01',60),
 (:L1,:ana,'41000000-0000-0000-0000-000000000002','2026-12-01',10);
insert into goal_settings values (:L1,true,now());
insert into eap_commission_settings values (:L1,true,:dono,now());
insert into eap_commission_rules(store_id,user_id,event,mode,value,active) values (:L1,:ana,'service_closed','percent',10,true);

-- OS: virada de mês e reentrega
insert into service_orders(id,store_id,status,technician_id,created_by,delivered_at,created_at,final_price,device_model) values
 ('71000000-0000-0000-0000-000000000001',:L1,'delivered',:bruno,:ana,'2026-12-31 23:30-03','2026-12-29 10:00-03',100,'ultimo dia'),
 ('71000000-0000-0000-0000-000000000002',:L1,'delivered',:bruno,:ana,'2027-01-01 00:10-03','2026-12-30 10:00-03',200,'primeiro dia'),
 ('71000000-0000-0000-0000-000000000003',:L1,'delivered',:bruno,:ana,'2026-12-20 10:00-03','2026-12-15 10:00-03',300,'reentregue');
select t_as(:dono);
select t_eq('G1 virada: OS de 31/12 23h30 conta em dezembro', (select coalesce(sum(qty),0) from goal_auto_values(:L1,'2026-12-01','2026-12-31') where user_id=:bruno and source='os_done'), 2::numeric);
select t_eq('G2 virada: OS de 01/01 00h10 conta só em janeiro', (select coalesce(sum(qty),0) from goal_auto_values(:L1,'2027-01-01','2027-01-31') where user_id=:bruno and source='os_done'), 1::numeric);
select t_eq('G3 virada: comissão de serviço dezembro = 10% de (100+300)', (select sum(commission) from eap_commission_report(:L1,'2026-12-01','2026-12-31') where user_id=:ana), 40::numeric);
select t_eq('G4 virada: comissão de serviço janeiro = 10% de 200', (select sum(commission) from eap_commission_report(:L1,'2027-01-01','2027-01-31') where user_id=:ana), 20::numeric);
-- reentrega: OS reaberta e entregue de novo em janeiro muda de mês (delivered_at novo)
update service_orders set delivered_at='2027-01-05 10:00-03' where id='71000000-0000-0000-0000-000000000003';
select t_eq('G5 reentrega: depois de entregar de novo em janeiro, sai de dezembro na meta', (select coalesce(sum(qty),0) from goal_auto_values(:L1,'2026-12-01','2026-12-31') where user_id=:bruno and source='os_done'), 1::numeric);
select t_eq('G6 reentrega: e sai de dezembro na comissão (sem contar duas vezes)', (select sum(commission) from eap_commission_report(:L1,'2026-12-01','2026-12-31') where user_id=:ana), 10::numeric);
select t_eq('G7 reentrega: não há duplicidade no total dos dois meses', (select count(*) from eap_commission_report(:L1,'2026-12-01','2027-01-31') where user_id=:ana and event='service_closed'), 3::bigint);

-- estorno de venda
insert into products(id,store_id,product_type,status,name,cost_price,created_by) values ('21000000-0000-0000-0000-000000000001',:L1,'celular','sold','iPhone vendido',1000,:ana);
insert into sales(id,store_id,product_id,created_by,sale_price,created_at) values ('31000000-0000-0000-0000-000000000001',:L1,'21000000-0000-0000-0000-000000000001',:ana,2000,'2026-12-10 12:00-03');
insert into goal_daily_entries(store_id,user_id,goal_type_id,entry_date,auto_value,value) values (:L1,:ana,'41000000-0000-0000-0000-000000000002','2026-12-10',1,1);
select t_eq('H1 venda aparece na apuração automática', (select coalesce(sum(qty),0) from goal_auto_values(:L1,'2026-12-01','2026-12-31') where user_id=:ana and source='phones'), 1::numeric);
delete from sales where id='31000000-0000-0000-0000-000000000001';
select t_eq('H2 venda estornada (apagada) some da apuração automática', (select coalesce(sum(qty),0) from goal_auto_values(:L1,'2026-12-01','2026-12-31') where user_id=:ana and source='phones'), 0::numeric);
select t_eq('H3 PONTO DE ATENÇÃO: fechamento já conferido continua valendo no ranking (valor 1), mesmo com a venda estornada depois', (select value from goal_ranking(:L1,'2026-12-01','2026-12-31') where user_id=:ana and kind='goal'), 1::numeric);

-- técnico muda de loja
delete from member_stores where user_id=:bruno and store_id=:L1;
insert into member_stores values (:bruno,:L2);
select t_eq('I1 técnico que saiu da loja 1 some do ranking dela', (select count(*) from goal_ranking(:L1,'2026-12-01','2026-12-31') where user_id=:bruno), 0::bigint);
select t_eq('I2 o histórico dele continua na apuração da loja 1 (OS entregues lá)', (select count(*) > 0 from goal_auto_values(:L1,'2026-12-01','2026-12-31') where user_id=:bruno and source='os_done'), true);
grant usage on schema auth to authenticated;
grant select on public.stores, public.profiles, public.user_roles, public.member_stores, public.t_res to authenticated;
grant insert on public.t_res to authenticated; grant usage on sequence public.t_res_n_seq to authenticated;
grant execute on function public.t_eq(text, anyelement, anyelement), public.t_as(uuid) to authenticated;
set local role authenticated;
select t_as(:bruno);
select t_eq('I3 técnico que mudou para a loja 2 não vê o ranking da loja 1', (select count(*) from goal_ranking(:L1,'2026-12-01','2026-12-31')), 0::bigint);
do $$ begin begin perform * from goal_breakdown('11000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','os_done','2026-12-01','2026-12-31'); perform t_eq('I4 ex-loja: não abre nem o próprio detalhe da loja 1', 'liberou'::text, 'bloqueou'::text); exception when others then perform t_eq('I4 ex-loja: não abre nem o próprio detalhe da loja 1', 'bloqueou'::text, 'bloqueou'::text); end; end $$;
reset role;

\echo '=== RESULTADO ==='
select n, case when ok then 'OK  ' else 'FALHA' end res, nome, case when ok then '' else 'obtido='||coalesce(obtido,'null')||' esperado='||coalesce(esperado,'null') end detalhe from public.t_res order by n;
rollback;
