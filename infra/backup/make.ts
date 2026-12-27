/**
 * Makes one backup (chapter 25 section 8): a dump as `superseo_backup`, compressed by pg_dump, encrypted by age to a
 * key whose private half is not here, and put into the bucket with its manifest. Nothing that can be read is written
 * to a disk on the way.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { createR2Store } from '../../services/api/src/files/r2.ts';
import { withClient } from '../../services/db/src/connection.ts';
import { connectionEnvironment, type Facts, readFacts } from './database.ts';
import { backupName, folder, type Manifest, manifestKey } from './manifest.ts';

export type Bucket = ReturnType<typeof createR2Store>;

export interface MakeOptions {
  readonly databaseUrl: string;
  /** `age1...`: BACKUP_PUBLIC_KEY. */
  readonly publicKey: string;
  readonly bucket: Bucket;
  readonly release: string;
  readonly why: string;
  readonly now: Date;
}

/** Ends well when the program did. Its own words are short and hold no row: they go to the log. */
function ended(child: ReturnType<typeof spawn>, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    child.once('error', (error) => reject(new Error(`${name} did not start: ${error.message}`)));
    child.once('close', (code, signal) =>
      code === 0 ? resolve() : reject(new Error(`${name} ended with ${code ?? signal}`)),
    );
  });
}

export async function dump(address: string, publicKey: string, snapshot: string, file: string) {
  const dumping = spawn(
    'pg_dump',
    ['--format=custom', '--compress=zstd:6', `--snapshot=${snapshot}`, '--lock-wait-timeout=60s'],
    { env: connectionEnvironment(address), stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const sealing = spawn('age', ['--encrypt', '--recipient', publicKey], {
    env: { PATH: process.env.PATH },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const hash = createHash('sha256');
  let size = 0;
  const counted = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk);
      size += chunk.length;
      done(null, chunk);
    },
  });
  // All of them are waited for: a dump that broke off half-way must not pass for a backup.
  const work = [
    ended(dumping, 'pg_dump'),
    ended(sealing, 'age'),
    pipeline(dumping.stdout, sealing.stdin),
    pipeline(sealing.stdout, counted, createWriteStream(file, { mode: 0o600 })),
  ];
  try {
    await Promise.all(work);
  } catch (error) {
    dumping.kill();
    sealing.kill();
    await Promise.allSettled(work);
    throw error;
  }
  return { size_bytes: size, sha256: hash.digest('hex') };
}

export async function makeBackup(options: MakeOptions): Promise<Manifest> {
  const { databaseUrl, publicKey, bucket, release, why, now } = options;
  const name = backupName(now, why);
  const dir = await mkdtemp(join(tmpdir(), 'backup-'));
  const file = join(dir, name);
  try {
    // The counts and the dump see the same moment: pg_dump works in the snapshot of this transaction.
    const { facts, sealed } = await withClient(databaseUrl, async (client) => {
      await client.query('begin transaction isolation level repeatable read read only');
      // It waits for the dump, which can take longer than a transaction may stand still.
      await client.query('set local idle_in_transaction_session_timeout = 0');
      const { rows } = await client.query<{ id: string }>('select pg_export_snapshot() as id');
      const snapshot = rows[0]?.id ?? '';
      const sealed = await dump(databaseUrl, publicKey, snapshot, file);
      const facts: Facts = await readFacts(client);
      await client.query('commit');
      return { facts, sealed };
    });
    if (facts.migration === '') throw new Error('The database has no schema: there is nothing to back up');
    const manifest: Manifest = {
      form: 1,
      name,
      why,
      made_at: now.toISOString(),
      release,
      ...sealed,
      ...facts,
    };
    await bucket.put({
      key: folder + name,
      body: createReadStream(file),
      content_type: 'application/octet-stream',
    });
    const stored = await bucket.head(folder + name);
    if (stored?.size_bytes !== (await stat(file)).size) {
      throw new Error(`The bucket has ${stored?.size_bytes ?? 0} bytes of ${sealed.size_bytes}`);
    }
    // The manifest goes last: a file without one is no backup.
    const text = new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);
    await bucket.put({ key: manifestKey(name), body: text, content_type: 'application/json' });
    return manifest;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
