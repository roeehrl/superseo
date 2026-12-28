/**
 * Autonomy, runway, standing-approval, and stop-switch health metrics (25 sections 9.1 and 12).
 * Counts and durations only — never scope, text, recipients, or trip record details.
 */
import type { Database } from '@superseo/db';
import { sql } from 'kysely';
import type { HardSwitches } from '../api.ts';
import { organizationIds } from '../context.ts';
import { daysUntilInZone, formatLabels, type Gauge } from './format.ts';

const twoDaysMs = 2 * 86_400_000;
const standingStates = ['proposed', 'active', 'paused', 'ended'] as const;
const windows = [7, 28] as const;

export interface AutonomyWindowNumbers {
  readonly days: 7 | 28;
  readonly released_standing: number;
  readonly held_for_person: number;
  readonly decided_by_default: number;
  readonly request_wait_hours: number | null;
  readonly requests_answered: number;
}

export interface AutonomyOrgNumbers {
  readonly org_id: string;
  readonly streams_ending_soon: number;
  readonly runs_alone_days: number | null;
  readonly standing: readonly { readonly kind: string; readonly state: string; readonly count: number }[];
  readonly tripped: readonly { readonly trip: string; readonly count: number }[];
  readonly windows: readonly AutonomyWindowNumbers[];
}

export interface AutonomyNumbers {
  readonly orgs: readonly AutonomyOrgNumbers[];
  /** Soft and hard stop switches currently engaged. */
  readonly switches_on: readonly string[];
}

interface StoredStreamLike {
  readonly stopped?: unknown;
  readonly until?: unknown;
}

const softSwitchKeys = new Map<string, string>([
  ['kill.outbound', 'kill.outbound'],
  ['kill.org_agents', 'kill.org_agents'],
  ['kill.browser', 'kill.browser'],
  ['read_only', 'switch.set read_only'],
]);

export function hardSwitchesOn(hard: HardSwitches | undefined): string[] {
  if (hard === undefined) return [];
  const active: string[] = [];
  if (!hard.outbound) active.push('OUTBOUND');
  if (!hard.agents) active.push('AGENTS');
  if (!hard.mcp) active.push('MCP');
  return active;
}

async function readOrganization(app: Database, orgId: string, now: Date): Promise<AutonomyOrgNumbers | null> {
  return app.transaction(
    { kind: 'job', app: 'app', orgId },
    async (trx) => {
      const org = await trx
        .selectFrom('organizations')
        .select(['time_zone', 'runs_alone_until'])
        .where('id', '=', orgId)
        .executeTakeFirst();
      if (org === undefined) return null;

      const [products, standing, tripped, windowRows] = await Promise.all([
        trx
          .selectFrom('products')
          .select('streams')
          .where('org_id', '=', orgId)
          .where('state', '!=', 'archived')
          .execute(),
        sql<{ kind: string; state: string; count: number }>`
          select kind, state, count(*)::integer as count
          from standing_approvals
          where org_id = ${orgId}
            and state in ('proposed', 'active', 'paused', 'ended')
          group by kind, state
          order by kind, state`.execute(trx),
        sql<{ trip: string; count: number }>`
          select trip, count(*)::integer as count
          from standing_approvals
          where org_id = ${orgId}
            and state = 'paused'
            and trip is not null
          group by trip
          order by trip`.execute(trx),
        Promise.all(
          windows.map(async (days): Promise<AutonomyWindowNumbers> => {
            const since = new Date(now.getTime() - days * 86_400_000);
            const [approvalsResult, defaultedResult] = await Promise.all([
              sql<{
                released_standing: number;
                held_for_person: number;
                requests_answered: number;
                median_wait_hours: number | null;
              }>`
                select
                  count(*) filter (
                    where kind = 'standing' and state = 'used' and used_at > ${since} and used_at <= ${now}
                  )::integer as released_standing,
                  count(*) filter (
                    where held_under_id is not null
                      and waits_because in ('check', 'second_reader', 'agent_text')
                      and created_at > ${since} and created_at <= ${now}
                  )::integer as held_for_person,
                  count(*) filter (
                    where kind <> 'standing' and decided_at is not null
                      and decided_at > ${since} and decided_at <= ${now}
                  )::integer as requests_answered,
                  percentile_cont(0.5) within group (
                    order by extract(epoch from decided_at - created_at) / 3600
                  ) filter (
                    where kind <> 'standing' and decided_at is not null
                      and decided_at > ${since} and decided_at <= ${now}
                  )::float8 as median_wait_hours
                from approvals
                where org_id = ${orgId}`.execute(trx),
              sql<{ count: number }>`
                select count(*)::integer as count
                from events
                where org_id = ${orgId}
                  and name = 'decision.defaulted'
                  and at > ${since} and at <= ${now}`.execute(trx),
            ]);
            const row = approvalsResult.rows[0];
            return {
              days,
              released_standing: row?.released_standing ?? 0,
              held_for_person: row?.held_for_person ?? 0,
              decided_by_default: defaultedResult.rows[0]?.count ?? 0,
              request_wait_hours:
                row === undefined || row.requests_answered === 0 || row.median_wait_hours === null
                  ? null
                  : Math.round(row.median_wait_hours * 100) / 100,
              requests_answered: row?.requests_answered ?? 0,
            };
          }),
        ),
      ]);

      const soonCutoff = now.getTime() + twoDaysMs;
      let streamsEndingSoon = 0;
      for (const product of products) {
        if (!Array.isArray(product.streams)) continue;
        for (const item of product.streams as StoredStreamLike[]) {
          if (item === null || typeof item !== 'object') continue;
          if (item.stopped === true || typeof item.until !== 'string') continue;
          const untilMs = Date.parse(item.until);
          if (!Number.isNaN(untilMs) && untilMs < soonCutoff) streamsEndingSoon += 1;
        }
      }

      return {
        org_id: orgId,
        streams_ending_soon: streamsEndingSoon,
        runs_alone_days:
          org.runs_alone_until === null ? null : daysUntilInZone(org.runs_alone_until, now, org.time_zone),
        standing: standing.rows.filter((row) => (standingStates as readonly string[]).includes(row.state)),
        tripped: tripped.rows,
        windows: windowRows,
      };
    },
    { readOnly: true },
  );
}

export async function readAutonomyNumbers(
  {
    app,
    admin,
    system,
    hard,
  }: {
    readonly app: Database;
    readonly admin: Database;
    readonly system: Database;
    readonly hard?: HardSwitches | undefined;
  },
  now: Date,
): Promise<AutonomyNumbers> {
  const [orgIds, switches] = await Promise.all([
    organizationIds(system),
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        trx
          .selectFrom('feature_switches')
          .select('key')
          .where('is_on', '=', true)
          .where('key', 'in', [...softSwitchKeys.keys()])
          .distinct()
          .execute(),
      { readOnly: true },
    ),
  ]);
  const orgs: AutonomyOrgNumbers[] = [];
  for (const orgId of orgIds) {
    const found = await readOrganization(app, orgId, now);
    if (found !== null) orgs.push(found);
  }
  const activeSwitches = new Set<string>();
  for (const { key } of switches) {
    const label = softSwitchKeys.get(key);
    if (label !== undefined) activeSwitches.add(label);
  }
  for (const name of hardSwitchesOn(hard)) activeSwitches.add(name);
  return { orgs, switches_on: [...activeSwitches].sort() };
}

export function renderAutonomy(gauge: Gauge, autonomy: AutonomyNumbers, extraHard?: HardSwitches): void {
  gauge(
    'streams_ending_soon',
    'Running streams whose date is less than 2 days away, as runway.compute last found them.',
    autonomy.orgs.map((org) => [formatLabels({ organization: org.org_id }), org.streams_ending_soon]),
  );
  gauge(
    'runs_alone_days',
    'Whole days until Runs alone until for the organization.',
    autonomy.orgs.flatMap((org) =>
      org.runs_alone_days === null
        ? []
        : [[formatLabels({ organization: org.org_id }), org.runs_alone_days] as const],
    ),
  );
  gauge(
    'standing_approvals',
    'Rows of standing_approvals by kind and state.',
    autonomy.orgs.flatMap((org) =>
      org.standing.map((row) => [
        formatLabels({ organization: org.org_id, kind: row.kind, state: row.state }),
        row.count,
      ]),
    ),
  );
  gauge(
    'standing_approvals_tripped',
    'Paused standing approvals that paused themselves, by trip.',
    autonomy.orgs.flatMap((org) =>
      org.tripped.map((row) => [formatLabels({ organization: org.org_id, trip: row.trip }), row.count]),
    ),
  );
  gauge(
    'released_standing',
    'Items that left under a standing approval in the last 7 and 28 days.',
    autonomy.orgs.flatMap((org) =>
      org.windows.map((win) => [
        formatLabels({ organization: org.org_id, days: String(win.days) }),
        win.released_standing,
      ]),
    ),
  );
  gauge(
    'held_for_person',
    'Items inside an active standing approval scope that were held for a person.',
    autonomy.orgs.flatMap((org) =>
      org.windows.map((win) => [
        formatLabels({ organization: org.org_id, days: String(win.days) }),
        win.held_for_person,
      ]),
    ),
  );
  gauge(
    'decided_by_default',
    'Decisions taken by default in the last 7 and 28 days.',
    autonomy.orgs.flatMap((org) =>
      org.windows.map((win) => [
        formatLabels({ organization: org.org_id, days: String(win.days) }),
        win.decided_by_default,
      ]),
    ),
  );
  gauge(
    'request_wait_hours',
    'Median hours that a request waited for a person in the last 7 and 28 days.',
    autonomy.orgs.flatMap((org) =>
      org.windows.flatMap((win) =>
        win.request_wait_hours === null
          ? []
          : [
              [
                formatLabels({ organization: org.org_id, days: String(win.days) }),
                win.request_wait_hours,
              ] as const,
            ],
      ),
    ),
  );
  gauge(
    'requests_answered',
    'Requests approved or sent back in the last 7 and 28 days.',
    autonomy.orgs.flatMap((org) =>
      org.windows.map((win) => [
        formatLabels({ organization: org.org_id, days: String(win.days) }),
        win.requests_answered,
      ]),
    ),
  );
  const allSwitches = [...new Set([...autonomy.switches_on, ...hardSwitchesOn(extraHard)])].sort();
  gauge(
    'switches_on',
    'Stop switches that are on now.',
    allSwitches.map((name) => [formatLabels({ switch: name }), 1]),
  );
}
