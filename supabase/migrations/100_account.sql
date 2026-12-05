-- ============================================================================
-- 묶음 ⓐ 인증·회원: 가입 완료(F1)·회원 탈퇴(F2) 서버 전용 RPC
-- security definer + service_role 만 실행. 브라우저는 실행 불가
-- ============================================================================

-- ----------------------------------------------------------------------------
-- F1 가입 완료: 필수 동의 기록 + 가입 완료·연령 확인 시각 + (켜져 있으면) 가입 쿠폰 발급. 멱등
--   p_consents 예: {"age_19":true,"terms":true,"privacy_notice":true,"marketing_use":false,"ad_email":true,"ad_kakao":false}
-- ----------------------------------------------------------------------------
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

  -- 가입 쿠폰 (is_active 일 때만, 1인 1회)
  select * into v_coupon from public.coupons
   where trigger = 'signup' and is_active
     and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
   order by created_at limit 1;
  if found then
    v_expires := now() + make_interval(days => coalesce(v_coupon.valid_days, 30));
    insert into public.coupon_issues (coupon_id, user_id, expires_at)
    values (v_coupon.id, p_user_id, v_expires)
    on conflict (coupon_id, user_id) do nothing
    returning id into v_issue_id;
    if v_issue_id is not null then
      return jsonb_build_object('already', false,
        'coupon', jsonb_build_object('name', v_coupon.name, 'expiresAt', v_expires));
    end if;
  end if;

  return jsonb_build_object('already', false, 'coupon', null);
end $$;

-- ----------------------------------------------------------------------------
-- F2 탈퇴 데이터 정리 (auth 계정 삭제 직전). 멱등
--   진행 중 주문(결제 완료·배송 준비·배송 중)이 있으면 거절
--   결제 대기 주문은 취소 + 쿠폰 예약 해제
--   주문·쿠폰 사용·응대 기록은 회원 연결만 끊고 보존(전자상거래법), 나머지 삭제
-- ----------------------------------------------------------------------------
create or replace function public.delete_account_data(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_in_progress int;
  v_cancelled   int;
begin
  select count(*) into v_in_progress from public.orders
   where user_id = p_user_id and status in ('paid','preparing','shipping');
  if v_in_progress > 0 then
    return jsonb_build_object('ok', false, 'reason', 'orders_in_progress', 'count', v_in_progress);
  end if;

  with c as (
    update public.orders
       set status = 'cancelled', cancelled_at = now(), cancel_reason = 'account_deleted'
     where user_id = p_user_id and status = 'pending_payment'
    returning id
  ), ev as (
    insert into public.order_events (order_id, from_status, to_status, actor, note)
    select id, 'pending_payment', 'cancelled', 'customer', 'account_deleted' from c
    returning order_id
  )
  select count(*) into v_cancelled from ev;

  update public.payments p set status = 'failed'
    from public.orders o
   where p.order_id = o.id and o.user_id = p_user_id and p.status = 'ready';

  -- 보존 대상: 회원 연결 끊기
  update public.orders
     set retained_reason = coalesce(retained_reason, 'ecommerce_law'),
         retain_until = coalesce(retain_until, ((now() at time zone 'Asia/Seoul')::date + interval '5 years')::date),
         user_id = null
   where user_id = p_user_id;
  update public.coupon_redemptions set user_id = null where user_id = p_user_id;
  update public.cs_notes set user_id = null where user_id = p_user_id;

  -- 삭제 대상
  -- 쿠폰 발급 줄 삭제 (사용 기록 coupon_redemptions 는 coupon_issue_id 가 NULL 이 되어 남음)
  delete from public.coupon_issues where user_id = p_user_id;
  delete from public.cart_items where user_id = p_user_id;
  delete from public.addresses where user_id = p_user_id;
  delete from public.identity_requests where user_id = p_user_id;
  delete from public.adult_verifications where user_id = p_user_id;
  delete from public.consents where user_id = p_user_id;
  delete from public.admin_roles where user_id = p_user_id;
  delete from public.profiles where user_id = p_user_id;

  return jsonb_build_object('ok', true, 'cancelledPending', v_cancelled);
end $$;

revoke execute on function public.complete_signup(uuid, jsonb, text, text, text) from public, anon, authenticated;
revoke execute on function public.delete_account_data(uuid) from public, anon, authenticated;
grant execute on function public.complete_signup(uuid, jsonb, text, text, text) to service_role;
grant execute on function public.delete_account_data(uuid) to service_role;
