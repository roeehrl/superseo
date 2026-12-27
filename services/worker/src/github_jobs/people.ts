/**
 * How people from outside are met on a repository: the hours to the first answer of a member, and how many came back.
 * Chapter 12 section 7. Only the numbers are kept, and never who it was.
 *
 * They are written once the metrics manifest has their lines: a value whose metric is in no catalog could be read by
 * nobody. Until then nothing more is asked of GitHub for them.
 */
import { metricOfKey } from '@superseo/api-contract/manifest/metrics';
import { sql } from 'kysely';
import { addDays } from '../api.ts';
import type { Point } from '../collecting/index.ts';
import type { RepositoryToRead } from './reading.ts';
import { byItsPeople, type LookAt, type Thread } from './threads.ts';

/** Hours from the opening of an issue or a pull request to the first comment of a member. The median is read. */
export const firstResponse = 'github.first_response_hours';
/** People from outside who opened two or more issues or pull requests in these days, as a count of today. */
export const cameBack = {
  days_28: 'github.returning_people_28d',
  days_90: 'github.returning_people_90d',
} as const;

export const isMeasured = (metric: string): boolean => metricOfKey(metric) !== undefined;

const hourMs = 3_600_000;
const isTheirs = ({ kind, is_outside, author_is_bot }: Thread): boolean =>
  kind !== 'discussion' && is_outside && !author_is_bot;

/** The threads whose first answer was measured already. It never changes, so they are not read again. */
const measuredOf = ({ ctx, org_id, product_id, repository }: RepositoryToRead) =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const { rows } = await sql<{ thread: string }>`
      select distinct dimensions ->> 'thread' as thread from metric_snapshots
      where org_id = ${org_id} and product_id = ${product_id} and metric_key = ${firstResponse}
        and dimensions ->> 'repository' = ${repository}`.execute(trx);
    return new Set(rows.map(({ thread }) => thread));
  });

/** One value for each thread that a member answered, on the day on which it was opened. */
export async function responsePoints(
  at: RepositoryToRead,
  changed: readonly Thread[],
  look: LookAt,
): Promise<Point[]> {
  if (!isMeasured(firstResponse)) return [];
  const measured = await measuredOf(at);
  const points: Point[] = [];
  for (const thread of changed.filter(isTheirs)) {
    if (measured.has(String(thread.number))) continue;
    // The reviews of a pull request are not in the number of its comments.
    if (thread.comments === 0 && thread.kind !== 'pull_request') continue;
    const whole = await look(thread);
    const first = byItsPeople(whole?.comments ?? [])[0];
    if (first === undefined) continue;
    const hours = (Date.parse(first.created_at) - Date.parse(thread.created_at)) / hourMs;
    points.push({
      metric: firstResponse,
      day: thread.created_at.slice(0, 10),
      value: Math.max(0, hours).toFixed(2),
      dimensions: { repository: at.repository, thread: thread.number },
    });
  }
  return points;
}

/** `threads`: every issue and pull request that changed in the last 90 days, those opened in them among them. */
export function cameBackPoints(repository: string, threads: readonly Thread[], today: string): Point[] {
  const within = (days: number): number => {
    const from = addDays(today, 1 - days);
    const opened = new Map<string, number>();
    for (const { author, created_at } of threads.filter(isTheirs)) {
      if (author === null || created_at.slice(0, 10) < from) continue;
      opened.set(author, (opened.get(author) ?? 0) + 1);
    }
    return [...opened.values()].filter((times) => times > 1).length;
  };
  return [
    { metric: cameBack.days_28, day: today, value: within(28), dimensions: { repository } },
    { metric: cameBack.days_90, day: today, value: within(90), dimensions: { repository } },
  ].filter(({ metric }) => isMeasured(metric));
}
