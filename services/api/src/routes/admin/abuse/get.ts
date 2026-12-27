import type { GuardrailCheckKey } from '@superseo/api-contract/manifest/guardrails';
import contracts from '@superseo/api-contract/ops/admin/abuse';
import { sql } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import { adminPart } from '../../../declare.ts';
import { readFlags } from '../../../domain/controls/flags.ts';
import {
  between,
  countsOf,
  emptyOutbound,
  firstDay,
  type HealthRow,
  heldBy,
  linesOf,
  longestLine,
  mailboxLabels,
  type OrgFacts,
  type OutboundCounts,
  readHealthRows,
  readMailboxes,
  readStops,
  readWaiting,
  showHealth,
  sumOf,
  volumeOf,
} from '../../../domain/controls/health.ts';
import { readSendingLevels } from '../../../domain/controls/levels.ts';
import { limitsInForce } from '../../../domain/controls/limits.ts';

const closedFlagsShown = 50;
const historyShown = 50;
/** Chapter 27 section 17. */
const eventsKeptDays = 14;
type Route = Exclude<keyof OutboundCounts, 'email'>;
const routes = ['api', 'pull_request', 'browser', 'by_hand'] as const satisfies readonly Route[];

interface Left {
  readonly route: Route;
  readonly day: string;
  readonly network: string;
  readonly sent: number;
  readonly under_standing: number;
}

/** What was posted, by day in the organization's own time zone. */
async function readPosted(ctx: ReadContext, org: OrgFacts, first: string): Promise<Left[]> {
  const { rows } = await sql<Left>`
    select p.route, to_char(p.posted_at at time zone ${org.time_zone}, 'YYYY-MM-DD') as day, v.network,
      count(*)::int as sent, (count(a.standing_approval_id))::int as under_standing
    from placements p join venues v on v.id = p.venue_id
    left join approvals a on a.org_id = p.org_id and a.id = p.approval_id
    where p.org_id = ${ctx.orgId} and p.posted_at >= ${first}::timestamp at time zone ${org.time_zone}
      and p.posted_at < (${org.today}::date + 1)::timestamp at time zone ${org.time_zone}
    group by 1, 2, 3 order by 2, 3`.execute(ctx.trx);
  return rows;
}

const total = (rows: readonly Left[]): number => rows.reduce((sum, { sent }) => sum + sent, 0);

function mostInADay(rows: readonly { day: string; sent: number }[]): number {
  const days = new Map<string, number>();
  for (const { day, sent } of rows) days.set(day, (days.get(day) ?? 0) + sent);
  return Math.max(0, ...days.values());
}

function wayOut(route: Route, posted: readonly Left[]) {
  const mine = posted.filter((row) => row.route === route);
  const networks = [...new Set(mine.map(({ network }) => network))].map((network) => ({
    network,
    sent: total(mine.filter((row) => row.network === network)),
  }));
  return {
    route,
    sent: total(mine),
    most_in_a_day: mostInADay(mine),
    under_standing: mine.reduce((sum, { under_standing }) => sum + under_standing, 0),
    networks: networks.sort((a, b) => b.sent - a.sent || a.network.localeCompare(b.network)),
  };
}

function byRoute(posted: readonly Left[], email: number): OutboundCounts {
  const counts = { ...emptyOutbound(), email };
  for (const { route, sent } of posted) counts[route] += sent;
  return counts;
}

export default adminPart(contracts, {
  'abuse.get': {
    async run(ctx, input) {
      const { days } = input;
      const { orgId } = ctx;
      const { rows: found } = await sql<OrgFacts>`
        select id, name, plan, time_zone,
          to_char(${ctx.now}::timestamptz at time zone time_zone, 'YYYY-MM-DD') as today
        from organizations where id = ${orgId}`.execute(ctx.trx);
      const [org] = found;
      if (org === undefined) throw new Error('The organization of the call is not there');
      const from = firstDay(org.today, days);
      const levels = await readSendingLevels(ctx);
      const { complaint, google_spam_rate_percent: google, self_pauses } = levels;
      // Each day of the series looks back as far as the span, so twice the span is read.
      const rows = await readHealthRows(ctx, [orgId], Math.max(days * 2 - 1, longestLine(levels)));
      const mailboxes = await readMailboxes(ctx, [orgId]);
      const labels = await mailboxLabels(ctx, [orgId]);
      const waiting = await readWaiting(ctx, [orgId]);
      const stops = await readStops(ctx, [orgId]);
      const posted = await readPosted(ctx, org, from);
      const inSpan = between(rows, from, org.today);

      const historyFrom = new Date(ctx.now.getTime() - eventsKeptDays * 86_400_000);
      const events = await ctx.trx
        .selectFrom('events')
        .select(['at', 'name', 'record_kind', 'record_id', 'params'])
        .where('org_id', '=', orgId)
        .where('at', '>=', historyFrom)
        .where((eb) =>
          eb.or([eb('record_kind', '=', 'mailbox'), eb('name', 'in', ['pause.started', 'pause.ended'])]),
        )
        // A pause of the agents or of one product stops no email that was released.
        .where(
          sql<boolean>`(record_kind = 'mailbox' or params ->> 'paused' = 'outbound'
            or params ->> 'kind_of_work' in ('outbound', 'everything'))`,
        )
        .orderBy('at', 'desc')
        .orderBy('number', 'desc')
        .limit(historyShown)
        .execute();
      // The platform's stop on one mailbox is an event of its switch, which names the mailbox.
      const switched = await ctx.trx
        .selectFrom('feature_switches')
        .select(['id', 'mailbox_id'])
        .where('org_id', '=', orgId)
        .where('mailbox_id', 'is not', null)
        .execute();
      const stoppedMailboxes = new Map(switched.map(({ id, mailbox_id }) => [id, mailbox_id]));
      // Counted by the day in mail_health, which is kept. An event of a pause is gone after 14 days.
      const pauseDays = between(rows, firstDay(org.today, self_pauses.days), org.today);
      const selfPauses = (id: string): number =>
        sumOf(
          pauseDays.filter((row) => row.mailbox_id === id),
          'self_pauses',
        );
      const planLimit = (await limitsInForce(ctx.trx, [orgId], 'emails_a_day')).get(orgId) ?? null;
      const { rows: stopped } = await sql<{ check: GuardrailCheckKey; versions: number }>`
        select check_key as check, count(*)::int as versions from guardrail_checks
        where org_id = ${orgId} and result = 'fail' and draft_version_id is not null
          and ran_at >= ${from}::timestamp at time zone ${org.time_zone}
        group by check_key order by versions desc, check_key`.execute(ctx.trx);
      const { rows: noticed } = await sql<{ notices: number }>`
        select count(*)::int as notices from provider_notices
        where org_id = ${orgId} and noticed_on >= ${from}::date`.execute(ctx.trx);

      const counts = countsOf(inSpan);
      const spanOf = (last: string): HealthRow[] => between(rows, firstDay(last, days), last);
      const series = Array.from({ length: days }, (_, back) => firstDay(org.today, days - back));
      return {
        ...showHealth({
          org,
          rows,
          mailboxes,
          outbound: byRoute(posted, counts.sent),
          stops,
          levels,
          days,
          planLimit,
        }),
        from,
        to: org.today,
        time_zone: org.time_zone,
        levels,
        flags: await readFlags(ctx, { orgIds: [orgId], closed: closedFlagsShown }),
        mailbox_list: mailboxes.map(({ org_id: _org, created_at, ...mailbox }) => {
          const own = rows.filter((row) => row.mailbox_id === mailbox.id);
          return {
            ...mailbox,
            since: created_at,
            counts: countsOf(between(own, from, org.today)),
            against: linesOf(own, org.today, levels),
            volume: volumeOf(own, mailbox, { first: from, today: org.today, plan_limit: planLimit }),
            self_pauses: selfPauses(mailbox.id),
            stopped_by_platform: stops.mailbox(orgId, mailbox.id),
            held: heldBy({ ...mailbox, org_id: orgId, created_at }, waiting.get(mailbox.id), stops),
          };
        }),
        by_day: series.map((day) => {
          const today = rows.filter((row) => row.day === day);
          const span = countsOf(spanOf(day));
          const sent = sumOf(today, 'sent');
          return {
            day,
            sent,
            hard_bounces: sumOf(today, 'hard_bounces'),
            complaints: sumOf(today, 'complaints'),
            hard_bounce_share: span.hard_bounce_share,
            complaint_share: span.complaint_share,
            by_mailbox: today
              .filter((row) => row.sent > 0)
              .map((row) => ({ mailbox_id: row.mailbox_id, sent: row.sent })),
            outbound: byRoute(
              posted.filter((row) => row.day === day),
              sent,
            ),
          };
        }),
        ways_out: [
          {
            route: 'email' as const,
            sent: counts.sent,
            most_in_a_day: mostInADay(inSpan),
            under_standing: null,
            networks: [],
          },
          ...routes.map((route) => wayOut(route, posted)),
        ],
        stopped_before_leaving: stopped,
        history_from: historyFrom,
        history: events.map(({ at, name, record_kind, record_id }) => {
          const id = record_kind === 'mailbox' ? record_id : (stoppedMailboxes.get(record_id) ?? null);
          return {
            at,
            event: name,
            mailbox: id === null ? null : { id, label: labels.get(id) ?? 'A mailbox' },
          };
        }),
        signs: {
          complaint_share: countsOf(
            between(rows, firstDay(org.today, complaint.mailbox_in_days.days), org.today),
          ).complaint_share,
          complaint_share_line: google.pause / 100,
          provider_notices: noticed[0]?.notices ?? 0,
          most_self_pauses: Math.max(0, ...mailboxes.map(({ id }) => selfPauses(id))),
          self_pauses_line: self_pauses.count,
        },
        read_at: ctx.now,
      };
    },
  },
});
