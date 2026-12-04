#!/bin/sh
# usage: habitflow-deploy <app-dir> <public-url>, with "deploy <sha>" in $SSH_ORIGINAL_COMMAND
set -eu
LC_ALL=C
export LC_ALL
# A dropped SSH connection must not kill the script between two steps.
trap '' PIPE

# Subshell: bash keeps a failed write buffered and leaks it into the next $(...).
say() { (echo "deploy: $*") 2>/dev/null || :; }
fail() {
  say "$*"
  exit 1
}

[ $# -eq 2 ] || fail "usage: habitflow-deploy <app-dir> <public-url>"
app=$1
url=${2%/}
host=${url#*://}
host=${host%%[:/]*}

request=${SSH_ORIGINAL_COMMAND:-}
sha=${request#deploy }
refused="refused: the only accepted request is 'deploy <40 hex characters>'"
[ "$request" = "deploy $sha" ] && [ ${#sha} -eq 40 ] || fail "$refused"
case $sha in *[!0-9a-f]*) fail "$refused" ;; esac

cd "$app" 2>/dev/null || fail "the app directory is not available"
[ "$(git symbolic-ref -q --short HEAD 2>/dev/null)" = main ] || fail "the checkout is not on branch main"
command -v flock >/dev/null || fail "flock is not installed, nothing was changed"
exec 9>.git/habitflow-deploy.lock
flock -n 9 2>/dev/null || fail "another deploy is running, nothing was changed"
git fetch -q origin >/dev/null 2>&1 || fail "git fetch failed"
git merge-base --is-ancestor "$sha" origin/main 2>/dev/null || fail "refused: $sha is not on origin/main"
previous=$(git rev-parse HEAD)
if [ "$sha" != "$previous" ] && git merge-base --is-ancestor "$sha" "$previous" 2>/dev/null; then
  say "main is already past $sha, nothing to do"
  exit 0
fi

snapshot='
import os, shutil, sqlite3, sys, tempfile

db = "/srv/app/data/habitflow.db"
if not os.path.isfile(db):
    sys.exit("no database")
with tempfile.TemporaryDirectory() as tmp:
    copy = os.path.join(tmp, "snapshot.db")
    src, dst = sqlite3.connect(db), sqlite3.connect(copy)
    src.backup(dst)
    dst.close()
    src.close()
    with open(copy, "rb") as f:
        shutil.copyfileobj(f, sys.stdout.buffer)
'
backup="backups/habitflow-$(date +%Y%m%d-%H%M%S)-$(printf %.7s "$sha").db"
say "backing up the database"
# The subshell keeps umask 077 away from the checkout: images copy file modes.
(
  umask 077
  mkdir -p backups &&
    docker compose run --rm --no-deps -T api python -c "$snapshot" >"$backup.part" &&
    [ -s "$backup.part" ] &&
    mv "$backup.part" "$backup"
) 2>/dev/null || {
  rm -f "$backup.part"
  fail "database backup failed, nothing was changed"
}
say "saved $backup"

changes_migrations() { ! git diff --quiet "$previous" "$sha" -- backend/alembic/versions 2>/dev/null; }

move_main() { git reset -q --keep "$1" >/dev/null 2>&1; }

build() {
  GIT_SHA=$1
  export GIT_SHA
  docker compose build >/dev/null 2>&1
}

start() {
  # api and frontend go first, without nginx: a full up stops nginx, which cannot restart while a crash-looping one does not resolve.
  docker compose up -d --wait --no-deps api frontend >/dev/null 2>&1 &&
    docker compose up -d --wait >/dev/null 2>&1 &&
    # nginx keeps the old containers' addresses until it reloads.
    docker compose exec -T nginx nginx -s reload >/dev/null 2>&1
}

fetch() {
  curl -sSL --max-time 10 --resolve "$host:443:127.0.0.1" --resolve "$host:80:127.0.0.1" "$@" 2>/dev/null
}

probe() {
  fetch -f "$url/health" | grep -q "\"commit\": *\"$sha\"" &&
    [ "$(fetch -o /dev/null -w '%{http_code}' "$url/")" = 200 ] &&
    docker compose ps --status running --services 2>/dev/null | grep -qx bot
}

healthy() {
  passes=0
  attempt=0
  while [ "$attempt" -lt 60 ]; do
    attempt=$((attempt + 1))
    if probe; then passes=$((passes + 1)); else passes=0; fi
    [ "$passes" -lt 5 ] || return 0
    sleep 3
  done
  return 1
}

restart_nginx_and_fail() {
  docker compose up -d --no-deps nginx >/dev/null 2>&1 || say "nginx could not be started"
  fail "$*"
}

move_main "$sha" || fail "could not move main to $sha, are there local changes in the checkout?"

say "building $sha"
if ! build "$sha"; then
  move_main "$previous" || fail "build failed and main could not be moved back to $previous"
  fail "build failed, main is back at $previous, running containers were not touched"
fi

say "starting $sha"
if start && healthy; then
  say "deployed $sha"
  exit 0
fi
say "$sha did not come up healthy"

if changes_migrations; then
  restart_nginx_and_fail "NOT rolled back: this deploy changes database migrations. main stays at $sha, check the server. Backup: $backup"
fi

say "rolling back to $previous"
move_main "$previous" && build "$previous" && start ||
  restart_nginx_and_fail "ROLLBACK FAILED, check the server now. Backup: $backup"
fail "rolled back to $previous, $sha is not deployed"
