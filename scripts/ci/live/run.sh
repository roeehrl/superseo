#!/usr/bin/env bash
# Asks the real providers, each night (chapter 26 sections 1, 10 and 16).
#
#   bash scripts/ci/live/run.sh models        the suite of the model adapters: ANTHROPIC_API_KEY, GEMINI_API_KEY
#   bash scripts/ci/live/run.sh connectors    the shapes of the connectors' recordings: LIVE_CHECKS (see suite.ts)
#
# What was not checked, and which recording is out of date, goes to the page of the run. No answer of a provider does:
# only names of fields.
set -euo pipefail
cd "$(dirname "$0")/../../.."
part="${1:?models or connectors}"
case "$part" in models | connectors) ;; *) echo "No such part: $part" >&2 && exit 2 ;; esac
LIVE_NOTES="$(mktemp)"
export LIVE_NOTES LIVE_PART="$part"
trap 'rm -f "$LIVE_NOTES"' EXIT
code=0
pnpm exec vitest run --config scripts/ci/live/vitest.config.ts || code=$?
write_summary() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then cat >>"$GITHUB_STEP_SUMMARY"; else cat; fi
}
{
  echo "### Live checks: $part"
  echo
  sort -u "$LIVE_NOTES" | sed 's/^/- /'
  [ -s "$LIVE_NOTES" ] || echo 'Everything was checked, and nothing has changed.'
} | write_summary
if grep -q '^the recording is out of date' "$LIVE_NOTES"; then
  echo '::warning::A recording is out of date. Record it again: packages/connectors/src/core/recording.ts says how.'
fi
exit "$code"
