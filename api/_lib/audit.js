// 관리자 작업 기록 (설계 2-2 ㉒, 7-3): 누가·언제·무엇을. 추가만 가능(DB에서 UPDATE·DELETE 회수).
// detail 에는 바뀐 값의 요약만. 이름·전화·주소·이메일 원문을 넣지 않는다.
import { getServiceClient } from './supabase.js';
import { clientIp } from './ratelimit.js';
import { ApiError } from './errors.js';

// 개인정보 원문이 detail 에 들어가는 실수를 막는 이름 목록
const FORBIDDEN_DETAIL_KEYS = /^(name|orderer_name|recipient_name|phone|orderer_phone|recipient_phone|email|orderer_email|address|address1|address2|postcode|birth|birthDate|ci|di)$/i;

function scrub(detail) {
  if (detail == null) return null;
  if (typeof detail !== 'object') return { value: String(detail).slice(0, 200) };
  const out = Array.isArray(detail) ? [] : {};
  for (const [k, v] of Object.entries(detail)) {
    if (FORBIDDEN_DETAIL_KEYS.test(k)) { out[k] = '[omitted]'; continue; }
    out[k] = v && typeof v === 'object' ? scrub(v) : (typeof v === 'string' ? v.slice(0, 200) : v);
  }
  return out;
}

/**
 * @param {{ admin: { userId: string, email?: string|null }, action: string, targetType?: string,
 *           targetId?: string|number, detail?: object, request?: Request }} o
 *   action 예: 'order.refund', 'order.status', 'order.tracking', 'member.view', 'member.reveal', 'role.grant', 'export.csv'
 */
export async function logAdminAction({ admin, action, targetType, targetId, detail, request }) {
  if (!admin || !admin.userId || !action) throw new ApiError(500, 'internal_error');
  const ua = request ? (request.headers.get('user-agent') || '').slice(0, 300) : null;
  const ip = request ? clientIp(request) : null;
  const { error } = await getServiceClient().from('admin_audit_log').insert({
    actor_user_id: admin.userId,
    actor_email: admin.email ?? null,
    action: String(action).slice(0, 60),
    target_type: targetType ?? null,
    target_id: targetId == null ? null : String(targetId),
    detail: scrub(detail),
    ip: ip && ip !== '0.0.0.0' ? ip : null,
    user_agent: ua,
  });
  if (error) {
    // 기록이 안 되면 작업 자체를 실패로 본다(기록 없는 관리자 작업 금지)
    console.error(JSON.stringify({ level: 'error', code: 'audit_insert_failed', action, pgCode: error.code }));
    throw new ApiError(500, 'internal_error');
  }
}
