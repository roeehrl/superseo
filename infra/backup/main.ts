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
import { folder, isBackupName, logHashKey, manifestKey, readManifest } from './manifest.ts';
import { reconcile } from './reconcile.ts';

class Wrong extends Error {}

const release = process.env.RELEASE ?? 'development';
/** One line of JSON for the journal of the server, as every program writes it (section 10). */
function log(level: 'info' | 'error', message: string, fields: Readonly<Record<string, unknown>> = {}): void {
  const line = {
    time: systemClock.now().toISOString(),
    level,
    program: 'backup',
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
  if (publicKey.startsWith('age1pq1')) {
    throw new Wrong(
      'BACKUP_PUBLIC_KEY is a post-quantum recipient (age1pq1...), which container age 1.2.1 cannot encrypt to. Generate a classic X25519 key with age-keygen -pq=false',
    );
  }
  if (!/^age1[0-9a-z]{58,}$/.test(publicKey)) {
    throw new Wrong('BACKUP_PUBLIC_KEY is no public key of age. It begins with age1');
  }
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

const commands: Record<string, (argument: string | undefined) => Promise<void>> = {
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
};

const [command = 'make', argument] = process.argv.slice(2);
const run = Object.hasOwn(commands, command) ? commands[command] : undefined;
try {
  if (run === undefined) throw new Wrong(`backup ${Object.keys(commands).slice(1).join(' | ')}`);
  await run(argument);
} catch (error) {
  log('error', error instanceof Error ? error.message : 'It failed');
  process.exitCode = 1;
}
