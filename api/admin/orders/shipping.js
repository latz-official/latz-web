// 관리자 출고 처리 (staff 이상 + 2단계 인증, 마지막 로그인 8시간 안). 화면: /admin/orders/
// GET  /api/admin/orders/shipping?status=paid,preparing,shipping   출고할 주문 목록 (받는 분 이름/주소/전화, 상품)
// POST /api/admin/orders/shipping  { orderId, action:'preparing'|'shipping'|'delivered', courier?, trackingNo? }
//   shipping: 운송장 필수, 택배사 없으면 우체국택배. 이미 배송 중이면 운송장 고치기 (알림 다시 안 감)
//   상태 변경, order_events, 배송 시작 알림 대기열은 DB 함수 admin_set_shipping 이 한 번에 처리
import { z } from 'zod';
import { createHandler } from '../../_lib/http.js';
import { Uuid } from '../../_orders/common.js';
import { listShippingOrders, setShipping, SHIPPING_STATUSES } from '../../_orders/shipping.js';

const Body = z.object({
  orderId: Uuid,
  action: z.enum(['preparing', 'shipping', 'delivered']),
  courier: z.string().trim().max(40).optional(),
  trackingNo: z.string().trim().max(40).regex(/^[0-9A-Za-z\s-]*$/).optional(),
}).strict();

export const GET = createHandler({
  auth: 'admin',
  rateLimit: [{ name: 'admin.shipping.list', by: 'user', limit: 120, windowSec: 60 }],
  async handler({ url, user, request }) {
    const raw = (url.searchParams.get('status') || '').split(',').map((s) => s.trim()).filter(Boolean);
    const statuses = raw.filter((s) => SHIPPING_STATUSES.includes(s));
    const orders = await listShippingOrders({ statuses, limit: 200, admin: { userId: user.userId, email: user.email }, request });
    return { orders };
  },
});

export const POST = createHandler({
  auth: 'admin',
  body: Body,
  rateLimit: [{ name: 'admin.shipping.set', by: 'user', limit: 120, windowSec: 60 }],
  async handler({ request, user, body }) {
    return await setShipping({
      orderId: body.orderId, action: body.action, courier: body.courier, trackingNo: body.trackingNo,
      admin: { userId: user.userId, email: user.email }, request,
    });
  },
});
