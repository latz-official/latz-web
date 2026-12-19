-- 420 (261219): OpenAI 전환 API 칸. 모양이 틀린 값은 DB 가 거부, 권한은 390 그대로
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

select has_column('public', 'order_ad_signals', 'oai_oppref', 'oppref 칸');
select has_column('public', 'order_ad_signals', 'oai_obref', 'obref 칸');
select has_column('public', 'order_ad_signals', 'oai_capi_sent_at', '보낸 시각 칸');
select throws_ok($$insert into public.order_ad_signals (order_id, oai_oppref) values (gen_random_uuid(), 'a b')$$, '23514', null, '공백 든 oppref 거부');
select throws_ok($$insert into public.order_ad_signals (order_id, oai_obref) values (gen_random_uuid(), repeat('a', 201))$$, '23514', null, '너무 긴 obref 거부');
set local role anon;
select throws_ok($$select oai_oppref from public.order_ad_signals$$, '42501', null, 'anon: 못 읽음');
reset role;

select * from finish();
rollback;
