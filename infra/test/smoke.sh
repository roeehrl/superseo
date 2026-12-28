#!/usr/bin/env bash
# The smoke test (chapter 26 section 14), on the server. infra/deploy.sh runs it after every deploy, and it can be run by
# hand at any time. It takes under two minutes and sends nothing outward: it is 0 when nothing failed.
#
# What a line begins with: `yes`, `NO`, or `note`, which is no failure.
#   smoke_token among the secrets   an API token of the smoke identity, a person of an organization of their own, with the
#                                   level "operate". They make it on Agent logins, for 90 days at most. Without it the
#                                   read, the write and the browser session are not tried
#   SMOKE_AS=<email>                the owner whom `ops` works as, where the platform has more than one
#   SMOKE_CACERT=<path>             optional CA certificate for public HTTPS checks (falls back to CURL_CA_BUNDLE)
set -euo pipefail
infra="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=../backup/on-server.sh
. "$infra/backup/on-server.sh"
cd "$infra"
needs docker jq curl
began="$(date +%s)"
failed=0
yes() { echo "  yes   $*"; }
no() { echo "  NO    $*"; failed=1; }
note() { echo "  note  $*"; }

curl_ca=()
if [ -n "${SMOKE_CACERT:-}" ]; then
  [ -r "$SMOKE_CACERT" ] || fail "SMOKE_CACERT is not readable: $SMOKE_CACERT"
  curl_ca=(--cacert "$SMOKE_CACERT")
elif [ -n "${CURL_CA_BUNDLE:-}" ]; then
  [ -r "$CURL_CA_BUNDLE" ] || fail "CURL_CA_BUNDLE is not readable: $CURL_CA_BUNDLE"
  curl_ca=(--cacert "$CURL_CA_BUNDLE")
fi

# As anyone on the internet sees it. The names are looked up in the DNS, as theirs are.
status() { # <address> [<more for curl> ...]
  curl --silent --output /dev/null --write-out '%{http_code}' --max-time 10 "$@" || true
}
base_domain="$(setting BASE_DOMAIN .env)"
origin_of() { # <NAME> <subdomain-prefix-or-empty>
  local value
  value="$(setting "$1" .env)"
  if [ -n "$value" ]; then
    printf '%s\n' "$value"
  elif [ -n "$base_domain" ]; then
    printf 'https://%s%s\n' "$2" "$base_domain"
  else
    fail "Set BASE_DOMAIN (or $1) in infra/.env"
  fi
}
app="$(origin_of APP_ORIGIN '')" api="$(origin_of API_ORIGIN 'api.')"
page="$(curl --silent --show-error --fail --max-time 15 ${curl_ca[@]+"${curl_ca[@]}"} "$app/sign-in" 2>&1 || true)"
if grep -qi '<!doctype html' <<<"$page"; then yes "The app: $app/sign-in loads"; else no "The app: $app/sign-in does not load: $(head -c 200 <<<"$page")"; fi

# The metadata is where the answer says, and names this server.
head="$(curl --silent --max-time 15 ${curl_ca[@]+"${curl_ca[@]}"} --dump-header - --output /dev/null --request POST --header 'content-type: application/json' \
  --header 'accept: application/json, text/event-stream' --data '{"jsonrpc":"2.0","id":1,"method":"ping"}' "$api/mcp" || true)"
metadata="$(sed -n 's/^www-authenticate:.*resource_metadata="\([^"]*\)".*/\1/Ip' <<<"$head" | tr -d '\r')"
mcp="$(setting MCP .env)"
if [ "$mcp" = off ]; then
  note 'MCP: it is off in infra/.env'
elif ! grep -q '^HTTP/[0-9.]* 401' <<<"$head" || [ -z "$metadata" ]; then
  no "MCP: $api/mcp does not answer 401 with the address of its metadata"
elif [ "$(curl --silent --max-time 15 ${curl_ca[@]+"${curl_ca[@]}"} "$metadata" | jq -r '.resource // empty' 2>/dev/null)" != "$api/mcp" ]; then
  no "MCP: $metadata does not describe $api/mcp"
else
  yes 'MCP: 401, with the address of its metadata'
fi

# The admin names on the public address, whatever the DNS says of them.
address="$(setting PUBLIC_ADDRESS .env)"
port="$(sed -nE 's#^https://[^/:]+:([0-9]+)$#\1#p' <<<"$app")"
open=''
for origin in "$(origin_of ADMIN_ORIGIN 'admin.')" "$(origin_of ADMIN_API_ORIGIN 'admin-api.')"; do
  host="$(sed -E 's#^https://([^/:]+).*#\1#' <<<"$origin")"
  [ "$(status "https://$host:${port:-443}/" --insecure --noproxy '*' --resolve "$host:${port:-443}:$address")" = 000 ] || open+=" $host"
done
if [ -z "$open" ]; then yes 'The admin names: no answer on the public address'; else no "The admin names answer on the public address:$open"; fi

# The web edge reports the release baked into its image on its loopback-only control listener.
expected_release="$(docker compose run --rm --no-deps -T --entrypoint printenv worker RELEASE </dev/null 2>/dev/null | tr -d '\r\n' || true)"
web_release="$(docker compose exec -T caddy wget -q -O - http://127.0.0.1:8081/version </dev/null 2>/dev/null | jq -r '.release // empty' 2>/dev/null || true)"
if [ -n "$expected_release" ] && [ "$web_release" = "$expected_release" ]; then
  yes "caddy: release ${web_release:0:12}"
else
  no "caddy: runs release ${web_release:-unknown}, and not ${expected_release:-unknown}"
fi

# The worker serves /version and /readyz on its loopback-only health listener (127.0.0.1:8080).
worker_check="$(docker compose exec -T worker node -e '
  (async () => {
    const v = await (await fetch("http://127.0.0.1:8080/version", { signal: AbortSignal.timeout(10000) })).json();
    if (v.release !== process.env.RELEASE) throw new Error("runs release " + v.release + ", and not " + process.env.RELEASE);
    let status = 0;
    for (let i = 0; i < 40; i += 1) {
      status = (await fetch("http://127.0.0.1:8080/readyz", { signal: AbortSignal.timeout(10000) })).status;
      if (status === 200) { console.log("ok " + String(v.release).slice(0, 12)); return; }
      await new Promise((d) => setTimeout(d, 500));
    }
    throw new Error("/readyz answers " + status);
  })().catch((e) => { console.log("err " + (e && e.message ? e.message : String(e))); process.exit(1); });
' </dev/null 2>/dev/null | tr -d '\r' || true)"
if [[ "$worker_check" == ok\ * ]]; then
  yes "worker: release ${worker_check#ok }"
else
  no "worker: ${worker_check#err }"
fi

# From inside the stack. The token goes in on standard input.
secrets="$(setting SECRETS_DIR .env)"
token="${secrets:-/etc/superseo/secrets}/smoke_token"
[ -s "$token" ] || token=/dev/null
docker compose run --rm --no-deps -T --quiet-pull --volume "$infra/test/smoke.ts:/app/infra/test/smoke.ts:ro" \
  --entrypoint node worker /app/infra/test/smoke.ts <"$token" || failed=1

ops() { docker compose run --rm --no-deps -T ops "$@" ${SMOKE_AS:+--as "$SMOKE_AS"} </dev/null 2>/dev/null; }
# <what> of each enabled provider: its name, the moment of its last check and whether that was good.
if providers="$(ops read provider.list)"; then
  asked="$(jq -c '[.data.providers[] | select(.is_enabled and .key != null) | { provider, name, at: .check.at }]' <<<"$providers")"
  [ "$asked" != '[]' ] || note 'The model providers: none has a key yet'
  for provider in $(jq -r '.[].provider' <<<"$asked"); do
    ops call provider.check --provider "$provider" >/dev/null || no "The model provider $provider: its check did not start"
  done
  waits="$(jq length <<<"$asked")"
  for _ in $(seq 6); do
    [ "$waits" != 0 ] || break
    sleep 2
    providers="$(ops read provider.list)" || continue
    waits="$(jq --argjson asked "$asked" '[.data.providers[] as $is | $asked[] | select(.provider == $is.provider and .at == $is.check.at)] | length' <<<"$providers")"
  done
  while IFS=$'\t' read -r name result; do
    [ -z "$name" ] || { if [ "$result" = true ]; then yes "The model provider $name answers"; else no "The model provider $name: $result"; fi; }
  done < <(jq -r --argjson asked "$asked" '.data.providers[] as $is | $asked[] | select(.provider == $is.provider)
    | [$is.name, (if .at == $is.check.at then "its check did not come back" elif $is.check.ok then true else "its check failed" end)] | @tsv' <<<"$providers")
else
  note 'The model providers: ops has no platform owner to ask as (or there are several: SMOKE_AS=<email>)'
fi

echo "  $(($(date +%s) - began)) seconds"
exit "$failed"
