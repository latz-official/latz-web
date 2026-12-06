// F6 결제 완료 확인. 결제창이 끝난 뒤(PC: 응답 직후, 모바일: /order/complete/ 로 돌아온 뒤) 브라우저가 부른다.
// 브라우저가 말하는 결과는 믿지 않고 포트원에 직접 조회 → 금액이 주문과 1원이라도 다르면 자동 전액 취소 (sync.js)
// 가상계좌: 계좌가 발급되면 status 'awaiting_deposit' + virtualAccount(은행·계좌번호·예금주·입금 기한) → 화면에 입금 안내
// abandoned: 결제창을 닫았거나 실패 → 포트원에서도 미결제면 주문을 닫고 재고를 풂 (다시 결제하려면 주문서에서 새로)
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { PortoneId, Secret, assertOwner, loadOrder, orderSummary } from '../_orders/common.js';
import { syncPayment } from '../_orders/sync.js';

const Body = z.object({
  paymentId: PortoneId,
  guestToken: Secret.optional(),
  abandoned: z.boolean().optional(),
}).strict();

export const POST = createHandler({
  auth: 'optional',
  body: Body,
  rateLimit: [{ name: 'payments.complete', by: 'user', limit: 30, windowSec: 60 }],
  async handler({ user, body }) {
    const before = await loadOrder({ paymentId: body.paymentId });
    assertOwner(before, { user, guestToken: body.guestToken });
    const r = await syncPayment(body.paymentId, { abandoned: !!body.abandoned, source: 'complete' });
    const order = await loadOrder({ orderId: before.id });
    return { status: r.status, reason: r.reason || null, virtualAccount: r.virtualAccount || null, order: orderSummary(order) };
  },
});
