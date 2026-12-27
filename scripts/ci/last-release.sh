#!/usr/bin/env bash
# Prints the commit of the last release that a commit stands on, or nothing where there is none:
#
#   bash scripts/ci/last-release.sh [<commit>]       HEAD without it
#
# A release is a commit that was deployed. The owner's infra/deploy.sh does that, and what remembers it here is the tag
# release/<anything>. Of those that are ancestors, the newest counts. A checkout needs its tags and its history for this.
set -euo pipefail
cd "$(dirname "$0")/../.."
git for-each-ref --merged "${1:-HEAD}" --sort=-creatordate --format='%(objectname) %(*objectname)' 'refs/tags/release/' |
  awk 'NR == 1 { print ($2 == "" ? $1 : $2) }'
