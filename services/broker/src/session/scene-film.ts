/**
 * The video of one take of a capture (chapter 11 section 5.5): as large as the store asks for, and without the time
 * in which nobody does anything. The Operator thinks between two steps, and that is no part of the scene, so the time
 * of this film runs only while a step is done and for a moment after it.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { rename, stat } from 'node:fs/promises';

/** So many pictures are taken in a second, and each is shown until the next one. */
export const picturesPerSecond = 10;
const pictureMs = 1000 / picturesPerSecond;
/** What the stores take. */
const framesPerSecond = 30;
const quiet = ['-hide_banner', '-loglevel', 'quiet', '-nostdin', '-y'];

export function createSceneFilm(options: {
  readonly ffmpeg: string;
  /** Ends in `.mp4`. */
  readonly file: string;
  readonly width: number;
  readonly height: number;
}) {
  const { ffmpeg, file, width, height } = options;
  const size = `${width}:${height}`;
  // The usual colours of a video go in pairs of points, and a size that is odd has the others.
  const pixels = width % 2 === 0 && height % 2 === 0 ? 'yuv420p' : 'yuv444p';
  const encoding = [
    ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', pixels],
    ...['-r', String(framesPerSecond), '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart'],
  ];
  let encoder: ChildProcess | null = null;
  let ended: Promise<void> = Promise.resolve();
  let picture: Buffer | null = null;
  let written = 0;
  let lastsMs = 0;

  function run(args: readonly string[], input: 'pipe' | 'ignore'): [ChildProcess, Promise<void>] {
    const child = spawn(ffmpeg, [...quiet, ...args], { stdio: [input, 'ignore', 'ignore'] });
    const end = new Promise<void>((resolve, reject) => {
      child.once('error', () => reject(new Error('The encoder could not be started')));
      child.once('close', (code) =>
        code === 0 ? resolve() : reject(new Error(`The encoder ended with ${code}`)),
      );
    });
    end.catch(() => {});
    return [child, end];
  }
  function begin(): ChildProcess {
    [encoder, ended] = run(
      [
        ...['-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(picturesPerSecond), '-i', 'pipe:0'],
        // It says nothing, and has a track for it: a store may refuse a video that has none.
        ...['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100', '-shortest'],
        ...[
          '-vf',
          `scale=${size}:force_original_aspect_ratio=decrease:out_range=tv,pad=${size}:(ow-iw)/2:(oh-ih)/2,setsar=1`,
        ],
        ...encoding,
        file,
      ],
      'pipe',
    );
    encoder.stdin?.on('error', () => {});
    return encoder;
  }
  /** The picture that stands is shown until this time of the film. */
  async function showUntil(ms: number): Promise<void> {
    if (picture === null) return;
    const { stdin, exitCode } = encoder ?? begin();
    if (exitCode !== null) throw new Error('The encoder ended early');
    for (const due = Math.round(ms / pictureMs); written < due; written += 1) {
      if (stdin?.write(picture) === false) await Promise.race([once(stdin, 'drain'), ended]);
    }
  }

  return {
    /** The page as it is now, `after_ms` after the picture before it. */
    async look(next: Buffer, after_ms: number): Promise<void> {
      if (picture !== null) {
        lastsMs += after_ms;
        await showUntil(lastsMs);
      }
      picture = next;
    },
    /** The last picture goes on standing for so long. */
    async hold(ms: number): Promise<void> {
      if (picture === null) return;
      lastsMs += ms;
      await showUntil(lastsMs);
    },
    /**
     * The whole video, as long as the scene is said to take: a shorter one stands still at its end, and a longer one
     * runs faster. False: there is none.
     */
    async finish(duration_seconds: number | null): Promise<boolean> {
      const wantedMs = duration_seconds === null ? null : duration_seconds * 1000;
      if (picture === null) return false;
      await showUntil(Math.max(lastsMs, wantedMs ?? 0, pictureMs));
      const isMs = written * pictureMs;
      encoder?.stdin?.end();
      await ended;
      if (wantedMs !== null && isMs > wantedMs) {
        const whole = `${file}.whole.mp4`;
        await rename(file, whole);
        const [, end] = run(
          [
            ...['-i', whole, '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100'],
            ...['-map', '0:v', '-map', '1:a', '-vf', `setpts=PTS*${wantedMs / isMs}`],
            ...['-t', String(duration_seconds), ...encoding, file],
          ],
          'ignore',
        );
        await end;
      }
      return (await stat(file)).size > 0;
    },
    drop(): void {
      encoder?.kill('SIGKILL');
    },
  };
}
export type SceneFilm = ReturnType<typeof createSceneFilm>;
