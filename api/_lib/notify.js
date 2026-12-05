// 알림 대기열 넣기 (설계 6절): 보낼 일만 notifications 표에 넣고, 실제 발송은 ⓔ의 예약 작업(F15)이 한다.
// (order_id, kind, channel) 유일 → 같은 알림을 두 번 넣어도 한 번만 남는다.
// 결제 확정처럼 다른 변경과 "같은 트랜잭션"이어야 하는 경우는 RPC 안에서 직접 insert 한다(confirm_paid_order 참고).
import { getServiceClient } from './supabase.js';
import { ApiError } from './errors.js';

export const NOTIFICATION_KINDS = Object.freeze(['order_confirmed', 'shipping_started', 'order_cancelled', 'refund_done']);
export const NOTIFICATION_CHANNELS = Object.freeze(['email', 'alimtalk']);

/**
 * @param {{ orderId: string, kind: string, channels?: string[], templateVersion?: string }} o
 * @returns {Promise<number>} 새로 들어간 줄 수
 */
export async function enqueueNotification({ orderId, kind, channels = NOTIFICATION_CHANNELS, templateVersion }) {
  if (!orderId || !NOTIFICATION_KINDS.includes(kind)) throw new ApiError(500, 'internal_error');
  const rows = channels.filter((c) => NOTIFICATION_CHANNELS.includes(c)).map((channel) => ({
    order_id: orderId, kind, channel, template_version: templateVersion ?? null,
  }));
  if (!rows.length) return 0;
  const { data, error } = await getServiceClient()
    .from('notifications')
    .upsert(rows, { onConflict: 'order_id,kind,channel', ignoreDuplicates: true })
    .select('id');
  if (error) {
    console.error(JSON.stringify({ level: 'error', code: 'notify_enqueue_failed', kind, pgCode: error.code }));
    throw new ApiError(500, 'internal_error');
  }
  return Array.isArray(data) ? data.length : 0;
}
