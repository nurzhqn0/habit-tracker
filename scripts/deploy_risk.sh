#!/usr/bin/env sh
# usage: deploy_risk.sh <deployed-commit> <new-commit>   prints "risky" or "safe".
set -eu

risky='^(backend/alembic|backend/app/domain/|backend/app/infrastructure/|backend/app/workers/bot/|nginx/|scripts/|\.github/workflows/)'
risky="$risky|^backend/app/(main|config|api/deps|api/routers/auth|application/use_cases/auth)\.py$"
risky="$risky|^frontend/nuxt\.config\.ts$|^(docker-compose\.yml|Makefile)$"
risky="$risky|(^|/)(Dockerfile|\.dockerignore|pyproject\.toml|uv\.lock|package\.json|package-lock\.json)$"

if ! git merge-base --is-ancestor "$1" "$2" 2>/dev/null; then
  echo risky
  exit 0
fi

changed=$(git -c core.quotePath=false diff --name-only --no-renames "$1" "$2")
if printf '%s\n' "$changed" | grep -qE "$risky"; then
  echo risky
else
  echo safe
fi
