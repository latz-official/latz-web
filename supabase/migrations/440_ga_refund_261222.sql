-- ============================================================================
-- 440 결제 취소 → GA4 refund 를 서버가 보내기 (261222)
--   ga_refund_sent: GA4 로 refund 를 보낸(또는 보내지 않기로 한) 취소 건. 한 취소에 한 번
--   이 migration 전에 끝난 취소는 보내지 않음으로 미리 채움
-- ============================================================================
create table if not exists public.ga_refund_sent (
  cancellation_id bigint primary key references public.payment_cancellations(id) on delete cascade,
  sent_at         timestamptz not null default now()
);
alter table public.ga_refund_sent enable row level security;
revoke all on public.ga_refund_sent from anon, authenticated;
grant select, insert, delete on public.ga_refund_sent to service_role;
insert into public.ga_refund_sent (cancellation_id)
  select id from public.payment_cancellations where status = 'succeeded'
  on conflict do nothing;
