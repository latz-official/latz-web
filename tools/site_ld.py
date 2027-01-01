"""사이트 전체가 같이 쓰는 기계용 정보 (261217 에이전트 커머스).

AI 에이전트/검색엔진이 읽는 회사(Organization), 사이트(WebSite), 상품(Product) 정보와 미리보기 태그(og, twitter)를
여기 한 곳에서 만든다. build_pages.py(안내 페이지), build_product_data.py(홈, 샵, 상품 상세)가 가져다 쓴다.
- 회사는 @id https://latz.co.kr/#organization 하나, 상품은 @id https://latz.co.kr/shop/latz/#product 하나
- 사실 표기는 docs/facts-261217.md (copy-facts 세션) 를 따른다: 알코올은 '1% 미만 함유'만, 숙취/건강/다이어트 효과 표현 없음
- sameAs 는 사이트와 Workspace 에서 확인된 공식 주소만 (유튜브/틱톡 주소는 확인되지 않아 뺐다)
"""
import html

BASE = "https://latz.co.kr"
ORG_ID = BASE + "/#organization"
BRAND_ID = BASE + "/#brand"
SITE_ID = BASE + "/#website"
PRODUCT_ID = BASE + "/shop/latz/#product"
LOGO = BASE + "/assets/logo/latz-black.svg"
OG_IMAGE = BASE + "/assets/img/og/og-latz-1200x630.jpg"       # hero-ivory-1920 을 1200x630 으로 자름
OG_IMAGE_SHOP = BASE + "/assets/img/og/og-shop-1200x630.jpg"  # shop2-p24-1200 을 1200x630 으로 자름

SAME_AS = [
    "https://www.instagram.com/latz_official/",   # 사이트 머리/바닥
    "https://pf.kakao.com/_VCIxnX",               # 카카오톡 채널 (사이트 바닥)
]

BRAND = {
    "@type": "Brand",
    "@id": BRAND_ID,
    "name": "LATZ",
    "alternateName": "라츠",
    "url": BASE + "/",
}

ORG = {
    "@type": "Organization",
    "@id": ORG_ID,
    "name": "주식회사 프로그레스",
    "legalName": "주식회사 프로그레스",
    "alternateName": ["LATZ", "라츠", "Progress Inc.", "주식회사 논알콜앤칠"],
    "url": BASE + "/",
    "logo": {"@type": "ImageObject", "url": LOGO},
    "email": "contact@latz.co.kr",
    "telephone": "+82-70-8098-1664",
    "foundingDate": "2026-06-17",
    "founder": {"@type": "Person", "name": "안영준"},
    "brand": {"@id": BRAND_ID},
    "address": {"@type": "PostalAddress", "addressCountry": "KR", "addressRegion": "경상북도", "addressLocality": "포항시 남구",
                "streetAddress": "중앙로 154, 16층 월드비즈타운 1607-16호"},
    "contactPoint": [
        {"@type": "ContactPoint", "contactType": "customer service", "email": "contact@latz.co.kr",
         "telephone": "+82-70-8098-1664", "availableLanguage": "ko", "url": "https://pf.kakao.com/_VCIxnX/chat"},
    ],
    "sameAs": SAME_AS,
}

WEBSITE = {"@type": "WebSite", "@id": SITE_ID, "name": "라츠", "alternateName": ["LATZ", "라츠 LATZ"], "url": BASE + "/", "inLanguage": "ko", "publisher": {"@id": ORG_ID}}

ORG_REF = {"@id": ORG_ID}


def breadcrumb(items):
    """items: [(이름, 주소)] 홈 다음부터"""
    allx = [("홈", BASE + "/")] + list(items)
    return {"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": n, "item": u} for i, (n, u) in enumerate(allx)]}


def og_tags(title, desc, url, image=OG_IMAGE, kind="website", alt="라츠 LATZ 대체알코올 맥주 355ml 캔과 맥주잔"):
    e = lambda s: html.escape(s, quote=True)
    return (f'<meta property="og:type" content="{kind}">\n'
            f'<meta property="og:site_name" content="라츠">\n'
            f'<meta property="og:locale" content="ko_KR">\n'
            f'<meta property="og:title" content="{e(title)}">\n'
            f'<meta property="og:description" content="{e(desc)}">\n'
            f'<meta property="og:url" content="{url}">\n'
            f'<meta property="og:image" content="{image}">\n'
            f'<meta property="og:image:width" content="1200">\n'
            f'<meta property="og:image:height" content="630">\n'
            f'<meta property="og:image:alt" content="{e(alt)}">\n'
            f'<meta name="twitter:card" content="summary_large_image">')
