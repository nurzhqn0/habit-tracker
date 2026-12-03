#!/usr/bin/env sh
# Public repo guard: fail if a secret, database, backup or infra note is tracked or staged.
set -eu
cd "$(dirname "$0")/.."

blocked='(^|/)\.env($|\.)|\.(pem|key|db|db-wal|db-shm|tar|tar\.gz|tgz|zip)$|^(backups|server-backup|files)/|(^|/)data/|^nginx/nginx\.conf$|^nginx/certs/|^(MIGRATION\.md|text)$'
allowed='(^|/)\.env\.example$|^nginx/certs/\.gitkeep$'

files=$(git ls-files)
found=$(printf '%s\n' "$files" | grep -E "$blocked" | grep -Ev "$allowed" || true)

if [ -n "$found" ]; then
  echo "blocked paths are tracked or staged:"
  echo "$found"
  exit 1
fi
