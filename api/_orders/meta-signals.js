// 261218 주문 만들 때 Meta 전환 API 매칭용 신호를 남긴다 (order_ad_signals). 주문당 처음 한 번만, 실패해도 주문은 계속
import { getServiceClient } from '../_lib/supabase.js';
import { validFbc, validFbp } from '../_lib/meta.js';
import { validObref, validOppref } from '../_lib/openai-ads.js';

const IP = /^[0-9a-fA-F:.]{3,45}$/;

export async function recordAdSignals(orderId, { meta, oai, ip, userAgent }) {
  try {
    const m = meta && typeof meta === 'object' ? meta : {};
    const a = oai && typeof oai === 'object' ? oai : {};   // 261219 OpenAI 픽셀 쿠키
    const row = {
      order_id: orderId,
      fbp: validFbp(m.fbp) || null,
      fbc: validFbc(m.fbc) || null,
      oai_oppref: validOppref(a.oppref) || null,
      oai_obref: validObref(a.obref) || null,
      client_ip: ip && ip !== '0.0.0.0' && IP.test(ip) ? ip : null,
      user_agent: userAgent ? String(userAgent).slice(0, 400) : null,
    };
    const { error } = await getServiceClient().from('order_ad_signals').upsert(row, { onConflict: 'order_id', ignoreDuplicates: true });
    if (error) console.error(JSON.stringify({ level: 'warn', code: 'ad_signals_failed', pgCode: error.code }));
  } catch {
    console.error(JSON.stringify({ level: 'warn', code: 'ad_signals_failed' }));
  }
}
