#!/bin/sh
# Rewrites only the host and port of a mounted database URL secret into /tmp/database_url
# (mode 0600, zero secrets logged or passed in argv/env), then execs the app entrypoint.
#
# Usage: rewrite-url.sh <secret-file> <pool-host> <pool-port> <next-entrypoint> [args...]
set -eu

if [ "$#" -lt 4 ]; then
  printf '%s\n' 'usage: rewrite-url.sh <secret-file> <pool-host> <pool-port> <next-entrypoint> [args...]' >&2
  exit 2
fi

src="$1"
pool_host="$2"
pool_port="$3"
shift 3

dest="${DATABASE_URL_FILE:-/tmp/database_url}"

umask 077
# Pass paths/host/port via node arguments only; secret bytes are read and written inside node.
node -e '
  const fs = require("node:fs");
  const [src, dest, host, port] = process.argv.slice(1);
  try {
    const raw = fs.readFileSync(src, "utf8").trim();
    if (!raw) throw new Error("empty");
    const url = new URL(raw);
    url.hostname = host;
    url.port = port;
    fs.writeFileSync(dest, url.href + "\n", { mode: 0o600 });
  } catch {
    process.stderr.write("Failed to derive pooled database URL file\n");
    process.exit(1);
  }
' "$src" "$dest" "$pool_host" "$pool_port"

exec "$@"
