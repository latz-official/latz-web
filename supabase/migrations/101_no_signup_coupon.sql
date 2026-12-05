-- ============================================================================
-- 261206 대표 결정: 가입 쿠폰 자동 지급 안 함.
--   첫 주문 10% 할인은 주문 묶음(ⓑ)이 본인인증 기준 1인 1회로 모든 구매자에게 적용한다.
--   그래서 complete_signup 은 동의 기록·가입 완료 시각만 남기고 쿠폰은 발급하지 않는다
--   (coupons 의 'SIGNUP' 줄이 is_active 로 바뀌어도 가입 때는 발급되지 않음).
--   응답 모양은 그대로 둔다: {"already": bool, "coupon": null}
--   create or replace 라서 실행 권한(service_role 만)은 100 에서 준 그대로 유지된다.
-- ============================================================================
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
  v_item     text;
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
    return jsonb_build_object('already', true, 'coupon', null);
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

  return jsonb_build_object('already', false, 'coupon', null);
end $$;
