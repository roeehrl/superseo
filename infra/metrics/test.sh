#!/usr/bin/env bash
# Checks the configuration of the metrics store, and tries every rule over the invented series of tests/, with the rule
# tester of the store's own image (the one of compose.metrics.yml). It also tries superseo-watch.
#
#   bash infra/metrics/test.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
image="$(sed -n 's/^ *image: \(prom\/prometheus:.*\)$/\1/p' "$here/../compose.metrics.yml")"
node "$here/check.ts"
python3 "$here/tests/watch_test.py"
promtool() {
  docker run --rm --network none --entrypoint promtool --workdir /tests \
    --volume "$here/prometheus:/etc/prometheus:ro" --volume "$here/tests:/tests:ro" "$image" "$@"
}
promtool check config --lint=all /etc/prometheus/prometheus.yml
cd "$here/tests"
promtool test rules ./*.yml
