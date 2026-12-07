/* 261205 샵 시연본 상품 데이터.
   6·12·24캔 가격·배송비는 사이트 반영값(결정사항 4절). 48캔 가격과 아이스박스 사은품은 시연값.
   정상가 = 캔당 6,500원 × 캔 수 (261207 대표 결정). 값을 바꿀 땐 이 표만 고친다. */
var LATZ_PACKS = [
  { n: 6,  price: 33000,  list: 39000,  ship: 3000, img: 'pack-6',  tag: '' },
  { n: 12, price: 59800,  list: 78000,  ship: 0,    img: 'pack-12', tag: '무료배송' },
  { n: 24, price: 96000,  list: 156000, ship: 0,    img: 'pack-24', tag: 'BEST' },
  // 48캔(179,000원·아이스박스 사은품)은 대표님 확정 전이고 DB 에서도 판매 중지(is_active=false)라 숨김.
  // 팔 때: 아래 줄 주석을 풀고 DB products 의 latz-48 을 is_active=true 로 (가격이 DB 와 같아야 함)
  // { n: 48, price: 179000, list: 312000, ship: 0,    img: 'pack-24', tag: 'GIFT', gift: '라츠 아이스박스' }
];
function won(v) { return v.toLocaleString('ko-KR') + '원'; }
function pct(p) { return Math.round((1 - p.price / p.list) * 100); }
// 할인 비교 기준을 꼭 같이 보인다: list 는 캔당 6,500원 × 캔 수 (261207 대표). 표시광고법상 이 값에 판 실적 근거가 있어야 함
var LATZ_LIST_PER_CAN = 6500;
function basis(p) { return '캔당 6,500원 정상가 대비'; }
function perCan(p) { return Math.round(p.price / p.n); }
