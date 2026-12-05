-- ============================================================================
-- LATZ 자사몰 회원·결제 첫 DB 구조 (묶음 ⓞ)
-- 바탕: 설계 문서 "261205 LATZ 회원·결제 설계" 2절(데이터 모델)·3절(RLS)·부록 A
-- 반영한 결정(261206): D6 비회원 구매 허용, D16 마케팅 수신 동의는 선택(이메일·카카오톡)
-- 비밀 값 없음. 이후 변경은 묶음별 번호 대역: ⓐ 1xx, ⓑ 2xx, ⓒ 3xx, ⓔ 5xx
--
-- 원칙
--  · 모든 표 RLS 켬. 브라우저(anon/authenticated)에는 표마다 필요한 권한만 명시적으로 줌
--  · 금액·결제 상태·성인 인증·쿠폰 사용은 브라우저가 쓸 수 없음(서버 = service_role 만)
--  · 비회원 주문(user_id 없음)은 브라우저에서 절대 읽을 수 없음 → 서버 함수로만 조회
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. 공통
-- ----------------------------------------------------------------------------
-- 앞으로 이 스키마에 만드는 표·함수·시퀀스가 브라우저에 자동 공개되지 않게 (원격 설정 "API 자동 공개 OFF"와 같은 효과)
alter default privileges for role postgres in schema public revoke all on tables    from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;

create type public.order_status as enum
  ('pending_payment','paid','preparing','shipping','delivered','cancelled','refunded','expired');

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

-- ----------------------------------------------------------------------------
-- 1. 회원 프로필 (가입 시 자동 생성)
-- ----------------------------------------------------------------------------
create table public.profiles (
  user_id               uuid primary key references auth.users(id) on delete cascade,
  display_name          text check (char_length(display_name) <= 40),
  email                 text check (char_length(email) <= 254),
  phone                 text check (phone ~ '^01[0-9]{8,9}$'),
  signup_completed_at   timestamptz,          -- 필수 동의 완료 (서버만)
  age_self_declared_at  timestamptz,          -- "만 19세 이상" 확인 (서버만)
  last_seen_at          timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, email, display_name)
  values (new.id,
          left(new.email, 254),
          nullif(left(coalesce(new.raw_user_meta_data->>'name', new.raw_user_meta_data->>'full_name', ''), 40), ''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, email, phone) on public.profiles to authenticated;   -- 칸 단위
create policy profiles_select_own on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ----------------------------------------------------------------------------
-- 2. 성인 인증 (회원당 1줄, 1년 유효, 재인증 시 덮어씀)
--    주민번호·CI·DI·이름·생년월일·전화는 저장하지 않음
-- ----------------------------------------------------------------------------
create table public.adult_verifications (
  user_id                  uuid primary key references auth.users(id) on delete cascade,
  verified_at              timestamptz not null,
  valid_until              timestamptz not null,
  method                   text not null check (char_length(method) <= 60),
  portone_verification_id  text not null unique,
  created_at               timestamptz not null default now(),
  check (valid_until > verified_at)
);
alter table public.adult_verifications enable row level security;
revoke all on public.adult_verifications from anon, authenticated;
grant select on public.adult_verifications to authenticated;
create policy adult_select_own on public.adult_verifications for select to authenticated
  using (user_id = (select auth.uid()));
-- insert/update 규칙 없음 → 서버만 기록

-- ----------------------------------------------------------------------------
-- 3. 상품·가격·배송비 (결제 금액은 언제나 이 표 기준)
-- ----------------------------------------------------------------------------
create table public.products (
  sku         text primary key check (sku ~ '^[a-z0-9-]{1,40}$'),
  name        text not null check (char_length(name) <= 60),
  cans        int  not null check (cans > 0),
  price       int  not null check (price >= 0),
  list_price  int  not null check (list_price >= price),
  gift        text check (char_length(gift) <= 60),
  is_active   boolean not null default true,
  sort        int  not null default 0,
  updated_at  timestamptz not null default now()
);
create table public.product_price_history (
  id          bigint generated always as identity primary key,
  sku         text not null references public.products(sku),
  price       int  not null,
  list_price  int  not null,
  valid_from  timestamptz not null default now(),
  changed_by  uuid
);
create or replace function public.log_price_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.price <> old.price or new.list_price <> old.list_price then
    insert into public.product_price_history (sku, price, list_price) values (new.sku, new.price, new.list_price);
  end if;
  new.updated_at = now();
  return new;
end $$;
-- 이력 줄이 products 의 FK 를 참조하므로 INSERT 는 AFTER, 가격 변경은 BEFORE 에서 updated_at 갱신
create trigger products_price_log_ins after insert on public.products
  for each row execute function public.log_price_change();
create trigger products_price_log_upd before update on public.products
  for each row execute function public.log_price_change();

create table public.shipping_policy (
  id               int primary key default 1 check (id = 1),
  base_fee         int not null default 3000 check (base_fee >= 0),
  free_min_cans    int not null default 12 check (free_min_cans >= 0),
  remote_area_fee  int check (remote_area_fee >= 0),
  updated_at       timestamptz not null default now()
);

alter table public.products enable row level security;
alter table public.product_price_history enable row level security;
alter table public.shipping_policy enable row level security;
revoke all on public.products, public.product_price_history, public.shipping_policy from anon, authenticated;
grant select on public.products, public.shipping_policy to anon, authenticated;
create policy products_read_active on public.products for select to anon, authenticated using (is_active);
create policy shipping_read on public.shipping_policy for select to anon, authenticated using (true);

-- 초기 데이터 (assets/js/shop.js LATZ_PACKS 와 같은 값). 48캔은 D9 확정 전이라 판매 안 함
insert into public.products (sku, name, cans, price, list_price, gift, is_active, sort) values
  ('latz-6',  '라츠 6캔',   6,  33000,  33000, null, true, 1),
  ('latz-12', '라츠 12캔', 12,  59800,  66000, null, true, 2),
  ('latz-24', '라츠 24캔', 24,  96000, 132000, null, true, 3),
  ('latz-48', '라츠 48캔', 48, 179000, 264000, '라츠 아이스박스', false, 4);
insert into public.shipping_policy (id) values (1);   -- 총 12캔 이상 무료, 미만 3,000원 (D8 초안)

-- ----------------------------------------------------------------------------
-- 4. 장바구니·저장 배송지 (회원 본인만 읽기·쓰기. 비회원 장바구니는 브라우저 localStorage)
-- ----------------------------------------------------------------------------
create table public.cart_items (
  user_id     uuid not null references auth.users(id) on delete cascade,
  sku         text not null references public.products(sku),
  qty         int  not null check (qty between 1 and 20),
  updated_at  timestamptz not null default now(),
  primary key (user_id, sku)
);
create trigger cart_items_touch before update on public.cart_items
  for each row execute function public.touch_updated_at();

create table public.addresses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  label       text check (char_length(label) <= 20),
  recipient   text not null check (char_length(recipient) between 1 and 40),
  phone       text not null check (phone ~ '^0[0-9]{8,10}$'),
  postcode    text not null check (postcode ~ '^[0-9]{5}$'),
  address1    text not null check (char_length(address1) between 1 and 200),
  address2    text check (char_length(address2) <= 200),
  memo        text check (char_length(memo) <= 100),
  is_default  boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index addresses_one_default on public.addresses (user_id) where is_default;
create index addresses_user on public.addresses (user_id);
create trigger addresses_touch before update on public.addresses
  for each row execute function public.touch_updated_at();

-- 회원당 배송지 5개까지
create or replace function public.addresses_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.addresses where user_id = new.user_id) >= 5 then
    raise exception 'address_limit' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger addresses_limit before insert on public.addresses
  for each row execute function public.addresses_limit();

alter table public.cart_items enable row level security;
alter table public.addresses enable row level security;
revoke all on public.cart_items, public.addresses from anon, authenticated;
grant select, insert, update, delete on public.cart_items to authenticated;
grant select, delete on public.addresses to authenticated;
grant insert (label, recipient, phone, postcode, address1, address2, memo, is_default) on public.addresses to authenticated;
grant update (label, recipient, phone, postcode, address1, address2, memo, is_default) on public.addresses to authenticated;
create policy cart_own on public.cart_items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy addresses_own on public.addresses for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- addresses.user_id 는 브라우저가 넣지 않음 → 기본값으로 로그인 회원
alter table public.addresses alter column user_id set default auth.uid();
alter table public.cart_items alter column user_id set default auth.uid();

-- ----------------------------------------------------------------------------
-- 5. 쿠폰 (회원 전용. 시연 문구 쿠폰은 실제 값이 정해질 때까지 is_active=false)
-- ----------------------------------------------------------------------------
create table public.coupons (
  id                 uuid primary key default gen_random_uuid(),
  code               text not null unique check (code ~ '^[A-Z0-9_]{2,40}$'),
  name               text not null check (char_length(name) <= 60),
  kind               text not null check (kind in ('fixed','percent')),
  value              int  not null check (value > 0),
  max_discount       int  check (max_discount > 0),
  min_subtotal       int  not null default 0 check (min_subtotal >= 0),
  applies_to_skus    text[],
  trigger            text not null check (trigger in ('signup','first_order','manual')),
  first_order_only   boolean not null default false,
  valid_days         int check (valid_days > 0),
  starts_at          timestamptz,
  ends_at            timestamptz,
  total_limit        int check (total_limit > 0),
  restore_on_cancel  boolean not null default true,
  is_active          boolean not null default false,
  created_at         timestamptz not null default now(),
  check (kind <> 'percent' or value <= 100)
);
create table public.coupon_issues (
  id                 uuid primary key default gen_random_uuid(),
  coupon_id          uuid not null references public.coupons(id),
  user_id            uuid not null references auth.users(id) on delete cascade,
  issued_at          timestamptz not null default now(),
  expires_at         timestamptz not null,
  status             text not null default 'available'
                     check (status in ('available','reserved','used','expired','revoked')),
  reserved_order_id  uuid,           -- orders 생성 뒤 FK 추가
  reserved_until     timestamptz,
  unique (coupon_id, user_id)        -- 같은 쿠폰 1인 1회
);
create index coupon_issues_user on public.coupon_issues (user_id, status);

-- 시연 문구 쿠폰 (D1·D2 추천안 값, 꺼둠)
insert into public.coupons (code, name, kind, value, max_discount, min_subtotal, applies_to_skus, trigger, first_order_only, valid_days, restore_on_cancel, is_active) values
  ('SIGNUP',      '회원가입 5,000원 쿠폰', 'fixed',   5000, null,  33000, null, 'signup',      false, 30, true, false),
  ('FIRST_ORDER', '첫 주문 10% 할인',      'percent',   10, 10000,     0, null, 'first_order', true,  30, true, false);

alter table public.coupons enable row level security;
alter table public.coupon_issues enable row level security;
revoke all on public.coupons, public.coupon_issues from anon, authenticated;
grant select on public.coupons, public.coupon_issues to authenticated;
create policy coupon_issues_own on public.coupon_issues for select to authenticated
  using (user_id = (select auth.uid()));
-- 쿠폰 정의: 켜진 것 + 내가 발급받은 것만 (꺼둔 시연 쿠폰 조건이 미리 보이지 않게)
create policy coupons_read on public.coupons for select to authenticated
  using (is_active or exists (select 1 from public.coupon_issues ci
                              where ci.coupon_id = coupons.id and ci.user_id = (select auth.uid())));

-- ----------------------------------------------------------------------------
-- 6. 주문·주문 상품·이력 (회원 주문 + 비회원 주문, D6)
-- ----------------------------------------------------------------------------
create sequence public.order_no_seq;

create table public.orders (
  id                        uuid primary key default gen_random_uuid(),
  order_no                  text not null unique default
    ('L' || to_char(now() at time zone 'Asia/Seoul', 'YYMMDD') || '-' || lpad(nextval('public.order_no_seq')::text, 5, '0')),
  -- 구매자 구분: member = 회원(탈퇴하면 user_id 만 NULL, buyer_type 은 그대로), guest = 비회원
  buyer_type                text not null default 'member' check (buyer_type in ('member','guest')),
  user_id                   uuid references auth.users(id) on delete set null,
  -- 비회원 주문 조회용: 완료 화면·주문 메일의 조회 링크 토큰의 해시(원문은 저장 안 함).
  -- 조회는 서버 함수가 (주문번호 + 주문자 휴대전화) 또는 (토큰)으로만. 브라우저 직접 조회 불가
  guest_access_token_hash   text unique,
  status                    public.order_status not null default 'pending_payment',
  subtotal                  int not null check (subtotal >= 0),
  discount                  int not null default 0 check (discount >= 0),
  shipping_fee              int not null check (shipping_fee >= 0),
  total                     int not null check (total > 0),
  refunded_amount           int not null default 0 check (refunded_amount between 0 and total),
  coupon_issue_id           uuid references public.coupon_issues(id) on delete set null,
  orderer_name              text not null check (char_length(orderer_name) between 1 and 40),
  orderer_phone             text not null check (orderer_phone ~ '^01[0-9]{8,9}$'),
  orderer_email             text check (char_length(orderer_email) <= 254),
  recipient_name            text not null check (char_length(recipient_name) between 1 and 40),
  recipient_phone           text not null check (recipient_phone ~ '^0[0-9]{8,10}$'),
  postcode                  text not null check (postcode ~ '^[0-9]{5}$'),
  address1                  text not null check (char_length(address1) between 1 and 200),
  address2                  text check (char_length(address2) <= 200),
  delivery_memo             text check (char_length(delivery_memo) <= 100),
  -- 성인 확인 근거: 회원은 주문 시점 유효했던 인증, 비회원은 이 주문을 위해 받은 인증
  adult_verified_at         timestamptz not null,
  adult_verification_id     text not null check (char_length(adult_verification_id) <= 100),  -- 포트원 본인인증 ID (분쟁 시 재조회용)
  purchase_terms_agreed_at  timestamptz not null,
  purchase_terms_version    text not null check (char_length(purchase_terms_version) <= 40),
  idempotency_key           text unique check (char_length(idempotency_key) <= 80),
  courier                   text check (char_length(courier) <= 40),
  tracking_no               text check (char_length(tracking_no) <= 40),
  shipped_at                timestamptz,
  delivered_at              timestamptz,
  paid_at                   timestamptz,
  cancelled_at              timestamptz,
  cancel_reason             text check (char_length(cancel_reason) <= 200),
  expires_at                timestamptz not null,
  retained_reason           text,
  retain_until              date,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  check (total = subtotal - discount + shipping_fee),
  check (buyer_type = 'member' or user_id is null),                          -- 비회원 주문에는 회원 ID 없음
  check (buyer_type = 'member' or coupon_issue_id is null),                  -- 쿠폰은 회원만
  check (buyer_type = 'guest'  or guest_access_token_hash is null),
  check (buyer_type = 'guest'  or user_id is not null or retained_reason is not null) -- 회원 주문의 user_id 가 비는 건 탈퇴 보존뿐
);
create index orders_user on public.orders (user_id, created_at desc) where user_id is not null;
create index orders_status on public.orders (status, created_at desc);
create index orders_guest_lookup on public.orders (order_no, orderer_phone) where buyer_type = 'guest';
create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();

-- 회원 계정이 지워질 때(on delete set null) 위 마지막 check 에 걸리지 않게, 지우기 직전에 보존 표시
create or replace function public.mark_orders_retained_on_user_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.orders
     set retained_reason = coalesce(retained_reason, 'ecommerce_law')
   where user_id = old.id;
  return old;
end $$;
create trigger before_auth_user_deleted before delete on auth.users
  for each row execute function public.mark_orders_retained_on_user_delete();

alter table public.coupon_issues
  add constraint coupon_issues_reserved_order_fk
  foreign key (reserved_order_id) references public.orders(id) on delete set null;

create table public.order_items (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders(id) on delete cascade,
  sku         text not null,
  name        text not null,
  cans        int  not null,
  unit_price  int  not null check (unit_price >= 0),
  list_price  int  not null,
  qty         int  not null check (qty between 1 and 20),
  line_total  int  not null,
  gift        text,
  check (line_total = unit_price * qty)
);
create index order_items_order on public.order_items (order_id);

create table public.order_events (
  id           bigint generated always as identity primary key,
  order_id     uuid not null references public.orders(id) on delete cascade,
  from_status  public.order_status,
  to_status    public.order_status not null,
  actor        text not null check (actor ~ '^(system|customer|guest|admin:[0-9a-f-]{36})$'),
  note         text check (char_length(note) <= 200),
  created_at   timestamptz not null default now()
);
create index order_events_order on public.order_events (order_id, created_at);

alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;
revoke all on public.orders, public.order_items, public.order_events from anon, authenticated;
revoke all on sequence public.order_no_seq from anon, authenticated;
grant select on public.orders, public.order_items, public.order_events to authenticated;
-- 본인 회원 주문만. user_id 가 NULL 인 비회원 주문·탈퇴 보존 주문은 누구도 브라우저에서 못 봄
create policy orders_select_own on public.orders for select to authenticated
  using (user_id is not null and user_id = (select auth.uid()));
create policy order_items_select_own on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o
                 where o.id = order_id and o.user_id is not null and o.user_id = (select auth.uid())));
create policy order_events_select_own on public.order_events for select to authenticated
  using (exists (select 1 from public.orders o
                 where o.id = order_id and o.user_id is not null and o.user_id = (select auth.uid())));
-- insert/update/delete 규칙 없음 → 금액·상태는 서버만

-- 브라우저에 주지 않는 칸: 비회원 조회 토큰 해시·멱등 키 (회원 본인 주문이라도)
revoke select on public.orders from authenticated;
grant select (id, order_no, buyer_type, user_id, status, subtotal, discount, shipping_fee, total, refunded_amount,
              coupon_issue_id, orderer_name, orderer_phone, orderer_email, recipient_name, recipient_phone,
              postcode, address1, address2, delivery_memo, adult_verified_at, purchase_terms_agreed_at,
              purchase_terms_version, courier, tracking_no, shipped_at, delivered_at, paid_at, cancelled_at,
              cancel_reason, expires_at, created_at, updated_at)
  on public.orders to authenticated;

-- ----------------------------------------------------------------------------
-- 7. 동의 이력 (지우거나 고치지 않고 새 줄 추가. 철회도 agreed=false 줄)
--    회원 동의(user_id) 또는 비회원 주문 단위 동의(order_id) — D6·D16
-- ----------------------------------------------------------------------------
create table public.consents (
  id         bigint generated always as identity primary key,
  user_id    uuid references auth.users(id) on delete cascade,
  order_id   uuid references public.orders(id) on delete cascade,
  item       text not null check (item in ('age_19','terms','privacy_notice','optional_info',
               'marketing_use','ad_email','ad_kakao','save_address')),
  version    text not null check (char_length(version) <= 40),
  agreed     boolean not null,
  agreed_at  timestamptz not null default now(),
  source     text not null check (source in ('signup','account','checkout')),
  check (user_id is not null or order_id is not null)
);
create index consents_user_item on public.consents (user_id, item, agreed_at desc) where user_id is not null;
create index consents_order_item on public.consents (order_id, item, agreed_at desc) where order_id is not null;

alter table public.consents enable row level security;
revoke all on public.consents from anon, authenticated;
grant select on public.consents to authenticated;
grant insert (item, version, agreed, source) on public.consents to authenticated;
alter table public.consents alter column user_id set default auth.uid();
create policy consents_select_own on public.consents for select to authenticated
  using (user_id is not null and user_id = (select auth.uid()));
-- 브라우저는 마이페이지에서 선택 항목만 추가(켜기·끄기). 필수 항목·주문 단위 동의는 서버만
create policy consents_insert_optional on public.consents for insert to authenticated
  with check (user_id = (select auth.uid())
              and order_id is null
              and item in ('optional_info','marketing_use','ad_email','ad_kakao','save_address')
              and source = 'account');

-- 현재 상태 = 항목별 가장 최근 줄. 회원은 (user_id,item), 비회원은 (order_id,item) 단위
create view public.current_consents with (security_invoker = true) as
  select distinct on (coalesce(user_id::text, 'order:' || order_id::text), item)
         user_id, order_id, item, version, agreed, agreed_at
  from public.consents
  order by coalesce(user_id::text, 'order:' || order_id::text), item, agreed_at desc, id desc;
revoke all on public.current_consents from anon, authenticated;
grant select on public.current_consents to authenticated;

-- ----------------------------------------------------------------------------
-- 8. 본인인증 시작 요청 (서버만). 회원 또는 비회원 브라우저 세션에 인증 ID를 묶어
--    "남의 인증 ID로 성인 처리"를 막음. 비회원은 주문마다 새 인증(D6)
-- ----------------------------------------------------------------------------
create table public.identity_requests (
  id                 text primary key check (id ~ '^[A-Za-z0-9_-]{8,64}$'),   -- 우리가 만든 포트원 identityVerificationId
  user_id            uuid references auth.users(id) on delete cascade,
  guest_key_hash     text check (char_length(guest_key_hash) <= 100),         -- 비회원: 브라우저 임시 키의 해시
  created_at         timestamptz not null default now(),
  verified_at        timestamptz,               -- 포트원 조회로 VERIFIED + 만 19세 이상 확인한 시각
  adult_ok           boolean,
  consumed_at        timestamptz,               -- 회원: adult_verifications 반영 / 비회원: 주문에 사용
  consumed_order_id  uuid references public.orders(id) on delete set null,
  check ((user_id is not null) <> (guest_key_hash is not null))
);
create index identity_requests_created on public.identity_requests (created_at);
alter table public.identity_requests enable row level security;
revoke all on public.identity_requests from anon, authenticated;   -- 규칙 없음: 서버만

-- ----------------------------------------------------------------------------
-- 9. 결제·취소·웹훅
-- ----------------------------------------------------------------------------
create table public.payments (
  payment_id        text primary key check (payment_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  order_id          uuid not null references public.orders(id) on delete cascade,
  status            text not null default 'ready'
                    check (status in ('ready','paid','failed','cancelled','partial_cancelled','virtual_account_issued')),
  amount            int,
  cancelled_amount  int not null default 0 check (cancelled_amount >= 0),
  method            text,
  pg_provider       text,
  pg_tx_id          text,
  receipt_url       text,
  paid_at           timestamptz,
  cancelled_at      timestamptz,
  last_synced_at    timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index payments_order on public.payments (order_id);
create trigger payments_touch before update on public.payments
  for each row execute function public.touch_updated_at();

create table public.payment_cancellations (
  id                       bigint generated always as identity primary key,
  payment_id               text not null references public.payments(payment_id) on delete cascade,
  amount                   int  not null check (amount > 0),
  reason                   text not null check (char_length(reason) <= 200),
  requested_by             text not null check (requested_by in ('customer','guest','admin','system')),
  portone_cancellation_id  text,
  status                   text not null check (status in ('requested','succeeded','failed')),
  created_at               timestamptz not null default now()
);
create index payment_cancellations_payment on public.payment_cancellations (payment_id);

create table public.webhook_events (
  webhook_id    text primary key,
  type          text not null,
  payment_id    text,
  received_at   timestamptz not null default now(),
  processed_at  timestamptz,
  result        text
);

alter table public.payments enable row level security;
alter table public.payment_cancellations enable row level security;
alter table public.webhook_events enable row level security;
revoke all on public.payments, public.payment_cancellations, public.webhook_events from anon, authenticated;
grant select on public.payments, public.payment_cancellations to authenticated;
create policy payments_select_own on public.payments for select to authenticated
  using (exists (select 1 from public.orders o
                 where o.id = order_id and o.user_id is not null and o.user_id = (select auth.uid())));
create policy cancellations_select_own on public.payment_cancellations for select to authenticated
  using (exists (select 1 from public.payments p join public.orders o on o.id = p.order_id
                 where p.payment_id = payment_cancellations.payment_id
                   and o.user_id is not null and o.user_id = (select auth.uid())));
-- webhook_events: 규칙 없음 → 서버만

create table public.coupon_redemptions (
  id               bigint generated always as identity primary key,
  coupon_issue_id  uuid references public.coupon_issues(id) on delete set null,
  coupon_id        uuid not null references public.coupons(id),
  order_id         uuid not null unique references public.orders(id) on delete cascade,
  user_id          uuid references auth.users(id) on delete set null,
  discount         int  not null check (discount > 0),
  redeemed_at      timestamptz not null default now(),
  restored_at      timestamptz
);
alter table public.coupon_redemptions enable row level security;
revoke all on public.coupon_redemptions from anon, authenticated;
grant select on public.coupon_redemptions to authenticated;
create policy redemptions_select_own on public.coupon_redemptions for select to authenticated
  using (user_id is not null and user_id = (select auth.uid()));

-- ----------------------------------------------------------------------------
-- 10. 고객 응대·알림·관리자 (브라우저 접근 없음, 관리자 API = 서버만)
-- ----------------------------------------------------------------------------
create table public.cs_notes (
  id          bigint generated always as identity primary key,
  order_id    uuid references public.orders(id) on delete set null,
  user_id     uuid references auth.users(id) on delete set null,
  channel     text not null check (channel in ('kakao','phone','email','other')),
  summary     text not null check (char_length(summary) <= 2000),
  resolution  text check (char_length(resolution) <= 2000),
  created_by  uuid not null,
  created_at  timestamptz not null default now()
);
create table public.notifications (
  id                bigint generated always as identity primary key,
  order_id          uuid not null references public.orders(id) on delete cascade,
  kind              text not null check (kind in ('order_confirmed','shipping_started','order_cancelled','refund_done')),
  channel           text not null check (channel in ('email','alimtalk')),
  template_version  text,
  status            text not null default 'queued' check (status in ('queued','sent','failed','skipped')),
  attempts          int  not null default 0,
  last_error        text check (char_length(last_error) <= 300),
  created_at        timestamptz not null default now(),
  sent_at           timestamptz,
  unique (order_id, kind, channel)
);
create index notifications_queue on public.notifications (status, created_at) where status in ('queued','failed');

create table public.admin_roles (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  role        text not null check (role in ('owner','staff')),
  granted_by  uuid references auth.users(id),
  granted_at  timestamptz not null default now()
);
create table public.admin_audit_log (
  id             bigint generated always as identity primary key,
  actor_user_id  uuid not null,
  actor_email    text,
  action         text not null check (char_length(action) <= 60),
  target_type    text,
  target_id      text,
  detail         jsonb,
  ip             inet,
  user_agent     text check (char_length(user_agent) <= 300),
  created_at     timestamptz not null default now()
);
create index audit_created on public.admin_audit_log (created_at desc);
create index audit_actor on public.admin_audit_log (actor_user_id, created_at desc);

alter table public.cs_notes enable row level security;
alter table public.notifications enable row level security;
alter table public.admin_roles enable row level security;
alter table public.admin_audit_log enable row level security;
revoke all on public.cs_notes, public.notifications, public.admin_roles, public.admin_audit_log
  from anon, authenticated;

-- 작업 기록은 서버 비밀 키로도 수정·삭제 불가 (추가·조회만).
-- 권한 회수 + 트리거 이중 잠금. 2년 지난 기록은 run_retention() 만 지움
revoke update, delete, truncate on public.admin_audit_log from service_role;
create or replace function public.admin_audit_log_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and current_setting('latz.retention', true) = 'on'
     and old.created_at < now() - interval '2 years' then
    return old;
  end if;
  raise exception 'admin_audit_log is append-only' using errcode = 'insufficient_privilege';
end $$;
create trigger admin_audit_log_no_update before update or delete on public.admin_audit_log
  for each row execute function public.admin_audit_log_immutable();
create trigger admin_audit_log_no_truncate before truncate on public.admin_audit_log
  for each statement execute function public.admin_audit_log_immutable();

-- ----------------------------------------------------------------------------
-- 11. 호출 제한 카운터 (api/_lib/ratelimit.js, 서버만)
-- ----------------------------------------------------------------------------
create table public.rate_limit_hits (
  key           text not null check (char_length(key) <= 120),   -- '<이름>:<해시>' (원문 IP·회원 ID 아님)
  window_start  timestamptz not null,
  hits          int not null default 1,
  primary key (key, window_start)
);
alter table public.rate_limit_hits enable row level security;
revoke all on public.rate_limit_hits from anon, authenticated;

create or replace function public.hit_rate_limit(p_key text, p_window_seconds int, p_max int)
returns table (allowed boolean, remaining int, retry_after_seconds int)
language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz;
  v_hits  int;
begin
  if p_window_seconds < 1 or p_max < 1 then raise exception 'invalid_rate_limit'; end if;
  v_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.rate_limit_hits as r (key, window_start, hits)
  values (p_key, v_start, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning r.hits into v_hits;
  allowed := v_hits <= p_max;
  remaining := greatest(p_max - v_hits, 0);
  retry_after_seconds := case when v_hits <= p_max then 0
    else ceil(extract(epoch from (v_start + make_interval(secs => p_window_seconds) - now())))::int end;
  return next;
end $$;

-- ----------------------------------------------------------------------------
-- 12. 서버 전용 RPC: 결제 확정 (원자적·멱등, 부록 A 그대로 + 비회원 대응)
--     place_order·cancel_order·refund_order·issue_signup_coupon·delete_account_data 는
--     같은 방식(security definer + service_role 만 실행)으로 ⓐ·ⓑ가 1xx·2xx 에 작성
-- ----------------------------------------------------------------------------
create or replace function public.confirm_paid_order(
  p_payment_id   text,
  p_amount       int,
  p_method       text,
  p_pg_provider  text,
  p_pg_tx_id     text,
  p_receipt_url  text,
  p_paid_at      timestamptz
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_order  public.orders%rowtype;
  v_issue  public.coupon_issues%rowtype;
begin
  select o.* into v_order
  from public.orders o join public.payments p on p.order_id = o.id
  where p.payment_id = p_payment_id
  for update of o;

  if not found then return 'not_found'; end if;
  if v_order.status in ('paid','preparing','shipping','delivered') then return 'already_paid'; end if;
  if v_order.status not in ('pending_payment','expired') then return 'invalid_status'; end if;
  if v_order.total <> p_amount then return 'amount_mismatch'; end if;   -- 호출 측이 즉시 결제 취소

  update public.payments
     set status = 'paid', amount = p_amount, method = p_method, pg_provider = p_pg_provider,
         pg_tx_id = p_pg_tx_id, receipt_url = p_receipt_url, paid_at = p_paid_at,
         last_synced_at = now()
   where payment_id = p_payment_id;

  update public.orders
     set status = 'paid', paid_at = p_paid_at,
         retain_until = ((p_paid_at at time zone 'Asia/Seoul')::date + interval '5 years')::date
   where id = v_order.id;

  insert into public.order_events (order_id, from_status, to_status, actor)
  values (v_order.id, v_order.status, 'paid', 'system');

  if v_order.coupon_issue_id is not null then
    select * into v_issue from public.coupon_issues where id = v_order.coupon_issue_id for update;
    if found then
      update public.coupon_issues set status = 'used', reserved_until = null where id = v_issue.id;
      insert into public.coupon_redemptions (coupon_issue_id, coupon_id, order_id, user_id, discount)
      values (v_issue.id, v_issue.coupon_id, v_order.id, v_order.user_id, v_order.discount)
      on conflict (order_id) do nothing;
    end if;
  end if;

  if v_order.user_id is not null then   -- 비회원은 DB 장바구니 없음
    delete from public.cart_items c
     using public.order_items i
     where i.order_id = v_order.id and c.user_id = v_order.user_id and c.sku = i.sku;
  end if;

  insert into public.notifications (order_id, kind, channel) values
    (v_order.id, 'order_confirmed', 'email'), (v_order.id, 'order_confirmed', 'alimtalk')
  on conflict do nothing;

  return 'confirmed';
end $$;

-- ----------------------------------------------------------------------------
-- 13. 보관기간 파기 (설계 2-1). pg_cron 으로 매일 04:00 KST(= 19:00 UTC) 실행 예정
--     원격 적용 시 총괄 세션이 pg_cron 켜고 아래 schedule 실행 여부를 정함
-- ----------------------------------------------------------------------------
create or replace function public.run_retention() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := '{}'::jsonb;
  n int;
begin
  delete from public.identity_requests where created_at < now() - interval '24 hours';
  get diagnostics n = row_count; r := r || jsonb_build_object('identity_requests', n);
  delete from public.cart_items where updated_at < now() - interval '90 days';
  get diagnostics n = row_count; r := r || jsonb_build_object('cart_items', n);
  update public.coupon_issues set status = 'expired' where status = 'available' and expires_at < now();
  delete from public.coupon_issues where status in ('expired','revoked') and expires_at < now() - interval '6 months';
  get diagnostics n = row_count; r := r || jsonb_build_object('coupon_issues', n);
  delete from public.webhook_events where received_at < now() - interval '1 year';
  delete from public.rate_limit_hits where window_start < now() - interval '2 days';
  delete from public.cs_notes where created_at < now() - interval '3 years';
  get diagnostics n = row_count; r := r || jsonb_build_object('cs_notes', n);
  delete from public.orders where retain_until is not null and retain_until < current_date;   -- 하위 표 cascade
  get diagnostics n = row_count; r := r || jsonb_build_object('orders_retained', n);
  delete from public.orders where status = 'expired' and created_at < now() - interval '30 days';
  get diagnostics n = row_count; r := r || jsonb_build_object('orders_expired', n);
  perform set_config('latz.retention', 'on', true);
  delete from public.admin_audit_log where created_at < now() - interval '2 years';
  get diagnostics n = row_count; r := r || jsonb_build_object('admin_audit_log', n);
  perform set_config('latz.retention', 'off', true);
  return r;
end $$;
-- create extension if not exists pg_cron;
-- select cron.schedule('latz-retention', '0 19 * * *', $$select public.run_retention()$$);

-- ----------------------------------------------------------------------------
-- 14. 함수 실행 권한: 브라우저는 어떤 RPC 도 실행 못 함. 서버(service_role)는 업무 RPC 만
-- ----------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on function public.run_retention() from service_role;
grant execute on function public.confirm_paid_order(text,int,text,text,text,text,timestamptz) to service_role;
grant execute on function public.hit_rate_limit(text,int,int) to service_role;
