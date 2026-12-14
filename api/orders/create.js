// F5 주문 생성. 브라우저가 보낸 금액은 받지 않는다 — 가격·쿠폰·배송비·재고를 DB 함수(place_order)가 다시 계산·확인하고
// 재고를 잡아 둔다(30분). 응답의 total 로 브라우저가 포트원 결제창을 연다.
// 회원: 로그인 토큰 + 가입 동의 + 1년 안 성인 인증 / 비회원: 이 브라우저가 30분 안에 받은 성인 인증 (D6)
// 같은 Idempotency-Key 로 다시 오면 처음 주문을 그대로 돌려준다
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { ApiError } from '../_lib/errors.js';
import { newPortoneId } from '../_lib/portone.js';
import { POLICY_VERSIONS } from '../_lib/policy.js';
import { Items, Name, Phone010, PhoneAny, PortoneId, Secret, Uuid, callRpc, hashSecret, rpcError } from '../_orders/common.js';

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
  guest: z.object({ accessToken: Secret, guestKey: Secret, identityVerificationId: PortoneId }).strict().optional(),
}).strict();

export const POST = createHandler({
  auth: 'optional',
  body: Body,
  idempotency: true,
  rateLimit: [{ name: 'orders.create', by: 'user', limit: 10, windowSec: 60 }],
  async handler({ user, body, idempotencyKey }) {
    // 261211 운영 스토어 닫음(Coming soon). 운영(production)에서만 막고 dev·미리보기·로컬은 그대로 연다.
    // 운영을 다시 열 때: Vercel Production 환경변수 STORE_OPEN=1 (또는 이 줄 삭제)
    if (process.env.VERCEL_ENV === 'production' && process.env.STORE_OPEN !== '1') throw new ApiError(503, 'store_closed', '지금은 주문을 받지 않습니다.');
    if (body.purchaseTerms.version !== POLICY_VERSIONS.terms) {
      throw new ApiError(409, 'policy_version_outdated', '약관이 바뀌었습니다. 새로고침 후 다시 확인해 주세요.');
    }
    if (!user && !body.guest) throw new ApiError(409, 'needs_adult_verification', '만 19세 이상 본인인증이 필요합니다.');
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
        identityRequestId: body.guest.identityVerificationId,
      };
    }
    const r = await callRpc('place_order', { p_user_id: user ? user.userId : null, p_input: input });
    if (!r || r.ok !== true) throw rpcError(r);
    if (r.idempotent && r.status !== 'pending_payment') {
      throw new ApiError(409, 'order_closed', '이미 처리된 주문입니다. 다시 결제하려면 주문서를 새로 작성해 주세요.', { orderNo: r.orderNo });
    }
    return {
      orderId: r.orderId, orderNo: r.orderNo, paymentId: r.paymentId, orderName: r.orderName,
      amounts: r.amounts, expiresAt: r.expiresAt,
    };
  },
});
