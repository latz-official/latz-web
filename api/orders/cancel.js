// F8 고객 주문 취소 (D11): 결제 전 → 주문 닫기(재고·쿠폰 예약 풂) / 결제 완료·배송 준비 전 → 포트원 전액 취소 → 환불 기록·재고 복구
// 배송 준비부터는 버튼 취소 불가 → 카카오톡 채널 문의 (관리자가 ⓒ 화면에서 refundOrder 로 처리)
// 회원: 로그인 + 주문 ID/번호 / 비회원: 조회 토큰 또는 주문번호 + 주문자 휴대전화
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { OrderNo, Phone010, Secret, Uuid, assertOwner, loadOrder, orderSummary } from '../_orders/common.js';
import { cancelUnpaidOrder, refundOrder } from '../_orders/refund.js';

const Body = z.object({
  orderId: Uuid.optional(),
  orderNo: OrderNo.optional(),
  phone: Phone010.optional(),
  guestToken: Secret.optional(),
  reason: z.string().trim().min(1).max(100).optional(),
}).strict().refine((b) => b.orderId || b.orderNo, { path: ['orderNo'] });

export const POST = createHandler({
  auth: 'optional',
  body: Body,
  rateLimit: [
    { name: 'orders.cancel.ip', by: 'ip', limit: 20, windowSec: 600 },
    { name: 'orders.cancel', by: 'user', limit: 10, windowSec: 600 },
  ],
  async handler({ user, body }) {
    const order = await loadOrder({ orderId: body.orderId, orderNo: body.orderNo });
    const who = assertOwner(order, { user, guestToken: body.guestToken, phone: body.phone });
    const reason = `고객 취소${body.reason ? ': ' + body.reason : ''}`;
    const result = order.status === 'pending_payment'
      ? await cancelUnpaidOrder({ orderId: order.id, requestedBy: who })
      : await refundOrder({ orderId: order.id, reason, requestedBy: who, restock: 'all' });
    const fresh = await loadOrder({ orderId: order.id });
    return { result: result.status, order: orderSummary(fresh) };
  },
});
