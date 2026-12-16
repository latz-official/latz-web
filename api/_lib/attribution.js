// 261215 유입 경로 기록 공통 모양 (ga.js 가 브라우저에 모아 둔 값)
//   Attribution: 첫 방문 (latz_attr) / Journey: 방문마다 들어온 곳과 본 페이지 (latz_journey) / VisitorId: 방문자 번호 (latz_vid)
//   모두 개인정보가 아니다(이름·연락처·IP 없음). 모양이 틀리면 기록만 버리고 원래 요청(가입·주문)은 계속한다
import { z } from 'zod';

const short = (n) => z.string().max(n).optional();

export const VisitorId = z.string().uuid();

export const Attribution = z.object({
  landing: short(200), ref_host: short(100),
  utm_source: short(100), utm_medium: short(100), utm_campaign: short(100), utm_content: short(100), utm_term: short(100),
  ref: short(100), from: short(100), at: short(20),
}).strict();

const Visit = z.object({
  at: z.number().int().positive(),
  ref_host: short(100), utm_source: short(100), utm_medium: short(100), utm_campaign: short(100),
  utm_content: short(100), utm_term: short(100), ref: short(50), from: short(50),
  pages: z.array(z.object({ p: z.string().min(1).max(200), t: z.number().int().positive() }).strict()).max(40),
}).strict();

export const Journey = z.array(Visit).min(1).max(30);

/** 브라우저가 보낸 값에서 기록할 것만 고른다. 틀린 칸은 버린다 → { vid?, ...attribution, journey? } 또는 null */
export function pickTracking({ visitorId, attribution, journey }) {
  const out = {};
  const v = visitorId === undefined ? null : VisitorId.safeParse(visitorId);
  if (v && v.success) out.vid = v.data;
  const a = attribution === undefined ? null : Attribution.safeParse(attribution);
  if (a && a.success) Object.assign(out, a.data);
  const j = journey === undefined ? null : Journey.safeParse(journey);
  if (j && j.success) out.journey = j.data;
  if ((a && !a.success) || (j && !j.success) || (v && !v.success)) {
    console.error(JSON.stringify({ level: 'warn', code: 'tracking_rejected', a: !!(a && !a.success), j: !!(j && !j.success), v: !!(v && !v.success) }));
  }
  return Object.keys(out).length ? out : null;
}
