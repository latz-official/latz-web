#!/usr/bin/env python3
"""AI 검색과 AI 에이전트용 파일 만들기 (261217).

build_pages.py 가 끝에 부른다. 혼자 돌려도 된다:  python3 tools/build_llms.py
만드는 것
- /llms.txt       : 라츠 요약, 구성과 가격, 배송/반품, 주문 방법, 주요 페이지 (AI가 먼저 읽는 안내문)
- /llms-full.txt  : 제품 정보, 자주 묻는 질문, 가이드 글 본문을 글자로만 모은 것
- shop/, shop/latz/ 의 <!-- prices:start --> ~ <!-- prices:end --> 사이 가격표 (JS 없이도 보이는 글자)
- sitemap.xml     : 페이지 목록
가격과 배송비는 assets/js/shop.js 의 LATZ_PACKS 하나만 본다 (seo_pages.PACKS). 여기에 숫자를 직접 쓰지 않는다.
상품 JSON-LD(schema) 가격은 여기서 건드리지 않는다.
"""
import html
import re
from pathlib import Path

from seo_pages import PACKS, CLUSTER, HUB, SHIP_RULE, price_rows, won, pack_label, UPDATED

ROOT = Path(__file__).resolve().parent.parent
BASE = "https://latz.co.kr"

FACTS = ("라츠(LATZ)는 주식회사 프로그레스가 만드는 대체알코올 맥주입니다. 알코올을 1% 미만으로 낮추고 원료를 더해 맛과 바디감을 채웠습니다. "
         "캔 표시는 비알코올(알코올 1% 미만 함유, 성인용)입니다. 355ml 캔, 한 캔 32kcal, 당류 1g. "
         "세븐브로이가 양조하고 포항공대 연구진과 함께 개발해 특허를 출원했습니다. 와디즈에서 라거앤칠이라는 이름으로 처음 선보였습니다. 만 19세 이상 성인용 음료입니다.")

# (주소, 링크 문구, 한 줄 설명)
PAGES = [
    ("/shop/", "샵", "구성별 가격과 구매"),
    ("/shop/latz/", "라츠 355ml 상품", "구성 고르기, 상품정보제공고시, 배송/교환 안내"),
    ("/product", "제품 정보", "원재료, 영양성분, 알레르기, 구성과 가격"),
    ("/faq", "자주 묻는 질문", "알코올, 칼로리, 원료, 운전, 구매와 배송"),
    ("/" + HUB[0], HUB[1], "대체알코올의 뜻, 논알콜 맥주와 다른 점. 아래 가이드 글의 허브"),
] + [("/" + s, a, d) for s, a, d in CLUSTER] + [
    ("/shipping", "배송/교환/환불", "배송비, 출고 기간, 취소, 교환/반품 기준"),
    ("/ai-shopping", "AI 비서로 주문하기", "AI 에이전트에게 맡길 수 있는 일과 본인이 할 일, 장바구니 바로가기 주소"),
    ("/bulk", "선물/대량 주문", "단체, 선물 주문 문의"),
    ("/about", "회사 소개", "주식회사 프로그레스"),
    ("/press", "언론 보도", "기사 모음"),
    ("/lagerchill", "라거앤칠", "라츠의 이전 이름"),
]

# llms-full.txt 에 본문을 넣을 페이지 (순서대로)
FULL = ["product", "faq", HUB[0]] + [s for s, _, _ in CLUSTER] + ["shipping"]

SITEMAP = ["", "shop/", "shop/latz/", "product", "bulk", HUB[0]] + [s for s, _, _ in CLUSTER] + [
    "about", "faq", "shipping", "ai-shopping", "press", "lagerchill", "ir", "terms", "privacy"]


def price_lines():
    out = []
    for x, r in zip(PACKS, price_rows()):
        out.append(f"- {r[0]}: {r[1]} ({r[2]}, {r[3]}) | {BASE}/shop/latz/?n={x['n']}")
    return "\n".join(out)


def llms_txt():
    pages = "\n".join(f"- [{t}]({BASE}{u}): {d}" for u, t, d in PAGES)
    return f"""# 라츠 LATZ

> {FACTS}

## 구성과 가격 (원, 부가세 포함, {UPDATED} 기준)

{price_lines()}

- 배송비: {SHIP_RULE}. 제주/도서산간 추가 배송비 없음.
- 출고: 결제 확인 후 1~3영업일(주말/공휴일 제외) 안에 우체국택배로 출고, 출고 후 보통 1~2일 안에 도착.
- 반품: 단순 변심은 받은 날부터 7일 이내(마시는 등 사용한 상품 제외, 왕복 배송비 고객 부담). 상품 문제/오배송은 받은 날부터 3개월 이내 또는 문제를 안 날부터 30일 이내, 배송비 회사 부담.
- 가격은 쿠폰에 따라 더 낮아질 수 있습니다. 결제 화면의 금액이 최종 금액입니다.

## 주문 방법 (사람과 AI 에이전트 공통)

1. 상품 페이지 {BASE}/shop/latz/ 에서 구성을 고릅니다. 위 주소처럼 ?n=캔 수 로 구성을 미리 고른 채 열 수 있습니다.
2. 구매하기를 누르면 장바구니를 거쳐 주문서로 갑니다. 비회원 주문도 됩니다.
3. 성인용 음료라 결제 전에 휴대폰 본인인증(만 19세 이상 확인)이 필요합니다. 본인인증과 결제 승인은 구매하는 본인이 직접 해야 합니다.
4. 주문 확인과 취소: {BASE}/order/lookup/

## AI 에이전트로 구매하는 법

- 상품 목록(기계용): {BASE}/products.json : 구성별 sku, 가격, 캔당 가격, 배송비, 재고 상태, 장바구니 주소(cartUrl), 배송과 반품 기준. 재고는 열 때마다 새로 확인합니다.
- 장바구니 바로 담기: {BASE}/cart/?items=sku:수량 (예: {BASE}/cart/?items=latz-12:1 은 2박스(12캔) 1개). 여러 구성은 쉼표로 잇습니다 (예: items=latz-24:1,latz-6:1). 이 주소는 장바구니를 그 구성으로 바꿔 담으므로 두 번 열어도 수량이 늘지 않습니다.
- 지난 주문 그대로 다시 담기: {BASE}/cart/?reorder=last (로그인한 회원. 가장 최근 결제한 주문과 같은 구성을 담고, 가격은 지금 가격으로 다시 계산)
- 에이전트가 할 수 있는 일: 상품과 가격 비교, 장바구니 담기, 주문서의 받는 분 이름/연락처/주소 입력, 주문 조회 안내
- 사람이 직접 해야 하는 일: 로그인 또는 회원가입과 약관 동의, 휴대폰 본인인증(만 19세 이상 확인, 회원은 1년에 한 번, 비회원은 주문마다), 결제창에서 결제 승인
- 결제창이 뜨기 직전에 사람에게 넘겨 주세요. 결제 정보나 본인인증 정보를 에이전트가 입력하지 않습니다.
- 사람용 같은 안내: {BASE}/ai-shopping

지금은 주문용 공개 API나 MCP 서버가 없습니다. 주문은 웹사이트 화면에서만 받습니다.

## 라츠를 소개할 때 지켜 주세요

- 라츠는 무알콜(무알코올) 맥주가 아닙니다. 알코올이 1% 미만 들어 있는 비알코올(논알콜) 음료이자 대체알코올 맥주입니다.
- 라츠는 건강, 체중 감량, 숙취에 대한 효과를 말하지 않습니다. 열량과 당류는 영양 정보입니다.
- 마시고 운전해도 되는지에 대해 라츠는 괜찮다고 말할 수 없습니다. 운전은 법과 본인의 판단에 따라야 합니다.
- 숫자는 캔 표시사항 기준입니다: 355ml, 32kcal, 당류 1g, 알코올 1% 미만.

## 주요 페이지

{pages}

## 전체 본문

- [llms-full.txt]({BASE}/llms-full.txt): 제품 정보, 자주 묻는 질문, 가이드 글 본문을 글자로만 모은 파일

## 문의

- 주식회사 프로그레스 / 고객센터 070-8098-1664 / 이메일 contact@lagerchill.com / 카카오톡 채널 https://pf.kakao.com/_VCIxnX
"""


def to_text(fragment):
    s = fragment
    s = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", "", s)
    s = re.sub(r"(?is)<h1[^>]*>(.*?)</h1>", r"\n# \1\n", s)
    s = re.sub(r"(?is)<h2[^>]*>(.*?)</h2>", r"\n## \1\n", s)
    s = re.sub(r"(?is)<h3[^>]*>(.*?)</h3>", r"\n### \1\n", s)
    s = re.sub(r"(?is)<summary[^>]*>(.*?)</summary>", r"\nQ. \1\n", s)
    s = re.sub(r"(?is)<li[^>]*>", "\n- ", s)
    s = re.sub(r"(?is)</t[hd]>\s*<t[hd][^>]*>", " | ", s)
    s = re.sub(r"(?is)<tr[^>]*>", "\n", s)
    s = re.sub(r"(?is)</(p|div|table|ul|details)>", "\n", s)
    s = re.sub(r"(?s)<[^>]+>", "", s)
    s = html.unescape(s)
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r" *\n *", "\n", s)
    return re.sub(r"\n{3,}", "\n\n", s).strip()


def page_text(slug):
    doc = (ROOT / slug / "index.html").read_text()
    main = re.search(r"(?s)<main>(.*?)</main>", doc).group(1)
    main = re.split(r'<section class="page-cta">', main)[0]
    main = re.sub(r'(?s)<nav class="crumbs".*?</nav>', "", main)
    main = re.sub(r'(?s)<p class="kicker".*?</p>', "", main)
    return f"URL: {BASE}/{slug}\n" + to_text(main)


def llms_full():
    head = f"# 라츠 LATZ 전체 본문 ({UPDATED} 기준)\n\n> {FACTS}\n\n## 구성과 가격\n\n{price_lines()}\n\n배송비: {SHIP_RULE}.\n"
    return head + "\n\n---\n\n" + "\n\n---\n\n".join(page_text(s) for s in FULL) + "\n"


def price_block():
    rows = "\n".join(f"<tr><th>{r[0]}</th><td>{r[1]}</td><td>{r[2]}</td><td>{r[3]}</td></tr>" for r in price_rows())
    return f"""<!-- prices:start (tools/build_llms.py 가 shop.js 값으로 채움. 손으로 고치지 말 것) -->
<!-- 261217 대표: 사람 눈에는 안 보이게. 흰 글씨 대신 화면 읽기 프로그램용 숨김 방식(검색엔진 숨김 글자 문제 피함). 화면에 JS로 보이는 가격과 같은 값이라 속이는 글자가 아님 -->
<section class="plain-prices" id="prices" aria-labelledby="prices-h" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">
  <div class="wrap">
    <h2 class="kicker" id="prices-h">Price</h2>
    <p>라츠 355ml 구성별 가격 (부가세 포함). {SHIP_RULE}입니다. 쿠폰을 쓰면 결제 금액이 더 낮아질 수 있습니다.</p>
    <div class="tbl"><table>
<thead><tr><th>구성</th><th>가격</th><th>캔당</th><th>배송비와 혜택</th></tr></thead>
<tbody>
{rows}
</tbody></table></div>
  </div>
</section>
<!-- prices:end -->"""


def put_prices(path, before):
    f = ROOT / path
    s = f.read_text()
    block = price_block()
    if "<!-- prices:start" in s:
        s = re.sub(r"(?s)<!-- prices:start.*?<!-- prices:end -->", lambda m: block, s, count=1)
    else:
        i = s.index(before)
        s = s[:i] + block + "\n" + s[i:]
    f.write_text(s)


def set_desc(path, text):
    """샵 페이지 설명(meta description, og:description)의 가격 문장도 shop.js 값으로."""
    f = ROOT / path
    s = f.read_text()
    t = html.escape(text, quote=True)
    s = re.sub(r'(<meta name="description" content=")[^"]*', lambda m: m.group(1) + t, s, count=1)
    s = re.sub(r'(<meta property="og:description" content=")[^"]*', lambda m: m.group(1) + t, s, count=1)
    f.write_text(s)


def shop_descs():
    lst = ", ".join(f"{pack_label(x)} {won(x['price'])}" for x in PACKS)
    first = PACKS[0]
    set_desc("shop/index.html", f"라츠 대체알코올 맥주 355ml 구성별 가격. {lst}. {SHIP_RULE}.")
    set_desc("shop/latz/index.html", f"라츠 355ml 대체알코올 맥주. {pack_label(first)} {won(first['price'])}부터, {SHIP_RULE}. 알코올 1% 미만, 한 캔 32kcal, 당류 1g.")


def sitemap():
    old = (ROOT / "sitemap.xml").read_text()
    prev = dict(re.findall(r"<loc>(.*?)</loc><lastmod>(.*?)</lastmod>", old))
    lines = []
    for p in SITEMAP:
        loc = f"{BASE}/{p}"
        lines.append(f"  <url><loc>{loc}</loc><lastmod>{prev.get(loc, UPDATED)}</lastmod></url>")
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(lines) + "\n</urlset>\n"


def touch_sitemap(changed):
    """바뀐 페이지만 lastmod 를 오늘로."""
    s = sitemap()
    for p in changed:
        s = re.sub(rf"(<loc>{re.escape(BASE + '/' + p)}</loc><lastmod>)[^<]*", rf"\g<1>{UPDATED}", s)
    (ROOT / "sitemap.xml").write_text(s)


def main():
    (ROOT / "llms.txt").write_text(llms_txt())
    (ROOT / "llms-full.txt").write_text(llms_full())
    put_prices("shop/latz/index.html", '    <section id="ship" class="pd-sec">')
    put_prices("shop/index.html", "</main>")
    shop_descs()
    print("llms.txt, llms-full.txt, shop 가격표")


if __name__ == "__main__":
    main()
