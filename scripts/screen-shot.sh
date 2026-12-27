#!/usr/bin/env bash
# A screen beside its mockup, at the same size, with the sample world. Whoever reviews a screen reads both
# pictures and lists what differs.
#
#   bash scripts/screen-shot.sh <Name>...              Main, ProductPlan, PhoneToday, AdminOperations
#   bash scripts/screen-shot.sh --night Main
#   bash scripts/screen-shot.sh --as sam Approvals     as another person of the sample world
#   bash scripts/screen-shot.sh --as support AdminConnectors     and of the staff, for the admin app
#   bash scripts/screen-shot.sh --at '/approvals?tab=done' Approvals
#
# What the sample world has not is made by e2e/shots/<Name>.ts of the screen's app: `export default fill`, where
# `const fill: Fill = async (platform) => { ... }`. Without that file the page is drawn as good as empty.
#
# It writes apps/app/dist/shots/<Name>.{mockup,app,both}.png, which git ignores, and prints what the page did wrong.
# E2E_BUILD=keep takes the web build that is there. It waits for the heavy lock and leaves nothing running.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ "$#" -eq 0 ]; then
  sed -n '2,16s/^# \{0,1\}//p' "${BASH_SOURCE[0]}"
  exit 2
fi
exec bash "$here/with-lock.sh" node "$here/../apps/app/e2e/support/shots.ts" "$@"
