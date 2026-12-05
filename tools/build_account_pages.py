#!/usr/bin/env python3
"""회원 화면 생성기 (261206, 묶음 ⓐ).

index.html 의 푸터·혜택 띠를 가져와 로그인·가입·동의·콜백·비밀번호 재설정·마이페이지 화면을 만든다.
문구를 고칠 때는 이 파일만 고치고 다시 실행한다:  python3 tools/build_account_pages.py
화면 동작은 assets/js/account.js, 모양은 assets/css/account.css (site.css 는 건드리지 않음).

동의 문구는 법 검토 문서 ③ 초안 기준이며 대표·변호사 확인 전이다 (설계 D27).
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
index = (ROOT / "index.html").read_text()
footer = re.search(r"<footer class=\"site-footer\">.*?</footer>", index, re.S).group(0)
footer = footer.replace('src="assets/', 'src="/assets/').replace('href="#buy"', 'href="/#buy"')

HEAD = """<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<script>document.documentElement.className+=" js"</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>{title} | 라츠 LATZ</title>
<link rel="icon" href="/assets/logo/latz-plum.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800;900&family=Barlow:wght@400;700&display=swap">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<link rel="stylesheet" href="/assets/css/site.css">
<link rel="stylesheet" href="/assets/css/account.css">
<script src="/assets/js/ga.js" defer></script>
<script src="/assets/js/config.js" defer></script>
<script src="/assets/js/latz-auth.js" defer></script>
<script src="/assets/js/header-account.js" defer></script>
<script src="/assets/js/account.js" defer></script>
</head>
<body class="subpage acct" data-page="{page}">

<header class="site-header hd2">
  <div class="wrap hd-row">
    <nav class="hd-left" aria-label="주요 메뉴">
      <a href="/shop/">Shop</a>
      <a href="/press">Press</a>
    </nav>
    <a class="logo hd-logo" href="/" aria-label="LATZ 홈"><img src="/assets/logo/latz-plum.svg" alt="LATZ" width="72" height="46"></a>
    <div class="hd-right">
      <a href="#">Login</a>
      <a href="/shop/">Cart</a>
    </div>
  </div>
</header>

<main>
  <section class="acct-wrap">
    <div class="wrap acct-box">
      <p class="kicker" lang="en">{kicker}</p>
      <h1 class="acct-title">{h1}</h1>
      {lead}
      <p class="acct-msg" role="status" aria-live="polite" hidden></p>
{body}
    </div>
  </section>
</main>
{footer}
</body>
</html>
"""

# ------------------------------------------------------------------ 동의 항목 (가입·동의 화면 공통)
CONSENTS = """
      <fieldset class="consents" data-consents>
        <legend class="sr-only">약관 동의</legend>
        <label class="ck ck-all"><input type="checkbox" data-all> <span><b>전체 동의</b> <small>선택 항목 포함</small></span></label>
        <label class="ck"><input type="checkbox" name="age_19" required> <span><em class="ck-req">[필수]</em> 만 19세 이상입니다.</span></label>
        <div class="ck-row">
          <label class="ck"><input type="checkbox" name="terms" required> <span><em class="ck-req">[필수]</em> 이용약관에 동의합니다.</span></label>
          <a class="ck-view" href="/terms" target="_blank" rel="noopener">보기</a>
        </div>
        <label class="ck"><input type="checkbox" name="privacy_notice" required> <span><em class="ck-req">[필수]</em> 회원 관리를 위한 개인정보 처리 안내를 확인했습니다.</span></label>
        <details class="ck-detail">
          <summary>내용 보기</summary>
          <table>
            <tr><th>목적</th><td>회원 식별과 로그인, 주문·배송·고객 문의 응대, 부정 이용 방지, 만 19세 이상 확인</td></tr>
            <tr><th>항목</th><td>이메일, 이름(또는 닉네임), 로그인 방법별 식별자(카카오·네이버·구글), 휴대전화번호(입력한 경우), 가입·로그인 일시, 접속 기록. 이메일 가입은 비밀번호(일방향 암호화)</td></tr>
            <tr><th>보유기간</th><td>탈퇴 시 지체 없이 파기. 단, 주문·결제 기록은 「전자상거래법」에 따라 5년, 불만·분쟁 기록은 3년 보관</td></tr>
          </table>
          <p class="note">회원 서비스 제공(계약 이행)에 필요한 최소한의 정보로, 「개인정보 보호법」 제15조 제1항 제4호에 따라 처리합니다. 회원정보는 대한민국(서울) 데이터센터에 보관하며, 위탁·국외 이전은 <a href="/privacy" target="_blank" rel="noopener">개인정보처리방침</a>에 공개합니다.</p>
        </details>
        <label class="ck"><input type="checkbox" name="marketing_use"> <span><em class="ck-opt">[선택]</em> 마케팅 목적의 개인정보 수집·이용에 동의합니다.</span></label>
        <details class="ck-detail">
          <summary>내용 보기</summary>
          <table>
            <tr><th>목적</th><td>신상품·이벤트·할인 혜택 안내, 맞춤 혜택 제공</td></tr>
            <tr><th>항목</th><td>이메일, 휴대전화번호, 구매·이용 이력</td></tr>
            <tr><th>보유기간</th><td>탈퇴 또는 동의 철회 시까지</td></tr>
          </table>
          <p class="note">동의하지 않아도 회원가입과 구매를 그대로 이용할 수 있습니다. 마이페이지에서 언제든지 철회할 수 있습니다.</p>
        </details>
        <div class="ck ck-group">
          <span><em class="ck-opt">[선택]</em> 광고성 정보 수신에 동의합니다.</span>
          <span class="ck-sub">
            <label><input type="checkbox" name="ad_email"> 이메일</label>
            <label><input type="checkbox" name="ad_kakao"> 카카오톡</label>
          </span>
        </div>
        <p class="note">광고성 정보는 동의한 방법으로만 보내고, 2년마다 수신 동의 여부를 다시 확인합니다. 거부해도 주문·배송 안내는 받으실 수 있습니다.</p>
      </fieldset>"""

SOCIAL = """
      <div class="social" data-social>
        <button type="button" class="sbtn sbtn-kakao" data-provider="kakao" hidden>카카오로 계속하기</button>
        <button type="button" class="sbtn sbtn-naver" data-provider="naver" hidden>네이버로 계속하기</button>
        <button type="button" class="sbtn sbtn-google" data-provider="google" hidden>Google로 계속하기</button>
      </div>
      <p class="or" data-or hidden><span>또는 이메일로</span></p>"""

PAGES = [
    {
        "path": "login", "page": "login", "title": "로그인", "kicker": "Login", "h1": "로그인",
        "lead": "",
        "body": SOCIAL + """
      <form class="form" data-form="login" novalidate>
        <label class="fld"><span>이메일</span><input type="email" name="email" autocomplete="email" required maxlength="254"></label>
        <label class="fld"><span>비밀번호</span><input type="password" name="password" autocomplete="current-password" required minlength="8" maxlength="72"></label>
        <button class="btn btn-buy btn-block" type="submit">로그인</button>
      </form>
      <p class="acct-links"><a href="/account/reset-password/">비밀번호 찾기</a> <span aria-hidden="true">·</span> <a href="/signup/" data-keep-next>이메일로 회원가입</a></p>
      <p class="note center">만 19세 이상만 가입할 수 있습니다. 회원이 아니어도 구매할 수 있습니다.</p>""",
    },
    {
        "path": "signup", "page": "signup", "title": "회원가입", "kicker": "Join", "h1": "회원가입",
        "lead": '<p class="acct-lead">이메일과 비밀번호로 가입합니다. 가입 후 보내 드리는 확인 메일의 링크를 눌러 주세요.</p>',
        "body": SOCIAL + """
      <form class="form" data-form="signup" novalidate>
        <label class="fld"><span>이메일</span><input type="email" name="email" autocomplete="email" required maxlength="254"></label>
        <label class="fld"><span>비밀번호 <small>8자 이상, 영문·숫자 포함</small></span><input type="password" name="password" autocomplete="new-password" required minlength="8" maxlength="72"></label>
        <label class="fld"><span>비밀번호 확인</span><input type="password" name="password2" autocomplete="new-password" required minlength="8" maxlength="72"></label>
""" + CONSENTS + """
        <button class="btn btn-buy btn-block" type="submit">가입하기</button>
      </form>
      <div class="done" data-done hidden>
        <p><b data-email></b> 으로 확인 메일을 보냈습니다. 메일의 링크를 누르면 가입이 끝납니다.</p>
        <p class="note">메일이 오지 않으면 스팸함을 확인해 주세요.</p>
      </div>
      <p class="acct-links">이미 회원이신가요? <a href="/login/" data-keep-next>로그인</a></p>""",
    },
    {
        "path": "auth/callback", "page": "callback", "title": "로그인 중", "kicker": "Login", "h1": "로그인 중입니다",
        "lead": '<p class="acct-lead">잠시만 기다려 주세요.</p>',
        "body": "",
    },
    {
        "path": "account/welcome", "page": "welcome", "title": "가입 마무리", "kicker": "Welcome", "h1": "가입을 마무리해 주세요",
        "lead": '<p class="acct-lead">라츠 회원 서비스를 이용하려면 아래 필수 항목에 동의해 주세요.</p>',
        "body": """
      <form class="form" data-form="welcome" novalidate>
""" + CONSENTS + """
        <button class="btn btn-buy btn-block" type="submit">동의하고 시작하기</button>
      </form>
      <p class="acct-links"><button type="button" class="linkbtn" data-signout>가입하지 않고 로그아웃</button></p>""",
    },
    {
        "path": "account/reset-password", "page": "reset", "title": "비밀번호 재설정", "kicker": "Password", "h1": "비밀번호 재설정",
        "lead": "",
        "body": """
      <form class="form" data-form="reset-request" novalidate>
        <p class="acct-lead">가입한 이메일을 입력하시면 비밀번호를 바꿀 수 있는 링크를 보내 드립니다.</p>
        <label class="fld"><span>이메일</span><input type="email" name="email" autocomplete="email" required maxlength="254"></label>
        <button class="btn btn-buy btn-block" type="submit">재설정 메일 받기</button>
      </form>
      <form class="form" data-form="reset-set" novalidate hidden>
        <p class="acct-lead">새 비밀번호를 입력해 주세요.</p>
        <label class="fld"><span>새 비밀번호 <small>8자 이상, 영문·숫자 포함</small></span><input type="password" name="password" autocomplete="new-password" required minlength="8" maxlength="72"></label>
        <label class="fld"><span>새 비밀번호 확인</span><input type="password" name="password2" autocomplete="new-password" required minlength="8" maxlength="72"></label>
        <button class="btn btn-buy btn-block" type="submit">비밀번호 바꾸기</button>
      </form>
      <p class="acct-links"><a href="/login/">로그인으로</a></p>""",
    },
    {
        "path": "account", "page": "account", "title": "마이페이지", "kicker": "My page", "h1": "마이페이지",
        "lead": '<p class="acct-lead" data-hello></p>',
        "body": """
      <ul class="acct-menu">
        <li><a href="/account/profile/"><b>회원정보</b><span>이름·연락처, 수신 동의, 성인 인증 상태</span></a></li>
        <li><span class="soon"><b>주문 내역</b><span>자사몰 결제가 열리면 여기에서 볼 수 있습니다</span></span></li>
        <li><span class="soon"><b>쿠폰</b><span>자사몰 결제가 열리면 여기에서 볼 수 있습니다</span></span></li>
        <li><a href="/account/delete/"><b>회원 탈퇴</b><span>탈퇴하면 지워지는 정보와 보관되는 정보 안내</span></a></li>
      </ul>
      <p class="acct-links"><button type="button" class="linkbtn" data-signout>로그아웃</button></p>""",
    },
    {
        "path": "account/profile", "page": "profile", "title": "회원정보", "kicker": "Profile", "h1": "회원정보",
        "lead": "",
        "body": """
      <form class="form" data-form="profile" novalidate>
        <label class="fld"><span>이메일 <small>로그인에 쓰는 주소는 바꿀 수 없습니다</small></span><input type="email" name="login_email" disabled></label>
        <label class="fld"><span>이름</span><input type="text" name="display_name" autocomplete="name" maxlength="40"></label>
        <label class="fld"><span>휴대전화번호 <small>선택, 주문서 자동 입력용 (숫자만)</small></span><input type="tel" name="phone" autocomplete="tel" inputmode="numeric" pattern="01[0-9]{8,9}" maxlength="11"></label>
        <button class="btn btn-buy btn-block" type="submit">저장</button>
      </form>
      <h2 class="acct-h2">수신 동의</h2>
      <form class="form" data-form="marketing" novalidate>
        <label class="ck"><input type="checkbox" name="marketing_use"> <span><em class="ck-opt">[선택]</em> 마케팅 목적의 개인정보 수집·이용</span></label>
        <label class="ck"><input type="checkbox" name="ad_email"> <span><em class="ck-opt">[선택]</em> 광고성 정보 수신 — 이메일</span></label>
        <label class="ck"><input type="checkbox" name="ad_kakao"> <span><em class="ck-opt">[선택]</em> 광고성 정보 수신 — 카카오톡</span></label>
        <p class="note" data-consent-dates></p>
        <button class="btn btn-buy btn-block" type="submit">수신 동의 저장</button>
      </form>
      <h2 class="acct-h2">성인 인증</h2>
      <p data-adult>확인 중…</p>
      <p class="acct-links"><a href="/account/">마이페이지로</a></p>""",
    },
    {
        "path": "account/delete", "page": "delete", "title": "회원 탈퇴", "kicker": "Leave", "h1": "회원 탈퇴",
        "lead": "",
        "body": """
      <div class="prose acct-prose">
        <h2>바로 지워지는 정보</h2>
        <ul>
          <li>회원정보(이메일, 이름, 휴대전화번호), 로그인 연결 정보</li>
          <li>동의 이력, 성인 인증 결과, 장바구니, 저장한 배송지, 쓰지 않은 쿠폰</li>
        </ul>
        <h2>법에 따라 보관되는 정보</h2>
        <ul>
          <li>주문·결제·배송 기록 5년, 불만·분쟁 처리 기록 3년 (「전자상거래법」)</li>
          <li>회원 정보와 연결을 끊은 상태로 따로 보관하고, 기간이 지나면 파기합니다</li>
        </ul>
        <p class="note">결제 완료·배송 준비·배송 중인 주문이 있으면 배송이 끝난 뒤 탈퇴할 수 있습니다. 보안을 위해 최근 10분 안에 로그인한 상태에서만 탈퇴할 수 있습니다.</p>
      </div>
      <form class="form" data-form="delete" novalidate>
        <label class="ck"><input type="checkbox" name="confirm" required> <span>위 내용을 확인했으며 탈퇴합니다.</span></label>
        <button class="btn btn-block btn-danger" type="submit">탈퇴하기</button>
      </form>
      <p class="acct-links"><a href="/account/">마이페이지로</a></p>""",
    },
]


def build(p):
    page = HEAD.format(title=p["title"], page=p["page"], kicker=p["kicker"], h1=p["h1"],
                       lead=p["lead"], body=p["body"], footer=footer)
    out = ROOT / p["path"] / "index.html"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(page)
    return out


if __name__ == "__main__":
    for p in PAGES:
        print(build(p).relative_to(ROOT))
