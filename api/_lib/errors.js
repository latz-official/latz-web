// 오류 형식 (설계 4-1): 응답에 내부 정보·개인정보를 넣지 않는다.
// 모든 오류 응답은 { error: { code, message } } 한 가지 모양.
// code 는 브라우저가 분기에 쓰는 고정 문자열, message 는 사람이 읽는 짧은 한국어.

export class ApiError extends Error {
  /**
   * @param {number} status HTTP 상태
   * @param {string} code   고정 오류 코드 (예: 'unauthorized', 'needs_adult_verification')
   * @param {string} [message] 고객에게 보여도 되는 짧은 문장
   * @param {object} [extra] 응답에 함께 실을 공개 정보 (예: { retryAfter: 30 })
   */
  constructor(status, code, message, extra) {
    super(message || code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.publicMessage = message || DEFAULT_MESSAGES[code] || '요청을 처리하지 못했습니다.';
    this.extra = extra;
  }
}

const DEFAULT_MESSAGES = {
  bad_request: '요청 형식이 올바르지 않습니다.',
  unauthorized: '로그인이 필요합니다.',
  forbidden: '권한이 없습니다.',
  mfa_required: '2단계 인증이 필요합니다.',
  not_found: '찾을 수 없습니다.',
  method_not_allowed: '허용되지 않은 요청입니다.',
  origin_not_allowed: '허용되지 않은 요청입니다.',
  payload_too_large: '요청이 너무 큽니다.',
  rate_limited: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
  conflict: '이미 처리되었거나 처리할 수 없는 상태입니다.',
  server_misconfigured: '일시적인 문제가 생겼습니다. 잠시 후 다시 시도해 주세요.',
  upstream_error: '결제·인증 서비스와 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  internal_error: '일시적인 문제가 생겼습니다. 잠시 후 다시 시도해 주세요.',
};

export const badRequest = (code = 'bad_request', message, extra) => new ApiError(400, code, message, extra);
export const unauthorized = (message) => new ApiError(401, 'unauthorized', message);
export const forbidden = (code = 'forbidden', message) => new ApiError(403, code, message);
export const notFound = (message) => new ApiError(404, 'not_found', message);
export const conflict = (code = 'conflict', message, extra) => new ApiError(409, code, message, extra);

const BASE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

/** 정상 응답 */
export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...BASE_HEADERS, ...headers } });
}

/**
 * 어떤 예외든 공개해도 되는 응답으로 바꾼다. ApiError 가 아니면 500 + 고정 문구.
 * 로그에는 요청 ID·경로·오류 코드만 (이름·전화·주소·토큰 금지).
 */
export function errorResponse(err, ctx = {}) {
  const isApi = err instanceof ApiError;
  const status = isApi ? err.status : 500;
  const code = isApi ? err.code : 'internal_error';
  const message = isApi ? err.publicMessage : DEFAULT_MESSAGES.internal_error;
  if (!isApi || status >= 500) {
    // 스택은 남기되 메시지 안의 값은 남기지 않는다(외부 SDK 오류 문구에 값이 섞일 수 있음)
    console.error(JSON.stringify({
      level: 'error', requestId: ctx.requestId, path: ctx.path, code,
      errName: err && err.name, errCode: err && err.code, stack: err && err.stack ? String(err.stack).split('\n').slice(1, 6).join(' | ') : undefined,
    }));
  }
  const headers = {};
  if (err && err.extra && err.extra.retryAfter) headers['retry-after'] = String(err.extra.retryAfter);
  return json({ error: { code, message, ...(isApi && err.extra ? err.extra : {}) }, requestId: ctx.requestId }, status, headers);
}
