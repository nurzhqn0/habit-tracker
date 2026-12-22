#!/bin/sh
# usage: sh .claude/skills/verify-session/check.sh
# exit 0: as recorded. 1: a result differs from the record. 2: covered code changed. 3: could not run.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)

version=1.7.4
sha256=936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88
url=https://github.com/tlaplus/tlaplus/releases/download/v$version/tla2tools.jar
jar=${XDG_CACHE_HOME:-$HOME/.cache}/habitflow-tla/tla2tools-$version.jar

stop() {
  echo "COULD NOT RUN: $*"
  exit 3
}
hash_of() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }

java -version >/dev/null 2>&1 || stop "java 11 or later is needed"
if [ ! -f "$jar" ]; then
  mkdir -p "$(dirname "$jar")"
  curl -fsSL -o "$jar.part" "$url" || stop "download failed: $url"
  mv "$jar.part" "$jar"
fi
[ "$(hash_of "$jar")" = "$sha256" ] || stop "$jar does not have the pinned sha256, delete it and run again"

out=$(mktemp -d)
differs=0

tlc() {
  mkdir "$out/$1.states"
  code=0
  (cd "$here/model" && java -XX:+UseParallelGC -cp "$jar" tlc2.TLC -workers "$2" \
    -metadir "$out/$1.states" -config "$1.cfg" Session.tla) >"$out/$1.log" 2>&1 || code=$?
  rm -rf "$out/$1.states"
  case $code in 0 | 12) ;; *) cat "$out/$1.log"; stop "TLC exited $code on $1.cfg, see above" ;; esac
}

for config in "$here"/model/holds-*.cfg; do
  name=$(basename "$config" .cfg)
  tlc "$name" auto
  if [ "$code" -eq 0 ]; then
    echo "HOLDS   $name: $(grep -oE '[0-9]+ distinct states' "$out/$name.log" | tail -1)"
  else
    # One worker finds the shortest path every time.
    tlc "$name" 1
    echo "BROKEN  $name: $(sed -n 's/^Error: Invariant \(.*\) is violated.*/\1/p' "$out/$name.log")"
    awk -F'[<: ]+' '/^State [0-9]+: <[A-Za-z]+ line/ { print "          " ++n " " $3 }' "$out/$name.log"
    differs=1
  fi
done

for config in "$here"/model/finding-*.cfg; do
  name=$(basename "$config" .cfg)
  tlc "$name" 1
  if [ "$code" -eq 12 ]; then
    echo "KNOWN   $name: still broken"
  else
    echo "FIXED?  $name: no longer breaks, see 'When a finding is fixed' in SKILL.md"
    differs=1
  fi
done

echo "TLC output, with the values at each step: $out"

changed=
while read -r blob path; do
  now=$(git -C "$root" hash-object "$root/$path" 2>/dev/null) || now=missing
  [ "$now" = "$blob" ] || {
    echo "CHANGED since the model was last confirmed: git diff $blob $path"
    changed=1
  }
done <"$here/covered.txt"

[ "$differs" -eq 0 ] || exit 1
if [ -n "$changed" ]; then
  echo "The results above describe the old code until the model matches the new code."
  exit 2
fi
echo "== SESSION MODEL AS RECORDED"
