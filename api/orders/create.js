// F5 주문 생성. 브라우저가 보낸 금액은 받지 않는다 — 가격·쿠폰·배송비·재고를 DB 함수(place_order)가 다시 계산·확인하고
// 재고를 잡아 둔다(30분). 응답의 total 로 브라우저가 포트원 결제창을 연다.
// 회원: 로그인 토큰 + 가입 동의 + 1년 안 성인 인증 / 비회원: 이 브라우저가 30분 안에 받은 성인 인증 (D6)
// 같은 Idempotency-Key 로 다시 오면 처음 주문을 그대로 돌려준다
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { ApiError } from '../_lib/errors.js';
import { newPortoneId } from '../_lib/portone.js';
import { POLICY_VERSIONS, guestVerifyAfterPay } from '../_lib/policy.js';
import { Items, Name, Phone010, PhoneAny, PortoneId, Secret, Uuid, callRpc, hashSecret, rpcError } from '../_orders/common.js';
import { pickTracking } from '../_lib/attribution.js';
import { agentOf } from '../_lib/agents.js';
import { clientIp, rateLimit } from '../_lib/ratelimit.js';
import { recordAdSignals } from '../_orders/meta-signals.js';

const Body = z.object({
  items: Items,
  couponIssueId: Uuid.nullable().optional(),
  orderer: z.object({ name: Name, phone: Phone010, email: z.string().trim().email().max(254).optional().or(z.literal('')) }).strict(),
  recipient: z.object({
    name: Name, phone: PhoneAny, postcode: z.string().regex(/^[0-9]{5}$/),
    address1: z.string().trim().min(1).max(200), address2: z.string().trim().max(200).optional(), memo: z.string().trim().max(100).optional(),
  }).strict(),
  saveAddress: z.boolean().optional(),
  purchaseTerms: z.object({ agreed: z.literal(true), version: z.string().max(40) }).strict(),
  // [선택] 마케팅 수신 — 기본 미동의, 동의하지 않아도 주문 가능 (개인정보보호법 제22조 제5항)
  consents: z.object({ marketing_use: z.boolean().optional(), ad_email: z.boolean().optional(), ad_kakao: z.boolean().optional() }).strict().optional(),
  marketingVersion: z.string().max(40).optional(),
  // 261219 비회원 본인인증은 결제 뒤로 (guestVerifyAfterPay). 인증 ID 없이 오면 결제 뒤 24시간 안에 인증해야 출고
  guest: z.object({ accessToken: Secret, guestKey: Secret, identityVerificationId: PortoneId.optional() }).strict().optional(),
  // 261215 유입 경로 (ga.js 가 이 브라우저에 모아 둔 값: 방문자 번호, 첫 방문, 주문 전 방문 기록). 모양이 틀리면 기록만 버린다
  visitorId: z.unknown().optional(),
  attribution: z.unknown().optional(),
  journey: z.unknown().optional(),
  // 261218 Meta 픽셀 쿠키 (_fbp, _fbc). 모양이 틀리면 버린다 (전환 API 구매 매칭용)
  meta: z.unknown().optional(),
  // 261219 OpenAI 픽셀 쿠키 (__oppref 광고 클릭, __obref 브라우저). 모양이 틀리면 버린다
  oai: z.unknown().optional(),
}).strict();

export const POST = createHandler({
  auth: 'optional',
  body: Body,
  idempotency: true,
  maxBody: 64 * 1024, // 261215 방문 기록(journey) 때문에 늘림. 브라우저는 40KB 안으로 줄여 보낸다
  rateLimit: [{ name: 'orders.create', by: 'user', limit: 10, windowSec: 60 }],
  async handler({ request, user, body, idempotencyKey }) {
    if (body.purchaseTerms.version !== POLICY_VERSIONS.terms) {
      throw new ApiError(409, 'policy_version_outdated', '약관이 바뀌었습니다. 새로고침 후 다시 확인해 주세요.');
    }
    if (!user && !body.guest) throw new ApiError(409, 'needs_adult_verification', '만 19세 이상 본인인증이 필요합니다.');
    const verifyAfterPay = !user && !body.guest.identityVerificationId;
    if (verifyAfterPay) {
      if (!guestVerifyAfterPay()) throw new ApiError(409, 'needs_adult_verification', '만 19세 이상 본인인증이 필요합니다.');
      // 인증 없이 재고를 잡을 수 있게 됐으므로 같은 IP 의 비회원 주문 만들기를 1시간 20번까지 (재고 묶어 두기 막기)
      await rateLimit({ name: 'orders.create.guest_noiv', subject: `ip:${clientIp(request)}`, limit: 20, windowSec: 3600 });
    }
    if (user && body.guest) throw new ApiError(400, 'invalid_input', '입력값을 확인해 주세요.');
    if (body.marketingVersion && body.marketingVersion !== POLICY_VERSIONS.marketing) {
      throw new ApiError(409, 'policy_version_outdated', '동의 문구가 바뀌었습니다. 새로고침 후 다시 확인해 주세요.');
    }

    const input = {
      idempotencyKey: `${user ? 'm' : 'g'}:${idempotencyKey}`,
      paymentId: newPortoneId('pay'),
      items: body.items,
      couponIssueId: body.couponIssueId || null,
      orderer: body.orderer,
      recipient: body.recipient,
      termsVersion: POLICY_VERSIONS.terms,
      saveAddress: !!body.saveAddress,
      consents: body.consents || {},
      marketingVersion: POLICY_VERSIONS.marketing,
    };
    if (!user) {
      input.guest = {
        accessTokenHash: hashSecret('order', body.guest.accessToken),
        keyHash: hashSecret('guest', body.guest.guestKey),
        identityRequestId: body.guest.identityVerificationId || null,
        verifyAfterPay,
      };
    }
    // 261219 성인 인증이 없거나 만료된 회원도 결제 뒤 인증 (DB 는 유효한 인증이 없을 때만 이 값을 봄)
    if (user) input.verifyAfterPay = guestVerifyAfterPay();
    const r = await callRpc('place_order', { p_user_id: user ? user.userId : null, p_input: input });
    if (!r || r.ok !== true) throw rpcError(r);
    if (r.idempotent && r.status !== 'pending_payment') {
      throw new ApiError(409, 'order_closed', '이미 처리된 주문입니다. 다시 결제하려면 주문서를 새로 작성해 주세요.', { orderNo: r.orderNo });
    }
    // 261215 주문 유입 경로 기록 (비회원 포함). 주문당 처음 한 번만 남고, 실패해도 주문은 계속한다
    // 261217 AI 에이전트가 주문서를 냈으면 그 이름도 (User-Agent/서명 헤더로 알아본 경우만)
    const agent = agentOf(request);
    const picked = pickTracking(body);
    const tracking = agent ? { ...(picked || {}), agent } : picked;
    if (tracking) {
      try { await callRpc('record_order_attribution', { p_order_id: r.orderId, p_input: tracking }); } catch { /* 로그는 callRpc 가 남김 */ }
    }
    // 261218 Meta 전환 API 매칭용 신호 (fbp·fbc·접속 IP·브라우저). 주문당 처음 한 번만, 실패해도 주문은 계속
    await recordAdSignals(r.orderId, { meta: body.meta, oai: body.oai, ip: clientIp(request), userAgent: request.headers.get('user-agent') });
    return {
      orderId: r.orderId, orderNo: r.orderNo, paymentId: r.paymentId, orderName: r.orderName,
      amounts: r.amounts, expiresAt: r.expiresAt,
    };
  },
});
