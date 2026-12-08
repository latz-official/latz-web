-- 출고 처리 RPC 시험 (admin_set_shipping). 로컬: LATZ_DB_CONTAINER=supabase_db_latz-web npm run test:db
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, aud, role) values
  ('f1111111-1111-1111-1111-111111111111', 'ship-m1@test.local', 'authenticated', 'authenticated');

create temp table t (k text primary key, v uuid);
grant all on t to service_role, anon, authenticated;

create function pg_temp.mk(p_status public.order_status) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.orders (buyer_type, user_id, status, subtotal, discount, shipping_fee, total, orderer_name, orderer_phone,
    recipient_name, recipient_phone, postcode, address1, adult_verified_at, adult_verification_id,
    purchase_terms_agreed_at, purchase_terms_version, expires_at, paid_at, stock_state)
  values ('member', 'f1111111-1111-1111-1111-111111111111', p_status, 99000, 0, 0, 99000, '시험', '01012345678',
    '받는분', '01012345678', '04524', '서울 중구 세종대로 110', now(), 'iv-x', now(), 'terms-x', now() + interval '1 hour',
    case when p_status = 'pending_payment' then null else now() end,
    case when p_status = 'pending_payment' then 'reserved' else 'committed' end)
  returning id into v_id;
  return v_id;
end $$;

insert into t values ('a', pg_temp.mk('paid')), ('b', pg_temp.mk('paid')), ('c', pg_temp.mk('pending_payment')), ('d', pg_temp.mk('paid'));

-- 권한
set local role anon;
select throws_ok($$select public.admin_set_shipping(gen_random_uuid(), 'preparing', null, null, gen_random_uuid())$$, '42501', null, '익명: 실행 불가');
reset role;
set local role authenticated;
select throws_ok($$select public.admin_set_shipping(gen_random_uuid(), 'preparing', null, null, gen_random_uuid())$$, '42501', null, '회원: 실행 불가');
reset role;

-- 결제 완료 → 배송 준비 중
select is((public.admin_set_shipping((select v from t where k='a'), 'preparing', null, null, 'f1111111-1111-1111-1111-111111111111'))->>'status',
  'preparing', 'paid → preparing');
select is((select count(*)::int from public.order_events where order_id = (select v from t where k='a') and to_status = 'preparing'
   and actor = 'admin:f1111111-1111-1111-1111-111111111111'), 1, 'order_events 에 관리자 기록');
select is((public.admin_set_shipping((select v from t where k='a'), 'preparing', null, null, 'f1111111-1111-1111-1111-111111111111'))->>'error',
  'invalid_status', '이미 준비 중이면 다시 못 함');

-- 운송장 형식
select is((public.admin_set_shipping((select v from t where k='a'), 'shipping', null, '12', 'f1111111-1111-1111-1111-111111111111'))->>'error',
  'invalid_input', '운송장 너무 짧음');
select is((public.admin_set_shipping((select v from t where k='a'), 'shipping', null, '', 'f1111111-1111-1111-1111-111111111111'))->>'error',
  'invalid_input', '운송장 없음');

-- 배송 중 (택배사 기본값 우체국택배, 하이픈, 공백 지움)
select is((public.admin_set_shipping((select v from t where k='a'), 'shipping', null, '6070-1234 567890', 'f1111111-1111-1111-1111-111111111111'))->>'trackingNo',
  '60701234567890', 'preparing → shipping, 운송장 정리');
select is((select (status::text, courier, tracking_no, shipped_at is not null)::text from public.orders where id = (select v from t where k='a')),
  '(shipping,우체국택배,60701234567890,t)', '주문에 택배사, 운송장, 출고 시각');
select is((select count(*)::int from public.notifications where order_id = (select v from t where k='a') and kind = 'shipping_started'), 2,
  '배송 시작 알림 메일, 알림톡 대기열');

-- 운송장 고치기: 알림은 그대로 2줄
select is((public.admin_set_shipping((select v from t where k='a'), 'shipping', 'CJ대한통운', '999988887777', 'f1111111-1111-1111-1111-111111111111'))->>'corrected',
  'true', '배송 중 주문은 운송장 고치기');
select is((select tracking_no from public.orders where id = (select v from t where k='a')), '999988887777', '운송장 바뀜');
select is((select count(*)::int from public.notifications where order_id = (select v from t where k='a') and kind = 'shipping_started'), 2,
  '고쳐도 알림 중복 없음');

-- 결제 완료에서 바로 배송 중
select is((public.admin_set_shipping((select v from t where k='b'), 'shipping', '', '1234567890123', 'f1111111-1111-1111-1111-111111111111'))->>'from',
  'paid', 'paid → shipping 바로 가능');

-- 배송 완료
select is((public.admin_set_shipping((select v from t where k='a'), 'delivered', null, null, 'f1111111-1111-1111-1111-111111111111'))->>'status',
  'delivered', 'shipping → delivered');
select ok((select delivered_at is not null from public.orders where id = (select v from t where k='a')), '배송 완료 시각');
select is((public.admin_set_shipping((select v from t where k='a'), 'shipping', null, '1234567890123', 'f1111111-1111-1111-1111-111111111111'))->>'error',
  'invalid_status', '배송 완료 뒤 다시 배송 중 불가');

-- 결제 전 주문은 불가
select is((public.admin_set_shipping((select v from t where k='c'), 'preparing', null, null, 'f1111111-1111-1111-1111-111111111111'))->>'error',
  'invalid_status', '결제 대기 주문은 출고 불가');
select is((public.admin_set_shipping((select v from t where k='c'), 'delivered', null, null, 'f1111111-1111-1111-1111-111111111111'))->>'error',
  'invalid_status', '결제 대기 주문 배송 완료 불가');

-- 취소 진행 중이면 막음
insert into public.payments (payment_id, order_id, status, amount) values ('pay-ship-d', (select v from t where k='d'), 'paid', 99000);
insert into public.payment_cancellations (payment_id, amount, reason, requested_by, status) values ('pay-ship-d', 99000, '시험', 'admin', 'requested');
select is((public.admin_set_shipping((select v from t where k='d'), 'shipping', null, '1234567890123', 'f1111111-1111-1111-1111-111111111111'))->>'error',
  'cancellation_pending', '취소 진행 중 주문은 출고 불가');

select is((public.admin_set_shipping(gen_random_uuid(), 'preparing', null, null, 'f1111111-1111-1111-1111-111111111111'))->>'error',
  'not_found', '없는 주문');
select is((public.admin_set_shipping((select v from t where k='b'), 'cancel', null, null, 'f1111111-1111-1111-1111-111111111111'))->>'error',
  'invalid_input', '모르는 동작');

select * from finish();
rollback;
