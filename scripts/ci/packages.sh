#!/usr/bin/env bash
# Looks up every package of the lock file in the database of known faults, osv.dev (chapter 26 section 13).
#
#   bash scripts/ci/packages.sh
#
# A fault without a line in scripts/ci/osv-scanner.toml fails, whatever its severity. A line there has a reason and a
# date on which it ends, so that it is looked at again.
set -euo pipefail
cd "$(dirname "$0")/../.."
osv-scanner scan source --lockfile pnpm-lock.yaml --config scripts/ci/osv-scanner.toml --format markdown |
  tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
