-- ============================================================================
-- 210 보안 보강 (261206 밤샘 보안 점검). 000·100·200 뒤에 적용.
-- 000·100 은 운영 DB 에 이미 적용돼 있어 고치지 않고 여기서 덧씌운다.
--   1. 새로 만드는 함수의 PUBLIC 실행 기본값 회수 (000 의 스키마 지정 회수는 PUBLIC 에 효과 없음)
--   2. 주문번호를 추측할 수 없게: 날짜 + 8자리 난수 (비회원 "주문번호 + 휴대전화" 조회를 순번으로 훑지 못하게)
--   3. 보관기간 파기: 결제 없이 취소된 주문(30일), 첫 주문 할인 기록(5년)
--   4. 고객이 자기 주문 이력·취소 내역에서 관리자 ID·관리자 메모를 읽지 못하게 (칸 단위 권한)
--   5. 공개 재고 함수: 판매 가능 수량을 20(한 번에 담을 수 있는 최대)으로 잘라 창고 규모·판매 속도를 숨김
-- ============================================================================

-- 1. ---------------------------------------------------------------------------
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;

-- 2. ---------------------------------------------------------------------------
-- gen_random_uuid() 는 암호학적 난수(pg 13+ 기본 제공)라 확장 없이 쓴다. 겹치면 다시 뽑음
create or replace function public._new_order_no() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v text;
  i int := 0;
begin
  loop
    v := 'L' || to_char(now() at time zone 'Asia/Seoul', 'YYMMDD') || '-'
         || lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))::bit(48)::bigint) % 100000000)::text, 8, '0');
    exit when not exists (select 1 from public.orders where order_no = v);
    i := i + 1;
    if i > 20 then raise exception 'order_no_exhausted'; end if;
  end loop;
  return v;
end $$;
revoke execute on function public._new_order_no() from public, anon, authenticated;
alter table public.orders alter column order_no set default public._new_order_no();

-- 3. ---------------------------------------------------------------------------
create or replace function public.run_retention() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := '{}'::jsonb;
  n int;
begin
  delete from public.identity_requests where created_at < now() - interval '24 hours';
  get diagnostics n = row_count; r := r || jsonb_build_object('identity_requests', n);
  delete from public.cart_items where updated_at < now() - interval '90 days';
  get diagnostics n = row_count; r := r || jsonb_build_object('cart_items', n);
  update public.coupon_issues set status = 'expired' where status = 'available' and expires_at < now();
  delete from public.coupon_issues where status in ('expired','revoked') and expires_at < now() - interval '6 months';
  get diagnostics n = row_count; r := r || jsonb_build_object('coupon_issues', n);
  delete from public.webhook_events where received_at < now() - interval '1 year';
  delete from public.rate_limit_hits where window_start < now() - interval '2 days';
  delete from public.cs_notes where created_at < now() - interval '3 years';
  get diagnostics n = row_count; r := r || jsonb_build_object('cs_notes', n);
  delete from public.orders where retain_until is not null and retain_until < current_date;   -- 하위 표 cascade
  get diagnostics n = row_count; r := r || jsonb_build_object('orders_retained', n);
  delete from public.orders where status = 'expired' and created_at < now() - interval '30 days';
  get diagnostics n = row_count; r := r || jsonb_build_object('orders_expired', n);
  -- 결제 없이 닫힌 주문(결제 실패·결제 전 고객 취소·다른 주문으로 대체): 계약이 성립하지 않아 5년 보관 대상이 아님.
  -- 늦게 도착한 결제를 자동 취소·대조할 여유를 두고 30일 뒤 파기
  delete from public.orders
   where status = 'cancelled' and paid_at is null and retain_until is null
     and coalesce(cancelled_at, created_at) < now() - interval '30 days';
  get diagnostics n = row_count; r := r || jsonb_build_object('orders_unpaid_cancelled', n);
  -- 첫 주문 할인 1인 1회 기록(CI 의 HMAC 해시): 마지막 변경 5년 뒤 파기 (처리방침에 고지)
  delete from public.first_order_claims where updated_at < now() - interval '5 years';
  get diagnostics n = row_count; r := r || jsonb_build_object('first_order_claims', n);
  perform set_config('latz.retention', 'on', true);
  delete from public.admin_audit_log where created_at < now() - interval '2 years';
  get diagnostics n = row_count; r := r || jsonb_build_object('admin_audit_log', n);
  perform set_config('latz.retention', 'off', true);
  return r;
end $$;
revoke execute on function public.run_retention() from public, anon, authenticated, service_role;
-- 원격 적용 때 (대표 몫): create extension if not exists pg_cron;
--   select cron.schedule('latz-retention', '0 19 * * *', $$select public.run_retention()$$);

-- 4. ---------------------------------------------------------------------------
revoke select on public.order_events from authenticated;
grant select (id, order_id, from_status, to_status, created_at) on public.order_events to authenticated;
revoke select on public.payment_cancellations from authenticated;
grant select (id, payment_id, amount, requested_by, status, created_at, finished_at) on public.payment_cancellations to authenticated;

-- 5. ---------------------------------------------------------------------------
create or replace function public.product_availability()
returns table (sku text, available int, sold_out boolean)
language sql stable security definer set search_path = '' as $$
  select p.sku,
         case when p.inventory_code is null then 20
              else least(20, greatest(0, (i.on_hand - i.reserved) / p.inventory_units)) end,
         p.inventory_code is not null and (i.on_hand - i.reserved) < p.inventory_units
    from public.products p left join public.inventory_items i on i.code = p.inventory_code
   where p.is_active
   order by p.sort;
$$;
revoke execute on function public.product_availability() from public;
grant execute on function public.product_availability() to anon, authenticated, service_role;
