// 포트원 호출을 한 곳으로 모은 자리 (묶음 ⓑ).
// 실제 운영에서는 api/_lib/portone.js 의 함수를 그대로 쓴다.
// 시험(tests/orders)에서만 이 객체의 함수를 가짜로 바꿔 끼워, 포트원 키 없이 주문 흐름 전체를 시험한다.
// 폴더 이름이 _ 로 시작하므로 Vercel 이 이 파일을 서버 함수로 공개하지 않는다.
import { getPayment, cancelPayment, getIdentityVerification } from '../_lib/portone.js';
import { postEvents } from '../_lib/meta.js';
import { postEvents as postOpenAIEvents } from '../_lib/openai-ads.js';
import { postGa4 } from '../_lib/ga4.js';

export const portone = {
  getPayment,
  cancelPayment,
  getIdentityVerification,
};

// 261218 Meta 전환 API 전송 (시험에서는 가짜로 바꿔 끼운다)
export const meta = {
  post: postEvents,
};

// 261219 OpenAI 전환 API 전송 (시험에서는 가짜로 바꿔 끼운다)
export const openaiAds = {
  post: postOpenAIEvents,
};

// 261222 GA4 서버 전송 (시험에서는 가짜로 바꿔 끼운다)
export const ga = {
  post: postGa4,
};
