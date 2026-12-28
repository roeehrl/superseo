#!/usr/bin/env bash
# The suites of a change, with its code and with that of the commit it starts from, at the same time and on the same
# models (chapter 26 section 7.4, point 3). PostgreSQL and Redis are up, and the keys of the providers are set.
#
#   TASKS='["drafter.write"]' bash scripts/ci/evaluate/change.sh <base commit> <folder for the outcomes> [<key>]
#
# <key> is that of plan.ts. When the outcomes in the folder have the same key, nothing is run again.
# <folder>/spent holds what earlier pushes of the change have cost, and gets this run's cost as well. All of it stays under
# EVALUATION_BUDGET_USD, 5 without it.
set -euo pipefail
cd "$(dirname "$0")/../../.."
base="${1:?The commit that the change starts from}" out="${2:?A folder}"
mkdir -p "$out"
key="${3:-}"
if [ -n "$key" ] && [ "$(cat "$out/key" 2>/dev/null)" = "$key" ] && [ -s "$out/mine.json" ]; then
  echo 'Nothing that the suites stand on has changed since the last push, so its outcomes hold.'
  exit 0
fi
rm -f "$out/key" "$out/mine.json" "$out/current.json"
tasks="$(node -p 'JSON.parse(process.env.TASKS).join(",")')"
spent="$(cat "$out/spent" 2>/dev/null || echo 0)"
left="$(node -p 'Math.floor(Number(process.argv[1]) * 1e6) - Number(process.argv[2])' "${EVALUATION_BUDGET_USD:-5}" "$spent")"
if [ "$left" -le 0 ]; then
  echo "This change has spent all that a change may on its suites: $spent millionths of a dollar" >&2
  exit 1
fi
work="$(mktemp -d)"
end() {
  git worktree remove --force "$work/current" 2>/dev/null || true
  git worktree prune
  rm -rf "$work"
}
trap end EXIT

side() { # <checkout> <name>
  node scripts/ci/evaluate/side.ts "$1" "$out/$2.json" "$tasks" --micros "$half"
}
# Before the first version of the suites there is nothing to compare with, and all of the money is for this side.
if git cat-file -e "$base:services/worker/src/jobs/eval.run.ts" 2>/dev/null && git cat-file -e "$base:knowledge/evaluations" 2>/dev/null; then
  half=$((left / 2))
  git worktree add --quiet --detach "$work/current" "$base"
  (cd "$work/current" && env -u ANTHROPIC_API_KEY -u GEMINI_API_KEY bash scripts/install.sh --frozen-lockfile)
  unset NIMERPAY_REPOSITORY_KEY NIMERPAY_REPOSITORY_KEY_FILE
  side "$work/current" current &
  other=$!
else
  unset NIMERPAY_REPOSITORY_KEY NIMERPAY_REPOSITORY_KEY_FILE
  half="$left"
  other=''
fi
code=0
side . mine || code=$?
# What fails on the current version alone does not hold the change back: there is then nothing to compare with.
[ -z "$other" ] || wait "$other" || echo '::warning::The suites could not be run with the current version'
node -p '
  const cost = (path) => (fs.existsSync(path) ? JSON.parse(fs.readFileSync(path, "utf8")).cost_micros : 0);
  Number(process.argv[1]) + cost(`${process.argv[2]}/mine.json`) + cost(`${process.argv[2]}/current.json`)
' "$spent" "$out" >"$out/spent.new"
mv "$out/spent.new" "$out/spent"
# Outcomes hold for the next push only when every suite came to its end.
if [ "$code" = 0 ] && [ -n "$key" ] && ! grep -qE '"state": "(failed|unfinished)"' "$out/mine.json"; then
  echo "$key" >"$out/key"
fi
exit "$code"
