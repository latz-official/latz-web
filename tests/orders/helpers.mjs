// 주문·결제 서버 함수 시험 도우미 (로컬 Supabase 전용, 배포 안 함 — .vercelignore 의 tests/)
// 실행:  eval "$(supabase status -o env | grep -E '^(API_URL|SECRET_KEY|PUBLISHABLE_KEY)=')"
//        SUPABASE_URL=$API_URL SUPABASE_SECRET_KEY=$SECRET_KEY SUPABASE_PUBLISHABLE_KEY=$PUBLISHABLE_KEY node --test tests/orders/
// 포트원은 가짜로 바꿔 끼운다(api/_orders/deps.js). 실제 포트원·카드 결제는 일어나지 않는다.
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.SUPABASE_URL || '')) {
  throw new Error('로컬 Supabase 주소(SUPABASE_URL=http://127.0.0.1:…)에서만 돌립니다');
}
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.PORTONE_STORE_ID = 'store-test';
process.env.PORTONE_WEBHOOK_SECRET = 'whsec_' + Buffer.from('latz-test-webhook-secret-0123456789').toString('base64');
delete process.env.VERCEL; delete process.env.VERCEL_ENV;

export const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

// `supabase db reset` 직후 몇 초는 API 가 다시 뜨는 중이라 빈 오류가 온다. 준비될 때까지 기다린다 (최대 60초)
for (let i = 0; ; i++) {
  const { error } = await sb.from('inventory_items').select('code').limit(1);
  if (!error) break;
  if (i >= 120) throw new Error('로컬 Supabase API 가 준비되지 않았습니다: ' + JSON.stringify(error));
  await new Promise((r) => setTimeout(r, 500));
}
export const { portone } = await import('../../api/_orders/deps.js');

// ---------------------------------------------------------------- 가짜 포트원
export const fake = { payments: new Map(), identities: new Map(), cancelCalls: [], cancelBehavior: null };
export function resetFake() {
  fake.payments.clear(); fake.identities.clear(); fake.cancelCalls.length = 0; fake.cancelBehavior = null;
}
portone.getPayment = async (id) => {
  const p = fake.payments.get(id);
  if (!p) { const { ApiError } = await import('../../api/_lib/errors.js'); throw new ApiError(404, 'not_found'); }
  return structuredClone(p);
};
portone.getIdentityVerification = async (id) => {
  const v = fake.identities.get(id);
  if (!v) { const { ApiError } = await import('../../api/_lib/errors.js'); throw new ApiError(404, 'not_found'); }
  return structuredClone(v);
};
portone.cancelPayment = async (o) => {
  fake.cancelCalls.push(o);
  if (fake.cancelBehavior) return fake.cancelBehavior(o);
  const p = fake.payments.get(o.paymentId);
  const left = p.amount.total - p.amount.cancelled;
  if (o.currentCancellableAmount !== undefined && o.currentCancellableAmount !== left) {
    const { ApiError } = await import('../../api/_lib/errors.js'); throw new ApiError(409, 'payment_state_conflict');
  }
  const amt = o.amount ?? left;
  const c = { status: 'SUCCEEDED', id: 'pc-' + randomUUID(), totalAmount: amt, reason: o.reason, cancelledAt: new Date().toISOString() };
  p.amount.cancelled += amt;
  p.cancellations = [...(p.cancellations || []), c];
  p.status = p.amount.cancelled >= p.amount.total ? 'CANCELLED' : 'PARTIAL_CANCELLED';
  return { cancellation: c };
};
/** 포트원에서 결제가 끝난 것처럼 만든다 */
export function fakePaid(paymentId, total, extra = {}) {
  fake.payments.set(paymentId, {
    status: 'PAID', id: paymentId, storeId: 'store-test', currency: 'KRW',
    amount: { total, paid: total, cancelled: 0 }, method: { type: 'PaymentMethodCard' },
    channel: { pgProvider: 'TOSSPAYMENTS' }, pgTxId: 'tx-' + paymentId.slice(-6), receiptUrl: 'https://example.test/receipt',
    paidAt: new Date().toISOString(), cancellations: [], ...extra,
  });
}
// ci: 같은 사람을 흉내 낼 때 같은 값. 생략하면 CI 없음(첫 주문 할인 판정 안 함 → 기존 시험 금액 그대로)
export function fakeIdentity(id, birthDate, status = 'VERIFIED', ci = null) {
  fake.identities.set(id, { status, id, storeId: 'store-test', verifiedAt: new Date().toISOString(),
    verifiedCustomer: { name: '홍길동', birthDate, phoneNumber: '01000000000', ...(ci ? { ci } : {}), di: 'DI' } });
}

// ---------------------------------------------------------------- 요청 보내기 (Vercel 핸들러를 그대로 부름)
let ipSeq = 1;
export function newIp() { ipSeq += 1; return `10.${(ipSeq >> 16) & 255}.${(ipSeq >> 8) & 255}.${ipSeq & 255}`; }
export function secret() { return randomBytes(32).toString('base64url'); }

export async function call(path, { method = 'POST', body, token, idem, ip, headers = {}, raw } = {}) {
  const mod = await import(`../../api/${path}.js`);
  const h = new Headers({ origin: 'http://localhost:3000', 'x-forwarded-for': ip || newIp(), ...headers });
  if (body !== undefined || raw !== undefined) h.set('content-type', 'application/json');
  if (token) h.set('authorization', `Bearer ${token}`);
  if (idem) h.set('idempotency-key', idem);
  const req = new Request(`http://localhost:3000/api/${path}`, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  const res = await mod[method](req);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

export function signWebhook(body, id = 'wh-' + randomUUID()) {
  const ts = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(process.env.PORTONE_WEBHOOK_SECRET.slice(6), 'base64');
  const sig = createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64');
  return { 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': `v1,${sig}` };
}

// ---------------------------------------------------------------- 데이터 준비
export async function setStock(n) {
  const { error } = await sb.from('inventory_items').update({ on_hand: n, reserved: 0 }).eq('code', 'latz-can');
  if (error) throw error;
}
export async function stock() {
  const { data } = await sb.from('inventory_items').select('on_hand, reserved').eq('code', 'latz-can').single();
  return data;
}
/** 결제 대기 주문을 모두 닫아 시험끼리 섞이지 않게 */
export async function closeAllPending() {
  const { data } = await sb.from('orders').select('id').eq('status', 'pending_payment');
  for (const o of data || []) await sb.rpc('close_unpaid_order', { p_order_id: o.id, p_reason: 'customer_cancel', p_actor: 'system' });
}

/** 회원 만들기 → 로그인 토큰. signup: 가입 동의 완료, adult: 성인 인증(1년) */
export async function makeMember({ signup = true, adult = false } = {}) {
  const email = `t-${randomUUID().slice(0, 8)}@test.local`;
  const password = 'Test-' + randomUUID();
  const { data: u, error } = await sb.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const userId = u.user.id;
  if (signup) await sb.rpc('complete_signup', { p_user_id: userId, p_consents: { age_19: true, terms: true, privacy_notice: true },
    p_terms_version: 't', p_privacy_version: 'p', p_marketing_version: 'm' });
  if (adult) await sb.from('adult_verifications').insert({ user_id: userId, verified_at: new Date().toISOString(),
    valid_until: new Date(Date.now() + 365 * 864e5).toISOString(), method: 'test', portone_verification_id: 'iv-' + randomUUID() });
  const anon = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const { data: s, error: e2 } = await anon.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  return { userId, token: s.session.access_token, email };
}

export const ORDERER = { name: '주문자', phone: '01012345678', email: 'o@test.local' };
export const RECIPIENT = { name: '받는분', phone: '01012345678', postcode: '04524', address1: '서울 중구 세종대로 1', address2: '101호' };
export const { POLICY_VERSIONS } = await import('../../api/_lib/policy.js');
export function orderBody(items, extra = {}) {
  return { items, orderer: ORDERER, recipient: RECIPIENT, purchaseTerms: { agreed: true, version: POLICY_VERSIONS.terms }, ...extra };
}

/** 비회원: 본인인증(가짜 포트원) → 주문 생성까지. 반환 { guestKey, accessToken, order } */
export async function guestOrder(items, { birth = '1990-01-01', extra = {}, ci = null, headers } = {}) {
  const guestKey = secret(), accessToken = secret(), ip = newIp();
  const s = await call('identity/start', { body: { guestKey }, ip });
  if (s.status !== 200) throw new Error('identity/start ' + JSON.stringify(s.body));
  fakeIdentity(s.body.identityVerificationId, birth, 'VERIFIED', ci);
  const c = await call('identity/confirm', { body: { identityVerificationId: s.body.identityVerificationId, guestKey }, ip });
  if (c.status !== 200) throw new Error('identity/confirm ' + JSON.stringify(c.body));
  const o = await call('orders/create', { body: orderBody(items, { guest: { accessToken, guestKey, identityVerificationId: s.body.identityVerificationId }, ...extra }),
    idem: secret(), ip, headers });
  return { guestKey, accessToken, ivId: s.body.identityVerificationId, confirm: c, order: o, ip };
}

/** 금액 시험용 고정 가격·배송비 (시험의 기대 금액이 이 값 기준). 실제 판매가는 마이그레이션 280.
 *  pinFixturePrices() 가 원래 값을 기억했다가 돌려주는 restore 를 반환 → after() 에서 부른다 */
const FIXTURE = { 'latz-6': 33000, 'latz-12': 59800, 'latz-24': 99000 };
export async function pinFixturePrices() {
  const { data: prods } = await sb.from('products').select('sku, price').in('sku', Object.keys(FIXTURE));
  const { data: pol } = await sb.from('shipping_policy').select('base_fee, free_min_cans').eq('id', 1).single();
  for (const [sku, price] of Object.entries(FIXTURE)) await sb.from('products').update({ price }).eq('sku', sku);
  await sb.from('shipping_policy').update({ base_fee: 3000, free_min_cans: 12 }).eq('id', 1);
  return async () => {
    for (const p of prods || []) await sb.from('products').update({ price: p.price }).eq('sku', p.sku);
    if (pol) await sb.from('shipping_policy').update(pol).eq('id', 1);
  };
}
