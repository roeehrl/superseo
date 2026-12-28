#!/usr/bin/env bash
# The real restore (chapter 25 section 8), from the owner's own machine, for a new server or a database that is broken:
#
#   infra/backup/restore.sh                      the newest backup, in place of the database of the server
#   infra/backup/restore.sh --backup <name>      another one. `infra/restore-drill.sh --list` names them
#   infra/backup/restore.sh --to <ISO-8601-UTC>  point-in-time recovery from base/ + wal/ up to <target>
#   infra/backup/restore.sh --sending-on         afterwards, when the reconciling job has run and a person has looked
#   infra/backup/restore.sh --drop-old           removes the previous database (or pgdata.old.*) kept aside
#
# The backup is decrypted here and goes to the server through ssh, so its private key is never there. Everything that
# was written after the backup is lost. Sending is turned off first and stays off (OUTBOUND=off in infra/.env): the
# restored database does not know what went out since. After the restore the job restore.reconcile pauses every standing
# approval and marks what went out. Nothing turns sending on but --sending-on above. The previous database is loaded
# aside before swapping in, and kept until --drop-old removes it (if disk is too small for two copies, take a last
# backup first).
#
# A run that broke off is started again from the beginning.
#   SUPERSEO_BACKUP_KEY      the file of the private key: ~/.config/superseo/backup.key without it
#   SUPERSEO_OLD_MASTER_KEY  optional file holding a rotated-out master key line when restoring a pre-rotation backup
# Where the server is: see infra/backup/on-server.sh.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=on-server.sh
. "$here/on-server.sh"

# ------------------------------------------------------------------------------- the parts that run on the server
compose() { (cd "$root/infra" && docker compose "$@"); }
# A backup of a database that is half restored would be the newest one.
nightly() {
  [ -d /run/systemd/system ] || return 0
  systemctl cat superseo-backup.timer >/dev/null 2>&1 || return 0
  systemctl "$1" superseo-backup.timer >/dev/null 2>&1 || true
} # stop, or start
one_at_a_time() { # Not while a deploy or a backup works.
  exec 9>"$root/lock"
  flock --timeout 900 9 || fail 'A deploy or a backup is still at work'
}
roles_ready() {
  local count
  count="$(compose exec -T postgres psql --username=postgres --dbname=postgres --no-align --tuples-only \
    --command "select count(*) from pg_roles where rolname in ('superseo_owner', 'superseo_api', 'superseo_admin', 'superseo_system', 'superseo_backup', 'superseo_worker')" \
    </dev/null 2>/dev/null || echo 0)"
  [ "$count" = 6 ]
}
create_roles() {
  compose exec -T postgres psql --quiet --username=postgres --dbname=postgres --set=ON_ERROR_STOP=1 <<'SQL'
do $$
declare
  wanted record;
begin
  for wanted in
    select * from (values
      ('superseo_owner', 'bypassrls'),
      ('superseo_api', 'nobypassrls'),
      ('superseo_admin', 'nobypassrls'),
      ('superseo_system', 'nobypassrls'),
      ('superseo_backup', 'bypassrls replication'),
      ('superseo_worker', 'nobypassrls')
    ) as r (name, rls)
  loop
    if not exists (select from pg_roles where rolname = wanted.name) then
      execute format('create role %I login nosuperuser nocreatedb nocreaterole %s', wanted.name, wanted.rls);
    end if;
  end loop;
end
$$;
grant pg_read_all_stats to superseo_worker;
SQL
}
secrets_dir() {
  local named
  named="$(setting SECRETS_DIR "$root/infra/.env")"
  echo "${named:-/etc/superseo/secrets}"
}
check_master_key() {
  local file="${1:-$(secrets_dir)/master_key}"
  [ -r "$file" ] || fail "Master key file is not readable: $file"
  compose run --rm --no-deps -T --volume "$file:/run/secrets/master_key:ro" \
    --env MASTER_KEY_FILE=/run/secrets/master_key migrate backup check-key </dev/null
}
finish_restore() {
  # It holds counters and short answers from after the backup, and writes no file.
  compose restart redis </dev/null
  # shellcheck disable=SC2119  # All of it, whatever this script was given.
  up </dev/null
  nightly start
  exec 9>&-
  say 'What went out since the backup'
  compose run --rm --no-deps -T migrate backup reconcile </dev/null
  sed -i.bak 's/^reconciled no$/reconciled yes/' "$root/restored" && rm -f "$root/restored.bak"
}
cleanup_pitr_wal() {
  say 'Removing decrypted wal_restore staging directory and clearing recovery settings'
  compose exec -T postgres psql --username=postgres --dbname=superseo --set=ON_ERROR_STOP=1 <<'SQL'
alter system reset restore_command;
alter system reset recovery_target_time;
alter system reset recovery_target_action;
select pg_reload_conf();
SQL
  compose exec -T --user 999:999 postgres rm -rf /var/lib/postgresql/data/wal_restore </dev/null
}
kept_old_db() {
  sed -n 's/^old_db //p' "$1" | tail -n 1
}
kept_old_pgdata() {
  sed -n 's/^old_pgdata //p' "$1" | tail -n 1
}
has_service() {
  local services
  services="$(compose config --services 2>/dev/null)" || return 1
  grep -qx "$1" <<<"$services"
}
is_iso_utc() {
  [[ "$1" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?Z$ ]]
}
is_wal_name() {
  [[ "$1" =~ ^([0-9A-F]{24}|[0-9A-F]{8}\.history|[0-9A-F]{24}\.[0-9A-F]{8}\.backup)$ ]]
}
is_base_name() {
  [[ "$1" =~ ^[0-9]{8}T[0-9]{6}Z-[a-z0-9_-]{1,80}\.tar\.gz\.age$ ]]
}
case "${1:-}" in
  --on-server-pitr)
    base_name="${2:?Base backup name required}"
    target_iso="${3:?Target ISO-8601 UTC timestamp required}"
    is_base_name "$base_name" || fail "Not a valid base backup name: $base_name"
    is_iso_utc "$target_iso" || fail "Target time must be ISO-8601 UTC (YYYY-MM-DDTHH:MM:SSZ): $target_iso"
    one_at_a_time
    nightly stop
    set_setting OUTBOUND off "$root/infra/.env"
    stamp="$(date -u +%Y%m%dT%H%M%SZ)"
    old_pgdata="pgdata.old.$stamp"
    printf 'backup %s\ntarget %s\nreconciled no\n' "$base_name" "$target_iso" >"$root/restored"
    say "Sending is off. Stopping services for PITR to $target_iso"
    compose stop broker </dev/null
    compose stop worker </dev/null
    compose stop api admin-api </dev/null
    if has_service wal-archiver; then compose stop wal-archiver </dev/null; fi
    compose stop postgres </dev/null
    say 'Staging decrypted base backup and WAL segments into pgdata volume'
    # Convert ISO-8601 UTC (2026-12-28T09:28:37Z) to PostgreSQL's recovery_target_time format (2026-12-28 09:28:37+00).
    pg_target_time="${target_iso/T/ }"
    pg_target_time="${pg_target_time%Z}+00"
    # shellcheck disable=SC2016  # Evaluated inside the postgres container shell.
    compose run --rm --no-deps -T --user 999:999 --entrypoint sh postgres -c '
      set -eu
      data_root=/var/lib/postgresql/data
      stage="$data_root/.pitr_stage.$1"
      old="$data_root/$2"
      wal_dir="$data_root/wal_restore"
      pgdata="$data_root/pgdata"
      target_iso="$3"
      committed=no
      moved_old=no
      cleanup_stage() {
        if [ "$committed" != yes ] && [ "$moved_old" = yes ] && [ -d "$old" ]; then
          rm -rf "$pgdata"
          mv "$old" "$pgdata"
        fi
        rm -rf "$stage"
      }
      trap cleanup_stage EXIT
      mkdir -m 0700 -p "$stage"
      tar -xf - -C "$stage"
      test -f "$stage/base.tar.gz"
      test -d "$stage/wal_restore"
      if [ -d "$pgdata" ]; then
        mv "$pgdata" "$old"
        moved_old=yes
      fi
      mkdir -m 0700 -p "$pgdata"
      rm -rf "$wal_dir"
      mkdir -m 0700 -p "$wal_dir"
      tar -xzf "$stage/base.tar.gz" -C "$pgdata"
      chmod 0700 "$pgdata"
      cp -a "$stage/wal_restore/." "$wal_dir/"
      rm -f "$pgdata/standby.signal"
      : >"$pgdata/recovery.signal"
      {
        printf "\nrestore_command = '\''cp %s/%%f %%p'\''\n" "$wal_dir"
        printf "recovery_target_time = '\''%s'\''\n" "$target_iso"
        printf "recovery_target_action = '\''promote'\''\n"
      } >>"$pgdata/postgresql.auto.conf"
      chmod 0600 "$pgdata/postgresql.auto.conf" "$pgdata/recovery.signal"
      committed=yes
    ' _ "$stamp" "$old_pgdata" "$pg_target_time"
    printf 'old_pgdata %s\n' "$old_pgdata" >>"$root/restored"
    rollback_pitr() {
      local reason="$1"
      echo "PITR failed: $reason" >&2
      echo "Rolling back to $old_pgdata and removing wal_restore..." >&2
      compose stop postgres </dev/null >/dev/null 2>&1 || true
      # shellcheck disable=SC2016  # Evaluated inside the postgres container shell.
      if ! compose run --rm --no-deps -T --user 999:999 --entrypoint sh postgres -c '
        set -eu
        data_root=/var/lib/postgresql/data
        old="$data_root/$1"
        failed="$data_root/pgdata.failed.$2"
        pgdata="$data_root/pgdata"
        wal_dir="$data_root/wal_restore"
        rm -rf "$wal_dir"
        if [ -d "$old" ]; then
          if [ -d "$pgdata" ]; then
            rm -rf "$failed"
            mv "$pgdata" "$failed"
          fi
          mv "$old" "$pgdata"
        fi
      ' _ "$old_pgdata" "$stamp" </dev/null; then
        echo "Automatic rollback failed. Manual recovery on server:" >&2
        echo "  cd $root/infra && docker compose stop postgres" >&2
        echo "  docker compose run --rm --no-deps -T --user 999:999 --entrypoint sh postgres -c 'rm -rf /var/lib/postgresql/data/wal_restore && mv /var/lib/postgresql/data/pgdata /var/lib/postgresql/data/pgdata.failed.$stamp && mv /var/lib/postgresql/data/$old_pgdata /var/lib/postgresql/data/pgdata'" >&2
        echo "  docker compose up --detach --wait postgres" >&2
        exit 1
      fi
      if ! compose up --detach --wait postgres </dev/null; then
        echo "Rolled back pgdata to $old_pgdata, but postgres failed to restart. Manual check:" >&2
        echo "  cd $root/infra && docker compose logs --tail 50 postgres" >&2
        exit 1
      fi
      rm -f "$root/restored"
      fail "PITR failed ($reason); rolled back to $old_pgdata and restarted postgres"
    }
    # shellcheck disable=SC2329  # Called by trap below.
    on_pitr_exit() {
      local pitr_rc=$?
      if [ "${pitr_armed:-no}" = yes ] && [ "$pitr_rc" -ne 0 ]; then
        pitr_armed=no
        rollback_pitr "unexpected error (exit $pitr_rc)"
      fi
    }
    pitr_armed=yes
    trap on_pitr_exit EXIT
    trap 'exit 130' INT TERM
    say 'Starting postgres and waiting for PITR replay and promotion'
    if ! compose up --detach --wait postgres </dev/null; then
      pitr_armed=no
      trap - EXIT INT TERM
      rollback_pitr 'postgres failed to start'
    fi
    promoted=no
    for _ in $(seq 150); do
      if compose exec -T postgres pg_isready --quiet --host=127.0.0.1 --username=postgres --dbname=superseo </dev/null &&
        [ "$(compose exec -T postgres psql --username=postgres --dbname=superseo --no-align --tuples-only --command 'select not pg_is_in_recovery()' </dev/null 2>/dev/null || echo f)" = t ]; then
        promoted=yes
        break
      fi
      sleep 2
    done
    if [ "$promoted" != yes ]; then
      pitr_armed=no
      trap - EXIT INT TERM
      rollback_pitr 'PostgreSQL did not finish PITR recovery and promote within 300s'
    fi
    pitr_armed=no
    trap - EXIT INT TERM
    [ "$(setting OUTBOUND "$root/infra/.env")" = off ] || fail 'OUTBOUND is not off in infra/.env'
    say 'The schema of this release, and the passwords of this server'
    compose run --rm --no-deps -T migrate </dev/null
    say 'Checking that the master key opens the restored database'
    if ! check_master_key; then
      echo 'The active master_key does not open every secret in the restored database.' >&2
      echo 'Keep services stopped and supply the rotated-out master key before starting the stack.' >&2
      exit 3
    fi
    finish_restore
    cleanup_pitr_wal
    exit
    ;;
  --on-server-restore)
    # One lock across stop, load, migrate, restart and up so no deploy or backup interleaves.
    one_at_a_time
    nightly stop
    set_setting OUTBOUND off "$root/infra/.env"
    printf 'backup %s\nreconciled no\n' "$2" >"$root/restored"
    say 'Sending is off. What uses the database is stopped, the browser sessions first'
    compose stop broker </dev/null
    compose stop worker </dev/null
    compose stop api admin-api </dev/null
    compose up --detach --wait postgres redis </dev/null
    # An empty server gets the six roles here without running all migrations before replacing the database.
    roles_ready || create_roles
    say 'Restoring into a side database and swapping it in'
    load_out="$(compose run --rm --no-deps -T migrate backup load)"
    printf '%s\n' "$load_out"
    old_db="$(sed -n 's/^Kept the previous database as //p' <<<"$load_out" | tail -n 1)"
    [ -z "$old_db" ] || printf 'old_db %s\n' "$old_db" >>"$root/restored"
    [ "$(setting OUTBOUND "$root/infra/.env")" = off ] || fail 'OUTBOUND is not off in infra/.env'
    say 'The schema of this release, and the passwords of this server'
    compose run --rm --no-deps -T migrate </dev/null
    say 'Checking that the master key opens the restored database'
    if ! check_master_key; then
      echo 'The active master_key does not open every secret in the restored database.' >&2
      echo 'Keep services stopped and supply the rotated-out master key before starting the stack.' >&2
      exit 3
    fi
    finish_restore
    exit
    ;;
  --on-server-restore-with-old-key)
    one_at_a_time
    [ -e "$root/restored" ] || fail 'No restore is waiting for an older master key'
    dir="$(secrets_dir)"
    file="$dir/master_key"
    [ -r "$file" ] || fail "Master key file is not readable: $file"
    old_key=''
    IFS= read -r old_key || [ -n "$old_key" ] || fail 'No older master key came on standard input'
    [ -n "$old_key" ] || fail 'No older master key was given'
    tmp="$dir/.master_key.restore"
    trap 'rm -f "${tmp:-}"' EXIT
    (umask 077 && { cat "$file"; printf '%s\n' "$old_key"; } >"$tmp")
    chmod 444 "$tmp"
    check_master_key "$tmp" || fail 'That key still does not open every secret in the restored database. master_key was not changed'
    mv "$tmp" "$file"
    trap - EXIT
    finish_restore
    [ -z "$(kept_old_pgdata "$root/restored")" ] || cleanup_pitr_wal
    echo 'The older master key was added as line 2 of master_key. Next: infra/secrets/secrets.sh finish master_key and infra/secrets/secrets.sh save'
    exit
    ;;
  --on-server-sending)
    one_at_a_time
    [ -e "$root/restored" ] || fail 'No restore turned it off. Otherwise: infra/deploy.sh --switch OUTBOUND on'
    grep -qx 'reconciled yes' "$root/restored" ||
      fail 'The reconciling job has not run since the restore, so what went out already would go out again'
    set_setting OUTBOUND on "$root/infra/.env"
    # shellcheck disable=SC2119  # All of it, whatever this script was given.
    up </dev/null
    old_db="$(kept_old_db "$root/restored")"
    old_pgdata="$(kept_old_pgdata "$root/restored")"
    mv "$root/restored" "$root/restored.$(date -u +%Y%m%dT%H%M%SZ)"
    say 'Sending is on, unless kill.outbound is'
    [ -z "$old_db" ] || echo "The previous database is still kept as $old_db. Remove it when satisfied: infra/backup/restore.sh --drop-old"
    [ -z "$old_pgdata" ] || echo "The previous PGDATA directory is still kept as $old_pgdata. Remove it when satisfied: infra/backup/restore.sh --drop-old"
    exit
    ;;
  --on-server-drop-old)
    one_at_a_time
    # shellcheck disable=SC2012  # The names are ours.
    latest="$(ls -t "$root"/restored "$root"/restored.* 2>/dev/null | head -n 1 || true)"
    [ -n "$latest" ] || fail 'No restore record found'
    old_db="$(kept_old_db "$latest")"
    old_pgdata="$(kept_old_pgdata "$latest")"
    [ -n "$old_db" ] || [ -n "$old_pgdata" ] || fail 'No kept previous database or pgdata directory is recorded'
    if [ -n "$old_db" ]; then
      compose run --rm --no-deps -T migrate backup drop-old "$old_db" </dev/null
      grep -vx "old_db $old_db" "$latest" >"$latest.new" || true
      mv "$latest.new" "$latest"
    fi
    if [ -n "$old_pgdata" ]; then
      [[ "$old_pgdata" =~ ^pgdata\.old\.[0-9]{8}T[0-9]{6}Z$ ]] || fail "Refusing to remove unexpected directory: $old_pgdata"
      # shellcheck disable=SC2016  # Evaluated inside the postgres container shell.
      compose run --rm --no-deps -T --user 999:999 --entrypoint sh postgres -c \
        'rm -rf "/var/lib/postgresql/data/$1" /var/lib/postgresql/data/wal_restore' _ "$old_pgdata" </dev/null
      grep -vx "old_pgdata $old_pgdata" "$latest" >"$latest.new" || true
      mv "$latest.new" "$latest"
      echo "Removed $old_pgdata"
    fi
    exit
    ;;
esac

# -------------------------------------------------------------------------------------- on the owner's machine
part() { server "SUPERSEO_ROOT=$(printf %q "$root") bash $(printf %q "$root/infra/backup/restore.sh") $*"; }
name=newest
target_iso=''
case "${1:-}" in
  '') ;;
  --backup) name="${2:?The name of a backup}" ;;
  --to) target_iso="${2:?Target ISO-8601 UTC timestamp required}" ;;
  --sending-on)
    echo 'Before this: each standing approval was read and resumed or ended, and the list of what waits to leave was looked at.'
    part --on-server-sending </dev/null
    exit
    ;;
  --drop-old)
    part --on-server-drop-old </dev/null
    exit
    ;;
  *) sed -n '2,19s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
esac
if [ -n "$target_iso" ]; then
  is_iso_utc "$target_iso" || fail "Target time must be ISO-8601 UTC (YYYY-MM-DDTHH:MM:SSZ): $target_iso"
  needs age openssl gzip tar jq
  key="${SUPERSEO_BACKUP_KEY:-$HOME/.config/superseo/backup.key}"
  [ -r "$key" ] || fail "The private key of the backup is not at $key"
  work="$(mktemp -d "${TMPDIR:-/tmp}/superseo-pitr.XXXXXX")"
  trap 'rm -rf "${work:?}"' EXIT
  mkdir -m 0700 "$work/stage" "$work/stage/wal_restore"

  stack "docker compose run --rm --no-deps -T backup backup base-manifest before:$target_iso" </dev/null >"$work/base-manifest.json"
  base_field() { jq -r --arg k "$1" '.[$k] // empty' "$work/base-manifest.json"; }
  base_name="$(base_field name)"
  base_sha="$(base_field sha256)"
  base_made_at="$(base_field made_at)"
  base_start_wal="$(base_field start_wal)"
  is_base_name "$base_name" || fail 'Base backup manifest could not be read'
  cat <<TEXT
This performs point-in-time recovery on ${SUPERSEO_SERVER:-superseo}
to target time: $target_iso
using base backup: $base_name (made at $base_made_at).
What was written after $target_iso is lost.
TEXT
  if [ -t 0 ]; then
    read -r -p 'Type the first word of the base backup name (the date and the time) to go on: ' typed
  else
    read -r typed
  fi
  [ "$typed" = "${base_name%%-*}" ] || fail 'Nothing was changed'

  say "Fetching base backup $base_name"
  stack "docker compose run --rm --no-deps -T backup backup base-fetch $base_name" </dev/null >"$work/base.tar.gz.age"
  [ "$(openssl dgst -sha256 -r "$work/base.tar.gz.age" | cut -d ' ' -f 1)" = "$base_sha" ] ||
    fail 'Base backup checksum does not match manifest. Nothing was changed'
  age --decrypt --identity "$key" "$work/base.tar.gz.age" >"$work/stage/base.tar.gz" ||
    fail 'The key does not open the base backup. Nothing was changed'
  gzip -t "$work/stage/base.tar.gz" || fail 'Decrypted base backup is not valid gzip. Nothing was changed'

  say 'Fetching and decrypting WAL segments'
  if [ -n "$base_start_wal" ]; then
    is_wal_name "$base_start_wal" || fail "Invalid start_wal in base manifest: $base_start_wal"
    stack "docker compose run --rm --no-deps -T backup backup wal-list --from $base_start_wal" </dev/null >"$work/wal.list"
  else
    stack 'docker compose run --rm --no-deps -T backup backup wal-list' </dev/null >"$work/wal.list"
  fi
  wal_count=0
  while IFS= read -r seg; do
    [ -n "$seg" ] || continue
    is_wal_name "$seg" || fail "Refusing unsafe WAL segment name: $seg"
    stack "docker compose run --rm --no-deps -T backup backup wal-manifest $seg" </dev/null >"$work/wal.json"
    wal_field() { jq -r --arg k "$1" '.[$k] // empty' "$work/wal.json"; }
    seg_sha="$(wal_field sha256)"
    seg_raw_sha="$(wal_field raw_sha256)"
    stack "docker compose run --rm --no-deps -T backup backup wal-fetch $seg" </dev/null >"$work/$seg.gz.age"
    [ "$(openssl dgst -sha256 -r "$work/$seg.gz.age" | cut -d ' ' -f 1)" = "$seg_sha" ] ||
      fail "WAL segment $seg encrypted checksum mismatch. Nothing was changed"
    age --decrypt --identity "$key" "$work/$seg.gz.age" | gzip -d >"$work/stage/wal_restore/$seg" ||
      fail "Failed to decrypt or decompress WAL segment $seg. Nothing was changed"
    [ "$(openssl dgst -sha256 -r "$work/stage/wal_restore/$seg" | cut -d ' ' -f 1)" = "$seg_raw_sha" ] ||
      fail "WAL segment $seg raw checksum mismatch. Nothing was changed"
    rm -f "$work/$seg.gz.age"
    wal_count=$((wal_count + 1))
  done <"$work/wal.list"
  say "Verified $wal_count WAL segment(s) locally. Streaming PITR bundle to server"
  pitr_status=0
  COPYFILE_DISABLE=1 tar -cf - -C "$work/stage" base.tar.gz wal_restore | part --on-server-pitr "$base_name" "$target_iso" || pitr_status=$?
  if [ "$pitr_status" = 3 ]; then
    old_master=''
    if [ -n "${SUPERSEO_OLD_MASTER_KEY:-}" ]; then
      [ -r "$SUPERSEO_OLD_MASTER_KEY" ] || fail "SUPERSEO_OLD_MASTER_KEY is not readable: $SUPERSEO_OLD_MASTER_KEY"
      old_master="$(cat "$SUPERSEO_OLD_MASTER_KEY")"
    elif [ -t 0 ]; then
      read -r -s -p 'Previous master key (from before rotation, not shown): ' old_master
      echo >&2
    fi
    if [ -z "$old_master" ]; then
      fail 'PITR paused before starting services: add the rotated-out master key as line 2 of /etc/superseo/secrets/master_key (or set SUPERSEO_OLD_MASTER_KEY) and run restore.sh again.'
    fi
    printf '%s\n' "$old_master" | part --on-server-restore-with-old-key
  elif [ "$pitr_status" != 0 ]; then
    exit "$pitr_status"
  fi
  cat <<TEXT

The database is recovered to $target_iso (from $base_name). Tell the people who use it: what they did after that is gone.
Sending is still off. Now, in the main app:
  1. Read each standing approval, all of which are paused, and resume or end it.
  2. Look at what waits to leave, and at the items marked "unknown".
Then: infra/backup/restore.sh --sending-on
The previous PGDATA directory is kept aside until: infra/backup/restore.sh --drop-old
TEXT
  exit
fi
[[ "$name" =~ ^[0-9A-Za-z_.-]+$ ]] || fail "Not the name of a backup: $name"
needs age openssl jq
key="${SUPERSEO_BACKUP_KEY:-$HOME/.config/superseo/backup.key}"
[ -r "$key" ] || fail "The private key of the backup is not at $key"
work="$(mktemp -d "${TMPDIR:-/tmp}/superseo-restore.XXXXXX")"
trap 'rm -rf "${work:?}"' EXIT

stack "docker compose run --rm --no-deps -T backup backup manifest $name" </dev/null >"$work/manifest.json"
field() { jq -r --arg k "$1" '.[$k] // empty' "$work/manifest.json"; }
name="$(field name)"
[ -n "$name" ] || fail 'Its manifest could not be read'
cat <<TEXT
This puts $name
in place of the database on ${SUPERSEO_SERVER:-superseo}.
It was made at $(field made_at) by release $(field release). What was written after that is lost.
TEXT
if [ -t 0 ]; then
  read -r -p 'Type the first word of the name (the date and the time) to go on: ' typed
else
  read -r typed
fi
[ "$typed" = "${name%%-*}" ] || fail 'Nothing was changed'

# All of it is here and has the right checksum before anything on the server is stopped.
say 'Fetching it'
stack "docker compose run --rm --no-deps -T backup backup fetch $name" </dev/null >"$work/dump.age"
[ "$(openssl dgst -sha256 -r "$work/dump.age" | cut -d ' ' -f 1)" = "$(field sha256)" ] ||
  fail 'The checksum is not that of the manifest. Nothing was changed'
age --decrypt --identity "$key" "$work/dump.age" >/dev/null || fail 'The key does not open it. Nothing was changed'

say 'Restoring (under a single lock)'
restore_status=0
age --decrypt --identity "$key" "$work/dump.age" | part --on-server-restore "$name" || restore_status=$?
if [ "$restore_status" = 3 ]; then
  old_master=''
  if [ -n "${SUPERSEO_OLD_MASTER_KEY:-}" ]; then
    [ -r "$SUPERSEO_OLD_MASTER_KEY" ] || fail "SUPERSEO_OLD_MASTER_KEY is not readable: $SUPERSEO_OLD_MASTER_KEY"
    old_master="$(cat "$SUPERSEO_OLD_MASTER_KEY")"
  elif [ -t 0 ]; then
    read -r -s -p 'Previous master key (from before rotation, not shown): ' old_master
    echo >&2
  fi
  if [ -z "$old_master" ]; then
    fail 'Restore paused before starting services: add the rotated-out master key as line 2 of /etc/superseo/secrets/master_key (or set SUPERSEO_OLD_MASTER_KEY) and run restore.sh again.'
  fi
  printf '%s\n' "$old_master" | part --on-server-restore-with-old-key
elif [ "$restore_status" != 0 ]; then
  exit "$restore_status"
fi
cat <<TEXT

The database is that of $(field made_at). Tell the people who use it: what they did after that is gone.
Sending is still off. Now, in the main app:
  1. Read each standing approval, all of which are paused, and resume or end it.
  2. Look at what waits to leave, and at the items marked "unknown".
Then: infra/backup/restore.sh --sending-on
TEXT
