/**
 * The films of the sessions stay on the machine (24 section 10). The platform reads one in pieces, only while a
 * person looks at it, and says when to delete one. Whatever it says, none is kept longer than 30 days.
 */
import { statSync } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Clock } from '@superseo/api-contract/primitives';
import { type ArgsTo, type BrokerAsks, FaultError } from '@superseo/browser-protocol';
import type { Film } from '../place/place.ts';
import { idsIn, keepWhole } from './files.ts';

type Piece = ArgsTo<BrokerAsks, 'recording_read'>;
const ending = '.webm';
/** The longest that an organization can choose. */
const keptMs = 30 * 24 * 60 * 60_000;

export function createRecordings(folder: string, clock: Pick<Clock, 'now'>) {
  const fileOf = (id: string) => join(folder, `${id}${ending}`);
  const ids = () => idsIn(folder, ending);
  const remove = (id: string) => rm(fileOf(id), { force: true });
  const stats = () =>
    ids().flatMap((id) => {
      const about = statSync(fileOf(id), { throwIfNoEntry: false });
      return about === undefined ? [] : [{ id, size: about.size, at: about.mtime.getTime() }];
    });

  async function read({ recording_id, offset, bytes_most }: Piece) {
    let file: Awaited<ReturnType<typeof open>>;
    try {
      file = await open(fileOf(recording_id), 'r');
    } catch {
      throw new FaultError('failed', 'This recording is not on the machine any more');
    }
    try {
      const { size } = await file.stat();
      const piece = Buffer.alloc(Math.max(0, Math.min(bytes_most, size - offset)));
      const { bytesRead } = await file.read(piece, 0, piece.length, offset);
      return {
        base64: piece.subarray(0, bytesRead).toString('base64'),
        size_bytes: size,
        content_type: 'video/webm' as const,
        is_last: offset + bytesRead >= size,
      };
    } finally {
      await file.close();
    }
  }
  return {
    ids,
    read,
    remove,
    keep: ({ recording_id, path }: Film) => keepWhole(path, fileOf(recording_id)),
    totalBytes: () => stats().reduce((sum, { size }) => sum + size, 0),
    async removeOld(): Promise<number> {
      const from = clock.now().getTime() - keptMs;
      const old = stats().filter(({ at }) => at < from);
      await Promise.all(old.map(({ id }) => remove(id)));
      return old.length;
    },
  };
}
export type Recordings = ReturnType<typeof createRecordings>;
