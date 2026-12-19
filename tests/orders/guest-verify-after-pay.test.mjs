// 261219 비회원 결제 → 본인인증 → 발송 (로컬 Supabase 전용, 포트원은 가짜)
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { sb, fake, resetFake, fakePaid, fakeIdentity, call, secret, newIp, setStock, stock, closeAllPending, makeMember, orderBody, pinFixturePrices } from './helpers.mjs';
import { setShipping } from '../../api/_orders/shipping.js';

let restorePrices;
before(async () => { restorePrices = await pinFixturePrices(); await sb.from('rate_limit_hits').delete().neq('key', ''); });
after(async () => { if (restorePrices) await restorePrices(); });
beforeEach(async () => { resetFake(); await closeAllPending(); await setStock(240); delete process.env.GUEST_VERIFY_AFTER_PAY; });
const firstOrderSwitch = (on) => sb.from('coupons').update({ is_active: on }).eq('code', 'FIRST_ORDER');

/** 인증 없이 주문 → 결제 확정까지. 반환 { o, accessToken, ip } */
async function paidWithoutIv(items) {
  const accessToken = secret(), ip = newIp();
  const r = await call('orders/create', { body: orderBody(items, { guest: { accessToken, guestKey: secret() } }), idem: secret(), ip });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const o = r.body;
  fakePaid(o.paymentId, o.amounts.total);
  const done = await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: accessToken } });
  assert.equal(done.body.status, 'paid');
  return { o, done: done.body, accessToken, ip };
}
/** 결제 뒤 본인인증 (가짜 포트원) */
async function verify({ o, accessToken, ip }, birth, { ci = null, auth } = {}) {
  const guestKey = secret();
  const s = await call('identity/start', { body: { guestKey }, ip });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  fakeIdentity(s.body.identityVerificationId, birth, 'VERIFIED', ci);
  return call('orders/verify-adult', { body: { orderNo: o.orderNo, ...(auth || { guestToken: accessToken }), identityVerificationId: s.body.identityVerificationId, guestKey }, ip });
}

test('인증 없이 주문·결제 → 본인인증 대기(24시간 기한), 출고 막힘 → 인증하면 출고 가능', async () => {
  const p = await paidWithoutIv([{ sku: 'latz-24', qty: 1 }]);
  assert.equal(p.done.order.statusLabel, '본인인증 대기');
  assert.ok(p.done.order.adult && p.done.order.adult.required);
  const due = new Date(p.done.order.adult.dueAt).getTime();
  assert.ok(Math.abs(due - (Date.now() + 24 * 3600e3)) < 120e3, '기한 = 결제 + 24시간');

  const admin = { userId: (await makeMember()).userId, email: 'admin@test.local' };
  await assert.rejects(setShipping({ orderId: p.o.orderId, action: 'preparing', admin }), (e) => e.code === 'adult_unverified');
  const { error } = await sb.from('orders').update({ status: 'preparing' }).eq('id', p.o.orderId);
  assert.ok(error && /adult_unverified/.test(error.message), 'DB 트리거도 막음');

  const v = await verify(p, '1990-01-01');
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.deepEqual({ verified: v.body.result.verified, adult: v.body.result.adult }, { verified: true, adult: true });
  assert.equal(v.body.order.adult, null);
  assert.equal(v.body.order.statusLabel, '결제 완료');
  const prep = await setShipping({ orderId: p.o.orderId, action: 'preparing', admin });
  assert.equal(prep.status, 'preparing');

  const again = await verify(p, '1990-01-01');
  assert.equal(again.body.result.already, true, '두 번째는 이미 인증');
});

test('만 19세 미만으로 인증되면 즉시 전액 취소·재고 복구', async () => {
  const p = await paidWithoutIv([{ sku: 'latz-6', qty: 1 }]);
  const kid = new Date(); kid.setFullYear(kid.getFullYear() - 17);
  const v = await verify(p, kid.toISOString().slice(0, 10));
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.deepEqual({ adult: v.body.result.adult, reason: v.body.result.reason, cancelled: v.body.result.cancelled }, { adult: false, reason: 'under_19', cancelled: 'succeeded' });
  assert.equal(v.body.order.status, 'cancelled');
  assert.equal(fake.cancelCalls.length, 1);
  assert.equal(fake.cancelCalls[0].requester, 'ADMIN');
  assert.deepEqual(await stock(), { on_hand: 240, reserved: 0 });
});

test('24시간 안에 인증 안 하면 예약 작업이 전액 취소', async () => {
  process.env.CRON_SECRET = 'cron-test-secret';
  const p = await paidWithoutIv([{ sku: 'latz-12', qty: 1 }]);
  const keep = await paidWithoutIv([{ sku: 'latz-6', qty: 1 }]);
  await sb.from('orders').update({ adult_due_at: new Date(Date.now() - 60000).toISOString() }).eq('id', p.o.orderId);
  const r = await call('cron/expire-orders', { method: 'GET', headers: { authorization: 'Bearer cron-test-secret', origin: '' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.unverified, 1);
  const { data } = await sb.from('orders').select('id, status, cancel_reason').in('id', [p.o.orderId, keep.o.orderId]);
  const a = data.find((x) => x.id === p.o.orderId), b = data.find((x) => x.id === keep.o.orderId);
  assert.equal(a.status, 'cancelled');
  assert.equal(b.status, 'paid', '기한 안 지난 주문은 그대로');
  assert.deepEqual(await stock(), { on_hand: 240 - 6, reserved: 0 });
});

test('전화번호로 조회한 사람도 인증 가능, 남의 주문·남의 인증 키는 안 됨', async () => {
  const p = await paidWithoutIv([{ sku: 'latz-6', qty: 1 }]);
  const wrong = await verify(p, '1990-01-01', { auth: { phone: '01099998888' } });
  assert.equal(wrong.status, 404);
  // 다른 브라우저 키로 만든 인증 ID
  const s = await call('identity/start', { body: { guestKey: secret() }, ip: p.ip });
  fakeIdentity(s.body.identityVerificationId, '1990-01-01');
  const stolen = await call('orders/verify-adult', { body: { orderNo: p.o.orderNo, guestToken: p.accessToken, identityVerificationId: s.body.identityVerificationId, guestKey: secret() }, ip: p.ip });
  assert.equal(stolen.status, 404, JSON.stringify(stolen.body));
  const ok = await verify(p, '1990-01-01', { auth: { phone: '01012345678' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.result.adult, true);
});

test('첫 주문 할인(켜져 있을 때): 정가 결제 → 인증으로 첫 주문 확인되면 10% 부분 환불, 같은 사람 두 번째는 없음', async (t) => {
  await firstOrderSwitch(true);
  t.after(() => firstOrderSwitch(false));
  const ci = 'CI-ap-' + secret().slice(0, 16);
  const p = await paidWithoutIv([{ sku: 'latz-6', qty: 2 }]);
  assert.equal(p.o.amounts.total, 66000, '결제 전에는 정가');
  const v = await verify(p, '1990-01-01', { ci });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.equal(v.body.result.firstOrderRefund, 6600);
  assert.equal(v.body.result.refund, 'succeeded');
  assert.equal(v.body.order.amounts.refunded, 6600);
  assert.equal(v.body.order.status, 'paid', '부분 환불이라 주문은 그대로 출고 대기');
  assert.deepEqual(fake.cancelCalls.map((c) => c.amount), [6600]);

  const p2 = await paidWithoutIv([{ sku: 'latz-6', qty: 2 }]);
  const v2 = await verify(p2, '1990-01-01', { ci });
  assert.equal(v2.body.result.firstOrderRefund, 0, '같은 사람 두 번째 주문은 환불 없음');
});

test('스위치를 끄면(GUEST_VERIFY_AFTER_PAY=0) 예전처럼 인증 없는 비회원 주문 거부', async () => {
  process.env.GUEST_VERIFY_AFTER_PAY = '0';
  const r = await call('orders/create', { body: orderBody([{ sku: 'latz-6', qty: 1 }], { guest: { accessToken: secret(), guestKey: secret() } }), idem: secret() });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'needs_adult_verification');
});

test('스위치: 기본 켜짐(운영 포함), GUEST_VERIFY_AFTER_PAY=0 이면 꺼짐', async () => {
  const { guestVerifyAfterPay } = await import('../../api/_lib/policy.js');
  const saved = process.env.VERCEL_ENV;
  try {
    process.env.VERCEL_ENV = 'production';
    assert.equal(guestVerifyAfterPay(), true);
    process.env.GUEST_VERIFY_AFTER_PAY = '0';
    assert.equal(guestVerifyAfterPay(), false);
  } finally { delete process.env.GUEST_VERIFY_AFTER_PAY; if (saved === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = saved; }
});

test('성인 인증 없는 회원: 인증 없이 주문·결제 → 결제 뒤 인증 → 1년 인증 기록, 다음 주문은 바로', async () => {
  const m = await makeMember({ adult: false });
  const r = await call('orders/create', { body: orderBody([{ sku: 'latz-6', qty: 1 }]), token: m.token, idem: secret() });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  fakePaid(r.body.paymentId, r.body.amounts.total);
  const done = await call('payments/complete', { body: { paymentId: r.body.paymentId }, token: m.token });
  assert.equal(done.body.status, 'paid');
  assert.ok(done.body.order.adult && done.body.order.adult.required, '회원도 본인인증 대기');

  // 다른 사람(비로그인)은 회원 주문 인증 불가
  const s0 = await call('identity/start', { body: { guestKey: secret() } });
  fakeIdentity(s0.body.identityVerificationId, '1990-01-01');
  const no = await call('orders/verify-adult', { body: { orderNo: r.body.orderNo, phone: '01012345678', identityVerificationId: s0.body.identityVerificationId, guestKey: secret() } });
  assert.equal(no.status, 404);

  const s = await call('identity/start', { body: {}, token: m.token });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  fakeIdentity(s.body.identityVerificationId, '1990-01-01', 'VERIFIED', 'CI-m-' + secret().slice(0, 10));
  const v = await call('orders/verify-adult', { body: { orderNo: r.body.orderNo, identityVerificationId: s.body.identityVerificationId }, token: m.token });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.equal(v.body.result.adult, true);
  assert.equal(v.body.order.adult, null);
  const { data: av } = await sb.from('adult_verifications').select('valid_until').eq('user_id', m.userId).single();
  assert.ok(new Date(av.valid_until) > new Date(Date.now() + 360 * 864e5), '1년 인증 기록');

  const r2 = await call('orders/create', { body: orderBody([{ sku: 'latz-6', qty: 1 }]), token: m.token, idem: secret() });
  fakePaid(r2.body.paymentId, r2.body.amounts.total);
  const d2 = await call('payments/complete', { body: { paymentId: r2.body.paymentId }, token: m.token });
  assert.equal(d2.body.order.adult, null, '두 번째 주문은 인증 대기 없음');
});

test('미성년 회원: 결제 뒤 인증에서 만 19세 미만 → 즉시 전액 취소, 인증 기록 안 남김', async () => {
  const m = await makeMember({ adult: false });
  const r = await call('orders/create', { body: orderBody([{ sku: 'latz-6', qty: 1 }]), token: m.token, idem: secret() });
  fakePaid(r.body.paymentId, r.body.amounts.total);
  await call('payments/complete', { body: { paymentId: r.body.paymentId }, token: m.token });
  const s = await call('identity/start', { body: {}, token: m.token });
  const kid = new Date(); kid.setFullYear(kid.getFullYear() - 16);
  fakeIdentity(s.body.identityVerificationId, kid.toISOString().slice(0, 10));
  const v = await call('orders/verify-adult', { body: { orderNo: r.body.orderNo, identityVerificationId: s.body.identityVerificationId }, token: m.token });
  assert.equal(v.body.result.adult, false);
  assert.equal(v.body.order.status, 'cancelled');
  const { count } = await sb.from('adult_verifications').select('user_id', { count: 'exact', head: true }).eq('user_id', m.userId);
  assert.equal(count, 0);
});
