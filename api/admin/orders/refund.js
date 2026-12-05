// F11 관리자 취소·환불 (owner + 2단계 인증). ⓒ 관리자 화면이 부른다. 작업 기록 'order.refund' 이 남는다
// 입력: { orderId, amount?(없으면 남은 금액 전부) 또는 items?:[{sku,qty}](상품별, 할인 안분은 서버 계산), reason,
//        restock?: 'all'|'none'|'items'|[{sku,qty}] }
// 출력: { status:'succeeded'|'pending'|'failed', orderStatus, refundedAmount, restocked, fullRefund, amount }
// 반품 도착 후 3영업일 안 환불(전자상거래법 제18조) 기한 표시는 ⓒ 화면 몫
import { z } from 'zod';
import { createHandler } from '../../_lib/http.js';
import { Sku, Uuid } from '../../_orders/common.js';
import { refundOrder } from '../../_orders/refund.js';

const Body = z.object({
  orderId: Uuid,
  amount: z.number().int().min(1).max(10_000_000).nullable().optional(),
  reason: z.string().trim().min(1).max(200),
  items: z.array(z.object({ sku: Sku, qty: z.number().int().min(1).max(20) }).strict()).min(1).max(10).optional(),
  restock: z.union([z.enum(['all', 'none', 'items']), z.array(z.object({ sku: Sku, qty: z.number().int().min(1).max(20) }).strict()).min(1).max(10)]).optional(),
}).strict();

export const POST = createHandler({
  auth: 'owner',
  body: Body,
  rateLimit: [{ name: 'admin.refund', by: 'user', limit: 30, windowSec: 60 }],
  async handler({ request, user, body }) {
    return await refundOrder({
      orderId: body.orderId, amount: body.amount ?? null, items: body.items || null, reason: body.reason, requestedBy: 'admin',
      admin: { userId: user.userId, email: user.email }, restock: body.restock, request,
    });
  },
});
