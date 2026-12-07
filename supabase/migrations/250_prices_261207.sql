-- 261207 대표 확정 가격을 DB 에 맞춘다 (사이트 assets/js/shop.js LATZ_PACKS 와 같은 값).
-- 결제 금액은 DB products 로 계산되므로 사이트 표시가와 반드시 같아야 한다.
-- 정상가(list_price) = 캔당 6,500원 × 캔 수.
-- latz-48 은 가격과 사은품만 맞추고 판매 중지(is_active=false) 그대로 둔다.
-- 판매를 열 때: 여기서 is_active=true 로 바꾸는 마이그레이션을 따로 만들고 shop.js 48 항목의 ask: true 를 지운다.
-- 가격 변경 이력은 products_price_log_upd 트리거가 product_price_history 에 남긴다.

update public.products set list_price = 39000,                  updated_at = now() where sku = 'latz-6';
update public.products set list_price = 78000,                  updated_at = now() where sku = 'latz-12';
update public.products set price = 99000,  list_price = 156000, updated_at = now() where sku = 'latz-24';
update public.products set price = 189000, list_price = 312000, gift = '맥주잔 + 맥주 가방',
                           updated_at = now() where sku = 'latz-48';
