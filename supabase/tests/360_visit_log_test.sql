-- 360 (261215): 사이트 방문 기록(site_pageviews) + 방문자 번호 ↔ 가입·주문(visitor_links) + 주문 유입 경로(order_attribution)
--   주문 쪽은 서버 흐름 시험(tests/orders/visit-log.test.mjs)에서 실제 주문으로 확인한다
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('a3600000-0000-0000-0000-000000000001', 'visit360@test.local', 'authenticated', 'authenticated', '{}');

-- 브라우저(anon, authenticated)는 표·함수·보기 모두 못 씀
set local role anon;
select throws_ok($$select * from public.site_pageviews$$, '42501', null, 'anon: 방문 기록 표 못 읽음');
select throws_ok($$select public.record_pageview('{"vid":"a3600000-0000-0000-0000-0000000000aa","path":"/"}')$$, '42501', null, 'anon: 방문 기록 함수 못 부름');
select throws_ok($$select * from analytics.visitors$$, '42501', null, 'anon: 분석 보기 못 읽음');
reset role;
set local role authenticated;
select throws_ok($$select * from public.visitor_links$$, '42501', null, '회원: 방문자 연결 표 못 읽음');
select throws_ok($$select * from public.order_attribution$$, '42501', null, '회원: 주문 유입 표 못 읽음');
select throws_ok($$select public.record_order_attribution('a3600000-0000-0000-0000-000000000001', '{}')$$, '42501', null, '회원: 주문 유입 함수 못 부름');
select throws_ok($$select public.link_visitor_signup('a3600000-0000-0000-0000-000000000001', 'a3600000-0000-0000-0000-0000000000aa')$$, '42501', null, '회원: 가입 연결 함수 못 부름');
reset role;

set local role service_role;
-- 방문 3번: 인스타 광고로 들어와 두 페이지, 다음 방문은 네이버 검색
select lives_ok($$select public.record_pageview('{"vid":"a3600000-0000-0000-0000-0000000000aa","sid":"a3600000-0000-0000-0000-0000000000b1","path":"/","utm_source":"instagram","utm_medium":"paid","utm_campaign":"2612","device":"mobile"}')$$, '방문 기록 1');
select lives_ok($$select public.record_pageview('{"vid":"a3600000-0000-0000-0000-0000000000aa","sid":"a3600000-0000-0000-0000-0000000000b1","path":"/shop/latz/?n=24","device":"mobile"}')$$, '방문 기록 2');
select lives_ok($$select public.record_pageview('{"vid":"a3600000-0000-0000-0000-0000000000aa","sid":"a3600000-0000-0000-0000-0000000000b2","path":"/faq/","ref_host":"m.search.naver.com","device":"desktop"}')$$, '방문 기록 3');
-- 틀린 값은 조용히 버림 (오류 없이)
select lives_ok($$select public.record_pageview('{"vid":"not-a-uuid","path":"/"}')$$, '방문자 번호가 틀리면 버림');
select lives_ok($$select public.record_pageview('{"vid":"a3600000-0000-0000-0000-0000000000aa"}')$$, '페이지 없으면 버림');
select lives_ok($$select public.record_pageview('{"vid":"a3600000-0000-0000-0000-0000000000aa","path":"/x","device":"fridge"}')$$, '모르는 기기 종류는 비움');
select is((select count(*)::int from public.site_pageviews where visitor_id = 'a3600000-0000-0000-0000-0000000000aa'), 4, '맞는 방문 기록 4줄만 남음');
select is((select device from public.site_pageviews where visitor_id = 'a3600000-0000-0000-0000-0000000000aa' and path = '/x'), null, '모르는 기기 → NULL');

-- 가입 연결 (같은 짝은 한 번만)
select lives_ok($$select public.link_visitor_signup('a3600000-0000-0000-0000-000000000001', 'a3600000-0000-0000-0000-0000000000aa')$$, '가입 연결');
select lives_ok($$select public.link_visitor_signup('a3600000-0000-0000-0000-000000000001', 'a3600000-0000-0000-0000-0000000000aa')$$, '같은 짝 다시 → 오류 없음');
select is((select count(*)::int from public.visitor_links where visitor_id = 'a3600000-0000-0000-0000-0000000000aa' and kind = 'signup'), 1, '가입 연결 한 줄');

-- 없는 주문의 유입 기록은 무시
select lives_ok($$select public.record_order_attribution('a3600000-0000-0000-0000-0000000000ff', '{"vid":"a3600000-0000-0000-0000-0000000000aa"}')$$, '없는 주문 → 오류 없음');
select is((select count(*)::int from public.order_attribution where order_id = 'a3600000-0000-0000-0000-0000000000ff'), 0, '없는 주문은 기록 안 함');
reset role;

-- 분석 보기 (SQL Editor = postgres)
select is((select visits::int || ':' || pageviews::int || ':' || first_utm_source || ':' || first_path || ':' || device
             from analytics.visitors where visitor_id = 'a3600000-0000-0000-0000-0000000000aa'),
  '2:4:instagram:/:mobile', '방문자 요약: 방문 2번(번호 없는 1줄 제외), 페이지 4, 처음 인스타 광고, 첫 페이지 /, 휴대폰');
select is((select member_email from analytics.visitors where visitor_id = 'a3600000-0000-0000-0000-0000000000aa'), 'visit360@test.local', '방문자 요약: 가입한 회원 이메일');
select ok((select visits from analytics.daily_sources where source = 'm.search.naver.com' and day = (now() at time zone 'Asia/Seoul')::date) >= 1,
  '날짜별 들어온 곳: 네이버 검색 방문 1번 이상');

-- 13개월 지난 기록 파기
update public.site_pageviews set viewed_at = now() - interval '14 months'
 where visitor_id = 'a3600000-0000-0000-0000-0000000000aa' and path = '/x';
set local role service_role;
select ok(public.purge_old_pageviews() >= 1, '13개월 지난 기록 파기');
reset role;
select is((select count(*)::int from public.site_pageviews where visitor_id = 'a3600000-0000-0000-0000-0000000000aa'), 3, '파기 뒤 3줄');

-- 탈퇴(회원 삭제) → 가입 연결도 지워짐
delete from auth.users where id = 'a3600000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.visitor_links where visitor_id = 'a3600000-0000-0000-0000-0000000000aa'), 0, '탈퇴 시 연결 삭제');

select * from finish();
rollback;
