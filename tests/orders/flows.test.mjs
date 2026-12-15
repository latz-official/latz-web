// 주문 흐름 시험: 본인인증 → 주문 생성 → 결제 확인(완료 화면·웹훅) → 조회 → 취소·환불, 만료, 자동 취소, 시험용 우회 잠금
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  sb, fake, resetFake, fakePaid, fakeIdentity, call, secret, newIp, signWebhook, setStock, stock, closeAllPending,
  makeMember, orderBody, guestOrder,
} from './helpers.mjs';
import { pinFixturePrices } from './helpers.mjs';
let restorePrices;
before(async () => { restorePrices = await pinFixturePrices(); });
after(async () => { if (restorePrices) await restorePrices(); });
import { refundOrder } from '../../api/_orders/refund.js';

before(async () => { await closeAllPending(); await sb.from('rate_limit_hits').delete().neq('key', ''); }); // 다시 돌려도 이전 실행의 호출 제한(전화번호·본인인증 시간당 5회)에 걸리지 않게 (로컬 시험 DB)
beforeEach(async () => { resetFake(); await closeAllPending(); await setStock(240); delete process.env.LATZ_IDENTITY_TEST_BYPASS; });

test('비회원: 인증 → 주문 → 결제 확인 → 조회 → 고객 취소(전액 환불·재고 복구)', async () => {
  const g = await guestOrder([{ sku: 'latz-24', qty: 1 }, { sku: 'latz-6', qty: 1 }]);
  assert.equal(g.confirm.body.verified, true);
  assert.equal(g.order.status, 200, JSON.stringify(g.order.body));
  const o = g.order.body;
  assert.equal(o.amounts.total, 132000, '서버 계산 금액');
  assert.match(o.paymentId, /^pay-/);
  assert.deepEqual(await stock(), { on_hand: 240, reserved: 30 }, '주문 생성: 30캔 예약');

  // 결제창에서 결제 완료 → 완료 화면이 확인 요청
  fakePaid(o.paymentId, 132000);
  const done = await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.status, 'paid');
  assert.equal(done.body.order.status, 'paid');
  assert.equal(done.body.order.recipient.phone, '010-****-5678', '전화번호 가림');
  assert.equal(done.body.order.cancellable, true);
  assert.deepEqual(await stock(), { on_hand: 210, reserved: 0 }, '결제 확정: 30캔 차감');

  // 남의 토큰 / 틀린 전화 → 404
  assert.equal((await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: secret() } })).status, 404);
  assert.equal((await call('orders/lookup', { body: { orderNo: o.orderNo, phone: '01099999999' } })).status, 404);
  const look = await call('orders/lookup', { body: { orderNo: o.orderNo, phone: '01012345678' } });
  assert.equal(look.status, 200);
  assert.equal(look.body.order.items.length, 2);
  assert.equal(look.body.order.guest_access_token_hash, undefined, '토큰 해시는 응답에 없음');
  assert.match(o.orderNo, /^L\d{6}-\d{8}$/, '주문번호는 날짜 + 8자리 난수 (순번 아님)');
  // 전화번호로만 조회 → 받는 분 이름·주소는 가림, 결제한 주문은 버튼 취소 불가 (261206 보안 점검)
  assert.equal(look.body.order.masked, true);
  assert.equal(look.body.order.recipient.address2, null, '상세 주소 가림');
  assert.equal(look.body.order.recipient.postcode, null, '우편번호 가림');
  assert.match(look.body.order.recipient.address1, /\*\*\*$/, '주소는 앞부분만');
  assert.equal(look.body.order.cancellable, false);
  const byToken = await call('orders/lookup', { body: { orderNo: o.orderNo, guestToken: g.accessToken } });
  assert.equal(byToken.body.order.masked, false, '조회 토큰이면 원문');
  assert.equal(byToken.body.order.cancellable, true);
  const cxPhone = await call('orders/cancel', { body: { orderNo: o.orderNo, phone: '01012345678' } });
  assert.equal(cxPhone.status, 403, '전화번호만으로 결제 주문 취소 불가');
  // 가짜 토큰을 붙여도 전화번호당 제한(10분 5번)은 걸림 (지금까지 이 번호로 2번)
  const tries = [];
  for (let i = 0; i < 4; i++) tries.push((await call('orders/lookup', { body: { orderNo: o.orderNo, phone: '01012345678', guestToken: secret() } })).status);
  assert.deepEqual(tries, [200, 200, 200, 429], '가짜 토큰으로 전화번호 제한 못 건너뜀');
  assert.equal(cxPhone.body.error.code, 'cancel_needs_token');
  assert.equal(fake.cancelCalls.length, 0);

  // 비회원 고객 취소 (조회 토큰)
  const cx = await call('orders/cancel', { body: { orderNo: o.orderNo, guestToken: g.accessToken, reason: '단순 변심' } });
  assert.equal(cx.status, 200, JSON.stringify(cx.body));
  assert.equal(cx.body.result, 'succeeded');
  assert.equal(cx.body.order.status, 'cancelled');
  assert.equal(cx.body.order.amounts.refunded, 132000);
  assert.equal(fake.cancelCalls.length, 1);
  assert.equal(fake.cancelCalls[0].currentCancellableAmount, 132000, '이중 취소 방지 값 전달');
  assert.equal(fake.cancelCalls[0].requester, 'CUSTOMER');
  assert.deepEqual(await stock(), { on_hand: 240, reserved: 0 }, '취소: 재고 복구');
  const { data: n } = await sb.from('notifications').select('kind').eq('order_id', o.orderId);
  assert.deepEqual(n.map((x) => x.kind).sort(), ['order_cancelled', 'order_cancelled', 'order_confirmed', 'order_confirmed']);

  // 두 번째 취소 → 409
  assert.equal((await call('orders/cancel', { body: { orderNo: o.orderNo, guestToken: g.accessToken } })).status, 409);
});

test('회원: 성인 인증 없으면 409 → 인증(포트원 조회) → 주문 → 웹훅으로 확정(중복 웹훅 1번만)', async () => {
  const m = await makeMember();
  const items = [{ sku: 'latz-12', qty: 1 }];
  const r1 = await call('orders/create', { body: orderBody(items), token: m.token, idem: secret() });
  assert.equal(r1.status, 409);
  assert.equal(r1.body.error.code, 'needs_adult_verification');

  const s = await call('identity/start', { body: {}, token: m.token });
  assert.equal(s.status, 200);
  assert.equal(s.body.testBypass, false);
  fakeIdentity(s.body.identityVerificationId, '1995-05-05');
  const c = await call('identity/confirm', { body: { identityVerificationId: s.body.identityVerificationId }, token: m.token });
  assert.equal(c.body.verified, true);
  const { data: av } = await sb.from('adult_verifications').select('*').eq('user_id', m.userId).single();
  assert.ok(new Date(av.valid_until) - new Date(av.verified_at) > 364 * 864e5, '1년 유효');
  assert.deepEqual(Object.keys(av).sort(), ['created_at', 'method', 'portone_verification_id', 'user_id', 'valid_until', 'verified_at'],
    '이름·생년월일·CI 저장 안 함');

  const info = await call('orders/checkout-info', { method: 'GET', token: m.token });
  assert.equal(info.body.adult.verified, true);

  const idem = secret();
  const r2 = await call('orders/create', { body: orderBody(items, { saveAddress: true, consents: { marketing_use: false } }), token: m.token, idem });
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  assert.equal(r2.body.amounts.total, 59800, '12캔 무료배송');
  const again = await call('orders/create', { body: orderBody(items), token: m.token, idem });
  assert.equal(again.body.orderId, r2.body.orderId, '같은 멱등 키 → 같은 주문');

  fakePaid(r2.body.paymentId, 59800);
  const body = JSON.stringify({ type: 'Transaction.Paid', timestamp: new Date().toISOString(), data: { paymentId: r2.body.paymentId, storeId: 'store-test' } });
  const hdr = signWebhook(body);
  const w1 = await call('portone/webhook', { raw: body, headers: { ...hdr, origin: '' } });
  assert.equal(w1.status, 200, JSON.stringify(w1.body));
  const w2 = await call('portone/webhook', { raw: body, headers: { ...hdr, origin: '' } });
  assert.equal(w2.body.duplicate, true, '같은 웹훅 두 번 → 한 번만 처리');
  const bad = await call('portone/webhook', { raw: body, headers: { ...hdr, 'webhook-signature': 'v1,AAAA', origin: '' } });
  assert.equal(bad.status, 400, '서명 틀리면 400');

  const { data: ord } = await sb.from('orders').select('status').eq('id', r2.body.orderId).single();
  assert.equal(ord.status, 'paid');
  // 완료 화면이 뒤늦게 확인해도 그대로 paid
  const late = await call('payments/complete', { body: { paymentId: r2.body.paymentId }, token: m.token });
  assert.equal(late.body.status, 'paid');
  // 남의 회원 토큰으로는 조회 불가
  const other = await makeMember();
  assert.equal((await call('orders/lookup', { body: { orderId: r2.body.orderId }, token: other.token })).status, 404);
  assert.equal((await call('orders/lookup', { body: { orderId: r2.body.orderId }, token: m.token })).status, 200);
  const { data: cons } = await sb.from('consents').select('item, agreed, source').eq('user_id', m.userId).eq('source', 'checkout');
  assert.ok(cons.some((x) => x.item === 'marketing_use' && x.agreed === false), '마케팅 미동의여도 주문됨, 미동의 기록');
});

test('금액이 다르게 결제되면 자동 전액 취소, 주문 닫힘, 재고 풂', async () => {
  const g = await guestOrder([{ sku: 'latz-6', qty: 1 }]);
  const o = g.order.body;
  fakePaid(o.paymentId, 100);   // 브라우저에서 금액을 조작해 100원 결제
  const r = await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  assert.equal(r.body.status, 'failed');
  assert.equal(r.body.reason, 'amount_mismatch');
  assert.equal(fake.cancelCalls.length, 1);
  assert.equal(fake.payments.get(o.paymentId).status, 'CANCELLED');
  assert.equal(r.body.order.status, 'cancelled');
  assert.deepEqual(await stock(), { on_hand: 240, reserved: 0 });
  const { data: pc } = await sb.from('payment_cancellations').select('status, requested_by').eq('payment_id', o.paymentId);
  assert.deepEqual(pc, [{ status: 'succeeded', requested_by: 'system' }]);
});

test('결제창을 닫으면(abandoned) 주문 닫고 재고 풂, 같은 인증으로 다시 주문 가능', async () => {
  const g = await guestOrder([{ sku: 'latz-24', qty: 2 }]);
  assert.deepEqual(await stock(), { on_hand: 240, reserved: 48 });
  const r = await call('payments/complete', { body: { paymentId: g.order.body.paymentId, guestToken: g.accessToken, abandoned: true } });
  assert.equal(r.body.status, 'failed');
  assert.deepEqual(await stock(), { on_hand: 240, reserved: 0 });
  const again = await call('orders/create', { body: orderBody([{ sku: 'latz-24', qty: 2 }], {
    guest: { accessToken: secret(), guestKey: g.guestKey, identityVerificationId: g.ivId } }), idem: secret(), ip: g.ip });
  assert.equal(again.status, 200, '결제 실패 뒤 같은 인증으로 재시도');
});

test('만 19세 미만·남의 인증·품절은 주문 불가', async () => {
  const young = new Date(); young.setFullYear(young.getFullYear() - 18);
  const g = await guestOrder([{ sku: 'latz-6', qty: 1 }], { birth: young.toISOString().slice(0, 10) });
  assert.equal(g.confirm.body.verified, false);
  assert.equal(g.confirm.body.reason, 'under_19');
  assert.equal(g.order.status, 409);

  // 남의 브라우저 키로 남의 인증 ID 확인 시도
  const a = await guestOrder([{ sku: 'latz-6', qty: 1 }]);
  const steal = await call('identity/confirm', { body: { identityVerificationId: a.ivId, guestKey: secret() } });
  assert.equal(steal.status, 404);

  await closeAllPending();
  await setStock(10);
  const b = await guestOrder([{ sku: 'latz-12', qty: 1 }]);
  assert.equal(b.order.status, 409);
  assert.equal(b.order.body.error.code, 'out_of_stock');
  const q = await call('orders/quote', { body: { items: [{ sku: 'latz-6', qty: 1 }, { sku: 'latz-12', qty: 1 }] } });
  assert.deepEqual(q.body.shortage, ['latz-12', 'latz-6'], '미리보기: 합계 18캔 > 10캔 → 둘 다 부족');
  const st = await call('orders/stock', { method: 'GET' });
  assert.equal(st.body.products.find((p) => p.sku === 'latz-12').soldOut, true);
  assert.equal(st.body.products.find((p) => p.sku === 'latz-6').soldOut, false);
});

test('시험용 본인인증 우회: 로컬+환경변수일 때만, Vercel 에서는 절대 안 됨', async () => {
  const guestKey = secret();
  // 꺼져 있으면 일반 ID
  let s = await call('identity/start', { body: { guestKey } });
  assert.equal(s.body.testBypass, false);
  assert.match(s.body.identityVerificationId, /^iv-/);

  process.env.LATZ_IDENTITY_TEST_BYPASS = '1';
  s = await call('identity/start', { body: { guestKey } });
  assert.equal(s.body.testBypass, true);
  assert.match(s.body.identityVerificationId, /^test-iv-/);
  const ok = await call('identity/confirm', { body: { identityVerificationId: s.body.identityVerificationId, guestKey, testBirthDate: '1990-01-01' } });
  assert.equal(ok.body.verified, true);

  // 같은 우회 ID 라도 Vercel 환경이면 거부
  const s2 = await call('identity/start', { body: { guestKey } });
  process.env.VERCEL = '1';
  process.env.RATE_LIMIT_SALT = 'test-salt'; // Vercel 위에서는 필수 (261206)
  try {
    const no = await call('identity/confirm', { body: { identityVerificationId: s2.body.identityVerificationId, guestKey, testBirthDate: '1990-01-01' } });
    assert.equal(no.status, 403, 'Vercel 위에서는 우회 거부');
    const s3 = await call('identity/start', { body: { guestKey } });
    assert.equal(s3.body.testBypass, false, 'Vercel 위에서는 우회 ID 를 만들지 않음');
  } finally { delete process.env.VERCEL; delete process.env.RATE_LIMIT_SALT; }

  // localhost 가 아닌 출처면 거부
  // localhost 가 아닌 출처: 출처 검사에서 먼저 막히고(403), 우회 판정 함수도 false
  const s4 = await call('identity/start', { body: { guestKey }, headers: { origin: 'https://latz.co.kr' } });
  assert.equal(s4.status, 403);
  const { identityTestBypassAllowed } = await import('../../api/_orders/common.js');
  assert.equal(identityTestBypassAllowed(new Request('http://localhost:3000/api/identity/start', { headers: { origin: 'https://latz.co.kr' } })), false);
  assert.equal(identityTestBypassAllowed(new Request('https://latz.co.kr/api/identity/start')), false);
  delete process.env.LATZ_IDENTITY_TEST_BYPASS;
  const no2 = await call('identity/confirm', { body: { identityVerificationId: s2.body.identityVerificationId, guestKey, testBirthDate: '1990-01-01' } });
  assert.equal(no2.status, 403, '환경변수 꺼지면 우회 ID 거부');
});

test('관리자 부분 환불 → 남은 금액 전액 환불, 재고 지정 되돌림, 작업 기록', async () => {
  const m = await makeMember({ adult: true });
  const r = await call('orders/create', { body: orderBody([{ sku: 'latz-24', qty: 1 }, { sku: 'latz-6', qty: 2 }]), token: m.token, idem: secret() });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  fakePaid(r.body.paymentId, r.body.amounts.total);
  await call('payments/complete', { body: { paymentId: r.body.paymentId }, token: m.token });
  await sb.from('orders').update({ status: 'shipping' }).eq('id', r.body.orderId);   // ⓒ 가 하는 일 흉내
  const s0 = await stock();

  // 고객은 배송 중 취소 불가
  const cx = await call('orders/cancel', { body: { orderId: r.body.orderId }, token: m.token });
  assert.equal(cx.status, 409);
  assert.equal(cx.body.error.code, 'not_cancellable');

  const admin = (await makeMember()).userId;
  const p1 = await refundOrder({ orderId: r.body.orderId, amount: 33000, reason: '6캔 1개 파손', requestedBy: 'admin',
    admin: { userId: admin, email: 'admin@test.local' }, restock: [{ sku: 'latz-6', qty: 1 }] });
  assert.equal(p1.status, 'succeeded');
  assert.equal(p1.orderStatus, 'shipping');
  assert.equal(p1.refundedAmount, 33000);
  assert.equal((await stock()).on_hand, s0.on_hand + 6);
  assert.equal(fake.cancelCalls[0].amount, 33000);
  assert.equal(fake.cancelCalls[0].requester, 'ADMIN');

  const p2 = await refundOrder({ orderId: r.body.orderId, reason: '반품', requestedBy: 'admin', admin: { userId: admin } });
  assert.equal(p2.status, 'succeeded');
  assert.equal(p2.orderStatus, 'refunded');
  assert.equal(p2.refundedAmount, r.body.amounts.total);
  assert.equal((await stock()).on_hand, s0.on_hand + 36, '전액 환불 기본값: 남은 수량 전부 되돌림');
  const { data: log } = await sb.from('admin_audit_log').select('action, target_id, detail').eq('actor_user_id', admin).order('id');
  assert.equal(log.length, 2);
  assert.equal(log[0].action, 'order.refund');
  await assert.rejects(refundOrder({ orderId: r.body.orderId, reason: '또', requestedBy: 'admin', admin: { userId: admin } }), /환불할 수 없는/);

  // 관리자 API 는 2단계 인증(aal2) 없으면 403
  const api = await call('admin/orders/refund', { body: { orderId: r.body.orderId, reason: 'x' }, token: m.token });
  assert.equal(api.status, 403);
});

test('포트원 취소가 거절되면 환불 기록 안 됨, 응답이 불확실하면 재조회로 맞춤', async () => {
  const g = await guestOrder([{ sku: 'latz-6', qty: 1 }]);
  fakePaid(g.order.body.paymentId, 36000);
  await call('payments/complete', { body: { paymentId: g.order.body.paymentId, guestToken: g.accessToken } });
  const { ApiError } = await import('../../api/_lib/errors.js');

  fake.cancelBehavior = async () => { throw new ApiError(409, 'payment_state_conflict'); };
  const r1 = await call('orders/cancel', { body: { orderId: g.order.body.orderId, guestToken: g.accessToken } });
  assert.equal(r1.status, 409);
  const { data: o1 } = await sb.from('orders').select('status, refunded_amount').eq('id', g.order.body.orderId).single();
  assert.deepEqual(o1, { status: 'paid', refunded_amount: 0 });

  // 포트원은 취소했는데 응답이 끊김 → 재조회로 성공 반영
  fake.cancelBehavior = async (o) => {
    const p = fake.payments.get(o.paymentId);
    p.amount.cancelled = p.amount.total; p.status = 'CANCELLED';
    p.cancellations = [{ status: 'SUCCEEDED', id: 'pc-lost-' + Date.now(), totalAmount: p.amount.total, cancelledAt: new Date().toISOString() }];
    throw new ApiError(502, 'upstream_error');
  };
  const r2 = await call('orders/cancel', { body: { orderId: g.order.body.orderId, guestToken: g.accessToken } });
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  assert.equal(r2.body.order.status, 'cancelled');
  assert.equal(r2.body.order.amounts.refunded, 36000);
});

test('만료 작업: 30분 지난 결제 대기 주문 — 미결제면 만료, 결제돼 있으면 확정', async () => {
  process.env.CRON_SECRET = 'cron-test-secret';
  const a = await guestOrder([{ sku: 'latz-6', qty: 1 }]);
  const b = await guestOrder([{ sku: 'latz-12', qty: 1 }]);
  await sb.from('orders').update({ expires_at: new Date(Date.now() - 60000).toISOString() }).in('id', [a.order.body.orderId, b.order.body.orderId]);
  fakePaid(b.order.body.paymentId, 59800);   // b 는 사실 결제됨(웹훅 유실)
  assert.equal((await call('cron/expire-orders', { method: 'GET' })).status, 401, '크론 비밀 없으면 거부');
  const r = await call('cron/expire-orders', { method: 'GET', headers: { authorization: 'Bearer cron-test-secret', origin: '' } });
  assert.equal(r.status, 200);
  assert.deepEqual({ expired: r.body.expired, paid: r.body.paid }, { expired: 1, paid: 1 });
  const { data } = await sb.from('orders').select('id, status').in('id', [a.order.body.orderId, b.order.body.orderId]);
  assert.equal(data.find((x) => x.id === a.order.body.orderId).status, 'expired');
  assert.equal(data.find((x) => x.id === b.order.body.orderId).status, 'paid');
  assert.deepEqual(await stock(), { on_hand: 240 - 12, reserved: 0 });
});

test('주문 생성 입력 검사: 금액·상태 같은 칸은 받지 않음, 약관 버전 확인', async () => {
  const g = await guestOrder([{ sku: 'latz-6', qty: 1 }], { extra: { total: 100 } });
  assert.equal(g.order.status, 400, '모르는 칸(total) 거부');
  const bad = await call('orders/create', { body: { ...orderBody([{ sku: 'latz-6', qty: 1 }]), purchaseTerms: { agreed: true, version: 'old' } }, idem: secret() });
  assert.equal(bad.status, 409);
  const noIdem = await call('orders/create', { body: orderBody([{ sku: 'latz-6', qty: 1 }]) });
  assert.equal(noIdem.status, 400);
  const cross = await call('orders/create', { body: orderBody([{ sku: 'latz-6', qty: 1 }]), idem: secret(), headers: { origin: 'https://evil.example' } });
  assert.equal(cross.status, 403, '다른 사이트에서 온 요청 거부');
});

// 첫 주문 10% 할인은 261210부터 꺼져 있음 (coupons FIRST_ORDER 스위치). 다시 켤 때를 위해 규칙 시험은 켜고 돌린다
const firstOrderSwitch = (on) => sb.from('coupons').update({ is_active: on }).eq('code', 'FIRST_ORDER');

test('첫 주문 10% 할인 꺼짐(261210): 미리보기·주문에 할인 없음, 할인 예약도 안 만듦', async () => {
  await firstOrderSwitch(false);
  const pre = await call('orders/quote', { body: { items: [{ sku: 'latz-6', qty: 2 }] } });
  assert.deepEqual(pre.body.firstOrder, { rate: 0, eligible: false, discount: 0, active: false });
  const g = await guestOrder([{ sku: 'latz-6', qty: 2 }], { ci: 'CI-off-' + secret().slice(0, 12) });
  assert.equal(g.order.status, 200, JSON.stringify(g.order.body));
  assert.equal(g.order.body.amounts.discount, 0, '본인인증을 해도 할인 없음');
  assert.equal(g.order.body.amounts.discountKind, null);
  const { count } = await sb.from('first_order_claims').select('id', { count: 'exact', head: true }).eq('order_id', g.order.body.orderId);
  assert.equal(count, 0, '할인 예약 줄 없음');
});

test('가입 쿠폰 4장(261210, 261215): 3천/3만·5천/5만·1만/10만 첫 주문만 + 2천 상시, 주문당 1장, 30일', async () => {
  await firstOrderSwitch(false);
  const m = await makeMember({ adult: true });
  const { data: issues } = await sb.from('coupon_issues').select('id, expires_at, status, coupons(code, value, min_subtotal, first_order_only)').eq('user_id', m.userId);
  assert.deepEqual(issues.map((i) => i.coupons.code).sort(), ['BOX62_20000', 'SIGNUP_10000', 'SIGNUP_2000', 'SIGNUP_3000', 'SIGNUP_5000']);
  for (const i of issues) {
    const days = (new Date(i.expires_at) - Date.now()) / 864e5;
    const want = i.coupons.code === 'BOX62_20000' ? 365 : 30;   // 300: 6+2박스 쿠폰은 365일
    assert.ok(days > want - 0.1 && days <= want, `가입 후 ${want}일 (${i.coupons.code})`);
  }
  const id = (code) => issues.find((i) => i.coupons.code === code).id;
  // 6캔 2개 = 66,000 (로컬 DB 가격): 3천·5천은 됨, 1만은 최소 금액 미달
  const q = await call('orders/quote', { body: { items: [{ sku: 'latz-6', qty: 2 }] }, token: m.token });
  const usable = Object.fromEntries(q.body.coupons.map((c) => [c.id, [c.usable, c.discount, c.reason]]));
  assert.deepEqual(usable[id('SIGNUP_2000')], [true, 2000, null]);
  assert.deepEqual(usable[id('SIGNUP_3000')], [true, 3000, null]);
  assert.deepEqual(usable[id('SIGNUP_5000')], [true, 5000, null]);
  assert.deepEqual(usable[id('SIGNUP_10000')], [false, 0, 'coupon_min_subtotal']);
  // 5천 쿠폰으로 주문·결제
  const o = await call('orders/create', { body: { ...orderBody([{ sku: 'latz-6', qty: 2 }]), couponIssueId: id('SIGNUP_5000') }, idem: secret(), token: m.token });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  assert.deepEqual(o.body.amounts, { subtotal: 66000, discount: 5000, discountKind: 'coupon', shippingFee: 0, total: 61000 });
  fakePaid(o.body.paymentId, 61000);
  assert.equal((await call('payments/complete', { body: { paymentId: o.body.paymentId }, token: m.token })).body.status, 'paid');
  // 첫 주문이 끝났으므로 남은 두 장은 못 씀
  const q2 = await call('orders/quote', { body: { items: [{ sku: 'latz-24', qty: 2 }] }, token: m.token });   // 최소 금액은 모두 넘게
  const left = q2.body.coupons.filter((c) => c.id !== id('SIGNUP_5000') && c.id !== id('BOX62_20000') && c.id !== id('SIGNUP_2000'));
  assert.equal(left.length, 2);
  // 300: 6+2박스 쿠폰은 첫 주문 제한이 없지만 6+2박스(latz-48)에만 할인
  const box = q2.body.coupons.find((c) => c.id === id('BOX62_20000'));
  assert.deepEqual([box.usable, box.reason], [false, 'coupon_not_applicable'], '6+2 쿠폰은 3+1박스에 못 씀');
  for (const c of left) assert.deepEqual([c.usable, c.reason], [false, 'coupon_first_order_only'], '두 번째 주문부터 못 씀');
  // 330: 2천 쿠폰은 첫 주문 제한이 없어 두 번째 주문에도 씀
  const s2 = q2.body.coupons.find((c) => c.id === id('SIGNUP_2000'));
  assert.deepEqual([s2.usable, s2.discount], [true, 2000], '2천 쿠폰은 두 번째 주문에도 씀');
});

test('첫 주문 10% 할인(다시 켰을 때): 본인인증 CI 로 1인 1회 (비회원 여러 번·회원 가입 후에도 한 번), 부분 환불은 할인 안분', async (t) => {
  await firstOrderSwitch(true);
  t.after(() => firstOrderSwitch(false));
  const ci = 'CI-' + secret().slice(0, 20);
  // 인증 전 미리보기: 할인 여부 모름 / 인증 후 미리보기: 10%
  const pre = await call('orders/quote', { body: { items: [{ sku: 'latz-6', qty: 2 }] } });
  assert.deepEqual(pre.body.firstOrder, { rate: 10, eligible: null, discount: 0 });
  const g1 = await guestOrder([{ sku: 'latz-6', qty: 2 }], { ci });
  assert.equal(g1.order.status, 200, JSON.stringify(g1.order.body));
  assert.deepEqual(g1.order.body.amounts, { subtotal: 66000, discount: 6600, discountKind: 'first_order', shippingFee: 0, total: 59400 });
  const q = await call('orders/quote', { body: { items: [{ sku: 'latz-6', qty: 2 }], guest: { guestKey: g1.guestKey, identityVerificationId: g1.ivId } }, ip: g1.ip });
  assert.equal(q.body.total, 59400, '인증한 브라우저는 할인된 최종 금액을 미리 볼 수 있음');
  const { data: row } = await sb.from('identity_requests').select('ci_hash').eq('id', g1.ivId).single();
  assert.ok(row.ci_hash && !row.ci_hash.includes(ci), 'CI 는 원문이 아닌 해시로만 저장');

  fakePaid(g1.order.body.paymentId, 59400);
  const done = await call('payments/complete', { body: { paymentId: g1.order.body.paymentId, guestToken: g1.accessToken } });
  assert.equal(done.body.status, 'paid');
  assert.equal(done.body.order.amounts.discountKind, 'first_order');

  // 같은 사람이 다시 비회원으로 → 정가
  const g2 = await guestOrder([{ sku: 'latz-6', qty: 2 }], { ci });
  assert.equal(g2.order.body.amounts.total, 66000, '두 번째 비회원 주문은 할인 없음');
  // 같은 사람이 회원 가입 후 본인인증 → 할인 대상 아님
  const m = await makeMember();
  const s = await call('identity/start', { body: {}, token: m.token });
  fakeIdentity(s.body.identityVerificationId, '1990-01-01', 'VERIFIED', ci);
  assert.equal((await call('identity/confirm', { body: { identityVerificationId: s.body.identityVerificationId }, token: m.token })).body.verified, true);
  const mq = await call('orders/quote', { body: { items: [{ sku: 'latz-6', qty: 2 }] }, token: m.token });
  assert.equal(mq.body.firstOrder.eligible, false, '회원이 돼도 같은 CI 면 이미 받은 것');
  // 다른 사람은 받음
  const g3 = await guestOrder([{ sku: 'latz-24', qty: 1 }], { ci: ci + 'x' });
  assert.equal(g3.order.body.amounts.discount, 9900);   // 24캔 99,000 × 10%

  // 관리자 상품별 부분 환불: 6캔 1개 = 33,000 − 할인 몫 3,300 = 29,700
  const admin = (await makeMember()).userId;
  const r = await refundOrder({ orderId: g1.order.body.orderId, items: [{ sku: 'latz-6', qty: 1 }], reason: '1개 파손',
    requestedBy: 'admin', admin: { userId: admin }, restock: 'items' });
  assert.equal(r.status, 'succeeded');
  assert.equal(r.amount, 29700);
  assert.equal(fake.cancelCalls.at(-1).amount, 29700, '포트원에도 안분된 금액으로 취소');
  const r2 = await refundOrder({ orderId: g1.order.body.orderId, items: [{ sku: 'latz-6', qty: 1 }], reason: '나머지',
    requestedBy: 'admin', admin: { userId: admin } });
  assert.equal(r2.amount, 29700, '남은 상품 전부 = 남은 금액 전부');
  assert.equal(r2.orderStatus, 'cancelled');
});
