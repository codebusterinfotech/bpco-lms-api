#!/usr/bin/env bash
# Run as root on the BPCO server, in this folder: installs or updates the release script (SW50).
# nginx (once, by hand, in the server block of bpcolms-api.codebuster.io):
#   location /deploy-status/ { alias /var/lib/bpco-deploy/status/; default_type text/plain; add_header Cache-Control no-store; }
set -euo pipefail
cd "$(dirname "$0")"
bash -n pull-releases.sh
install -o root -g root -m 755 pull-releases.sh /usr/local/bin/bpco-pull-releases
install -o root -g root -m 644 bpco-releases.service bpco-releases.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now bpco-releases.timer
systemctl list-timers bpco-releases.timer --no-pager
