#!/usr/bin/env bash
# Checks the workflows and the shell scripts of this repository. It needs actionlint, zizmor and shellcheck (tools.sh).
#
#   bash scripts/ci/workflows.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
code=0
actionlint || code=1
# Offline: it asks nobody, and pins.ts sees to the versions. What only looks like a fault is named in the file itself.
zizmor --config scripts/ci/zizmor.yml --offline --no-progress --persona regular .github/workflows scripts/ci/setup/action.yml || code=1
mapfile -t scripts < <(git ls-files --cached --others --exclude-standard 'scripts/*.sh' 'infra/*.sh')
# SC2337 is about a command that writes on after grep has found its line. Ours write one line.
shellcheck --exclude=SC2337 --external-sources --source-path=SCRIPTDIR --severity=warning "${scripts[@]}" || code=1
exit "$code"
