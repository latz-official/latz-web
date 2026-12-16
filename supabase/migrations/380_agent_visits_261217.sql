-- ============================================================================
-- 261217 AI 에이전트 방문과 주문 구분 (에이전트 커머스 점검)
--   - site_pageviews.agent, order_attribution.agent : 서버가 User-Agent/서명 헤더로 알아본 AI 이름 (api/_lib/agents.js)
--     브라우저가 보낸 값은 받지 않는다 (서버가 붙임). 소문자/숫자/하이픈 40자까지
--   - record_pageview, record_order_attribution: agent 칸을 같이 적도록 다시 만든다 (나머지 동작은 360 과 같음)
--   - analytics.agent_daily: 날짜(한국)별로 AI 에이전트 방문, AI 서비스에서 들어온 방문(ref_host/utm_source), 그 주문
-- ============================================================================

alter table public.site_pageviews add column if not exists agent text
  check (agent is null or agent ~ '^[a-z0-9-]{1,40}$');
alter table public.order_attribution add column if not exists agent text
  check (agent is null or agent ~ '^[a-z0-9-]{1,40}$');
create index if not exists site_pageviews_agent_idx on public.site_pageviews (agent, viewed_at) where agent is not null;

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
    (visitor_id, session_id, path, ref_host, utm_source, utm_medium, utm_campaign, utm_content, utm_term, ref_code, from_tag, device, agent)
  values (v_vid, v_sid, v_path,
    left(nullif(btrim(p_input->>'ref_host'), ''), 100),
    left(nullif(btrim(p_input->>'utm_source'), ''), 100), left(nullif(btrim(p_input->>'utm_medium'), ''), 100),
    left(nullif(btrim(p_input->>'utm_campaign'), ''), 100), left(nullif(btrim(p_input->>'utm_content'), ''), 100),
    left(nullif(btrim(p_input->>'utm_term'), ''), 100), left(nullif(btrim(p_input->>'ref'), ''), 50),
    left(nullif(btrim(p_input->>'from'), ''), 50),
    case when p_input->>'device' in ('mobile', 'tablet', 'desktop') then p_input->>'device' end,
    case when p_input->>'agent' ~ '^[a-z0-9-]{1,40}$' then p_input->>'agent' end);
end $$;
revoke execute on function public.record_pageview(jsonb) from public, anon, authenticated;
grant execute on function public.record_pageview(jsonb) to service_role;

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
    (order_id, visitor_id, landing_path, referrer_host, utm_source, utm_medium, utm_campaign, utm_content, utm_term, ref_code, from_tag, first_seen_at, journey, agent)
  values (p_order_id, v_vid,
    left(nullif(btrim(p_input->>'landing'), ''), 200), left(nullif(btrim(p_input->>'ref_host'), ''), 100),
    left(nullif(btrim(p_input->>'utm_source'), ''), 100), left(nullif(btrim(p_input->>'utm_medium'), ''), 100),
    left(nullif(btrim(p_input->>'utm_campaign'), ''), 100), left(nullif(btrim(p_input->>'utm_content'), ''), 100),
    left(nullif(btrim(p_input->>'utm_term'), ''), 100), left(nullif(btrim(p_input->>'ref'), ''), 50),
    left(nullif(btrim(p_input->>'from'), ''), 50), v_at, v_journey,
    case when p_input->>'agent' ~ '^[a-z0-9-]{1,40}$' then p_input->>'agent' end)
  on conflict (order_id) do nothing;
  if v_vid is not null then
    insert into public.visitor_links (visitor_id, kind, user_id, order_id) values (v_vid, 'order', v_user, p_order_id)
    on conflict (order_id) where kind = 'order' do nothing;
  end if;
end $$;
revoke execute on function public.record_order_attribution(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_order_attribution(uuid, jsonb) to service_role;

-- 조회용 (SQL Editor 전용): 날짜별 AI 방문과 주문
--   kind 'agent'    : 서버가 알아본 AI 에이전트가 직접 읽은 것 (products.json, JS 를 돌리는 에이전트의 페이지 방문)
--   kind 'referral' : 사람이 AI 서비스 답변의 링크를 눌러 들어온 것 (들어온 사이트 또는 utm_source 가 AI 서비스)
create or replace view analytics.agent_daily as
with ai_hosts(h) as (
  values ('chatgpt.com'), ('chat.openai.com'), ('perplexity.ai'), ('www.perplexity.ai'), ('claude.ai'),
         ('gemini.google.com'), ('copilot.microsoft.com'), ('clova-x.naver.com'), ('cue.search.naver.com'), ('meta.ai'), ('www.meta.ai')
), pv as (
  select (viewed_at at time zone 'Asia/Seoul')::date as day,
         case when agent is not null then 'agent' else 'referral' end as kind,
         coalesce(agent, ref_host, utm_source) as source,
         visitor_id
    from public.site_pageviews
   where agent is not null or ref_host in (select h from ai_hosts) or utm_source in (select h from ai_hosts)
), od as (
  select (o.created_at at time zone 'Asia/Seoul')::date as day,
         case when a.agent is not null then 'agent' else 'referral' end as kind,
         coalesce(a.agent, a.referrer_host, a.utm_source) as source,
         count(*) as orders,
         count(*) filter (where o.paid_at is not null) as paid_orders,
         coalesce(sum(o.total) filter (where o.paid_at is not null), 0) as paid_total
    from public.order_attribution a join public.orders o on o.id = a.order_id
   where a.agent is not null or a.referrer_host in (select h from ai_hosts) or a.utm_source in (select h from ai_hosts)
   group by 1, 2, 3
), pvd as (
  select day, kind, source, count(*) as pageviews, count(distinct visitor_id) as visitors from pv group by 1, 2, 3
)
select coalesce(pvd.day, od.day) as day, coalesce(pvd.kind, od.kind) as kind, coalesce(pvd.source, od.source) as source,
       coalesce(pvd.pageviews, 0) as pageviews, coalesce(pvd.visitors, 0) as visitors,
       coalesce(od.orders, 0) as orders, coalesce(od.paid_orders, 0) as paid_orders, coalesce(od.paid_total, 0) as paid_total
  from pvd full join od on od.day = pvd.day and od.kind = pvd.kind and od.source is not distinct from pvd.source
 order by 1 desc, 2, 3;
revoke all on analytics.agent_daily from public, anon, authenticated;
comment on view analytics.agent_daily is 'AI 에이전트 방문(agent)과 AI 서비스 유입(referral)의 날짜별 방문/주문 (261217)';
