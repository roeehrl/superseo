/**
 * The end of the checks of a change, which the branch waits for: whether every job it needs passed, and whether one
 * of them had failed before (chapter 26 section 16, rule 4).
 *
 *   NEEDS='<toJSON(needs)>' node scripts/ci/attempts.ts [<a job that may be skipped> ...]
 *
 * A job that failed and then passed without a change is a fault: it is written down here. One of isolation or security
 * is never run a second time to get a pass, so there it fails: a new commit runs it from the beginning. It counts only
 * when the tests themselves had failed, and not a step before them, such as a download.
 */
import { finish, say, summarize } from './common.ts';

export interface Job {
  name: string;
  conclusion: string | null;
  steps?: { name: string; conclusion: string | null }[];
}

const neverAgain = /isolation|security/i;
/** The steps that hold a verdict are named so in the workflows. */
const isVerdict = (step: { name: string }) => step.name.startsWith('Test');

export function needProblems(
  needs: Readonly<Record<string, { result: string }>>,
  maySkip: readonly string[],
): string[] {
  return Object.entries(needs)
    .filter(([name, { result }]) => result !== 'success' && !(result === 'skipped' && maySkip.includes(name)))
    .map(([name, { result }]) => `${name}: ${result}`);
}

export function repeated(earlier: readonly (readonly Job[])[]): { faults: string[]; refused: string[] } {
  const failed = new Set(
    earlier.flat().flatMap(({ name, conclusion, steps = [] }) => {
      if (conclusion !== 'failure') return [];
      return steps.some((step) => isVerdict(step) && step.conclusion === 'failure') ? [name] : [];
    }),
  );
  const names = [...failed].sort();
  return { faults: names, refused: names.filter((name) => neverAgain.test(name)) };
}

async function jobsOf(attempt: number): Promise<Job[]> {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_TOKEN } = process.env;
  const jobs: Job[] = [];
  for (let page = 1; ; page += 1) {
    const response = await fetch(
      `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}/attempts/${attempt}/jobs?per_page=100&page=${page}`,
      { headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: 'application/vnd.github+json' } },
    );
    if (!response.ok)
      throw new Error(`GitHub answered ${response.status} for the jobs of attempt ${attempt}`);
    const { jobs: some } = (await response.json()) as { jobs: Job[] };
    jobs.push(...some);
    if (some.length < 100) return jobs;
  }
}

if (import.meta.main) {
  const problems = needProblems(JSON.parse(process.env.NEEDS ?? '{}'), process.argv.slice(2));
  const attempt = Number(process.env.GITHUB_RUN_ATTEMPT ?? 1);
  const earlier: Job[][] = [];
  for (let at = 1; at < attempt; at += 1) earlier.push(await jobsOf(at));
  const { faults, refused } = repeated(earlier);
  if (faults.length > 0) {
    summarize(
      [
        '### Failed, and then ran again',
        ...faults.map((name) => `- ${name}`),
        '',
        'A test that fails and then passes is a fault. Find out why.',
      ].join('\n'),
    );
    for (const name of faults) say('warning', `${name} failed in an earlier attempt of this run`);
  }
  problems.push(
    ...refused.map((name) => `${name} is not run a second time to get a pass. Push a new commit`),
  );
  finish(problems, 'Every check passed.');
}
