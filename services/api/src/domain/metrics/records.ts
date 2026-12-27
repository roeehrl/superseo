/**
 * The numbers that the platform counts from its own records: no collector writes them, so they are read where
 * they are kept, and lineage opens the records themselves. Chapter 15 sections 7.3 to 7.9.
 *
 * Each reader answers one row for each record, on the day it happened in the time zone of the organization.
 */
import type { Days } from '@superseo/api-contract/ops/main/metric';
import type { Trx } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';
import { runwayDays } from '../runway/index.ts';
import { type DayRow, dimensionsOf, isCurrent } from './rows.ts';

interface Asked {
  readonly orgId: string;
  readonly now: Date;
  readonly today: string;
  readonly timeZone: string;
  readonly days: Days;
}

interface RecordRow {
  metric?: string;
  product_id: string | null;
  source?: string;
  at: Date;
  day: string;
  dimensions: unknown;
  value: string | number | null;
  text_value?: string | null;
  /** What a person entered: when, by whom and the words beside it. */
  entered_at?: Date;
  entered_by?: string | null;
  entered_via_login_id?: string | null;
  note?: string | null;
  provisional?: boolean;
  kind: string;
  id: string;
}

type Reader = (trx: Trx, asked: Asked, metric: string) => Promise<RecordRow[]>;

/** The rows of a select that names `at`, on the days that are asked for. */
const reader =
  (select: (asked: Asked, metric: string) => RawBuilder<unknown>): Reader =>
  async (trx, asked, metric) => {
    const { timeZone, days } = asked;
    const { rows } = await sql<RecordRow>`
      select r.*, (r.at at time zone ${timeZone})::date as day from (${select(asked, metric)}) r
      where (r.at at time zone ${timeZone})::date between ${days.from}::date and ${days.to}::date
      order by r.at, r.id`.execute(trx);
    return rows;
  };

/** Items that left by themselves under a standing approval. */
const releasedStanding = reader(
  ({ orgId }) => sql`
    select a.product_id, a.used_at as at, 1 as value, 'approval' as kind, a.id,
      jsonb_strip_nulls(jsonb_build_object('kind', a.standing_kind, 'place', v.name)) as dimensions
    from approvals a left join venues v on v.id = a.venue_id
    where a.org_id = ${orgId} and a.kind = 'standing' and a.state = 'used'`,
);

/** Requests for an item inside an active standing approval that still could not leave by itself. */
const heldForPerson = reader(
  ({ orgId }) => sql`
    select a.product_id, a.created_at as at, 1 as value, 'approval' as kind, a.id,
      jsonb_build_object('reason', case a.waits_because when 'agent_text' then 'writer' else a.waits_because end)
        as dimensions
    from approvals a
    where a.org_id = ${orgId} and a.held_under_id is not null
      and a.waits_because in ('check', 'second_reader', 'agent_text')`,
);

const decidedByDefault = reader(
  ({ orgId }) => sql`
    select e.product_id, e.at, 1 as value, e.record_kind as kind, e.record_id as id,
      jsonb_build_object('kind', e.record_kind) as dimensions
    from events e where e.org_id = ${orgId} and e.name = 'decision.defaulted'`,
);

/** The hours that a request waited until a person approved it or sent it back. */
const requestWait = reader(
  ({ orgId }) => sql`
    select a.product_id, a.decided_at as at, 'approval' as kind, a.id, '{}'::jsonb as dimensions,
      extract(epoch from a.decided_at - a.created_at) / 3600 as value
    from approvals a
    where a.org_id = ${orgId} and a.kind <> 'standing' and a.decided_at is not null`,
);

/** An outcome that a person recorded on a lead. What `metric.value_record` enters is a snapshot. */
const outcomes = reader(
  ({ orgId }, metric) => sql`
    select l.product_id, 'person' as source, 1 as value, 'lead_event' as kind, e.id, '{}'::jsonb as dimensions,
      'outcome.' || e.outcome_type as metric, e.happened_at as entered_at, e.done_by as entered_by,
      e.done_via_login_id as entered_via_login_id, e.note,
      coalesce(e.outcome_on::timestamp at time zone o.time_zone, e.happened_at) as at
    from lead_events e join leads l on l.org_id = e.org_id and l.id = e.lead_id
      join organizations o on o.id = e.org_id
    where e.org_id = ${orgId} and e.kind = 'outcome_recorded'
      and (${metric} = 'outcome.*' or e.outcome_type = ${metric.slice('outcome.'.length)})`,
);

/** People who answered: each once under a placement, and each mail thread once. No bounce, no automatic answer. */
const conversations = reader(
  ({ orgId }) => sql`
    select * from (
      select distinct on (r.placement_id, coalesce(r.author_handle, r.id::text))
        r.product_id, 'network' as source, coalesce(r.posted_at, r.seen_at) as at, 1 as value,
        'opportunity' as kind, r.id, jsonb_build_object('through', 'placement') as dimensions
      from opportunities r
      where r.org_id = ${orgId} and r.origin = 'reply' and r.placement_id is not null
        and r.reply_kind is distinct from 'moderator_note'
      order by r.placement_id, coalesce(r.author_handle, r.id::text), coalesce(r.posted_at, r.seen_at)) p
    union all
    select * from (
      select distinct on (coalesce(e.thread_id, e.lead_id))
        l.product_id, 'mailbox', e.happened_at, 1, 'lead_event', e.id, jsonb_build_object('through', 'mail')
      from lead_events e join leads l on l.org_id = e.org_id and l.id = e.lead_id
      where e.org_id = ${orgId} and e.kind = 'reply_received'
        and (e.reply_kind is null or e.reply_kind not in ('bounce', 'out_of_office'))
      order by coalesce(e.thread_id, e.lead_id), e.happened_at) m`,
);

/** Clicks on the organization's own short links, without those that were judged automatic. */
const shortLinks = reader(
  ({ orgId }) => sql`
    select c.product_id, (c.day::timestamp at time zone o.time_zone) as at, c.clicks - c.clicks_automatic as value,
      'link' as kind, l.id, jsonb_strip_nulls(jsonb_build_object('placement', l.placement_id, 'tag', l.tag)) as dimensions
    from link_clicks c join links l on l.org_id = c.org_id and l.id = c.link_id
      join organizations o on o.id = c.org_id
    where c.org_id = ${orgId}`,
);

const placementLive = reader(
  ({ orgId }) => sql`
    select p.product_id, case p.verified_by when 'person' then 'person' else 'listener' end as source,
      coalesce(p.last_checked_at, p.live_verified_at, p.removed_at, p.created_at) as at,
      case when p.state = 'live' then 1 else 0 end as value, 'placement' as kind, p.id,
      jsonb_build_object('placement', p.id) as dimensions, p.state as text_value
    from placements p where p.org_id = ${orgId} and p.state <> 'recorded'`,
);

/** How many reviews a store has, on each day that it got one. */
const storeReviews = reader(
  ({ orgId }) => sql`
    select r.product_id, 'store' as source, r.written_at as at, 'store_review' as kind, r.id,
      count(*) over (partition by r.product_id, r.store order by r.written_at, r.id) as value,
      jsonb_build_object('store', r.store) as dimensions
    from store_reviews r where r.org_id = ${orgId}`,
);

/** Each coding agent that was asked to install the product: 1 where it did. */
const trials = reader(
  ({ orgId }) => sql`
    select t.product_id, 'coding_agent' as source, t.finished_at as at, 'agent_trial' as kind, t.id,
      case when t.result = 'succeeded' then 1 else 0 end as value,
      jsonb_build_object('agent', t.agent) as dimensions
    from agent_trials t
    where t.org_id = ${orgId} and t.kind = 'install' and t.finished_at is not null and t.result is not null`,
);

/**
 * A place in a results page. A reading that differs from the last is not confirmed until it was seen on two days,
 * and one that Search Console contradicts is not shown (15 section 8.2).
 */
const ranks = (kind: 'web_rank' | 'store_rank', source: string) =>
  reader(
    ({ orgId }) => sql`
      select s.product_id, ${source} as source, coalesce(s.asked_at, s.sampled_at) as at, 'sample' as kind, s.id,
        s.position as value, case when s.position is null then 'not in the results that were read' end as text_value,
        not s.confirmed as provisional,
        jsonb_strip_nulls(jsonb_build_object('query', q.text, 'engine', s.engine,
          'country', s.setting ->> 'country', 'language', s.setting ->> 'language',
          'device', s.setting ->> 'device')) as dimensions
      from samples s join tracked_queries q on q.org_id = s.org_id and q.id = s.tracked_query_id
      where s.org_id = ${orgId} and s.kind = ${kind} and s.state = 'ok' and not s.flagged`,
  );

/** The snapshots hold the days that ended. The value of today is worked out as `queue.runway_get` shows it. */
const runwayToday: Reader = async (trx, { orgId, now, today, days }) => {
  if (today > days.to || today < days.from) return [];
  const values = await runwayDays(trx, orgId, now);
  return values.map(({ product_id, days: value }) => ({
    product_id,
    at: now,
    day: today,
    dimensions: {},
    value,
    kind: product_id === null ? 'organization' : 'product',
    id: product_id ?? orgId,
  }));
};

const readers: Readonly<Record<string, Reader>> = {
  'ops.runway_days': runwayToday,
  'ops.released_standing': releasedStanding,
  'ops.held_for_person': heldForPerson,
  'ops.decided_by_default': decidedByDefault,
  'ops.request_wait_hours': requestWait,
  'outcome.*': outcomes,
  'conversations.started': conversations,
  'placement.visits': shortLinks,
  'placement.live': placementLive,
  'store.reviews': storeReviews,
  'agents.completed': trials,
  'search.rank': ranks('web_rank', 'results_page'),
  'store.rank': ranks('store_rank', 'store_search'),
};

/**
 * Those that are counted whether or not something happened, with what each is split by in the readers above:
 * nothing on record is a zero, and no gap.
 */
const alwaysCounted: Readonly<Record<string, readonly string[]>> = {
  'ops.released_standing': ['kind', 'place'],
  'ops.held_for_person': ['reason'],
  'ops.decided_by_default': ['kind'],
  'conversations.started': ['through'],
};
export const isAlwaysCounted = (metric: string): boolean => metric in alwaysCounted;

/** Those of these splits that a number which is always counted does not have. A zero there would be made up. */
export const unknownSplits = (metric: string, keys: readonly string[]): string[] => {
  const known = alwaysCounted[metric];
  return known === undefined ? [] : keys.filter((key) => !known.includes(key));
};

/**
 * The links whose visits Analytics counted, by their placement or their tag: a click on such a short link is the
 * same visit. Null: Analytics counted visits and does not say through which link.
 */
export async function linksInAnalytics(
  trx: Trx,
  { orgId, productId, days }: { orgId: string; productId: string | null; days: Days },
): Promise<ReadonlySet<string> | null> {
  const { rows } = await sql<{ placement: string | null; tag: string | null }>`
    select distinct s.dimensions ->> 'placement' as placement, s.dimensions ->> 'tag' as tag
    from metric_snapshots s
    where s.org_id = ${orgId} and s.metric_key = 'placement.visits' and s.source = 'analytics'
      and s.product_id is not distinct from ${productId}::uuid
      and s.day between ${days.from}::date and ${days.to}::date and ${isCurrent}`.execute(trx);
  const named = rows.flatMap(({ placement, tag }) => [placement, tag].flatMap((one) => one ?? []));
  return named.length === 0 ? null : new Set(named);
}

/** Numbers of the whole organization are the sum over its products and what belongs to none. */
export const isOfOrganization = (metric: string): boolean => metric.startsWith('ops.');

const readerOf = (metric: string): Reader | undefined =>
  readers[metric.startsWith('outcome.') ? 'outcome.*' : metric];

export async function recordRows(trx: Trx, asked: Asked, metrics: readonly string[]): Promise<DayRow[]> {
  const rows: DayRow[] = [];
  for (const metric of metrics) {
    const found = (await readerOf(metric)?.(trx, asked, metric)) ?? [];
    for (const row of found) {
      rows.push({
        metric: row.metric ?? metric,
        product_id: row.product_id,
        source: row.source ?? 'platform',
        day: row.day,
        time_zone: asked.timeZone,
        dimensions: dimensionsOf(row.dimensions),
        value: row.value === null ? null : Number(row.value),
        text: row.text_value ?? null,
        withheld: false,
        provisional: row.provisional ?? false,
        fetched_at: row.entered_at ?? row.at,
        record: { kind: row.kind, id: row.id },
        run_id: null,
        raw_file_key: null,
        raw_row: null,
        entered_by: row.entered_by ?? null,
        entered_via_login_id: row.entered_via_login_id ?? null,
        note: row.note ?? null,
      });
    }
  }
  return rows;
}

/** What is always read beside a number of the platform's own work (15 section 7.9). */
export async function besideOf(
  trx: Trx,
  { orgId, timeZone, days }: Asked,
  metric: string,
  productId: string | null,
): Promise<{ name: string; value: number }[]> {
  const inDays = (column: RawBuilder<unknown>) =>
    sql`(${column} at time zone ${timeZone})::date between ${days.from}::date and ${days.to}::date`;
  const ofProduct = productId === null ? sql`true` : sql`product_id = ${productId}`;
  if (metric === 'ops.decided_by_default') {
    const { rows } = await sql<{ n: number }>`
      select count(*)::integer as n from events
      where org_id = ${orgId} and name = 'decision.undone' and ${ofProduct} and ${inDays(sql`at`)}`.execute(
      trx,
    );
    return [{ name: 'undone', value: rows[0]?.n ?? 0 }];
  }
  if (metric === 'ops.request_wait_hours') {
    const { rows } = await sql<{ expired: number; withdrawn: number }>`
      select count(*) filter (where ${inDays(sql`expired_at`)})::integer as expired,
        count(*) filter (where ${inDays(sql`cancelled_at`)})::integer as withdrawn
      from approvals where org_id = ${orgId} and kind <> 'standing' and ${ofProduct}`.execute(trx);
    const [row] = rows;
    return [
      { name: 'expired', value: row?.expired ?? 0 },
      { name: 'withdrawn', value: row?.withdrawn ?? 0 },
    ];
  }
  return [];
}
