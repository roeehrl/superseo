/**
 * What people do on a repository of the organization: issues, pull requests, discussions and releases. Chapter 12
 * sections 3, 4.2 and 5, chapter 15 section 7.5. As the notices of the App come, and in a daily sweep that finds what
 * a lost notice told.
 *
 * It reads what changed since the newest day it has numbers of, so a run that comes twice finds the same and writes
 * nothing. Who gave a star is not read, and not kept.
 */
import { sql } from 'kysely';
import { z } from 'zod';
import { addDays, localTime } from '../api.ts';
import { type Point, writePoints } from '../collecting/index.ts';
import { defineJob } from '../define.ts';
import { followConversations } from '../github_jobs/conversations.ts';
import { findUnreported } from '../github_jobs/list-entries.ts';
import { followOwnPulls } from '../github_jobs/own-pulls.ts';
import { cameBack, cameBackPoints, isMeasured, responsePoints } from '../github_jobs/people.ts';
import {
  type RepositoryPayload,
  type RepositoryToRead,
  readRepository,
  repositoryPayload,
} from '../github_jobs/reading.ts';
import {
  followReleases,
  lookAtGates,
  newReleases,
  readReleases,
  releasePoints,
} from '../github_jobs/releases.ts';
import { type Thread, threadShape, threadsShape, wholeThreads } from '../github_jobs/threads.ts';

/** The window of every measure that is made of these. */
const firstDays = 28;

/** The first day to read: the newest one with a number was not over then, nor was all of it told on that day. */
const firstDay = ({ ctx, org_id, product_id, repository }: RepositoryToRead, today: string) =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const { rows } = await sql<{ day: string | null }>`
      select max(day)::text as day from metric_snapshots
      where org_id = ${org_id} and product_id = ${product_id} and metric_key = 'github.outside_issues'
        and dimensions ->> 'repository' = ${repository}`.execute(trx);
    const last = rows[0]?.day ?? null;
    return last === null ? addDays(today, 1 - firstDays) : addDays(last, -1);
  });

async function threadsOf(
  { ask, repository }: RepositoryToRead,
  method: 'repository_issues' | 'repository_discussions',
  since: string,
): Promise<Thread[]> {
  const found = new Map<number, Thread>();
  let cursor: string | null = null;
  do {
    const answer: z.infer<typeof threadsShape> = await ask(
      method,
      { repository, since, cursor },
      threadsShape,
    );
    for (const thread of answer.threads) found.set(thread.number, thread);
    cursor = answer.next_cursor;
  } while (cursor !== null);
  return [...found.values()];
}

/**
 * Their permission is granted apart. Without it GitHub refuses, which would look like a fault of the connection, so
 * they are not asked for and the rest of the repository is read all the same.
 */
async function discussionsOf(at: RepositoryToRead, since: string): Promise<Thread[]> {
  const { ctx, org_id, connection_id } = at;
  const { scopes } = await ctx.inOrg(org_id, ({ trx }) =>
    trx
      .selectFrom('connections')
      .select('scopes')
      .where('org_id', '=', org_id)
      .where('id', '=', connection_id)
      .executeTakeFirstOrThrow(),
  );
  return scopes.some((scope) => scope.startsWith('discussions:'))
    ? threadsOf(at, 'repository_discussions', since)
    : [];
}

const dayOf = (moment: string): string => moment.slice(0, 10);

const byAuthorShape = z.object({ pull_requests: z.array(threadShape), is_whole: z.boolean() });

/**
 * The people from outside whose first pull request was merged in these days, by the day of it. GitHub says of a thread
 * what its author is now, so somebody who is new is found by all that they opened here.
 */
async function newContributors(
  { ask, repository }: RepositoryToRead,
  threads: readonly Thread[],
  from: string,
): Promise<Map<string, number>> {
  const authors = new Set(
    threads.flatMap(({ kind, merged_at, author, author_is_bot, is_outside }) =>
      kind === 'pull_request' &&
      merged_at !== null &&
      dayOf(merged_at) >= from &&
      is_outside &&
      !author_is_bot
        ? (author ?? [])
        : [],
    ),
  );
  const perDay = new Map<string, number>();
  for (const author of [...authors].sort()) {
    const all = await ask('pull_requests_by_author', { repository, author }, byAuthorShape);
    // The newest come first. Who opened more than one answer holds is not new.
    if (!all.is_whole) continue;
    const [first] = all.pull_requests.flatMap(({ merged_at }) => merged_at ?? []).sort();
    if (first === undefined || dayOf(first) < from) continue;
    perDay.set(dayOf(first), (perDay.get(dayOf(first)) ?? 0) + 1);
  }
  return perDay;
}

function countsOf(
  repository: string,
  threads: readonly Thread[],
  newOnes: ReadonlyMap<string, number>,
  { from, to }: { readonly from: string; readonly to: string },
): Point[] {
  const opened = (kind: Thread['kind'], day: string) =>
    threads.filter(
      (thread) =>
        thread.kind === kind &&
        thread.is_outside &&
        !thread.author_is_bot &&
        dayOf(thread.created_at) === day,
    ).length;
  const points: Point[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    // A product may have more than one repository, and their numbers are added up.
    const of = { day, dimensions: { repository }, provisional: day === to };
    points.push(
      { ...of, metric: 'github.outside_issues', value: opened('issue', day) },
      { ...of, metric: 'github.outside_prs', value: opened('pull_request', day) },
      { ...of, metric: 'github.new_contributors', value: newOnes.get(day) ?? 0 },
    );
  }
  return points;
}

/** The source of the daily numbers of this repository, whose own run keeps where each of them came from. */
const numbersOf = ({ ctx, org_id, product_id, repository }: RepositoryToRead) =>
  ctx.inOrg(org_id, ({ trx }) =>
    trx
      .selectFrom('metric_sources')
      .select('id')
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .where('source', '=', 'github_repository')
      .where((eb) => eb(eb.fn<string>('lower', ['target']), '=', repository.toLowerCase()))
      .where('is_on', '=', true)
      .executeTakeFirst(),
  );

/**
 * A new release is read at once by the job of the daily numbers, which does what follows from it. Where nobody collects
 * those numbers, its tag is kept here, so that the gates find it, and what follows is done here.
 */
async function followNewest(at: RepositoryToRead, today: string): Promise<void> {
  const { ctx, org_id, product_id, source_id, repository } = at;
  const releases = await readReleases(at, repository, 'newest');
  const numbers = await numbersOf(at);
  const isReleased = await ctx.inOrg(org_id, async (inner) => {
    const call = { ...inner, orgId: org_id };
    const fresh = await newReleases(call, { product_id, repository }, releases);
    if (numbers !== undefined) {
      if (fresh.length === 0) return false;
      await call.enqueue({
        kind: 'collect.github_repository',
        payload: { metric_source_id: numbers.id },
        key: `collect.github_repository:${numbers.id}`,
      });
      return false;
    }
    await writePoints(
      call,
      { product_id, time_zone: 'UTC', kind: 'collect.github_repository', provider: 'github' },
      releasePoints(repository, releases, today),
    );
    await followReleases(ctx, call, { product_id, product_source_id: source_id }, fresh);
    return fresh.length > 0;
  });
  if (isReleased) await lookAtGates(ctx, org_id, product_id);
}

export default defineJob<RepositoryPayload>({
  kind: 'collect.github_activity',
  payload: repositoryPayload,
  run: (ctx, payload) =>
    readRepository(ctx, payload, async (at) => {
      const { org_id, product_id, repository } = at;
      const today = localTime(ctx.now, 'UTC').date;
      const from = await firstDay(at, today);
      const since = `${from}T00:00:00Z`;
      const look = wholeThreads(at);
      const issues = await threadsOf(at, 'repository_issues', since);
      const threads = [...issues, ...(await discussionsOf(at, since))];
      const newOnes = await newContributors(at, issues, from);
      const newest = isMeasured(cameBack.days_90)
        ? await threadsOf(at, 'repository_issues', `${addDays(today, 1 - 90)}T00:00:00Z`)
        : [];

      // Before the numbers: they say how far the reading came, and a run that is cut begins there again.
      await followConversations(at, threads, look);
      await followNewest(at, today);
      const points = [
        ...countsOf(repository, threads, newOnes, { from, to: today }),
        ...(await responsePoints(at, issues, look)),
        ...cameBackPoints(repository, newest, today),
      ];
      await ctx.inOrg(org_id, (call) =>
        writePoints(call, { product_id, time_zone: 'UTC', kind: 'collect.github_activity' }, points),
      );
      const waits = await followOwnPulls(at);
      await findUnreported(at);
      return waits;
    }),
});
