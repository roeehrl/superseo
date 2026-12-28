#!/usr/bin/env bash
# The end-to-end flows of one app on its web build, against the real servers (chapter 26 section 5):
#
#   bash scripts/with-lock.sh bash scripts/ci/e2e/run.sh <app|admin> [<words of a file> ...]
#
# PostgreSQL and Redis are up already. E2E_BUILD=keep takes the builds that are there. The driver of the browser is
# told no name of a proxy: every name outside is answered by the test, or by nobody.
set -euo pipefail
cd "$(dirname "$0")/../../.."
export E2E_APP="${1:?app or admin}"
shift
report="apps/$E2E_APP/dist/e2e.json"
rm -f "$report"
code=0
pnpm --filter "@superseo/$E2E_APP" exec playwright test --config ../../scripts/ci/e2e/playwright.config.js "$@" || code=$?
if [ -s "$report" ]; then
  summary_line="$(
    # shellcheck disable=SC2016  # it is JavaScript
    node -p '
      const { stats } = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      `End to end, ${process.argv[2]}: ${stats.expected} passed, ${stats.unexpected} failed, ${stats.skipped} skipped, ${Math.round(stats.duration / 1000)} s`
    ' "$report" "$E2E_APP"
  )"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    printf '%s\n' "$summary_line" >>"$GITHUB_STEP_SUMMARY"
  else
    printf '%s\n' "$summary_line"
  fi
fi
exit "$code"
