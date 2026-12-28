#!/usr/bin/env bash
# Looks for a secret in commits and in the files as they are (chapter 26 section 13): every commit is scanned.
#
#   bash scripts/ci/secrets.sh [<commit>]     the commits after this one, and the files. All commits without it
#
# What it finds is shown by its place alone, never by its text. A secret that was committed is no secret any more: change
# it where it was issued, and then take it out. What only looks like one gets a line in scripts/ci/gitleaks.toml.
set -euo pipefail
cd "$(dirname "$0")/../.."
base="${1:-}"
common=(--config scripts/ci/gitleaks.toml --redact --no-banner --verbose)
range=HEAD
if [ -n "$base" ] && [ "$base" != 0000000000000000000000000000000000000000 ]; then
  git rev-parse --verify --quiet "$base^{commit}" >/dev/null || { echo "There is no commit $base here" >&2; exit 2; }
  range="$base..HEAD"
fi
status=0
gitleaks git "${common[@]}" --log-opts="$range" . || status=$?
# The files as git has them: a build of this machine is not in the repository.
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
git ls-files --cached --others --exclude-standard -z |
  while IFS= read -r -d '' path; do
    if [ -e "$path" ] || [ -L "$path" ]; then printf '%s\0' "$path"; fi
  done |
  tar --create --null --no-recursion --files-from=- | tar --extract --directory "$work"
(cd "$work" && gitleaks dir "${common[@]}" .) || status=$?
exit "$status"
