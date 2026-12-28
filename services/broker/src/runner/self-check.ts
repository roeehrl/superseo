/**
 * Whether a session could run here: the programs, the place in memory, the jail, and a browser that comes up in it
 * (24 section 11, "checks itself after"). It is made at each start and before the line to the platform is opened, so
 * a release that cannot do its work never becomes healthy, and the updater puts the one before it back.
 */
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Clock } from '@superseo/api-contract/primitives';
import { type BrowserPrograms, launchBrowser } from '../chrome/launch.ts';
import { problemsOfMachine } from '../machine.ts';

export async function checkItself(options: {
  readonly programs: BrowserPrograms & { readonly ffmpeg: string };
  readonly work: string;
  readonly volume: string;
  readonly pace: Clock;
}): Promise<string[]> {
  const { programs, work, volume, pace } = options;
  const problems = await problemsOfMachine({ programs, work, volume });
  if (problems.length > 0) return problems;
  const dir = join(work, 'check');
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    // It opens no page: the name is one that nobody can have, and there is no way out.
    const launch = { dir, allow_list: ['check.invalid'], proxy: null, slot: 99 };
    const browser = await launchBrowser(programs, launch, pace);
    await browser.close();
    return [];
  } catch (error) {
    return [`The browser does not start: ${error instanceof Error ? error.message : 'it ended'}`];
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
