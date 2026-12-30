// 261219 OpenAI(ChatGPT 광고) 전환 API (서버 → OpenAI 로 '구매' order_created 직접 보내기)
// 왜: Meta 와 같다 (api/_lib/meta.js). 브라우저 픽셀의 구매는 /order/complete/ 화면이 떠야만 나가서,
//     폰 간편결제 뒤 완료 화면으로 안 돌아오면 빠진다. 결제가 확정되는 순간 서버가 한 번 보낸다.
// 중복: 브라우저 픽셀 event_id 와 서버 id 모두 주문번호 → OpenAI 가 (픽셀 ID + 이벤트 이름 + id) 로 한 건만 센다.
// 키(OPENAI_ADS_CAPI_KEY)가 없으면 아무것도 안 한다. 실패해도 결제 확정은 절대 막지 않는다.
// 개인정보: 이메일·휴대전화·회원 번호는 SHA-256 으로 바꿔서만 보낸다(OpenAI 규격). 값 자체는 로그에 남기지 않는다.
// 공식 문서: developers.openai.com/ads/conversions-api
import { createHash } from 'node:crypto';

export const DEFAULT_OAI_PIXEL_ID = '8MicQEkbTvALDaYT4dra3V';
const ENDPOINT = 'https://bzr.openai.com/v1/events';

const sha = (s) => createHash('sha256').update(s).digest('hex');
function hashEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? sha(e) : undefined;
}
function hashPhone(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  if (/^0[0-9]{8,10}$/.test(d)) return sha('82' + d.slice(1));
  if (/^82[0-9]{8,10}$/.test(d)) return sha(d);
  return undefined;
}
const REF = /^[\x21-\x7e]+$/;
export const validOppref = (v) => (typeof v === 'string' && v.length <= 500 && REF.test(v) ? v : undefined);
export const validObref = (v) => (typeof v === 'string' && v.length <= 200 && REF.test(v) ? v : undefined);

/**
 * 주문 한 건 → OpenAI order_created 이벤트 (보내기 전 모양). 순수 함수라 시험에서 그대로 확인한다
 * 금액은 원 단위 정수 (원화는 소수 단위가 없음. 문서의 엔화 예시와 같은 방식)
 * @param {object} o loadOrder 결과 (order_items 포함)
 * @param {object|null} s order_ad_signals 줄 (oai_oppref, oai_obref, client_ip, user_agent, event_source_url)
 */
export function buildOrderCreatedEvent(o, s, { now = Date.now() } = {}) {
  const items = (o.order_items || []).filter((i) => !i.gift);
  const paidAt = o.paid_at ? Date.parse(o.paid_at) : now;
  // OpenAI 는 7일 넘은 timestamp_ms 를 받지 않는다. 늦게 확정된 가상계좌 등은 지금 시각으로
  const t = Number.isFinite(paidAt) && now - paidAt < 6 * 86400e3 && paidAt <= now ? paidAt : now;
  const em = hashEmail(o.orderer_email), ph = hashPhone(o.orderer_phone);
  const user = {
    emails_sha256: em ? [em] : undefined,
    phone_numbers_sha256: ph ? [ph] : undefined,
    external_ids_sha256: o.user_id ? [sha(String(o.user_id))] : undefined,
    countries: ['KR'],
    obref: s ? validObref(s.oai_obref) : undefined,
    ip_address: s && s.client_ip ? String(s.client_ip) : undefined,
    user_agent: s && s.user_agent ? String(s.user_agent).slice(0, 400) : undefined,
  };
  Object.keys(user).forEach((k) => user[k] === undefined && delete user[k]);
  const ev = {
    id: o.order_no,
    type: 'order_created',
    timestamp_ms: Math.floor(t),
    action_source: 'web',
    source_url: (s && s.event_source_url) || 'https://latz.co.kr/order/complete/',
    user,
    data: {
      type: 'contents',
      amount: Math.round(Number(o.total) || 0),
      currency: 'KRW',
      contents: items.map((i) => ({ id: i.sku, content_type: 'product', quantity: i.qty | 0, amount: Math.round(Number(i.unit_price) || 0) })),
    },
  };
  const oppref = s ? validOppref(s.oai_oppref) : undefined;
  if (oppref) ev.oppref = oppref;
  return ev;
}

/** OpenAI 로 실제 전송 (시험에서는 api/_orders/deps.js 의 openaiAds.post 를 가짜로 바꾼다) */
export async function postEvents({ pixelId, key, events, validateOnly }) {
  const body = { events, integration_source: 'latz-web' };
  if (validateOnly) body.validate_only = true;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const res = await fetch(`${ENDPOINT}?pid=${encodeURIComponent(pixelId)}`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body), signal: ctl.signal,
    });
    let text = '';
    try { text = (await res.text()).slice(0, 300); } catch { /* 무시 */ }
    // 응답 모양은 문서에 없다. 실패 때 원인을 보려고 앞부분만 남긴다 (개인정보는 우리가 보낸 해시뿐이고 응답에 되돌아오지 않는다고 가정하지 않고 300자로 자름)
    return { ok: res.ok, status: res.status, error: res.ok ? null : text };
  } finally {
    clearTimeout(timer);
  }
}
