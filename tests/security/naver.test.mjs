// 261206 네이버 회원 이메일·이름 채우기 (네이버 OIDC 토큰엔 이메일이 없어서 /v1/nid/me 로 받음). DB 없이 돎
import test from 'node:test';
import assert from 'node:assert/strict';
import { isNaverUser, pickNaverProfile, fetchNaverProfile } from '../../api/_lib/naver.js';

test('네이버 회원 판별: app_metadata 의 공급자가 custom:naver 일 때만', () => {
  assert.equal(isNaverUser({ app_metadata: { provider: 'custom:naver' } }), true);
  assert.equal(isNaverUser({ app_metadata: { provider: 'kakao', providers: ['kakao', 'custom:naver'] } }), true);
  assert.equal(isNaverUser({ app_metadata: { provider: 'kakao', providers: ['kakao'] } }), false);
  assert.equal(isNaverUser({ user_metadata: { provider: 'custom:naver' } }), false, '회원이 바꿀 수 있는 user_metadata 는 믿지 않음');
  assert.equal(isNaverUser(null), false);
});

test('네이버 프로필 정리: 정상 응답에서 이메일(소문자)·이름, 이상한 값은 버림', () => {
  assert.deepEqual(pickNaverProfile({ resultcode: '00', response: { email: 'A@Naver.com', name: '홍길동' } }), { email: 'a@naver.com', name: '홍길동' });
  assert.deepEqual(pickNaverProfile({ resultcode: '00', response: { nickname: '길동' } }), { email: null, name: '길동' }, '이름이 없으면 별명');
  assert.equal(pickNaverProfile({ resultcode: '00', response: { email: 'not-an-email' } }), null);
  assert.equal(pickNaverProfile({ resultcode: '024', message: 'Authentication failed' }), null, '실패 응답');
  assert.equal(pickNaverProfile({ resultcode: '00', response: { name: 'x'.repeat(80) } }).name.length, 40, '이름 40자 제한');
});

test('네이버 프로필 받기: 토큰을 Bearer 로 보내고, 실패·시간 초과는 null (가입을 막지 않음), 토큰은 로그에 안 남김', async () => {
  const seen = [];
  const ok = async (url, opts) => { seen.push([url, opts.headers.authorization]); return { ok: true, json: async () => ({ resultcode: '00', response: { email: 'n@naver.com', name: '네이버' } }) }; };
  assert.deepEqual(await fetchNaverProfile('tok-123', { fetchImpl: ok }), { email: 'n@naver.com', name: '네이버' });
  assert.deepEqual(seen[0], ['https://openapi.naver.com/v1/nid/me', 'Bearer tok-123']);

  const logs = []; const orig = console.error; console.error = (m) => logs.push(String(m));
  try {
    assert.equal(await fetchNaverProfile('tok-secret', { fetchImpl: async () => ({ ok: false, status: 401 }) }), null);
    assert.equal(await fetchNaverProfile('tok-secret', { fetchImpl: async () => { throw new Error('boom'); } }), null);
    const slow = (url, opts) => new Promise((_, rej) => opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    assert.equal(await fetchNaverProfile('tok-secret', { fetchImpl: slow, timeoutMs: 20 }), null);
  } finally { console.error = orig; }
  assert.ok(logs.length >= 3);
  assert.ok(logs.every((l) => !l.includes('tok-secret')), '토큰 값이 로그에 없어야 함');

  assert.equal(await fetchNaverProfile('', { fetchImpl: ok }), null, '빈 토큰은 부르지 않음');
  assert.equal(await fetchNaverProfile('x'.repeat(2001), { fetchImpl: ok }), null, '너무 긴 토큰 거부');
});
