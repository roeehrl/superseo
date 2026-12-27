#!/usr/bin/env bash
# The whole suite of the broker in a Linux container, for a machine that has no jail of its own, such as a Mac. A
# browser session is made of namespaces and an X server, so on macOS most of the suite is skipped.
#
#   bash scripts/broker-tests.sh                 the suite as the pipeline runs it: a test that is skipped fails it
#   bash scripts/broker-tests.sh <words> ...     the test files with these words in their path. -t <name> for one test
#   bash scripts/broker-tests.sh clean           removes the two images that it keeps for the next time
#
# It needs Docker, and nothing of this machine: PostgreSQL and Redis come up beside it, and all of it goes away again.
# On a Debian with the programs of `broker.sh prepare`, `pnpm --filter @superseo/broker test` is the shorter way.
set -euo pipefail
cd "$(dirname "$0")/.."
machine=superseo-test/broker:machine tests=superseo-test/broker:tests
if [ "${1:-}" = clean ]; then
  docker image rm --force "$tests" "$machine"
  exit
fi

name="superseo-broker-tests-$$"
# The services know where they are by their name and their network, for `up` and for `down`.
export SERVICES_NAME="$name" SERVICES_NETWORK="container:$name"
end() {
  bash scripts/ci/services.sh down
  docker rm --force --volumes "$name" >/dev/null 2>&1 || true
  # The image of the run before this one, which lost its name to the new one.
  docker image prune --force --filter label=dev.superseo.tests=broker >/dev/null 2>&1 || true
}
trap end EXIT
trap 'exit 130' INT TERM HUP

nimerpay="$(realpath node_modules/nimerpay-sdk 2>/dev/null)" || {
  echo 'The packages are not installed here: bash scripts/install.sh' >&2
  exit 1
}
docker build --file services/broker/Dockerfile --target machine --tag "$machine" .
docker build --file services/broker/test/Dockerfile --build-arg "MACHINE=$machine" \
  --build-context "nimerpay=$nimerpay" --tag "$tests" .

# Ubuntu lets a program make namespaces only under an AppArmor profile that names them, and Chromium's own sandbox needs
# them inside our jail. Its profile `chrome` does that for this one container, and no setting of the machine changes.
# The virtual machine of Docker on a Mac can be an Ubuntu (Colima). Elsewhere the option is that of the README.
apparmor=unconfined
restricted=/proc/sys/kernel/apparmor_restrict_unprivileged_userns
if [ "$(docker run --rm "$machine" sh -c "cat $restricted 2>/dev/null || true")" = 1 ]; then apparmor=chrome; fi

# Root, as in the pipeline, because the updater installs for a whole machine. The options are those of the images.
# /dev/shm is the /work of production, and Docker gives it 64 MB.
docker run --detach --init --name "$name" --shm-size 2g --security-opt seccomp=infra/runner/seccomp.json \
  --security-opt systempaths=unconfined --security-opt "apparmor=$apparmor" "$tests" sleep infinity >/dev/null
bash scripts/ci/services.sh up

# The two variables are of the released images. No test has them on a machine of its own.
run=(docker exec "$name" env -u NODE_ENV -u RELEASE)
if [ "$#" = 0 ]; then
  "${run[@]}" bash scripts/ci/broker.sh suite
else
  "${run[@]}" pnpm --filter @superseo/broker test "$@"
fi
