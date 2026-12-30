#!/usr/bin/env bash
# Installs the workspace's packages, one caller at a time. Arguments go to pnpm:
#   bash scripts/install.sh
#   bash scripts/install.sh --frozen-lockfile
#
# One package is in a private repository: scripts/private-packages.sh says what gives the right to read it.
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
# shellcheck source=private-packages.sh
. scripts/private-packages.sh
pnpm install --prefer-offline "$@"
# pnpm leaves the whole clone of a git package in its store, and that repository is private. A machine that got a key for
# this keeps nothing of it but the package.
[ -z "$private_packages_dir" ] || rm -rf "$(pnpm store path)/tmp"

if [ -z "${CI:-}" ] && git rev-parse --git-dir >/dev/null 2>&1; then
  git config core.hooksPath .githooks
fi
