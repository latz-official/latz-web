// F7 포트원 웹훅. 고객이 결제 후 창을 닫아 완료 화면이 안 불려도 주문이 확정되게, 포트원·PG 쪽 취소도 우리 DB 에 반영.
// 1) 서명 검증(원문 본문 + webhook-id/timestamp/signature, PORTONE_WEBHOOK_SECRET) 실패 → 400
// 2) 같은 webhook-id 를 이미 처리했으면 바로 200 (중복 처리 방지)
// 3) 본문의 상태는 믿지 않고 paymentId 만 꺼내 포트원에 다시 조회 → sync.js 로 반영
// 4) 처리 중 오류 → 500 (포트원이 다시 보냄). processed_at 은 성공했을 때만
import { createHandler } from '../_lib/http.js';
import { ApiError, json } from '../_lib/errors.js';
import { getServiceClient } from '../_lib/supabase.js';
import { verifyWebhook } from '../_lib/portone.js';
import { syncPayment } from '../_orders/sync.js';

const HANDLED = /^Transaction\.(Paid|Failed|Cancelled|PartialCancelled|PayPending|VirtualAccountIssued|Ready)$/;

export const POST = createHandler({
  auth: 'none',
  origin: 'none',
  body: 'raw',
  maxBody: 64 * 1024,
  async handler({ request, rawBody }) {
    const hook = await verifyWebhook(rawBody, request.headers);
    const webhookId = request.headers.get('webhook-id');
    if (!webhookId || webhookId.length > 200) throw new ApiError(400, 'bad_request');
    const type = String(hook && hook.type || '').slice(0, 60);
    const paymentId = hook && hook.data && typeof hook.data.paymentId === 'string' ? hook.data.paymentId.slice(0, 64) : null;

    const sb = getServiceClient();
    const { data: seen, error: e1 } = await sb.from('webhook_events').select('processed_at').eq('webhook_id', webhookId).maybeSingle();
    if (e1) throw new ApiError(500, 'internal_error');
    if (seen && seen.processed_at) return json({ ok: true, duplicate: true });
    if (!seen) {
      const { error: e2 } = await sb.from('webhook_events').insert({ webhook_id: webhookId, type, payment_id: paymentId });
      if (e2 && e2.code !== '23505') throw new ApiError(500, 'internal_error');
    }

    let result = 'ignored';
    if (paymentId && HANDLED.test(type)) {
      const r = await syncPayment(paymentId, { source: 'webhook' });
      result = r.status + (r.reason ? `:${r.reason}` : '');
    }
    await sb.from('webhook_events').update({ processed_at: new Date().toISOString(), result: result.slice(0, 60) }).eq('webhook_id', webhookId);
    return json({ ok: true });
  },
});
