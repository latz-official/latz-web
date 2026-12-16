// 261217 기계가 읽는 상품 목록 (에이전트 커머스). 공개 주소 /products.json (vercel.json rewrite → /api/catalog)
//   - 가격/구성/배송/반품/주문 방법은 api/_lib/catalog.js (tools/build_product_data.py 가 shop.js 에서 만든 것)
//   - 재고는 DB(product_availability)에서 붙인다. DB 가 안 되면 고정 값 그대로 내준다 (가격은 늘 같은 출처)
//   - 누가 읽든 같은 내용을 준다. AI 에이전트가 읽으면 방문 기록에 에이전트 이름만 남긴다 (IP 원문은 남기지 않음)
import { createHash } from 'node:crypto';
import { createHandler } from './_lib/http.js';
import { json } from './_lib/errors.js';
import { callRpc } from './_orders/common.js';
import { clientIp, hashKey } from './_lib/ratelimit.js';
import { agentOf } from './_lib/agents.js';
import { CATALOG } from './_lib/catalog.js';

/** 같은 에이전트 + 같은 접속 + 같은 날은 같은 방문자 번호 (해시로만 만듦, 되돌릴 수 없음) */
function agentVisitorId(agent, request) {
  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);   // 한국 날짜
  const h = createHash('sha256').update(`${agent}:${hashKey(`agent:${clientIp(request)}`)}:${day}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function withStock(catalog, rows) {
  const by = new Map((rows || []).map((r) => [r.sku, r]));
  return {
    ...catalog,
    stockCheckedAt: rows ? new Date().toISOString() : null,
    offers: catalog.offers.map((o) => {
      const r = by.get(o.sku);
      if (!r) return o;
      const out = { ...o };
      if (r.sold_out) out.availability = 'OutOfStock';
      else if (r.available != null) { out.availability = 'LimitedAvailability'; out.remaining = r.available; }
      return out;
    }),
  };
}

export const GET = createHandler({
  auth: 'none',
  origin: 'none',   // 공개 읽기 전용 (다른 사이트의 에이전트/검색엔진도 읽는다)
  rateLimit: [{ name: 'catalog', by: 'ip', limit: 120, windowSec: 60 }],
  async handler({ request }) {
    let rows = null;
    try { rows = await callRpc('product_availability', {}); } catch { /* 재고 없이 고정 값 */ }
    const agent = agentOf(request);
    if (agent) {
      try {
        await callRpc('record_pageview', { p_input: { vid: agentVisitorId(agent, request), path: '/products.json', agent } });
      } catch { /* 기록 실패는 무시 */ }
    }
    return json(withStock(CATALOG, rows), 200, {
      'cache-control': 'public, max-age=60, s-maxage=60',
      'access-control-allow-origin': '*',
      'x-robots-tag': 'noindex',
      link: '<https://latz.co.kr/llms.txt>; rel="describedby"',
    });
  },
});
