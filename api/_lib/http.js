// 모든 서버 함수 공통 검사 (설계 4-1) 를 한 곳에서.
//
// 사용 예 (api/orders/create.js):
//   import { createHandler } from '../_lib/http.js';
//   import { z } from 'zod';
//   const Body = z.object({ items: z.array(z.object({ sku: z.string(), qty: z.number().int().min(1).max(20) })).min(1) });
//   export const POST = createHandler({
//     auth: 'optional',                       // 'required' | 'optional' | 'none' | 'admin' | 'owner'
//     body: Body,                             // zod 스키마 (없으면 본문을 읽지 않음)
//     rateLimit: [{ name: 'orders.create', by: 'user', limit: 10, windowSec: 60 }],
//     idempotency: true,                      // Idempotency-Key 헤더 필수 (ctx.idempotencyKey)
//     async handler({ request, user, body, requestId }) { return { ok: true }; },
//   });
//
// Vercel Node.js 함수의 웹 표준 방식(export function POST(request: Request))을 쓴다.
// 핸들러가 Response 가 아닌 값을 돌려주면 200 JSON 으로 감싼다.
import { ApiError, errorResponse, json } from './errors.js';
import { env } from './env.js';
import { requireUser, optionalUser, requireAdmin } from './auth.js';
import { applyRateLimits } from './ratelimit.js';

export const DEFAULT_MAX_BODY = 16 * 1024; // 16KB

const DEFAULT_ORIGINS = [
  'https://latz.co.kr',
  'https://www.latz.co.kr',
];
// Vercel 미리보기 주소: 반드시 우리 팀 이름(workspace-8581)으로 끝나는 것만. 남이 'latz-web-아무거나' 프로젝트를
// 만들어도 맞지 않게 (261206 보안 점검). 배포별 주소 latz-<해시>-workspace-8581, 브랜치 주소 latz-web-git-<브랜치>-workspace-8581
const PREVIEW_ORIGIN = /^https:\/\/(?:latz-[a-z0-9]{9}|latz-web-[a-z0-9]{9}|latz-web-git-[a-z0-9-]{1,50})-workspace-8581\.vercel\.app$/;
// Preview 환경에 붙은 고정 도메인
const PREVIEW_HOSTS = ['https://dev.latz.co.kr'];
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/;

export function isAllowedOrigin(origin) {
  if (!origin) return false;
  const custom = env('ALLOWED_ORIGINS', '');
  const list = custom ? custom.split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_ORIGINS;
  if (list.includes(origin)) return true;
  // 미리보기 주소는 Preview 배포에서만 (VERCEL_ENV 가 비어 있는 경우를 '운영 아님'으로 보지 않음)
  if (process.env.VERCEL_ENV === 'preview' && (PREVIEW_HOSTS.includes(origin) || PREVIEW_ORIGIN.test(origin))) return true;
  // localhost 는 Vercel 밖(로컬 개발 서버)에서만
  if (!process.env.VERCEL && LOCAL_ORIGIN.test(origin)) return true;
  return false;
}

/**
 * 출처 확인. CORS 는 열지 않는다(같은 도메인에서만 호출).
 * - mode 'browser': Origin 이 있으면 허용 목록이어야 함. 쓰기 요청(POST 등)은 Origin 필수.
 * - mode 'none'   : 확인 안 함 (포트원 웹훅·Vercel 크론처럼 서버가 부르는 경우. 대신 서명·비밀 값으로 확인)
 */
export function checkOrigin(request, mode = 'browser') {
  if (mode === 'none') return;
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if (site === 'cross-site') throw new ApiError(403, 'origin_not_allowed');
  if (origin) {
    if (!isAllowedOrigin(origin)) throw new ApiError(403, 'origin_not_allowed');
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') throw new ApiError(403, 'origin_not_allowed');
}

/** 본문을 크기 제한 안에서 문자열로 읽는다 (웹훅 서명 검증용 원문도 이것으로) */
export async function readRawBody(request, maxBytes = DEFAULT_MAX_BODY) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > maxBytes) throw new ApiError(413, 'payload_too_large');
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { try { await reader.cancel(); } catch { /* 무시 */ } throw new ApiError(413, 'payload_too_large'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

/** JSON 본문 읽기 + (있으면) zod 스키마 검증. 알 수 없는 필드는 스키마가 걸러낸다. */
export async function readJson(request, schema, maxBytes = DEFAULT_MAX_BODY) {
  const ct = (request.headers.get('content-type') || '').toLowerCase();
  if (!ct.startsWith('application/json')) throw new ApiError(415, 'bad_request', '요청 형식이 올바르지 않습니다.');
  const raw = await readRawBody(request, maxBytes);
  let data;
  try { data = raw ? JSON.parse(raw) : {}; } catch { throw new ApiError(400, 'bad_request'); }
  if (!schema) return data;
  const r = schema.safeParse(data);
  if (!r.success) {
    // 어떤 칸이 틀렸는지(경로)만 알려주고 값은 돌려주지 않는다
    const fields = [...new Set(r.error.issues.map((i) => i.path.join('.')).filter(Boolean))].slice(0, 10);
    throw new ApiError(400, 'invalid_input', '입력값을 확인해 주세요.', { fields });
  }
  return r.data;
}

function newRequestId() {
  return Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(9))).toString('base64url');
}

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{16,80}$/;

/**
 * @param {{
 *   auth?: 'required'|'optional'|'none'|'admin'|'owner',
 *   origin?: 'browser'|'none',
 *   body?: import('zod').ZodTypeAny | 'raw' | null,
 *   maxBody?: number,
 *   rateLimit?: Array<{ name: string, by: 'user'|'ip', limit: number, windowSec: number }>,
 *   idempotency?: boolean,
 *   handler: (ctx: { request: Request, user: any, body: any, rawBody?: string, requestId: string, idempotencyKey?: string, url: URL }) => Promise<any>
 * }} opts
 */
export function createHandler(opts) {
  const { auth = 'required', origin = 'browser', body = null, maxBody = DEFAULT_MAX_BODY, rateLimit = [], idempotency = false, handler } = opts;
  return async function latzHandler(request) {
    const requestId = newRequestId();
    const url = new URL(request.url);
    try {
      checkOrigin(request, origin);

      let user = null;
      if (auth === 'required') user = await requireUser(request);
      else if (auth === 'optional') user = await optionalUser(request);
      else if (auth === 'admin') user = await requireAdmin(request, 'staff');
      else if (auth === 'owner') user = await requireAdmin(request, 'owner');

      await applyRateLimits(rateLimit, { request, user });

      let idempotencyKey;
      if (idempotency) {
        idempotencyKey = request.headers.get('idempotency-key') || '';
        if (!IDEMPOTENCY_KEY.test(idempotencyKey)) throw new ApiError(400, 'idempotency_key_required', '요청 형식이 올바르지 않습니다.');
      }

      let parsed;
      let rawBody;
      if (body === 'raw') rawBody = await readRawBody(request, maxBody);
      else if (body) parsed = await readJson(request, body, maxBody);

      const out = await handler({ request, user, body: parsed, rawBody, requestId, idempotencyKey, url });
      if (out instanceof Response) return out;
      return json(out ?? { ok: true });
    } catch (err) {
      return errorResponse(err, { requestId, path: url.pathname });
    }
  };
}

/** 허용되지 않은 메서드용 (한 파일에 POST 만 export 하면 Vercel 이 나머지를 405 로 처리하지만, 명시하고 싶을 때) */
export function methodNotAllowed(allowed) {
  return () => json({ error: { code: 'method_not_allowed', message: '허용되지 않은 요청입니다.' } }, 405, { allow: allowed.join(', ') });
}

/** Vercel 크론 호출 확인: Authorization: Bearer <CRON_SECRET> */
export function requireCron(request) {
  const secret = process.env.CRON_SECRET;
  const h = request.headers.get('authorization') || '';
  if (!secret || h !== `Bearer ${secret}`) throw new ApiError(401, 'unauthorized');
}
