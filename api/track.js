// 261215 페이지 방문 기록 (ga.js 가 페이지를 열 때마다 부름). 로그인 필요 없음, 응답은 늘 204
//   POST /api/track  { vid, sid, path, ref_host?, utm_source?…utm_term?, ref?, from?, device? }
//   - 이름·연락처·IP 주소는 저장하지 않는다. IP 는 호출 제한에만 비밀 값을 섞은 해시로 잠깐 쓴다(기존 rate_limit_hits)
//   - 검색 로봇·미리보기 봇은 적지 않는다. 기록이 실패해도 화면에는 영향이 없다
//   - 261217 AI 에이전트(ChatGPT-User, Claude-User 등)는 로봇이라도 적고, agent 칸에 이름을 남긴다 (api/_lib/agents.js)
import { z } from 'zod';
import { createHandler } from './_lib/http.js';
import { callRpc } from './_orders/common.js';
import { agentOf } from './_lib/agents.js';

const short = (n) => z.string().max(n).optional();
const Body = z.object({
  vid: z.string().uuid(),
  sid: z.string().uuid().optional(),
  path: z.string().min(1).max(200).regex(/^\//),
  ref_host: short(100),
  utm_source: short(100), utm_medium: short(100), utm_campaign: short(100), utm_content: short(100), utm_term: short(100),
  ref: short(50), from: short(50),
  device: z.enum(['mobile', 'tablet', 'desktop']).optional(),
}).strict();

const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|kakaotalk-scrap|yeti|daum|bingpreview/i;

export const POST = createHandler({
  auth: 'none',
  body: Body,
  maxBody: 4 * 1024,
  rateLimit: [{ name: 'track', by: 'ip', limit: 120, windowSec: 60 }],
  async handler({ request, body }) {
    const agent = agentOf(request);
    if (!agent && BOT.test(request.headers.get('user-agent') || '')) return new Response(null, { status: 204 });
    try {
      await callRpc('record_pageview', { p_input: agent ? { ...body, agent } : body });
    } catch (e) {
      console.error(JSON.stringify({ level: 'error', code: 'track_failed', err: e && e.code }));
    }
    return new Response(null, { status: 204 });
  },
});
