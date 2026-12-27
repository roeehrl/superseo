/**
 * The recording of one session: a film whose time is the time of the clock, so that a step of the action log is
 * found in it by when it was done. While a person has the keyboard and while a secret is typed there is nothing
 * but an empty picture (24 section 10, "Recordings").
 *
 * Between two gaps it is encoded as it goes, in a process that sees pictures and nothing else. At the end the
 * pieces are put behind each other, each at its own time.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Clock } from '@superseo/api-contract/primitives';

const perSecond = 4;
const pictureMs = 1000 / perSecond;
const size = '1280:800';
const encoding = [
  ...[
    '-an',
    '-vf',
    `scale=${size}:force_original_aspect_ratio=decrease,pad=${size}:(ow-iw)/2:(oh-ih)/2,setsar=1`,
  ],
  ...['-pix_fmt', 'yuv420p', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-threads', '1'],
  ...['-crf', '32', '-b:v', '500k', '-g', String(perSecond * 10)],
];
const quiet = ['-hide_banner', '-loglevel', 'quiet', '-nostdin', '-y'];

interface Piece {
  readonly file: string;
  /** From the beginning of the film. */
  readonly at_ms: number;
  /** How many pictures it has. */
  written: number;
}
interface Running extends Piece {
  readonly encoder: ChildProcess;
  readonly ended: Promise<void>;
  picture: Buffer | null;
}

export interface FinishedFilm {
  readonly path: string;
  readonly size_bytes: number;
  readonly duration_ms: number;
}

export function createFilm(options: {
  readonly dir: string;
  readonly ffmpeg: string;
  readonly clock: Clock;
  readonly onError: (error: unknown) => void;
}) {
  const { dir, ffmpeg, clock, onError } = options;
  const beganAt = clock.now().getTime();
  const pieces: Piece[] = [];
  let running: Running | null = null;
  let isPaused = false;
  let isBroken = false;
  /** One after the other: the encoder takes pictures as fast as it can, and no faster. */
  let work: Promise<void> = Promise.resolve();
  const then = (next: () => Promise<void>) => {
    work = work.then(async () => {
      if (isBroken) return;
      try {
        await next();
      } catch (error) {
        isBroken = true;
        running?.encoder.kill('SIGKILL');
        onError(error);
      }
    });
    return work;
  };
  const sinceStart = () => Math.max(0, clock.now().getTime() - beganAt);

  function ended(encoder: ChildProcess): Promise<void> {
    const end = new Promise<void>((resolve, reject) => {
      encoder.once('error', () => reject(new Error('The encoder could not be started')));
      encoder.once('close', (code) =>
        code === 0 ? resolve() : reject(new Error(`The encoder ended with ${code}`)),
      );
    });
    end.catch(() => {});
    return end;
  }
  async function begin(at_ms: number): Promise<Running> {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, `piece-${pieces.length}.webm`);
    const encoder = spawn(
      ffmpeg,
      [
        ...quiet,
        '-f',
        'image2pipe',
        '-c:v',
        'mjpeg',
        '-framerate',
        String(perSecond),
        '-i',
        'pipe:0',
        ...encoding,
        file,
      ],
      { stdio: ['pipe', 'ignore', 'ignore'] },
    );
    encoder.stdin?.on('error', () => {});
    const one: Running = { file, at_ms, encoder, ended: ended(encoder), picture: null, written: 0 };
    pieces.push(one);
    return one;
  }
  /** Writes the picture that stood until `at_ms` as often as it was the one to see. */
  async function fill(one: Running, at_ms: number): Promise<void> {
    if (one.picture === null) return;
    const due = Math.floor((at_ms - one.at_ms) / pictureMs);
    while (one.written < due) {
      if (one.encoder.exitCode !== null) throw new Error('The encoder ended early');
      one.written += 1;
      if (one.encoder.stdin?.write(one.picture) === false) {
        await Promise.race([once(one.encoder.stdin, 'drain'), one.ended]);
      }
    }
  }
  async function end(at_ms: number): Promise<void> {
    const one = running;
    if (one === null) return;
    running = null;
    await fill(one, at_ms);
    if (one.written === 0 && one.picture !== null) {
      one.written = 1;
      one.encoder.stdin?.write(one.picture);
    }
    one.encoder.stdin?.end();
    await one.ended;
  }
  async function run(args: readonly string[]): Promise<void> {
    await ended(spawn(ffmpeg, [...quiet, ...args], { stdio: 'ignore' }));
  }
  const isEmptyFile = async (file: string) => (await stat(file).catch(() => null))?.size === 0;

  return {
    /** The name of the picture that a step is found by. Null: the film shows nothing now. */
    get frame(): string | null {
      return isPaused || isBroken ? null : `frame-${Math.floor(sinceStart() / pictureMs)}`;
    },
    look(picture: Buffer): void {
      if (isPaused) return;
      const at_ms = sinceStart();
      void then(async () => {
        if (running === null) running = await begin(at_ms);
        await fill(running, at_ms);
        running.picture = picture;
      });
    },
    /** Nothing is filmed until `resume`. What stood before it is in the film up to this moment. */
    pause(): Promise<void> {
      if (isPaused) return work;
      isPaused = true;
      const at_ms = sinceStart();
      return then(() => end(at_ms));
    },
    resume(): void {
      isPaused = false;
    },

    /** The whole film. Null when there is none: nothing was seen, or the encoder failed. */
    async finish(): Promise<FinishedFilm | null> {
      const duration_ms = sinceStart();
      await then(() => end(duration_ms));
      await work;
      if (isBroken || pieces.length === 0) return null;
      const path = join(dir, 'film.webm');
      const [first] = pieces;
      await then(async () => {
        if (first === undefined) return;
        if (pieces.length === 1 && first.at_ms < pictureMs) {
          await rename(first.file, path);
          return;
        }
        const empty = join(dir, 'empty.webm');
        await run([
          ...['-f', 'lavfi', '-i', `color=c=0x15181d:s=${size.replace(':', 'x')}:r=${perSecond}`],
          ...['-frames:v', '1', ...encoding, empty],
        ]);
        // Each piece is shown until the next one begins, and an empty picture stands between them.
        const lines = ['ffconcat version 1.0'];
        const add = (file: string, lastsMs: number) =>
          lines.push(`file '${file}'`, `duration ${(lastsMs / 1000).toFixed(3)}`);
        if (first.at_ms > 0) add(empty, first.at_ms);
        for (const [index, piece] of pieces.entries()) {
          const until = pieces[index + 1]?.at_ms ?? Math.max(duration_ms, piece.at_ms + pictureMs);
          const lasts = Math.max(pictureMs, piece.written * pictureMs);
          const gap = until - piece.at_ms - lasts;
          if (gap < pictureMs || index === pieces.length - 1) add(piece.file, until - piece.at_ms);
          else {
            add(piece.file, lasts);
            add(empty, gap);
          }
        }
        const list = join(dir, 'pieces.txt');
        await writeFile(list, `${lines.join('\n')}\n`);
        await run(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', path]);
      });
      if (isBroken || (await isEmptyFile(path))) return null;
      return { path, size_bytes: (await stat(path)).size, duration_ms };
    },
    /** The session is thrown away, and its film with it. */
    drop(): void {
      isBroken = true;
      running?.encoder.kill('SIGKILL');
    },
  };
}
export type FilmReel = ReturnType<typeof createFilm>;
