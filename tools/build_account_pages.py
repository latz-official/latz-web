#!/usr/bin/env python3
"""회원 화면 생성기 (261206, 묶음 ⓐ).

index.html 의 푸터/혜택 띠를 가져와 로그인/가입/동의/콜백/비밀번호 재설정/마이페이지 화면을 만든다.
문구를 고칠 때는 이 파일만 고치고 다시 실행한다:  python3 tools/build_account_pages.py
화면 동작은 assets/js/account.js, 모양은 assets/css/account.css (site.css 는 건드리지 않음).

동의 문구는 법 검토 문서 ③ 초안 기준이며 대표/변호사 확인 전이다 (설계 D27).
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
index = (ROOT / "index.html").read_text()
footer = re.search(r"<footer class=\"site-footer\">.*?</footer>", index, re.S).group(0)
footer = footer.replace('src="assets/', 'src="/assets/').replace('href="#buy"', 'href="/#buy"')

HEAD_TOP = """<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<script>document.documentElement.className+=" js"</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>{title} | 라츠 LATZ</title>
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/assets/logo/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/assets/logo/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@200;300;400;500&display=swap">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" integrity="sha384-GIdEBaqGN9mNkDkMkzMHW8EKUqtpPIe/sLj1X7DIrnc9uPtLROJgmuDlh+3rBw0j" crossorigin="anonymous">
<link rel="stylesheet" href="/assets/css/site.css">
<link rel="stylesheet" href="/assets/css/account.css">
<link rel="stylesheet" href="/assets/css/tone.css">
<script src="/assets/js/ga.js" defer></script>
<script src="/assets/js/config.js" defer></script>
<script src="/assets/js/latz-auth.js" defer></script>
<script src="/assets/js/header-account.js" defer></script>
<script src="/assets/js/account.js" defer></script>
</head>
"""

# 로그인·가입·비밀번호 찾기: 사이트 메뉴 없이 가운데 카드 하나 (머리는 로고, 꼬리는 약관 링크만)
AUTH = HEAD_TOP + """<body class="acct acct-auth" data-page="{page}"{body_attrs}>{promo}
<header class="auth-hd">
  <a class="back" href="/shop/"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg><span>쇼핑 계속하기</span></a>
  <a class="logo" href="/" aria-label="LATZ 홈"><img src="/assets/logo/latz-black.svg" alt="LATZ" width="64" height="41"></a>
  <span class="spacer" aria-hidden="true"></span>
</header>
<main class="auth-main">
  <div class="acct-card{card_cls}">
    <h1 class="acct-title">{h1}</h1>
    {lead}
    <p class="acct-msg" role="status" aria-live="polite" hidden></p>
{body}
  </div>
</main>
<footer class="auth-ft">
  <p class="auth-ft-links"><a href="/terms">이용약관</a><a href="/privacy"><b>개인정보처리방침</b></a><a href="mailto:contact@latz.co.kr">문의</a></p>
  <p class="auth-ft-biz">주식회사 프로그레스 / 사업자등록번호 351-87-03624 / 통신판매업신고 제2026-경북포항-1008호 / 고객센터 070-8098-1664</p>
</footer>
</body>
</html>
"""

# 마이페이지·회원정보·탈퇴: 사이트 머리·꼬리 그대로, 가운데 카드
SITE = HEAD_TOP + """<body class="subpage acct" data-page="{page}">

<header class="site-header hd2">
  <div class="wrap hd-row">
    <nav class="hd-left" aria-label="주요 메뉴">
      <a href="/shop/">샵</a>
      <a href="/product">제품<span class="hd-long"> 정보</span></a>
      <a href="/about">브랜드<span class="hd-long"> 소개</span></a>
      <a href="/faq">FAQ</a>
    </nav>
    <a class="logo hd-logo" href="/" aria-label="LATZ 홈"><img src="/assets/logo/latz-black.svg" alt="LATZ" width="72" height="46"></a>
    <div class="hd-right">
      <a href="#">Login</a>
      <a href="/shop/">Cart</a>
    </div>
  </div>
</header>

<main>
  <section class="acct-wrap">
    <div class="acct-card{card_cls}">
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
            <tr><th>목적</th><td>회원 식별과 로그인, 주문/배송/고객 문의 응대, 부정 이용 방지, 만 19세 이상 확인</td></tr>
            <tr><th>항목</th><td>이메일, 이름(또는 닉네임), 로그인 방법별 식별자(카카오/네이버/구글), 휴대전화번호(입력한 경우), 가입/로그인 일시, 접속 기록. 이메일 가입은 비밀번호(일방향 암호화)</td></tr>
            <tr><th>보유기간</th><td>탈퇴 시 지체 없이 파기. 단, 주문/결제 기록은 「전자상거래법」에 따라 5년, 불만/분쟁 기록은 3년 보관</td></tr>
          </table>
          <p class="note">회원 서비스 제공(계약 이행)에 필요한 최소한의 정보로, 「개인정보 보호법」 제15조 제1항 제4호에 따라 처리합니다. 회원정보는 대한민국(서울) 데이터센터에 보관하며, 위탁/국외 이전은 <a href="/privacy" target="_blank" rel="noopener">개인정보처리방침</a>에 공개합니다.</p>
        </details>
        <label class="ck"><input type="checkbox" name="marketing_use"> <span><em class="ck-opt">[선택]</em> 마케팅 목적의 개인정보 수집/이용에 동의합니다.</span></label>
        <details class="ck-detail">
          <summary>내용 보기</summary>
          <table>
            <tr><th>목적</th><td>신상품/이벤트/할인 혜택 안내, 맞춤 혜택 제공</td></tr>
            <tr><th>항목</th><td>이름, 이메일, 휴대전화번호, 구매/이용 이력</td></tr>
            <tr><th>보유기간</th><td>탈퇴 또는 동의 철회 시까지</td></tr>
          </table>
          <p class="note">동의하지 않아도 회원가입과 구매를 그대로 이용할 수 있습니다. 마이페이지에서 언제든지 철회할 수 있습니다.</p>
        </details>
        <div class="ck ck-group">
          <span><em class="ck-opt">[선택]</em> 광고성 정보 수신 동의</span>
          <span class="ck-sub">
            <label><input type="checkbox" name="ad_email"> 이메일</label>
            <label><input type="checkbox" name="ad_kakao"> 카카오톡</label>
          </span>
        </div>
        <p class="note">광고성 정보는 동의한 방법으로만 보내고, 2년마다 수신 동의 여부를 다시 확인합니다. 거부해도 주문/배송 안내는 받으실 수 있습니다.</p>
      </fieldset>"""

# 261207 대표: 카카오 간편 로그인 버튼 뺌 / 261215 대표: 구글도 뺌(네이버만)
SOCIAL = """
      <div class="social" data-social>
        <button type="button" class="sbtn sbtn-naver" data-provider="naver" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M15.3 12.6 8.5 3H3v18h5.7v-9.6L15.5 21H21V3h-5.7z"/></svg>네이버 1초 로그인/회원가입</button>
        <button type="button" class="sbtn sbtn-google" data-provider="google" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.6 12.3c0-.8-.1-1.6-.2-2.3H12v4.3h5.9c-.3 1.4-1 2.5-2.2 3.3v2.8h3.6c2.1-1.9 3.3-4.8 3.3-8.1z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.9C3.9 20.5 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.8 14.1c-.2-.7-.4-1.4-.4-2.1s.1-1.4.4-2.1V7H2.1C1.4 8.5 1 10.2 1 12s.4 3.5 1.1 5l3.7-2.9z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2C17.5 2.1 15 1 12 1 7.7 1 3.9 3.5 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4z"/></svg>구글 1초 로그인/회원가입</button>
      </div>
      <p class="or" data-or hidden><span>또는</span></p>"""

# 261207 대표: 아누아 로그인 구성(간편가입 -> 혜택 -> 또는 -> 이메일). SOCIAL 을 버튼 묶음과 '또는' 줄로 나눠 씀
SOCIAL_TOP, _or_rest = SOCIAL.split('      <p class="or" data-or hidden>')
OR = '\n      <p class="or" data-or hidden>' + _or_rest + '\n'
# 261215 대표: 아누아 로그인 화면처럼 큰 제목 + 3D 쿠폰팩 그림(힉스필드 생성, 시안 v1-1, 대표가 최종 선택). 문구 "신규회원 누구나 / 2만원 쿠폰팩" 대표 확정
# 261215 대표: 아누아처럼 맨 위에 계속 떠 있는 띠 (쿠폰팩이 보이는 로그인·가입 화면만)
PROMO = '\n<div class="promo-bar">회원가입 즉시 <b>2만원 쿠폰팩</b> 증정</div>'
BENEFIT = """
      <div class="acct-benefit ab-pack"><p class="ab-kick"><span class="pc">신규회원 누구나</span><span class="mo">오직 공식몰에서만 드리는</span></p><p class="ab-big"><span class="pc">2만원 쿠폰팩</span><span class="mo">신규 회원 혜택</span></p><img class="ab-art" src="/assets/img/gen/coupon-pack-480.webp?v=3" srcset="/assets/img/gen/coupon-pack-480.webp?v=3 480w, /assets/img/gen/coupon-pack-720.webp?v=3 720w" sizes="300px" width="480" height="480" alt="라츠 회원가입 쿠폰팩" loading="lazy"></div>
"""

PAGES = [
    {
        "path": "login", "page": "login", "title": "로그인", "h1": "로그인", "layout": "auth",
        "lead": '<p class="acct-lead">아이디와 비밀번호 입력하기 번거로우시죠?<br>1초 회원가입으로 입력 없이 간편하게 로그인하세요.</p>',
        "body": SOCIAL_TOP + BENEFIT + OR + """
      <div class="acct-seg"><span aria-current="true">기존 회원이세요?</span><a href="/order/lookup/">비회원 주문조회</a></div>
      <form class="form" data-form="login" novalidate>
        <label class="fld"><span>이메일</span><input type="email" name="email" autocomplete="email" required maxlength="254"></label>
        <label class="fld"><span>비밀번호</span><span class="pw"><input type="password" name="password" autocomplete="current-password" required minlength="8" maxlength="72"><button type="button" class="pw-toggle" data-pw-toggle aria-label="비밀번호 보기" aria-pressed="false"><svg class="eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg></button></span></label>
        <button class="btn-main btn-soft" type="submit">기존 회원 로그인</button>
      </form>
      <p class="acct-links acct-links-split"><a href="/account/reset-password/">비밀번호 찾기</a><a href="/signup/" data-keep-next>회원가입</a></p>""",
    },
    {
        # 261207 대표: 가입 첫 화면은 간편가입 버튼만, 이메일 가입은 다음 화면으로 (아누아 회원가입 구성)
        "path": "signup", "page": "signup", "title": "회원가입", "h1": "회원가입", "layout": "auth",
        "lead": '<p class="acct-lead">1초 회원가입으로 입력 없이 간편하게 가입하세요.</p>',  # 261215 대표: 첫 줄 삭제
        "body": SOCIAL_TOP + BENEFIT + OR + """
      <a class="btn-sub" href="/signup/email/" data-keep-next>이메일/비밀번호로 가입하기</a>
      <p class="acct-links">이미 회원이신가요? <a href="/login/" data-keep-next>로그인</a></p>""",  # 261215 대표: 아래 "첫 구매가 빨라지는 1초 회원가입" 문구 삭제
    },
    {
        "path": "signup/box", "page": "signup", "title": "회원가입", "h1": "회원가입", "layout": "auth",
        # 261215 대표: 택배 동봉물(팜플렛) QR 도착 화면. /signup/ 과 완전히 같은 화면이고, 가입 경로만 signup_source='box' 로 남긴다 (account.js)
        "body_attrs": ' data-signup-source="box"',
        "lead": '<p class="acct-lead">1초 회원가입으로 입력 없이 간편하게 가입하세요.</p>',  # 261215 대표: 첫 줄 삭제
        "body": SOCIAL_TOP + BENEFIT + OR + """
      <a class="btn-sub" href="/signup/email/" data-keep-next>이메일/비밀번호로 가입하기</a>
      <p class="acct-links">이미 회원이신가요? <a href="/login/" data-keep-next>로그인</a></p>""",  # 261215 대표: 아래 "첫 구매가 빨라지는 1초 회원가입" 문구 삭제
    },
    {
        "path": "signup/email", "page": "signup", "title": "이메일로 가입", "h1": "이메일로 가입", "layout": "auth", "wide": True,
        "lead": '<p class="acct-lead">이메일과 비밀번호를 정하고, 아래 항목에 동의해 주세요.</p>',
        "body": """
      <form class="form" data-form="signup" novalidate>
        <label class="fld"><span>이메일</span><input type="email" name="email" autocomplete="email" required maxlength="254"></label>
        <label class="fld"><span>비밀번호 <small>8자 이상, 영문/숫자 포함</small></span><span class="pw"><input type="password" name="password" autocomplete="new-password" required minlength="8" maxlength="72"><button type="button" class="pw-toggle" data-pw-toggle aria-label="비밀번호 보기" aria-pressed="false"><svg class="eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg></button></span></label>
        <label class="fld"><span>비밀번호 확인</span><span class="pw"><input type="password" name="password2" autocomplete="new-password" required minlength="8" maxlength="72"><button type="button" class="pw-toggle" data-pw-toggle aria-label="비밀번호 보기" aria-pressed="false"><svg class="eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg></button></span></label>
""" + CONSENTS + """
        <button class="btn-main" type="submit">가입하기</button>
      </form>
      <div class="done" data-done hidden>
        <p><b data-email></b>(으)로 확인 메일을 보냈습니다.<br>메일의 링크를 누르면 가입이 끝납니다.</p>
        <p class="note">메일이 오지 않으면 스팸함을 확인해 주세요.</p>
      </div>
      <p class="acct-links"><a href="/signup/" data-keep-next>다른 방법으로 가입</a><span class="sep" aria-hidden="true">|</span><a href="/login/" data-keep-next>로그인</a></p>""",
    },
    {
        "path": "auth/callback", "page": "callback", "title": "로그인 중", "h1": "로그인 중입니다", "layout": "auth",
        "lead": '<p class="acct-lead">잠시만 기다려 주세요.</p>',
        "body": '      <div class="spinner" aria-hidden="true"></div>',
    },
    {
        # 261206 인증 메일 링크를 supabase.co 대신 latz.co.kr 로 받는 화면 (supabase/templates/, account.js H.confirm)
        "path": "auth/confirm", "page": "confirm", "title": "확인 중", "h1": "확인하고 있습니다", "layout": "auth",
        "lead": '<p class="acct-lead" data-lead>잠시만 기다려 주세요.</p>',
        "body": """      <div class="spinner" aria-hidden="true" data-spinner></div>
      <p class="acct-links" data-after hidden><a href="/login/">로그인</a><span class="sep" aria-hidden="true">|</span><a href="/account/reset-password/">비밀번호 찾기</a></p>""",
    },
    {
        "path": "account/welcome", "page": "welcome", "title": "가입 마무리", "h1": "가입을 마무리해 주세요", "layout": "auth", "wide": True,
        "lead": '<p class="acct-lead">라츠 회원 서비스를 이용하려면 아래 필수 항목에 동의해 주세요.</p>',
        "body": """
      <form class="form" data-form="welcome" novalidate>
        <label class="fld" data-contact hidden><span>이메일 <small data-contact-hint>주문/배송 안내를 받을 주소</small></span><input type="email" name="contact_email" autocomplete="email" maxlength="254"></label>
""" + CONSENTS + """
        <button class="btn-main" type="submit">동의하고 시작하기</button>
      </form>
      <p class="acct-links"><button type="button" class="linkbtn" data-signout>가입하지 않고 로그아웃</button></p>""",
    },
    {
        "path": "account/reset-password", "page": "reset", "title": "비밀번호 재설정", "h1": "비밀번호 재설정", "layout": "auth",
        "lead": "",
        "body": """
      <form class="form" data-form="reset-request" novalidate>
        <p class="acct-lead">가입한 이메일을 입력하시면 비밀번호를 바꿀 수 있는 링크를 보내 드립니다.</p>
        <label class="fld"><span>이메일</span><input type="email" name="email" autocomplete="email" required maxlength="254"></label>
        <button class="btn-main" type="submit">재설정 메일 받기</button>
      </form>
      <form class="form" data-form="reset-set" novalidate hidden>
        <p class="acct-lead">새 비밀번호를 입력해 주세요.</p>
        <label class="fld"><span>새 비밀번호 <small>8자 이상, 영문/숫자 포함</small></span><span class="pw"><input type="password" name="password" autocomplete="new-password" required minlength="8" maxlength="72"><button type="button" class="pw-toggle" data-pw-toggle aria-label="비밀번호 보기" aria-pressed="false"><svg class="eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg></button></span></label>
        <label class="fld"><span>새 비밀번호 확인</span><span class="pw"><input type="password" name="password2" autocomplete="new-password" required minlength="8" maxlength="72"><button type="button" class="pw-toggle" data-pw-toggle aria-label="비밀번호 보기" aria-pressed="false"><svg class="eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg></button></span></label>
        <button class="btn-main" type="submit">비밀번호 바꾸기</button>
      </form>
      <p class="acct-links"><a href="/login/">로그인으로 돌아가기</a></p>""",
    },
    {
        "path": "account", "page": "account", "title": "마이페이지", "h1": "마이페이지",
        "lead": '<p class="acct-lead" data-hello></p>',
        "body": """
      <ul class="acct-menu">
        <li><a href="/account/profile/"><b>회원정보</b><span>이름/연락처, 수신 동의, 성인 인증 상태</span></a></li>
        <li><a href="/account/orders/"><b>주문 내역</b><span>주문 상태, 배송 조회, 취소</span></a></li>
        <li><a href="/account/delete/"><b>회원 탈퇴</b><span>탈퇴하면 지워지는 정보와 보관되는 정보 안내</span></a></li>
      </ul>
      <p class="acct-links"><button type="button" class="linkbtn" data-signout>로그아웃</button></p>""",
    },
    {
        "path": "account/orders", "page": "orders", "title": "주문 내역", "h1": "주문 내역", "card": " acct-card-orders",
        "lead": '<p class="acct-lead">회원으로 주문한 내역입니다. 주문을 누르면 자세히 보고 취소할 수 있습니다.</p>',
        "body": """
      <ul class="ord-list" data-orders aria-busy="true"><li class="ord-empty">불러오는 중입니다</li></ul>
      <p class="note">비회원으로 주문했다면 <a href="/order/lookup/">비회원 주문조회</a>에서 확인해 주세요.</p>
      <p class="acct-links"><a href="/account/">마이페이지로</a></p>""",
    },
    {
        "path": "account/profile", "page": "profile", "title": "회원정보", "h1": "회원정보",
        "lead": '<p class="acct-lead">연락처와 수신 동의를 확인하고 바꿀 수 있습니다.</p>',
        "body": """
      <form class="form" data-form="profile" novalidate>
        <label class="fld"><span>이메일 <small>로그인에 쓰는 주소는 바꿀 수 없습니다</small></span><input type="email" name="login_email" disabled></label>
        <label class="fld"><span>이름</span><input type="text" name="display_name" autocomplete="name" maxlength="40"></label>
        <label class="fld"><span>휴대전화번호 <small>선택, 주문서 자동 입력용 (숫자만)</small></span><input type="tel" name="phone" autocomplete="tel" inputmode="numeric" pattern="01[0-9]{8,9}" maxlength="11"></label>
        <button class="btn-main" type="submit">저장</button>
      </form>
      <h2 class="acct-h2">수신 동의</h2>
      <form class="form" data-form="marketing" novalidate>
        <label class="ck"><input type="checkbox" name="marketing_use"> <span><em class="ck-opt">[선택]</em> 마케팅 목적의 개인정보 수집/이용</span></label>
        <label class="ck"><input type="checkbox" name="ad_email"> <span><em class="ck-opt">[선택]</em> 광고성 정보 수신 — 이메일</span></label>
        <label class="ck"><input type="checkbox" name="ad_kakao"> <span><em class="ck-opt">[선택]</em> 광고성 정보 수신 — 카카오톡</span></label>
        <p class="note" data-consent-dates></p>
        <button class="btn-main btn-sub" type="submit">수신 동의 저장</button>
      </form>
      <h2 class="acct-h2">성인 인증</h2>
      <p class="kv" data-adult>확인 중…</p>
      <p class="note" data-adult-note hidden>별도 인증 버튼 없이, 첫 주문 결제 뒤 휴대폰 본인인증으로 1회 진행됩니다(1년 유효).</p>
      <h2 class="acct-h2">저장한 배송지 <small class="acct-h2-sub">(최대 5개)</small></h2>
      <ul class="addr-list" data-addresses aria-busy="true"><li class="addr-empty">확인 중…</li></ul>
      <div class="addr-actions" data-addr-actions hidden>
        <button type="button" class="btn-main btn-sub" data-addr-open>배송지 추가</button>
      </div>
      <form class="form addr-form" data-form="address" novalidate hidden>
        <label class="fld"><span>배송지 별칭 <small>선택 (예: 집, 회사)</small></span><input type="text" name="label" maxlength="20"></label>
        <label class="fld"><span>받는 분</span><input type="text" name="recipient" autocomplete="shipping name" required maxlength="40"></label>
        <label class="fld"><span>연락처 <small>숫자만</small></span><input type="tel" name="phone" autocomplete="shipping tel" inputmode="numeric" required maxlength="13"></label>
        <label class="fld"><span>우편번호</span>
          <span class="addr-post"><input type="text" name="postcode" autocomplete="shipping postal-code" inputmode="numeric" required maxlength="5"><button type="button" class="addr-post-btn" data-postcode>주소 찾기</button></span>
        </label>
        <label class="fld"><span>주소</span><input type="text" name="address1" autocomplete="shipping address-line1" required maxlength="200"></label>
        <label class="fld"><span>상세 주소 <small>선택</small></span><input type="text" name="address2" autocomplete="shipping address-line2" maxlength="200"></label>
        <label class="fld"><span>배송 메모 <small>선택</small></span><input type="text" name="memo" maxlength="100" placeholder="예: 문 앞에 놓아 주세요"></label>
        <label class="ck"><input type="checkbox" name="is_default"> <span>기본 배송지로 설정</span></label>
        <div class="addr-btns">
          <button class="btn-main btn-sub" type="button" data-addr-cancel>취소</button>
          <button class="btn-main" type="submit">배송지 저장</button>
        </div>
      </form>
      <p class="acct-links"><a href="/account/">마이페이지로</a></p>""",
    },
    {
        "path": "account/delete", "page": "delete", "title": "회원 탈퇴", "h1": "회원 탈퇴",
        "lead": '<p class="acct-lead">탈퇴하기 전에 지워지는 정보와 보관되는 정보를 확인해 주세요.</p>',
        "body": """
      <div class="acct-prose">
        <h2>바로 지워지는 정보</h2>
        <ul>
          <li>회원정보(이메일, 이름, 휴대전화번호), 로그인 연결 정보</li>
          <li>동의 이력, 성인 인증 결과, 장바구니, 저장한 배송지, 쓰지 않은 쿠폰</li>
        </ul>
        <h2>법에 따라 보관되는 정보</h2>
        <ul>
          <li>주문/결제/배송 기록 5년, 불만/분쟁 처리 기록 3년 (「전자상거래법」). 결제하지 않고 닫힌 주문은 30일 뒤 파기</li>
          <li>첫 주문 할인을 받은 경우, 중복 지급을 막기 위한 기록(본인인증 연계정보를 비밀 키로 바꾼 값) 5년</li>
          <li>회원 정보와 연결을 끊은 상태로 따로 보관하고, 기간이 지나면 파기합니다</li>
        </ul>
        <p class="note">결제 완료/배송 준비/배송 중인 주문이 있으면 배송이 끝난 뒤 탈퇴할 수 있습니다. 보안을 위해 최근 10분 안에 로그인한 상태에서만 탈퇴할 수 있습니다.</p>
      </div>
      <form class="form" data-form="delete" novalidate>
        <label class="ck"><input type="checkbox" name="confirm" required> <span>위 내용을 확인했으며 탈퇴합니다.</span></label>
        <button class="btn-main btn-danger" type="submit">탈퇴하기</button>
      </form>
      <p class="acct-links"><a href="/account/">마이페이지로</a></p>""",
    },
]


def build(p):
    tpl = AUTH if p.get("layout") == "auth" else SITE
    page = tpl.format(title=p["title"], page=p["page"], h1=p["h1"], lead=p["lead"], body=p["body"],
                      footer=footer, promo=PROMO if BENEFIT in p["body"] else "", body_attrs=p.get("body_attrs", ""), card_cls=p.get("card") or (" acct-card-wide" if p.get("wide") else ""))
    out = ROOT / p["path"] / "index.html"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(page)
    return out


if __name__ == "__main__":
    for p in PAGES:
        print(build(p).relative_to(ROOT))
