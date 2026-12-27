#!/bin/sh
# The programs of the image superseo/app (25 sections 2 and 5). The first word names one, the rest is given to it.
set -eu
program="${1:-help}"
[ "$#" -eq 0 ] || shift

case "$program" in
  api) export ROUTE_TABLE=main; exec node /app/services/api/src/main.ts ;;
  admin) export ROUTE_TABLE=admin; exec node /app/services/api/src/main.ts ;;
  worker)
    # What a check was reading when the last one was stopped short.
    rm -rf /tmp/superseo-* 2>/dev/null || true
    exec node /app/services/worker/src/main.ts
    ;;
  # The release step of 25 section 7: the schema, the queue and the seed, and then who may sign in to the database.
  migrate)
    node /app/services/db/src/cli.ts migrate
    exec node /app/infra/images/app/logins.ts
    ;;
  # What the deploy script asks before it: which migrations wait, and whether one of them is destructive.
  migrations) exec node /app/services/db/src/cli.ts status ;;
  backup) exec node /app/services/worker/src/backup/main.ts "$@" ;;
  ops) export ROUTE_TABLE=admin; exec node /app/services/api/src/ops.ts "$@" ;;
  # After the master key has changed: every data key is wrapped again (24 section 8).
  rewrap) exec node /app/services/api/src/domain/secrets/rewrap.ts ;;
  # The secrets that the platform makes for itself, into a folder. Before the first start.
  secrets) exec node /app/infra/images/app/secrets.ts "$@" ;;
  *)
    echo 'superseo/app <api | admin | worker | migrate | migrations | backup | ops ... | rewrap | secrets <folder>>' >&2
    [ "$program" = help ] || exit 2
    ;;
esac
