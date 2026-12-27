#!/bin/sh
# Starts SearXNG with its key from the secret. The service `searxng` of ../compose.yml runs it.
#
# When an engine refuses a search, SearXNG writes the whole address that it asked, and in it the words of a customer. A
# log holds no text of a customer (25 section 10), so what follows the `?` of an address is cut off on the way out.
set -eu
SEARXNG_SECRET="$(cat /run/secrets/searxng_secret)"
export SEARXNG_SECRET
mkfifo /tmp/log
sed -u 's/\(https\{0,1\}:[^ ?]*\)?[^ ]*/\1?.../g' </tmp/log &
exec /usr/local/searxng/entrypoint.sh >/tmp/log 2>&1
