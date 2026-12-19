// 261219 OpenAI 전환 API order_created 이벤트 모양 (DB 없이)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildOrderCreatedEvent, validObref, validOppref } from '../../api/_lib/openai-ads.js';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const order = {
  id: 'o1', order_no: 'L261219-00012', user_id: 'u-1', total: 96000, paid_at: '2026-12-19T08:11:40Z',
  orderer_email: ' Kim@Example.COM ', orderer_phone: '01012345678',
  order_items: [{ sku: 'latz-24', qty: 2, unit_price: 40000 }, { sku: 'latz-6', qty: 1, unit_price: 16000 }, { sku: 'gift-cup', qty: 1, unit_price: 0, gift: true }],
};

test('id = 주문번호(픽셀 event_id 와 같음), type = order_created, 원 단위 정수 금액·품목', () => {
  const e = buildOrderCreatedEvent(order, null, { now: Date.parse('2026-12-19T08:12:00Z') });
  assert.equal(e.id, 'L261219-00012');
  assert.equal(e.type, 'order_created');
  assert.equal(e.action_source, 'web');
  assert.equal(e.timestamp_ms, Date.parse('2026-12-19T08:11:40Z'));
  assert.ok(/^https:\/\/latz\.co\.kr\//.test(e.source_url));
  assert.deepEqual(e.data, { type: 'contents', amount: 96000, currency: 'KRW', contents: [
    { id: 'latz-24', content_type: 'product', quantity: 2, amount: 40000 },
    { id: 'latz-6', content_type: 'product', quantity: 1, amount: 16000 },
  ] });
  assert.equal(e.oppref, undefined);
});

test('개인정보는 해시 배열로만, 원래 값은 어디에도 없음. 광고 클릭 번호·브라우저 번호는 그대로', () => {
  const e = buildOrderCreatedEvent(order, { oai_oppref: 'opp_abc-123', oai_obref: 'ob.1.xyz', client_ip: '1.2.3.4', user_agent: 'UA' });
  const raw = JSON.stringify(e);
  assert.ok(!raw.includes('Kim@') && !raw.includes('kim@example.com') && !raw.includes('01012345678') && !raw.includes('"u-1"'));
  assert.deepEqual(e.user.emails_sha256, [sha('kim@example.com')]);
  assert.deepEqual(e.user.phone_numbers_sha256, [sha('821012345678')]);
  assert.deepEqual(e.user.external_ids_sha256, [sha('u-1')]);
  assert.deepEqual(e.user.countries, ['KR']);
  assert.equal(e.user.obref, 'ob.1.xyz');
  assert.equal(e.user.ip_address, '1.2.3.4');
  assert.equal(e.oppref, 'opp_abc-123');
});

test('비회원·이메일 없음·이상한 쿠키는 빠짐, 7일 넘은 결제 시각은 지금으로', () => {
  const now = Date.parse('2026-12-30T00:00:00Z');
  const e = buildOrderCreatedEvent({ ...order, user_id: null, orderer_email: '' }, { oai_oppref: 'a b', oai_obref: 'x'.repeat(201) }, { now });
  assert.equal(e.user.emails_sha256, undefined);
  assert.equal(e.user.external_ids_sha256, undefined);
  assert.equal(e.user.obref, undefined);
  assert.equal(e.oppref, undefined);
  assert.equal(e.timestamp_ms, now);
});

test('쿠키 값 검사', () => {
  assert.equal(validOppref('ok_1.2-3'), 'ok_1.2-3');
  assert.equal(validOppref('<script> x'), undefined);
  assert.equal(validObref(123), undefined);
});
