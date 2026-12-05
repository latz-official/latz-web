// 주문 조회. 비회원: 주문번호 + 주문자 휴대전화, 또는 완료 화면이 가진 조회 토큰. 회원: 로그인 + 주문번호(또는 주문 ID)
// 맞지 않으면 언제나 같은 404 (주문번호가 있는지조차 알리지 않음). 추측 공격을 막으려고 IP 당 호출 수를 강하게 제한
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { ApiError } from '../_lib/errors.js';
import { OrderNo, Phone010, Secret, Uuid, assertOwner, loadOrder, orderSummary } from '../_orders/common.js';

const Body = z.object({
  orderNo: OrderNo.optional(),
  orderId: Uuid.optional(),
  phone: Phone010.optional(),
  guestToken: Secret.optional(),
}).strict().refine((b) => b.orderNo || b.orderId, { path: ['orderNo'] });

export const POST = createHandler({
  auth: 'optional',
  body: Body,
  rateLimit: [
    { name: 'orders.lookup.ip', by: 'ip', limit: 20, windowSec: 600 },
    { name: 'orders.lookup', by: 'user', limit: 60, windowSec: 600 },
  ],
  async handler({ user, body }) {
    if (!user && !body.guestToken && !body.phone) throw new ApiError(400, 'invalid_input', '주문번호와 휴대전화번호를 입력해 주세요.');
    const order = await loadOrder({ orderId: body.orderId, orderNo: body.orderNo });
    assertOwner(order, { user, guestToken: body.guestToken, phone: body.phone });
    return { order: orderSummary(order) };
  },
});
