/**
 * The pictures that the demo-data check reads of an asset: the image itself, or sampled frames of a video
 * (11 section 5.5). A frame is a file of the organization like any other, so that the model layer reads it by
 * its id, and it is removed once it was read.
 */
import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { type FileStore, type MachinePort, orgFileKey } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { Frames, FramesOf } from '@superseo/guardrails';

const run = promisify(execFile);

/** Enough to see each screen of a store preview, and what one request to a model takes. */
const framesMost = 20;
const widthMost = 1600;
/** A frame that a crash left behind is deleted by the timer of its row. */
const keptAtMostMs = 86_400_000;
const lasts = { timeout: 5 * 60_000, maxBuffer: 1024 * 1024 };

/**
 * The one demuxer for each type that may be uploaded. Named, so that a playlist that calls itself a video is not
 * followed to other files.
 */
const demuxers: Readonly<Record<string, string>> = {
  'video/mp4': 'mov',
  'video/quicktime': 'mov',
  'video/webm': 'matroska',
};

export interface FramePrograms {
  readonly ffmpeg: string;
  readonly ffprobe: string;
}

const isMissing = (error: unknown): boolean => (error as { code?: unknown }).code === 'ENOENT';

/** Frames at even distances over the whole of a video, as JPEG. None when it cannot be read as a video. */
export async function sampleFrames(
  given: { path: string; directory: string; content_type: string },
  programs: FramePrograms = { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' },
): Promise<Uint8Array[]> {
  const demuxer = demuxers[given.content_type];
  if (demuxer === undefined) return [];
  const from = ['-protocol_whitelist', 'file', '-f', demuxer, '-i', given.path];
  try {
    const { stdout } = await run(
      programs.ffprobe,
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', ...from],
      lasts,
    );
    const seconds = Number.parseFloat(stdout);
    // One a second of a short one, and never fewer than two for a video of any length.
    const frames = Number.isFinite(seconds)
      ? Math.min(framesMost, Math.max(2, Math.ceil(seconds)))
      : framesMost;
    const rate = Number.isFinite(seconds) && seconds > 0 ? frames / seconds : 1;
    await run(
      programs.ffmpeg,
      [
        ...['-nostdin', '-v', 'error', ...from, '-an', '-sn', '-dn'],
        ...['-vf', `fps=${rate.toFixed(6)},scale='min(${widthMost},iw)':-2`],
        ...['-frames:v', String(framesMost), '-q:v', '3', join(given.directory, 'frame-%03d.jpg')],
      ],
      lasts,
    );
  } catch (error) {
    // A program that is not installed is a fault of this server, and no property of the video.
    if (isMissing(error))
      throw new Error('ffmpeg and ffprobe have to be installed to read a video', { cause: error });
    return [];
  }
  const made = (await readdir(given.directory)).filter((name) => name.startsWith('frame-')).sort();
  return Promise.all(made.map((name) => readFile(join(given.directory, name))));
}

const none = (why: string): Frames => ({ files: [], why, done: async () => {} });

export function createFramesOf(deps: { files: FileStore; machines: MachinePort<Trx> }): FramesOf {
  const { files, machines } = deps;
  return async (open, asset) => {
    const { file_id, product_id } = asset;
    if (file_id === null)
      return none('This video is only an address. Upload its file, so that its frames can be read.');
    const file = await open(({ trx, orgId }) =>
      trx
        .selectFrom('files')
        .select(['r2_key', 'content_type'])
        .where('org_id', '=', orgId)
        .where('id', '=', file_id)
        .where('state', '=', 'ready')
        .executeTakeFirst(),
    );
    if (file === undefined) return none('Its file is not there yet, or no longer.');
    if (file.content_type.startsWith('image/')) return { files: [file_id], done: async () => {} };
    if (demuxers[file.content_type] === undefined)
      return none(`A file of the type ${file.content_type} has no picture that can be read.`);

    const directory = await mkdtemp(join(tmpdir(), 'superseo-frames-'));
    let pictures: Uint8Array[];
    try {
      const stored = await files.get(file.r2_key);
      if (stored === null) return none('Its file is not in the store.');
      const path = join(directory, 'video');
      await pipeline(stored.body, createWriteStream(path));
      pictures = await sampleFrames({ path, directory, content_type: file.content_type });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
    if (pictures.length === 0) return none('Its file cannot be read as a video.');

    const made: { id: string; key: string; isReady: boolean }[] = [];
    const done = async () => {
      for (const { key } of made) await files.remove(key);
      await open(async (call) => {
        for (const { id, isReady } of made) {
          // One whose bytes never arrived failed first: the machine deletes no file that is still made.
          if (!isReady)
            await machines.transition(call, {
              table: 'files',
              id,
              to: 'failed',
              set: { failed_reason: 'The frame could not be stored' },
            });
          await machines.transition(call, { table: 'files', id, to: 'deleted' });
        }
      });
    };
    try {
      for (const [at, body] of pictures.entries()) {
        const row = await open(async (call) => {
          if (call.orgId === null) throw new Error('A frame belongs to one organization');
          const id = call.ids.next();
          const key = orgFileKey(call.orgId, 'capture', id);
          await call.trx
            .insertInto('files')
            .values({
              id,
              org_id: call.orgId,
              product_id,
              kind: 'capture',
              name: `Frame ${at + 1} of ${pictures.length}`,
              r2_key: key,
              content_type: 'image/jpeg',
              expires_at: new Date(call.clock.now().getTime() + keptAtMostMs),
            })
            .execute();
          return { id, key, isReady: false };
        });
        made.push(row);
        const { size_bytes } = await files.put({ key: row.key, body, content_type: 'image/jpeg' });
        await open((call) =>
          machines.transition(call, { table: 'files', id: row.id, to: 'ready', set: { size_bytes } }),
        );
        row.isReady = true;
      }
    } catch (error) {
      await done();
      throw error;
    }
    return { files: made.map(({ id }) => id), done };
  };
}
