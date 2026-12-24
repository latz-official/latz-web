// 관리자 배송지 수정 (staff 이상 + 2단계 인증). 화면: /admin/orders/
// POST /api/admin/orders/address
//   { orderId, recipientName, recipientPhone, postcode, address1, address2?, deliveryMemo? }
//   결제 완료(paid)·배송 준비 중(preparing) 상태에서만 수정 가능. 작업 기록 'order.address_update' 남김 (개인정보 원문 제외)
import { z } from 'zod';
import { createHandler } from '../../_lib/http.js';
import { ApiError } from '../../_lib/errors.js';
import { getServiceClient } from '../../_lib/supabase.js';
import { logAdminAction } from '../../_lib/audit.js';
import { Phone010, Uuid } from '../../_orders/common.js';

const Body = z.object({
  orderId: Uuid,
  recipientName: z.string().trim().min(1).max(60),
  recipientPhone: Phone010,
  postcode: z.string().trim().regex(/^\d{5}$/, '우편번호는 숫자 5자리로 입력해 주세요.'),
  address1: z.string().trim().min(1).max(200),
  address2: z.string().trim().max(200).optional(),
  deliveryMemo: z.string().trim().max(200).optional(),
}).strict();

const EDITABLE_STATUSES = ['paid', 'preparing'];

export const POST = createHandler({
  auth: 'admin',
  body: Body,
  rateLimit: [{ name: 'admin.address.update', by: 'user', limit: 60, windowSec: 60 }],
  async handler({ request, user, body }) {
    const sb = getServiceClient();
    const { data: order, error: loadErr } = await sb.from('orders')
      .select('id, order_no, status')
      .eq('id', body.orderId)
      .maybeSingle();
    if (loadErr) {
      console.error(JSON.stringify({ level: 'error', code: 'db_error', ctx: 'addressLoad', pgCode: loadErr.code }));
      throw new ApiError(500, 'internal_error');
    }
    if (!order) throw new ApiError(404, 'not_found', '주문을 찾을 수 없습니다.');
    if (!EDITABLE_STATUSES.includes(order.status)) {
      throw new ApiError(409, 'invalid_status', '결제 완료 또는 배송 준비 중 주문만 배송지를 수정할 수 있습니다.');
    }

    const patch = {
      recipient_name: body.recipientName,
      recipient_phone: body.recipientPhone,
      postcode: body.postcode,
      address1: body.address1,
      address2: body.address2 || null,
      delivery_memo: body.deliveryMemo || null,
    };

    const { error: updErr } = await sb.from('orders')
      .update(patch)
      .eq('id', order.id)
      .in('status', EDITABLE_STATUSES);
    if (updErr) {
      console.error(JSON.stringify({ level: 'error', code: 'db_error', ctx: 'addressUpdate', pgCode: updErr.code }));
      throw new ApiError(500, 'internal_error');
    }

    await sb.from('order_events').insert({
      order_id: order.id,
      from_status: order.status,
      to_status: order.status,
      actor: `admin:${user.userId}`,
      note: '관리자 배송지 수정',
    }).then(() => {}, () => {});

    await logAdminAction({
      admin: { userId: user.userId, email: user.email },
      action: 'order.address_update',
      targetType: 'order',
      targetId: order.id,
      request,
      detail: { orderNo: order.order_no, fields: Object.keys(patch) },
    });

    return {
      orderId: order.id,
      orderNo: order.order_no,
      recipient: {
        name: patch.recipient_name,
        phone: patch.recipient_phone,
        postcode: patch.postcode,
        address1: patch.address1,
        address2: patch.address2,
        memo: patch.delivery_memo,
      },
    };
  },
});
