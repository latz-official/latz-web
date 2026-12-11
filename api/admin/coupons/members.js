// 쿠폰 관리자: 회원 찾기 (staff 이상 + 2단계 인증). 화면: /admin/coupons/
// GET /api/admin/coupons/members?q=검색어   이메일, 이름, 전화, 주문번호, 회원 id. q 가 없으면 최근 가입순 20명
//   각 회원: 가입 방법, 가입일, 가입 경로(attribution, signupSource), 주문 요약, 쿠폰 목록
import { createHandler } from '../../_lib/http.js';
import { searchMembers } from '../../_orders/coupons.js';

export const GET = createHandler({
  auth: 'admin',
  rateLimit: [{ name: 'admin.coupons.members', by: 'user', limit: 120, windowSec: 60 }],
  async handler({ url, user, request }) {
    return await searchMembers({ q: url.searchParams.get('q'), admin: { userId: user.userId, email: user.email }, request });
  },
});
