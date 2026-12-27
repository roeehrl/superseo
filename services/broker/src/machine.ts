/** What the machine has to have before a browser can be started on it: the programs, a place in memory, a jail. */
import { execFile } from 'node:child_process';
import { access, constants, mkdir, statfs } from 'node:fs/promises';
import { promisify } from 'node:util';
import type { BrowserPrograms } from './chrome/launch.ts';

const run = promisify(execFile);
const tmpfs = 0x01021994;

/** Where Debian puts them. The composition root of each program gives Chromium. */
export const programsWith = (chromium: string) => ({
  chromium,
  bubblewrap: '/usr/bin/bwrap',
  xvfb: '/usr/bin/Xvfb',
  ffmpeg: '/usr/bin/ffmpeg',
});

/** Answers what is wrong, in words for the one who runs the machine. Empty: a session can start. */
export async function problemsOfMachine(options: {
  readonly programs: BrowserPrograms & { readonly ffmpeg: string };
  readonly work: string;
  readonly volume: string;
}): Promise<string[]> {
  const { programs, work, volume } = options;
  const problems: string[] = [];
  const { chromium, bubblewrap, xvfb, ffmpeg } = programs;
  for (const [name, path] of Object.entries({ chromium, bubblewrap, xvfb, ffmpeg })) {
    await access(path, constants.X_OK).catch(() => problems.push(`${name}: ${path} cannot be run`));
  }
  try {
    await mkdir(work, { recursive: true, mode: 0o700 });
    if ((await statfs(work)).type !== tmpfs) {
      problems.push(`${work} is not in memory: a session's cookies must never reach a disk in clear`);
    }
  } catch {
    problems.push(`${work} cannot be made`);
  }
  await mkdir(volume, { recursive: true, mode: 0o700 }).catch(() => {});
  await access(volume, constants.W_OK).catch(() => problems.push(`${volume} cannot be written to`));
  try {
    const jail = [
      '--unshare-user',
      '--unshare-pid',
      '--unshare-net',
      '--ro-bind',
      '/',
      '/',
      '--proc',
      '/proc',
    ];
    await run(bubblewrap, [...jail, '--dev', '/dev', '/bin/true'], { timeout: 10_000 });
  } catch {
    problems.push(
      'A session cannot be kept apart: this machine lets no program make a user namespace of its own. The container needs a seccomp profile that allows it, and no more privileges.',
    );
  }
  return problems;
}
