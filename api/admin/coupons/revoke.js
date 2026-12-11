// 쿠폰 관리자: 안 쓴 쿠폰 회수 (owner + 2단계 인증). 작업 기록 'coupon.revoke'
// POST /api/admin/coupons/revoke  { issueId }   사용 가능(available) 상태만. 결제 중이거나 이미 쓴 쿠폰은 409
import { z } from 'zod';
import { createHandler } from '../../_lib/http.js';
import { Uuid } from '../../_orders/common.js';
import { revokeCoupon } from '../../_orders/coupons.js';

const Body = z.object({ issueId: Uuid }).strict();

export const POST = createHandler({
  auth: 'owner',
  body: Body,
  rateLimit: [{ name: 'admin.coupons.revoke', by: 'user', limit: 60, windowSec: 60 }],
  async handler({ request, user, body }) {
    return await revokeCoupon({ issueId: body.issueId, admin: { userId: user.userId, email: user.email }, request });
  },
});
