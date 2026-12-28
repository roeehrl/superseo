#!/usr/bin/env bash
# The rehearsal of a restore (chapter 25 section 8), on the owner's own machine, on the first Monday of each month:
#
#   infra/restore-drill.sh                       the newest backup
#   infra/restore-drill.sh --backup <name>       another one. `infra/restore-drill.sh --list` names them
#   infra/restore-drill.sh --org-export <path>   validates a single-org export inside an isolated --network none database
#
# It fetches the backup through the server, checks its checksum, decrypts it here, restores it into a database of its
# own in Docker, which has no way to the internet, and checks it: the migration and the row counts against the manifest,
# the policy of every table, that the master key opens its secrets, and the hashes of the logs. Then it reports, removes
# all of it, and tells the server when it passed, because an alert fires when no drill has passed for 35 days.
#
# The two keys are read here and nowhere else. No container and no disk gets the private key of the backup.
#   SUPERSEO_BACKUP_KEY   the file with it: ~/.config/superseo/backup.key without it. It may have a passphrase (age -p)
#   SUPERSEO_MASTER_KEY   the file with the master key. Without it you are asked to paste it, and it is not shown
#   SUPERSEO_DRILL_TMP    directory for temporary scratch files (must be bind-mountable by Docker)
# Where the server is: see infra/backup/on-server.sh. This needs docker, age and openssl, and `docker login` once at the
# registry of the images.
set -euo pipefail
infra="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=backup/on-server.sh
. "$infra/backup/on-server.sh"

name=newest
org_export=''
case "${1:-}" in
  '') ;;
  --list) stack 'docker compose run --rm --no-deps -T backup backup list'; exit ;;
  --backup) name="${2:?The name of a backup}" ;;
  --org-export) org_export="${2:?The path to a single-org export file, directory, or .tar.gz archive}" ;;
  *) sed -n '2,17s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
esac
if [ -n "$org_export" ]; then
  [ -e "$org_export" ] || fail "Org export path does not exist: $org_export"
  [ ! -L "$org_export" ] || fail "Refusing symlink org export path: $org_export"
  needs docker openssl
  began="$(date +%s)"
  tmp_base="${SUPERSEO_DRILL_TMP:-${TMPDIR:-/tmp}}"
  case "$tmp_base" in
    /var/folders/* | /private/var/folders/*)
      tmp_base="$HOME/.cache/superseo"
      mkdir -p "$tmp_base"
      ;;
  esac
  work="$(mktemp -d "${tmp_base%/}/superseo-org-drill.XXXXXX")"
  scratch="superseo-org-drill-$$"
  # shellcheck disable=SC2329  # Called by trap below.
  end_org() {
    local status=$? seconds
    trap - EXIT
    docker rm --force --volumes "$scratch" >/dev/null 2>&1 || true
    docker network rm "$scratch" >/dev/null 2>&1 || true
    rm -rf "${work:?}"
    seconds=$(($(date +%s) - began))
    if [ "$status" -eq 0 ]; then
      say "PASSED org-export drill in $seconds seconds: $org_export"
    else
      say "FAILED org-export drill after $seconds seconds: $org_export"
    fi
    exit "$status"
  }
  trap end_org EXIT
  trap 'exit 130' INT TERM

  mkdir -m 755 "$work/drill"
  if [ -d "$org_export" ]; then
    cp -R "$org_export" "$work/drill/export"
    target_in_container=/drill/export
  else
    ext=''
    case "$org_export" in
      *.tar.gz) ext=.tar.gz ;;
      *.tgz) ext=.tgz ;;
      *.json) ext=.json ;;
    esac
    cp "$org_export" "$work/drill/export$ext"
    target_in_container="/drill/export$ext"
  fi
  chmod -R a+rX "$work/drill"

  image="${SUPERSEO_APP_IMAGE:-}"
  if [ -z "$image" ]; then
    if docker image inspect superseo/app:development >/dev/null 2>&1; then
      image=superseo/app:development
    else
      stack 'cat .env' >"$work/env"
      registry="$(setting REGISTRY "$work/env")"
      image="$registry/app@$(setting APP_DIGEST "$work/env")"
      docker image inspect "$image" >/dev/null 2>&1 || docker pull --quiet "$image" >/dev/null
    fi
  fi
  postgres="$(sed -n 's/^ *image: \(pgvector\/pgvector:.*\)$/\1/p' "$infra/compose.yml")"
  [ -n "$postgres" ] || fail 'infra/compose.yml names no image of PostgreSQL'

  say '1. Starting isolated internal scratch database and running schema migrations'
  docker network create --internal "$scratch" >/dev/null
  docker run --rm --network none --user "$(id -u):$(id -g)" --volume "$work:/out" "$image" \
    secrets /out/secrets --invented >/dev/null 2>&1
  docker run --detach --name "$scratch" --network "$scratch" --network-alias postgres --shm-size 256m \
    --env POSTGRES_DB=superseo --env POSTGRES_PASSWORD_FILE=/run/secrets/postgres_password \
    --env 'POSTGRES_INITDB_ARGS=--encoding=UTF8 --locale=C.UTF-8 --auth-host=scram-sha-256' \
    --volume "$work/secrets/postgres_password:/run/secrets/postgres_password:ro" "$postgres" >/dev/null
  for _ in $(seq 60); do
    docker exec "$scratch" pg_isready --quiet --host=127.0.0.1 --username=postgres --dbname=superseo && break
    sleep 1
  done
  docker exec "$scratch" pg_isready --host=127.0.0.1 --username=postgres --dbname=superseo >/dev/null ||
    fail 'The scratch database did not start'

  org_once=(docker run --rm --network "$scratch" --volume "$work/drill:/drill:ro")
  for one in migrate api admin worker backup; do
    org_once+=(--volume "$work/secrets/database_url_$one:/run/secrets/database_url_$one:ro")
  done
  org_once+=(--env DATABASE_URL_FILE=/run/secrets/database_url_migrate)
  for one in api admin worker backup; do
    org_once+=(--env "DATABASE_URL_$(tr '[:lower:]' '[:upper:]' <<<"$one")_FILE=/run/secrets/database_url_$one")
  done
  "${org_once[@]}" "$image" migrate >/dev/null

  say '2. Checking single-org export tenancy and relational integrity against migrated schema'
  "${org_once[@]}" "$image" backup check-org-export "$target_in_container"
  say '3. Removing scratch database'
  exit 0
fi
[[ "$name" =~ ^[0-9A-Za-z_.-]+$ ]] || fail "Not the name of a backup: $name"
needs docker age openssl
key="${SUPERSEO_BACKUP_KEY:-$HOME/.config/superseo/backup.key}"
[ -r "$key" ] || fail "The private key of the backup is not at $key"
if [ -n "${SUPERSEO_MASTER_KEY:-}" ]; then
  master="$(cat "$SUPERSEO_MASTER_KEY")"
else
  [ -t 0 ] || fail 'Name the file of the master key: SUPERSEO_MASTER_KEY'
  read -r -s -p 'The master key, from the password manager: ' master
  echo
fi
[ -n "$master" ] || fail 'There is no master key'

began="$(date +%s)"
tmp_base="${SUPERSEO_DRILL_TMP:-${TMPDIR:-/tmp}}"
case "$tmp_base" in
  /var/folders/* | /private/var/folders/*)
    tmp_base="$HOME/.cache/superseo"
    mkdir -p "$tmp_base"
    ;;
esac
work="$(mktemp -d "${tmp_base%/}/superseo-drill.XXXXXX")"
scratch="superseo-drill-$$"
mkdir -m 755 "$work/check"
chosen=''
end() {
  local status=$? passed=false seconds
  trap - EXIT
  [ "$status" -ne 0 ] || passed=true
  docker rm --force --volumes "$scratch" >/dev/null 2>&1 || true
  docker network rm "$scratch" >/dev/null 2>&1 || true
  rm -rf "${work:?}"
  seconds=$(($(date +%s) - began))
  if [ "$passed" = true ]; then say "PASSED in $seconds seconds: $chosen"; else say "FAILED after $seconds seconds${chosen:+: $chosen}"; fi
  if [ "$passed" = true ]; then
    server '/usr/local/bin/superseo-say restore_drill' || echo 'The server could not be told, so its alert does not know of this drill.' >&2
  fi
  exit "$status"
}
trap end EXIT
trap 'exit 130' INT TERM

say '1. The backup'
stack "docker compose run --rm --no-deps -T backup backup manifest $name" >"$work/check/manifest.json"
# One line of our own JSON, with these fields once each before the rows.
field() { sed -n "s/.*[{,]\"$1\":\"\{0,1\}\([^\",}]*\)\"\{0,1\}[,}].*/\1/p" "$work/check/manifest.json"; }
chosen="$(field name)"
[ -n "$chosen" ] || fail 'Its manifest could not be read'
say "   $chosen, $(($(field size_bytes) / 1048576)) MB, made by release $(field release)"
stack "docker compose run --rm --no-deps -T backup backup fetch $chosen" >"$work/dump.age"
sum="$(openssl dgst -sha256 -r "$work/dump.age" | cut -d ' ' -f 1)"
[ "$sum" = "$(field sha256)" ] || fail 'The checksum is not that of the manifest'
say '   Its checksum is that of the manifest'
stack "docker compose run --rm --no-deps -T backup backup log-hash $(field made_at)" >"$work/check/log-hash.json"

# The image of the release that made it knows its schema. That of the server is named by its digest.
stack 'cat .env' >"$work/env"
registry="$(setting REGISTRY "$work/env")"
image="$registry/app@$(setting APP_DIGEST "$work/env")"
docker image inspect "$image" >/dev/null 2>&1 || docker pull --quiet "$image" >/dev/null
if [ "$(docker image inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$image" | sed -n 's/^RELEASE=//p')" != "$(field release)" ]; then
  image="$registry/app:$(field release)"
  docker pull --quiet "$image" >/dev/null
fi

say '2. Decrypted, into a scratch database'
printf 'ok\n' >"$work/check/.mount-probe"
docker run --rm --network none --volume "$work/check:/check:ro" --entrypoint cat "$image" /check/.mount-probe >/dev/null 2>&1 ||
  fail "Docker cannot read bind-mounts under $tmp_base. Set SUPERSEO_DRILL_TMP to a directory shared with Docker."
rm -f "$work/check/.mount-probe"
docker network create --internal "$scratch" >/dev/null
docker run --rm --network none --user "$(id -u):$(id -g)" --volume "$work:/out" "$image" \
  secrets /out/secrets --invented >/dev/null 2>&1
postgres="$(sed -n 's/^ *image: \(pgvector\/pgvector:.*\)$/\1/p' "$infra/compose.yml")"
[ -n "$postgres" ] || fail 'infra/compose.yml names no image of PostgreSQL'
docker run --detach --name "$scratch" --network "$scratch" --network-alias postgres --shm-size 256m \
  --env POSTGRES_DB=superseo --env POSTGRES_PASSWORD_FILE=/run/secrets/postgres_password \
  --env 'POSTGRES_INITDB_ARGS=--encoding=UTF8 --locale=C.UTF-8 --auth-host=scram-sha-256' \
  --volume "$work/secrets/postgres_password:/run/secrets/postgres_password:ro" "$postgres" >/dev/null
for _ in $(seq 60); do
  docker exec "$scratch" pg_isready --quiet --host=127.0.0.1 --username=postgres --dbname=superseo && break
  sleep 1
done
docker exec "$scratch" pg_isready --host=127.0.0.1 --username=postgres --dbname=superseo >/dev/null ||
  fail 'The scratch database did not start'
once=(docker run --rm --interactive --network "$scratch" --volume "$work/check:/drill:ro")
for one in migrate api admin worker backup; do
  once+=(--volume "$work/secrets/database_url_$one:/run/secrets/database_url_$one:ro")
done
once+=(--env DATABASE_URL_FILE=/run/secrets/database_url_migrate)
for one in api admin worker backup; do
  once+=(--env "DATABASE_URL_$(tr '[:lower:]' '[:upper:]' <<<"$one")_FILE=/run/secrets/database_url_$one")
done
# As on a new server: the first `migrate` makes the roles, and then the backup takes the place of the empty database.
"${once[@]}" "$image" migrate </dev/null >/dev/null
age --decrypt --identity "$key" "$work/dump.age" | "${once[@]}" "$image" backup load

say '3 to 6. The checks'
# The master key goes in on standard input: it is in no file and in no list of programs.
printf '%s\n' "$master" | "${once[@]}" --env MASTER_KEY_FILE=/dev/stdin "$image" backup check /drill
say '7. The scratch database is removed'
