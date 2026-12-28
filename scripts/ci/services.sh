#!/usr/bin/env bash
# PostgreSQL and Redis for the tests, in containers, from the images that production runs (infra/compose.yml):
#
#   bash scripts/ci/services.sh up      PostgreSQL at 127.0.0.1:5432 and Redis at 127.0.0.1:6379, as scripts/dev-services.sh
#   bash scripts/ci/services.sh down
#
# POSTGRES_PORT and REDIS_PORT move them, for a machine whose own are taken. On a machine of an engineer the services
# are those of scripts/dev-services.sh, and this is not needed. scripts/broker-tests.sh gives them another name with
# SERVICES_NAME, and with SERVICES_NETWORK=container:<name> the network of its container, whose 127.0.0.1 they have then.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
postgres="${SERVICES_NAME:-superseo-ci}-postgres" redis="${SERVICES_NAME:-superseo-ci}-redis"
if [ -n "${SERVICES_NETWORK:-}" ]; then
  # A container in the network of another one publishes no port.
  postgres_at=(--network "$SERVICES_NETWORK") redis_at=(--network "$SERVICES_NETWORK")
else
  postgres_at=(--publish "127.0.0.1:${POSTGRES_PORT:-5432}:5432") redis_at=(--publish "127.0.0.1:${REDIS_PORT:-6379}:6379")
fi
image() { # <word>: the image of infra/compose.yml that begins with it, with its digest
  local found
  found="$(sed -n "s#^ *image: \($1[^ ]*@sha256:[0-9a-f]\{64\}\)\$#\1#p" "$root/infra/compose.yml" | sort -u)"
  [ "$(grep -c . <<<"$found")" = 1 ] || { echo "infra/compose.yml has not one image of $1 with a digest" >&2; exit 1; }
  echo "$found"
}
down() { docker rm --force --volumes "$postgres" "$redis" >/dev/null 2>&1 || true; }
wait_for() { # <name> <command ...>
  local name="$1" try
  shift
  for try in $(seq 1 120); do
    if "$@" >/dev/null 2>&1; then return; fi
    sleep 0.5
  done
  echo "$name did not come up after $try tries" >&2
  docker logs --tail 50 "$name" >&2
  exit 1
}

case "${1:-}" in
  up)
    down
    # Many test processes run side by side, and nothing here outlives the run: the settings of dev-services.sh.
    docker run --detach --name "$postgres" "${postgres_at[@]}" --shm-size 1g \
      --env POSTGRES_USER=superseo_dev --env POSTGRES_PASSWORD=dev --env POSTGRES_DB=postgres "$(image pgvector/pgvector)" \
      postgres -c max_connections=500 -c shared_buffers=512MB -c max_locks_per_transaction=512 \
      -c synchronous_commit=off -c fsync=off -c full_page_writes=off >/dev/null
    docker run --detach --name "$redis" "${redis_at[@]}" "$(image valkey/valkey)" \
      valkey-server --save '' --appendonly no >/dev/null
    # While it prepares its files the image runs a server that only its own socket reaches.
    wait_for "$postgres" docker exec "$postgres" pg_isready --quiet --host 127.0.0.1 --username superseo_dev --dbname postgres
    wait_for "$redis" docker exec "$redis" valkey-cli ping
    missing="$(docker exec "$postgres" psql --no-psqlrc --quiet --tuples-only --no-align --set ON_ERROR_STOP=1 \
      --username superseo_dev --dbname postgres --command "select string_agg(n, ', ') from unnest(array['vector','pg_trgm','citext','pgcrypto']) n where n not in (select name from pg_available_extensions)")"
    [ -z "$missing" ] || { echo "PostgreSQL lacks the extensions: $missing" >&2; exit 1; }
    echo "PostgreSQL is at 127.0.0.1:${POSTGRES_PORT:-5432} and Redis at 127.0.0.1:${REDIS_PORT:-6379}."
    ;;
  down) down ;;
  *) sed -n '2,11s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
esac
