#!/usr/bin/env bash
# Starts PostgreSQL 16 and Redis on this machine for development and tests. Safe to run again.
#   PostgreSQL  127.0.0.1:5432  superuser superseo_dev, password dev
#   Redis       127.0.0.1:6379
set -euo pipefail

as_postgres() { if [ "$(id -un)" = postgres ]; then "$@"; else su postgres -s /bin/bash -c "$(printf '%q ' "$@")"; fi; }
sql() { as_postgres psql --no-psqlrc --quiet --tuples-only --no-align --set ON_ERROR_STOP=1 --dbname postgres "$@"; }

# Many test processes run side by side, each with a few connections.
conf=/etc/postgresql/16/main/conf.d/superseo-dev.conf
wanted=$'max_connections = 500\nshared_buffers = 512MB\nmax_locks_per_transaction = 512\nsynchronous_commit = off\nfsync = off\nfull_page_writes = off'
restart=no
if [ -d "$(dirname "$conf")" ] && [ "$(cat "$conf" 2>/dev/null || true)" != "$wanted" ]; then
  printf '%s\n' "$wanted" >"$conf"
  chmod 644 "$conf"
  restart=yes
fi

if ! pg_isready --quiet --host 127.0.0.1 --port 5432; then
  pg_ctlcluster 16 main start
elif [ "$restart" = yes ]; then
  others="$(sql --command "select count(*) from pg_stat_activity where backend_type = 'client backend' and pid <> pg_backend_pid()")"
  if [ "$others" = 0 ]; then
    pg_ctlcluster 16 main restart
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
  redis-server --bind 127.0.0.1 --port 6379 --dir /tmp --save '' --appendonly no --daemonize yes >/dev/null
  until redis-cli -h 127.0.0.1 ping >/dev/null 2>&1; do sleep 0.1; done
fi

echo "PostgreSQL is at 127.0.0.1:5432 and Redis at 127.0.0.1:6379."
