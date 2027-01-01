-- ============================================================================
-- 270101 상세페이지 행동/스크롤/섹션별 도달률 + 이탈 지점 + 체류시간 + IP 해시 조회
--   - GA4에서 정책상 원문 IP 조회가 불가하므로, Supabase에서 안전하게 해시한 IP(ip_hash)로
--     동일 IP 반복 접속/세션/방문자를 묶어 조회할 수 있게 한다 (기존 처리방침 "원래 IP 주소는 저장하지 않는다" 준수).
--   - site_pageviews: ip_hash, os, browser 컬럼 추가
--   - site_page_events: 상세페이지 섹션 도달(section_view), 액션(action), 이탈 요약(page_exit) 기록
--   - analytics 뷰 3종:
--       1) analytics.detail_session_summary : 세션별 유입/기기/OS/브라우저/IP해시/체류시간/최대스크롤/이탈섹션/액션
--       2) analytics.detail_section_funnel  : 섹션별 도달 세션 수, 도달률(%), 이탈 세션 수, 이탈률(%)
--       3) analytics.ip_hash_sessions       : IP 해시별 세션 수, 페이지뷰 수, 총 체류시간, 유입 출처
-- ============================================================================

-- 1) site_pageviews 컬럼 확장 (기존 데이터 보존)
alter table public.site_pageviews
  add column if not exists ip_hash text check (ip_hash is null or ip_hash ~ '^[A-Za-z0-9_-]{16,64}$'),
  add column if not exists os text check (os is null or os ~ '^[a-z0-9_-]{1,20}$'),
  add column if not exists browser text check (browser is null or browser ~ '^[a-z0-9_-]{1,20}$');

create index if not exists site_pageviews_ip_hash_idx on public.site_pageviews (ip_hash, viewed_at) where ip_hash is not null;
create index if not exists site_pageviews_session_idx on public.site_pageviews (session_id, viewed_at) where session_id is not null;

-- record_pageview 갱신 (ip_hash, os, browser 추가)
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
    (visitor_id, session_id, path, ref_host, utm_source, utm_medium, utm_campaign, utm_content, utm_term, ref_code, from_tag, device, agent, ip_hash, os, browser)
  values (v_vid, v_sid, v_path,
    left(nullif(btrim(p_input->>'ref_host'), ''), 100),
    left(nullif(btrim(p_input->>'utm_source'), ''), 100), left(nullif(btrim(p_input->>'utm_medium'), ''), 100),
    left(nullif(btrim(p_input->>'utm_campaign'), ''), 100), left(nullif(btrim(p_input->>'utm_content'), ''), 100),
    left(nullif(btrim(p_input->>'utm_term'), ''), 100), left(nullif(btrim(p_input->>'ref'), ''), 50),
    left(nullif(btrim(p_input->>'from'), ''), 50),
    case when p_input->>'device' in ('mobile', 'tablet', 'desktop') then p_input->>'device' end,
    case when p_input->>'agent' ~ '^[a-z0-9-]{1,40}$' then p_input->>'agent' end,
    case when p_input->>'ip_hash' ~ '^[A-Za-z0-9_-]{16,64}$' then p_input->>'ip_hash' end,
    case when p_input->>'os' ~ '^[a-z0-9_-]{1,20}$' then p_input->>'os' end,
    case when p_input->>'browser' ~ '^[a-z0-9_-]{1,20}$' then p_input->>'browser' end);
end $$;
revoke execute on function public.record_pageview(jsonb) from public, anon, authenticated;
grant execute on function public.record_pageview(jsonb) to service_role;

-- 2) 상세 행동 이벤트 테이블
create table if not exists public.site_page_events (
  id             bigint generated always as identity primary key,
  visitor_id     uuid not null,
  session_id     uuid,
  path           text not null,
  ip_hash        text check (ip_hash is null or ip_hash ~ '^[A-Za-z0-9_-]{16,64}$'),
  event_type     text not null check (event_type in ('section_view', 'action', 'page_exit')),
  section_id     text check (section_id is null or section_id ~ '^[A-Za-z0-9_-]{1,40}$'),
  action_name    text check (action_name is null or action_name ~ '^[a-z0-9_-]{1,40}$'),
  max_scroll_pct smallint check (max_scroll_pct is null or (max_scroll_pct between 0 and 100)),
  dwell_ms       integer check (dwell_ms is null or (dwell_ms between 0 and 86400000)),
  meta           jsonb,
  created_at     timestamptz not null default now()
);

create index if not exists site_page_events_session_idx on public.site_page_events (session_id, created_at) where session_id is not null;
create index if not exists site_page_events_path_idx    on public.site_page_events (path, event_type, created_at);
create index if not exists site_page_events_ip_hash_idx on public.site_page_events (ip_hash, created_at) where ip_hash is not null;

alter table public.site_page_events enable row level security;
revoke all on public.site_page_events from anon, authenticated;
grant select, insert, delete on public.site_page_events to service_role;
comment on table public.site_page_events is '상세페이지 섹션 도달/스크롤/체류시간/이탈 섹션/인페이지 액션 (13개월 뒤 파기, 원문 IP 없음)';

create or replace function public.record_page_event(p_input jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_vid uuid; v_sid uuid;
  v_path text := left(nullif(btrim(p_input->>'path'), ''), 200);
  v_type text := nullif(btrim(p_input->>'event_type'), '');
  v_scroll smallint;
  v_dwell integer;
  v_meta jsonb;
begin
  if p_input is null or jsonb_typeof(p_input) <> 'object' or v_path is null then return; end if;
  if v_type not in ('section_view', 'action', 'page_exit') then return; end if;
  begin
    v_vid := (p_input->>'vid')::uuid;
    v_sid := nullif(p_input->>'sid', '')::uuid;
    v_scroll := nullif(p_input->>'max_scroll_pct', '')::smallint;
    v_dwell := nullif(p_input->>'dwell_ms', '')::integer;
  exception when others then return;
  end;
  if v_vid is null then return; end if;
  if v_scroll is not null and (v_scroll < 0 or v_scroll > 100) then v_scroll := null; end if;
  if v_dwell is not null and (v_dwell < 0 or v_dwell > 86400000) then v_dwell := null; end if;
  v_meta := case when jsonb_typeof(p_input->'meta') = 'object' and length((p_input->'meta')::text) <= 1000 then p_input->'meta' end;

  insert into public.site_page_events
    (visitor_id, session_id, path, ip_hash, event_type, section_id, action_name, max_scroll_pct, dwell_ms, meta)
  values (
    v_vid, v_sid, v_path,
    case when p_input->>'ip_hash' ~ '^[A-Za-z0-9_-]{16,64}$' then p_input->>'ip_hash' end,
    v_type,
    case when p_input->>'section_id' ~ '^[A-Za-z0-9_-]{1,40}$' then p_input->>'section_id' end,
    case when p_input->>'action_name' ~ '^[a-z0-9_-]{1,40}$' then p_input->>'action_name' end,
    v_scroll,
    v_dwell,
    v_meta
  );
end $$;
revoke execute on function public.record_page_event(jsonb) from public, anon, authenticated;
grant execute on function public.record_page_event(jsonb) to service_role;

-- 3) 분석용 SQL 뷰 (analytics 스키마, service_role/관리자 SQL 전용)
create schema if not exists analytics;

-- 3-1) 세션별 상세페이지 행동 요약 (어느 유입/기기/OS/브라우저/IP해시에서 몇 초 머물고 어디까지 스크롤/어디서 이탈했는지)
create or replace view analytics.detail_session_summary as
with first_pv as (
  select distinct on (session_id)
    session_id,
    visitor_id,
    ip_hash,
    path,
    device,
    os,
    browser,
    utm_source,
    utm_medium,
    utm_campaign,
    utm_content,
    ref_host,
    viewed_at as entered_at
  from public.site_pageviews
  where session_id is not null
    and path like '/shop/latz%'
    and agent is null
  order by session_id, viewed_at asc
),
ev_agg as (
  select
    session_id,
    max(max_scroll_pct) as max_scroll_pct,
    round(max(dwell_ms) / 1000.0, 1) as dwell_sec,
    array_agg(distinct section_id order by section_id) filter (where event_type = 'section_view' and section_id is not null) as sections_seen,
    array_agg(action_name order by created_at) filter (where event_type = 'action' and action_name is not null) as actions,
    count(*) filter (where event_type = 'action') as action_count,
    (array_agg(section_id order by created_at desc) filter (where event_type = 'page_exit' and section_id is not null))[1] as exit_section
  from public.site_page_events
  where session_id is not null
    and path like '/shop/latz%'
  group by session_id
)
select
  f.session_id,
  f.visitor_id,
  f.ip_hash,
  f.path,
  f.device,
  f.os,
  f.browser,
  f.utm_source,
  f.utm_medium,
  f.utm_campaign,
  f.utm_content,
  f.ref_host,
  f.entered_at,
  coalesce(e.dwell_sec, 0) as dwell_sec,
  coalesce(e.max_scroll_pct, 0) as max_scroll_pct,
  e.exit_section,
  e.sections_seen,
  e.actions,
  coalesce(e.action_count, 0) as action_count
from first_pv f
left join ev_agg e on e.session_id = f.session_id;

-- 3-2) 섹션별 도달률 및 이탈률 퍼널
create or replace view analytics.detail_section_funnel as
with total_sessions as (
  select count(distinct session_id) as n
  from public.site_pageviews
  where session_id is not null and path like '/shop/latz%' and agent is null
),
reached as (
  select section_id, count(distinct session_id) as sessions_reached
  from public.site_page_events
  where session_id is not null and path like '/shop/latz%' and event_type = 'section_view' and section_id is not null
  group by section_id
),
exited as (
  select section_id, count(distinct session_id) as exit_count
  from (
    select distinct on (session_id) session_id, section_id
    from public.site_page_events
    where session_id is not null and path like '/shop/latz%' and event_type = 'page_exit' and section_id is not null
    order by session_id, created_at desc
  ) x
  group by section_id
)
select
  coalesce(r.section_id, e.section_id) as section_id,
  coalesce(r.sessions_reached, 0) as sessions_reached,
  case when t.n > 0 then round(coalesce(r.sessions_reached, 0) * 100.0 / t.n, 1) else 0 end as reach_rate_pct,
  coalesce(e.exit_count, 0) as exit_count,
  case when t.n > 0 then round(coalesce(e.exit_count, 0) * 100.0 / t.n, 1) else 0 end as exit_rate_pct
from reached r
full outer join exited e on e.section_id = r.section_id
cross join total_sessions t
order by sessions_reached desc;

-- 3-3) IP 해시별 접속/세션 집계 (원문 IP 없이 동일 IP 반복/내부 접속/전환 전 행동 파악)
create or replace view analytics.ip_hash_sessions as
select
  ip_hash,
  count(distinct session_id) as sessions,
  count(distinct visitor_id) as visitors,
  count(*) as pageviews,
  min(viewed_at) as first_seen_at,
  max(viewed_at) as last_seen_at,
  array_agg(distinct device) filter (where device is not null) as devices,
  array_agg(distinct utm_source) filter (where utm_source is not null) as utm_sources,
  array_agg(distinct ref_host) filter (where ref_host is not null) as ref_hosts
from public.site_pageviews
where ip_hash is not null and agent is null
group by ip_hash
order by last_seen_at desc;

revoke all on analytics.detail_session_summary, analytics.detail_section_funnel, analytics.ip_hash_sessions from public, anon, authenticated;
grant select on analytics.detail_session_summary, analytics.detail_section_funnel, analytics.ip_hash_sessions to service_role;
