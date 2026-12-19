// 주문·결제 서버 함수 공통 (묶음 ⓑ): 입력 형식, 비밀 토큰 해시, DB 오류 → 고객 문구, 주문 불러오기·본인 확인, 요약
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { ApiError } from '../_lib/errors.js';
import { requireEnv } from '../_lib/env.js';
import { rateLimit } from '../_lib/ratelimit.js';
import { getServiceClient } from '../_lib/supabase.js';

// ---------------------------------------------------------------- 입력 형식
export const Sku = z.string().regex(/^[a-z0-9-]{1,40}$/);
export const Items = z.array(z.object({ sku: Sku, qty: z.number().int().min(1).max(20) }).strict()).min(1).max(10);
export const Phone010 = z.string().regex(/^01[0-9]{8,9}$/);          // 주문자 휴대전화
export const PhoneAny = z.string().regex(/^0[0-9]{8,10}$/);          // 받는 분 연락처
export const Name = z.string().trim().min(1).max(40);
// 브라우저가 만든 비밀 값(비회원 조회 토큰, 비회원 브라우저 키): 32~64자 base64url
export const Secret = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/);
export const PortoneId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
export const OrderNo = z.string().regex(/^L[0-9]{6}-[0-9]{5,}$/);
export const Uuid = z.string().uuid();

/** 비밀 토큰 → 저장용 해시 (원문은 DB에 두지 않음) */
export function hashSecret(kind, token) {
  return createHash('sha256').update(`latz:${kind}:${token}`).digest('base64url');
}

/**
 * 본인인증 CI → 첫 주문 할인 1인 1회 판정용 일방향 해시. CI 원문은 저장·기록하지 않는다.
 * 비밀 키(CI_HASH_KEY)로 HMAC 을 써서, 같은 사람의 CI 를 가진 다른 곳이 우리 DB 행과 맞춰 볼 수 없게 한다 (설계 D5, 261206 보안 점검).
 * Vercel 위에서는 키 필수(Production·Preview 다른 값). 로컬 시험만 고정 키.
 * 키를 바꾸면 이전 기록과 비교가 안 되므로(같은 사람이 첫 주문 할인을 다시 받을 수 있음) 유출 때만 바꾼다.
 */
export function hashCi(ci) {
  if (!ci) return null;
  const key = process.env.VERCEL ? requireEnv('CI_HASH_KEY') : (process.env.CI_HASH_KEY || 'latz-local-ci-key');
  return createHmac('sha256', key).update(`latz:ci:${String(ci)}`).digest('base64url');
}
function sameText(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

// ---------------------------------------------------------------- DB 결과 코드 → 응답
const MESSAGES = {
  empty_cart: [400, '장바구니가 비어 있습니다.'],
  invalid_items: [400, '상품 정보를 확인해 주세요.'],
  invalid_qty: [400, '수량은 상품마다 1~20개까지 고를 수 있습니다.'],
  too_many_items: [400, '한 번에 10가지 상품까지 주문할 수 있습니다.'],
  product_unavailable: [409, '판매하지 않는 상품이 들어 있습니다. 장바구니를 확인해 주세요.'],
  out_of_stock: [409, '재고가 부족한 상품이 있습니다. 수량을 줄이거나 다른 구성을 골라 주세요.'],
  needs_adult_verification: [409, '만 19세 이상 본인인증이 필요합니다.'],
  signup_incomplete: [403, '회원가입 동의를 먼저 마쳐 주세요.'],
  too_many_pending: [409, '결제하지 않은 주문이 3건 있습니다. 주문 조회에서 이전 주문을 취소하거나 30분 뒤 다시 시도해 주세요.'],
  coupon_members_only: [400, '쿠폰은 회원만 쓸 수 있습니다.'],
  coupon_not_found: [409, '쓸 수 없는 쿠폰입니다.'],
  coupon_unavailable: [409, '이미 사용했거나 쓸 수 없는 쿠폰입니다.'],
  coupon_expired: [409, '기간이 지난 쿠폰입니다.'],
  coupon_min_subtotal: [409, '쿠폰 최소 주문 금액보다 적습니다.'],
  coupon_first_order_only: [409, '첫 주문에만 쓸 수 있는 쿠폰입니다.'],
  coupon_not_applicable: [409, '이 쿠폰을 쓸 수 있는 상품이 없습니다.'],
  idempotency_conflict: [409, '요청이 겹쳤습니다. 새로고침 후 다시 시도해 주세요.'],
  conflict_retry: [409, '요청이 겹쳤습니다. 잠시 후 다시 시도해 주세요.'],
  not_found: [404, '주문을 찾을 수 없습니다.'],
  not_cancellable: [409, '배송 준비가 시작되어 바로 취소할 수 없습니다. 카카오톡 채널로 문의해 주세요.'],
  not_refundable: [409, '환불할 수 없는 주문 상태입니다.'],
  nothing_to_refund: [409, '환불할 금액이 남아 있지 않습니다.'],
  invalid_amount: [400, '환불 금액을 확인해 주세요.'],
  full_cancel_only: [409, '전체 취소만 할 수 있습니다.'],
  cancellation_in_progress: [409, '취소가 이미 진행 중입니다. 잠시 후 다시 확인해 주세요.'],
  payment_not_found: [409, '결제 정보를 찾을 수 없습니다.'],
  reason_required: [400, '사유를 입력해 주세요.'],
  invalid_restock: [400, '재고 되돌리기 수량을 확인해 주세요.'],
  below_reserved: [409, '결제 대기 주문이 잡아 둔 수량보다 적게 줄일 수 없습니다.'],
  invalid_input: [400, '입력값을 확인해 주세요.'],
  invalid_items: [400, '환불할 상품/수량을 확인해 주세요.'],
  not_pending: [409, '이미 처리된 주문입니다.'],
  // 261219 결제 뒤 본인인증
  not_verifiable: [409, '본인인증을 할 수 있는 주문 상태가 아닙니다. 새로고침해 주세요.'],
  identity_not_found: [404, '인증 요청을 찾을 수 없습니다. 다시 인증해 주세요.'],
  identity_used: [409, '이미 사용한 인증입니다. 다시 인증해 주세요.'],
  identity_expired: [409, '인증 시간이 지났습니다. 다시 인증해 주세요.'],
};

/** RPC 가 돌려준 { ok:false, error } 를 ApiError 로. 공개해도 되는 부가 정보(skus 등)만 싣는다 */
export function rpcError(result) {
  const code = (result && result.error) || 'conflict';
  const [status, message] = MESSAGES[code] || [409, undefined];
  const extra = {};
  for (const k of ['skus', 'sku', 'minSubtotal', 'refundable', 'reserved', 'status']) if (result && result[k] != null) extra[k] = result[k];
  return new ApiError(status, code, message, Object.keys(extra).length ? extra : undefined);
}

/** RPC 호출. DB 오류는 500(값 없이 코드만 기록), 업무 오류는 그대로 돌려줌 */
export async function callRpc(name, args) {
  const { data, error } = await getServiceClient().rpc(name, args);
  if (error) {
    console.error(JSON.stringify({ level: 'error', code: 'db_error', ctx: `rpc:${name}`, pgCode: error.code }));
    throw new ApiError(500, 'internal_error');
  }
  return data;
}

// ---------------------------------------------------------------- 주문 불러오기·본인 확인
const ORDER_COLS = 'id, order_no, buyer_type, user_id, guest_access_token_hash, status, subtotal, discount, discount_kind, shipping_fee, total, refunded_amount, '
  + 'orderer_name, orderer_phone, orderer_email, recipient_name, recipient_phone, postcode, address1, address2, delivery_memo, '
  + 'courier, tracking_no, paid_at, cancelled_at, cancel_reason, expires_at, created_at, adult_verified_at, adult_due_at';

export async function loadOrder({ orderId, orderNo, paymentId }) {
  const sb = getServiceClient();
  let q = sb.from('orders').select(`${ORDER_COLS}, order_items(sku, name, cans, unit_price, list_price, qty, line_total, gift), payments(payment_id, status, amount, method, receipt_url, paid_at)`);
  if (orderId) q = q.eq('id', orderId);
  else if (orderNo) q = q.eq('order_no', orderNo);
  else if (paymentId) {
    const { data: p, error } = await sb.from('payments').select('order_id').eq('payment_id', paymentId).maybeSingle();
    if (error) throw new ApiError(500, 'internal_error');
    if (!p) return null;
    q = q.eq('id', p.order_id);
  } else return null;
  const { data, error } = await q.maybeSingle();
  if (error) {
    console.error(JSON.stringify({ level: 'error', code: 'db_error', ctx: 'loadOrder', pgCode: error.code }));
    throw new ApiError(500, 'internal_error');
  }
  return data;
}

/**
 * 이 요청이 이 주문의 주인인지 확인. 아니면 404 (주문이 있는지조차 알리지 않음)
 * - 회원 주문: 로그인 토큰의 회원 = 주문 회원
 * - 비회원 주문: 조회 토큰(guestToken) 해시 일치 → 'guest', 또는 주문번호 + 주문자 휴대전화 일치 → 'guest_phone'
 *   'guest_phone' 은 전화번호를 아는 다른 사람일 수 있어서 받는 분 주소를 가리고, 결제한 주문은 취소하지 못한다 (261206 보안 점검)
 */
export function assertOwner(order, { user, guestToken, phone }) {
  if (!order) throw new ApiError(404, 'not_found', MESSAGES.not_found[1]);
  if (order.buyer_type === 'member') {
    if (user && order.user_id && order.user_id === user.userId) return 'customer';
  } else {
    if (guestToken && sameText(order.guest_access_token_hash, hashSecret('order', guestToken))) return 'guest';
    if (phone && sameText(order.orderer_phone, phone)) return 'guest_phone';
  }
  throw new ApiError(404, 'not_found', MESSAGES.not_found[1]);
}

const STATUS_LABEL = {
  pending_payment: '결제 대기', paid: '결제 완료', paid_unverified: '본인인증 대기', preparing: '배송 준비 중', shipping: '배송 중', delivered: '배송 완료',
  cancelled: '주문 취소', refunded: '환불 완료', expired: '결제 시간 만료',
};

function maskPhone(p) {
  if (!p) return null;
  return p.length >= 10 ? `${p.slice(0, 3)}-****-${p.slice(-4)}` : p.replace(/.(?=.{2})/g, '*');
}

function maskName(n) {
  if (!n) return null;
  const a = [...String(n)];
  return a.length <= 1 ? '*' : a[0] + '*'.repeat(Math.min(a.length - 1, 4));
}

/**
 * 고객 화면용 주문 요약. 조회 토큰 해시·회원 ID·내부 값은 빼고, 전화번호는 가린다.
 * masked: 주문번호 + 전화번호로만 확인된 비회원 조회 → 받는 분 이름·주소·메모를 가리고 결제한 주문은 버튼 취소 불가
 */
/** 261219 비회원 결제 뒤 본인인증을 아직 안 한 주문인지 (출고 막힘, 기한 지나면 자동 취소) */
export function needsAdultVerification(o) {
  return !!o && o.buyer_type === 'guest' && o.status === 'paid' && !o.adult_verified_at;
}

export function orderSummary(o, { masked = false } = {}) {
  const pay = (o.payments || []).find((p) => ['paid', 'partial_cancelled', 'cancelled'].includes(p.status)) || null;
  const needsAdult = needsAdultVerification(o);
  return {
    orderId: o.id,
    orderNo: o.order_no,
    buyerType: o.buyer_type,
    status: o.status,
    statusLabel: needsAdult ? STATUS_LABEL.paid_unverified : (STATUS_LABEL[o.status] || o.status),
    // 261219 결제 뒤 본인인증: 남은 기한. 인증하면 출고, 기한이 지나면 자동 전액 취소
    adult: needsAdult ? { required: true, dueAt: o.adult_due_at || null } : null,
    items: (o.order_items || []).map((i) => ({ sku: i.sku, name: i.name, qty: i.qty, unitPrice: i.unit_price, lineTotal: i.line_total, gift: i.gift })),
    amounts: { subtotal: o.subtotal, discount: o.discount, discountKind: o.discount_kind || null, shippingFee: o.shipping_fee, total: o.total, refunded: o.refunded_amount },
    recipient: masked ? {
      name: maskName(o.recipient_name), phone: maskPhone(o.recipient_phone), postcode: null,
      address1: o.address1 ? String(o.address1).split(/\s+/).slice(0, 2).join(' ') + ' ***' : null, address2: null, memo: null,
    } : {
      name: o.recipient_name, phone: maskPhone(o.recipient_phone), postcode: o.postcode,
      address1: o.address1, address2: o.address2, memo: o.delivery_memo,
    },
    orderer: { name: masked ? maskName(o.orderer_name) : o.orderer_name, phone: maskPhone(o.orderer_phone) },
    masked,
    shipping: o.tracking_no ? { courier: o.courier, trackingNo: o.tracking_no } : null,
    payment: pay ? { method: pay.method, receiptUrl: pay.receipt_url, paidAt: pay.paid_at } : null,
    createdAt: o.created_at,
    paidAt: o.paid_at,
    cancelledAt: o.cancelled_at,
    expiresAt: o.status === 'pending_payment' ? o.expires_at : null,
    // 고객이 버튼으로 바로 취소할 수 있는지 (D11: 결제 전, 또는 결제 완료 후 배송 준비 전)
    // 가상계좌 결제는 환불 계좌가 필요해 버튼 취소 대신 문의 (cancel.js)
    cancellable: o.status === 'pending_payment' || (!masked && o.status === 'paid' && (o.refunded_amount || 0) === 0 && !paidByVirtualAccount(o)),
  };
}

/** 확정된 결제가 가상계좌인지 (환불에 고객 계좌가 필요) */
export function paidByVirtualAccount(o) {
  return (o.payments || []).some((p) => ['paid', 'partial_cancelled'].includes(p.status) && p.method === 'virtual_account');
}

/** 결제 수단 이름 (포트원 method.type → 짧은 이름) */
export function methodLabel(method) {
  if (!method || !method.type) return null;
  const t = method.type.replace(/^PaymentMethod/, '');
  if (t === 'EasyPay') return `easy_pay${method.provider ? ':' + String(method.provider).toLowerCase() : ''}`;
  return t.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().slice(0, 40);
}

// ---------------------------------------------------------------- 본인인증 시험용 우회 (로컬 전용)
/**
 * 본인인증 채널 키가 아직 없어 흐름을 끝까지 시험할 때만 쓰는 우회로.
 * 아래가 모두 참일 때만 허용 → Vercel(미리보기·운영) 에서는 절대 열리지 않음
 *   1) Vercel 위가 아님 (Vercel 은 모든 환경에 VERCEL=1 을 넣음) 2) 운영 표시가 없음
 *   3) 개발자가 로컬에서 LATZ_IDENTITY_TEST_BYPASS=1 을 직접 켬  4) 요청 주소가 localhost / 127.0.0.1
 */
export function identityTestBypassAllowed(request) {
  if (process.env.VERCEL || process.env.VERCEL_ENV || process.env.NODE_ENV === 'production') return false;
  if (process.env.LATZ_IDENTITY_TEST_BYPASS !== '1') return false;
  let host = '';
  try { host = new URL(request.url).hostname; } catch { return false; }
  const origin = request.headers.get('origin');
  if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return false;
  return host === 'localhost' || host === '127.0.0.1';
}
export const TEST_IDENTITY_PREFIX = 'test-iv-';

/** 비회원 "주문번호 + 휴대전화" 조회·취소: 같은 전화번호로 10분에 5번까지 (IP 를 바꿔 가며 훑는 것 막기) */
export async function guestPhoneLimit(phone) {
  await rateLimit({ name: 'orders.guest.phone', subject: `phone:${phone}`, limit: 5, windowSec: 600, failClosed: true });
}
