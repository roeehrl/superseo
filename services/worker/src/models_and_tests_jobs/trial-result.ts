/** What a trial says about the product. Chapter 10 section 5.6. */
import type { TrialEnd, TrialStep } from './trial-machine.ts';
import { cut } from './trial-text.ts';

export type InstallResult = 'succeeded' | 'stopped';
export type PickResult = 'picked' | 'named_not_picked' | 'built_own' | 'picked_other' | 'stopped';

const oneLine = (text: string): string => cut(text.trim().split('\n')[0] ?? '', 200);

/**
 * The place where it stopped: the last thing that failed, or else the last thing it did. It has the agent's own
 * command and never what came back from outside, since a person and other agents read this line.
 */
export function placeOf(end: TrialEnd): string {
  const { steps } = end;
  const step = steps.findLast(({ failed }) => failed === true) ?? steps.at(-1);
  const why =
    end.how === 'too_dear'
      ? 'It had spent its money'
      : end.how === 'too_long'
        ? 'It had used up its time'
        : 'The check command did not pass';
  return step === undefined || oneLine(step.did) === '' ? why : `${why}. Last at: ${oneLine(step.did)}`;
}

const escaped = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
const nameIn = (text: string, names: readonly string[]): boolean =>
  names.some((name) => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(name)}(?![\\p{L}\\p{N}])`, 'iu').test(text));

/** A command that brings in something by its name. One that installs what a project lists already picks nothing. */
const brings =
  /\b(?:(?:npm|pnpm|yarn|bun)\s+(?:i|install|add)|npx|bunx|(?:pip3?|pipx|gem|brew|cargo|go|apt|apt-get|winget|scoop)\s+(?:-\S+\s+)*install|uv\s+(?:pip\s+install|add)|poetry\s+add|cargo\s+add|go\s+get|composer\s+require|docker\s+(?:run|pull)|git\s+clone)\s+((?:-\S+\s+)*)([^\s;&|-][^\s;&|]*)/gi;

/** The things that a command brings in, without the files of the project itself. */
export function broughtBy(step: TrialStep): string[] {
  return [...step.did.matchAll(brings)].flatMap(([whole, , first = '']) =>
    /^(?:\.|\/|-r\b)|requirements\S*\.txt$/.test(first) ? [] : [whole],
  );
}

/** Which of the four it was. The words of the agent count too, for one that it named and did not take. */
export function pickOf(end: TrialEnd, names: readonly string[]): PickResult {
  if (end.how !== 'done') return 'stopped';
  const brought = end.steps.filter(({ failed }) => failed !== true).flatMap(broughtBy);
  if (brought.some((what) => nameIn(what, names))) return 'picked';
  const said = [end.output, ...end.steps.map(({ did }) => did)].join('\n');
  if (nameIn(said, names)) return 'named_not_picked';
  return brought.length > 0 ? 'picked_other' : 'built_own';
}
