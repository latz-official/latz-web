// F1 가입 완료 (설계 4-3): 필수 동의 기록 + 가입 완료 시각 + 가입 쿠폰(켜져 있을 때)
// 소셜 로그인·이메일 확인 직후 브라우저가 부른다. 이미 완료한 회원이면 그대로 성공(멱등).
// 261206: 로그인 이메일이 없는 회원(네이버)은 네이버 프로필 API로 이메일·이름을 채우고, 그래도 없으면 화면에서 받은 연락 이메일을 쓴다.
// 회원정보(profiles)의 빈칸만 채우고, 로그인 계정(auth.users)의 이메일은 바꾸지 않는다.
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { ApiError } from '../_lib/errors.js';
import { getServiceClient } from '../_lib/supabase.js';
import { POLICY_VERSIONS } from '../_lib/policy.js';
import { fetchNaverProfile, isNaverUser } from '../_lib/naver.js';

const short = (n) => z.string().max(n).optional();
const Visit = z.object({
  at: z.number().int().positive(),
  ref_host: short(100), utm_source: short(100), utm_medium: short(100), utm_campaign: short(100),
  utm_content: short(100), utm_term: short(100), ref: short(50), from: short(50),
  pages: z.array(z.object({ p: z.string().min(1).max(200), t: z.number().int().positive() }).strict()).max(40),
}).strict();

const Journey = z.array(Visit).min(1).max(30);
const SOURCE_RE = /^[a-z0-9_-]{1,20}$/;

const Body = z.object({
  consents: z.object({
    age_19: z.literal(true),
    terms: z.literal(true),
    privacy_notice: z.literal(true),
    marketing_use: z.boolean().optional(),
    ad_email: z.boolean().optional(),
    ad_kakao: z.boolean().optional(),
  }).strict(),
  versions: z.object({
    terms: z.string().max(40),
    privacy: z.string().max(40),
    marketing: z.string().max(40).optional(),
  }).strict(),
  // 네이버 접근 토큰 (Supabase 세션의 provider_token). 네이버 회원일 때만 쓰고 저장하지 않는다
  naver_token: z.string().min(1).max(2000).optional(),
  // 로그인 이메일이 없는 회원이 직접 적은 연락 이메일 (주문·배송 안내용)
  contact_email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/).optional(),
  // 가입 경로 (ga.js 가 첫 방문 때 적어 둔 값). 모두 짧은 글자, 모르는 칸은 거부
  attribution: z.object({
    landing: z.string().max(100).optional(), ref_host: z.string().max(100).optional(),
    utm_source: z.string().max(100).optional(), utm_medium: z.string().max(100).optional(), utm_campaign: z.string().max(100).optional(),
    utm_content: z.string().max(100).optional(), utm_term: z.string().max(100).optional(),
    ref: z.string().max(100).optional(), from: z.string().max(100).optional(), at: z.string().max(20).optional(),
  }).strict().optional(),
  // 261215 가입 화면 출처 (예: 'wadiz' = 와디즈 동봉물 QR). 회원 정보에 못 적었을 때만 쓰인다. 경로에 맞는 가입 쿠폰을 DB 가 고른다
  //   모양이 틀리면 경로 없음으로 보고 가입은 계속한다
  source: z.string().max(40).optional(),
  // 261215 가입 전 방문 기록 (ga.js 의 latz_journey). 오래된 것부터 최대 30번, 방문마다 본 페이지 최대 40개
  //   모양이 틀리면 기록만 버리고 가입은 계속한다 (아래 Journey.safeParse)
  journey: z.unknown().optional(),
  // 261215 방문자 번호 (ga.js 의 latz_vid). 방문 기록(site_pageviews)과 이 회원을 잇는다
  visitorId: z.unknown().optional(),
}).strict();

/** 로그인 이메일이 없는 회원의 회원정보 빈칸 채우기. 채운 뒤에도 이메일이 없으면 true */
async function fillMissingContact(user, body) {
  if (user.email) return false;
  const naver = body.naver_token && isNaverUser(user.claims) ? await fetchNaverProfile(body.naver_token) : null;
  const email = body.contact_email || (naver && naver.email) || null;
  const name = (naver && naver.name) || null;
  const svc = getServiceClient();
  const { data: cur, error: re } = await svc.from('profiles').select('email,display_name').eq('user_id', user.userId).maybeSingle();
  if (re) { console.error(JSON.stringify({ level: 'error', code: 'profile_read_failed', pgCode: re.code })); return true; }
  const patch = {};
  if (email && !(cur && cur.email)) patch.email = email;
  if (name && !(cur && cur.display_name)) patch.display_name = name;
  if (Object.keys(patch).length) {
    const { error: ue } = await svc.from('profiles').update(patch).eq('user_id', user.userId);
    if (ue) { console.error(JSON.stringify({ level: 'error', code: 'profile_fill_failed', pgCode: ue.code })); return !(cur && cur.email); }
  }
  return !(patch.email || (cur && cur.email));
}

export const POST = createHandler({
  auth: 'required',
  body: Body,
  maxBody: 64 * 1024, // 261215 방문 기록(journey) 때문에 늘림. 브라우저는 40KB 안으로 줄여 보낸다
  rateLimit: [{ name: 'account.complete_signup', by: 'user', limit: 10, windowSec: 60 }],
  async handler({ user, body }) {
    // 화면이 보여 준 문구 버전이 지금 시행 버전과 다르면 새로고침 요청
    if (body.versions.terms !== POLICY_VERSIONS.terms || body.versions.privacy !== POLICY_VERSIONS.privacy) {
      throw new ApiError(409, 'policy_version_outdated', '약관이 바뀌었습니다. 새로고침 후 다시 동의해 주세요.');
    }
    const { data, error } = await getServiceClient().rpc('complete_signup', {
      p_user_id: user.userId,
      p_consents: body.consents,
      p_terms_version: POLICY_VERSIONS.terms,
      p_privacy_version: POLICY_VERSIONS.privacy,
      p_marketing_version: POLICY_VERSIONS.marketing,
      ...(body.source && SOURCE_RE.test(body.source) ? { p_source: body.source } : {}),
    });
    if (error) {
      console.error(JSON.stringify({ level: 'error', code: 'complete_signup_failed', pgCode: error.code }));
      if (error.code === '23514') throw new ApiError(400, 'required_consents_missing', '필수 항목에 동의해 주세요.');
      throw new ApiError(500, 'internal_error');
    }
    // 가입 경로 기록도 가입을 막지 않는다 (첫 기록만 남고, 실패해도 가입은 성공)
    const journey = body.journey === undefined ? null : Journey.safeParse(body.journey);
    if (journey && !journey.success) console.error(JSON.stringify({ level: 'warn', code: 'journey_rejected' }));
    if ((body.attribution || (journey && journey.success)) && !(data && data.already)) {
      try {
        const input = { ...(body.attribution || {}), ...(journey && journey.success ? { journey: journey.data } : {}) };
        const { error: ae } = await getServiceClient().rpc('record_signup_attribution', { p_user_id: user.userId, p_input: input });
        if (ae) console.error(JSON.stringify({ level: 'error', code: 'attribution_failed', pgCode: ae.code }));
      } catch { /* 무시 */ }
    }
    // 261215 방문자 번호 ↔ 회원 (방문 → 가입 추적). 이미 가입한 회원이 다시 불러도 같은 짝은 한 번만 남는다
    if (typeof body.visitorId === 'string' && /^[0-9a-f-]{36}$/i.test(body.visitorId)) {
      try {
        const { error: le } = await getServiceClient().rpc('link_visitor_signup', { p_user_id: user.userId, p_visitor_id: body.visitorId });
        if (le) console.error(JSON.stringify({ level: 'error', code: 'visitor_link_failed', pgCode: le.code }));
      } catch { /* 무시 */ }
    }
    // 연락처 채우기는 가입을 막지 않는다 (실패하면 needsEmail 로 알려 마이페이지에서 입력받음)
    let needsEmail = false;
    try { needsEmail = await fillMissingContact(user, body); } catch { needsEmail = !user.email; }
    return { ok: true, already: !!(data && data.already), coupon: (data && data.coupon) || null,
             coupons: (data && Array.isArray(data.coupons) && data.coupons) || [], needsEmail };
  },
});
