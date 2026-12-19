-- ============================================================================
-- 390 Meta 전환 API (261218)
--   order_ad_signals: 주문 한 건의 Meta 매칭 신호 (픽셀 쿠키 fbp·fbc, 주문할 때 접속 IP·브라우저)
--     + capi_sent_at: 서버가 Meta 로 '구매'를 보낸 시각. 한 주문에 한 번만 보내려고 먼저 차지하는 칸
--   서버(service_role)만 읽고 쓴다. 주문이 지워지면 같이 지워진다 (주문 기록과 같은 기간 보관)
-- ============================================================================
create table if not exists public.order_ad_signals (
  order_id         uuid primary key references public.orders(id) on delete cascade,
  fbp              text check (fbp is null or (char_length(fbp) <= 120 and fbp ~ '^fb\.[0-9]\.[0-9]{10,13}\.[0-9A-Za-z_-]{1,64}$')),
  fbc              text check (fbc is null or (char_length(fbc) <= 500 and fbc ~ '^fb\.[0-9]\.[0-9]{10,13}\.')),
  client_ip        text check (client_ip is null or client_ip ~ '^[0-9a-fA-F:.]{3,45}$'),
  user_agent       text check (char_length(user_agent) <= 400),
  event_source_url text check (char_length(event_source_url) <= 300),
  capi_sent_at     timestamptz,
  recorded_at      timestamptz not null default now()
);
alter table public.order_ad_signals enable row level security;
revoke all on public.order_ad_signals from anon, authenticated;
grant select, insert, update on public.order_ad_signals to service_role;
comment on table public.order_ad_signals is 'Meta 전환 API 매칭 신호와 구매 전송 기록 (주문당 1줄). 주문 기록과 같은 기간 보관';
