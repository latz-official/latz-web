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

## DB 바꾸기 (dev 먼저, 운영 나중)
DB 는 둘이다: 개발 `latz-dev`(dev.latz.co.kr, Vercel Preview) 와 운영 `latz`(latz.co.kr). 둘에 **같은 파일**을 **같은 방법**으로 넣는다.
링크 폴더는 저장소 밖에 한 번만 만든다 (저장소의 `supabase/` 에는 link 하지 않는다). 방법은 `scripts/db-compare.sh` 맨 위 주석.
1. `supabase/migrations/` 에 다음 번호 파일을 만든다 (예: `370_무엇_YYMMDD.sql`). 이미 넣은 파일은 고치지 않는다
2. 파일을 링크 폴더로 옮긴다: `rsync -a --delete supabase/migrations/ ~/latz-db/dev/supabase/migrations/`
3. dev 에 넣는다: `supabase db push --linked --workdir ~/latz-db/dev --dry-run` 으로 넣을 파일만 보이는지 보고, `--dry-run` 빼고 다시
   - SQL 편집기에 직접 붙여 넣지 않는다 (기록이 안 남아 어긋난다)
4. dev.latz.co.kr 에서 확인
5. 대표가 "운영 올려" 하면 운영 링크 폴더(`~/latz-db/prod`)로 2~3 을 똑같이
6. 비교: `npm run db:compare -- ~/latz-db/dev ~/latz-db/prod` (읽기 전용). 구조와 migration 기록이 둘 다 "같음" 이어야 끝
   - 지금 알고 있는 차이(261216): 운영에만 `rls_auto_enable` 함수와 `ensure_rls` 이벤트 트리거가 있다 (Supabase 화면의 "새 표 RLS 자동 켜기" 설정이 만든 것, 파일에 없음).
     `hold_for_deposit` 은 운영 쪽에 230 파일의 주석 한 줄이 없다 (동작은 같음)
- 기록만 어긋났을 때(내용은 이미 들어가 있음): 내용을 SQL 로 확인한 뒤 `supabase migration repair --linked --workdir <링크 폴더> --status applied <번호>`. 운영은 대표 허락 뒤에만

## 결제 실연동 (KG이니시스로 바꿀 때)
지금 주문서 결제는 토스페이먼츠 **테스트** 채널이다. 포트원에서 KG이니시스 실채널이 나오면:
1. `assets/js/config.js`
   - `PORTONE_CHANNEL_KEYS.payment` 를 이니시스 채널 키로 (채널 키는 공개 값이라 코드에 둔다. API Secret 은 환경변수에만)
   - `PAY_METHODS: ['CARD', 'TRANSFER', 'VIRTUAL_ACCOUNT', 'MOBILE']`, `PAY_REQUIRES_EMAIL: true` (이니시스는 구매자 이메일 필수)
2. 포트원 콘솔 → 결제 연동 → 웹훅 주소가 `https://latz.co.kr/api/portone/webhook` 인지 확인 (가상계좌 입금 확정은 웹훅으로만 온다)
3. 원격 DB 에 `supabase/migrations/230_virtual_account.sql` 적용 (가상계좌 입금 기한까지 주문·재고 유지)
4. 미리보기 주소에서 카드 100원·가상계좌 발급·입금 전 취소를 한 번씩 해 보고 운영에 올린다

가상계좌 규칙
- 계좌가 발급되면 입금 기한(`VIRTUAL_ACCOUNT_HOURS`, 기본 24시간, 서버가 최대 72시간으로 자름) + 15분까지 주문·재고를 잡아 둔다. 기한이 지나면 만료 작업이 닫는다
- 입금 전 고객 취소 → 포트원에서 계좌 발급도 취소하고 주문을 닫는다
- 입금 끝난 가상계좌 주문은 환불에 고객 계좌가 필요해 고객 버튼 취소를 막고 카카오톡 문의로 보낸다 (관리자 환불 화면은 환불 계좌 입력이 아직 없음)
- 계좌이체·가상계좌(현금성 결제)는 전자상거래법상 구매안전서비스(에스크로) 가입·표시가 필요하다. 이니시스 에스크로 계약 뒤 사이트 표시·배송 등록 연동을 따로 한다
