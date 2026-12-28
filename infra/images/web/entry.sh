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
: "${R2_ACCOUNT:?}" "${PRIVATE_NETWORK:?}" "${WEBPUSH_PUBLIC_KEY:?}"
case "$WEBPUSH_PUBLIC_KEY" in
  *[!A-Za-z0-9_-]*) echo "WEBPUSH_PUBLIC_KEY has a character that no base64url key has" >&2; exit 1 ;;
esac
# It becomes a link on the first page, and stands in the text of web.caddy: nothing in it may end that text or carry userinfo.
case "${CANCEL_URL:-}" in
  '') ;;
  *://*@*) echo "CANCEL_URL must not contain userinfo: $CANCEL_URL" >&2; exit 1 ;;
  *[!A-Za-z0-9._~:/?#!\$\&\*+,\;=%-]*) echo "CANCEL_URL has a character that no address has: $CANCEL_URL" >&2; exit 1 ;;
  https://?*) ;;
  *) echo "CANCEL_URL begins with https://: $CANCEL_URL" >&2; exit 1 ;;
esac
RELEASE="${RELEASE:-development}"
case "$RELEASE" in
  *[!A-Za-z0-9._+-]*) echo "RELEASE has a character that no release name has" >&2; exit 1 ;;
esac

APP_NAME="$(name "$APP_ORIGIN")" API_NAME="$(name "$API_ORIGIN")" RUNNER_NAME="$(name "$RUNNER_ORIGIN")"
ADMIN_NAME="$(name "$ADMIN_ORIGIN")" ADMIN_API_NAME="$(name "$ADMIN_API_ORIGIN")"
API_HOST="$(host "$API_ORIGIN")" ADMIN_API_HOST="$(host "$ADMIN_API_ORIGIN")"
PUBLIC_PORT="$(port "$APP_ORIGIN")" PRIVATE_PORT="$(port "$ADMIN_ORIGIN")"
FILES_HOST="$R2_ACCOUNT.r2.cloudflarestorage.com"
export APP_NAME API_NAME RUNNER_NAME ADMIN_NAME ADMIN_API_NAME API_HOST ADMIN_API_HOST PUBLIC_PORT PRIVATE_PORT \
  FILES_HOST RELEASE

# Restrict TLS handshake SNI per listener so the public port never presents admin certificates (and vice versa),
# while preserving on-demand TLS policies on :8443 for customer opt-out and short-link hosts.
config=/tmp/caddy.json
(umask 077 && caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile | jq \
  --arg admin "$ADMIN_NAME" --arg admin_api "$ADMIN_API_NAME" '
  .apps.http.servers |= with_entries(
    if (.value.listen | index(":8443")) != null then
      .value.tls_connection_policies = (
        [{ match: { sni: [$admin, $admin_api] }, drop: true }]
        + (.value.tls_connection_policies // [{}])
      )
    elif (.value.listen | index(":9443")) != null then
      .value.tls_connection_policies = [
        { match: { sni: [$admin, $admin_api] } },
        { drop: true }
      ]
    elif (.value.listen | index(":9300")) != null then
      .value.tls_connection_policies = [
        { match: { sni: [$admin] } },
        { drop: true }
      ]
    else . end
  )
' >"$config")

if [ "${1:-run}" = check ]; then
  caddy validate --config "$config"
  rm -f "$config"
  exit 0
fi
exec caddy run --config "$config"
