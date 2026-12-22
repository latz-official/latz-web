// GA4 Measurement Protocol (서버 → GA4). 비밀 값 GA4_API_SECRET 은 환경변수에만. 로그에 남기지 않는다
export const DEFAULT_MEASUREMENT_ID = 'G-H1Y88S010K';

export async function postGa4(body) {
  const q = new URLSearchParams({ measurement_id: process.env.GA4_MEASUREMENT_ID || DEFAULT_MEASUREMENT_ID, api_secret: process.env.GA4_API_SECRET });
  try {
    const r = await fetch(`https://www.google-analytics.com/mp/collect?${q}`, {
      method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(4000),
    });
    return { ok: r.ok, status: r.status };
  } catch (e) {
    return { ok: false, status: 0, error: e && e.name };
  }
}
