-- 261208 출고 처리 (관리자 화면 /admin/orders/ → api/admin/orders/shipping.js 가 부름)
-- 결제된 주문을 배송 준비 중 → 배송 중(택배사 + 운송장 번호) → 배송 완료로 옮긴다.
-- 상태 변경, order_events 기록, 배송 시작 알림(메일, 알림톡 대기열)을 한 번에(한 트랜잭션) 처리.
-- 재고는 결제 때 이미 확정(committed)되어 orders_stock_on_status 트리거가 이 이동들에서는 아무것도 하지 않는다.
--
-- admin_set_shipping(p_order_id, p_action, p_courier, p_tracking_no, p_admin_user_id)
--   p_action: 'preparing'  paid → preparing
--             'shipping'   paid|preparing → shipping (운송장 필수, shipped_at 기록, 알림 shipping_started)
--                          shipping → shipping 은 운송장 고치기 (알림은 다시 쌓지 않음)
--             'delivered'  shipping → delivered (delivered_at 기록)
--   취소, 환불 요청이 진행 중인 주문은 막는다 (cancellation_pending)
--   반환: { ok, orderNo, status, from, courier, trackingNo, shippedAt, deliveredAt, corrected? }
--         또는 { ok:false, error:'invalid_input'|'not_found'|'invalid_status'|'cancellation_pending', status? }
create or replace function public.admin_set_shipping(
  p_order_id uuid, p_action text, p_courier text, p_tracking_no text, p_admin_user_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order   public.orders%rowtype;
  v_actor   text;
  v_courier text := nullif(btrim(coalesce(p_courier, '')), '');
  v_track   text := upper(regexp_replace(coalesce(p_tracking_no, ''), '[\s-]', '', 'g'));
  v_to      public.order_status;
  v_from    public.order_status;
begin
  if p_order_id is null or p_admin_user_id is null or p_action not in ('preparing','shipping','delivered') then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;
  v_actor := 'admin:' || p_admin_user_id::text;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  v_from := v_order.status;

  if exists (select 1 from public.payment_cancellations c join public.payments p on p.payment_id = c.payment_id
              where p.order_id = p_order_id and c.status = 'requested') then
    return jsonb_build_object('ok', false, 'error', 'cancellation_pending', 'status', v_order.status);
  end if;

  if p_action = 'preparing' then
    if v_order.status <> 'paid' then
      return jsonb_build_object('ok', false, 'error', 'invalid_status', 'status', v_order.status);
    end if;
    v_to := 'preparing';
    update public.orders set status = v_to where id = p_order_id;
    insert into public.order_events (order_id, from_status, to_status, actor, note)
    values (p_order_id, v_order.status, v_to, v_actor, '출고 준비');

  elsif p_action = 'shipping' then
    if v_track !~ '^[0-9A-Z]{6,30}$' then return jsonb_build_object('ok', false, 'error', 'invalid_input'); end if;
    v_courier := left(coalesce(v_courier, '우체국택배'), 40);
    if v_order.status = 'shipping' then
      -- 운송장 고치기
      update public.orders set courier = v_courier, tracking_no = v_track where id = p_order_id;
      insert into public.order_events (order_id, from_status, to_status, actor, note)
      values (p_order_id, 'shipping', 'shipping', v_actor, left('운송장 수정 ' || v_courier || ' ' || v_track, 200));
      return jsonb_build_object('ok', true, 'orderNo', v_order.order_no, 'status', 'shipping', 'from', 'shipping',
        'courier', v_courier, 'trackingNo', v_track, 'shippedAt', v_order.shipped_at, 'deliveredAt', null, 'corrected', true);
    end if;
    if v_order.status not in ('paid','preparing') then
      return jsonb_build_object('ok', false, 'error', 'invalid_status', 'status', v_order.status);
    end if;
    v_to := 'shipping';
    update public.orders set status = v_to, courier = v_courier, tracking_no = v_track, shipped_at = now()
     where id = p_order_id;
    insert into public.order_events (order_id, from_status, to_status, actor, note)
    values (p_order_id, v_order.status, v_to, v_actor, left('출고 ' || v_courier || ' ' || v_track, 200));
    insert into public.notifications (order_id, kind, channel) values
      (p_order_id, 'shipping_started', 'email'), (p_order_id, 'shipping_started', 'alimtalk')
    on conflict do nothing;

  else -- delivered
    if v_order.status <> 'shipping' then
      return jsonb_build_object('ok', false, 'error', 'invalid_status', 'status', v_order.status);
    end if;
    v_to := 'delivered';
    update public.orders set status = v_to, delivered_at = now() where id = p_order_id;
    insert into public.order_events (order_id, from_status, to_status, actor, note)
    values (p_order_id, v_order.status, v_to, v_actor, '배송 완료');
  end if;

  select * into v_order from public.orders where id = p_order_id;
  return jsonb_build_object('ok', true, 'orderNo', v_order.order_no, 'status', v_order.status, 'from', v_from,
    'courier', v_order.courier, 'trackingNo', v_order.tracking_no, 'shippedAt', v_order.shipped_at, 'deliveredAt', v_order.delivered_at);
end $$;

revoke execute on function public.admin_set_shipping(uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.admin_set_shipping(uuid, text, text, text, uuid) to service_role;
