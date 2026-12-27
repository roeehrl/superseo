/**
 * Which sessions run here, in a small file on the volume. A program that was killed finds in it at its next start
 * what it had, and says in its next dial-in that they crashed (25 section 9). Ids alone, and whether the sign-in
 * was changed: never an address or a page.
 */
import { mkdir, open, readFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { type HeldSession, heldSessionSchema } from '@superseo/browser-protocol';
import { z } from 'zod';

const fileSchema = z.array(heldSessionSchema);
type Entry = Pick<HeldSession, 'session_id' | 'org_id' | 'cookies_changed'>;

export async function createLedger(file: string) {
  let left: HeldSession[] = [];
  try {
    left = fileSchema.parse(JSON.parse(await readFile(file, 'utf8')));
  } catch {
    // The first start, or a file that was cut. The platform then calls its sessions crashed by itself.
  }
  const live = new Map<string, Entry>();
  /** What ran when the last program ended. They stay until the platform has heard of them. */
  let crashed: HeldSession[] = left.map((entry) => ({ ...entry, state: 'crashed' }));
  let writing: Promise<void> = Promise.resolve();

  const all = (): HeldSession[] => [
    ...[...live.values()].map((entry) => ({ ...entry, state: 'live' as const })),
    ...crashed,
  ];
  function write(): Promise<void> {
    writing = writing
      .catch(() => {})
      .then(async () => {
        await mkdir(dirname(file), { recursive: true, mode: 0o700 });
        const part = `${file}.next`;
        const target = await open(part, 'w', 0o600);
        try {
          await target.writeFile(JSON.stringify(all()));
          await target.sync();
        } finally {
          await target.close();
        }
        await rename(part, file);
      });
    return writing;
  }
  return {
    all,
    async add(entry: Entry): Promise<void> {
      live.set(entry.session_id, entry);
      await write();
    },
    async changed(session_id: string, cookies_changed: boolean): Promise<void> {
      const entry = live.get(session_id);
      if (entry === undefined || entry.cookies_changed === cookies_changed) return;
      live.set(session_id, { ...entry, cookies_changed });
      await write();
    },
    async remove(session_id: string): Promise<void> {
      if (live.delete(session_id)) await write();
    },
    /** The platform took the dial-in that named them. */
    async told(): Promise<void> {
      if (crashed.length === 0) return;
      crashed = [];
      await write();
    },
  };
}
export type Ledger = Awaited<ReturnType<typeof createLedger>>;
