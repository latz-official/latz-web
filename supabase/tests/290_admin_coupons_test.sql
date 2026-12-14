-- 쿠폰 관리자 RPC + 가입 경로 시험. 로컬: LATZ_DB_CONTAINER=supabase_db_latz-web npm run test:db
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('f2222222-2222-2222-2222-222222222222', 'adm-c1@test.local', 'authenticated', 'authenticated', '{"signup_source":"wadiz"}'),
  ('f2222222-2222-2222-2222-222222222223', 'adm-c2@test.local', 'authenticated', 'authenticated', '{}');
update public.profiles set display_name = '쿠폰시험', phone = '01055556666' where user_id = 'f2222222-2222-2222-2222-222222222222';

-- 권한: 익명·회원은 실행 불가
set local role anon;
select throws_ok($$select public.admin_search_members('x', 5)$$, '42501', null, '익명: 회원 찾기 불가');
select throws_ok($$select public.admin_grant_coupons(gen_random_uuid(), 1, 'percent', 10, 0, 30, 'x', gen_random_uuid())$$, '42501', null, '익명: 발급 불가');
reset role;
set local role authenticated;
select throws_ok($$select public.admin_grant_coupons(gen_random_uuid(), 1, 'percent', 10, 0, 30, 'x', gen_random_uuid())$$, '42501', null, '회원: 발급 불가');
select throws_ok($$select public.admin_revoke_coupon(gen_random_uuid(), gen_random_uuid())$$, '42501', null, '회원: 회수 불가');
select throws_ok($$select public.record_signup_attribution(gen_random_uuid(), '{}'::jsonb)$$, '42501', null, '회원: 가입 경로 기록 불가');
select throws_ok($$select * from public.signup_attribution$$, '42501', null, '회원: 가입 경로 표 읽기 불가');
reset role;

-- 가입 경로 기록: 한 번만, 길이 자름
select public.record_signup_attribution('f2222222-2222-2222-2222-222222222222',
  jsonb_build_object('landing','/signup/wadiz/','ref_host','search.naver.com','utm_source','naver','utm_medium','cpc','from','hero','at',1796955072000));
select public.record_signup_attribution('f2222222-2222-2222-2222-222222222222', '{"utm_source":"덮어쓰기시도"}'::jsonb);
select is((select utm_source from public.signup_attribution where user_id='f2222222-2222-2222-2222-222222222222'), 'naver', '두 번째 기록은 덮어쓰지 않음(첫 방문 기준)');
select is((select ref_host_ok from (select referrer_host = 'search.naver.com' as ref_host_ok from public.signup_attribution where user_id='f2222222-2222-2222-2222-222222222222') x), true, '유입 사이트 저장');
select ok((select first_seen_at from public.signup_attribution where user_id='f2222222-2222-2222-2222-222222222222') is not null, '첫 방문 시각 저장');
select lives_ok($$select public.record_signup_attribution('f2222222-2222-2222-2222-222222222223', jsonb_build_object('utm_source', repeat('가', 500)))$$, '긴 값도 자르고 저장');
select is((select char_length(utm_source) from public.signup_attribution where user_id='f2222222-2222-2222-2222-222222222223'), 100, '100자로 자름');
select lives_ok($$select public.record_signup_attribution(null, null)$$, 'null 입력은 조용히 무시');

-- 발급: 10% 2장 30일
select is((public.admin_grant_coupons('f2222222-2222-2222-2222-222222222222', 2, 'percent', 10, 0, 30, '시험 쿠폰', 'f2222222-2222-2222-2222-222222222223'))->>'ok', 'true', '10% 2장 발급');
select is((select count(*)::int from public.coupon_issues where user_id='f2222222-2222-2222-2222-222222222222'), 2, '2장이 회원에게 있음');
select is((select count(distinct coupon_id)::int from public.coupon_issues where user_id='f2222222-2222-2222-2222-222222222222'), 2, '서로 다른 쿠폰 2종');
select is((select count(*)::int from public.coupons c join public.coupon_issues i on i.coupon_id=c.id
   where i.user_id='f2222222-2222-2222-2222-222222222222' and c.trigger='manual' and c.kind='percent' and c.value=10 and c.total_limit=1 and not c.first_order_only), 2, '수동 1회용 10% 쿠폰');
select ok((select bool_and(expires_at between now() + interval '29 days 23 hours' and now() + interval '30 days 1 hour') from public.coupon_issues where user_id='f2222222-2222-2222-2222-222222222222'), '유효기간 30일');
select ok(exists (select 1 from public.coupons where name = '시험 쿠폰 (1/2)') and exists (select 1 from public.coupons where name = '시험 쿠폰 (2/2)'), '이름에 (1/2) (2/2)');
select is((public.admin_grant_coupons('f2222222-2222-2222-2222-222222222222', 1, 'fixed', 3000, 30000, 7, '정액', 'f2222222-2222-2222-2222-222222222223'))->'issued'->0->>'name', '정액', '1장이면 이름 그대로');

-- 입력 검사
select is((public.admin_grant_coupons('f2222222-2222-2222-2222-222222222222', 0, 'percent', 10, 0, 30, 'x', 'f2222222-2222-2222-2222-222222222223'))->>'error', 'invalid_input', '0장 거부');
select is((public.admin_grant_coupons('f2222222-2222-2222-2222-222222222222', 11, 'percent', 10, 0, 30, 'x', 'f2222222-2222-2222-2222-222222222223'))->>'error', 'invalid_input', '11장 거부');
select is((public.admin_grant_coupons('f2222222-2222-2222-2222-222222222222', 1, 'percent', 101, 0, 30, 'x', 'f2222222-2222-2222-2222-222222222223'))->>'error', 'invalid_input', '101% 거부');
select is((public.admin_grant_coupons('f2222222-2222-2222-2222-222222222222', 1, 'fixed', 50, 0, 30, 'x', 'f2222222-2222-2222-2222-222222222223'))->>'error', 'invalid_input', '100원 미만 정액 거부');
select is((public.admin_grant_coupons('f2222222-2222-2222-2222-222222222222', 1, 'percent', 10, 0, 366, 'x', 'f2222222-2222-2222-2222-222222222223'))->>'error', 'invalid_input', '366일 거부');
select is((public.admin_grant_coupons('f2222222-2222-2222-2222-222222222222', 1, 'percent', 10, 0, 30, '  ', 'f2222222-2222-2222-2222-222222222223'))->>'error', 'invalid_input', '빈 이름 거부');
select is((public.admin_grant_coupons(gen_random_uuid(), 1, 'percent', 10, 0, 30, 'x', 'f2222222-2222-2222-2222-222222222223'))->>'error', 'not_found', '없는 회원 거부');

-- 회수
select is((public.admin_revoke_coupon((select id from public.coupon_issues where user_id='f2222222-2222-2222-2222-222222222222' order by issued_at limit 1), 'f2222222-2222-2222-2222-222222222223'))->>'ok', 'true', '안 쓴 쿠폰 회수');
select is((select count(*)::int from public.coupon_issues where user_id='f2222222-2222-2222-2222-222222222222' and status='revoked'), 1, 'revoked 1장');
select is((public.admin_revoke_coupon((select id from public.coupon_issues where user_id='f2222222-2222-2222-2222-222222222222' and status='revoked'), 'f2222222-2222-2222-2222-222222222223'))->>'error', 'invalid_status', '이미 회수된 쿠폰은 다시 못 함');
update public.coupon_issues set status = 'used' where id = (select id from public.coupon_issues where user_id='f2222222-2222-2222-2222-222222222222' and status='available' limit 1);
select is((public.admin_revoke_coupon((select id from public.coupon_issues where user_id='f2222222-2222-2222-2222-222222222222' and status='used' limit 1), 'f2222222-2222-2222-2222-222222222223'))->>'error', 'invalid_status', '쓴 쿠폰은 회수 불가');
select is((public.admin_revoke_coupon(gen_random_uuid(), 'f2222222-2222-2222-2222-222222222223'))->>'error', 'not_found', '없는 쿠폰');

-- 회원 찾기
select is((public.admin_search_members('adm-c1', 5))->0->>'userId', 'f2222222-2222-2222-2222-222222222222', '이메일로 찾기');
select is(jsonb_array_length(public.admin_search_members('쿠폰시험', 5)), 1, '이름으로 찾기');
select is(jsonb_array_length(public.admin_search_members('010-5555-6666', 5)), 1, '전화(하이픈 있어도)로 찾기');
select is((public.admin_search_members('f2222222-2222-2222-2222-222222222222', 5))->0->>'signupSource', 'wadiz', '회원 id 로 찾기 + 가입 화면 출처');
select is((public.admin_search_members('adm-c1', 5))->0->'attribution'->>'utm_source', 'naver', '가입 경로가 같이 나옴');
select is(jsonb_array_length((public.admin_search_members('adm-c1', 5))->0->'coupons'), 3, '쿠폰 목록 3줄(회수·사용 포함)');
select is(jsonb_array_length(public.admin_search_members('%', 50)) , 0, '% 는 와일드카드가 아니라 글자로 찾음');
select ok(jsonb_array_length(public.admin_search_members(null, 3)) between 1 and 3, '빈 검색은 최근 가입순 목록');

select * from finish();
rollback;
