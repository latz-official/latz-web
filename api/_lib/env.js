// 환경변수 읽기. 비밀 값은 오직 process.env 에서만 읽고, 값 자체는 절대 로그·응답에 쓰지 않는다.
import { ApiError } from './errors.js';

// 공개 값 (assets/js/config.js 와 같음). 환경변수로 덮어쓸 수 있음.
export const PUBLIC_DEFAULTS = Object.freeze({
  SUPABASE_URL: 'https://grffukkiktmidxyqcbwn.supabase.co',
  PORTONE_STORE_ID: 'store-cc0a6d08-8061-4532-8ed5-2397bb0f5092',
});

/** 필수 환경변수. 없으면 이름만 로그에 남기고 500(server_misconfigured). */
export function requireEnv(name) {
  const v = process.env[name];
  if (v == null || v === '') {
    console.error(JSON.stringify({ level: 'error', code: 'missing_env', name }));
    throw new ApiError(500, 'server_misconfigured');
  }
  return v;
}

/** 선택 환경변수. 공개 기본값이 있으면 그것을 씀. */
export function env(name, fallback) {
  const v = process.env[name];
  if (v != null && v !== '') return v;
  if (fallback !== undefined) return fallback;
  // 미리보기(Preview)에서 SUPABASE_URL 을 빠뜨리면 운영 DB 로 조용히 붙지 않게 막는다 (설계 7-1, 점검표 B5·B11)
  if (name === 'SUPABASE_URL' && process.env.VERCEL_ENV === 'preview') return requireEnv(name);
  return PUBLIC_DEFAULTS[name];
}

export const isProduction = () => process.env.VERCEL_ENV === 'production';
