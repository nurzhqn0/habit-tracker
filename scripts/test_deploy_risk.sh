#!/usr/bin/env sh
set -eu
script="$(cd "$(dirname "$0")" && pwd)/deploy_risk.sh"
repo=$(mktemp -d)
trap 'rm -rf "$repo"' EXIT
cd "$repo"
git init -q

commit() {
  mkdir -p "$(dirname "$1")"
  echo "$1" >>"$1"
  git add "$1"
  git -c user.name=t -c user.email=t@t commit -qm "$1"
  git rev-parse HEAD
}

# Through the index alone: macOS folds Makefile and makefile into one file.
commit_index() {
  git update-index --add --cacheinfo "100644,$(echo x | git hash-object -w --stdin),$1"
  git -c user.name=t -c user.email=t@t commit -qm index
  git rev-parse HEAD
}

fails=0
expect() {
  got=$(sh "$script" "$2" "$3" 2>/dev/null || true)
  if [ "$got" != "$1" ]; then
    echo "FAIL $4: want $1, got '$got'"
    fails=1
  fi
}

base=$(commit README.md)
docs=$(commit docs/a.md)
page=$(commit frontend/app/pages/x.vue)
expect safe "$base" "$page" "docs and page edits"

for path in backend/alembic/versions/9.py backend/app/domain/a.py backend/app/main.py \
  backend/app/workers/bot/a.py backend/uv.lock frontend/package.json nginx/x.example \
  docker-compose.yml frontend/Dockerfile Makefile scripts/x.sh .github/workflows/x.yml \
  backend/app/infrastructure/db/a.py frontend/nuxt.config.ts; do
  before=$(git rev-parse HEAD)
  after=$(commit "$path")
  expect risky "$before" "$after" "$path"
done

for path in compose.yaml compose.yml docker-compose.yaml docker-compose.override.yml \
  compose.override.yaml GNUmakefile makefile "$(printf 'backend/alembic/versions/a\tb.py')" \
  'backend/alembic/versions/a"b.py' 'backend/alembic/versions/a\b.py'; do
  before=$(git rev-parse HEAD)
  after=$(commit_index "$path")
  expect risky "$before" "$after" "$path"
done

before=$(git rev-parse HEAD)
commit backend/app/main.py >/dev/null
later=$(commit docs/b.md)
expect risky "$before" "$later" "safe commit after a waiting risky one"

expect risky unknown "$later" "unknown deployed commit"
expect risky "$later" "$base" "head older than deployed"

mkdir -p backend/app
git mv README.md backend/app/domain/readme.md 2>/dev/null || { mkdir -p backend/app/domain; git mv README.md backend/app/domain/readme.md; }
git -c user.name=t -c user.email=t@t commit -qm move
moved=$(git rev-parse HEAD)
expect risky "$later" "$moved" "file moved into a risky directory"

[ "$fails" = 0 ] && echo "deploy_risk: all cases passed"
exit "$fails"
