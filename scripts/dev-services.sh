#!/usr/bin/env bash
# Starts PostgreSQL 16 and Redis on this machine for development and tests. Safe to run again.
#   PostgreSQL  127.0.0.1:5432  superuser superseo_dev, password dev
#   Redis       127.0.0.1:6379
# Debian and Ubuntu: the cluster "16 main" of the postgresql-16 package, run as the user postgres.
# macOS: PostgreSQL 16 and Redis of Homebrew (brew install postgresql@16 redis), run as yourself, with
# pgvector built for that PostgreSQL (make PG_CONFIG="$(brew --prefix postgresql@16)/bin/pg_config" install).
set -euo pipefail

if { [ "${CI:-}" = true ] || { [ -d /etc/postgresql/16/main/conf.d ] && [ ! -w /etc/postgresql/16/main/conf.d ]; }; } \
  && command -v pg_isready >/dev/null 2>&1 \
  && command -v psql >/dev/null 2>&1 \
  && command -v redis-cli >/dev/null 2>&1 \
  && pg_isready --quiet --host 127.0.0.1 --port 5432 \
  && redis-cli -h 127.0.0.1 -p 6379 ping >/dev/null 2>&1 \
  && [ "$(PGPASSWORD=dev psql --no-psqlrc --quiet --tuples-only --no-align --set ON_ERROR_STOP=1 \
    --host 127.0.0.1 --port 5432 --username superseo_dev --dbname postgres \
    --command "select count(*) from unnest(array['vector','pg_trgm','citext','pgcrypto']) n where n in (select name from pg_available_extensions)" 2>/dev/null || true)" = 4 ]; then
  echo "PostgreSQL is at 127.0.0.1:5432 and Redis at 127.0.0.1:6379."
  exit 0
fi

# Many test processes run side by side, each with a few connections.
wanted=$'max_connections = 500\nshared_buffers = 512MB\nmax_locks_per_transaction = 512\nsynchronous_commit = off\nfsync = off\nfull_page_writes = off'

if command -v pg_ctlcluster >/dev/null 2>&1; then
  as_postgres() { if [ "$(id -un)" = postgres ]; then "$@"; else su postgres -s /bin/bash -c "$(printf '%q ' "$@")"; fi; }
  conf=/etc/postgresql/16/main/conf.d/superseo-dev.conf
  start() { pg_ctlcluster 16 main start; }
  restart() { pg_ctlcluster 16 main restart; }
elif command -v brew >/dev/null 2>&1; then
  home="$(brew --prefix postgresql@16 2>/dev/null || true)"
  [ -x "$home/bin/pg_ctl" ] || { echo "PostgreSQL 16 is not installed: brew install postgresql@16" >&2; exit 1; }
  PATH="$home/bin:$PATH"
  data="$(brew --prefix)/var/postgresql@16"
  [ -f "$data/PG_VERSION" ] || { echo "No PostgreSQL 16 cluster at $data: initdb --locale=en_US.UTF-8 -E UTF-8 $data" >&2; exit 1; }
  as_postgres() { "$@"; }
  # Homebrew's cluster reads no conf.d folder until its postgresql.conf names one.
  mkdir -p "$data/conf.d"
  grep -q "^include_dir = 'conf.d'" "$data/postgresql.conf" || printf "\ninclude_dir = 'conf.d'\n" >>"$data/postgresql.conf"
  conf="$data/conf.d/superseo-dev.conf"
  start() { LC_ALL=en_US.UTF-8 pg_ctl --pgdata "$data" --log "$data/server.log" --wait --silent start; }
  restart() { LC_ALL=en_US.UTF-8 pg_ctl --pgdata "$data" --log "$data/server.log" --wait --silent restart; }
else
  echo "dev-services.sh knows the postgresql-16 package of Debian and Homebrew on macOS, and found neither." >&2
  exit 1
fi
sql() { as_postgres psql --no-psqlrc --quiet --tuples-only --no-align --set ON_ERROR_STOP=1 --dbname postgres "$@"; }

changed=no
if [ -d "$(dirname "$conf")" ] && [ "$(cat "$conf" 2>/dev/null || true)" != "$wanted" ]; then
  printf '%s\n' "$wanted" >"$conf"
  chmod 644 "$conf"
  changed=yes
fi

if ! pg_isready --quiet --host 127.0.0.1 --port 5432; then
  start
elif [ "$changed" = yes ]; then
  others="$(sql --command "select count(*) from pg_stat_activity where backend_type = 'client backend' and pid <> pg_backend_pid()")"
  if [ "$others" = 0 ]; then
    restart
  else
    echo "PostgreSQL has new settings and $others open connections. They hold from its next start."
  fi
fi
until pg_isready --quiet --host 127.0.0.1 --port 5432; do sleep 0.2; done

sql <<'SQL'
do $$
begin
  if not exists (select from pg_roles where rolname = 'superseo_dev') then
    create role superseo_dev superuser login password 'dev';
  end if;
end
$$;
SQL

missing="$(sql --command "select string_agg(n, ', ') from unnest(array['vector','pg_trgm','citext','pgcrypto']) n where n not in (select name from pg_available_extensions)")"
if [ -n "$missing" ]; then
  echo "PostgreSQL lacks the extensions: $missing" >&2
  exit 1
fi

if ! redis-cli -h 127.0.0.1 ping >/dev/null 2>&1; then
  redis-server --bind 127.0.0.1 --port 6379 --dir "${TMPDIR:-/tmp}" --save '' --appendonly no --daemonize yes >/dev/null
  until redis-cli -h 127.0.0.1 ping >/dev/null 2>&1; do sleep 0.1; done
fi

echo "PostgreSQL is at 127.0.0.1:5432 and Redis at 127.0.0.1:6379."
