-- 340 (261215): 가입 경로별 가입 쿠폰 + 가입 전 방문 기록(journey)
--   와디즈 동봉물 QR(signup_source='wadiz')로 가입 → 일반 가입 쿠폰 + 와디즈 20,000원(10만원 이상, 60일, 12/25 가입분까지)
--   그 밖의 경로(없음, box 등) → 일반 가입 쿠폰만
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('a3400000-0000-0000-0000-000000000001', 'plain340@test.local', 'authenticated', 'authenticated', '{}'),
  ('a3400000-0000-0000-0000-000000000002', 'wadiz340@test.local', 'authenticated', 'authenticated', '{"signup_source":"wadiz"}'),
  ('a3400000-0000-0000-0000-000000000003', 'box340@test.local',   'authenticated', 'authenticated', '{"signup_source":"box"}'),
  ('a3400000-0000-0000-0000-000000000004', 'fallback340@test.local', 'authenticated', 'authenticated', '{}'),
  ('a3400000-0000-0000-0000-000000000005', 'bad340@test.local',   'authenticated', 'authenticated', '{"signup_source":"WADIZ!!"}'),
  ('a3400000-0000-0000-0000-000000000006', 'late340@test.local',  'authenticated', 'authenticated', '{"signup_source":"wadiz"}');
insert into public.adult_verifications (user_id, verified_at, valid_until, method, portone_verification_id)
values ('a3400000-0000-0000-0000-000000000002', now(), now() + interval '1 year', 'portone', 'iv-340');
update public.inventory_items set on_hand = 10000, reserved = 0 where code = 'latz-can';

create temp table t (k text, v jsonb) on commit drop;
grant all on t to public;
create function pg_temp.codes(p_uid uuid) returns text language sql as $$
  select string_agg(c.code, ',' order by c.value, c.code) from public.coupon_issues ci join public.coupons c on c.id = ci.coupon_id
   where ci.user_id = p_uid $$;
grant execute on function pg_temp.codes(uuid) to public;

-- 쿠폰 정의
select is((select kind || ':' || value || ':' || min_subtotal || ':' || first_order_only || ':' || valid_days || ':' || trigger || ':' || is_active
             from public.coupons where code = 'WADIZ_20000'),
  'fixed:20000:100000:false:60:signup:true', '와디즈 쿠폰: 정액 2만원, 10만원 이상, 첫 주문 제한 없음, 60일');
select is((select signup_sources from public.coupons where code = 'WADIZ_20000'), array['wadiz'], '와디즈 경로 전용');
select is((select signup_until from public.coupons where code = 'WADIZ_20000'), '2026-12-26 00:00:00+09'::timestamptz, '12/25 가입분까지');
select is((select ends_at from public.coupons where code = 'WADIZ_20000'), null, '쓰는 기간(ends_at)은 막지 않음 (가입 마감과 별개)');
select is((select string_agg(code, ',' order by code) from public.coupons where trigger = 'signup' and is_active and signup_sources is not null), 'WADIZ_20000',
  '경로 전용 가입 쿠폰은 와디즈(340) 하나, 나머지는 모든 가입자');
select is((select is_active from public.coupons where code = 'BOX62_20000'), false, '6+2박스 쿠폰: 가입 때 발급 안 함 (350)');

-- 브라우저는 실행 불가 (새 6개짜리 함수)
set local role authenticated;
select throws_ok($$select public.complete_signup('a3400000-0000-0000-0000-000000000001', '{"age_19":true,"terms":true,"privacy_notice":true}', 't', 'p', 'm', 'wadiz')$$,
  '42501', null, '브라우저: 가입 완료 RPC 실행 불가');
reset role;

set local role service_role;
-- 1. 일반 가입: 일반 쿠폰만
insert into t select 'plain', public.complete_signup('a3400000-0000-0000-0000-000000000001', '{"age_19":true,"terms":true,"privacy_notice":true}', 't', 'p', 'm');
select is(pg_temp.codes('a3400000-0000-0000-0000-000000000001'),
  'SIGNUP_2000,SIGNUP_3000,SIGNUP_5000,SIGNUP_10000', '일반 가입: 와디즈 쿠폰 없음');
select is((select v->>'source' from t where k = 'plain'), null, '일반 가입: 경로 없음');

-- 2. 와디즈 가입: 일반 + 와디즈
insert into t select 'wadiz', public.complete_signup('a3400000-0000-0000-0000-000000000002', '{"age_19":true,"terms":true,"privacy_notice":true}', 't', 'p', 'm');
select is(pg_temp.codes('a3400000-0000-0000-0000-000000000002'),
  'SIGNUP_2000,SIGNUP_3000,SIGNUP_5000,SIGNUP_10000,WADIZ_20000', '와디즈 가입: 일반 쿠폰 4장 + 와디즈 2만원 (6+2박스 쿠폰 없음)');
select is((select v->>'source' from t where k = 'wadiz'), 'wadiz', '와디즈 가입: 경로 wadiz');
select ok((select jsonb_path_exists(v, '$.coupons[*] ? (@.code == "WADIZ_20000")') from t where k = 'wadiz'), '응답 쿠폰 목록에 와디즈 쿠폰');
select ok((select ci.expires_at between now() + interval '59 days 23 hours' and now() + interval '60 days 1 hour'
             from public.coupon_issues ci join public.coupons c on c.id = ci.coupon_id
            where ci.user_id = 'a3400000-0000-0000-0000-000000000002' and c.code = 'WADIZ_20000'), '와디즈 쿠폰: 받은 날부터 60일');
-- 멱등: 다시 불러도 더 늘지 않음
select is((public.complete_signup('a3400000-0000-0000-0000-000000000002', '{"age_19":true,"terms":true,"privacy_notice":true}', 't', 'p', 'm', 'wadiz'))->>'already',
  'true', '두 번째 가입 완료는 already');
select is((select count(*)::int from public.coupon_issues where user_id = 'a3400000-0000-0000-0000-000000000002'), 5, '쿠폰 5장 그대로 (일반 4 + 와디즈)');

-- 3. 팜플렛(box) 가입: 일반 쿠폰만
select lives_ok($$select public.complete_signup('a3400000-0000-0000-0000-000000000003', '{"age_19":true,"terms":true,"privacy_notice":true}', 't', 'p', 'm')$$, 'box 가입');
select is(pg_temp.codes('a3400000-0000-0000-0000-000000000003'),
  'SIGNUP_2000,SIGNUP_3000,SIGNUP_5000,SIGNUP_10000', '팜플렛 QR 가입: 와디즈 쿠폰 없음');

-- 4. 회원 정보에 경로를 못 적었을 때: 요청 값(p_source)으로 받고 회원 정보에도 적음
insert into t select 'fb', public.complete_signup('a3400000-0000-0000-0000-000000000004', '{"age_19":true,"terms":true,"privacy_notice":true}', 't', 'p', 'm', 'wadiz');
select ok(pg_temp.codes('a3400000-0000-0000-0000-000000000004') like '%WADIZ_20000%', '요청 값 wadiz 로도 와디즈 쿠폰');
reset role;
select is((select raw_user_meta_data->>'signup_source' from auth.users where id = 'a3400000-0000-0000-0000-000000000004'), 'wadiz', '회원 정보에 경로 옮겨 적음');
set local role service_role;

-- 5. 모양이 틀린 경로 값은 경로 없음
select lives_ok($$select public.complete_signup('a3400000-0000-0000-0000-000000000005', '{"age_19":true,"terms":true,"privacy_notice":true}', 't', 'p', 'm', 'Wadiz; drop')$$, '이상한 경로 값이어도 가입은 됨');
select ok(pg_temp.codes('a3400000-0000-0000-0000-000000000005') not like '%WADIZ%', '이상한 경로 값: 와디즈 쿠폰 없음');

-- 6. 12/25 가입 마감이 지나면 와디즈로 와도 일반 쿠폰만 (마감 시각을 과거로 바꿔 시험, 끝나면 rollback)
reset role;
update public.coupons set signup_until = now() - interval '1 second' where code = 'WADIZ_20000';
set local role service_role;
select lives_ok($$select public.complete_signup('a3400000-0000-0000-0000-000000000006', '{"age_19":true,"terms":true,"privacy_notice":true}', 't', 'p', 'm')$$, '마감 뒤 와디즈 가입');
select is(pg_temp.codes('a3400000-0000-0000-0000-000000000006'),
  'SIGNUP_2000,SIGNUP_3000,SIGNUP_5000,SIGNUP_10000', '마감 뒤: 와디즈 쿠폰 없음');
-- 이미 받은 사람은 마감 뒤에도 그대로 쓸 수 있음 (아래 7)

-- 7. 쓰기: 상품 10만원 이상에서만, 첫 주문이 아니어도 됨
insert into t select 'q12', public.quote_order('a3400000-0000-0000-0000-000000000002', '[{"sku":"latz-12","qty":1}]',
  (select ci.id from public.coupon_issues ci join public.coupons c on c.id = ci.coupon_id
    where ci.user_id = 'a3400000-0000-0000-0000-000000000002' and c.code = 'WADIZ_20000'));
select is((select coalesce((v->>'discount')::int, 0) from t where k = 'q12'), 0, '2박스(69,800원): 10만원 미만이라 할인 0');
insert into t select 'q24', public.quote_order('a3400000-0000-0000-0000-000000000002', '[{"sku":"latz-24","qty":1}]',
  (select ci.id from public.coupon_issues ci join public.coupons c on c.id = ci.coupon_id
    where ci.user_id = 'a3400000-0000-0000-0000-000000000002' and c.code = 'WADIZ_20000'));
select is((select (v->>'discount')::int from t where k = 'q24'), 20000, '3+1박스(106,000원): 20,000원 할인 (마감 시각이 지나도 사용 가능)');
select is((select (v->>'total')::int from t where k = 'q24'), 86000, '3+1박스 와디즈 쿠폰 적용 86,000원');
-- 350: 6+2박스 쿠폰을 꺼도 이미 받은 쿠폰은 그대로 씀 (회수 안 함)
reset role;
insert into public.coupon_issues (coupon_id, user_id, expires_at)
select id, 'a3400000-0000-0000-0000-000000000001', now() + interval '300 days' from public.coupons where code = 'BOX62_20000';
set local role service_role;
insert into t select 'q48', public.quote_order('a3400000-0000-0000-0000-000000000001', '[{"sku":"latz-48","qty":1}]',
  (select ci.id from public.coupon_issues ci join public.coupons c on c.id = ci.coupon_id
    where ci.user_id = 'a3400000-0000-0000-0000-000000000001' and c.code = 'BOX62_20000'));
select is((select (v->>'discount')::int from t where k = 'q48'), 20000, '이미 받아 둔 6+2박스 쿠폰은 꺼진 뒤에도 20,000원 할인');
-- 결제한 주문이 있어도 사용 가능 (첫 주문 제한 없음)
set local role service_role;
create function pg_temp.inp(p_key text, p_items jsonb, p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object(
    'idempotencyKey', p_key, 'paymentId', 'pay-' || p_key, 'items', p_items,
    'orderer', jsonb_build_object('name', '주문자', 'phone', '01012345678', 'email', 'o@test.local'),
    'recipient', jsonb_build_object('name', '받는분', 'phone', '01012345678', 'postcode', '04524', 'address1', '서울 중구 세종대로 1'),
    'termsVersion', 'terms-test', 'marketingVersion', 'mkt-test') || p_extra $$;
grant execute on function pg_temp.inp(text, jsonb, jsonb) to public;
insert into t select 'o1', public.place_order('a3400000-0000-0000-0000-000000000002', pg_temp.inp('k-340-00000001', '[{"sku":"latz-12","qty":1}]'));
select is((select v->>'ok' from t where k = 'o1'), 'true', '첫 주문(쿠폰 없이)');
reset role;
update public.orders set status = 'delivered' where id = ((select v->>'orderId' from t where k = 'o1'))::uuid;
set local role service_role;
insert into t select 'q24b', public.quote_order('a3400000-0000-0000-0000-000000000002', '[{"sku":"latz-24","qty":1}]',
  (select ci.id from public.coupon_issues ci join public.coupons c on c.id = ci.coupon_id
    where ci.user_id = 'a3400000-0000-0000-0000-000000000002' and c.code = 'WADIZ_20000'));
select is((select (v->>'discount')::int from t where k = 'q24b'), 20000, '두 번째 주문에도 와디즈 쿠폰 20,000원');

-- 8. 가입 전 방문 기록
select lives_ok($$select public.record_signup_attribution('a3400000-0000-0000-0000-000000000002',
  '{"landing":"/","utm_source":"instagram","at":"1765700000000",
    "journey":[{"at":1765700000000,"utm_source":"instagram","utm_medium":"paid","pages":[{"p":"/","t":1765700000000},{"p":"/shop/","t":1765700060000}]},
               {"at":1765800000000,"pages":[{"p":"/signup/wadiz/","t":1765800000000}]}]}')$$, '방문 기록 저장');
reset role;
select is((select jsonb_array_length(journey) from public.signup_attribution where user_id = 'a3400000-0000-0000-0000-000000000002'), 2, '방문 2번 저장');
select is((select journey->1->'pages'->0->>'p' from public.signup_attribution where user_id = 'a3400000-0000-0000-0000-000000000002'), '/signup/wadiz/', '두 번째 방문 첫 페이지');
set local role service_role;
-- 덮어쓰지 않음
select lives_ok($$select public.record_signup_attribution('a3400000-0000-0000-0000-000000000002', '{"landing":"/x","journey":[{"at":1,"pages":[]}]}')$$, '두 번째 기록 시도');
reset role;
select is((select landing_path || ':' || jsonb_array_length(journey) from public.signup_attribution where user_id = 'a3400000-0000-0000-0000-000000000002'), '/:2', '첫 기록 그대로');
set local role service_role;
-- 모양이 틀린 journey 는 버리고 나머지는 기록
select lives_ok($$select public.record_signup_attribution('a3400000-0000-0000-0000-000000000001', '{"landing":"/shop/","journey":{"oops":true}}')$$, '이상한 journey');
reset role;
select is((select coalesce(journey::text, 'null') || ':' || landing_path from public.signup_attribution where user_id = 'a3400000-0000-0000-0000-000000000001'),
  'null:/shop/', '이상한 journey 는 버리고 첫 페이지는 기록');
select throws_ok($$update public.signup_attribution set journey = (select jsonb_agg(x) from generate_series(1, 31) x) where user_id = 'a3400000-0000-0000-0000-000000000001'$$,
  '23514', null, '31번 넘는 방문은 표가 거부');
-- 브라우저는 표를 못 읽음
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3400000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$select journey from public.signup_attribution$$, '42501', null, '브라우저: 가입 경로 표 읽기 불가');
reset role;

-- 9. 관리자 회원 검색에 방문 기록과 경로가 같이 나옴
set local role service_role;
insert into t select 'adm', public.admin_search_members('wadiz340@test.local', 5);
select is((select jsonb_array_length(v->0->'attribution'->'journey') from t where k = 'adm'), 2, '관리자 검색: 방문 기록 2번');
select is((select v->0->>'signupSource' from t where k = 'adm'), 'wadiz', '관리자 검색: 가입 화면 출처 wadiz');
reset role;

select * from finish();
rollback;
