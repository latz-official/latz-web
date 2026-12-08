#!/usr/bin/env python3
"""회원 인증 메일 생성기 (261206 v2).

Supabase Auth → Emails → Templates 에 넣는 한국어 메일 5종을 supabase/templates/ 에 만든다.
고칠 때는 이 파일만 고치고 다시 실행한 뒤, 대시보드에 붙여 넣는다:  python3 tools/build_auth_emails.py

디자인은 tools/AUTH_DESIGN.md 와 같다: 흰 바탕, 상자/그림자 없음, 검정 글씨,
키컬러(#B0124A) 버튼 하나, 와인(#6B2340)은 맨 위 띠에만. 메일 안에 supabase.co 주소가 보이지 않게
링크는 latz.co.kr/auth/confirm/ 으로 보내고, 그 화면(assets/js/account.js H.confirm)이 확인한다.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "supabase" / "templates"

INK, TEXT, MUTED, LINE, KEY, WINE = "#111111", "#333333", "#888888", "#E6E6E6", "#B0124A", "#6B2340"
FONT = "Pretendard,'Apple SD Gothic Neo','Malgun Gothic','맑은 고딕','Noto Sans KR',Arial,sans-serif"
LOGO = "https://latz.co.kr/assets/email/latz-logo.png"  # dev 는 Vercel 로그인 뒤라 메일 앱이 이미지를 못 받음. 늘 운영 주소로


def confirm_url(kind):
    # {{ .RedirectTo }} 는 맨 끝에 둔다: 그 안의 ?·& 를 확인 화면이 통째로 받는다
    return "{{ .SiteURL }}/auth/confirm/?token_hash={{ .TokenHash }}&type=" + kind + "&redirect_to={{ .RedirectTo }}"


def p(text, size="15px", color=TEXT, margin="0 0 14px"):
    return f'<p style="margin:{margin};font-size:{size};line-height:1.7;color:{color};">{text}</p>'


def button(label, href):
    return f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0;">
            <tr><td align="center" bgcolor="{KEY}" style="border-radius:999px;">
              <a href="{href}" target="_blank" style="display:block;padding:16px 24px;font-family:{FONT};font-size:16px;font-weight:700;line-height:20px;color:#FFFFFF;text-decoration:none;border-radius:999px;">{label}</a>
            </td></tr>
          </table>'''


def code_box():
    return f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0;">
            <tr><td align="center" bgcolor="#F7F7F7" style="border-radius:12px;padding:22px 16px;font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:10px;color:{INK};">{{{{ .Token }}}}</td></tr>
          </table>'''


def page(title, preheader, heading, body, action, after, notice):
    return f'''<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<meta name="format-detection" content="telephone=no, address=no, email=no, date=no">
<title>{title}</title>
</head>
<body style="margin:0;padding:0;background:#FFFFFF;-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">{preheader}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="background:#FFFFFF;">
  <tr><td height="4" bgcolor="{WINE}" style="height:4px;line-height:4px;font-size:0;background:{WINE};">&nbsp;</td></tr>
  <tr><td align="center" style="padding:0 20px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;font-family:{FONT};">
      <tr><td align="center" style="padding:36px 0 28px;border-bottom:1px solid {LINE};">
        <a href="{{{{ .SiteURL }}}}" target="_blank" style="text-decoration:none;"><img src="{LOGO}" width="72" height="46" alt="LATZ 라츠" style="display:block;width:72px;height:auto;border:0;outline:none;color:{INK};font-size:20px;font-weight:800;"></a>
      </td></tr>
      <tr><td style="padding:36px 0 0;">
          <h1 style="margin:0 0 14px;font-size:24px;line-height:1.4;font-weight:700;color:{INK};letter-spacing:-0.3px;">{heading}</h1>
          {body}
          {action}
          {after}
      </td></tr>
      <tr><td style="padding:32px 0 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid {LINE};padding:20px 0 0;font-size:13px;line-height:1.7;color:{MUTED};">{notice}</td></tr></table>
      </td></tr>
      <tr><td style="padding:28px 0 40px;font-size:12px;line-height:1.8;color:#A0A0A0;">
        라츠 LATZ 회원 안내 메일입니다. 이 주소로는 답장을 받지 않습니다.<br>
        문의 <a href="mailto:contact@lagerchill.com" style="color:{MUTED};text-decoration:underline;">contact@lagerchill.com</a> / 고객센터 070-8098-1664 / <a href="https://pf.kakao.com/_VCIxnX/chat" target="_blank" style="color:{MUTED};text-decoration:underline;">카카오톡 채널</a><br>
        <a href="{{{{ .SiteURL }}}}/terms" target="_blank" style="color:{MUTED};text-decoration:underline;">이용약관</a> / <a href="{{{{ .SiteURL }}}}/privacy" target="_blank" style="color:{MUTED};text-decoration:underline;font-weight:700;">개인정보처리방침</a><br><br>
        주식회사 프로그레스 / 대표 안영준<br>
        사업자등록번호 351-87-03624 / 통신판매업신고 제2026-경북포항-1008호<br>
        경상북도 포항시 남구 중앙로 154, 16층 월드비즈타운 1607-16호
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>
'''


def expiry(extra=""):
    return p("이 링크는 1시간 동안, 한 번만 쓸 수 있습니다." + extra, size="13px", color=MUTED, margin="14px 0 0")


SAFE = "라츠는 메일이나 전화로 비밀번호를 묻지 않습니다."
EMAIL = f'<span style="color:{INK};font-weight:700;">{{{{ .Email }}}}</span>'

T = [
    ("confirm-signup", "Confirm sign up", "[라츠 LATZ] 이메일 주소를 확인해 주세요",
     page("이메일 주소 확인", "버튼을 누르면 라츠 회원가입이 끝납니다.",
          "이메일 주소를 확인해 주세요",
          p(f"{EMAIL} 주소로 라츠 회원가입을 신청하셨습니다.") + p("아래 버튼을 누르면 가입이 끝납니다."),
          button("이메일 확인하고 가입 마치기", confirm_url("email")),
          expiry(" 만료됐다면 같은 이메일로 다시 가입하면 새 메일을 보내 드립니다."),
          "라츠에 가입하신 적이 없다면 이 메일은 무시해 주세요. 버튼을 누르지 않으면 가입되지 않습니다.<br>" + SAFE)),
    ("reset-password", "Reset password", "[라츠 LATZ] 비밀번호 재설정 안내",
     page("비밀번호 재설정", "버튼을 눌러 새 비밀번호를 정해 주세요.",
          "새 비밀번호를 정해 주세요",
          p(f"{EMAIL} 계정의 비밀번호 재설정을 요청하셨습니다.") + p("아래 버튼을 누르면 새 비밀번호를 정하는 화면으로 이동합니다. 비밀번호는 8자 이상, 영문과 숫자를 섞어 주세요."),
          button("새 비밀번호 정하기", confirm_url("recovery")),
          expiry(" 만료됐다면 로그인 화면의 ‘비밀번호 찾기’에서 다시 받아 주세요."),
          "직접 요청하지 않았다면 이 메일은 무시해 주세요. 버튼을 누르지 않으면 비밀번호는 바뀌지 않습니다.<br>" + SAFE)),
    ("change-email", "Change email address", "[라츠 LATZ] 이메일 주소 변경 확인",
     page("이메일 주소 변경 확인", "버튼을 눌러 이메일 주소 변경을 확인해 주세요.",
          "이메일 주소 변경을 확인해 주세요",
          p("라츠 계정의 이메일 주소를 아래처럼 바꾸는 요청이 들어왔습니다.")
          + f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 4px;font-size:14px;line-height:1.6;">
            <tr><td width="72" style="padding:10px 0;border-top:1px solid {LINE};color:{MUTED};">기존 주소</td><td style="padding:10px 0;border-top:1px solid {LINE};color:{INK};">{{{{ .Email }}}}</td></tr>
            <tr><td width="72" style="padding:10px 0;border-top:1px solid {LINE};border-bottom:1px solid {LINE};color:{MUTED};">새 주소</td><td style="padding:10px 0;border-top:1px solid {LINE};border-bottom:1px solid {LINE};color:{INK};font-weight:700;">{{{{ .NewEmail }}}}</td></tr>
          </table>''',
          button("이메일 변경 확인하기", confirm_url("email_change")),
          expiry(),
          "직접 요청하지 않았다면 버튼을 누르지 말고 <a href=\"mailto:contact@lagerchill.com\" style=\"color:#888888;text-decoration:underline;\">contact@lagerchill.com</a>으로 알려 주세요.<br>" + SAFE)),
    ("magic-link", "Magic link", "[라츠 LATZ] 로그인 링크",
     page("로그인 링크", "버튼을 누르면 라츠에 바로 로그인됩니다.",
          "라츠에 로그인하세요",
          p(f"{EMAIL} 계정의 로그인 링크입니다.") + p("아래 버튼을 누르면 비밀번호 없이 바로 로그인됩니다."),
          button("로그인하기", confirm_url("magiclink")),
          expiry(),
          "직접 요청하지 않았다면 이 메일은 무시해 주세요. 버튼을 누르지 않으면 아무 일도 일어나지 않습니다.<br>" + SAFE)),
    ("reauthentication", "Reauthentication", "[라츠 LATZ] 본인 확인 코드",
     page("본인 확인 코드", "라츠 본인 확인 코드를 보내 드립니다.",
          "본인 확인 코드",
          p("계정 정보를 바꾸기 전에 본인인지 한 번 더 확인합니다.") + p("아래 코드를 라츠 화면에 입력해 주세요."),
          code_box(),
          p("이 코드는 1시간 동안, 한 번만 쓸 수 있습니다. 다른 사람에게 알려 주지 마세요.", size="13px", color=MUTED, margin="14px 0 0"),
          "직접 요청하지 않았다면 이 메일은 무시하고 비밀번호를 바꿔 주세요.<br>" + SAFE)),
]

README = """# Supabase 인증 메일 템플릿

운영 Supabase(Auth → Emails → Templates)에 넣는 한국어 메일. 대시보드에 저장한 값의 원본이다.
`tools/build_auth_emails.py` 가 만든다. 문구/디자인은 그 파일에서 고치고 다시 실행한 뒤 대시보드에 붙여 넣는다.

- 디자인: `tools/AUTH_DESIGN.md` 와 같은 규칙(흰 바탕, 상자 없음, 검정 글씨, 키컬러 버튼 하나, 맨 위 와인 띠).
- 링크: `{{ .SiteURL }}/auth/confirm/?token_hash=…&type=…&redirect_to={{ .RedirectTo }}`. 메일에 supabase.co 주소가 보이지 않고,
  다른 기기/브라우저에서 열어도 확인된다. 이 화면(`auth/confirm/`)이 배포된 사이트에만 넣는다.
- 로고: `https://latz.co.kr/assets/email/latz-logo.png` (dev 메일도 운영 주소 사용) (latz-plum.svg 를 PNG로 바꾼 것, 240×152).
- "1시간"은 Supabase Email OTP Expiration 3600초 기준. 설정을 바꾸면 문구도 바꾼다.

| 파일 | 대시보드 항목 | 제목 |
|---|---|---|
"""

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    rows = []
    for name, item, subject, html in T:
        (OUT / f"{name}.html").write_text(html)
        rows.append(f"| `{name}.html` | {item} | {subject} |")
        print(OUT.relative_to(ROOT) / f"{name}.html")
    (OUT / "README.md").write_text(README + "\n".join(rows) + "\n\n보내는 사람: `라츠 LATZ <noreply@latz.co.kr>` (Resend SMTP)\n")
