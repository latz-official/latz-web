#!/bin/sh
# dev DB 와 운영 DB 의 구조(표 열, 함수 md5, 정책, 트리거, 인덱스, 제약, 권한)와 migration 기록을 비교한다. 읽기 전용.
# - scripts/db-compare.sql (SELECT 만) 을 양쪽에 돌려 diff 한다. 데이터 행은 읽지 않는다.
# - 링크 폴더는 저장소 밖에 둔다 (저장소의 supabase/ 에는 link 하지 않는다). 한 번만 만들어 두면 된다:
#     mkdir -p ~/latz-db/dev ~/latz-db/prod
#     supabase link --workdir ~/latz-db/dev  --project-ref nufkjgnsanlezooxzpey   # latz-dev
#     supabase link --workdir ~/latz-db/prod --project-ref grffukkiktmidxyqcbwn   # latz (운영)
# 사용: sh scripts/db-compare.sh ~/latz-db/dev ~/latz-db/prod
# 결과: 다르면 diff 를 보이고 1 로 끝남. 같으면 0.
set -u
DEV_REF=nufkjgnsanlezooxzpey
PROD_REF=grffukkiktmidxyqcbwn
DEV="${1:-}"; PROD="${2:-}"
[ -n "$DEV" ] && [ -n "$PROD" ] || { echo "사용: sh scripts/db-compare.sh <dev 링크 폴더> <운영 링크 폴더>" >&2; exit 2; }
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SQL="$ROOT/scripts/db-compare.sql"

check_ref() { # 폴더가 기대한 프로젝트에 링크돼 있는지
  ref=$(cat "$1/supabase/.temp/project-ref" 2>/dev/null)
  [ "$ref" = "$2" ] || { echo "$1 은(는) $2 에 링크돼 있지 않습니다 (지금: ${ref:-없음})." >&2; exit 2; }
  [ "$(cd "$1" && pwd)" != "$ROOT" ] || { echo "저장소 폴더 말고 따로 링크한 폴더를 주세요." >&2; exit 2; }
}
check_ref "$DEV" "$DEV_REF"
check_ref "$PROD" "$PROD_REF"

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
for side in dev prod; do
  [ $side = dev ] && dir="$DEV" || dir="$PROD"
  supabase db query --linked --workdir "$dir" -o csv -f "$SQL" > "$TMP/$side.csv" 2> "$TMP/$side.err" \
    || { echo "$side 조회 실패:" >&2; tail -5 "$TMP/$side.err" >&2; exit 2; }
done
ls "$ROOT/supabase/migrations" | sed -n 's/^\([0-9][0-9]*\)_.*\.sql$/migration,\1/p' | sort > "$TMP/files.csv"

status=0
echo "== dev 와 운영 구조 비교 (< dev, > 운영)"
if diff "$TMP/dev.csv" "$TMP/prod.csv"; then echo "같음"; else status=1; fi
for side in dev prod; do
  echo "== $side migration 기록과 저장소 supabase/migrations 비교 (< 파일, > 기록)"
  grep '^migration,' "$TMP/$side.csv" | sort > "$TMP/$side.mig"
  if diff "$TMP/files.csv" "$TMP/$side.mig"; then echo "같음"; else status=1; fi
done
exit $status
