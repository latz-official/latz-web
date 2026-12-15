-- RLS·권한 시험 (설계 3-4). 로컬에서: supabase start → supabase test db
-- 익명 / 회원 A / 회원 B / 서버(service_role) 로 역할을 바꿔 가며, 남의 주문·프로필·비회원 주문이 안 보이는지,
-- 금액·상태·성인 인증·쿠폰·가격·관리자 역할을 브라우저가 못 바꾸는지 확인한다. 끝나면 rollback.
-- 다른 시험(node 등)이 남긴 데이터가 있어도 통과하도록, 표 전체가 아니라 이 시험이 만든 행만 센다.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ---------------------------------------------------------------- 시험 데이터 (postgres)
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a@test.local', '{"name":"회원A"}', 'authenticated', 'authenticated'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'b@test.local', '{}', 'authenticated', 'authenticated');

select is((select count(*)::int from public.profiles where user_id in ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')), 2, '가입 트리거: 프로필 자동 생성');
select is((select display_name from public.profiles where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), '회원A', '가입 트리거: 이름 채움');
-- 210: 선택 동의는 가입 동의를 마친 회원만 (A 는 마친 상태로 시작)
update public.profiles set signup_completed_at = now() where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

insert into public.orders (id, buyer_type, user_id, subtotal, shipping_fee, total, orderer_name, orderer_phone,
  recipient_name, recipient_phone, postcode, address1, adult_verified_at, adult_verification_id,
  purchase_terms_agreed_at, purchase_terms_version, expires_at, guest_access_token_hash) values
  ('a0000000-0000-0000-0000-000000000001', 'member', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 99000, 0, 99000, 'A', '01011112222',
   'A', '01011112222', '04524', '서울 중구', now(), 'iv-a', now(), 'terms-test', now() + interval '30 minutes', null),
  ('b0000000-0000-0000-0000-000000000001', 'member', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 33000, 3000, 36000, 'B', '01033334444',
   'B', '01033334444', '04524', '서울 중구', now(), 'iv-b', now(), 'terms-test', now() + interval '30 minutes', null),
  ('90000000-0000-0000-0000-000000000001', 'guest', null, 59800, 0, 59800, '비회원', '01055556666',
   '비회원', '01055556666', '04524', '서울 중구', now(), 'iv-g', now(), 'terms-test', now() + interval '30 minutes', 'hash-guest');

insert into public.order_items (order_id, sku, name, cans, unit_price, list_price, qty, line_total) values
  ('a0000000-0000-0000-0000-000000000001', 'latz-24', '라츠 24캔', 24, 99000, 156000, 1, 99000),
  ('b0000000-0000-0000-0000-000000000001', 'latz-6',  '라츠 6캔',   6, 33000,  39000, 1, 33000),
  ('90000000-0000-0000-0000-000000000001', 'latz-12', '라츠 12캔', 12, 59800,  78000, 1, 59800);
insert into public.order_events (order_id, to_status, actor) values
  ('a0000000-0000-0000-0000-000000000001', 'pending_payment', 'customer'),
  ('b0000000-0000-0000-0000-000000000001', 'pending_payment', 'customer'),
  ('90000000-0000-0000-0000-000000000001', 'pending_payment', 'guest');
insert into public.payments (payment_id, order_id) values
  ('pay-a-00000001', 'a0000000-0000-0000-0000-000000000001'),
  ('pay-b-00000001', 'b0000000-0000-0000-0000-000000000001'),
  ('pay-g-00000001', '90000000-0000-0000-0000-000000000001');
insert into public.payment_cancellations (payment_id, amount, reason, requested_by, status) values
  ('pay-b-00000001', 1000, 'test', 'admin', 'requested'),
  ('pay-g-00000001', 1000, 'test', 'guest', 'requested');
insert into public.consents (user_id, order_id, item, version, agreed, source) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'terms', 'v1', true, 'signup'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', null, 'terms', 'v1', true, 'signup'),
  (null, '90000000-0000-0000-0000-000000000001', 'ad_email', 'v1', true, 'checkout');
insert into public.adult_verifications (user_id, verified_at, valid_until, method, portone_verification_id) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', now(), now() + interval '1 year', 'portone/test', 'iv-a');
insert into public.identity_requests (id, guest_key_hash) values ('iv-guest-0001', 'gk');
insert into public.cart_items (user_id, sku, qty) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'latz-24', 1);
insert into public.addresses (user_id, recipient, phone, postcode, address1) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'A', '01011112222', '04524', '서울 중구');
insert into public.coupon_issues (coupon_id, user_id, expires_at)
  select id, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', now() + interval '30 days' from public.coupons where code = 'SIGNUP';
insert into public.webhook_events (webhook_id, type) values ('wh-1', 'Transaction.Paid');
insert into public.notifications (order_id, kind, channel) values ('b0000000-0000-0000-0000-000000000001', 'shipping_started', 'email');
insert into public.admin_roles (user_id, role) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'owner');
insert into public.admin_audit_log (actor_user_id, action) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'test');
insert into public.cs_notes (channel, summary, created_by) values ('kakao', 'x', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');

select is((select count(*)::int from public.coupons where is_active and code in ('SIGNUP','FIRST_ORDER')), 0, '시연 쿠폰·첫 주문 할인은 꺼져 있음');
select is((select count(*)::int from public.coupons where is_active and trigger = 'signup' and signup_sources is null), 4, '모든 가입자용: 가입 쿠폰 4종 켜짐 (270, 330)');
select is((select string_agg(code || ':' || array_to_string(signup_sources, '|'), ',' order by code) from public.coupons where is_active and trigger = 'signup' and signup_sources is not null),
  'WADIZ_20000:wadiz', '경로 전용 가입 쿠폰: 와디즈 2만원 (340)');
select is((select is_active from public.coupons where code = 'BOX62_20000'), false, '6+2박스 쿠폰은 가입 때 발급 안 함 (350)');
select is((select count(*)::int from public.products where is_active), 4, '박스 4종 판매 (300)');
select is((select count(*)::int from public.products p where exists (select 1 from public.product_price_history h
   where h.sku = p.sku and h.price = p.price and h.list_price = p.list_price)),
  (select count(*)::int from public.products), '가격 이력 자동 기록 (모든 상품의 지금 가격이 이력에 있음)');

-- ================================================================ 익명 (anon)
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select is((select count(*)::int from public.products), 4, '익명: 판매중 상품만 읽음 (300: 박스 4종)');
select is((select count(*)::int from public.shipping_policy), 1, '익명: 배송비 규칙 읽음');
select throws_ok($$select 1 from public.profiles$$, '42501', null, '익명: profiles 못 읽음');
select throws_ok($$select 1 from public.orders$$, '42501', null, '익명: orders 못 읽음');
select throws_ok($$select 1 from public.order_items$$, '42501', null, '익명: order_items 못 읽음');
select throws_ok($$select 1 from public.payments$$, '42501', null, '익명: payments 못 읽음');
select throws_ok($$select 1 from public.consents$$, '42501', null, '익명: consents 못 읽음');
select throws_ok($$select 1 from public.current_consents$$, '42501', null, '익명: current_consents 못 읽음');
select throws_ok($$select 1 from public.adult_verifications$$, '42501', null, '익명: 성인 인증 못 읽음');
select throws_ok($$select 1 from public.coupons$$, '42501', null, '익명: 쿠폰 못 읽음');
select throws_ok($$select 1 from public.cart_items$$, '42501', null, '익명: 장바구니 못 읽음');
select throws_ok($$insert into public.orders (subtotal, shipping_fee, total) values (1,0,1)$$, '42501', null, '익명: 주문 못 만듦');
select throws_ok($$select public.hit_rate_limit('x', 60, 10)$$, '42501', null, '익명: RPC 실행 불가');
select throws_ok($$update public.products set price = 1$$, '42501', null, '익명: 가격 못 바꿈');
reset role;

-- ================================================================ 회원 A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);

select is((select count(*)::int from public.profiles), 1, 'A: 내 프로필만 보임');
select is((select count(*)::int from public.orders), 1, 'A: 내 주문 1건만 보임');
select is((select count(*)::int from public.orders where buyer_type = 'guest'), 0, 'A: 비회원 주문 안 보임');
select is((select count(*)::int from public.orders where id = 'b0000000-0000-0000-0000-000000000001'), 0, 'A: B 주문 안 보임');
select is((select count(*)::int from public.order_items), 1, 'A: 내 주문 상품만');
select is((select count(*)::int from public.order_events), 1, 'A: 내 주문 이력만');
select is((select count(*)::int from public.payments), 1, 'A: 내 결제만');
select is((select count(*)::int from public.payment_cancellations), 0, 'A: 남(B·비회원)의 취소 내역 안 보임');
select is((select count(*)::int from public.consents), 1, 'A: 내 동의만 (비회원 주문 동의 안 보임)');
select is((select count(*)::int from public.current_consents), 1, 'A: current_consents 도 내 것만');
select is((select count(*)::int from public.adult_verifications), 1, 'A: 내 성인 인증 읽기');
select is((select count(*)::int from public.cart_items), 1, 'A: 내 장바구니');
select is((select count(*)::int from public.addresses), 1, 'A: 내 배송지');
select is((select count(*)::int from public.coupon_issues), 1, 'A: 내 쿠폰');
select is((select count(*)::int from public.coupons where not is_active), 1, 'A: 꺼진 쿠폰은 발급받은 것만 보임');
select throws_ok($$select guest_access_token_hash from public.orders$$, '42501', null, 'A: 비회원 조회 토큰 칸 못 읽음');
select throws_ok($$select idempotency_key from public.orders$$, '42501', null, 'A: 멱등 키 칸 못 읽음');
select lives_ok($$select id, total, status from public.orders$$, 'A: 주문 일반 칸은 읽음');

-- 금지된 표
select throws_ok($$select 1 from public.identity_requests$$, '42501', null, 'A: identity_requests 접근 불가');
select throws_ok($$select 1 from public.webhook_events$$, '42501', null, 'A: webhook_events 접근 불가');
select throws_ok($$select 1 from public.notifications$$, '42501', null, 'A: notifications 접근 불가');
select throws_ok($$select 1 from public.admin_roles$$, '42501', null, 'A: admin_roles 접근 불가');
select throws_ok($$select 1 from public.admin_audit_log$$, '42501', null, 'A: admin_audit_log 접근 불가');
select throws_ok($$select 1 from public.cs_notes$$, '42501', null, 'A: cs_notes 접근 불가');
select throws_ok($$select 1 from public.rate_limit_hits$$, '42501', null, 'A: rate_limit_hits 접근 불가');
select throws_ok($$select 1 from public.product_price_history$$, '42501', null, 'A: 가격 이력 접근 불가');

-- 금액·상태·인증·쿠폰·가격·역할 조작
select throws_ok($$update public.orders set total = 1000, subtotal = 1000 where id = 'a0000000-0000-0000-0000-000000000001'$$, '42501', null, 'A: 주문 금액 못 바꿈');
select throws_ok($$update public.orders set status = 'paid'$$, '42501', null, 'A: 주문 상태 못 바꿈');
select throws_ok($$update public.payments set status = 'paid', amount = 1$$, '42501', null, 'A: 결제 상태 못 바꿈');
select throws_ok($$insert into public.orders (buyer_type, user_id, subtotal, shipping_fee, total) values ('member', auth.uid(), 1, 0, 1)$$, '42501', null, 'A: 주문 직접 생성 불가');
select throws_ok($$insert into public.adult_verifications (user_id, verified_at, valid_until, method, portone_verification_id) values (auth.uid(), now(), now() + interval '1 year', 'x', 'iv-fake')$$, '42501', null, 'A: 성인 인증 직접 기록 불가');
select throws_ok($$update public.adult_verifications set valid_until = now() + interval '10 years'$$, '42501', null, 'A: 성인 인증 기간 못 늘림');
select throws_ok($$update public.coupon_issues set status = 'available'$$, '42501', null, 'A: 쿠폰 상태 못 바꿈');
select throws_ok($$insert into public.coupon_issues (coupon_id, user_id, expires_at) select id, auth.uid(), now() + interval '1 year' from public.coupons limit 1$$, '42501', null, 'A: 쿠폰 직접 발급 불가');
select throws_ok($$update public.products set price = 1$$, '42501', null, 'A: 가격 못 바꿈');
select throws_ok($$insert into public.admin_roles (user_id, role) values (auth.uid(), 'owner')$$, '42501', null, 'A: 관리자 역할 못 넣음');
select throws_ok($$update public.profiles set signup_completed_at = now()$$, '42501', null, 'A: 가입 완료 시각 못 바꿈');
select throws_ok($$update public.profiles set age_self_declared_at = now()$$, '42501', null, 'A: 연령 확인 시각 못 바꿈');
select throws_ok($$select public.confirm_paid_order('pay-a-00000001', 99000, 'card', 'toss', 'tx', null, now())$$, '42501', null, 'A: 결제 확정 RPC 실행 불가');
select throws_ok($$select public.hit_rate_limit('x', 60, 10)$$, '42501', null, 'A: 호출 제한 RPC 실행 불가');
select throws_ok($$select public.run_retention()$$, '42501', null, 'A: 파기 함수 실행 불가');

-- 허용된 쓰기
select lives_ok($$update public.profiles set display_name = '새이름', phone = '01099998888'$$, 'A: 이름·전화 수정 가능');
select lives_ok($$insert into public.consents (item, version, agreed, source) values ('ad_email', 'marketing-v1', true, 'account')$$, 'A: 선택 동의(이메일 광고) 추가 가능');
select lives_ok($$insert into public.consents (item, version, agreed, source) values ('ad_kakao', 'marketing-v1', false, 'account')$$, 'A: 카카오톡 광고 철회 줄 추가 가능');
select throws_ok($$insert into public.consents (item, version, agreed, source) values ('terms', 'v1', true, 'account')$$, '42501', null, 'A: 필수 동의는 직접 못 넣음');
select throws_ok($$insert into public.consents (item, version, agreed, source) values ('ad_email', 'v1', true, 'checkout')$$, '42501', null, 'A: source=checkout 동의는 서버만');
select throws_ok($$insert into public.consents (order_id, item, version, agreed, source) values ('90000000-0000-0000-0000-000000000001', 'ad_email', 'v1', false, 'account')$$, '42501', null, 'A: 비회원 주문 동의 못 건드림');
select throws_ok($$insert into public.consents (user_id, item, version, agreed, source) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'ad_email', 'v1', true, 'account')$$, '42501', null, 'A: 남의 이름으로 동의 못 넣음');
select lives_ok($$update public.cart_items set qty = 3 where sku = 'latz-24'$$, 'A: 장바구니 수량 변경 가능');
select lives_ok($$insert into public.cart_items (sku, qty) values ('latz-12', 1)$$, 'A: 장바구니 담기 가능');
select throws_ok($$insert into public.cart_items (user_id, sku, qty) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'latz-6', 1)$$, '42501', null, 'A: 남의 장바구니에 못 담음');
select throws_ok($$insert into public.cart_items (sku, qty) values ('latz-6', 99)$$, '23514', null, 'A: 수량 20 초과 불가');
select lives_ok($$insert into public.addresses (recipient, phone, postcode, address1) values ('A2', '01011112222', '04524', '서울')$$, 'A: 배송지 추가 가능');
select throws_ok($$insert into public.addresses (user_id, recipient, phone, postcode, address1) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'x', '01011112222', '04524', '서울')$$, '42501', null, 'A: 배송지 user_id 지정 불가');
reset role;

select is((select display_name from public.profiles where user_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'), null, 'A 의 수정이 B 프로필에 안 번짐');

-- ================================================================ 회원 B
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
select is((select count(*)::int from public.orders), 1, 'B: 내 주문만');
select is((select count(*)::int from public.orders where id = 'a0000000-0000-0000-0000-000000000001'), 0, 'B: A 주문 안 보임');
select is((select count(*)::int from public.profiles where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 0, 'B: A 프로필 안 보임');
select is((select count(*)::int from public.addresses), 0, 'B: A 배송지 안 보임');
select is((select count(*)::int from public.cart_items), 0, 'B: A 장바구니 안 보임');
select is((select count(*)::int from public.adult_verifications), 0, 'B: A 성인 인증 안 보임');
select is((select count(*)::int from public.coupon_issues), 0, 'B: A 쿠폰 안 보임');
select is((select count(*)::int from public.coupons where not is_active), 0, 'B: 꺼진 쿠폰 안 보임');
select is((select count(*)::int from public.payment_cancellations), 1, 'B: 내 취소 내역만');
select is((select count(*)::int from public.consents), 1, 'B: 내 동의만');
select throws_ok($$select 1 from public.admin_roles$$, '42501', null, 'B: owner 역할이 있어도 브라우저로는 admin_roles 못 읽음');
-- RLS 는 남의 행 수정을 오류 없이 0건으로 만든다
update public.profiles set display_name = '해킹' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
delete from public.cart_items where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
delete from public.addresses where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
reset role;
select is((select display_name from public.profiles where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), '새이름', 'B 가 A 프로필 못 바꿈');
select is((select count(*)::int from public.cart_items where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 2, 'B 가 A 장바구니 못 지움');
select is((select count(*)::int from public.addresses where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 2, 'B 가 A 배송지 못 지움');

-- ================================================================ 서버 (service_role)
set local role service_role;
select is(public.confirm_paid_order('pay-a-00000001', 1000, 'card', 'toss', 'tx', null, now()), 'amount_mismatch', '서버: 금액 다르면 확정 안 함');
select is(public.confirm_paid_order('pay-a-00000001', 99000, 'card', 'toss', 'tx', null, now()), 'confirmed', '서버: 회원 주문 결제 확정');
select is(public.confirm_paid_order('pay-a-00000001', 99000, 'card', 'toss', 'tx', null, now()), 'already_paid', '서버: 결제 확정 멱등');
select is(public.confirm_paid_order('pay-g-00000001', 59800, 'card', 'toss', 'tx', null, now()), 'confirmed', '서버: 비회원 주문 결제 확정');
select is((select count(*)::int from public.notifications where kind = 'order_confirmed'
   and order_id in ('a0000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001')), 4, '서버: 주문 확인 알림 대기열 2건씩');
select is((select count(*)::int from public.cart_items where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 1, '서버: 결제한 상품만 장바구니에서 빠짐');
select is((select allowed from public.hit_rate_limit('t:x', 60, 2)), true, '호출 제한 1회째 통과');
select is((select allowed from public.hit_rate_limit('t:x', 60, 2)), true, '호출 제한 2회째 통과');
select is((select allowed from public.hit_rate_limit('t:x', 60, 2)), false, '호출 제한 3회째 막힘');
select lives_ok($$insert into public.admin_audit_log (actor_user_id, action) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'order.refund')$$, '서버: 작업 기록 추가 가능');
select throws_ok($$update public.admin_audit_log set action = 'x'$$, '42501', null, '서버: 작업 기록 수정 불가');
select throws_ok($$delete from public.admin_audit_log$$, '42501', null, '서버: 작업 기록 삭제 불가');
select throws_ok($$select public.run_retention()$$, '42501', null, '서버: 파기 함수는 DB 예약 작업만');
select throws_ok($$insert into public.orders (buyer_type, user_id, subtotal, shipping_fee, total, orderer_name, orderer_phone, recipient_name, recipient_phone, postcode, address1, adult_verified_at, adult_verification_id, purchase_terms_agreed_at, purchase_terms_version, expires_at)
  values ('guest', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, 0, 1, 'x', '01011112222', 'x', '01011112222', '04524', 'x', now(), 'iv', now(), 'v', now())$$, '23514', null, '비회원 주문에 회원 ID 넣으면 거부');
select throws_ok($$insert into public.orders (buyer_type, subtotal, shipping_fee, total, orderer_name, orderer_phone, recipient_name, recipient_phone, postcode, address1, adult_verified_at, adult_verification_id, purchase_terms_agreed_at, purchase_terms_version, expires_at)
  values ('member', 1, 0, 1, 'x', '01011112222', 'x', '01011112222', '04524', 'x', now(), 'iv', now(), 'v', now())$$, '23514', null, '회원 주문인데 회원 ID 없으면 거부');
select throws_ok($$insert into public.orders (buyer_type, subtotal, discount, shipping_fee, total, orderer_name, orderer_phone, recipient_name, recipient_phone, postcode, address1, adult_verified_at, adult_verification_id, purchase_terms_agreed_at, purchase_terms_version, expires_at)
  values ('guest', 10000, 0, 0, 1, 'x', '01011112222', 'x', '01011112222', '04524', 'x', now(), 'iv', now(), 'v', now())$$, '23514', null, '합계 = 상품 − 할인 + 배송비 아니면 거부');
reset role;

-- ================================================================ 탈퇴 (auth.users 삭제)
delete from auth.users where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select is((select count(*)::int from public.orders where id = 'a0000000-0000-0000-0000-000000000001' and user_id is null and retained_reason = 'ecommerce_law'), 1, '탈퇴: 주문은 회원 연결만 끊고 보존');
select is((select count(*)::int from public.profiles where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 0, '탈퇴: 프로필 삭제');
select is((select count(*)::int from public.consents where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 0, '탈퇴: 동의 이력 삭제');
select is((select count(*)::int from public.adult_verifications where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 0, '탈퇴: 성인 인증 삭제');
select is((select count(*)::int from public.cart_items where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 0, '탈퇴: 장바구니 삭제');
select is((select count(*)::int from public.addresses where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 0, '탈퇴: 배송지 삭제');
select is((select count(*)::int from public.coupon_redemptions where user_id is null), 0, '탈퇴: (쿠폰 사용 기록 없음 확인)');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
select is((select count(*)::int from public.orders where user_id is null), 0, 'B: 탈퇴 보존 주문 안 보임');
reset role;

select * from finish();
rollback;
