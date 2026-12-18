// 261218 결제 확정 → Meta 전환 API '구매' 한 번 (로컬 Supabase 전용, Meta 로는 실제로 안 보냄)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { sb, call, guestOrder, fakePaid, resetFake, closeAllPending, setStock, secret, signWebhook } from './helpers.mjs';

const { meta } = await import('../../api/_orders/deps.js');
const sent = [];
meta.post = async (args) => { sent.push(args); return { ok: true, status: 200, received: args.events.length }; };

beforeEach(async () => { resetFake(); await closeAllPending(); await setStock(240); sent.length = 0; process.env.META_CAPI_TOKEN = 'test-token'; delete process.env.META_TEST_EVENT_CODE; });

const FBP = 'fb.1.1797581400000.1234567890', FBC = 'fb.1.1797581400000.IwAR-click';

test('결제 확정 때 구매 1번: event_id = 주문번호, 쿠키·금액 포함, 완료 화면 다시 와도 또 안 보냄', async () => {
  const g = await guestOrder([{ sku: 'latz-24', qty: 1 }], { extra: { meta: { fbp: FBP, fbc: FBC } } });
  assert.equal(g.order.status, 200, JSON.stringify(g.order.body));
  const o = g.order.body;
  const { data: sig } = await sb.from('order_ad_signals').select('fbp, fbc, capi_sent_at').eq('order_id', o.orderId).single();
  assert.deepEqual(sig, { fbp: FBP, fbc: FBC, capi_sent_at: null });

  fakePaid(o.paymentId, o.amounts.total);
  const done = await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  assert.equal(done.body.status, 'paid');
  assert.equal(sent.length, 1);
  const e = sent[0].events[0];
  assert.equal(sent[0].pixelId, '3466746696861181');
  assert.equal(sent[0].token, 'test-token');
  assert.equal(e.event_name, 'Purchase');
  assert.equal(e.event_id, o.orderNo);
  assert.equal(e.custom_data.value, o.amounts.total);
  assert.equal(e.user_data.fbp, FBP);
  assert.equal(e.user_data.fbc, FBC);
  assert.ok(e.user_data.ph && e.user_data.ph[0].length === 64, '전화번호는 해시');

  await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  assert.equal(sent.length, 1, '두 번째 확인에서는 안 보냄');
});

test('완료 화면 없이 웹훅으로만 확정돼도 구매를 보냄 (모바일 앱 결제에서 안 돌아온 경우)', async () => {
  const g = await guestOrder([{ sku: 'latz-6', qty: 1 }]);
  const o = g.order.body;
  fakePaid(o.paymentId, o.amounts.total);
  const body = JSON.stringify({ type: 'Transaction.Paid', timestamp: new Date().toISOString(), data: { paymentId: o.paymentId, storeId: 'store-test' } });
  const wh = await call('portone/webhook', { raw: body, headers: { 'content-type': 'application/json', ...signWebhook(body) } });
  assert.ok(wh.status < 300, JSON.stringify(wh.body));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].events[0].event_id, o.orderNo);
  assert.equal(sent[0].events[0].user_data.fbp, undefined, '쿠키 없던 주문');
});

test('Meta 가 실패하면 차지를 풀어서 다음 확인 때 다시 보냄. 토큰 없으면 아무것도 안 함', async () => {
  const g = await guestOrder([{ sku: 'latz-6', qty: 1 }]);
  const o = g.order.body;
  fakePaid(o.paymentId, o.amounts.total);
  const good = meta.post;
  meta.post = async () => ({ ok: false, status: 400, error: { code: 190 } });
  await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  meta.post = good;
  const { data: s1 } = await sb.from('order_ad_signals').select('capi_sent_at').eq('order_id', o.orderId).single();
  assert.equal(s1.capi_sent_at, null);
  await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  assert.equal(sent.length, 1, '두 번째에 성공');

  delete process.env.META_CAPI_TOKEN;
  const g2 = await guestOrder([{ sku: 'latz-6', qty: 1 }]);
  fakePaid(g2.order.body.paymentId, g2.order.body.amounts.total);
  const d2 = await call('payments/complete', { body: { paymentId: g2.order.body.paymentId, guestToken: g2.accessToken } });
  assert.equal(d2.body.status, 'paid', '토큰 없어도 결제 확정은 그대로');
  assert.equal(sent.length, 1);
});

test('이상한 쿠키 값은 저장하지 않고 주문은 정상', async () => {
  const g = await guestOrder([{ sku: 'latz-6', qty: 1 }], { extra: { meta: { fbp: '<script>', fbc: 123 } } });
  assert.equal(g.order.status, 200);
  const { data } = await sb.from('order_ad_signals').select('fbp, fbc').eq('order_id', g.order.body.orderId).single();
  assert.deepEqual(data, { fbp: null, fbc: null });
  void secret;
});
