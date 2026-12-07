/* 261205 샵 시연본 상품 데이터.
   6·12·24캔 가격·배송비는 사이트 반영값(결정사항 4절). 48캔 가격과 아이스박스 사은품은 시연값.
   정상가 = 캔당 6,500원 × 캔 수 (261207 대표 결정). 값을 바꿀 땐 이 표만 고친다. */
var LATZ_PACKS = [
  { n: 6,  price: 33000,  list: 39000,  ship: 3000, img: 'shop2-p6', tag: '' },
  { n: 12, price: 59800,  list: 78000,  ship: 0,    img: 'shop2-p12', tag: '무료배송' },
  { n: 24, price: 99000,  list: 156000, ship: 0,    img: 'shop2-p24', tag: 'BEST' },
  // 261207 대표: 48캔 세트(맥주잔 + 맥주 가방). 179,000원은 예전 시연값, 대표 확정 전.
  // ask: true = 아직 DB 판매 중지라 구매 버튼 대신 카카오톡 구매 문의. 판매 열 때 ask 를 지운다
  // 실제로 팔려면 DB products 의 latz-48 가격·is_active 를 이 값과 맞춰야 장바구니·결제가 됨
  { n: 48, price: 179000, list: 312000, ship: 0,    img: 'shop2-p48', tag: 'SET', gift: '맥주잔 + 맥주 가방', ask: true }
];
function won(v) { return v.toLocaleString('ko-KR') + '원'; }
function pct(p) { return Math.round((1 - p.price / p.list) * 100); }
// 할인 비교 기준을 꼭 같이 보인다: list 는 캔당 6,500원 × 캔 수 (261207 대표). 표시광고법상 이 값에 판 실적 근거가 있어야 함
var LATZ_LIST_PER_CAN = 6500;
function basis(p) { return '캔당 6,500원 정상가 대비'; }
function perCan(p) { return Math.round(p.price / p.n); }
