// tools/build_product_data.py 가 만든다. 직접 고치지 말 것 (가격은 assets/js/shop.js LATZ_PACKS)
export const CATALOG = {
 "name": "라츠 LATZ 상품 목록",
 "updated": "2026-12-17",
 "seller": {
  "name": "주식회사 프로그레스",
  "url": "https://latz.co.kr/",
  "phone": "070-8098-1664",
  "email": "contact@lagerchill.com"
 },
 "currency": "KRW",
 "pricesIncludeVat": true,
 "product": {
  "name": "라츠(LATZ) 대체알코올 맥주 355ml",
  "url": "https://latz.co.kr/shop/latz/",
  "description": "세븐브로이가 양조하고 포항공대 연구진과 원료 배합을 연구한 대체알코올 맥주. 알코올 1% 미만 함유, 355ml 캔, 한 캔 32kcal, 당류 1g. 만 19세 이상 성인용.",
  "volumeMl": 355,
  "alcohol": "1% 미만 함유 (비알코올, 성인용)",
  "alcoholMeasured": "0.35% (세븐브로이 측정값)",
  "kcalPerCan": 32,
  "sugarGPerCan": 1,
  "minAge": 19,
  "info": "https://latz.co.kr/product"
 },
 "offers": [
  {
   "sku": "latz-6",
   "name": "1박스 (6캔)",
   "cans": 6,
   "price": 35400,
   "pricePerCan": 5900,
   "shippingFee": 3000,
   "deal": null,
   "monthlyLimit": null,
   "availability": "InStock",
   "productUrl": "https://latz.co.kr/shop/latz/?n=6",
   "cartUrl": "https://latz.co.kr/cart/?items=latz-6:1&from=agent",
   "image": "https://latz.co.kr/assets/img/gen/shop2-p6-1200.webp"
  },
  {
   "sku": "latz-12",
   "name": "2박스 (12캔)",
   "cans": 12,
   "price": 69800,
   "pricePerCan": 5817,
   "shippingFee": 0,
   "deal": null,
   "monthlyLimit": null,
   "availability": "InStock",
   "productUrl": "https://latz.co.kr/shop/latz/?n=12",
   "cartUrl": "https://latz.co.kr/cart/?items=latz-12:1&from=agent",
   "image": "https://latz.co.kr/assets/img/gen/shop2-p12-1200.webp"
  },
  {
   "sku": "latz-24",
   "name": "3+1박스 (24캔)",
   "cans": 24,
   "price": 106000,
   "pricePerCan": 4417,
   "shippingFee": 0,
   "deal": "3박스 값에 4박스",
   "monthlyLimit": null,
   "availability": "InStock",
   "productUrl": "https://latz.co.kr/shop/latz/?n=24",
   "cartUrl": "https://latz.co.kr/cart/?items=latz-24:1&from=agent",
   "image": "https://latz.co.kr/assets/img/gen/shop2-p24-1200.webp"
  },
  {
   "sku": "latz-48",
   "name": "6+2박스 (48캔)",
   "cans": 48,
   "price": 192800,
   "pricePerCan": 4017,
   "shippingFee": 0,
   "deal": "6박스 값보다 싸게 8박스",
   "monthlyLimit": 10,
   "availability": "LimitedAvailability",
   "productUrl": "https://latz.co.kr/shop/latz/?n=48",
   "cartUrl": "https://latz.co.kr/cart/?items=latz-48:1&from=agent",
   "image": "https://latz.co.kr/assets/img/gen/shop2-p48-1200.webp"
  }
 ],
 "shipping": {
  "country": "KR",
  "freeShippingMinSubtotal": 50000,
  "freeShippingMinCans": 12,
  "baseFee": 3000,
  "remoteAreaFee": 0,
  "handlingDays": [
   1,
   3
  ],
  "transitDays": [
   1,
   2
  ],
  "carrier": "우체국택배",
  "text": "5만 원 이상 주문하면 무료배송, 그보다 적으면 배송비 3,000원. 제주/도서산간 추가 배송비 없음. 결제 확인 후 1~3영업일(주말/공휴일 제외) 안에 우체국택배로 출고, 출고 후 보통 1~2일 안에 도착.",
  "url": "https://latz.co.kr/shipping"
 },
 "returns": {
  "days": 7,
  "text": "단순 변심은 받은 날부터 7일 이내(마시는 등 사용한 상품 제외, 왕복 배송비 6,000원 고객 부담). 상품 문제/오배송은 받은 날부터 3개월 이내 또는 문제를 안 날부터 30일 이내, 배송비 회사 부담.",
  "url": "https://latz.co.kr/shipping"
 },
 "ordering": {
  "cartUrlFormat": "https://latz.co.kr/cart/?items={sku}:{qty},{sku}:{qty}",
  "cartUrlNote": "이 주소를 열면 장바구니를 이 구성으로 바꿔 담습니다 (원래 담긴 것은 비움). 수량은 구성마다 1~20.",
  "reorderUrl": "https://latz.co.kr/cart/?reorder=last",
  "reorderNote": "로그인한 회원이 열면 가장 최근 결제한 주문과 같은 구성을 장바구니에 담습니다.",
  "checkoutUrl": "https://latz.co.kr/checkout/",
  "guestCheckout": true,
  "adultVerification": "만 19세 이상 확인을 위해 결제 직전에 휴대폰 본인인증을 합니다. 회원은 1년에 한 번, 비회원은 주문마다 합니다.",
  "humanSteps": [
   "로그인 또는 회원가입과 약관 동의",
   "휴대폰 본인인증 (만 19세 이상 확인)",
   "결제창에서 결제 승인"
  ],
  "agentSteps": [
   "상품과 가격 확인 (이 파일)",
   "cartUrl 로 장바구니 담기",
   "주문서에 받는 분 이름, 연락처, 주소 입력",
   "결제 직전에 사람에게 넘기기"
  ],
  "stockUrl": "https://latz.co.kr/api/orders/stock",
  "orderLookupUrl": "https://latz.co.kr/order/lookup/",
  "guide": "https://latz.co.kr/ai-shopping",
  "api": null,
  "apiNote": "주문용 공개 API나 MCP 서버는 아직 없습니다. 주문은 웹사이트 화면에서만 받습니다."
 }
};
