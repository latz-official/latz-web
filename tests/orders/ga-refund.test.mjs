// 261222 결제 취소 → GA4 refund (로컬 Supabase 전용, Google 로는 안 보냄)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { call, guestOrder, fakePaid, resetFake, closeAllPending, setStock } from './helpers.mjs';

const { ga, meta } = await import('../../api/_orders/deps.js');
const { sendRefundsToGa } = await import('../../api/_orders/ga.js');
const { refundOrder } = await import('../../api/_orders/refund.js');
meta.post = async () => ({ ok: true });
let sent = [];
const ok = async (b) => { sent.push(b); return { ok: true }; };
const mine = (no) => sent.map((b) => b.events[0]).filter((e) => e.params.transaction_id === no);

beforeEach(async () => { resetFake(); await closeAllPending(); await setStock(240); sent = []; ga.post = ok; process.env.GA4_API_SECRET = 'test'; });

async function paid() {
  const g = await guestOrder([{ sku: 'latz-24', qty: 1 }]);
  const o = g.order.body;
  fakePaid(o.paymentId, o.amounts.total);
  await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  return o;
}
const cancel = (o) => refundOrder({ orderId: o.orderId, reason: '시험', requestedBy: 'system' });

test('취소하면 바로 refund 한 번, 예약 작업이 또 돌아도 안 겹침', async () => {
  const o = await paid();
  assert.equal((await cancel(o)).status, 'succeeded');
  assert.equal(mine(o.orderNo).length, 1);
  assert.equal(mine(o.orderNo)[0].name, 'refund');
  assert.equal(mine(o.orderNo)[0].params.value, o.amounts.total);
  await sendRefundsToGa();
  assert.equal(mine(o.orderNo).length, 1);
});

test('GA 가 실패해도 취소는 성공하고, 다음 확인 때 다시 보냄', async () => {
  const o = await paid();
  ga.post = async () => ({ ok: false, status: 500 });
  assert.equal((await cancel(o)).status, 'succeeded');
  ga.post = ok;
  await sendRefundsToGa();
  assert.equal(mine(o.orderNo).length, 1);
});
