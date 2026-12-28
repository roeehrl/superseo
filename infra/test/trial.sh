#!/usr/bin/env bash
# Tries out deploying and recovering on this machine, end to end (chapter 25 sections 5 to 8), with the scripts as they
# are and stand-ins for the bucket, the mail service and the registry:
#
#   bash scripts/with-lock.sh bash infra/test/trial.sh           all of it. Everything is removed at the end
#   KEEP=yes bash infra/test/trial.sh [<step> ...]               some steps, and what they made stays
#   bash infra/test/trial.sh down                                removes it
#
# The steps, in this order: images first people again next broken-migration unhealthy rollback searchless secrets backup drill restore
# pitr switches
# A trial needs docker, age, git, rsync, jq, openssl, and the packages of this repository. TRIAL_DIR is its folder.
# TRIAL_SOURCE is another copy of the repository to take the files and the images from. BUILD_CA and
# NIMERPAY_REPOSITORY_KEY_FILE: see build-images.sh.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source="${TRIAL_SOURCE:-$(cd "$here/../.." && pwd)}"
if [ -n "${TRIAL_DIR:-}" ]; then
  dir="$TRIAL_DIR"
else
  tmp_base="${TMPDIR:-/tmp}"
  case "$tmp_base" in
    /var/folders/* | /private/var/folders/*)
      tmp_base="$HOME/.cache/superseo"
      mkdir -p "$tmp_base"
      ;;
  esac
  dir="${tmp_base%/}/superseo-trial"
fi
project=superseo-trial
registry=127.0.0.1:5055/superseo
repo="$dir/repo"
export SUPERSEO_SERVER=here SUPERSEO_ROOT="$dir/server" TRIAL_DIR="$dir"
export COMPOSE_PROJECT_NAME="$project" NO_PROXY="${NO_PROXY:-localhost,127.0.0.1},.localhost" no_proxy="${no_proxy:-localhost,127.0.0.1},.localhost"
[ ! -s "$dir/root.crt" ] || export CURL_CA_BUNDLE="$dir/root.crt"

title() { printf '\n==== %s\n' "$*"; }
good() { echo "  ok    $*"; }
bad() { echo "  WRONG $*" >&2; exit 1; }
same() { if [ "$2" = "$3" ]; then good "$1"; else bad "$1: $3 in place of $2"; fi; } # <what> <expected> <found>
gives() { # <status> <command ...>: with exactly this status. What it said is in $dir/said
  local expected="$1" status=0
  shift
  "$@" >"$dir/said" 2>&1 || status=$?
  sed 's/^/    | /' "$dir/said"
  same "it ends with $expected" "$expected" "$status"
}
says() { if grep -q -- "$1" "$dir/said"; then good "it says: $1"; else bad "it does not say: $1"; fi; }
compose() { (cd "$SUPERSEO_ROOT/infra" && docker compose "$@"); }
sql() { compose exec -T postgres psql --username=postgres --dbname=superseo --no-align --tuples-only --set=ON_ERROR_STOP=1 "$@"; }
running() { compose exec -T "$1" printenv RELEASE | tr -d '\r'; }
commit_of() { git -C "$repo" rev-parse "refs/tags/$1"; }
health_of() { docker inspect --format '{{.State.Health.Status}}' "$(compose ps --all --quiet "$1")"; }
started_at() { docker inspect --format '{{.State.StartedAt}}' "$(compose ps --quiet "$1")"; }

# A release that differs from the first by a few files. Its images are those of the first with these files over them, so
# that the trial builds the web pages once and not five times.
release_from_first() { # <name>: the files are changed already
  local commit name
  git -C "$repo" add --all
  git -C "$repo" -c user.name=trial -c user.email=trial@superseo.localhost commit --quiet --allow-empty --message "$1"
  git -C "$repo" tag "$1"
  commit="$(commit_of "$1")"
  mkdir -p "$dir/context"
  rsync --archive --delete "$repo/services/db/migrations" "$dir/context/"
  echo "throw new Error('This release does not start');" >"$dir/context/broken.ts"
  for name in app broker web; do
    {
      echo "FROM $registry/$name:$(commit_of first)"
      echo "ENV RELEASE=$commit"
      [ "$name" != app ] || echo 'COPY migrations /app/services/db/migrations'
      [ "$name" != app ] || [ "$1" != unhealthy ] || echo 'COPY broken.ts /app/services/api/src/main.ts'
    } >"$dir/context/Dockerfile"
    docker buildx build --quiet --provenance=false --push --tag "$registry/$name:$commit" "$dir/context" >/dev/null
  done
}

images() {
  title 'The registry, and the images of the first release'
  mkdir -p "$dir/outside"
  docker run --detach --name "$project-registry" --publish 127.0.0.1:5055:5000 registry:2 >/dev/null
  mkdir -p "$repo"
  git -C "$source" ls-files --cached --others --exclude-standard -z 2>/dev/null |
    while IFS= read -r -d '' file; do [ ! -e "$source/$file" ] || printf '%s\0' "$file"; done |
    rsync --archive --from0 --files-from=- "$source/" "$repo/"
  git -C "$repo" init --quiet --initial-branch=main
  git -C "$repo" add --all
  git -C "$repo" -c user.name=trial -c user.email=trial@superseo.localhost commit --quiet --message first
  git -C "$repo" tag first
  REGISTRY="$registry" bash "$repo/scripts/build-images.sh" --release first --push 2>&1 | tail -n 5

  # An authority of its own for the names outside.
  (
    cd "$dir/outside"
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 30 -subj '/CN=trial' -keyout ca.key -out ca.crt 2>/dev/null
    openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj '/CN=outside' -keyout site.key -out site.csr 2>/dev/null
    printf 'subjectAltName=DNS:invented.r2.cloudflarestorage.com,DNS:api.brevo.com' >san
    openssl x509 -req -in site.csr -CA ca.crt -CAkey ca.key -days 30 -extfile san -out site.crt 2>/dev/null
    chmod 644 ./*
    cat >Caddyfile <<'TEXT'
{
	admin off
	auto_https off
}
invented.r2.cloudflarestorage.com:443 {
	tls /trial/site.crt /trial/site.key
	reverse_proxy store:9090
}
api.brevo.com:443 {
	tls /trial/site.crt /trial/site.key
	header content-type application/json
	respond `{"email":"notices@superseo.localhost"}` 200
}
TEXT
  )
}

# Ubuntu 24.04 and Colima restrict unprivileged user namespaces under AppArmor unconfined; use the chrome profile when present.
apparmor_overlay="$dir/compose.apparmor.yml"
detect_apparmor() {
  local restricted
  restricted="$(docker run --rm --network none --security-opt apparmor=unconfined alpine:latest \
    cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)"
  if [ "$restricted" = 1 ] && docker run --rm --network none --security-opt apparmor=chrome alpine:latest true >/dev/null 2>&1; then
    cat >"$apparmor_overlay" <<'YAML'
services:
  broker:
    security_opt: !override
      - no-new-privileges:true
      - seccomp=./runner/seccomp.json
      - systempaths=unconfined
      - apparmor=chrome
YAML
  else
    rm -f "$apparmor_overlay"
  fi
}

first() {
  title 'A new server: the files, the settings, the secrets, the first deploy'
  local env="$SUPERSEO_ROOT/infra/.env" line compose_file="compose.yml:$here/trial.compose.yml"
  detect_apparmor
  [ ! -f "$apparmor_overlay" ] || compose_file="$compose_file:$apparmor_overlay"
  same 'a commit that is not on origin/main is refused' 1 "$(bash "$repo/infra/deploy.sh" first >/dev/null 2>&1 && echo 0 || echo $?)"
  git -C "$repo" update-ref refs/remotes/origin/main first
  gives 0 bash "$repo/infra/deploy.sh" --prepare first
  if grep -q -- '-pq=false' <<<"$(age-keygen --help 2>&1 || true)"; then
    age-keygen -pq=false --output "$dir/backup.key" 2>/dev/null
  else
    age-keygen --output "$dir/backup.key" 2>/dev/null
  fi
  # shellcheck source=../backup/on-server.sh
  . "$here/../backup/on-server.sh"
  while read -r line; do set_setting "${line%%=*}" "${line#*=}" "$env"; done <<TEXT
COMPOSE_FILE=$compose_file
COMPOSE_PROJECT_NAME=$project
TRIAL_DIR=$dir
REGISTRY=$registry
PUBLIC_ADDRESS=127.0.0.1
PRIVATE_ADDRESS=127.0.0.1
PRIVATE_NETWORK=private_ranges
VOLUME_DIR=$dir
SECRETS_DIR=$dir/secrets
BASE_DOMAIN=superseo.localhost
APP_ORIGIN=https://superseo.localhost:8543
API_ORIGIN=https://api.superseo.localhost:8543
RUNNER_ORIGIN=https://runner.superseo.localhost:8543
ADMIN_ORIGIN=https://admin.superseo.localhost:9543
ADMIN_API_ORIGIN=https://admin-api.superseo.localhost:9543
DASHBOARDS_ORIGIN=https://admin.superseo.localhost:9500
DEPLOYMENT=development
PUBLIC_CERTIFICATES=internal
R2_ACCOUNT=invented
R2_BUCKET_FILES=files
R2_BUCKET_BACKUPS=backups
BACKUP_PUBLIC_KEY=$(age-keygen -y "$dir/backup.key")
SIGNIN_GOOGLE_CLIENT=invented
MAIL_FROM=notices@superseo.localhost
LOG_DRIVER=json-file
TEXT
  gives 0 bash "$repo/infra/deploy.sh" --prepare first
  gives 0 bash "$repo/infra/secrets/secrets.sh" make
  printf 'inventedinventedinvented\ninventedinventedinvented\n' | bash "$repo/infra/secrets/secrets.sh" put r2_key
  for line in signin_google_secret=invented mail_key=xkeysib-invented "mail_report_secret=$(openssl rand -hex 24)" \
    push_token=invented heartbeat_url=https://heartbeat.invalid/worker; do
    printf '%s\n' "${line#*=}" | bash "$repo/infra/secrets/secrets.sh" put "${line%%=*}" >/dev/null
  done
  gives 0 bash "$repo/infra/secrets/secrets.sh" list
  # The names have certificates of an authority that nobody knows yet, and nobody can use `ops`.
  gives 4 bash "$repo/infra/deploy.sh" first
  says 'the platform has no owner yet'
}

people() {
  title 'The authority of the names, the sample people, and the token of the smoke test'
  compose cp caddy:/data/caddy/pki/authorities/local/root.crt "$dir/root.crt" 2>/dev/null
  export CURL_CA_BUNDLE="$dir/root.crt"
  local address password
  address="$(docker inspect --format "{{(index .NetworkSettings.Networks \"${project}_data\").IPAddress}}" "$(compose ps --quiet postgres)")"
  password="$(cat "$dir/secrets/postgres_password")"
  if node -e '
    const s = require("node:net").connect({ host: process.argv[1], port: 5432, timeout: 1500 });
    s.on("connect", () => { s.destroy(); process.exit(0); });
    s.on("error", () => process.exit(1));
    s.on("timeout", () => { s.destroy(); process.exit(1); });
  ' "$address" 2>/dev/null; then
    DATABASE_URL="postgres://postgres:$password@$address:5432/superseo" node "$here/world.ts"
  else
    docker run --rm --network "${project}_data" --volume "$source:/workspace:ro" --workdir /workspace \
      --env "DATABASE_URL=postgres://postgres:$password@postgres:5432/superseo" \
      --entrypoint node "$registry/app:$(commit_of first)" /workspace/infra/test/world.ts
  fi | bash "$repo/infra/secrets/secrets.sh" put smoke_token
}

again() {
  title 'The same deploy a second time'
  local before
  before="$(started_at api) $(started_at worker) $(started_at broker) $(started_at postgres) $(started_at searxng)"
  gives 0 bash "$repo/infra/deploy.sh" first --notes 'The first release'
  same 'no program was started again' "$before" \
    "$(started_at api) $(started_at worker) $(started_at broker) $(started_at postgres) $(started_at searxng)"
  gives 0 bash "$repo/infra/deploy.sh" first
  same 'one release record' 1 "$(sql --command "select count(*) from releases where kind = 'server'")"
  # What a developer's machine has no place for is not among the settings.
  gives 0 bash "$repo/infra/deploy.sh" --status
}

next() {
  title 'A second release onto the running stack, with a migration that rewrites data'
  printf -- '-- destructive\ncreate table app.trial_one (word text);\ndrop table app.trial_one;\n' >"$repo/services/db/migrations/9001_trial.sql"
  echo '# A line that the first release did not have.' >>"$repo/infra/searxng/settings.yml"
  release_from_first second
  git -C "$repo" update-ref refs/remotes/origin/main second
  local database search
  database="$(started_at postgres)" search="$(started_at searxng)"
  gives 0 bash "$repo/infra/deploy.sh" second --notes 'The second release'
  says 'A backup first: 9001_trial'
  same 'the API is the new one' "$(commit_of second)" "$(running api)"
  same 'the broker is the new one' "$(commit_of second)" "$(running broker)"
  same 'the database went on' "$database" "$(started_at postgres)"
  if [ "$search" != "$(started_at searxng)" ]; then good 'the search read its new settings'; else bad 'the search has its old settings'; fi
  same 'its record names the migration' '{9001_trial}' "$(sql --command "select migrations from releases where commit_sha = '$(commit_of second)'")"
}

broken-migration() {
  title 'A release whose migration fails'
  printf 'create table app.trial_two (word text);\nselect 1 / 0;\n' >"$repo/services/db/migrations/9002_trial.sql"
  release_from_first third
  local before settings
  before="$(started_at api) $(started_at worker)"
  settings="$(sha256sum <"$SUPERSEO_ROOT/infra/.env")"
  gives 1 bash "$repo/infra/deploy.sh" third --unmerged
  says 'A migration failed. The release before is still serving'
  same 'nothing was started again' "$before" "$(started_at api) $(started_at worker)"
  same 'the settings are as they were' "$settings" "$(sha256sum <"$SUPERSEO_ROOT/infra/.env")"
  same 'the API is the one before' "$(commit_of second)" "$(running api)"
  same 'nothing of the migration stayed' '' "$(sql --command "select to_regclass('app.trial_two')")"
  rm "$repo/services/db/migrations/9002_trial.sql"
}

unhealthy() {
  title 'A release whose programs do not come up'
  release_from_first unhealthy
  gives 1 bash "$repo/infra/deploy.sh" unhealthy --unmerged
  says "$(commit_of second) runs again"
  same 'the API is the one before' "$(commit_of second)" "$(running api)"
  same 'the admin API too' "$(commit_of second)" "$(running admin-api)"
}

rollback() {
  title 'Going back, twice, and forward again'
  gives 0 bash "$repo/infra/deploy.sh" --rollback
  same 'the API is that of the first release' "$(commit_of first)" "$(running api)"
  same 'its record says so' t "$(sql --command "select is_rollback from releases where kind = 'server' order by created_at desc limit 1")"
  gives 1 bash "$repo/infra/deploy.sh" --rollback
  says 'There is no release to go back to'
  same 'and it stays the first' "$(commit_of first)" "$(running api)"
  gives 0 bash "$repo/infra/deploy.sh" second
  same 'the API is the second again' "$(commit_of second)" "$(running api)"
}

searchless() {
  title 'A release whose search of the open web does not come up, which holds nothing up'
  echo 'exit 1' >"$repo/infra/searxng/start.sh"
  release_from_first searchless
  gives 0 bash "$repo/infra/deploy.sh" searchless --unmerged
  says 'searxng is not healthy. The rest goes on without it'
  same 'the API is the new one' "$(commit_of searchless)" "$(running api)"
  same 'the broker is the new one' "$(commit_of searchless)" "$(running broker)"
  git -C "$repo" checkout --quiet second -- infra/searxng
  gives 0 bash "$repo/infra/deploy.sh" second
  same 'the search is there again' healthy "$(health_of searxng)"
}

secrets() {
  title 'A key of a provider, and the change of the master key, of the passes and of a password'
  local before
  printf 'sk-trial-0123456789abcdef\n' | compose run --rm --no-deps -T ops call provider.key_set --provider anthropic >"$dir/said" || { cat "$dir/said"; bad 'provider.key_set'; }
  # An earlier run of this step has turned the provider off. In the first run it is on, and this is refused or changes nothing.
  compose run --rm --no-deps -T ops call provider.enable --provider anthropic --reason 'A trial' --confirm >/dev/null 2>&1 || true
  before="$(sql --command "select encode(ciphertext, 'hex') from provider_keys")"
  [ -n "$before" ] || bad 'there is no provider key'
  for name in master_key pass_signing_key; do
    gives 0 bash "$repo/infra/secrets/secrets.sh" change "$name"
    gives 1 bash "$repo/infra/secrets/secrets.sh" change "$name"
    gives 0 bash "$repo/infra/secrets/secrets.sh" finish "$name"
    same "$name has one line again" 1 "$(grep -c . "$dir/secrets/$name")"
  done
  same 'the secret itself was not touched' "$before" "$(sql --command "select encode(ciphertext, 'hex') from provider_keys")"
  # What `save` and `load` send through age, which asks a person for the passphrase.
  bash "$repo/infra/secrets/secrets.sh" --on-server-save >"$dir/saved.tar"
  SUPERSEO_ROOT="$dir/other" bash "$repo/infra/secrets/secrets.sh" --on-server-load <"$dir/saved.tar" >/dev/null
  same 'the settings came back' '' "$(diff "$SUPERSEO_ROOT/infra/.env" "$dir/other/infra/.env")"
  same 'nothing readable was left beside them' 'infra lock' "$(cd "$dir/other" && echo *)"
  rm "$dir/saved.tar"
  gives 0 bash "$repo/infra/secrets/secrets.sh" change database_url_api
  gives 0 bash "$repo/infra/secrets/secrets.sh" change postgres_password
  gives 0 bash "$repo/infra/secrets/secrets.sh" change redis_url
  gives 1 bash "$SUPERSEO_ROOT/infra/test/smoke.sh"
  same 'the smoke test finds the invented key, and nothing else' 1 "$(grep -c '^  NO ' "$dir/said")"
  says 'NO    The model provider'
  gives 0 compose run --rm --no-deps -T ops call provider.disable --provider anthropic --reason 'A trial' --confirm
  gives 0 bash "$SUPERSEO_ROOT/infra/test/smoke.sh"
}

backup() {
  title 'The nightly backup, and the off-site copy'
  # The job that hashes the logs of a day runs shortly before it.
  sql --command "select app.queue_job('audit.hash_day', '{}', null, null, 'trial')" >/dev/null
  for _ in $(seq 60); do [ "$(sql --command "select count(*) from graphile_worker.jobs where key = 'trial'")" != 0 ] || break; sleep 1; done
  gives 0 compose run --rm --no-deps -T backup
  gives 0 bash "$repo/infra/restore-drill.sh" --list
  same 'the one from before the migration is there' 1 "$(grep -c 'before-9001_trial' "$dir/said")"
  grep -q nightly "$dir/said" || bad 'the one of tonight is not there'
  local name
  name="$(head -n 1 "$dir/said")"
  compose run --rm --no-deps -T backup backup fetch "$name" >"$dir/one.age"
  same 'what lies in the bucket is encrypted' 'age-encryption.org/v1' "$(head -n 1 "$dir/one.age" | tr -d '\0')"
  # This store has no lock, and that is found out.
  gives 1 bash "$repo/infra/backup/bucket.sh" --check
  says 'let the server overwrite a backup'
}

drill() {
  title 'The restore drill'
  export SUPERSEO_BACKUP_KEY="$dir/backup.key" SUPERSEO_MASTER_KEY="$dir/secrets/master_key"
  gives 0 bash "$repo/infra/restore-drill.sh"
  says 'PASSED'
  same 'no step was left out' 0 "$(grep -c 'nothing yet' "$dir/said" || true)"
  same 'its database is gone' '' "$(docker ps --all --quiet --filter name=superseo-drill)$(docker network ls --quiet --filter name=superseo-drill)"
  openssl rand -base64 32 >"$dir/other_key"
  SUPERSEO_MASTER_KEY="$dir/other_key" gives 1 bash "$repo/infra/restore-drill.sh"
  says 'FAIL  The master key opens'
}

restore() {
  title 'The real restore, over a database that went on'
  sql --command "create table if not exists public.after_the_backup (word text)" >/dev/null
  local env="$SUPERSEO_ROOT/infra/.env" name
  name="$(bash "$repo/infra/restore-drill.sh" --list | sed -n 1p)"
  export SUPERSEO_BACKUP_KEY="$dir/backup.key"
  printf 'no\n' | gives 1 bash "$repo/infra/backup/restore.sh"
  says 'Nothing was changed'
  # The search of the open web does not come up, on this server and at this moment.
  compose stop searxng
  echo 'exit 1' >"$SUPERSEO_ROOT/infra/searxng/start.sh"
  printf '%s\n' "${name%%-*}" | gives 0 bash "$repo/infra/backup/restore.sh"
  says 'searxng is not healthy. The rest goes on without it'
  same 'the reconciling job has run all the same' 'reconciled yes' "$(sed -n 2p "$SUPERSEO_ROOT/restored")"
  same 'what came after the backup is gone' '' "$(sql --command "select to_regclass('public.after_the_backup')")"
  same 'sending is off' 1 "$(grep -c '^OUTBOUND=off$' "$env")"
  same 'in the worker too' off "$(compose exec -T worker printenv OUTBOUND | tr -d '\r')"
  gives 0 bash "$repo/infra/deploy.sh" --status
  gives 1 bash "$repo/infra/deploy.sh" --switch OUTBOUND on
  gives 0 bash "$repo/infra/backup/restore.sh" --sending-on
  same 'sending is on' on "$(compose exec -T worker printenv OUTBOUND | tr -d '\r')"
  cp "$SUPERSEO_ROOT/releases/$(cat "$SUPERSEO_ROOT/live")/infra/searxng/start.sh" "$SUPERSEO_ROOT/infra/searxng/start.sh"
  compose up --detach --wait --force-recreate searxng
  gives 1 bash "$repo/infra/backup/restore.sh" --sending-on
}

pitr() {
  title 'Continuous WAL archiving, point-in-time recovery, and single-org export restore drill'
  gives 0 env "PITR_APP_IMAGE=$registry/app:$(commit_of first)" bash "$here/pitr-drill.sh"
  says 'PASSED: PITR + WAL encryption + single-org export drill'
}

switches() {
  title 'The hard form of a kill switch, which outlives a deploy'
  gives 0 bash "$repo/infra/deploy.sh" --switch AGENTS off
  same 'the worker knows it' off "$(compose exec -T worker printenv AGENTS | tr -d '\r')"
  gives 0 bash "$repo/infra/deploy.sh" second
  same 'and after a deploy' off "$(compose exec -T worker printenv AGENTS | tr -d '\r')"
  gives 0 bash "$repo/infra/deploy.sh" --switch AGENTS on
  same 'it is on again' on "$(compose exec -T worker printenv AGENTS | tr -d '\r')"
}

down() {
  title 'Removing it'
  [ ! -s "$SUPERSEO_ROOT/infra/.env" ] || compose --profile once down --volumes --remove-orphans --timeout 20 2>&1 | tail -n 2 || true
  docker rm --force --volumes "$project-registry" >/dev/null 2>&1 || true
  docker image ls --format '{{.Repository}}:{{.Tag}} {{.ID}}' | awk -v of="$registry/" 'index($1, of) == 1 { print $2 }' | sort -u |
    while read -r id; do docker image rm --force "$id" >/dev/null 2>&1 || true; done
  rm -rf "${dir:?}"
}

steps=("$@")
if [ "${1:-}" = down ]; then down; exit; fi
[ "$#" -gt 0 ] || steps=(images first people again next broken-migration unhealthy rollback searchless secrets backup drill restore pitr switches)
[ "${KEEP:-}" = yes ] || trap down EXIT
for step in "${steps[@]}"; do
  case "$step" in
    images | first | people | again | next | broken-migration | unhealthy | rollback | searchless | secrets | backup | drill | restore | pitr | switches) "$step" ;;
    *) sed -n '2,15s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
  esac
done
title 'All of it went as it should'
