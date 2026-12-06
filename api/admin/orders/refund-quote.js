// 관리자 상품별 부분 환불 금액 미리보기 (staff 이상 + 2단계 인증). ⓒ 관리자 화면이 환불 전에 보여 줄 금액
// 입력: { orderId, items: [{ sku, qty }] }
// 출력: { ok, amount, allItems, lines:[{ sku, qty, gross, discountShare, refund }], discount, discountKind }
//   할인(쿠폰·첫 주문 10%)은 상품 금액 비율로 나눠 뺌. 남은 상품 전부면 남은 결제 금액 전부(배송비 포함)
import { z } from 'zod';
import { createHandler } from '../../_lib/http.js';
import { Sku, Uuid } from '../../_orders/common.js';
import { getRefundQuote } from '../../_orders/refund.js';

const Body = z.object({
  orderId: Uuid,
  items: z.array(z.object({ sku: Sku, qty: z.number().int().min(1).max(20) }).strict()).min(1).max(10),
}).strict();

export const POST = createHandler({
  auth: 'admin',
  body: Body,
  rateLimit: [{ name: 'admin.refund_quote', by: 'user', limit: 120, windowSec: 60 }],
  async handler({ body }) {
    return await getRefundQuote(body.orderId, body.items);
  },
});
