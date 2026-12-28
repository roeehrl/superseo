# shellcheck shell=bash
# What the scripts of infra/ share: how one that runs on the owner's machine reaches the server, and the settings of the
# stack. It is read by them with `.`, on a Mac with its bash 3.2 too.
#
#   SUPERSEO_SERVER   whom ssh is asked for: `superseo` without it, a Host of ~/.ssh/config. `here`: this machine is it
#   SUPERSEO_ROOT     the folder of the platform on the server: /opt/superseo without it

root="${SUPERSEO_ROOT:-/opt/superseo}"
# A log has no use for each container that is made and started. What goes wrong is said all the same.
export COMPOSE_PROGRESS=quiet
fail() { echo "$*" >&2; exit 1; }
say() { echo "$(date -u +%H:%M:%S)  $*"; }
needs() { # <program> ...
  local program
  for program in "$@"; do command -v "$program" >/dev/null || fail "This needs $program, which is not on this machine"; done
}

# Runs a line of bash on the server. What stands on standard input goes with it, and never into the line.
server() { # <line>
  local where="${SUPERSEO_SERVER:-superseo}"
  # shellcheck disable=SC2029  # The line is made here, and quoted for the shell there.
  if [ "$where" = here ]; then bash -c "$1"; else ssh "$where" "bash -c $(printf %q "$1")"; fi
}
# The same in the folder of the stack.
stack() { server "cd $(printf %q "$root/infra") && $1"; }

# What the platform is. The rest of the stack only watches it, or searches the open web for it.
platform=(postgres redis api admin-api caddy worker broker)
# On the server: `docker compose up`, until it is healthy. A broker is healthy when it has its line to the API, and
# after the API was away it takes up to a minute to try again, for which compose alone does not wait. With nothing after
# it: the whole stack, in which only the platform itself has to come up.
up() { # <more for docker compose up> ...
  local left
  if [ "$#" = 0 ]; then
    up "${platform[@]}" && up_beside
    return
  fi
  for left in 6 5 4 3 2 1 0; do
    (cd "$root/infra" && docker compose up --detach --wait --wait-timeout 420 "$@") && return
    [ "$left" = 0 ] || sleep 10
  done
  return 1
}

# The services beside the platform. What does not come up is named and holds nothing up: no release, no restore and no
# change of a key. What needs the search of the open web waits for it.
up_beside() {
  local service
  for service in $(cd "$root/infra" && docker compose config --services); do
    case " ${platform[*]} " in *" $service "*) continue ;; esac
    (cd "$root/infra" && docker compose up --detach --wait --wait-timeout 420 --no-deps "$service") && continue
    echo "$service is not healthy. The rest goes on without it. The end of its log:" >&2
    (cd "$root/infra" && docker compose logs --no-log-prefix --tail 25 "$service") >&2 || true
  done
}

# The value of a line of a file .env, as docker compose reads it. No quotes stand in ours.
setting() { sed -n "s/^$1=//p" "$2" | tail -n 1; } # <NAME> <file>
set_setting() { # <NAME> <value> <file>: in the place of the line that is there, also of one behind a #
  local made
  made="$(NAME="$1" VALUE="$2" awk '
    BEGIN { name = ENVIRON["NAME"]; line = name "=" ENVIRON["VALUE"] }
    index($0, name "=") == 1 || index($0, "# " name "=") == 1 { if (!done) print line; done = 1; next }
    { print }
    END { if (!done) print line }' "$3")"
  printf '%s\n' "$made" >"$3.new"
  chmod 600 "$3.new"
  mv "$3.new" "$3"
}
