-- 261213 대표 확정: 박스 구성과 가격 (Unit economics.gsheet Store 탭 261213 대표 입력값)
--   EVENT 3+1박스 (24캔) 108,000
--         6+2박스 (48캔) 204,000  월 10개 한정. 6+2박스 전용 쿠폰 20,000원을 쓰면 184,000원 = 캔당 3,833원(가장 쌈)
--   BASIC 1박스 (6캔)     35,400  + 배송비 3,000 (12캔 이상 무료)
--         2박스 (12캔)    70,800
-- 4+2박스(36캔)는 시트에서 빠져 만들지 않음.
-- 정상가(list_price) = 캔당 6,500원 × 캔 수 (250 과 같음). 사이트 assets/js/shop.js LATZ_PACKS 와 반드시 같은 값.
-- 48캔 세트(맥주잔 + 맥주 가방, 카카오톡 문의)는 6+2박스로 바꿈 (사은품 없음, 온라인 결제).
-- 운영 DB 적용은 대표 승인 뒤. 가격 변경 이력은 products_price_log_upd 트리거가 남긴다.

-- 1. 월 한정 수량 칸 (NULL = 제한 없음)
alter table public.products
  add column if not exists monthly_limit int check (monthly_limit is null or monthly_limit > 0);

-- 이번 달(한국 시간 1일 0시부터) 남은 수량. 결제 대기·결제 완료·배송 중·배송 완료 주문을 센다
-- (취소·환불·만료는 빼서 다시 팔 수 있게 함). 제한 없는 상품은 NULL
create or replace function public._monthly_remaining(p_sku text) returns int
language sql stable security definer set search_path = '' as $$
  select case when p.monthly_limit is null then null
              else greatest(0, p.monthly_limit - coalesce((
                select sum(oi.qty)::int
                  from public.order_items oi join public.orders o on o.id = oi.order_id
                 where oi.sku = p.sku
                   and o.status in ('pending_payment','paid','preparing','shipping','delivered')
                   and o.created_at >= (date_trunc('month', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')), 0)) end
    from public.products p where p.sku = p_sku;
$$;
revoke execute on function public._monthly_remaining(text) from public, anon, authenticated, service_role;

-- 2. 상품
update public.products set name = '라츠 1박스 (6캔)',     price = 35400,  list_price = 39000,  sort = 3 where sku = 'latz-6';
update public.products set name = '라츠 2박스 (12캔)',    price = 70800,  list_price = 78000,  sort = 4 where sku = 'latz-12';
update public.products set name = '라츠 3+1박스 (24캔)',  price = 108000, list_price = 156000, sort = 1 where sku = 'latz-24';
update public.products set name = '라츠 6+2박스 (48캔)', price = 204000, list_price = 312000, gift = null,
  is_active = true, sort = 2, monthly_limit = 10, inventory_code = 'latz-can', inventory_units = 48 where sku = 'latz-48';

-- 2-1. 6+2박스 전용 쿠폰 20,000원 (회원만, 6+2박스에만, 주문당 1장이라 가입 쿠폰과 함께 못 씀)
--   가입하면 자동 발급(trigger 'signup'), 첫 주문 제한 없음, 발급 후 365일. 1인 1장(coupon_issues unique)
--   이미 가입한 회원에게도 이번에 한 장씩 발급한다
insert into public.coupons (code, name, kind, value, max_discount, min_subtotal, applies_to_skus, trigger,
                            first_order_only, valid_days, restore_on_cancel, is_active) values
  ('BOX62_20000', '6+2박스 쿠폰 20,000원 (6+2박스 전용)', 'fixed', 20000, null, 0, array['latz-48'], 'signup', false, 365, true, true)
on conflict (code) do update set
  name = excluded.name, kind = excluded.kind, value = excluded.value, max_discount = excluded.max_discount,
  min_subtotal = excluded.min_subtotal, applies_to_skus = excluded.applies_to_skus, trigger = excluded.trigger,
  first_order_only = excluded.first_order_only, valid_days = excluded.valid_days,
  restore_on_cancel = excluded.restore_on_cancel, is_active = excluded.is_active;
insert into public.coupon_issues (coupon_id, user_id, expires_at)
select c.id, pr.user_id, now() + interval '365 days'
  from public.coupons c cross join public.profiles pr
 where c.code = 'BOX62_20000' and pr.signup_completed_at is not null
on conflict (coupon_id, user_id) do nothing;

-- 3. 배송비: 12캔 미만(1박스만) 3,000원, 12캔 이상 무료 (1박스 2개도 무료)
update public.shipping_policy set base_fee = 3000, free_min_cans = 12, updated_at = now() where id = 1;

-- 4. 가격 계산에 월 한정 반영 (200 의 _price_items 그대로 + 월 한정 확인)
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
  v_month    int;
  v_month_short text[] := '{}';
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
    -- 300: 월 한정 상품(monthly_limit)은 이번 달(한국 시간) 남은 수량을 넘겨 팔지 않는다
    v_month := public._monthly_remaining(r.sku);
    if v_month is not null then
      v_avail := least(v_avail, v_month);
      if r.qty > v_month then v_month_short := v_month_short || r.sku; end if;
    end if;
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
  -- 월 한정으로 막힌 상품을 재고 부족 목록에 합친다 (place_order 가 out_of_stock 으로 거절)
  select coalesce(array_agg(distinct s order by s), '{}') into v_short
    from unnest(v_short || v_month_short) s;

  select * into v_pol from public.shipping_policy where id = 1;
  return jsonb_build_object('ok', true, 'lines', v_lines, 'subtotal', v_subtotal, 'cans', v_cans,
    'shippingFee', case when v_cans >= coalesce(v_pol.free_min_cans, 12) then 0 else coalesce(v_pol.base_fee, 3000) end,
    'freeMinCans', coalesce(v_pol.free_min_cans, 12),
    'shortage', to_jsonb(v_short));
end $$;

revoke execute on function public._price_items(jsonb) from public, anon, authenticated, service_role;

-- 5. 공개 재고 표시에도 월 한정 반영 (220 과 같은 규칙: 10개 미만일 때만 숫자)
create or replace function public.product_availability()
returns table (sku text, available int, sold_out boolean)
language sql stable security definer set search_path = '' as $$
  select s.sku, case when s.sets < 10 then s.sets end, s.sets < 1
    from (select p.sku, p.sort,
                 least(case when p.inventory_code is null then 20
                            else greatest(0, (i.on_hand - i.reserved) / p.inventory_units) end,
                       coalesce(public._monthly_remaining(p.sku), 20)) as sets
            from public.products p left join public.inventory_items i on i.code = p.inventory_code
           where p.is_active) s
   order by s.sort;
$$;
revoke execute on function public.product_availability() from public;
grant execute on function public.product_availability() to anon, authenticated, service_role;
