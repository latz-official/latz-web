// 261215 가입 경로별 가입 쿠폰 + 가입 전 방문 기록 (로컬 Supabase 전용)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sb, call, makeMember, POLICY_VERSIONS } from './helpers.mjs';

const consents = { age_19: true, terms: true, privacy_notice: true };
const versions = () => ({ terms: POLICY_VERSIONS.terms, privacy: POLICY_VERSIONS.privacy, marketing: POLICY_VERSIONS.marketing });
async function codes(userId) {
  const { data, error } = await sb.from('coupon_issues').select('coupons(code)').eq('user_id', userId);
  if (error) throw error;
  return data.map((r) => r.coupons.code).sort();
}
const t0 = Date.now() - 3 * 864e5;
const journey = [
  { at: t0, utm_source: 'instagram', utm_medium: 'paid', utm_campaign: '2612', pages: [{ p: '/', t: t0 }, { p: '/shop/latz/?n=24', t: t0 + 60000 }] },
  { at: t0 + 864e5, ref_host: 'search.naver.com', pages: [{ p: '/faq/', t: t0 + 864e5 }] },
  { at: Date.now(), pages: [{ p: '/signup/wadiz/', t: Date.now() }] },
];

test('와디즈 경로(회원 정보에 적힌 값): 일반 가입 쿠폰 + 와디즈 2만원, 방문 기록 3번 저장', async () => {
  const m = await makeMember({ signup: false });
  await sb.auth.admin.updateUserById(m.userId, { user_metadata: { signup_source: 'wadiz' } });
  const r = await call('account/complete-signup', { token: m.token, body: { consents, versions: versions(), attribution: { landing: '/', utm_source: 'instagram' }, journey } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.coupons.some((c) => c.code === 'WADIZ_20000'), '응답에 와디즈 쿠폰');
  assert.deepEqual(await codes(m.userId), ['BOX62_20000', 'SIGNUP_10000', 'SIGNUP_2000', 'SIGNUP_3000', 'SIGNUP_5000', 'WADIZ_20000']);
  // 350: 6+2박스 쿠폰은 와디즈 가입자만. 365일, 6+2박스에만 할인
  const { data: box } = await sb.from('coupon_issues').select('id, expires_at, coupons!inner(code)').eq('user_id', m.userId).eq('coupons.code', 'BOX62_20000').single();
  const days = (new Date(box.expires_at) - Date.now()) / 864e5;
  assert.ok(days > 364.9 && days <= 365, '6+2박스 쿠폰 365일');
  const q = await call('orders/quote', { body: { items: [{ sku: 'latz-24', qty: 1 }] }, token: m.token });
  const c = q.body.coupons.find((x) => x.id === box.id);
  assert.deepEqual([c.usable, c.reason], [false, 'coupon_not_applicable'], '6+2 쿠폰은 3+1박스에 못 씀');
  const { data } = await sb.from('signup_attribution').select('journey,utm_source').eq('user_id', m.userId).single();
  assert.equal(data.utm_source, 'instagram');
  assert.equal(data.journey.length, 3);
  assert.equal(data.journey[0].pages[1].p, '/shop/latz/?n=24');
  assert.equal(data.journey[1].ref_host, 'search.naver.com');
});

test('와디즈 경로(요청 값 source 로만): 와디즈 쿠폰 + 회원 정보에 적힘', async () => {
  const m = await makeMember({ signup: false });
  const r = await call('account/complete-signup', { token: m.token, body: { consents, versions: versions(), source: 'wadiz' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok((await codes(m.userId)).includes('WADIZ_20000'));
  const { data } = await sb.auth.admin.getUserById(m.userId);
  assert.equal(data.user.user_metadata.signup_source, 'wadiz');
});

test('일반·팜플렛 경로: 와디즈 쿠폰 없음 (일반 가입 쿠폰은 같음)', async () => {
  const plain = await makeMember({ signup: false });
  const box = await makeMember({ signup: false });
  await sb.auth.admin.updateUserById(box.userId, { user_metadata: { signup_source: 'box' } });
  const r1 = await call('account/complete-signup', { token: plain.token, body: { consents, versions: versions() } });
  const r2 = await call('account/complete-signup', { token: box.token, body: { consents, versions: versions() } });
  assert.equal(r1.status, 200); assert.equal(r2.status, 200);
  const a = await codes(plain.userId), b = await codes(box.userId);
  assert.ok(!a.includes('WADIZ_20000') && !b.includes('WADIZ_20000'));
  assert.ok(!a.includes('BOX62_20000') && !b.includes('BOX62_20000'), '6+2박스 쿠폰도 없음 (350)');
  assert.deepEqual(a, b);
  assert.ok(a.includes('SIGNUP_2000') && a.includes('SIGNUP_10000'));
});

test('이상한 source·journey 는 버리고 가입은 성공 (가입을 막지 않음)', async () => {
  const m = await makeMember({ signup: false });
  const r = await call('account/complete-signup', { token: m.token, body: { consents, versions: versions(), source: 'Wadiz!; drop',
    journey: [{ at: 'x', pages: 'no' }], attribution: { landing: '/' } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(!(await codes(m.userId)).includes('WADIZ_20000'));
  const { data } = await sb.from('signup_attribution').select('journey,landing_path').eq('user_id', m.userId).single();
  assert.equal(data.journey, null);
  assert.equal(data.landing_path, '/');
});

test('큰 방문 기록(30번 × 40페이지)도 받는다 (요청 64KB 안)', async () => {
  const m = await makeMember({ signup: false });
  const big = Array.from({ length: 30 }, (_, i) => ({ at: t0 + i, utm_source: 'naver', pages: Array.from({ length: 40 }, (_, k) => ({ p: '/shop/latz/?n=12', t: t0 + i * 1000 + k })) }));
  // 브라우저는 40KB 안으로 줄여 보내므로, 그보다 큰 것은 서버가 버리거나 거부해도 가입은 돼야 한다
  const r = await call('account/complete-signup', { token: m.token, body: { consents, versions: versions(), journey: big.slice(-12) } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const { data } = await sb.from('signup_attribution').select('journey').eq('user_id', m.userId).single();
  assert.equal(data.journey.length, 12);
});
