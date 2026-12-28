#!/usr/bin/env bash
# The secrets of the server (chapter 25 section 5, chapter 24 section 8), from the owner's own machine. Each is a file in
# /etc/superseo/secrets, a folder that root alone can open. Their source is the owner's password manager.
#
#   infra/secrets/secrets.sh make            the first time: makes those the platform makes for itself, writes their
#                                            public halves into infra/.env, and says which the owner has to bring
#   infra/secrets/secrets.sh put <name>      one that the owner brings. You are asked for it and it is not shown, or it
#                                            comes on standard input
#   infra/secrets/secrets.sh list            which are there and since when. Never what is in them
#   infra/secrets/secrets.sh change <name>   a new one in place of one that the platform made
#   infra/secrets/secrets.sh finish <name>   the second half of a change of master_key or pass_signing_key
#   infra/secrets/secrets.sh save            all of them and infra/.env into one file here, closed with a passphrase, for
#                                            the password manager and the offline copy. After every change
#   infra/secrets/secrets.sh load <file>     puts such a file back, on a new server
#
# No secret is ever an argument: it would be left in the history of the shell and shown in the list of programs.
# After `put` and `change` the programs that use the secret are started again. Where the server is: see
# infra/backup/on-server.sh. `save` and `load` need age.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=../backup/on-server.sh
. "$here/../backup/on-server.sh"
usage() { sed -n '2,18s/^# \{0,1\}//p' "$0" >&2; exit 2; }

brought='r2_key signin_google_secret mail_key mail_report_secret pager_mail_key push_token heartbeat_url backup_heartbeat_url pushover_user pushover_token dns_token smoke_token'

# ------------------------------------------------------------------------------- the parts that run on the server
env="$root/infra/.env"
folder() {
  local named
  named="$(setting SECRETS_DIR "$env")"
  echo "${named:-/etc/superseo/secrets}"
}
open_folder() { mkdir -p "$(folder)"; chmod 700 "$(folder)"; }
compose() { (cd "$root/infra" && docker compose "$@"); }
put_file() { # <name>: from standard input, whole or not at all
  local dir
  open_folder
  dir="$(folder)"
  (umask 077 && cat >"$dir/.$1.new")
  [ -s "$dir/.$1.new" ] || fail "Nothing came for $1, and nothing was changed"
  # A container is given this one file, and its user is not root. The folder keeps everybody else out.
  chmod 444 "$dir/.$1.new"
  mv "$dir/.$1.new" "$dir/$1"
}
# Compose wants each file that it names, also one that is not used yet.
empty_file() { [ -e "$(folder)/$1" ] || install -m 444 /dev/null "$(folder)/$1"; }
# The program of the image makes what is missing, and prints the public halves for .env.
make_missing() { # [<target_dir>]
  local target="${1:-$(folder)}" image lines line name status=0
  mkdir -p "$target"
  chmod 700 "$target"
  for name in backup_heartbeat_url pushover_user pushover_token pager_mail_key; do
    [ -e "$target/$name" ] || install -m 444 /dev/null "$target/$name"
  done
  image="$(setting REGISTRY "$env")/app@$(setting APP_DIGEST "$env")"
  lines="$(docker run --rm --network none --user 0:0 --cap-drop ALL --volume "$target:/out" "$image" secrets /out)" ||
    status=$?
  # 3: some are still to be brought, and it has said which.
  [ "$status" = 0 ] || [ "$status" = 3 ] || exit "$status"
  # A key ends in `=`, which `read` would take away as a mark between fields.
  while IFS= read -r line; do
    [ -z "$line" ] || set_setting "${line%%=*}" "${line#*=}" "$env"
  done <<<"$lines"
}
# Compose does not see that a file has changed, so whoever reads it is started again. Those that are not up stay down.
start_again() { # <name of the secret>
  local services=() service
  for service in $(compose config --format json | jq -r --arg name "$1" '
    .services | to_entries[] | select(.value.profiles == null)
    | select([.value.secrets[]?.source] | index($name)) | .key'); do
    [ -z "$(compose ps --quiet "$service")" ] || services+=("$service")
  done
  if [ "${#services[@]}" -eq 0 ]; then echo 'No program that runs reads it'; return; fi
  echo "Starting again: ${services[*]}"
  compose up --detach --no-deps --force-recreate "${services[@]}"
  up --no-deps "${services[@]}"
}
new_first_line() { # <name>: a new key in front, and the one in use behind it
  local file
  file="$(folder)/$1"
  [ "$(grep -c . "$file")" = 1 ] || fail "A change of $1 is half done: secrets.sh finish $1"
  { openssl rand -base64 32; cat "$file"; } | put_file "$1"
}
only_first_line() { # <name>
  local file
  file="$(folder)/$1"
  [ "$(grep -c . "$file")" = 2 ] || fail "No change of $1 is under way"
  head -n 1 "$file" | put_file "$1"
}
# Takes made secrets away, so that they are made anew.
# Replaces made secrets atomically via a sibling staging folder so live single-file bind mounts never hit unlink/create EACCES.
make_anew() { # <name> ...
  local dir file base name
  open_folder
  dir="$(folder)"
  stage=''
  trap 'rm -rf "${stage:-}"' EXIT
  stage="$(mktemp -d "$(dirname "$dir")/.secrets-anew.XXXXXX")"
  chmod 700 "$stage"
  for file in "$dir"/*; do
    [ -f "$file" ] || continue
    base="$(basename "$file")"
    case " $* " in *" $base "*) continue ;; esac
    cp -p "$file" "$stage/$base"
  done
  make_missing "$stage"
  for name in "$@"; do
    [ ! -e "$stage/$name" ] || mv -f "$stage/$name" "$dir/$name"
  done
  rm -rf "${stage:?}"
  stage=''
  trap - EXIT
}
one_at_a_time() {
  # A new server that loads its secrets first has nothing there yet.
  mkdir -p "$root"
  exec 9>"$root/lock"
  flock --timeout 900 9 || fail 'A deploy or a backup is still at work'
}

change() { # <name> [--yes]
  local name="$1"
  case "$name" in
    pass_signing_key)
      # The broker learns the new key before anything is signed with it.
      new_first_line "$name"
      make_missing
      up --no-deps broker
      start_again "$name"
      echo 'Two keys hold now. In an hour no pass of the old one is left: then secrets.sh finish pass_signing_key'
      ;;
    master_key)
      new_first_line "$name"
      start_again "$name"
      echo 'What is made from now on is closed with the new key. Next: secrets.sh finish master_key'
      ;;
    session_secret | searxng_secret)
      make_anew "$name"
      start_again "$name"
      ;;
    postgres_password)
      make_anew postgres_password database_url_migrate
      # Over the socket inside the container, which asks for no password, and past the log of the server.
      { echo 'set log_statement = none; set log_min_error_statement = panic;'
        printf "alter role postgres password '%s';\n" "$(cat "$(folder)/postgres_password")"; } |
        compose exec -T postgres psql --quiet --username=postgres --dbname=postgres --set=ON_ERROR_STOP=1
      ;;
    database_url_api | database_url_admin | database_url_worker | database_url_backup)
      make_anew "$name"
      # It gives each user the password of its file.
      compose run --rm --no-deps -T migrate </dev/null
      start_again "$name"
      ;;
    redis_url | redis_conf)
      make_anew redis_url redis_conf
      start_again redis_conf
      start_again redis_url
      ;;
    grafana_password)
      make_anew "$name"
      compose exec -T grafana grafana cli admin reset-admin-password --password-from-stdin <"$(folder)/$name"
      ;;
    webpush_private_key | broker_identity_key | broker_sealing_key)
      [ "${2:-}" = --yes ] || fail "A change of $name ends what was made with it. After one of webpush_private_key each browser has to allow notices again. After one of a key of the broker each site password for the cloud is typed in again. To do it: secrets.sh change $name --yes"
      make_anew "$name"
      # The public half in .env goes to others than those that read the file.
      up
      start_again "$name"
      ;;
    *) fail "$name is brought by the owner: make a new one at its provider, and then secrets.sh put $name" ;;
  esac
}
finish() { # <name>
  case "$1" in
    master_key)
      [ "$(grep -c . "$(folder)/$1")" = 2 ] || fail "No change of $1 is under way"
      compose run --rm --no-deps -T --entrypoint /app/infra/images/app/entry.sh worker rewrap </dev/null
      only_first_line "$1"
      start_again "$1"
      echo 'The old master key opens nothing any more but the backups from before now: keep it for 35 days'
      ;;
    pass_signing_key)
      only_first_line "$1"
      make_missing
      start_again "$1"
      up --no-deps broker
      ;;
    *) fail 'Only master_key and pass_signing_key change in two halves' ;;
  esac
}
load() { # What `save` made, from standard input
  local dir file name
  mkdir -p "$root/infra"
  # Not local: it is removed at the end of the script, whichever way that comes.
  work="$(mktemp -d "$root/load.XXXXXX")"
  trap 'rm -rf "${work:?}"' EXIT
  tar --extract --directory "$work" --no-same-owner
  if [ ! -s "$work/.env" ] || [ ! -s "$work/secrets/master_key" ]; then fail 'This is not a file of secrets.sh save'; fi
  install -m 600 "$work/.env" "$env"
  dir="$(folder)"
  if [ -e "$dir/master_key" ] && ! cmp -s "$work/secrets/master_key" "$dir/master_key"; then
    fail "$dir has another master key already. Move that folder away first"
  fi
  open_folder
  for file in "$work"/secrets/*; do
    name="$(basename "$file")"
    if [ -s "$file" ]; then put_file "$name" <"$file"; else empty_file "$name"; fi
  done
  echo "$(find "$dir" -type f | wc -l) secrets are in $dir, and the settings in $env"
}

case "${1:-}" in
  --on-server-*) one_at_a_time ;;
esac
case "${1:-}" in
  --on-server-make) make_missing; exit ;;
  --on-server-put) put_file "$2"; start_again "$2"; exit ;;
  --on-server-list)
    for file in "$(folder)"/*; do
      [ -f "$file" ] || continue
      if [ -s "$file" ]; then echo "$(date -u -r "$file" +%Y-%m-%d)  ${file##*/}"; else echo "empty       ${file##*/}"; fi
    done
    exit
    ;;
  --on-server-change) change "$2" "${3:-}"; exit ;;
  --on-server-finish) finish "$2"; exit ;;
  --on-server-save)
    dir="$(folder)"
    stage="$(mktemp -d "${TMPDIR:-/tmp}/superseo-save.XXXXXX")"
    trap 'rm -rf "${stage:?}"' EXIT
    ln -s "$dir" "$stage/secrets"
    tar -ch -C "$stage" secrets -C "$root/infra" .env
    exit
    ;;
  --on-server-load) load; exit ;;
esac

# -------------------------------------------------------------------------------------- on the owner's machine
part() { server "SUPERSEO_ROOT=$(printf %q "$root") bash $(printf %q "$root/infra/secrets/secrets.sh") $*"; }
is_name() { [[ "$1" =~ ^[a-z][a-z0-9_]{1,40}$ ]] || usage; }
ask() { # <what>: one line, not shown
  local value=''
  if [ -t 0 ]; then
    read -r -s -p "$1: " value
    echo >&2
  else
    IFS= read -r value || [ -n "$value" ] || fail 'Nothing came on standard input'
  fi
  printf '%s' "$value"
}
put() { # <name>
  local name="$1" value id secret
  case " $brought " in
    *" $name "*) ;;
    *) fail "$name is made by the platform: secrets.sh change $name" ;;
  esac
  if [ "$name" = r2_key ]; then
    id="$(ask 'The access key id')"
    secret="$(ask 'The secret access key')"
    [[ "$id" =~ ^[0-9A-Za-z]{16,128}$ && "$secret" =~ ^[0-9A-Za-z/+=]+$ && "${#secret}" -ge 16 && "${#secret}" -le 256 ]] ||
      fail 'These are not the two parts of an R2 access key'
    value="{\"access_key_id\":\"$id\",\"secret_access_key\":\"$secret\"}"
  else
    value="$(ask "$name")"
  fi
  [ -n "$value" ] || fail 'Nothing was given'
  # What can be seen to be wrong is said here, and not by a program that does not start.
  case "$name" in
    mail_key) [[ "$value" == xkeysib-* ]] || fail "It begins with 'xkeysib-'" ;;
    pager_mail_key) [[ "$value" == xsmtpsib-* ]] || fail "It begins with 'xsmtpsib-'" ;;
    mail_report_secret) [ "${#value}" -ge 24 ] || fail 'Use a token of at least 24 characters' ;;
    heartbeat_url | backup_heartbeat_url) [[ "$value" == https://* ]] || fail 'It is an address that begins with https://' ;;
  esac
  printf '%s\n' "$value" | part --on-server-put "$name"
}

case "${1:-}" in
  make) part --on-server-make </dev/null ;;
  list) part --on-server-list </dev/null ;;
  put) is_name "${2:-}"; put "$2" ;;
  change | finish)
    is_name "${2:-}"
    [ -z "${3:-}" ] || [ "$3" = --yes ] || usage
    part "--on-server-$1" "$2" "${3:-}" </dev/null
    echo 'Now: infra/secrets/secrets.sh save, for the password manager'
    ;;
  save)
    needs age
    out="superseo-secrets-$(date -u +%Y-%m-%d).tar.age"
    [ ! -e "$out" ] || fail "$out is here already"
    # It goes from ssh into age. Nothing that can be read is written here.
    part --on-server-save </dev/null | age --passphrase --output "$out"
    echo "$out: put it into the password manager with its passphrase, and one copy offline. Then remove it here."
    ;;
  load)
    needs age
    [ -r "${2:-}" ] || usage
    age --decrypt "$2" | part --on-server-load
    ;;
  *) usage ;;
esac
