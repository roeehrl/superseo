#!/usr/bin/env bash
# What the watching needs on the server itself: the journal's limits, and superseo-watch every minute. Run it as root
# once, before `docker compose up`, and again after a release that changed one of these files. It is safe to repeat.
#
#   sudo bash infra/metrics/host/install.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo 'Run it as root.' >&2; exit 1; }
here="$(cd "$(dirname "$0")" && pwd)"
infra="$(cd "$here/../.." && pwd)"
for program in python3 openssl docker journalctl systemctl; do
  command -v "$program" >/dev/null || { echo "$program is not on this server." >&2; exit 1; }
done

# The exporter reads this folder as a user of no name.
install -d -m 0755 /var/lib/superseo /var/lib/superseo/metrics
install -m 0755 "$here/superseo-watch" "$here/superseo-say" /usr/local/bin/

install -d -m 0755 /etc/systemd/journald.conf.d
if ! cmp -s "$infra/logs/journald.conf" /etc/systemd/journald.conf.d/superseo.conf; then
  install -m 0644 "$infra/logs/journald.conf" /etc/systemd/journald.conf.d/superseo.conf
  install -d -g systemd-journal -m 2755 /var/log/journal
  systemctl restart systemd-journald
fi

sed "s#@INFRA@#$infra#g" "$here/superseo-watch.service" >/etc/systemd/system/superseo-watch.service
install -m 0644 "$here/superseo-watch.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now superseo-watch.timer
echo 'Installed. After the stack is up: systemctl start superseo-watch && cat /var/lib/superseo/metrics/watch.prom'
