#!/usr/bin/env python3
"""상품 정보를 기계가 읽는 형태로 만든다 (261206 처음, 261217 에이전트 커머스로 다시 씀).

AI 에이전트/검색엔진/Google Merchant Center 가 같은 값을 읽도록 한 곳에서 만든다.
- shop/latz/index.html      : <!-- product-data --> 사이에 설명/OG 태그와 Product JSON-LD (상품 @id 하나)
- index.html (홈)           : <!-- site-data --> 사이에 설명/OG 태그와 회사/사이트/상품 참조 JSON-LD
- shop/index.html (샵 목록)  : <!-- site-data --> 사이에 설명/OG 태그와 구성 4개 목록(OfferCatalog), 위치(BreadcrumbList)
- feeds/google-merchant.xml : Merchant Center 상품 피드 (RSS 2.0)
- api/_lib/catalog.js       : /products.json (= /api/catalog) 이 내주는 상품 목록의 고정 부분. 재고는 API 가 DB 에서 붙인다
llms.txt 는 tools/build_llms.py 가 만든다 (261217부터). 여기서는 쓰지 않는다.

가격/배송비는 assets/js/shop.js 의 LATZ_PACKS 하나만 본다 (seo_pages.PACKS). 여기에 숫자를 직접 쓰지 않는다.
DB products 와 같은지는 `node scripts/check-catalog.mjs` 로 확인한다.
정가(list, 캔당 6,500원 기준)는 기계용 데이터에 넣지 않는다 (판매 실적 근거 확인 전, 261206 결정 유지).
build_pages.py 가 끝에 부른다. 혼자 돌려도 된다:  python3 tools/build_product_data.py
"""
import json
import re
import sys
from pathlib import Path
from xml.sax.saxutils import escape

sys.path.insert(0, str(Path(__file__).resolve().parent))
from seo_pages import PACKS, SHIP_RULE, FREE_MIN, FREE_MIN_AMOUNT, BASE_FEE, UPDATED, pack_label, won  # noqa: E402
import site_ld  # noqa: E402
from site_ld import ORG, ORG_REF, BRAND, BRAND_ID, WEBSITE, PRODUCT_ID, OG_IMAGE, OG_IMAGE_SHOP, breadcrumb, og_tags  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
BASE = "https://latz.co.kr"

NAME = "라츠(LATZ) 대체알코올 맥주 355ml"
# 사실 표기는 docs/facts-261217.md 및 270101 확정 기준: 알코올은 법적 표시 '1% 미만 함유'만 표기 (성인용 비알콜 음료, 무알콜 0.00% 아님)
DESC = ("세븐브로이가 양조하고 포항공대 연구진과 원료 배합을 연구한 32kcal 제로맥주. "
        "알코올이 1% 미만 들어 있는 성인용 비알콜(대체알코올) 음료이며, 무알콜(0.00%)이 아닙니다. 355ml 한 캔 32kcal, 당류 1g.")
SELLER = ORG_REF   # 회사 정보는 site_ld.ORG (@id https://latz.co.kr/#organization) 하나

# /shipping 과 같은 기준 (바뀌면 /shipping, build_llms.py 와 같이 고칠 것)
HANDLING_DAYS = (1, 3)   # 결제 확인 후 1~3영업일 안에 우체국택배 출고
TRANSIT_DAYS = (1, 2)    # 출고 후 보통 1~2일
RETURN_DAYS = 7          # 단순 변심: 받은 날부터 7일 이내, 왕복 배송비 고객 부담
SHIPPING_TEXT = (f"{SHIP_RULE}. 제주/도서산간 추가 배송비 없음. 결제 확인 후 {HANDLING_DAYS[0]}~{HANDLING_DAYS[1]}영업일"
                 f"(주말/공휴일 제외) 안에 우체국택배로 출고, 출고 후 보통 {TRANSIT_DAYS[0]}~{TRANSIT_DAYS[1]}일 안에 도착.")
RETURN_TEXT = ("단순 변심은 받은 날부터 7일 이내(마시는 등 사용한 상품 제외, 왕복 배송비 6,000원 고객 부담). "
               "상품 문제/오배송은 받은 날부터 3개월 이내 또는 문제를 안 날부터 30일 이내, 배송비 회사 부담.")
RETURN_POLICY = {
    "@type": "MerchantReturnPolicy",
    "applicableCountry": "KR",
    "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
    "merchantReturnDays": RETURN_DAYS,
    "returnMethod": "https://schema.org/ReturnByMail",
    "returnFees": "https://schema.org/ReturnFeesCustomerResponsibility",
    "merchantReturnLink": BASE + "/shipping",
}


def sku(x):
    return f"latz-{x['n']}"   # DB products.sku 와 같은 이름 (장바구니/주문서가 쓰는 값)


def img(x):
    return f"{BASE}/assets/img/gen/shop2-p{x['n']}-1200.webp"


def cart_url(x, qty=1):
    return f"{BASE}/cart/?items={sku(x)}:{qty}&from=agent"


def availability(x):
    # 고정 데이터에서는 월 한정 구성만 '한정'으로. 실시간 품절은 /products.json 이 DB 재고로 바꿔 준다
    return "https://schema.org/LimitedAvailability" if x["limit"] else "https://schema.org/InStock"


def offer(x):
    return {
        "@type": "Offer",
        "name": f"{x['name']} ({x['n']}캔)",
        "sku": sku(x),
        "url": f"{BASE}/shop/latz/?n={x['n']}",
        "image": img(x),
        "price": str(x["price"]),
        "priceCurrency": "KRW",
        "availability": availability(x),
        "itemCondition": "https://schema.org/NewCondition",
        "eligibleQuantity": {"@type": "QuantitativeValue", "value": x["n"], "unitText": "캔"},
        "seller": SELLER,
        "shippingDetails": {
            "@type": "OfferShippingDetails",
            "shippingRate": {"@type": "MonetaryAmount", "value": str(x["ship"]), "currency": "KRW"},
            "shippingDestination": {"@type": "DefinedRegion", "addressCountry": "KR"},
            "deliveryTime": {
                "@type": "ShippingDeliveryTime",
                "handlingTime": {"@type": "QuantitativeValue", "minValue": HANDLING_DAYS[0], "maxValue": HANDLING_DAYS[1], "unitCode": "DAY"},
                "transitTime": {"@type": "QuantitativeValue", "minValue": TRANSIT_DAYS[0], "maxValue": TRANSIT_DAYS[1], "unitCode": "DAY"},
            },
        },
        "hasMerchantReturnPolicy": RETURN_POLICY,
    }


def product_ld():
    return {
        "@type": "Product",
        "@id": PRODUCT_ID,
        "name": NAME,
        "description": DESC,
        "brand": {"@id": BRAND_ID},
        "manufacturer": {"@type": "Organization", "name": "세븐브로이"},
        "category": "Food, Beverages & Tobacco > Beverages",  # Google 상품 분류 경로. 맥주(주류) 분류는 쓰지 않음
        "image": [img(x) for x in PACKS],
        "url": BASE + "/shop/latz/",
        "audience": {"@type": "PeopleAudience", "suggestedMinAge": 19},
        # 2차 라벨 영양성분 (한 캔 355ml 기준, docs/facts-261217.md 1번)
        "nutrition": {"@type": "NutritionInformation", "servingSize": "355ml", "calories": "32 kcal", "sugarContent": "1 g",
                      "proteinContent": "2 g", "carbohydrateContent": "9 g", "fatContent": "0 g", "sodiumContent": "66 mg"},
        "additionalProperty": [
            {"@type": "PropertyValue", "name": "용량", "value": "355ml 캔"},
            {"@type": "PropertyValue", "name": "알코올", "value": "1% 미만 함유 (성인용 비알콜/대체알코올 음료, 무알콜 0.00% 아님)"},
            {"@type": "PropertyValue", "name": "열량", "value": "32kcal (1캔)"},
            {"@type": "PropertyValue", "name": "당류", "value": "1g (1캔)"},
            {"@type": "PropertyValue", "name": "배송비", "value": SHIP_RULE},
            {"@type": "PropertyValue", "name": "구매 조건", "value": "만 19세 이상, 상품 발송 전 휴대폰 본인인증"},
        ],
        # 구성마다 Offer 하나 (Google 판매자 등록정보는 AggregateOffer 를 받지 않으므로 Offer 목록으로)
        "offers": [offer(x) for x in PACKS],
    }


def ld_json(graph):
    return json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, indent=1)


def head_block(desc):
    ld = ld_json([ORG, BRAND, breadcrumb([("샵", BASE + "/shop/"), ("라츠 355ml", BASE + "/shop/latz/")]), product_ld()])
    og = og_tags("라츠 355ml | 라츠 LATZ 샵", desc, BASE + "/shop/latz/", image=OG_IMAGE_SHOP, kind="product",
                 alt="라츠 LATZ 355ml 캔 3+1박스 구성")
    return f"""<!-- product-data: tools/build_product_data.py 가 만든다. 직접 고치지 말 것 -->
<meta name="description" content="{desc}">
{og}
<link rel="alternate" type="application/json" href="{BASE}/products.json" title="라츠 상품 목록 (가격, 재고, 장바구니 주소)">
<script type="application/ld+json">
{ld}
</script>
<!-- /product-data -->"""


# 페이지 설명 (meta description = og:description). 가격 문장은 shop.js 값으로 만든다
HOME_TITLE = "라츠 LATZ | 세븐브로이가 빚은 32kcal 제로맥주"
HOME_DESC = ("국산 물맛은 아쉽고 수입 100kcal는 부담스러울 때, 세븐브로이가 빚은 32kcal 제로맥주 라츠. "
             "355ml 한 캔 32kcal, 당류 1g, 알코올이 1% 미만 들어 있는 성인용 비알콜(대체알코올) 음료입니다.")
# 261222 대표: 홈의 검색 및 공유 사진은 캔을 튤립 잔에 따르는 컷
HOME_IMAGE = BASE + "/assets/img/og/og-home-glass-1200x630.jpg"
HOME_IMAGE_SQUARE = BASE + "/assets/img/og/og-home-glass-1200x1200.jpg"
SHOP_TITLE = "샵 | 라츠 LATZ"
SHOP_DESC = ("세븐브로이가 빚은 32kcal 제로맥주 라츠 355ml 구성별 가격. "
             + ", ".join(f"{pack_label(x)} {won(x['price'])}" for x in PACKS) + f". {SHIP_RULE}.")
PRODUCT_DESC = (f"국산 물맛은 아쉽고 수입 100kcal는 부담스러울 때, 세븐브로이가 빚은 32kcal 제로맥주 라츠 355ml. "
                f"{pack_label(PACKS[0])} {won(PACKS[0]['price'])}부터, {SHIP_RULE}. 알코올 1% 미만 함유 성인용 비알콜 음료, 한 캔 32kcal, 당류 1g.")


def esc(t):
    return t.replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;").replace(">", "&gt;")


def home_faq_ld():
    doc = (ROOT / "index.html").read_text()
    sec = re.search(r'<section[^>]*id="faq".*?</section>', doc, re.S)
    if not sec:
        return None
    strip = lambda t: re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", t)).strip()
    items = re.findall(r"<details>\s*<summary>(.*?)</summary>\s*<p>(.*?)</p>\s*</details>", sec.group(0), re.S)
    if not items:
        return None
    return {
        "@type": "FAQPage",
        "@id": BASE + "/#faq",
        "mainEntity": [{"@type": "Question", "name": strip(q), "acceptedAnswer": {"@type": "Answer", "text": strip(a)}} for q, a in items],
    }


def home_block():
    """홈: 회사, 브랜드, 사이트, 상품 참조 + 홈 FAQPage 구조화 데이터"""
    page = {"@type": "WebPage", "@id": BASE + "/#webpage", "url": BASE + "/", "name": HOME_TITLE, "inLanguage": "ko",
            "primaryImageOfPage": {"@type": "ImageObject", "url": HOME_IMAGE_SQUARE, "width": 1200, "height": 1200},
            "isPartOf": {"@id": site_ld.SITE_ID}, "about": {"@id": PRODUCT_ID}, "publisher": ORG_REF}
    ref = {"@type": "Product", "@id": PRODUCT_ID, "name": NAME, "url": BASE + "/shop/latz/", "brand": {"@id": BRAND_ID}}
    graph = [ORG, BRAND, WEBSITE, page, ref]
    faq = home_faq_ld()
    if faq:
        graph.append(faq)
    return (f'<meta name="description" content="{esc(HOME_DESC)}">\n'
            + og_tags(HOME_TITLE, HOME_DESC, BASE + "/", image=HOME_IMAGE, alt="결로가 맺힌 차가운 유리잔에 라츠 캔에서 따르는 호박색 맥주") + "\n"
            + f'<link rel="alternate" type="application/json" href="{BASE}/products.json" title="라츠 상품 목록 (가격, 재고, 장바구니 주소)">\n'
            + f'<script type="application/ld+json">\n{ld_json(graph)}\n</script>')


def shop_block():
    """샵 목록: 구성 4개를 OfferCatalog 로. 각 Offer 는 같은 상품(@id)의 구성"""
    cat = {"@type": "OfferCatalog", "@id": BASE + "/shop/#catalog", "name": "라츠 LATZ 샵", "url": BASE + "/shop/",
           "numberOfItems": len(PACKS),
           "itemListElement": [{**offer(x), "itemOffered": {"@id": PRODUCT_ID}} for x in sorted(PACKS, key=lambda x: x["n"])]}
    page = {"@type": "CollectionPage", "@id": BASE + "/shop/#webpage", "url": BASE + "/shop/", "name": SHOP_TITLE,
            "inLanguage": "ko", "isPartOf": {"@id": site_ld.SITE_ID}, "mainEntity": {"@id": BASE + "/shop/#catalog"}}
    ref = {"@type": "Product", "@id": PRODUCT_ID, "name": NAME, "url": BASE + "/shop/latz/"}
    return (f'<meta name="description" content="{esc(SHOP_DESC)}">\n'
            + og_tags(SHOP_TITLE, SHOP_DESC, BASE + "/shop/", image=OG_IMAGE_SHOP, alt="라츠 LATZ 355ml 캔 3+1박스 구성") + "\n"
            + f'<link rel="alternate" type="application/json" href="{BASE}/products.json" title="라츠 상품 목록 (가격, 재고, 장바구니 주소)">\n'
            + f'<script type="application/ld+json">\n{ld_json([ORG, BRAND, breadcrumb([("샵", BASE + "/shop/")]), page, cat, ref])}\n</script>')


def put_block(path, tag, block):
    p = ROOT / path
    s = p.read_text()
    full = f"<!-- {tag}: tools/build_product_data.py 가 만든다. 직접 고치지 말 것 -->\n{block}\n<!-- /{tag} -->"
    if tag == "product-data":
        full = block
    s, n = re.subn(rf"<!-- {tag}:.*?<!-- /{tag} -->", lambda _: full, s, flags=re.S)
    if n != 1:
        raise SystemExit(f"{path} 에 {tag} 자리가 없습니다")
    p.write_text(s)


def patch_product_page():
    put_block("shop/latz/index.html", "product-data", head_block(esc(PRODUCT_DESC)))
    put_block("index.html", "site-data", home_block())
    put_block("shop/index.html", "site-data", shop_block())


def catalog():
    """/products.json 의 고정 부분. 키 이름은 영어(기계용), 설명 글은 한국어"""
    return {
        "name": "라츠 LATZ 상품 목록",
        "updated": UPDATED,
        "seller": {"name": "주식회사 프로그레스", "url": BASE + "/", "phone": "070-8098-1664", "email": "contact@latz.co.kr"},
        "currency": "KRW",
        "pricesIncludeVat": True,
        "product": {
            "name": NAME,
            "url": BASE + "/shop/latz/",
            "description": DESC,
            "volumeMl": 355, "alcohol": "1% 미만 함유 (성인용 비알콜/대체알코올 음료, 무알콜 0.00% 아님)", "kcalPerCan": 32, "sugarGPerCan": 1,
            "minAge": 19,
            "info": BASE + "/product",
        },
        "offers": [{
            "sku": sku(x),
            "name": f"{x['name']} ({x['n']}캔)",
            "cans": x["n"],
            "price": x["price"],
            "pricePerCan": round(x["price"] / x["n"]),
            "shippingFee": x["ship"],
            "deal": x["deal"] or None,
            "monthlyLimit": x["limit"] or None,
            "availability": "LimitedAvailability" if x["limit"] else "InStock",
            "productUrl": f"{BASE}/shop/latz/?n={x['n']}",
            "cartUrl": cart_url(x),
            "image": img(x),
        } for x in sorted(PACKS, key=lambda x: x["n"])],
        "shipping": {
            "country": "KR",
            "freeShippingMinSubtotal": FREE_MIN_AMOUNT,  # 고객 안내 기준 (쿠폰 할인 전 상품 금액)
            "baseFee": BASE_FEE,
            "remoteAreaFee": 0,
            "handlingDays": list(HANDLING_DAYS),
            "transitDays": list(TRANSIT_DAYS),
            "carrier": "우체국택배",
            "text": SHIPPING_TEXT,
            "url": BASE + "/shipping",
        },
        "returns": {"days": RETURN_DAYS, "text": RETURN_TEXT, "url": BASE + "/shipping"},
        "ordering": {
            "cartUrlFormat": BASE + "/cart/?items={sku}:{qty},{sku}:{qty}",
            "cartUrlNote": "이 주소를 열면 장바구니를 이 구성으로 바꿔 담습니다 (원래 담긴 것은 비움). 수량은 구성마다 1~20.",
            "reorderUrl": BASE + "/cart/?reorder=last",
            "reorderNote": "로그인한 회원이 열면 가장 최근 결제한 주문과 같은 구성을 장바구니에 담습니다.",
            "checkoutUrl": BASE + "/checkout/",
            "guestCheckout": True,
            "adultVerification": "만 19세 이상 확인을 위해 휴대폰 본인인증을 합니다. 본인인증을 하셔야 발송됩니다. 회원은 1년에 한 번, 비회원은 주문마다 합니다.",
            "humanSteps": ["로그인 또는 회원가입과 약관 동의", "휴대폰 본인인증 (만 19세 이상 확인)", "결제창에서 결제 승인"],
            "agentSteps": ["상품과 가격 확인 (이 파일)", "cartUrl 로 장바구니 담기", "주문서에 받는 분 이름, 연락처, 주소 입력", "결제 직전에 사람에게 넘기기"],
            "stockUrl": BASE + "/api/orders/stock",
            "orderLookupUrl": BASE + "/order/lookup/",
            "guide": BASE + "/ai-shopping",
            "api": None,
            "apiNote": "주문용 공개 API나 MCP 서버는 아직 없습니다. 주문은 웹사이트 화면에서만 받습니다.",
        },
    }


def write_catalog_module():
    data = json.dumps(catalog(), ensure_ascii=False, indent=1)
    js = ("// tools/build_product_data.py 가 만든다. 직접 고치지 말 것 (가격은 assets/js/shop.js LATZ_PACKS)\n"
          f"export const CATALOG = {data};\n")
    (ROOT / "api/_lib/catalog.js").write_text(js)


def merchant_feed():
    items = []
    for x in sorted(PACKS, key=lambda x: x["n"]):
        n = x["n"]
        items.append(f"""  <item>
   <g:id>LATZ-355-{n}</g:id>
   <g:item_group_id>LATZ-355</g:item_group_id>
   <title>{escape(f"라츠 LATZ 대체알코올 맥주 355ml {x['name']} {n}캔")}</title>
   <description>{escape(DESC)}</description>
   <link>{BASE}/shop/latz/?n={n}</link>
   <g:image_link>{img(x)}</g:image_link>
   <g:availability>in_stock</g:availability>
   <g:condition>new</g:condition>
   <g:price>{x['price']} KRW</g:price>
   <g:brand>LATZ</g:brand>
   <g:mpn>{sku(x)}</g:mpn>
   <g:identifier_exists>no</g:identifier_exists>
   <g:multipack>{n}</g:multipack>
   <g:product_type>{escape('식품 > 음료 > 논알콜 맥주')}</g:product_type>
   <g:age_group>adult</g:age_group>
   <g:shipping><g:country>KR</g:country><g:price>{x['ship']} KRW</g:price></g:shipping>
   <g:min_handling_time>{HANDLING_DAYS[0]}</g:min_handling_time>
   <g:max_handling_time>{HANDLING_DAYS[1]}</g:max_handling_time>
  </item>""")
    xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<!-- tools/build_product_data.py 가 만든다. Merchant Center 피드 주소: {BASE}/feeds/google-merchant.xml
     g:id(LATZ-355-캔 수)는 Merchant Center 에 이미 올린 이름이라 그대로 둔다. 사이트/DB 의 sku 는 g:mpn -->
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
 <channel>
  <title>라츠 LATZ</title>
  <link>{BASE}/</link>
  <description>라츠 대체알코올 맥주 상품 피드</description>
{chr(10).join(items)}
 </channel>
</rss>
"""
    (ROOT / "feeds").mkdir(exist_ok=True)
    (ROOT / "feeds/google-merchant.xml").write_text(xml)


def main():
    patch_product_page()
    merchant_feed()
    write_catalog_module()
    print("shop/latz/index.html (JSON-LD), feeds/google-merchant.xml, api/_lib/catalog.js")


if __name__ == "__main__":
    main()
