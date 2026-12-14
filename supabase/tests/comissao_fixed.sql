\set ON_ERROR_STOP on
begin;
\set loja '''aaaaaaaa-0000-0000-0000-000000000001'''
\set dono '''d0000000-0000-0000-0000-000000000001'''
\set diego '''e0000000-0000-0000-0000-000000000001'''
insert into stores values (:loja,'L');
insert into auth.users(id) values (:dono),(:diego);
insert into user_roles values (:dono,'dono'),(:diego,'vendedor');
insert into member_stores values (:dono,:loja),(:diego,:loja);
insert into eap_commission_settings values (:loja,true,:dono,now());
insert into eap_commission_rules(id,store_id,user_id,event,mode,value,active) values (gen_random_uuid(),:loja,:diego,'trade_in_saving','fixed',25,true);
insert into sales values ('55555555-0000-0000-0000-000000000001',null,:loja,:diego,:diego,'C','2026-12-10 12:00-03',0,null);
insert into tradein_evaluations values
 (gen_random_uuid(),:loja,:diego,'aceita','Sem economia','128 GB',1500,1500,null,'55555555-0000-0000-0000-000000000001','2026-12-10 12:00-03'),
 (gen_random_uuid(),:loja,:diego,'aceita','Com economia','128 GB',1500,1400,null,'55555555-0000-0000-0000-000000000001','2026-12-10 12:00-03');
select set_config('request.jwt.claim.sub', :dono, true);
\echo 'esperado: Sem economia = 0, Com economia = 25'
select ref, base, commission from eap_commission_report(:loja,'2026-12-01','2026-12-31') order by ref;
rollback;
