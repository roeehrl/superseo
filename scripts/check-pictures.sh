#!/usr/bin/env bash
# Captures compact thumbnails of every built screen (main Simple, main Power, admin) and the three
# notifier emails (EmailStop, EmailNeedsYou, EmailDigest) from the sample seed, then checks them
# against apps/app/e2e/pictures (or updates the committed baseline with --update).
#
#   bash scripts/check-pictures.sh           compare fresh captures against committed baselines
#   bash scripts/check-pictures.sh --update  refresh committed baselines in apps/app/e2e/pictures
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/.." && pwd)"

if [ "${1:-}" = "--update" ]; then
  bash "$here/with-lock.sh" node "$root/apps/app/e2e/support/pictures.ts" --update
  exec pnpm --filter @superseo/app test test/pictures-diff.test.ts
fi

if [ "$#" -gt 0 ]; then
  echo "Usage: bash scripts/check-pictures.sh [--update]" >&2
  exit 2
fi

bash "$here/with-lock.sh" node "$root/apps/app/e2e/support/pictures.ts"
COMPARE_CURRENT_PICTURES=1 exec pnpm --filter @superseo/app test test/pictures-diff.test.ts
