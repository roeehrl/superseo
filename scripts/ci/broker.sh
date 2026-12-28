#!/usr/bin/env bash
# The broker, the runner and their images (chapter 26 sections 5 and 16), on a machine of GitHub:
#
#   bash scripts/ci/broker.sh prepare    what the suite needs of the machine. It changes the machine: only on GitHub
#   bash scripts/ci/broker.sh suite      the suite, with a real browser in its jail
#   bash scripts/ci/broker.sh images     the two images as they run. It needs Docker
#
# `suite` and `images` run as root, because the jail makes users and mounts of its own. PostgreSQL and Redis are up.
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${1:-}" in
  prepare)
    [ "${GITHUB_ACTIONS:-}" = true ] || { echo 'This changes the machine. It is for a machine of GitHub' >&2; exit 2; }
    sudo apt-get update --quiet
    sudo apt-get install --yes --quiet --no-install-recommends bubblewrap xvfb xauth ffmpeg
    # Ubuntu 24.04 gives a program no namespaces of its own unless a profile names it. The server has Debian's kernel
    # settings, and the images have the right rules: here the whole machine lives for one job.
    if [ -e /proc/sys/kernel/apparmor_restrict_unprivileged_userns ]; then
      sudo sysctl --write kernel.apparmor_restrict_unprivileged_userns=0
    fi
    sudo mkdir -p /opt/pw-browsers
    sudo env "PATH=$PATH" PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers \
      pnpm --filter @superseo/app exec playwright install --with-deps chromium
    sudo chmod -R a+rX /opt/pw-browsers
    path="$(cd apps/app && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node -p 'require("@playwright/test").chromium.executablePath()')"
    [ -x "$path" ] || { echo "Playwright has no Chromium at $path" >&2; exit 1; }
    echo "TEST_CHROMIUM=$path" >>"$GITHUB_ENV"
    ;;
  suite) node scripts/ci/test.ts broker ;;
  images) pnpm --filter @superseo/broker test:images ;;
  *) sed -n '2,9s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
esac
