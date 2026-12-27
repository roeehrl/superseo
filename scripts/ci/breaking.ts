/**
 * What breaks a caller of the last release: the API (chapter 26 section 4), and the migrations (chapter 25 section 7).
 *
 *   node scripts/ci/breaking.ts [<commit>]
 *
 * The API is compared with the last release (last-release.sh): until there is one, nobody calls it. The migrations are
 * compared with <commit>, the one that the change starts from, because what was merged may have been applied.
 *
 * A change of the API that breaks a caller takes two releases. The first adds the new. The second takes the old away,
 * and is marked in breaking.json with the line that this prints, the release that brought the new, and the reason:
 *
 *   { "line": "main fact.get answer.note: the field is gone", "since": "release/2027-03-01", "why": "It is `text` now" }
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { baseCommit, finish, git, lines, root, say, summarize } from './common.ts';

export interface Marked {
  line: string;
  /** The release that has the new beside the old: the last one, or one before it. */
  since: string;
  why: string;
}

/** `isReleased` says whether a name is a release that the last one stands on. */
export function judge(
  found: readonly string[],
  marked: readonly Marked[],
  isReleased: (name: string) => boolean,
): { problems: string[]; notes: string[] } {
  const problems: string[] = [];
  const notes: string[] = [];
  for (const line of found) {
    const mark = marked.find((one) => one.line === line);
    if (mark === undefined) problems.push(`Breaks a caller of the last release: ${line}`);
    else if (mark.why.trim().length < 10) problems.push(`Marked as breaking without a reason: ${line}`);
    else if (!isReleased(mark.since)) {
      problems.push(`Marked as breaking, and ${mark.since} is no release that is out: ${line}`);
    } else notes.push(`Breaks on purpose, since ${mark.since}: ${line} (${mark.why})`);
  }
  for (const { line } of marked) {
    if (!found.includes(line))
      notes.push(`breaking.json marks what breaks nothing any more. Take it out: ${line}`);
  }
  return { problems, notes };
}

/** What drops or rewrites data and stands in the migration itself. The body of a function runs later. */
const destroys =
  /\bdrop\s+(?:table|column|schema)\b|\btruncate\b|(?:^|;)\s*(?:with\b[^;]*\b)?(?:delete\s+from|update)\s|\balter\s+column\s+\S+\s+(?:set\s+data\s+)?type\b/i;

export function migrationProblems(
  changes: readonly { state: string; name: string; text: string }[],
  before: readonly string[],
): string[] {
  if (before.length === 0) return [];
  const last = [...before].sort().at(-1) ?? '';
  return changes.flatMap(({ state, name, text }) => {
    if (state !== 'A')
      return [`${name} was merged before, and a migration is never changed. Write a new one`];
    const found: string[] = [];
    if (name <= last)
      found.push(`${name} sorts before ${last}, which was merged before it. Give it a later number`);
    const code = text
      .replace(/(\$\w*\$)[\s\S]*?\1/g, "''")
      .replace(/--.*$/gm, '')
      .replace(/'(?:[^']|'')*'/g, "''");
    if (destroys.test(code) && !/^-- destructive\s*$/m.test(text)) {
      found.push(
        `${name} drops or rewrites data, and has no line "-- destructive". A deploy takes a backup by it`,
      );
    }
    return found;
  });
}

function apiChanges(release: string): string[] {
  const script = `${root}packages/api-contract/scripts/check-breaking.ts`;
  const { status, stderr, error } = spawnSync('node', [script, release], { cwd: root, encoding: 'utf8' });
  if (error !== undefined) throw error;
  const found = lines(stderr).filter((line) => /^(?:main|admin|[\w.$]+)[^\n]*: /.test(line));
  // It ends with 1 for what it found, and Node ends with 1 for a fault as well.
  if ((status === 0) !== (found.length === 0) || /^\s+at .+:\d+:\d+\)?$/m.test(stderr)) {
    throw new Error(`check-breaking.ts could not compare:\n${stderr}`);
  }
  return found;
}

const folder = 'services/db/migrations';
const migrationsOf = (commit: string): string[] =>
  lines(git('ls-tree', '--name-only', commit, `${folder}/`))
    .filter((path) => path.endsWith('.sql'))
    .map((path) => path.slice(folder.length + 1));

if (import.meta.main) {
  const base = baseCommit(process.argv[2]);
  const { stdout, status } = spawnSync('bash', [`${root}scripts/ci/last-release.sh`], { encoding: 'utf8' });
  if (status !== 0) throw new Error('last-release.sh failed');
  const release = stdout.trim();
  const problems: string[] = [];
  if (release === '') say('notice', 'There is no release yet, so no caller of the API to break');
  else {
    const marked = JSON.parse(readFileSync(new URL('breaking.json', import.meta.url), 'utf8')) as Marked[];
    const found = apiChanges(release);
    const { problems: wrong, notes } = judge(found, marked, (name) => {
      if (!name.startsWith('release/')) return false;
      const tag = `refs/tags/${name}`;
      return spawnSync('git', ['merge-base', '--is-ancestor', tag, release], { cwd: root }).status === 0;
    });
    problems.push(...wrong);
    for (const note of notes) say('warning', note);
    summarize(
      `The API against the release ${release.slice(0, 12)}: ${found.length} changes that break a caller, ${wrong.length} of them not allowed.`,
    );
  }
  const from = base ?? (release === '' ? null : release);
  if (from !== null) {
    const changed = lines(git('diff', '--name-status', '--no-renames', from, 'HEAD', '--', `${folder}/*.sql`))
      .map((line) => line.split('\t'))
      .map(([state = '', path = '']) => ({
        state,
        name: path.slice(folder.length + 1),
        text: state === 'D' ? '' : git('show', `HEAD:${path}`),
      }));
    problems.push(...migrationProblems(changed, migrationsOf(from)));
  }
  finish(problems, 'Nothing breaks the last release that is not marked.');
}
