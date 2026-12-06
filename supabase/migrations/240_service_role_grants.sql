-- 261206 운영 장애 수정: 서버 키(service_role)가 public 표를 읽고 쓰지 못함 (permission denied, 42501)
-- 로컬 Supabase 는 새 표에 service_role 권한을 자동으로 주지만, 운영 프로젝트는 자동 부여가 꺼져 있어
-- 주문 조회·결제 확인·웹훅처럼 서버가 표를 직접 읽는 곳이 모두 500 이었다 (RPC 는 security definer 라 정상).
-- service_role 은 서버 환경변수에만 있는 키 (브라우저에 없음). anon·authenticated 권한은 건드리지 않는다.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
-- 앞으로 마이그레이션이 만드는 표도 같은 권한 (postgres 가 만드는 표 기준)
alter default privileges for role postgres in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges for role postgres in schema public grant usage, select on sequences to service_role;
