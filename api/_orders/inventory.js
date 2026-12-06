// 재고 서버 함수 — ⓒ 관리자 화면이 서버 API 를 거쳐 부른다. 브라우저는 재고를 직접 바꿀 수 없다(RLS·권한).
//
//   listInventory()  → [{ code, name, unitLabel, onHand, reserved, available, lowStockThreshold, low, products:[{sku,name,units,isActive}] }]
//   listMovements({ code, limit=50 }) → [{ id, kind, onHandDelta, reservedDelta, onHandAfter, reservedAfter, orderNo, note, actor, createdAt }]
//   adjustStock({ code, mode, qty, note, admin, request })
//     mode: 'receive'(입고 +qty) | 'adjust'(±qty) | 'set'(실사 수량으로 맞춤)
//     → { code, onHand, reserved, available }, 작업 기록 'inventory.adjust'
//     실패: 409 below_reserved(결제 대기 주문이 잡은 수량보다 적게), 400 reason_required, 404 not_found
import { ApiError } from '../_lib/errors.js';
import { getServiceClient } from '../_lib/supabase.js';
import { logAdminAction } from '../_lib/audit.js';
import { callRpc, rpcError } from './common.js';

export async function listInventory() {
  const sb = getServiceClient();
  const [{ data: items, error: e1 }, { data: prods, error: e2 }] = await Promise.all([
    sb.from('inventory_items').select('code, name, unit_label, on_hand, reserved, low_stock_threshold').order('code'),
    sb.from('products').select('sku, name, inventory_code, inventory_units, is_active, sort').order('sort'),
  ]);
  if (e1 || e2) throw new ApiError(500, 'internal_error');
  return items.map((i) => ({
    code: i.code, name: i.name, unitLabel: i.unit_label, onHand: i.on_hand, reserved: i.reserved,
    available: i.on_hand - i.reserved, lowStockThreshold: i.low_stock_threshold,
    low: i.low_stock_threshold != null && i.on_hand - i.reserved <= i.low_stock_threshold,
    products: prods.filter((p) => p.inventory_code === i.code)
      .map((p) => ({ sku: p.sku, name: p.name, units: p.inventory_units, isActive: p.is_active })),
  }));
}

export async function listMovements({ code, limit = 50 }) {
  let q = getServiceClient().from('inventory_movements')
    .select('id, inventory_code, kind, on_hand_delta, reserved_delta, on_hand_after, reserved_after, note, actor, created_at, orders(order_no)')
    .order('id', { ascending: false }).limit(Math.min(Math.max(limit, 1), 200));
  if (code) q = q.eq('inventory_code', code);
  const { data, error } = await q;
  if (error) throw new ApiError(500, 'internal_error');
  return data.map((m) => ({
    id: m.id, code: m.inventory_code, kind: m.kind, onHandDelta: m.on_hand_delta, reservedDelta: m.reserved_delta,
    onHandAfter: m.on_hand_after, reservedAfter: m.reserved_after, orderNo: m.orders ? m.orders.order_no : null,
    note: m.note, actor: m.actor, createdAt: m.created_at,
  }));
}

export async function adjustStock({ code, mode, qty, note, admin, request }) {
  if (!admin || !admin.userId) throw new ApiError(500, 'internal_error');
  const r = await callRpc('admin_adjust_stock', { p_code: code, p_mode: mode, p_qty: qty, p_note: note, p_admin_user_id: admin.userId });
  if (!r || r.ok !== true) throw rpcError(r);
  await logAdminAction({ admin, action: 'inventory.adjust', targetType: 'inventory', targetId: code, request,
    detail: { mode, qty, onHand: r.onHand, reserved: r.reserved } });
  return { code: r.code, onHand: r.onHand, reserved: r.reserved, available: r.available };
}
