\set ON_ERROR_STOP on
begin;
\set loja '''aaaaaaaa-0000-0000-0000-000000000001'''
\set dono '''d0000000-0000-0000-0000-000000000001'''
\set ana '''a0000000-0000-0000-0000-000000000001'''
insert into stores values (:loja,'L');
insert into auth.users(id) values (:dono),(:ana);
insert into user_roles values (:dono,'dono'),(:ana,'vendedor');
insert into member_stores values (:dono,:loja),(:ana,:loja);
insert into eap_commission_settings values (:loja,true,:dono,now());
insert into eap_commission_rules(id,store_id,user_id,event,mode,value,active) values (gen_random_uuid(),:loja,:ana,'trade_in_saving','percent',20,true);
insert into sales values ('55555555-0000-0000-0000-000000000001',null,:loja,:ana,:ana,'C','2026-12-10 12:00-03',0,null);
insert into tradein_evaluations values (gen_random_uuid(),:loja,:ana,'aceita','iPhone 11','128 GB',2000,1700,null,'55555555-0000-0000-0000-000000000001','2026-12-10 12:00-03');
select set_config('request.jwt.claim.sub', :dono, true);
-- edição tardia da avaliação (ex.: corrigir e-mail em fevereiro) simulada: updated_at vai para 2027-02-05
update tradein_evaluations set updated_at = '2027-02-05 10:00-03';
\echo 'dezembro (esperado 1 linha, 60):'
select count(*) n, coalesce(sum(commission),0) total from eap_commission_report(:loja,'2026-12-01','2026-12-31');
\echo 'fevereiro (esperado 0 linhas):'
select count(*) n, coalesce(sum(commission),0) total from eap_commission_report(:loja,'2027-02-01','2027-02-28');
rollback;
