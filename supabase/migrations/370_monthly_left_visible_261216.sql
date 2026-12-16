-- 261216 대표: 상품 상세의 월 한정 박스(6+2) '잔여 N개'를 DB 값으로 보여 준다.
-- 220 의 규칙(10개 이상 남으면 숫자 숨김 = null)은 그대로 두되, 월 한정 상품(monthly_limit 있음)만 예외로
-- 이번 달 남은 수를 그대로 알려 준다. 월 한정 수량은 원래 공개하는 숫자라 숨길 이유가 없다.
-- (이전에는 null 이 오면 페이지가 shop.js 의 고정값 10 을 대신 써서, DB 와 상관없이 '잔여 10개'가 보였다)
create or replace function public.product_availability()
returns table (sku text, available int, sold_out boolean)
language sql stable security definer set search_path = '' as $$
  select s.sku, case when s.monthly or s.sets < 10 then s.sets end, s.sets < 1
    from (select p.sku, p.sort, p.monthly_limit is not null as monthly,
                 least(case when p.inventory_code is null then 20
                            else greatest(0, (i.on_hand - i.reserved) / p.inventory_units) end,
                       coalesce(public._monthly_remaining(p.sku), 20)) as sets
            from public.products p left join public.inventory_items i on i.code = p.inventory_code
           where p.is_active) s
   order by s.sort;
$$;
revoke execute on function public.product_availability() from public;
grant execute on function public.product_availability() to anon, authenticated, service_role;
