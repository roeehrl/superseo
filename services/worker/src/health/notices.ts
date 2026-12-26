/**
 * The notifier's own numbers, and what tells that a digest or `runway.compute` did not come. Chapter 25
 * sections 9 and 9.1: by organization and by urgency, as counts and times, and never a text of a notice.
 *
 * They are read for each organization under its own policies. The settings of a person, which say whether a
 * digest is awaited, are closed to the platform's roles.
 */
import { type Database, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { organizationIds } from '../context.ts';

export interface NoticeNumbers {
  readonly org_id: string;
  readonly urgencies: readonly UrgencyNumbers[];
  readonly channels: readonly ChannelNumbers[];
  /** The stops that wait for a person, without those that somebody left until a date. */
  readonly open_stops: number;
  readonly oldest_open_stop_ms: number;
  /** How long ago the earliest digest was due that was not sent. 0: none is late. */
  readonly digest_late_ms: number;
  /** Since `runway.compute` last finished, or since the organization was made when it never did. */
  readonly runway_age_ms: number;
}

export interface UrgencyNumbers {
  readonly urgency: string;
  /** From the event to the first push, email or digest that left, of the notices of the last day. */
  readonly first_delivery_ms: { readonly average: number; readonly longest: number } | null;
  /** In the last day. */
  readonly nudges: number;
  readonly to_backup: number;
  readonly to_owners: number;
  /** From the notice to the act, of those that somebody acted on in the last week. */
  readonly act_ms: { readonly average: number; readonly longest: number } | null;
  /** Left with "Leave it until", now. */
  readonly snoozed: number;
}

export interface ChannelNumbers {
  readonly urgency: string;
  readonly channel: string;
  /** In the last day. What was dropped because its notice had ended is in neither. */
  readonly delivered: number;
  readonly failed: number;
}

/** `{ "<organization>": <time> }`, a row of `platform_settings`. Written by `runway.compute` alone. */
export const runwayRunsKey = 'worker.runway';

/** Keeps when the job last finished for an organization. One that was deleted is left out from then on. */
export async function keepRunwayRun(trx: Trx, orgId: string, now: Date): Promise<void> {
  const value = json({ [orgId]: now.toISOString() });
  await trx
    .insertInto('platform_settings')
    .values({ key: runwayRunsKey, value, changed_at: now })
    .onConflict((conflict) =>
      conflict.column('key').doUpdateSet({
        value: sql`(select coalesce(jsonb_object_agg(run.key, run.value), '{}'::jsonb)
          from jsonb_each(platform_settings.value || excluded.value) run
          where exists (select from organizations o where o.id::text = run.key))`,
        changed_at: now,
      }),
    )
    .execute();
}

/** Rows that the notifier itself dropped: the thing had ended, or another message told it. */
const dropped = ['ended', 'snoozed', 'in_digest', 'moved', 'left'];

/** A digest looks back a week, so a row that is older waits for none. */
const digestLooksBack = sql`interval '7 days'`;

interface UrgencyRow {
  urgency: string;
  first_average: number | null;
  first_longest: number | null;
  nudges: number;
  to_backup: number;
  to_owners: number;
  act_average: number | null;
  act_longest: number | null;
  snoozed: number;
}

const spread = (average: number | null, longest: number | null) =>
  average === null || longest === null ? null : { average, longest };

async function readOrganization(trx: Trx, orgId: string, now: Date): Promise<NoticeNumbers | null> {
  const day = sql`${now}::timestamptz - interval '1 day'`;
  const { rows: urgencies } = await sql<UrgencyRow>`
    with first as (
      select n.urgency, extract(epoch from min(d.sent_at) - coalesce(e.at, n.created_at)) * 1000 as ms
      from notifications n
      join notification_deliveries d on d.org_id = n.org_id and d.notification_id = n.id
        and d.channel <> 'in_app' and d.sent_at is not null and d.failed_reason is null
        and d.due_at > ${day} - interval '1 day'
      left join events e on e.org_id = n.org_id and e.number = (n.params ->> 'event_number')::bigint
        and e.at > ${day} - interval '1 day'
      where n.created_at > ${day}
      group by n.id, n.urgency, n.created_at, e.at
    ), nudged as (
      select n.urgency, count(*) as nudges
      from events e join notifications n on n.org_id = e.org_id and n.id = e.record_id
      where e.name = 'notice.nudged' and e.record_kind = 'notification' and e.at > ${day}
      group by n.urgency
    ), acted as (
      select urgency, extract(epoch from acted_at - created_at) * 1000 as ms
      from notifications where acted_at > ${now}::timestamptz - interval '7 days'
    )
    select u.urgency,
      (select avg(ms)::float8 from first where first.urgency = u.urgency) as first_average,
      (select max(ms)::float8 from first where first.urgency = u.urgency) as first_longest,
      coalesce((select nudges from nudged where nudged.urgency = u.urgency), 0)::integer as nudges,
      count(n.id) filter (where n.told_backup_at > ${day})::integer as to_backup,
      count(n.id) filter (where n.told_owners_at > ${day})::integer as to_owners,
      (select avg(ms)::float8 from acted where acted.urgency = u.urgency) as act_average,
      (select max(ms)::float8 from acted where acted.urgency = u.urgency) as act_longest,
      count(n.id) filter (where n.state = 'snoozed')::integer as snoozed
    from unnest(array['stop', 'needs_you', 'fyi']) with ordinality u (urgency, place)
    left join notifications n on n.urgency = u.urgency
    group by u.urgency, u.place order by u.place`.execute(trx);

  const { rows: channels } = await sql<ChannelNumbers>`
    select n.urgency, d.channel,
      count(*) filter (where d.sent_at is not null and d.failed_reason is null)::integer as delivered,
      count(*) filter (where d.failed_reason is not null)::integer as failed
    from notification_deliveries d
    join notifications n on n.org_id = d.org_id and n.id = d.notification_id
    where d.due_at > ${day} and d.due_at <= ${now}
      and (d.failed_reason is null or d.failed_reason <> all (${dropped}::text[]))
      and (d.sent_at is not null or d.failed_reason is not null)
    group by n.urgency, d.channel order by n.urgency, d.channel`.execute(trx);

  // A digest that has something to tell has a row that waits for it, whose time is the person's own. What the
  // digest would leave out by itself is no late digest.
  const { rows } = await sql<{
    open_stops: number;
    oldest_open_stop: Date | null;
    late_since: Date | null;
    runway_at: Date;
  }>`
    select
      (select count(*)::integer from notifications
        where urgency = 'stop' and state in ('sent', 'nudged', 'escalated')) as open_stops,
      (select min(created_at) from notifications
        where urgency = 'stop' and state in ('sent', 'nudged', 'escalated')) as oldest_open_stop,
      (select min(d.due_at) from notification_deliveries d
        join notifications n on n.org_id = d.org_id and n.id = d.notification_id
        join memberships m on m.org_id = d.org_id and m.id = d.membership_id and m.state = 'active'
        left join notification_schedules s on s.org_id = d.org_id and s.membership_id = d.membership_id
        where d.channel = 'digest' and d.sent_at is null and d.failed_reason is null
          and d.due_at <= ${now} and d.due_at > ${now}::timestamptz - ${digestLooksBack}
          and coalesce(s.digest_on, true)
          and (n.urgency = 'fyi' or n.state in ('sent', 'nudged', 'escalated', 'snoozed'))
          and not exists (select from notification_prefs f where f.membership_id = d.membership_id
            and f.event = n.event and f.channel = 'email' and not f.is_on)) as late_since,
      coalesce((select (value ->> ${orgId})::timestamptz from platform_settings where key = ${runwayRunsKey}),
        o.created_at) as runway_at
    from organizations o where o.id = ${orgId}`.execute(trx);
  const [one] = rows;
  // Deleted since the list of organizations was read.
  if (one === undefined) return null;
  const ago = (at: Date | null) => (at === null ? 0 : Math.max(0, now.getTime() - at.getTime()));
  return {
    org_id: orgId,
    urgencies: urgencies.map((row) => ({
      urgency: row.urgency,
      first_delivery_ms: spread(row.first_average, row.first_longest),
      nudges: row.nudges,
      to_backup: row.to_backup,
      to_owners: row.to_owners,
      act_ms: spread(row.act_average, row.act_longest),
      snoozed: row.snoozed,
    })),
    channels,
    open_stops: one.open_stops,
    oldest_open_stop_ms: ago(one.oldest_open_stop),
    digest_late_ms: ago(one.late_since),
    runway_age_ms: ago(one.runway_at),
  };
}

export async function readNoticeNumbers(
  { app, system }: { readonly app: Database; readonly system: Database },
  now: Date,
): Promise<NoticeNumbers[]> {
  const found: NoticeNumbers[] = [];
  for (const orgId of await organizationIds(system)) {
    const numbers = await app.transaction(
      { kind: 'job', app: 'app', orgId },
      (trx) => readOrganization(trx, orgId, now),
      { readOnly: true },
    );
    if (numbers !== null) found.push(numbers);
  }
  return found;
}

type Gauge = (name: string, help: string, values: readonly [labels: string, value: number][]) => void;

export function renderNotices(gauge: Gauge, all: readonly NoticeNumbers[]): void {
  const seconds = (ms: number) => Math.max(0, Math.round(ms / 1000));
  const label = (values: Readonly<Record<string, string>>) =>
    `{${Object.entries(values)
      .map(([name, value]) => `${name}="${value}"`)
      .join(',')}}`;
  const byUrgency = (
    values: (row: UrgencyNumbers) => readonly (readonly [Readonly<Record<string, string>>, number])[],
  ) =>
    all.flatMap(({ org_id, urgencies }) =>
      urgencies.flatMap((row) =>
        values(row).map(([more, value]): [string, number] => [
          label({ organization: org_id, urgency: row.urgency, ...more }),
          value,
        ]),
      ),
    );
  const spreadOf = (value: UrgencyNumbers['act_ms'], unit: (ms: number) => number) =>
    value === null
      ? []
      : ([
          [{ of: 'average' }, unit(value.average)],
          [{ of: 'longest' }, unit(value.longest)],
        ] as const);
  const byOrganization = (value: (row: NoticeNumbers) => number) =>
    all.map((row): [string, number] => [label({ organization: row.org_id }), value(row)]);

  gauge(
    'notice_first_delivery_seconds',
    'From the event to the first push, email or digest that left, for the notices of the last day.',
    byUrgency((row) => spreadOf(row.first_delivery_ms, seconds)),
  );
  const channels = all.flatMap(({ org_id, channels }) =>
    channels.map((row) => ({
      row,
      labels: { organization: org_id, urgency: row.urgency, channel: row.channel },
    })),
  );
  gauge(
    'notice_deliveries',
    'Deliveries of the last day, by what became of them.',
    channels.flatMap(({ row, labels }): [string, number][] => [
      [label({ ...labels, outcome: 'delivered' }), row.delivered],
      [label({ ...labels, outcome: 'failed' }), row.failed],
    ]),
  );
  gauge(
    'notice_delivered_share',
    'Share of the deliveries of the last day that a service took, from 0 to 1.',
    channels.map(({ row, labels }): [string, number] => [
      label(labels),
      Math.round((row.delivered / (row.delivered + row.failed)) * 10_000) / 10_000,
    ]),
  );
  gauge(
    'notice_nudges',
    'Nudges of the last day.',
    byUrgency((row) => [[{}, row.nudges]]),
  );
  gauge(
    'notice_escalations',
    'Notices of the last day that were passed on, by to whom.',
    byUrgency((row) => [
      [{ to: 'backup' }, row.to_backup],
      [{ to: 'owners' }, row.to_owners],
    ]),
  );
  gauge(
    'open_stop_notices',
    'Stops that wait for a person and that nobody left until a date.',
    byOrganization((row) => row.open_stops),
  );
  gauge(
    'oldest_open_stop_seconds',
    'How long the oldest of them has waited.',
    byOrganization((row) => seconds(row.oldest_open_stop_ms)),
  );
  gauge(
    'notice_act_hours',
    'From the notice to the act, for what somebody acted on in the last 7 days.',
    byUrgency((row) => spreadOf(row.act_ms, (ms) => Math.round(ms / 36_000) / 100)),
  );
  gauge(
    'snoozed_notices',
    'Notices that somebody left until a date.',
    byUrgency((row) => [[{}, row.snoozed]]),
  );
  gauge(
    'digest_late_seconds',
    'How long the earliest digest that is due and was not sent has waited.',
    byOrganization((row) => seconds(row.digest_late_ms)),
  );
  gauge(
    'runway_age_seconds',
    'Time since runway.compute last finished.',
    byOrganization((row) => seconds(row.runway_age_ms)),
  );
}
