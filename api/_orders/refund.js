// 취소·환불 서버 함수 (F8 고객 취소, F11 관리자 환불) — ⓒ 관리자 API 도 이 함수를 그대로 부른다.
//
//   import { refundOrder } from '../../_orders/refund.js';
//   const r = await refundOrder({
//     orderId,                       // 주문 UUID
//     amount: 33000,                 // 생략·null = 남은 금액 전부 (전액)
//     items: [{ sku: 'latz-6', qty: 1 }], // (amount 대신) 상품별 부분 환불. 금액은 DB(refund_quote)가 계산:
//                                    //   상품 금액 − 할인(쿠폰·첫 주문) 안분. 남은 상품 전부면 남은 금액 전부(배송비 포함)
//                                    //   미리보기: getRefundQuote(orderId, items)
//     reason: '6캔 파손',             // 필수, 200자까지. 포트원 취소 사유로도 보냄
//     requestedBy: 'admin',          // 'customer' | 'guest' | 'admin'
//     admin: { userId, email },      // requestedBy 가 'admin' 일 때 필수 → 작업 기록(admin_audit_log 'order.refund')
//     restock: 'all',                // 'all'(남은 수량 전부) | 'none' | 'items'(items 와 같은 수량) | [{ sku: 'latz-6', qty: 1 }]
//                                    // 생략 시: 전액이면 'all', 부분이면 'none'
//     request,                       // 작업 기록에 IP·브라우저 남길 때
//   });
//   → { status: 'succeeded', orderStatus, refundedAmount, restocked, fullRefund, amount }
//     { status: 'pending', ... }    포트원 응답이 불확실(시간 초과 등) → 웹훅·재조회가 마무리. 화면엔 "처리 중"
//   실패는 ApiError throw (예: 409 not_cancellable / cancellation_in_progress / invalid_amount, 409 payment_state_conflict)
//
// 순서: begin_cancellation(DB 잠금·검사·요청 기록) → 포트원 취소(currentCancellableAmount 로 이중 취소 방지)
//       → finish_cancellation(금액·상태·재고·쿠폰·알림 대기열 한 번에). 결제 전 주문은 cancelUnpaidOrder 로.
import { ApiError } from '../_lib/errors.js';
import { logAdminAction } from '../_lib/audit.js';
import { portone } from './deps.js';
import { callRpc, loadOrder, rpcError } from './common.js';
import { cancelIssuedAccounts } from './sync.js';
import { sendRefundsToGa } from './ga.js';

function actorOf(requestedBy, admin) {
  if (requestedBy === 'admin') {
    if (!admin || !/^[0-9a-f-]{36}$/.test(admin.userId || '')) throw new ApiError(500, 'internal_error');
    return `admin:${admin.userId}`;
  }
  if (requestedBy === 'customer' || requestedBy === 'guest' || requestedBy === 'system') return requestedBy;   // system: 261219 본인인증 미완료·미성년 자동 취소, 첫 주문 할인 환불
  throw new ApiError(500, 'internal_error');
}

/** 결제 전 주문 취소 (재고·쿠폰 예약은 DB 트리거가 풂) */
export async function cancelUnpaidOrder({ orderId, requestedBy, admin }) {
  await cancelIssuedAccounts(await loadOrder({ orderId }));   // 발급된 가상계좌가 있으면 먼저 발급 취소 (닫힌 주문에 입금되지 않게)
  const r = await callRpc('close_unpaid_order', { p_order_id: orderId, p_reason: 'customer_cancel', p_actor: actorOf(requestedBy, admin) });
  if (!r || r.ok !== true) throw rpcError(r);
  return { status: 'succeeded', orderStatus: r.status, refundedAmount: 0, restocked: 0, fullRefund: true, amount: 0 };
}

/** 상품별 부분 환불 금액 미리보기 (ⓒ 화면). 반환 { ok, amount, allItems, lines:[{sku,qty,gross,discountShare,refund}], discount, discountKind } */
export async function getRefundQuote(orderId, items) {
  const q = await callRpc('refund_quote', { p_order_id: orderId, p_items: items });
  if (!q || q.ok !== true) throw rpcError(q);
  return q;
}

export async function refundOrder({ orderId, amount = null, items = null, reason, requestedBy, admin, restock, request }) {
  const actor = actorOf(requestedBy, admin);
  if (restock === 'items' && !items) throw new ApiError(400, 'invalid_input', '입력값을 확인해 주세요.', { fields: ['restock'] });
  const restockSpec = restock === 'items' ? items
    : restock === undefined ? (amount == null && !items ? 'all' : 'none') : restock;

  const b = await callRpc('begin_cancellation', {
    p_order_id: orderId, p_amount: amount, p_reason: reason, p_requested_by: requestedBy, p_actor: actor, p_restock: restockSpec,
    p_items: items || null,
  });
  if (!b || b.ok !== true) throw rpcError(b);

  let outcome;
  try {
    const res = await portone.cancelPayment({
      paymentId: b.paymentId,
      amount: b.amount,
      reason,
      requester: requestedBy === 'customer' || requestedBy === 'guest' ? 'CUSTOMER' : 'ADMIN',
      currentCancellableAmount: b.cancellableAmount,
    });
    const c = res && res.cancellation;
    if (c && c.status === 'SUCCEEDED') {
      outcome = await callRpc('finish_cancellation', {
        p_cancellation_id: b.cancellationId, p_succeeded: true, p_portone_cancellation_id: c.id, p_cancelled_at: c.cancelledAt || null,
      });
    } else if (c && c.status === 'FAILED') {
      await callRpc('finish_cancellation', { p_cancellation_id: b.cancellationId, p_succeeded: false });
      throw new ApiError(502, 'refund_failed', '결제 취소가 거절되었습니다. 잠시 후 다시 시도하거나 카카오톡 채널로 문의해 주세요.');
    } else {
      outcome = { status: 'pending' };   // REQUESTED: PG 쪽 처리 대기 → 웹훅(Transaction.Cancelled)이 마무리
    }
  } catch (e) {
    if (e instanceof ApiError && e.code === 'refund_failed') throw e;
    if (e instanceof ApiError && (e.status === 404 || e.status === 409 || e.status === 400)) {
      // 포트원이 분명히 거절 (이미 취소됨·금액 불일치 등) → 요청 닫고 알림
      await callRpc('finish_cancellation', { p_cancellation_id: b.cancellationId, p_succeeded: false });
      throw e;
    }
    // 시간 초과 등 결과를 모름 → 포트원에 다시 물어 맞추고, 그래도 모르면 '처리 중'
    outcome = await settleUncertain(b);
  }

  const result = {
    status: outcome.status === 'succeeded' ? 'succeeded' : outcome.status === 'failed' ? 'failed' : 'pending',
    orderStatus: outcome.orderStatus, refundedAmount: outcome.refundedAmount, restocked: outcome.restocked,
    fullRefund: outcome.fullRefund ?? b.fullRefund, amount: b.amount,
  };
  if (result.status === 'succeeded') await sendRefundsToGa({ orderId });   // 261222 GA4 refund 바로
  if (requestedBy === 'admin') {
    await logAdminAction({
      admin, action: 'order.refund', targetType: 'order', targetId: orderId, request,
      detail: { amount: b.amount, items: items || undefined, full: !!b.fullRefund, restock: restockSpec, result: result.status, cancellationId: b.cancellationId },
    });
  }
  return result;
}

async function settleUncertain(b) {
  try {
    const p = await portone.getPayment(b.paymentId);
    const done = (p.cancellations || []).find((c) => c.status === 'SUCCEEDED' && c.totalAmount === b.amount);
    if (done) {
      return await callRpc('reconcile_cancellation', {
        p_payment_id: b.paymentId, p_portone_cancellation_id: done.id, p_amount: done.totalAmount,
        p_reason: null, p_cancelled_at: done.cancelledAt || new Date().toISOString(),
      });
    }
    if (!(p.cancellations || []).some((c) => c.status === 'REQUESTED')) {
      await callRpc('finish_cancellation', { p_cancellation_id: b.cancellationId, p_succeeded: false });
      return { status: 'failed' };
    }
  } catch { /* 그래도 모르면 처리 중으로 둠 */ }
  console.error(JSON.stringify({ level: 'error', code: 'refund_uncertain', paymentId: b.paymentId, cancellationId: b.cancellationId }));
  return { status: 'pending' };
}
