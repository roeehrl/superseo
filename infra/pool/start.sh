#!/bin/sh
# Entrypoint for the PgBouncer transaction-mode pool container (infra/compose.pool.yml).
#
# Reads database_url_{api,admin} (and optional database_url_worker) from /run/secrets,
# writes pgbouncer.ini, userlist.txt, and pg_hba.conf into tmpfs (/tmp/pgbouncer) with
# mode 0600, and execs pgbouncer in the foreground. Zero secrets are logged or passed in
# command-line arguments.
set -eu

umask 077

CONFIG_DIR="${PGBOUNCER_CONFIG_DIR:-/tmp/pgbouncer}"
CONFIG_FILE="${CONFIG_DIR}/pgbouncer.ini"
USERLIST_FILE="${CONFIG_DIR}/userlist.txt"
HBA_FILE="${CONFIG_DIR}/pg_hba.conf"

API_URL_FILE="${DATABASE_URL_API_FILE:-/run/secrets/database_url_api}"
ADMIN_URL_FILE="${DATABASE_URL_ADMIN_FILE:-/run/secrets/database_url_admin}"
WORKER_URL_FILE="${DATABASE_URL_WORKER_FILE:-/run/secrets/database_url_worker}"

POOL_MODE="${POOL_MODE:-transaction}"
MAX_CLIENT_CONN="${MAX_CLIENT_CONN:-200}"
DEFAULT_POOL_SIZE="${DEFAULT_POOL_SIZE:-20}"
RESERVE_POOL_SIZE="${RESERVE_POOL_SIZE:-5}"
RESERVE_POOL_TIMEOUT="${RESERVE_POOL_TIMEOUT:-3}"
MAX_DB_CONNECTIONS="${MAX_DB_CONNECTIONS:-40}"
MAX_PREPARED_STATEMENTS="${MAX_PREPARED_STATEMENTS:-0}"
IGNORE_STARTUP_PARAMETERS="${IGNORE_STARTUP_PARAMETERS:-extra_float_digits,options}"
LISTEN_ADDR="${LISTEN_ADDR:-0.0.0.0}"
LISTEN_PORT="${LISTEN_PORT:-6432}"
STATS_SOCKET_DIR="${STATS_SOCKET_DIR:-/run/pgbouncer-stats}"
STATS_SOCKET_GROUP="${STATS_SOCKET_GROUP:-nobody}"
STATS_USER="${STATS_USER:-pgbouncer_stats}"

case "$POOL_MODE" in
  transaction | session | statement) ;;
  *)
    printf '%s\n' "Unsupported POOL_MODE: ${POOL_MODE}" >&2
    exit 2
    ;;
esac

for num_pair in \
  "MAX_CLIENT_CONN:${MAX_CLIENT_CONN}" \
  "DEFAULT_POOL_SIZE:${DEFAULT_POOL_SIZE}" \
  "RESERVE_POOL_SIZE:${RESERVE_POOL_SIZE}" \
  "RESERVE_POOL_TIMEOUT:${RESERVE_POOL_TIMEOUT}" \
  "MAX_DB_CONNECTIONS:${MAX_DB_CONNECTIONS}" \
  "MAX_PREPARED_STATEMENTS:${MAX_PREPARED_STATEMENTS}" \
  "LISTEN_PORT:${LISTEN_PORT}"; do
  key="${num_pair%%:*}"
  val="${num_pair#*:}"
  case "$val" in
    '' | *[!0-9]*)
      printf '%s\n' "${key} must be a non-negative integer" >&2
      exit 2
      ;;
  esac
done

case "$STATS_USER" in
  '' | *[!A-Za-z0-9_.-]*)
    printf '%s\n' "STATS_USER contains unsafe characters" >&2
    exit 2
    ;;
esac

mkdir -p "$CONFIG_DIR"
chmod 700 "$CONFIG_DIR"

if [ ! -d "$STATS_SOCKET_DIR" ] || [ ! -w "$STATS_SOCKET_DIR" ]; then
  STATS_SOCKET_DIR="$CONFIG_DIR"
fi

# Parse a postgres:// URL file inside awk without exposing secrets in argv or logs.
# Outputs mode "target" (<host>\t<port>\t<dbname>) or appends a userlist line directly.
parse_url_file() {
  src="$1"
  mode="$2"
  out="$3"
  awk -v mode="$mode" -v src="$src" -v out="$out" '
    function hexval(c,    idx) {
      idx = index("0123456789abcdef", tolower(c))
      return idx > 0 ? idx - 1 : -1
    }
    function urldecode(s,    res, i, len, c, h1, h2) {
      res = ""
      len = length(s)
      for (i = 1; i <= len; i++) {
        c = substr(s, i, 1)
        if (c == "%" && i + 2 <= len) {
          h1 = hexval(substr(s, i + 1, 1))
          h2 = hexval(substr(s, i + 2, 1))
          if (h1 >= 0 && h2 >= 0) {
            if (h1 == 0 && h2 == 0) fail("NUL byte (%00) is not allowed")
            res = res sprintf("%c", h1 * 16 + h2)
            i += 2
            continue
          }
        }
        res = res c
      }
      return res
    }
    function quote_auth(s,    t) {
      t = s
      gsub(/"/, "\"\"", t)
      return "\"" t "\""
    }
    function fail(msg) {
      print "Invalid database URL in " src ": " msg > "/dev/stderr"
      exit 1
    }
    BEGIN {
      if ((getline line < src) <= 0) fail("file missing or empty")
      close(src)
      sub(/\r$/, "", line)
      if (line !~ /^postgres(ql)?:\/\//) fail("must use postgres:// or postgresql://")
      sub(/^postgres(ql)?:\/\//, "", line)

      # Strip fragment and query string before splitting path.
      sub(/#.*$/, "", line)
      sub(/\?.*$/, "", line)

      slash = index(line, "/")
      if (slash == 0) fail("missing database name")
      authority = substr(line, 1, slash - 1)
      dbname = urldecode(substr(line, slash + 1))
      if (dbname == "" || dbname ~ /[[:space:]=\[\]]/) fail("invalid database name")

      # Split userinfo and host[:port] at the last "@".
      at = 0
      for (i = 1; i <= length(authority); i++) {
        if (substr(authority, i, 1) == "@") at = i
      }
      if (at == 0) fail("missing user credentials")
      userinfo = substr(authority, 1, at - 1)
      hostport = substr(authority, at + 1)

      colon = index(userinfo, ":")
      if (colon == 0) fail("missing password")
      dbuser = urldecode(substr(userinfo, 1, colon - 1))
      dbpass = urldecode(substr(userinfo, colon + 1))
      if (dbuser == "" || dbpass == "") fail("empty username or password")
      if (dbuser ~ /[\r\n]/ || dbpass ~ /[\r\n]/) fail("control character in credentials")
      if (dbuser !~ /^[A-Za-z0-9_.-]+$/) fail("unsafe characters in username")

      if (substr(hostport, 1, 1) == "[") {
        rb = index(hostport, "]")
        if (rb == 0) fail("unterminated IPv6 host")
        host = substr(hostport, 2, rb - 1)
        rest = substr(hostport, rb + 1)
        if (rest == "") {
          port = "5432"
        } else if (substr(rest, 1, 1) == ":") {
          port = substr(rest, 2)
        } else {
          fail("invalid port after IPv6 host")
        }
      } else {
        hcolon = index(hostport, ":")
        if (hcolon == 0) {
          host = hostport
          port = "5432"
        } else {
          host = substr(hostport, 1, hcolon - 1)
          port = substr(hostport, hcolon + 1)
        }
      }
      if (host == "" || host ~ /[[:space:]=\[\]]/ || tolower(host) ~ /%00/) fail("invalid host")
      if (port !~ /^[0-9]+$/ || port + 0 < 1 || port + 0 > 65535) fail("invalid port")

      if (mode == "target") {
        print host "\t" port "\t" dbname
      } else if (mode == "user") {
        print dbuser
      } else if (mode == "userlist") {
        print quote_auth(dbuser) " " quote_auth(dbpass) >> out
        close(out)
      }
    }
  '
}

: >"$USERLIST_FILE"
chmod 600 "$USERLIST_FILE"

api_target="$(parse_url_file "$API_URL_FILE" target /dev/null)"
admin_target="$(parse_url_file "$ADMIN_URL_FILE" target /dev/null)"
if [ "$api_target" != "$admin_target" ]; then
  printf '%s\n' "database_url_api and database_url_admin must target the same host, port, and database" >&2
  exit 1
fi

db_host="$(printf '%s' "$api_target" | cut -f1)"
db_port="$(printf '%s' "$api_target" | cut -f2)"
db_name="$(printf '%s' "$api_target" | cut -f3)"

api_user="$(parse_url_file "$API_URL_FILE" user /dev/null)"
admin_user="$(parse_url_file "$ADMIN_URL_FILE" user /dev/null)"
parse_url_file "$API_URL_FILE" userlist "$USERLIST_FILE"
parse_url_file "$ADMIN_URL_FILE" userlist "$USERLIST_FILE"

worker_user=""
if [ -s "$WORKER_URL_FILE" ]; then
  worker_target="$(parse_url_file "$WORKER_URL_FILE" target /dev/null)"
  if [ "$worker_target" != "$api_target" ]; then
    printf '%s\n' "database_url_worker must target the same host, port, and database as database_url_api" >&2
    exit 1
  fi
  worker_user="$(parse_url_file "$WORKER_URL_FILE" user /dev/null)"
  parse_url_file "$WORKER_URL_FILE" userlist "$USERLIST_FILE"
fi

# Register the read-only stats user in userlist.txt (TCP logins are rejected in pg_hba.conf).
printf '"%s" ""\n' "$STATS_USER" >>"$USERLIST_FILE"

{
  printf 'local pgbouncer %s trust\n' "$STATS_USER"
  printf 'host all %s 0.0.0.0/0 reject\n' "$STATS_USER"
  printf 'host all %s ::/0 reject\n' "$STATS_USER"
  printf 'host all %s 0.0.0.0/0 scram-sha-256\n' "$api_user"
  printf 'host all %s ::/0 scram-sha-256\n' "$api_user"
  printf 'host all %s 0.0.0.0/0 scram-sha-256\n' "$admin_user"
  printf 'host all %s ::/0 scram-sha-256\n' "$admin_user"
  if [ -n "$worker_user" ]; then
    printf 'host all %s 0.0.0.0/0 scram-sha-256\n' "$worker_user"
    printf 'host all %s ::/0 scram-sha-256\n' "$worker_user"
  fi
  printf 'host all all 0.0.0.0/0 reject\n'
  printf 'host all all ::/0 reject\n'
} >"$HBA_FILE"
chmod 600 "$HBA_FILE"

cat >"$CONFIG_FILE" <<EOF
[databases]
${db_name} = host=${db_host} port=${db_port} dbname=${db_name}

[pgbouncer]
listen_addr = ${LISTEN_ADDR}
listen_port = ${LISTEN_PORT}
unix_socket_dir = ${STATS_SOCKET_DIR}
unix_socket_mode = 0660
unix_socket_group = ${STATS_SOCKET_GROUP}

auth_type = hba
auth_file = ${USERLIST_FILE}
auth_hba_file = ${HBA_FILE}

pool_mode = ${POOL_MODE}
max_client_conn = ${MAX_CLIENT_CONN}
default_pool_size = ${DEFAULT_POOL_SIZE}
reserve_pool_size = ${RESERVE_POOL_SIZE}
reserve_pool_timeout = ${RESERVE_POOL_TIMEOUT}
max_db_connections = ${MAX_DB_CONNECTIONS}
max_prepared_statements = ${MAX_PREPARED_STATEMENTS}
ignore_startup_parameters = ${IGNORE_STARTUP_PARAMETERS}

server_reset_query = DISCARD ALL
server_reset_query_always = 0
server_check_delay = 30
server_check_query = select 1
server_tls_sslmode = prefer

admin_users =
stats_users = ${STATS_USER}

log_connections = 0
log_disconnections = 0
log_pooler_errors = 1
stats_period = 60
pidfile =
EOF
chmod 600 "$CONFIG_FILE"

printf 'pgbouncer starting: mode=%s db=%s max_client_conn=%s default_pool_size=%s reserve_pool_size=%s max_db_connections=%s\n' \
  "$POOL_MODE" "$db_name" "$MAX_CLIENT_CONN" "$DEFAULT_POOL_SIZE" "$RESERVE_POOL_SIZE" "$MAX_DB_CONNECTIONS"

exec /usr/bin/pgbouncer "$CONFIG_FILE"
