/** What the scripts of this folder share. They run in Node as they are, and need no package. */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../', import.meta.url));

export const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

export const lines = (text: string): string[] => text.split('\n').filter((line) => line !== '');

/** Writes to the page of the run on GitHub, and to the output elsewhere. */
export function summarize(markdown: string): void {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file === undefined) process.stdout.write(`${markdown}\n`);
  else appendFileSync(file, `${markdown}\n`);
}

/** A value that later steps and jobs read. */
export function output(name: string, value: string): void {
  if (/[\r\n]/.test(value)) throw new Error(`The value of ${name} has more than one line`);
  const file = process.env.GITHUB_OUTPUT;
  if (file === undefined) process.stdout.write(`${name}=${value}\n`);
  else appendFileSync(file, `${name}=${value}\n`);
}

/** A line that GitHub shows on the page of the run. Text from elsewhere cannot begin another command with it. */
export function say(kind: 'error' | 'warning' | 'notice', text: string): void {
  const safe = text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  process.stdout.write(process.env.GITHUB_ACTIONS === 'true' ? `::${kind}::${safe}\n` : `${kind}: ${text}\n`);
}

/** Lists what is wrong and ends the program with 1, or says that nothing is. */
export function finish(problems: readonly string[], good: string): void {
  for (const problem of problems) say('error', problem);
  if (problems.length > 0) process.exitCode = 1;
  else process.stdout.write(`${good}\n`);
}

/** The commit that a change is compared with: the argument, or none for the first commit of a branch. */
export function baseCommit(given: string | undefined): string | null {
  if (given === undefined || given === '' || /^0+$/.test(given)) return null;
  if (given.startsWith('-')) throw new Error(`Not a commit: ${given}`);
  return git('rev-parse', '--verify', `${given}^{commit}`).trim();
}
