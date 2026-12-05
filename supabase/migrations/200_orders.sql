-- ============================================================================
-- 묶음 ⓑ 장바구니·주문·결제: 재고, 주문 생성, 결제 확정·실패·만료, 취소·환불
-- 바탕: 설계 4-3 F3~F8·F11·F14, 결정 D2·D3·D4·D6·D8·D11. 비밀 값 없음
--
-- 원칙
--  · 여러 표를 함께 바꾸는 일은 이 파일의 RPC 한 번으로 (중간에 끊겨도 반쯤 바뀐 상태가 안 남음)
--  · 모든 RPC 는 security definer + service_role 만 실행. 브라우저(anon/authenticated)는 실행 불가
--    예외: product_availability() 읽기 전용 (판매 가능 수량, 공개해도 되는 값)
--  · 재고는 "창고에 있는 수량(on_hand)"과 "결제 대기 주문이 잡아 둔 수량(reserved)" 두 칸.
--    판매 가능 = on_hand − reserved. 재고 행은 언제나 code 순서로 잠가 교착(deadlock)을 막는다
--  · 주문 상태가 바뀌면 트리거가 재고를 같이 움직인다 → 누가 상태를 바꾸든(ⓐ 탈퇴, ⓒ 관리자) 재고가 어긋나지 않음
--      결제 대기 → 취소·만료   : 잡아 둔 재고 풀기 + 쿠폰 예약 풀기
--      결제 대기 → 결제 완료   : 잡아 둔 재고를 실제 차감
--      (풀린 뒤) → 결제 완료   : 늦게 결제된 경우 다시 잡아서 차감. 재고가 없으면 out_of_stock → 서버가 결제 취소
--    취소·환불 때 재고 되돌리기(restock)는 환불 함수가 명시적으로 (부분 환불은 어떤 상품이 돌아왔는지 알아야 하므로)
--  · 첫 주문 10% 할인 (대표 결정 261206): 회원·비회원 모두, 마케팅 동의와 무관, 1인 1회.
--    사람 구분 = 본인인증 CI 의 일방향 해시(원문 CI 는 저장 안 함). first_order_claims 에 사람당 "잡힘·사용" 한 줄만 허용
--    → 비회원으로 여러 번, 탈퇴 후 재가입해도 같은 CI 라 다시 못 받음. 쿠폰과는 함께 못 쓰고 더 큰 쪽 하나만 적용
--    (coupons 표를 안 쓴 이유: 쿠폰은 회원 계정에 발급되는 구조라 비회원·탈퇴 후 재가입을 막을 수 없음)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. 재고 표
--    재고 단위(inventory_items)와 상품(products)을 나눔: 6·12·24캔이 같은 캔 재고를 나눠 쓰면
--    상품마다 inventory_units = 캔 수. 상자 단위로 따로 관리하려면 상품마다 다른 code 에 units = 1
-- ----------------------------------------------------------------------------
create table public.inventory_items (
  code                 text primary key check (code ~ '^[a-z0-9-]{1,40}$'),
  name                 text not null check (char_length(name) <= 60),
  unit_label           text not null default '개' check (char_length(unit_label) <= 10),
  on_hand              int  not null default 0 check (on_hand >= 0),    -- 창고에 있는 수량
  reserved             int  not null default 0 check (reserved >= 0),   -- 결제 대기 주문이 잡아 둔 수량
  low_stock_threshold  int  check (low_stock_threshold >= 0),           -- 관리자 화면 경고용 (ⓒ)
  updated_at           timestamptz not null default now(),
  check (reserved <= on_hand)                                           -- 음수 판매 가능 수량 금지
);
create trigger inventory_items_touch before update on public.inventory_items
  for each row execute function public.touch_updated_at();

create table public.inventory_movements (
  id              bigint generated always as identity primary key,
  inventory_code  text not null references public.inventory_items(code),
  order_id        uuid references public.orders(id) on delete set null,
  kind            text not null check (kind in ('reserve','release','commit','restock','receive','adjust')),
  on_hand_delta   int  not null default 0,
  reserved_delta  int  not null default 0,
  on_hand_after   int  not null,
  reserved_after  int  not null,
  note            text check (char_length(note) <= 200),
  actor           text not null check (actor ~ '^(system|customer|guest|admin:[0-9a-f-]{36})$'),
  created_at      timestamptz not null default now()
);
create index inventory_movements_code on public.inventory_movements (inventory_code, created_at desc);
create index inventory_movements_order on public.inventory_movements (order_id) where order_id is not null;

alter table public.products
  add column inventory_code  text references public.inventory_items(code),   -- NULL = 재고를 세지 않는 상품
  add column inventory_units int not null default 1 check (inventory_units > 0);

-- 처음 값: 6·12·24·48캔이 '라츠 캔' 재고 하나를 나눠 씀. 수량 0 → 관리자가 실제 재고를 넣기 전까지 판매 안 됨(안전한 기본값)
insert into public.inventory_items (code, name, unit_label, on_hand) values ('latz-can', '라츠 355ml 캔', '캔', 0);
update public.products set inventory_code = 'latz-can', inventory_units = cans;

alter table public.inventory_items enable row level security;
alter table public.inventory_movements enable row level security;
revoke all on public.inventory_items, public.inventory_movements from anon, authenticated;  -- 규칙 없음: 서버만

-- 주문의 재고 상태, 주문 상품의 재고 단위(주문 시점 고정)·되돌린 수량
alter table public.orders
  add column stock_state text not null default 'none'
    check (stock_state in ('none','reserved','committed','released'));
alter table public.order_items
  add column inventory_code  text,
  add column inventory_units int not null default 1 check (inventory_units > 0),
  add column restocked_qty   int not null default 0;
alter table public.order_items add check (restocked_qty between 0 and qty);

-- 취소·환불 요청: 재고 되돌리기 지시, 관리자, 끝난 시각. 결제 하나에 진행 중 요청은 한 개만(이중 환불 방지)
alter table public.payment_cancellations
  add column restock        jsonb,
  add column actor          text check (actor ~ '^(system|customer|guest|admin:[0-9a-f-]{36})$'),
  add column finished_at    timestamptz;
create unique index payment_cancellations_one_open on public.payment_cancellations (payment_id) where status = 'requested';
create unique index payment_cancellations_portone_id on public.payment_cancellations (portone_cancellation_id)
  where portone_cancellation_id is not null;

-- 할인 종류, 상품별 환불 수량(부분 환불 때 할인 안분), 환불 요청의 상품 목록
alter table public.orders add column discount_kind text check (discount_kind in ('coupon','first_order'));
alter table public.order_items add column refunded_qty int not null default 0;
alter table public.order_items add check (refunded_qty between 0 and qty);
alter table public.payment_cancellations add column items jsonb;

-- 첫 주문 할인: 본인인증 CI 의 해시 (서버가 hashCi 로 만든 값. 원문 CI·DI 는 저장하지 않음)
--   비회원: 인증 요청 줄에 (24시간 뒤 run_retention 이 지움) / 회원: member_identity (성인 인증이 지워지면 같이 지움)
alter table public.identity_requests add column ci_hash text check (char_length(ci_hash) <= 100);
create table public.member_identity (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  ci_hash      text not null check (char_length(ci_hash) <= 100),
  verified_at  timestamptz not null default now()
);
-- 사람(CI 해시)당 첫 주문 할인 기록. 'reserved'(결제 대기 주문이 잡음)·'used'(결제됨)는 사람당 한 줄만
-- 주문이 파기돼도(보관기간 5년 뒤) 기록은 남아 다시 받지 못함 → 개인정보처리방침에 항목·보유기간 적어야 함
create table public.first_order_claims (
  id          bigint generated always as identity primary key,
  ci_hash     text not null check (char_length(ci_hash) <= 100),
  order_id    uuid references public.orders(id) on delete set null,
  state       text not null check (state in ('reserved','used','released')),
  discount    int not null check (discount >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index first_order_claims_one_per_person on public.first_order_claims (ci_hash) where state in ('reserved','used');
create index first_order_claims_order on public.first_order_claims (order_id);
alter table public.member_identity enable row level security;
alter table public.first_order_claims enable row level security;
revoke all on public.member_identity, public.first_order_claims from anon, authenticated;   -- 규칙 없음: 서버만

-- 성인 인증이 지워지면(탈퇴 ⓐ delete_account_data 등) 회원의 CI 해시도 지움. 할인 기록(first_order_claims)은 남김
create or replace function public._member_identity_cleanup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.member_identity where user_id = old.user_id;
  return old;
end $$;
create trigger adult_verifications_identity_cleanup after delete on public.adult_verifications
  for each row execute function public._member_identity_cleanup();

-- ----------------------------------------------------------------------------
-- 2. 재고 이동 (내부 함수, 아무에게도 실행 권한 없음)
--    p_kind: reserve(잡기) | release(풀기) | commit(잡은 것 차감) | acquire_commit(바로 차감, 늦은 결제)
--    재고가 모자라면 예외 'out_of_stock' (errcode P0001, detail = 모자란 code 목록)
-- ----------------------------------------------------------------------------
create or replace function public._stock_apply(p_order_id uuid, p_kind text, p_actor text default 'system')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  r       record;
  v_short text[] := '{}';
begin
  -- 필요한 수량을 재고 단위별로 모으고, 재고 행을 code 순서로 잠근다
  for r in
    select i.code, i.on_hand, i.reserved, n.need
      from (select oi.inventory_code as code, sum(oi.qty * oi.inventory_units)::int as need
              from public.order_items oi
             where oi.order_id = p_order_id and oi.inventory_code is not null
             group by oi.inventory_code) n
      join public.inventory_items i on i.code = n.code
     order by i.code
       for update of i
  loop
    if p_kind in ('reserve','acquire_commit') and r.on_hand - r.reserved < r.need then
      v_short := v_short || r.code;
    end if;
  end loop;
  if array_length(v_short, 1) > 0 then
    raise exception 'out_of_stock' using errcode = 'P0001', detail = array_to_string(v_short, ',');
  end if;

  for r in
    select oi.inventory_code as code, sum(oi.qty * oi.inventory_units)::int as need
      from public.order_items oi
     where oi.order_id = p_order_id and oi.inventory_code is not null
     group by oi.inventory_code
     order by oi.inventory_code
  loop
    with u as (
      update public.inventory_items i
         set on_hand  = i.on_hand  - case when p_kind in ('commit','acquire_commit') then r.need else 0 end,
             reserved = i.reserved + case p_kind when 'reserve' then r.need
                                                 when 'release' then -r.need
                                                 when 'commit'  then -r.need
                                                 else 0 end
       where i.code = r.code
      returning i.on_hand, i.reserved
    )
    insert into public.inventory_movements (inventory_code, order_id, kind, on_hand_delta, reserved_delta, on_hand_after, reserved_after, actor)
    select r.code, p_order_id,
           case p_kind when 'acquire_commit' then 'commit' else p_kind end,
           case when p_kind in ('commit','acquire_commit') then -r.need else 0 end,
           case p_kind when 'reserve' then r.need when 'release' then -r.need when 'commit' then -r.need else 0 end,
           u.on_hand, u.reserved, p_actor
      from u;
  end loop;
end $$;

-- 재고 되돌리기 (취소·환불). p_spec: 'all' = 남은 수량 전부 | 'none' | [{"sku":"latz-24","qty":1}, ...]
-- 차감(committed)된 주문만. 반환: 되돌린 재고 단위 합계
create or replace function public._stock_restock(p_order_id uuid, p_spec jsonb, p_actor text, p_note text)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_state text;
  v_lines jsonb := '[]'::jsonb;   -- [{id, code, units, qty}]
  r       record;
  v_row   public.order_items%rowtype;
  v_total int := 0;
begin
  select stock_state into v_state from public.orders where id = p_order_id;
  if v_state is distinct from 'committed' or p_spec is null or p_spec = '"none"'::jsonb then return 0; end if;

  -- 되돌릴 줄 정하기
  if p_spec = '"all"'::jsonb then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'code', inventory_code, 'units', inventory_units, 'qty', qty - restocked_qty)), '[]'::jsonb)
      into v_lines
      from public.order_items where order_id = p_order_id and qty > restocked_qty;
  elsif jsonb_typeof(p_spec) = 'array' then
    for r in select x->>'sku' as sku, sum((x->>'qty')::int)::int as qty from jsonb_array_elements(p_spec) x group by 1 loop
      select * into v_row from public.order_items where order_id = p_order_id and sku = r.sku for update;
      if not found or r.qty is null or r.qty < 1 or r.qty > v_row.qty - v_row.restocked_qty then
        raise exception 'invalid_restock' using errcode = 'P0001', detail = coalesce(r.sku, '');
      end if;
      v_lines := v_lines || jsonb_build_object('id', v_row.id, 'code', v_row.inventory_code, 'units', v_row.inventory_units, 'qty', r.qty);
    end loop;
  else
    raise exception 'invalid_restock' using errcode = 'P0001';
  end if;

  update public.order_items oi set restocked_qty = oi.restocked_qty + (l->>'qty')::int
    from jsonb_array_elements(v_lines) l where oi.id = (l->>'id')::bigint;

  for r in
    select l->>'code' as code, sum((l->>'qty')::int * (l->>'units')::int)::int as n
      from jsonb_array_elements(v_lines) l
     where l->>'code' is not null and (l->>'qty')::int > 0
     group by 1 order by 1
  loop
    perform 1 from public.inventory_items where code = r.code for update;
    with u as (
      update public.inventory_items set on_hand = on_hand + r.n where code = r.code returning on_hand, reserved
    )
    insert into public.inventory_movements (inventory_code, order_id, kind, on_hand_delta, on_hand_after, reserved_after, note, actor)
    select r.code, p_order_id, 'restock', r.n, u.on_hand, u.reserved, left(p_note, 200), p_actor from u;
    v_total := v_total + r.n;
  end loop;
  return v_total;
end $$;

-- ----------------------------------------------------------------------------
-- 3. 주문 상태가 바뀔 때 재고·쿠폰 예약을 같이 움직이는 트리거
-- ----------------------------------------------------------------------------
create or replace function public.orders_stock_on_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = old.status then return new; end if;

  if old.stock_state = 'reserved' and new.status in ('cancelled','expired') then
    perform public._stock_apply(new.id, 'release');
    new.stock_state := 'released';
  elsif old.stock_state = 'reserved' and new.status = 'paid' then
    perform public._stock_apply(new.id, 'commit');
    new.stock_state := 'committed';
  elsif old.stock_state = 'released' and new.status = 'paid' then
    perform public._stock_apply(new.id, 'acquire_commit');   -- 모자라면 out_of_stock 예외
    new.stock_state := 'committed';
  end if;

  -- 결제 전 취소·만료: 이 주문이 잡아 둔 쿠폰을 다시 쓸 수 있게 (유효기간 지났으면 만료)
  if old.status = 'pending_payment' and new.status in ('cancelled','expired') then
    update public.coupon_issues
       set status = case when expires_at > now() then 'available' else 'expired' end,
           reserved_order_id = null, reserved_until = null
     where reserved_order_id = new.id and status = 'reserved';
    update public.first_order_claims set state = 'released', updated_at = now()
     where order_id = new.id and state = 'reserved';
  end if;

  -- 결제되면 첫 주문 할인 사용 처리. 늦은 결제(풀린 뒤 결제)는 다시 잡되, 그 사이 같은 사람이 다른 주문에 썼으면
  -- 예외 'first_order_used' → confirm_paid_order 가 돌려주고 서버가 결제를 취소
  if new.status = 'paid' and old.status in ('pending_payment','expired','cancelled') then
    begin
      update public.first_order_claims set state = 'used', updated_at = now()
       where order_id = new.id and state in ('reserved','released');
    exception when unique_violation then
      raise exception 'first_order_used' using errcode = 'P0001';
    end;
  end if;
  return new;
end $$;
create trigger orders_stock_on_status before update of status on public.orders
  for each row execute function public.orders_stock_on_status();

-- ----------------------------------------------------------------------------
-- 4. 가격 계산 (내부). 장바구니 미리보기(quote_order)와 주문 생성(place_order)이 같은 계산을 쓴다
--    p_items: [{"sku":"latz-24","qty":1}, ...]  같은 sku 는 합침, 줄당 1~20개, 최대 10줄
--    반환: { ok, lines:[{sku,name,cans,unitPrice,listPrice,qty,lineTotal,gift,inventoryCode,inventoryUnits,available,soldOut}],
--            subtotal, cans, shippingFee, shortage:[sku…] } 또는 { ok:false, error }
-- ----------------------------------------------------------------------------
create or replace function public._price_items(p_items jsonb)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_lines    jsonb := '[]'::jsonb;
  v_subtotal int := 0;
  v_cans     int := 0;
  v_short    text[] := '{}';
  v_pol      public.shipping_policy%rowtype;
  r          record;
  v_avail    int;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty_cart');
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) x
              where coalesce(x->>'sku','') !~ '^[a-z0-9-]{1,40}$'
                 or coalesce(x->>'qty','') !~ '^[0-9]{1,3}$') then
    return jsonb_build_object('ok', false, 'error', 'invalid_items');
  end if;

  for r in
    select x.sku, x.qty, p.name, p.cans, p.price, p.list_price, p.gift, p.is_active, p.inventory_code, p.inventory_units,
           i.on_hand, i.reserved
      from (select e->>'sku' as sku, sum((e->>'qty')::int)::int as qty
              from jsonb_array_elements(p_items) e group by e->>'sku') x
      left join public.products p on p.sku = x.sku
      left join public.inventory_items i on i.code = p.inventory_code
     order by coalesce(p.sort, 999), x.sku
  loop
    if r.name is null or not r.is_active then
      return jsonb_build_object('ok', false, 'error', 'product_unavailable', 'sku', r.sku);
    end if;
    if r.qty < 1 or r.qty > 20 then
      return jsonb_build_object('ok', false, 'error', 'invalid_qty', 'sku', r.sku);
    end if;
    -- 판매 가능 수량(상품 단위). 재고를 세지 않는 상품은 20(한 줄 최대)
    v_avail := case when r.inventory_code is null then 20
                    else greatest(0, (coalesce(r.on_hand,0) - coalesce(r.reserved,0)) / r.inventory_units) end;
    v_lines := v_lines || jsonb_build_object(
      'sku', r.sku, 'name', r.name, 'cans', r.cans, 'unitPrice', r.price, 'listPrice', r.list_price,
      'qty', r.qty, 'lineTotal', r.price * r.qty, 'gift', r.gift,
      'inventoryCode', r.inventory_code, 'inventoryUnits', r.inventory_units,
      'available', least(v_avail, 20), 'soldOut', v_avail = 0);
    v_subtotal := v_subtotal + r.price * r.qty;
    v_cans := v_cans + r.cans * r.qty;
  end loop;
  if (select count(*) from jsonb_array_elements(v_lines)) > 10 then
    return jsonb_build_object('ok', false, 'error', 'too_many_items');
  end if;

  -- 여러 상품이 같은 재고 단위를 나눠 쓰므로 단위별 합계로 다시 확인
  select coalesce(array_agg(l->>'sku' order by l->>'sku'), '{}') into v_short
    from jsonb_array_elements(v_lines) l
    join (select l2->>'inventoryCode' as code, sum((l2->>'qty')::int * (l2->>'inventoryUnits')::int) as need
            from jsonb_array_elements(v_lines) l2 where l2->>'inventoryCode' is not null group by 1) n
      on n.code = l->>'inventoryCode'
    join public.inventory_items i on i.code = n.code
   where i.on_hand - i.reserved < n.need;

  select * into v_pol from public.shipping_policy where id = 1;
  return jsonb_build_object('ok', true, 'lines', v_lines, 'subtotal', v_subtotal, 'cans', v_cans,
    'shippingFee', case when v_cans >= coalesce(v_pol.free_min_cans, 12) then 0 else coalesce(v_pol.base_fee, 3000) end,
    'freeMinCans', coalesce(v_pol.free_min_cans, 12),
    'shortage', to_jsonb(v_short));
end $$;

-- 쿠폰 할인 계산 (내부). 회원 본인 쿠폰, 사용 가능, 미만료, 조건 충족, 주문당 1장(D3)
-- 정률은 상한 적용, 상품 금액에만(배송비 제외, D2). 결제 최소 금액(100원)은 남김
-- p_ignore_order: 이 주문이 잡아 둔 쿠폰은 '사용 가능'으로 봄(같은 주문 다시 계산할 때)
create or replace function public._coupon_discount(p_user_id uuid, p_issue_id uuid, p_lines jsonb, p_subtotal int)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_issue  public.coupon_issues%rowtype;
  v_coupon public.coupons%rowtype;
  v_elig   int;
  v_disc   int;
begin
  if p_issue_id is null then return jsonb_build_object('ok', true, 'discount', 0); end if;
  if p_user_id is null then return jsonb_build_object('ok', false, 'error', 'coupon_members_only'); end if;
  select * into v_issue from public.coupon_issues where id = p_issue_id and user_id = p_user_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'coupon_not_found'); end if;
  if v_issue.expires_at <= now() then return jsonb_build_object('ok', false, 'error', 'coupon_expired'); end if;
  if v_issue.status = 'reserved' and exists (
       select 1 from public.orders o where o.id = v_issue.reserved_order_id
        and o.status = 'pending_payment' and o.user_id = p_user_id) then
    null;   -- 같은 회원의 결제 대기 주문이 잡고 있음 → place_order 가 그 주문을 정리하고 씀
  elsif v_issue.status <> 'available' then
    return jsonb_build_object('ok', false, 'error', 'coupon_unavailable');
  end if;
  select * into v_coupon from public.coupons where id = v_issue.coupon_id;
  if (v_coupon.starts_at is not null and v_coupon.starts_at > now()) or (v_coupon.ends_at is not null and v_coupon.ends_at <= now()) then
    return jsonb_build_object('ok', false, 'error', 'coupon_expired');
  end if;
  if p_subtotal < v_coupon.min_subtotal then
    return jsonb_build_object('ok', false, 'error', 'coupon_min_subtotal', 'minSubtotal', v_coupon.min_subtotal);
  end if;
  if v_coupon.first_order_only and exists (
       select 1 from public.orders o where o.user_id = p_user_id and o.status in ('paid','preparing','shipping','delivered')) then
    return jsonb_build_object('ok', false, 'error', 'coupon_first_order_only');
  end if;
  select coalesce(sum((l->>'lineTotal')::int), 0) into v_elig from jsonb_array_elements(p_lines) l
   where v_coupon.applies_to_skus is null or (l->>'sku') = any (v_coupon.applies_to_skus);
  if v_elig = 0 then return jsonb_build_object('ok', false, 'error', 'coupon_not_applicable'); end if;
  if v_coupon.kind = 'percent' then
    v_disc := floor(v_elig * v_coupon.value / 100.0)::int;
    if v_coupon.max_discount is not null then v_disc := least(v_disc, v_coupon.max_discount); end if;
  else
    v_disc := least(v_coupon.value, v_elig);
  end if;
  v_disc := greatest(0, least(v_disc, p_subtotal - 100));
  return jsonb_build_object('ok', true, 'discount', v_disc, 'couponId', v_coupon.id, 'name', v_coupon.name);
end $$;

-- 구매자의 CI 해시. 회원 = 유효한 성인 인증 + member_identity, 비회원 = 이 브라우저가 30분 안에 받은 성인 인증
--   p_guest: { identityRequestId, keyHash }  (keyHash 는 서버가 hashSecret('guest', guestKey) 로 만든 값)
create or replace function public._buyer_ci_hash(p_user_id uuid, p_guest jsonb) returns text
language sql stable security definer set search_path = '' as $$
  select case when p_user_id is not null then
    (select m.ci_hash from public.member_identity m join public.adult_verifications a on a.user_id = m.user_id
      where m.user_id = p_user_id and a.valid_until > now())
  else
    (select r.ci_hash from public.identity_requests r
      where p_guest is not null and r.id = p_guest->>'identityRequestId' and r.guest_key_hash = p_guest->>'keyHash'
        and r.adult_ok and r.verified_at > now() - interval '30 minutes')
  end;
$$;

-- 첫 주문 할인 계산 (규칙은 여기 한 곳: 상품 금액의 10%, 원 단위 버림, 결제 금액이 100원 아래로 내려가지 않게)
-- 반환: { rate, eligible: true|false|null(본인인증 전이라 모름), discount, supersedeOrderId? }
--   같은 사람의 결제 대기 주문이 할인을 잡고 있으면 eligible=true + supersedeOrderId (새 주문이 그 주문을 정리하고 씀)
create or replace function public._first_order_discount(p_ci_hash text, p_subtotal int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rate   constant int := 10;
  v_claim  public.first_order_claims%rowtype;
  v_super  uuid;
begin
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

-- ----------------------------------------------------------------------------
-- 5. 장바구니·주문서 미리보기 (읽기만). 서버 API /api/orders/quote 가 부른다
--    p_guest: 비회원이 본인인증을 마쳤으면 { identityRequestId, keyHash } → 첫 주문 할인 여부까지 계산
--    반환: _price_items 결과 + discount, discountKind('coupon'|'first_order'|null), total,
--          coupon(적용 결과 + applied), coupons(쓸 수 있는 쿠폰 목록, 회원만), firstOrder({rate, eligible, discount})
--    첫 주문 할인과 쿠폰은 함께 못 씀 → 더 큰 쪽 (같으면 쿠폰을 쓰고 첫 주문 할인은 남겨 둠)
-- ----------------------------------------------------------------------------
create or replace function public.quote_order(p_user_id uuid, p_items jsonb, p_coupon_issue_id uuid default null, p_guest jsonb default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_price jsonb;
  v_cpn   jsonb;
  v_list  jsonb := '[]'::jsonb;
  v_disc  int := 0;
  v_cdisc int := 0;
  v_kind  text;
  v_fo    jsonb;
  r       record;
  v_try   jsonb;
begin
  v_price := public._price_items(p_items);
  if not (v_price->>'ok')::boolean then return v_price; end if;

  if p_user_id is not null then
    for r in
      select ci.id, c.name, ci.expires_at from public.coupon_issues ci join public.coupons c on c.id = ci.coupon_id
       where ci.user_id = p_user_id and ci.status in ('available','reserved') and ci.expires_at > now()
       order by ci.expires_at
    loop
      v_try := public._coupon_discount(p_user_id, r.id, v_price->'lines', (v_price->>'subtotal')::int);
      v_list := v_list || jsonb_build_object('id', r.id, 'name', r.name, 'expiresAt', r.expires_at,
        'usable', (v_try->>'ok')::boolean, 'discount', coalesce((v_try->>'discount')::int, 0), 'reason', v_try->>'error');
    end loop;
  end if;

  v_cpn := public._coupon_discount(p_user_id, p_coupon_issue_id, v_price->'lines', (v_price->>'subtotal')::int);
  if p_coupon_issue_id is not null and (v_cpn->>'ok')::boolean then v_cdisc := (v_cpn->>'discount')::int; end if;
  v_fo := public._first_order_discount(public._buyer_ci_hash(p_user_id, p_guest), (v_price->>'subtotal')::int);
  if coalesce((v_fo->>'eligible')::boolean, false) and (v_fo->>'discount')::int > v_cdisc then
    v_disc := (v_fo->>'discount')::int; v_kind := 'first_order';
  elsif p_coupon_issue_id is not null and (v_cpn->>'ok')::boolean then
    v_disc := v_cdisc; v_kind := 'coupon';
  end if;

  return v_price || jsonb_build_object(
    'discount', v_disc,
    'discountKind', v_kind,
    'total', (v_price->>'subtotal')::int - v_disc + (v_price->>'shippingFee')::int,
    'coupon', case when p_coupon_issue_id is null then null
                   else v_cpn || jsonb_build_object('applied', v_kind = 'coupon') end,
    'coupons', v_list,
    'firstOrder', v_fo - 'supersedeOrderId');
end $$;

-- 결제창에 보일 주문 이름: 금액이 가장 큰 상품 + "외 N건" (예: "라츠 24캔 외 1건")
create or replace function public._order_name(p_order_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select (select name from public.order_items where order_id = p_order_id order by line_total desc, id limit 1)
      || case when count(*) > 1 then ' 외 ' || (count(*) - 1) || '건' else '' end
    from public.order_items where order_id = p_order_id;
$$;

-- ----------------------------------------------------------------------------
-- 6. 주문 생성 (F5). 서버 API /api/orders/create 가 부른다. 원자적·멱등(idempotency_key)
--   p_user_id: 회원 ID(토큰에서) 또는 NULL(비회원)
--   p_input:
--     { idempotencyKey, paymentId, items:[{sku,qty}], couponIssueId?,
--       orderer:{name,phone,email?}, recipient:{name,phone,postcode,address1,address2?,memo?},
--       termsVersion, saveAddress?, ttlMinutes?,
--       guest: { accessTokenHash, keyHash, identityRequestId }        -- 비회원만
--       consents: { marketing_use?, ad_email?, ad_kakao? }, marketingVersion }  -- 선택 동의(기본 미동의)
--   성인 확인은 DB 안에서 다시 본다: 회원 = adult_verifications 유효, 비회원 = 이 브라우저가 받은 30분 안의 인증
--   첫 주문 할인: 구매자의 CI 해시(회원 member_identity / 비회원 인증 요청)로 DB 안에서 판정. 쿠폰보다 크면 쿠폰 대신 적용
--   반환 성공: { ok:true, orderId, orderNo, paymentId, orderName, amounts:{subtotal,discount,discountKind,shippingFee,total}, expiresAt, idempotent? }
--   반환 실패: { ok:false, error:'needs_adult_verification'|'signup_incomplete'|'out_of_stock'|'coupon_*'|... , skus? }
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

  if v_buyer = 'guest' then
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
-- 7. 결제 확정 (000 의 confirm_paid_order 를 바꿈: 재고 차감·늦은 결제 처리 추가)
--    반환: 'confirmed' | 'already_paid' | 'not_found' | 'invalid_status' | 'amount_mismatch' | 'out_of_stock' | 'first_order_used'
--    amount_mismatch·out_of_stock·first_order_used 이면 호출 측(서버)이 즉시 포트원 전액 취소
--    (first_order_used: 만료된 첫 주문 할인 주문이 늦게 결제됐는데 그 사이 같은 사람이 다른 주문에서 할인을 씀)
-- ----------------------------------------------------------------------------
create or replace function public.confirm_paid_order(
  p_payment_id   text,
  p_amount       int,
  p_method       text,
  p_pg_provider  text,
  p_pg_tx_id     text,
  p_receipt_url  text,
  p_paid_at      timestamptz
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_order  public.orders%rowtype;
  v_issue  public.coupon_issues%rowtype;
begin
  select o.* into v_order
  from public.orders o join public.payments p on p.order_id = o.id
  where p.payment_id = p_payment_id
  for update of o;

  if not found then return 'not_found'; end if;
  if v_order.status in ('paid','preparing','shipping','delivered')
     and exists (select 1 from public.payments where payment_id = p_payment_id and status in ('paid','partial_cancelled','cancelled')) then
    return 'already_paid';
  end if;
  if v_order.status in ('paid','preparing','shipping','delivered') then return 'invalid_status'; end if;  -- 다른 결제로 이미 확정
  -- 결제 대기, 만료, 결제 실패로 닫힌 주문(결제된 적 없음)만 확정 가능
  if not (v_order.status in ('pending_payment','expired')
          or (v_order.status = 'cancelled' and v_order.paid_at is null
              and v_order.cancel_reason in ('payment_failed','superseded','expired'))) then
    return 'invalid_status';
  end if;
  if v_order.total <> p_amount then return 'amount_mismatch'; end if;

  begin
    update public.orders
       set status = 'paid', paid_at = p_paid_at, cancelled_at = null, cancel_reason = null,
           retain_until = ((p_paid_at at time zone 'Asia/Seoul')::date + interval '5 years')::date
     where id = v_order.id;     -- 트리거가 재고 차감 (풀려 있던 주문은 다시 잡아서 차감)
  exception when sqlstate 'P0001' then
    if sqlerrm = 'out_of_stock' then return 'out_of_stock'; end if;
    if sqlerrm = 'first_order_used' then return 'first_order_used'; end if;
    raise;
  end;

  update public.payments
     set status = 'paid', amount = p_amount, method = p_method, pg_provider = p_pg_provider,
         pg_tx_id = p_pg_tx_id, receipt_url = p_receipt_url, paid_at = p_paid_at,
         last_synced_at = now()
   where payment_id = p_payment_id;

  insert into public.order_events (order_id, from_status, to_status, actor)
  values (v_order.id, v_order.status, 'paid', 'system');

  if v_order.coupon_issue_id is not null then
    select * into v_issue from public.coupon_issues where id = v_order.coupon_issue_id for update;
    if found then
      update public.coupon_issues set status = 'used', reserved_order_id = v_order.id, reserved_until = null where id = v_issue.id;
      insert into public.coupon_redemptions (coupon_issue_id, coupon_id, order_id, user_id, discount)
      select v_issue.id, v_issue.coupon_id, v_order.id, v_order.user_id, v_order.discount
       where v_order.discount > 0
      on conflict (order_id) do nothing;
    end if;
  end if;

  if v_order.user_id is not null then   -- 비회원은 DB 장바구니 없음
    delete from public.cart_items c
     using public.order_items i
     where i.order_id = v_order.id and c.user_id = v_order.user_id and c.sku = i.sku;
  end if;

  insert into public.notifications (order_id, kind, channel) values
    (v_order.id, 'order_confirmed', 'email'), (v_order.id, 'order_confirmed', 'alimtalk')
  on conflict do nothing;

  return 'confirmed';
end $$;

-- ----------------------------------------------------------------------------
-- 8. 결제 전 주문 닫기: 결제 실패·고객 취소·만료 (재고·쿠폰 예약은 트리거가 풂)
--   p_reason: 'payment_failed' | 'customer_cancel' | 'expired' | 'superseded'
--   p_actor : 'system' | 'customer' | 'guest' | 'admin:<uuid>'
--   만료는 expires_at 이 지난 주문만. 반환: { ok, status } 또는 { ok:false, error:'not_pending'|'not_due' }
-- ----------------------------------------------------------------------------
create or replace function public.close_unpaid_order(p_order_id uuid, p_reason text, p_actor text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_to    public.order_status := case when p_reason = 'expired' then 'expired' else 'cancelled' end;
begin
  if p_reason not in ('payment_failed','customer_cancel','expired','superseded') then
    raise exception 'invalid_reason' using errcode = 'P0001';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_order.status <> 'pending_payment' then
    return jsonb_build_object('ok', false, 'error', 'not_pending', 'status', v_order.status);
  end if;
  if p_reason = 'expired' and v_order.expires_at > now() then
    return jsonb_build_object('ok', false, 'error', 'not_due');
  end if;
  update public.orders
     set status = v_to, cancelled_at = case when v_to = 'cancelled' then now() end, cancel_reason = p_reason
   where id = p_order_id;
  update public.payments set status = 'failed', last_synced_at = now() where order_id = p_order_id and status = 'ready';
  insert into public.order_events (order_id, from_status, to_status, actor, note)
  values (p_order_id, 'pending_payment', v_to, p_actor, p_reason);
  return jsonb_build_object('ok', true, 'status', v_to);
end $$;

-- 만료 대상 목록 (예약 작업 F14). 서버가 포트원에 한 번 더 물어보고 실제 미결제일 때만 close_unpaid_order(...,'expired')
create or replace function public.list_due_unpaid_orders(p_limit int default 50)
returns table (order_id uuid, payment_ids text[])
language sql stable security definer set search_path = '' as $$
  select o.id, array(select p.payment_id from public.payments p where p.order_id = o.id order by p.created_at)
    from public.orders o
   where o.status = 'pending_payment' and o.expires_at < now()
   order by o.expires_at
   limit least(greatest(p_limit, 1), 200);
$$;

-- ----------------------------------------------------------------------------
-- 9. 취소·환불 (F8 고객 취소, F11 관리자 환불) — 두 단계
--   ① begin_cancellation: 주문 잠금 → 상태·금액 검사 → payment_cancellations 'requested' 한 줄 (결제당 하나만)
--   ② 서버가 포트원 결제 취소 API 호출 (currentCancellableAmount 함께)
--   ③ finish_cancellation: 성공이면 금액·상태·재고·쿠폰·알림 반영, 실패면 'failed'
--   ②와 ③ 사이에 서버가 멈추면 'requested' 가 남는데, 포트원 웹훅·재조회가 reconcile_cancellation 으로 마무리
-- ----------------------------------------------------------------------------
-- 상품별 부분 환불 금액 계산 (읽기만, ⓒ 화면 미리보기에도 씀). 할인(쿠폰·첫 주문)은 상품 금액 비율로 나눠 뺀다
--   p_items: [{"sku":"latz-6","qty":1}]  아직 환불하지 않은 수량 안에서만
--   줄마다: 상품 금액 = line_total × 환불 수량 / 주문 수량 (버림), 할인 몫 = 주문 할인 × 상품 금액 / 상품 합계 (버림)
--   남은 상품을 모두 환불하는 경우엔 남은 결제 금액 전부(배송비·버림 차이 포함)
--   반환: { ok, amount, allItems, lines:[{sku,qty,gross,discountShare,refund}], discount, discountKind } 또는 { ok:false, error:'invalid_items', sku? }
create or replace function public.refund_quote(p_order_id uuid, p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_order  public.orders%rowtype;
  v_item   public.order_items%rowtype;
  v_lines  jsonb := '[]'::jsonb;
  v_sum    int := 0;
  v_gross  int;
  v_share  int;
  v_all    boolean;
  v_left   int;
  r        record;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_items');
  end if;
  for r in
    select x->>'sku' as sku, sum((x->>'qty')::int) as qty from jsonb_array_elements(p_items) x group by 1 order by 1
  loop
    select * into v_item from public.order_items where order_id = p_order_id and sku = r.sku;
    if not found or r.qty is null or r.qty < 1 or r.qty > v_item.qty - v_item.refunded_qty then
      return jsonb_build_object('ok', false, 'error', 'invalid_items', 'sku', r.sku);
    end if;
    v_gross := floor(v_item.line_total::numeric * r.qty / v_item.qty)::int;
    v_share := case when v_order.subtotal > 0 then floor(v_order.discount::numeric * v_gross / v_order.subtotal)::int else 0 end;
    v_sum := v_sum + v_gross - v_share;
    v_lines := v_lines || jsonb_build_object('sku', r.sku, 'qty', r.qty, 'gross', v_gross, 'discountShare', v_share,
                                             'refund', v_gross - v_share);
  end loop;
  v_all := not exists (
    select 1 from public.order_items i
     where i.order_id = p_order_id
       and i.qty - i.refunded_qty > coalesce((select sum((x->>'qty')::int) from jsonb_array_elements(p_items) x
                                               where x->>'sku' = i.sku), 0));
  v_left := v_order.total - v_order.refunded_amount;
  if v_all then v_sum := v_left; end if;
  return jsonb_build_object('ok', true, 'amount', greatest(0, least(v_sum, v_left)), 'allItems', v_all, 'lines', v_lines,
                            'discount', v_order.discount, 'discountKind', v_order.discount_kind);
end $$;

-- p_amount: NULL = 남은 금액 전부
-- p_items : 상품별 부분 환불 (관리자). 주면 금액은 refund_quote 로 계산(p_amount 를 같이 주면 같아야 함)
-- p_requested_by: 'customer' | 'guest' | 'admin' | 'system'
-- p_restock: '"all"' | '"none"' | '[{"sku":"latz-24","qty":1}]'  (환불 성공 때 재고 되돌리기)
-- 고객·비회원: 결제 완료(배송 준비 전) 주문의 전액만 (D11)
-- 관리자: 결제 완료·배송 준비·배송 중·배송 완료 주문, 전액·부분
-- 반환: { ok:true, cancellationId, paymentId, amount, cancellableAmount, fullRefund }  또는 { ok:false, error, ... }
create or replace function public.begin_cancellation(
  p_order_id      uuid,
  p_amount        int,
  p_reason        text,
  p_requested_by  text,
  p_actor         text,
  p_restock       jsonb default '"all"'::jsonb,
  p_items         jsonb default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order   public.orders%rowtype;
  v_pay     public.payments%rowtype;
  v_left    int;
  v_amount  int;
  v_id      bigint;
  v_q       jsonb;
begin
  if p_requested_by not in ('customer','guest','admin','system') then raise exception 'invalid_requester' using errcode = 'P0001'; end if;
  if coalesce(btrim(p_reason), '') = '' then return jsonb_build_object('ok', false, 'error', 'reason_required'); end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;

  if p_requested_by in ('customer','guest') and v_order.status <> 'paid' then
    return jsonb_build_object('ok', false, 'error', 'not_cancellable', 'status', v_order.status);
  end if;
  if v_order.status not in ('paid','preparing','shipping','delivered') then
    return jsonb_build_object('ok', false, 'error', 'not_refundable', 'status', v_order.status);
  end if;

  select * into v_pay from public.payments
   where order_id = p_order_id and status in ('paid','partial_cancelled')
   order by paid_at desc nulls last limit 1 for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'payment_not_found'); end if;
  if exists (select 1 from public.payment_cancellations where payment_id = v_pay.payment_id and status = 'requested') then
    return jsonb_build_object('ok', false, 'error', 'cancellation_in_progress');
  end if;

  v_left := least(v_order.total - v_order.refunded_amount, coalesce(v_pay.amount, v_order.total) - v_pay.cancelled_amount);
  if v_left <= 0 then return jsonb_build_object('ok', false, 'error', 'nothing_to_refund'); end if;
  if p_items is not null then
    if p_requested_by in ('customer','guest') then return jsonb_build_object('ok', false, 'error', 'full_cancel_only'); end if;
    v_q := public.refund_quote(p_order_id, p_items);
    if not (v_q->>'ok')::boolean then return v_q; end if;
    if p_amount is not null and p_amount <> (v_q->>'amount')::int then
      return jsonb_build_object('ok', false, 'error', 'invalid_amount', 'refundable', v_left, 'quote', v_q);
    end if;
    v_amount := least((v_q->>'amount')::int, v_left);
  else
    v_amount := coalesce(p_amount, v_left);
  end if;
  if v_amount < 1 or v_amount > v_left then
    return jsonb_build_object('ok', false, 'error', 'invalid_amount', 'refundable', v_left);
  end if;
  if p_requested_by in ('customer','guest') and v_amount <> v_left then
    return jsonb_build_object('ok', false, 'error', 'full_cancel_only');
  end if;
  if p_restock is not null and not (p_restock in ('"all"'::jsonb, '"none"'::jsonb) or jsonb_typeof(p_restock) = 'array') then
    return jsonb_build_object('ok', false, 'error', 'invalid_restock');
  end if;

  insert into public.payment_cancellations (payment_id, amount, reason, requested_by, status, restock, actor, items)
  values (v_pay.payment_id, v_amount, left(p_reason, 200), p_requested_by, 'requested', coalesce(p_restock, '"none"'::jsonb), p_actor,
          p_items)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'cancellationId', v_id, 'paymentId', v_pay.payment_id, 'amount', v_amount,
    'cancellableAmount', coalesce(v_pay.amount, v_order.total) - v_pay.cancelled_amount, 'fullRefund', v_amount = v_left);
end $$;

-- p_succeeded=false 면 요청 줄만 'failed'. true 면:
--   payments.cancelled_amount·상태, orders.refunded_amount·상태(전액이면 배송 전 'cancelled' / 배송 후 'refunded'),
--   재고 되돌리기(요청 때 정한 대로), 쿠폰 복원(배송 전 전액 취소 + restore_on_cancel + 유효기간 남음, D4),
--   order_events, 알림 대기열(배송 전 전액 취소 = order_cancelled, 그 밖 = refund_done)
-- 멱등: 이미 끝난 요청이면 { ok:true, already:true }
-- 반환: { ok, status:'succeeded'|'failed', orderStatus, refundedAmount, restocked }
create or replace function public.finish_cancellation(
  p_cancellation_id          bigint,
  p_succeeded                boolean,
  p_portone_cancellation_id  text default null,
  p_cancelled_at             timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_c        public.payment_cancellations%rowtype;
  v_pay      public.payments%rowtype;
  v_order    public.orders%rowtype;
  v_full     boolean;
  v_before   boolean;
  v_to       public.order_status;
  v_restock  int := 0;
  v_at       timestamptz := coalesce(p_cancelled_at, now());
begin
  select * into v_c from public.payment_cancellations where id = p_cancellation_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_c.status <> 'requested' then
    return jsonb_build_object('ok', true, 'already', true, 'status', v_c.status);
  end if;
  select * into v_pay from public.payments where payment_id = v_c.payment_id for update;
  select * into v_order from public.orders where id = v_pay.order_id for update;

  if not p_succeeded then
    update public.payment_cancellations set status = 'failed', finished_at = now() where id = v_c.id;
    return jsonb_build_object('ok', true, 'status', 'failed', 'orderStatus', v_order.status);
  end if;

  update public.payment_cancellations
     set status = 'succeeded', portone_cancellation_id = coalesce(p_portone_cancellation_id, portone_cancellation_id), finished_at = now()
   where id = v_c.id;

  v_full := v_order.refunded_amount + v_c.amount >= v_order.total;
  v_before := v_order.status in ('paid','preparing');   -- 출고 전

  update public.payments
     set cancelled_amount = cancelled_amount + v_c.amount,
         status = case when cancelled_amount + v_c.amount >= coalesce(amount, v_order.total) then 'cancelled' else 'partial_cancelled' end,
         cancelled_at = v_at, last_synced_at = now()
   where payment_id = v_pay.payment_id;

  v_to := case when not v_full then v_order.status when v_before then 'cancelled' else 'refunded' end;
  update public.orders
     set refunded_amount = refunded_amount + v_c.amount,
         status = v_to,
         cancelled_at = case when v_full then v_at else cancelled_at end,
         cancel_reason = case when v_full then left(v_c.reason, 200) else cancel_reason end,
         retain_until = greatest(coalesce(retain_until, current_date),
                                 ((now() at time zone 'Asia/Seoul')::date + interval '5 years')::date)
   where id = v_order.id;

  insert into public.order_events (order_id, from_status, to_status, actor, note)
  values (v_order.id, v_order.status, v_to, coalesce(v_c.actor, 'system'),
          left(case when v_full then '전액 ' else '부분 ' end || '환불 ' || v_c.amount || '원: ' || v_c.reason, 200));

  v_restock := public._stock_restock(v_order.id, v_c.restock, coalesce(v_c.actor, 'system'),
                                     'cancellation:' || v_c.id);

  -- 환불한 상품 수량 (다음 부분 환불의 할인 안분 기준). 전액이면 전부
  if v_full then
    update public.order_items set refunded_qty = qty where order_id = v_order.id;
  elsif v_c.items is not null then
    update public.order_items i set refunded_qty = least(i.qty, i.refunded_qty + x.qty)
      from (select e->>'sku' as sku, sum((e->>'qty')::int) as qty from jsonb_array_elements(v_c.items) e group by 1) x
     where i.order_id = v_order.id and i.sku = x.sku;
  end if;

  -- 첫 주문 할인: 배송 전 전액 취소면 다시 쓸 수 있게 (반품 환불은 그대로 사용한 것으로)
  if v_full and v_before then
    update public.first_order_claims set state = 'released', updated_at = now()
     where order_id = v_order.id and state = 'used';
  end if;

  -- 쿠폰 복원 (D4: 배송 전 결제 취소면 유효기간 남은 경우 복원, 반품 환불은 복원 안 함)
  if v_full and v_before and v_order.coupon_issue_id is not null then
    update public.coupon_issues ci
       set status = case when ci.expires_at > now() then 'available' else 'expired' end,
           reserved_order_id = null, reserved_until = null
      from public.coupons c
     where ci.id = v_order.coupon_issue_id and c.id = ci.coupon_id and c.restore_on_cancel and ci.status = 'used';
    if found then
      update public.coupon_redemptions set restored_at = now() where order_id = v_order.id and restored_at is null;
    end if;
  end if;

  insert into public.notifications (order_id, kind, channel)
  select v_order.id, case when v_full and v_before then 'order_cancelled' else 'refund_done' end, ch
    from unnest(array['email','alimtalk']) ch
  on conflict do nothing;

  return jsonb_build_object('ok', true, 'status', 'succeeded', 'orderStatus', v_to,
    'refundedAmount', v_order.refunded_amount + v_c.amount, 'restocked', v_restock, 'fullRefund', v_full);
end $$;

-- 포트원에는 성공한 취소가 있는데 우리 기록에 없을 때(서버가 중간에 멈춤, 포트원 콘솔에서 직접 취소) 맞추기
-- 같은 금액의 'requested' 줄이 있으면 그것을 마무리, 없으면 'system' 줄을 새로 만들어 마무리(재고는 되돌리지 않음 → 관리자 판단)
-- 이미 기록된 포트원 취소 ID면 아무것도 안 함. 반환: finish_cancellation 결과 또는 { ok:true, already:true }
create or replace function public.reconcile_cancellation(
  p_payment_id               text,
  p_portone_cancellation_id  text,
  p_amount                   int,
  p_reason                   text,
  p_cancelled_at             timestamptz
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
begin
  if exists (select 1 from public.payment_cancellations where portone_cancellation_id = p_portone_cancellation_id) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  perform 1 from public.payments where payment_id = p_payment_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select id into v_id from public.payment_cancellations
   where payment_id = p_payment_id and status = 'requested' and amount = p_amount for update;
  if v_id is null then
    if exists (select 1 from public.payment_cancellations where payment_id = p_payment_id and status = 'requested') then
      return jsonb_build_object('ok', false, 'error', 'cancellation_in_progress');
    end if;
    insert into public.payment_cancellations (payment_id, amount, reason, requested_by, status, restock, actor)
    values (p_payment_id, p_amount, left(coalesce(nullif(p_reason, ''), '포트원에서 취소됨'), 200), 'system', 'requested', '"none"'::jsonb, 'system')
    returning id into v_id;
  end if;
  return public.finish_cancellation(v_id, true, p_portone_cancellation_id, p_cancelled_at);
end $$;

-- ----------------------------------------------------------------------------
-- 10. 관리자 재고 조정 (ⓒ 화면이 서버 API 를 거쳐 부름)
--   p_mode: 'receive'(입고, +p_qty) | 'adjust'(증감, ±p_qty) | 'set'(실사 수량으로 맞춤, on_hand = p_qty)
--   잡혀 있는 수량(reserved)보다 적게는 못 줄임. 반환: { ok, code, onHand, reserved, available } 또는 { ok:false, error }
-- ----------------------------------------------------------------------------
create or replace function public.admin_adjust_stock(p_code text, p_mode text, p_qty int, p_note text, p_admin_user_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_item  public.inventory_items%rowtype;
  v_new   int;
begin
  if p_mode not in ('receive','adjust','set') or p_qty is null or p_admin_user_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;
  if p_mode = 'receive' and p_qty <= 0 then return jsonb_build_object('ok', false, 'error', 'invalid_input'); end if;
  if coalesce(btrim(p_note), '') = '' then return jsonb_build_object('ok', false, 'error', 'reason_required'); end if;
  select * into v_item from public.inventory_items where code = p_code for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  v_new := case p_mode when 'set' then p_qty else v_item.on_hand + p_qty end;
  if v_new < v_item.reserved then
    return jsonb_build_object('ok', false, 'error', 'below_reserved', 'reserved', v_item.reserved);
  end if;
  update public.inventory_items set on_hand = v_new where code = p_code;
  insert into public.inventory_movements (inventory_code, kind, on_hand_delta, on_hand_after, reserved_after, note, actor)
  values (p_code, case when p_mode = 'receive' then 'receive' else 'adjust' end, v_new - v_item.on_hand, v_new, v_item.reserved,
          left(p_note, 200), 'admin:' || p_admin_user_id::text);
  return jsonb_build_object('ok', true, 'code', p_code, 'onHand', v_new, 'reserved', v_item.reserved, 'available', v_new - v_item.reserved);
end $$;

-- ----------------------------------------------------------------------------
-- 11. 공개 읽기: 상품별 판매 가능 수량 (상품 단위, 최대 99로 잘라 실제 창고 규모는 숨김)
-- ----------------------------------------------------------------------------
create or replace function public.product_availability()
returns table (sku text, available int, sold_out boolean)
language sql stable security definer set search_path = '' as $$
  select p.sku,
         case when p.inventory_code is null then 99
              else least(99, greatest(0, (i.on_hand - i.reserved) / p.inventory_units)) end,
         p.inventory_code is not null and (i.on_hand - i.reserved) < p.inventory_units
    from public.products p left join public.inventory_items i on i.code = p.inventory_code
   where p.is_active
   order by p.sort;
$$;

-- ----------------------------------------------------------------------------
-- 12. 실행 권한
-- ----------------------------------------------------------------------------
revoke execute on function public._stock_apply(uuid, text, text) from public, anon, authenticated, service_role;
revoke execute on function public._stock_restock(uuid, jsonb, text, text) from public, anon, authenticated, service_role;
revoke execute on function public.orders_stock_on_status() from public, anon, authenticated, service_role;
revoke execute on function public._price_items(jsonb) from public, anon, authenticated, service_role;
revoke execute on function public._order_name(uuid) from public, anon, authenticated, service_role;
revoke execute on function public._coupon_discount(uuid, uuid, jsonb, int) from public, anon, authenticated, service_role;
revoke execute on function public._buyer_ci_hash(uuid, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public._first_order_discount(text, int) from public, anon, authenticated, service_role;
revoke execute on function public._member_identity_cleanup() from public, anon, authenticated, service_role;

revoke execute on function public.quote_order(uuid, jsonb, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.place_order(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.close_unpaid_order(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.list_due_unpaid_orders(int) from public, anon, authenticated;
revoke execute on function public.begin_cancellation(uuid, int, text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.finish_cancellation(bigint, boolean, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.reconcile_cancellation(text, text, int, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.admin_adjust_stock(text, text, int, text, uuid) from public, anon, authenticated;

grant execute on function public.quote_order(uuid, jsonb, uuid, jsonb) to service_role;
grant execute on function public.place_order(uuid, jsonb) to service_role;
grant execute on function public.confirm_paid_order(text,int,text,text,text,text,timestamptz) to service_role;
grant execute on function public.close_unpaid_order(uuid, text, text) to service_role;
grant execute on function public.list_due_unpaid_orders(int) to service_role;
grant execute on function public.begin_cancellation(uuid, int, text, text, text, jsonb, jsonb) to service_role;
grant execute on function public.finish_cancellation(bigint, boolean, text, timestamptz) to service_role;
grant execute on function public.reconcile_cancellation(text, text, int, text, timestamptz) to service_role;
grant execute on function public.admin_adjust_stock(text, text, int, text, uuid) to service_role;
revoke execute on function public.refund_quote(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.refund_quote(uuid, jsonb) to service_role;
grant execute on function public.product_availability() to anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 13. 자동 취소 기록: 결제는 됐는데 확정할 수 없는 경우(금액 불일치·늦은 결제 + 품절·이미 닫힌 주문)
--     서버가 포트원 전액 취소를 부른 뒤 결과를 남긴다. 결제 대기 주문이면 함께 닫음(cancel_reason = p_reason_code)
--   p_reason_code: 'amount_mismatch' | 'out_of_stock' | 'order_closed'
-- ----------------------------------------------------------------------------
create or replace function public.record_auto_cancel(
  p_payment_id text, p_amount int, p_reason_code text, p_succeeded boolean, p_portone_cancellation_id text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_pay   public.payments%rowtype;
  v_order public.orders%rowtype;
begin
  if p_reason_code not in ('amount_mismatch','out_of_stock','order_closed') or p_amount is null or p_amount < 1 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select * into v_pay from public.payments where payment_id = p_payment_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select * into v_order from public.orders where id = v_pay.order_id for update;
  if p_portone_cancellation_id is not null
     and exists (select 1 from public.payment_cancellations where portone_cancellation_id = p_portone_cancellation_id) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  insert into public.payment_cancellations (payment_id, amount, reason, requested_by, portone_cancellation_id, status, restock, actor, finished_at)
  values (p_payment_id, p_amount, '자동 취소: ' || p_reason_code, 'system', p_portone_cancellation_id,
          case when p_succeeded then 'succeeded' else 'failed' end, '"none"'::jsonb, 'system', now());
  -- 실제로 돈이 오간 결제·환불 기록이라 5년 보관 (결제 없이 닫힌 주문의 30일 파기 대상에서 빠짐)
  update public.orders
     set retained_reason = coalesce(retained_reason, 'ecommerce_law'),
         retain_until = greatest(coalesce(retain_until, current_date), ((now() at time zone 'Asia/Seoul')::date + interval '5 years')::date)
   where id = v_order.id;

  if p_succeeded then
    update public.payments
       set status = 'cancelled', amount = coalesce(amount, p_amount), cancelled_amount = cancelled_amount + p_amount,
           cancelled_at = now(), last_synced_at = now()
     where payment_id = p_payment_id;
  end if;
  if v_order.status = 'pending_payment' then
    update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason_code where id = v_order.id;
    insert into public.order_events (order_id, from_status, to_status, actor, note)
    values (v_order.id, 'pending_payment', 'cancelled', 'system', p_reason_code);
  elsif v_order.status in ('cancelled','expired') then
    insert into public.order_events (order_id, from_status, to_status, actor, note)
    values (v_order.id, v_order.status, v_order.status, 'system', left('결제 자동 취소: ' || p_reason_code, 200));
  end if;
  return jsonb_build_object('ok', true, 'orderStatus', (select status from public.orders where id = v_order.id));
end $$;
revoke execute on function public.record_auto_cancel(text, int, text, boolean, text) from public, anon, authenticated;
grant execute on function public.record_auto_cancel(text, int, text, boolean, text) to service_role;
