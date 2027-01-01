/**
 * The gate of a change to the code that the models stand on (chapter 26 section 7.4).
 *
 *   node scripts/ci/evaluate/gate.ts <tasks as JSON> <this commit's side.json> [<the current version's side.json>]
 *   node scripts/ci/evaluate/gate.ts --nightly <side.json>
 *
 *   1  every case that must pass did, in every repeat           nobody can let this through
 *   2  the score is at the bar or over it                       \
 *   3  and at most 3 points under the current version's          | the owner can, with a typed reason
 *   4  the cost and the time are inside the budget              /
 *
 * A suite that is not there or did not finish shows nothing about its must_pass cases, so it counts as the first.
 * The owner lets the others through with a comment on the pull request that begins with
 * "/override-evaluation <the first 12 letters of the commit or more> " and goes on with the reason. Only an administrator's
 * counts, only as it was first written, and only for that commit. Then the job is run again.
 */
import { existsSync } from 'node:fs';
import { finish, git, say, summarize } from '../common.ts';
import { readSide, type Side } from './side.ts';

export interface Finding {
  readonly task: string;
  readonly why: string;
  readonly canBeOverridden: boolean;
}

const percent = (share: number | null) => (share === null ? '-' : `${Math.round(share * 1000) / 10}%`);
const dollars = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;

export function judgeSides(tasks: readonly string[], mine: Side, current: Side | null): Finding[] {
  return tasks.flatMap((task) => {
    const own = mine.suites[task];
    const hard = (why: string) => [{ task, why, canBeOverridden: false }];
    if (own === undefined) return hard('it was not run');
    if (own.state !== 'done' || own.score === null || own.bars === null) {
      return hard(`${own.state === 'done' ? 'it has no score' : own.state}. ${own.why ?? ''}`.trim());
    }
    if (own.must_pass_failures > 0) {
      return hard(`must pass and did not: ${own.must_pass_cases.join(', ') || own.must_pass_failures}`);
    }
    const soft = own.fell_short.map((why) => ({ task, why, canBeOverridden: true }));
    // A suite that the current version does not have, or could not finish, gives nothing to compare with.
    const before = current?.suites[task];
    if (
      before?.state === 'done' &&
      before.score !== null &&
      own.score < before.score - own.bars.max_drop - 1e-9
    ) {
      const why = `${percent(own.score)} is more than ${percent(own.bars.max_drop)} under the current version's ${percent(before.score)}`;
      soft.push({ task, why, canBeOverridden: true });
    }
    return soft;
  });
}

export function table(mine: Side, current: Side | null): string {
  return [
    '| Suite | State | Score | Current version | Must pass and did not | Cost |',
    '|---|---|---|---|---|---|',
    ...Object.entries(mine.suites).map(([task, one]) => {
      const before = current?.suites[task];
      const cost = one.cost_micros + (before?.cost_micros ?? 0);
      return `| ${task} | ${one.state} | ${percent(one.score)} | ${percent(before?.score ?? null)} | ${one.must_pass_failures} | ${dollars(cost)} |`;
    }),
    '',
    ...Object.entries(mine.suites).flatMap(([name, one]) => {
      const missed = (keys: readonly string[] | undefined) =>
        keys?.map((key) => key.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 128)).join(', ') || 'none';
      const before = current?.suites[name];
      if (!one.missed_cases?.length && !before?.missed_cases?.length) return [];
      return [
        `- ${name} missed cases — candidate: ${missed(one.missed_cases)}. Current: ${before?.missed_cases ? missed(before.missed_cases) : 'unavailable'}.`,
      ];
    }),
    `All of it cost ${dollars(mine.cost_micros + (current?.cost_micros ?? 0))}.`,
  ].join('\n');
}

export interface Comment {
  readonly body: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly user: { readonly login: string } | null;
}

/** The words of whoever overrides the gate for this commit, with their name. Whether they may is asked apart. */
export function overridesIn(comments: readonly Comment[], commit: string): { by: string; reason: string }[] {
  return comments.flatMap(({ body, created_at, updated_at, user }) => {
    const [, of = '', reason = ''] =
      /^\/override-evaluation\s+([0-9a-f]{12,40})\s+([\s\S]{10,})$/.exec(body.trim()) ?? [];
    if (of === '' || !commit.startsWith(of) || user === null || created_at !== updated_at) return [];
    return [{ by: user.login, reason: reason.trim() }];
  });
}

async function override(commit: string): Promise<{ by: string; reason: string } | null> {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN, PULL_REQUEST } = process.env;
  if (!PULL_REQUEST || !GITHUB_TOKEN) return null;
  const get = async (path: string): Promise<unknown> => {
    const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}${path}`, {
      headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${path}`);
    return response.json();
  };
  const comments: Comment[] = [];
  for (let page = 1; ; page += 1) {
    const some = (await get(`/issues/${PULL_REQUEST}/comments?per_page=100&page=${page}`)) as Comment[];
    comments.push(...some);
    if (some.length < 100) break;
  }
  for (const one of overridesIn(comments, commit).reverse()) {
    const { permission } = (await get(`/collaborators/${encodeURIComponent(one.by)}/permission`)) as {
      permission: string;
    };
    if (permission === 'admin') return one;
    say('warning', `${one.by} is no administrator and cannot override the evaluation`);
  }
  return null;
}

if (import.meta.main) {
  const [first = '', second = '', third = ''] = process.argv.slice(2);
  const isNightly = first === '--nightly';
  if (!existsSync(second)) throw new Error(`There is no outcome to judge: ${second || 'no file was named'}`);
  const mine = readSide(second);
  const current = !isNightly && third !== '' && existsSync(third) ? readSide(third) : null;
  const tasks = isNightly ? Object.keys(mine.suites) : (JSON.parse(first) as string[]);
  const findings = judgeSides(tasks, mine, current);
  summarize(`### Evaluations\n\n${table(mine, current)}\n`);
  for (const { task, why } of findings) summarize(`- **${task}**: ${why}`);
  if (tasks.length === 0)
    findings.push({ task: 'nothing', why: 'no suite has a case', canBeOverridden: false });

  const commit = process.env.CHANGE_COMMIT ?? git('rev-parse', 'HEAD').trim();
  const soft = findings.filter((one) => one.canBeOverridden);
  const allowed = soft.length > 0 && !isNightly ? await override(commit) : null;
  if (allowed !== null) {
    summarize(
      `\n${allowed.by} lets ${soft.length} of these through: ${allowed.reason.replaceAll(/\s+/g, ' ')}`,
    );
  }
  finish(
    findings
      .filter((one) => !one.canBeOverridden || allowed === null)
      .map(
        ({ task, why, canBeOverridden }) =>
          `${task}: ${why}${canBeOverridden ? '' : ' (nobody can override this)'}`,
      ),
    'The suites passed.',
  );
}
