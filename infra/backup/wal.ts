/**
 * Continuous WAL archiving and physical base backups for point-in-time recovery (chapter 25 sections 8 and 14).
 *
 * Completed WAL files in WAL_OUT_DIR are gzip-compressed, encrypted to a classic X25519 `age1...` recipient,
 * uploaded under `wal/`, verified against bucket metadata, and unlinked locally only after confirmed upload.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { mkdtemp, readdir, rm, stat, unlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { text as readStreamText } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { type Clock, systemClock } from '../../packages/api-contract/src/primitives/clock.ts';
import type { R2Credentials } from '../../services/api/src/files/r2.ts';
import { withClient } from '../../services/db/src/connection.ts';
import { connectionEnvironment } from './database.ts';
import type { Bucket } from './make.ts';
import {
  type BaseManifest,
  baseBackupName,
  baseFolder,
  baseManifestKey,
  baseObjectKey,
  isBaseBackupName,
  isWalName,
  readBaseManifest,
  readWalManifest,
  type WalManifest,
  walFolder,
  walManifestKey,
  walObjectKey,
} from './manifest.ts';

export const DEFAULT_WAL_OUT_DIR = '/var/lib/postgresql/wal_out';
export const DEFAULT_WAL_POLL_MS = 5_000;
export const DEFAULT_WAL_HEARTBEAT_FILE = '/tmp/wal-archiver.ok';
export const DEFAULT_WAL_HEALTH_MAX_AGE_SECONDS = 120;

interface S3 {
  readonly S3Client: new (options: object) => { send(command: object): Promise<Page>; destroy(): void };
  readonly ListObjectsV2Command: new (input: object) => object;
}
interface Page {
  readonly Contents?: readonly { readonly Key?: string }[];
  readonly IsTruncated?: boolean;
  readonly NextContinuationToken?: string;
}
const { S3Client, ListObjectsV2Command } = createRequire(
  new URL('../../services/api/package.json', import.meta.url),
)('@aws-sdk/client-s3') as S3;

export type LogFn = (
  level: 'info' | 'error',
  message: string,
  fields?: Readonly<Record<string, unknown>>,
) => void;

export function assertClassicAgePublicKey(publicKey: string): void {
  if (publicKey.startsWith('age1pq1')) {
    throw new Error(
      'BACKUP_PUBLIC_KEY is a post-quantum recipient (age1pq1...), which container age 1.2.1 cannot encrypt to. Generate a classic X25519 key with age-keygen -pq=false',
    );
  }
  if (!/^age1[0-9a-z]{58,}$/.test(publicKey)) {
    throw new Error('BACKUP_PUBLIC_KEY is no public key of age. It begins with age1');
  }
}

function ended(child: ReturnType<typeof spawn>, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    child.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' && name === 'pg_basebackup') {
        reject(
          new Error(
            'pg_basebackup is not installed in this environment. Rebuild the app image with pg_basebackup (infra/images/app/Dockerfile) or pipe: docker compose exec -T postgres pg_basebackup --username=postgres --format=tar --wal-method=fetch --checkpoint=fast --pgdata=- | backup base-make --from-stdin --start-wal <segment>',
          ),
        );
        return;
      }
      reject(new Error(`${name} did not start: ${error.message}`));
    });
    child.once('close', (code, signal) =>
      code === 0 ? resolve() : reject(new Error(`${name} ended with ${code ?? signal}`)),
    );
  });
}

function hashStreamCounter() {
  const hash = createHash('sha256');
  let size = 0;
  const stream = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk);
      size += chunk.length;
      done(null, chunk);
    },
  });
  return {
    stream,
    result: () => ({ sha256: hash.digest('hex'), size_bytes: size }),
  };
}

async function hashAsyncStream(
  stream: AsyncIterable<Uint8Array>,
): Promise<{ readonly sha256: string; readonly size_bytes: number }> {
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of stream) {
    hash.update(chunk);
    size += chunk.byteLength;
  }
  return { sha256: hash.digest('hex'), size_bytes: size };
}

async function sha256File(path: string): Promise<{ readonly sha256: string; readonly size_bytes: number }> {
  return hashAsyncStream(createReadStream(path));
}

async function resolveExistingLockedObject(
  bucket: Bucket,
  objectKey: string,
  localEncSize: number,
  existingSize: number,
): Promise<{ readonly sha256: string; readonly size_bytes: number }> {
  if (existingSize !== localEncSize) {
    throw new Error(
      `WAL object ${objectKey} already exists in bucket with size ${existingSize} (expected ${localEncSize}); refusing to overwrite locked object or write mismatched manifest`,
    );
  }
  const fetched = await bucket.get(objectKey);
  if (fetched === null) {
    throw new Error(`WAL object ${objectKey} disappeared while verifying existing locked object`);
  }
  const info = await hashAsyncStream(fetched.body);
  if (info.size_bytes !== localEncSize) {
    throw new Error(
      `WAL object ${objectKey} body size ${info.size_bytes} does not match expected ${localEncSize}`,
    );
  }
  return info;
}

async function compressAndEncrypt(
  input: NodeJS.ReadableStream,
  publicKey: string,
  outFile: string,
): Promise<{
  readonly raw_sha256: string;
  readonly raw_size_bytes: number;
  readonly sha256: string;
  readonly size_bytes: number;
}> {
  const raw = hashStreamCounter();
  const encrypted = hashStreamCounter();
  const sealing = spawn('age', ['--encrypt', '--recipient', publicKey], {
    env: { PATH: process.env.PATH },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const work = [
    ended(sealing, 'age'),
    pipeline(input, raw.stream, createGzip(), sealing.stdin),
    pipeline(sealing.stdout, encrypted.stream, createWriteStream(outFile, { mode: 0o600 })),
  ];
  try {
    await Promise.all(work);
  } catch (error) {
    sealing.kill();
    await Promise.allSettled(work);
    throw error;
  }
  const rawInfo = raw.result();
  const encInfo = encrypted.result();
  return {
    raw_sha256: rawInfo.sha256,
    raw_size_bytes: rawInfo.size_bytes,
    sha256: encInfo.sha256,
    size_bytes: encInfo.size_bytes,
  };
}

export function writeWalHeartbeat(path: string, now: Date): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${now.toISOString()}\n`, { mode: 0o644 });
  renameSync(tmp, path);
}

export function checkWalHealth(options: {
  readonly path?: string;
  readonly maxAgeSeconds?: number;
  readonly now: Date;
}): { readonly ok: boolean; readonly ageSeconds: number | null; readonly reason: string } {
  const path = options.path ?? DEFAULT_WAL_HEARTBEAT_FILE;
  const maxAgeSeconds = options.maxAgeSeconds ?? DEFAULT_WAL_HEALTH_MAX_AGE_SECONDS;
  const nowMs = options.now.getTime();
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8').trim();
  } catch {
    return { ok: false, ageSeconds: null, reason: `Heartbeat file missing: ${path}` };
  }
  const stampedMs = Date.parse(raw);
  if (Number.isNaN(stampedMs)) {
    return { ok: false, ageSeconds: null, reason: `Heartbeat file holds no ISO timestamp: ${path}` };
  }
  const ageSeconds = Math.max(0, Math.floor((nowMs - stampedMs) / 1000));
  if (stampedMs > nowMs + 60_000) {
    return { ok: false, ageSeconds, reason: `Heartbeat timestamp is in the future: ${raw}` };
  }
  if (nowMs - stampedMs >= maxAgeSeconds * 1000) {
    return {
      ok: false,
      ageSeconds,
      reason: `Heartbeat is stale (${ageSeconds}s old, limit ${maxAgeSeconds}s)`,
    };
  }
  return { ok: true, ageSeconds, reason: `Heartbeat ok (${ageSeconds}s old)` };
}

export interface WalArchiveOptions {
  readonly walOutDir: string;
  readonly publicKey: string;
  readonly bucket: Bucket;
  readonly release: string;
  readonly now: Date;
  readonly onLog?: LogFn;
}

export interface WalArchiveResult {
  readonly archived: readonly string[];
  readonly skipped: readonly string[];
}

export async function archiveWalOnce(options: WalArchiveOptions): Promise<WalArchiveResult> {
  const { walOutDir, publicKey, bucket, release, now, onLog } = options;
  assertClassicAgePublicKey(publicKey);
  const entries = await readdir(walOutDir, { withFileTypes: true });
  const candidates = entries
    .filter(
      (entry) =>
        entry.isFile() &&
        !entry.name.endsWith('.tmp') &&
        !entry.name.endsWith('.partial') &&
        isWalName(entry.name),
    )
    .map((entry) => entry.name)
    .sort();

  const archived: string[] = [];
  const skipped: string[] = [];
  if (candidates.length === 0) return { archived, skipped };

  const dir = await mkdtemp(join(tmpdir(), 'wal-'));
  try {
    for (const name of candidates) {
      const srcPath = join(walOutDir, name);
      const manifestKey = walManifestKey(name);
      const objectKey = walObjectKey(name);

      // Respect Object Lock: never overwrite an already archived segment.
      const existingManifestObj = await bucket.get(manifestKey);
      if (existingManifestObj !== null) {
        const existingManifest = readWalManifest(await readStreamText(existingManifestObj.body));
        const localRaw = await sha256File(srcPath);
        if (localRaw.sha256 !== existingManifest.raw_sha256) {
          throw new Error(
            `WAL segment ${name} already exists in bucket with a different raw checksum; refusing to overwrite or delete`,
          );
        }
        const existingData = await bucket.head(objectKey);
        if (existingData === null || existingData.size_bytes !== existingManifest.size_bytes) {
          throw new Error(
            `WAL segment ${name} manifest exists but object is missing or size differs; leaving local copy`,
          );
        }
        await unlink(srcPath);
        skipped.push(name);
        onLog?.('info', 'WAL segment already archived; removed verified duplicate', { name });
        continue;
      }

      const encPath = join(dir, `${name}.gz.age`);
      const sealed = await compressAndEncrypt(createReadStream(srcPath), publicKey, encPath);
      const localEncSize = (await stat(encPath)).size;
      if (localEncSize !== sealed.size_bytes) {
        throw new Error(
          `Local encrypted size ${localEncSize} does not match ${sealed.size_bytes} for ${name}`,
        );
      }
      let objectSha256 = sealed.sha256;
      let objectSize = sealed.size_bytes;

      // Avoid wedging on an Object Lock entry whose sidecar manifest failed on an earlier attempt.
      const existingObject = await bucket.head(objectKey);
      if (existingObject !== null) {
        const verified = await resolveExistingLockedObject(
          bucket,
          objectKey,
          localEncSize,
          existingObject.size_bytes,
        );
        objectSha256 = verified.sha256;
        objectSize = verified.size_bytes;
        onLog?.('info', 'WAL object already exists without manifest; reusing locked object', {
          name,
          size_bytes: objectSize,
          sha256: objectSha256,
        });
      } else {
        try {
          await bucket.put({
            key: objectKey,
            body: createReadStream(encPath),
            content_type: 'application/octet-stream',
          });
        } catch (putError) {
          const raced = await bucket.head(objectKey).catch(() => null);
          if (raced === null) throw putError;
          const verified = await resolveExistingLockedObject(
            bucket,
            objectKey,
            localEncSize,
            raced.size_bytes,
          );
          objectSha256 = verified.sha256;
          objectSize = verified.size_bytes;
          onLog?.('info', 'WAL object created concurrently without manifest; reusing locked object', {
            name,
            size_bytes: objectSize,
            sha256: objectSha256,
          });
        }
        const stored = await bucket.head(objectKey);
        if (stored?.size_bytes !== localEncSize || localEncSize !== objectSize) {
          throw new Error(
            `The bucket has ${stored?.size_bytes ?? 0} bytes of ${objectSize} for ${objectKey}`,
          );
        }
      }
      const manifest: WalManifest = {
        form: 1,
        name,
        sha256: objectSha256,
        size_bytes: objectSize,
        raw_sha256: sealed.raw_sha256,
        raw_size_bytes: sealed.raw_size_bytes,
        archived_at: now.toISOString(),
        release,
      };
      const manifestBytes = new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);
      await bucket.put({ key: manifestKey, body: manifestBytes, content_type: 'application/json' });
      const storedManifest = await bucket.head(manifestKey);
      if (storedManifest?.size_bytes !== manifestBytes.byteLength) {
        throw new Error(`WAL manifest upload verification failed for ${manifestKey}`);
      }
      await rm(encPath, { force: true });
      await unlink(srcPath);
      archived.push(name);
      onLog?.('info', 'Archived WAL segment', {
        name,
        size_bytes: objectSize,
        raw_size_bytes: sealed.raw_size_bytes,
        sha256: objectSha256,
      });
    }
    return { archived, skipped };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function walWatch(options: {
  readonly walOutDir: string;
  readonly publicKey: string;
  readonly bucket: Bucket;
  readonly release: string;
  readonly pollMs: number;
  readonly heartbeatPath: string;
  readonly clock: Clock;
  readonly signal: AbortSignal;
  readonly onLog?: LogFn;
}): Promise<void> {
  const { walOutDir, publicKey, bucket, release, pollMs, heartbeatPath, clock, signal, onLog } = options;
  assertClassicAgePublicKey(publicKey);
  if (!Number.isInteger(pollMs) || pollMs < 100) {
    throw new Error(`WAL_POLL_MS must be an integer >= 100, got ${pollMs}`);
  }
  const abortPromise = new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
  onLog?.('info', 'WAL archiver started', { wal_out_dir: walOutDir, poll_ms: pollMs });
  while (!signal.aborted) {
    try {
      await archiveWalOnce({
        walOutDir,
        publicKey,
        bucket,
        release,
        now: clock.now(),
        ...(onLog === undefined ? {} : { onLog }),
      });
      writeWalHeartbeat(heartbeatPath, clock.now());
    } catch (error) {
      onLog?.('error', error instanceof Error ? error.message : 'WAL archiving pass failed');
    }
    if (signal.aborted) break;
    await Promise.race([clock.wait(pollMs), abortPromise]);
  }
  onLog?.('info', 'WAL archiver stopped');
}

async function listPrefixKeys(
  at: { readonly account: string; readonly bucket: string; readonly credentials: R2Credentials },
  prefix: string,
): Promise<string[]> {
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${at.account}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: at.credentials,
  });
  try {
    const keys: string[] = [];
    let ContinuationToken: string | undefined;
    do {
      const page = await client.send(
        new ListObjectsV2Command({ Bucket: at.bucket, Prefix: prefix, ContinuationToken }),
      );
      for (const { Key } of page.Contents ?? []) {
        if (Key !== undefined) keys.push(Key.slice(prefix.length));
      }
      ContinuationToken = page.IsTruncated === true ? page.NextContinuationToken : undefined;
    } while (ContinuationToken !== undefined);
    return keys;
  } finally {
    client.destroy();
  }
}

interface ParsedWalName {
  readonly timeline: string;
  readonly logSeg: string;
  /** 0 = .history, 1 = 24-hex segment, 2 = .backup */
  readonly kind: number;
  readonly offset: string;
  readonly raw: string;
}

function parseWalName(name: string): ParsedWalName {
  if (name.endsWith('.history')) {
    return { timeline: name.slice(0, 8), logSeg: '', kind: 0, offset: '', raw: name };
  }
  if (name.endsWith('.backup')) {
    return {
      timeline: name.slice(0, 8),
      logSeg: name.slice(8, 24),
      kind: 2,
      offset: name.slice(25, 33),
      raw: name,
    };
  }
  return { timeline: name.slice(0, 8), logSeg: name.slice(8, 24), kind: 1, offset: '', raw: name };
}

function compareWalNames(a: string, b: string): number {
  const pa = parseWalName(a);
  const pb = parseWalName(b);
  if (pa.timeline !== pb.timeline) return pa.timeline < pb.timeline ? -1 : 1;
  if (pa.kind === 0 || pb.kind === 0) {
    if (pa.kind !== pb.kind) return pa.kind - pb.kind;
    return pa.raw < pb.raw ? -1 : pa.raw > pb.raw ? 1 : 0;
  }
  if (pa.logSeg !== pb.logSeg) return pa.logSeg < pb.logSeg ? -1 : 1;
  if (pa.kind !== pb.kind) return pa.kind - pb.kind;
  if (pa.offset !== pb.offset) return pa.offset < pb.offset ? -1 : 1;
  return pa.raw < pb.raw ? -1 : pa.raw > pb.raw ? 1 : 0;
}

export async function listWalSegments(
  at: { readonly account: string; readonly bucket: string; readonly credentials: R2Credentials },
  fromSegment?: string,
): Promise<string[]> {
  if (fromSegment !== undefined && !isWalName(fromSegment)) {
    throw new Error(`Not a valid WAL segment name for --from: ${fromSegment}`);
  }
  const keys = await listPrefixKeys(at, walFolder);
  const has = new Set(keys);
  const all = keys
    .filter((key) => key.endsWith('.gz.age'))
    .map((key) => key.slice(0, -'.gz.age'.length))
    .filter((name) => isWalName(name) && has.has(`${name}.json`))
    .sort(compareWalNames);
  if (fromSegment === undefined) return all;
  const isHex24 = /^[0-9A-F]{24}$/.test(fromSegment);
  return all.filter((name) => {
    if (name.endsWith('.history')) return true;
    if (isHex24 && /^[0-9A-F]{24}(?:\.[0-9A-F]{8}\.backup)?$/.test(name)) {
      return name.slice(0, 24) >= fromSegment;
    }
    return compareWalNames(name, fromSegment) >= 0;
  });
}

export async function listBaseBackups(at: {
  readonly account: string;
  readonly bucket: string;
  readonly credentials: R2Credentials;
}): Promise<string[]> {
  const keys = await listPrefixKeys(at, baseFolder);
  const has = new Set(keys);
  return keys
    .filter((key) => isBaseBackupName(key) && has.has(key.replace(/\.tar\.gz\.age$/, '.manifest.json')))
    .sort()
    .reverse();
}

export async function resolveBaseBackup(options: {
  readonly target: string | undefined;
  readonly list: () => Promise<readonly string[]>;
  readonly readManifestText: (name: string) => Promise<string | null>;
}): Promise<{ readonly name: string; readonly manifest: BaseManifest }> {
  const { target, list, readManifestText } = options;
  if (target === undefined || target === 'newest') {
    const [newest] = await list();
    if (newest === undefined) throw new Error('There is no base backup in the bucket');
    const raw = await readManifestText(newest);
    if (raw === null) throw new Error(`There is no manifest for base backup ${newest}`);
    return { name: newest, manifest: readBaseManifest(raw) };
  }
  if (target.startsWith('before:')) {
    const iso = target.slice('before:'.length);
    const targetMs = Date.parse(iso);
    if (Number.isNaN(targetMs)) throw new Error(`Invalid ISO timestamp in before:<iso>: ${iso}`);
    const candidates = await list();
    for (const candidate of candidates) {
      const raw = await readManifestText(candidate);
      if (raw === null) continue;
      const manifest = readBaseManifest(raw);
      if (Date.parse(manifest.made_at) <= targetMs) {
        return { name: candidate, manifest };
      }
    }
    throw new Error(`No base backup found at or before ${iso}`);
  }
  if (!isBaseBackupName(target)) throw new Error(`Not the name of a base backup: ${target}`);
  const raw = await readManifestText(target);
  if (raw === null) throw new Error(`There is no base backup ${target}`);
  return { name: target, manifest: readBaseManifest(raw) };
}

export async function makeBaseBackup(options: {
  readonly publicKey: string;
  readonly bucket: Bucket;
  readonly release: string;
  readonly now: Date;
  readonly clock?: Pick<Clock, 'now'>;
  readonly databaseUrl?: string;
  readonly basebackupSource?: string;
  readonly pgBasebackupBin?: string;
  readonly fromStdin?: boolean;
  readonly startWal?: string;
  readonly pgVersion?: string;
  readonly stdin?: NodeJS.ReadableStream;
  readonly onLog?: LogFn;
}): Promise<BaseManifest> {
  const {
    publicKey,
    bucket,
    release,
    now,
    clock = systemClock,
    databaseUrl,
    basebackupSource,
    pgBasebackupBin = 'pg_basebackup',
    fromStdin = false,
    stdin = process.stdin,
    onLog,
  } = options;
  assertClassicAgePublicKey(publicKey);

  let startWal = options.startWal ?? '';
  let pgVersion = options.pgVersion ?? '';
  if (startWal !== '' && !/^[0-9A-F]{24}$/.test(startWal)) {
    throw new Error(`Not a valid start WAL segment name: ${startWal}`);
  }

  const queryUrl = basebackupSource ?? databaseUrl;
  if (fromStdin) {
    if (startWal === '') {
      const warning =
        'base-make --from-stdin called without --start-wal; leaving start_wal empty so PITR fetches all WAL segments (capture pg_walfile_name(pg_current_wal_lsn()) before pg_basebackup and pass --start-wal)';
      if (onLog !== undefined) onLog('error', warning);
      else process.stderr.write(`WARNING: ${warning}\n`);
    }
    if (pgVersion === '' && queryUrl !== undefined) {
      const info = await withClient(queryUrl, async (client) => {
        const { rows } = await client.query<{ pg_version: string }>(
          `select current_setting('server_version') as pg_version`,
        );
        return rows[0];
      });
      pgVersion = info?.pg_version ?? '';
    }
  } else if ((startWal === '' || pgVersion === '') && queryUrl !== undefined) {
    const info = await withClient(queryUrl, async (client) => {
      const { rows } = await client.query<{ pg_version: string; start_wal: string }>(
        `select current_setting('server_version') as pg_version, pg_walfile_name(pg_current_wal_lsn()) as start_wal`,
      );
      return rows[0];
    });
    if (pgVersion === '') pgVersion = info?.pg_version ?? '';
    if (startWal === '') startWal = info?.start_wal ?? '';
  }

  const name = baseBackupName(now, release);
  const dir = await mkdtemp(join(tmpdir(), 'base-'));
  const file = join(dir, name);
  try {
    let sealed: { readonly sha256: string; readonly size_bytes: number };
    if (fromStdin) {
      const result = await compressAndEncrypt(stdin, publicKey, file);
      sealed = { sha256: result.sha256, size_bytes: result.size_bytes };
    } else {
      const source = basebackupSource ?? databaseUrl;
      if (source === undefined) {
        throw new Error('Set WAL_BASEBACKUP_SOURCE, DATABASE_URL_FILE, or use --from-stdin');
      }
      const backupProc = spawn(
        pgBasebackupBin,
        ['--format=tar', '--wal-method=fetch', '--checkpoint=fast', '--pgdata=-'],
        { env: connectionEnvironment(source), stdio: ['ignore', 'pipe', 'inherit'] },
      );
      const waitBackup = ended(backupProc, 'pg_basebackup');
      try {
        const result = await compressAndEncrypt(backupProc.stdout, publicKey, file);
        await waitBackup;
        sealed = { sha256: result.sha256, size_bytes: result.size_bytes };
      } catch (error) {
        backupProc.kill();
        await waitBackup.catch(() => {});
        throw error;
      }
    }
    // Record made_at after backup completion so before:<iso> never picks a backup that finished after <iso>.
    const finishedAt = clock.now();

    const objectKey = baseObjectKey(name);
    const manifestKey = baseManifestKey(name);
    await bucket.put({
      key: objectKey,
      body: createReadStream(file),
      content_type: 'application/octet-stream',
    });
    const stored = await bucket.head(objectKey);
    const localSize = (await stat(file)).size;
    if (stored?.size_bytes !== localSize || localSize !== sealed.size_bytes) {
      throw new Error(`The bucket has ${stored?.size_bytes ?? 0} bytes of ${sealed.size_bytes}`);
    }
    const manifest: BaseManifest = {
      form: 1,
      name,
      made_at: finishedAt.toISOString(),
      sha256: sealed.sha256,
      size_bytes: sealed.size_bytes,
      release,
      start_wal: startWal,
      pg_version: pgVersion,
    };
    const text = new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);
    await bucket.put({ key: manifestKey, body: text, content_type: 'application/json' });
    const storedManifest = await bucket.head(manifestKey);
    if (storedManifest?.size_bytes !== text.byteLength) {
      throw new Error(`Base backup manifest upload verification failed for ${manifestKey}`);
    }
    return manifest;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
