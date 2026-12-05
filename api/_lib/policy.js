// 약관·처리방침·마케팅 동의 문구 버전. 동의 기록(consents.version)에 그대로 저장된다.
// 문구를 바꾸면 버전도 바꾸고, assets/js/config.js 의 POLICY_VERSIONS 와 같게 맞춘다.
// 시행일이 정해지면 'terms-2027-01-01' 처럼 시행일로 바꾼다 (지금은 초안).
export const POLICY_VERSIONS = Object.freeze({
  terms: 'terms-draft-261206',
  privacy: 'privacy-draft-261206',
  marketing: 'marketing-draft-261206',
});
