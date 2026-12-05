// 로그인 토큰 검증 (설계 1-3, 4-1).
// 브라우저는 Authorization: Bearer <Supabase access token> 을 보낸다.
// 회원 ID 는 검증된 토큰의 sub 에서만 읽는다. 요청 본문의 user_id 는 절대 쓰지 않는다.
//
// 1순위: Supabase 서명 키(JWKS, 비대칭 ES256/RS256)로 로컬 검증 — 네트워크 왕복 없음
// 2순위: JWKS 로 검증할 수 없는 토큰(옛 HS256 공유 비밀 방식 프로젝트)은 Supabase Auth 에 직접 물어봄
import { createRemoteJWKSet, jwtVerify, decodeProtectedHeader, errors as joseErrors } from 'jose';
import { env } from './env.js';
import { ApiError, unauthorized, forbidden } from './errors.js';
import { getServiceClient } from './supabase.js';

let jwks;
let jwksUrl;
function getJwks() {
  const base = env('SUPABASE_URL');
  const url = `${base}/auth/v1/.well-known/jwks.json`;
  if (!jwks || jwksUrl !== url) {
    jwks = createRemoteJWKSet(new URL(url), { cooldownDuration: 30_000, cacheMaxAge: 10 * 60_000 });
    jwksUrl = url;
  }
  return jwks;
}

/** 시험용 */
export function _resetJwks() { jwks = undefined; jwksUrl = undefined; }

export function bearerToken(request) {
  const h = request.headers.get('authorization') || '';
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i.exec(h.trim());
  return m ? m[1] : null;
}

/**
 * @typedef {{ userId: string, email: string|null, aal: 'aal1'|'aal2', sessionId: string|null,
 *             isAnonymous: boolean, authTime: number|null, claims: object }} AuthUser
 */

/** 토큰을 검증하고 회원 정보를 돌려준다. 실패하면 401. */
export async function verifyAccessToken(token) {
  if (!token) throw unauthorized();
  const issuer = `${env('SUPABASE_URL')}/auth/v1`;

  let alg;
  try { alg = decodeProtectedHeader(token).alg; } catch { throw unauthorized(); }

  if (alg && alg !== 'HS256') {
    try {
      const { payload } = await jwtVerify(token, getJwks(), {
        issuer, audience: 'authenticated', algorithms: ['ES256', 'RS256', 'EdDSA'],
      });
      return toAuthUser(payload);
    } catch (e) {
      if (e instanceof joseErrors.JWTExpired) throw new ApiError(401, 'token_expired', '로그인이 만료되었습니다. 다시 로그인해 주세요.');
      if (!(e instanceof joseErrors.JWKSNoMatchingKey) && !(e instanceof joseErrors.JWKSTimeout)) throw unauthorized();
      // 키를 못 찾았거나 시간 초과 → 2순위로
    }
  }

  // 2순위: Supabase Auth 서버에 확인 (HS256 프로젝트, 또는 JWKS 장애)
  const { data, error } = await getServiceClient().auth.getUser(token);
  if (error || !data || !data.user) throw unauthorized();
  // getUser 는 aal·세션 클레임을 주지 않으므로 페이로드는 디코드해서 보조로만 쓴다(서명은 위에서 서버가 확인함)
  let claims = {};
  try { claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')); } catch { /* 무시 */ }
  if (claims.sub !== data.user.id) throw unauthorized();
  return toAuthUser(claims, data.user.email);
}

function toAuthUser(p, emailOverride) {
  if (!p || typeof p.sub !== 'string' || p.role !== 'authenticated') throw unauthorized();
  return {
    userId: p.sub,
    email: emailOverride ?? (typeof p.email === 'string' ? p.email : null),
    aal: p.aal === 'aal2' ? 'aal2' : 'aal1',
    sessionId: typeof p.session_id === 'string' ? p.session_id : null,
    isAnonymous: p.is_anonymous === true,
    // 마지막으로 실제 로그인(비밀번호·소셜·OTP)한 시각. 탈퇴 등 "최근 로그인" 검사용 (설계 F2)
    authTime: latestAmrTime(p.amr) ?? (typeof p.iat === 'number' ? p.iat : null),
    claims: p,
  };
}

function latestAmrTime(amr) {
  if (!Array.isArray(amr)) return null;
  const ts = amr.map((a) => (a && typeof a.timestamp === 'number' ? a.timestamp : 0)).filter(Boolean);
  return ts.length ? Math.max(...ts) : null;
}

/** 로그인 필수. 익명 로그인 계정은 회원으로 치지 않음. */
export async function requireUser(request) {
  const u = await verifyAccessToken(bearerToken(request));
  if (u.isAnonymous) throw unauthorized();
  return u;
}

/** 로그인 선택 (비회원 구매 D6: 토큰이 있으면 회원, 없으면 비회원). 토큰이 있는데 틀리면 401. */
export async function optionalUser(request) {
  const t = bearerToken(request);
  if (!t) return null;
  const u = await verifyAccessToken(t);
  return u.isAnonymous ? null : u;
}

/** 최근 N초 안에 실제 로그인했는지 (탈퇴 등 민감 작업) */
export function requireRecentLogin(user, maxAgeSec = 600) {
  const now = Math.floor(Date.now() / 1000);
  if (!user.authTime || now - user.authTime > maxAgeSec) {
    throw new ApiError(401, 'reauth_required', '보안을 위해 다시 로그인해 주세요.');
  }
}

const ROLE_RANK = { staff: 1, owner: 2 };

/**
 * 관리자 확인 (설계 3-1 ④, 7-3): 토큰 aal2(2단계 인증 완료) + admin_roles 에 역할 있음.
 * @param {'staff'|'owner'} minRole
 * @returns {Promise<AuthUser & { role: 'staff'|'owner' }>}
 */
const ADMIN_SESSION_MAX_SEC = 8 * 3600; // 설계 7-3·점검표 B17: 관리자 세션 8시간

export async function requireAdmin(request, minRole = 'staff') {
  const u = await requireUser(request);
  if (u.aal !== 'aal2') throw new ApiError(403, 'mfa_required');
  // 마지막 실제 로그인 후 8시간이 지나면 다시 로그인 (토큰 갱신만으로 계속 쓰지 못하게)
  if (!u.authTime || Math.floor(Date.now() / 1000) - u.authTime > ADMIN_SESSION_MAX_SEC) {
    throw new ApiError(401, 'reauth_required', '보안을 위해 다시 로그인해 주세요.');
  }
  // 서명만 보는 로컬 검증은 강제 로그아웃·계정 삭제를 토큰 만료(최대 1시간)까지 모르므로, 관리자는 Auth 서버에 세션을 한 번 더 확인
  const { data: g, error: ge } = await getServiceClient().auth.getUser(bearerToken(request));
  if (ge || !g || !g.user || g.user.id !== u.userId) throw unauthorized();
  const { data, error } = await getServiceClient()
    .from('admin_roles').select('role').eq('user_id', u.userId).maybeSingle();
  if (error) throw new ApiError(500, 'internal_error');
  if (!data || (ROLE_RANK[data.role] || 0) < ROLE_RANK[minRole]) throw forbidden();
  return { ...u, role: data.role };
}
