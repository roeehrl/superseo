#!/usr/bin/env bash
# The client of the last release against the API of this commit (chapter 26 sections 4 and 16):
#
#   bash scripts/ci/old-client/run.sh [<release>]
#
# Without a name it takes the last release that this commit stands on. Where there is none, there is no old client. It
# puts that release into a folder beside this one, runs the client's own tests there, and then points that client at
# the servers of this commit. PostgreSQL and Redis are up.
set -euo pipefail
cd "$(dirname "$0")/../../.."
release="${1:-$(bash scripts/ci/last-release.sh)}"
if [ -z "$release" ]; then
  echo 'There is no release yet, so there is no old client.' | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
  exit 0
fi
work="$(mktemp -d)"
end() {
  git worktree remove --force "$work/old" 2>/dev/null || true
  git worktree prune
  rm -rf "$work"
}
trap end EXIT
git worktree add --quiet --detach "$work/old" "$release"
(cd "$work/old" && bash scripts/install.sh --frozen-lockfile)
unset NIMERPAY_REPOSITORY_KEY NIMERPAY_REPOSITORY_KEY_FILE
echo "The client of $release, by its own tests"
(cd "$work/old" && pnpm --filter @superseo/api-client test)
echo "The client of $release, against this commit"
OLD_CLIENT="$work/old" pnpm exec vitest run --config scripts/ci/old-client/vitest.config.ts
echo "The client of the last release, $release, works with this API." >>"${GITHUB_STEP_SUMMARY:-/dev/null}"
