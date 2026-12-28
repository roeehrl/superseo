#!/usr/bin/env bash
# Deploys a release (chapter 25 section 6), from the owner's own machine, over the private network:
#
#   infra/deploy.sh <commit>              the images of that commit, which the build has pushed
#   infra/deploy.sh --rollback [<commit>] the images of the release before this one, or of a named earlier one
#   infra/deploy.sh --status              what runs, and what it can go back to
#   infra/deploy.sh --follow              the output of the newest deploy, when the line to the server broke
#   infra/deploy.sh --switch <MCP | OUTBOUND | AGENTS> <on | off>
#                                         the hard form of three kill switches (section 12), at once, also when the API
#                                         or the database does not answer
#   infra/deploy.sh --prepare <commit>    a new server: only puts the files of infra/ there, with a .env to fill in
#
#   --as <email>      who deploys, for the release record. Needed when the platform has more than one owner
#   --notes <text>    what the release changes, for the release record
#   --unmerged        takes a commit that is not on origin/main. For a trial on a staging stack
#
# On the server it takes these steps, and stops at the first that fails:
#   the images by digest · a backup, before a migration that drops or rewrites data · the migrations · the API and the
#   admin API, waiting for their health · the edge · the worker, gently · the broker, when its sessions have ended or
#   after 5 minutes · the release record · the smoke test.
# Until the migrations are through, nothing that runs is touched. A step after them that fails puts the release before
# it back. When only the smoke test fails, the new release stays and you are asked whether to go back.
# It can be run again at any time: what is done already is found done. It goes on when the line to the server breaks.
# Where the server is: see infra/backup/on-server.sh.
set -euo pipefail
self="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
# shellcheck source=backup/on-server.sh
. "$(dirname "$self")/backup/on-server.sh"
usage() { sed -n '2,26s/^# \{0,1\}//p' "$self" >&2; exit 2; }
# What the smoke test answers for: the release runs, and something is wrong with it.
smoke_failed=4

# =================================================================================================== on the server

live="$root/infra"
in_live() { (cd "$live" && docker compose "$@"); }
is_up() { [ -n "$(cd "$live" && docker compose ps --quiet --status running "$1" 2>/dev/null)" ]; }
kept() { if [ -s "$root/$1" ]; then cat "$root/$1"; fi; } # `live`, `previous` or `going`: a commit, or nothing

# The digests of the three images of a commit. A tag can be moved, so it is read once, and kept with the release.
resolve() { # <commit> <registry>
  local file="$root/releases/$1/digests" name digest
  [ ! -s "$file" ] || return 0
  : >"$file.new"
  for name in app broker web; do
    digest="$(docker buildx imagetools inspect "$2/$name:$1" --format '{{.Manifest.Digest}}')" ||
      fail "The registry has no $2/$name:$1. Did the build of this commit pass?"
    [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || fail "$2/$name:$1 has no digest that could be read"
    echo "$(tr '[:lower:]' '[:upper:]' <<<"$name")_DIGEST=$digest" >>"$file.new"
  done
  mv "$file.new" "$file"
}
with_digests() { # <commit> <file .env>
  local name value
  while IFS='=' read -r name value; do set_setting "$name" "$value" "$2"; done <"$root/releases/$1/digests"
}
# Each image is there, and is of that commit.
pull() { # <commit> <file .env>
  local registry name image of
  registry="$(setting REGISTRY "$2")"
  for name in app broker web; do
    image="$registry/$name@$(setting "$(tr '[:lower:]' '[:upper:]' <<<"$name")_DIGEST" "$2")"
    docker image inspect "$image" >/dev/null 2>&1 || docker pull --quiet "$image"
    of="$(docker image inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$image" | sed -n 's/^RELEASE=//p')"
    [ "$of" = "$1" ] || fail "$image was built from ${of:-an unknown commit}, and not from $1"
  done
}
# The files of a release take the place of those that are live. The settings of the server stay as they are there:
# OUTBOUND=off outlives every deploy.
put_live() { # <commit>
  mkdir -p "$live"
  local changed
  changed="$(rsync --archive --delete --itemize-changes --exclude=/.env "$root/releases/$1/infra/" "$live/")"
  with_digests "$1" "$live/.env"
  if grep -q ' metrics/' <<<"$changed"; then touch "$root/metrics-changed"; fi
  if grep -q ' searxng/' <<<"$changed"; then touch "$root/searxng-changed"; fi
}
start() { # <service> ...
  if [ "$*" = broker ]; then
    up --no-deps broker && return
  else
    # What does not come up at once will not: the release before it is put back.
    in_live up --detach --wait --wait-timeout 420 --no-deps "$@" && return
  fi
  echo "Not healthy: $*. The end of its log:" >&2
  in_live logs --no-log-prefix --tail 25 "$@" >&2 || true
  return 1
}
# The order of section 6. Whoever has not changed is left alone by compose.
start_all() {
  say 'The database and Redis' && start postgres redis || return
  say 'The API and the admin API' && start api admin-api || return
  say 'The edge, with the web builds' && start caddy || return
  # It stops taking jobs, gives what runs 60 seconds, and then the new one starts.
  say 'The worker' && start worker || return
  # It takes no new session, and ends when the last one has or after 5 minutes.
  say 'The broker' && start broker || return
  if [ -e "$root/metrics-changed" ]; then
    if in_live up --detach --no-deps --force-recreate metrics grafana; then
      rm -f "$root/metrics-changed"
    else
      echo 'metrics or grafana was not started again, so it has not read its new settings. The next deploy tries it again' >&2
    fi
  fi
  # A file that it reads has changed, which compose does not see.
  if [ -e "$root/searxng-changed" ]; then
    if in_live up --detach --no-deps --force-recreate searxng; then
      rm -f "$root/searxng-changed"
    else
      echo 'searxng was not started again, so it has not read its new settings. The next deploy tries it again' >&2
    fi
  fi
  say 'What watches it, and the search of the open web'
  up_beside
}
go_back() { # <commit>: after a step that failed
  echo "Putting $1 back" >&2
  put_live "$1"
  if start_all; then echo "$1 runs again" >&2; rm -f "$root/going"; else echo "$1 does not come up either: the runbooks of chapter 25 section 13" >&2; fi
  exit 1
}

record() { # <commit> <is_rollback> <who> <notes> <the migrations, as JSON>
  local as=() answer status=0 found
  [ -z "$3" ] || as=(--as "$3")
  # Run a second time, the deploy leaves one record.
  answer="$(in_live run --rm -T ops read release.list --limit 1 --kinds '["server"]' "${as[@]}" </dev/null 2>&1)" || status=$?
  if [ "$status" != 0 ]; then
    if grep -q 'has no such owner' <<<"$answer"; then
      echo 'There is no release record: the platform has no owner yet. After the first sign-in, run this deploy again' >&2
      return 0
    fi
    tail -n 5 <<<"$answer" >&2
    return 1
  fi
  found="$(sed -n '/^{/,$p' <<<"$answer" | jq -r '.data.items[0] | "\(.commit_sha) \(.is_rollback)"')"
  if [ "$found" = "$1 $2" ]; then echo 'It is recorded already'; return 0; fi
  jq -n --arg commit "$1" --argjson back "$2" --arg notes "$4" --argjson migrations "$5" \
    --rawfile digests "$root/releases/$1/digests" '{
      kind: "server", version: $commit[0:12], commit_sha: $commit, is_rollback: $back, notes: $notes, migrations: $migrations,
      images: ($digests | split("\n") | map(select(. != "") | split("=") | { key: (.[0] | rtrimstr("_DIGEST") | ascii_downcase), value: .[1] }) | from_entries)
    }' >"$live/.release.json"
  chmod 644 "$live/.release.json"
  in_live run --rm -T --volume "$live/.release.json:/here/.release.json:ro" ops call release.record --file .release.json "${as[@]}" </dev/null >"$root/record.json" || status=$?
  rm -f "$live/.release.json"
  [ "$status" = 0 ] || { jq -r '.refusal.next.text? // .' "$root/record.json" >&2 || true; return 1; }
}

# What runs on the server and in no container: the nightly backup and the watching, by its own clock.
install_timers() {
  if [ ! -d /run/systemd/system ] || [ "$root" != /opt/superseo ]; then
    echo 'There is no systemd for /opt/superseo here, so nothing starts the nightly backup and the watching' >&2
    return
  fi
  # What the watching needs on the server itself. The backup tells it of its success.
  bash "$live/metrics/host/install.sh"
  install -m 644 "$live/backup/superseo-backup.service" "$live/backup/superseo-backup.timer" /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable --now superseo-backup.timer
}
# What nothing can go back to any more: files of old releases, and their images, which are large.
clean() {
  local commit image registry keep
  registry="$(setting REGISTRY "$live/.env")"
  keep="$(cat "$root/releases/$(kept live)/digests" "$root/releases/$(kept previous)/digests" 2>/dev/null || true)"
  # shellcheck disable=SC2012  # The names are commits.
  for commit in $(ls -t "$root/releases" | tail -n +11); do
    case "$commit" in "$(kept live)" | "$(kept previous)") ;; *) rm -rf "${root:?}/releases/${commit:?}" ;; esac
  done
  docker image ls --digests --format '{{.Repository}} {{.Digest}}' | while read -r name image; do
    case "$name" in "$registry/app" | "$registry/broker" | "$registry/web") ;; *) continue ;; esac
    # One that a container uses stays by itself.
    grep -q "=$image$" <<<"$keep" || docker image rm "$name@$image" >/dev/null 2>&1 || true
  done
}

# All of it. `is_back`: true for the images of an earlier release.
on_server() { # <commit> <is_back> <who> <notes>
  local commit="$1" is_back="$2" who="$3" notes="$4" new="$root/releases/$1/infra" before pending='{"pending":[]}' risky names
  needs docker jq rsync flock
  exec 9>"$root/lock"
  flock --timeout 1800 9 || fail 'Another deploy, or the backup, is still at work'
  [ -d "$new" ] || fail "The files of $commit are not on the server"
  [ -s "$live/.env" ] || fail "$live/.env is missing: infra/deploy.sh --prepare $commit, and rebuild.md"
  before="$(kept live)"

  say "Release $commit$([ "$is_back" = false ] || echo ', going back')"
  resolve "$commit" "$(setting REGISTRY "$live/.env")"
  # Its own folder, with the settings of the server and its own images. Nothing that runs reads it.
  install -m 600 "$live/.env" "$new/.env"
  with_digests "$commit" "$new/.env"
  (cd "$new" && docker compose --profile once config --quiet) || fail 'The settings do not fit this release. Nothing was changed'
  say 'The images, by digest'
  pull "$commit" "$new/.env"
  (cd "$new" && docker compose --profile once pull --quiet --policy missing --ignore-buildable)

  if [ "$is_back" = false ]; then
    if ! is_up postgres; then
      say 'The first start of the database'
      [ -n "$before" ] || put_live "$commit"
      in_live up --detach --wait postgres redis
    fi
    say 'The migrations that wait'
    pending="$(cd "$new" && docker compose run --rm --no-deps -T migrate migrations </dev/null)" ||
      fail 'They could not be read. An older release is put back with --rollback. Nothing was changed'
    names="$(jq -r '[.pending[].name] | join(", ")' <<<"$pending")"
    echo "  ${names:-none}"
    risky="$(jq -r '[.pending[] | select(.destructive) | .name][0] // empty' <<<"$pending")"
    if [ -n "$risky" ]; then
      local has_table applied
      has_table="$(in_live exec -T postgres psql --username=postgres --dbname=superseo --no-align --tuples-only \
        --command "select (to_regclass('app.schema_migrations') is not null)::int" \
        </dev/null 2>/dev/null || true)"
      [[ "$has_table" =~ ^[01]$ ]] || fail "Could not check whether the database has applied migrations before $risky"
      if [ "$has_table" = 1 ]; then
        applied="$(in_live exec -T postgres psql --username=postgres --dbname=superseo --no-align --tuples-only \
          --command "select count(*) from app.schema_migrations" \
          </dev/null 2>/dev/null || true)"
      else
        applied=0
      fi
      [[ "$applied" =~ ^[0-9]+$ ]] || fail "Could not check whether the database has applied migrations before $risky"
      if [ "$applied" -gt 0 ]; then
        say "A backup first: $risky drops or rewrites data"
        if [ -n "$before" ]; then
          # By the release that runs, whose schema it still is.
          in_live run --rm --no-deps -T backup backup --before "$risky" </dev/null || fail 'There is no backup, so nothing was changed'
        else
          # No live release is recorded (for example a rebuilt server with an attached volume).
          (cd "$new" && docker compose run --rm --no-deps -T backup backup --before "$risky" </dev/null) ||
            fail 'There is no backup, so nothing was changed'
        fi
      fi
    fi
    say 'migrate'
    (cd "$new" && docker compose run --rm --no-deps -T migrate </dev/null) || {
      echo 'A migration failed. The release before is still serving, and nothing else was changed.' >&2
      [ -z "$risky" ] || echo "If $risky ran in part, the backup from a moment ago is the way back: infra/backup/restore.sh" >&2
      exit 1
    }
  fi

  # From here on something may be half done: --rollback then goes to the release that was whole.
  echo "$commit" >"$root/going"
  put_live "$commit"
  if ! start_all; then
    if [ -n "$before" ] && [ "$before" != "$commit" ]; then go_back "$before"; fi
    fail 'It does not come up, and there is no release before it to go back to'
  fi
  if [ "$before" != "$commit" ]; then
    # After going back there is nothing further to go back to without naming it.
    if [ "$is_back" = true ]; then rm -f "$root/previous"; else echo "$before" >"$root/previous"; fi
    echo "$commit" >"$root/live"
  fi
  rm -f "$root/going"
  install_timers

  say 'The release record'
  record "$commit" "$is_back" "$who" "$notes" "$(jq -c '[.pending[].name]' <<<"$pending")" ||
    fail 'The release runs, and it is not recorded. Run the same deploy again'
  say 'The smoke test'
  if ! SUPERSEO_ROOT="$root" SMOKE_AS="$who" bash "$live/test/smoke.sh"; then
    say "The release runs, and the smoke test failed at what is said above"
    exit "$smoke_failed"
  fi
  clean
  say "Release $commit is live"
}

# A deploy lasts longer than a line through a private network may. So it runs by itself, and writes what it says into a
# file, which is read from here.
begin() {
  local id
  mkdir -p "$root/log"
  id="$root/log/$(date -u +%Y%m%dT%H%M%SZ)-$$"
  : >"$id.log"
  local detach
  if command -v setsid >/dev/null 2>&1; then detach='setsid'; else detach='nohup'; fi
  # shellcheck disable=SC2016  # The inner shell reads these.
  "$detach" bash -c 'log="$1"; shift; bash "$@" >"$log.log" 2>&1; echo $? >"$log.status"' - "$id" "$self" --on-server "$@" \
    </dev/null >/dev/null 2>&1 9>&- &
  follow "$id"
}
follow() { # [<log>]
  local id="${1:-}" reading
  # shellcheck disable=SC2012  # The names are ours.
  [ -n "$id" ] || id="$(ls -t "$root"/log/*.log 2>/dev/null | head -n 1 | sed 's/\.log$//')"
  [ -n "$id" ] || fail 'There was no deploy yet'
  tail -n +1 -f "$id.log" &
  reading=$!
  until [ -s "$id.status" ]; do sleep 1; done
  sleep 1
  kill "$reading" 2>/dev/null || true
  wait "$reading" 2>/dev/null || true
  exit "$(cat "$id.status")"
}
# The settings of the server hold it, so it outlives every deploy and every start.
switch() { # <name> <on or off>
  if [ "$1 $2" = 'OUTBOUND on' ] && [ -e "$root/restored" ]; then
    fail 'After a restore sending is turned on with: infra/backup/restore.sh --sending-on'
  fi
  set_setting "$1" "$2" "$live/.env"
  # It does not wait for a deploy that works at the same time, which reads the same settings. The database need not
  # answer: a program that cannot come up sends nothing either.
  in_live up --detach --no-deps worker api admin-api
  say "$1 is $2"
}
prepare() { # <commit>
  local registry
  mkdir -p "$live"
  if [ ! -s "$live/.env" ]; then
    rsync --archive --delete "$root/releases/$1/infra/" "$live/"
    install -m 600 "$live/.env.example" "$live/.env"
    echo "Now fill in what is empty in $live/.env, and run the same line again. Or put back what was saved: infra/secrets/secrets.sh load <file>"
    return
  fi
  registry="$(setting REGISTRY "$live/.env")"
  [ -n "$registry" ] || fail "REGISTRY is empty in $live/.env"
  resolve "$1" "$registry"
  [ -n "$(kept live)" ] || put_live "$1"
  echo "The images of $1 are named in $live/.env"
}

case "${1:-}" in
  --on-server) shift; on_server "$@"; exit ;;
  --on-server-begin) shift; begin "$@" ;;
  --on-server-follow) follow ;;
  --on-server-prepare) prepare "$2"; exit ;;
  --on-server-switch) switch "$2" "$3"; exit ;;
  --on-server-status)
    echo "live      $(kept live)"
    echo "previous  $(kept previous)"
    [ ! -s "$root/going" ] || echo "half done $(kept going): run its deploy again, or --rollback"
    in_live ps --format 'table {{.Service}}\t{{.Status}}'
    exit
    ;;
  --on-server-earlier)
    # A deploy that broke off half-way goes back to the release that was whole.
    if [ -s "$root/going" ]; then kept live; else kept previous; fi
    exit
    ;;
esac

# ========================================================================================== on the owner's machine

way=deploy commit='' who='' notes='' unmerged=no switch='' to=''
while [ "$#" -gt 0 ]; do
  case "$1" in
    --rollback) way=rollback; shift ;;
    --prepare) way=prepare; shift ;;
    --status) way=status; shift ;;
    --switch)
      way=switch switch="${2:-}" to="${3:-}"
      [[ "$switch $to" =~ ^(MCP|OUTBOUND|AGENTS)\ (on|off)$ ]] || usage
      shift 3
      ;;
    --follow) way=follow; shift ;;
    --as) who="${2:?An email address}"; shift 2 ;;
    --notes) notes="${2:?The notes}"; shift 2 ;;
    --unmerged) unmerged=yes; shift ;;
    -*) usage ;;
    *) [ -z "$commit" ] || usage; commit="$1"; shift ;;
  esac
done
repository="$(cd "$(dirname "$self")/.." && pwd)"
script="$root/infra/deploy.sh"
run_there() { # <script> <argument> ...
  local line quoted
  line="SUPERSEO_ROOT=$(printf %q "$root") bash"
  for quoted in "$@"; do line+=" $(printf %q "$quoted")"; done
  server "$line" </dev/null
}
# The files of infra/ as they are in that commit, and nothing that lies beside them.
ship() {
  local to; to="$(printf %q "$root/releases/$commit")"
  git -C "$repository" archive --format=tar "$commit" infra |
    server "set -e; mkdir -p $to.new; tar --extract --directory $to.new --no-same-owner; mkdir -p $to; rsync --archive --delete $to.new/infra/ $to/infra/; rm -r $to.new; touch $to"
}
deploy() { # <is_back>
  local status=0
  run_there "$root/releases/$commit/infra/deploy.sh" --on-server-begin "$commit" "$1" "$who" "$notes" || status=$?
  [ "$status" != 255 ] || fail 'The line to the server broke. The deploy goes on there: infra/deploy.sh --follow'
  if [ "$status" = "$smoke_failed" ] && [ "$1" = false ]; then
    local earlier answer=''
    earlier="$(run_there "$script" --on-server-earlier)"
    if [ -n "$earlier" ] && [ -t 0 ]; then
      read -r -p "Go back to $earlier? [y/N] " answer
    fi
    case "$answer" in
      y | Y | yes) commit="$earlier"; deploy true; return ;;
      *) [ -z "$earlier" ] || echo "To go back to $earlier: infra/deploy.sh --rollback" >&2 ;;
    esac
  fi
  return "$status"
}

# Tags a passing forward deploy on origin/main as release/<YYYY-MM-DD> (or -N if that day already has a tag)
# so breaking-change and old-client CI checks have a release to compare against (chapter 26 sections 4 and 16).
tag_release() {
  local existing day tag n
  existing="$(git -C "$repository" tag --points-at "$commit" 'release/*' | head -n 1 || true)"
  if [ -n "$existing" ]; then
    say "Release tag $existing already points to ${commit:0:12}"
    return 0
  fi
  day="$(date -u +%Y-%m-%d)"
  tag="release/$day"
  n=2
  while git -C "$repository" rev-parse --verify --quiet "refs/tags/$tag" >/dev/null; do
    tag="release/$day-$n"
    n=$((n + 1))
  done
  if git -C "$repository" tag -a "$tag" -m "Release $day ($commit)" "$commit" &&
    git -C "$repository" push origin "refs/tags/$tag"; then
    say "Tagged and pushed $tag"
  else
    echo "The deploy passed, but could not push tag $tag. Run: git tag -a $tag -m \"Release $day ($commit)\" $commit && git push origin refs/tags/$tag" >&2
  fi
}

case "$way" in
  status) [ -z "$commit" ] || usage; run_there "$script" --on-server-status; exit ;;
  switch) [ -z "$commit" ] || usage; run_there "$script" --on-server-switch "$switch" "$to"; exit ;;
  follow) [ -z "$commit" ] || usage; run_there "$script" --on-server-follow; exit ;;
  rollback)
    if [ -z "$commit" ]; then
      commit="$(run_there "$script" --on-server-earlier)"
      [ -n "$commit" ] || fail 'There is no release to go back to. Name one: infra/deploy.sh --rollback <commit>'
    else
      commit="$(git -C "$repository" rev-parse --verify "$commit^{commit}")"
    fi
    git -C "$repository" cat-file -e "$commit^{commit}" 2>/dev/null || git -C "$repository" fetch --quiet origin
    ship
    deploy true
    exit
    ;;
esac
[ -n "$commit" ] || usage
needs git
commit="$(git -C "$repository" rev-parse --verify "$commit^{commit}")" || fail 'git does not know this commit. Fetch first'
if [ "$unmerged" = no ]; then
  git -C "$repository" merge-base --is-ancestor "$commit" origin/main 2>/dev/null ||
    fail "$commit is not on origin/main. A change is merged first, so that its checks have run"
fi
ship
case "$way" in
  prepare) run_there "$root/releases/$commit/infra/deploy.sh" --on-server-prepare "$commit" ;;
  deploy)
    deploy false
    if [ "$unmerged" = no ]; then tag_release; fi
    ;;
esac
