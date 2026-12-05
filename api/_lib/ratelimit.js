// 호출 제한 (설계 4-1: 회원별·IP별, 예: 주문 생성 분당 10회, 본인인증 시작 시간당 5회).
// 서버 함수는 매번 새로 뜰 수 있어 메모리 카운터가 소용없으므로 DB(rate_limit_hits + hit_rate_limit RPC)에 센다.
// IP·회원 ID 는 소금 친 해시로만 저장한다(원문 IP 를 남기지 않음).
import { createHash } from 'node:crypto';
import { env, requireEnv } from './env.js';
import { ApiError } from './errors.js';
import { getServiceClient } from './supabase.js';

export function clientIp(request) {
  // Vercel 은 x-forwarded-for 첫 값에 실제 접속 IP 를 넣고, 바깥에서 넣은 값은 덮어쓴다
  const xff = request.headers.get('x-forwarded-for') || '';
  const first = xff.split(',')[0].trim();
  return first || request.headers.get('x-real-ip') || '0.0.0.0';
}

let warned = false;
export function hashKey(raw) {
  // 공개 저장소의 기본 소금으로는 IP 해시를 되돌릴 수 있으므로 Vercel 위에서는 환경변수 필수 (261206 보안 점검)
  // 다만 값을 빠뜨려도 이미 운영 중인 가입·탈퇴가 500 이 되지 않게, 공개되지 않은 서버 키에서 소금을 만든다 (오류 로그로 알림)
  let salt = env('RATE_LIMIT_SALT', '');
  if (!salt && process.env.VERCEL) {
    if (!warned) { warned = true; console.error(JSON.stringify({ level: 'error', code: 'missing_env', name: 'RATE_LIMIT_SALT', fallback: 'derived' })); }
    salt = createHash('sha256').update(`rl-salt:${requireEnv('SUPABASE_SECRET_KEY')}`).digest('base64url');
  }
  if (!salt) salt = 'latz-rl';
  return createHash('sha256').update(`${salt}:${raw}`).digest('base64url').slice(0, 32);
}

/**
 * 한 번 세고, 한도를 넘으면 429.
 * @param {{ name: string, subject: string, limit: number, windowSec: number }} o
 *   name: 'orders.create' 같은 이름, subject: 'user:<id>' 또는 'ip:<ip>'
 */
export async function rateLimit({ name, subject, limit, windowSec, failClosed = false }) {
  const key = `${name}:${hashKey(subject)}`;
  const { data, error } = await getServiceClient().rpc('hit_rate_limit', {
    p_key: key, p_window_seconds: windowSec, p_max: limit,
  });
  if (error) {
    // 제한 장치 고장으로 주문이 막히면 안 되므로 통과시키되 기록한다 (fail-open)
    console.error(JSON.stringify({ level: 'error', code: 'rate_limit_unavailable', name, pgCode: error.code }));
    // 추측 공격을 막는 제한(비회원 주문 조회 등)은 장치가 고장 나면 막는 쪽으로
    if (failClosed) throw new ApiError(503, 'rate_limited');
    return { allowed: true, degraded: true };
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (row && row.allowed === false) {
    throw new ApiError(429, 'rate_limited', undefined, { retryAfter: Math.max(1, row.retry_after_seconds || windowSec) });
  }
  return { allowed: true, remaining: row ? row.remaining : undefined };
}

/**
 * 여러 규칙을 차례로 적용. by: 'user' (로그인 회원, 없으면 IP로) | 'ip'
 * @param {Array<{ name: string, by: 'user'|'ip', limit: number, windowSec: number, failClosed?: boolean }>} rules
 */
export async function applyRateLimits(rules, { request, user }) {
  for (const r of rules || []) {
    const subject = r.by === 'user' && user ? `user:${user.userId}` : `ip:${clientIp(request)}`;
    await rateLimit({ name: r.name, subject, limit: r.limit, windowSec: r.windowSec, failClosed: r.failClosed });
  }
}
