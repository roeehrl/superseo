#!/usr/bin/env bash
# The backup bucket at R2 (chapter 25 section 8), set up from the owner's own machine. It is safe to run again:
#
#   infra/backup/bucket.sh <account id> <bucket>      makes it when it is missing, locks it, and sets when things end
#   infra/backup/bucket.sh --check                    from the server, with its key: a backup cannot be overwritten or
#                                                     deleted
#
# A backup, physical base backup (base/), WAL segment (wal/), and deletion record (deletions/) are locked for 35 days.
# Until then nobody can overwrite or delete them, not even with the key that is on the server, so whoever takes the
# server over cannot take the backups, PITR chain, or deletion receipts too. A day later (36 days, to avoid racing the
# lock expiry at the 35-day boundary) the bucket deletes them.
# The hashes of the logs (log-hashes/) are locked for good, as the logs themselves have no end. They are a few hundred
# bytes a day.
#
# It asks for an API token of Cloudflare with the permission "Workers R2 Storage: Edit" for the account. It is not
# shown and not kept. That token never goes to the server: it could take the lock away. The server's own key is made on
# the page "Manage API tokens" of R2: "Object Read & Write", for the two buckets alone.
set -euo pipefail
# shellcheck source=on-server.sh
. "$(cd "$(dirname "$0")" && pwd)/on-server.sh"

if [ "${1:-}" = --check ]; then
  stack 'docker compose run --rm --no-deps -T backup backup lock-check' </dev/null
  exit
fi
account="${1:-}" bucket="${2:-}"
if [[ ! "$account" =~ ^[0-9a-f]{32}$ || ! "$bucket" =~ ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$ ]]; then
  sed -n '2,14s/^# \{0,1\}//p' "$0" >&2
  exit 2
fi
needs curl
if [ -t 0 ]; then
  read -r -s -p 'The API token of Cloudflare: ' token
  echo
else
  IFS= read -r token || [ -n "$token" ]
fi
[[ "$token" =~ ^[0-9A-Za-z_-]{20,}$ ]] || fail 'This is not an API token'

work="$(mktemp -d "${TMPDIR:-/tmp}/superseo-bucket.XXXXXX")"
trap 'rm -rf "${work:?}"' EXIT
base="https://api.cloudflare.com/client/v4/accounts/$account/r2/buckets"
# The token goes to curl on standard input, where no list of programs shows it. Answers the status.
ask() { # <method> <address> [<body>]
  local more=()
  [ -z "${3:-}" ] || more=(--data "$3")
  printf 'header = "Authorization: Bearer %s"\n' "$token" |
    curl --config - --silent --show-error --max-time 30 --request "$1" --header 'content-type: application/json' \
      --output "$work/answer" --write-out '%{http_code}' ${more[@]+"${more[@]}"} "$base$2"
}
must() { # <what> <method> <address> [<body>]
  local what="$1" status
  shift
  status="$(ask "$@")"
  [ "$status" = 200 ] || fail "$what: Cloudflare answered $status: $(head -c 400 "$work/answer")"
  echo "$what"
}

case "$(ask GET "/$bucket")" in
  200) echo "$bucket is there" ;;
  404) must "$bucket is made" POST '' "{\"name\":\"$bucket\"}" ;;
  *) fail "Cloudflare: $(head -c 400 "$work/answer")" ;;
esac
day=86400
must 'Locked: database/, base/, wal/ and deletions/ for 35 days, log-hashes/ for good' PUT "/$bucket/lock" "$(cat <<JSON
{"rules":[
  {"id":"backups","enabled":true,"prefix":"database/","condition":{"type":"Age","maxAgeSeconds":$((35 * day))}},
  {"id":"base-backups","enabled":true,"prefix":"base/","condition":{"type":"Age","maxAgeSeconds":$((35 * day))}},
  {"id":"wal-segments","enabled":true,"prefix":"wal/","condition":{"type":"Age","maxAgeSeconds":$((35 * day))}},
  {"id":"deletions","enabled":true,"prefix":"deletions/","condition":{"type":"Age","maxAgeSeconds":$((35 * day))}},
  {"id":"log-hashes","enabled":true,"prefix":"log-hashes/","condition":{"type":"Indefinite"}}
]}
JSON
)"
must 'Deleted: database/, base/, wal/ and deletions/ after 36 days' PUT "/$bucket/lifecycle" "$(cat <<JSON
{"rules":[
  {"id":"backups","enabled":true,"conditions":{"prefix":"database/"},
    "deleteObjectsTransition":{"condition":{"type":"Age","maxAge":$((36 * day))}}},
  {"id":"base-backups","enabled":true,"conditions":{"prefix":"base/"},
    "deleteObjectsTransition":{"condition":{"type":"Age","maxAge":$((36 * day))}}},
  {"id":"wal-segments","enabled":true,"conditions":{"prefix":"wal/"},
    "deleteObjectsTransition":{"condition":{"type":"Age","maxAge":$((36 * day))}}},
  {"id":"deletions","enabled":true,"conditions":{"prefix":"deletions/"},
    "deleteObjectsTransition":{"condition":{"type":"Age","maxAge":$((36 * day))}}},
  {"id":"broken-uploads","enabled":true,"conditions":{"prefix":""},
    "abortMultipartUploadsTransition":{"condition":{"type":"Age","maxAge":$((7 * day))}}}
]}
JSON
)"
echo 'Now the key of the server, and then: infra/backup/bucket.sh --check'
