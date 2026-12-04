#!/usr/bin/env sh
# usage: deploy_risk.sh <deployed-commit> <new-commit>   prints "risky" or "safe".
set -eu

risky='^(backend/alembic|backend/app/domain/|backend/app/infrastructure/|backend/app/workers/bot/|nginx/|scripts/|\.github/workflows/)'
risky="$risky|^backend/app/(main|config|api/deps|api/routers/auth|application/use_cases/auth)\.py$"
risky="$risky|^frontend/nuxt\.config\.ts$|^(GNUmakefile|[Mm]akefile)$|^(docker-)?compose(\.[^/]+)?\.ya?ml$"
risky="$risky|(^|/)(Dockerfile|\.dockerignore|pyproject\.toml|uv\.lock|package\.json|package-lock\.json)$"

if ! git merge-base --is-ancestor "$1" "$2" 2>/dev/null; then
  echo risky
  exit 0
fi

# -z stops git quoting odd names. A file, not a pipe, so a failed diff still fails the script.
list=$(mktemp)
trap 'rm -f "$list"' EXIT
git diff -z --name-only --no-renames "$1" "$2" >"$list"
if tr '\0' '\n' <"$list" | grep -qE "$risky"; then
  echo risky
else
  echo safe
fi
