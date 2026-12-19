-- 390 (261218): Meta 전환 API 신호 표(order_ad_signals). 브라우저는 못 읽고 못 씀, 모양이 틀린 값은 DB 가 거부
--   저장·전송 흐름은 서버 흐름 시험(tests/orders/meta-capi.test.mjs)에서 실제 주문으로 확인한다
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

set local role anon;
select throws_ok($$select * from public.order_ad_signals$$, '42501', null, 'anon: 신호 표 못 읽음');
select throws_ok($$insert into public.order_ad_signals (order_id) values (gen_random_uuid())$$, '42501', null, 'anon: 신호 표 못 씀');
reset role;
set local role authenticated;
select throws_ok($$select * from public.order_ad_signals$$, '42501', null, '회원: 신호 표 못 읽음');
reset role;

select ok((select relrowsecurity from pg_class where oid = 'public.order_ad_signals'::regclass), 'RLS 켜짐');
select throws_ok($$insert into public.order_ad_signals (order_id, fbp) values (gen_random_uuid(), '<script>')$$, '23514', null, '이상한 fbp 거부');
select throws_ok($$insert into public.order_ad_signals (order_id, client_ip) values (gen_random_uuid(), '1.2.3.4; drop')$$, '23514', null, '이상한 IP 거부');

select * from finish();
rollback;
