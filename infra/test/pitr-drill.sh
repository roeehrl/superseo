#!/usr/bin/env bash
# End-to-end automated PITR + WAL encryption + single-org export drill (chapter 25 sections 8 and 14, chapter 26 section 15).
#
# Runs entirely locally in Docker (no R2, no server SSH, no secrets left behind):
#   1. Starts a scratch pgvector/pgvector container with wal_level=replica, archive_mode=on, archive_timeout=60.
#   2. Takes a physical base backup via pg_basebackup, gzip-compresses and age-encrypts it with a fresh X25519 key.
#   3. Writes row A (`before_target`), switches WAL, records TARGET_TIME (UTC ISO-8601), waits ~2.5s, writes row B
#      (`after_target`), switches WAL, and archives completed WAL segments through infra/backup/wal.ts.
#   4. Decrypts base + WAL locally, boots a second isolated `--network none` Postgres container with recovery.signal +
#      recovery_target_time + recovery_target_action = 'promote', and asserts row A exists while row B does not.
#   5. Verifies infra/backup/org-restore.ts (`check-org-export`) accepts a valid single-org export and rejects
#      cross-tenant leakage, manifest count mismatch, and dangling foreign keys.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
infra="$repo/infra"

say() { echo "$(date -u +%H:%M:%S)  $*"; }
fail() { echo "FAIL: $*" >&2; exit 1; }

for prog in docker age age-keygen openssl gzip tar node; do
  command -v "$prog" >/dev/null || fail "Required tool missing: $prog"
done

tmp_base="${PITR_DRILL_TMP:-${TMPDIR:-/tmp}}"
case "$tmp_base" in
  /var/folders/* | /private/var/folders/*)
    tmp_base="$HOME/.cache/superseo"
    mkdir -p "$tmp_base"
    ;;
esac
work="$(mktemp -d "${tmp_base%/}/superseo-pitr-drill.XXXXXX")"
run_id="$$"
src="superseo-pitr-src-$run_id"
dst="superseo-pitr-dst-$run_id"

postgres_image="$(sed -n 's/^ *image: \(pgvector\/pgvector:.*\)$/\1/p' "$infra/compose.yml")"
[ -n "$postgres_image" ] || fail 'infra/compose.yml names no image of PostgreSQL'

app_image="${PITR_APP_IMAGE:-superseo/app:development}"
use_app_image=no
if docker image inspect "$app_image" >/dev/null 2>&1 ||
  { [ -n "${PITR_APP_IMAGE:-}" ] && docker pull --quiet "$app_image" >/dev/null 2>&1; }; then
  use_app_image=yes
fi

cleanup() {
  local status=$?
  trap - EXIT
  docker rm --force --volumes "$src" "$dst" >/dev/null 2>&1 || true
  # Remove UID-999 files created inside bind mounts so host cleanup succeeds cleanly.
  if [ -d "$work" ]; then
    docker run --rm --network none --user 0:0 --volume "$work:/w" --entrypoint rm "$postgres_image" \
      -rf /w/pgdata_src /w/pgdata_dst /w/wal_out /w/wal_restore >/dev/null 2>&1 || true
    rm -rf "${work:?}"
  fi
  if [ "$status" -eq 0 ]; then
    say 'PASSED: PITR + WAL encryption + single-org export drill'
  else
    say "FAILED: PITR drill (exit $status)"
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

mkdir -p "$work/pgdata_src" "$work/pgdata_dst" "$work/wal_out" "$work/wal_restore" "$work/archive/wal" "$work/archive/base" "$work/stage"
chmod 0755 "$work/pgdata_src" "$work/pgdata_dst" "$work/wal_out" "$work/wal_restore" "$work/archive" "$work/archive/wal" "$work/archive/base" "$work/stage"
# Match UID/GID 999:999 used by postgres and wal-archiver in infra/compose.wal.yml.
docker run --rm --network none --user 0:0 --volume "$work:/w" --entrypoint sh "$postgres_image" -c \
  'chown 999:999 /w/pgdata_src /w/pgdata_dst /w/wal_out /w/wal_restore && chmod 0700 /w/pgdata_src /w/pgdata_dst /w/wal_restore && chmod 0750 /w/wal_out'

say '1. Generating ephemeral classic X25519 age key'
if grep -q -- '-pq=false' <<<"$(age-keygen --help 2>&1 || true)"; then
  age-keygen -pq=false --output "$work/backup.key" 2>/dev/null
else
  age-keygen --output "$work/backup.key" 2>/dev/null
fi
pub_key="$(age-keygen -y "$work/backup.key")"
[[ "$pub_key" == age1* && "$pub_key" != age1pq1* ]] || fail "Expected classic X25519 age key, got: $pub_key"

pw="$(openssl rand -hex 24)"
printf '%s\n' "$pw" >"$work/postgres_password"
chmod 0644 "$work/postgres_password"

say '2. Starting source PostgreSQL container with continuous WAL archiving'
docker run --detach --name "$src" --network none --user 999:999 --shm-size 256m \
  --env POSTGRES_DB=superseo \
  --env POSTGRES_PASSWORD_FILE=/run/secrets/postgres_password \
  --env 'POSTGRES_INITDB_ARGS=--encoding=UTF8 --locale=C.UTF-8 --data-checksums --auth-host=scram-sha-256' \
  --env PGDATA=/var/lib/postgresql/data/pgdata \
  --volume "$work/postgres_password:/run/secrets/postgres_password:ro" \
  --volume "$work/pgdata_src:/var/lib/postgresql/data" \
  --volume "$work/wal_out:/var/lib/postgresql/wal_out" \
  --tmpfs /var/run/postgresql:mode=0775,uid=999,gid=999,size=1m \
  --tmpfs /tmp:mode=1777,size=64m \
  "$postgres_image" \
  postgres \
  -cwal_level=replica \
  -carchive_mode=on \
  -carchive_timeout=60 \
  -ctimezone=UTC \
  -c 'archive_command=test ! -f /var/lib/postgresql/wal_out/%f && cp %p /var/lib/postgresql/wal_out/%f.tmp && mv /var/lib/postgresql/wal_out/%f.tmp /var/lib/postgresql/wal_out/%f' >/dev/null

for _ in $(seq 60); do
  docker exec "$src" pg_isready --quiet --host=127.0.0.1 --username=postgres --dbname=superseo && break
  sleep 1
done
docker exec "$src" pg_isready --host=127.0.0.1 --username=postgres --dbname=superseo >/dev/null ||
  fail 'Source PostgreSQL did not become ready'

src_sql() {
  docker exec "$src" psql --username=postgres --dbname=superseo --no-align --tuples-only --set=ON_ERROR_STOP=1 --command "$1"
}

src_sql "create table public.pitr_probe (id serial primary key, label text not null, written_at timestamptz not null default clock_timestamp());"
src_sql "insert into public.pitr_probe (label) values ('baseline');"

say '3. Taking encrypted physical base backup via pg_basebackup'
start_wal="$(src_sql 'select pg_walfile_name(pg_current_wal_lsn());')"
docker exec "$src" pg_basebackup --username=postgres --format=tar --wal-method=fetch --checkpoint=fast --pgdata=- |
  gzip |
  age --encrypt --recipient "$pub_key" >"$work/archive/base/base.tar.gz.age"
base_sha="$(openssl dgst -sha256 -r "$work/archive/base/base.tar.gz.age" | cut -d ' ' -f 1)"
[ -s "$work/archive/base/base.tar.gz.age" ] || fail 'Base backup archive is empty'

say '4. Writing before_target, switching WAL, capturing TARGET_TIME, waiting 2.5s, writing after_target'
src_sql "insert into public.pitr_probe (label) values ('before_target');"
src_sql "select pg_switch_wal();" >/dev/null
sleep 1
target_time="$(src_sql "select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"');")"
say "   TARGET_TIME=$target_time (start_wal=$start_wal)"
sleep 2.5
src_sql "insert into public.pitr_probe (label) values ('after_target');"
before_final_switch="$(src_sql 'select pg_walfile_name(pg_current_wal_lsn());')"
src_sql "select pg_switch_wal();" >/dev/null

archived_ok=no
for _ in $(seq 30); do
  last_wal="$(src_sql "select coalesce(last_archived_wal, '') from pg_stat_archiver;")"
  if [ -n "$last_wal" ] && [[ "$last_wal" > "$before_final_switch" || "$last_wal" == "$before_final_switch" ]]; then
    archived_ok=yes
    break
  fi
  sleep 1
done
[ "$archived_ok" = yes ] || fail "WAL archiver did not archive up to $before_final_switch"

say '5. Archiving completed WAL segments via infra/backup/wal.ts'
[ "$use_app_image" = yes ] || fail "App image not found ($app_image). Build it or set PITR_APP_IMAGE."
docker run --rm --network none --user 999:999 \
  --volume "$repo/infra/backup:/app/infra/backup:ro" \
  --volume "$work/wal_out:/wal_out" \
  --volume "$work/archive/wal:/archive_wal" \
  --env "BACKUP_PUBLIC_KEY=$pub_key" \
  --entrypoint node "$app_image" --input-type=module -e '
    import { createWriteStream, mkdirSync, readFileSync, statSync, existsSync, unlinkSync } from "node:fs";
    import { Readable } from "node:stream";
    import { pipeline } from "node:stream/promises";
    import { join } from "node:path";
    import { archiveWalOnce } from "/app/infra/backup/wal.ts";
    mkdirSync("/archive_wal", { recursive: true });
    const filePath = (key) => join("/archive_wal", key.replace(/^wal\//, ""));
    const bucket = {
      async put({ key, body }) {
        const dest = filePath(key);
        if (body instanceof Uint8Array) {
          await pipeline(Readable.from([body]), createWriteStream(dest));
          return { key, content_type: "application/octet-stream", size_bytes: body.byteLength };
        }
        await pipeline(body, createWriteStream(dest));
        return { key, content_type: "application/octet-stream", size_bytes: statSync(dest).size };
      },
      async head(key) {
        const dest = filePath(key);
        if (!existsSync(dest)) return null;
        return { key, content_type: "application/octet-stream", size_bytes: statSync(dest).size };
      },
      async get(key) {
        const dest = filePath(key);
        if (!existsSync(dest)) return null;
        const data = readFileSync(dest);
        return { key, content_type: "application/octet-stream", size_bytes: data.byteLength, body: Readable.from([data]) };
      },
      async remove(key) {
        const dest = filePath(key);
        if (existsSync(dest)) unlinkSync(dest);
      },
    };
    const res = await archiveWalOnce({
      walOutDir: "/wal_out",
      publicKey: process.env.BACKUP_PUBLIC_KEY,
      bucket,
      release: "pitr-drill",
      now: new Date(),
    });
    if (res.archived.length < 2) {
      throw new Error(`Expected >= 2 archived WAL segments, got ${res.archived.length}`);
    }
    console.log("   archived WAL segments:", res.archived.join(", "));
  '

# Confirm wal_out was emptied only after confirmed archive uploads.
leftover="$(find "$work/wal_out" -maxdepth 1 -type f | wc -l | tr -d ' ')"
[ "$leftover" = 0 ] || fail "Expected wal_out to be empty after archiveWalOnce, found $leftover file(s)"

say '6. Decrypting base backup and WAL segments locally and verifying checksums'
[ "$(openssl dgst -sha256 -r "$work/archive/base/base.tar.gz.age" | cut -d ' ' -f 1)" = "$base_sha" ] ||
  fail 'Base backup checksum mismatch'
age --decrypt --identity "$work/backup.key" "$work/archive/base/base.tar.gz.age" >"$work/stage/base.tar.gz"
gzip -t "$work/stage/base.tar.gz"

wal_restored=0
for manifest in "$work/archive/wal"/*.json; do
  [ -f "$manifest" ] || continue
  seg="$(node -e 'const fs = require("node:fs"); console.log(JSON.parse(fs.readFileSync(process.argv[1], "utf8")).name);' "$manifest")"
  enc_sha="$(node -e 'const fs = require("node:fs"); console.log(JSON.parse(fs.readFileSync(process.argv[1], "utf8")).sha256);' "$manifest")"
  raw_sha="$(node -e 'const fs = require("node:fs"); console.log(JSON.parse(fs.readFileSync(process.argv[1], "utf8")).raw_sha256);' "$manifest")"
  enc_file="$work/archive/wal/$seg.gz.age"
  [ "$(openssl dgst -sha256 -r "$enc_file" | cut -d ' ' -f 1)" = "$enc_sha" ] || fail "Encrypted WAL checksum mismatch for $seg"
  age --decrypt --identity "$work/backup.key" "$enc_file" | gzip -d >"$work/wal_restore/$seg"
  [ "$(openssl dgst -sha256 -r "$work/wal_restore/$seg" | cut -d ' ' -f 1)" = "$raw_sha" ] || fail "Raw WAL checksum mismatch for $seg"
  wal_restored=$((wal_restored + 1))
done
say "   Decrypted and verified $wal_restored WAL segment(s)"

say '7. Starting isolated --network none recovery container and promoting at TARGET_TIME'
# Convert ISO-8601 UTC to PostgreSQL's recovery_target_time format (matches infra/backup/restore.sh).
pg_target_time="${target_time/T/ }"
pg_target_time="${pg_target_time%Z}+00"
docker run --rm --network none --user 999:999 \
  --volume "$work/stage/base.tar.gz:/base.tar.gz:ro" \
  --volume "$work/pgdata_dst:/pgdata" \
  --volume "$work/wal_restore:/wal_restore" \
  --env "TARGET_TIME=$pg_target_time" \
  --entrypoint sh "$postgres_image" -c '
    set -eu
    mkdir -m 0700 -p /pgdata/pgdata
    tar -xzf /base.tar.gz -C /pgdata/pgdata
    chmod 0700 /pgdata/pgdata
    chmod 0644 /wal_restore/*
    rm -f /pgdata/pgdata/standby.signal
    : > /pgdata/pgdata/recovery.signal
    {
      printf "\nrestore_command = '\''cp /var/lib/postgresql/wal_restore/%%f %%p'\''\n"
      printf "recovery_target_time = '\''%s'\''\n" "$TARGET_TIME"
      printf "recovery_target_action = '\''promote'\''\n"
    } >> /pgdata/pgdata/postgresql.auto.conf
    chmod 0600 /pgdata/pgdata/postgresql.auto.conf /pgdata/pgdata/recovery.signal
  '

docker run --detach --name "$dst" --network none --user 999:999 --shm-size 256m \
  --env PGDATA=/var/lib/postgresql/data/pgdata \
  --volume "$work/pgdata_dst:/var/lib/postgresql/data" \
  --volume "$work/wal_restore:/var/lib/postgresql/wal_restore:ro" \
  --tmpfs /var/run/postgresql:mode=0775,uid=999,gid=999,size=1m \
  --tmpfs /tmp:mode=1777,size=64m \
  "$postgres_image" \
  postgres -cwal_level=replica -carchive_mode=off -ctimezone=UTC >/dev/null

promoted=no
for _ in $(seq 90); do
  if [ "$(docker inspect --format '{{.State.Running}}' "$dst" 2>/dev/null || echo false)" != true ]; then
    break
  fi
  if docker exec "$dst" pg_isready --quiet --host=127.0.0.1 --username=postgres --dbname=superseo 2>/dev/null &&
    [ "$(docker exec "$dst" psql --username=postgres --dbname=superseo --no-align --tuples-only --command 'select not pg_is_in_recovery()' 2>/dev/null || echo f)" = t ]; then
    promoted=yes
    break
  fi
  sleep 1
done
[ "$promoted" = yes ] || {
  docker logs --tail 40 "$dst" >&2 || true
  fail 'Recovery PostgreSQL did not promote'
}

dst_sql() {
  docker exec "$dst" psql --username=postgres --dbname=superseo --no-align --tuples-only --set=ON_ERROR_STOP=1 --command "$1"
}

baseline_count="$(dst_sql "select count(*) from public.pitr_probe where label = 'baseline';")"
before_count="$(dst_sql "select count(*) from public.pitr_probe where label = 'before_target';")"
after_count="$(dst_sql "select count(*) from public.pitr_probe where label = 'after_target';")"
[ "$baseline_count" = 1 ] || fail "Expected baseline row count 1, got $baseline_count"
[ "$before_count" = 1 ] || fail "Expected before_target row count 1, got $before_count"
[ "$after_count" = 0 ] || fail "Expected after_target row count 0, got $after_count"
say '   PITR assertion passed: baseline=1, before_target=1, after_target=0'

say '8. Verifying single-organization export restore check (valid + tampered fixtures)'
mkdir -p "$work/export_ok" "$work/export_leak" "$work/export_bad_count" "$work/export_bad_fk"
chmod 0755 "$work/export_ok" "$work/export_leak" "$work/export_bad_count" "$work/export_bad_fk"
printf 'postgres://postgres:%s@127.0.0.1:5432/superseo\n' "$pw" >"$work/database_url"
chmod 0644 "$work/database_url"

org_a='11111111-1111-4111-8111-111111111111'
org_b='22222222-2222-4222-8222-222222222222'
prod_a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
draft_a='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
draft_b='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
missing_prod='dddddddd-dddd-4ddd-8ddd-dddddddddddd'

cat >"$work/export_ok/manifest.json" <<JSON
{"organization_id":"$org_a","counts":{"products":1,"drafts":1}}
JSON
cat >"$work/export_ok/export.json" <<JSON
{
  "exported_at": "$target_time",
  "organization_id": "$org_a",
  "product_id": null,
  "from": null,
  "to": null,
  "records": {
    "products": [{"id": "$prod_a", "org_id": "$org_a", "name": "Alpha"}],
    "drafts": [{"id": "$draft_a", "org_id": "$org_a", "product_id": "$prod_a", "state": "draft"}]
  }
}
JSON

cat >"$work/export_leak/manifest.json" <<JSON
{"organization_id":"$org_a","counts":{"products":1,"drafts":2}}
JSON
node -e '
  const fs = require("node:fs");
  const doc = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  doc.records.drafts.push({ id: process.argv[2], org_id: process.argv[3], product_id: process.argv[4], state: "draft" });
  fs.writeFileSync(process.argv[5], JSON.stringify(doc, null, 2) + "\n");
' "$work/export_ok/export.json" "$draft_b" "$org_b" "$prod_a" "$work/export_leak/export.json"

cat >"$work/export_bad_count/manifest.json" <<JSON
{"organization_id":"$org_a","counts":{"products":1,"drafts":9}}
JSON
cp "$work/export_ok/export.json" "$work/export_bad_count/export.json"

cat >"$work/export_bad_fk/manifest.json" <<JSON
{"organization_id":"$org_a","counts":{"products":1,"drafts":1}}
JSON
node -e '
  const fs = require("node:fs");
  const doc = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  doc.records.drafts[0].product_id = process.argv[2];
  fs.writeFileSync(process.argv[3], JSON.stringify(doc, null, 2) + "\n");
' "$work/export_ok/export.json" "$missing_prod" "$work/export_bad_fk/export.json"

run_org_check() {
  docker run --rm --network "container:$dst" \
    --volume "$repo/infra/backup:/app/infra/backup:ro" \
    --volume "$work:/drill:ro" \
    --env DATABASE_URL_FILE=/drill/database_url \
    "$app_image" backup check-org-export "$1"
}

run_org_check /drill/export_ok
if run_org_check /drill/export_leak >"$work/leak.out" 2>&1; then
  fail 'check-org-export accepted a cross-tenant export!'
fi
grep -qi 'cross-tenant' "$work/leak.out" || { cat "$work/leak.out" >&2; fail 'Expected cross-tenant error message'; }

if run_org_check /drill/export_bad_count >"$work/count.out" 2>&1; then
  fail 'check-org-export accepted a manifest count mismatch!'
fi
grep -qi 'count mismatch' "$work/count.out" || { cat "$work/count.out" >&2; fail 'Expected count mismatch error message'; }

if run_org_check /drill/export_bad_fk >"$work/fk.out" 2>&1; then
  fail 'check-org-export accepted a dangling foreign key!'
fi
grep -qi 'foreign key' "$work/fk.out" || { cat "$work/fk.out" >&2; fail 'Expected foreign key error message'; }

say '   org-restore assertions passed: valid accepted; cross-tenant, bad count, and dangling FK rejected'

say '9. Verifying migrated pg_constraint FK checks (optional FK omitted on row 0, dangling on row 1, cross-tenant JSON, unknown column, tar safety)'
dst_sql "
  create table public.products (
    id uuid primary key,
    org_id uuid not null,
    name text not null,
    unique (org_id, id)
  );
  create table public.product_sources (
    id uuid primary key,
    org_id uuid not null,
    product_id uuid not null,
    url text not null,
    unique (org_id, id),
    foreign key (org_id, product_id) references public.products (org_id, id)
  );
  create table public.facts (
    id uuid primary key,
    org_id uuid not null,
    product_id uuid not null,
    source_id uuid,
    statement text not null,
    foreign key (org_id, product_id) references public.products (org_id, id),
    foreign key (org_id, source_id) references public.product_sources (org_id, id)
  );
"
src_a='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
fact_1='f1111111-1111-4111-8111-111111111111'
fact_2='f2222222-2222-4222-8222-222222222222'
missing_src='f9999999-9999-4999-8999-999999999999'

mkdir -p "$work/mig_ok" "$work/mig_row1_fk" "$work/mig_missing_org" "$work/mig_leak" "$work/mig_bad_col" "$work/mig_symlink_src"
chmod 0755 "$work/mig_ok" "$work/mig_row1_fk" "$work/mig_missing_org" "$work/mig_leak" "$work/mig_bad_col" "$work/mig_symlink_src"

cat >"$work/mig_ok/manifest.json" <<JSON
{"organization_id":"$org_a","counts":{"products":1,"product_sources":1,"facts":2}}
JSON
cat >"$work/mig_ok/export.json" <<JSON
{
  "exported_at": "$target_time",
  "organization_id": "$org_a",
  "product_id": null,
  "from": null,
  "to": null,
  "records": {
    "products": [{"id": "$prod_a", "org_id": "$org_a", "name": "Alpha"}],
    "product_sources": [{"id": "$src_a", "org_id": "$org_a", "product_id": "$prod_a", "url": "https://example.com"}],
    "facts": [
      {"id": "$fact_1", "org_id": "$org_a", "product_id": "$prod_a", "statement": "Row 0 omits optional source_id"},
      {"id": "$fact_2", "org_id": "$org_a", "product_id": "$prod_a", "source_id": "$src_a", "statement": "Row 1 links source"}
    ]
  }
}
JSON

run_org_check /drill/mig_ok >"$work/mig_ok.out" 2>&1 || { cat "$work/mig_ok.out" >&2; fail 'migrated valid export failed'; }
grep -q '(pg_constraint)' "$work/mig_ok.out" || { cat "$work/mig_ok.out" >&2; fail 'Expected pg_constraint FK source'; }

cp "$work/mig_ok/manifest.json" "$work/mig_row1_fk/manifest.json"
node -e '
  const fs = require("node:fs");
  const doc = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  doc.records.facts[1].source_id = process.argv[2];
  fs.writeFileSync(process.argv[3], JSON.stringify(doc, null, 2) + "\n");
' "$work/mig_ok/export.json" "$missing_src" "$work/mig_row1_fk/export.json"
if run_org_check /drill/mig_row1_fk >"$work/mig_row1_fk.out" 2>&1; then
  fail 'check-org-export accepted a dangling optional FK on row 1 when row 0 omitted it!'
fi
grep -qi 'foreign key' "$work/mig_row1_fk.out" || { cat "$work/mig_row1_fk.out" >&2; fail 'Expected foreign key error on row 1'; }

cp "$work/mig_ok/manifest.json" "$work/mig_missing_org/manifest.json"
node -e '
  const fs = require("node:fs");
  const doc = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  delete doc.records.facts[0].org_id;
  fs.writeFileSync(process.argv[2], JSON.stringify(doc, null, 2) + "\n");
' "$work/mig_ok/export.json" "$work/mig_missing_org/export.json"
if run_org_check /drill/mig_missing_org >"$work/mig_missing_org.out" 2>&1; then
  fail 'check-org-export accepted a row missing org_id!'
fi
grep -qi 'org_id' "$work/mig_missing_org.out" || { cat "$work/mig_missing_org.out" >&2; fail 'Expected org_id error message'; }

cp "$work/mig_ok/manifest.json" "$work/mig_leak/manifest.json"
node -e '
  const fs = require("node:fs");
  const doc = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  doc.records.facts[1].org_id = process.argv[2];
  fs.writeFileSync(process.argv[3], JSON.stringify(doc, null, 2) + "\n");
' "$work/mig_ok/export.json" "$org_b" "$work/mig_leak/export.json"
if run_org_check /drill/mig_leak >"$work/mig_leak.out" 2>&1; then
  fail 'check-org-export accepted cross-tenant org_id in row JSON!'
fi
grep -qi 'cross-tenant' "$work/mig_leak.out" || { cat "$work/mig_leak.out" >&2; fail 'Expected cross-tenant error message in migrated mode'; }

cp "$work/mig_ok/manifest.json" "$work/mig_bad_col/manifest.json"
node -e '
  const fs = require("node:fs");
  const doc = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  doc.records.facts[0].bogus_col = "x";
  fs.writeFileSync(process.argv[2], JSON.stringify(doc, null, 2) + "\n");
' "$work/mig_ok/export.json" "$work/mig_bad_col/export.json"
if run_org_check /drill/mig_bad_col >"$work/mig_bad_col.out" 2>&1; then
  fail 'check-org-export accepted an unknown column in migrated mode!'
fi
grep -qi 'unknown column' "$work/mig_bad_col.out" || { cat "$work/mig_bad_col.out" >&2; fail 'Expected unknown column error message'; }

COPYFILE_DISABLE=1 tar -czf "$work/mig_ok.tar.gz" -C "$work/mig_ok" manifest.json export.json
chmod 0644 "$work/mig_ok.tar.gz"
run_org_check /drill/mig_ok.tar.gz >"$work/mig_tar.out" 2>&1 || { cat "$work/mig_tar.out" >&2; fail 'valid tar.gz export failed'; }
grep -q '(pg_constraint)' "$work/mig_tar.out" || { cat "$work/mig_tar.out" >&2; fail 'Expected pg_constraint FK source for tar.gz'; }

cp "$work/mig_ok/manifest.json" "$work/mig_ok/export.json" "$work/mig_symlink_src/"
ln -s /etc/passwd "$work/mig_symlink_src/evil.json"
COPYFILE_DISABLE=1 tar -czf "$work/mig_symlink.tar.gz" -C "$work/mig_symlink_src" manifest.json export.json evil.json
chmod 0644 "$work/mig_symlink.tar.gz"
if run_org_check /drill/mig_symlink.tar.gz >"$work/mig_symlink.out" 2>&1; then
  fail 'check-org-export accepted a tar.gz containing a symlink!'
fi
grep -qi 'non-regular' "$work/mig_symlink.out" || { cat "$work/mig_symlink.out" >&2; fail 'Expected non-regular entry rejection for symlink tar'; }

say '   migrated pg_constraint org-restore assertions passed'
