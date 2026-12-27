#!/usr/bin/env bash
# The real restore (chapter 25 section 8), from the owner's own machine, for a new server or a database that is broken:
#
#   infra/backup/restore.sh                      the newest backup, in place of the database of the server
#   infra/backup/restore.sh --backup <name>      another one. `infra/restore-drill.sh --list` names them
#   infra/backup/restore.sh --sending-on         afterwards, when the reconciling job has run and a person has looked
#   infra/backup/restore.sh --drop-old           removes the previous database that the restore kept aside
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
      ('superseo_backup', 'bypassrls'),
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
kept_old_db() {
  sed -n 's/^old_db //p' "$1" | tail -n 1
}
case "${1:-}" in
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
    mv "$root/restored" "$root/restored.$(date -u +%Y%m%dT%H%M%SZ)"
    say 'Sending is on, unless kill.outbound is'
    [ -z "$old_db" ] || echo "The previous database is still kept as $old_db. Remove it when satisfied: infra/backup/restore.sh --drop-old"
    exit
    ;;
  --on-server-drop-old)
    one_at_a_time
    # shellcheck disable=SC2012  # The names are ours.
    latest="$(ls -t "$root"/restored "$root"/restored.* 2>/dev/null | head -n 1 || true)"
    [ -n "$latest" ] || fail 'No restore record found'
    old_db="$(kept_old_db "$latest")"
    [ -n "$old_db" ] || fail 'No kept previous database is recorded'
    compose run --rm --no-deps -T migrate backup drop-old "$old_db" </dev/null
    grep -vx "old_db $old_db" "$latest" >"$latest.new" || true
    mv "$latest.new" "$latest"
    exit
    ;;
esac

# -------------------------------------------------------------------------------------- on the owner's machine
part() { server "SUPERSEO_ROOT=$(printf %q "$root") bash $(printf %q "$root/infra/backup/restore.sh") $*"; }
name=newest
case "${1:-}" in
  '') ;;
  --backup) name="${2:?The name of a backup}" ;;
  --sending-on)
    echo 'Before this: each standing approval was read and resumed or ended, and the list of what waits to leave was looked at.'
    part --on-server-sending </dev/null
    exit
    ;;
  --drop-old)
    part --on-server-drop-old </dev/null
    exit
    ;;
  *) sed -n '2,18s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
esac
[[ "$name" =~ ^[0-9A-Za-z_.-]+$ ]] || fail "Not the name of a backup: $name"
needs age openssl
key="${SUPERSEO_BACKUP_KEY:-$HOME/.config/superseo/backup.key}"
[ -r "$key" ] || fail "The private key of the backup is not at $key"
work="$(mktemp -d "${TMPDIR:-/tmp}/superseo-restore.XXXXXX")"
trap 'rm -rf "${work:?}"' EXIT

stack "docker compose run --rm --no-deps -T backup backup manifest $name" </dev/null >"$work/manifest.json"
field() { sed -n "s/.*[{,]\"$1\":\"\{0,1\}\([^\",}]*\)\"\{0,1\}[,}].*/\1/p" "$work/manifest.json"; }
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
