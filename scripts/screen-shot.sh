#!/usr/bin/env bash
# A screen beside its mockup, at the same size, with the sample world. Whoever reviews a screen reads both
# pictures and lists what differs.
#
#   bash scripts/screen-shot.sh <Name>...              Main, ProductPlan, PhoneToday, AdminOperations
#   bash scripts/screen-shot.sh --night Main
#   bash scripts/screen-shot.sh --as sam Approvals     as another person of the sample world
#   bash scripts/screen-shot.sh --as support AdminConnectors     and of the staff, for the admin app
#   bash scripts/screen-shot.sh --as nobody SignIn     without a session, as a page of the sign-in always is
#   bash scripts/screen-shot.sh --app admin SignIn     where both apps have a page of that name; else the main app
#   bash scripts/screen-shot.sh --at '/approvals?tab=done' Approvals
#
#   bash scripts/screen-shot.sh --sample Approvals      over the whole sample world, whatever e2e/shots has
#
# The page shows the sample world, and an address with an id opens the record that the mockup shows. Another one
# is said with --at. Where e2e/shots/<Name>.ts of the screen's app is there, its records are shown instead, over
# organizations that have no work yet: `export default fill`, where `const fill: Fill = async (platform) => { ... }`.
#
# It writes apps/app/dist/shots/<Name>.{mockup,app,both}.png, which git ignores, and prints what the page did wrong.
# E2E_BUILD=keep takes the web build that is there. It waits for the heavy lock and leaves nothing running.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ "$#" -eq 0 ]; then
  sed -n '2,21s/^# \{0,1\}//p' "${BASH_SOURCE[0]}"
  exit 2
fi
exec bash "$here/with-lock.sh" node "$here/../apps/app/e2e/support/shots.ts" "$@"
