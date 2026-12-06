// 장바구니·주문서 금액 미리보기 (읽기만). 가격·배송비·쿠폰·재고는 모두 DB 기준으로 서버가 계산한다.
// 화면은 이 값을 보여 주기만 하고, 실제 결제 금액은 주문 생성(create) 때 서버가 다시 계산한다.
// 첫 주문 10% 할인: 회원은 저장된 본인인증으로 바로, 비회원은 본인인증 뒤 guest{guestKey, identityVerificationId} 를 보내면 계산
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { Items, PortoneId, Secret, Uuid, callRpc, hashSecret, rpcError } from '../_orders/common.js';

const Body = z.object({
  items: Items,
  couponIssueId: Uuid.nullable().optional(),
  guest: z.object({ guestKey: Secret, identityVerificationId: PortoneId }).strict().optional(),
}).strict();

export const POST = createHandler({
  auth: 'optional',
  body: Body,
  rateLimit: [{ name: 'orders.quote', by: 'user', limit: 60, windowSec: 60 }],
  async handler({ user, body }) {
    const q = await callRpc('quote_order', {
      p_user_id: user ? user.userId : null, p_items: body.items, p_coupon_issue_id: body.couponIssueId || null,
      p_guest: !user && body.guest
        ? { identityRequestId: body.guest.identityVerificationId, keyHash: hashSecret('guest', body.guest.guestKey) } : null,
    });
    if (!q || q.ok !== true) throw rpcError(q);
    const shortage = q.shortage || [];
    return {
      // 재고 수량은 10개 미만일 때만 알려 줌 (대표 결정 261206). 부족 여부는 short 로 따로
      lines: q.lines.map((l) => ({ sku: l.sku, name: l.name, cans: l.cans, unitPrice: l.unitPrice, listPrice: l.listPrice,
        qty: l.qty, lineTotal: l.lineTotal, gift: l.gift,
        available: l.available < 10 ? l.available : null, soldOut: l.soldOut,
        short: l.qty > l.available || shortage.includes(l.sku) })),
      subtotal: q.subtotal, cans: q.cans, shippingFee: q.shippingFee, freeMinCans: q.freeMinCans,
      discount: q.discount, discountKind: q.discountKind || null, total: q.total, shortage: q.shortage,
      firstOrder: q.firstOrder,   // { rate: 10, eligible: true|false|null(인증 전), discount }
      coupon: q.coupon ? { ok: q.coupon.ok, applied: !!q.coupon.applied, error: q.coupon.error || null,
        discount: q.coupon.discount || 0, name: q.coupon.name || null } : null,
      coupons: q.coupons,
    };
  },
});
