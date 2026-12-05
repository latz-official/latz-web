#!/usr/bin/env python3
"""서브 페이지 생성기 (261205).

index.html 의 푸터를 그대로 가져와, 아래 PAGES 의 내용으로 /<slug>/index.html 을 만든다.
문구를 고칠 때는 이 파일의 PAGES 만 고치고 다시 실행한다:  python3 tools/build_pages.py

문구 원칙 (Workspace 의 261120 시정 문구 기준, 261028 홈페이지 결정 기준 #7·#10):
- 제품은 논알콜/비알코올, 알코올 1% 미만. 무알콜·0% 라고 부르지 않는다.
- 건강·숙취·취기 같은 효과, 원료가 몸에 하는 일은 쓰지 않는다. 원료는 이름만.
- 특허는 '출원'까지만. 숫자는 캔 표시사항(355ml, 32kcal, 당류 1g)과 와디즈 결과만.
- 운전 답변은 세 가지만: 괜찮다고 말할 수 없다 / 1% 미만 함유 / 법과 본인 판단.
모든 문구는 초안이며 대표 확인 전이다.
"""
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = "https://latz.co.kr"  # 261206 공식 도메인 연결 (그 전 latz-web.vercel.app)

index = (ROOT / "index.html").read_text()
footer = re.search(r"<footer class=\"site-footer\">.*?</footer>", index, re.S).group(0)
band = re.search(r"<a class=\"promo-band\".*?</a>", index, re.S).group(0)
footer = footer.replace('src="assets/', 'src="/assets/').replace('href="#buy"', 'href="/#buy"')

HEAD = """<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="naver-site-verification" content="930e67c0c3239ff1716b6a2fcbe53521c4e4f461" />
<script>document.documentElement.className+=" js"</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<!-- 골격 단계: 공개 전까지 검색 노출 차단 -->
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{url}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:type" content="website">
<meta property="og:url" content="{url}">
<link rel="icon" href="/assets/logo/latz-plum.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800;900&family=Barlow:wght@400;700&display=swap">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" integrity="sha384-GIdEBaqGN9mNkDkMkzMHW8EKUqtpPIe/sLj1X7DIrnc9uPtLROJgmuDlh+3rBw0j" crossorigin="anonymous">
<link rel="stylesheet" href="/assets/css/site.css">
<script src="/assets/js/ga.js" defer></script>
<script src="/assets/js/band.js" defer></script>
<script type="application/ld+json">
{jsonld}
</script>
</head>
<body class="subpage">

<header class="site-header hd2">
  <div class="wrap hd-row">
    <nav class="hd-left" aria-label="주요 메뉴">
      <a href="/shop/">Shop</a>
      <a href="/press">Press</a>
    </nav>
    <a class="logo hd-logo" href="/" aria-label="LATZ 홈"><img src="/assets/logo/latz-plum.svg" alt="LATZ" width="72" height="46"></a>
    <!-- 261205 서브 페이지: 오른쪽 위는 Login·Cart 대신 구매하기 버튼 하나. 스마트스토어가 아니라 샵으로 보냄 -->
    <div class="hd-right"><a class="btn btn-buy btn-sm" href="/shop/?from=sub_header">구매하기</a></div>
  </div>
</header>
{band}

<main>
"""

TAIL = """
  <section class="page-cta">
    <div class="wrap narrow center">
      <h2 class="page-cta-title">맥주 맛, 맥주 느낌<br>대체알코올로 즐기세요</h2>
      <p>355ml 한 캔 32kcal, 알코올 1% 미만. 12캔부터 무료배송입니다.</p>
      <a class="btn btn-buy" href="/shop/?from=sub_cta">구매하기</a>
    </div>
  </section>
</main>
{footer}
<!-- 261206 오른쪽 아래 SNS 아이콘 (푸터 링크는 그대로 둠). 인스타 주소는 https://www.instagram.com/latz_official/ 자리 -->
<div class="fab" aria-label="SNS">
  <a class="fab-ig" href="https://www.instagram.com/latz_official/" target="_blank" rel="noopener" aria-label="라츠 인스타그램"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.6" fill="currentColor"/></svg></a>
  <a class="fab-kt" href="https://pf.kakao.com/_VCIxnX/chat" target="_blank" rel="noopener" aria-label="카카오톡 채널 1:1 문의"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M12 3.5c-5 0-9 3.1-9 7 0 2.5 1.7 4.7 4.2 6l-1 3.6c-.1.3.3.6.6.4l4.3-2.8c.3 0 .6.1.9.1 5 0 9-3.1 9-7s-4-7.3-9-7.3z"/></svg></a>
</div>
</body>
</html>
"""


def table(rows, head=None):
    out = ['<div class="tbl"><table>']
    if head:
        out.append("<thead><tr>" + "".join(f"<th>{h}</th>" for h in head) + "</tr></thead>")
    out.append("<tbody>")
    for r in rows:
        out.append("<tr>" + "".join(f"<{'th' if i == 0 else 'td'}>{c}</{'th' if i == 0 else 'td'}>" for i, c in enumerate(r)) + "</tr>")
    out.append("</tbody></table></div>")
    return "\n".join(out)


def faq_block(items):
    return "\n".join(f"<details><summary>{q}</summary><p>{a}</p></details>" for q, a in items)


DRIVE = ("마시고 운전해도 되나요?",
         "괜찮다고 말씀드릴 수 없습니다. 라츠에는 알코올이 1% 미만 들어 있습니다. 운전은 법과 본인의 판단에 따라 주세요.")

PRICES = table([
    ["6캔", "33,000원", "캔당 5,500원", "배송비 3,000원"],
    ["12캔", "59,800원", "캔당 약 4,983원", "무료배송"],
    ["24캔", "96,000원", "캔당 4,000원", "무료배송"],
], ["구성", "가격", "캔당", "배송"])

FAQ_PRODUCT = [
    ("논알콜 맥주는 무엇인가요?", "맥주와 같은 방식으로 양조한 뒤 알코올을 1% 미만으로 낮춘 음료입니다. 법적으로는 주류가 아닌 비알코올 음료로 분류됩니다."),
    ("대체알코올은 무엇인가요?", "알코올을 1% 미만으로 줄이고, 그 자리에 다른 원료를 더해 맛과 마시는 즐거움을 채운 음료를 부르는 이름입니다. 자세한 내용은 <a href=\"/alternative-alcohol\">대체알코올이란</a>에 정리했습니다."),
    ("알코올이 아예 없나요?", "아닙니다. 아주 적은 양이 들어 있습니다. 라츠는 알코올이 1% 미만 함유된 비알코올 음료입니다. 알코올을 꼭 피해야 하는 분이라면 드시기 전에 이 점을 반드시 확인해 주세요."),
    ("칼로리와 당류는 얼마인가요?", "355ml 한 캔에 32kcal, 당류 1g입니다. 전체 영양정보는 <a href=\"/product\">제품 정보</a>에 있습니다."),
    ("어떤 원료가 들어가나요?", "맥주 원료에 유산균 발효 추출물, 유단백가수분해물, 녹차에서 온 원료, 과라나, 레몬밤을 더했습니다. 정확한 원재료명은 캔 표시사항을 따릅니다."),
    ("알레르기 성분이 있나요?", "우유가 들어 있습니다(유단백가수분해물). 우유 알레르기가 있다면 드시지 마세요."),
    ("누가 만드나요?", "주식회사 논알콜앤칠이 포항공대 연구진과 함께 개발해 특허를 출원했고, 양조는 세븐브로이가 맡습니다."),
]
FAQ_DRINK = [
    ("맛은 어떤가요?", "맥주의 바디감과 향을 살렸습니다. 와디즈 1차 펀딩은 약 6,000%를 달성하며 완판으로 마무리됐습니다."),
    ("언제 마시면 좋나요?", "운동을 마친 뒤, 평일 저녁 식사에, 친구들과 모인 자리에서 맥주 한 잔이 생각날 때 마시면 됩니다. 상황별 이야기는 <a href=\"/instead-of-alcohol\">술 대신 마실 음료</a>에 있습니다."),
    DRIVE,
    ("누구나 마실 수 있나요?", "라츠는 성인용 음료입니다. 미성년자는 마실 수 없습니다. 임신 중이거나 알코올을 피해야 하는 분은 드시기 전에 알코올이 1% 미만 들어 있다는 점을 꼭 확인해 주세요."),
    ("어떻게 보관하나요?", "직사광선을 피해 서늘한 곳에 보관하고, 마시기 전에 차갑게 해 주세요."),
]
FAQ_ORDER = [
    ("어디서 살 수 있나요?", "네이버 스마트스토어에서 구매할 수 있습니다. 이 사이트의 구매하기 버튼을 누르면 상품 페이지로 이동합니다. 판매처가 늘어나면 이곳에 알려 드립니다."),
    ("배송비는 얼마인가요?", "6캔은 배송비 3,000원, 12캔과 24캔은 무료배송입니다. 자세한 내용은 <a href=\"/shipping\">배송·교환·환불</a>에 있습니다."),
    ("선물이나 대량 주문도 되나요?", "됩니다. <a href=\"/bulk\">선물·대량 주문</a>에서 문의 방법을 확인해 주세요."),
    ("문의는 어디로 하나요?", "<a href=\"https://pf.kakao.com/_VCIxnX/chat\" rel=\"noopener\">카카오톡 채널 1:1 채팅</a>이나 이메일 <a href=\"mailto:contact@lagerchill.com\">contact@lagerchill.com</a>으로 보내 주세요."),
]


def faq_ld(items):
    strip = lambda t: re.sub(r"<[^>]+>", "", t)
    return {"@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": strip(q), "acceptedAnswer": {"@type": "Answer", "text": strip(a)}} for q, a in items]}


PAGES = [
    {
        "slug": "product", "crumb": "제품 정보", "kicker": "Product",
        "h1": "라츠 355ml",
        "title": "라츠(LATZ) 제품 정보 | 355ml 32kcal, 알코올 1% 미만 논알콜 맥주",
        "desc": "세븐브로이가 양조하고 포항공대 연구진과 함께 개발한 대체알코올 맥주 라츠. 355ml 한 캔 32kcal, 당류 1g, 알코올 1% 미만. 영양정보와 원료, 구성과 가격.",
        "lead": "세븐브로이가 양조하고 포항공대 연구진과 함께 개발한 대체알코올 맥주입니다. 355ml 한 캔에 32kcal, 알코올은 1% 미만입니다.",
        "body": f"""
<h2>한눈에 보기</h2>
{table([
    ["제품명", "라츠(LATZ)"],
    ["종류", "비알코올 음료 (알코올 1% 미만 함유, 성인용)"],
    ["용량·열량", "355ml / 32kcal"],
    ["양조", "세븐브로이"],
    ["개발", "포항공대 연구진과 공동 개발, 특허 출원"],
    ["알레르기", "우유 함유"],
])}
<h2>영양정보</h2>
<p>355ml 한 캔 기준입니다. 괄호 안은 1일 영양성분 기준치에 대한 비율입니다.</p>
{table([
    ["열량", "32kcal"], ["나트륨", "66mg (3%)"], ["탄수화물", "9g (3%)"], ["당류", "1g (1%)"],
    ["지방", "0g (0%)"], ["트랜스지방", "0g"], ["포화지방", "0g (0%)"], ["콜레스테롤", "0mg (0%)"], ["단백질", "2g (4%)"],
])}
<h2>들어간 원료</h2>
<p>맥주 원료에 유산균 발효 추출물, 유단백가수분해물, 녹차에서 온 원료, 과라나, 레몬밤을 더했습니다. 일반 논알콜 맥주에서 아쉬웠던 맛과 바디감을 채우기 위해 고른 원료들입니다. 정확한 원재료명은 캔 표시사항을 따릅니다.</p>
<h2>구성과 가격</h2>
{PRICES}
<p>첫 주문은 10% 할인됩니다. 많이 담을수록 캔당 가격이 내려갑니다.</p>
<h2>보관과 마시는 법</h2>
<p>직사광선을 피해 서늘한 곳에 보관하고, 마시기 전에 차갑게 해 주세요. 잔에 따르면 맑은 황금빛과 거품을 함께 즐길 수 있습니다.</p>
""",
        "ld": lambda url: {"@type": "Product", "name": "라츠(LATZ) 논알콜 맥주 355ml", "brand": {"@type": "Brand", "name": "LATZ"},
                           "description": "알코올 1% 미만 대체알코올 맥주. 355ml 32kcal, 당류 1g.", "url": url,
                           "nutrition": {"@type": "NutritionInformation", "servingSize": "355ml", "calories": "32 kcal", "sugarContent": "1 g", "proteinContent": "2 g", "carbohydrateContent": "9 g", "fatContent": "0 g", "sodiumContent": "66 mg"},
                           "offers": {"@type": "AggregateOffer", "priceCurrency": "KRW", "lowPrice": "33000", "highPrice": "96000", "offerCount": "3"}},
    },
    {
        "slug": "bulk", "crumb": "선물·대량 주문", "kicker": "Gifts & bulk",
        "h1": "선물·대량 주문",
        "title": "라츠 선물·대량 주문 | 행사, 모임, 단체 선물",
        "desc": "회사 행사, 모임, 단체 선물로 라츠를 많이 주문하고 싶다면 카카오톡 채널이나 이메일로 문의해 주세요.",
        "lead": "회사 행사나 모임, 명절과 연말 선물처럼 라츠가 많이 필요하다면 먼저 문의해 주세요. 수량과 날짜에 맞춰 안내해 드립니다.",
        "body": f"""
<h2>이럴 때 문의해 주세요</h2>
<ul>
<li>회사 워크숍, 송년회, 회식처럼 술을 마시지 않는 분도 함께하는 자리</li>
<li>거래처나 직원에게 보내는 명절·연말 선물</li>
<li>매장, 카페, 행사장에서 판매하거나 손님에게 내놓고 싶을 때</li>
</ul>
<h2>문의할 때 알려 주세요</h2>
{table([
    ["수량", "필요한 캔 수 또는 박스 수"],
    ["날짜", "받고 싶은 날짜와 장소"],
    ["용도", "행사, 선물, 매장 판매 등"],
    ["연락처", "답변 받을 이름과 연락처"],
])}
<h2>문의하는 곳</h2>
<p><a href="https://pf.kakao.com/_VCIxnX/chat" rel="noopener">카카오톡 채널 1:1 채팅</a>이 가장 빠릅니다. 이메일은 <a href="mailto:contact@lagerchill.com">contact@lagerchill.com</a>으로 보내 주세요.</p>
<p class="note">라츠는 알코올이 1% 미만 들어 있는 성인용 음료입니다. 미성년자가 함께하는 자리라면 이 점을 꼭 알려 주세요.</p>
<h2>일반 구성과 가격</h2>
{PRICES}
""",
    },
    {
        "slug": "alternative-alcohol", "crumb": "대체알코올이란", "kicker": "Alternative alcohol",
        "h1": "대체알코올이란",
        "title": "대체알코올이란? 논알콜 맥주와 무엇이 다른가 | 라츠 LATZ",
        "desc": "대체알코올은 알코올을 1% 미만으로 줄이고 그 자리에 다른 원료를 더해 맛과 마시는 즐거움을 채운 음료입니다. 논알콜 맥주와 다른 점, 라츠가 만든 방법을 정리했습니다.",
        "lead": "대체알코올은 알코올을 1% 미만으로 줄이고, 그 자리에 다른 원료를 더해 맛과 마시는 즐거움을 채운 음료를 부르는 이름입니다.",
        "body": """
<h2>왜 생겼나요</h2>
<p>설탕 대신 대체당을 쓴 음료가 흔해졌듯, 술자리에서도 알코올은 줄이고 싶지만 맥주 마시는 시간은 지키고 싶다는 사람이 늘고 있습니다. 해외에서는 이런 음료를 따로 부르는 시장이 먼저 열렸고, 국내에서도 대체알코올이라는 이름으로 소개되기 시작했습니다.</p>
<h2>논알콜 맥주와 무엇이 다른가요</h2>
<p>대부분의 논알콜·무알콜 맥주는 알코올을 빼는 데서 끝납니다. 그래서 맛이 밍밍하고, 마셔도 맥주를 마시는 느낌이 들지 않는다는 이야기를 자주 듣습니다. 대체알코올 맥주는 알코올이 빠진 자리를 그냥 비워 두지 않고, 원료를 더해 맛과 바디감을 채운다는 점이 다릅니다.</p>
<div class="tbl"><table>
<thead><tr><th>구분</th><th>알코올</th><th>특징</th></tr></thead>
<tbody>
<tr><th>일반 맥주</th><td>보통 4~5%</td><td>주류</td></tr>
<tr><th>논알콜 맥주</th><td>1% 미만</td><td>알코올을 낮춘 맥주. 비알코올 음료</td></tr>
<tr><th>대체알코올 맥주</th><td>1% 미만</td><td>알코올을 낮추고 원료를 더해 맛과 바디감을 채운 맥주</td></tr>
</tbody></table></div>
<h2>라츠는 어떻게 만들었나요</h2>
<p>라츠는 주식회사 논알콜앤칠이 포항공대 연구진과 함께 개발해 특허를 출원했고, 양조는 세븐브로이가 맡았습니다. 맥주 원료에 유산균 발효 추출물, 유단백가수분해물, 녹차에서 온 원료, 과라나, 레몬밤을 더했습니다. 원료와 영양정보는 <a href="/product">제품 정보</a>에 있습니다.</p>
<h2>마시기 전에 알아 두세요</h2>
<ul>
<li>라츠는 알코올이 1% 미만 들어 있는 성인용 음료입니다.</li>
<li>우유가 들어 있습니다.</li>
<li>운전과 관련된 내용은 <a href="/faq">자주 묻는 질문</a>을 확인해 주세요.</li>
</ul>
""",
        "ld": lambda url: {"@type": "Article", "headline": "대체알코올이란", "inLanguage": "ko", "url": url,
                           "publisher": {"@type": "Organization", "name": "주식회사 논알콜앤칠"}},
    },
    {
        "slug": "non-alcoholic-vs-alcohol-free", "crumb": "무알콜·논알콜 차이", "kicker": "Know the difference",
        "h1": "무알콜, 논알콜, 대체알코올 차이",
        "title": "무알콜 논알콜 차이, 대체알코올까지 한 번에 정리 | 라츠 LATZ",
        "desc": "무알콜(무알코올)은 알코올이 없는 음료, 논알콜(비알코올)은 알코올이 1% 미만 들어 있는 음료입니다. 대체알코올과 함께 차이를 표로 정리했습니다.",
        "lead": "무알콜은 알코올이 들어 있지 않은 음료, 논알콜은 알코올이 1% 미만 들어 있는 음료입니다. 대체알코올은 논알콜 맥주에 원료를 더해 맛과 마시는 즐거움을 채운 음료입니다.",
        "body": """
<h2>한 번에 비교하기</h2>
<div class="tbl"><table>
<thead><tr><th>구분</th><th>다른 이름</th><th>알코올</th><th>캔에 적힌 표시</th></tr></thead>
<tbody>
<tr><th>무알콜</th><td>무알코올, 0.0</td><td>없음</td><td>무알코올</td></tr>
<tr><th>논알콜</th><td>비알코올</td><td>1% 미만</td><td>비알코올(알코올 1% 미만 함유)</td></tr>
<tr><th>대체알코올</th><td>-</td><td>1% 미만</td><td>비알코올(알코올 1% 미만 함유)</td></tr>
</tbody></table></div>
<p class="note">정확한 기준은 제품마다 캔의 표시사항을 확인해 주세요.</p>
<h2>무알콜과 논알콜, 무엇을 골라야 하나요</h2>
<p>알코올을 전혀 마시면 안 되는 상황이라면 무알콜 음료를 고르세요. 알코올이 아주 조금 들어 있어도 괜찮고 맥주다운 맛이 더 중요하다면 논알콜 맥주가 선택지가 됩니다.</p>
<h2>대체알코올은 어디에 속하나요</h2>
<p>대체알코올 맥주는 표시로는 논알콜(비알코올)에 속합니다. 다른 점은 알코올을 줄인 자리에 원료를 더해, 밍밍하다는 아쉬움을 채우려 했다는 것입니다. 자세한 설명은 <a href="/alternative-alcohol">대체알코올이란</a>에 있습니다.</p>
<h2>라츠는 무엇인가요</h2>
<p>라츠는 알코올이 1% 미만 들어 있는 논알콜(비알코올) 대체알코올 맥주입니다. 알코올이 들어 있으므로 무알콜이라고 부르지 않습니다.</p>
""",
        "ld": lambda url: {"@type": "Article", "headline": "무알콜, 논알콜, 대체알코올 차이", "inLanguage": "ko", "url": url,
                           "publisher": {"@type": "Organization", "name": "주식회사 논알콜앤칠"}},
    },
    {
        "slug": "instead-of-alcohol", "crumb": "술 대신 마실 음료", "kicker": "For every moment",
        "h1": "술 대신 마실 음료, 상황별로",
        "title": "술 대신 마실 음료 추천, 상황별 정리 | 라츠 LATZ",
        "desc": "퇴근 후, 운동 후, 회식과 모임, 다음 날 일정이 있는 날. 술 대신 마실 음료를 상황별로 정리했습니다.",
        "lead": "술은 줄이고 싶지만 한 잔 하는 시간은 그대로 두고 싶을 때가 있습니다. 상황별로 무엇을 고르면 좋을지 정리했습니다.",
        "body": f"""
<h2>퇴근 후 집에서 한 잔</h2>
<p>하루를 마무리하는 한 캔은 맛이 가장 중요합니다. 차갑게 둔 논알콜 맥주를 잔에 따라 저녁 식사와 함께 마셔 보세요. 라츠는 한 캔에 32kcal입니다.</p>
<h2>운동을 마친 뒤</h2>
<p>러닝이나 등산, 골프를 마치고 시원한 맥주 한 잔이 생각날 때가 있습니다. 이럴 때는 물로 먼저 목을 축인 뒤, 가볍게 마실 수 있는 논알콜 맥주를 고르는 사람이 많습니다.</p>
<h2>회식과 모임에서</h2>
<p>술을 마시지 않아도 같은 잔을 들고 건배하면 자리가 어색하지 않습니다. 탄산수나 음료도 좋지만, 맥주와 비슷한 맛과 거품을 원한다면 논알콜 맥주가 잘 어울립니다. 모임 규모가 크다면 <a href="/bulk">선물·대량 주문</a>으로 미리 준비할 수 있습니다.</p>
<h2>다음 날 일정이 있는 날</h2>
<p>이른 아침 일정이나 중요한 약속이 있어 술을 줄이고 싶은 날에도 맥주 맛은 즐길 수 있습니다. 라츠는 알코올이 1% 미만 들어 있는 비알코올 음료입니다.</p>
<h2>운전해야 할 때</h2>
<p>{DRIVE[1]}</p>
<h2>한눈에 보기</h2>
{table([
    ["퇴근 후", "차갑게 둔 논알콜 맥주를 잔에 따라 식사와 함께"],
    ["운동 후", "물을 먼저 마신 뒤 가볍게 한 캔"],
    ["회식·모임", "같은 잔으로 건배할 수 있는 논알콜 맥주"],
    ["다음 날 일정", "알코올 1% 미만 음료로 맥주 맛만"],
    ["운전", "괜찮다고 말할 수 없음. 법과 본인 판단에 따라"],
], ["상황", "고르는 법"])}
""",
        "ld": lambda url: {"@type": "Article", "headline": "술 대신 마실 음료, 상황별로", "inLanguage": "ko", "url": url,
                           "publisher": {"@type": "Organization", "name": "주식회사 논알콜앤칠"}},
    },
    {
        "slug": "about", "crumb": "회사 소개", "kicker": "About us",
        "h1": "맛으로 마시는 맥주를 만듭니다",
        "title": "회사 소개 | 주식회사 논알콜앤칠, 라츠 LATZ",
        "desc": "주식회사 논알콜앤칠은 포항공대 연구진과 함께 대체알코올 맥주 라츠를 개발했습니다. 양조는 세븐브로이가 맡습니다.",
        "lead": "주식회사 논알콜앤칠은 알코올은 1% 미만이어도 맥주 맛은 살아 있는 대체알코올 맥주, 라츠를 만드는 회사입니다.",
        "body": f"""
<h2>시작한 이유</h2>
<p>"맥주는 알코올이 있어야 맥주"라는 생각에 의문을 품으면서 시작했습니다. 설탕을 대체당이 대신했듯, 맥주를 마시는 시간도 알코올 없이 지킬 수 있다고 봤습니다. 술을 마시지 못하는 사정이 있어도 한잔하는 자리까지 포기할 필요는 없으니까요.</p>
<h2>어떻게 만드나요</h2>
<p>포항공대 연구진과 함께 알코올이 1% 미만이어도 맥주 맛을 살리는 배합을 연구했고, 그 결과로 특허를 출원했습니다. 양조는 세븐브로이가 맡습니다.</p>
<h2>지금까지</h2>
{table([
    ["와디즈 1차 펀딩", "약 6,000% 달성, 완판"],
    ["와디즈 누적 펀딩", "약 6,000만 원 (1차와 2차 합계)"],
    ["와디즈 서포터", "1,770명"],
])}
<h2>회사 정보</h2>
{table([
    ["상호", "주식회사 논알콜앤칠"],
    ["공동대표", "안영준, 윤정현"],
    ["사업자등록번호", "351-87-03624"],
    ["통신판매업신고", "제2026-경북포항-1008호"],
    ["주소", "경상북도 포항시 남구 지곡로127번길 80, 101-11호 (지곡동, 포항공과대학교 씨5)"],
    ["이메일", "<a href=\"mailto:contact@lagerchill.com\">contact@lagerchill.com</a>"],
])}
""",
        "ld": lambda url: {"@type": "Organization", "name": "주식회사 논알콜앤칠", "url": BASE + "/", "email": "contact@lagerchill.com",
                           "foundingDate": "2026-06-17", "brand": {"@type": "Brand", "name": "LATZ"},
                           "address": {"@type": "PostalAddress", "addressCountry": "KR", "addressRegion": "경상북도", "addressLocality": "포항시 남구", "streetAddress": "지곡로127번길 80, 101-11호"}},
    },
    {
        "slug": "faq", "crumb": "자주 묻는 질문", "kicker": "FAQ",
        "h1": "자주 묻는 질문",
        "title": "자주 묻는 질문 | 라츠 LATZ 논알콜 맥주",
        "desc": "라츠의 알코올, 칼로리와 당류, 원료, 운전, 배송과 구매에 대해 자주 묻는 질문을 모았습니다.",
        "lead": "제품, 마시기, 구매와 배송으로 나눠 정리했습니다. 찾는 답이 없다면 카카오톡 채널로 물어봐 주세요.",
        "body": f"""
<h2>제품</h2>
{faq_block(FAQ_PRODUCT)}
<h2>마시기</h2>
{faq_block(FAQ_DRINK)}
<h2>구매와 배송</h2>
{faq_block(FAQ_ORDER)}
""",
        "ld": lambda url: faq_ld(FAQ_PRODUCT + FAQ_DRINK + FAQ_ORDER),
    },
    {
        "slug": "shipping", "crumb": "배송·교환·환불", "kicker": "Shipping & returns",
        "h1": "배송·교환·환불",
        "title": "배송·교환·환불 안내 | 라츠 LATZ",
        "desc": "라츠 배송비는 6캔 3,000원, 12캔과 24캔은 무료배송입니다. 배송 기간과 교환·환불 방법을 안내합니다.",
        "lead": "배송비와 배송 기간, 교환과 환불 방법을 안내합니다. 궁금한 점은 카카오톡 채널로 물어봐 주세요.",
        "body": f"""
<h2>배송비</h2>
{table([
    ["6캔", "3,000원"],
    ["12캔", "무료"],
    ["24캔", "무료"],
], ["구성", "배송비"])}
<p>배송비는 수량과 관계없이 주문 한 건에 한 번만 붙습니다.</p>
<h2>배송 기간</h2>
<p>주문과 결제는 <a href="/go/buy/?from=sub_text">네이버 스마트스토어</a>에서 합니다. 출고일과 도착 예정일은 상품 페이지에 표시되며, 주문 후에는 네이버페이 주문 내역에서 배송 상황을 확인할 수 있습니다.</p>
<h2>교환과 환불</h2>
<p>「전자상거래 등에서의 소비자보호에 관한 법률」에 따라 다음과 같이 처리합니다. 접수는 네이버페이 주문 내역의 반품·교환 요청이나 카카오톡 채널로 해 주세요.</p>
<div class="tbl"><table>
<thead><tr><th>구분</th><th>기간</th><th>배송비</th></tr></thead>
<tbody>
<tr><th>단순 변심</th><td>받은 날부터 7일 이내, 뜯지 않은 상품</td><td>왕복 배송비 고객 부담</td></tr>
<tr><th>상품 문제·오배송</th><td>받은 날부터 3개월 이내, 또는 문제를 안 날부터 30일 이내</td><td>회사 부담</td></tr>
</tbody></table></div>
<p>마시거나 포장을 뜯어 다시 팔 수 없게 된 상품, 받은 뒤 보관 중 상태가 나빠진 상품은 단순 변심으로 반품할 수 없습니다. 식품이라 개봉 후에는 교환이 어렵다는 점 양해 부탁드립니다.</p>
<p class="note">스마트스토어 상품 페이지의 반품·교환 안내와 다른 부분이 있으면 상품 페이지 안내를 따릅니다.</p>
<p>캔이 찌그러지거나 새는 등 받은 상품에 문제가 있다면, 받은 날 사진과 함께 <a href="https://pf.kakao.com/_VCIxnX/chat" rel="noopener">카카오톡 채널 1:1 채팅</a>으로 알려 주세요.</p>
<h2>문의</h2>
<p>카카오톡 채널 1:1 채팅이나 이메일 <a href="mailto:contact@lagerchill.com">contact@lagerchill.com</a>으로 보내 주세요.</p>
""",
    },
    {
        "slug": "press", "crumb": "언론 보도", "kicker": "Press",
        "h1": "언론 보도",
        "title": "언론 보도 | 주식회사 논알콜앤칠, 라츠 LATZ",
        "desc": "주식회사 논알콜앤칠과 대체알코올 맥주를 다룬 기사 모음입니다.",
        "lead": "주식회사 논알콜앤칠과 대체알코올 맥주를 다룬 기사를 최신순으로 모았습니다. 제목을 누르면 각 매체의 기사 원문이 새 창에서 열립니다.",
        "body": """
<!-- 261205 기사 목록: 와디즈 새소식 언론보도(1차 603136, 2차 625147 초안 v8)에 단 링크. 제목·날짜는 기사 원문에서 확인 -->
<ul class="press-list">
<li><a href="https://www.joongang.co.kr/article/25480378" target="_blank" rel="noopener"><span class="press-meta">2026. 11. 20 · 중앙일보</span><span class="press-title">“커피·술, 참지도 끊지도 마라”…직장인들 구원한 ‘이 음료’ [비크닉]</span></a></li>
<li><a href="https://www.newstap.co.kr/news/articleView.html?idxno=337280" target="_blank" rel="noopener"><span class="press-meta">2026. 11. 06 · 뉴스탭</span><span class="press-title">알코올 없이 맥주 맛과 기분까지…라거앤칠, 세븐브로이 손잡고 새롭게 출시</span></a></li>
<li><a href="https://www.belocal.kr/news/articleView.html?idxno=2244613" target="_blank" rel="noopener"><span class="press-meta">2026. 11. 06 · 비로컬</span><span class="press-title">주식회사 논알콜앤칠, 세븐브로이와 손잡고 대체알코올 맥주 라거앤칠 11월 9일 와디즈 공개</span></a></li>
<li><a href="https://www.eroun.net/news/articleView.html?idxno=94564" target="_blank" rel="noopener"><span class="press-meta">2026. 11. 05 · 이로운넷</span><span class="press-title">술 대신 이완을 마신다… 포스텍 출신 청년 창업가들, 대체알코올 맥주 ‘라거앤칠’ 2차 펀딩 돌입</span></a></li>
<li><a href="https://www.foodtoday.or.kr/news/article.html?no=209343" target="_blank" rel="noopener"><span class="press-meta">2026. 11. 02 · 푸드투데이</span><span class="press-title">라거앤칠, 세븐브로이와 손잡고 업그레이드…대체알코올 맥주 9일 와디즈 공개</span></a></li>
<li><a href="https://www.foodtoday.or.kr/news/article.html?no=208345" target="_blank" rel="noopener"><span class="press-meta">2026. 09. 28 · 푸드투데이</span><span class="press-title">[기획①] “술은 안 마시는데, 맥주는 마신다”…무알콜·논알콜 시장 1000억원 시대</span></a></li>
<li><a href="https://www.foodtoday.or.kr/news/article.html?no=207746" target="_blank" rel="noopener"><span class="press-meta">2026. 09. 04 · 푸드투데이</span><span class="press-title">[푸드언박싱113] 논알콜앤칠 ‘라거앤칠’ VS 스트롱 레몬 제로</span></a></li>
<li><a href="https://www.foodtoday.or.kr/news/article.html?no=207214" target="_blank" rel="noopener"><span class="press-meta">2026. 08. 14 · 푸드투데이</span><span class="press-title">[인터뷰] 맥주? “우리도 좋아해요...그치만요” 포스텍 출신 20대 청년이 논알콜에 빠진 이유는?</span></a></li>
<li><a href="https://www.socialvalue.kr/news/view/1065579265105149" target="_blank" rel="noopener"><span class="press-meta">2026. 08. 14 · 소셜밸류</span><span class="press-title">“술은 싫지만 취하고 싶어”…논알콜앤칠, 국내 대체알코올 시장 첫발</span></a></li>
<li><a href="https://www.newstap.co.kr/news/articleView.html?idxno=331600" target="_blank" rel="noopener"><span class="press-meta">2026. 08. 05 · 뉴스탭</span><span class="press-title">‘국내 첫 대체알코올 맥주’ 라거앤칠, 13일 와디즈서 2,500캔 한정 공개</span></a></li>
<li><a href="https://www.koreareport.co.kr/news/articleView.html?idxno=51934" target="_blank" rel="noopener"><span class="press-meta">2026. 08. 05 · 코리아리포트</span><span class="press-title">생활기업, 신제품 마케팅…풀무원샘물 ‘선점’·논알콜앤칠 ‘선도’</span></a></li>
</ul>
<p class="note">기사 제목과 내용은 각 매체의 표현이며, 기사가 나온 시점의 정보입니다.</p>
""",
    },
    {
        # 261206 대표: '라거앤칠'로 찾는 사람이 이 사이트로 오게. 라거앤칠은 와디즈·기사에 쓰인 이전 제품명
        "slug": "lagerchill", "crumb": "라거앤칠", "kicker": "Lager & Chill",
        "h1": "라거앤칠을 찾으셨나요?",
        "title": "라거앤칠 | 대체알코올 맥주 라츠 LATZ",
        "desc": "와디즈와 기사에서 만난 대체알코올 맥주 라거앤칠, 지금은 라츠(LATZ)라는 이름으로 만나실 수 있습니다.",
        "lead": "와디즈 펀딩과 기사에서 만난 대체알코올 맥주 라거앤칠, 지금은 라츠(LATZ)라는 이름으로 만나실 수 있습니다.",
        "body": """
<h2>라거앤칠과 라츠</h2>
<p>라거앤칠은 주식회사 논알콜앤칠이 와디즈 펀딩에서 처음 선보인 대체알코올 맥주의 이름입니다. 같은 회사가 만드는 같은 맥주를 이제 <b>라츠(LATZ)</b>라는 이름으로 판매합니다. 포항공대 연구진과 함께 개발하고 세븐브로이가 양조하며, 알코올은 1% 미만입니다.</p>
<h2>지금까지</h2>
<table><tbody>
<tr><th>와디즈 1차 펀딩</th><td>약 6,000% 달성, 완판</td></tr>
<tr><th>와디즈 누적 펀딩</th><td>약 6,000만 원 (1차와 2차 합계)</td></tr>
<tr><th>와디즈 서포터</th><td>1,770명</td></tr>
</tbody></table>
<p>라거앤칠을 다룬 기사는 <a href="/press">언론 보도</a>에서 모아 볼 수 있습니다.</p>
<h2>어디서 사나요</h2>
<p>라츠는 이 사이트의 <a href="/shop/?from=lagerchill">샵</a>에서 구성(6·12·24·48캔)을 고른 뒤 구매할 수 있습니다. 제품 자세한 정보는 <a href="/product">제품 정보</a>에 있습니다.</p>
""",
    },
    {
        # 공고 본문은 lagerchill.com/#ir 원문 그대로 옮김 (261205). 법정 공고라 문구를 다듬지 않는다.
        "slug": "ir", "crumb": "전자공시", "kicker": "Electronic public notice", "cta": False,
        "h1": "IR · 전자공고",
        "title": "IR · 전자공고 | 주식회사 논알콜앤칠",
        "desc": "주식회사 논알콜앤칠의 전자공고 게시판과 회사 개황(IR), 공시와 결산 일정입니다.",
        "lead": "주식회사 논알콜앤칠의 공식 전자공고 게시판이자 회사 정보(IR) 페이지입니다. 본 페이지는 상법 제289조 제3항 및 동법 시행령 제6조에 근거한 회사의 공식 공고 매체입니다.",
        "body": f"""
<h2>공고방법</h2>
<p><b>회사의 공고는 전자공고(본 웹사이트)로 합니다.</b></p>
<p>주식회사 논알콜앤칠은 정관이 정하는 바에 따라 회사의 공고를 회사 인터넷 홈페이지를 통한 전자공고 방법으로 게재합니다. 공고 매체 주소는 <b>https://www.lagerchill.com/</b> 입니다(2026. 10. 02 변경, 2026. 10. 06 등기). 전산장애 등 부득이한 사유로 홈페이지에 공고할 수 없는 때에는 서울특별시에서 발행되는 일간 서울경제신문에 게재합니다.</p>
<h2>전자공고</h2>
<details><summary>제3호 · 본점 이전 및 공고방법 변경 안내 <span class="dt">2026. 10. 24</span></summary>
<p>주식회사 논알콜앤칠은 2026년 10월 2일자로 본점을 이전하고 회사의 공고방법을 변경하였으며, 2026년 10월 6일 변경등기를 마쳤습니다.</p>
<p>변경 전 본점: 경상북도 포항시 북구 중앙상가1길 6, 2층 201-9호(대흥동)<br>변경 후 본점: 경상북도 포항시 남구 지곡로127번길 80, 101-11호(지곡동, 포항공과대학교 씨5)<br>본점이전일: 2026. 10. 02<br>변경등기일: 2026. 10. 06</p>
<p>변경 전 공고방법: 회사의 인터넷 홈페이지(https://nonalcohol-n-chill.vercel.app)에 게재<br>변경 후 공고방법: 회사의 인터넷 홈페이지(https://www.lagerchill.com/)에 게시. 다만 전산장애 또는 그 밖의 부득이한 사유로 회사의 인터넷 홈페이지에 공고를 할 수 없는 때에는 서울특별시에서 발행되는 일간 서울경제신문에 게재<br>공고방법 변경일: 2026. 10. 02<br>변경등기일: 2026. 10. 06</p>
<p>본 사이트의 회사 정보는 변경 후 본점 주소를 기준으로 표기합니다. 제1호, 제2호 공고 본문의 주소와 공고 매체 주소는 각 공고일 당시의 사실이므로 원문 그대로 보존합니다.</p>
<p class="note">공고일: 2026. 10. 24</p>
</details>
<details><summary>제2호 · 본점 이전 안내 <span class="dt">2026. 09. 02</span></summary>
<p>주식회사 논알콜앤칠은 2026년 7월 17일자로 본점을 이전하였으며, 2026년 7월 21일 변경등기를 마쳤습니다.</p>
<p>변경 전 본점: 서울특별시 강남구 영동대로 602, 6층 티317호 (삼성동)<br>변경 후 본점: 경상북도 포항시 북구 중앙상가1길 6, 2층 201-9호 (대흥동)<br>본점이전일: 2026. 07. 17<br>변경등기일: 2026. 07. 21</p>
<p>본 사이트의 회사 정보는 변경 후 본점 주소를 기준으로 표기합니다. 제1호 공고 본문의 주소는 공고일 당시의 사실이므로 원문 그대로 보존합니다.</p>
<p class="note">공고일: 2026. 09. 02</p>
</details>
<details><summary>제1호 · 회사 설립 및 전자공고 매체 지정 안내 <span class="dt">2026. 06. 17</span></summary>
<p>주식회사 논알콜앤칠(이하 “회사”)은 상법 제289조 제3항 및 동법 시행령 제6조에 따라, 회사의 공고방법으로 회사 인터넷 홈페이지(nonalcohol-n-chill.vercel.app)를 통한 전자공고를 채택함을 알려드립니다.</p>
<p>부득이한 사유로 전자공고를 할 수 없는 경우의 예비 공고매체는 <b>서울특별시에서 발행되는 일간 서울경제신문</b>으로 합니다.</p>
<p>상호: 주식회사 논알콜앤칠<br>공동대표: 윤정현, 안영준<br>본점: 서울특별시 강남구 영동대로 602, 6층 티317호 (삼성동)<br>사업자등록번호: 351-87-03624<br>법인등록번호: 110111-0962074<br>결산기: [정관 확정 후 반영]<br>개업일: 2026. 06. 17</p>
<p class="note">공고일: 2026. 06. 17</p>
</details>
<p class="note">이후 공고(주주총회 소집, 재무제표 승인, 합병 및 분할 등)는 이 게시판에 순차 게시됩니다.</p>
<h2>회사 개황 (IR)</h2>
{table([
    ["상호", "주식회사 논알콜앤칠"],
    ["공동대표", "안영준, 윤정현"],
    ["본점 소재지", "경상북도 포항시 남구 지곡로127번길 80, 101-11호(지곡동, 포항공과대학교 씨5)"],
    ["주요 사업", "대체알코올 맥주 기획 및 판매"],
    ["사업자등록번호", "351-87-03624"],
    ["법인등록번호", "110111-0962074"],
    ["개업일", "2026. 06. 17"],
    ["결산기", "매년 12월 31일"],
])}
<h2>공시와 결산 일정</h2>
{table([
    ["결산", "정기 결산 및 재무제표 작성. 결산기 종료 후 정기주주총회 승인", "매년 12. 31", "예정"],
    ["공고", "재무제표, 주주총회 소집 등 법정 공고. 발생 시 위 전자공고 게시판에 게재", "수시", "상시"],
], ["구분", "내용", "시기", "상태"])}
<p class="note">※ 전자공고 근거: 상법 제289조 제3항 및 동법 시행령 제6조.<br>※ 결산기: 매년 1월 1일부터 12월 31일까지(정관 제44조).</p>
""",
    },
    {
        # 261205 초안. 근거: 개인정보보호위원회 「개인정보 처리방침 작성지침」(법 제30조·시행령 제31조 필수 항목),
        # 공정위 표준약관 구조. 판매는 네이버 스마트스토어에서 이뤄지므로 이 사이트 약관은 '사이트 이용' 범위로 좁힘.
        "slug": "terms", "crumb": "이용약관", "kicker": "Terms of use", "cta": False,
        "h1": "이용약관",
        "title": "이용약관 | 라츠 LATZ",
        "desc": "주식회사 논알콜앤칠이 운영하는 라츠(LATZ) 웹사이트 이용약관입니다.",
        "lead": "이 약관은 주식회사 논알콜앤칠이 운영하는 라츠(LATZ) 웹사이트를 이용할 때 지켜야 할 기준을 정합니다.",
        "body": """
<h2>제1조 (목적)</h2>
<p>이 약관은 주식회사 논알콜앤칠(이하 "회사")이 운영하는 라츠(LATZ) 웹사이트(이하 "사이트")를 이용하는 데 필요한 회사와 이용자의 권리, 의무, 책임 사항을 정하는 것을 목적으로 합니다.</p>
<h2>제2조 (회사 정보)</h2>
<p>상호 주식회사 논알콜앤칠 · 공동대표 안영준, 윤정현 · 주소 경상북도 포항시 남구 지곡로127번길 80, 101-11호(지곡동, 포항공과대학교 씨5) · 사업자등록번호 351-87-03624 · 통신판매업신고 제2026-경북포항-1008호 · 이메일 contact@lagerchill.com</p>
<h2>제3조 (약관의 효력과 변경)</h2>
<p>① 이 약관은 사이트에 게시한 때부터 효력이 생깁니다.</p>
<p>② 회사는 관련 법령을 어기지 않는 범위에서 약관을 바꿀 수 있습니다. 바꿀 때는 적용일과 바꾸는 이유를 적어 적용일 7일 전부터 사이트에 알립니다. 이용자에게 불리하게 바꾸는 경우에는 30일 전부터 알립니다.</p>
<h2>제4조 (사이트에서 제공하는 것)</h2>
<p>회사는 사이트에서 제품 정보, 회사 소식, 전자공고, 문의 안내와 회원 서비스(회원정보 관리, 수신 동의 관리 등)를 제공합니다. 회원 서비스를 뺀 나머지는 회원가입 없이 이용할 수 있습니다.</p>
<h2>제4조의2 (회원가입)</h2>
<p>① 회원가입은 만 19세 이상만 할 수 있습니다. 이용자는 이메일과 비밀번호, 또는 회사가 제공하는 카카오·네이버·구글 계정 연결로 가입을 신청하고, 이 약관과 회원 관리를 위한 개인정보 처리 안내를 확인해 동의합니다.</p>
<p>② 회사는 다음에 해당하는 신청은 승낙하지 않거나 나중에 회원 자격을 없앨 수 있습니다. 다른 사람의 정보를 쓴 경우, 만 19세 미만인 경우, 거짓 정보를 적은 경우.</p>
<p>③ 마케팅 목적의 개인정보 이용과 광고성 정보 수신은 선택 사항이며, 동의하지 않아도 회원가입과 구매를 그대로 이용할 수 있습니다.</p>
<h2>제4조의3 (계정 관리)</h2>
<p>① 회원은 자신의 계정과 비밀번호를 스스로 관리하며, 다른 사람에게 빌려주거나 넘길 수 없습니다.</p>
<p>② 계정이 도용됐다는 사실을 알게 되면 바로 비밀번호를 바꾸고 회사에 알려야 합니다.</p>
<h2>제4조의4 (회원 탈퇴)</h2>
<p>① 회원은 언제든지 사이트의 마이페이지에서 탈퇴할 수 있으며, 회사는 즉시 처리합니다. 다만 결제 완료·배송 중인 주문이 있으면 배송이 끝난 뒤 처리합니다.</p>
<p>② 탈퇴하면 회원정보는 지체 없이 파기합니다. 다만 「전자상거래 등에서의 소비자보호에 관한 법률」에 따라 보관해야 하는 거래 기록은 회원정보와 분리해 정해진 기간 동안 보관한 뒤 파기합니다.</p>
<h2>제4조의5 (회원에 대한 통지)</h2>
<p>회사가 회원에게 알릴 일이 있으면 회원이 등록한 이메일 또는 사이트 공지로 알립니다.</p>
<h2>제5조 (구매)</h2>
<p>① 제품 구매와 결제는 네이버 스마트스토어 등 회사가 연결한 판매처에서 이루어집니다. 사이트의 구매하기 버튼을 누르면 해당 판매처로 이동합니다.</p>
<p>② 주문, 결제, 배송, 청약철회와 교환·환불에는 해당 판매처의 이용약관과 회사가 그곳에 게시한 판매 정책, 그리고 「전자상거래 등에서의 소비자보호에 관한 법률」이 적용됩니다.</p>
<h2>제6조 (성인용 제품)</h2>
<p>라츠는 알코올이 1% 미만 함유된 성인용 음료입니다. 미성년자는 구매하거나 마실 수 없습니다.</p>
<h2>제7조 (이용자의 의무)</h2>
<p>이용자는 사이트를 이용하면서 다음 행위를 해서는 안 됩니다.</p>
<ul>
<li>사이트의 내용, 사진, 로고를 회사의 허락 없이 복제, 배포, 상업적으로 이용하는 행위</li>
<li>사이트 운영을 방해하거나 보안을 해치는 행위</li>
<li>회사나 다른 사람의 명예를 훼손하거나 권리를 침해하는 행위</li>
</ul>
<h2>제8조 (저작권)</h2>
<p>사이트에 게시된 글, 사진, 디자인, 상표에 대한 권리는 회사 또는 정당한 권리자에게 있습니다.</p>
<h2>제9조 (외부 링크)</h2>
<p>사이트에는 네이버, 카카오, 와디즈, 인스타그램 등 외부 사이트로 가는 링크가 있습니다. 외부 사이트의 내용과 개인정보 처리에는 각 사이트의 약관과 방침이 적용됩니다.</p>
<h2>제10조 (책임의 제한)</h2>
<p>① 회사는 천재지변, 통신 장애 등 회사가 통제할 수 없는 사유로 사이트를 제공할 수 없는 경우 책임을 지지 않습니다.</p>
<p>② 사이트의 제품 정보는 안내를 위한 것입니다. 정확한 원재료와 영양정보는 제품에 표시된 내용을 따릅니다.</p>
<h2>제11조 (분쟁 해결과 관할)</h2>
<p>① 회사와 이용자 사이에 분쟁이 생기면 성실히 협의해 해결합니다.</p>
<p>② 협의로 해결되지 않은 소송은 「민사소송법」에 따른 관할 법원에 제기합니다.</p>
<h2>부칙</h2>
<p>이 약관은 2026년 12월 6일부터 시행합니다. (문구 버전 terms-draft-261206)</p>
""",
    },
    {
        "slug": "privacy", "crumb": "개인정보처리방침", "kicker": "Privacy policy", "cta": False,
        "h1": "개인정보처리방침",
        "title": "개인정보처리방침 | 라츠 LATZ",
        "desc": "주식회사 논알콜앤칠의 개인정보처리방침입니다. 처리 목적, 항목, 보유기간, 위탁과 국외 이전, 정보주체의 권리를 안내합니다.",
        "lead": "주식회사 논알콜앤칠(이하 \"회사\")은 「개인정보 보호법」 제30조에 따라 정보주체의 개인정보를 보호하고 관련 고충을 신속하게 처리하기 위해 다음과 같이 개인정보처리방침을 정해 공개합니다.",
        "body": f"""
<h2>1. 이 사이트에서 직접 받는 정보</h2>
<p>회사가 개인정보를 받는 경우는 라츠 웹사이트에 회원으로 가입하실 때, 이메일이나 카카오톡 채널로 문의하실 때, 네이버 스마트스토어에서 주문하실 때입니다. 회원가입은 만 19세 이상만 할 수 있으며, 만 14세 미만 아동의 개인정보는 받지 않습니다. 방문 통계와 로그인 유지를 위해 쿠키와 브라우저 저장소를 사용하며, 자세한 내용은 9번에 적었습니다.</p>
<h3>수집 방법</h3>
{table([
    ["이메일 가입", "회원가입 화면에 직접 입력: 이메일, 비밀번호(일방향 암호화해 저장, 회사도 원문을 알 수 없음)"],
    ["카카오 로그인", "㈜카카오에서 회원 동의를 거쳐 받음: 카카오 회원 식별자, 닉네임, 이메일(제공에 동의한 경우)"],
    ["네이버 로그인", "네이버㈜에서 회원 동의를 거쳐 받음: 네이버 회원 식별자, 이름 또는 별명, 이메일"],
    ["구글 로그인", "Google LLC에서 회원 동의를 거쳐 받음: 구글 회원 식별자, 이름, 이메일"],
    ["마이페이지", "회원이 직접 입력: 이름, 휴대전화번호(선택)"],
], ["경로", "받는 항목"])}
<p>카카오·네이버·구글 로그인 연결은 각 회사의 계정 설정에서 언제든지 끊을 수 있고, 라츠에서 탈퇴하면 연결 정보도 함께 지웁니다.</p>
<h2>2. 처리 목적, 항목, 보유기간</h2>
{table([
    ["문의 응대 (이메일)", "이름, 이메일 주소, 문의 내용", "처리 완료 후 3년"],
    ["문의 응대 (카카오톡 채널)", "카카오톡 프로필 이름, 대화 내용", "처리 완료 후 3년"],
    ["주문 처리와 배송 (네이버 스마트스토어)", "주문자·수령인 이름, 연락처, 배송지 주소, 주문 내역", "「전자상거래법」에 따라 계약·청약철회 기록 5년, 대금결제·재화 공급 기록 5년, 소비자 불만·분쟁 처리 기록 3년"],
    ["선물·대량 주문 상담", "이름, 연락처, 회사명, 수량·배송 희망일", "상담 완료 후 3년"],
    ["회원 가입·관리 (로그인, 회원 식별, 고객 응대, 부정 이용 방지, 만 19세 이상 확인)", "이메일, 이름 또는 닉네임, 로그인 방법별 식별자, 비밀번호(이메일 가입, 일방향 암호화), 휴대전화번호(입력한 경우), 가입·로그인 일시, 동의 이력, 접속 기록", "탈퇴 시 지체 없이 파기"],
    ["마케팅 (신상품·이벤트·혜택 안내) — 선택 동의", "이메일, 휴대전화번호, 구매·이용 이력", "탈퇴 또는 동의 철회 시까지"],
    ["광고성 정보 전송 (이메일·카카오톡) — 선택 동의", "이메일, 휴대전화번호, 수신 동의 일시", "탈퇴 또는 수신 거부 시까지"],
], ["목적", "항목", "보유기간"])}
<p><b>동의 없이 처리하는 개인정보</b>: 문의 응대, 주문 처리, 회원 가입·관리는 정보주체가 요청한 계약의 체결·이행을 위한 것으로, 「개인정보 보호법」 제15조 제1항 제4호에 따라 별도 동의 없이 처리합니다(같은 법 제22조 제3항에 따라 구분해 공개).</p>
<p><b>동의를 받아 처리하는 개인정보</b>: 마케팅 목적의 이용과 광고성 정보 전송은 선택 동의를 받은 경우에만 처리합니다. 동의하지 않아도 회원가입과 구매를 그대로 이용할 수 있으며, 마이페이지에서 언제든지 철회할 수 있습니다.</p>
<p>회원이 탈퇴해도, 회원으로서 한 주문의 계약·대금결제·재화 공급 기록(5년)과 불만·분쟁 처리 기록(3년)은 「전자상거래법」에 따라 회원정보와 연결을 끊고 분리해 보관한 뒤 기간이 지나면 파기합니다.</p>
<p>사이트를 운영하는 서버(Vercel)는 보안과 장애 대응을 위해 접속 IP 주소, 접속 시간, 브라우저 정보를 자동으로 기록합니다. 회사는 이 기록으로 개인을 식별하지 않습니다.</p>
<h2>3. 파기 절차와 방법</h2>
<p>보유기간이 끝나거나 처리 목적을 이룬 개인정보는 지체 없이 파기합니다. 전자 파일은 복구할 수 없는 방법으로 지우고, 종이 문서는 분쇄하거나 소각합니다. 법령에 따라 보관해야 하는 정보는 다른 정보와 분리해 보관합니다.</p>
<h2>4. 제3자 제공</h2>
<p>회사는 개인정보를 제3자에게 제공하지 않습니다. 다만 법령에 특별한 규정이 있는 경우는 예외로 합니다.</p>
<h2>5. 처리 위탁</h2>
{table([
    ["네이버㈜", "스마트스토어 주문·결제 시스템 운영"],
    ["㈜카카오", "카카오톡 채널 상담 시스템 운영"],
    ["택배사 <span class=\"ph\">계약 후 기재</span>", "제품 배송"],
    ["Supabase Inc.", "회원 데이터베이스 보관·운영, 로그인 처리 (보관 위치: 대한민국 서울, AWS ap-northeast-2)"],
    ["Vercel Inc.", "웹사이트·서버 기능 운영 (서버 기능 실행 위치: 대한민국 서울)"],
], ["수탁자", "위탁 업무"])}
<h2>6. 국외 이전</h2>
<p>회사는 이메일과 웹사이트 운영을 위해 다음과 같이 개인정보를 국외에 보관합니다(「개인정보 보호법」 제28조의8 제1항 제3호, 처리위탁·보관).</p>
{table([
    ["Google LLC (미국)", "이메일 문의의 이름, 이메일 주소, 문의 내용", "이메일 수신 시 네트워크로 전송", "이메일 보관 (Google Workspace)", "위 2번의 보유기간까지"],
    ["Vercel Inc. (미국)", "접속 IP 주소, 접속 시간, 브라우저 정보", "사이트 접속 시 네트워크로 전송", "웹사이트 호스팅", "Vercel 정책에 따른 기간"],
    ["Google LLC (미국)", "쿠키 식별자, 방문 페이지, 클릭한 버튼, 기기·브라우저 정보, 대략적인 지역", "사이트 접속 시 네트워크로 전송", "방문 통계 (Google 애널리틱스)", "수집일로부터 2개월 (Google 애널리틱스 보관 설정)"],
    ["Supabase Inc. (미국, <span class=\"ph\">연락처 확인 후 기재</span>)", "위 2번의 회원 정보", "회원 가입·로그인 시 네트워크로 전송해 서울 데이터센터에 보관. 장애 대응·기술 지원 때 미국 등에서 원격 접속될 수 있음", "회원 데이터베이스 운영", "탈퇴 시까지"],
    ["Vercel Inc. (미국, <span class=\"ph\">연락처 확인 후 기재</span>)", "로그인 확인용 정보, 회원 요청 내용", "회원 기능 이용 시 네트워크로 전송, 서울에서 처리", "서버 기능 운영", "처리 즉시 (저장하지 않음, 접속 기록은 Vercel 정책에 따른 기간)"],
], ["이전받는 자 (국가)", "항목", "시기와 방법", "목적", "보유기간"])}
<p>이메일 국외 이전을 원하지 않으시면 카카오톡 채널로 문의하실 수 있고, 방문 통계 수집은 9번의 방법으로 거부할 수 있습니다. 회원 정보의 이전은 회원 서비스 제공에 꼭 필요하므로, 거부하시려면 회원가입을 하지 않거나 탈퇴하시면 됩니다(회원이 아니어도 구매할 수 있습니다). 문의는 10번의 개인정보 보호책임자에게 해 주세요.</p>
<h2>7. 정보주체의 권리와 행사 방법</h2>
<p>정보주체는 언제든지 자신의 개인정보 열람, 정정, 삭제, 처리정지, 동의 철회를 요구할 수 있습니다. 회원은 마이페이지에서 회원정보를 보고 고치거나, 마케팅·광고 수신 동의를 끄거나, 회원 탈퇴를 직접 할 수 있습니다. 이메일(contact@lagerchill.com)이나 카카오톡 채널로 요청하셔도 지체 없이 조치합니다. 법정대리인이나 위임을 받은 사람을 통해서도 요구할 수 있습니다.</p>
<h3>광고성 정보 전송</h3>
<p>회사는 광고성 정보 수신에 동의한 회원에게만, 동의한 방법(이메일·카카오톡)으로 광고성 정보를 보냅니다. 광고에는 회사 이름과 연락처, 수신 거부 방법을 적고, 동의일부터 2년마다 수신 동의 여부를 다시 확인합니다. 수신 거부는 마이페이지나 광고에 적힌 방법으로 언제든지 할 수 있습니다.</p>
<h2>8. 안전성 확보 조치</h2>
<p>회사는 개인정보에 접근할 수 있는 사람을 최소한으로 제한하고, 관리자 계정에 2단계 인증을 사용하며, 개인정보를 다루는 직원에게 보호 수칙을 교육합니다. 비밀번호는 일방향 암호화해 저장하고, 모든 통신은 암호화(HTTPS)합니다. 관리자가 회원 정보를 본 기록은 2년간 보관하고 정기적으로 점검합니다. 카드번호와 주민등록번호는 받지 않습니다.</p>
<h2>9. 쿠키 등 자동 수집 장치</h2>
<p>회사는 방문자 수와 많이 본 페이지, 구매하기 버튼을 누른 횟수를 알기 위해 Google 애널리틱스를 사용합니다. Google 애널리틱스는 브라우저에 쿠키(작은 텍스트 파일)를 저장해 방문을 구분합니다. 회사는 이 정보로 개인을 식별하지 않고, 맞춤형 광고에 쓰지 않습니다.</p>
<p>회원으로 로그인하면 로그인 상태를 유지하기 위해 브라우저 저장소(localStorage)에 로그인 확인 정보를 저장합니다. 로그아웃하면 지워지며, 브라우저 설정에서 사이트 데이터를 지워도 삭제됩니다.</p>
<p>쿠키 저장은 브라우저 설정에서 거부할 수 있습니다. 크롬은 설정 &gt; 개인정보 보호 및 보안 &gt; 서드 파티 쿠키, 사파리는 설정 &gt; Safari &gt; 모든 쿠키 차단에서 바꿀 수 있습니다. Google 애널리틱스 수집만 막으려면 Google이 제공하는 <a href=\"https://tools.google.com/dlpage/gaoptout?hl=ko\" rel=\"noopener\">차단 부가기능</a>을 설치하면 됩니다. 쿠키를 거부해도 사이트 이용에는 문제가 없습니다.</p>
<h2>10. 개인정보 보호책임자</h2>
{table([
    ["책임자", "안영준 (공동대표)"],
    ["연락처", "<a href=\"mailto:contact@lagerchill.com\">contact@lagerchill.com</a>"],
])}
<p>개인정보 관련 문의, 불만, 피해 구제는 위 연락처로 보내 주세요.</p>
<h2>11. 권익침해 구제 방법</h2>
<p>개인정보 침해에 대한 상담이나 분쟁 해결이 필요하면 다음 기관에 문의할 수 있습니다.</p>
{table([
    ["개인정보분쟁조정위원회", "1833-6972 (www.kopico.go.kr)"],
    ["개인정보침해신고센터", "118 (privacy.kisa.or.kr)"],
    ["대검찰청", "1301 (www.spo.go.kr)"],
    ["경찰청", "182 (ecrm.police.go.kr)"],
])}
<h2>12. 방침의 변경</h2>
<p>이 개인정보처리방침은 2026년 12월 6일부터 적용됩니다. 내용이 바뀌면 시행 7일 전부터 사이트에 알립니다. (문구 버전 privacy-draft-261206)</p>
""",
    },
]


def build(p):
    url = f"{BASE}/{p['slug']}"
    graph = [{"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "홈", "item": BASE + "/"},
        {"@type": "ListItem", "position": 2, "name": p["crumb"], "item": url}]}]
    if p.get("ld"):
        graph.append(p["ld"](url))
    jsonld = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, indent=1)
    page = HEAD.format(title=html.escape(p["title"]), desc=html.escape(p["desc"]), url=url, jsonld=jsonld, band=band)
    if p["slug"] in LEGAL:
        return build_legal(p, page)
    page += f"""
  <section class="page-hero">
    <div class="wrap narrow">
      <nav class="crumbs" aria-label="현재 위치"><a href="/">홈</a> <span aria-hidden="true">/</span> <span>{p['crumb']}</span></nav>
      <p class="kicker" lang="en">{p['kicker']}</p>
      <h1 class="page-title">{p['h1']}</h1>
      <p class="page-lead">{p['lead']}</p>
    </div>
  </section>
  <section class="page-body">
    <div class="wrap narrow prose">
{p['body'].strip()}
    </div>
  </section>
"""
    tail = TAIL if p.get("cta", True) else TAIL[TAIL.index("</main>"):]
    page += tail.format(footer=footer)
    out = ROOT / p["slug"] / "index.html"
    out.parent.mkdir(exist_ok=True)
    out.write_text(page)
    return out


# 261206 약관·처리방침: 밝은 머리, 시행일 표시, 목차(데스크톱은 왼쪽 고정, 모바일은 접기). 모양은 assets/css/legal.css
LEGAL = {"terms": "2026년 12월 6일", "privacy": "2026년 12월 6일"}


def build_legal(p, page):
    body = p["body"].strip()
    heads = []

    def anchor(m):
        heads.append(m.group(1))
        return f'<h2 id="s{len(heads)}">{m.group(1)}</h2>'
    body = re.sub(r"<h2>(.*?)</h2>", anchor, body)
    items = "\n".join(f'          <li><a href="#s{i}">{h}</a></li>' for i, h in enumerate(heads, 1))
    other = ("privacy", "개인정보처리방침") if p["slug"] == "terms" else ("terms", "이용약관")
    page = page.replace('<link rel="stylesheet" href="/assets/css/site.css">',
                        '<link rel="stylesheet" href="/assets/css/site.css">\n<link rel="stylesheet" href="/assets/css/legal.css">', 1)
    page = page.replace('<body class="subpage">', '<body class="subpage legal-page">', 1)
    page += f"""
  <section class="legal-hero">
    <div class="wrap legal-wrap">
      <nav class="crumbs" aria-label="현재 위치"><a href="/">홈</a> <span aria-hidden="true">/</span> <span>{p['crumb']}</span></nav>
      <h1 class="legal-title">{p['h1']}</h1>
      <p class="legal-meta"><span>시행일 {LEGAL[p['slug']]}</span><a href="/{other[0]}">{other[1]} 보기</a></p>
      <p class="legal-lead">{p['lead']}</p>
    </div>
  </section>
  <section class="legal-body">
    <div class="wrap legal-wrap legal-grid">
      <details class="legal-toc" open>
        <summary>목차</summary>
        <ol>
{items}
        </ol>
      </details>
      <script>if (matchMedia('(max-width: 900px)').matches) document.querySelector('.legal-toc').open = false;</script>
      <article class="prose legal-prose">
{body}
      </article>
    </div>
  </section>
"""
    page += TAIL[TAIL.index("</main>"):].format(footer=footer)
    out = ROOT / p["slug"] / "index.html"
    out.parent.mkdir(exist_ok=True)
    out.write_text(page)
    return out


if __name__ == "__main__":
    for p in PAGES:
        print(build(p).relative_to(ROOT))
