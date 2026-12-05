// F3 본인인증 시작: 추측할 수 없는 인증 ID 를 서버가 만들어 이 회원(또는 이 비회원 브라우저)에 묶는다.
// 브라우저는 받은 ID 로 PortOne.requestIdentityVerification({ storeId, identityVerificationId, channelKey }) 를 연다.
// 남이 만든 인증 ID 로 성인 처리하는 것을 막기 위함 (설계 F3, D6)
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { ApiError } from '../_lib/errors.js';
import { getServiceClient } from '../_lib/supabase.js';
import { newPortoneId } from '../_lib/portone.js';
import { Secret, hashSecret, identityTestBypassAllowed, TEST_IDENTITY_PREFIX } from '../_orders/common.js';

const Body = z.object({
  guestKey: Secret.optional(),        // 비회원: 이 브라우저 탭이 만든 임시 비밀 값 (sessionStorage)
}).strict();

export const POST = createHandler({
  auth: 'optional',
  body: Body,
  rateLimit: [{ name: 'identity.start', by: 'user', limit: 10, windowSec: 3600 }],
  async handler({ request, user, body }) {
    const sb = getServiceClient();
    const row = {};
    if (user) {
      const { data: prof, error } = await sb.from('profiles').select('signup_completed_at').eq('user_id', user.userId).maybeSingle();
      if (error) throw new ApiError(500, 'internal_error');
      if (!prof || !prof.signup_completed_at) throw new ApiError(403, 'signup_incomplete', '회원가입 동의를 먼저 마쳐 주세요.');
      row.user_id = user.userId;
    } else {
      if (!body.guestKey) throw new ApiError(400, 'invalid_input', '입력값을 확인해 주세요.', { fields: ['guestKey'] });
      row.guest_key_hash = hashSecret('guest', body.guestKey);
    }
    const testBypass = identityTestBypassAllowed(request);
    row.id = testBypass ? `${TEST_IDENTITY_PREFIX}${newPortoneId('x').slice(2)}`.slice(0, 64) : newPortoneId('iv');
    const { error } = await sb.from('identity_requests').insert(row);
    if (error) {
      console.error(JSON.stringify({ level: 'error', code: 'identity_start_failed', pgCode: error.code }));
      throw new ApiError(500, 'internal_error');
    }
    return { identityVerificationId: row.id, testBypass };
  },
});
