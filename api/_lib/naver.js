// 네이버 회원 프로필 (261206). 네이버 OIDC 토큰에는 고유번호(sub)만 있고 이메일·이름이 없다.
// 이메일·이름은 네이버 전용 API(/v1/nid/me)에만 있어서, 가입 마무리 때 서버가 네이버 접근 토큰으로 한 번 불러 채운다.
// 토큰 값은 로그·응답에 절대 쓰지 않는다. 실패해도 가입은 막지 않는다(빈칸으로 두고 화면에서 입력받음).

const NAVER_ME = 'https://openapi.naver.com/v1/nid/me';
export const NAVER_PROVIDER = 'custom:naver';

/** 토큰 클레임의 로그인 방법이 네이버인지 */
export function isNaverUser(claims) {
  const am = claims && claims.app_metadata;
  if (!am) return false;
  if (am.provider === NAVER_PROVIDER) return true;
  return Array.isArray(am.providers) && am.providers.includes(NAVER_PROVIDER);
}

/** 이메일·이름 정리. 이상한 값은 버린다 */
export function pickNaverProfile(json) {
  const r = json && json.resultcode === '00' && json.response;
  if (!r || typeof r !== 'object') return null;
  const email = typeof r.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email) && r.email.length <= 254 ? r.email.toLowerCase() : null;
  const rawName = typeof r.name === 'string' && r.name.trim() ? r.name : (typeof r.nickname === 'string' ? r.nickname : '');
  const name = rawName.trim().slice(0, 40) || null;
  return email || name ? { email, name } : null;
}

/**
 * @param {string} accessToken 네이버 접근 토큰 (Supabase 세션의 provider_token)
 * @returns {Promise<{email: string|null, name: string|null}|null>}
 */
export async function fetchNaverProfile(accessToken, { fetchImpl = fetch, timeoutMs = 3000 } = {}) {
  if (typeof accessToken !== 'string' || !accessToken || accessToken.length > 2000) return null;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(NAVER_ME, { headers: { authorization: `Bearer ${accessToken}` }, signal: ac.signal });
    if (!res.ok) {
      console.error(JSON.stringify({ level: 'warning', code: 'naver_profile_http', status: res.status }));
      return null;
    }
    return pickNaverProfile(await res.json());
  } catch (e) {
    console.error(JSON.stringify({ level: 'warning', code: 'naver_profile_failed', errName: e && e.name }));
    return null;
  } finally {
    clearTimeout(t);
  }
}
