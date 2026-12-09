// 재고 동시성 시험: 여러 주문·결제·취소가 진짜로 동시에 들어와도 재고가 음수가 되거나 더 팔리지 않는지
// (DB 함수 안 행 잠금 확인. Supabase REST 를 거쳐 서로 다른 DB 연결로 동시에 보낸다)
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sb, resetFake, fakePaid, call, secret, setStock, stock, closeAllPending, makeMember, orderBody } from './helpers.mjs';
import { pinFixturePrices } from './helpers.mjs';
let restorePrices;
before(async () => { restorePrices = await pinFixturePrices(); });
after(async () => { if (restorePrices) await restorePrices(); });
import { refundOrder } from '../../api/_orders/refund.js';
import { fake } from './helpers.mjs';

beforeEach(async () => { resetFake(); await closeAllPending(); });

/** 비회원 성인 인증을 DB 에 바로 만들어 둔다 (본인인증 흐름은 flows 시험에서 확인) */
async function guestInputs(n, items) {
  const rows = [], inputs = [];
  for (let i = 0; i < n; i += 1) {
    const id = 'iv-race-' + randomUUID().slice(0, 18);
    const keyHash = 'kh-' + randomUUID();
    rows.push({ id, guest_key_hash: keyHash, verified_at: new Date().toISOString(), adult_ok: true });
    inputs.push({
      idempotencyKey: 'race:' + randomUUID(), paymentId: 'pay-race-' + randomUUID().slice(0, 20), items,
      orderer: { name: '동시', phone: '01011112222' },
      recipient: { name: '동시', phone: '01011112222', postcode: '04524', address1: '서울' },
      termsVersion: 't', guest: { accessTokenHash: 'at-' + randomUUID(), keyHash, identityRequestId: id },
    });
  }
  const { error } = await sb.from('identity_requests').insert(rows);
  if (error) throw error;
  return inputs;
}

test('남은 24캔에 6캔 주문 30건이 동시에 → 정확히 4건만 성공, 예약 24, 음수 없음', async () => {
  await setStock(24);
  const inputs = await guestInputs(30, [{ sku: 'latz-6', qty: 1 }]);
  const res = await Promise.all(inputs.map((inp) => sb.rpc('place_order', { p_user_id: null, p_input: inp })));
  for (const r of res) assert.equal(r.error, null, r.error && r.error.message);
  const ok = res.filter((r) => r.data.ok).length;
  const soldOut = res.filter((r) => r.data.error === 'out_of_stock').length;
  assert.equal(ok, 4);
  assert.equal(soldOut, 26);
  assert.deepEqual(await stock(), { on_hand: 24, reserved: 24 });
});

test('같은 캔 재고를 나눠 쓰는 6·12·24캔이 섞여 동시에 → 예약 합계가 창고 수량을 넘지 않음', async () => {
  await setStock(100);
  const mix = [];
  for (let i = 0; i < 12; i += 1) mix.push(...await guestInputs(1, [{ sku: ['latz-6', 'latz-12', 'latz-24'][i % 3], qty: 1 + (i % 2) }]));
  const res = await Promise.all(mix.map((inp) => sb.rpc('place_order', { p_user_id: null, p_input: inp })));
  const need = { 'latz-6': 6, 'latz-12': 12, 'latz-24': 24 };
  let reservedExpected = 0;
  res.forEach((r, i) => { if (r.data && r.data.ok) reservedExpected += need[mix[i].items[0].sku] * mix[i].items[0].qty; });
  const s = await stock();
  assert.equal(s.reserved, reservedExpected, '성공한 주문의 캔 합계 = 예약');
  assert.ok(s.reserved <= 100, `예약 ${s.reserved} ≤ 창고 100`);
  assert.ok(res.some((r) => r.data && r.data.error === 'out_of_stock'), '일부는 품절로 거부');
});

test('결제 확정·결제 실패·만료가 동시에 섞여도 재고가 맞음', async () => {
  await setStock(120);
  const inputs = await guestInputs(20, [{ sku: 'latz-6', qty: 1 }]);
  const placed = await Promise.all(inputs.map((inp) => sb.rpc('place_order', { p_user_id: null, p_input: inp })));
  assert.equal(placed.filter((r) => r.data.ok).length, 20);
  assert.deepEqual(await stock(), { on_hand: 120, reserved: 120 });
  // 짝수 = 결제 확정, 홀수 = 결제 실패. 같은 주문에 확정을 두 번(웹훅+완료 화면) 보냄
  const ops = [];
  placed.forEach((r, i) => {
    if (i % 2 === 0) {
      for (let k = 0; k < 2; k += 1) ops.push(sb.rpc('confirm_paid_order', { p_payment_id: r.data.paymentId, p_amount: 36000,
        p_method: 'card', p_pg_provider: 't', p_pg_tx_id: 'x', p_receipt_url: null, p_paid_at: new Date().toISOString() }));
    } else {
      for (let k = 0; k < 2; k += 1) ops.push(sb.rpc('close_unpaid_order', { p_order_id: r.data.orderId, p_reason: 'payment_failed', p_actor: 'system' }));
    }
  });
  const out = await Promise.all(ops);
  for (const r of out) assert.equal(r.error, null, r.error && r.error.message);
  assert.equal(out.filter((r) => r.data === 'confirmed').length, 10, '확정은 주문당 한 번');
  assert.deepEqual(await stock(), { on_hand: 60, reserved: 0 }, '10건 차감(60), 10건 풂');
  const { data: mv } = await sb.from('inventory_movements').select('on_hand_delta, reserved_delta')
    .in('order_id', placed.map((r) => r.data.orderId));
  assert.equal(mv.reduce((a, m) => a + m.on_hand_delta, 0), -60);
  assert.equal(mv.reduce((a, m) => a + m.reserved_delta, 0), 0);
});

test('같은 주문에 고객 취소·관리자 환불이 동시에 → 포트원 취소는 한 번, 재고도 한 번만 되돌림', async () => {
  await setStock(48);
  const m = await makeMember({ adult: true });
  const r = await call('orders/create', { body: orderBody([{ sku: 'latz-24', qty: 1 }]), token: m.token, idem: secret() });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  fakePaid(r.body.paymentId, 99000);
  await call('payments/complete', { body: { paymentId: r.body.paymentId }, token: m.token });
  assert.deepEqual(await stock(), { on_hand: 24, reserved: 0 });
  const admin = (await makeMember()).userId;
  // 포트원 응답을 조금 늦춰 겹치게
  const orig = fake.cancelBehavior;
  fake.cancelBehavior = async (o) => {
    await new Promise((res) => setTimeout(res, 150));
    fake.cancelBehavior = null;
    const { portone } = await import('../../api/_orders/deps.js');
    const out = await portone.cancelPayment(o);   // 기본 가짜 동작
    fake.cancelCalls.pop();                        // 위 호출이 한 번 더 센 것 빼기
    return out;
  };
  const results = await Promise.allSettled([
    call('orders/cancel', { body: { orderId: r.body.orderId }, token: m.token }),
    refundOrder({ orderId: r.body.orderId, reason: '관리자 환불', requestedBy: 'admin', admin: { userId: admin } }),
    call('orders/cancel', { body: { orderId: r.body.orderId }, token: m.token }),
  ]);
  fake.cancelBehavior = orig;
  assert.equal(fake.cancelCalls.length, 1, '포트원 취소 호출 1번');
  const { data: o } = await sb.from('orders').select('status, refunded_amount').eq('id', r.body.orderId).single();
  assert.deepEqual(o, { status: 'cancelled', refunded_amount: 99000 });
  assert.deepEqual(await stock(), { on_hand: 48, reserved: 0 }, '재고는 한 번만 되돌림');
  const losers = results.filter((x) => (x.status === 'fulfilled' && x.value.status === 409) || x.status === 'rejected');
  assert.equal(losers.length, 2, '나머지 두 요청은 진행 중·이미 처리로 거부');
});
