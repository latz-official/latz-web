// 포트원 V2 서버 클라이언트 (설계 1-2, 4-3 F4·F6·F7·F8·F11).
// - API Secret 은 PORTONE_API_SECRET, 웹훅 Secret 은 PORTONE_WEBHOOK_SECRET 환경변수에서만.
// - 브라우저가 보낸 결제 상태·금액은 믿지 않는다. 항상 여기서 포트원에 다시 조회한다.
// - 토스페이먼츠 키는 우리 코드에 없음(포트원 콘솔 채널 설정에만).
import { PortOneClient, PortOneError, Webhook } from '@portone/server-sdk';
import { env, requireEnv } from './env.js';
import { ApiError } from './errors.js';

let client;
function getClient() {
  if (!client) client = PortOneClient({ secret: requireEnv('PORTONE_API_SECRET') });
  return client;
}

export function storeId() { return env('PORTONE_STORE_ID'); }

/** 포트원 오류 → 공개 가능한 ApiError. 응답 문구(값이 섞일 수 있음)는 로그에 남기지 않고 타입만. */
function wrap(e, ctx) {
  if (e instanceof ApiError) return e;
  const type = e && (e.data && e.data.type || e.constructor && e.constructor.name) || 'unknown';
  console.error(JSON.stringify({ level: 'error', code: 'portone_error', ctx, type }));
  if (e instanceof PortOneError) {
    if (/NotFound/i.test(type)) return new ApiError(404, 'not_found');
    if (/AlreadyCancelled|CancellableAmountConsistencyBroken|NotPaid|CancelAmountExceedsCancellableAmount/i.test(type)) {
      return new ApiError(409, 'payment_state_conflict', '결제 상태가 바뀌어 처리하지 못했습니다. 새로고침 후 다시 확인해 주세요.');
    }
  }
  return new ApiError(502, 'upstream_error');
}

/**
 * 결제 단건 조회. 우리 상점(Store ID)의 결제가 아니면 거부.
 * @returns {Promise<object>} 포트원 Payment 객체 (status: 'PAID' | 'READY' | 'FAILED' | 'CANCELLED' | 'PARTIAL_CANCELLED' | 'VIRTUAL_ACCOUNT_ISSUED' | 'PAY_PENDING')
 */
export async function getPayment(paymentId) {
  let p;
  try { p = await getClient().payment.getPayment({ paymentId, storeId: storeId() }); } catch (e) { throw wrap(e, 'getPayment'); }
  if (p && p.storeId && p.storeId !== storeId()) throw new ApiError(400, 'store_mismatch');
  return p;
}

/**
 * 결제 취소 (전액: amount 생략). currentCancellableAmount 를 같이 보내 이중 취소를 막는다(설계 F8·F11).
 * @param {{ paymentId: string, amount?: number, reason: string, requester?: 'CUSTOMER'|'ADMIN', currentCancellableAmount?: number }} o
 */
export async function cancelPayment(o) {
  if (!o || !o.paymentId || !o.reason) throw new ApiError(400, 'bad_request');
  try {
    return await getClient().payment.cancelPayment({
      paymentId: o.paymentId,
      storeId: storeId(),
      amount: o.amount,
      reason: String(o.reason).slice(0, 200),
      requester: o.requester,
      currentCancellableAmount: o.currentCancellableAmount,
    });
  } catch (e) { throw wrap(e, 'cancelPayment'); }
}

/**
 * 본인인증 단건 조회. 호출한 쪽은 결과에서 "만 19세 이상인지"만 계산하고
 * 이름·전화·CI·DI 등은 저장하지 않고 버려야 한다(설계 2-2 ③).
 */
export async function getIdentityVerification(identityVerificationId) {
  try {
    return await getClient().identityVerification.getIdentityVerification({ identityVerificationId, storeId: storeId() });
  } catch (e) { throw wrap(e, 'getIdentityVerification'); }
}

/**
 * 본인인증 결과에서 성인 여부만 뽑는다. 나머지 개인정보는 돌려주지 않는다.
 * @returns {{ verified: boolean, adult: boolean, verifiedAt: string|null, reason?: string }}
 */
export function summarizeIdentity(iv, now = new Date()) {
  if (!iv || iv.status !== 'VERIFIED') return { verified: false, adult: false, verifiedAt: null, reason: 'not_verified' };
  if (iv.storeId && iv.storeId !== storeId()) return { verified: false, adult: false, verifiedAt: null, reason: 'store_mismatch' };
  const birth = iv.verifiedCustomer && iv.verifiedCustomer.birthDate; // yyyy-MM-dd
  const adult = isAtLeastAge(birth, 19, now);
  return { verified: true, adult, verifiedAt: iv.verifiedAt || null, reason: adult ? undefined : 'under_19' };
}

/** 한국 시간 오늘 기준 만 N세 이상인지 (생일 당일부터 인정) */
export function isAtLeastAge(birthDate, years, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate || '');
  if (!m) return false;
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const y = kst.getUTCFullYear(), mo = kst.getUTCMonth() + 1, d = kst.getUTCDate();
  const by = +m[1], bm = +m[2], bd = +m[3];
  let age = y - by;
  if (mo < bm || (mo === bm && d < bd)) age -= 1;
  return age >= years;
}

/**
 * 웹훅 서명 검증 (Standard Webhooks: webhook-id / webhook-timestamp / webhook-signature).
 * rawBody 는 받은 그대로의 문자열이어야 한다(JSON 파싱 후 다시 직렬화하면 서명이 깨짐).
 * 실패 시 400 invalid_signature. 성공 시 웹훅 본문(상태는 믿지 말고 paymentId 만 꺼내 다시 조회).
 */
export async function verifyWebhook(rawBody, headers) {
  const h = {};
  for (const k of ['webhook-id', 'webhook-timestamp', 'webhook-signature']) {
    h[k] = typeof headers.get === 'function' ? headers.get(k) : headers[k];
  }
  // 포트원은 테스트·실연동 웹훅 시크릿이 따로다. 실연동 시크릿은 PORTONE_WEBHOOK_SECRET_LIVE 에 (없으면 테스트 것만)
  const secrets = [requireEnv('PORTONE_WEBHOOK_SECRET'), process.env.PORTONE_WEBHOOK_SECRET_LIVE].filter(Boolean);
  for (const secret of secrets) {
    try {
      return await Webhook.verify(secret, rawBody, h);
    } catch (e) {
      if (e instanceof ApiError) throw e;
    }
  }
  throw new ApiError(400, 'invalid_signature');
}

/** 추측 불가한 ID (결제 ID·본인인증 ID). 포트원 ID 규칙: 영문·숫자·-_ 만, 64자 이하 */
export function newPortoneId(prefix) {
  const rand = Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(18))).toString('base64url');
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}
