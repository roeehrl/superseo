#!/usr/bin/env bash
# Makes everything again that is generated and committed, and fails where that is not what stands here (chapter 26
# sections 3 and 4): the registry, the description of the API, the screens, the words, the lists of what is unbuilt,
# the types of the database. It needs PostgreSQL, and it writes into the working tree.
#
#   bash scripts/ci/generated.sh
#
# A difference has to be committed on purpose, so that a review sees it. To put it right, run this and commit.
set -euo pipefail
cd "$(dirname "$0")/../.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# In a tree with changes of its own only what this script changed counts.
state() { git ls-files --cached --others --exclude-standard -z | sort -z | xargs -0 -r sha256sum 2>/dev/null || true; }
state >"$work/before"

# The contracts come first, and the apps last: each of these reads what the ones before it wrote.
pnpm --filter @superseo/api-contract generate
pnpm --filter @superseo/api-contract generate:openapi
pnpm --filter @superseo/i18n generate
mapfile -t others < <(node -e '
  const known = ["@superseo/api-contract", "@superseo/i18n"];
  for (const path of fs.globSync("{packages,services,apps}/*/package.json").sort().reverse()) {
    const { name, scripts = {} } = JSON.parse(fs.readFileSync(path, "utf8"));
    if (scripts.generate !== undefined && !known.includes(name)) console.log(name);
  }')
for name in "${others[@]}"; do pnpm --filter "$name" generate; done
pnpm --filter @superseo/db codegen

state >"$work/after"
if ! cmp --silent "$work/before" "$work/after"; then
  echo 'Generated and not committed:' >&2
  diff "$work/before" "$work/after" | sed -n 's/^[<>] [0-9a-f]*  /  /p' | sort -u >&2
  [ "${GITHUB_ACTIONS:-}" != true ] || git --no-pager diff --stat
  exit 1
fi
echo 'All that is generated is as it is committed.'
