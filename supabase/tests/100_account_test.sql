-- 묶음 ⓐ: 가입 완료(complete_signup)·탈퇴(delete_account_data) RPC 시험
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, aud, role) values
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'c@test.local', 'authenticated', 'authenticated'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'd@test.local', 'authenticated', 'authenticated');

-- 브라우저는 실행 불가
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}', true);
select throws_ok($$select public.complete_signup('cccccccc-cccc-cccc-cccc-cccccccccccc', '{"age_19":true,"terms":true,"privacy_notice":true}', 't', 'p', 'm')$$, '42501', null, '브라우저: 가입 완료 RPC 실행 불가');
select throws_ok($$select public.delete_account_data('cccccccc-cccc-cccc-cccc-cccccccccccc')$$, '42501', null, '브라우저: 탈퇴 RPC 실행 불가');
reset role;

set local role service_role;
select throws_ok($$select public.complete_signup('cccccccc-cccc-cccc-cccc-cccccccccccc', '{"age_19":true,"terms":false,"privacy_notice":true}', 't', 'p', 'm')$$, '23514', null, '필수 동의 빠지면 거부');
select is((public.complete_signup('cccccccc-cccc-cccc-cccc-cccccccccccc',
  '{"age_19":true,"terms":true,"privacy_notice":true,"marketing_use":true,"ad_email":true,"ad_kakao":false}', 't1', 'p1', 'm1'))->>'already', 'false', '가입 완료');
select is((public.complete_signup('cccccccc-cccc-cccc-cccc-cccccccccccc',
  '{"age_19":true,"terms":true,"privacy_notice":true}', 't1', 'p1', 'm1'))->>'already', 'true', '가입 완료 멱등');
select is((select count(*)::int from public.consents where user_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'), 6, '동의 6줄 (필수 3 + 선택 3, 미동의도 기록)');
select is((select agreed from public.consents where user_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc' and item = 'ad_kakao'), false, '카카오톡 광고 미동의 기록');
select isnt((select signup_completed_at from public.profiles where user_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'), null, '가입 완료 시각 기록');
-- 가입 쿠폰 4장 (270, 330): 3천/3만·5천/5만·1만/10만 첫 주문만 + 2천 금액 제한 없음(상시), 가입 후 30일. 멱등 호출로 더 늘지 않음
select is((select array_agg(c.code || ':' || c.value || ':' || c.min_subtotal || ':' || c.first_order_only order by c.value)
             from public.coupon_issues ci join public.coupons c on c.id = ci.coupon_id
            where ci.user_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'),
  array['SIGNUP_2000:2000:0:false','SIGNUP_3000:3000:30000:true','SIGNUP_5000:5000:50000:true','SIGNUP_10000:10000:100000:true','BOX62_20000:20000:0:false'],
  '가입 쿠폰 4장 + 6+2박스 쿠폰 1장 발급 (300, 330)');
select ok((select bool_and(ci.expires_at between now() + interval '30 days' - interval '1 minute' and now() + interval '30 days')
             from public.coupon_issues ci join public.coupons c on c.id = ci.coupon_id
            where ci.user_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc' and c.code like 'SIGNUP%'), '가입 쿠폰은 가입 후 30일 유효');
select ok((select bool_and(ci.expires_at between now() + interval '365 days' - interval '1 minute' and now() + interval '365 days')
             from public.coupon_issues ci join public.coupons c on c.id = ci.coupon_id
            where ci.user_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc' and c.code = 'BOX62_20000'), '6+2박스 쿠폰은 365일 유효');
reset role;

-- 가입 쿠폰을 모두 끄면 발급 안 함, 시연용 SIGNUP 줄은 꺼진 채 (D 회원)
update public.coupons set is_active = false where trigger = 'signup';
set local role service_role;
select is((public.complete_signup('dddddddd-dddd-dddd-dddd-dddddddddddd', '{"age_19":true,"terms":true,"privacy_notice":true}', 't1', 'p1', 'm1'))->'coupons', '[]'::jsonb, '쿠폰 꺼져 있으면 발급 안 함');
select is((select count(*)::int from public.coupon_issues where user_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd'), 0, '가입 쿠폰 발급 줄 없음');
reset role;

-- 탈퇴: 진행 중 주문이 있으면 거절
insert into public.orders (id, buyer_type, user_id, status, subtotal, shipping_fee, total, orderer_name, orderer_phone,
  recipient_name, recipient_phone, postcode, address1, adult_verified_at, adult_verification_id,
  purchase_terms_agreed_at, purchase_terms_version, expires_at) values
  ('c0000000-0000-0000-0000-000000000001', 'member', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'paid', 33000, 3000, 36000, 'C', '01011112222',
   'C', '01011112222', '04524', '서울', now(), 'iv-c1', now(), 't', now()),
  ('c0000000-0000-0000-0000-000000000002', 'member', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'pending_payment', 33000, 3000, 36000, 'C', '01011112222',
   'C', '01011112222', '04524', '서울', now(), 'iv-c2', now(), 't', now());
set local role service_role;
select is((public.delete_account_data('cccccccc-cccc-cccc-cccc-cccccccccccc'))->>'reason', 'orders_in_progress', '진행 중 주문 있으면 탈퇴 거절');
reset role;
update public.orders set status = 'delivered' where id = 'c0000000-0000-0000-0000-000000000001';
set local role service_role;
select is((public.delete_account_data('cccccccc-cccc-cccc-cccc-cccccccccccc'))->>'ok', 'true', '배송 완료 뒤 탈퇴 가능');
reset role;
select is((select status::text from public.orders where id = 'c0000000-0000-0000-0000-000000000002'), 'cancelled', '결제 대기 주문은 취소');
select is((select count(*)::int from public.orders where id::text like 'c0000000%' and user_id is null and retained_reason = 'ecommerce_law'), 2, '주문은 회원 연결만 끊고 보존');
select is((select count(*)::int from public.profiles where user_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'), 0, '프로필 삭제');
select is((select count(*)::int from public.consents where user_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'), 0, '동의 이력 삭제');
delete from auth.users where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
select is((select count(*)::int from auth.users where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'), 0, 'auth 계정 삭제 가능 (보존 주문과 충돌 없음)');

select * from finish();
rollback;
