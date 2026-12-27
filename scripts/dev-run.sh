#!/usr/bin/env bash
# Starts one program for real on this machine, with a development configuration of its own.
#   bash scripts/dev-run.sh main|admin|worker <the address of a database> [--port <number>] [--web]
# `pnpm --filter @superseo/db db scratch <name>` makes such a database, and
# `pnpm --filter @superseo/api sample <address>` puts the sample organizations into it.
# A program listens on port 8080, as in its container, or on the port that is given. The accounts outside are
# invented: a call to one of them fails. RELEASE=development lets a server start with parts that are unbuilt.
#
# With --web the origins are those of this machine, so the apps of scripts/dev-web.sh can sign in and call,
# and each program has a port of its own: main 8080, admin 8090, worker 8091. The main app is expected at
# http://localhost:8081 and the admin app at http://localhost:8082. APP_ORIGIN and ADMIN_ORIGIN move them.
# Open the apps as localhost and not as 127.0.0.1: a browser keeps a session's cookie without HTTPS there.
set -euo pipefail
program="${1:?main, admin or worker}"
database="${2:?The address of a database}"
root="$(cd "$(dirname "$0")/.." && pwd)"
case "$program" in main | admin | worker) ;; *) echo "The programs are main, admin and worker" >&2; exit 2 ;; esac
shift 2
port=''
web=no
while [ "$#" -gt 0 ]; do
  case "$1" in
    --port) port="${2:?A port}"; shift 2 ;;
    --web) web=yes; shift ;;
    *) echo "Unknown: $1" >&2; exit 2 ;;
  esac
done
if ! [[ "${port:-1}" =~ ^[0-9]+$ ]]; then echo "A port is a number" >&2; exit 2; fi

app_origin=https://app.superseo.example api_origin=https://api.superseo.example
admin_origin=https://admin.superseo.example admin_api_origin=https://admin-api.superseo.example
if [ "$web" = yes ]; then
  case "$program" in main) port="${port:-8080}" ;; admin) port="${port:-8090}" ;; worker) port="${port:-8091}" ;; esac
  app_origin=http://localhost:8081 api_origin=http://localhost:8080
  admin_origin=http://localhost:8082 admin_api_origin=http://localhost:8090
  if [ "$program" = main ]; then api_origin="http://localhost:$port"; fi
  if [ "$program" = admin ]; then admin_api_origin="http://localhost:$port"; fi
fi

# The keys stay for the life of a database: what one run sealed, the next one opens.
dir="${TMPDIR:-/tmp}/superseo-dev/$(basename "${database%%\?*}")"
mkdir -p "$dir"
chmod 700 "$dir"
keep() { [ -s "$dir/$1" ] || printf '%s\n' "$2" >"$dir/$1"; }
printf '%s\n' "$database" >"$dir/database"
printf '%s\n' "${REDIS_URL:-redis://127.0.0.1:6379/9}" >"$dir/redis"
for key in master pass session; do keep "$key" "$(openssl rand -base64 32)"; done
keep report "whsec_$(openssl rand -base64 24)"
keep r2 '{"access_key_id":"development","secret_access_key":"development"}'
for name in google mail push; do keep "$name" development; done
keep heartbeat https://heartbeat.superseo.example/development
[ -s "$dir/vapid" ] || node -e '
  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const { x, y, d } = privateKey.export({ format: "jwk" });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]);
  fs.writeFileSync(process.argv[1] + "/vapid.public", point.toString("base64url"));
  fs.writeFileSync(process.argv[1] + "/vapid", d);
' "$dir"

# A program refuses a variable that it does not know, so it gets these and no other.
given=(
  PATH="$PATH" HOME="$HOME" RELEASE=development DEPLOYMENT=development LOG_LEVEL="${LOG_LEVEL:-info}"
  SUPERSEO_DEV_PORT="${port:-8080}"
  APP_ORIGIN="${APP_ORIGIN:-$app_origin}" API_ORIGIN="${API_ORIGIN:-$api_origin}"
  ADMIN_ORIGIN="${ADMIN_ORIGIN:-$admin_origin}" ADMIN_API_ORIGIN="${ADMIN_API_ORIGIN:-$admin_api_origin}"
  RUNNER_ORIGIN=https://runner.superseo.example
  DATABASE_URL_FILE="$dir/database" REDIS_URL_FILE="$dir/redis"
  R2_ACCOUNT=development R2_BUCKET_FILES=files R2_KEY_FILE="$dir/r2"
  MASTER_KEY_FILE="$dir/master" PASS_SIGNING_KEY_FILE="$dir/pass" SESSION_SECRET_FILE="$dir/session"
  SIGNIN_GOOGLE_CLIENT=development SIGNIN_GOOGLE_SECRET_FILE="$dir/google"
  MAIL_FROM=notices@superseo.example MAIL_KEY_FILE="$dir/mail"
)
if [ "$program" != admin ]; then
  given+=(MAIL_REPORT_SECRET_FILE="$dir/report" WEBPUSH_PUBLIC_KEY="$(cat "$dir/vapid.public")")
fi
if [ "$program" = worker ]; then
  given+=(
    R2_BUCKET_BACKUPS=backups HEARTBEAT_URL_FILE="$dir/heartbeat"
    PUSH_TOKEN_FILE="$dir/push" WEBPUSH_PRIVATE_KEY_FILE="$dir/vapid"
  )
  exec env -i "${given[@]}" node --import "$root/scripts/dev-run-port.ts" "$root/services/worker/src/main.ts"
fi
exec env -i "${given[@]}" ROUTE_TABLE="$program" node --import "$root/scripts/dev-run-port.ts" "$root/services/api/src/main.ts"
