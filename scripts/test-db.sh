#!/bin/sh
# DB(pgTAP) 시험: supabase/tests/*.sql 을 로컬 Supabase DB 컨테이너 안의 psql 로 돌린다.
# - 시험마다 begin … rollback 이라 DB 를 바꾸지 않는다. 다른 시험이 남긴 데이터가 있어도 통과해야 한다.
# - `supabase test db` 는 config.toml 의 project_id 로 컨테이너를 고르므로, 여러 로컬 프로젝트가 떠 있으면
#   엉뚱한 DB 에 붙을 수 있다. 그래서 컨테이너 이름을 직접 받는다.
#   기본값은 두지 않는다 (잘못된 DB 에 붙지 않게). `docker ps` 로 이름 확인
# 사용: LATZ_DB_CONTAINER=supabase_db_<project_id> npm run test:db
set -u
C="${LATZ_DB_CONTAINER:-}"
[ -n "$C" ] || { echo "LATZ_DB_CONTAINER 를 주세요. 예: LATZ_DB_CONTAINER=supabase_db_latz-web npm run test:db (docker ps 로 확인)" >&2; exit 1; }
cd "$(dirname "$0")/.." || exit 1
docker inspect "$C" >/dev/null 2>&1 || { echo "DB 컨테이너 $C 가 없습니다. LATZ_DB_CONTAINER 로 이름을 주세요 (docker ps 로 확인)." >&2; exit 1; }

total=0; failed=0
for f in supabase/tests/*.sql; do
  out=$(docker exec -i "$C" psql -U postgres -X -q -A -t -v ON_ERROR_STOP=1 < "$f" 2>&1)
  code=$?
  ok=$(printf '%s\n' "$out" | grep -cE '^ok [0-9]+')
  bad=$(printf '%s\n' "$out" | grep -cE '^not ok [0-9]+')
  if [ $code -ne 0 ] || [ "$bad" -ne 0 ] || [ "$ok" -eq 0 ]; then
    echo "FAIL $f: 통과 $ok, 실패 $bad"
    printf '%s\n' "$out" | grep -E '^not ok|^#|ERROR' | head -20
    failed=$((failed + 1))
  else
    echo "ok   $f: $ok/$ok 통과"
  fi
  total=$((total + ok + bad))
done
echo "DB 시험 $total 개, 실패한 파일 $failed 개"
[ $failed -eq 0 ]
