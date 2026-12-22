-- 261222 본인인증을 안 해도 주문을 자동 취소하지 않는다 (대표 "발송만 안 됨, 환불 기한 없음").
-- 예약 작업이 가져가는 목록을 '만 19세 미만으로 확인됐는데 아직 취소가 안 끝난 주문'으로 좁힌다.
-- 발송 막기(orders 트리거), 만 19세 미만 즉시 취소는 그대로.
create or replace function public.list_due_unverified_orders(p_limit int default 20)
returns table (order_id uuid, under_19 boolean)
language sql stable security definer set search_path = '' as $$
  select o.id, true
    from public.orders o
   where o.status = 'paid' and o.adult_verified_at is null
     and o.adult_due_at is not null and o.adult_due_at < now()
     and exists (select 1 from public.identity_requests r where r.consumed_order_id = o.id and r.adult_ok is false)
     and not exists (select 1 from public.payments p join public.payment_cancellations c on c.payment_id = p.payment_id
                      where p.order_id = o.id and c.status = 'requested')
     and not exists (select 1 from public.payments p where p.order_id = o.id and p.method = 'virtual_account'
                      and p.status in ('paid','partial_cancelled'))
   order by o.adult_due_at
   limit least(greatest(p_limit, 1), 100);
$$;
