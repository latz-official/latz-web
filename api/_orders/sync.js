// 포트원 결제 상태 → 우리 주문에 반영 (F6 결제 완료 화면, F7 웹훅, F14 만료 작업이 같은 함수를 씀)
// 브라우저·웹훅 본문이 말하는 상태·금액은 믿지 않는다. 결제 ID 로 포트원에 직접 다시 물어본다.
import { ApiError } from '../_lib/errors.js';
import { getServiceClient } from '../_lib/supabase.js';
import { storeId } from '../_lib/portone.js';
import { portone } from './deps.js';
import { callRpc, methodLabel } from './common.js';

function log(level, code, extra) {
  console[level === 'error' ? 'error' : 'log'](JSON.stringify({ level, code, ...extra }));
}

/** 결제됐지만 확정할 수 없는 결제를 포트원에서 전액 취소하고 기록 */
async function autoCancel(p, reasonCode) {
  const cancellable = (p.amount && p.amount.total || 0) - (p.amount && p.amount.cancelled || 0);
  let ok = false, cancellationId = null;
  if (cancellable > 0) {
    try {
      const r = await portone.cancelPayment({
        paymentId: p.id, reason: `자동 취소(${reasonCode})`, requester: 'ADMIN', currentCancellableAmount: cancellable,
      });
      ok = !!(r && r.cancellation && r.cancellation.status !== 'FAILED');
      cancellationId = r && r.cancellation ? r.cancellation.id : null;
    } catch (e) {
      log('error', 'auto_cancel_failed', { paymentId: p.id, reasonCode, err: e && e.code });
    }
  }
  // 관리자가 놓치지 않게 오류 수준으로 남김 (Vercel 로그 알림). 금액은 남기지만 개인정보는 없음
  log('error', 'payment_auto_cancelled', { paymentId: p.id, reasonCode, cancelled: ok });
  if (cancellable > 0) {
    await callRpc('record_auto_cancel', {
      p_payment_id: p.id, p_amount: cancellable, p_reason_code: reasonCode, p_succeeded: ok, p_portone_cancellation_id: cancellationId,
    });
  }
  return ok;
}

/**
 * @param {string} paymentId 우리 결제 ID (payments.payment_id)
 * @param {{ abandoned?: boolean, source?: string }} [opt]
 *   abandoned: 고객이 결제창을 닫았거나 결제가 실패했다고 브라우저가 알림 → 포트원도 미결제면 주문을 닫고 재고를 푼다
 * @returns {Promise<{ status: 'paid'|'pending'|'failed'|'cancelled'|'unknown', reason?: string }>}
 */
export async function syncPayment(paymentId, opt = {}) {
  const sb = getServiceClient();
  const { data: local, error } = await sb.from('payments')
    .select('payment_id, status, order_id, orders(id, status, total)').eq('payment_id', paymentId).maybeSingle();
  if (error) throw new ApiError(500, 'internal_error');
  if (!local) return { status: 'unknown', reason: 'unknown_payment' };

  let p;
  try {
    p = await portone.getPayment(paymentId);
  } catch (e) {
    // 결제창을 열기 전에 닫으면 포트원에 결제 자체가 없다(404) → 미결제
    if (e instanceof ApiError && e.status === 404) p = null;
    else throw e;
  }

  const orderStatus = local.orders && local.orders.status;

  if (!p || p.status === 'READY' || p.status === 'FAILED') {
    if (orderStatus === 'pending_payment' && (opt.abandoned || (p && p.status === 'FAILED'))) {
      await callRpc('close_unpaid_order', { p_order_id: local.order_id, p_reason: 'payment_failed', p_actor: 'system' });
      return { status: 'failed', reason: 'payment_failed' };
    }
    if (orderStatus === 'pending_payment') return { status: 'pending' };
    return { status: 'failed', reason: orderStatus };
  }
  if (p.id && p.id !== paymentId) throw new ApiError(400, 'payment_mismatch');
  if (p.storeId && p.storeId !== storeId()) throw new ApiError(400, 'store_mismatch');

  if (p.status === 'PAID') {
    if (p.currency !== 'KRW') {
      await autoCancel(p, 'amount_mismatch');
      return { status: 'failed', reason: 'amount_mismatch' };
    }
    const r = await callRpc('confirm_paid_order', {
      p_payment_id: paymentId,
      p_amount: p.amount.total,
      p_method: methodLabel(p.method),
      p_pg_provider: p.channel && p.channel.pgProvider ? String(p.channel.pgProvider).slice(0, 40) : null,
      p_pg_tx_id: p.pgTxId ? String(p.pgTxId).slice(0, 100) : null,
      p_receipt_url: p.receiptUrl && /^https:\/\//.test(p.receiptUrl) ? String(p.receiptUrl).slice(0, 500) : null,
      p_paid_at: p.paidAt || new Date().toISOString(),
    });
    if (r === 'confirmed' || r === 'already_paid') return { status: 'paid' };
    if (r === 'amount_mismatch' || r === 'out_of_stock') {
      await autoCancel(p, r);
      return { status: 'failed', reason: r };
    }
    if (r === 'first_order_used') {   // 닫힌 첫 주문 할인 주문이 늦게 결제됨 + 그 사이 같은 사람이 할인을 다른 주문에 씀
      await autoCancel(p, 'order_closed');
      return { status: 'failed', reason: 'order_closed' };
    }
    if (r === 'invalid_status') {
      // 이 결제가 이미 반영돼 있으면(확정 후 취소 등) 그대로. 아니면 닫힌 주문에 들어온 결제 → 돌려줌
      const { data: again } = await sb.from('payments').select('status').eq('payment_id', paymentId).maybeSingle();
      if (again && ['paid', 'partial_cancelled', 'cancelled'].includes(again.status)) return { status: again.status === 'paid' ? 'paid' : 'cancelled' };
      await autoCancel(p, 'order_closed');
      return { status: 'failed', reason: 'order_closed' };
    }
    log('error', 'confirm_unexpected', { paymentId, result: r });
    return { status: 'failed', reason: 'unexpected' };
  }

  if (p.status === 'CANCELLED' || p.status === 'PARTIAL_CANCELLED') {
    if (local.status === 'ready' || local.status === 'failed') {
      // 우리가 확정하기 전에 취소된 결제 → 돈은 이미 돌아감. 결제 대기 주문이면 닫기만
      if (orderStatus === 'pending_payment') {
        await callRpc('close_unpaid_order', { p_order_id: local.order_id, p_reason: 'payment_failed', p_actor: 'system' });
      }
      return { status: 'cancelled' };
    }
    for (const c of p.cancellations || []) {
      if (c.status !== 'SUCCEEDED') continue;
      const r = await callRpc('reconcile_cancellation', {
        p_payment_id: paymentId, p_portone_cancellation_id: c.id, p_amount: c.totalAmount,
        p_reason: c.reason ? String(c.reason).slice(0, 200) : null, p_cancelled_at: c.cancelledAt || new Date().toISOString(),
      });
      if (r && r.ok === false) log('error', 'reconcile_failed', { paymentId, err: r.error });
    }
    return { status: 'cancelled' };
  }

  // PAY_PENDING(승인 대기)·VIRTUAL_ACCOUNT_ISSUED(가상계좌, 지금은 안 씀)·CANCEL_PENDING 은 기다림
  return { status: 'pending', reason: String(p.status || '').toLowerCase() };
}
