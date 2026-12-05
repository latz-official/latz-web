// Supabase 서버 클라이언트 (비밀 키 = RLS 우회).
// - 비밀 키는 환경변수 SUPABASE_SECRET_KEY 에서만 읽는다. 코드·저장소·로그에 값 금지.
// - RLS 를 우회하므로 "이 회원이 이 행을 만져도 되는가"는 호출하는 함수가 직접 검사해야 한다(설계 3-1 ③).
// - 여러 표를 한꺼번에 바꾸는 일은 security definer RPC(service_role 만 실행 가능) 한 번으로.
import { createClient } from '@supabase/supabase-js';
import { env, requireEnv } from './env.js';
import { ApiError } from './errors.js';

let cached;

export function getServiceClient() {
  if (cached) return cached;
  const url = env('SUPABASE_URL');
  const key = requireEnv('SUPABASE_SECRET_KEY');
  cached = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { 'x-client-info': 'latz-api' } },
  });
  return cached;
}

/** 시험용: 캐시 비우기 */
export function _resetServiceClient() { cached = undefined; }

/**
 * Supabase 응답의 error 를 공개해도 되는 ApiError 로 바꾼다.
 * DB 오류 문구에는 값이 섞일 수 있어 code 만 로그에 남긴다.
 */
export function unwrap({ data, error }, ctx = 'db') {
  if (error) {
    console.error(JSON.stringify({ level: 'error', code: 'db_error', ctx, pgCode: error.code }));
    throw new ApiError(500, 'internal_error');
  }
  return data;
}

/** RPC 호출 + unwrap */
export async function rpc(name, args) {
  return unwrap(await getServiceClient().rpc(name, args), `rpc:${name}`);
}
