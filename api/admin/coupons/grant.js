// 쿠폰 관리자: 쿠폰 발급 (owner + 2단계 인증). 작업 기록 'coupon.grant'
// POST /api/admin/coupons/grant  { userId, count(1~10), kind:'percent'|'fixed', value, minSubtotal?, validDays(1~365), name(50자) }
//   쿠폰 한 종류는 회원당 1번만 줄 수 있어서, 장수만큼 1회용 쿠폰을 만들어 한 장씩 준다 (DB 함수 admin_grant_coupons)
import { z } from 'zod';
import { createHandler } from '../../_lib/http.js';
import { Uuid } from '../../_orders/common.js';
import { grantCoupons } from '../../_orders/coupons.js';

const Body = z.object({
  userId: Uuid,
  count: z.number().int().min(1).max(10),
  kind: z.enum(['percent', 'fixed']),
  value: z.number().int().min(1).max(10_000_000),
  minSubtotal: z.number().int().min(0).max(10_000_000).optional(),
  validDays: z.number().int().min(1).max(365),
  name: z.string().trim().min(1).max(50),
}).strict().refine((b) => (b.kind === 'percent' ? b.value <= 100 : b.value >= 100), { message: 'invalid_value' });

export const POST = createHandler({
  auth: 'owner',
  body: Body,
  rateLimit: [{ name: 'admin.coupons.grant', by: 'user', limit: 30, windowSec: 60 }],
  async handler({ request, user, body }) {
    return await grantCoupons({ ...body, admin: { userId: user.userId, email: user.email }, request });
  },
});
