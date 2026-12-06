// 상품별 판매 가능 수량 (공개). 상세·장바구니의 품절 표시용. 실제 차감은 주문·결제 때 DB 함수가 한다
import { createHandler } from '../_lib/http.js';
import { json } from '../_lib/errors.js';
import { callRpc } from '../_orders/common.js';

export const GET = createHandler({
  auth: 'none',
  rateLimit: [{ name: 'orders.stock', by: 'ip', limit: 120, windowSec: 60 }],
  async handler() {
    const rows = await callRpc('product_availability', {});
    return json({ products: (rows || []).map((r) => ({ sku: r.sku, available: r.available, soldOut: r.sold_out })) },
      200, { 'cache-control': 'public, max-age=0, s-maxage=15' });
  },
});
