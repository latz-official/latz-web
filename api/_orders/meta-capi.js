// 261218 결제 확정 → Meta 전환 API '구매' 한 번 보내기 (설명은 api/_lib/meta.js)
// 한 주문에 한 번: order_ad_signals.capi_sent_at 을 먼저 차지한 요청만 보낸다 (완료 화면과 웹훅이 동시에 와도)
// 어떤 오류도 밖으로 던지지 않는다 — 결제 확정 흐름을 절대 막지 않음
import { getServiceClient } from '../_lib/supabase.js';
import { DEFAULT_PIXEL_ID, buildPurchaseEvent } from '../_lib/meta.js';
import { loadOrder } from './common.js';
import { meta } from './deps.js';

function log(level, code, extra) {
  console[level === 'error' ? 'error' : 'log'](JSON.stringify({ level, code, ...extra }));
}

/** @returns {Promise<'sent'|'skipped_no_token'|'already_sent'|'failed'>} */
export async function sendPurchaseToMeta(orderId) {
  const token = process.env.META_CAPI_TOKEN;
  if (!token) return 'skipped_no_token';
  const pixelId = process.env.META_PIXEL_ID || DEFAULT_PIXEL_ID;
  const testEventCode = process.env.META_TEST_EVENT_CODE || null;
  try {
    const sb = getServiceClient();
    const stamp = new Date().toISOString();
    // 1) 차지하기: 신호 줄이 있으면 capi_sent_at 이 비어 있을 때만 채움, 없으면 새 줄로 (이미 있으면 아무것도 안 함)
    let { data: claimed, error } = await sb.from('order_ad_signals').update({ capi_sent_at: stamp })
      .eq('order_id', orderId).is('capi_sent_at', null).select('fbp, fbc, client_ip, user_agent, event_source_url');
    if (error) { log('error', 'meta_capi_claim_failed', { pgCode: error.code }); return 'failed'; }
    let signals = claimed && claimed[0];
    if (!signals) {
      const ins = await sb.from('order_ad_signals').insert({ order_id: orderId, capi_sent_at: stamp }).select('order_id');
      if (ins.error) {
        if (ins.error.code !== '23505') { log('error', 'meta_capi_claim_failed', { pgCode: ins.error.code }); return 'failed'; }
        // 261219 줄이 그 사이 생김 (OpenAI 전송이 동시에 먼저 만들었을 수 있음) → 한 번 더 차지 시도. 그래도 없으면 이미 보낸 것
        ({ data: claimed, error } = await sb.from('order_ad_signals').update({ capi_sent_at: stamp })
          .eq('order_id', orderId).is('capi_sent_at', null).select('fbp, fbc, client_ip, user_agent, event_source_url'));
        if (error) { log('error', 'meta_capi_claim_failed', { pgCode: error.code }); return 'failed'; }
        signals = claimed && claimed[0];
        if (!signals) return 'already_sent';
      } else signals = null;
    }
    // 2) 보내기
    const order = await loadOrder({ orderId });
    if (!order) return 'failed';
    const event = buildPurchaseEvent(order, signals);
    const r = await meta.post({ pixelId, token, events: [event], testEventCode });
    if (!r || !r.ok) {
      log('error', 'meta_capi_failed', { orderNo: order.order_no, status: r && r.status, err: r && r.error });
      // 다음 확인(웹훅 재전송 등)에서 다시 보낼 수 있게 차지를 푼다
      await sb.from('order_ad_signals').update({ capi_sent_at: null }).eq('order_id', orderId).eq('capi_sent_at', stamp);
      return 'failed';
    }
    log('info', 'meta_capi_sent', { orderNo: order.order_no, received: r.received, test: !!testEventCode });
    return 'sent';
  } catch (e) {
    log('error', 'meta_capi_failed', { err: e && (e.code || e.name) });
    return 'failed';
  }
}
