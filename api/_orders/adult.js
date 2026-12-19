// 261219 결제 뒤 본인인증 (비회원 + 성인 인증이 없거나 만료된 회원) (대표 "결제 하고, 본인인증 해야지만 받아볼 수 있도록")
//
//   verifyGuestAdult({ order, identityVerificationId, guestKey, testBirthDate, testCi, request })
//     포트원에 인증 결과를 직접 조회 → DB attach_guest_identity (supabase/migrations/400) →
//       만 19세 미만: 전액 자동 취소 (실패해도 기한을 지금으로 당겨 두어 예약 작업이 다시 시도)
//       성인 + 첫 주문(CI 1인 1회): 첫 주문 할인만큼 부분 환불 (가상계좌 결제는 환불 계좌가 필요해 관리자 몫으로 기록)
//     → { verified, adult, reason?, firstOrderRefund, refund: 'succeeded'|'pending'|'failed'|'needs_admin'|null, cancelled }
//   cancelUnverifiedOrder(orderId, { under19 })  예약 작업(api/cron/expire-orders.js)이 기한 지난 주문을 전액 취소
//
// 이름·생년월일·전화·DI 는 저장하지 않음 (identity/confirm.js 와 같음). CI 는 비밀 키 HMAC 해시만
import { ApiError } from '../_lib/errors.js';
import { isAtLeastAge, summarizeIdentity } from '../_lib/portone.js';
import { portone } from './deps.js';
import { TEST_IDENTITY_PREFIX, callRpc, hashCi, hashSecret, identityTestBypassAllowed, paidByVirtualAccount, rpcError } from './common.js';
import { refundOrder } from './refund.js';

function log(level, code, extra) {
  console[level === 'error' ? 'error' : 'log'](JSON.stringify({ level, code, ...extra }));
}

async function readIdentity({ identityVerificationId, testBirthDate, testCi, request }) {
  if (identityVerificationId.startsWith(TEST_IDENTITY_PREFIX)) {
    if (!identityTestBypassAllowed(request) || !testBirthDate) throw new ApiError(403, 'forbidden');
    return { verified: true, adult: isAtLeastAge(testBirthDate, 19), ciHash: hashCi(`test:${testCi || testBirthDate}`), method: 'test_bypass' };
  }
  const iv = await portone.getIdentityVerification(identityVerificationId);
  if (!iv || (iv.id && iv.id !== identityVerificationId)) throw new ApiError(400, 'identity_mismatch');
  const s = summarizeIdentity(iv);
  return { verified: s.verified, adult: s.adult, reason: s.reason, ciHash: hashCi(iv.verifiedCustomer && iv.verifiedCustomer.ci) };
}

export async function verifyGuestAdult({ order, userId = null, identityVerificationId, guestKey, testBirthDate, testCi, request }) {
  const id = await readIdentity({ identityVerificationId, testBirthDate, testCi, request });
  if (!id.verified) return { verified: false, adult: false, reason: id.reason || 'not_verified', firstOrderRefund: 0, refund: null, cancelled: null };

  // 회원 주문은 로그인한 회원의 인증 요청, 비회원은 이 브라우저 키로 만든 인증 요청만 (supabase/migrations/410)
  const r = await callRpc('attach_order_identity', {
    p_order_id: order.id, p_request_id: identityVerificationId, p_user_id: userId,
    p_key_hash: userId ? null : hashSecret('guest', guestKey),
    p_adult: !!id.adult, p_ci_hash: id.ciHash || null, p_method: id.method || 'portone_identity',
  });
  if (!r || r.ok !== true) throw rpcError(r);
  if (r.already) return { verified: true, adult: true, firstOrderRefund: 0, refund: null, cancelled: null };

  if (!r.adult) {
    const cancelled = await cancelUnverifiedOrder(order.id, { under19: true });
    return { verified: true, adult: false, reason: 'under_19', firstOrderRefund: 0, refund: null, cancelled };
  }

  let refund = null;
  if (r.firstOrderRefund > 0) {
    if (paidByVirtualAccount(order)) {
      refund = 'needs_admin';   // 가상계좌는 환불 계좌를 받아야 함 → 관리자가 처리 (오류 수준으로 남겨 알림)
      log('error', 'first_order_refund_needs_admin', { orderId: order.id, amount: r.firstOrderRefund });
    } else {
      try {
        const x = await refundOrder({ orderId: order.id, amount: r.firstOrderRefund, reason: '첫 주문 할인 환불', requestedBy: 'system', restock: 'none' });
        refund = x.status;
      } catch (e) {
        refund = 'failed';
        log('error', 'first_order_refund_failed', { orderId: order.id, amount: r.firstOrderRefund, err: e && e.code });
      }
    }
  }
  return { verified: true, adult: true, firstOrderRefund: r.firstOrderRefund, refund, cancelled: null };
}

/** 본인인증 기한이 지났거나 만 19세 미만인 비회원 주문 전액 취소. 반환 'succeeded'|'pending'|'failed' */
export async function cancelUnverifiedOrder(orderId, { under19 = false } = {}) {
  try {
    const x = await refundOrder({
      orderId, requestedBy: 'system', restock: 'all',
      reason: under19 ? '만 19세 미만(본인인증) 자동 취소' : '본인인증 미완료(결제 후 24시간) 자동 취소',
    });
    log('info', 'unverified_order_cancelled', { orderId, under19, result: x.status });
    return x.status;
  } catch (e) {
    log('error', 'unverified_cancel_failed', { orderId, under19, err: e && e.code });
    return 'failed';
  }
}
