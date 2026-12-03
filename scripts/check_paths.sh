#!/usr/bin/env sh
# Public repo guard: fail if a secret, database, backup or infra note is tracked,
# staged, or present in any commit of this branch (pushed history stays public).
set -eu
cd "$(dirname "$0")/.."

blocked='(^|/)\.env($|\.|rc$)|[^/]\.env$|\.(pem|key|p12|pfx|db|db-wal|db-shm|sqlite|sqlite3|bak|sql|sql\.gz|tar|tar\.gz|tgz|zip)$|(^|/)id_(rsa|ed25519)$|(^|/)credentials\.json$|^(backups|server-backup|files)/|(^|/)data/|^nginx/nginx\.conf$|^nginx/certs/|^(MIGRATION\.md|text)$'
allowed='(^|/)\.env\.example$|^nginx/certs/\.gitkeep$'

files=$(git -c core.quotePath=false ls-files)
if git rev-parse -q --verify origin/main >/dev/null; then
  history=$(git -c core.quotePath=false log --name-only --diff-filter=AMR --pretty=format: origin/main..HEAD)
  files=$(printf '%s\n%s\n' "$files" "$history")
fi
found=$(printf '%s\n' "$files" | grep -iE "$blocked" | grep -iEv "$allowed" | sort -u || true)

if [ -n "$found" ]; then
  echo "blocked paths are tracked, staged or in branch history:"
  echo "$found"
  exit 1
fi

tokens=$(git grep --cached -lE -e '[0-9]{8,10}:AA[A-Za-z0-9_-]{33}' -e '-----BEGIN [A-Z ]*PRIVATE KEY-----' || true)
if [ -n "$tokens" ]; then
  echo "files holding what looks like a bot token or private key:"
  echo "$tokens"
  exit 1
fi
