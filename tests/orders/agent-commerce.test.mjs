// 261217 에이전트 커머스: AI 에이전트 방문/주문 기록과 /products.json (로컬 Supabase 전용)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sb, call, guestOrder, setStock } from './helpers.mjs';

const CHATGPT = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot';

test('방문 기록: AI 에이전트는 로봇 이름이 있어도 남고 agent 칸에 이름이 적힘. 브라우저가 agent 를 보내면 거부', async () => {
  const vid = randomUUID();
  const r = await call('track', { body: { vid, path: '/shop/latz/' }, headers: { 'user-agent': 'Mozilla/5.0 (compatible; OAI-SearchBot/1.0)' } });
  assert.equal(r.status, 204);
  const { data } = await sb.from('site_pageviews').select('path,agent').eq('visitor_id', vid);
  assert.deepEqual(data, [{ path: '/shop/latz/', agent: 'oai-searchbot' }]);
  const forged = await call('track', { body: { vid, path: '/', agent: 'chatgpt-user' } });
  assert.equal(forged.status, 400, 'agent 는 서버만 붙인다');
  const human = randomUUID();
  await call('track', { body: { vid: human, path: '/' }, headers: { 'user-agent': 'Mozilla/5.0 Chrome/131.0' } });
  const { data: h } = await sb.from('site_pageviews').select('agent').eq('visitor_id', human);
  assert.deepEqual(h, [{ agent: null }]);
});

test('주문: AI 에이전트가 낸 주문은 order_attribution.agent 에 이름이 남고, 금액은 사람 주문과 같음', async () => {
  await setStock(1000);
  const vid = randomUUID();
  const a = await guestOrder([{ sku: 'latz-12', qty: 1 }], { extra: { visitorId: vid }, headers: { 'user-agent': CHATGPT } });
  assert.equal(a.order.status, 200, JSON.stringify(a.order.body));
  const { data } = await sb.from('order_attribution').select('agent,visitor_id').eq('order_id', a.order.body.orderId).single();
  assert.deepEqual(data, { agent: 'chatgpt-user', visitor_id: vid });
  const h = await guestOrder([{ sku: 'latz-12', qty: 1 }]);
  assert.equal(h.order.status, 200);
  assert.deepEqual(a.order.body.amounts, h.order.body.amounts, '에이전트라고 금액이 달라지지 않음');
  // 유입 기록 없이 에이전트만 알아본 주문도 남음
  const b = await guestOrder([{ sku: 'latz-6', qty: 1 }], { headers: { 'user-agent': CHATGPT } });
  const { data: bb } = await sb.from('order_attribution').select('agent,visitor_id').eq('order_id', b.order.body.orderId).single();
  assert.deepEqual(bb, { agent: 'chatgpt-user', visitor_id: null });
});

test('/products.json: 누구에게나 같은 가격, DB 가격과 같음, 에이전트 방문은 기록', async () => {
  await setStock(1000);
  const ua = 'Mozilla/5.0 (compatible; Claude-User/1.0)';
  const ip = `10.217.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const agent = await call('catalog', { method: 'GET', headers: { origin: '', 'user-agent': ua }, ip });
  const human = await call('catalog', { method: 'GET', headers: { 'user-agent': 'Mozilla/5.0 Chrome/131.0' } });
  assert.equal(agent.status, 200);
  assert.deepEqual(agent.body.offers.map((o) => [o.sku, o.price, o.cartUrl]), human.body.offers.map((o) => [o.sku, o.price, o.cartUrl]), '클로킹 없음');
  const { data: prods } = await sb.from('products').select('sku,price').eq('is_active', true);
  const db = Object.fromEntries(prods.map((p) => [p.sku, p.price]));
  for (const o of agent.body.offers) assert.ok(o.sku in db, o.sku);
  assert.ok(agent.body.stockCheckedAt, '재고를 DB 에서 붙임');
  const { data: pv } = await sb.from('site_pageviews').select('path,agent').eq('agent', 'claude-user').eq('path', '/products.json')
    .gte('viewed_at', new Date(Date.now() - 60000).toISOString());
  assert.ok(pv.length >= 1, '에이전트가 읽은 기록');
});
