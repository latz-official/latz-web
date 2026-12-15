-- ============================================================================
-- 261215 대표 결정: 회원가입하면 가입 쿠폰 3장(270)과 함께 상시 쿠폰 2,000원을 1장 더 발급 → 가입 쿠폰 4장
--   2,000원 / 최소 구매 금액 없음 / 첫 주문 제한 없음(상시) / 가입 후 30일 / 1인 1장(coupon_issues unique)
--   다른 쿠폰과 함께 못 씀: 주문 한 건에 쿠폰 한 장(orders.coupon_issue_id 한 칸)이라 그대로 충족
--   발급은 complete_signup(270)이 trigger 'signup' 이고 켜진 쿠폰을 모두 발급하므로 이 줄만 넣으면 된다
--   이미 가입한 회원에게는 발급하지 않는다 (새 가입자만, 261215 확인)
-- ============================================================================
insert into public.coupons (code, name, kind, value, max_discount, min_subtotal, applies_to_skus, trigger,
                            first_order_only, valid_days, restore_on_cancel, is_active) values
  ('SIGNUP_2000', '가입 쿠폰 2,000원 (금액 제한 없음)', 'fixed', 2000, null, 0, null, 'signup', false, 30, true, true)
on conflict (code) do update set
  name = excluded.name, kind = excluded.kind, value = excluded.value, max_discount = excluded.max_discount,
  min_subtotal = excluded.min_subtotal, applies_to_skus = excluded.applies_to_skus, trigger = excluded.trigger,
  first_order_only = excluded.first_order_only, valid_days = excluded.valid_days,
  restore_on_cancel = excluded.restore_on_cancel, is_active = excluded.is_active;
