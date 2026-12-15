-- ============================================================================
-- 261215 대표 요청: "누가 어느 경로로 들어오고, 그중 누가 가입하고, 누가 뭘 샀는지" 를 모두 남긴다 (비회원 포함)
--
-- 방식
--   - 브라우저마다 무작위 방문자 번호(visitor_id, ga.js 가 localStorage latz_vid 에 만듦)를 하나 둔다.
--     이름/연락처/IP 주소는 적지 않는다. 같은 사람이라도 기기/브라우저가 다르면 번호가 다르다
--   1) site_pageviews : 페이지를 볼 때마다 한 줄 (방문자 번호, 방문(세션) 번호, 시각, 페이지, 들어온 사이트 host, UTM, ref, from, 기기 종류)
--   2) visitor_links   : 방문자 번호를 회원가입(user_id)·주문(order_id)과 잇는다. 이것으로 방문 → 가입 → 구매를 한 줄로 본다
--   3) order_attribution : 주문 한 건이 어디서 왔는지 (첫 방문 기록 + 주문 전 방문 기록 journey). 비회원 주문도 남는다
--   4) analytics 스키마의 보기(view) 3개: SQL Editor 에서 바로 조회용. analytics 스키마는 API(PostgREST)에 열려 있지 않다
--
-- 보관
--   - site_pageviews: 기록일부터 13개월 뒤 파기 (purge_old_pageviews, 예약 작업 expire-orders 가 하루 한 번꼴로 부름)
--   - visitor_links: 회원 탈퇴 시(user_id cascade), 주문 기록 파기 시(order_id cascade) 같이 지움
--   - order_attribution: 주문 기록과 같은 기간 (order_id cascade)
-- 모두 서버(service_role)만 쓰고 읽는다. 브라우저(anon, authenticated)는 직접 못 본다.
-- ============================================================================

-- 1. 페이지 방문 기록
create table if not exists public.site_pageviews (
  id            bigint generated always as identity primary key,
  visitor_id    uuid not null,
  session_id    uuid,
  viewed_at     timestamptz not null default now(),
  path          text not null check (char_length(path) between 1 and 200),
  ref_host      text check (char_length(ref_host) <= 100),
  utm_source    text check (char_length(utm_source) <= 100),
  utm_medium    text check (char_length(utm_medium) <= 100),
  utm_campaign  text check (char_length(utm_campaign) <= 100),
  utm_content   text check (char_length(utm_content) <= 100),
  utm_term      text check (char_length(utm_term) <= 100),
  ref_code      text check (char_length(ref_code) <= 50),
  from_tag      text check (char_length(from_tag) <= 50),
  device        text check (device in ('mobile', 'tablet', 'desktop'))
);
create index if not exists site_pageviews_visitor_idx on public.site_pageviews (visitor_id, viewed_at);
create index if not exists site_pageviews_viewed_idx  on public.site_pageviews (viewed_at);
alter table public.site_pageviews enable row level security;
revoke all on public.site_pageviews from anon, authenticated;
grant select, insert, delete on public.site_pageviews to service_role;
comment on table public.site_pageviews is '사이트 페이지 방문 기록 (방문자 번호 단위, 개인정보 없음). 13개월 뒤 파기';

-- 2. 방문자 번호 ↔ 회원·주문
create table if not exists public.visitor_links (
  id          bigint generated always as identity primary key,
  visitor_id  uuid not null,
  kind        text not null check (kind in ('signup', 'order')),
  user_id     uuid references auth.users(id) on delete cascade,
  order_id    uuid references public.orders(id) on delete cascade,
  linked_at   timestamptz not null default now(),
  check (user_id is not null or order_id is not null)
);
create unique index if not exists visitor_links_signup_uq on public.visitor_links (visitor_id, user_id) where kind = 'signup';
create unique index if not exists visitor_links_order_uq  on public.visitor_links (order_id) where kind = 'order';
create index if not exists visitor_links_visitor_idx on public.visitor_links (visitor_id);
create index if not exists visitor_links_user_idx    on public.visitor_links (user_id);
alter table public.visitor_links enable row level security;
revoke all on public.visitor_links from anon, authenticated;
grant select, insert, delete on public.visitor_links to service_role;
comment on table public.visitor_links is '방문자 번호(브라우저)를 회원가입·주문과 연결. 방문 → 가입 → 구매 추적용';

-- 3. 주문별 유입 경로 (비회원 포함)
create table if not exists public.order_attribution (
  order_id       uuid primary key references public.orders(id) on delete cascade,
  visitor_id     uuid,
  landing_path   text check (char_length(landing_path) <= 200),
  referrer_host  text check (char_length(referrer_host) <= 100),
  utm_source     text check (char_length(utm_source) <= 100),
  utm_medium     text check (char_length(utm_medium) <= 100),
  utm_campaign   text check (char_length(utm_campaign) <= 100),
  utm_content    text check (char_length(utm_content) <= 100),
  utm_term       text check (char_length(utm_term) <= 100),
  ref_code       text check (char_length(ref_code) <= 50),
  from_tag       text check (char_length(from_tag) <= 50),
  first_seen_at  timestamptz,
  journey        jsonb check (journey is null or (jsonb_typeof(journey) = 'array' and jsonb_array_length(journey) <= 30
                                                  and octet_length(journey::text) <= 60000)),
  recorded_at    timestamptz not null default now()
);
create index if not exists order_attribution_visitor_idx on public.order_attribution (visitor_id);
alter table public.order_attribution enable row level security;
revoke all on public.order_attribution from anon, authenticated;
grant select, insert, delete on public.order_attribution to service_role;
comment on table public.order_attribution is '주문 한 건의 유입 경로 (첫 방문 + 주문 전 방문 기록). 주문 기록과 같은 기간 보관';

-- 4. 기록 함수 (서버만)
create or replace function public.record_pageview(p_input jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_vid uuid; v_sid uuid;
  v_path text := left(nullif(btrim(p_input->>'path'), ''), 200);
begin
  if p_input is null or jsonb_typeof(p_input) <> 'object' or v_path is null then return; end if;
  begin
    v_vid := (p_input->>'vid')::uuid;
    v_sid := nullif(p_input->>'sid', '')::uuid;
  exception when others then return;
  end;
  if v_vid is null then return; end if;
  insert into public.site_pageviews
    (visitor_id, session_id, path, ref_host, utm_source, utm_medium, utm_campaign, utm_content, utm_term, ref_code, from_tag, device)
  values (v_vid, v_sid, v_path,
    left(nullif(btrim(p_input->>'ref_host'), ''), 100),
    left(nullif(btrim(p_input->>'utm_source'), ''), 100), left(nullif(btrim(p_input->>'utm_medium'), ''), 100),
    left(nullif(btrim(p_input->>'utm_campaign'), ''), 100), left(nullif(btrim(p_input->>'utm_content'), ''), 100),
    left(nullif(btrim(p_input->>'utm_term'), ''), 100), left(nullif(btrim(p_input->>'ref'), ''), 50),
    left(nullif(btrim(p_input->>'from'), ''), 50),
    case when p_input->>'device' in ('mobile', 'tablet', 'desktop') then p_input->>'device' end);
end $$;
revoke execute on function public.record_pageview(jsonb) from public, anon, authenticated;
grant execute on function public.record_pageview(jsonb) to service_role;

-- 가입 완료 때: 방문자 번호 ↔ 회원 (같은 짝은 한 번만)
create or replace function public.link_visitor_signup(p_user_id uuid, p_visitor_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user_id is null or p_visitor_id is null then return; end if;
  insert into public.visitor_links (visitor_id, kind, user_id) values (p_visitor_id, 'signup', p_user_id)
  on conflict (visitor_id, user_id) where kind = 'signup' do nothing;
end $$;
revoke execute on function public.link_visitor_signup(uuid, uuid) from public, anon, authenticated;
grant execute on function public.link_visitor_signup(uuid, uuid) to service_role;

-- 주문 생성 때: 주문 유입 경로 + 방문자 번호 ↔ 주문 (주문당 한 번, 덮어쓰지 않음)
create or replace function public.record_order_attribution(p_order_id uuid, p_input jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_at      timestamptz;
  v_vid     uuid;
  v_journey jsonb;
  v_user    uuid;
begin
  if p_order_id is null or p_input is null or jsonb_typeof(p_input) <> 'object' then return; end if;
  select user_id into v_user from public.orders where id = p_order_id;
  if not found then return; end if;
  begin v_vid := nullif(p_input->>'vid', '')::uuid; exception when others then v_vid := null; end;
  if (p_input->>'at') ~ '^[0-9]{10,13}$' then
    v_at := to_timestamp(((p_input->>'at')::numeric) / case when length(p_input->>'at') > 10 then 1000 else 1 end);
  end if;
  v_journey := p_input->'journey';
  if v_journey is not null and not (jsonb_typeof(v_journey) = 'array' and jsonb_array_length(v_journey) between 1 and 30
                                    and octet_length(v_journey::text) <= 60000) then
    v_journey := null;
  end if;
  insert into public.order_attribution
    (order_id, visitor_id, landing_path, referrer_host, utm_source, utm_medium, utm_campaign, utm_content, utm_term, ref_code, from_tag, first_seen_at, journey)
  values (p_order_id, v_vid,
    left(nullif(btrim(p_input->>'landing'), ''), 200), left(nullif(btrim(p_input->>'ref_host'), ''), 100),
    left(nullif(btrim(p_input->>'utm_source'), ''), 100), left(nullif(btrim(p_input->>'utm_medium'), ''), 100),
    left(nullif(btrim(p_input->>'utm_campaign'), ''), 100), left(nullif(btrim(p_input->>'utm_content'), ''), 100),
    left(nullif(btrim(p_input->>'utm_term'), ''), 100), left(nullif(btrim(p_input->>'ref'), ''), 50),
    left(nullif(btrim(p_input->>'from'), ''), 50), v_at, v_journey)
  on conflict (order_id) do nothing;
  if v_vid is not null then
    insert into public.visitor_links (visitor_id, kind, user_id, order_id) values (v_vid, 'order', v_user, p_order_id)
    on conflict (order_id) where kind = 'order' do nothing;
  end if;
end $$;
revoke execute on function public.record_order_attribution(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_order_attribution(uuid, jsonb) to service_role;

-- 13개월 지난 방문 기록 파기 (한 번에 최대 5만 줄)
create or replace function public.purge_old_pageviews()
returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  delete from public.site_pageviews
   where id in (select id from public.site_pageviews where viewed_at < now() - interval '13 months' limit 50000);
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke execute on function public.purge_old_pageviews() from public, anon, authenticated;
grant execute on function public.purge_old_pageviews() to service_role;

-- 5. 조회용 보기 (SQL Editor 전용. analytics 스키마는 API 에 열려 있지 않다)
create schema if not exists analytics;
revoke all on schema analytics from public, anon, authenticated;

-- 방문자마다 한 줄: 처음 온 곳, 방문·페이지 수, 가입 여부, 주문 수와 금액
create or replace view analytics.visitors as
with pv as (
  select visitor_id, min(viewed_at) first_seen, max(viewed_at) last_seen,
         count(*) pageviews, count(distinct session_id) visits
    from public.site_pageviews group by visitor_id
), first_pv as (
  select distinct on (visitor_id) visitor_id, path first_path, ref_host first_ref_host,
         utm_source first_utm_source, utm_medium first_utm_medium, utm_campaign first_utm_campaign, from_tag first_from, device
    from public.site_pageviews order by visitor_id, viewed_at
), su as (
  select distinct on (l.visitor_id) l.visitor_id, l.user_id, l.linked_at signed_up_at
    from public.visitor_links l where l.kind = 'signup' order by l.visitor_id, l.linked_at
), od as (
  select l.visitor_id, count(*) filter (where o.paid_at is not null) paid_orders,
         coalesce(sum(o.total) filter (where o.paid_at is not null), 0) paid_total,
         min(o.paid_at) first_paid_at
    from public.visitor_links l join public.orders o on o.id = l.order_id
   where l.kind = 'order' group by l.visitor_id
)
select pv.visitor_id, pv.first_seen, pv.last_seen, pv.visits, pv.pageviews,
       f.first_path, f.first_ref_host, f.first_utm_source, f.first_utm_medium, f.first_utm_campaign, f.first_from, f.device,
       su.user_id, p.email member_email, su.signed_up_at,
       coalesce(od.paid_orders, 0) paid_orders, coalesce(od.paid_total, 0) paid_total, od.first_paid_at
  from pv
  join first_pv f using (visitor_id)
  left join su using (visitor_id)
  left join public.profiles p on p.user_id = su.user_id
  left join od using (visitor_id);

-- 주문마다 한 줄: 누가(주문자) 어디서 와서 무엇을 샀나
create or replace view analytics.order_sources as
select o.order_no, o.buyer_type, o.status, o.paid_at, o.total,
       o.orderer_name, o.orderer_email,
       (select string_agg(i.name || ' x' || i.qty, ', ') from public.order_items i where i.order_id = o.id) items,
       a.landing_path, a.referrer_host, a.utm_source, a.utm_medium, a.utm_campaign, a.from_tag, a.first_seen_at,
       coalesce(jsonb_array_length(a.journey), 0) visits_before_order,
       a.visitor_id
  from public.orders o
  left join public.order_attribution a on a.order_id = o.id;

-- 날짜·들어온 곳별 방문 수 (한국 시간). 들어온 곳은 그 방문(세션)의 첫 페이지 기준
create or replace view analytics.daily_sources as
with s as (
  select distinct on (session_id) session_id, visitor_id, viewed_at,
         coalesce(utm_source, ref_host, '(직접/알 수 없음)') source
    from public.site_pageviews
   where session_id is not null
   order by session_id, viewed_at
), n as (
  select session_id, count(*) pageviews from public.site_pageviews where session_id is not null group by session_id
)
select (s.viewed_at at time zone 'Asia/Seoul')::date as day, s.source,
       count(distinct s.visitor_id) visitors, count(*) visits, sum(n.pageviews) pageviews
  from s join n using (session_id)
 group by 1, 2;

revoke all on all tables in schema analytics from public, anon, authenticated;
