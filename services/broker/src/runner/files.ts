/** Small files of the machine that have to be whole or not there at all, whenever the power goes. */
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { mkdir, open, readdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

async function sync(path: string): Promise<void> {
  const one = await open(path, 'r');
  await one.sync().finally(() => one.close());
}

/** For this user alone, and on the disk when it resolves. `mode` opens it for a reader outside. */
export async function writeWhole(file: string, content: string | Uint8Array, mode = 0o600): Promise<void> {
  const folder = dirname(file);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const part = `${file}.${randomBytes(6).toString('hex')}.part`;
  const target = await open(part, 'wx', mode);
  try {
    await target.writeFile(content);
    await target.sync();
  } catch (error) {
    await target.close();
    await rm(part, { force: true });
    throw error;
  }
  await target.close();
  await rename(part, file);
  await sync(folder);
}

/** Moves a file onto the volume: it is copied and synced beside its name first, because `rename` crosses no mount. */
export async function keepWhole(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true, mode: 0o700 });
  const part = `${to}.${randomBytes(6).toString('hex')}.part`;
  try {
    const source = await open(from, 'r');
    const target = await open(part, 'wx', 0o600);
    try {
      for await (const piece of source.createReadStream({ autoClose: false })) await target.writeFile(piece);
      await target.sync();
    } finally {
      await target.close();
      await source.close();
    }
    await rename(part, to);
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
  await rm(from, { force: true });
  await sync(dirname(to));
}

/** The ids of the files with this ending. */
export function idsIn(folder: string, ending: string): string[] {
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    return [];
  }
  return names.filter((name) => name.endsWith(ending)).map((name) => name.slice(0, -ending.length));
}

/** Empties a folder that is a mount, and so cannot be removed itself. */
export async function empty(folder: string): Promise<void> {
  const names = await readdir(folder).catch(() => []);
  await Promise.all(names.map((name) => rm(join(folder, name), { recursive: true, force: true })));
}
