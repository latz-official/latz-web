# latz-web

LATZ 공식 웹사이트 소스.

- 소유: GitHub 조직 `latz-official`
- 기본 브랜치: `main` (= 실서비스. 직접 push 금지, 브랜치 → 프리뷰 → 대표 승인 후 머지)
- 비밀값(API 키, 결제 키)은 저장소에 넣지 않고 호스팅 서비스 환경변수에만 둔다.
- 호스팅: Vercel Pro (261206 Hobby 에서 전환). 예약 작업: `/api/cron/expire-orders` 5분마다 (환경변수 `CRON_SECRET` 필요)
- 저장소는 공개(public). 비밀값·내부 문서·고객 정보는 절대 커밋하지 않는다.

## 시험 (로컬)
로컬 Supabase(`supabase start`)가 떠 있어야 한다. 원격 DB 에는 돌리지 않는다.
- DB(pgTAP) 시험: `LATZ_DB_CONTAINER=supabase_db_<project_id> npm run test:db`
  - 컨테이너 이름은 `docker ps` 로 확인 (보통 `supabase_db_` + config.toml 의 project_id). 잘못된 DB 에 붙지 않게 기본값은 없다
  - 시험 전에 그 DB 에 `supabase/migrations` 가 모두 적용돼 있어야 한다 (`supabase db reset`)
  - `supabase test db` 는 config.toml 의 project_id 로 DB 를 고르므로, 다른 로컬 프로젝트가 같이 떠 있으면 엉뚱한 DB 에 붙는다. 위 명령을 쓴다
- 주문·결제 서버 흐름 시험: `SUPABASE_URL=… SUPABASE_SECRET_KEY=… SUPABASE_PUBLISHABLE_KEY=… npm run test:orders`
  - 값은 `supabase status` 의 로컬 API URL·secret·publishable 키
- 두 시험은 서로 남긴 데이터에 기대지 않는다. 어느 순서로 돌려도 통과해야 한다
