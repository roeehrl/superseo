#!/usr/bin/env bash
# The whole stack on this machine, from the images that scripts/build-images.sh made here (compose.local.yml).
#
#   bash infra/images/local.sh up         makes the secrets, runs the release step, starts all of it, and waits
#   bash infra/images/local.sh check      asks each name through Caddy, and tries the walls between the networks
#   bash infra/images/local.sh compose <arguments ...>     docker compose with the same files: logs, ps, run --rm ops
#   bash infra/images/local.sh down       removes the containers, the networks, the volumes and the secrets
#
# The accounts outside are invented, so a call to one of them fails. The main app is at
# https://superseo.localhost:8443 and the admin app at https://admin.superseo.localhost:9443. Their certificates come
# from an authority of this stack, whose root `up` puts into the folder of its secrets.
set -euo pipefail
infra="$(cd "$(dirname "$0")/.." && pwd)"
if [ -n "${SUPERSEO_LOCAL_DIR:-}" ]; then
  dir="$SUPERSEO_LOCAL_DIR"
else
  tmp_base="${TMPDIR:-/tmp}"
  case "$tmp_base" in
    /var/folders/* | /private/var/folders/*)
      tmp_base="$HOME/.cache/superseo"
      mkdir -p "$tmp_base"
      ;;
  esac
  dir="${tmp_base%/}/superseo-local"
fi
env="$dir/env"
cancel_url=https://billing.invalid/cancel/superseo

# The two services that watch come with their configuration.
files=(--file "$infra/compose.yml")
[ ! -s "$infra/metrics/prometheus/prometheus.yml" ] || files+=(--file "$infra/compose.metrics.yml")
files+=(--file "$infra/compose.local.yml")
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
    files+=(--file "$apparmor_overlay")
  else
    rm -f "$apparmor_overlay"
  fi
}
[ ! -f "$apparmor_overlay" ] || files+=(--file "$apparmor_overlay")
compose() {
  docker compose --project-directory "$infra" "${files[@]}" --env-file "$env" "$@"
}
digest() {
  docker image inspect --format '{{.Id}}' "superseo/$1:development" 2>/dev/null ||
    { echo "There is no superseo/$1:development. Run: bash scripts/build-images.sh" >&2; exit 1; }
}

write_env() {
  mkdir -p "$dir" "$dir/metrics" "$dir/watched"
  chmod 700 "$dir"
  chmod 755 "$dir/metrics" "$dir/watched"
  detect_apparmor
  local app broker web keys
  app="$(digest app)" broker="$(digest broker)" web="$(digest web)"
  # The program of the image, as on the server. It runs as whoever owns the folder.
  keys="$(docker run --rm --network none --user "$(id -u):$(id -g)" --volume "$dir:/out" \
    "superseo/app@$app" secrets /out/secrets --invented)"
  cat >"$env" <<TEXT
REGISTRY=superseo
APP_DIGEST=$app
BROKER_DIGEST=$broker
WEB_DIGEST=$web
PUBLIC_ADDRESS=127.0.0.1
PRIVATE_ADDRESS=127.0.0.1
PRIVATE_NETWORK=private_ranges
VOLUME_DIR=$dir
SECRETS_DIR=$dir/secrets
BASE_DOMAIN=superseo.localhost
APP_ORIGIN=https://superseo.localhost:8443
API_ORIGIN=https://api.superseo.localhost:8443
RUNNER_ORIGIN=https://runner.superseo.localhost:8443
ADMIN_ORIGIN=https://admin.superseo.localhost:9443
ADMIN_API_ORIGIN=https://admin-api.superseo.localhost:9443
DASHBOARDS_ORIGIN=https://admin.superseo.localhost:9300
DEPLOYMENT=development
CANCEL_URL=$cancel_url
R2_ACCOUNT=invented
R2_BUCKET_FILES=files
R2_BUCKET_BACKUPS=backups
BACKUP_PUBLIC_KEY=invented
SIGNIN_GOOGLE_CLIENT=invented
MAIL_FROM=notices@superseo.localhost
METRICS_DIR=$dir/metrics
PAGER_MAIL_TO=alerts@invalid.example
PAGER_MAIL_FROM=alerts@superseo.localhost
PAGER_MAIL_USER=invented@smtp-brevo.com
LOG_LEVEL=${LOG_LEVEL:-info}
LOG_DRIVER=json-file
$keys
TEXT
}

failed=0
expect() { # <what> <expected> <found>
  if [ "$2" = "$3" ]; then echo "  yes  $1"; else echo "  NO   $1: $3 in place of $2"; failed=1; fi
}
# The status of an address through Caddy, or 000 where nothing answers.
status() { # <address> [<more for curl> ...]
  local host port
  host="$(sed -E 's#https?://([^:/]+).*#\1#' <<<"$1")" port="$(sed -E 's#https?://[^:/]+:([0-9]+).*#\1#' <<<"$1")"
  curl --noproxy '*' --silent --output /dev/null --write-out '%{http_code}' --max-time 10 --cacert "$dir/root.crt" \
    --resolve "$host:$port:127.0.0.1" "$@" || true
}
# Whether a program in a container can open a connection: open, or closed.
reaches() { # <service> <host> <port>
  compose exec -T "$1" node -e '
    const [host, port] = process.argv.slice(1);
    const socket = require("node:net").connect({ host, port: Number(port), timeout: 5000 });
    const end = (word) => { console.log(word); process.exit(0); };
    socket.on("connect", () => end("open")).on("error", () => end("closed")).on("timeout", () => end("closed"));
  ' "$2" "$3"
}
reaches_from_shell() { # postgres has no Node, and bash has a socket of its own
  compose exec -T "$1" timeout 6 bash -c "exec 3<>/dev/tcp/$2/$3" 2>/dev/null && echo open || echo closed
}
searxng_reaches() { # <host> <port>: it has no Node, and its nc cannot only try
  compose exec -T searxng python3 -c 'import socket, sys; socket.create_connection((sys.argv[1], int(sys.argv[2])), 5)' \
    "$1" "$2" </dev/null >/dev/null 2>&1 && echo open || echo closed
}
address_of() { # <service> <network>
  docker inspect --format "{{(index .NetworkSettings.Networks \"superseo-local_$2\").IPAddress}}" "$(compose ps --quiet "$1")"
}

check() {
  echo 'Through Caddy'
  local app=https://superseo.localhost:8443 api=https://api.superseo.localhost:8443
  local runner=https://runner.superseo.localhost:8443 admin=https://admin.superseo.localhost:9443
  local admin_api=https://admin-api.superseo.localhost:9443
  for origin in "$app" "$api" "$runner" "$admin" "$admin_api"; do expect "$origin/healthz" 200 "$(status "$origin/healthz")"; done
  for origin in "$api" "$runner" "$admin_api"; do expect "$origin/readyz" 200 "$(status "$origin/readyz")"; done
  expect 'the sign-in page of the main app' 200 "$(status "$app/sign-in")"
  expect 'the sign-in page of the admin app' 200 "$(status "$admin/sign-in")"
  local config_json
  config_json="$(curl --noproxy '*' --silent --max-time 10 \
    --cacert "$dir/root.crt" --resolve superseo.localhost:8443:127.0.0.1 "$app/config.json")"
  expect 'the page is told where a purchase is cancelled' "$cancel_url" "$(sed -n 's/.*"cancel_url":"\([^"]*\)".*/\1/p' <<<"$config_json")"
  expect 'the page is given a web push key' 'yes' "$(grep -q '"web_push_key":"[^"]\+"' <<<"$config_json" && echo yes || echo no)"
  expect 'a built file that is missing' 404 "$(status "$app/_expo/static/none.js")"
  expect 'the line of the broker is not on the public name' 404 "$(status "$api/broker")"
  expect 'the API is not on the name of the runners' 404 "$(status "$runner/v1/openapi.json")"
  expect 'the admin app has no answer on the public side' 000 "$(status https://admin.superseo.localhost:8443/)"
  expect 'the admin API has no answer on the public side' 000 "$(status https://admin-api.superseo.localhost:8443/healthz)"
  expect 'the main app has no answer on the private side' 000 "$(status https://superseo.localhost:9443/)"
  if command -v openssl >/dev/null 2>&1; then
    for admin_host in admin.superseo.localhost admin-api.superseo.localhost; do
      cert_out="$(echo | openssl s_client -connect 127.0.0.1:8443 -servername "$admin_host" 2>/dev/null | grep -c 'BEGIN CERTIFICATE' || true)"
      expect "the public port hands out no certificate for $admin_host" 0 "$cert_out"
    done
  fi
  local caddy_image
  caddy_image="$(docker inspect --format '{{.Image}}' "$(compose ps --quiet caddy)")"
  expect 'the web image holds no private key' '' "$(docker run --rm --network none --entrypoint sh "$caddy_image" -c 'find /data /config /tmp /etc/caddy -name "*.key" 2>/dev/null' || true)"
  expect 'a runner gets through to the API' 101 "$(status "$runner/runner" --http1.1 --header 'Connection: Upgrade' \
    --header 'Upgrade: websocket' --header 'Sec-WebSocket-Version: 13' --header 'Sec-WebSocket-Key: c3VwZXJzZW8tY2hlY2sxMg==')"
  expect 'plain HTTP leads to HTTPS' 301 "$(status http://superseo.localhost:8480/)"
  expect 'plain HTTP leads to HTTPS on the private side' 301 "$(status http://admin.superseo.localhost:9480/)"

  # Customer custom short-link domain end-to-end: on-demand TLS ask, /<tag> rewrite to /l/<tag>, click recording, and reserved root abort.
  expect 'an unregistered customer host gets no certificate' 000 "$(status https://unapproved.short-test.localhost:8443/pad-23456)"
  local short_dest='https://short-test.localhost/pad?utm_source=x&utm_medium=social&utm_content=pad-23456'
  compose exec -T postgres psql -U postgres -d superseo -v ON_ERROR_STOP=1 -q <<'SQL'
DELETE FROM organizations WHERE name = 'local-check-short-link';
WITH o AS (
  INSERT INTO organizations (name) VALUES ('local-check-short-link') RETURNING id
), p AS (
  INSERT INTO products (org_id, key, name) SELECT id, 'pad', 'Pad' FROM o RETURNING org_id, id
)
INSERT INTO links (org_id, product_id, form, tag, destination, parameters, url, short_host)
SELECT
  p.org_id,
  p.id,
  'short',
  'pad-23456',
  'https://short-test.localhost/pad?utm_source=x&utm_medium=social&utm_content=pad-23456',
  '{"utm_source":"x","utm_medium":"social","utm_content":"pad-23456"}'::jsonb,
  'https://go.short-test.localhost/pad-23456',
  'go.short-test.localhost'
FROM p;
SQL
  local short_res short_clicks
  short_res="$(curl --noproxy '*' --silent --output /dev/null --write-out '%{http_code} %{redirect_url}' --max-time 10 \
    --cacert "$dir/root.crt" --resolve go.short-test.localhost:8443:127.0.0.1 https://go.short-test.localhost:8443/pad-23456 || true)"
  expect 'a customer short-link host redirects to its destination' "302 $short_dest" "$short_res"
  short_clicks="$(compose exec -T postgres psql -U postgres -d superseo -t -A -c \
    "SELECT coalesce(sum(c.clicks), 0) FROM link_clicks c JOIN organizations o ON o.id = c.org_id WHERE o.name = 'local-check-short-link'")"
  expect 'a customer short-link redirect records one click' 1 "$short_clicks"
  for blocked in /v1/openapi.json /healthz /mcp; do
    expect "a customer short-link host aborts $blocked" 000 "$(status "https://go.short-test.localhost:8443$blocked")"
  done
  compose exec -T postgres psql -U postgres -d superseo -v ON_ERROR_STOP=1 -q \
    -c "DELETE FROM organizations WHERE name = 'local-check-short-link'"

  echo 'To a caller outside the private network'
  PRIVATE_NETWORK=100.64.0.0/10 compose up --detach --wait --no-deps caddy 2>/dev/null
  expect 'the main app answers' 200 "$(status "$app/healthz")"
  expect 'the admin app does not' 000 "$(status "$admin/healthz")"
  expect 'nor its pages' 000 "$(status "$admin/sign-in")"
  expect 'the admin API does not' 000 "$(status "$admin_api/healthz")"
  expect 'the dashboards do not' 000 "$(status https://admin.superseo.localhost:9300/)"
  compose up --detach --wait --no-deps caddy 2>/dev/null

  echo 'Between the networks'
  local postgres redis
  postgres="$(address_of postgres data)" redis="$(address_of redis data)"
  expect 'api reaches postgres' open "$(reaches api postgres 5432)"
  expect 'worker reaches redis' open "$(reaches worker redis 6379)"
  expect 'broker reaches the API' open "$(reaches broker api 8080)"
  expect 'broker does not know the name postgres' closed "$(reaches broker postgres 5432)"
  expect 'broker does not reach the address of postgres' closed "$(reaches broker "$postgres" 5432)"
  expect 'broker does not reach the address of redis' closed "$(reaches broker "$redis" 6379)"
  expect 'broker does not reach the admin API' closed "$(reaches broker admin-api 8080)"
  # The first proves that the two after it say something.
  expect 'broker reaches the internet' open "$(reaches broker 1.1.1.1 443)"
  expect 'redis does not reach the internet' closed "$(compose exec -T redis timeout 6 nc -w 5 1.1.1.1 443 </dev/null >/dev/null 2>&1 && echo open || echo closed)"
  expect 'postgres does not reach the internet' closed "$(reaches_from_shell postgres 1.1.1.1 443)"
  expect 'postgres does not reach the network of the broker' closed "$(reaches_from_shell postgres "$(address_of broker browse)" 8080)"
  expect 'broker cannot spoof X-Forwarded-For on /edge/host' 404 "$(compose exec -T broker node -e '
    fetch("http://api:8080/edge/host?domain=test.example", { headers: { "x-forwarded-for": "127.0.0.1" } })
      .then((r) => console.log(r.status), () => console.log("none"))')"
  expect 'broker cannot bypass /oauth/token rate limit with forged X-Forwarded-For' 'yes' "$(compose exec -T broker node -e '
    (async () => {
      let limited = 0;
      for (let i = 1; i <= 35; i += 1) {
        const res = await fetch("http://api:8080/oauth/token", {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": "198.51.100." + i },
          body: "grant_type=authorization_code",
        });
        if (res.status === 429) limited += 1;
      }
      console.log(limited > 0 ? "yes" : "no");
    })();')"

  echo 'The search of the open web'
  local searxng
  searxng="$(address_of searxng search)"
  expect 'api reaches it' open "$(reaches api searxng 8080)"
  expect 'worker reaches it' open "$(reaches worker searxng 8080)"
  expect 'admin-api does not' closed "$(reaches admin-api "$searxng" 8080)"
  expect 'broker does not' closed "$(reaches broker "$searxng" 8080)"
  expect 'no port of it is on this machine' '' "$(docker port "$(compose ps --quiet searxng)")"
  expect 'it reaches the API' open "$(searxng_reaches api 8080)"
  expect 'it does not reach the address of postgres' closed "$(searxng_reaches "$postgres" 5432)"
  expect 'it does not reach the address of redis' closed "$(searxng_reaches "$redis" 6379)"
  expect 'it does not reach the admin API' closed "$(searxng_reaches "$(address_of admin-api data)" 8080)"
  expect 'it gives JSON to the worker' 200 "$(compose exec -T worker node -e '
    fetch("http://searxng:8080/search?format=json&q=wikipedia").then(({ status }) => console.log(status), () => console.log("none"))')"
  expect 'its log does not say what was searched' 0 "$(compose logs --no-log-prefix searxng 2>&1 | grep -c wikipedia)"
  return "$failed"
}

case "${1:-}" in
  up)
    write_env
    compose up --detach --wait postgres redis
    compose run --rm migrate
    compose up --detach --wait --wait-timeout 300
    compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt >"$dir/root.crt"
    compose ps
    echo "The root of its certificates: $dir/root.crt"
    ;;
  check) check ;;
  compose) shift; compose "$@" ;;
  down)
    [ ! -s "$env" ] || compose --profile once down --volumes --remove-orphans --timeout 20
    rm -rf "$dir"
    ;;
  *) sed -n '2,13s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
esac
