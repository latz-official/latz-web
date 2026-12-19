// 261208 주문 알림 메일 발송 (Vercel 예약 작업, 5분마다. Authorization: Bearer CRON_SECRET)
// 결제 확정, 취소, 환불, 배송 시작 때 DB 가 notifications 표에 쌓아 둔 'email' 줄을 Resend 로 보낸다.
// RESEND_API_KEY 가 없으면 아무것도 하지 않고 줄을 그대로 둔다 (키를 넣는 순간부터 밀린 것까지 나감).
// 알림톡('alimtalk')은 발송 업체 계약 전이라 건드리지 않는다.
import { createHandler, requireCron } from '../_lib/http.js';
import { getServiceClient } from '../_lib/supabase.js';
import { loadOrder } from '../_orders/common.js';

const FROM = '라츠 LATZ <noreply@latz.co.kr>';
const SITE = 'https://latz.co.kr';
const MAX_ATTEMPTS = 5;
const BATCH = 30;

const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = (n) => `${Number(n || 0).toLocaleString('ko-KR')}원`;

function trackUrl(o) {
  if (!o.tracking_no) return null;
  const no = String(o.tracking_no).replace(/[^0-9A-Za-z]/g, '');
  if (!o.courier || /우체국/.test(o.courier)) return `https://service.epost.go.kr/trace.RetrieveDomRigiTraceList.comm?sid1=${encodeURIComponent(no)}`;
  return null;
}

const COPY = {
  order_confirmed: (o) => ({
    subject: `[라츠] 주문이 완료되었습니다 (${o.order_no})`,
    title: '주문이 완료되었습니다',
    // 261219 비회원 결제 뒤 본인인증: 아직 인증 전이면 인증 안내 (버튼이 주문 조회로 감)
    lead: o.buyer_type === 'guest' && o.status === 'paid' && !o.adult_verified_at
      ? '라츠를 주문해 주셔서 고맙습니다. <b style="color:#111111;">만 19세 이상 본인인증을 해 주셔야 출고됩니다.</b> 아래 버튼(주문 조회)에서 주문번호와 휴대전화번호로 조회한 뒤 본인인증을 해 주세요. 결제 후 24시간 안에 인증하지 않으면 주문은 자동으로 취소되고 전액 환불됩니다.'
      : '라츠를 주문해 주셔서 고맙습니다. 영업일 1~3일 안에 출고하고, 출고되면 운송장 번호를 다시 알려 드립니다.',
  }),
  shipping_started: (o) => ({
    subject: `[라츠] 상품이 출고되었습니다 (${o.order_no})`,
    title: '상품이 출고되었습니다',
    lead: o.tracking_no
      ? `${esc(o.courier || '우체국택배')} 운송장 번호 <b style="color:#111111;">${esc(o.tracking_no)}</b> 로 보내 드렸습니다.`
      : '주문하신 상품을 보내 드렸습니다.',
  }),
  order_cancelled: (o) => ({
    subject: '[라츠] 주문이 취소되었습니다',
    title: '주문이 취소되었습니다',
    lead: (/만 19세 미만/.test(o.cancel_reason || '') ? '본인인증 결과 만 19세 미만이라 주문을 취소했습니다. '
      : /본인인증 미완료/.test(o.cancel_reason || '') ? '결제 후 24시간 안에 본인인증이 되지 않아 주문을 자동으로 취소했습니다. '
        : '요청하신 주문을 취소했습니다. ') + '결제하신 금액은 결제 수단으로 환불됩니다 (카드는 영업일 3~5일).',
  }),
  refund_done: (o) => ({
    subject: '[라츠] 환불이 완료되었습니다',
    title: '환불이 완료되었습니다',
    lead: `${o.status === 'paid' && o.buyer_type === 'guest' ? '첫 주문 할인 ' : ''}${won(o.refunded_amount)}을 결제 수단으로 환불했습니다. 카드는 카드사에 따라 영업일 3~5일 걸릴 수 있습니다.`,
  }),
};

export function render(kind, o) {
  const c = COPY[kind](o);
  const items = (o.order_items || []).map((i) => `<tr><td style="padding:6px 0;font-size:15px;color:#333333;">${esc(i.name)} ${esc(i.qty)}개${i.gift ? `<br><span style="font-size:13px;color:#888888;">${esc(i.gift)}</span>` : ''}</td><td align="right" style="padding:6px 0;font-size:15px;color:#111111;white-space:nowrap;">${won(i.line_total)}</td></tr>`).join('');
  const row = (k, v, strong) => `<tr><td style="padding:4px 0;font-size:14px;color:#888888;">${k}</td><td align="right" style="padding:4px 0;font-size:${strong ? 16 : 14}px;color:#111111;${strong ? 'font-weight:700;' : ''}white-space:nowrap;">${v}</td></tr>`;
  const tu = kind === 'shipping_started' ? trackUrl(o) : null;
  const btnHref = tu || `${SITE}/order/lookup/?no=${encodeURIComponent(o.order_no)}`;
  const btnText = tu ? '배송 조회하기' : '주문 확인하기';
  const font = "Pretendard,'Apple SD Gothic Neo','Malgun Gothic','맑은 고딕','Noto Sans KR',Arial,sans-serif";
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light only"><title>${esc(c.title)}</title></head>
<body style="margin:0;padding:0;background:#FFFFFF;-webkit-text-size-adjust:100%;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="background:#FFFFFF;">
<tr><td height="4" bgcolor="#6B2340" style="height:4px;line-height:4px;font-size:0;background:#6B2340;">&nbsp;</td></tr>
<tr><td align="center" style="padding:0 20px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;font-family:${font};">
<tr><td align="center" style="padding:36px 0 28px;border-bottom:1px solid #E6E6E6;"><a href="${SITE}" target="_blank" style="text-decoration:none;"><img src="${SITE}/assets/email/latz-logo.png" width="72" height="46" alt="LATZ 라츠" style="display:block;width:72px;height:auto;border:0;"></a></td></tr>
<tr><td style="padding:36px 0 0;">
<h1 style="margin:0 0 14px;font-size:24px;line-height:1.4;font-weight:700;color:#111111;">${esc(c.title)}</h1>
<p style="margin:0 0 22px;font-size:15px;line-height:1.7;color:#333333;">${c.lead}</p>
<p style="margin:0 0 8px;font-size:13px;color:#888888;">주문번호 <b style="color:#111111;">${esc(o.order_no)}</b></p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #E6E6E6;border-bottom:1px solid #E6E6E6;margin:0 0 10px;">${items}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${row('상품 금액', won(o.subtotal))}${o.discount ? row('할인', `-${won(o.discount)}`) : ''}${row('배송비', o.shipping_fee ? won(o.shipping_fee) : '무료')}${row('결제 금액', won(o.total), true)}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0;"><tr><td align="center" bgcolor="#B0124A" style="border-radius:999px;"><a href="${esc(btnHref)}" target="_blank" style="display:block;padding:16px 24px;font-family:${font};font-size:16px;font-weight:700;line-height:20px;color:#FFFFFF;text-decoration:none;border-radius:999px;">${btnText}</a></td></tr></table>
<p style="margin:14px 0 0;font-size:13px;line-height:1.7;color:#888888;">주문 조회에서 주문번호${o.buyer_type === 'guest' ? '와 주문하신 휴대전화번호' : ''}로 확인할 수 있습니다.</p>
</td></tr>
<tr><td style="padding:28px 0 40px;font-size:12px;line-height:1.8;color:#A0A0A0;">
라츠 LATZ 주문 안내 메일입니다. 이 주소로는 답장을 받지 않습니다.<br>
문의 <a href="mailto:contact@lagerchill.com" style="color:#888888;">contact@lagerchill.com</a> / 고객센터 070-8098-1664 / <a href="https://pf.kakao.com/_VCIxnX/chat" target="_blank" style="color:#888888;">카카오톡 채널</a><br><br>
주식회사 프로그레스 / 대표 안영준<br>사업자등록번호 351-87-03624 / 통신판매업신고 제2026-경북포항-1008호<br>경상북도 포항시 남구 중앙로 154, 16층 월드비즈타운 1607-16호
</td></tr></table></td></tr></table></body></html>`;
  return { subject: c.subject, html };
}

async function mark(sb, id, patch) {
  const { error } = await sb.from('notifications').update(patch).eq('id', id);
  if (error) console.error(JSON.stringify({ level: 'error', code: 'notification_update_failed', id, pgCode: error.code }));
}

export const GET = createHandler({
  auth: 'none',
  origin: 'none',
  async handler({ request }) {
    requireCron(request);
    const key = process.env.RESEND_API_KEY;
    if (!key) return { ok: true, skipped: 'no_resend_key' };

    const sb = getServiceClient();
    const { data: rows, error } = await sb.from('notifications')
      .select('id, order_id, kind, attempts')
      .eq('channel', 'email').in('status', ['queued', 'failed']).lt('attempts', MAX_ATTEMPTS)
      .order('created_at', { ascending: true }).limit(BATCH);
    if (error) {
      console.error(JSON.stringify({ level: 'error', code: 'db_error', ctx: 'notifications_queue', pgCode: error.code }));
      return { ok: false };
    }

    let sent = 0, failed = 0, skipped = 0;
    for (const n of rows || []) {
      try {
        const o = await loadOrder({ orderId: n.order_id });
        if (!o || !o.orderer_email || !COPY[n.kind]) {
          await mark(sb, n.id, { status: 'skipped', last_error: !o ? 'order_missing' : !o.orderer_email ? 'no_email' : 'unknown_kind' });
          skipped += 1; continue;
        }
        const { subject, html } = render(n.kind, o);
        const r = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': `latz-notif-${n.id}` },
          body: JSON.stringify({ from: FROM, to: [o.orderer_email], subject, html, reply_to: 'contact@lagerchill.com' }),
        });
        if (r.ok) {
          await mark(sb, n.id, { status: 'sent', attempts: n.attempts + 1, sent_at: new Date().toISOString(), last_error: null });
          sent += 1;
        } else {
          await mark(sb, n.id, { status: 'failed', attempts: n.attempts + 1, last_error: `resend_${r.status}` });
          failed += 1;
        }
      } catch (e) {
        await mark(sb, n.id, { status: 'failed', attempts: n.attempts + 1, last_error: String((e && e.code) || 'error').slice(0, 300) });
        failed += 1;
      }
    }
    return { ok: true, checked: (rows || []).length, sent, failed, skipped };
  },
});
