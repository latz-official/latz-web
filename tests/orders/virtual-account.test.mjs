// 가상계좌(무통장입금) 시험: 계좌 발급 → 입금 기한까지 주문·재고 유지 → 입금(웹훅)으로 확정 / 입금 전 취소 / 기한 지나면 만료
// 가상계좌 결제는 환불에 고객 계좌가 필요해 버튼 취소 대신 문의로 보낸다
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { sb, fake, resetFake, fakePaid, call, signWebhook, setStock, stock, closeAllPending, guestOrder } from './helpers.mjs';
import { pinFixturePrices } from './helpers.mjs';
let restorePrices;
before(async () => { restorePrices = await pinFixturePrices(); });
after(async () => { if (restorePrices) await restorePrices(); });

before(async () => { await closeAllPending(); await sb.from('rate_limit_hits').delete().neq('key', ''); });
beforeEach(async () => { resetFake(); await closeAllPending(); await setStock(240); process.env.CRON_SECRET = 'cron-test-secret'; });

const VA = (due) => ({ type: 'PaymentMethodVirtualAccount', bank: 'SHINHAN', accountNumber: '56211234567890', remitteeName: '주식회사 논알콜앤칠', expiredAt: due });

/** 포트원에서 가상계좌가 발급된 것처럼 */
function fakeIssued(paymentId, total, due) {
  fake.payments.set(paymentId, {
    status: 'VIRTUAL_ACCOUNT_ISSUED', id: paymentId, storeId: 'store-test', currency: 'KRW',
    amount: { total, paid: 0, cancelled: 0 }, method: VA(due), channel: { pgProvider: 'INICIS_V2' }, cancellations: [],
  });
}
async function expiresAt(orderId) {
  const { data } = await sb.from('orders').select('expires_at, status').eq('id', orderId).single();
  return data;
}
async function webhookPaid(paymentId) {
  const raw = JSON.stringify({ type: 'Transaction.Paid', timestamp: new Date().toISOString(), data: { paymentId, storeId: 'store-test' } });
  return call('portone/webhook', { raw, headers: { ...signWebhook(raw), origin: '' } });
}

test('가상계좌: 발급 → 입금 안내·기한 연장(재고 유지, 만료 작업이 안 닫음) → 조회에 계좌 → 입금 웹훅으로 확정 → 버튼 취소는 문의로', async () => {
  const g = await guestOrder([{ sku: 'latz-12', qty: 1 }]);
  assert.equal(g.order.status, 200, JSON.stringify(g.order.body));
  const o = g.order.body;
  const due = new Date(Date.now() + 24 * 3600e3).toISOString();
  fakeIssued(o.paymentId, o.amounts.total, due);

  const done = await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.status, 'awaiting_deposit');
  assert.deepEqual(done.body.virtualAccount, { bank: '신한은행', accountNumber: '56211234567890', holder: '주식회사 논알콜앤칠', dueAt: due, amount: o.amounts.total });
  assert.equal(done.body.order.status, 'pending_payment');
  const e1 = await expiresAt(o.orderId);
  assert.ok(new Date(e1.expires_at) > new Date(due), '입금 기한 + 여유까지 주문 열어 둠');
  assert.ok(new Date(e1.expires_at) - new Date(due) <= 16 * 60e3);
  assert.deepEqual(await stock(), { on_hand: 240, reserved: 12 }, '입금 전: 12캔 예약 유지');

  // 같은 확인을 또 해도(웹훅·완료 화면 둘 다) 기한은 그대로
  await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  assert.equal((await expiresAt(o.orderId)).expires_at, e1.expires_at);

  // 만료 작업이 돌아도 기한 전이라 그대로
  const cron = await call('cron/expire-orders', { method: 'GET', headers: { authorization: 'Bearer cron-test-secret', origin: '' } });
  assert.equal(cron.status, 200);
  assert.equal((await expiresAt(o.orderId)).status, 'pending_payment');

  // 주문 조회(전화번호)에서 입금할 계좌 다시 보기
  const look = await call('orders/lookup', { body: { orderNo: o.orderNo, phone: '01012345678' } });
  assert.equal(look.status, 200);
  assert.equal(look.body.order.deposit.accountNumber, '56211234567890');

  // 입금 → 포트원이 결제 완료 웹훅
  fakePaid(o.paymentId, o.amounts.total, { method: VA(due) });
  const wh = await webhookPaid(o.paymentId);
  assert.equal(wh.status, 200, JSON.stringify(wh.body));
  const paid = await call('orders/lookup', { body: { orderNo: o.orderNo, guestToken: g.accessToken } });
  assert.equal(paid.body.order.status, 'paid');
  assert.equal(paid.body.order.payment.method, 'virtual_account');
  assert.equal(paid.body.order.deposit, null, '결제 끝난 주문엔 입금 안내 없음');
  assert.equal(paid.body.order.cancellable, false, '가상계좌 결제는 버튼 취소 대신 문의');
  assert.deepEqual(await stock(), { on_hand: 228, reserved: 0 });

  const c = await call('orders/cancel', { body: { orderNo: o.orderNo, guestToken: g.accessToken } });
  assert.equal(c.status, 409);
  assert.equal(c.body.error.code, 'cancel_needs_refund_account');
  assert.equal(fake.cancelCalls.length, 0, '포트원 취소 안 부름');
});

test('가상계좌: 입금 전 고객 취소 → 포트원에서 계좌 발급 취소, 주문 닫고 재고 풂', async () => {
  const g = await guestOrder([{ sku: 'latz-6', qty: 2 }]);
  const o = g.order.body;
  fakeIssued(o.paymentId, o.amounts.total, new Date(Date.now() + 24 * 3600e3).toISOString());
  await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  fake.cancelBehavior = (x) => { const p = fake.payments.get(x.paymentId); p.status = 'CANCELLED'; return { cancellation: { status: 'SUCCEEDED', id: 'pc-va' } }; };

  const c = await call('orders/cancel', { body: { orderNo: o.orderNo, guestToken: g.accessToken } });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal(c.body.order.status, 'cancelled');
  assert.equal(fake.cancelCalls.length, 1);
  assert.equal(fake.cancelCalls[0].paymentId, o.paymentId);
  assert.deepEqual(await stock(), { on_hand: 240, reserved: 0 });
});

test('가상계좌: 기한이 너무 길면 72시간으로 자름, 기한 지나도 입금 없으면 만료', async () => {
  const g = await guestOrder([{ sku: 'latz-6', qty: 1 }]);
  const o = g.order.body;
  fakeIssued(o.paymentId, o.amounts.total, new Date(Date.now() + 30 * 24 * 3600e3).toISOString());
  const done = await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  assert.equal(done.body.status, 'awaiting_deposit');
  const e = await expiresAt(o.orderId);
  assert.ok(new Date(e.expires_at) - Date.now() <= (72 * 60 + 16) * 60e3, '최대 72시간 + 여유');

  // 기한이 지남: 포트원 쪽 입금 기한도 과거 → 다시 확인해도 기한을 늘리지 않음
  const past = new Date(Date.now() - 60000).toISOString();
  fake.payments.get(o.paymentId).method.expiredAt = past;
  await sb.from('orders').update({ expires_at: past }).eq('id', o.orderId);
  const cron = await call('cron/expire-orders', { method: 'GET', headers: { authorization: 'Bearer cron-test-secret', origin: '' } });
  assert.equal(cron.body.expired, 1, JSON.stringify(cron.body));
  assert.equal((await expiresAt(o.orderId)).status, 'expired');
  assert.deepEqual(await stock(), { on_hand: 240, reserved: 0 });
});
