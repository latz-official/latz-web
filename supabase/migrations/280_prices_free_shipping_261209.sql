-- 261209 대표 확정: 판매가와 전 상품 무료배송 (사이트 assets/js/shop.js LATZ_PACKS 와 같은 값).
-- 결제 금액은 DB products·shipping_policy 로 계산되므로 사이트 표시가와 반드시 같아야 한다.
-- 정상가(list_price) = 캔당 6,500원 × 캔 수 (250 과 같음, 바꾸지 않음).
-- latz-48 은 판매 중지(is_active=false, 카카오톡 구매 문의) 그대로.
-- 무료배송: base_fee 0, free_min_cans 0 → quote 의 shippingFee 항상 0, 장바구니의 "N캔 더 담으면 무료배송" 막대는 숨김.
-- 가격 변경 이력은 products_price_log_upd 트리거가 product_price_history 에 남긴다.

update public.products set price = 38400,  updated_at = now() where sku = 'latz-6';
update public.products set price = 64800,  updated_at = now() where sku = 'latz-12';
update public.products set price = 109000, updated_at = now() where sku = 'latz-24';
update public.products set price = 208000, updated_at = now() where sku = 'latz-48';
update public.shipping_policy set base_fee = 0, free_min_cans = 0, updated_at = now() where id = 1;
