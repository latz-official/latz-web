// CSP 위반 보고 받기 (Report-Only 기간에 실제 페이지가 막힐 자원을 모아 보려고. 261206 보안 점검 F-3)
// 브라우저가 Origin 없이 보내기도 하므로 출처 확인은 하지 않고, IP 별 호출 제한만 건다.
// 로그에는 어떤 규칙이 어떤 주소(호스트까지만)를 막았는지만 남긴다. 쿼리스트링·페이지 경로 뒤 값은 남기지 않음.
import { createHandler } from './_lib/http.js';

function hostOnly(u) {
  if (!u || typeof u !== 'string') return null;
  if (!/^https?:/i.test(u)) return u.slice(0, 20); // 'inline', 'eval', 'data' 등
  try { return new URL(u).origin; } catch { return null; }
}

function pathOnly(u) {
  try { return new URL(u).pathname.slice(0, 80); } catch { return null; }
}

export const POST = createHandler({
  auth: 'none',
  origin: 'none',
  body: 'raw',
  maxBody: 8 * 1024,
  rateLimit: [{ name: 'csp.report', by: 'ip', limit: 30, windowSec: 60 }],
  async handler({ rawBody }) {
    let data;
    try { data = JSON.parse(rawBody || '{}'); } catch { return new Response(null, { status: 204 }); }
    const items = Array.isArray(data) ? data.map((r) => r && r.body) : [data && data['csp-report']];
    for (const r of items.slice(0, 5)) {
      if (!r) continue;
      console.warn(JSON.stringify({
        level: 'warn', code: 'csp_violation',
        directive: String(r['effective-directive'] || r.effectiveDirective || r['violated-directive'] || '').slice(0, 40),
        blocked: hostOnly(r['blocked-uri'] || r.blockedURL),
        page: pathOnly(r['document-uri'] || r.documentURL),
      }));
    }
    return new Response(null, { status: 204 });
  },
});
