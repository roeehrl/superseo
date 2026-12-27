#!/usr/bin/env bash
# Installs the workspace's packages, one caller at a time. Arguments go to pnpm:
#   bash scripts/install.sh
#   bash scripts/install.sh --frozen-lockfile
set -euo pipefail
cd "$(dirname "$0")/.."

lock="${TMPDIR:-/tmp}/superseo-install-$(id -u).lock"
command -v flock >/dev/null || { echo "install.sh needs flock (macOS: brew install flock)." >&2; exit 2; }
exec 9>"$lock"
if ! flock --nonblock 9; then
  echo "Another install is running. Waiting for it."
  flock --timeout 900 9 || { echo "Waited 15 minutes for the install lock." >&2; exit 1; }
fi

if [ "$#" -eq 0 ]; then set -- --no-frozen-lockfile; fi
pnpm install --prefer-offline "$@"
