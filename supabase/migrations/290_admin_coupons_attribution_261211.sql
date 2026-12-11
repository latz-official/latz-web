-- 261211 쿠폰 관리자 화면(/admin/coupons/)과 가입 경로 기록
--   1) signup_attribution: 가입한 회원이 처음 어디로 들어왔는지(UTM, 유입 사이트, 첫 페이지, 링크 꼬리표)
--      브라우저가 첫 방문 때 적어 둔 값을 가입 완료 때 서버가 한 번 기록한다 (이미 있으면 덮어쓰지 않음)
--   2) record_signup_attribution(user, input)       가입 경로 기록
--   3) admin_search_members(q, limit)               회원 찾기(이메일/이름/전화/주문번호) + 가입 경로 + 쿠폰 + 주문 요약
--   4) admin_grant_coupons(...)                     한 회원에게 쿠폰 N장 발급 (한 쿠폰은 회원당 1번만 발급되는 규칙 때문에
--                                                   장수만큼 1회용 쿠폰(trigger 'manual')을 만들어 한 장씩 준다)
--   5) admin_revoke_coupon(issue, admin)            안 쓴 쿠폰 회수
-- 모두 서버(service_role)만 실행한다. 관리자 확인(역할, 2단계 인증)과 작업 기록은 api/admin/coupons/* 가 한다.

create table public.signup_attribution (
  user_id        uuid primary key references auth.users(id) on delete cascade,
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
  recorded_at    timestamptz not null default now()
);
alter table public.signup_attribution enable row level security;
revoke all on public.signup_attribution from anon, authenticated;

create or replace function public.record_signup_attribution(p_user_id uuid, p_input jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_at timestamptz;
begin
  if p_user_id is null or p_input is null or jsonb_typeof(p_input) <> 'object' then return; end if;
  if (p_input->>'at') ~ '^[0-9]{10,13}$' then
    v_at := to_timestamp(((p_input->>'at')::numeric) / case when length(p_input->>'at') > 10 then 1000 else 1 end);
  end if;
  insert into public.signup_attribution
    (user_id, landing_path, referrer_host, utm_source, utm_medium, utm_campaign, utm_content, utm_term, ref_code, from_tag, first_seen_at)
  values (p_user_id,
    left(nullif(btrim(p_input->>'landing'), ''), 200), left(nullif(btrim(p_input->>'ref_host'), ''), 100),
    left(nullif(btrim(p_input->>'utm_source'), ''), 100), left(nullif(btrim(p_input->>'utm_medium'), ''), 100),
    left(nullif(btrim(p_input->>'utm_campaign'), ''), 100), left(nullif(btrim(p_input->>'utm_content'), ''), 100),
    left(nullif(btrim(p_input->>'utm_term'), ''), 100), left(nullif(btrim(p_input->>'ref'), ''), 50),
    left(nullif(btrim(p_input->>'from'), ''), 50), v_at)
  on conflict (user_id) do nothing;
end $$;
revoke execute on function public.record_signup_attribution(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_signup_attribution(uuid, jsonb) to service_role;

-- 회원 찾기. q 가 비어 있으면 최근 가입순. 이메일/이름/전화(숫자만)/회원 id/주문번호/주문자 전화·이름으로 찾는다
create or replace function public.admin_search_members(p_q text, p_limit int default 20)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_q      text := nullif(btrim(coalesce(p_q, '')), '');
  v_like   text;
  v_digits text;
  v_limit  int := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_out    jsonb;
begin
  if v_q is not null then
    v_like   := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_digits := nullif(regexp_replace(v_q, '[^0-9]', '', 'g'), '');
  end if;

  select coalesce(jsonb_agg(m order by (m->>'createdAt') desc), '[]'::jsonb) into v_out from (
    select jsonb_build_object(
      'userId', p.user_id,
      'createdAt', p.created_at,
      'signupDone', p.signup_completed_at is not null,
      'name', p.display_name, 'email', p.email, 'phone', p.phone,
      'provider', u.raw_app_meta_data->>'provider',
      'signupSource', u.raw_user_meta_data->>'signup_source',
      'lastSignInAt', u.last_sign_in_at,
      'attribution', (select to_jsonb(a) - 'user_id' from public.signup_attribution a where a.user_id = p.user_id),
      'orders', (select jsonb_build_object('paidCount', count(*) filter (where o.status in ('paid','preparing','shipping','delivered')),
                         'paidTotal', coalesce(sum(o.total) filter (where o.status in ('paid','preparing','shipping','delivered')), 0),
                         'lastOrderNo', (array_agg(o.order_no order by o.created_at desc))[1])
                   from public.orders o where o.user_id = p.user_id),
      'coupons', coalesce((select jsonb_agg(jsonb_build_object(
                    'issueId', i.id, 'code', c.code, 'name', c.name, 'kind', c.kind, 'value', c.value,
                    'minSubtotal', c.min_subtotal, 'status', case when i.status = 'available' and i.expires_at <= now() then 'expired' else i.status end,
                    'issuedAt', i.issued_at, 'expiresAt', i.expires_at) order by i.issued_at desc)
                  from public.coupon_issues i join public.coupons c on c.id = i.coupon_id where i.user_id = p.user_id), '[]'::jsonb)
    ) as m
    from public.profiles p
    join auth.users u on u.id = p.user_id
    where v_q is null
       or p.email ilike v_like or p.display_name ilike v_like
       or (v_digits is not null and length(v_digits) >= 4 and regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g') like '%' || v_digits || '%')
       or p.user_id::text = lower(v_q)
       or p.user_id in (select o.user_id from public.orders o
                         where o.user_id is not null
                           and (o.order_no = upper(v_q) or o.orderer_name = v_q
                                or (v_digits is not null and length(v_digits) >= 8 and o.orderer_phone = v_digits)))
    order by p.created_at desc
    limit v_limit
  ) s;
  return v_out;
end $$;
revoke execute on function public.admin_search_members(text, int) from public, anon, authenticated;
grant execute on function public.admin_search_members(text, int) to service_role;

-- 쿠폰 N장 발급. 쿠폰 한 종류는 회원당 1번만 줄 수 있어서(coupon_issues unique) 장수만큼 1회용 쿠폰을 만든다.
--   p_kind 'percent'(1~100) | 'fixed'(원), 유효기간은 발급일부터 p_valid_days 일, 이름은 50자까지(장수가 2 이상이면 (1/2) 가 붙음)
--   반환: { ok:true, issued:[{issueId, code, name, expiresAt}] } 또는 { ok:false, error }
create or replace function public.admin_grant_coupons(
  p_user_id uuid, p_count int, p_kind text, p_value int, p_min_subtotal int, p_valid_days int, p_name text, p_admin_user_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_name   text := nullif(btrim(coalesce(p_name, '')), '');
  v_n      int;
  v_code   text;
  v_cid    uuid;
  v_iid    uuid;
  v_exp    timestamptz;
  v_label  text;
  v_issued jsonb := '[]'::jsonb;
begin
  if p_user_id is null or p_admin_user_id is null then return jsonb_build_object('ok', false, 'error', 'invalid_input'); end if;
  if p_kind not in ('percent', 'fixed') or p_count is null or p_count not between 1 and 10
     or p_value is null or p_value < 1 or (p_kind = 'percent' and p_value > 100) or (p_kind = 'fixed' and p_value < 100)
     or coalesce(p_min_subtotal, 0) < 0 or p_valid_days is null or p_valid_days not between 1 and 365
     or v_name is null or char_length(v_name) > 50 then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;
  if not exists (select 1 from public.profiles where user_id = p_user_id) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  for v_n in 1..p_count loop
    v_code := 'ADM' || to_char(now() at time zone 'Asia/Seoul', 'YYMMDD') || '_' || upper(substr(md5(random()::text || clock_timestamp()::text || v_n::text), 1, 6));
    v_label := case when p_count > 1 then v_name || ' (' || v_n || '/' || p_count || ')' else v_name end;
    insert into public.coupons (code, name, kind, value, min_subtotal, trigger, first_order_only, valid_days, total_limit, restore_on_cancel, is_active)
    values (v_code, v_label, p_kind, p_value, coalesce(p_min_subtotal, 0), 'manual', false, p_valid_days, 1, true, true)
    returning id into v_cid;
    v_exp := now() + make_interval(days => p_valid_days);
    insert into public.coupon_issues (coupon_id, user_id, expires_at) values (v_cid, p_user_id, v_exp) returning id into v_iid;
    v_issued := v_issued || jsonb_build_object('issueId', v_iid, 'code', v_code, 'name', v_label, 'expiresAt', v_exp);
  end loop;
  return jsonb_build_object('ok', true, 'issued', v_issued);
end $$;
revoke execute on function public.admin_grant_coupons(uuid, int, text, int, int, int, text, uuid) from public, anon, authenticated;
grant execute on function public.admin_grant_coupons(uuid, int, text, int, int, int, text, uuid) to service_role;

-- 안 쓴 쿠폰 회수 (사용 가능 상태만. 결제 중(reserved)이거나 이미 쓴 쿠폰은 건드리지 않는다)
create or replace function public.admin_revoke_coupon(p_issue_id uuid, p_admin_user_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_issue public.coupon_issues%rowtype;
begin
  if p_issue_id is null or p_admin_user_id is null then return jsonb_build_object('ok', false, 'error', 'invalid_input'); end if;
  select * into v_issue from public.coupon_issues where id = p_issue_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_issue.status <> 'available' then
    return jsonb_build_object('ok', false, 'error', 'invalid_status', 'status', v_issue.status);
  end if;
  update public.coupon_issues set status = 'revoked' where id = p_issue_id;
  return jsonb_build_object('ok', true, 'issueId', p_issue_id, 'userId', v_issue.user_id, 'couponId', v_issue.coupon_id);
end $$;
revoke execute on function public.admin_revoke_coupon(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_revoke_coupon(uuid, uuid) to service_role;
