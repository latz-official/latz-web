// 약관·처리방침·마케팅 동의 문구 버전. 동의 기록(consents.version)에 그대로 저장된다.
// 문구를 바꾸면 버전도 바꾸고, assets/js/config.js 의 POLICY_VERSIONS 와 같게 맞춘다.
// 261206b: 밤샘 보안 점검에서 약관·처리방침·가입 마케팅 항목 문구가 바뀌어 올림 (이전 문구 동의 기록과 구분).
// 261206c: 결제대행사를 KG이니시스로 바꿔 약관 제5조의4·처리방침 1·5번 문구가 바뀌어 올림.
// 시행일이 정해지면 'terms-2027-01-01' 처럼 시행일로 바꾼다 (지금은 초안).
export const POLICY_VERSIONS = Object.freeze({
  terms: 'terms-2026-12-14',
  privacy: 'privacy-2026-12-16', // 261215: 가입 전 방문 기록 / 261216(운영 배포일로 맞출 것): 전체 방문 기록·비회원 주문 연결
  marketing: 'marketing-draft-261206b',
});
