#!/usr/bin/env bash
# Tests of pull-releases.sh and publish.sh (SW50), on Linux, in a temporary folder: real git and real
# folders; npm, node, pm2 and curl are stand-ins. Nothing of a real server is touched.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; T="$(mktemp -d)"
cleanup() { [ -f "$T/pid" ] && kill "$(cat "$T/pid")" 2>/dev/null; rm -rf "$T"; }
trap cleanup EXIT
export HOME="$T" GIT_CONFIG_NOSYSTEM=1 T
export BPCO_ROOT="$T/www" BPCO_STATE="$T/state" BPCO_REPOS="$T/repos/" BPCO_HEALTH_TRIES=1
export BPCO_WAIT_SEC=0 BPCO_ROUNDS=3 BPCO_STATUS_URL=http://status GITHUB_REPOSITORY=x/y
REAL_PATH="$PATH"; mkdir -p "$T/bin" "$T/repos" "$T/www/api/shared"
echo 'PORT=3001' > "$T/www/api/shared/.env"
for a in api learner admin; do git init -q --bare "$T/repos/$a.git"; mkdir -p "$T/www/$a/releases"; done
fake() { cat > "$T/bin/$1"; chmod +x "$T/bin/$1"; }
fake npm <<'F'
#!/bin/bash
echo npm >> "$T/calls"; [ ! -f npm-fails ]
F
fake node <<'F'
#!/bin/bash
echo "node $1" >> "$T/calls"
F
fake pm2 <<'F'
#!/bin/bash
case "$1" in
  pid) cat "$T/pid" ;;
  reload|start) echo "pm2 $1" >> "$T/calls"; [ -f "$T/pid" ] && kill "$(cat "$T/pid")" 2>/dev/null
    cd "$(readlink -f "$T/www/api/current")"; sleep 300 >/dev/null 2>&1 & echo $! > "$T/pid" ;;
esac
F
fake curl <<'F'
#!/bin/bash
case "$*" in
  *http://status/*) [ -f "$T/unreachable" ] && exit 28; a="${*: -1}"; cat "$T/state/status/${a##*/}" 2>/dev/null || exit 22 ;;
  *) [ -f "$T/www/api/current/sick" ] && echo 503 || echo 200 ;;
esac
F
export PATH="$T/bin:$REAL_PATH"
bad=0
ok() { local n="$1"; shift; if "$@"; then echo "PASS $n"; else echo "FAIL $n"; bad=1; fi; }
pull() { bash "$HERE/pull-releases.sh" > "$T/log" 2>&1; }
live() { basename "$(readlink -f "$T/www/$1/current")" | cut -d- -f2; }
state() { cut -d' ' -f2 "$T/state/status/$1.txt"; }
count() { grep -c "$1" "$T/calls" 2>/dev/null || true; }
sha() { printf "$1%.0s" $(seq 40); }
# publish <app> <sha letter> [extra file]: like the workflow, and the server looks once in between
publish() {
  local d="$T/build"; rm -rf "$d"; mkdir -p "$d/dist"
  case "$1" in api) echo x > "$d/dist/main.js" ;; admin) echo '<base href="/admin/">' > "$d/index.html" ;; *) echo '<base href="/">' > "$d/index.html" ;; esac
  [ -n "${3:-}" ] && touch "$d/$3"
  [ "${3:-}" = wrong ] && echo '<base href="/other/">' > "$d/index.html"
  (cd "$HERE" && GITHUB_SHA="$(sha "$2")" BPCO_PUBLISH_TO="$T/repos/$1.git" BPCO_ROUNDS="${ROUNDS:-1}" bash publish.sh "$1" "$d") > "$T/publish.log" 2>&1
}

pull; c=$?; ok 'DP-01 nothing published: nothing happens, and that is no fault' [ "$c" = 0 -a ! -e "$T/www/api/current" ]
publish api a; publish learner a; publish admin a; pull
ok 'DP-02 the three apps are installed' [ "$(live api)$(live learner)$(live admin)" = aaaaaaaaaaaaaaaaaaaaa ]
ok 'DP-03 the API: packages, both migrations, one restart; settings and uploads linked' [ "$(count npm)$(count 'node dist')$(count pm2)" = 121 -a -f "$T/www/api/current/.env" -a -d "$T/www/api/current/uploads" ]
ok 'DP-04 the status says live' [ "$(state api) $(state admin)" = 'live live' ]
ok 'DP-05 the lock is free after a deploy (PM2 goes on running)' flock -n "$T/state/lock" true
pull; ok 'DP-06 the same release is not installed again' [ "$(count npm)" = 1 ]
publish api a; pull; ok 'DP-07 the same source published again (Run workflow) is installed again or already there' [ "$(state api)" = live ]
publish api b sick; pull
ok 'DP-08 not healthy: back on the release before, which runs' [ "$(live api) $(state api) $(readlink -f "/proc/$(cat "$T/pid")/cwd")" = "aaaaaaa failed $(readlink -f "$T/www/api/current")" ]
n="$(count pm2)"; pull; ok 'DP-09 not healthy: not tried again' [ "$(count pm2)" = "$n" ]
publish api c npm-fails; pull; s="$(state api)"; pull; pull; n="$(count npm)"; pull
ok 'DP-10 packages fail: 3 tries, then failed; the site stays' [ "$s $(state api) $(live api) $(count npm)" = "installing failed aaaaaaa $n" ]
publish api d; pull; ok 'DP-11 the next good release is installed' [ "$(live api) $(state api)" = 'ddddddd live' ]
publish admin b wrong; pull; pull; pull; ok 'DP-12 a build for another address is refused' [ "$(live admin) $(state admin)" = 'aaaaaaa failed' ]
for x in 1 2 3 4 5 6; do publish learner "$x"; pull; sleep 1; done
ok 'DP-13 the newest 5 are kept, the live one is the newest' [ "$(ls "$T/www/learner/releases" | wc -l) $(live learner)" = '5 6666666' ]
mv "$T/repos/api.git" "$T/repos/away"; publish learner 7; pull; ok 'DP-14 one repo does not answer: the others go on' [ "$(live learner) $(live api)" = '7777777 ddddddd' ]; mv "$T/repos/away" "$T/repos/api.git"
( flock 9; publish learner 8; pull; [ "$(live learner)" = 7777777 ] ) 9>"$T/state/lock"; ok 'DP-15 two runs at once: the second does nothing' [ $? = 0 ]
pull
( sleep 2; pull ) & BPCO_WAIT_SEC=1 ROUNDS=15 publish learner 9; c=$?; wait $!
ok 'DP-16 the workflow waits and passes when it is live' [ "$c" = 0 ]; grep -q '^Live: 9999' "$T/publish.log" || { cat "$T/publish.log"; bad=1; }
( sleep 2; pull ) & BPCO_WAIT_SEC=1 ROUNDS=15 publish api e sick; c=$?; wait $!
ok 'DP-17 the workflow fails when the server could not install it' [ "$c" = 1 ]
publish api f; ok 'DP-18 the server answers but installs nothing: the workflow fails' [ $? = 1 ]
touch "$T/unreachable"; publish api f; c=$?
ok 'DP-19 GitHub cannot reach the server: a warning, not a failure' [ "$c" = 0 ]; grep -q '::warning::' "$T/publish.log" || bad=1
pull; ok 'DP-20 and the release gets there all the same' [ "$(live api)" = fffffff ]
exit "$bad"
