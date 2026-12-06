-- 261206 가상계좌 (KG이니시스 실연동 준비)
-- 가상계좌는 결제창에서 계좌만 발급되고, 고객이 은행에서 입금해야 결제가 끝난다.
-- 결제 대기 30분이 지나면 예약 작업(F14)이 주문을 닫아 버리므로, 계좌가 발급되면 입금 기한까지 주문(재고·쿠폰 예약)을 열어 둔다.
--   p_due: 포트원이 알려 준 입금 기한. 없거나 너무 멀면 72시간으로 자름 (재고를 오래 잡아 두지 않게) + 15분 여유
--   입금 기한이 지나도 입금이 없으면 예약 작업이 포트원에 다시 물어보고(아직 입금 전) 주문을 만료시킨다.
create or replace function public.hold_for_deposit(p_payment_id text, p_due timestamptz)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_until timestamptz;
begin
  select o.* into v_order
    from public.orders o join public.payments p on p.order_id = o.id
   where p.payment_id = p_payment_id
     for update of o;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_order.status <> 'pending_payment' then
    return jsonb_build_object('ok', false, 'error', 'not_pending', 'status', v_order.status);
  end if;
  -- 입금 기한이 이미 지났으면 늘리지 않음 (만료 작업이 다시 물어볼 때마다 15분씩 밀리지 않게)
  if p_due is not null and p_due <= now() then
    return jsonb_build_object('ok', true, 'expiresAt', v_order.expires_at);
  end if;
  v_until := least(coalesce(p_due, now() + interval '24 hours'), now() + interval '72 hours') + interval '15 minutes';
  if v_until > v_order.expires_at then
    update public.orders set expires_at = v_until where id = v_order.id;
    insert into public.order_events (order_id, from_status, to_status, actor, note)
    values (v_order.id, 'pending_payment', 'pending_payment', 'system', 'virtual_account_issued');
  end if;
  return jsonb_build_object('ok', true, 'expiresAt', greatest(v_until, v_order.expires_at));
end $$;

revoke execute on function public.hold_for_deposit(text, timestamptz) from public, anon, authenticated;
grant execute on function public.hold_for_deposit(text, timestamptz) to service_role;
