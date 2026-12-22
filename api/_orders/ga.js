// 261222 결제 취소·환불 → GA4 'refund' 를 서버가 바로 보냄
//  - 구매(purchase)는 지금처럼 브라우저가 결제 직후 보낸다. refund 는 GA4 매출만 줄이고 구매 건수·전환율은 그대로
//  - 취소가 끝나는 곳(refund.js, sync.js)에서 바로 부르고, 놓친 것은 예약 작업(5분)이 다시 보냄
//  - GA4_API_SECRET 이 없으면 아무것도 안 함. 어떤 오류도 밖으로 던지지 않음 — 취소 흐름을 막지 않음
import { getServiceClient } from '../_lib/supabase.js';
import { ga } from './deps.js';

function log(level, code, extra) {
  console[level === 'error' ? 'error' : 'log'](JSON.stringify({ level, code, ...extra }));
}

/** @param {{ orderId?: string }} [opt] orderId 를 주면 그 주문만 */
export async function sendRefundsToGa({ orderId } = {}) {
  const out = { refunds: 0, errors: 0 };
  if (!process.env.GA4_API_SECRET) return out;
  try {
    const sb = getServiceClient();
    // 최근 30일 성공한 취소 중 결제된 적 있는 주문 (결제 확정 전에 자동 취소된 것은 purchase 를 보낸 적 없음)
    let q = sb.from('payment_cancellations')
      .select('id, amount, ga_refund_sent(cancellation_id), payments!inner(order_id, orders!inner(order_no, paid_at))')
      .eq('status', 'succeeded').not('payments.orders.paid_at', 'is', null)
      .gte('finished_at', new Date(Date.now() - 30 * 86400e3).toISOString())
      .order('finished_at', { ascending: false }).limit(200);
    if (orderId) q = q.eq('payments.order_id', orderId);
    const { data, error } = await q;
    if (error) { log('error', 'ga_refund_list_failed', { pgCode: error.code }); out.errors += 1; return out; }

    for (const c of data || []) {
      if ([c.ga_refund_sent].flat().filter(Boolean).length) continue;
      // 차지하기: 동시에 두 곳에서 불러도 한 번만
      if ((await sb.from('ga_refund_sent').insert({ cancellation_id: c.id })).error) continue;
      const r = await ga.post({
        client_id: `server.${c.payments.order_id}`,
        events: [{ name: 'refund', params: { transaction_id: c.payments.orders.order_no, value: c.amount, currency: 'KRW' } }],
      });
      if (r && r.ok) { out.refunds += 1; continue; }
      out.errors += 1;
      log('error', 'ga_refund_failed', { orderNo: c.payments.orders.order_no, status: r && r.status });
      await sb.from('ga_refund_sent').delete().eq('cancellation_id', c.id);
    }
  } catch (e) {
    out.errors += 1;
    log('error', 'ga_refund_failed', { err: e && (e.code || e.name) });
  }
  return out;
}
