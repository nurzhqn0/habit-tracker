#!/usr/bin/env bash
# The gate: every suite must run and pass. CHECK_ALLOW_SKIP=1 tolerates a missing
# tool for local iteration, but such a run never counts as the gate.
set -uo pipefail
cd "$(dirname "$0")/.."

# A developer's frontend/.env would hide the dev login button the e2e test uses.
export NUXT_PUBLIC_BOT_USERNAME= NUXT_PUBLIC_TG_CLIENT_ID= NUXT_PUBLIC_ADMIN_USERNAME=

failed=()
skipped=0

run() { # <suite> <command>
  echo "== $1"
  bash -c "$2" || failed+=("$1")
}

skip() { # <suite> <reason>
  echo "== $1: SKIPPED ($2)"
  skipped=$((skipped + 1))
  [ "${CHECK_ALLOW_SKIP:-0}" = 1 ] || failed+=("$1")
}

run paths "sh scripts/check_paths.sh"
run deploy-risk "sh scripts/test_deploy_risk.sh"
run deploy "sh scripts/test_deploy.sh"

if command -v uv >/dev/null; then
  run backend-lint "cd backend && uv run ruff check app scripts"
  run backend-tests "cd backend && uv run pytest -q"
else
  skip backend-lint "uv not found"
  skip backend-tests "uv not found"
fi

if [ ! -d frontend/node_modules ]; then
  skip frontend-build "run npm install in frontend/"
  skip e2e "run npm install in frontend/"
else
  run frontend-build "cd frontend && npm run build"
  if [[ " ${failed[*]-} " == *" frontend-build "* ]] || ! command -v uv >/dev/null; then
    skip e2e "needs uv and a successful frontend build"
  else
    run e2e "rm -f backend/data/e2e.db* && cd frontend && CI=1 npx playwright test"
  fi
fi

if [ ${#failed[@]} -gt 0 ]; then
  echo "== GATE FAILED: ${failed[*]}"
  exit 1
fi
if [ "$skipped" -gt 0 ]; then
  echo "== INCOMPLETE: $skipped suite(s) skipped, this is not a gate pass"
else
  echo "== GATE PASSED"
fi
