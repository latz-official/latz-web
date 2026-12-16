/* 261205 샵 시연본 상품 데이터.
   261213 대표 확정 (Unit economics.gsheet Store 탭 대표 입력값):
   EVENT 3+1박스 106,000 / 6+2박스 192,800 (월 10개 한정). 310_box_prices_261213b.sql
   261215 대표: 6+2박스 전용 쿠폰 2만원(BOX62_20000)은 가입 때 더는 주지 않으므로 샵에 쿠폰 적용가를 보여 주지 않는다 (350)
   BASIC 1박스 35,400 + 배송비 3,000 / 2박스 69,800 (261214 대표 70,800 → 69,800). 배송비는 5만 원 이상 주문하면 무료 (DB 계산은 12캔 기준, 지금 구성에서는 같음).
   이 배열 순서가 샵·상세 옵션의 순서다 (이벤트 먼저, 그다음 기본).
   정상가 = 캔당 6,500원 × 캔 수 (261207 대표 결정). 값을 바꿀 땐 이 표만 고친다.
   결제 금액은 DB products·shipping_policy 로 계산되므로 DB 도 같은 값으로 맞춰야 한다 (300_box_lineup_261213.sql). */
var LATZ_PACKS = [
  // 106,000원 < 1박스 3개 값(106,200원)이라 "3박스 값에 4박스"가 사실. 1박스 가격을 내리면 문구도 다시 볼 것
  { n: 24, name: '3+1박스', deal: '3박스 값에 4박스', group: 'event', price: 106000, list: 156000, ship: 0, img: 'shop2-p24', tag: 'BEST' },
  // 6+2박스: 판매가 192,800원, 캔당 4,017원. 192,800원 < 1박스 6개 값(212,400원)이라 "6박스 값보다 싸게 8박스"가 사실.
  // DB products.monthly_limit = 10 (한국 시간 매달 1일 초기화).
  // coupon 칸(표시용 쿠폰 적용가)은 261215에 뺌: 전용 쿠폰은 이제 가입 때 주지 않는다 (350)
  { n: 48, name: '6+2박스', deal: '6박스 값보다 싸게 8박스', group: 'event', price: 192800, list: 312000, ship: 0, img: 'shop2-p48', tag: '월 10개 한정', limit: 10 },
  { n: 6,  name: '1박스', deal: '', group: 'basic', price: 35400, list: 39000, ship: 3000, img: 'shop2-p6', tag: '' },
  { n: 12, name: '2박스', deal: '', group: 'basic', price: 69800, list: 78000, ship: 0, img: 'shop2-p12', tag: '' }
];
function won(v) { return v.toLocaleString('ko-KR') + '원'; }
function pct(p) { return Math.round((1 - p.price / p.list) * 100); }
// 할인 비교 기준을 꼭 같이 보인다: list 는 캔당 6,500원 × 캔 수 (261207 대표). 표시광고법상 이 값에 판 실적 근거가 있어야 함
var LATZ_LIST_PER_CAN = 6500;
function basis(p) { return '캔당 6,500원 정상가 대비'; }
function packLabel(p) { return p.name + ' (' + p.n + '캔)'; }
function perCan(p) { return Math.round(p.price / p.n); }
