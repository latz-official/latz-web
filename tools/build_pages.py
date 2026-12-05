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
BASE = "https://latz-web.vercel.app"

index = (ROOT / "index.html").read_text()
footer = re.search(r"<footer class=\"site-footer\">.*?</footer>", index, re.S).group(0)
footer = footer.replace('src="assets/', 'src="/assets/').replace('href="#buy"', 'href="/#buy"')

HEAD = """<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<script>document.documentElement.className+=" js"</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<!-- 골격 단계: 공개 전까지 검색 노출 차단 -->
<meta name="robots" content="noindex, nofollow">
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
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800;900&family=Barlow:wght@400;500;600;700&family=Figtree:wght@400;700&display=swap">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<link rel="stylesheet" href="/assets/css/site.css">
<script type="application/ld+json">
{jsonld}
</script>
</head>
<body class="subpage">

<header class="site-header">
  <div class="wrap header-row">
    <a class="logo" href="/" aria-label="LATZ 홈"><img src="/assets/logo/latz-plum.svg" alt="LATZ" width="72" height="46"></a>
    <nav class="nav" aria-label="주요 메뉴">
      <a href="/#story">라츠</a>
      <a href="/#buy">구매하기</a>
      <a href="/faq">FAQ</a>
    </nav>
    <a class="btn btn-buy btn-sm" href="/#buy">구매하기</a>
  </div>
</header>

<main>
"""

TAIL = """
  <section class="page-cta">
    <div class="wrap narrow center">
      <h2 class="page-cta-title">맥주 맛, 맥주 느낌<br>대체알코올로 즐기세요</h2>
      <p>355ml 한 캔 32kcal, 알코올 1% 미만. 12캔부터 무료배송입니다.</p>
      <a class="btn btn-buy" href="/#buy">구매하기</a>
    </div>
  </section>
</main>
{footer}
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
    ("어디서 살 수 있나요?", "지금은 이 사이트와 와디즈에서 구매할 수 있습니다. 판매처가 늘어나면 이곳에 알려 드립니다."),
    ("배송비는 얼마인가요?", "6캔은 배송비 3,000원, 12캔과 24캔은 무료배송입니다. 자세한 내용은 <a href=\"/shipping\">배송·교환·환불</a>에 있습니다."),
    ("선물이나 대량 주문도 되나요?", "됩니다. <a href=\"/bulk\">선물·대량 주문</a>에서 문의 방법을 확인해 주세요."),
    ("문의는 어디로 하나요?", "<a href=\"http://pf.kakao.com/_VCIxnX/chat\" rel=\"noopener\">카카오톡 채널 1:1 채팅</a>이나 이메일 <a href=\"mailto:contact@lagerchill.com\">contact@lagerchill.com</a>으로 보내 주세요."),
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
<p><a href="http://pf.kakao.com/_VCIxnX/chat" rel="noopener">카카오톡 채널 1:1 채팅</a>이 가장 빠릅니다. 이메일은 <a href="mailto:contact@lagerchill.com">contact@lagerchill.com</a>으로 보내 주세요.</p>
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
<p><span class="ph">배송 정책 확정 후 작성</span></p>
<h2>교환과 환불</h2>
<p><span class="ph">교환·환불 정책 확정 후 작성</span></p>
<p>캔이 찌그러지거나 새는 등 받은 상품에 문제가 있다면, 받은 날 사진과 함께 <a href="http://pf.kakao.com/_VCIxnX/chat" rel="noopener">카카오톡 채널 1:1 채팅</a>으로 알려 주세요.</p>
<h2>문의</h2>
<p>카카오톡 채널 1:1 채팅이나 이메일 <a href="mailto:contact@lagerchill.com">contact@lagerchill.com</a>으로 보내 주세요.</p>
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
]


def build(p):
    url = f"{BASE}/{p['slug']}"
    graph = [{"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "홈", "item": BASE + "/"},
        {"@type": "ListItem", "position": 2, "name": p["crumb"], "item": url}]}]
    if p.get("ld"):
        graph.append(p["ld"](url))
    jsonld = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, indent=1)
    page = HEAD.format(title=html.escape(p["title"]), desc=html.escape(p["desc"]), url=url, jsonld=jsonld)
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


if __name__ == "__main__":
    for p in PAGES:
        print(build(p).relative_to(ROOT))
