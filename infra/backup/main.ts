/**
 * The command `backup` of the image superseo/app (chapter 25 section 8), and what restore-drill.sh and restore.sh ask
 * of the same image.
 *
 *   backup                       makes tonight's backup, and reports it to the outside checker
 *   backup --before <migration>  the same under another name, before a migration that drops or rewrites data
 *   backup list                  the backups that are there, the newest first
 *   backup manifest <name>       the manifest of one, or of the `newest`
 *   backup fetch <name>          the encrypted file of one, on standard output
 *   backup log-hash <moment>     the hashes of the logs of the newest day that was over by then, or null
 *   backup lock-check           tries to overwrite and to delete in the bucket with the server's own key, and is content
 *                                when the bucket refuses both
 *   backup load                  a decrypted dump from standard input, restored into a side database and swapped in
 *   backup drop-old <name>       removes a previous database kept by `backup load`
 *   backup check <folder>        checks a restored database with manifest.json, log-hash.json and the master key in
 *                                the file MASTER_KEY_FILE
 *   backup check-key             checks that the master key in MASTER_KEY_FILE opens the secrets in the database
 *   backup reconcile             queues restore.reconcile and waits for it
 *   backup wal-watch             continuously archives completed WAL files from WAL_OUT_DIR to wal/
 *   backup wal-once              archives all completed WAL files currently in WAL_OUT_DIR once
 *   backup wal-health            checks freshness of /tmp/wal-archiver.ok (or WAL_HEARTBEAT_FILE)
 *   backup wal-list [--from s]   lists archived WAL segment names in sorted order
 *   backup wal-fetch <name>      writes wal/<name>.gz.age to standard output
 *   backup wal-manifest <name>   prints wal/<name>.json
 *   backup base-make [flags]     runs pg_basebackup (or --from-stdin) and uploads base/<name>.tar.gz.age + manifest
 *   backup base-list             lists physical base backups, newest first
 *   backup base-manifest <ref>   prints manifest for <name>, newest, or before:<ISO-UTC>
 *   backup base-fetch <name>     writes base/<name> to standard output
 *   backup check-org-export <p>  validates and loads a single-org export into DATABASE_URL scratch schema
 *
 * No secret is an argument. An error names the place and never a value.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import { systemClock } from '../../packages/api-contract/src/primitives/clock.ts';
import { createR2Store, parseR2Key } from '../../services/api/src/files/r2.ts';
import { databaseUrl } from '../../services/db/src/connection.ts';
import { createHeartbeatChecker } from '../../services/worker/src/health/heartbeat.ts';
import { checkMasterKey, checkRestored, type LogHashes } from './check.ts';
import { listBackups } from './list.ts';
import { dropOldDatabase, load } from './load.ts';
import { makeBackup } from './make.ts';
import {
  baseManifestKey,
  baseObjectKey,
  folder,
  isBackupName,
  isBaseBackupName,
  isWalName,
  logHashKey,
  manifestKey,
  readManifest,
  readWalManifest,
  walManifestKey,
  walObjectKey,
} from './manifest.ts';
import { checkOrgExport } from './org-restore.ts';
import { reconcile } from './reconcile.ts';
import {
  archiveWalOnce,
  assertClassicAgePublicKey,
  checkWalHealth,
  DEFAULT_WAL_HEALTH_MAX_AGE_SECONDS,
  DEFAULT_WAL_HEARTBEAT_FILE,
  DEFAULT_WAL_OUT_DIR,
  DEFAULT_WAL_POLL_MS,
  listBaseBackups,
  listWalSegments,
  makeBaseBackup,
  resolveBaseBackup,
  walWatch,
  writeWalHeartbeat,
} from './wal.ts';

class Wrong extends Error {}

const logLevels = ['debug', 'info', 'warn', 'error'] as const;
type LogLevel = (typeof logLevels)[number];
const logRank: Readonly<Record<LogLevel, number>> = { debug: 10, info: 20, warn: 30, error: 40 };

function parseLogLevel(raw: string | undefined): LogLevel {
  if (raw === undefined || raw === '') return 'info';
  const normalized = raw.trim().toLowerCase();
  if ((logLevels as readonly string[]).includes(normalized)) return normalized as LogLevel;
  throw new Wrong(`LOG_LEVEL must be one of ${logLevels.join(', ')}`);
}

function parsePositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0 || String(parsed) !== raw.trim()) {
    throw new Wrong(`${name} must be a positive integer`);
  }
  return parsed;
}

function readStartupEnv(): {
  readonly release: string;
  readonly logLevel: LogLevel;
  readonly walPollMs: number;
  readonly walHealthMaxAgeSeconds: number;
} {
  return {
    release: process.env.RELEASE || 'development',
    logLevel: parseLogLevel(process.env.LOG_LEVEL),
    walPollMs: parsePositiveInt('WAL_POLL_MS', DEFAULT_WAL_POLL_MS),
    walHealthMaxAgeSeconds: parsePositiveInt(
      'WAL_HEALTH_MAX_AGE_SECONDS',
      DEFAULT_WAL_HEALTH_MAX_AGE_SECONDS,
    ),
  };
}

let activeLogLevel: LogLevel = 'info';
let release = process.env.RELEASE || 'development';
/** One line of JSON for the journal of the server, as every program writes it (section 10). */
function log(level: LogLevel, message: string, fields: Readonly<Record<string, unknown>> = {}): void {
  if (logRank[level] < logRank[activeLogLevel]) return;
  const line = {
    at: systemClock.now().toISOString(),
    level,
    service: 'backup',
    release,
    ...fields,
    message,
  };
  process.stderr.write(`${JSON.stringify(line)}\n`);
}
const print = (line: string) => process.stdout.write(`${line}\n`);

function variable(name: string): string {
  const value = process.env[name];
  if (!value) throw new Wrong(`${name} is missing`);
  return value;
}
const file = (name: string): string => readFileSync(variable(name), 'utf8').trim();

const place = () => ({ account: variable('R2_ACCOUNT'), bucket: variable('R2_BUCKET_BACKUPS') });
const credentials = () => parseR2Key(file('R2_KEY_FILE'));
const store = () => createR2Store({ ...place(), credentials, clock: systemClock });

async function read(key: string): Promise<string | null> {
  const found = await store().get(key);
  return found === null ? null : text(found.body);
}

async function named(name: string | undefined): Promise<string> {
  if (name === undefined || name === 'newest') {
    const [newest] = await listBackups({ ...place(), credentials: credentials() });
    if (newest === undefined) throw new Wrong('There is no backup in the bucket');
    return newest;
  }
  if (!isBackupName(name)) throw new Wrong(`Not the name of a backup: ${name}`);
  return name;
}

async function make(why: string): Promise<void> {
  const publicKey = variable('BACKUP_PUBLIC_KEY');
  // The check is that of age itself, but a secret key put here by mistake would be shown in a list of programs.
  assertClassicAgePublicKey(publicKey);
  const now = systemClock.now();
  const made = await makeBackup({
    databaseUrl: databaseUrl(),
    publicKey,
    bucket: store(),
    release,
    why,
    now,
  });
  const { name, size_bytes, sha256, migration } = made;
  const ms = systemClock.now().getTime() - now.getTime();
  log('info', 'A backup is in the bucket', { name, size_bytes, sha256, migration, ms });
  print(name);
  const checker = why === 'nightly' && process.env.HEARTBEAT_URL_FILE ? file('HEARTBEAT_URL_FILE') : '';
  if (checker !== '') {
    // The backup is there. A checker that does not answer pages by itself, by the silence.
    await createHeartbeatChecker(checker, fetch)
      .beat()
      .catch((error: Error) => log('error', error.message));
  }
}

/** Of the newest day that was over when a backup was made. A week back at most: then the job stands still. */
async function logHashes(madeAt: string | undefined): Promise<LogHashes | null> {
  const made = Date.parse(madeAt ?? '');
  if (Number.isNaN(made)) throw new Wrong('Give the moment of the backup, made_at of its manifest');
  for (let ago = 1; ago <= 7; ago += 1) {
    const day = new Date(made - ago * 86_400_000).toISOString().slice(0, 10);
    const found = await read(logHashKey(day));
    if (found !== null) return JSON.parse(found) as LogHashes;
  }
  return null;
}

/** Whoever takes the server over has its key. The lock of the bucket is what keeps the backups from them. */
async function lockCheck(): Promise<void> {
  const probe = `${folder}lock-probe-${systemClock.now().getTime()}.txt`;
  const write = (words: string) =>
    store().put({ key: probe, body: new TextEncoder().encode(words), content_type: 'text/plain' });
  await write('first');
  for (const [what, attempt] of [
    ['overwrite', () => write('second')],
    ['delete', () => store().remove(probe)],
  ] as const) {
    const refused = await attempt().then(
      () => false,
      () => true,
    );
    // A store may answer well to a deletion that it did not make.
    if (!refused && (await read(probe)) !== 'first') {
      throw new Wrong(`The bucket let the server ${what} a backup. Set its lock: infra/backup/bucket.sh`);
    }
  }
  print('The bucket refuses to overwrite and to delete a backup');
}

function requireWalName(name: string | undefined): string {
  if (name === undefined || !isWalName(name)) {
    throw new Wrong(`Not the name of a WAL segment: ${name ?? '(none)'}`);
  }
  return name;
}

function optionalDbUrl(): string | undefined {
  if (process.env.DATABASE_URL_FILE || process.env.DATABASE_URL) return databaseUrl();
  return undefined;
}

type Handler = (argument: string | undefined, rest: readonly string[]) => Promise<void>;

const commands: Record<string, Handler> = {
  make: () => make('nightly'),
  '--before': (migration) => make(`before-${migration ?? ''}`),
  async list() {
    for (const name of await listBackups({ ...place(), credentials: credentials() })) print(name);
  },
  async manifest(name) {
    const found = await read(manifestKey(await named(name)));
    if (found === null) throw new Wrong(`There is no backup ${name}`);
    print(JSON.stringify(readManifest(found)));
  },
  async fetch(name) {
    const found = await store().get(folder + (await named(name)));
    if (found === null) throw new Wrong(`There is no backup ${name}`);
    await pipeline(found.body, process.stdout);
  },
  async 'log-hash'(madeAt) {
    print(JSON.stringify(await logHashes(madeAt)));
  },
  'lock-check': lockCheck,
  load: () => load(databaseUrl(), { now: systemClock.now(), print }),
  'drop-old': async (name) => {
    await dropOldDatabase(databaseUrl(), name);
    print(`Removed ${name}`);
  },
  async check(folderOf) {
    if (folderOf === undefined) throw new Wrong('Give the folder of manifest.json');
    const steps = await checkRestored(databaseUrl(), {
      manifest: readManifest(readFileSync(join(folderOf, 'manifest.json'), 'utf8')),
      hashes: JSON.parse(readFileSync(join(folderOf, 'log-hash.json'), 'utf8')) as LogHashes | null,
      masterKey: file('MASTER_KEY_FILE'),
    });
    for (const { step, passed, found } of steps) {
      print(`${passed === null ? 'nothing yet' : passed ? 'pass' : 'FAIL'}  ${step}: ${found}`);
    }
    if (steps.some(({ passed }) => passed === false)) process.exitCode = 1;
  },
  async 'check-key'() {
    const { step, passed, found } = await checkMasterKey(databaseUrl(), file('MASTER_KEY_FILE'));
    print(`${passed === null ? 'nothing yet' : passed ? 'pass' : 'FAIL'}  ${step}: ${found}`);
    if (passed === false) process.exitCode = 1;
  },
  reconcile: () => reconcile(databaseUrl(), systemClock, print),
  async 'wal-watch'() {
    const publicKey = variable('BACKUP_PUBLIC_KEY');
    assertClassicAgePublicKey(publicKey);
    const controller = new AbortController();
    const stop = () => controller.abort();
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    try {
      await walWatch({
        walOutDir: process.env.WAL_OUT_DIR || DEFAULT_WAL_OUT_DIR,
        publicKey,
        bucket: store(),
        release,
        pollMs: parsePositiveInt('WAL_POLL_MS', DEFAULT_WAL_POLL_MS),
        heartbeatPath: process.env.WAL_HEARTBEAT_FILE || DEFAULT_WAL_HEARTBEAT_FILE,
        clock: systemClock,
        signal: controller.signal,
        onLog: log,
      });
    } finally {
      process.off('SIGTERM', stop);
      process.off('SIGINT', stop);
    }
  },
  async 'wal-once'() {
    const publicKey = variable('BACKUP_PUBLIC_KEY');
    assertClassicAgePublicKey(publicKey);
    const now = systemClock.now();
    const result = await archiveWalOnce({
      walOutDir: process.env.WAL_OUT_DIR || DEFAULT_WAL_OUT_DIR,
      publicKey,
      bucket: store(),
      release,
      now,
      onLog: log,
    });
    writeWalHeartbeat(process.env.WAL_HEARTBEAT_FILE || DEFAULT_WAL_HEARTBEAT_FILE, now);
    print(JSON.stringify(result));
  },
  async 'wal-health'() {
    const health = checkWalHealth({
      path: process.env.WAL_HEARTBEAT_FILE || DEFAULT_WAL_HEARTBEAT_FILE,
      maxAgeSeconds: parsePositiveInt('WAL_HEALTH_MAX_AGE_SECONDS', DEFAULT_WAL_HEALTH_MAX_AGE_SECONDS),
      now: systemClock.now(),
    });
    if (!health.ok) throw new Wrong(health.reason);
    print(health.reason);
  },
  async 'wal-list'(argument, rest) {
    const tokens = [argument, ...rest].filter((item): item is string => item !== undefined);
    let fromSegment: string | undefined;
    for (let i = 0; i < tokens.length; i += 1) {
      if (tokens[i] === '--from') {
        fromSegment = tokens[i + 1];
        if (fromSegment === undefined) throw new Wrong('--from requires a WAL segment name');
        i += 1;
      } else {
        throw new Wrong(`Unknown argument for wal-list: ${tokens[i]}`);
      }
    }
    for (const name of await listWalSegments({ ...place(), credentials: credentials() }, fromSegment)) {
      print(name);
    }
  },
  async 'wal-fetch'(name) {
    const valid = requireWalName(name);
    const found = await store().get(walObjectKey(valid));
    if (found === null) throw new Wrong(`There is no WAL segment ${valid}`);
    await pipeline(found.body, process.stdout);
  },
  async 'wal-manifest'(name) {
    const valid = requireWalName(name);
    const found = await read(walManifestKey(valid));
    if (found === null) throw new Wrong(`There is no WAL manifest for ${valid}`);
    print(JSON.stringify(readWalManifest(found)));
  },
  async 'base-make'(argument, rest) {
    const publicKey = variable('BACKUP_PUBLIC_KEY');
    assertClassicAgePublicKey(publicKey);
    const tokens = [argument, ...rest].filter((item): item is string => item !== undefined);
    let fromStdin = false;
    let startWal: string | undefined;
    let pgVersion: string | undefined;
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (token === '--from-stdin') fromStdin = true;
      else if (token === '--start-wal') {
        startWal = tokens[i + 1];
        if (startWal === undefined) throw new Wrong('--start-wal requires a WAL segment name');
        i += 1;
      } else if (token === '--pg-version') {
        pgVersion = tokens[i + 1];
        if (pgVersion === undefined) throw new Wrong('--pg-version requires a version string');
        i += 1;
      } else {
        throw new Wrong(`Unknown argument for base-make: ${token}`);
      }
    }
    const dbUrl = optionalDbUrl();
    const basebackupSource = process.env.WAL_BASEBACKUP_SOURCE || undefined;
    const made = await makeBaseBackup({
      publicKey,
      bucket: store(),
      release,
      now: systemClock.now(),
      fromStdin,
      ...(dbUrl === undefined ? {} : { databaseUrl: dbUrl }),
      ...(basebackupSource === undefined ? {} : { basebackupSource }),
      ...(process.env.PG_BASEBACKUP_BIN ? { pgBasebackupBin: process.env.PG_BASEBACKUP_BIN } : {}),
      ...(startWal === undefined ? {} : { startWal }),
      ...(pgVersion === undefined ? {} : { pgVersion }),
    });
    log('info', 'A base backup is in the bucket', {
      name: made.name,
      size_bytes: made.size_bytes,
      sha256: made.sha256,
      start_wal: made.start_wal,
    });
    print(made.name);
  },
  async 'base-list'() {
    for (const name of await listBaseBackups({ ...place(), credentials: credentials() })) print(name);
  },
  async 'base-manifest'(target) {
    const resolved = await resolveBaseBackup({
      target,
      list: () => listBaseBackups({ ...place(), credentials: credentials() }),
      readManifestText: (name) => read(baseManifestKey(name)),
    });
    print(JSON.stringify(resolved.manifest));
  },
  async 'base-fetch'(name) {
    if (name === undefined || !isBaseBackupName(name)) {
      throw new Wrong(`Not the name of a base backup: ${name ?? '(none)'}`);
    }
    const found = await store().get(baseObjectKey(name));
    if (found === null) throw new Wrong(`There is no base backup ${name}`);
    await pipeline(found.body, process.stdout);
  },
  async 'check-org-export'(exportPath) {
    if (exportPath === undefined) throw new Wrong('Give the path to an org export file or folder');
    const result = await checkOrgExport({ exportPath, databaseUrl: databaseUrl() });
    print(
      `pass  org-export: org=${result.organization_id} tables=${result.tables} rows=${result.rows} fks=${result.foreign_keys_checked} (${result.fk_source})`,
    );
  },
};

const [command = 'make', argument, ...rest] = process.argv.slice(2);
const run = Object.hasOwn(commands, command) ? commands[command] : undefined;
try {
  const startup = readStartupEnv();
  release = startup.release;
  activeLogLevel = startup.logLevel;
  if (run === undefined) throw new Wrong(`backup ${Object.keys(commands).slice(1).join(' | ')}`);
  await run(argument, rest);
} catch (error) {
  log('error', error instanceof Error ? error.message : 'It failed');
  process.exitCode = 1;
}
