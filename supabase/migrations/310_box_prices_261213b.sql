-- 261213 대표 가격 수정 (Unit economics.gsheet Store 탭 + 대표 결정: 2박스는 70,800 그대로)
--   3+1박스 (24캔) 108,000 → 106,000  (1박스 3개 106,200보다 200원 낮음 → "3박스 값에 4박스" 표시 가능.
--                                       1박스 가격을 내리면 이 문구가 거짓이 되니 함께 확인할 것)
--   6+2박스 (48캔) 204,000 → 192,800  (전용 쿠폰 20,000 → 172,800 = 캔당 3,600)
--   1박스 35,400 + 배송비 3,000, 2박스 70,800 은 그대로.
-- 사이트 assets/js/shop.js LATZ_PACKS 와 반드시 같은 값. 가격 변경 이력은 products_price_log_upd 트리거가 남긴다.
update public.products set price = 106000 where sku = 'latz-24';
update public.products set price = 192800 where sku = 'latz-48';
