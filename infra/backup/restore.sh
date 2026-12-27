#!/usr/bin/env bash
# The real restore (chapter 25 section 8), from the owner's own machine, for a new server or a database that is broken:
#
#   infra/backup/restore.sh                      the newest backup, in place of the database of the server
#   infra/backup/restore.sh --backup <name>      another one. `infra/restore-drill.sh --list` names them
#   infra/backup/restore.sh --sending-on         afterwards, when the reconciling job has run and a person has looked
#
# The backup is decrypted here and goes to the server through ssh, so its private key is never there. Everything that
# was written after the backup is lost. Sending is turned off first and stays off (OUTBOUND=off in infra/.env): the
# restored database does not know what went out since. After the restore the job restore.reconcile pauses every standing
# approval and marks what went out. Nothing turns sending on but the last line above.
#
# A run that broke off is started again from the beginning.
#   SUPERSEO_BACKUP_KEY   the file of the private key: ~/.config/superseo/backup.key without it
# Where the server is: see infra/backup/on-server.sh.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=on-server.sh
. "$here/on-server.sh"

# ------------------------------------------------------------------------------- the parts that run on the server
compose() { (cd "$root/infra" && docker compose "$@"); }
# A backup of a database that is half restored would be the newest one.
nightly() { [ ! -d /run/systemd/system ] || systemctl "$1" superseo-backup.timer || true; } # stop, or start
one_at_a_time() { # Not while a deploy or a backup works.
  exec 9>"$root/lock"
  flock --timeout 900 9 || fail 'A deploy or a backup is still at work'
}
case "${1:-}" in
  --on-server-stop)
    one_at_a_time
    nightly stop
    set_setting OUTBOUND off "$root/infra/.env"
    printf 'backup %s\nreconciled no\n' "$2" >"$root/restored"
    say 'Sending is off. What uses the database is stopped, the browser sessions first'
    compose stop broker
    compose stop worker
    compose stop api admin-api
    compose up --detach --wait postgres redis
    # An empty server gets the roles here. One that has them loses nothing: what is there goes away in the next step.
    compose run --rm --no-deps -T migrate </dev/null
    exit
    ;;
  --on-server-load)
    one_at_a_time
    compose run --rm --no-deps -T migrate backup load
    exit
    ;;
  --on-server-start)
    one_at_a_time
    [ "$(setting OUTBOUND "$root/infra/.env")" = off ] || fail 'OUTBOUND is not off in infra/.env'
    say 'The schema of this release, and the passwords of this server'
    compose run --rm --no-deps -T migrate </dev/null
    # It holds counters and short answers from after the backup, and writes no file.
    compose restart redis
    # shellcheck disable=SC2119  # All of it, whatever this script was given.
    up
    nightly start
    exec 9>&-
    say 'What went out since the backup'
    compose run --rm --no-deps -T migrate backup reconcile </dev/null
    sed -i 's/^reconciled no$/reconciled yes/' "$root/restored"
    exit
    ;;
  --on-server-sending)
    one_at_a_time
    [ -e "$root/restored" ] || fail 'No restore turned it off. Otherwise: infra/deploy.sh --switch OUTBOUND on'
    grep -qx 'reconciled yes' "$root/restored" ||
      fail 'The reconciling job has not run since the restore, so what went out already would go out again'
    set_setting OUTBOUND on "$root/infra/.env"
    # shellcheck disable=SC2119  # All of it, whatever this script was given.
    up
    mv "$root/restored" "$root/restored.$(date -u +%Y%m%dT%H%M%SZ)"
    say 'Sending is on, unless kill.outbound is'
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
  *) sed -n '2,15s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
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

part --on-server-stop "$name" </dev/null
say 'Restoring'
age --decrypt --identity "$key" "$work/dump.age" | part --on-server-load
part --on-server-start </dev/null
cat <<TEXT

The database is that of $(field made_at). Tell the people who use it: what they did after that is gone.
Sending is still off. Now, in the main app:
  1. Read each standing approval, all of which are paused, and resume or end it.
  2. Look at what waits to leave, and at the items marked "unknown".
Then: infra/backup/restore.sh --sending-on
TEXT
