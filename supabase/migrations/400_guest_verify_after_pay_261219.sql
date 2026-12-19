-- 261219 비회원: 결제 → 본인인증 → 발송 (대표 "결제 하고, 본인인증 해야지만 받아볼 수 있도록 순서를 바꿔")
--
-- 바뀌는 것 (비회원만. 회원은 그대로 '결제 전 1년 1회 인증')
--  1) 비회원은 본인인증 없이 주문·결제할 수 있다 (서버가 verifyAfterPay 를 붙였을 때만. 예전 방식 '인증 뒤 주문'도 그대로 됨)
--  2) 결제되면 adult_due_at = 결제 + 24시간. 그 안에 인증하지 않으면 예약 작업이 전액 자동 취소
--  3) 본인인증 전에는 배송 준비·출고로 못 넘어감 (트리거가 막음)
--  4) 인증 결과: 만 19세 미만 → 서버가 즉시 전액 취소 / 성인 → 주문에 인증 기록,
--     첫 주문이면(CI 기준 1인 1회) 첫 주문 할인만큼 부분 환불 (attach_guest_identity 가 할인 줄을 잡고 금액을 돌려줌)
--
-- 되돌리기: 서버 설정 GUEST_VERIFY_AFTER_PAY=false 이면 예전처럼 비회원도 결제 전 인증 (이 마이그레이션은 그대로 둬도 됨)

-- ----------------------------------------------------------------------------
-- 1. 주문의 성인 확인 칸: 비회원 결제 뒤 인증 대기 동안 비어 있을 수 있음
-- ----------------------------------------------------------------------------
alter table public.orders alter column adult_verified_at drop not null;
alter table public.orders alter column adult_verification_id drop not null;
alter table public.orders add column adult_due_at timestamptz;   -- 결제 뒤 인증 기한 (인증되면 null)
alter table public.orders add constraint orders_adult_pair
  check ((adult_verified_at is null) = (adult_verification_id is null));
alter table public.orders add constraint orders_adult_guest_only
  check (adult_verified_at is not null or buyer_type = 'guest');
create index orders_adult_due on public.orders (adult_due_at) where adult_verified_at is null and adult_due_at is not null;

comment on column public.orders.adult_due_at is
  '261219 비회원 결제 뒤 본인인증 기한(결제+24시간). 지나면 예약 작업이 전액 취소. 인증되면 null';

-- ----------------------------------------------------------------------------
-- 2. 결제 확정 때 기한 걸기 + 인증 전 출고 막기
-- ----------------------------------------------------------------------------
create or replace function public.orders_adult_gate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = old.status then return new; end if;
  if new.status = 'paid' and new.adult_verified_at is null then
    new.adult_due_at := coalesce(new.paid_at, now()) + interval '24 hours';
  end if;
  if new.status in ('preparing','shipping','delivered') and new.adult_verified_at is null then
    raise exception 'adult_unverified' using errcode = 'P0001';
  end if;
  return new;
end $$;
-- 이름 순서상 orders_stock_on_status 보다 먼저 돈다 (기한·막기 먼저, 재고는 그다음)
create trigger orders_adult_gate before update of status on public.orders
  for each row execute function public.orders_adult_gate();
revoke execute on function public.orders_adult_gate() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. 주문 만들기: 비회원 인증 없이 (verifyAfterPay)
-- ----------------------------------------------------------------------------
create or replace function public.place_order(p_user_id uuid, p_input jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_existing  public.orders%rowtype;
  v_profile   public.profiles%rowtype;
  v_adult     public.adult_verifications%rowtype;
  v_ireq      public.identity_requests%rowtype;
  v_buyer     text := case when p_user_id is null then 'guest' else 'member' end;
  v_price     jsonb;
  v_cpn       jsonb;
  v_disc      int := 0;
  v_cdisc     int := 0;
  v_kind      text;
  v_ci        text;
  v_fo        jsonb;
  v_ship      int;
  v_subtotal  int;
  v_total     int;
  v_issue_id  uuid := nullif(p_input->>'couponIssueId', '')::uuid;
  v_adult_at  timestamptz;
  v_adult_id  text;
  v_order_id  uuid;
  v_order_no  text;
  v_expires   timestamptz;
  v_name      text;
  v_count     int;
  v_short     text[];
  v_o         jsonb := p_input->'orderer';
  v_r         jsonb := p_input->'recipient';
  v_item      text;
  v_old       uuid;
begin
  -- 같은 요청 다시 옴 → 처음 결과 그대로
  select * into v_existing from public.orders where idempotency_key = p_input->>'idempotencyKey';
  if found then
    if (v_buyer = 'member' and v_existing.user_id is distinct from p_user_id)
       or (v_buyer = 'guest' and v_existing.guest_access_token_hash is distinct from p_input#>>'{guest,accessTokenHash}') then
      return jsonb_build_object('ok', false, 'error', 'idempotency_conflict');
    end if;
    return jsonb_build_object('ok', true, 'idempotent', true, 'orderId', v_existing.id, 'orderNo', v_existing.order_no,
      'paymentId', (select payment_id from public.payments where order_id = v_existing.id order by created_at desc limit 1),
      'orderName', public._order_name(v_existing.id),
      'status', v_existing.status, 'expiresAt', v_existing.expires_at,
      'amounts', jsonb_build_object('subtotal', v_existing.subtotal, 'discount', v_existing.discount,
                                    'discountKind', v_existing.discount_kind,
                                    'shippingFee', v_existing.shipping_fee, 'total', v_existing.total));
  end if;

  -- 구매자 확인 + 성인 확인 근거
  if v_buyer = 'member' then
    select * into v_profile from public.profiles where user_id = p_user_id for update;  -- 같은 회원의 동시 주문을 줄 세움 (결제 대기 3건 제한이 동시 요청에 뚫리지 않게)
    if not found or v_profile.signup_completed_at is null then
      return jsonb_build_object('ok', false, 'error', 'signup_incomplete');
    end if;
    select * into v_adult from public.adult_verifications where user_id = p_user_id and valid_until > now();
    if not found then return jsonb_build_object('ok', false, 'error', 'needs_adult_verification'); end if;
    v_adult_at := v_adult.verified_at; v_adult_id := v_adult.portone_verification_id;
    select ci_hash into v_ci from public.member_identity where user_id = p_user_id;
    -- 회원 1명이 결제 없이 재고를 계속 잡아 두지 못하게: 결제 대기 주문은 회원당 동시에 3건까지 (261206 보안 점검)
    -- (결제 대기는 30분 뒤 만료되므로 정상 고객은 걸리지 않음. 막히면 주문 조회에서 이전 주문을 닫거나 30분 기다림)
    select count(*) into v_count from public.orders where user_id = p_user_id and status = 'pending_payment' and expires_at > now();
    if v_count >= 3 then return jsonb_build_object('ok', false, 'error', 'too_many_pending'); end if;
  else
    if v_issue_id is not null then return jsonb_build_object('ok', false, 'error', 'coupon_members_only'); end if;
    if nullif(p_input#>>'{guest,identityRequestId}', '') is null then
      -- 261219 결제 뒤 본인인증: 서버가 verifyAfterPay 를 붙였을 때만 인증 없이 주문을 받는다.
      -- 결제되면 트리거(orders_adult_gate)가 24시간 기한을 걸고, 인증 전에는 출고가 막힌다.
      -- 첫 주문 할인은 결제 전에 판정할 수 없어(CI 없음) 정가로 받고 인증 뒤 부분 환불(attach_guest_identity)
      if not coalesce((p_input#>>'{guest,verifyAfterPay}')::boolean, false) then
        return jsonb_build_object('ok', false, 'error', 'needs_adult_verification');
      end if;
      v_adult_at := null; v_adult_id := null; v_ci := null;
    else
      select * into v_ireq from public.identity_requests
       where id = p_input#>>'{guest,identityRequestId}' and guest_key_hash = p_input#>>'{guest,keyHash}'
         for update;
      if not found or v_ireq.adult_ok is not true or v_ireq.verified_at is null
         or v_ireq.verified_at < now() - interval '30 minutes' then
        return jsonb_build_object('ok', false, 'error', 'needs_adult_verification');
      end if;
      -- 비회원은 주문마다 인증(D6). 단, 같은 인증으로 만든 주문이 결제 실패·만료로 끝났으면 다시 시도 허용
      if v_ireq.consumed_at is not null and exists (
           select 1 from public.orders o where o.id = v_ireq.consumed_order_id
            and (o.paid_at is not null or o.status not in ('cancelled','expired'))) then
        return jsonb_build_object('ok', false, 'error', 'needs_adult_verification');
      end if;
      v_adult_at := v_ireq.verified_at; v_adult_id := v_ireq.id;
      v_ci := v_ireq.ci_hash;
    end if;
  end if;

  -- 가격·재고·쿠폰·배송비 (모두 서버 표 기준)
  v_price := public._price_items(p_input->'items');
  if not (v_price->>'ok')::boolean then return v_price; end if;
  v_subtotal := (v_price->>'subtotal')::int;
  v_ship := (v_price->>'shippingFee')::int;

  if v_issue_id is not null then
    perform 1 from public.coupon_issues where id = v_issue_id and user_id = p_user_id for update;
    v_cpn := public._coupon_discount(p_user_id, v_issue_id, v_price->'lines', v_subtotal);
    if not (v_cpn->>'ok')::boolean then return v_cpn; end if;
    v_cdisc := (v_cpn->>'discount')::int;
  end if;
  if v_ci is not null then
    perform 1 from public.first_order_claims where ci_hash = v_ci and state in ('reserved','used') for update;
    v_fo := public._first_order_discount(v_ci, v_subtotal);
  end if;

  if coalesce((v_fo->>'eligible')::boolean, false) and (v_fo->>'discount')::int > v_cdisc then
    -- 첫 주문 할인 (쿠폰은 쓰지 않고 남겨 둠). 같은 사람의 이전 결제 대기 주문이 잡고 있으면 그 주문을 정리
    v_kind := 'first_order'; v_disc := (v_fo->>'discount')::int; v_issue_id := null;
    if v_fo->>'supersedeOrderId' is not null then
      perform public.close_unpaid_order((v_fo->>'supersedeOrderId')::uuid, 'superseded',
                                        case when v_buyer = 'guest' then 'guest' else 'customer' end);
    end if;
  elsif v_issue_id is not null then
    v_kind := 'coupon'; v_disc := v_cdisc;
    -- 같은 회원의 이전 결제 대기 주문이 이 쿠폰을 잡고 있으면 그 주문을 정리(재고·쿠폰 풀림)
    select reserved_order_id into v_old from public.coupon_issues
     where id = v_issue_id and user_id = p_user_id and status = 'reserved';
    if v_old is not null then
      perform public.close_unpaid_order(v_old, 'superseded', 'customer');
    end if;
  end if;
  v_total := v_subtotal - v_disc + v_ship;

  -- 재고 행을 잠근 뒤 다시 확인 (동시 주문)
  perform 1 from public.inventory_items
   where code in (select l->>'inventoryCode' from jsonb_array_elements(v_price->'lines') l)
   order by code for update;
  v_price := public._price_items(p_input->'items');
  select array(select jsonb_array_elements_text(v_price->'shortage')) into v_short;
  if array_length(v_short, 1) > 0 then
    return jsonb_build_object('ok', false, 'error', 'out_of_stock', 'skus', to_jsonb(v_short));
  end if;

  v_expires := now() + make_interval(mins => least(greatest(coalesce((p_input->>'ttlMinutes')::int, 30), 5), 60));
  insert into public.orders (
    buyer_type, user_id, guest_access_token_hash, status, subtotal, discount, discount_kind, shipping_fee, total, coupon_issue_id,
    orderer_name, orderer_phone, orderer_email, recipient_name, recipient_phone, postcode, address1, address2, delivery_memo,
    adult_verified_at, adult_verification_id, purchase_terms_agreed_at, purchase_terms_version, idempotency_key, expires_at,
    stock_state)
  values (
    v_buyer, p_user_id, case when v_buyer = 'guest' then p_input#>>'{guest,accessTokenHash}' end, 'pending_payment',
    v_subtotal, v_disc, v_kind, v_ship, v_total, v_issue_id,
    v_o->>'name', v_o->>'phone', nullif(v_o->>'email', ''),
    v_r->>'name', v_r->>'phone', v_r->>'postcode', v_r->>'address1', nullif(v_r->>'address2', ''), nullif(v_r->>'memo', ''),
    v_adult_at, v_adult_id, now(), p_input->>'termsVersion', p_input->>'idempotencyKey', v_expires, 'reserved')
  returning id, order_no into v_order_id, v_order_no;

  insert into public.order_items (order_id, sku, name, cans, unit_price, list_price, qty, line_total, gift, inventory_code, inventory_units)
  select v_order_id, l->>'sku', l->>'name', (l->>'cans')::int, (l->>'unitPrice')::int, (l->>'listPrice')::int,
         (l->>'qty')::int, (l->>'lineTotal')::int, l->>'gift', l->>'inventoryCode', (l->>'inventoryUnits')::int
    from jsonb_array_elements(v_price->'lines') l;

  perform public._stock_apply(v_order_id, 'reserve', case when v_buyer = 'guest' then 'guest' else 'customer' end);

  if v_issue_id is not null then
    update public.coupon_issues set status = 'reserved', reserved_order_id = v_order_id, reserved_until = v_expires
     where id = v_issue_id;
  end if;
  if v_kind = 'first_order' then
    insert into public.first_order_claims (ci_hash, order_id, state, discount) values (v_ci, v_order_id, 'reserved', v_disc);
  end if;

  insert into public.payments (payment_id, order_id, status) values (p_input->>'paymentId', v_order_id, 'ready');
  insert into public.order_events (order_id, to_status, actor)
  values (v_order_id, 'pending_payment', case when v_buyer = 'guest' then 'guest' else 'customer' end);

  if v_buyer = 'guest' and v_ireq.id is not null then
    update public.identity_requests set consumed_at = now(), consumed_order_id = v_order_id where id = v_ireq.id;
  end if;

  -- 선택 동의 (주문서). 회원 = 회원 동의 이력, 비회원 = 주문 단위. 보낸 항목만 기록(동의·미동의 모두)
  foreach v_item in array array['marketing_use','ad_email','ad_kakao'] loop
    if p_input->'consents' ? v_item then
      insert into public.consents (user_id, order_id, item, version, agreed, source)
      values (p_user_id, case when v_buyer = 'guest' then v_order_id end, v_item,
              coalesce(p_input->>'marketingVersion', 'unknown'),
              coalesce((p_input->'consents'->>v_item)::boolean, false), 'checkout');
    end if;
  end loop;

  -- 배송지 저장(회원, 선택). 5개 넘으면 저장만 건너뜀
  if v_buyer = 'member' and coalesce((p_input->>'saveAddress')::boolean, false) then
    select count(*) into v_count from public.addresses where user_id = p_user_id;
    if v_count < 5 and not exists (select 1 from public.addresses a where a.user_id = p_user_id
         and a.postcode = v_r->>'postcode' and a.address1 = v_r->>'address1'
         and coalesce(a.address2,'') = coalesce(v_r->>'address2','') and a.recipient = v_r->>'name') then
      insert into public.addresses (user_id, recipient, phone, postcode, address1, address2, memo, is_default)
      values (p_user_id, v_r->>'name', v_r->>'phone', v_r->>'postcode', v_r->>'address1', nullif(v_r->>'address2',''),
              nullif(v_r->>'memo',''), v_count = 0);
      insert into public.consents (user_id, item, version, agreed, source)
      values (p_user_id, 'save_address', p_input->>'termsVersion', true, 'checkout');
    end if;
  end if;

  v_name := public._order_name(v_order_id);

  return jsonb_build_object('ok', true, 'orderId', v_order_id, 'orderNo', v_order_no, 'paymentId', p_input->>'paymentId',
    'orderName', v_name, 'expiresAt', v_expires, 'status', 'pending_payment',
    'amounts', jsonb_build_object('subtotal', v_subtotal, 'discount', v_disc, 'discountKind', v_kind,
                                  'shippingFee', v_ship, 'total', v_total));
exception
  when sqlstate 'P0001' then
    if sqlerrm = 'out_of_stock' then return jsonb_build_object('ok', false, 'error', 'out_of_stock'); end if;
    raise;
  when unique_violation then
    -- 같은 멱등 키가 동시에 두 번 들어온 경우 등
    return jsonb_build_object('ok', false, 'error', 'conflict_retry');
end $$;

-- ----------------------------------------------------------------------------
-- 4. 결제 뒤 본인인증 반영
--   서버(api/orders/verify-adult.js)가 포트원에서 인증 결과를 직접 조회한 뒤 부른다.
--   p_adult=false → 인증 요청만 닫고 기한을 지금으로 (서버가 바로 전액 취소, 실패해도 예약 작업이 다시 시도)
--   p_adult=true  → 주문에 인증 기록, 기한 지움. CI 가 있고 할인 없는 주문이면 첫 주문 할인 1인 1회 판정 →
--                   할인 줄을 'used' 로 잡고 그 금액을 돌려줌 (서버가 부분 환불)
--   반환: { ok, adult, firstOrderRefund } | { ok:true, already:true } | { ok:false, error }
-- ----------------------------------------------------------------------------
create or replace function public.attach_guest_identity(
  p_order_id uuid, p_request_id text, p_key_hash text, p_adult boolean, p_ci_hash text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order  public.orders%rowtype;
  v_req    public.identity_requests%rowtype;
  v_fo     jsonb;
  v_disc   int := 0;
  v_now    timestamptz := now();
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.buyer_type <> 'guest' then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_order.adult_verified_at is not null then
    return jsonb_build_object('ok', true, 'already', true, 'adult', true, 'firstOrderRefund', 0);
  end if;
  if v_order.status <> 'paid' then
    return jsonb_build_object('ok', false, 'error', 'not_verifiable', 'status', v_order.status);
  end if;

  select * into v_req from public.identity_requests
   where id = p_request_id and guest_key_hash = p_key_hash for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'identity_not_found'); end if;
  if v_req.consumed_at is not null then return jsonb_build_object('ok', false, 'error', 'identity_used'); end if;
  if v_req.created_at < v_now - interval '30 minutes' then return jsonb_build_object('ok', false, 'error', 'identity_expired'); end if;

  if not coalesce(p_adult, false) then
    update public.identity_requests
       set verified_at = v_now, adult_ok = false, consumed_at = v_now, consumed_order_id = p_order_id
     where id = v_req.id;
    update public.orders set adult_due_at = v_now where id = p_order_id;
    insert into public.order_events (order_id, from_status, to_status, actor, note)
    values (p_order_id, 'paid', 'paid', 'guest', '본인인증: 만 19세 미만 → 전액 취소');
    return jsonb_build_object('ok', true, 'adult', false, 'firstOrderRefund', 0);
  end if;

  update public.identity_requests
     set verified_at = v_now, adult_ok = true, ci_hash = p_ci_hash, consumed_at = v_now, consumed_order_id = p_order_id
   where id = v_req.id;
  update public.orders set adult_verified_at = v_now, adult_verification_id = v_req.id, adult_due_at = null
   where id = p_order_id;

  -- 첫 주문 할인 (사람당 1회, CI 해시 기준). 이미 할인·환불이 있는 주문이면 건너뜀
  if p_ci_hash is not null and v_order.discount = 0 and v_order.refunded_amount = 0 then
    perform 1 from public.first_order_claims where ci_hash = p_ci_hash and state in ('reserved','used') for update;
    v_fo := public._first_order_discount(p_ci_hash, v_order.subtotal);
    -- 같은 사람의 다른 결제 대기 주문이 할인을 잡고 있으면(supersede) 여기서는 주지 않음
    if coalesce((v_fo->>'eligible')::boolean, false) and v_fo->>'supersedeOrderId' is null
       and coalesce((v_fo->>'discount')::int, 0) > 0 then
      begin
        insert into public.first_order_claims (ci_hash, order_id, state, discount)
        values (p_ci_hash, p_order_id, 'used', (v_fo->>'discount')::int);
        v_disc := least((v_fo->>'discount')::int, v_order.total - v_order.refunded_amount - 1);
      exception when unique_violation then
        v_disc := 0;
      end;
    end if;
  end if;

  insert into public.order_events (order_id, from_status, to_status, actor, note)
  values (p_order_id, 'paid', 'paid', 'guest',
          '본인인증 완료' || case when v_disc > 0 then ', 첫 주문 할인 ' || v_disc || '원 환불 예정' else '' end);
  return jsonb_build_object('ok', true, 'adult', true, 'firstOrderRefund', v_disc);
end $$;
revoke execute on function public.attach_guest_identity(uuid, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.attach_guest_identity(uuid, text, text, boolean, text) to service_role;

-- ----------------------------------------------------------------------------
-- 5. 기한 지난 미인증 주문 (예약 작업이 전액 취소). 취소 진행 중·가상계좌 결제(환불 계좌 필요)는 뺌
-- ----------------------------------------------------------------------------
create or replace function public.list_due_unverified_orders(p_limit int default 20)
returns table (order_id uuid, under_19 boolean)
language sql stable security definer set search_path = '' as $$
  select o.id,
         exists (select 1 from public.identity_requests r where r.consumed_order_id = o.id and r.adult_ok is false)
    from public.orders o
   where o.buyer_type = 'guest' and o.status = 'paid' and o.adult_verified_at is null
     and o.adult_due_at is not null and o.adult_due_at < now()
     and not exists (select 1 from public.payments p join public.payment_cancellations c on c.payment_id = p.payment_id
                      where p.order_id = o.id and c.status = 'requested')
     and not exists (select 1 from public.payments p where p.order_id = o.id and p.method = 'virtual_account'
                      and p.status in ('paid','partial_cancelled'))
   order by o.adult_due_at
   limit least(greatest(p_limit, 1), 100);
$$;
revoke execute on function public.list_due_unverified_orders(int) from public, anon, authenticated;
grant execute on function public.list_due_unverified_orders(int) to service_role;
