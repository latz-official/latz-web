-- ============================================================================
-- 420 OpenAI(ChatGPT 광고) 전환 API (261219)
--   order_ad_signals 에 OpenAI 칸을 더한다 (390 Meta 와 같은 줄, 주문당 1줄)
--     oai_oppref: 광고 클릭 번호(__oppref 쿠키, 30일). 서버 이벤트의 oppref 로 그대로 보낸다
--     oai_obref : 브라우저 번호(__obref 쿠키, 365일). 서버 이벤트의 user.obref 로 보낸다
--     oai_capi_sent_at: 서버가 OpenAI 로 order_created 를 보낸 시각. 한 주문에 한 번만 보내려고 먼저 차지하는 칸
--   권한은 390 그대로 (service_role 만)
-- ============================================================================
alter table public.order_ad_signals
  add column if not exists oai_oppref text check (oai_oppref is null or (char_length(oai_oppref) <= 500 and oai_oppref ~ '^[\x21-\x7e]+$')),
  add column if not exists oai_obref  text check (oai_obref  is null or (char_length(oai_obref)  <= 200 and oai_obref  ~ '^[\x21-\x7e]+$')),
  add column if not exists oai_capi_sent_at timestamptz;
comment on table public.order_ad_signals is 'Meta·OpenAI 전환 API 매칭 신호와 구매 전송 기록 (주문당 1줄). 주문 기록과 같은 기간 보관';
