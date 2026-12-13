-- 300 (261213 박스 구성): 가격, 1박스 배송비, 6+2박스 월 10개 한정, 6+2 전용 쿠폰 20,000원
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, aud, role) values
  ('f3333333-3333-3333-3333-333333333333', 'box@test.local', 'authenticated', 'authenticated');
update public.profiles set signup_completed_at = now() where user_id = 'f3333333-3333-3333-3333-333333333333';
insert into public.adult_verifications (user_id, verified_at, valid_until, method, portone_verification_id)
values ('f3333333-3333-3333-3333-333333333333', now(), now() + interval '1 year', 'portone', 'iv-box');
-- 이 사람에게 6+2 쿠폰 발급 (가입 완료 함수 대신 직접)
insert into public.coupon_issues (coupon_id, user_id, expires_at)
select id, 'f3333333-3333-3333-3333-333333333333', now() + interval '365 days' from public.coupons where code = 'BOX62_20000';
update public.inventory_items set on_hand = 10000, reserved = 0 where code = 'latz-can';
-- 이번 달 다른 시험이 남긴 6+2 주문이 있어도 시작점을 0으로 (끝나면 rollback)
update public.orders set status = 'expired'
 where id in (select order_id from public.order_items where sku = 'latz-48') and status = 'pending_payment';
create function pg_temp.inp(p_key text, p_items jsonb, p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object(
    'idempotencyKey', p_key, 'paymentId', 'pay-' || p_key, 'items', p_items,
    'orderer', jsonb_build_object('name', '주문자', 'phone', '01012345678', 'email', 'o@test.local'),
    'recipient', jsonb_build_object('name', '받는분', 'phone', '01012345678', 'postcode', '04524', 'address1', '서울 중구 세종대로 1'),
    'termsVersion', 'terms-test', 'marketingVersion', 'mkt-test') || p_extra $$;
grant execute on function pg_temp.inp(text, jsonb, jsonb) to public;

select is((select string_agg(sku || ':' || price || ':' || list_price, ',' order by sort) from public.products where is_active),
  'latz-24:108000:156000,latz-48:204000:312000,latz-6:35400:39000,latz-12:70800:78000',
  '판매 상품·가격·정상가·순서 (이벤트 3+1 / 6+2 → 1박스 / 2박스)');
select is((select count(*)::int from public.products where sku = 'latz-36' and is_active), 0, '4+2박스는 팔지 않음');

set local role service_role;
select is((public.quote_order(null, '[{"sku":"latz-6","qty":1}]'))->>'total', '38400', '1박스: 35,400 + 배송비 3,000');
select is((public.quote_order(null, '[{"sku":"latz-6","qty":2}]'))->>'shippingFee', '0', '1박스 2개 = 12캔 → 무료배송');
select is((public.quote_order(null, '[{"sku":"latz-12","qty":1}]'))->>'shippingFee', '0', '2박스 무료배송');
select is((public.quote_order(null, '[{"sku":"latz-48","qty":1}]'))->>'total', '204000', '6+2박스 비회원: 204,000');
select is(((public.quote_order(null, '[{"sku":"latz-48","qty":1}]'))->'lines'->0->>'available')::int, 10, '6+2박스 이번 달 10개 남음');
select is((public.quote_order(null, '[{"sku":"latz-48","qty":11}]'))->'shortage', '["latz-48"]'::jsonb, '한 번에 11개는 월 한정 초과');

-- 회원: 6+2 쿠폰 20,000원 → 187,200 (캔당 3,900)
create temp table t (k text, v jsonb) on commit drop;
grant all on t to public;
insert into t select 'q', public.quote_order('f3333333-3333-3333-3333-333333333333', '[{"sku":"latz-48","qty":1}]',
  (select ci.id from public.coupon_issues ci join public.coupons c on c.id = ci.coupon_id
    where ci.user_id = 'f3333333-3333-3333-3333-333333333333' and c.code = 'BOX62_20000'));
select is((select v->>'total' from t where k = 'q'), '184000', '6+2박스 + 전용 쿠폰 = 184,000');
select is((select round((v->>'total')::numeric / 48)::int from t where k = 'q'), 3833, '캔당 3,833원');
insert into t select 'q2', public.quote_order('f3333333-3333-3333-3333-333333333333', '[{"sku":"latz-24","qty":1}]',
  (select ci.id from public.coupon_issues ci join public.coupons c on c.id = ci.coupon_id
    where ci.user_id = 'f3333333-3333-3333-3333-333333333333' and c.code = 'BOX62_20000'));
select is((select coalesce((v->>'discount')::int, 0) from t where k = 'q2'), 0, '3+1박스에는 6+2 쿠폰 할인 0');

-- 월 한정: 4개 + 6개 주문하면 이번 달 0개, 11번째는 out_of_stock
insert into t select 'a', public.place_order('f3333333-3333-3333-3333-333333333333', pg_temp.inp('k-box-00000001', '[{"sku":"latz-48","qty":4}]'));
select is((select v->>'ok' from t where k = 'a'), 'true', '6+2박스 4개 주문');
insert into t select 'b', public.place_order('f3333333-3333-3333-3333-333333333333', pg_temp.inp('k-box-00000002', '[{"sku":"latz-48","qty":6}]'));
select is((select v->>'ok' from t where k = 'b'), 'true', '6+2박스 6개 더 주문 (합계 10)');
reset role;
select is(public._monthly_remaining('latz-48'), 0, '이번 달 남은 수량 0');
set local role service_role;
select is((select sold_out from public.product_availability() where sku = 'latz-48'), true, '공개 재고: 6+2박스 품절');
select is((select sold_out from public.product_availability() where sku = 'latz-24'), false, '다른 상품은 그대로 판매');
insert into t select 'c', public.place_order('f3333333-3333-3333-3333-333333333333', pg_temp.inp('k-box-00000003', '[{"sku":"latz-48","qty":1}]'));
select is((select v->>'error' from t where k = 'c'), 'out_of_stock', '11번째 6+2박스는 거절');
-- 결제 전 만료된 주문은 다시 팔 수 있음
update public.orders set status = 'expired' where id = ((select v->>'orderId' from t where k = 'b'))::uuid;
reset role;
select is(public._monthly_remaining('latz-48'), 6, '만료된 주문 6개는 다시 판매 가능');
set local role service_role;
-- 지난달 주문은 세지 않음
update public.orders set created_at = now() - interval '40 days' where id = ((select v->>'orderId' from t where k = 'a'))::uuid;
reset role;
select is(public._monthly_remaining('latz-48'), 10, '지난달 주문은 이번 달 한도에 안 셈');
set local role service_role;
reset role;

set local role anon;
select throws_ok($$select public._monthly_remaining('latz-48')$$, '42501', null, '익명: 월 한정 내부 함수 실행 불가');
reset role;

select * from finish();
rollback;
