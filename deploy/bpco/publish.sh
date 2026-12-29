#!/usr/bin/env bash
# SW50, in the workflow: publish.sh <app> <folder with the build>
# Puts the build in the branch `bpco-release` as its only commit, then waits until the server says
# that it is live. Needs GITHUB_SHA, GITHUB_REPOSITORY and GH_TOKEN (contents: write).
set -euo pipefail
app="$1"; dir="$2"
remote="${BPCO_PUBLISH_TO:-https://x-access-token:${GH_TOKEN:-}@github.com/$GITHUB_REPOSITORY.git}"
status_url="${BPCO_STATUS_URL:-https://bpcolms-api.codebuster.io/deploy-status}/$app.txt"
wait_sec="${BPCO_WAIT_SEC:-10}"; rounds="${BPCO_ROUNDS:-60}"

echo "$GITHUB_SHA" > "$dir/release.txt"
git -C "$dir" init -q -b bpco-release
git -C "$dir" add -A -f
git -C "$dir" -c user.name='BPCO release' -c user.email='release@localhost' commit -q -m "Build of $GITHUB_SHA"
git -C "$dir" push -q -f "$remote" bpco-release
commit="$(git -C "$dir" rev-parse HEAD)"
echo "Published $commit. The server looks every minute."

answered=no; state=''
for _ in $(seq 1 "$rounds"); do
  if line="$(curl -sf -m 10 "$status_url")"; then
    answered=yes
    read -r on state _ <<< "$line" || true
    if [ "$on" = "$commit" ]; then
      [ "$state" = live ] && { echo "Live: $GITHUB_SHA"; exit 0; }
      [ "$state" = failed ] && { echo "::error::The server could not install this release; the release before stays live. On the server: journalctl -u bpco-releases"; exit 1; }
    fi
  fi
  sleep "$wait_sec"
done
if [ "$answered" = no ]; then
  # The known fault (SW50): this GitHub machine cannot reach the server. The server fetches the release all the same.
  echo "::warning::The release is published, but this GitHub machine cannot reach the server to see whether it is live. Look at $status_url"
  exit 0
fi
echo "::error::The server did not install this release in time. On the server: journalctl -u bpco-releases"
exit 1
