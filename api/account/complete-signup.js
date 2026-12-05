// F1 가입 완료 (설계 4-3): 필수 동의 기록 + 가입 완료 시각 + 가입 쿠폰(켜져 있을 때)
// 소셜 로그인·이메일 확인 직후 브라우저가 부른다. 이미 완료한 회원이면 그대로 성공(멱등).
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { ApiError } from '../_lib/errors.js';
import { getServiceClient } from '../_lib/supabase.js';
import { POLICY_VERSIONS } from '../_lib/policy.js';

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
}).strict();

export const POST = createHandler({
  auth: 'required',
  body: Body,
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
    });
    if (error) {
      console.error(JSON.stringify({ level: 'error', code: 'complete_signup_failed', pgCode: error.code }));
      if (error.code === '23514') throw new ApiError(400, 'required_consents_missing', '필수 항목에 동의해 주세요.');
      throw new ApiError(500, 'internal_error');
    }
    return { ok: true, already: !!(data && data.already), coupon: (data && data.coupon) || null };
  },
});
