// F2 회원 탈퇴 (설계 4-3, 전자상거래법 제21조의2: 가입만큼 쉽게)
// 최근 10분 안에 로그인한 세션만. 진행 중 주문이 있으면 거절.
// 순서: DB 정리 RPC(주문은 회원 연결만 끊고 5년 보존, 나머지 삭제) → auth 계정 삭제(소셜 연결 포함)
import { z } from 'zod';
import { createHandler } from '../_lib/http.js';
import { ApiError } from '../_lib/errors.js';
import { requireRecentLogin } from '../_lib/auth.js';
import { getServiceClient } from '../_lib/supabase.js';

const Body = z.object({ confirm: z.literal(true) }).strict();

export const POST = createHandler({
  auth: 'required',
  body: Body,
  rateLimit: [{ name: 'account.delete', by: 'user', limit: 5, windowSec: 3600 }],
  async handler({ user }) {
    requireRecentLogin(user, 600);
    const sb = getServiceClient();
    const { data, error } = await sb.rpc('delete_account_data', { p_user_id: user.userId });
    if (error) {
      console.error(JSON.stringify({ level: 'error', code: 'delete_account_data_failed', pgCode: error.code }));
      throw new ApiError(500, 'internal_error');
    }
    if (!data || data.ok !== true) {
      throw new ApiError(409, 'orders_in_progress', '배송이 끝나지 않은 주문이 있어 지금은 탈퇴할 수 없습니다. 배송 완료 후 다시 시도하거나 카카오톡 채널로 문의해 주세요.', { count: data && data.count });
    }
    const del = await sb.auth.admin.deleteUser(user.userId);
    if (del.error) {
      console.error(JSON.stringify({ level: 'error', code: 'auth_delete_failed', status: del.error.status }));
      throw new ApiError(500, 'internal_error');
    }
    return { ok: true };
  },
});
