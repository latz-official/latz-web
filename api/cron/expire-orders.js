// F14 결제 대기 만료 (Vercel 예약 작업, 5분마다. Authorization: Bearer CRON_SECRET)
// 결제 대기 시간(30분)이 지난 주문마다 포트원에 한 번 더 물어보고
//   결제돼 있으면 → 확정(sync), 실제 미결제면 → 만료(재고·쿠폰 예약 풂)
import { createHandler, requireCron } from '../_lib/http.js';
import { callRpc } from '../_orders/common.js';
import { syncPayment } from '../_orders/sync.js';
import { cancelUnverifiedOrder } from '../_orders/adult.js';
import { sendRefundsToGa } from '../_orders/ga.js';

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
    // 261222 만 19세 미만으로 나왔는데 취소가 안 끝난 주문만 다시 취소 (migration 430). 미인증 주문은 취소하지 않는다
    let unverified = 0;
    try {
      const rows = await callRpc('list_due_unverified_orders', { p_limit: 20 });
      for (const row of rows || []) {
        const r = await cancelUnverifiedOrder(row.order_id, { under19: !!row.under_19 });
        if (r === 'succeeded' || r === 'pending') unverified += 1; else errors += 1;
      }
    } catch { errors += 1; }
    // 261215 13개월 지난 방문 기록 파기 (개인정보처리방침 2번). 5분마다 돌지만 지울 것이 없으면 바로 끝난다
    let purged = 0;
    try { purged = (await callRpc('purge_old_pageviews', {})) || 0; } catch { /* 로그는 callRpc 가 남김 */ }
    // 261222 바로 못 보낸 GA4 refund 다시 보내기
    const gaRefunds = (await sendRefundsToGa()).refunds;
    return { ok: true, gaRefunds, checked: (due || []).length, expired, paid, unverified, errors, purged };
  },
});
