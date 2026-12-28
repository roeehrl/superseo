import contracts from '@superseo/api-contract/ops/admin/abuse';
import { sql } from 'kysely';
import { adminPart } from '../../../declare.ts';
import { readFlags } from '../../../domain/controls/flags.ts';
import {
  countsOf,
  emptyOutbound,
  type HealthRow,
  longestLine,
  type OrgFacts,
  readHealthRows,
  readMailboxes,
  readOutbound,
  readStops,
  showHealth,
} from '../../../domain/controls/health.ts';
import { readSendingLevels } from '../../../domain/controls/levels.ts';
import { limitsInForce } from '../../../domain/controls/limits.ts';
import { scopeOf } from '../../../domain/controls/scope.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

interface Totals {
  readonly organizations: string;
  readonly suspended: string;
  readonly sending_stopped: string;
  readonly open_flags: string;
  readonly mailboxes: string;
  readonly mailboxes_paused_themselves: string;
}

export default adminPart(contracts, {
  'abuse.list': {
    async run(ctx, input) {
      const { days } = input;
      const scope = scopeOf(ctx);
      const seen = sql<boolean>`(${scope}::uuid[] is null or o.id = any (${scope}::uuid[]))`;
      // A cursor is one moment and an id. An organization without an open flag takes the time it was made, set
      // back by a century, so it comes after every one that has a flag.
      const { rows: orgs } = await sql<OrgFacts & { place: Date; flagged: boolean }>`
        select * from (
          select o.id, o.name, o.plan, o.time_zone,
            to_char(${ctx.now}::timestamptz at time zone o.time_zone, 'YYYY-MM-DD') as today,
            f.newest is not null as flagged,
            date_trunc('milliseconds', coalesce(f.newest, o.created_at - interval '100 years')) as place
          from organizations o left join (
            select org_id, max(raised_at) as newest from abuse_flags where state = 'open' group by org_id
          ) f on f.org_id = o.id where ${seen}
        ) as own
        where ${isAfter('own.place', 'own.id', readCursor(input.cursor))} and (own.flagged or not ${input.flagged})
        order by own.place desc, own.id desc limit ${input.limit + 1}`.execute(ctx.trx);

      const orgIds = orgs.slice(0, input.limit).map(({ id }) => id);
      const levels = await readSendingLevels(ctx);
      const rows = await readHealthRows(ctx, orgIds, Math.max(days, longestLine(levels)));
      const mailboxes = await readMailboxes(ctx, orgIds);
      const outbound = await readOutbound(ctx, orgs.slice(0, input.limit), days);
      const stops = await readStops(ctx, orgIds);
      const flags = await readFlags(ctx, { orgIds, closed: 0 });
      const caps = await limitsInForce(ctx.trx, orgIds, 'emails_a_day');

      const { rows: totals } = await sql<Totals>`
        select count(*) as organizations,
          count(*) filter (where exists (select from feature_switches s
            where s.org_id = o.id and s.is_on and s.key = 'abuse.suspend')) as suspended,
          count(*) filter (where exists (select from feature_switches s
            where s.org_id = o.id and s.is_on and s.key = 'abuse.sending_suspend')) as sending_stopped,
          coalesce(sum((select count(*) from abuse_flags a
            where a.org_id = o.id and a.state = 'open')), 0) as open_flags,
          coalesce(sum((select count(*) from mailboxes m
            where m.org_id = o.id and m.state <> 'removed')), 0) as mailboxes,
          coalesce(sum((select count(*) from mailboxes m
            where m.org_id = o.id and m.state = 'paused_itself')), 0) as mailboxes_paused_themselves
        from organizations o where ${seen}`.execute(ctx.trx);
      const { rows: sums } = await sql<
        Record<
          Exclude<keyof HealthRow, 'org_id' | 'mailbox_id' | 'day' | 'google_spam_rate' | 'self_pauses'>,
          string
        >
      >`
        select coalesce(sum(sent), 0) as sent, coalesce(sum(hard_bounces), 0) as hard_bounces,
          coalesce(sum(soft_bounces), 0) as soft_bounces, coalesce(sum(policy_blocks), 0) as policy_blocks,
          coalesce(sum(complaints), 0) as complaints, coalesce(sum(unsubscribes), 0) as unsubscribes
        from mail_health h join organizations o on o.id = h.org_id
        where ${seen} and h.day > (${ctx.now}::timestamptz at time zone o.time_zone)::date - ${days}::int
          and h.day <= (${ctx.now}::timestamptz at time zone o.time_zone)::date`.execute(ctx.trx);
      const [all] = totals;
      return {
        ...toPage(
          orgs,
          input.limit,
          ({ place, id }) => [place, id],
          (org) => ({
            ...showHealth({
              org,
              rows,
              mailboxes,
              outbound: outbound.get(org.id) ?? emptyOutbound(),
              stops,
              levels,
              days,
              planLimit: caps.get(org.id) ?? null,
            }),
            flags: flags.filter(({ org_id }) => org_id === org.id),
          }),
        ),
        days,
        levels,
        totals: {
          organizations: Number(all?.organizations ?? 0),
          suspended: Number(all?.suspended ?? 0),
          sending_stopped: Number(all?.sending_stopped ?? 0),
          open_flags: Number(all?.open_flags ?? 0),
          mailboxes: Number(all?.mailboxes ?? 0),
          mailboxes_paused_themselves: Number(all?.mailboxes_paused_themselves ?? 0),
          counts: countsOf(
            sums.map((row) => ({
              sent: Number(row.sent),
              hard_bounces: Number(row.hard_bounces),
              soft_bounces: Number(row.soft_bounces),
              policy_blocks: Number(row.policy_blocks),
              complaints: Number(row.complaints),
              unsubscribes: Number(row.unsubscribes),
            })),
          ),
        },
        read_at: ctx.now,
      };
    },
  },
});
