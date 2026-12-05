-- 묶음 ⓑ: 재고·주문 생성·결제 확정·결제 전 닫기·취소·환불 RPC 시험 (로컬: supabase test db)
-- 동시 주문(진짜 동시 접속) 시험은 tests/orders/stock-race.test.mjs 에서 따로 한다
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ---------------------------------------------------------------- 시험 데이터
insert into auth.users (id, email, aud, role) values
  ('e1111111-1111-1111-1111-111111111111', 'm1@test.local', 'authenticated', 'authenticated'),
  ('e2222222-2222-2222-2222-222222222222', 'm2@test.local', 'authenticated', 'authenticated');
update public.profiles set signup_completed_at = now() where user_id = 'e1111111-1111-1111-1111-111111111111';
insert into public.adult_verifications (user_id, verified_at, valid_until, method, portone_verification_id)
values ('e1111111-1111-1111-1111-111111111111', now(), now() + interval '1 year', 'portone', 'iv-m1');
-- 캔 100개 입고 (6캔 16세트 가능)
update public.inventory_items set on_hand = 100 where code = 'latz-can';
-- 비회원 본인인증 (30분 안, 만 19세 이상)
insert into public.identity_requests (id, guest_key_hash, verified_at, adult_ok) values
  ('iv-guest-0001', 'gk-hash-1', now(), true),
  ('iv-guest-0002', 'gk-hash-2', now() - interval '2 hours', true),
  ('iv-guest-0003', 'gk-hash-3', now(), false);

create temp table t (k text primary key, v jsonb);
grant all on t to service_role, anon, authenticated;

-- 주문 입력 만들기 (시험용)
create function pg_temp.inp(p_key text, p_items jsonb, p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object(
    'idempotencyKey', p_key, 'paymentId', 'pay-' || p_key, 'items', p_items,
    'orderer', jsonb_build_object('name', '주문자', 'phone', '01012345678', 'email', 'o@test.local'),
    'recipient', jsonb_build_object('name', '받는분', 'phone', '01012345678', 'postcode', '04524', 'address1', '서울 중구 세종대로 1'),
    'termsVersion', 'terms-test', 'marketingVersion', 'mkt-test') || p_extra $$;

-- ---------------------------------------------------------------- 권한 (브라우저)
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$select 1 from public.inventory_items$$, '42501', null, '익명: 재고 표 못 읽음');
select throws_ok($$select 1 from public.inventory_movements$$, '42501', null, '익명: 재고 이동 못 읽음');
select throws_ok($$update public.inventory_items set on_hand = 9999$$, '42501', null, '익명: 재고 못 바꿈');
select throws_ok($$select public.place_order(null, '{}')$$, '42501', null, '익명: 주문 생성 RPC 실행 불가');
select throws_ok($$select public.quote_order(null, '[]')$$, '42501', null, '익명: 미리보기 RPC 직접 실행 불가(서버 API 로만)');
select throws_ok($$select public.admin_adjust_stock('latz-can','set',1,'x','e1111111-1111-1111-1111-111111111111')$$, '42501', null, '익명: 재고 조정 실행 불가');
select throws_ok($$select public._stock_apply('00000000-0000-0000-0000-000000000000','release')$$, '42501', null, '익명: 내부 재고 함수 실행 불가');
select is((select sold_out from public.product_availability() where sku = 'latz-6'), false, '익명: 판매 가능 수량은 읽을 수 있음');
select is((select available from public.product_availability() where sku = 'latz-24'), 4, '판매 가능: 24캔 4세트 (100캔)');
select is((select count(*)::int from public.product_availability() where sku = 'latz-48'), 0, '판매 안 하는 48캔은 안 보임');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select throws_ok($$update public.inventory_items set on_hand = 9999$$, '42501', null, '회원: 재고 못 바꿈');
select throws_ok($$insert into public.inventory_movements (inventory_code, kind, on_hand_after, reserved_after, actor) values ('latz-can','adjust',1,0,'system')$$, '42501', null, '회원: 재고 이동 못 씀');
select throws_ok($$select public.begin_cancellation('00000000-0000-0000-0000-000000000000', null, 'x', 'customer', 'customer')$$, '42501', null, '회원: 취소 RPC 직접 실행 불가');
select throws_ok($$select public.finish_cancellation(1, true)$$, '42501', null, '회원: 환불 확정 RPC 실행 불가');
select throws_ok($$update public.orders set stock_state = 'released'$$, '42501', null, '회원: 주문 재고 상태 못 바꿈');
select throws_ok($$update public.order_items set restocked_qty = 1$$, '42501', null, '회원: 되돌린 수량 못 바꿈');
reset role;

-- ---------------------------------------------------------------- 미리보기·가격 계산 (서버)
set local role service_role;
select is((public.quote_order(null, '[{"sku":"latz-6","qty":1}]'))->>'total', '36000', '6캔 1개: 33,000 + 배송비 3,000');
select is((public.quote_order(null, '[{"sku":"latz-6","qty":2}]'))->>'shippingFee', '0', '6캔 2개 = 12캔 → 무료배송');
select is((public.quote_order(null, '[{"sku":"latz-6","qty":1},{"sku":"latz-6","qty":1}]'))->>'subtotal', '66000', '같은 sku 합침');
select is((public.quote_order(null, '[{"sku":"latz-48","qty":1}]'))->>'error', 'product_unavailable', '판매 중지 상품 거부');
select is((public.quote_order(null, '[{"sku":"latz-6","qty":21}]'))->>'error', 'invalid_qty', '수량 20 초과 거부');
select is((public.quote_order(null, '[{"sku":"latz-24","qty":5}]'))->'shortage', '["latz-24"]'::jsonb, '재고 부족 표시 (24캔×5 = 120 > 100)');
select is((public.quote_order(null, '[{"sku":"latz-24","qty":3},{"sku":"latz-12","qty":3}]'))->'shortage', '["latz-12","latz-24"]'::jsonb,
  '같은 캔 재고를 나눠 쓰는 상품은 합계로 부족 판정 (72+36 > 100)');

-- ---------------------------------------------------------------- 주문 생성
select is((public.place_order('e2222222-2222-2222-2222-222222222222', pg_temp.inp('k-m2-0000000001', '[{"sku":"latz-6","qty":1}]')))->>'error',
  'signup_incomplete', '가입 동의 안 끝난 회원 거부');
delete from public.adult_verifications where user_id = 'e1111111-1111-1111-1111-111111111111';
select is((public.place_order('e1111111-1111-1111-1111-111111111111', pg_temp.inp('k-m1-0000000001', '[{"sku":"latz-6","qty":1}]')))->>'error',
  'needs_adult_verification', '성인 인증 없는 회원 거부');
insert into public.adult_verifications (user_id, verified_at, valid_until, method, portone_verification_id)
values ('e1111111-1111-1111-1111-111111111111', now() - interval '366 days', now() - interval '1 day', 'portone', 'iv-m1-old');
select is((public.place_order('e1111111-1111-1111-1111-111111111111', pg_temp.inp('k-m1-0000000001', '[{"sku":"latz-6","qty":1}]')))->>'error',
  'needs_adult_verification', '1년 지난 성인 인증 거부');
update public.adult_verifications set verified_at = now(), valid_until = now() + interval '1 year', portone_verification_id = 'iv-m1'
 where user_id = 'e1111111-1111-1111-1111-111111111111';

insert into t select 'o1', public.place_order('e1111111-1111-1111-1111-111111111111',
  pg_temp.inp('k-m1-0000000001', '[{"sku":"latz-24","qty":1},{"sku":"latz-6","qty":1}]',
              '{"consents":{"marketing_use":false,"ad_email":true},"saveAddress":true}'));
select is((select v->>'ok' from t where k = 'o1'), 'true', '회원 주문 생성');
select is((select v#>>'{amounts,total}' from t where k = 'o1'), '129000', '금액: 96,000 + 33,000, 30캔 무료배송');
select is((select v->>'orderName' from t where k = 'o1'), '라츠 24캔 외 1건', '주문 이름: 금액 큰 상품 + 외 N건');
select is((select (on_hand, reserved)::text from public.inventory_items where code = 'latz-can'), '(100,30)', '주문 생성: 30캔 예약, 창고 수량 그대로');
select is((select stock_state from public.orders where id = (select (v->>'orderId')::uuid from t where k = 'o1')), 'reserved', '주문 재고 상태 reserved');
select is((select count(*)::int from public.inventory_movements where kind = 'reserve'), 1, '재고 이동 기록: 예약 1줄');
select is((select count(*)::int from public.consents where user_id = 'e1111111-1111-1111-1111-111111111111' and source = 'checkout' and item in ('marketing_use','ad_email')), 2,
  '주문서 선택 동의 기록 (미동의도 기록)');
select is((select agreed from public.consents where user_id = 'e1111111-1111-1111-1111-111111111111' and source = 'checkout' and item = 'marketing_use'), false,
  '마케팅 미동의여도 주문됨');
select is((select count(*)::int from public.addresses where user_id = 'e1111111-1111-1111-1111-111111111111'), 1, '배송지 저장(선택)');
select is((select status from public.payments where payment_id = 'pay-k-m1-0000000001'), 'ready', '결제 줄 ready');

select is((public.place_order('e1111111-1111-1111-1111-111111111111',
  pg_temp.inp('k-m1-0000000001', '[{"sku":"latz-24","qty":1},{"sku":"latz-6","qty":1}]')))->>'idempotent', 'true', '같은 멱등 키 → 처음 주문 그대로');
select is((public.place_order('e2222222-2222-2222-2222-222222222222',
  pg_temp.inp('k-m1-0000000001', '[{"sku":"latz-6","qty":1}]')))->>'error', 'idempotency_conflict', '남의 멱등 키 거부');
select is((select reserved from public.inventory_items where code = 'latz-can'), 30, '멱등 재요청은 재고를 더 잡지 않음');

select is((public.place_order('e1111111-1111-1111-1111-111111111111',
  pg_temp.inp('k-m1-0000000002', '[{"sku":"latz-24","qty":3}]')))->>'error', 'out_of_stock', '판매 가능(70캔)보다 많이 주문하면 거부');
select is((select reserved from public.inventory_items where code = 'latz-can'), 30, '품절 거부 뒤 재고 그대로');

-- 비회원
select is((public.place_order(null, pg_temp.inp('k-g-00000000001', '[{"sku":"latz-12","qty":1}]',
  '{"guest":{"accessTokenHash":"at-1","keyHash":"gk-hash-x","identityRequestId":"iv-guest-0001"}}')))->>'error',
  'needs_adult_verification', '비회원: 다른 브라우저 키로 남의 인증 사용 불가');
select is((public.place_order(null, pg_temp.inp('k-g-00000000001', '[{"sku":"latz-12","qty":1}]',
  '{"guest":{"accessTokenHash":"at-1","keyHash":"gk-hash-2","identityRequestId":"iv-guest-0002"}}')))->>'error',
  'needs_adult_verification', '비회원: 30분 지난 인증 거부');
select is((public.place_order(null, pg_temp.inp('k-g-00000000001', '[{"sku":"latz-12","qty":1}]',
  '{"guest":{"accessTokenHash":"at-1","keyHash":"gk-hash-3","identityRequestId":"iv-guest-0003"}}')))->>'error',
  'needs_adult_verification', '비회원: 만 19세 미만 인증 거부');
select is((public.place_order(null, pg_temp.inp('k-g-00000000001', '[{"sku":"latz-12","qty":1}]',
  '{"couponIssueId":"00000000-0000-0000-0000-000000000001","guest":{"accessTokenHash":"at-1","keyHash":"gk-hash-1","identityRequestId":"iv-guest-0001"}}')))->>'error',
  'coupon_members_only', '비회원: 쿠폰 불가');
insert into t select 'g1', public.place_order(null, pg_temp.inp('k-g-00000000001', '[{"sku":"latz-12","qty":1}]',
  '{"guest":{"accessTokenHash":"at-1","keyHash":"gk-hash-1","identityRequestId":"iv-guest-0001"},"consents":{"marketing_use":true,"ad_email":false,"ad_kakao":false}}'));
select is((select v->>'ok' from t where k = 'g1'), 'true', '비회원 주문 생성');
select is((select (buyer_type, user_id is null, guest_access_token_hash, adult_verification_id)::text from public.orders
            where id = (select (v->>'orderId')::uuid from t where k = 'g1')), '(guest,t,at-1,iv-guest-0001)', '비회원 주문: 회원 ID 없음, 조회 토큰 해시·인증 ID 기록');
select is((select count(*)::int from public.consents where order_id = (select (v->>'orderId')::uuid from t where k = 'g1')), 3, '비회원 선택 동의는 주문 단위로 기록');
select is((select consumed_order_id::text from public.identity_requests where id = 'iv-guest-0001'), (select v->>'orderId' from t where k = 'g1'), '비회원 인증은 이 주문에 사용됨');
select is((public.place_order(null, pg_temp.inp('k-g-00000000002', '[{"sku":"latz-6","qty":1}]',
  '{"guest":{"accessTokenHash":"at-2","keyHash":"gk-hash-1","identityRequestId":"iv-guest-0001"}}')))->>'error',
  'needs_adult_verification', '비회원: 진행 중인 주문에 쓴 인증으로 다른 주문 불가 (주문마다 인증)');
select is((select reserved from public.inventory_items where code = 'latz-can'), 42, '예약 합계 30 + 12');

-- ---------------------------------------------------------------- 결제 확정
select is(public.confirm_paid_order('pay-k-m1-0000000001', 1000, 'card', 'tosspayments', 'tx', null, now()), 'amount_mismatch', '금액 다르면 확정 안 함');
select is((select status::text from public.orders where id = (select (v->>'orderId')::uuid from t where k = 'o1')), 'pending_payment', '금액 불일치: 주문 그대로');
select is(public.confirm_paid_order('pay-k-m1-0000000001', 129000, 'card', 'tosspayments', 'tx', null, now()), 'confirmed', '결제 확정');
select is((select (on_hand, reserved)::text from public.inventory_items where code = 'latz-can'), '(70,12)', '확정: 30캔 차감, 예약에서 빠짐');
select is((select stock_state from public.orders where id = (select (v->>'orderId')::uuid from t where k = 'o1')), 'committed', '주문 재고 상태 committed');
select is(public.confirm_paid_order('pay-k-m1-0000000001', 129000, 'card', 'tosspayments', 'tx', null, now()), 'already_paid', '확정 두 번 → already_paid (웹훅·완료 화면 중복)');
select is((select on_hand from public.inventory_items where code = 'latz-can'), 70, '중복 확정해도 두 번 차감 안 함');
select is((select count(*)::int from public.notifications where order_id = (select (v->>'orderId')::uuid from t where k = 'o1')), 2, '주문 확인 알림 대기열 2줄');

-- ---------------------------------------------------------------- 결제 전 닫기 (실패·만료) + 늦은 결제
select is((public.close_unpaid_order((select (v->>'orderId')::uuid from t where k = 'g1'), 'expired', 'system'))->>'error', 'not_due', '만료 시각 전에는 만료 안 됨');
select is((public.close_unpaid_order((select (v->>'orderId')::uuid from t where k = 'g1'), 'payment_failed', 'guest'))->>'status', 'cancelled', '결제 실패 → 주문 닫힘');
select is((select (on_hand, reserved)::text from public.inventory_items where code = 'latz-can'), '(70,0)', '결제 실패: 예약 풀림');
select is((select status from public.payments where payment_id = 'pay-k-g-00000000001'), 'failed', '결제 줄 failed');
select is((public.close_unpaid_order((select (v->>'orderId')::uuid from t where k = 'g1'), 'payment_failed', 'guest'))->>'error', 'not_pending', '두 번 닫기 → not_pending (재고 두 번 안 풂)');
select is((select reserved from public.inventory_items where code = 'latz-can'), 0, '예약 음수 안 됨');
-- 같은 인증으로 다시 시도 허용 (앞 주문이 결제 실패로 끝남)
insert into t select 'g2', public.place_order(null, pg_temp.inp('k-g-00000000003', '[{"sku":"latz-12","qty":1}]',
  '{"guest":{"accessTokenHash":"at-3","keyHash":"gk-hash-1","identityRequestId":"iv-guest-0001"}}'));
select is((select v->>'ok' from t where k = 'g2'), 'true', '비회원: 결제 실패한 주문의 인증으로 다시 주문 가능');
-- 늦은 결제: 실패로 닫힌 주문이 포트원에서는 결제됨 → 재고 다시 잡아 차감
select is(public.confirm_paid_order('pay-k-g-00000000001', 59800, 'card', 'tosspayments', 'tx2', null, now()), 'confirmed', '닫힌 뒤 늦게 결제된 주문도 확정');
select is((select (on_hand, reserved)::text from public.inventory_items where code = 'latz-can'), '(58,12)', '늦은 결제: 바로 차감 (예약 12는 g2 것)');

-- 늦은 결제인데 재고가 없으면 out_of_stock (서버가 결제 취소)
insert into t select 'o2', public.place_order('e1111111-1111-1111-1111-111111111111', pg_temp.inp('k-m1-0000000003', '[{"sku":"latz-24","qty":1}]'));
select is((public.close_unpaid_order((select (v->>'orderId')::uuid from t where k = 'o2'), 'payment_failed', 'customer'))->>'ok', 'true', '회원 주문 결제 실패로 닫음');
select is((public.admin_adjust_stock('latz-can', 'set', 20, '실사', 'e1111111-1111-1111-1111-111111111111'))->>'onHand', '20', '관리자: 실사 수량 20으로 맞춤');
select is((public.admin_adjust_stock('latz-can', 'set', 5, '실사', 'e1111111-1111-1111-1111-111111111111'))->>'error', 'below_reserved', '예약(12)보다 적게는 못 줄임');
select is(public.confirm_paid_order('pay-k-m1-0000000003', 96000, 'card', 'tosspayments', 'tx3', null, now()), 'out_of_stock', '늦은 결제 + 재고 없음 → out_of_stock');
select is((select status::text from public.orders where id = (select (v->>'orderId')::uuid from t where k = 'o2')), 'cancelled', 'out_of_stock: 주문 상태 그대로');
select is((select (on_hand, reserved)::text from public.inventory_items where code = 'latz-can'), '(20,12)', 'out_of_stock: 재고 그대로 (음수 없음)');
select is((public.admin_adjust_stock('latz-can', 'receive', 80, '입고', 'e1111111-1111-1111-1111-111111111111'))->>'onHand', '100', '관리자: 입고 +80');
select is((select count(*)::int from public.inventory_movements where kind in ('receive','adjust') and actor like 'admin:%'), 2, '관리자 조정은 재고 이동에 기록');

-- ---------------------------------------------------------------- 쿠폰 (주문당 1장, 예약·사용·복원)
update public.coupons set is_active = true where code = 'SIGNUP';
insert into public.coupon_issues (id, coupon_id, user_id, expires_at)
select '0c000000-0000-0000-0000-000000000001', id, 'e1111111-1111-1111-1111-111111111111', now() + interval '30 days' from public.coupons where code = 'SIGNUP';
select is((public.quote_order('e1111111-1111-1111-1111-111111111111', '[{"sku":"latz-6","qty":1}]', '0c000000-0000-0000-0000-000000000001'))->>'discount', '5000', '미리보기: 5,000원 할인');
select is((public.quote_order('e2222222-2222-2222-2222-222222222222', '[{"sku":"latz-6","qty":1}]', '0c000000-0000-0000-0000-000000000001'))#>>'{coupon,error}', 'coupon_not_found', '남의 쿠폰 못 씀');
insert into t select 'c1', public.place_order('e1111111-1111-1111-1111-111111111111',
  pg_temp.inp('k-m1-0000000004', '[{"sku":"latz-6","qty":1}]', '{"couponIssueId":"0c000000-0000-0000-0000-000000000001"}'));
select is((select v#>>'{amounts,total}' from t where k = 'c1'), '31000', '쿠폰 주문: 33,000 − 5,000 + 3,000');
select is((select status from public.coupon_issues where id = '0c000000-0000-0000-0000-000000000001'), 'reserved', '쿠폰 예약');
-- 같은 쿠폰으로 새 주문 → 이전 결제 대기 주문은 정리되고 쿠폰·재고 넘어옴
insert into t select 'c2', public.place_order('e1111111-1111-1111-1111-111111111111',
  pg_temp.inp('k-m1-0000000005', '[{"sku":"latz-6","qty":1}]', '{"couponIssueId":"0c000000-0000-0000-0000-000000000001"}'));
select is((select v->>'ok' from t where k = 'c2'), 'true', '같은 쿠폰으로 다시 주문');
select is((select (status, cancel_reason)::text from public.orders where id = (select (v->>'orderId')::uuid from t where k = 'c1')), '(cancelled,superseded)', '이전 결제 대기 주문 정리');
select is((select reserved from public.inventory_items where code = 'latz-can'), 18, '예약: g2 12 + c2 6 (c1 풀림)');
select is(public.confirm_paid_order('pay-k-m1-0000000005', 31000, 'card', 'tosspayments', 'tx5', null, now()), 'confirmed', '쿠폰 주문 결제 확정');
select is((select status from public.coupon_issues where id = '0c000000-0000-0000-0000-000000000001'), 'used', '쿠폰 사용됨');

-- ---------------------------------------------------------------- 취소·환불
-- 고객 전액 취소 (배송 준비 전)
insert into t select 'x1', public.begin_cancellation((select (v->>'orderId')::uuid from t where k = 'c2'), null, '단순 변심', 'customer', 'customer', '"all"');
select is((select v->>'amount' from t where k = 'x1'), '31000', '고객 취소: 남은 금액 전부');
select is((public.begin_cancellation((select (v->>'orderId')::uuid from t where k = 'c2'), null, '두 번', 'customer', 'customer'))->>'error',
  'cancellation_in_progress', '진행 중 요청이 있으면 두 번째 거부 (이중 환불 방지)');
select is((public.finish_cancellation((select (v->>'cancellationId')::bigint from t where k = 'x1'), true, 'pc-1', now()))->>'orderStatus', 'cancelled', '취소 성공 → 주문 cancelled');
select is((select (refunded_amount, status::text)::text from public.orders where id = (select (v->>'orderId')::uuid from t where k = 'c2')), '(31000,cancelled)', '환불 금액 기록');
select is((select (status, cancelled_amount)::text from public.payments where payment_id = 'pay-k-m1-0000000005'), '(cancelled,31000)', '결제 줄 cancelled');
select is((select on_hand from public.inventory_items where code = 'latz-can'), 100 - 6 + 6, '취소: 재고 6캔 되돌림');
select is((select status from public.coupon_issues where id = '0c000000-0000-0000-0000-000000000001'), 'available', '배송 전 취소: 쿠폰 복원 (D4)');
select isnt((select restored_at from public.coupon_redemptions where order_id = (select (v->>'orderId')::uuid from t where k = 'c2')), null, '쿠폰 사용 기록에 복원 표시');
select is((select count(*)::int from public.notifications where order_id = (select (v->>'orderId')::uuid from t where k = 'c2') and kind = 'order_cancelled'), 2, '취소 알림 대기열');
select is((public.finish_cancellation((select (v->>'cancellationId')::bigint from t where k = 'x1'), true, 'pc-1', now()))->>'already', 'true', '환불 확정 멱등');
select is((select on_hand from public.inventory_items where code = 'latz-can'), 100, '환불 확정 두 번 → 재고 한 번만 되돌림');

-- 고객은 배송 준비부터 취소 불가, 관리자는 부분 환불 가능
update public.orders set status = 'preparing' where id = (select (v->>'orderId')::uuid from t where k = 'o1');
select is((public.begin_cancellation((select (v->>'orderId')::uuid from t where k = 'o1'), null, '변심', 'customer', 'customer'))->>'error', 'not_cancellable', '배송 준비 중: 고객 취소 불가 (D11)');
select is((public.begin_cancellation((select (v->>'orderId')::uuid from t where k = 'o1'), 999999, '과다', 'admin', 'admin:e1111111-1111-1111-1111-111111111111'))->>'error', 'invalid_amount', '환불 가능액 초과 거부');
select is((public.begin_cancellation((select (v->>'orderId')::uuid from t where k = 'o1'), 33000, '', 'admin', 'admin:e1111111-1111-1111-1111-111111111111'))->>'error', 'reason_required', '사유 없으면 거부');
insert into t select 'x2', public.begin_cancellation((select (v->>'orderId')::uuid from t where k = 'o1'), 33000, '6캔 파손', 'admin',
  'admin:e1111111-1111-1111-1111-111111111111', '[{"sku":"latz-6","qty":1}]');
select is((public.finish_cancellation((select (v->>'cancellationId')::bigint from t where k = 'x2'), false))->>'status', 'failed', '포트원 취소 실패 → 요청 failed, 주문 그대로');
select is((select refunded_amount from public.orders where id = (select (v->>'orderId')::uuid from t where k = 'o1')), 0, '실패한 환불은 금액 반영 안 함');
insert into t select 'x3', public.begin_cancellation((select (v->>'orderId')::uuid from t where k = 'o1'), 33000, '6캔 파손', 'admin',
  'admin:e1111111-1111-1111-1111-111111111111', '[{"sku":"latz-6","qty":1}]');
select is((public.finish_cancellation((select (v->>'cancellationId')::bigint from t where k = 'x3'), true, 'pc-3', now()))->>'orderStatus', 'preparing', '부분 환불: 주문 상태 그대로');
select is((select (refunded_amount, status::text)::text from public.orders where id = (select (v->>'orderId')::uuid from t where k = 'o1')), '(33000,preparing)', '부분 환불 금액');
select is((select status from public.payments where payment_id = 'pay-k-m1-0000000001'), 'partial_cancelled', '결제 줄 partial_cancelled');
select is((select on_hand from public.inventory_items where code = 'latz-can'), 106, '지정한 6캔만 되돌림');
select is((select restocked_qty from public.order_items where order_id = (select (v->>'orderId')::uuid from t where k = 'o1') and sku = 'latz-6'), 1, '되돌린 수량 기록');
select is((public.begin_cancellation((select (v->>'orderId')::uuid from t where k = 'o1'), 1000, '형식', 'admin',
  'admin:e1111111-1111-1111-1111-111111111111', '"bogus"'))->>'error', 'invalid_restock', '재고 되돌리기 지시 형식 검사');
-- 남은 금액 전액 환불(배송 후 반품) → refunded, 쿠폰 복원 없음, 남은 24캔 되돌림('all')
update public.orders set status = 'delivered' where id = (select (v->>'orderId')::uuid from t where k = 'o1');
insert into t select 'x4', public.begin_cancellation((select (v->>'orderId')::uuid from t where k = 'o1'), null, '반품', 'admin',
  'admin:e1111111-1111-1111-1111-111111111111', '"all"');
select is((select v->>'amount' from t where k = 'x4'), '96000', '남은 금액 96,000');
select is((public.finish_cancellation((select (v->>'cancellationId')::bigint from t where k = 'x4'), true, 'pc-4', now()))->>'orderStatus', 'refunded', '배송 후 전액 → refunded');
select is((select on_hand from public.inventory_items where code = 'latz-can'), 130, '남은 24캔 되돌림');
select is((public.begin_cancellation((select (v->>'orderId')::uuid from t where k = 'o1'), null, '또', 'admin', 'admin:e1111111-1111-1111-1111-111111111111'))->>'error',
  'not_refundable', '다 환불된 주문은 더 환불 안 됨');
select is((select count(*)::int from public.notifications where order_id = (select (v->>'orderId')::uuid from t where k = 'o1') and kind = 'refund_done'), 2, '환불 알림 대기열');

-- 포트원에서 직접 취소된 경우 맞추기 (g1: 비회원 12캔, 늦은 결제로 확정됨)
select is((public.reconcile_cancellation('pay-k-g-00000000001', 'pc-ext-1', 59800, '콘솔 취소', now()))->>'orderStatus', 'cancelled', '포트원 직접 취소 반영');
select is((public.reconcile_cancellation('pay-k-g-00000000001', 'pc-ext-1', 59800, '콘솔 취소', now()))->>'already', 'true', '같은 포트원 취소 두 번 → 한 번만');
select is((select on_hand from public.inventory_items where code = 'latz-can'), 130, '직접 취소는 재고 자동 되돌림 없음 (관리자 판단)');

-- ---------------------------------------------------------------- 탈퇴(ⓐ)로 결제 대기 주문이 취소돼도 재고가 풀림 (트리거)
update public.profiles set signup_completed_at = now() where user_id = 'e2222222-2222-2222-2222-222222222222';
insert into public.adult_verifications (user_id, verified_at, valid_until, method, portone_verification_id)
values ('e2222222-2222-2222-2222-222222222222', now(), now() + interval '1 year', 'portone', 'iv-m2');
insert into t select 'd1', public.place_order('e2222222-2222-2222-2222-222222222222', pg_temp.inp('k-m2-0000000002', '[{"sku":"latz-24","qty":1}]'));
select is((select reserved from public.inventory_items where code = 'latz-can'), 12 + 24, '탈퇴 전 예약 (g2 12 + d1 24)');
select is((public.delete_account_data('e2222222-2222-2222-2222-222222222222'))->>'ok', 'true', '탈퇴 데이터 정리');
select is((select reserved from public.inventory_items where code = 'latz-can'), 12, '탈퇴로 취소된 주문의 예약도 풀림');

-- 만료 대상 목록
update public.orders set expires_at = now() - interval '1 minute' where id = (select (v->>'orderId')::uuid from t where k = 'g2');
select is((select count(*)::int from public.list_due_unpaid_orders(10)), 1, '만료 대상 1건');
select is((public.close_unpaid_order((select (v->>'orderId')::uuid from t where k = 'g2'), 'expired', 'system'))->>'status', 'expired', '만료 처리');
select is((select (on_hand, reserved)::text from public.inventory_items where code = 'latz-can'), '(130,0)', '최종: 예약 0, 음수 없음');
select is((select sum(on_hand_delta)::int from public.inventory_movements), 130 - 100, '재고 이동 합계 = 창고 수량 변화 (100 → 130)');
reset role;

select * from finish();
rollback;
