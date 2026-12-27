/**
 * How the rows of Google Analytics become values. Chapter 15 sections 4.2, 7.2, 7.4 and 9.1.
 *
 * Visits are split by channel, source and tag, and the total of a day is read by itself. Credit for a key event moves
 * for up to 12 days, so a split that a later answer no longer has is set to zero, or it would be counted in two places.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { addDays, isCurrent } from '../api.ts';
import type { Point } from '../collecting/index.ts';

const truncatedShape = z.array(
  z.object({
    before: z.string().nullable(),
    ranges: z.array(z.object({ from: z.string().nullable(), to: z.string().nullable() })),
  }),
);
const aboutShape = z.object({
  time_zone: z.string().nullable(),
  is_cut_off: z.boolean(),
  truncated: truncatedShape,
  continue_at: z.iso.datetime().nullable(),
  is_thresholded: z.boolean(),
});
const arrival = {
  date: z.iso.date(),
  channel: z.string(),
  source: z.string().nullable(),
  tag: z.string().nullable(),
};
export const totalsShape = aboutShape.extend({
  days: z.array(z.object({ date: z.iso.date(), sessions: z.number(), key_events: z.number() })),
});
export const sessionsShape = aboutShape.extend({
  rows: z.array(z.object({ ...arrival, is_assistant: z.boolean(), sessions: z.number() })),
});
export const keyEventsShape = aboutShape.extend({
  rows: z.array(z.object({ ...arrival, event: z.string(), key_events: z.number() })),
});
type Totals = z.infer<typeof totalsShape>;
type Sessions = z.infer<typeof sessionsShape>;
type KeyEvents = z.infer<typeof keyEventsShape>;

export interface Stretch {
  readonly from: string;
  readonly to: string;
}
/** Some days with both of their reports. Null: Google has more rows of this one day than it gives. */
export interface Part extends Stretch {
  readonly sessions: Sessions | null;
  readonly key_events: KeyEvents | null;
}

/** The days that Google holds back, whole or in part. They are missing, and not zero. */
const isHeldBack =
  (truncated: z.infer<typeof truncatedShape>) =>
  (day: string): boolean =>
    truncated.some(
      ({ before, ranges }) =>
        (before !== null && day < before) ||
        ranges.some(({ from, to }) => (from === null || day >= from) && (to === null || day <= to)),
    );

/** Analytics settles visits for two days, and credit for a key event for twelve. */
const settles = { visits: 2, key_events: 12 } as const;

const metrics = ['site.sessions', 'site.sessions_ai', 'site.key_events', 'placement.visits'] as const;
type Metric = (typeof metrics)[number];
type Dimensions = Readonly<Record<string, string>>;

/** What is kept of these days already, and the links of the product by their tags. */
export interface Known {
  readonly splits: readonly {
    readonly metric: Metric;
    readonly day: string;
    readonly dimensions: Dimensions;
    readonly value: number | null;
  }[];
  /** The placement of each tag. Null: the post is not recorded yet. */
  readonly placements: ReadonlyMap<string, string | null>;
}

export async function knownOf(
  { trx, orgId }: PortCall<Trx>,
  productId: string,
  parts: readonly Stretch[],
): Promise<Known> {
  const from = parts.map((part) => part.from).sort()[0];
  const to = parts
    .map((part) => part.to)
    .sort()
    .at(-1);
  const links = await trx
    .selectFrom('links')
    .select(['tag', 'placement_id'])
    .where('org_id', '=', orgId)
    .where('product_id', '=', productId)
    // A store counts what its own tokens bring.
    .where('form', '<>', 'store_token')
    .execute();
  const { rows } = await sql<{ metric: Metric; day: string; dimensions: Dimensions; value: string | null }>`
    select s.metric_key as metric, s.day::text as day, s.dimensions, s.value
    from metric_snapshots s
    where s.org_id = ${orgId} and s.product_id = ${productId} and s.source = 'analytics'
      and s.metric_key = any(${[...metrics]}::text[]) and s.dimensions <> '{}'::jsonb
      and s.day between ${from ?? null}::date and ${to ?? null}::date and ${isCurrent}`.execute(trx);
  return {
    splits: rows.map((row) => ({ ...row, value: row.value === null ? null : Number(row.value) })),
    placements: new Map(links.map(({ tag, placement_id }) => [tag, placement_id])),
  };
}

/** The word of Google Analytics where it knows none. */
const none = '(not set)';

const keyOf = (metric: Metric, day: string, dimensions: Dimensions): string =>
  JSON.stringify([metric, day, Object.entries(dimensions).sort(([a], [b]) => (a < b ? -1 : 1))]);

export function visitPoints(totals: Totals, parts: readonly Part[], known: Known, today: string): Point[] {
  const time_zone = totals.time_zone ?? undefined;
  const isMissing = isHeldBack(totals.truncated);
  const isOpen = (metric: Metric, day: string) =>
    day >= addDays(today, -(metric === 'site.key_events' ? settles.key_events : settles.visits));
  const found = new Map<string, Point & { value: number }>();
  const add = (metric: Metric, day: string, dimensions: Dimensions, value: number) => {
    const key = keyOf(metric, day, dimensions);
    const before = found.get(key)?.value ?? 0;
    const provisional = isOpen(metric, day);
    found.set(key, {
      metric,
      day,
      dimensions,
      value: before + value,
      provisional,
      ...(time_zone === undefined ? {} : { time_zone }),
    });
  };
  // A day that was kept by its tag before the post was recorded goes on under it: both would be counted.
  const byTag = new Set(
    known.splits.flatMap(({ metric, day, dimensions }) =>
      metric === 'placement.visits' && dimensions.tag !== undefined ? [`${day} ${dimensions.tag}`] : [],
    ),
  );
  const withheld: Point[] = [];

  for (const { from, to, sessions, key_events } of parts) {
    const isGiven = (day: string, report: Sessions | KeyEvents) =>
      !isMissing(day) && !isHeldBack(report.truncated)(day);
    for (const day of totals.days) {
      if (day.date < from || day.date > to || isMissing(day.date)) continue;
      add('site.sessions', day.date, {}, day.sessions);
      add('site.key_events', day.date, {}, day.key_events);
      // The whole day was read, and no assistant is in it. Where small rows were held back, nobody knows.
      if (sessions !== null && isGiven(day.date, sessions) && !sessions.is_thresholded) {
        add('site.sessions_ai', day.date, {}, 0);
      }
    }
    for (const row of sessions?.rows ?? []) {
      if (sessions === null || !isGiven(row.date, sessions)) continue;
      const { date, channel, source, tag } = row;
      const by = { channel, source: source ?? none, tag: tag ?? none };
      add('site.sessions', date, by, row.sessions);
      if (row.is_assistant) {
        add('site.sessions_ai', date, {}, row.sessions);
        add('site.sessions_ai', date, { source: by.source }, row.sessions);
      }
      const own = tag?.toLowerCase();
      if (own === undefined || !known.placements.has(own)) continue;
      const placement = known.placements.get(own) ?? null;
      const isTag = placement === null || byTag.has(`${date} ${own}`);
      add('placement.visits', date, isTag ? { tag: own } : { placement }, row.sessions);
    }
    for (const row of key_events?.rows ?? []) {
      if (key_events === null || !isGiven(row.date, key_events)) continue;
      const { date, event, channel, source, tag } = row;
      add(
        'site.key_events',
        date,
        { event, channel, source: source ?? none, tag: tag ?? none },
        row.key_events,
      );
    }
    for (const { metric, day, dimensions, value } of known.splits) {
      const report = metric === 'site.key_events' ? key_events : sessions;
      if (day < from || day > to || value === null || value === 0) continue;
      if (report === null || !isGiven(day, report) || found.has(keyOf(metric, day, dimensions))) continue;
      if (!report.is_thresholded) add(metric, day, dimensions, 0);
      else {
        const provisional = isOpen(metric, day);
        withheld.push({
          metric,
          day,
          dimensions,
          withheld: true,
          provisional,
          ...(time_zone === undefined ? {} : { time_zone }),
        });
      }
    }
  }
  return [...found.values(), ...withheld];
}
