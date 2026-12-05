// F14 결제 대기 만료 (Vercel 예약 작업, 5분마다. Authorization: Bearer CRON_SECRET)
// 결제 대기 시간(30분)이 지난 주문마다 포트원에 한 번 더 물어보고
//   결제돼 있으면 → 확정(sync), 실제 미결제면 → 만료(재고·쿠폰 예약 풂)
import { createHandler, requireCron } from '../_lib/http.js';
import { callRpc } from '../_orders/common.js';
import { syncPayment } from '../_orders/sync.js';

export const GET = createHandler({
  auth: 'none',
  origin: 'none',
  async handler({ request }) {
    requireCron(request);
    const due = await callRpc('list_due_unpaid_orders', { p_limit: 50 });
    let expired = 0, paid = 0, errors = 0;
    for (const row of due || []) {
      try {
        let isPaid = false;
        for (const pid of row.payment_ids || []) {
          const r = await syncPayment(pid, { source: 'cron' });
          if (r.status === 'paid') { isPaid = true; break; }
        }
        if (isPaid) { paid += 1; continue; }
        const c = await callRpc('close_unpaid_order', { p_order_id: row.order_id, p_reason: 'expired', p_actor: 'system' });
        if (c && c.ok) expired += 1;
      } catch (e) {
        errors += 1;
        console.error(JSON.stringify({ level: 'error', code: 'expire_order_failed', orderId: row.order_id, err: e && e.code }));
      }
    }
    return { ok: true, checked: (due || []).length, expired, paid, errors };
  },
});
