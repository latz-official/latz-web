// 관리자 재고 조정 (owner + 2단계 인증). ⓒ 관리자 화면이 부른다. 작업 기록 'inventory.adjust'
// 입력: { code: 'latz-can', mode: 'receive'|'adjust'|'set', qty, note }
// 출력: { code, onHand, reserved, available }
import { z } from 'zod';
import { createHandler } from '../../_lib/http.js';
import { adjustStock } from '../../_orders/inventory.js';

const Body = z.object({
  code: z.string().regex(/^[a-z0-9-]{1,40}$/),
  mode: z.enum(['receive', 'adjust', 'set']),
  qty: z.number().int().min(-100000).max(100000),
  note: z.string().trim().min(1).max(200),
}).strict();

export const POST = createHandler({
  auth: 'owner',
  body: Body,
  rateLimit: [{ name: 'admin.inventory', by: 'user', limit: 60, windowSec: 60 }],
  async handler({ request, user, body }) {
    return await adjustStock({ ...body, admin: { userId: user.userId, email: user.email }, request });
  },
});
