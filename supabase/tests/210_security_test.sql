-- 210 보안 보강 시험 (261206 밤샘 보안 점검). begin … rollback 이라 DB 를 바꾸지 않는다
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ---------------------------------------------------------------- 1. 새 함수 실행 권한 기본값
create function public.zz_probe_210() returns int language sql as 'select 1';
select is(has_function_privilege('anon', 'public.zz_probe_210()', 'EXECUTE'), false, '새로 만든 함수: 익명 실행 불가 (PUBLIC 기본값 회수)');
select is(has_function_privilege('authenticated', 'public.zz_probe_210()', 'EXECUTE'), false, '새로 만든 함수: 회원 실행 불가');
select is(has_function_privilege('anon', 'public._new_order_no()', 'EXECUTE'), false, '_new_order_no: 익명 실행 불가');

-- ---------------------------------------------------------------- 시험 데이터
insert into auth.users (id, email, aud, role) values
  ('f1111111-1111-1111-1111-111111111111', 's1@test.local', 'authenticated', 'authenticated'),
  ('f2222222-2222-2222-2222-222222222222', 's2@test.local', 'authenticated', 'authenticated');
update public.profiles set signup_completed_at = now() where user_id = 'f1111111-1111-1111-1111-111111111111';
insert into public.adult_verifications (user_id, verified_at, valid_until, method, portone_verification_id)
values ('f1111111-1111-1111-1111-111111111111', now(), now() + interval '1 year', 'portone', 'iv-s1');
update public.inventory_items set on_hand = 1000, reserved = 0 where code = 'latz-can';

create function pg_temp.inp(p_key text) returns jsonb language sql as $$
  select jsonb_build_object(
    'idempotencyKey', p_key, 'paymentId', 'pay-' || p_key, 'items', '[{"sku":"latz-6","qty":1}]'::jsonb,
    'orderer', jsonb_build_object('name', '주문자', 'phone', '01012345678', 'email', 'o@test.local'),
    'recipient', jsonb_build_object('name', '받는분', 'phone', '01012345678', 'postcode', '04524', 'address1', '서울 중구 세종대로 1'),
    'termsVersion', 'terms-test', 'marketingVersion', 'mkt-test') $$;
grant execute on function pg_temp.inp(text) to public;

-- ---------------------------------------------------------------- 2. 주문번호 난수 + 4. 결제 대기 3건 제한
set local role service_role;
select is((public.place_order('f1111111-1111-1111-1111-111111111111', pg_temp.inp('sec210-k1')))->>'ok', 'true', '결제 대기 1건째');
select is((public.place_order('f1111111-1111-1111-1111-111111111111', pg_temp.inp('sec210-k2')))->>'ok', 'true', '결제 대기 2건째');
select is((public.place_order('f1111111-1111-1111-1111-111111111111', pg_temp.inp('sec210-k3')))->>'ok', 'true', '결제 대기 3건째');
select is((public.place_order('f1111111-1111-1111-1111-111111111111', pg_temp.inp('sec210-k4')))->>'error', 'too_many_pending',
  '결제 대기 4건째는 거부 (회원 1명이 재고를 계속 잡아 두지 못함)');
select is((public.place_order('f1111111-1111-1111-1111-111111111111', pg_temp.inp('sec210-k1')))->>'idempotent', 'true',
  '같은 요청 다시 오면 제한과 관계없이 처음 결과');
reset role;
select ok((select bool_and(order_no ~ '^L[0-9]{6}-[0-9]{8}$') from public.orders where idempotency_key like 'sec210-%'),
  '주문번호 = L + 날짜 + 8자리 난수');
select is((select count(distinct order_no)::int from public.orders where idempotency_key like 'sec210-%'), 3, '주문번호 겹침 없음');
select ok(public._new_order_no() <> public._new_order_no(), '연속으로 뽑아도 다른 번호');

-- ---------------------------------------------------------------- 3. 보관기간 파기
-- 2015년에 결제 없이 닫힌 주문 1건, 어제 닫힌 주문 1건, 오래된 첫 주문 할인 기록 1건
update public.orders set status = 'cancelled', cancelled_at = now() - interval '40 days', created_at = now() - interval '40 days'
 where idempotency_key = 'sec210-k1';
update public.orders set status = 'cancelled', cancelled_at = now() - interval '1 day' where idempotency_key = 'sec210-k2';
insert into public.first_order_claims (ci_hash, state, discount, created_at, updated_at) values
  ('sec210-old', 'used', 1000, now() - interval '6 years', now() - interval '6 years'),
  ('sec210-new', 'used', 1000, now(), now()),
  ('sec210-rel', 'released', 1000, now() - interval '40 days', now() - interval '40 days');
select lives_ok($$select public.run_retention()$$, '파기 작업 실행');
select is((select count(*)::int from public.orders where idempotency_key = 'sec210-k1'), 0, '결제 없이 닫힌 지 30일 지난 주문 파기');
select is((select count(*)::int from public.orders where idempotency_key = 'sec210-k2'), 1, '30일 안 된 것은 남김 (늦은 결제 대조용)');
select is((select count(*)::int from public.first_order_claims where ci_hash = 'sec210-old'), 0, '첫 주문 할인 기록 5년 지나면 파기');
select is((select count(*)::int from public.first_order_claims where ci_hash = 'sec210-new'), 1, '5년 안 된 기록은 남김');
select is((select count(*)::int from public.first_order_claims where ci_hash = 'sec210-rel'), 0, '결제 안 돼 풀린 할인 예약은 30일 뒤 파기');
select is(has_function_privilege('service_role', 'public.run_retention()', 'EXECUTE'), false, '파기 함수: 서버 키로도 못 부름 (DB 예약 작업만)');

-- 닫힌 주문에 늦게 결제가 들어와 자동 환불(실패)된 경우: 돈이 오간 기록이라 30일 파기에서 빠지고 5년 보관 표시
set local role service_role;
select is((public.record_auto_cancel('pay-sec210-k2', (select total from public.orders where idempotency_key = 'sec210-k2'),
  'order_closed', false, null))->>'ok', 'true', '늦은 결제 자동 환불 기록');
reset role;
select ok((select retain_until >= current_date + 1800 from public.orders where idempotency_key = 'sec210-k2'), '늦은 결제가 있던 주문: 5년 보관 표시');
update public.orders set cancelled_at = now() - interval '40 days', created_at = now() - interval '40 days' where idempotency_key = 'sec210-k2';
select lives_ok($$select public.run_retention()$$, '파기 작업 다시 실행');
select is((select count(*)::int from public.orders where idempotency_key = 'sec210-k2'), 1, '자동 환불 기록이 있는 주문은 30일 지나도 남음');
select is((select count(*)::int from public.payment_cancellations c join public.payments p using (payment_id)
            where p.payment_id = 'pay-sec210-k2'), 1, '환불 기록도 남음');

-- ---------------------------------------------------------------- 4. 관리자 ID·메모는 고객에게 안 보임
insert into public.order_events (order_id, from_status, to_status, actor, note)
select id, 'pending_payment', 'pending_payment', 'admin:11111111-1111-1111-1111-111111111111', '내부 메모'
  from public.orders where idempotency_key = 'sec210-k3';
set local role authenticated;
set local request.jwt.claims = '{"sub":"f1111111-1111-1111-1111-111111111111","role":"authenticated"}';
select throws_ok($$select actor from public.order_events$$, '42501', null, '고객: 주문 이력의 actor(관리자 ID) 못 읽음');
select throws_ok($$select note from public.order_events$$, '42501', null, '고객: 주문 이력의 관리자 메모 못 읽음');
select ok((select count(*) from public.order_events where to_status is not null) >= 1, '고객: 자기 주문의 상태 변화는 읽음');
select throws_ok($$select reason from public.payment_cancellations$$, '42501', null, '고객: 취소 사유 원문 못 읽음');
select throws_ok($$select actor from public.payment_cancellations$$, '42501', null, '고객: 취소 처리자 못 읽음');
select lives_ok($$select id, amount, status from public.payment_cancellations$$, '고객: 취소 금액·상태는 읽음');

-- ---------------------------------------------------------------- 6·7. 선택 동의·profiles.email
select lives_ok($$insert into public.consents (item, version, agreed, source) values ('ad_email', 'marketing-draft-261206', true, 'account')$$,
  '가입 마친 회원: 광고 수신 동의 바꿈');
select throws_ok($$insert into public.consents (item, version, agreed, source) values ('ad_email', 'anything', true, 'account')$$,
  '42501', null, '동의 버전은 마케팅 문구 버전만');
select throws_ok($$update public.profiles set email = 'other@test.local' where user_id = 'f1111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'profiles.email 은 회원이 못 바꿈');
select lives_ok($$update public.profiles set display_name = '이름' where user_id = 'f1111111-1111-1111-1111-111111111111'$$, '이름은 바꿈');
set local request.jwt.claims = '{"sub":"f2222222-2222-2222-2222-222222222222","role":"authenticated"}';
select throws_ok($$insert into public.consents (item, version, agreed, source) values ('ad_email', 'marketing-draft-261206', true, 'account')$$,
  '42501', null, '가입 동의 전 계정: 선택 동의 못 넣음');

-- ---------------------------------------------------------------- 5. 공개 재고 함수는 20 까지만
set local role anon;
select ok((select coalesce(max(available), 0) from public.product_availability() where sku <> 'latz-48') < 10, '공개 재고: 10개 미만일 때만 숫자 (창고 규모 숨김, 220. 월 한정 6+2박스는 370 예외)');
reset role;

select * from finish();
rollback;
