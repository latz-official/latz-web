// 261215 방문 기록(/api/track) + 비회원·회원 주문 유입 경로 + 가입 연결 (로컬 Supabase 전용)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sb, call, makeMember, guestOrder, orderBody, secret, setStock, POLICY_VERSIONS } from './helpers.mjs';

const t0 = Date.now() - 2 * 864e5;
const journey = [
  { at: t0, utm_source: 'instagram', utm_medium: 'paid', utm_campaign: '2612', pages: [{ p: '/', t: t0 }, { p: '/shop/latz/?n=24', t: t0 + 60000 }] },
  { at: Date.now(), ref_host: 'm.search.naver.com', pages: [{ p: '/checkout/', t: Date.now() }] },
];

test('방문 기록: 맞는 값은 남고, 봇과 틀린 값은 안 남음 (응답은 204 또는 400)', async () => {
  const vid = randomUUID(), sid = randomUUID();
  const ok = await call('track', { body: { vid, sid, path: '/', utm_source: 'instagram', device: 'mobile' } });
  assert.equal(ok.status, 204);
  const bot = await call('track', { body: { vid, sid, path: '/faq/' }, headers: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' } });
  assert.equal(bot.status, 204);
  const bad = await call('track', { body: { vid: 'x', path: '/' } });
  assert.equal(bad.status, 400);
  const extra = await call('track', { body: { vid, path: '/', email: 'a@b.c' } });
  assert.equal(extra.status, 400, '모르는 칸(이메일 등)은 거부');
  const cross = await call('track', { body: { vid, path: '/' }, headers: { origin: 'https://evil.example' } });
  assert.equal(cross.status, 403, '다른 사이트에서 부르면 거부');
  const { data } = await sb.from('site_pageviews').select('path,utm_source,device').eq('visitor_id', vid);
  assert.deepEqual(data, [{ path: '/', utm_source: 'instagram', device: 'mobile' }]);
});

test('비회원 주문: 방문자 번호 + 첫 방문 + 주문 전 방문 기록이 주문에 남음', async () => {
  await setStock(1000);
  const vid = randomUUID();
  const g = await guestOrder([{ sku: 'latz-12', qty: 1 }], {
    extra: { visitorId: vid, attribution: { landing: '/', utm_source: 'instagram', utm_medium: 'paid', at: String(t0) }, journey },
  });
  assert.equal(g.order.status, 200, JSON.stringify(g.order.body));
  const { data: a } = await sb.from('order_attribution').select('visitor_id,landing_path,utm_source,journey').eq('order_id', g.order.body.orderId).single();
  assert.equal(a.visitor_id, vid);
  assert.equal(a.utm_source, 'instagram');
  assert.equal(a.journey.length, 2);
  const { data: l } = await sb.from('visitor_links').select('kind,user_id').eq('order_id', g.order.body.orderId).single();
  assert.deepEqual(l, { kind: 'order', user_id: null });
});

test('주문: 유입 기록 모양이 틀려도 주문은 만들어지고, 맞는 칸만 남음', async () => {
  await setStock(1000);
  const vid = randomUUID();
  const g = await guestOrder([{ sku: 'latz-6', qty: 1 }], { extra: { visitorId: vid, attribution: { landing: '/', bogus: 1 }, journey: [{ at: 'x' }] } });
  assert.equal(g.order.status, 200, JSON.stringify(g.order.body));
  const { data: a } = await sb.from('order_attribution').select('visitor_id,landing_path,journey').eq('order_id', g.order.body.orderId).single();
  assert.equal(a.visitor_id, vid, '방문자 번호는 남음');
  assert.equal(a.landing_path, null, '틀린 첫 방문 값은 버림');
  assert.equal(a.journey, null, '틀린 방문 기록은 버림');
});

test('주문: 유입 기록 없이도 주문은 그대로 (예전 브라우저)', async () => {
  await setStock(1000);
  const g = await guestOrder([{ sku: 'latz-6', qty: 1 }]);
  assert.equal(g.order.status, 200, JSON.stringify(g.order.body));
  const { data } = await sb.from('order_attribution').select('order_id').eq('order_id', g.order.body.orderId);
  assert.equal(data.length, 0);
});

test('회원 주문 + 가입 연결: 같은 방문자 번호로 방문 → 가입 → 구매가 이어짐', async () => {
  await setStock(1000);
  const vid = randomUUID();
  await call('track', { body: { vid, sid: randomUUID(), path: '/', ref_host: 'm.search.naver.com', device: 'mobile' } });
  const m = await makeMember({ signup: false, adult: true });
  const s = await call('account/complete-signup', { token: m.token, body: {
    consents: { age_19: true, terms: true, privacy_notice: true },
    versions: { terms: POLICY_VERSIONS.terms, privacy: POLICY_VERSIONS.privacy, marketing: POLICY_VERSIONS.marketing },
    visitorId: vid,
  } });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const o = await call('orders/create', { body: orderBody([{ sku: 'latz-12', qty: 1 }], { visitorId: vid }), token: m.token, idem: secret() });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  const { data } = await sb.from('visitor_links').select('kind,user_id,order_id').eq('visitor_id', vid).order('kind');
  assert.equal(data.length, 2);
  assert.equal(data[0].kind, 'order'); assert.equal(data[0].user_id, m.userId); assert.equal(data[0].order_id, o.body.orderId);
  assert.equal(data[1].kind, 'signup'); assert.equal(data[1].user_id, m.userId);
});

test('가입: 방문자 번호 모양이 틀려도 가입은 성공', async () => {
  const m = await makeMember({ signup: false });
  const s = await call('account/complete-signup', { token: m.token, body: {
    consents: { age_19: true, terms: true, privacy_notice: true },
    versions: { terms: POLICY_VERSIONS.terms, privacy: POLICY_VERSIONS.privacy, marketing: POLICY_VERSIONS.marketing },
    visitorId: 'nope',
  } });
  assert.equal(s.status, 200, JSON.stringify(s.body));
});
