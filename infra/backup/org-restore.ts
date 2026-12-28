/**
 * Single-organization export restore verification (chapter 25 section 14).
 *
 * Reads a JSON export (or directory / .tar.gz archive holding export.json and optional manifest.json) produced by
 * `org.export_start` (`services/worker/src/export/build.ts`), verifies manifest counts, loads all exported rows into
 * an isolated scratch schema inside DATABASE_URL, asserts zero cross-tenant leakage (every row strictly matches the
 * single `organization_id`), and checks relational key integrity across exported tables.
 */
import {
  closeSync,
  createReadStream,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeSync,
} from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, posix, resolve, sep } from 'node:path';
import { createGunzip } from 'node:zlib';
import { withClient } from '../../services/db/src/connection.ts';
import { exportRecords } from '../../services/worker/src/export/records.ts';

const uuidForm = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const safeIdent = /^[a-z][a-z0-9_]{0,62}$/;
const allowedTables = new Set<string>(exportRecords);
const MAX_TOTAL_UNCOMPRESSED_BYTES = 512 * 1024 * 1024;
const MAX_FILE_BYTES = 256 * 1024 * 1024;
const MAX_TAR_ENTRIES = 10_000;
const MAX_TAR_META_BYTES = 64 * 1024;

export interface OrgExportDocument {
  readonly exported_at: string;
  readonly organization_id: string;
  readonly product_id?: string | null;
  readonly from?: string | null;
  readonly to?: string | null;
  readonly records: Readonly<Record<string, readonly Record<string, unknown>[]>>;
}

export interface OrgExportManifest {
  readonly organization_id?: string;
  readonly counts?: Readonly<Record<string, number>>;
  readonly rows?: Readonly<Record<string, number>>;
  readonly tables?: Readonly<Record<string, number>>;
}

export interface OrgExportCheckResult {
  readonly organization_id: string;
  readonly tables: number;
  readonly rows: number;
  readonly foreign_keys_checked: number;
  readonly fk_source: 'pg_constraint' | 'core_map';
}

interface CoreFk {
  readonly table: string;
  readonly column: string;
  readonly refTable: string;
  readonly refColumn: string;
}

const coreForeignKeys: readonly CoreFk[] = [
  { table: 'product_sources', column: 'product_id', refTable: 'products', refColumn: 'id' },
  { table: 'product_profile', column: 'product_id', refTable: 'products', refColumn: 'id' },
  { table: 'facts', column: 'product_id', refTable: 'products', refColumn: 'id' },
  { table: 'opportunities', column: 'product_id', refTable: 'products', refColumn: 'id' },
  { table: 'plans', column: 'product_id', refTable: 'products', refColumn: 'id' },
  { table: 'plan_items', column: 'plan_id', refTable: 'plans', refColumn: 'id' },
  { table: 'campaigns', column: 'product_id', refTable: 'products', refColumn: 'id' },
  { table: 'audits', column: 'product_id', refTable: 'products', refColumn: 'id' },
  { table: 'audit_findings', column: 'audit_id', refTable: 'audits', refColumn: 'id' },
  { table: 'prompt_sets', column: 'product_id', refTable: 'products', refColumn: 'id' },
  { table: 'prompts', column: 'prompt_set_id', refTable: 'prompt_sets', refColumn: 'id' },
  { table: 'links', column: 'product_id', refTable: 'products', refColumn: 'id' },
  { table: 'link_clicks', column: 'link_id', refTable: 'links', refColumn: 'id' },
  { table: 'drafts', column: 'product_id', refTable: 'products', refColumn: 'id' },
  { table: 'draft_versions', column: 'draft_id', refTable: 'drafts', refColumn: 'id' },
  { table: 'approvals', column: 'draft_id', refTable: 'drafts', refColumn: 'id' },
  { table: 'placements', column: 'product_id', refTable: 'products', refColumn: 'id' },
  { table: 'lead_people', column: 'lead_id', refTable: 'leads', refColumn: 'id' },
  { table: 'lead_facts', column: 'lead_id', refTable: 'leads', refColumn: 'id' },
  { table: 'lead_events', column: 'lead_id', refTable: 'leads', refColumn: 'id' },
  { table: 'sequence_steps', column: 'sequence_id', refTable: 'sequences', refColumn: 'id' },
  { table: 'sequence_enrollments', column: 'sequence_id', refTable: 'sequences', refColumn: 'id' },
  { table: 'sequence_enrollments', column: 'lead_id', refTable: 'leads', refColumn: 'id' },
  { table: 'sequence_messages', column: 'enrollment_id', refTable: 'sequence_enrollments', refColumn: 'id' },
  { table: 'run_steps', column: 'run_id', refTable: 'runs', refColumn: 'id' },
  { table: 'model_calls', column: 'run_id', refTable: 'runs', refColumn: 'id' },
];

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readCString(buf: Buffer, start: number, end: number): string {
  const zero = buf.indexOf(0, start);
  const stop = zero !== -1 && zero < end ? zero : end;
  return buf.subarray(start, stop).toString('utf8');
}

function parseTarOctal(buf: Buffer, start: number, end: number, label: string): number {
  const raw = readCString(buf, start, end).trim();
  if (raw === '') return 0;
  if (!/^[0-7]+$/.test(raw)) {
    throw new Error(`Org export archive has invalid octal ${label}`);
  }
  const value = Number.parseInt(raw, 8);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Org export archive has out-of-range ${label}`);
  }
  return value;
}

function verifyTarChecksum(header: Buffer): void {
  const expected = parseTarOctal(header, 148, 156, 'checksum');
  let sum = 0;
  for (let i = 0; i < 512; i += 1) {
    sum += i >= 148 && i < 156 ? 0x20 : (header[i] ?? 0);
  }
  if (sum !== expected) {
    throw new Error('Org export archive header checksum mismatch');
  }
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function validateArchiveEntryPath(rawName: string, targetRoot: string): string | null {
  if (rawName === '' || hasControlChar(rawName)) {
    throw new Error('Org export archive contains unsafe path');
  }
  if (rawName.startsWith('/') || rawName.includes('\\') || /^[A-Za-z]:/.test(rawName)) {
    throw new Error(`Org export archive contains unsafe path: ${rawName}`);
  }
  const parts = rawName.split('/');
  if (parts.includes('..')) {
    throw new Error(`Org export archive contains unsafe path: ${rawName}`);
  }
  const normalized = posix.normalize(rawName);
  if (normalized === '.' || normalized === './') return null;
  if (normalized.startsWith('/') || normalized === '..' || normalized.startsWith('../')) {
    throw new Error(`Org export archive contains unsafe path: ${rawName}`);
  }
  const rootPrefix = targetRoot.endsWith(sep) ? targetRoot : `${targetRoot}${sep}`;
  const dest = resolve(targetRoot, normalized);
  if (!dest.startsWith(rootPrefix)) {
    throw new Error(`Org export archive contains unsafe path: ${rawName}`);
  }
  return dest;
}

function parsePaxRecords(data: Buffer, isGlobal: boolean): string | undefined {
  // PAX record lengths are specified in octets (bytes), not UTF-16 code units.
  let offset = 0;
  let pathOverride: string | undefined;
  while (offset < data.length) {
    if (data[offset] === 0) break;
    const space = data.indexOf(0x20, offset);
    if (space === -1) throw new Error('Org export archive contains malformed PAX header');
    const lenText = data.subarray(offset, space).toString('ascii');
    if (!/^[0-9]+$/.test(lenText)) throw new Error('Org export archive contains malformed PAX record length');
    const len = Number.parseInt(lenText, 10);
    if (len <= space - offset + 1 || offset + len > data.length) {
      throw new Error('Org export archive contains truncated PAX record');
    }
    const record = data.subarray(space + 1, offset + len);
    if (record[record.length - 1] !== 0x0a) {
      throw new Error('Org export archive contains unterminated PAX record');
    }
    const eq = record.indexOf(0x3d);
    if (eq === -1) throw new Error('Org export archive contains malformed PAX key/value');
    const key = record.subarray(0, eq).toString('utf8');
    const value = record.subarray(eq + 1, record.length - 1).toString('utf8');
    if (key === 'linkpath' || key.startsWith('GNU.sparse')) {
      throw new Error('Org export archive contains non-regular file entries (symlink/hardlink/sparse)');
    }
    if (key === 'path') {
      if (isGlobal) throw new Error('Org export archive contains unsupported global PAX path override');
      pathOverride = value;
    }
    offset += len;
  }
  return pathOverride;
}

async function extractTarSafely(archivePath: string, targetDir: string): Promise<void> {
  const targetRoot = resolve(targetDir);
  const src = createReadStream(archivePath);
  const gunzip = createGunzip();
  src.once('error', (err) => gunzip.destroy(err));
  src.pipe(gunzip);

  const chunks: Buffer[] = [];
  let buffered = 0;
  let totalUncompressed = 0;
  let entries = 0;
  let pendingPath: string | undefined;
  let state: 'header' | 'payload' | 'pad' | 'done' = 'header';
  let need = 512;
  let zeroBlocks = 0;
  let currentFd: number | null = null;
  let currentSize = 0;
  let metaParts: Buffer[] = [];
  let metaKind: 'pax' | 'pax_global' | 'gnu_longname' | null = null;

  const peek = (size: number): Buffer => {
    const out = Buffer.allocUnsafe(size);
    let written = 0;
    while (written < size) {
      const head = chunks[0];
      if (head === undefined) break;
      const take = Math.min(head.length, size - written);
      head.copy(out, written, 0, take);
      written += take;
      if (take === head.length) chunks.shift();
      else chunks[0] = head.subarray(take);
    }
    buffered -= written;
    return out;
  };

  const closeCurrentFd = () => {
    if (currentFd !== null) {
      closeSync(currentFd);
      currentFd = null;
    }
  };

  try {
    for await (const rawChunk of gunzip) {
      const chunk = rawChunk as Buffer;
      totalUncompressed += chunk.length;
      if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
        throw new Error(
          `Org export archive exceeds maximum uncompressed size (${MAX_TOTAL_UNCOMPRESSED_BYTES} bytes)`,
        );
      }
      if (state === 'done') continue;
      chunks.push(chunk);
      buffered += chunk.length;

      while (state !== 'done') {
        if (state === 'header') {
          if (buffered < 512) break;
          const header = peek(512);
          if (header.every((byte) => byte === 0)) {
            zeroBlocks += 1;
            if (zeroBlocks >= 2) {
              state = 'done';
              break;
            }
            continue;
          }
          zeroBlocks = 0;
          verifyTarChecksum(header);
          const typeByte = header[156] ?? 0;
          const typeChar = typeByte === 0 ? '0' : String.fromCharCode(typeByte);
          const size = parseTarOctal(header, 124, 136, 'file size');
          if (size > MAX_FILE_BYTES) {
            throw new Error(`Org export archive entry exceeds maximum file size (${MAX_FILE_BYTES} bytes)`);
          }

          if (typeChar === 'x' || typeChar === 'g' || typeChar === 'L') {
            if (size > MAX_TAR_META_BYTES) {
              throw new Error('Org export archive metadata header exceeds size limit');
            }
            if (size === 0) {
              state = 'header';
              continue;
            }
            metaKind = typeChar === 'x' ? 'pax' : typeChar === 'g' ? 'pax_global' : 'gnu_longname';
            metaParts = [];
            currentSize = size;
            need = size;
            state = 'payload';
            continue;
          }

          if (typeChar !== '0' && typeChar !== '5') {
            throw new Error('Org export archive contains non-regular file entries (symlink/hardlink/device)');
          }

          entries += 1;
          if (entries > MAX_TAR_ENTRIES) {
            throw new Error(`Org export archive exceeds maximum entry count (${MAX_TAR_ENTRIES})`);
          }

          const magic = header.subarray(257, 263).toString('ascii');
          const baseName = readCString(header, 0, 100);
          const prefix = magic.startsWith('ustar') ? readCString(header, 345, 500) : '';
          const headerName = prefix !== '' ? `${prefix}/${baseName}` : baseName;
          const entryName = pendingPath ?? headerName;
          pendingPath = undefined;

          const dest = validateArchiveEntryPath(entryName, targetRoot);
          if (typeChar === '5') {
            if (size !== 0) throw new Error('Org export archive directory entry has non-zero size');
            if (dest !== null) mkdirSync(dest, { recursive: true, mode: 0o700 });
            need = 0;
            state = 'header';
            continue;
          }
          if (dest === null) {
            throw new Error('Org export archive contains invalid regular file entry name');
          }
          mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
          currentFd = openSync(dest, 'wx', 0o600);
          currentSize = size;
          need = size;
          if (need === 0) {
            closeCurrentFd();
            state = 'header';
          } else {
            state = 'payload';
          }
        } else if (state === 'payload') {
          if (buffered === 0) break;
          const take = Math.min(need, buffered);
          const data = peek(take);
          if (metaKind !== null) metaParts.push(data);
          else if (currentFd !== null) writeSync(currentFd, data);
          need -= take;
          if (need === 0) {
            const pad = (512 - (currentSize % 512)) % 512;
            if (metaKind !== null) {
              const metaBuf = Buffer.concat(metaParts);
              metaParts = [];
              if (metaKind === 'gnu_longname') {
                const endZero = metaBuf.indexOf(0);
                pendingPath = (endZero === -1 ? metaBuf : metaBuf.subarray(0, endZero)).toString('utf8');
              } else {
                const override = parsePaxRecords(metaBuf, metaKind === 'pax_global');
                if (override !== undefined) pendingPath = override;
              }
              metaKind = null;
            } else {
              closeCurrentFd();
            }
            need = pad;
            state = need === 0 ? 'header' : 'pad';
          }
        } else if (state === 'pad') {
          if (buffered < need) break;
          peek(need);
          need = 0;
          state = 'header';
        }
      }
    }

    if (state === 'payload' || state === 'pad' || buffered > 0 || pendingPath !== undefined) {
      throw new Error('Org export archive is truncated');
    }
  } finally {
    closeCurrentFd();
    src.destroy();
    gunzip.destroy();
  }
}

function readJsonFileSafely(filePath: string): unknown {
  const info = lstatSync(filePath);
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new Error(`Refusing non-regular or symlink file: ${filePath}`);
  }
  if (info.size > MAX_FILE_BYTES) {
    throw new Error(`JSON file exceeds maximum allowed size (${MAX_FILE_BYTES} bytes): ${filePath}`);
  }
  return JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
}

async function loadExportSource(inputPath: string): Promise<{
  readonly doc: OrgExportDocument;
  readonly manifest: OrgExportManifest | null;
  readonly cleanup: () => Promise<void>;
}> {
  const info = lstatSync(inputPath);
  if (info.isSymbolicLink()) {
    throw new Error(`Refusing symlink org export path: ${inputPath}`);
  }
  let dir: string | null = null;
  let cleanup = async () => {};

  if (info.isFile() && (inputPath.endsWith('.tar.gz') || inputPath.endsWith('.tgz'))) {
    const temp = await mkdtemp(join(tmpdir(), 'org-export-'));
    cleanup = () => rm(temp, { recursive: true, force: true });
    try {
      await extractTarSafely(inputPath, temp);
      dir = temp;
    } catch (error) {
      await cleanup();
      throw error;
    }
  } else if (info.isDirectory()) {
    dir = inputPath;
  } else if (info.isFile()) {
    return { doc: validateDocumentShape(readJsonFileSafely(inputPath)), manifest: null, cleanup };
  } else {
    throw new Error(`Unsupported org export path: ${inputPath}`);
  }

  try {
    const manifestPath = join(dir, 'manifest.json');
    const manifest = existsSync(manifestPath)
      ? validateManifestShape(readJsonFileSafely(manifestPath))
      : null;

    const exportJsonPath = join(dir, 'export.json');
    if (existsSync(exportJsonPath)) {
      return { doc: validateDocumentShape(readJsonFileSafely(exportJsonPath)), manifest, cleanup };
    }

    // Fallback directory layout: manifest.json plus <table>.json array files.
    const entries = await readdir(dir, { withFileTypes: true });
    const records: Record<string, Record<string, unknown>[]> = {};
    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        throw new Error(`Refusing symlink inside org export directory: ${entry.name}`);
      }
      if (!entry.isFile() || !entry.name.endsWith('.json') || entry.name === 'manifest.json') continue;
      const table = entry.name.slice(0, -'.json'.length);
      const rows = readJsonFileSafely(join(dir, entry.name));
      if (!Array.isArray(rows)) throw new Error(`Expected JSON array in ${entry.name}`);
      records[table] = rows as Record<string, unknown>[];
    }
    const orgId = manifest?.organization_id ?? '';
    return {
      doc: validateDocumentShape({
        exported_at: new Date(0).toISOString(),
        organization_id: orgId,
        records,
      }),
      manifest,
      cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

function validateManifestShape(raw: unknown): OrgExportManifest {
  if (!isPlainObject(raw)) throw new Error('Org export manifest.json is not a JSON object');
  return raw as OrgExportManifest;
}

function validateDocumentShape(raw: unknown): OrgExportDocument {
  if (!isPlainObject(raw)) throw new Error('Org export is not a JSON object');
  const orgId = raw.organization_id;
  if (typeof orgId !== 'string' || !uuidForm.test(orgId)) {
    throw new Error('Org export must name a single non-null organization_id UUID');
  }
  if (typeof raw.exported_at !== 'string' || Number.isNaN(Date.parse(raw.exported_at))) {
    throw new Error('Org export is missing a valid exported_at timestamp');
  }
  if (!isPlainObject(raw.records)) {
    throw new Error('Org export is missing a records object');
  }
  return raw as unknown as OrgExportDocument;
}

function checkManifestAndTenancy(doc: OrgExportDocument, manifest: OrgExportManifest | null): number {
  const orgId = doc.organization_id.toLowerCase();
  const tableNames = Object.keys(doc.records);
  if (tableNames.length === 0) throw new Error('Org export contains no tables');

  if (manifest?.organization_id !== undefined && manifest.organization_id.toLowerCase() !== orgId) {
    throw new Error(
      `Manifest organization_id (${manifest.organization_id}) does not match export organization_id (${doc.organization_id})`,
    );
  }
  const expectedCounts = manifest?.counts ?? manifest?.rows ?? manifest?.tables;
  if (expectedCounts !== undefined) {
    if (!isPlainObject(expectedCounts)) {
      throw new Error('Manifest table counts must be a JSON object');
    }
    const allKeys = new Set([...Object.keys(expectedCounts), ...tableNames]);
    for (const table of allKeys) {
      const expected = expectedCounts[table];
      const rows = doc.records[table];
      if (rows === undefined) {
        throw new Error(`Manifest lists table ${table} (${String(expected)} rows) missing from export`);
      }
      if (typeof expected !== 'number' || !Number.isInteger(expected) || expected < 0) {
        throw new Error(`Manifest count for table ${table} is missing or not a non-negative integer`);
      }
      if (rows.length !== expected) {
        throw new Error(
          `Manifest row count mismatch for ${table}: expected ${expected}, found ${rows.length}`,
        );
      }
    }
  }

  let totalRows = 0;
  for (const table of tableNames) {
    if (!safeIdent.test(table) || !allowedTables.has(table)) {
      throw new Error(`Org export contains disallowed or unknown table: ${table}`);
    }
    const rows = doc.records[table];
    if (!Array.isArray(rows)) throw new Error(`Export table ${table} is not an array`);
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (!isPlainObject(row)) throw new Error(`Export table ${table} row ${i} is not a JSON object`);
      if (!('org_id' in row)) {
        throw new Error(`Cross-tenant check failed in ${table} row ${i}: required org_id column is missing`);
      }
      const value = row.org_id;
      if (typeof value !== 'string' || value.toLowerCase() !== orgId) {
        throw new Error(
          `Cross-tenant leakage detected in ${table} row ${i}: org_id does not match ${doc.organization_id}`,
        );
      }
      if ('organization_id' in row) {
        const orgValue = row.organization_id;
        if (typeof orgValue !== 'string' || orgValue.toLowerCase() !== orgId) {
          throw new Error(
            `Cross-tenant leakage detected in ${table} row ${i}: organization_id does not match ${doc.organization_id}`,
          );
        }
      }
      totalRows += 1;
    }
  }
  return totalRows;
}

export async function checkOrgExport(options: {
  readonly exportPath: string;
  readonly databaseUrl: string;
}): Promise<OrgExportCheckResult> {
  const { exportPath, databaseUrl } = options;
  const loaded = await loadExportSource(exportPath);
  try {
    const { doc, manifest } = loaded;
    const totalRows = checkManifestAndTenancy(doc, manifest);
    const orgId = doc.organization_id.toLowerCase();
    const tableNames = Object.keys(doc.records).sort();
    const exportedSet = new Set(tableNames);
    const schema = 'org_restore_check';

    return await withClient(databaseUrl, async (client) => {
      await client.query('begin');
      try {
        await client.query(`drop schema if exists ${schema} cascade`);
        await client.query(`create schema ${schema}`);

        const migratedTables = new Set<string>();
        const { rows: existingPublic } = await client.query<{ tablename: string }>(
          `select tablename from pg_tables where schemaname = 'public' and tablename = any($1::text[])`,
          [tableNames],
        );
        for (const { tablename } of existingPublic) migratedTables.add(tablename);

        for (const table of tableNames) {
          const rows = doc.records[table] ?? [];
          const qTable = `${schema}.${client.escapeIdentifier(table)}`;
          await client.query(
            `create table ${qTable} (row_num integer primary key, org_id uuid not null, data jsonb not null)`,
          );

          // Check exported columns against the live schema when migrated.
          if (migratedTables.has(table)) {
            const { rows: colRows } = await client.query<{ column_name: string }>(
              `select column_name from information_schema.columns where table_schema = 'public' and table_name = $1`,
              [table],
            );
            const liveCols = new Set(colRows.map((col) => col.column_name));
            const requiresOrgId = liveCols.has('org_id');
            for (let i = 0; i < rows.length; i += 1) {
              const row = rows[i] ?? {};
              if (requiresOrgId && !('org_id' in row)) {
                throw new Error(
                  `Cross-tenant check failed in ${table} row ${i}: required org_id column is missing`,
                );
              }
              for (const col of Object.keys(row)) {
                if (!liveCols.has(col)) {
                  throw new Error(`Export table ${table} contains unknown column ${col}`);
                }
              }
            }
          }

          const batchSize = 250;
          for (let start = 0; start < rows.length; start += batchSize) {
            const slice = rows.slice(start, start + batchSize);
            const values: unknown[] = [];
            const tuples = slice.map((row, offset) => {
              const base = offset * 3;
              values.push(start + offset, orgId, JSON.stringify(row));
              return `($${base + 1}, $${base + 2}::uuid, $${base + 3}::jsonb)`;
            });
            await client.query(
              `insert into ${qTable} (row_num, org_id, data) values ${tuples.join(', ')}`,
              values,
            );
          }

          // Re-assert counts and single-organization ownership inside PostgreSQL against the row JSON payload.
          const { rows: stats } = await client.query<{
            total: string;
            wrong_col: string;
            wrong_json: string;
          }>(
            `select count(*)::text as total,
              count(*) filter (
                where not (data ? 'org_id') or lower(data->>'org_id') is distinct from $1
              )::text as wrong_col,
              count(*) filter (
                where (data ? 'org_id' and lower(data->>'org_id') is distinct from $1)
                   or (data ? 'organization_id' and lower(data->>'organization_id') is distinct from $1)
              )::text as wrong_json
            from ${qTable}`,
            [orgId],
          );
          const stat = stats[0];
          if (Number(stat?.total ?? -1) !== rows.length) {
            throw new Error(
              `Loaded row count mismatch in ${table}: expected ${rows.length}, got ${stat?.total}`,
            );
          }
          if (Number(stat?.wrong_col ?? 1) !== 0 || Number(stat?.wrong_json ?? 1) !== 0) {
            throw new Error(`Cross-tenant leakage detected by PostgreSQL check in table ${table}`);
          }
        }

        // Check relational key integrity across exported tables.
        let fkCount = 0;
        let fkSource: 'pg_constraint' | 'core_map' = 'core_map';
        if (migratedTables.size === tableNames.length) {
          fkSource = 'pg_constraint';
          const { rows: fks } = await client.query<{
            child_table: string;
            parent_table: string;
            child_cols: string[];
            parent_cols: string[];
            conname: string;
          }>(
            `select
              child.relname as child_table,
              parent.relname as parent_table,
              array_agg(ca.attname::text order by u.ord) as child_cols,
              array_agg(pa.attname::text order by u.ord) as parent_cols,
              c.conname
            from pg_constraint c
            join pg_class child on child.oid = c.conrelid
            join pg_namespace cn on cn.oid = child.relnamespace and cn.nspname = 'public'
            join pg_class parent on parent.oid = c.confrelid
            join pg_namespace pn on pn.oid = parent.relnamespace and pn.nspname = 'public'
            join unnest(c.conkey, c.confkey) with ordinality as u(ck, pk, ord) on true
            join pg_attribute ca on ca.attrelid = child.oid and ca.attnum = u.ck
            join pg_attribute pa on pa.attrelid = parent.oid and pa.attnum = u.pk
            where c.contype = 'f'
              and child.relname = any($1::text[])
              and parent.relname = any($1::text[])
            group by child.relname, parent.relname, c.conname`,
            [tableNames],
          );

          for (const fk of fks) {
            const childRows = doc.records[fk.child_table] ?? [];
            if (childRows.length === 0) continue;
            // Inspect all rows rather than row 0 so optional FKs omitted on row 0 cannot hide dangling rows.
            const anyChildHasAll = childRows.some((row) =>
              fk.child_cols.every((col) => row[col] !== undefined && row[col] !== null),
            );
            if (!anyChildHasAll) continue;
            const nonNullChecks = fk.child_cols
              .map((col) => `c.data->>${client.escapeLiteral(col)} is not null`)
              .join(' and ');
            const joinConds = fk.child_cols
              .map(
                (col, idx) =>
                  `p.data->>${client.escapeLiteral(fk.parent_cols[idx] ?? col)} = c.data->>${client.escapeLiteral(col)}`,
              )
              .join(' and ');
            const { rows: broken } = await client.query<{ bad: string }>(
              `select count(*)::text as bad
               from ${schema}.${client.escapeIdentifier(fk.child_table)} c
               where ${nonNullChecks}
                 and not exists (
                   select 1 from ${schema}.${client.escapeIdentifier(fk.parent_table)} p
                   where ${joinConds}
                 )`,
            );
            const bad = Number(broken[0]?.bad ?? 0);
            if (bad > 0) {
              throw new Error(
                `Foreign key violation on ${fk.child_table}(${fk.child_cols.join(',')}) -> ${fk.parent_table}(${fk.parent_cols.join(',')}): ${bad} dangling row(s)`,
              );
            }
            fkCount += 1;
          }
        } else {
          for (const fk of coreForeignKeys) {
            if (!exportedSet.has(fk.table) || !exportedSet.has(fk.refTable)) continue;
            const childRows = doc.records[fk.table] ?? [];
            if (childRows.length === 0) continue;
            const { rows: broken } = await client.query<{ bad: string }>(
              `select count(*)::text as bad
               from ${schema}.${client.escapeIdentifier(fk.table)} c
               where c.data->>$1 is not null
                 and not exists (
                   select 1 from ${schema}.${client.escapeIdentifier(fk.refTable)} p
                   where p.data->>$2 = c.data->>$1
                 )`,
              [fk.column, fk.refColumn],
            );
            const bad = Number(broken[0]?.bad ?? 0);
            if (bad > 0) {
              throw new Error(
                `Foreign key violation on ${fk.table}.${fk.column} -> ${fk.refTable}.${fk.refColumn}: ${bad} dangling row(s)`,
              );
            }
            fkCount += 1;
          }
        }

        await client.query('rollback');
        return {
          organization_id: doc.organization_id,
          tables: tableNames.length,
          rows: totalRows,
          foreign_keys_checked: fkCount,
          fk_source: fkSource,
        };
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      }
    });
  } finally {
    await loaded.cleanup();
  }
}
