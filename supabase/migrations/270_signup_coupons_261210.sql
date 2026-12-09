-- ============================================================================
-- 261210 대표 결정: 혜택을 "회원가입 시 쿠폰 지급"으로 바꾼다.
--   1) 가입하면 쿠폰 3장을 한 번에 발급 (첫 주문에만 사용, 가입 후 30일, 주문당 1장)
--        3,000원 (30,000원 이상 구매)
--        5,000원 (50,000원 이상 구매)
--       10,000원 (100,000원 이상 구매)
--      "구매 금액" = 상품 금액(배송비 제외). _coupon_discount 의 min_subtotal 비교 그대로
--      "첫 주문" = 결제된 주문(paid·preparing·shipping·delivered)이 없는 회원. _coupon_discount 의 first_order_only 그대로
--   2) 첫 주문 10% 자동 할인(261206 D7-1)은 끈다.
--      규칙은 지우지 않고 coupons 의 FIRST_ORDER 줄(is_active)로 켜고 끈다. 꺼져 있으면
--      _first_order_discount 가 {rate:0, eligible:false, discount:0, active:false} 를 돌려주고
--      quote_order·place_order 는 할인·할인 예약(first_order_claims)을 만들지 않는다.
--      켜면(update coupons set is_active = true where code = 'FIRST_ORDER') 200 의 동작 그대로 돌아온다.
--      이미 쌓인 first_order_claims(예약·사용 기록)는 그대로 둔다 (취소·환불·보관 기한 처리가 계속 씀)
--   3) 시연용 SIGNUP 줄(5,000원 / 33,000원 이상)은 꺼진 채로 둔다 (시험이 씀)
-- ============================================================================

-- 1. 가입 쿠폰 3종 (같은 code 가 있으면 값만 맞춤 → 다시 돌려도 안전)
insert into public.coupons (code, name, kind, value, max_discount, min_subtotal, applies_to_skus, trigger,
                            first_order_only, valid_days, restore_on_cancel, is_active) values
  ('SIGNUP_3000',  '가입 쿠폰 3,000원 (3만원 이상 첫 주문)',   'fixed',  3000, null,  30000, null, 'signup', true, 30, true, true),
  ('SIGNUP_5000',  '가입 쿠폰 5,000원 (5만원 이상 첫 주문)',   'fixed',  5000, null,  50000, null, 'signup', true, 30, true, true),
  ('SIGNUP_10000', '가입 쿠폰 10,000원 (10만원 이상 첫 주문)', 'fixed', 10000, null, 100000, null, 'signup', true, 30, true, true)
on conflict (code) do update set
  name = excluded.name, kind = excluded.kind, value = excluded.value, max_discount = excluded.max_discount,
  min_subtotal = excluded.min_subtotal, applies_to_skus = excluded.applies_to_skus, trigger = excluded.trigger,
  first_order_only = excluded.first_order_only, valid_days = excluded.valid_days,
  restore_on_cancel = excluded.restore_on_cancel, is_active = excluded.is_active;

-- 첫 주문 10% 스위치: 끔. 할인율은 이 줄의 value. 200 에 없던 최대 할인액은 쓰지 않으므로 비움
update public.coupons set is_active = false, max_discount = null, value = 10 where code = 'FIRST_ORDER';

-- 2. 가입 완료: 켜져 있는 가입 쿠폰을 모두 발급 (1인 1회: coupon_issues unique(coupon_id, user_id))
--    만료 = 가입 완료 시각 + valid_days(30일). 응답: {"already", "coupon"(첫 장, 옛 모양 유지), "coupons"(발급한 전부)}
create or replace function public.complete_signup(
  p_user_id          uuid,
  p_consents         jsonb,
  p_terms_version    text,
  p_privacy_version  text,
  p_marketing_version text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_profile  public.profiles%rowtype;
  v_coupon   public.coupons%rowtype;
  v_issue_id uuid;
  v_expires  timestamptz;
  v_item     text;
  v_issued   jsonb := '[]'::jsonb;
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
    return jsonb_build_object('already', true, 'coupon', null, 'coupons', '[]'::jsonb);
  end if;

  if coalesce((p_consents->>'age_19')::boolean, false) is not true
     or coalesce((p_consents->>'terms')::boolean, false) is not true
     or coalesce((p_consents->>'privacy_notice')::boolean, false) is not true then
    raise exception 'required_consents_missing' using errcode = 'check_violation';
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

  -- 가입 쿠폰: 켜져 있고 기간 안인 것 전부 (작은 금액부터)
  for v_coupon in
    select * from public.coupons
     where trigger = 'signup' and is_active
       and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
     order by value, created_at
  loop
    v_expires := now() + make_interval(days => coalesce(v_coupon.valid_days, 30));
    v_issue_id := null;
    insert into public.coupon_issues (coupon_id, user_id, expires_at)
    values (v_coupon.id, p_user_id, v_expires)
    on conflict (coupon_id, user_id) do nothing
    returning id into v_issue_id;
    if v_issue_id is not null then
      v_issued := v_issued || jsonb_build_object('name', v_coupon.name, 'expiresAt', v_expires);
    end if;
  end loop;

  return jsonb_build_object('already', false,
    'coupon', case when jsonb_array_length(v_issued) > 0 then v_issued->0 else null end,
    'coupons', v_issued);
end $$;
revoke execute on function public.complete_signup(uuid, jsonb, text, text, text) from public, anon, authenticated;
grant execute on function public.complete_signup(uuid, jsonb, text, text, text) to service_role;

-- 3. 첫 주문 할인: FIRST_ORDER 줄이 꺼져 있으면 대상 아님. 켜져 있으면 200 과 같은 규칙(할인율 = value)
create or replace function public._first_order_discount(p_ci_hash text, p_subtotal int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rate   int;
  v_claim  public.first_order_claims%rowtype;
  v_super  uuid;
begin
  select value into v_rate from public.coupons
   where code = 'FIRST_ORDER' and is_active and kind = 'percent'
     and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now());
  if v_rate is null then
    return jsonb_build_object('rate', 0, 'eligible', false, 'discount', 0, 'active', false);
  end if;
  if p_ci_hash is null then return jsonb_build_object('rate', v_rate, 'eligible', null, 'discount', 0); end if;
  select * into v_claim from public.first_order_claims where ci_hash = p_ci_hash and state in ('reserved','used');
  if found then
    if v_claim.state = 'reserved' and exists (
         select 1 from public.orders o where o.id = v_claim.order_id and o.status = 'pending_payment') then
      v_super := v_claim.order_id;
    else
      return jsonb_build_object('rate', v_rate, 'eligible', false, 'discount', 0);
    end if;
  end if;
  return jsonb_build_object('rate', v_rate, 'eligible', true,
    'discount', greatest(0, least(floor(p_subtotal * v_rate / 100.0)::int, p_subtotal - 100)),
    'supersedeOrderId', v_super);
end $$;
revoke execute on function public._first_order_discount(text, int) from public, anon, authenticated, service_role;
