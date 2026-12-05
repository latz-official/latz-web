// F4 본인인증 확인: 포트원에 결과를 직접 조회 → 생년월일로 한국 시간 오늘 기준 만 19세 이상인지 판정.
//  - 회원: adult_verifications 에 1년 유효로 저장 (재인증 시 덮어씀)
//  - 비회원: 이 인증 요청에 "성인 확인됨" 표시 → 30분 안에 주문 1건에 사용 (D6, 주문마다 인증)
// 이름·생년월일·전화·DI 는 저장하지 않고 버린다 (응답에도 싣지 않음). CI 는 원문 대신 일방향 해시만 저장
// → 첫 주문 10% 할인 1인 1회 판정 (회원 member_identity / 비회원 이 인증 요청 줄)
// 시험용 우회: 본인인증 채널 키가 없을 때 로컬(localhost)+LATZ_IDENTITY_TEST_BYPASS=1 에서만 testBirthDate 로 판정.
//             Vercel(미리보기·운영)에서는 identityTestBypassAllowed() 가 언제나 false → 'test-iv-' ID 는 거부
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { ApiError } from '../_lib/errors.js';
import { getServiceClient } from '../_lib/supabase.js';
import { summarizeIdentity, isAtLeastAge } from '../_lib/portone.js';
import { portone } from '../_orders/deps.js';
import { PortoneId, Secret, hashCi, hashSecret, identityTestBypassAllowed, TEST_IDENTITY_PREFIX } from '../_orders/common.js';

const Body = z.object({
  identityVerificationId: PortoneId,
  guestKey: Secret.optional(),
  testBirthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),   // 시험용 우회에서만
  testCi: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/).optional(),          // 시험용 우회에서만 (같은 사람 흉내)
}).strict();

const WINDOW_MS = 30 * 60 * 1000;

export const POST = createHandler({
  auth: 'optional',
  body: Body,
  rateLimit: [{ name: 'identity.confirm', by: 'user', limit: 20, windowSec: 3600 }],
  async handler({ request, user, body }) {
    const sb = getServiceClient();
    const { data: req, error } = await sb.from('identity_requests')
      .select('id, user_id, guest_key_hash, created_at, verified_at, adult_ok, consumed_at')
      .eq('id', body.identityVerificationId).maybeSingle();
    if (error) throw new ApiError(500, 'internal_error');

    // 이 회원(이 브라우저)이 시작한 인증인지
    const mine = req && (user ? req.user_id === user.userId
      : (!!body.guestKey && req.guest_key_hash === hashSecret('guest', body.guestKey)));
    if (!mine) throw new ApiError(404, 'not_found', '인증 요청을 찾을 수 없습니다. 다시 인증해 주세요.');
    if (Date.now() - new Date(req.created_at).getTime() > WINDOW_MS) {
      return { verified: false, reason: 'expired' };
    }
    if (req.consumed_at && user) {
      return await memberStatus(sb, user.userId);   // 이미 반영됨 (두 번 눌림)
    }
    if (req.verified_at && !user) {
      return req.adult_ok ? { verified: true, adult: true } : { verified: false, reason: 'under_19' };
    }

    // 결과 판정
    let summary;
    const isTest = req.id.startsWith(TEST_IDENTITY_PREFIX);
    if (isTest) {
      if (!identityTestBypassAllowed(request) || !body.testBirthDate) throw new ApiError(403, 'forbidden');
      summary = { verified: true, adult: isAtLeastAge(body.testBirthDate, 19), method: 'test_bypass',
        ciHash: hashCi(`test:${body.testCi || body.testBirthDate}`) };
    } else {
      const iv = await portone.getIdentityVerification(req.id);
      if (!iv || (iv.id && iv.id !== req.id)) throw new ApiError(400, 'identity_mismatch');
      const s = summarizeIdentity(iv);
      summary = { verified: s.verified, adult: s.adult, reason: s.reason, method: 'portone_identity',
        ciHash: hashCi(iv.verifiedCustomer && iv.verifiedCustomer.ci) };
    }
    if (!summary.verified) return { verified: false, reason: summary.reason || 'not_verified' };

    const now = new Date().toISOString();
    if (!summary.adult) {
      await sb.from('identity_requests').update({ verified_at: now, adult_ok: false, consumed_at: user ? now : null }).eq('id', req.id);
      return { verified: false, reason: 'under_19' };
    }

    if (user) {
      const validUntil = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString();
      const { error: e1 } = await sb.from('adult_verifications').upsert({
        user_id: user.userId, verified_at: now, valid_until: validUntil, method: summary.method, portone_verification_id: req.id,
      }, { onConflict: 'user_id' });
      if (e1) {
        console.error(JSON.stringify({ level: 'error', code: 'adult_save_failed', pgCode: e1.code }));
        throw new ApiError(e1.code === '23505' ? 409 : 500, e1.code === '23505' ? 'conflict' : 'internal_error');
      }
      if (summary.ciHash) {
        const { error: e2 } = await sb.from('member_identity').upsert({ user_id: user.userId, ci_hash: summary.ciHash, verified_at: now }, { onConflict: 'user_id' });
        if (e2) console.error(JSON.stringify({ level: 'error', code: 'member_identity_save_failed', pgCode: e2.code }));
      }
      await sb.from('identity_requests').update({ verified_at: now, adult_ok: true, consumed_at: now }).eq('id', req.id);
      return { verified: true, adult: true, validUntil };
    }
    await sb.from('identity_requests').update({ verified_at: now, adult_ok: true, ci_hash: summary.ciHash || null }).eq('id', req.id);
    return { verified: true, adult: true };
  },
});

async function memberStatus(sb, userId) {
  const { data } = await sb.from('adult_verifications').select('valid_until').eq('user_id', userId).maybeSingle();
  if (data && new Date(data.valid_until) > new Date()) return { verified: true, adult: true, validUntil: data.valid_until };
  return { verified: false, reason: 'under_19' };
}
