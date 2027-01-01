// 261215 페이지 방문 기록 + 270101 상세페이지 행동/스크롤/섹션/이탈/IP해시 기록 (ga.js, detail.js 호출). 응답은 늘 204
//   1) 페이지뷰: POST /api/track { vid, sid, path, ref_host?, utm_source?…utm_term?, ref?, from?, device? }
//   2) 행동이벤트: POST /api/track { vid, sid, path, event_type: 'section_view'|'action'|'page_exit', section_id?, action_name?, max_scroll_pct?, dwell_ms?, meta? }
//   - 이름·연락처·원문 IP 주소는 저장하지 않는다. IP 는 비밀 솔트(RATE_LIMIT_SALT)로 바꾼 ip_hash 로만 저장한다 (기존 처리방침 준수).
//   - 검색 로봇·미리보기 봇은 적지 않는다. AI 에이전트는 agent 칸에 이름을 남긴다 (api/_lib/agents.js).
import { z } from 'zod';
import { createHandler } from './_lib/http.js';
import { callRpc } from './_orders/common.js';
import { agentOf } from './_lib/agents.js';
import { clientIp, hashKey } from './_lib/ratelimit.js';

const short = (n) => z.string().max(n).optional();

const PageviewBody = z.object({
  vid: z.string().uuid(),
  sid: z.string().uuid().optional(),
  path: z.string().min(1).max(200).regex(/^\//),
  ref_host: short(100),
  utm_source: short(100), utm_medium: short(100), utm_campaign: short(100), utm_content: short(100), utm_term: short(100),
  ref: short(50), from: short(50),
  device: z.enum(['mobile', 'tablet', 'desktop']).optional(),
}).strict();

const EventBody = z.object({
  vid: z.string().uuid(),
  sid: z.string().uuid().optional(),
  path: z.string().min(1).max(200).regex(/^\//),
  event_type: z.enum(['section_view', 'action', 'page_exit']),
  section_id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/).optional(),
  action_name: z.string().regex(/^[a-z0-9_-]{1,40}$/).optional(),
  max_scroll_pct: z.number().int().min(0).max(100).optional(),
  dwell_ms: z.number().int().min(0).max(86400000).optional(),
  meta: z.record(z.string(), z.union([z.string().max(120), z.number(), z.boolean(), z.null()])).optional(),
}).strict();

const Body = z.union([EventBody, PageviewBody]);

const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|kakaotalk-scrap|yeti|daum|bingpreview/i;

function parseOs(ua) {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macos';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Linux/i.test(ua)) return 'linux';
  return 'other';
}

function parseBrowser(ua) {
  if (/KAKAOTALK/i.test(ua)) return 'kakaotalk';
  if (/Instagram/i.test(ua)) return 'instagram';
  if (/NAVER\(inapp/i.test(ua)) return 'naver';
  if (/SamsungBrowser/i.test(ua)) return 'samsung';
  if (/Edg\//i.test(ua)) return 'edge';
  if (/CriOS|Chrome\//i.test(ua)) return 'chrome';
  if (/FxiOS|Firefox\//i.test(ua)) return 'firefox';
  if (/Safari\//i.test(ua)) return 'safari';
  return 'other';
}

export const POST = createHandler({
  auth: 'none',
  body: Body,
  maxBody: 4 * 1024,
  rateLimit: [{ name: 'track', by: 'ip', limit: 240, windowSec: 60 }],
  async handler({ request, body }) {
    const ua = request.headers.get('user-agent') || '';
    const agent = agentOf(request);
    if (!agent && BOT.test(ua)) return new Response(null, { status: 204 });

    const rawIp = clientIp(request);
    const ipHash = rawIp && rawIp !== '0.0.0.0' ? hashKey(`pv-ip:${rawIp}`) : undefined;

    try {
      if ('event_type' in body) {
        if (agent) return new Response(null, { status: 204 });
        await callRpc('record_page_event', { p_input: { ...body, ip_hash: ipHash } });
      } else {
        const input = {
          ...body,
          ip_hash: ipHash,
          os: parseOs(ua),
          browser: parseBrowser(ua),
          ...(agent ? { agent } : {}),
        };
        await callRpc('record_pageview', { p_input: input });
      }
    } catch (e) {
      console.error(JSON.stringify({ level: 'error', code: 'track_failed', err: e && e.code }));
    }
    return new Response(null, { status: 204 });
  },
});
