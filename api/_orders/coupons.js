// 쿠폰 관리자 서버 함수 (화면 /admin/coupons/ 가 api/admin/coupons/* 를 거쳐 부른다)
//   searchMembers({ q, admin, request })      회원 찾기 + 가입 경로 + 쿠폰 + 주문 요약 → DB 함수 admin_search_members
//   grantCoupons({ ..., admin, request })     한 회원에게 쿠폰 N장 발급 → DB 함수 admin_grant_coupons
//   revokeCoupon({ issueId, admin, request }) 안 쓴 쿠폰 회수 → DB 함수 admin_revoke_coupon
// 개인정보 원문(이메일, 이름, 전화)은 작업 기록 detail 에 넣지 않는다 (건수, 종류, 값만)
import { ApiError } from '../_lib/errors.js';
import { logAdminAction } from '../_lib/audit.js';
import { callRpc } from './common.js';

const GRANT_ERRORS = {
  invalid_input: [400, '입력값을 확인해 주세요. 장수 1~10, 퍼센트 1~100, 정액 100원 이상, 유효기간 1~365일, 이름 50자까지입니다.'],
  not_found: [404, '회원을 찾을 수 없습니다.'],
};
const REVOKE_ERRORS = {
  invalid_input: [400, '입력값을 확인해 주세요.'],
  not_found: [404, '쿠폰을 찾을 수 없습니다.'],
  invalid_status: [409, '사용 가능한 쿠폰만 회수할 수 있습니다. 새로고침해 주세요.'],
};

function fail(r, table) {
  const code = (r && r.error) || 'conflict';
  const [status, message] = table[code] || [409, undefined];
  return new ApiError(status, code, message, r && r.status ? { status: r.status } : undefined);
}

export async function searchMembers({ q, admin, request }) {
  const text = String(q || '').trim().slice(0, 80);
  const members = await callRpc('admin_search_members', { p_q: text || null, p_limit: 20 });
  if (!Array.isArray(members)) throw new ApiError(500, 'internal_error');
  // 회원 개인정보를 돌려주므로 몇 건 봤는지만 남긴다 (검색어 원문은 남기지 않음)
  await logAdminAction({ admin, action: 'member.search', targetType: 'member', request,
    detail: { hasQuery: !!text, count: members.length } });
  return { members };
}

export async function grantCoupons({ userId, count, kind, value, minSubtotal, validDays, name, admin, request }) {
  const r = await callRpc('admin_grant_coupons', {
    p_user_id: userId, p_count: count, p_kind: kind, p_value: value, p_min_subtotal: minSubtotal || 0,
    p_valid_days: validDays, p_name: name, p_admin_user_id: admin.userId,
  });
  if (!r || r.ok !== true) throw fail(r, GRANT_ERRORS);
  await logAdminAction({ admin, action: 'coupon.grant', targetType: 'member', targetId: userId, request,
    detail: { count: r.issued.length, kind, value, minSubtotal: minSubtotal || 0, validDays } });
  return { issued: r.issued };
}

export async function revokeCoupon({ issueId, admin, request }) {
  const r = await callRpc('admin_revoke_coupon', { p_issue_id: issueId, p_admin_user_id: admin.userId });
  if (!r || r.ok !== true) throw fail(r, REVOKE_ERRORS);
  await logAdminAction({ admin, action: 'coupon.revoke', targetType: 'coupon_issue', targetId: issueId, request,
    detail: { couponId: r.couponId } });
  return { issueId: r.issueId };
}
