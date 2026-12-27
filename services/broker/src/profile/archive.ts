/**
 * The file of one profile on the volume: its cookies and what its sites keep in the browser, packed, squeezed and
 * encrypted with the key of this one profile (24 section 8). Nothing else of the browser is kept: no cache, no
 * history, no download.
 *
 *   SSPROF1\n | revision, 4 bytes | salt, 32 bytes | frames: length, 4 bytes, sealed bytes, 16 bytes of proof
 *
 * Each frame is bound to the head, to its place and to whether it is the last, so a file that was cut, mixed or put
 * back from another day under another number does not open. It is written beside the old one and takes its place in
 * one step, so there is always a whole file.
 */
import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import { access, mkdir, open, readdir, rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';

const mark = Buffer.from('SSPROF1\n');
const headBytes = mark.length + 4 + 32;
const frameBytes = 1024 * 1024;
const partEnding = '.part';

const siteFolder = 'profile/Default';
/**
 * What is left out of the folder of the sites: caches, and what the browser writes down for the one who sits at it. A
 * list of what is kept would lose a sign-in without a word when a browser gives one of its files another name.
 */
const leftOut =
  /cache|^(?:History|Visited Links|Favicons|Top Sites|Shortcuts|Sessions|Sessions_Encrypted|Network Action Predictor|Feature Engagement Tracker|optimization_guide|Segmentation Platform|Login Data|Web Data|Bookmarks|Extension|Local Extension|Sync|GCM Store|Collaboration|commerce|parcel|chrome_cart|discount|coupon|heavy_ad|BudgetDatabase|Download|blob_storage|shared_proto_db|DawnGraphite|LOG|LOCK)/i;

/** What is kept, under the folder that is packed. */
async function keptIn(folder: string): Promise<string[]> {
  const there = ['kept', 'profile/Local State'];
  const names = await readdir(join(folder, siteFolder)).catch(() => []);
  there.push(...names.filter((name) => !leftOut.test(name)).map((name) => `${siteFolder}/${name}`));
  const found = await Promise.all(there.map((path) => exists(join(folder, path))));
  return there.filter((_, index) => found[index]);
}

/** The file is gone, is damaged, was made with another key, or is older than the platform's. */
export class ProfileDoesNotOpenError extends Error {
  constructor(why: string) {
    super(`The profile does not open: ${why}`);
    this.name = 'ProfileDoesNotOpenError';
  }
}

const keyOf = (key: Uint8Array, head: Buffer) =>
  Buffer.from(hkdfSync('sha256', key, head.subarray(-32), 'superseo browser profile 1', 32));
const nonceOf = (index: number) => {
  const nonce = Buffer.alloc(12);
  nonce.writeUInt32BE(index, 8);
  return nonce;
};
const boundTo = (head: Buffer, isLast: boolean) => Buffer.concat([head, Buffer.from([isLast ? 1 : 0])]);

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

/** Runs tar, and fails with what it was about and not with what it said, which may name a site. */
function tar(args: readonly string[]) {
  const child = spawn('tar', args, {
    stdio: ['pipe', 'pipe', 'ignore'],
    env: { PATH: '/usr/local/bin:/usr/bin:/bin' },
  });
  const ended = new Promise<void>((resolve, reject) => {
    child.once('error', () => reject(new Error('tar could not be started')));
    child.once('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`tar ended with ${code}, for the files of a profile`)),
    );
  });
  // Whoever awaits it hears of it. Until then it is nobody's fault.
  ended.catch(() => {});
  return { child, ended };
}

/** Writes what is kept of the folder to the file, whole or not at all. */
export async function packProfile(options: {
  readonly from: string;
  readonly file: string;
  readonly key: Uint8Array;
  readonly revision: number;
}): Promise<void> {
  const { from, file, key, revision } = options;
  const there = await keptIn(from);
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const part = `${file}.${randomBytes(6).toString('hex')}${partEnding}`;

  const head = Buffer.alloc(headBytes);
  mark.copy(head);
  head.writeUInt32BE(revision, mark.length);
  randomBytes(32).copy(head, mark.length + 4);
  const sealingKey = keyOf(key, head);

  const target = await open(part, 'wx', 0o600);
  try {
    await target.write(head);
    let index = 0;
    const write = async (plain: Buffer, isLast: boolean) => {
      const cipher = createCipheriv('aes-256-gcm', sealingKey, nonceOf(index));
      cipher.setAAD(boundTo(head, isLast));
      const sealed = Buffer.concat([cipher.update(plain), cipher.final()]);
      const size = Buffer.alloc(4);
      size.writeUInt32BE(sealed.length);
      await target.write(Buffer.concat([size, sealed, cipher.getAuthTag()]));
      index += 1;
    };
    const { child, ended } = tar([
      '--create',
      '--file=-',
      '--exclude=CacheStorage',
      '--exclude=ScriptCache',
      `--directory=${from}`,
      '--',
      ...there,
    ]);
    child.stdin.end();
    await pipeline(child.stdout, createGzip({ level: 5 }), async (source: AsyncIterable<Buffer>) => {
      let held: Buffer = Buffer.alloc(0);
      for await (const piece of source) {
        held = Buffer.concat([held, piece]);
        while (held.length > frameBytes) {
          await write(held.subarray(0, frameBytes), false);
          held = held.subarray(frameBytes);
        }
      }
      await write(held, true);
    });
    await ended;
    await target.sync();
  } catch (error) {
    await target.close();
    await rm(part, { force: true });
    throw error;
  }
  await target.close();
  await rename(part, file);
  // The new name is on the disk too when this is over.
  const folder = await open(dirname(file), 'r');
  await folder.sync().finally(() => folder.close());
}

async function* framesIn(file: string, key: Uint8Array, revision: number): AsyncGenerator<Buffer> {
  const source = createReadStream(file, { highWaterMark: frameBytes });
  let held: Buffer = Buffer.alloc(0);
  const pieces = source[Symbol.asyncIterator]() as AsyncIterator<Buffer>;
  const take = async (bytes: number): Promise<Buffer> => {
    while (held.length < bytes) {
      const next = await pieces.next();
      if (next.done) throw new ProfileDoesNotOpenError('the file is cut');
      held = Buffer.concat([held, next.value]);
    }
    const taken = held.subarray(0, bytes);
    held = held.subarray(bytes);
    return taken;
  };
  try {
    const head = Buffer.from(await take(headBytes));
    if (!head.subarray(0, mark.length).equals(mark)) throw new ProfileDoesNotOpenError('it is no profile');
    const its = head.readUInt32BE(mark.length);
    if (its < revision) {
      throw new ProfileDoesNotOpenError(`it is of revision ${its}, and the platform has ${revision}`);
    }
    const openingKey = keyOf(key, head);
    for (let index = 0; ; index += 1) {
      const size = (await take(4)).readUInt32BE(0);
      if (size > frameBytes) throw new ProfileDoesNotOpenError('a part is too long');
      const sealed = Buffer.from(await take(size));
      const proof = Buffer.from(await take(16));
      const more =
        held.length > 0
          ? false
          : await pieces.next().then((next) => {
              if (next.done) return true;
              held = next.value;
              return false;
            });
      const isLast = more;
      const decipher = createDecipheriv('aes-256-gcm', openingKey, nonceOf(index));
      decipher.setAAD(boundTo(head, isLast));
      decipher.setAuthTag(proof);
      let plain: Buffer;
      try {
        plain = Buffer.concat([decipher.update(sealed), decipher.final()]);
      } catch {
        throw new ProfileDoesNotOpenError('it was changed, or has another key');
      }
      yield plain;
      if (isLast) return;
    }
  } finally {
    source.destroy();
  }
}

/** Puts the profile into the folder. Throws `ProfileDoesNotOpenError`, and then nothing of it is of use. */
export async function unpackProfile(options: {
  readonly file: string;
  readonly into: string;
  readonly key: Uint8Array;
  /** The one that the platform knows. A newer file was written when its answer got lost, and is good. */
  readonly revision: number;
}): Promise<void> {
  const { file, into, key, revision } = options;
  if (!(await exists(file))) throw new ProfileDoesNotOpenError('there is no file');
  await mkdir(into, { recursive: true, mode: 0o700 });
  const { child, ended } = tar(['--extract', '--file=-', `--directory=${into}`, '--no-same-owner']);
  child.stdin.on('error', () => {});
  child.stdout.resume();
  try {
    await pipeline(Readable.from(framesIn(file, key, revision)), createGunzip(), async (source) => {
      // tar may leave as soon as it has seen the end mark of the archive, while the zeros behind it are still being
      // written. So a pipe that closes is no fault here: every part is read and proven, and how tar ended decides.
      for await (const piece of source as AsyncIterable<Buffer>) {
        if (child.stdin.writable && !child.stdin.write(piece)) {
          await Promise.race([once(child.stdin, 'drain'), ended]).catch(() => {});
        }
      }
    });
    child.stdin.end();
    await ended;
  } catch (error) {
    child.kill('SIGKILL');
    if (error instanceof ProfileDoesNotOpenError) throw error;
    throw new ProfileDoesNotOpenError('it cannot be unpacked');
  }
}

/** What a stop in the middle of a write left behind. Called at the start, when nobody writes. */
export async function removeHalfWritten(folder: string): Promise<void> {
  if (!(await exists(folder))) return;
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && basename(entry.name).endsWith(partEnding)) {
      await rm(join(entry.parentPath, entry.name), { force: true });
    }
  }
}
