// 261218 Meta 전환 API (서버 → Meta 로 '구매' 직접 보내기)
// 왜: 브라우저 픽셀의 '구매'는 결제 뒤 /order/complete/ 화면이 떠야만 나간다. 모바일 간편결제(카카오페이 앱 등)에서
//     완료 화면으로 안 돌아오거나, 광고 차단·사파리 추적 방지가 있으면 빠진다 (261218 대표 폰 결제가 실제로 빠짐).
//     그래서 결제가 확정되는 순간(포트원에 직접 확인한 뒤, 완료 화면·웹훅·만료 작업 어디서 확정되든) 서버가 한 번 보낸다.
// 중복: 브라우저와 서버 모두 event_id = 주문번호 → Meta 가 한 건으로 센다.
// 토큰(META_CAPI_TOKEN)이 없으면 아무것도 안 하고 넘어간다. 실패해도 결제 확정은 절대 막지 않는다.
// 개인정보: 이메일·휴대전화·회원 번호는 SHA-256 으로 바꿔서만 보낸다(Meta 규격). 값 자체는 로그에 남기지 않는다.
import { createHash } from 'node:crypto';

export const DEFAULT_PIXEL_ID = ''; // 261230 기존 픽셀(3466746696861181) 제거. 새 계정 픽셀은 Vercel META_PIXEL_ID 환경변수로 지정
const GRAPH = 'https://graph.facebook.com/v21.0';

const sha = (s) => createHash('sha256').update(s).digest('hex');

/** 이메일 → 소문자·공백 제거 후 해시. 없거나 이상하면 undefined */
export function hashEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? sha(e) : undefined;
}

/** 한국 휴대전화 010xxxxxxxx → 8210xxxxxxxx 로 바꾼 뒤 해시 (Meta: 국가번호 포함 숫자만) */
export function hashPhone(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  if (/^0[0-9]{8,10}$/.test(d)) return sha('82' + d.slice(1));
  if (/^82[0-9]{8,10}$/.test(d)) return sha(d);
  return undefined;
}

const FBP = /^fb\.[0-9]\.[0-9]{10,13}\.[0-9A-Za-z_-]{1,64}$/;
const FBC = /^fb\.[0-9]\.[0-9]{10,13}\.[\x21-\x7e]{1,400}$/;
export const validFbp = (v) => (typeof v === 'string' && FBP.test(v) ? v : undefined);
export const validFbc = (v) => (typeof v === 'string' && FBC.test(v) ? v : undefined);

/**
 * 주문 한 건 → Meta '구매' 이벤트 (보내기 전 모양). 순수 함수라 시험에서 그대로 확인한다
 * @param {object} o loadOrder 결과 (order_items 포함)
 * @param {object|null} s order_ad_signals 줄 (fbp, fbc, client_ip, user_agent, event_source_url)
 */
export function buildPurchaseEvent(o, s, { now = Date.now() } = {}) {
  const items = (o.order_items || []).filter((i) => !i.gift);
  const paidAt = o.paid_at ? Date.parse(o.paid_at) : now;
  // Meta 는 7일 넘은 event_time 을 받지 않는다. 늦게 확정된 가상계좌 등은 지금 시각으로
  const t = Number.isFinite(paidAt) && now - paidAt < 6 * 86400e3 ? paidAt : now;
  const user = {
    em: hashEmail(o.orderer_email) ? [hashEmail(o.orderer_email)] : undefined,
    ph: hashPhone(o.orderer_phone) ? [hashPhone(o.orderer_phone)] : undefined,
    external_id: o.user_id ? [sha(String(o.user_id))] : undefined,
    country: [sha('kr')],
    fbp: s ? validFbp(s.fbp) : undefined,
    fbc: s ? validFbc(s.fbc) : undefined,
    client_ip_address: s && s.client_ip ? String(s.client_ip) : undefined,
    client_user_agent: s && s.user_agent ? String(s.user_agent).slice(0, 400) : undefined,
  };
  Object.keys(user).forEach((k) => user[k] === undefined && delete user[k]);
  return {
    event_name: 'Purchase',
    event_time: Math.floor(t / 1000),
    event_id: o.order_no,
    action_source: 'website',
    event_source_url: (s && s.event_source_url) || 'https://latz.co.kr/order/complete/',
    user_data: user,
    custom_data: {
      currency: 'KRW',
      value: Number(o.total) || 0,
      order_id: o.order_no,
      content_type: 'product',
      content_ids: items.map((i) => i.sku),
      contents: items.map((i) => ({ id: i.sku, quantity: i.qty, item_price: i.unit_price })),
      num_items: items.reduce((n, i) => n + (i.qty || 0), 0),
    },
  };
}

/** Meta 로 실제 전송 (시험에서는 api/_orders/deps.js 의 meta.post 를 가짜로 바꾼다) */
export async function postEvents({ pixelId, token, events, testEventCode }) {
  const body = { data: events, access_token: token };
  if (testEventCode) body.test_event_code = testEventCode;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const res = await fetch(`${GRAPH}/${encodeURIComponent(pixelId)}/events`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal,
    });
    let j = null;
    try { j = await res.json(); } catch { /* 무시 */ }
    return { ok: res.ok, status: res.status, received: j && j.events_received, error: j && j.error ? { code: j.error.code, sub: j.error.error_subcode, type: j.error.type } : null };
  } finally {
    clearTimeout(timer);
  }
}
