// 261218 Meta 전환 API 구매 이벤트 모양 (DB 없이)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildPurchaseEvent, hashEmail, hashPhone, validFbc, validFbp } from '../../api/_lib/meta.js';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const order = {
  id: 'o1', order_no: 'L261218-00012', user_id: 'u-1', total: 96000, paid_at: '2026-12-18T08:11:40Z',
  orderer_email: ' Kim@Example.COM ', orderer_phone: '01012345678',
  order_items: [{ sku: 'latz-24', qty: 2, unit_price: 40000 }, { sku: 'latz-6', qty: 1, unit_price: 16000 }, { sku: 'gift-cup', qty: 1, unit_price: 0, gift: true }],
};

test('event_id = 주문번호 (브라우저 픽셀과 중복 제거), 금액·품목', () => {
  const e = buildPurchaseEvent(order, null, { now: Date.parse('2026-12-18T08:12:00Z') });
  assert.equal(e.event_name, 'Purchase');
  assert.equal(e.event_id, 'L261218-00012');
  assert.equal(e.action_source, 'website');
  assert.equal(e.event_time, Math.floor(Date.parse('2026-12-18T08:11:40Z') / 1000));
  assert.deepEqual(e.custom_data.content_ids, ['latz-24', 'latz-6']);
  assert.equal(e.custom_data.value, 96000);
  assert.equal(e.custom_data.currency, 'KRW');
  assert.equal(e.custom_data.num_items, 3);
});

test('개인정보는 해시로만, 원래 값은 어디에도 없음', () => {
  const e = buildPurchaseEvent(order, { fbp: 'fb.1.1797581400000.1234567890', fbc: 'fb.1.1797581400000.AbC-xyz', client_ip: '1.2.3.4', user_agent: 'UA' });
  const raw = JSON.stringify(e);
  assert.ok(!raw.includes('Kim@') && !raw.includes('kim@example.com') && !raw.includes('01012345678') && !raw.includes('u-1'));
  assert.deepEqual(e.user_data.em, [sha('kim@example.com')]);
  assert.deepEqual(e.user_data.ph, [sha('821012345678')]);
  assert.deepEqual(e.user_data.external_id, [sha('u-1')]);
  assert.equal(e.user_data.fbp, 'fb.1.1797581400000.1234567890');
  assert.equal(e.user_data.fbc, 'fb.1.1797581400000.AbC-xyz');
  assert.equal(e.user_data.client_ip_address, '1.2.3.4');
});

test('비회원·이메일 없음·이상한 쿠키는 빠짐, 7일 넘은 결제 시각은 지금으로', () => {
  const now = Date.parse('2026-12-30T00:00:00Z');
  const e = buildPurchaseEvent({ ...order, user_id: null, orderer_email: '' }, { fbp: 'evil<script>', fbc: 'x' }, { now });
  assert.equal(e.user_data.em, undefined);
  assert.equal(e.user_data.external_id, undefined);
  assert.equal(e.user_data.fbp, undefined);
  assert.equal(e.user_data.fbc, undefined);
  assert.equal(e.event_time, Math.floor(now / 1000));
});

test('해시·쿠키 검사', () => {
  assert.equal(hashEmail('no-at'), undefined);
  assert.equal(hashPhone('12'), undefined);
  assert.equal(hashPhone('010-1234-5678'), sha('821012345678'));
  assert.equal(validFbp('fb.1.1797581400000.99'), 'fb.1.1797581400000.99');
  assert.equal(validFbc('fb.1.1797581400000.a b'), undefined);
});
