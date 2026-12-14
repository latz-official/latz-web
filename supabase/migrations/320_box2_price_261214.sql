-- 261214 대표 가격 수정: 2박스(12캔) 70,800 → 69,800. 나머지 박스는 그대로.
-- 사이트 assets/js/shop.js LATZ_PACKS 와 반드시 같은 값. 가격 변경 이력은 products_price_log_upd 트리거가 남긴다.
update public.products set price = 69800 where sku = 'latz-12';
