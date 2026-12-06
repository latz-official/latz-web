# Supabase 인증 메일 템플릿

운영 Supabase(Auth → Emails → Templates)에 넣는 한국어 메일 문구. 대시보드에 저장한 값의 원본이다.
대시보드에서 고치면 여기도 같이 고친다. 링크·코드 변수는 Supabase 문법 그대로 둔다.

| 파일 | 대시보드 항목 | 제목 |
|---|---|---|
| `confirm-signup.html` | Confirm sign up | [라츠 LATZ] 이메일 주소를 확인해 주세요 |
| `reset-password.html` | Reset password | [라츠 LATZ] 비밀번호 재설정 링크입니다 |
| `change-email.html` | Change email address | [라츠 LATZ] 이메일 주소 변경을 확인해 주세요 |
| `magic-link.html` | Magic link | [라츠 LATZ] 로그인 링크입니다 |
| `reauthentication.html` | Reauthentication | [라츠 LATZ] 본인 확인 코드입니다 |

보내는 사람: `라츠 LATZ <noreply@latz.co.kr>` (커스텀 SMTP를 연결한 뒤 적용됨)
