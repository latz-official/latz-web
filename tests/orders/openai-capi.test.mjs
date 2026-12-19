// 261219 결제 확정 → OpenAI 전환 API order_created 한 번 (로컬 Supabase 전용, OpenAI 로는 실제로 안 보냄)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { sb, call, guestOrder, fakePaid, resetFake, closeAllPending, setStock, signWebhook } from './helpers.mjs';

const { meta, openaiAds } = await import('../../api/_orders/deps.js');
const sent = [], metaSent = [];
openaiAds.post = async (args) => { sent.push(args); return { ok: true, status: 200 }; };
meta.post = async (args) => { metaSent.push(args); return { ok: true, status: 200, received: 1 }; };

beforeEach(async () => {
  resetFake(); await closeAllPending(); await setStock(240); sent.length = 0; metaSent.length = 0;
  process.env.OPENAI_ADS_CAPI_KEY = 'test-key'; process.env.META_CAPI_TOKEN = 'test-token'; delete process.env.OPENAI_ADS_VALIDATE_ONLY;
});

test('결제 확정 때 order_created 1번: id = 주문번호, 쿠키·금액 포함, Meta 도 같이 1번, 다시 와도 또 안 보냄', async () => {
  const g = await guestOrder([{ sku: 'latz-24', qty: 1 }], { extra: { oai: { oppref: 'opp_click_1', obref: 'ob_1' } } });
  assert.equal(g.order.status, 200, JSON.stringify(g.order.body));
  const o = g.order.body;
  const { data: sig } = await sb.from('order_ad_signals').select('oai_oppref, oai_obref, oai_capi_sent_at').eq('order_id', o.orderId).single();
  assert.deepEqual(sig, { oai_oppref: 'opp_click_1', oai_obref: 'ob_1', oai_capi_sent_at: null });

  fakePaid(o.paymentId, o.amounts.total);
  const done = await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  assert.equal(done.body.status, 'paid');
  assert.equal(sent.length, 1);
  assert.equal(metaSent.length, 1);
  const e = sent[0].events[0];
  assert.equal(sent[0].pixelId, '8MicQEkbTvALDaYT4dra3V');
  assert.equal(sent[0].key, 'test-key');
  assert.equal(e.type, 'order_created');
  assert.equal(e.id, o.orderNo);
  assert.equal(e.data.amount, o.amounts.total);
  assert.equal(e.oppref, 'opp_click_1');
  assert.equal(e.user.obref, 'ob_1');

  await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  assert.equal(sent.length, 1, '두 번째 확인에서는 안 보냄');
  assert.equal(metaSent.length, 1);
});

test('웹훅으로만 확정돼도 보냄, 신호 줄이 없던 주문도 (Meta 가 먼저 줄을 만들어도) 한 번씩', async () => {
  const g = await guestOrder([{ sku: 'latz-6', qty: 1 }]);
  const o = g.order.body;
  await sb.from('order_ad_signals').delete().eq('order_id', o.orderId);
  fakePaid(o.paymentId, o.amounts.total);
  const body = JSON.stringify({ type: 'Transaction.Paid', timestamp: new Date().toISOString(), data: { paymentId: o.paymentId, storeId: 'store-test' } });
  const wh = await call('portone/webhook', { raw: body, headers: { 'content-type': 'application/json', ...signWebhook(body) } });
  assert.ok(wh.status < 300, JSON.stringify(wh.body));
  assert.equal(sent.length, 1);
  assert.equal(metaSent.length, 1);
  assert.equal(sent[0].events[0].id, o.orderNo);
  assert.equal(sent[0].events[0].oppref, undefined);
});

test('OpenAI 가 실패하면 차지를 풀어 다음 확인 때 다시 보냄. 키 없으면 아무것도 안 하고 결제는 그대로', async () => {
  const g = await guestOrder([{ sku: 'latz-6', qty: 1 }]);
  const o = g.order.body;
  fakePaid(o.paymentId, o.amounts.total);
  const good = openaiAds.post;
  openaiAds.post = async () => ({ ok: false, status: 401, error: 'bad key' });
  await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  openaiAds.post = good;
  const { data: s1 } = await sb.from('order_ad_signals').select('oai_capi_sent_at, capi_sent_at').eq('order_id', o.orderId).single();
  assert.equal(s1.oai_capi_sent_at, null);
  assert.ok(s1.capi_sent_at, 'Meta 는 따로 성공');
  await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  assert.equal(sent.length, 1, '두 번째에 성공');
  assert.equal(metaSent.length, 1, 'Meta 는 다시 안 보냄');

  delete process.env.OPENAI_ADS_CAPI_KEY;
  const g2 = await guestOrder([{ sku: 'latz-6', qty: 1 }]);
  fakePaid(g2.order.body.paymentId, g2.order.body.amounts.total);
  const d2 = await call('payments/complete', { body: { paymentId: g2.order.body.paymentId, guestToken: g2.accessToken } });
  assert.equal(d2.body.status, 'paid');
  assert.equal(sent.length, 1);
});

test('이상한 쿠키 값은 저장하지 않고 주문은 정상', async () => {
  const g = await guestOrder([{ sku: 'latz-6', qty: 1 }], { extra: { oai: { oppref: 'a b <x>', obref: 5 } } });
  assert.equal(g.order.status, 200);
  const { data } = await sb.from('order_ad_signals').select('oai_oppref, oai_obref').eq('order_id', g.order.body.orderId).single();
  assert.deepEqual(data, { oai_oppref: null, oai_obref: null });
});
