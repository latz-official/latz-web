// 고객 배송지 수정 (결제 완료·배송 준비 전만).
// 회원: 로그인 + 주문 ID/번호 / 비회원: 주문 완료 화면의 조회 토큰(guestToken)
// 전화번호만으로 조회한 비회원(guest_phone)은 타인일 수 있어 수정 불가 (403) → 주문 완료 화면 링크나 카카오톡 채널 안내
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { ApiError } from '../_lib/errors.js';
import { getServiceClient } from '../_lib/supabase.js';
import { OrderNo, Phone010, Secret, Uuid, assertOwner, guestPhoneLimit, loadOrder, orderSummary } from '../_orders/common.js';

const Body = z.object({
  orderId: Uuid.optional(),
  orderNo: OrderNo.optional(),
  phone: Phone010.optional(),
  guestToken: Secret.optional(),
  recipientName: z.string().trim().min(1).max(60),
  recipientPhone: Phone010.optional(),
  postcode: z.string().trim().regex(/^\d{5}$/, '우편번호는 숫자 5자리로 입력해 주세요.'),
  address1: z.string().trim().min(1).max(200),
  address2: z.string().trim().max(200).optional(),
  deliveryMemo: z.string().trim().max(200).optional(),
}).strict().refine((b) => b.orderId || b.orderNo, { path: ['orderNo'] });

export const POST = createHandler({
  auth: 'optional',
  body: Body,
  rateLimit: [
    { name: 'orders.guest.ip', by: 'ip', limit: 20, windowSec: 600, failClosed: true },
    { name: 'orders.address', by: 'user', limit: 20, windowSec: 600 },
  ],
  async handler({ user, body }) {
    if (body.phone) await guestPhoneLimit(body.phone);
    const order = await loadOrder({ orderId: body.orderId, orderNo: body.orderNo });
    const who = assertOwner(order, { user, guestToken: body.guestToken, phone: body.phone });
    if (who === 'guest_phone') {
      throw new ApiError(403, 'address_needs_token', '전화번호로만 조회한 주문은 배송지를 바로 바꿀 수 없습니다. 주문 완료 화면의 링크나 카카오톡 채널로 요청해 주세요.');
    }
    if (order.status !== 'paid') {
      throw new ApiError(409, 'invalid_status', '배송 준비가 시작되었거나 처리된 주문은 배송지를 변경할 수 없습니다. 카카오톡 채널로 문의해 주세요.');
    }

    const sb = getServiceClient();
    const patch = {
      recipient_name: body.recipientName,
      postcode: body.postcode,
      address1: body.address1,
      address2: body.address2 || null,
      delivery_memo: body.deliveryMemo || null,
    };
    if (body.recipientPhone) patch.recipient_phone = body.recipientPhone;
    const { error } = await sb.from('orders')
      .update(patch)
      .eq('id', order.id)
      .eq('status', 'paid');
    if (error) {
      console.error(JSON.stringify({ level: 'error', code: 'db_error', ctx: 'customerAddressUpdate', pgCode: error.code }));
      throw new ApiError(500, 'internal_error');
    }

    await sb.from('order_events').insert({
      order_id: order.id,
      from_status: order.status,
      to_status: order.status,
      actor: who,
      note: '고객 배송지 수정',
    }).then(() => {}, () => {});

    const fresh = await loadOrder({ orderId: order.id });
    return { order: orderSummary(fresh, { masked: false }) };
  },
});
