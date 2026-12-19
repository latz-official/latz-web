// 출고 처리 서버 함수 (관리자 화면 /admin/orders/ 가 api/admin/orders/shipping.js 를 거쳐 부른다)
//
//   listShippingOrders({ statuses, limit, admin, request })
//     → [{ orderId, orderNo, status, createdAt, paidAt, shippedAt, deliveredAt, total, refunded, buyerType,
//          orderer:{name,phone}, recipient:{name,phone,postcode,address1,address2,memo}, items:[{name,qty,gift}],
//          courier, trackingNo, cancellationPending, source:{landing,refHost,utm…,visits,trail}|null }]
//     받는 분 정보를 그대로 돌려주므로 작업 기록 'order.list' 를 남긴다 (몇 건 봤는지만, 개인정보 원문은 안 남김)
//   setShipping({ orderId, action, courier, trackingNo, admin, request })
//     action: 'preparing' | 'shipping' | 'delivered'  → DB 함수 admin_set_shipping (supabase/migrations/260_shipping.sql)
//     작업 기록 'order.status' (운송장 입력은 'order.tracking')
import { ApiError } from '../_lib/errors.js';
import { getServiceClient } from '../_lib/supabase.js';
import { logAdminAction } from '../_lib/audit.js';
import { callRpc } from './common.js';

export const SHIPPING_STATUSES = ['paid', 'preparing', 'shipping', 'delivered'];
export const DEFAULT_COURIER = '우체국택배';

const ERRORS = {
  invalid_input: [400, '운송장 번호를 확인해 주세요. 숫자와 영문 6~30자입니다.'],
  not_found: [404, '주문을 찾을 수 없습니다.'],
  invalid_status: [409, '지금 주문 상태에서는 할 수 없습니다. 새로고침해 주세요.'],
  cancellation_pending: [409, '취소/환불이 진행 중인 주문이라 출고할 수 없습니다.'],
  adult_unverified: [409, '본인인증 전인 비회원 주문이라 출고할 수 없습니다. 고객이 인증하면 출고할 수 있습니다.'],
};

export async function listShippingOrders({ statuses, limit = 100, admin, request }) {
  const list = (statuses && statuses.length ? statuses : ['paid', 'preparing', 'shipping']).filter((s) => SHIPPING_STATUSES.includes(s));
  if (!list.length) throw new ApiError(400, 'invalid_input');
  const sb = getServiceClient();
  const { data, error } = await sb.from('orders')
    .select('id, order_no, buyer_type, status, total, refunded_amount, orderer_name, orderer_phone, recipient_name, recipient_phone, adult_verified_at, adult_due_at, '
      + 'postcode, address1, address2, delivery_memo, courier, tracking_no, paid_at, shipped_at, delivered_at, created_at, '
      + 'order_items(name, qty, gift), payments(payment_id, payment_cancellations(status)), '
      + 'order_attribution(landing_path, referrer_host, utm_source, utm_medium, utm_campaign, from_tag, first_seen_at, journey)')
    .in('status', list)
    // 결제 순서대로 (먼저 결제한 주문부터 출고). 배송 완료는 최근 것부터
    .order(list.length === 1 && list[0] === 'delivered' ? 'delivered_at' : 'paid_at', { ascending: !(list.length === 1 && list[0] === 'delivered'), nullsFirst: false })
    .limit(Math.min(Math.max(limit, 1), 200));
  if (error) {
    console.error(JSON.stringify({ level: 'error', code: 'db_error', ctx: 'listShippingOrders', pgCode: error.code }));
    throw new ApiError(500, 'internal_error');
  }
  await logAdminAction({ admin, action: 'order.list', targetType: 'order', request,
    detail: { purpose: 'shipping', statuses: list, count: data.length } });
  return data.map((o) => ({
    orderId: o.id, orderNo: o.order_no, status: o.status, buyerType: o.buyer_type,
    createdAt: o.created_at, paidAt: o.paid_at, shippedAt: o.shipped_at, deliveredAt: o.delivered_at,
    total: o.total, refunded: o.refunded_amount,
    orderer: { name: o.orderer_name, phone: o.orderer_phone },
    recipient: { name: o.recipient_name, phone: o.recipient_phone, postcode: o.postcode, address1: o.address1, address2: o.address2, memo: o.delivery_memo },
    items: (o.order_items || []).map((i) => ({ name: i.name, qty: i.qty, gift: i.gift })),
    courier: o.courier, trackingNo: o.tracking_no,
    cancellationPending: (o.payments || []).some((p) => (p.payment_cancellations || []).some((c) => c.status === 'requested')),
    // 261219 비회원 결제 뒤 본인인증 대기 (출고 막힘, 기한 지나면 자동 취소)
    adultPending: o.buyer_type === 'guest' && !o.adult_verified_at ? { dueAt: o.adult_due_at } : null,
    source: sourceOf(o.order_attribution),
  }));
}

/** 261215 주문 유입 경로 요약 (관리자 화면용). 기록이 없으면 null */
function sourceOf(a) {
  const r = Array.isArray(a) ? a[0] : a;
  if (!r) return null;
  const visits = Array.isArray(r.journey) ? r.journey : [];
  return {
    landing: r.landing_path, refHost: r.referrer_host, utmSource: r.utm_source, utmMedium: r.utm_medium, utmCampaign: r.utm_campaign,
    from: r.from_tag, firstSeenAt: r.first_seen_at, visits: visits.length,
    // 방문마다 들어온 곳과 본 페이지 수만 (페이지 목록 전체는 DB 에서 본다)
    trail: visits.map((v) => ({ at: v.at, from: v.utm_source || v.ref_host || v.from || null, pages: Array.isArray(v.pages) ? v.pages.length : 0 })),
  };
}

export async function setShipping({ orderId, action, courier, trackingNo, admin, request }) {
  if (!admin || !admin.userId) throw new ApiError(500, 'internal_error');
  if (action !== 'delivered') {
    // 261219 본인인증 전 비회원 주문은 출고 금지 (DB 트리거도 막지만, 여기서 알아듣기 쉬운 오류로)
    const { data: o, error } = await getServiceClient().from('orders').select('adult_verified_at').eq('id', orderId).maybeSingle();
    if (error) throw new ApiError(500, 'internal_error');
    if (o && !o.adult_verified_at) throw new ApiError(ERRORS.adult_unverified[0], 'adult_unverified', ERRORS.adult_unverified[1]);
  }
  const r = await callRpc('admin_set_shipping', {
    p_order_id: orderId, p_action: action, p_courier: courier || null, p_tracking_no: trackingNo || null, p_admin_user_id: admin.userId,
  });
  if (!r || r.ok !== true) {
    const code = (r && r.error) || 'conflict';
    const [status, message] = ERRORS[code] || [409, undefined];
    throw new ApiError(status, code, message, r && r.status ? { status: r.status } : undefined);
  }
  await logAdminAction({ admin, action: action === 'shipping' ? 'order.tracking' : 'order.status', targetType: 'order', targetId: orderId, request,
    detail: { orderNo: r.orderNo, from: r.from, to: r.status, courier: r.courier || null, trackingNo: r.trackingNo || null, corrected: !!r.corrected } });
  return { orderId, orderNo: r.orderNo, status: r.status, from: r.from, courier: r.courier, trackingNo: r.trackingNo,
    shippedAt: r.shippedAt, deliveredAt: r.deliveredAt, corrected: !!r.corrected };
}
