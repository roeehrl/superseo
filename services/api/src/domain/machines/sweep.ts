/**
 * The sweep: once a minute it acts on every stored time that has passed. Chapter 21 sections 1 and 22. The
 * worker's job `sweep.timers` calls `run`.
 *
 *   const sweep = createSweep({ app, system, admin, clock, ids, jobs, machines, log });
 *   const { behind } = await sweep.run({ since, behind });
 *
 * `since` is the time of the sweep before, for the times of day that have no stored field, such as a digest.
 * What of those could not be read or done is answered in `behind`, with the time from which it is still open.
 * The next sweep is given it, so that a time that passed is late and never lost.
 */
import type { TimerKey } from '@superseo/api-contract/manifest/timers';
import type { JobPort, JobToQueue, MachinePort } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import type { Database, Trx } from '@superseo/db';
import { sql } from 'kysely';
import { addDays, isZone, localTime, momentOf } from '../release/zone.ts';
import { asJob, type JobParts } from './call.ts';
import { type Finder, type Found, finders, type StoredTime, type When } from './finders.ts';
import { platformFinders } from './platform-finders.ts';

export interface DueTimer {
  readonly timer: TimerKey | StoredTime;
  /** Null for a record of the platform. */
  readonly org_id: string | null;
  readonly record: { readonly table: string; readonly id: string };
  readonly due_at: Date;
  /** What was queued for it. Empty where the sweep made the change itself. */
  readonly jobs: readonly JobToQueue[];
}

export interface FailedTimer {
  readonly timer: TimerKey | StoredTime | null;
  readonly org_id: string | null;
  readonly record_id: string | null;
  readonly error: unknown;
}

/** A timer that looks back to `since`, or one record of it, that the sweep did not get done. */
export interface Behind {
  readonly timer: string;
  readonly org_id: string | null;
  /** Null: the timer could not be read, and so none of its records was seen. */
  readonly record_id: string | null;
  readonly since: Date;
}

export interface SweepParts {
  /** As `superseo_api`: the records of the organizations. */
  readonly app: Database;
  /** As `superseo_system`: which organizations there are, and the functions of the platform's own sweep. */
  readonly system: Database;
  /** As `superseo_admin`: the platform's knowledge and playbooks. */
  readonly admin: Database;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly jobs: JobPort<Trx>;
  readonly machines: MachinePort<Trx>;
  /** The most records of one timer in one organization at a time. The rest are taken a minute later. */
  readonly limit?: number;
}

export interface Swept {
  readonly due: readonly DueTimer[];
  /** A record that could not be changed holds no other back, and is tried again a minute later. */
  readonly failed: readonly FailedTimer[];
  readonly behind: readonly Behind[];
}

const earliest = (dates: readonly Date[]): Date => new Date(Math.min(...dates.map((date) => date.getTime())));

/** The last time that a clock in this zone showed so many minutes past midnight, and the next. */
function around(now: Date, zone: string, minutes: number): { last: Date; next: Date } {
  const { date } = localTime(now, zone);
  const at = (days: number) => momentOf({ date: addDays(date, days), minutes }, zone);
  return at(0) <= now ? { last: at(0), next: at(1) } : { last: at(-1), next: at(0) };
}

export function whenOf(
  orgId: string,
  zone: string,
  now: Date,
  since: Date,
  unknownZones: readonly string[] = [],
): When {
  const turn = around(now, zone, 6 * 60);
  const orchestrator = around(now, zone, 5 * 60);
  return {
    orgId,
    now,
    since,
    zone,
    unknownZones,
    today: localTime(now, zone).date,
    turn: turn.last,
    nextTurn: turn.next,
    orchestratorTurn: orchestrator.last,
    nextOrchestratorTurn: orchestrator.next,
    night: around(now, zone, 2 * 60).last,
    midnight: around(now, zone, 0).last,
  };
}

const isOf = (one: Behind, orgId: string | null, timer: string): boolean =>
  one.org_id === orgId && one.timer === timer;

/** From when a timer is read: from the sweep before, or from where it could not be read. */
const sinceOf = (held: readonly Behind[], since: Date): Date =>
  earliest([since, ...held.flatMap((one) => (one.record_id === null ? [one.since] : []))]);

/** An organization that could not be swept at all: each of its timers that looks back stays where it was. */
const allBehind = (orgId: string, since: Date, held: readonly Behind[]): Behind[] =>
  finders
    .filter(({ looksBack }) => looksBack)
    .flatMap(({ timer }) => {
      const mine = held.filter((one) => isOf(one, orgId, timer));
      return [
        { timer, org_id: orgId, record_id: null, since: sinceOf(mine, since) },
        ...mine.filter(({ record_id }) => record_id !== null),
      ];
    });

async function find(
  trx: Trx,
  finder: Finder,
  when: When,
  limit: number | null,
  id?: string,
): Promise<Found[]> {
  const { rows } = await sql<Found>`
    select q.* from (${finder.query(when)}) q
    where q.due_at <= ${when.now} and (${id ?? null}::uuid is null or q.id = ${id ?? null})
    order by q.due_at, q.id limit ${limit}`.execute(trx);
  return rows;
}

export function createSweep(parts: SweepParts) {
  const { app, system, admin, clock, ids, jobs, machines, limit = 500 } = parts;
  const orgParts: JobParts = { database: app, clock, ids, jobs };
  const platformParts: JobParts = { database: admin, clock, ids, jobs };
  const jobKind = 'sweep.timers';

  /** Acts on one record. Null when it is not due any more: somebody was faster. */
  function act(
    where: JobParts,
    orgId: string | null,
    finder: Finder,
    when: When,
    id: string,
  ): Promise<DueTimer | null> {
    return asJob(where, { server: orgId === null ? 'admin' : 'main', orgId, jobKind }, async (call) => {
      const { trx } = call;
      if (finder.change !== undefined) {
        await sql`select from ${sql.table(finder.table)} where id = ${id} for update`.execute(trx);
      }
      const [row] = await find(trx, finder, when, 1, id);
      if (row === undefined) return null;
      const job = finder.job?.(row, when) ?? null;
      const more = (await finder.change?.(row, { call, machines, when })) ?? [];
      const queued = job === null ? more : [job, ...more];
      for (const one of queued) await call.enqueue(one);
      return {
        timer: finder.timer,
        org_id: orgId,
        record: { table: finder.table, id },
        due_at: row.due_at,
        jobs: queued,
      };
    });
  }

  async function sweepWith(
    where: JobParts,
    orgId: string | null,
    list: readonly Finder[],
    when: When,
    held: readonly Behind[],
  ): Promise<Swept> {
    const due: DueTimer[] = [];
    const failed: FailedTimer[] = [];
    const behind: Behind[] = [];
    const read = (finder: Finder, from: Date) =>
      asJob(where, { server: orgId === null ? 'admin' : 'main', orgId, jobKind }, ({ trx }) =>
        find(trx, finder, { ...when, since: from }, finder.looksBack ? null : limit),
      );
    for (const finder of list) {
      const { timer } = finder;
      const mine = finder.looksBack ? held.filter((one) => isOf(one, orgId, timer)) : [];
      const records = mine.filter(({ record_id }) => record_id !== null);
      const from = sinceOf(mine, when.since);
      /** The records to act on, each with the time from which it is open. */
      const open = new Map<string, Date>();
      try {
        for (const { id } of await read(finder, from)) open.set(id, from);
      } catch (error) {
        failed.push({ timer, org_id: orgId, record_id: null, error });
        if (finder.looksBack) behind.push({ timer, org_id: orgId, record_id: null, since: from }, ...records);
        continue;
      }
      for (const { record_id: id, since } of records) {
        if (id !== null) open.set(id, earliest([since, open.get(id) ?? since]));
      }
      for (const [id, since] of open) {
        try {
          const done = await act(where, orgId, finder, { ...when, since }, id);
          if (done !== null) due.push(done);
        } catch (error) {
          failed.push({ timer, org_id: orgId, record_id: id, error });
          if (finder.looksBack) behind.push({ timer, org_id: orgId, record_id: id, since });
        }
      }
    }
    return { due, failed, behind };
  }

  /** The names of the zones that the database knows. They come with its release, and reading them is slow. */
  let known: Promise<ReadonlySet<string>> | null = null;
  function knownZones(): Promise<ReadonlySet<string>> {
    known ??= app
      .transaction({ kind: 'job', app: 'app' }, (trx) =>
        sql<{ name: string }>`select name from pg_timezone_names`.execute(trx),
      )
      .then(({ rows }) => new Set(rows.map(({ name }) => name.toLowerCase())))
      .catch((error: unknown) => {
        known = null;
        throw error;
      });
    return known;
  }

  /** The zones that the people of the organization set. */
  async function zonesOf(trx: Trx, orgId: string): Promise<string[]> {
    const { rows } = await sql<{ zone: string }>`
      select time_zone as zone from notification_schedules
        where org_id = ${orgId} and time_zone is not null
      union select time_zone from app.people_of_org() where time_zone is not null`.execute(trx);
    return rows.map(({ zone }) => zone);
  }

  /** Those that cannot be worked with: the times of such a person are the organization's. */
  async function unknownOf(zones: readonly string[]): Promise<string[]> {
    if (zones.length === 0) return [];
    const names = await knownZones();
    return zones.filter((zone) => !names.has(zone.toLowerCase()) || !isZone(zone));
  }

  async function organization(orgId: string, since: Date, behind: readonly Behind[] = []): Promise<Swept> {
    const read = await app.transaction({ kind: 'job', app: 'app', orgId }, async (trx) => {
      const row = await trx
        .selectFrom('organizations')
        .select('time_zone')
        .where('id', '=', orgId)
        .executeTakeFirst();
      return row === undefined ? null : { zone: row.time_zone, zones: await zonesOf(trx, orgId) };
    });
    // Deleted since the list of organizations was read.
    if (read === null) return { due: [], failed: [], behind: [] };
    const when = whenOf(orgId, read.zone, clock.now(), since, await unknownOf(read.zones));
    return sweepWith(orgParts, orgId, finders, when, behind);
  }

  /** The records of the platform itself, and the ones that lie across the organizations. */
  async function platform(since: Date, behind: readonly Behind[] = []): Promise<Swept> {
    const now = clock.now();
    const when = whenOf('', 'UTC', now, since);
    const swept = await sweepWith(platformParts, null, platformFinders, when, behind);
    const due = [...swept.due];
    const failed = [...swept.failed];
    try {
      const venues = await system.transaction({ kind: 'job', app: 'app' }, async (trx) => {
        const { rows } = await sql<{ venue_id: string; verify_state: string }>`
          select * from app.sweep_venues(${now})`.execute(trx);
        const done: DueTimer[] = [];
        for (const { venue_id, verify_state } of rows) {
          const isDue = verify_state === 'due';
          const job = {
            kind: 'research.verify',
            payload: { venue_id },
            key: `research.verify:${venue_id}`,
          } as const;
          // In the same transaction: a place that is due is not found a second time.
          if (isDue) await jobs.add(trx, { run_at: null, queue: null, ...job });
          done.push({
            timer: isDue ? 'venue_verification' : 'venue_overdue',
            org_id: null,
            record: { table: 'venues', id: venue_id },
            due_at: now,
            jobs: isDue ? [job] : [],
          });
        }
        return done;
      });
      due.push(...venues);
    } catch (error) {
      failed.push({ timer: 'venue_verification', org_id: null, record_id: null, error });
    }
    for (const name of cleaners) {
      try {
        await system.transaction({ kind: 'job', app: 'app' }, (trx) =>
          sql`select ${sql.raw(`app.${name}`)}(${now}::timestamptz)`.execute(trx),
        );
      } catch (error) {
        failed.push({ timer: null, org_id: null, record_id: null, error });
      }
    }
    return { due, failed, behind: swept.behind };
  }

  return {
    organization,
    platform,
    /** Everything that is due now, one organization after another. */
    async run({
      since,
      behind = [],
    }: {
      readonly since: Date;
      readonly behind?: readonly Behind[];
    }): Promise<Swept> {
      const { rows } = await system.transaction({ kind: 'job', app: 'app' }, (trx) =>
        sql<{ id: string }>`select id from app.organization_ids() as id`.execute(trx),
      );
      const swept: Swept[] = [await platform(since, behind)];
      for (const { id } of rows) {
        try {
          swept.push(await organization(id, since, behind));
        } catch (error) {
          swept.push({
            due: [],
            failed: [{ timer: null, org_id: id, record_id: null, error }],
            behind: allBehind(id, since, behind),
          });
        }
      }
      return {
        due: swept.flatMap(({ due }) => due),
        failed: swept.flatMap(({ failed }) => failed),
        behind: swept.flatMap((one) => one.behind),
      };
    },
  };
}
export type Sweep = ReturnType<typeof createSweep>;

/** What the database ends or removes by itself, for rows that belong to no organization. */
const cleaners = [
  'refuse_unanswered_logins',
  'expire_admin_logins',
  'end_lapsed_support_sessions',
  'expire_platform_approvals',
  'remove_unused_clients',
  'expire_sessions',
  'expire_idempotency_keys',
  'expire_query_runs',
  'drop_previous_provider_app_credentials',
] as const;
