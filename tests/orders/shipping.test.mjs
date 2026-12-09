// 출고 처리 흐름 시험 (로컬 Supabase 전용): 결제 → 관리자 목록 → 준비 중 → 운송장 입력 → 고객 조회에 운송장 → 배송 완료
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { sb, resetFake, fakePaid, call, setStock, closeAllPending, makeMember, guestOrder } from './helpers.mjs';
import { pinFixturePrices } from './helpers.mjs';
let restorePrices;
before(async () => { restorePrices = await pinFixturePrices(); });
after(async () => { if (restorePrices) await restorePrices(); });
import { listShippingOrders, setShipping } from '../../api/_orders/shipping.js';

beforeEach(async () => { resetFake(); await closeAllPending(); await setStock(240); });

test('출고: 목록 → 준비 중 → 운송장 → 고객 조회에 배송 정보 → 배송 완료', async () => {
  const g = await guestOrder([{ sku: 'latz-24', qty: 1 }]);
  const o = g.order.body;
  fakePaid(o.paymentId, o.amounts.total);
  const done = await call('payments/complete', { body: { paymentId: o.paymentId, guestToken: g.accessToken } });
  assert.equal(done.body.status, 'paid');

  const admin = { userId: (await makeMember()).userId, email: 'admin@test.local' };
  const list = await listShippingOrders({ statuses: ['paid'], admin });
  const row = list.find((x) => x.orderId === o.orderId);
  assert.ok(row, '결제 완료 목록에 있음');
  assert.equal(row.recipient.phone, '01012345678', '관리자 목록은 전화번호 원문');
  assert.equal(row.items[0].qty, 1);

  const p = await setShipping({ orderId: o.orderId, action: 'preparing', admin });
  assert.equal(p.status, 'preparing');
  // 배송 준비 중이면 고객 버튼 취소 불가
  const c = await call('orders/cancel', { body: { orderId: o.orderId, guestToken: g.accessToken, reason: '변심' } });
  assert.notEqual(c.status, 200, '준비 중 주문은 고객이 바로 취소 못 함');

  await assert.rejects(setShipping({ orderId: o.orderId, action: 'shipping', trackingNo: '12', admin }), (e) => e.code === 'invalid_input');
  const s = await setShipping({ orderId: o.orderId, action: 'shipping', trackingNo: '6070-1234-56789', admin });
  assert.equal(s.status, 'shipping');
  assert.equal(s.courier, '우체국택배');
  assert.equal(s.trackingNo, '6070123456789');

  const { data: n } = await sb.from('notifications').select('channel, status').eq('order_id', o.orderId).eq('kind', 'shipping_started');
  assert.equal(n.length, 2, '배송 시작 알림 메일, 알림톡 대기열');

  const look = await call('orders/lookup', { body: { guestToken: g.accessToken, orderId: o.orderId } });
  assert.equal(look.status, 200, JSON.stringify(look.body));
  assert.deepEqual(look.body.order.shipping, { courier: '우체국택배', trackingNo: '6070123456789' }, '고객 조회에 운송장');
  assert.equal(look.body.order.statusLabel, '배송 중');

  const d = await setShipping({ orderId: o.orderId, action: 'delivered', admin });
  assert.equal(d.status, 'delivered');
  await assert.rejects(setShipping({ orderId: o.orderId, action: 'preparing', admin }), (e) => e.code === 'invalid_status');

  const { data: log } = await sb.from('admin_audit_log').select('action, detail').eq('actor_user_id', admin.userId).order('id');
  assert.deepEqual(log.map((l) => l.action), ['order.list', 'order.status', 'order.tracking', 'order.status']);
  assert.equal(JSON.stringify(log).includes('01012345678'), false, '작업 기록에 전화번호 없음');
});
