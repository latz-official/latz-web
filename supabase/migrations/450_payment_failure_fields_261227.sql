-- 261227 결제 실패 사유(PG 코드·메시지·실패 시각) 저장 컬럼 추가
-- latz(운영) 및 latz-dev(개발) DB에는 이미 동일 SQL 적용 완료 (payment_failure_fields_261227)

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS failure_code text,
  ADD COLUMN IF NOT EXISTS failure_reason text,
  ADD COLUMN IF NOT EXISTS failed_at timestamptz;

COMMENT ON COLUMN public.payments.failure_code IS 'PG/PortOne 실패 코드 (예: PAYMENT_FAILED, USER_CANCEL 등)';
COMMENT ON COLUMN public.payments.failure_reason IS 'PG/PortOne 실패 상세 메시지';
COMMENT ON COLUMN public.payments.failed_at IS '결제 실패 시각';
