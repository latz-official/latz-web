// 쿠폰 관리자 서버 함수 + 가입 경로 시험 (로컬 Supabase 전용)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sb, call, makeMember, pinFixturePrices, POLICY_VERSIONS } from './helpers.mjs';
import { searchMembers, grantCoupons, revokeCoupon } from '../../api/_orders/coupons.js';

let restorePrices;
before(async () => { restorePrices = await pinFixturePrices(); });
after(async () => { if (restorePrices) await restorePrices(); });

const consents = { age_19: true, terms: true, privacy_notice: true };
const versions = () => ({ terms: POLICY_VERSIONS.terms, privacy: POLICY_VERSIONS.privacy, marketing: POLICY_VERSIONS.marketing });

test('가입 완료 때 가입 경로가 한 번만 기록되고, 이상한 값은 거부된다', async () => {
  const m = await makeMember({ signup: false });
  const att = { landing: '/signup/', ref_host: 'search.naver.com', utm_source: 'naver', utm_medium: 'cpc', from: 'hero', at: String(Date.now()) };
  const r = await call('account/complete-signup', { token: m.token, body: { consents, versions: versions(), attribution: att } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const { data } = await sb.from('signup_attribution').select('*').eq('user_id', m.userId).single();
  assert.equal(data.utm_source, 'naver');
  assert.equal(data.referrer_host, 'search.naver.com');
  assert.equal(data.landing_path, '/signup/');
  assert.ok(data.first_seen_at, '첫 방문 시각');

  // 이미 가입한 회원이 다시 보내도 덮어쓰지 않는다
  const r2 = await call('account/complete-signup', { token: m.token, body: { consents, versions: versions(), attribution: { utm_source: 'other' } } });
  assert.equal(r2.status, 200);
  const { data: d2 } = await sb.from('signup_attribution').select('utm_source').eq('user_id', m.userId).single();
  assert.equal(d2.utm_source, 'naver');

  // 모르는 칸, 긴 값은 400
  const m2 = await makeMember({ signup: false });
  const bad1 = await call('account/complete-signup', { token: m2.token, body: { consents, versions: versions(), attribution: { evil: 'x' } } });
  assert.equal(bad1.status, 400);
  const bad2 = await call('account/complete-signup', { token: m2.token, body: { consents, versions: versions(), attribution: { utm_source: 'x'.repeat(101) } } });
  assert.equal(bad2.status, 400);
  // 경로 없이도 가입은 된다
  const ok = await call('account/complete-signup', { token: m2.token, body: { consents, versions: versions() } });
  assert.equal(ok.status, 200);
  const { count } = await sb.from('signup_attribution').select('user_id', { count: 'exact', head: true }).eq('user_id', m2.userId);
  assert.equal(count, 0);
});

test('관리자: 회원 찾기 → 10% 2장 발급 → 실제 견적에서 10% 할인 → 회수 → 작업 기록에 개인정보 없음', async () => {
  const admin = { userId: (await makeMember()).userId, email: 'admin@test.local' };
  const m = await makeMember({ signup: true });

  const found = await searchMembers({ q: m.email, admin });
  assert.equal(found.members.length, 1);
  assert.equal(found.members[0].userId, m.userId);

  const g = await grantCoupons({ userId: m.userId, count: 2, kind: 'percent', value: 10, minSubtotal: 0, validDays: 30, name: '시험 10% 쿠폰', admin });
  assert.equal(g.issued.length, 2);
  assert.deepEqual(g.issued.map((i) => i.name).sort(), ['시험 10% 쿠폰 (1/2)', '시험 10% 쿠폰 (2/2)']);

  // 발급한 쿠폰이 실제 주문 견적에 10% 로 먹는다 (6캔 2개 = 66,000 → 6,600), 첫 주문이 아니어도 쓸 수 있음
  const q = await call('orders/quote', { body: { items: [{ sku: 'latz-6', qty: 2 }] }, token: m.token });
  assert.equal(q.status, 200, JSON.stringify(q.body));
  const mine = q.body.coupons.filter((c) => g.issued.some((i) => i.issueId === c.id));
  assert.equal(mine.length, 2, '견적 쿠폰 목록에 발급한 2장이 있음');
  assert.ok(mine.every((c) => c.usable && c.discount === Math.floor(q.body.subtotal * 10 / 100)), JSON.stringify(q.body.coupons));

  const again = await searchMembers({ q: m.userId, admin });
  assert.equal(again.members[0].coupons.filter((c) => c.status === 'available' && c.value === 10).length, 2);

  await revokeCoupon({ issueId: g.issued[1].issueId, admin });
  await assert.rejects(revokeCoupon({ issueId: g.issued[1].issueId, admin }), (e) => e.code === 'invalid_status');
  await assert.rejects(grantCoupons({ userId: m.userId, count: 0, kind: 'percent', value: 10, validDays: 30, name: 'x', admin }), (e) => e.code === 'invalid_input');
  await assert.rejects(grantCoupons({ userId: '00000000-0000-4000-8000-000000000000', count: 1, kind: 'percent', value: 10, validDays: 30, name: 'x', admin }), (e) => e.code === 'not_found');

  const { data: log } = await sb.from('admin_audit_log').select('action, detail').eq('actor_user_id', admin.userId).order('id');
  assert.deepEqual(log.map((l) => l.action), ['member.search', 'coupon.grant', 'member.search', 'coupon.revoke']);
  const text = JSON.stringify(log);
  assert.equal(text.includes(m.email), false, '작업 기록에 이메일 없음');
  assert.equal(text.includes('시험 10% 쿠폰'), false, '작업 기록에 검색어와 쿠폰 이름 원문 없음');
});

test('관리자 API: 로그인 없이는 401, 일반 회원은 2단계 인증 없어서 403', async () => {
  for (const [path, method] of [['admin/coupons/members', 'GET'], ['admin/coupons/grant', 'POST'], ['admin/coupons/revoke', 'POST']]) {
    const none = await call(path, { method, body: method === 'POST' ? {} : undefined });
    assert.equal(none.status, 401, `${path} 비로그인`);
  }
  const m = await makeMember();
  const r = await call('admin/coupons/members', { method: 'GET', token: m.token });
  assert.ok([401, 403].includes(r.status), '일반 회원은 못 봄: ' + r.status);
  const g = await call('admin/coupons/grant', { token: m.token, body: { userId: m.userId, count: 1, kind: 'percent', value: 10, validDays: 30, name: 'x' } });
  assert.ok([401, 403].includes(g.status), '일반 회원은 발급 못 함: ' + g.status);
  const { count } = await sb.from('coupon_issues').select('id', { count: 'exact', head: true }).eq('user_id', m.userId).eq('status', 'available');
  assert.equal(count, 4, '일반 회원 호출로는 쿠폰이 늘지 않음 (가입 쿠폰 4장 그대로, 6+2박스 쿠폰은 가입 때 안 줌 (350))');
});
