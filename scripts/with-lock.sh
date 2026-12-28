#!/usr/bin/env bash
# Runs a heavy command (an export of an app, Playwright, all the tests of a package) while no other one runs.
# The machine is shared and has no swap, so everyone puts this before such a command:
#   bash scripts/with-lock.sh pnpm --filter @superseo/ui test
# A command inside one that holds the lock already runs at once. WITH_LOCK_WAIT is how many seconds to wait
# for the lock, an hour without it. WITH_LOCK_LIMIT is how long the command may take, half an hour without it.
# WITH_LOCK_SLOTS is how many such commands a big machine bears at once, one without it. With more than one,
# what writes a build folder or takes fixed ports (the web build, Playwright, the gallery, the pictures) still
# runs alone, under a lock of its own.
set -euo pipefail
[ "$#" -gt 0 ] || { echo "with-lock.sh <command> [arguments]" >&2; exit 2; }
if [ -n "${WITH_LOCK_HELD:-}" ]; then exec "$@"; fi

# One place for everyone, whatever TMPDIR says.
wait="${WITH_LOCK_WAIT:-3600}"
slots="${WITH_LOCK_SLOTS:-1}"
name=heavy
if [ "$slots" -gt 1 ]; then
  case " $* " in
    *playwright* | *gallery* | *screen-shot* | *e2e* | *" build"* | *" export"* | *dev-web*) name=alone slots=1 ;;
  esac
fi

command -v flock >/dev/null || { echo "with-lock.sh needs flock (macOS: brew install flock)." >&2; exit 2; }
if [ "$slots" -le 1 ]; then
  lock="/tmp/superseo-$name-$(id -u).lock"
  holder="$lock.holder"
  exec 9>"$lock"
  if ! flock --nonblock 9; then
    echo "Waiting for the $name lock. It runs: $(cat "$holder" 2>/dev/null || echo unknown)" >&2
    flock --timeout "$wait" 9 || { echo "Waited $wait seconds for the $name lock." >&2; exit 75; }
  fi
else
  # Several places: the first free one. flock cannot wait for any one of several files, so this looks again.
  until=$((SECONDS + wait))
  said=no
  while :; do
    for slot in $(seq 1 "$slots"); do
      lock="/tmp/superseo-$name-$(id -u).$slot.lock"
      exec 9>"$lock"
      if flock --nonblock 9; then break 2; fi
    done
    if [ "$said" = no ]; then echo "Waiting for one of the $slots places of the $name lock." >&2; said=yes; fi
    [ "$SECONDS" -lt "$until" ] || { echo "Waited $wait seconds for the $name lock." >&2; exit 75; }
    sleep 2
  done
  holder="$lock.holder"
fi
printf '%s\n' "$*" >"$holder"

# GNU timeout is "gtimeout" where Homebrew installed coreutils (macOS has none of its own).
limit_with="$(command -v timeout || command -v gtimeout || true)"
[ -n "$limit_with" ] || { echo "with-lock.sh needs timeout of GNU coreutils (macOS: brew install coreutils)." >&2; exit 2; }

# The command does not inherit the lock: something it left running would hold it for ever. It is a group of
# its own, so that stopping this script stops all of it.
export WITH_LOCK_HELD=1
"$limit_with" --kill-after=20 "${WITH_LOCK_LIMIT:-1800}" "$@" 9>&- &
child=$!
trap 'kill -TERM "$child" 2>/dev/null || true' INT TERM HUP
status=0
wait "$child" || status=$?
# A signal ends the first wait before the command has ended.
while kill -0 "$child" 2>/dev/null; do wait "$child" || status=$?; done
if [ "$status" = 124 ]; then echo "Stopped after ${WITH_LOCK_LIMIT:-1800} seconds: $*" >&2; fi
rm -f "$holder"
exit "$status"
