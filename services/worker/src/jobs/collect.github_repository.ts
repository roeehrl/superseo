/**
 * Stars with their history, forks and release downloads of a repository. Chapter 12 section 4.2, chapter 15 sections
 * 4.2 and 7.5. Daily, on the notice of a star, and the history again in the first run of each week from Sunday.
 *
 * GitHub gives how many stars each day brought. The number at the end of a day is the one of now without what came
 * later. A star that was taken back is in no day, so a day that has a number keeps it. Who gave one is never asked.
 */
import { json } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { addDays } from '../api.ts';
import { type CollectorRun, collectNumbers, type Point, UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import type { AnyJob, Later } from '../define.ts';
import {
  followReleases,
  isOfRepository,
  lookAtGates,
  newReleases,
  type Release,
  readReleases,
  releasePoints,
} from '../github_jobs/releases.ts';

const factsShape = z
  .object({
    stars: z.number(),
    forks: z.number(),
    watchers: z.number().optional(),
    created_at: z.string().optional(),
  })
  .nullable();
const historyShape = z.object({
  days: z.array(z.object({ day: z.string(), stars: z.number() })),
  next_cursor: z.string().nullable(),
});

/** GitHub's weeks begin on a Sunday. */
const weekOf = (day: string): string => addDays(day, -new Date(`${day}T00:00:00Z`).getUTCDay());

/** The history has to be read: nobody read it yet, or the last good run was in the week before. */
const isHistoryDue = ({ source, days }: CollectorRun): boolean =>
  source.last_ok_at === null || weekOf(source.last_ok_at.toISOString().slice(0, 10)) < weekOf(days.to);

/** Stars gained on each day. The first time all of it, and later what the runs since the last good one left out. */
async function readHistory(run: CollectorRun): Promise<Map<string, number>> {
  const { source } = run;
  const since =
    source.last_ok_at === null
      ? {}
      : { since: addDays(weekOf(source.last_ok_at.toISOString().slice(0, 10)), -7) };
  const gained = new Map<string, number>();
  let cursor: string | null = null;
  do {
    const answer: z.infer<typeof historyShape> = await run.ask(
      'repository_star_history',
      { repository: source.target, ...since, cursor },
      historyShape,
    );
    for (const { day, stars } of answer.days) gained.set(day, stars);
    cursor = answer.next_cursor;
  } while (cursor !== null);
  return gained;
}

/** The days that have a number already: it was read on that day, and a history does not know better. */
const daysWithStars = ({ ctx, org_id, product_id, source }: CollectorRun): Promise<ReadonlySet<string>> =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const rows = await trx
      .selectFrom('metric_snapshots')
      .select('day')
      .distinct()
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .where('metric_key', '=', 'github.stars')
      .where(isOfRepository(source.target))
      .execute();
    return new Set(rows.map(({ day }) => String(day)));
  });

function historyPoints(
  dimensions: { readonly repository: string },
  stars: number,
  gained: ReadonlyMap<string, number>,
  today: string,
  known: ReadonlySet<string>,
): Point[] {
  const points: Point[] = [];
  let total = stars;
  for (const day of [...gained.keys()].sort().reverse()) {
    if (day < today && !known.has(day))
      points.push({ metric: 'github.stars', day, value: total, dimensions });
    total = Math.max(0, total - (gained.get(day) ?? 0));
  }
  return points;
}

interface Answer {
  readonly stars: number;
  readonly forks: number;
  readonly watchers?: number | undefined;
  readonly created_at?: string | undefined;
  readonly releases: readonly Release[];
  readonly gained: ReadonlyMap<string, number>;
  readonly known: ReadonlySet<string>;
  /** Found before the rows of this reading are written. */
  readonly fresh: readonly string[];
}

const reading = collectNumbers<Answer>({
  kind: 'collect.github_repository',
  async read(run) {
    const { ctx, org_id, product_id, source } = run;
    const facts = await run.ask('repository', { repository: source.target }, factsShape);
    if (facts === null) throw new UnreadableError(`GitHub shows no repository ${source.target}`);
    const releases = await readReleases(run, source.target, 'all');
    const gained = isHistoryDue(run) ? await readHistory(run) : new Map<string, number>();
    const fresh = await ctx.inOrg(org_id, (call) =>
      newReleases({ ...call, orgId: org_id }, { product_id, repository: source.target }, releases),
    );
    return { ...facts, releases, gained, known: await daysWithStars(run), fresh };
  },
  // A product may have more than one repository. Each number says of which it is, and who reads them adds them up.
  points: (
    { stars, forks, created_at, releases, gained, known },
    { days: { to: today }, source: { target: repository } },
  ) => {
    const createdDay =
      created_at !== undefined && /^\d{4}-\d{2}-\d{2}/.test(created_at) ? created_at.slice(0, 10) : undefined;
    const starDimensions = {
      repository,
      ...(createdDay === undefined ? {} : { created_at: createdDay }),
    };
    return [
      { metric: 'github.stars', day: today, value: stars, dimensions: starDimensions },
      { metric: 'github.forks', day: today, value: forks, dimensions: { repository } },
      ...historyPoints({ repository }, stars, gained, today, known),
      ...releasePoints(repository, releases, today),
    ];
  },
  also: async (call, { fresh, watchers, created_at }, run) => {
    const { ctx, org_id, product_id, product_source } = run;
    // `github.watchers` cannot be inserted into `metric_snapshots` yet: `metric_def_key` FK requires declaring it in `manifest/metrics.ts` and seeding `metric_defs`.
    if (product_source !== null && (watchers !== undefined || created_at !== undefined)) {
      const metadata = {
        ...(watchers === undefined ? {} : { watchers }),
        ...(created_at === undefined ? {} : { created_at }),
      };
      await call.trx
        .updateTable('product_sources')
        .set({ learned: sql`coalesce(learned, '{}'::jsonb) || ${json(metadata)}::jsonb` as never })
        .where('org_id', '=', org_id)
        .where('id', '=', product_source.id)
        .execute();
    }
    await followReleases(
      ctx,
      { ...call, orgId: org_id },
      { product_id, product_source_id: product_source?.id ?? null },
      fresh,
    );
  },
});

const payloadShape = z.object({ org_id: z.uuid(), metric_source_id: z.uuid() });

export default {
  ...reading,
  // The gates are looked at in transactions of their own, once what was read stands.
  async run(ctx: JobContext, payload: never): Promise<Later | undefined> {
    const waits = await reading.run(ctx, payload);
    if (waits !== undefined) return waits;
    const { org_id, metric_source_id } = payloadShape.parse(payload);
    const source = await ctx.inOrg(org_id, ({ trx }) =>
      trx
        .selectFrom('metric_sources')
        .select('product_id')
        .where('org_id', '=', org_id)
        .where('id', '=', metric_source_id)
        .executeTakeFirst(),
    );
    if (source !== undefined) await lookAtGates(ctx, org_id, source.product_id);
    return undefined;
  },
} satisfies AnyJob;
