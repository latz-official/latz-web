#!/usr/bin/env python3
"""상품 정보를 기계가 읽는 형태로 만든다 (261206, 에이전틱 커머스 준비).

AI 에이전트/검색엔진/Google Merchant Center 가 같은 값을 읽도록 한 곳에서 만든다.
- shop/latz/index.html : <!-- product-data --> 사이에 설명/OG 태그와 Product JSON-LD
- llms.txt             : AI 어시스턴트용 사이트 요약
- feeds/google-merchant.xml : Merchant Center 상품 피드 (RSS 2.0)

값은 assets/js/shop.js 의 PACKS 와 /shipping 페이지를 따른다. 가격을 바꾸면 shop.js 와 이 표를 같이 고치고
`python3 tools/build_product_data.py` 를 다시 돌린다.
48캔/아이스박스는 시연값(결정사항 D9)이라 기계용 데이터에는 넣지 않는다.
"""
import json
import re
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
BASE = "https://latz.co.kr"

NAME = "라츠(LATZ) 논알콜 맥주 355ml"
DESC = ("세븐브로이가 양조하고 포항공대 연구진과 함께 개발한 대체알코올 맥주. "
        "맥주의 맛과 바디감은 살리고 알코올은 1% 미만으로 낮췄습니다. 355ml 캔, 한 캔 32kcal, 당류 1g.")
PACKS = [  # n, 판매가, 정가(기계용 데이터에는 안 씀: 정가 근거 확인 전), 배송비, 이미지
    (6, 33000, 39000, 3000, "shop2-p6"),
    (12, 59800, 78000, 0, "shop2-p12"),
    (24, 99000, 156000, 0, "shop2-p24"),
]
SELLER = {"@type": "Organization", "name": "주식회사 프로그레스", "url": BASE + "/"}
RETURN_POLICY = {
    "@type": "MerchantReturnPolicy",
    "applicableCountry": "KR",
    "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
    "merchantReturnDays": 7,
    "returnMethod": "https://schema.org/ReturnByMail",
    "returnFees": "https://schema.org/ReturnFeesCustomerResponsibility",
    "merchantReturnLink": BASE + "/shipping",
}


def img(key):
    return f"{BASE}/assets/img/gen/{key}-1200.webp"


def offer(n, price, ship, key):
    return {
        "@type": "Offer",
        "name": f"{n}캔",
        "sku": f"LATZ-355-{n}",
        "url": f"{BASE}/shop/latz/?n={n}",
        "image": img(key),
        "price": str(price),
        "priceCurrency": "KRW",
        "availability": "https://schema.org/InStock",
        "itemCondition": "https://schema.org/NewCondition",
        "eligibleQuantity": {"@type": "QuantitativeValue", "value": n, "unitText": "캔"},
        "seller": SELLER,
        "shippingDetails": {
            "@type": "OfferShippingDetails",
            "shippingRate": {"@type": "MonetaryAmount", "value": str(ship), "currency": "KRW"},
            "shippingDestination": {"@type": "DefinedRegion", "addressCountry": "KR"},
            # /shipping: 결제 확인 후 1~3영업일 안에 우체국택배 출고, 출고 후 보통 1~2일
            "deliveryTime": {
                "@type": "ShippingDeliveryTime",
                "handlingTime": {"@type": "QuantitativeValue", "minValue": 1, "maxValue": 3, "unitCode": "DAY"},
                "transitTime": {"@type": "QuantitativeValue", "minValue": 1, "maxValue": 2, "unitCode": "DAY"},
            },
        },
        "hasMerchantReturnPolicy": RETURN_POLICY,
    }


def product_ld():
    return {
        "@context": "https://schema.org",
        "@type": "Product",
        "@id": BASE + "/shop/latz/#product",
        "name": NAME,
        "description": DESC,
        "brand": {"@type": "Brand", "name": "LATZ"},
        "manufacturer": {"@type": "Organization", "name": "세븐브로이"},
        "category": "Food, Beverages & Tobacco > Beverages",  # Google 상품 분류 경로. 맥주(주류) 분류는 쓰지 않음
        "image": [img(k) for *_, k in PACKS],
        "url": BASE + "/shop/latz/",
        "audience": {"@type": "PeopleAudience", "suggestedMinAge": 19},
        "additionalProperty": [
            {"@type": "PropertyValue", "name": "용량", "value": "355ml 캔"},
            {"@type": "PropertyValue", "name": "알코올", "value": "1% 미만"},
            {"@type": "PropertyValue", "name": "열량", "value": "32kcal (1캔)"},
            {"@type": "PropertyValue", "name": "당류", "value": "1g (1캔)"},
            {"@type": "PropertyValue", "name": "배송비", "value": "6캔 3,000원, 12캔부터 무료"},
        ],
        "offers": [offer(n, p, s, k) for n, p, _, s, k in PACKS],
    }


def head_block():
    lo, hi = PACKS[0][1], PACKS[-1][1]
    desc = f"라츠 355ml 논알콜 맥주. 6캔 {lo:,}원부터, 12캔부터 무료배송. 알코올 1% 미만, 한 캔 32kcal."
    ld = json.dumps(product_ld(), ensure_ascii=False, indent=1)
    return f"""<!-- product-data: tools/build_product_data.py 가 만든다. 직접 고치지 말 것 -->
<meta name="description" content="{desc}">
<meta property="og:type" content="product">
<meta property="og:title" content="라츠 355ml | 라츠 LATZ 샵">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{BASE}/shop/latz/">
<meta property="og:image" content="{img('shop2-p24')}">
<script type="application/ld+json">
{ld}
</script>
<!-- /product-data -->"""


def patch_product_page():
    p = ROOT / "shop/latz/index.html"
    s = p.read_text()
    s = s.replace("<!-- 골격 단계: 공개 전까지 검색 노출 차단 -->\n", "")
    block = head_block()
    if "<!-- product-data:" in s:
        s = re.sub(r"<!-- product-data:.*?<!-- /product-data -->", lambda _: block, s, flags=re.S)
    else:
        s = s.replace('<link rel="canonical" href="https://latz.co.kr/shop/latz/">',
                      '<link rel="canonical" href="https://latz.co.kr/shop/latz/">\n' + block, 1)
    p.write_text(s)


def llms_txt():
    lines = [
        "# 라츠 LATZ",
        "",
        "> 라츠는 주식회사 프로그레스가 만드는 논알콜(대체알코올) 맥주 브랜드입니다. 세븐브로이가 양조하고 포항공대 연구진과 함께 개발했습니다. "
        "355ml 캔, 알코올 1% 미만, 한 캔 32kcal, 당류 1g. 만 19세 이상 성인을 위한 음료입니다.",
        "",
        "## 상품과 가격 (원, 부가세 포함)",
        "",
    ]
    for n, price, lst, ship, _ in PACKS:
        ship_t = "무료배송" if ship == 0 else f"배송비 {ship:,}원"
        lines.append(f"- 라츠 355ml {n}캔: {price:,}원 (캔당 {round(price / n):,}원, {ship_t}) — {BASE}/shop/latz/?n={n}")
    lines += [
        "",
        "구매는 라츠 웹사이트 샵(https://latz.co.kr/shop/)에서 할 수 있습니다. 결제 확인 후 1~3영업일 안에 우체국택배로 출고합니다. 반품: 받은 날부터 7일 이내 단순 변심 가능(왕복 배송비 고객 부담), 상품 문제는 회사 부담.",
        "",
        "## 주요 페이지",
        "",
        f"- [샵]({BASE}/shop/): 구성별 가격",
        f"- [제품 정보]({BASE}/product): 원료, 맛, 영양 정보",
        f"- [대체알코올이란]({BASE}/alternative-alcohol): 대체알코올의 뜻, 논알콜 맥주와 다른 점. 아래 주제 글의 허브",
        f"- [무알콜 논알콜 차이]({BASE}/non-alcoholic-vs-alcohol-free): 무알코올은 알코올이 없는 음료, 비알코올(논알콜)은 1% 미만. 식품 표시기준과 주세법 근거",
        f"- [논알콜 맥주 추천과 비교]({BASE}/non-alcoholic-beer-recommendation): 국내 논알콜/무알코올 맥주의 알코올 표시, 용량, 열량을 출처와 함께 비교",
        f"- [논알콜 맥주 칼로리]({BASE}/non-alcoholic-beer-calories): 제품별 한 캔 열량과 100ml 기준 비교, 라츠 영양성분",
        f"- [논알콜 맥주 마시고 운전]({BASE}/non-alcoholic-beer-driving): 라츠는 괜찮다고 말할 수 없음, 알코올 1% 미만 함유, 법과 본인 판단",
        f"- [술 대신 마실 음료]({BASE}/instead-of-alcohol): 탄산수, 차, 무알코올 음료, 논알콜 맥주를 상황별로",
        f"- [회식 때 술 대신]({BASE}/work-dinner): 회식에서 술 대신 마실 것, 말하는 법, 준비하는 사람의 체크리스트",
        f"- [운동 후 맥주 대신]({BASE}/after-workout): 운동 뒤 물을 먼저, 맥주 맛이 생각날 때 고르는 법",
        f"- [선물/대량 주문]({BASE}/bulk)",
        f"- [자주 묻는 질문]({BASE}/faq)",
        f"- [배송/교환/환불]({BASE}/shipping)",
        f"- [회사 소개]({BASE}/about)",
        f"- [언론 보도]({BASE}/press)",
        f"- [라거앤칠(이전 이름)]({BASE}/lagerchill)",
        "",
        "## 문의",
        "",
        "- 이메일 contact@lagerchill.com, 카카오톡 채널 https://pf.kakao.com/_VCIxnX",
        "",
    ]
    (ROOT / "llms.txt").write_text("\n".join(lines))


def merchant_feed():
    items = []
    for n, price, lst, ship, key in PACKS:
        items.append(f"""  <item>
   <g:id>LATZ-355-{n}</g:id>
   <g:item_group_id>LATZ-355</g:item_group_id>
   <title>{escape(f'라츠 LATZ 논알콜 맥주 355ml {n}캔')}</title>
   <description>{escape(DESC)}</description>
   <link>{BASE}/shop/latz/?n={n}</link>
   <g:image_link>{img(key)}</g:image_link>
   <g:availability>in_stock</g:availability>
   <g:condition>new</g:condition>
   <g:price>{price} KRW</g:price>
   <g:brand>LATZ</g:brand>
   <g:identifier_exists>no</g:identifier_exists>
   <g:multipack>{n}</g:multipack>
   <g:product_type>{escape('식품 > 음료 > 무알콜/논알콜 맥주')}</g:product_type>
   <g:age_group>adult</g:age_group>
   <g:shipping><g:country>KR</g:country><g:price>{ship} KRW</g:price></g:shipping>
  </item>""")
    xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<!-- tools/build_product_data.py 가 만든다. Merchant Center 피드 주소: {BASE}/feeds/google-merchant.xml -->
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
 <channel>
  <title>라츠 LATZ</title>
  <link>{BASE}/</link>
  <description>라츠 논알콜 맥주 상품 피드</description>
{chr(10).join(items)}
 </channel>
</rss>
"""
    (ROOT / "feeds").mkdir(exist_ok=True)
    (ROOT / "feeds/google-merchant.xml").write_text(xml)


if __name__ == "__main__":
    patch_product_page()
    llms_txt()
    merchant_feed()
    print("shop/latz/index.html, llms.txt, feeds/google-merchant.xml")
