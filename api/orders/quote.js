// 장바구니·주문서 금액 미리보기 (읽기만). 가격·배송비·쿠폰·재고는 모두 DB 기준으로 서버가 계산한다.
// 화면은 이 값을 보여 주기만 하고, 실제 결제 금액은 주문 생성(create) 때 서버가 다시 계산한다.
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { Items, Uuid, callRpc, rpcError } from '../_orders/common.js';

const Body = z.object({ items: Items, couponIssueId: Uuid.nullable().optional() }).strict();

export const POST = createHandler({
  auth: 'optional',
  body: Body,
  rateLimit: [{ name: 'orders.quote', by: 'user', limit: 60, windowSec: 60 }],
  async handler({ user, body }) {
    const q = await callRpc('quote_order', {
      p_user_id: user ? user.userId : null, p_items: body.items, p_coupon_issue_id: body.couponIssueId || null,
    });
    if (!q || q.ok !== true) throw rpcError(q);
    return {
      lines: q.lines.map((l) => ({ sku: l.sku, name: l.name, cans: l.cans, unitPrice: l.unitPrice, listPrice: l.listPrice,
        qty: l.qty, lineTotal: l.lineTotal, gift: l.gift, available: l.available, soldOut: l.soldOut })),
      subtotal: q.subtotal, cans: q.cans, shippingFee: q.shippingFee, freeMinCans: q.freeMinCans,
      discount: q.discount, total: q.total, shortage: q.shortage,
      coupon: q.coupon ? { ok: q.coupon.ok, error: q.coupon.error || null, discount: q.coupon.discount || 0, name: q.coupon.name || null } : null,
      coupons: q.coupons,
    };
  },
});
