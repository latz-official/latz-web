// 261206 밤샘 보안 점검에서 고친 것들의 단위 시험 (DB 없이 돎)
import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedOrigin } from '../../api/_lib/http.js';
import { hashCi } from '../../api/_orders/common.js';

function withEnv(vars, fn) {
  const old = {};
  for (const k of Object.keys(vars)) { old[k] = process.env[k]; if (vars[k] == null) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return fn(); } finally { for (const k of Object.keys(old)) { if (old[k] == null) delete process.env[k]; else process.env[k] = old[k]; } }
}

test('출처 허용: 운영은 공식 도메인만, 미리보기는 우리 팀 주소만, localhost 는 로컬만', () => {
  withEnv({ VERCEL: '1', VERCEL_ENV: 'production', ALLOWED_ORIGINS: null }, () => {
    assert.equal(isAllowedOrigin('https://latz.co.kr'), true);
    assert.equal(isAllowedOrigin('https://www.latz.co.kr'), true);
    assert.equal(isAllowedOrigin('http://localhost:3000'), false, '운영에서 localhost 거부');
    assert.equal(isAllowedOrigin('https://dev.latz.co.kr'), false, '운영에서 시험 주소 거부');
    assert.equal(isAllowedOrigin('https://latz-web-git-home-skeleton-workspace-8581.vercel.app'), false);
  });
  withEnv({ VERCEL: '1', VERCEL_ENV: 'preview', ALLOWED_ORIGINS: null }, () => {
    assert.equal(isAllowedOrigin('https://dev.latz.co.kr'), true);
    assert.equal(isAllowedOrigin('https://latz-web-git-home-skeleton-workspace-8581.vercel.app'), true);
    assert.equal(isAllowedOrigin('https://latz-web-abc123xyz-workspace-8581.vercel.app'), true);
    assert.equal(isAllowedOrigin('https://latz-web-attacker.vercel.app'), false, '남이 만든 latz-web-* 프로젝트 거부');
    assert.equal(isAllowedOrigin('https://latz-evil-workspace-8581.vercel.app'), false);
    assert.equal(isAllowedOrigin('https://latz-web.vercel.app.evil.com'), false);
    assert.equal(isAllowedOrigin('http://localhost:3000'), false, 'Vercel 위에서는 localhost 거부');
  });
  withEnv({ VERCEL: null, VERCEL_ENV: null, ALLOWED_ORIGINS: null }, () => {
    assert.equal(isAllowedOrigin('http://localhost:3000'), true, '로컬 개발');
    assert.equal(isAllowedOrigin('http://127.0.0.1:38123'), true);
    assert.equal(isAllowedOrigin('https://dev.latz.co.kr'), false, 'VERCEL_ENV 가 없으면 미리보기로 보지 않음');
  });
});

test('CI 해시: 비밀 키 HMAC — 키가 다르면 값이 다르고, Vercel 위에서 키가 없으면 실패', () => {
  const a = withEnv({ VERCEL: null, CI_HASH_KEY: 'k1' }, () => hashCi('CI-ABC'));
  const b = withEnv({ VERCEL: null, CI_HASH_KEY: 'k2' }, () => hashCi('CI-ABC'));
  const a2 = withEnv({ VERCEL: null, CI_HASH_KEY: 'k1' }, () => hashCi('CI-ABC'));
  assert.notEqual(a, b, '키가 다르면 다른 값 (공개 저장소만 보고 계산할 수 없음)');
  assert.equal(a, a2, '같은 키·같은 CI → 같은 값 (1인 1회 판정)');
  assert.equal(hashCi(null), null);
  assert.throws(() => withEnv({ VERCEL: '1', CI_HASH_KEY: null }, () => hashCi('CI-ABC')), (e) => e.code === 'server_misconfigured');
});
