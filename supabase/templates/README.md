# Supabase 인증 메일 템플릿

운영 Supabase(Auth → Emails → Templates)에 넣는 한국어 메일. 대시보드에 저장한 값의 원본이다.
`tools/build_auth_emails.py` 가 만든다. 문구·디자인은 그 파일에서 고치고 다시 실행한 뒤 대시보드에 붙여 넣는다.

- 디자인: `tools/AUTH_DESIGN.md` 와 같은 규칙(흰 바탕, 상자 없음, 검정 글씨, 키컬러 버튼 하나, 맨 위 와인 띠).
- 링크: `{{ .SiteURL }}/auth/confirm/?token_hash=…&type=…&redirect_to={{ .RedirectTo }}`. 메일에 supabase.co 주소가 보이지 않고,
  다른 기기·브라우저에서 열어도 확인된다. 이 화면(`auth/confirm/`)이 배포된 사이트에만 넣는다.
- 로고: `https://latz.co.kr/assets/email/latz-logo.png` (dev 메일도 운영 주소 사용) (latz-plum.svg 를 PNG로 바꾼 것, 240×152).
- "1시간"은 Supabase Email OTP Expiration 3600초 기준. 설정을 바꾸면 문구도 바꾼다.

| 파일 | 대시보드 항목 | 제목 |
|---|---|---|
| `confirm-signup.html` | Confirm sign up | [라츠 LATZ] 이메일 주소를 확인해 주세요 |
| `reset-password.html` | Reset password | [라츠 LATZ] 비밀번호 재설정 안내 |
| `change-email.html` | Change email address | [라츠 LATZ] 이메일 주소 변경 확인 |
| `magic-link.html` | Magic link | [라츠 LATZ] 로그인 링크 |
| `reauthentication.html` | Reauthentication | [라츠 LATZ] 본인 확인 코드 |

보내는 사람: `라츠 LATZ <noreply@latz.co.kr>` (Resend SMTP)
