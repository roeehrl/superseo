/**
 * What tells the platform's team that the browser side falls behind: chapter 25 section 9, the lines on cloud
 * sessions that wait, on sessions closed for no progress, and on challenges for each site and place. The rows belong
 * to the organizations, so each is counted within its own, and the counts are put together without a name of any.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';

const minute = 60_000;
const hour = 60 * minute;

export interface SiteChallenges {
  /** The first host of the session's list. */
  readonly site: string;
  readonly place: 'cloud' | 'runner';
  readonly sessions: number;
  readonly challenged: number;
}

export interface BrowserSignals {
  /** Since when the oldest session waits for one of the places of the cloud. */
  readonly cloud_waits_since: Date | null;
  /** Closed in the last hour because nothing got on. A visit that a site stopped with a check is none of them. */
  readonly no_progress_in_hour: number;
  /** Of the sessions that started in the last day. */
  readonly challenges: readonly SiteChallenges[];
}

/** The part of one organization. */
export async function browserSignalsOf(
  call: Pick<PortCall<Trx>, 'trx' | 'orgId' | 'clock'>,
): Promise<BrowserSignals> {
  const { trx, orgId } = call;
  const now = call.clock.now();
  const { rows } = await sql<{ since: Date | null; stuck: number }>`
    select
      -- A write that may not leave yet waits for its time, and only then for a place.
      min(greatest(queued_at, start_after)) filter (where state = 'queued' and waits_for = 'cloud_slot') as since,
      (count(*) filter (where end_reason = 'no_progress' and closing_at > ${new Date(now.getTime() - hour)}
        and not (kind = 'keep_alive' and challenge_count > 0)))::integer as stuck
    from browser_sessions where org_id = ${orgId}
      and (state = 'queued' or closing_at > ${new Date(now.getTime() - hour)})`.execute(trx);
  const challenges = await sql<SiteChallenges>`
    select allow_list[1] as site, place, count(*)::integer as sessions,
      (count(*) filter (where challenge_count > 0))::integer as challenged
    from browser_sessions
    where org_id = ${orgId} and place is not null and starting_at > ${new Date(now.getTime() - 24 * hour)}
    group by 1, 2 order by 1, 2`.execute(trx);
  return {
    cloud_waits_since: rows[0]?.since ?? null,
    no_progress_in_hour: rows[0]?.stuck ?? 0,
    challenges: challenges.rows,
  };
}

/** All organizations together: the cloud's places and the sites are the same for everybody. */
export function joinBrowserSignals(parts: readonly BrowserSignals[]): BrowserSignals {
  const waits = parts.flatMap(({ cloud_waits_since: at }) => (at === null ? [] : [at.getTime()]));
  const sites = new Map<string, SiteChallenges>();
  for (const one of parts.flatMap(({ challenges }) => challenges)) {
    const key = `${one.place} ${one.site}`;
    const { sessions = 0, challenged = 0 } = sites.get(key) ?? {};
    sites.set(key, {
      ...one,
      sessions: sessions + one.sessions,
      challenged: challenged + one.challenged,
    });
  }
  return {
    cloud_waits_since: waits.length === 0 ? null : new Date(Math.min(...waits)),
    no_progress_in_hour: parts.reduce((sum, { no_progress_in_hour }) => sum + no_progress_in_hour, 0),
    challenges: [...sites.values()].sort((a, b) =>
      `${a.site} ${a.place}`.localeCompare(`${b.site} ${b.place}`),
    ),
  };
}

/** The two columns of the table in chapter 25 section 9: a warning, and what wakes somebody. */
export interface BrowserAlarm {
  readonly signal: 'cloud_slots' | 'no_progress' | 'challenges';
  readonly level: 'warns' | 'pages';
  readonly site: string | null;
  readonly place: 'cloud' | 'runner' | null;
}

export function browserAlarms(signals: BrowserSignals, now: Date): BrowserAlarm[] {
  const { cloud_waits_since, no_progress_in_hour, challenges } = signals;
  const waited = cloud_waits_since === null ? 0 : now.getTime() - cloud_waits_since.getTime();
  const nowhere = { site: null, place: null };
  return [
    ...(waited > 30 * minute
      ? [
          {
            signal: 'cloud_slots' as const,
            level: waited > 2 * hour ? ('pages' as const) : ('warns' as const),
            ...nowhere,
          },
        ]
      : []),
    ...(no_progress_in_hour >= 3
      ? [{ signal: 'no_progress' as const, level: 'warns' as const, ...nowhere }]
      : []),
    ...challenges
      .filter(({ sessions, challenged }) => challenged / sessions > 0.3)
      .map(({ site, place }) => ({ signal: 'challenges' as const, level: 'warns' as const, site, place })),
  ];
}
