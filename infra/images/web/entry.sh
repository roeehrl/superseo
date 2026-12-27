#!/bin/sh
# Works out what infra/Caddyfile needs from the origins of 25 section 5, so that an address is written once.
set -eu

host() { printf %s "${1#https://}"; }
name() { host "$1" | sed 's/:[0-9]*$//'; }
port() { host "$1" | sed -n 's/.*\(:[0-9]*\)$/\1/p'; }

for origin in "$APP_ORIGIN" "$API_ORIGIN" "$RUNNER_ORIGIN" "$ADMIN_ORIGIN" "$ADMIN_API_ORIGIN"; do
  case "$origin" in
    https://*/*) echo "An origin has no path and no slash at the end: $origin" >&2; exit 1 ;;
    https://?*) ;;
    *) echo "An origin begins with https://: $origin" >&2; exit 1 ;;
  esac
done
: "${R2_ACCOUNT:?}" "${PRIVATE_NETWORK:?}"

APP_NAME="$(name "$APP_ORIGIN")" API_NAME="$(name "$API_ORIGIN")" RUNNER_NAME="$(name "$RUNNER_ORIGIN")"
ADMIN_NAME="$(name "$ADMIN_ORIGIN")" ADMIN_API_NAME="$(name "$ADMIN_API_ORIGIN")"
API_HOST="$(host "$API_ORIGIN")" ADMIN_API_HOST="$(host "$ADMIN_API_ORIGIN")"
PUBLIC_PORT="$(port "$APP_ORIGIN")" PRIVATE_PORT="$(port "$ADMIN_ORIGIN")"
FILES_HOST="$R2_ACCOUNT.r2.cloudflarestorage.com"
export APP_NAME API_NAME RUNNER_NAME ADMIN_NAME ADMIN_API_NAME API_HOST ADMIN_API_HOST PUBLIC_PORT PRIVATE_PORT \
  FILES_HOST

if [ "${1:-run}" = check ]; then exec caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile; fi
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
