#!/usr/bin/env bash
# SW50: the BPCO server fetches its releases from GitHub itself.
#
# Why: now and then GitHub's machines cannot reach the server at all, so an upload fails. The way
# from the server to GitHub works. The workflow of each app puts the finished build in the branch
# `bpco-release` of its repo (one commit, replaced each time). This script runs every minute as
# `deploy` (bpco-releases.timer), looks at the three branches and installs what is new, the API first.
#
# A release that cannot be fetched or prepared is tried again at the next runs, 3 times in all. A
# release that was switched on and is not healthy is switched back and not tried again. In both cases
# the site stays on the release before. Migrations are not undone (they are additive).
#
# $STATE/status/<app>.txt says "<release commit> <installing|live|failed> <source commit> <time>".
# nginx shows it at /deploy-status/ and the workflow waits for it. Log: journalctl -u bpco-releases
#
# This file is installed on the server by hand (install.sh); a push does not change it there.
set -uo pipefail
umask 022

ROOT="${BPCO_ROOT:-/var/www/bpco-lms}"
STATE="${BPCO_STATE:-/var/lib/bpco-deploy}"
REPOS="${BPCO_REPOS:-https://github.com/codebusterinfotech/bpco-lms-}"
HEALTH_TRIES="${BPCO_HEALTH_TRIES:-30}"
BRANCH=refs/heads/bpco-release
TRIES=3
NOT_HEALTHY=10

mkdir -p "$STATE/status"
# One run at a time: a deploy can take longer than a minute.
exec 9>"$STATE/lock"
flock -n 9 || exit 0

say() { echo "$app: $*"; }
status() { # state, source commit
  echo "$commit $1 $2 $(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$STATE/status/$app.tmp" && mv -f "$STATE/status/$app.tmp" "$STATE/status/$app.txt"
}
switch_to() { ln -sfn "$1" "$BASE/current.tmp" && mv -Tf "$BASE/current.tmp" "$BASE/current"; }
# The newest 5 releases stay. Only called after a switch, so the live one is the newest.
clean_up() { ls -1d "$BASE"/releases/*/ | sort | head -n -5 | xargs -r rm -rf; }

install_site() { # text that index.html must have
  test -s "$REL/index.html" || { say "index.html is missing"; return 1; }
  grep -q "$1" "$REL/index.html" || { say "index.html is not built for this address"; return 1; }
  switch_to "$REL"
}
install_learner() { install_site '<base href="/"'; }
install_admin() { install_site '<base href="/admin/"'; }

restart_api() {
  # 9>&-: the lock must not stay with a program that goes on running.
  pm2 reload bpco-lms-api --update-env 9>&- \
    || pm2 start "$BASE/current/dist/main.js" --name bpco-lms-api --cwd "$BASE/current" --time 9>&-
  pm2 save 9>&-
}
# 200 from the health check, served by the process running in $1.
healthy() {
  local code='' pid=''
  for _ in $(seq 1 "$HEALTH_TRIES"); do
    code="$(curl -s -m 10 -o /dev/null -w '%{http_code}' -H 'Host: bpcolms-api.codebuster.io' -H 'Accept: application/json' "http://127.0.0.1:${PORT:-3001}/api/v1/health" || true)"
    pid="$(pm2 pid bpco-lms-api 9>&- || true)"
    if [ "$code" = 200 ] && [ -n "$pid" ] && [ "$(readlink -f "/proc/$pid/cwd")" = "$1" ]; then return 0; fi
    sleep 2
  done
  say "health check failed (last status: ${code:-none})"
  return 1
}
install_api() {
  local PORT PREV
  test -f "$BASE/shared/.env" || { say "missing $BASE/shared/.env"; return 1; }
  test -s "$REL/dist/main.js" || { say "dist/main.js is missing"; return 1; }
  mkdir -p "$BASE/shared/uploads"
  cd "$REL" || return 1
  ln -sfn "$BASE/shared/.env" .env
  ln -sfn "$BASE/shared/uploads" uploads
  npm ci --omit=dev || return 1

  # Migrations before the switch so the new code meets the new schema.
  # Both are additive + idempotent (public schema, then the workspace).
  node dist/database/run-migrations.js || return 1
  node dist/database/migrate-tenants.js || return 1

  PORT="$(grep -E '^PORT=' "$BASE/shared/.env" | cut -d= -f2 | tr -d '[:space:]')"
  PREV="$(readlink -f "$BASE/current" || true)"
  switch_to "$REL"
  restart_api
  healthy "$REL" && return 0
  if [ -n "$PREV" ] && [ "$PREV" != "$REL" ] && [ -d "$PREV" ]; then
    say "switching back to $PREV"
    switch_to "$PREV"
    restart_api
    healthy "$PREV" || say "the release before is not healthy either"
  fi
  return "$NOT_HEALTHY"
}

deploy() {
  local repo="$REPOS$app.git" git="$STATE/$app.git" tried=0 source code
  BASE="$ROOT/$app"
  commit="$(timeout 30 git ls-remote "$repo" "$BRANCH" | cut -f1)" || { say "GitHub does not answer"; return; }
  [ -n "$commit" ] || return # nothing published yet
  [ "$commit" != "$(cat "$STATE/$app.done" 2>/dev/null)" ] || return
  read -r seen tried < <(cat "$STATE/$app.tries" 2>/dev/null; echo) || true
  [ "${seen:-}" = "$commit" ] || tried=0

  [ -d "$git" ] || git init -q --bare "$git"
  if ! timeout 300 git -C "$git" fetch -q --depth 1 "$repo" "+$BRANCH:refs/release"; then say "could not fetch"; return; fi
  commit="$(git -C "$git" rev-parse refs/release)"
  source="$(git -C "$git" show refs/release:release.txt 2>/dev/null | head -c 40)"
  tried=$((tried + 1))
  echo "$commit $tried" > "$STATE/$app.tries"
  if [[ ! "$source" =~ ^[0-9a-f]{40}$ ]]; then
    say "release.txt has no commit in it"
    status failed unknown; echo "$commit" > "$STATE/$app.done"
    return
  fi

  REL="$BASE/releases/$(date -u +%Y%m%d%H%M%S)-${source:0:7}"
  say "installing $source (try $tried)"
  status installing "$source"
  (
    set -o pipefail
    mkdir -p "$REL" && git -C "$git" archive refs/release | tar -x -C "$REL" || exit 1
    "install_$app"
  )
  code=$?
  if [ "$code" = 0 ]; then
    echo "$commit" > "$STATE/$app.done"
    status live "$source"
    clean_up
    git -C "$git" gc -q --prune=now 2>/dev/null
    say "live: $(basename "$REL")"
    return
  fi
  # Nothing was switched on, or it was switched back: the folder is of no use.
  [ "$(readlink -f "$BASE/current")" = "$REL" ] || rm -rf "$REL"
  if [ "$code" = "$NOT_HEALTHY" ] || [ "$tried" -ge "$TRIES" ]; then
    say "failed, the release before stays"
    echo "$commit" > "$STATE/$app.done"
    status failed "$source"
  else
    say "failed, trying again at the next run"
  fi
}

for app in api learner admin; do deploy; done
exit 0 # what went wrong is in the log and in the status, app by app
