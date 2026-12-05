// 주문서 첫 화면용 회원 정보: 주문자 기본값(이름·연락처·이메일), 저장 배송지, 성인 인증 유효기간, 가입 동의 여부
// 비회원은 부르지 않는다 (로그인 필수)
import { createHandler } from '../_lib/http.js';
import { ApiError } from '../_lib/errors.js';
import { getServiceClient } from '../_lib/supabase.js';

export const GET = createHandler({
  auth: 'required',
  rateLimit: [{ name: 'orders.checkout_info', by: 'user', limit: 60, windowSec: 60 }],
  async handler({ user }) {
    const sb = getServiceClient();
    const [prof, adult, addr] = await Promise.all([
      sb.from('profiles').select('display_name, email, phone, signup_completed_at').eq('user_id', user.userId).maybeSingle(),
      sb.from('adult_verifications').select('valid_until').eq('user_id', user.userId).maybeSingle(),
      sb.from('addresses').select('id, label, recipient, phone, postcode, address1, address2, memo, is_default')
        .eq('user_id', user.userId).order('is_default', { ascending: false }).order('updated_at', { ascending: false }),
    ]);
    if (prof.error || adult.error || addr.error) throw new ApiError(500, 'internal_error');
    const p = prof.data || {};
    const validUntil = adult.data && new Date(adult.data.valid_until) > new Date() ? adult.data.valid_until : null;
    return {
      signupCompleted: !!p.signup_completed_at,
      orderer: { name: p.display_name || '', phone: p.phone || '', email: p.email || user.email || '' },
      adult: { verified: !!validUntil, validUntil },
      addresses: addr.data || [],
    };
  },
});
