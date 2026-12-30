#!/usr/bin/env bash
# Runs the fast CI gates before a push, plus screen/email picture verification whenever UI files changed.
#
#   bash scripts/pre-push.sh
#   pnpm prepush
set -euo pipefail
cd "$(dirname "$0")/.."

zero=0000000000000000000000000000000000000000
if [ ! -t 0 ]; then
  saw_ref=0
  has_push=0
  while read -r _local_ref local_oid _remote_ref _remote_oid; do
    saw_ref=1
    if [ "${local_oid:-$zero}" != "$zero" ]; then
      has_push=1
    fi
  done
  if [ "$saw_ref" -eq 1 ] && [ "$has_push" -eq 0 ]; then
    exit 0
  fi
fi

base="$(git merge-base HEAD origin/main 2>/dev/null || git merge-base HEAD main 2>/dev/null || git rev-parse HEAD)"

export CI_TOOLS="${CI_TOOLS:-${TMPDIR:-/tmp}/superseo-ci-tools}"
bash scripts/ci/tools.sh actionlint zizmor shellcheck gitleaks osv-scanner
export PATH="$CI_TOOLS:$PATH"

pnpm lint
node scripts/ci/pins.ts
node scripts/ci/switched-off.ts
bash scripts/ci/workflows.sh
pnpm typecheck
node scripts/check-conventions.ts
pnpm --filter @superseo/i18n test test/keys.test.ts
node scripts/ci/breaking.ts "$base"
bash scripts/ci/secrets.sh "$base"
bash scripts/ci/packages.sh

ui_pattern='^(apps/[^/]+/(src|app|public|entry\.ts|app\.config\.ts|metro\.config\.js)|packages/(ui|screens)/src/|packages/ui/fonts/|packages/i18n/src/catalog/|services/worker/src/notifier/mail/)'
test_pattern='(\.test\.tsx?$|/(test|testing)/)'
changed="$({
  git diff --name-only "$base"..HEAD
  git diff --name-only HEAD
} | sort -u)"

if printf '%s\n' "$changed" | grep -E "$ui_pattern" | grep -vqE "$test_pattern"; then
  bash scripts/check-pictures.sh
fi
