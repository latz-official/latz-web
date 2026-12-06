// F8 고객 주문 취소 (D11): 결제 전 → 주문 닫기(재고·쿠폰 예약 풂) / 결제 완료·배송 준비 전 → 포트원 전액 취소 → 환불 기록·재고 복구
// 배송 준비부터는 버튼 취소 불가 → 카카오톡 채널 문의 (관리자가 ⓒ 화면에서 refundOrder 로 처리)
// 회원: 로그인 + 주문 ID/번호 / 비회원: 조회 토큰 또는 주문번호 + 주문자 휴대전화
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { ApiError } from '../_lib/errors.js';
import { OrderNo, Phone010, Secret, Uuid, assertOwner, guestPhoneLimit, loadOrder, orderSummary, paidByVirtualAccount } from '../_orders/common.js';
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
    { name: 'orders.guest.ip', by: 'ip', limit: 20, windowSec: 600, failClosed: true },
    { name: 'orders.cancel', by: 'user', limit: 10, windowSec: 600 },
  ],
  async handler({ user, body }) {
    if (body.phone) await guestPhoneLimit(body.phone); // 가짜 토큰을 붙여 제한을 건너뛰지 못하게 (토큰이 틀리면 전화번호로 확인하므로)
    const order = await loadOrder({ orderId: body.orderId, orderNo: body.orderNo });
    let who = assertOwner(order, { user, guestToken: body.guestToken, phone: body.phone });
    // 전화번호만으로는 결제한 주문을 취소할 수 없음 (전화번호를 아는 다른 사람일 수 있음). 결제 전 주문 닫기만 허용
    if (who === 'guest_phone' && order.status !== 'pending_payment') {
      throw new ApiError(403, 'cancel_needs_token', '결제한 비회원 주문은 주문 완료 화면의 조회 링크나 카카오톡 채널로 취소를 요청해 주세요.');
    }
    // 가상계좌로 낸 돈은 환불받을 계좌가 있어야 돌려줄 수 있음 → 버튼 취소 대신 문의로 (관리자가 계좌를 받아 처리)
    if (order.status !== 'pending_payment' && paidByVirtualAccount(order)) {
      throw new ApiError(409, 'cancel_needs_refund_account', '가상계좌로 결제한 주문은 환불받을 계좌가 필요해 카카오톡 채널로 취소를 요청해 주세요.');
    }
    const masked = who === 'guest_phone';
    if (masked) who = 'guest';
    const reason = `고객 취소${body.reason ? ': ' + body.reason : ''}`;
    const result = order.status === 'pending_payment'
      ? await cancelUnpaidOrder({ orderId: order.id, requestedBy: who })
      : await refundOrder({ orderId: order.id, reason, requestedBy: who, restock: 'all' });
    const fresh = await loadOrder({ orderId: order.id });
    return { result: result.status, order: orderSummary(fresh, { masked }) };
  },
});
