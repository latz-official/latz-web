-- 재고 수량은 10개 미만일 때만 공개 (대표 결정 261206). 끝나면 rollback
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

update public.inventory_items set on_hand = 7200, reserved = 0 where code = 'latz-can';
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*)::int from public.product_availability() where available is not null and sku <> 'latz-48'), 0, '7,200캔: 월 한정 아닌 상품 수량 숨김');
-- 370: 월 한정 상품(6+2박스, 월 10개)은 이번 달 남은 수를 10 이상이어도 보임
select is((select available from public.product_availability() where sku = 'latz-48'), 10, '7,200캔: 6+2박스는 월 한정 남은 수 10 보임 (370)');
select is((select count(*)::int from public.product_availability() where sold_out), 0, '7,200캔: 품절 없음');
reset role;

-- 54캔: 6캔 9세트(보임) · 12캔 4세트(보임) · 24캔 2세트(보임)
update public.inventory_items set on_hand = 54 where code = 'latz-can';
select is((select available from public.product_availability() where sku = 'latz-6'), 9, '6캔 9세트 남음: 보임');
select is((select available from public.product_availability() where sku = 'latz-24'), 2, '24캔 2세트 남음: 보임');
-- 60캔: 6캔 10세트(숨김) · 12캔 5세트(보임)
update public.inventory_items set on_hand = 60 where code = 'latz-can';
select is((select available from public.product_availability() where sku = 'latz-6'), null, '6캔 10세트 남음: 숨김');
select is((select available from public.product_availability() where sku = 'latz-12'), 5, '12캔 5세트 남음: 보임');
-- 20캔: 24캔 품절, 12캔 1세트
update public.inventory_items set on_hand = 20 where code = 'latz-can';
select is((select (available, sold_out)::text from public.product_availability() where sku = 'latz-24'), '(0,t)', '24캔 품절');
select is((select (available, sold_out)::text from public.product_availability() where sku = 'latz-12'), '(1,f)', '12캔 1세트');

select * from finish();
rollback;
