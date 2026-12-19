// 261219 결제 확정 → OpenAI 전환 API order_created 한 번 보내기 (설명은 api/_lib/openai-ads.js)
// 한 주문에 한 번: order_ad_signals.oai_capi_sent_at 을 먼저 차지한 요청만 보낸다 (완료 화면과 웹훅이 동시에 와도)
// 어떤 오류도 밖으로 던지지 않는다 — 결제 확정 흐름을 절대 막지 않음
import { getServiceClient } from '../_lib/supabase.js';
import { DEFAULT_OAI_PIXEL_ID, buildOrderCreatedEvent } from '../_lib/openai-ads.js';
import { loadOrder } from './common.js';
import { openaiAds } from './deps.js';

function log(level, code, extra) {
  console[level === 'error' ? 'error' : 'log'](JSON.stringify({ level, code, ...extra }));
}

const COLS = 'oai_oppref, oai_obref, client_ip, user_agent, event_source_url';

/** @returns {Promise<'sent'|'skipped_no_key'|'already_sent'|'failed'>} */
export async function sendPurchaseToOpenAI(orderId) {
  const key = process.env.OPENAI_ADS_CAPI_KEY;
  if (!key) return 'skipped_no_key';
  const pixelId = process.env.OPENAI_PIXEL_ID || DEFAULT_OAI_PIXEL_ID;
  const validateOnly = process.env.OPENAI_ADS_VALIDATE_ONLY === '1';
  try {
    const sb = getServiceClient();
    const stamp = new Date().toISOString();
    const claim = () => sb.from('order_ad_signals').update({ oai_capi_sent_at: stamp })
      .eq('order_id', orderId).is('oai_capi_sent_at', null).select(COLS);
    // 1) 차지하기: 줄이 있으면 비어 있을 때만 채움, 없으면 새 줄로
    let { data: claimed, error } = await claim();
    if (error) { log('error', 'oai_capi_claim_failed', { pgCode: error.code }); return 'failed'; }
    let signals = claimed && claimed[0];
    if (!signals) {
      const ins = await sb.from('order_ad_signals').insert({ order_id: orderId, oai_capi_sent_at: stamp }).select('order_id');
      if (ins.error) {
        if (ins.error.code !== '23505') { log('error', 'oai_capi_claim_failed', { pgCode: ins.error.code }); return 'failed'; }
        // 줄이 그 사이 생김 (Meta 쪽이 먼저 만들었을 수 있음) → 한 번 더 차지 시도. 그래도 없으면 이미 보낸 것
        ({ data: claimed, error } = await claim());
        if (error) { log('error', 'oai_capi_claim_failed', { pgCode: error.code }); return 'failed'; }
        signals = claimed && claimed[0];
        if (!signals) return 'already_sent';
      } else signals = null;
    }
    // 2) 보내기
    const order = await loadOrder({ orderId });
    if (!order) return 'failed';
    const event = buildOrderCreatedEvent(order, signals);
    const r = await openaiAds.post({ pixelId, key, events: [event], validateOnly });
    if (!r || !r.ok) {
      log('error', 'oai_capi_failed', { orderNo: order.order_no, status: r && r.status, err: r && r.error });
      await sb.from('order_ad_signals').update({ oai_capi_sent_at: null }).eq('order_id', orderId).eq('oai_capi_sent_at', stamp);
      return 'failed';
    }
    if (validateOnly) {   // 검사만 한 것: 저장 안 됐으니 다음 확정 때 다시 보낼 수 있게 푼다
      await sb.from('order_ad_signals').update({ oai_capi_sent_at: null }).eq('order_id', orderId).eq('oai_capi_sent_at', stamp);
    }
    log('info', 'oai_capi_sent', { orderNo: order.order_no, validateOnly });
    return 'sent';
  } catch (e) {
    log('error', 'oai_capi_failed', { err: e && (e.code || e.name) });
    return 'failed';
  }
}
