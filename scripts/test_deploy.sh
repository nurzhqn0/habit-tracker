#!/usr/bin/env sh
set -eu
script="$(cd "$(dirname "$0")" && pwd)/deploy.sh"
compose="$(cd "$(dirname "$0")/.." && pwd)/docker-compose.yml"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# Run it alone, as installed on the server: it may not use other repo files.
cp "$script" "$tmp/habitflow-deploy"
script="$tmp/habitflow-deploy"
umask 022
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

mkdir "$tmp/bin"
cat >"$tmp/bin/docker" <<'EOF'
#!/bin/sh
echo "$*" | head -n 1 | sed "s/\$/ [GIT_SHA=${GIT_SHA:-}]/" >>"$state/calls"
echo "noise from docker about $APP and a secret=hunter2" >&2
fails() { [ -f "$state/fail-$1" ] && [ "$(cat "$state/fail-$1")" = "${GIT_SHA:-}" ]; }
case "$2" in
  run)
    [ ! -f "$state/fail-backup" ] || { printf 'half a data'; exit 1; }
    [ -f "$state/empty-backup" ] || printf 'database bytes' ;;
  build) ! fails build ;;
  up)
    case "$*" in
      *"--no-deps nginx") ;;
      *"--no-deps api frontend") ! fails api && ! fails frontend ;;
      *)
        ! fails up || exit 1
        echo "${GIT_SHA:-}" >"$state/running" ;;
    esac ;;
  exec) ! fails reload ;;
  ps)
    printf 'api\nfrontend\nnginx\n'
    fails bot || echo bot ;;
esac
EOF
cat >"$tmp/bin/curl" <<'EOF'
#!/bin/sh
echo "$*" >>"$state/curls"
running=$(cat "$state/running" 2>/dev/null)
for url; do :; done
case "$url" in
  */health)
    n=$(($(cat "$state/probes" 2>/dev/null || echo 0) + 1))
    echo "$n" >"$state/probes"
    if [ -f "$state/stale-health" ] && [ "$(cat "$state/stale-health")" = "$running" ]; then
      running=old
    fi
    if [ -f "$state/healthy-for" ] && [ "$n" -gt "$(cat "$state/healthy-for")" ]; then
      running=old
    fi
    printf '{"status":"ok","commit":"%s"}' "$running" ;;
  *)
    if [ -f "$state/bad-root" ] && [ "$(cat "$state/bad-root")" = "$running" ]; then
      printf 502
    else
      printf 200
    fi ;;
esac
EOF
printf '#!/bin/sh\nexit 0\n' >"$tmp/bin/sleep"
# macOS has no flock.
cat >"$tmp/bin/flock" <<'EOF'
#!/bin/sh
echo "noise from flock about $APP" >&2
[ "$*" = "-n 9" ] && [ ! -f "$state/locked" ]
EOF
chmod +x "$tmp/bin/"*

mkdir "$tmp/noflock"
for tool in sh git date mkdir rm mv grep head sed cat; do
  ln -s "$(command -v "$tool")" "$tmp/noflock/$tool"
done
cp "$tmp/bin/docker" "$tmp/bin/curl" "$tmp/bin/sleep" "$tmp/noflock/"

git init -q "$tmp/origin"
cd "$tmp/origin"
git symbolic-ref HEAD refs/heads/main
commit() {
  mkdir -p "$(dirname "$1")"
  echo "$1" >>"$1"
  git add "$1"
  git commit -qm "$1"
  git rev-parse HEAD
}
printf 'backups/\n' >.gitignore
git add .gitignore
older=$(commit README.md)
base=$(commit docs/base.md)
git clone -q "$tmp/origin" "$tmp/template"
next=$(commit docs/next.md)
migration=$(commit backend/alembic/versions/0009_x.py)
git checkout -q -b side "$base"
side=$(commit docs/side.md)
git checkout -q main

fails=0
case_name=
n=0

setup() {
  case_name=$1
  n=$((n + 1))
  APP="$tmp/app-$n"
  state="$tmp/state-$n"
  cp -R "$tmp/template" "$APP"
  mkdir "$state"
  : >"$state/calls"
  export APP state
}

deploy() {
  status=0
  out=$(cd "$tmp" && PATH="${search_path:-$tmp/bin:$PATH}" SSH_ORIGINAL_COMMAND="$1" \
    sh "$script" "$APP" https://habit.example 2>&1) || status=$?
}

check() {
  what=$1
  shift
  if ! "$@" >/dev/null 2>&1; then
    echo "FAIL $case_name: $what"
    printf '%s\n' "${out:-}" | sed 's/^/    | /'
    fails=1
  fi
}

head_is() { [ "$(git -C "$APP" rev-parse HEAD)" = "$1" ] && [ "$(git -C "$APP" symbolic-ref --short HEAD)" = main ]; }
called() { grep -qF -- "$1" "$state/calls"; }
not_called() { ! called "$1"; }
untouched() { head_is "$base" && [ ! -s "$state/calls" ] && [ ! -e "$APP/backups" ]; }
backups() { find "$APP/backups" -type f 2>/dev/null | wc -l | tr -d ' '; }
backup_count() { [ "$(backups)" = "$1" ]; }
quiet_output() {
  case $out in *"$APP"* | *hunter2*) return 1 ;; esac
}

finish() {
  check "never takes the stack down" sh -c '! grep -qE "^compose down" "$state/calls"'
  check "no server details in output" quiet_output
}

nl='
'
upper=$(echo "$next" | tr 'a-f' 'A-F')
for request in "" "deploy" "deploy " "deploy abc123" "deploy main" "deploy $upper" \
  "deploy ${next}0" "deploy  $next" " deploy $next" "deploy $next " "deploy $next extra" \
  "deploy $next; id" "deploy $next && id" "deploy \$(id)" "deploy $next${nl}id" \
  "deploy $next$nl" "backup $next" "$next"; do
  setup "refuses request '$request'"
  deploy "$request"
  check "exits non-zero" test "$status" != 0
  check "touches nothing" untouched
  check "does not even fetch" sh -c "! git -C '$APP' cat-file -e $next"
  finish
done

setup "refuses a commit that is not on origin/main"
deploy "deploy $side"
check "exits non-zero" test "$status" != 0
check "touches nothing" untouched
finish

setup "refuses an unknown commit"
deploy "deploy 0000000000000000000000000000000000000000"
check "exits non-zero" test "$status" != 0
check "touches nothing" untouched
finish

setup "refuses a checkout that is not on main"
git -C "$APP" checkout -q --detach
deploy "deploy $next"
check "exits non-zero" test "$status" != 0
check "does not call docker" test ! -s "$state/calls"
check "leaves HEAD" test "$(git -C "$APP" rev-parse HEAD)" = "$base"
finish

setup "an older commit is a no-op"
deploy "deploy $older"
check "exits zero" test "$status" = 0
check "touches nothing" untouched
finish

setup "another deploy holds the lock"
: >"$state/locked"
deploy "deploy $next"
check "exits non-zero" test "$status" != 0
check "says so" sh -c 'printf "%s" "$1" | grep -qx "deploy: another deploy is running, nothing was changed"' - "$out"
check "touches nothing" untouched
check "does not even fetch" sh -c "! git -C '$APP' cat-file -e $next"
finish

setup "a server without flock"
search_path="$tmp/noflock"
deploy "deploy $next"
search_path=
check "exits non-zero" test "$status" != 0
check "says so" sh -c 'printf "%s" "$1" | grep -qx "deploy: flock is not installed, nothing was changed"' - "$out"
check "touches nothing" untouched
check "does not even fetch" sh -c "! git -C '$APP' cat-file -e $next"
finish

case_name="compose file"
check "gives frontend a healthcheck, without which --wait only sees it running" awk \
  '/^[^ #]|^  [^ #]/ { service = $1 } service == "frontend:" && $1 == "healthcheck:" { found = 1 } END { exit !found }' \
  "$compose"

setup "happy path"
deploy "deploy $next"
check "exits zero" test "$status" = 0
check "moves main to the commit" head_is "$next"
check "writes one backup" backup_count 1
check "names the backup" sh -c "ls '$APP'/backups | grep -qE '^habitflow-[0-9]{8}-[0-9]{6}-$(printf %.7s "$next")\.db$'"
check "backup holds the stream" test "$(cat "$APP"/backups/*.db 2>/dev/null)" = "database bytes"
check "backup is private" sh -c "ls -l '$APP'/backups/*.db | grep -q '^-rw-------'"
check "checked out files stay readable" sh -c "ls -l '$APP/docs/next.md' | grep -q '^-rw-r--r--'"
check "backs up without needing a running api" called "compose run --rm --no-deps -T api python -c"
check "builds with the commit" called "compose build [GIT_SHA=$next]"
check "locks a file under .git" test -f "$APP/.git/habitflow-deploy.lock"
check "starts the api and frontend alone first" sh -c 'grep "^compose up " "$state/calls" | head -n 1 | grep -qF "compose up -d --wait --no-deps api frontend [GIT_SHA=$1]"' - "$next"
check "then starts the rest and waits" called "compose up -d --wait [GIT_SHA=$next]"
check "reloads nginx" called "compose exec -T nginx nginx -s reload"
check "backs up before building" sh -c 'head -n 1 "$state/calls" | grep -q "^compose run "'
check "probes the local server by its public name" grep -qF -- \
  "--resolve habit.example:443:127.0.0.1 --resolve habit.example:80:127.0.0.1" "$state/curls"
check "wants five passes" test "$(cat "$state/probes")" = 5
finish

setup "redeploying the running commit"
deploy "deploy $base"
check "exits zero" test "$status" = 0
check "keeps HEAD" head_is "$base"
check "backs up and rebuilds" called "compose build [GIT_SHA=$base]"
finish

setup "a dropped connection does not stop the deploy half way"
{
  /bin/sleep 1
  deploy_status=0
  PATH="$tmp/bin:$PATH" SSH_ORIGINAL_COMMAND="deploy $next" \
    sh "$script" "$APP" https://habit.example 2>&1 || deploy_status=$?
  echo "$deploy_status" >"$state/status"
} | true
out=
check "finishes" test "$(cat "$state/status" 2>/dev/null)" = 0
check "reaches the reload" called "compose exec -T nginx nginx -s reload"
finish

setup "backup failure"
: >"$state/fail-backup"
deploy "deploy $next"
check "exits non-zero" test "$status" != 0
check "keeps HEAD" head_is "$base"
check "does not build" not_called "compose build"
check "leaves no partial file" backup_count 0
finish

setup "empty backup"
: >"$state/empty-backup"
deploy "deploy $next"
check "exits non-zero" test "$status" != 0
check "keeps HEAD" head_is "$base"
check "does not build" not_called "compose build"
check "leaves no empty file" backup_count 0
finish

setup "local edits in the way"
mkdir -p "$APP/docs"
echo mine >"$APP/docs/next.md"
deploy "deploy $next"
check "exits non-zero" test "$status" != 0
check "keeps HEAD" head_is "$base"
check "keeps the local file" test "$(cat "$APP/docs/next.md")" = mine
check "does not build" not_called "compose build"
finish

setup "build failure"
echo "$next" >"$state/fail-build"
deploy "deploy $next"
check "exits non-zero" test "$status" != 0
check "moves main back" head_is "$base"
check "does not restart anything" not_called "compose up"
check "keeps the backup" backup_count 1
finish

rolled_back() {
  check "exits non-zero" test "$status" != 0
  check "moves main back" head_is "$base"
  check "rebuilds the previous commit" called "compose build [GIT_SHA=$base]"
  check "starts it" test "$(cat "$state/running" 2>/dev/null)" = "$base"
  check "reloads nginx for it" called "compose exec -T nginx nginx -s reload [GIT_SHA=$base]"
  check "keeps the backup" backup_count 1
  finish
}

for failure in fail-up fail-reload fail-bot stale-health bad-root; do
  setup "$failure without a migration"
  echo "$next" >"$state/$failure"
  deploy "deploy $next"
  rolled_back
done

for service in api frontend; do
  setup "$service that does not start leaves the other services alone"
  echo "$next" >"$state/fail-$service"
  deploy "deploy $next"
  check "never runs the full up for it" not_called "compose up -d --wait [GIT_SHA=$next]"
  rolled_back
done

setup "health that does not hold for five probes"
echo 4 >"$state/healthy-for"
deploy "deploy $next"
check "gives up after a bounded number of probes" test "$(cat "$state/probes")" -le 100
rolled_back

for service in api frontend; do
  setup "$service that does not start with a migration"
  echo "$migration" >"$state/fail-$service"
  deploy "deploy $migration"
  check "exits non-zero" test "$status" != 0
  check "never runs the full up" not_called "compose up -d --wait [GIT_SHA="
  check "keeps the new commit" head_is "$migration"
  check "says it did not roll back" sh -c 'printf "%s" "$1" | grep -q "NOT rolled back"' - "$out"
  finish
done

for failure in fail-up stale-health; do
  setup "$failure with a migration"
  echo "$migration" >"$state/$failure"
  deploy "deploy $migration"
  check "exits non-zero" test "$status" != 0
  check "keeps the new commit" head_is "$migration"
  check "does not rebuild the old one" not_called "[GIT_SHA=$base]"
  check "says it did not roll back" sh -c 'printf "%s" "$1" | grep -q "NOT rolled back"' - "$out"
  check "leaves nginx running for the other apps" called "compose up -d --no-deps nginx"
  check "keeps the backup" backup_count 1
  finish
done

setup "rollback whose api does not start"
echo "$next" >"$state/fail-up"
echo "$base" >"$state/fail-api"
deploy "deploy $next"
check "exits non-zero" test "$status" != 0
check "says so" sh -c 'printf "%s" "$1" | grep -q "ROLLBACK FAILED"' - "$out"
check "never runs the full up for the old commit" not_called "compose up -d --wait [GIT_SHA=$base]"
finish

setup "rollback that fails too"
echo "$next" >"$state/fail-up"
echo "$base" >"$state/fail-build"
deploy "deploy $next"
check "exits non-zero" test "$status" != 0
check "says so" sh -c 'printf "%s" "$1" | grep -q "ROLLBACK FAILED"' - "$out"
check "leaves nginx running for the other apps" called "compose up -d --no-deps nginx"
finish

[ "$fails" = 0 ] && echo "deploy: all cases passed"
exit "$fails"
