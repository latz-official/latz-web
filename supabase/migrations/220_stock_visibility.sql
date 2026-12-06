-- 261206 대표 결정: 재고 수량은 고객에게 보이지 않게. 상품 단위로 10개 미만 남았을 때만 숫자를 알려 준다.
-- product_availability() 는 익명도 부를 수 있는 공개 함수라 여기서 가린다 (API 를 거치지 않고 Supabase 로 직접 불러도 같음).
--   available: 10개 미만이면 그 수, 10개 이상이면 null (많이 남음)
--   sold_out : 1개도 못 팔면 true
-- 주문·결제 때 실제 확인과 차감은 그대로 quote_order / place_order 가 서버 키로만 한다.
create or replace function public.product_availability()
returns table (sku text, available int, sold_out boolean)
language sql stable security definer set search_path = '' as $$
  select s.sku, case when s.sets < 10 then s.sets end, s.sets < 1
    from (select p.sku, p.sort,
                 case when p.inventory_code is null then 20
                      else greatest(0, (i.on_hand - i.reserved) / p.inventory_units) end as sets
            from public.products p left join public.inventory_items i on i.code = p.inventory_code
           where p.is_active) s
   order by s.sort;
$$;
revoke execute on function public.product_availability() from public;
grant execute on function public.product_availability() to anon, authenticated, service_role;
