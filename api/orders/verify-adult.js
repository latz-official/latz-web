// 261219 결제 뒤 본인인증 (비회원 + 성인 인증이 없거나 만료된 회원). 주문 완료 화면·주문 조회 화면이 부른다.
// 순서: /api/identity/start (guestKey) → 포트원 본인인증 창 → 이 API (인증 ID + 같은 guestKey)
// 본인 확인: 조회 토큰(완료 화면·이 탭) 또는 주문번호 + 주문자 휴대전화 (메일 링크로 다른 기기에서 들어온 경우)
//   전화번호로 들어온 사람도 인증은 할 수 있다: 인증하는 사람 자신이 성인인지를 보는 것이고, 실패하면 주문이 취소될 뿐 정보를 더 보여 주지 않음
// 결과: 성인 → 출고 가능(+첫 주문이면 할인만큼 부분 환불) / 만 19세 미만 → 전액 취소
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { ApiError } from '../_lib/errors.js';
import { OrderNo, Phone010, PortoneId, Secret, Uuid, assertOwner, guestPhoneLimit, loadOrder, needsAdultVerification, orderSummary } from '../_orders/common.js';
import { verifyGuestAdult } from '../_orders/adult.js';

const Body = z.object({
  orderNo: OrderNo.optional(),
  orderId: Uuid.optional(),
  phone: Phone010.optional(),
  guestToken: Secret.optional(),
  identityVerificationId: PortoneId,
  guestKey: Secret.optional(),   // 비회원만 (identity/start 에 준 것과 같은 키)
  testBirthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),   // 로컬 시험용 우회에서만
  testCi: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/).optional(),
}).strict().refine((b) => b.orderNo || b.orderId, { path: ['orderNo'] });

export const POST = createHandler({
  auth: 'optional',
  body: Body,
  rateLimit: [
    { name: 'orders.guest.ip', by: 'ip', limit: 20, windowSec: 600, failClosed: true },
    { name: 'orders.verify_adult', by: 'user', limit: 10, windowSec: 600 },
  ],
  async handler({ request, user, body }) {
    if (!user && !body.guestToken && !body.phone) throw new ApiError(400, 'invalid_input', '주문번호와 휴대전화번호를 입력해 주세요.');
    if (body.phone) await guestPhoneLimit(body.phone);
    const order = await loadOrder({ orderId: body.orderId, orderNo: body.orderNo });
    const who = assertOwner(order, { user, guestToken: body.guestToken, phone: body.phone });
    // 261219 성인 인증이 없던 회원 주문도 여기서 (로그인한 본인만). 비회원은 인증 요청을 만든 브라우저 키 필요
    if (who !== 'customer' && !body.guestKey) throw new ApiError(400, 'invalid_input', '입력값을 확인해 주세요.');
    const masked = who === 'guest_phone';
    if (!needsAdultVerification(order)) {
      return { result: { verified: !!order.adult_verified_at, adult: !!order.adult_verified_at, already: true }, order: orderSummary(order, { masked }) };
    }
    const result = await verifyGuestAdult({
      order, userId: who === 'customer' ? user.userId : null, identityVerificationId: body.identityVerificationId, guestKey: body.guestKey,
      testBirthDate: body.testBirthDate, testCi: body.testCi, request,
    });
    const fresh = await loadOrder({ orderId: order.id });
    return { result, order: orderSummary(fresh, { masked }) };
  },
});
