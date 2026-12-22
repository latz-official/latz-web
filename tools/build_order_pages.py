#!/usr/bin/env python3
"""주문 화면 생성기 (261206, 묶음 ⓑ).

index.html 의 푸터를 가져와 장바구니/주문서/주문 완료/비회원 주문 조회 화면을 만든다.
문구를 고칠 때는 이 파일만 고치고 다시 실행한다:  python3 tools/build_order_pages.py
화면 동작은 assets/js/cart.js/checkout.js, 모양은 assets/css/account.css + order.css (site.css 는 건드리지 않음).

주문서 고지/동의 문구는 법 검토 초안 기준이며 대표/변호사 확인 전이다 (설계 D19/D27).
마케팅(광고성 정보) 수신 동의는 혜택과 연결하지 않는다 (대표 결정 261206): 기본 해제, 필수와 분리, '광고'임을 문구에 분명히.
혜택은 회원가입 쿠폰(261210, 첫 주문만). 첫 주문 10% 할인은 꺼져 있음(DB coupons FIRST_ORDER). 켜면 본인인증 뒤 서버가 계산해 최종 금액을 다시 보여 줌.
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
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/assets/logo/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/assets/logo/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@200;300;400;500&display=swap">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" integrity="sha384-GIdEBaqGN9mNkDkMkzMHW8EKUqtpPIe/sLj1X7DIrnc9uPtLROJgmuDlh+3rBw0j" crossorigin="anonymous">
<link rel="stylesheet" href="/assets/css/site.css">
<link rel="stylesheet" href="/assets/css/account.css">
<link rel="stylesheet" href="/assets/css/order.css">
<link rel="stylesheet" href="/assets/css/tone.css">
<script src="/assets/js/ga.js" defer></script>
<script src="/assets/js/config.js" defer></script>
<script src="/assets/js/latz-auth.js" defer></script>
<script src="/assets/js/header-account.js" defer></script>
<script src="/assets/js/cart.js" defer></script>
<script src="/assets/js/checkout.js" defer></script>
</head>
<body class="subpage acct ord{extra_class}" data-page="{page}">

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
    <div class="wrap acct-box">
      <p class="kicker" lang="en">{kicker}</p>
      <h1 class="acct-title">{h1}</h1>
      {steps}{lead}
      <p class="acct-msg" role="status" aria-live="polite" hidden></p>
{body}
    </div>
  </section>
</main>
{paybar}
{footer}
</body>
</html>
"""

SUMMARY = """
          <div class="card" data-summary>
            <h2>결제 금액</h2>
            <dl class="sum">
              <dt>상품 금액</dt><dd data-sum="subtotal">-</dd>
              <dt data-row="discount" hidden>쿠폰 할인</dt><dd data-row="discount" class="neg" data-sum="discount" hidden>-</dd>
              <dt>배송비</dt><dd data-sum="shipping">-</dd>
              <dt class="sum-total">합계</dt><dd data-sum="total">-</dd>
            </dl>
            <p class="hint" data-ship-hint></p>
            <p class="hint" data-fo-hint hidden></p>
            {button}
          </div>"""

CART_BODY = """
      <div class="ord-cols" data-cart>
        <div>
          <div class="card">
            <div class="ship-bar" data-ship-bar hidden>
              <p data-ship-bar-text></p>
              <div class="bar" aria-hidden="true"><i data-ship-bar-fill></i></div>
            </div>
            <h2>담은 상품</h2>
            <ul class="lines" data-lines></ul>
            <div class="empty" data-empty hidden>
              <p>장바구니가 비어 있습니다.</p>
              <a class="btn btn-buy" href="/shop/">상품 보러 가기</a>
            </div>
          </div>
        </div>
        <aside class="ord-side">""" + SUMMARY.format(button='<a class="btn btn-buy btn-block" href="/checkout/" data-go-checkout>주문하기</a>') + """
          <p class="note center">회원이 아니어도 주문할 수 있습니다. 휴대폰 본인인증으로 만 19세 이상인지 확인한 뒤 발송합니다. 회원가입하면 첫 주문에 쓰는 쿠폰을 드립니다.</p>
        </aside>
      </div>"""

CHECKOUT_BODY = """
      <form class="ord-cols" data-form="checkout" novalidate>
        <div>
          <div class="card">
            <h2>주문 상품</h2>
            <ul class="lines" data-lines></ul>
          </div>

          <div class="card" data-guest-note hidden>
            <p class="note">회원으로 주문하면 성인 인증을 1년에 한 번만 하고, 쿠폰을 쓸 수 있습니다. <a href="/login/" data-login-link>로그인</a></p>
          </div>

          <div class="card">
            <h2>주문하는 분</h2>
            <div class="form">
              <div class="grid2">
                <label class="fld"><span>이름</span><input type="text" name="orderer_name" autocomplete="name" required maxlength="40"></label>
                <label class="fld"><span>휴대전화번호 <small>숫자만</small></span><input type="tel" name="orderer_phone" autocomplete="tel" inputmode="numeric" required maxlength="13"></label>
              </div>
              <label class="fld"><span>이메일 <small>주문 확인 메일을 보내 드립니다</small></span><input type="email" name="orderer_email" autocomplete="email" maxlength="254"></label>
            </div>
          </div>

          <div class="card">
            <h2>받는 분</h2>
            <div class="form">
              <label class="fld" data-saved-wrap hidden><span>저장한 배송지</span><select name="saved_address" data-saved></select></label>
              <label class="ck"><input type="checkbox" name="same_as_orderer"> <span>주문하는 분과 같아요</span></label>
              <div class="grid2">
                <label class="fld"><span>이름</span><input type="text" name="recipient_name" autocomplete="shipping name" required maxlength="40"></label>
                <label class="fld"><span>연락처 <small>숫자만</small></span><input type="tel" name="recipient_phone" autocomplete="shipping tel" inputmode="numeric" required maxlength="13"></label>
              </div>
              <label class="fld"><span>우편번호</span>
                <span class="post"><input type="text" name="postcode" autocomplete="shipping postal-code" inputmode="numeric" required maxlength="5"><button type="button" class="btn-line" data-postcode>주소 찾기</button></span>
              </label>
              <label class="fld"><span>주소</span><input type="text" name="address1" autocomplete="shipping address-line1" required maxlength="200"></label>
              <label class="fld"><span>상세 주소</span><input type="text" name="address2" autocomplete="shipping address-line2" maxlength="200"></label>
              <label class="fld"><span>배송 메모 <small>선택</small></span><input type="text" name="memo" maxlength="100" placeholder="예: 문 앞에 놓아 주세요"></label>
              <label class="ck" data-save-address hidden><input type="checkbox" name="save_address"> <span><em class="ck-opt">[선택]</em> 이 배송지를 저장합니다 (마이페이지 회원정보에서 지울 수 있어요)</span></label>
            </div>
          </div>

          <div class="card" data-coupon-card hidden>
            <h2>쿠폰 <small>주문당 1장</small></h2>
            <label class="fld"><span class="sr-only">쿠폰 선택</span><select name="coupon" data-coupons><option value="">쿠폰을 쓰지 않음</option></select></label>
          </div>

          <div class="card">
            <h2>결제 수단</h2>
            <fieldset class="radios">
              <legend class="sr-only">결제 수단</legend>
              <!-- 보이는 것/순서는 config.js PAY_METHODS 가 정한다. 간편결제는 이니시스 승인 전이라 운영에서는 숨김 (261206) -->
              <label class="radio"><input type="radio" name="pay_method" value="CARD" checked> 신용/체크카드</label>
              <label class="radio" hidden><input type="radio" name="pay_method" value="KAKAOPAY"> <i class="pm pm-kakao" aria-hidden="true">pay</i>카카오페이</label>
              <label class="radio" hidden><input type="radio" name="pay_method" value="NAVERPAY"> <i class="pm pm-naver" aria-hidden="true">N</i>네이버페이</label>
              <label class="radio" hidden><input type="radio" name="pay_method" value="TOSSPAY"> <i class="pm pm-toss" aria-hidden="true">toss</i>토스페이</label>
              <label class="radio" hidden><input type="radio" name="pay_method" value="SAMSUNGPAY"> <i class="pm pm-samsung" aria-hidden="true">S</i>삼성페이</label>
              <label class="radio" hidden><input type="radio" name="pay_method" value="PAYCO"> <i class="pm pm-payco" aria-hidden="true">P</i>페이코</label>
              <label class="radio"><input type="radio" name="pay_method" value="TRANSFER"> 계좌이체</label>
              <label class="radio" hidden><input type="radio" name="pay_method" value="VIRTUAL_ACCOUNT"> 무통장입금 (가상계좌)</label>
              <label class="radio" hidden><input type="radio" name="pay_method" value="MOBILE"> 휴대폰 결제</label>
            </fieldset>
            <p class="hint" data-va-hint hidden>주문하면 입금할 계좌가 바로 발급됩니다. 기한 안에 입금하지 않으면 주문이 자동으로 취소됩니다.</p>
          </div>

          <div class="card">
            <h2>확인과 동의</h2>
            <div class="consents">
              <label class="ck"><input type="checkbox" name="agree_purchase" required> <span><em class="ck-req">[필수]</em> 주문 내용을 확인했으며, 아래 내용에 동의하고 결제합니다.</span></label>
              <p class="note">통신판매업자는 미성년자와 재화등의 거래에 관한 계약을 체결할 때에는 법정대리인이 그 계약에 동의하지 아니하면 미성년자 본인 또는 법정대리인이 그 계약을 취소할 수 있다는 내용을 미성년자에게 고지하여야 한다.</p>
              <details class="ck-detail">
                <summary>주문/배송을 위한 개인정보 처리</summary>
                <table>
                  <tr><th>목적</th><td>주문 접수/결제/배송, 주문 확인 연락, 교환/환불/고객 문의 응대, 만 19세 이상 확인, 첫 주문 할인 중복 지급 방지</td></tr>
                  <tr><th>항목</th><td>주문하는 분 이름/휴대전화번호/이메일, 받는 분 이름/연락처/주소, 결제 기록, 본인인증 결과(성인 여부/인증 일시, 연계정보(CI)를 비밀 키로 바꾼 값 — 원래 값은 저장하지 않음)</td></tr>
                  <tr><th>보유기간</th><td>「전자상거래법」에 따라 계약/결제/배송 기록 5년, 불만/분쟁 기록 3년. 결제하지 않고 닫힌 주문은 30일 뒤 파기. 첫 주문 할인 중복 방지 기록 5년</td></tr>
                </table>
                <p class="note">이 주문이 어디서 왔는지 알기 위해, 이 브라우저에 모아 둔 사이트 방문 기록(무작위 방문자 번호, 들어온 사이트 주소, 광고 링크 꼬리표, 본 페이지 주소)을 주문과 함께 저장합니다. 이름/연락처는 방문 기록에 넣지 않으며, 주문 기록을 파기할 때 함께 파기합니다(<a href="/privacy" target="_blank" rel="noopener">개인정보처리방침</a> 2번).</p>
                <p class="note">결제는 포트원/KG이니시스, 배송은 택배사에 맡겨 처리합니다. 자세한 위탁 내용은 <a href="/privacy" target="_blank" rel="noopener">개인정보처리방침</a>에 공개합니다.</p>
              </details>
              <details class="ck-detail">
                <summary>청약철회(주문 취소/반품) 안내</summary>
                <p class="note">상품을 받은 날부터 7일 안에 청약철회(반품)를 할 수 있습니다. 상품이 표시/광고 내용과 다르거나 계약과 다르게 이행된 경우에는 받은 날부터 3개월, 그 사실을 안 날부터 30일 안에 할 수 있습니다. 배송 준비 전에는 주문 조회 화면에서 취소할 수 있습니다(비회원은 주문한 브라우저 창(탭)을 닫기 전에 조회하거나 카카오톡 채널로). 반품이 도착한 날부터 3영업일 안에 환불합니다. 단순 변심 반품의 배송비는 구매자가 부담합니다. 자세한 내용은 <a href="/shipping" target="_blank" rel="noopener">배송/교환/환불 안내</a>와 <a href="/terms" target="_blank" rel="noopener">이용약관</a>을 확인해 주세요.</p>
              </details>

              <div class="opt-box" data-marketing>
                <label class="ck"><input type="checkbox" name="marketing_use"> <span><em class="ck-opt">[선택]</em> 광고성 정보 수신 동의 <small>(광고/마케팅 목적 개인정보 수집/이용)</small></span></label>
                <span class="ck-sub">
                  <label><input type="checkbox" name="ad_email"> 이메일</label>
                  <label><input type="checkbox" name="ad_kakao"> 카카오톡</label>
                </span>
                <details class="ck-detail">
                  <summary>내용 보기</summary>
                  <table>
                    <tr><th>목적</th><td>신상품/이벤트 등 광고성 정보 전송</td></tr>
                    <tr><th>항목</th><td>이름, 이메일, 휴대전화번호, 구매/이용 이력</td></tr>
                    <tr><th>보유기간</th><td>동의 철회 또는 회원 탈퇴 시까지 (비회원은 동의 철회 시까지)</td></tr>
                  </table>
                  <p class="note">동의하지 않아도 주문/결제와 쿠폰 등 모든 혜택은 그대로입니다. 광고성 정보는 동의한 방법으로만 보내며, 언제든 수신을 거부할 수 있습니다.</p>
                </details>
              </div>
            </div>
          </div>
        </div>

        <aside class="ord-side">
          <p class="adult-note"><span aria-hidden="true">🔞</span><span><b>만 19세 이상만 구매할 수 있습니다.</b> 휴대폰 본인인증으로 확인합니다. <span data-adult-hint>회원은 1년에 한 번만 인증합니다.</span></span></p>""" + SUMMARY.format(button='<button class="btn btn-buy btn-block" type="submit" data-pay>결제하기</button>') + """
          <div class="test-iv" data-test-iv hidden>
            <p><b>시험용 본인인증 (이 컴퓨터에서만)</b><br>본인인증 채널이 아직 없어 생년월일로 대신 확인합니다. 실제 사이트에서는 나타나지 않습니다.</p>
            <div class="row"><input type="date" name="test_birth" value="1990-01-01" aria-label="시험용 생년월일"><button type="button" class="btn-line" data-test-iv-go>인증한 것으로 하기</button></div>
          </div>
        </aside>
      </form>"""

COMPLETE_BODY = """
      <div data-complete>
        <div class="card" data-state="checking">
          <div class="spinner" aria-hidden="true"></div>
          <p>결제를 확인하고 있습니다. 이 화면을 닫지 말아 주세요.</p>
        </div>
        <div class="card" data-state="ok" hidden>
          <p class="result-icon" aria-hidden="true">✓</p>
          <h2>주문이 완료되었습니다</h2>
          <dl class="kv" data-order-kv></dl>
        </div>
        <div class="card" data-state="deposit" hidden>
          <p class="result-icon" aria-hidden="true">✓</p>
          <h2>주문이 접수되었습니다. 아래 계좌로 입금해 주세요</h2>
          <dl class="kv" data-deposit-kv></dl>
          <p class="note">입금이 확인되면 주문이 확정되고 배송을 준비합니다. 기한이 지나면 주문은 자동으로 취소됩니다. 계좌는 주문 조회에서도 다시 볼 수 있습니다.</p>
          <dl class="kv" data-order-kv></dl>
        </div>
        <div class="card" data-state="pending" hidden>
          <h2>결제 확인이 늦어지고 있습니다</h2>
          <p class="note">결제가 끝났다면 잠시 뒤 주문이 자동으로 확정됩니다. 주문 조회에서 상태를 확인해 주세요.</p>
        </div>
        <div class="card" data-state="fail" hidden>
          <h2>결제가 완료되지 않았습니다</h2>
          <p data-fail-reason class="note"></p>
          <p class="note">돈이 빠져나갔는데 이 화면이 보이면, 결제는 자동으로 취소됩니다. 궁금한 점은 카카오톡 채널로 문의해 주세요.</p>
        </div>
        <div class="card" data-items-card hidden>
          <h2>주문 상품</h2>
          <ul class="lines" data-lines></ul>
          <dl class="sum" data-sum-final></dl>
        </div>
        <div class="card" data-guest-keep hidden>
          <p class="note"><b>비회원 주문</b>은 주문번호와 휴대전화번호로 조회할 수 있습니다. 결제한 주문의 취소는 이 창(탭)을 닫기 전에 주문 조회에서 하거나, 그 뒤에는 카카오톡 채널로 요청해 주세요. 주문번호를 꼭 적어 두세요.</p>
        </div>
        <p class="acct-links"><a href="/order/lookup/" data-lookup-link>주문 조회</a> <span aria-hidden="true">/</span> <a href="/shop/">쇼핑 계속하기</a> <span data-retry hidden><span aria-hidden="true">/</span> <a href="/checkout/">주문서로 돌아가기</a></span></p>
      </div>"""

LOOKUP_BODY = """
      <form class="form" data-form="lookup" novalidate>
        <label class="fld"><span>주문번호 <small>예: L261206-48203917</small></span><input type="text" name="order_no" required maxlength="20" autocomplete="off" spellcheck="false"></label>
        <label class="fld"><span>주문한 분 휴대전화번호 <small data-phone-opt hidden>로그인한 회원은 비워도 됩니다</small></span><input type="tel" name="phone" inputmode="numeric" maxlength="13" autocomplete="tel"></label>
        <button class="btn btn-buy btn-block" type="submit">주문 조회</button>
      </form>
      <div data-result hidden>
        <div class="card">
          <h2><span data-order-no></span> <span class="badge" data-status></span></h2>
          <dl class="kv" data-order-kv></dl>
        </div>
        <div class="card" data-deposit hidden>
          <h2>입금할 계좌</h2>
          <dl class="kv" data-deposit-kv></dl>
          <p class="note">기한 안에 입금하면 주문이 확정됩니다. 기한이 지나면 주문은 자동으로 취소됩니다.</p>
        </div>
        <div class="card">
          <h2>주문 상품</h2>
          <ul class="lines" data-lines></ul>
          <dl class="sum" data-sum-final></dl>
        </div>
        <div class="card" data-cancel-card hidden>
          <h2>주문 취소</h2>
          <p class="note" data-cancel-note></p>
          <label class="fld"><span>취소 사유 <small>선택</small></span><input type="text" name="cancel_reason" maxlength="100"></label>
          <button type="button" class="btn btn-block btn-danger" data-cancel>주문 취소하기</button>
        </div>
        <p class="note" data-cancel-help hidden>배송 준비가 시작된 주문은 카카오톡 채널로 취소/반품을 요청해 주세요.</p>
      </div>
      <p class="acct-links"><a href="/shop/">쇼핑 계속하기</a></p>"""

PAGES = [
    {"path": "cart", "page": "cart", "title": "장바구니", "kicker": "Cart", "h1": "장바구니", "lead": "", "body": CART_BODY, "wide": True,
     "step": 1, "paybar": "주문하기"},
    {"path": "checkout", "page": "checkout", "title": "주문서", "kicker": "Checkout", "h1": "주문서", "lead": "", "body": CHECKOUT_BODY, "wide": True,
     "step": 2, "paybar": "결제하기"},
    {"path": "order/complete", "page": "complete", "title": "주문 완료", "kicker": "Order", "h1": "주문 확인", "lead": "", "body": COMPLETE_BODY,
     "step": 3},
    {"path": "order/lookup", "page": "lookup", "title": "주문 조회", "kicker": "Order", "h1": "주문 조회",
     "lead": '<p class="acct-lead">비회원 주문은 주문번호와 주문할 때 적은 휴대전화번호로 조회합니다.</p>', "body": LOOKUP_BODY},
]


STEP_NAMES = ["장바구니", "주문서", "주문 완료"]


def steps_html(n):
    """장바구니 › 주문서 › 주문 완료 (지금 단계 굵게)"""
    if not n:
        return ""
    items = []
    for i, name in enumerate(STEP_NAMES, 1):
        cur = ' aria-current="step"' if i == n else ""
        cls = "is-cur" if i == n else ("is-done" if i < n else "")
        items.append(f'<li class="{cls}"{cur}>{name}</li>')
    return '<ol class="steps" aria-label="주문 단계">' + "".join(items) + "</ol>\n      "


def paybar_html(label):
    """모바일 아래 고정 막대: 합계 + 버튼 (화면의 원래 버튼이 보이면 숨김, cart.js)"""
    if not label:
        return ""
    return ('<div class="paybar" data-paybar hidden>\n'
            '  <div class="paybar-sum"><small>결제 예정 금액</small><b data-paybar-total>-</b></div>\n'
            f'  <button type="button" class="btn btn-buy" data-paybar-go>{label}</button>\n'
            '</div>\n')


def build(p):
    page = HEAD.format(title=p["title"], page=p["page"], kicker=p["kicker"], h1=p["h1"], lead=p["lead"], body=p["body"],
                       footer=footer, extra_class=" ord-wide" if p.get("wide") else "",
                       steps=steps_html(p.get("step")), paybar=paybar_html(p.get("paybar")))
    out = ROOT / p["path"] / "index.html"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(page)
    return out


if __name__ == "__main__":
    for p in PAGES:
        # 261215: order/lookup 은 a0e2064(261207)에서 HTML을 직접 고쳐 로그인 화면 톤으로 바꿈. 여기서 다시 만들면 예전 화면으로 돌아가므로 건너뜀
        if p["path"] == "order/lookup":
            continue
        print(build(p).relative_to(ROOT))
