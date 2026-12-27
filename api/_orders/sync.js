// 포트원 결제 상태 → 우리 주문에 반영 (F6 결제 완료 화면, F7 웹훅, F14 만료 작업이 같은 함수를 씀)
// 브라우저·웹훅 본문이 말하는 상태·금액은 믿지 않는다. 결제 ID 로 포트원에 직접 다시 물어본다.
import { ApiError } from '../_lib/errors.js';
import { getServiceClient } from '../_lib/supabase.js';
import { storeId } from '../_lib/portone.js';
import { portone } from './deps.js';
import { callRpc, methodLabel } from './common.js';
import { sendPurchaseToMeta } from './meta-capi.js';
import { sendRefundsToGa } from './ga.js';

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

/** 포트원 실패 응답(p.failure)을 payments 테이블에 기록 (261227) */
async function recordPaymentFailure(sb, paymentId, p) {
  if (!p || p.status !== 'FAILED') return;
  const f = p.failure && typeof p.failure === 'object' ? p.failure : {};
  const failureCode = f.pgCode ? String(f.pgCode).slice(0, 80)
    : f.reason ? String(f.reason).slice(0, 80)
    : null;
  const failureReason = f.pgMessage ? String(f.pgMessage).slice(0, 500)
    : f.reason ? String(f.reason).slice(0, 500)
    : null;
  const patch = {
    failure_code: failureCode,
    failure_reason: failureReason,
    failed_at: p.failedAt || new Date().toISOString(),
  };
  if (p.channel && p.channel.pgProvider) {
    patch.pg_provider = String(p.channel.pgProvider).slice(0, 40);
  }
  const { error: failErr } = await sb.from('payments').update(patch).eq('payment_id', paymentId);
  if (failErr) log('error', 'record_payment_failure_failed', { paymentId, err: failErr.code || failErr.message });
}

/**
 * @param {string} paymentId 우리 결제 ID (payments.payment_id)
 * @param {{ abandoned?: boolean, source?: string }} [opt]
 *   abandoned: 고객이 결제창을 닫았거나 결제가 실패했다고 브라우저가 알림 → 포트원도 미결제면 주문을 닫고 재고를 푼다
 * @returns {Promise<{ status: 'paid'|'pending'|'awaiting_deposit'|'failed'|'cancelled'|'unknown', reason?: string, virtualAccount?: object }>}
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
    if (p && p.status === 'FAILED') {
      await recordPaymentFailure(sb, paymentId, p);
    }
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
    if (r === 'confirmed' || r === 'already_paid') {
      // 261218 Meta 전환 API '구매' (토큰 있을 때만, 주문당 한 번, 실패해도 확정은 그대로).
      // already_paid 도 부른다: 앞선 전송이 실패했으면 다음 확인(완료 화면 재방문·웹훅 재전송)에서 다시 보냄. 보낸 뒤엔 차지에서 걸러짐
      await sendPurchaseToMeta(local.order_id);
      return { status: 'paid' };
    }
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
    await sendRefundsToGa({ orderId: local.order_id });   // 261222 포트원 콘솔에서 취소한 것도 GA4 refund
    return { status: 'cancelled' };
  }

  if (p.status === 'VIRTUAL_ACCOUNT_ISSUED') {
    // 가상계좌 발급 → 입금 기한까지 주문(재고 예약)을 열어 둠. 입금되면 포트원이 Transaction.Paid 웹훅을 보냄
    const va = virtualAccountOf(p);
    if (orderStatus === 'pending_payment') {
      const h = await callRpc('hold_for_deposit', { p_payment_id: paymentId, p_due: va && va.dueAt ? va.dueAt : null });
      if (h && h.ok === false) log('error', 'hold_for_deposit_failed', { paymentId, err: h.error });
      return { status: 'awaiting_deposit', virtualAccount: va };
    }
    return { status: 'failed', reason: orderStatus };
  }

  // PAY_PENDING(승인 대기)·CANCEL_PENDING 은 기다림
  return { status: 'pending', reason: String(p.status || '').toLowerCase() };
}

// 포트원 은행 코드 → 화면 이름 (자주 쓰는 곳만. 모르는 코드는 그대로 보여 줌)
const BANK = {
  KOOKMIN: 'KB국민은행', SHINHAN: '신한은행', WOORI: '우리은행', HANA: '하나은행', NONGHYUP: 'NH농협은행', LOCAL_NONGHYUP: '지역농축협',
  IBK: 'IBK기업은행', KAKAO: '카카오뱅크', K_BANK: '케이뱅크', TOSS: '토스뱅크', SC: 'SC제일은행', CITI: '한국씨티은행',
  BUSAN: '부산은행', DAEGU: 'iM뱅크(대구)', KWANGJU: '광주은행', JEONBUK: '전북은행', KYONGNAM: '경남은행', JEJU: '제주은행',
  SUHYUP: '수협은행', POST: '우체국', SAEMAUL: '새마을금고', SHINHYUP: '신협', KDB: 'KDB산업은행',
};

/** 포트원 결제에서 입금할 가상계좌 정보만 꺼냄 (화면에 보여 줄 것만). 가상계좌가 아니면 null */
export function virtualAccountOf(p) {
  const m = p && p.method;
  if (!m || m.type !== 'PaymentMethodVirtualAccount' || !m.accountNumber) return null;
  return {
    bank: BANK[m.bank] || (m.bank ? String(m.bank).slice(0, 30) : null),
    accountNumber: String(m.accountNumber).slice(0, 40),
    holder: m.remitteeName ? String(m.remitteeName).slice(0, 40) : null,
    dueAt: m.expiredAt || null,
    amount: p.amount && p.amount.total,
  };
}

/** 결제 대기 주문에 발급된 가상계좌가 있으면 그 정보 (주문 조회 화면용). 없거나 포트원 오류면 null */
export async function depositInfo(order) {
  if (!order || order.status !== 'pending_payment') return null;
  const ready = (order.payments || []).filter((x) => x.status === 'ready');
  for (const pay of ready.reverse()) {
    try {
      const p = await portone.getPayment(pay.payment_id);
      if (p && p.status === 'VIRTUAL_ACCOUNT_ISSUED') return virtualAccountOf(p);
    } catch { /* 결제창을 안 연 결제(404) 등은 건너뜀 */ }
  }
  return null;
}

/** 결제 대기 주문을 닫기 전에, 발급된 가상계좌가 있으면 포트원에서 발급을 취소 (닫힌 주문에 입금되지 않게). 실패해도 주문은 닫음 */
export async function cancelIssuedAccounts(order) {
  for (const pay of (order && order.payments || []).filter((x) => x.status === 'ready')) {
    try {
      const p = await portone.getPayment(pay.payment_id);
      if (p && p.status === 'VIRTUAL_ACCOUNT_ISSUED') {
        await portone.cancelPayment({ paymentId: p.id, reason: '주문 취소(입금 전)', requester: 'CUSTOMER' });
      }
    } catch (e) {
      log('error', 'virtual_account_cancel_failed', { paymentId: pay.payment_id, err: e && e.code });
    }
  }
}
