// 관리자 재고 현황·이동 기록 (staff 이상 + 2단계 인증). ⓒ 관리자 화면이 부른다
// GET /api/admin/inventory/list?code=latz-can&movements=50
import { createHandler } from '../../_lib/http.js';
import { listInventory, listMovements } from '../../_orders/inventory.js';

export const GET = createHandler({
  auth: 'admin',
  rateLimit: [{ name: 'admin.inventory.list', by: 'user', limit: 120, windowSec: 60 }],
  async handler({ url }) {
    const code = /^[a-z0-9-]{1,40}$/.test(url.searchParams.get('code') || '') ? url.searchParams.get('code') : null;
    const n = Math.min(Math.max(parseInt(url.searchParams.get('movements') || '0', 10) || 0, 0), 200);
    return { items: await listInventory(), movements: n ? await listMovements({ code, limit: n }) : [] };
  },
});
