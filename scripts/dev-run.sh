#!/usr/bin/env bash
# Starts one program for real on this machine, with a development configuration of its own.
#   bash scripts/dev-run.sh main|admin|worker <the address of a database>
# `pnpm --filter @superseo/db db scratch <name>` makes such a database, and
# `pnpm --filter @superseo/api sample <address>` puts the sample organizations into it.
# Every program listens on port 8080, as in its container, so one runs at a time. The accounts outside are
# invented: a call to one of them fails. RELEASE=development lets a server start with parts that are unbuilt.
set -euo pipefail
program="${1:?main, admin or worker}"
database="${2:?The address of a database}"
root="$(cd "$(dirname "$0")/.." && pwd)"
case "$program" in main | admin | worker) ;; *) echo "The programs are main, admin and worker" >&2; exit 2 ;; esac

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
  PATH="$PATH" HOME="$HOME" RELEASE=development LOG_LEVEL="${LOG_LEVEL:-info}"
  APP_ORIGIN=https://app.superseo.example API_ORIGIN=https://api.superseo.example
  ADMIN_ORIGIN=https://admin.superseo.example ADMIN_API_ORIGIN=https://admin-api.superseo.example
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
  exec env -i "${given[@]}" node "$root/services/worker/src/main.ts"
fi
exec env -i "${given[@]}" ROUTE_TABLE="$program" node "$root/services/api/src/main.ts"
