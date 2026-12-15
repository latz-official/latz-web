-- ============================================================================
-- 261215 대표 결정: 가입한 경로(가입 화면)에 따라 가입 쿠폰을 다르게 자동 발급 + 가입 전 유입 경로 전체 기록
--
-- 1) 경로별 가입 쿠폰
--    - 모든 가입자: 지금처럼 trigger 'signup' 쿠폰 (3천·5천·1만·2천원, 6+2박스 전용 2만원) — 바꾸지 않음
--    - 와디즈 동봉물 QR(/signup/wadiz/)에서 시작한 가입: 위 쿠폰 + 와디즈 서포터 전용 20,000원 1장 더
--        20,000원 정액 / 상품 금액 100,000원 이상 / 첫 주문 제한 없음 / 받은 날부터 60일
--        12월 25일까지 가입을 마친 사람만 (2026-12-26 00:00 KST 부터 발급 안 함)
--        이미 가입한 회원에게는 소급하지 않음 (새 가입자만, 대표 261215)
--    - 쿠폰마다 두 칸을 더한다
--        signup_sources text[] : NULL = 모든 가입자, 값이 있으면 그 경로에서 시작한 가입에만 발급
--        signup_until timestamptz : 이 시각 전에 가입을 마친 사람에게만 발급 (쿠폰을 쓰는 기간 ends_at 과는 별개.
--                                   ends_at 은 200 의 주문 계산에서 사용까지 막으므로 가입 마감에는 쓰면 안 된다)
--    - 가입 경로 값: auth.users.raw_user_meta_data.signup_source (account.js 가 가입 화면에서 적음).
--      그 값이 없으면 가입 완료 요청이 보낸 p_source 를 쓰고, 회원 정보에도 옮겨 적는다
--      주의: 이 값은 브라우저가 정하는 값이다. QR 주소 자체가 공개 링크라 그 주소로 가입하면 누구나 받는 구조이고,
--            한 회원이 가입 쿠폰을 받는 것은 가입 완료 때 한 번뿐이다(signup_completed_at, coupon_issues unique)
--
-- 2) 가입 전 유입 경로 전체 (journey)
--    - signup_attribution.journey jsonb: 가입 전 방문(세션)마다 들어온 곳(사이트·UTM·ref·from)과 본 페이지 순서
--      브라우저(ga.js)가 localStorage 에 90일 모아 두었다가 가입 완료 때 보낸다. 첫 기록만 남긴다(덮어쓰지 않음)
--    - 관리자 회원 검색(admin_search_members)은 attribution 전체를 돌려주므로 따로 고치지 않아도 journey 가 같이 나온다
-- ============================================================================

-- 1. 쿠폰 칸 추가
alter table public.coupons
  add column if not exists signup_sources text[]
    check (signup_sources is null or (cardinality(signup_sources) between 1 and 20)),
  add column if not exists signup_until timestamptz;
comment on column public.coupons.signup_sources is '가입 쿠폰을 받을 가입 경로(가입 화면 출처). NULL = 모든 가입자';
comment on column public.coupons.signup_until   is '이 시각 전에 가입을 마친 사람에게만 가입 쿠폰 발급. 쿠폰 사용 기간(ends_at)과 별개';

-- 2. 와디즈 서포터 전용 쿠폰
insert into public.coupons (code, name, kind, value, max_discount, min_subtotal, applies_to_skus, trigger,
                            first_order_only, valid_days, restore_on_cancel, is_active, signup_sources, signup_until) values
  ('WADIZ_20000', '와디즈 서포터 전용 쿠폰 20,000원 (10만원 이상)', 'fixed', 20000, null, 100000, null, 'signup',
   false, 60, true, true, array['wadiz'], '2026-12-26 00:00:00+09')
on conflict (code) do update set
  name = excluded.name, kind = excluded.kind, value = excluded.value, max_discount = excluded.max_discount,
  min_subtotal = excluded.min_subtotal, applies_to_skus = excluded.applies_to_skus, trigger = excluded.trigger,
  first_order_only = excluded.first_order_only, valid_days = excluded.valid_days,
  restore_on_cancel = excluded.restore_on_cancel, is_active = excluded.is_active,
  signup_sources = excluded.signup_sources, signup_until = excluded.signup_until;

-- 3. 가입 완료: 경로에 맞는 쿠폰만 발급 (270 과 같고, 경로 확인과 p_source 만 더함)
--    인자가 늘어 예전 5개짜리 함수는 지운다 (p_source 기본값 NULL 이라 5개로 부르던 곳은 그대로 동작)
drop function if exists public.complete_signup(uuid, jsonb, text, text, text);
create or replace function public.complete_signup(
  p_user_id          uuid,
  p_consents         jsonb,
  p_terms_version    text,
  p_privacy_version  text,
  p_marketing_version text,
  p_source           text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_profile  public.profiles%rowtype;
  v_coupon   public.coupons%rowtype;
  v_issue_id uuid;
  v_expires  timestamptz;
  v_item     text;
  v_issued   jsonb := '[]'::jsonb;
  v_source   text;
begin
  select * into v_profile from public.profiles where user_id = p_user_id for update;
  if not found then
    -- 가입 트리거보다 먼저 불린 드문 경우를 위해 만든다
    insert into public.profiles (user_id, email)
    select id, left(email, 254) from auth.users where id = p_user_id
    returning * into v_profile;
    if not found then raise exception 'user_not_found' using errcode = 'no_data_found'; end if;
  end if;

  if v_profile.signup_completed_at is not null then
    return jsonb_build_object('already', true, 'coupon', null, 'coupons', '[]'::jsonb, 'source', null);
  end if;

  if coalesce((p_consents->>'age_19')::boolean, false) is not true
     or coalesce((p_consents->>'terms')::boolean, false) is not true
     or coalesce((p_consents->>'privacy_notice')::boolean, false) is not true then
    raise exception 'required_consents_missing' using errcode = 'check_violation';
  end if;

  -- 가입 경로: 회원 정보에 적힌 값이 먼저, 없으면 이번 요청 값. 모양이 맞지 않으면 경로 없음으로 본다
  select u.raw_user_meta_data->>'signup_source' into v_source from auth.users u where u.id = p_user_id;
  if v_source is null or v_source !~ '^[a-z0-9_-]{1,20}$' then
    v_source := case when p_source ~ '^[a-z0-9_-]{1,20}$' then p_source end;
    if v_source is not null then
      update auth.users
         set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
                                  || jsonb_build_object('signup_source', v_source, 'signup_source_by', 'complete_signup')
       where id = p_user_id;
    end if;
  end if;

  insert into public.consents (user_id, item, version, agreed, source) values
    (p_user_id, 'age_19',         p_terms_version,   true, 'signup'),
    (p_user_id, 'terms',          p_terms_version,   true, 'signup'),
    (p_user_id, 'privacy_notice', p_privacy_version, true, 'signup');

  -- 선택 항목: 보낸 것만 그대로 기록 (동의·미동의 모두 남겨 입증 자료로)
  foreach v_item in array array['marketing_use','ad_email','ad_kakao'] loop
    if p_consents ? v_item then
      insert into public.consents (user_id, item, version, agreed, source)
      values (p_user_id, v_item, p_marketing_version, coalesce((p_consents->>v_item)::boolean, false), 'signup');
    end if;
  end loop;

  update public.profiles
     set signup_completed_at = now(), age_self_declared_at = now()
   where user_id = p_user_id;

  -- 가입 쿠폰: 켜져 있고 기간 안이고, 이 가입 경로가 받을 수 있는 것 전부 (작은 금액부터)
  for v_coupon in
    select * from public.coupons
     where trigger = 'signup' and is_active
       and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
       and (signup_until is null or now() < signup_until)
       and (signup_sources is null or (v_source is not null and v_source = any(signup_sources)))
     order by value, created_at
  loop
    v_expires := now() + make_interval(days => coalesce(v_coupon.valid_days, 30));
    v_issue_id := null;
    insert into public.coupon_issues (coupon_id, user_id, expires_at)
    values (v_coupon.id, p_user_id, v_expires)
    on conflict (coupon_id, user_id) do nothing
    returning id into v_issue_id;
    if v_issue_id is not null then
      v_issued := v_issued || jsonb_build_object('code', v_coupon.code, 'name', v_coupon.name, 'kind', v_coupon.kind,
                                                 'value', v_coupon.value, 'minSubtotal', v_coupon.min_subtotal,
                                                 'expiresAt', v_expires);
    end if;
  end loop;

  return jsonb_build_object('already', false,
    'coupon', case when jsonb_array_length(v_issued) > 0 then v_issued->0 else null end,
    'coupons', v_issued, 'source', v_source);
end $$;
revoke execute on function public.complete_signup(uuid, jsonb, text, text, text, text) from public, anon, authenticated;
grant execute on function public.complete_signup(uuid, jsonb, text, text, text, text) to service_role;

-- 4. 가입 전 유입 경로 전체
alter table public.signup_attribution
  add column if not exists journey jsonb
    check (journey is null or (jsonb_typeof(journey) = 'array' and jsonb_array_length(journey) <= 30
                               and octet_length(journey::text) <= 60000));
comment on column public.signup_attribution.journey is
  '가입 전 방문 기록(오래된 것부터, 최대 30번). [{at, ref_host, utm_source…, ref, from, pages:[{p, t}]}]';

-- 290 과 같고 journey 를 같이 넣는다 (모양이 다르면 journey 만 버리고 나머지는 기록)
create or replace function public.record_signup_attribution(p_user_id uuid, p_input jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_at      timestamptz;
  v_journey jsonb := p_input->'journey';
begin
  if p_user_id is null or p_input is null or jsonb_typeof(p_input) <> 'object' then return; end if;
  if (p_input->>'at') ~ '^[0-9]{10,13}$' then
    v_at := to_timestamp(((p_input->>'at')::numeric) / case when length(p_input->>'at') > 10 then 1000 else 1 end);
  end if;
  if v_journey is not null and not (jsonb_typeof(v_journey) = 'array' and jsonb_array_length(v_journey) between 1 and 30
                                    and octet_length(v_journey::text) <= 60000) then
    v_journey := null;
  end if;
  insert into public.signup_attribution
    (user_id, landing_path, referrer_host, utm_source, utm_medium, utm_campaign, utm_content, utm_term, ref_code, from_tag, first_seen_at, journey)
  values (p_user_id,
    left(nullif(btrim(p_input->>'landing'), ''), 200), left(nullif(btrim(p_input->>'ref_host'), ''), 100),
    left(nullif(btrim(p_input->>'utm_source'), ''), 100), left(nullif(btrim(p_input->>'utm_medium'), ''), 100),
    left(nullif(btrim(p_input->>'utm_campaign'), ''), 100), left(nullif(btrim(p_input->>'utm_content'), ''), 100),
    left(nullif(btrim(p_input->>'utm_term'), ''), 100), left(nullif(btrim(p_input->>'ref'), ''), 50),
    left(nullif(btrim(p_input->>'from'), ''), 50), v_at, v_journey)
  on conflict (user_id) do nothing;
end $$;
revoke execute on function public.record_signup_attribution(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_signup_attribution(uuid, jsonb) to service_role;
