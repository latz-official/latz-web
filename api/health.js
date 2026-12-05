// 서버 함수 동작·리전 확인용 (미리보기 배포에서 region 이 icn1 인지 확인). 비밀 값·개인정보 없음.
import { createHandler } from './_lib/http.js';

export const GET = createHandler({
  auth: 'none',
  rateLimit: [],
  async handler() {
    return { ok: true, region: process.env.VERCEL_REGION || 'local', env: process.env.VERCEL_ENV || 'local' };
  },
});
