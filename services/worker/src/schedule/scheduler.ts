/**
 * The part of the one-a-minute job that queues the recurring work. It compares each schedule with the time
 * its last run was queued, so what fell due while the worker was down is queued once when it is back.
 */

import type { Log } from '@superseo/api';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { JobPort } from '@superseo/api-contract/ports';
import type { Clock } from '@superseo/api-contract/primitives';
import type { Database, Trx } from '@superseo/db';
import type { AnyJob } from '../define.ts';
import { lastDue, nextDue, parseCron } from './cron.ts';
import { readOverrides, readState, type ScheduleState } from './state.ts';
import { minuteJob, type Schedule, schedules } from './table.ts';
import type { Target } from './targets.ts';

export interface SchedulerParts {
  readonly app: Database;
  readonly admin: Database;
  readonly organizationIds: () => Promise<string[]>;
  readonly jobs: JobPort<Trx>;
  readonly clock: Clock;
  readonly log: Log;
  /** The kinds this worker can run. A schedule of another kind is not queued, for nobody would take it. */
  readonly definitions: ReadonlyMap<JobKind, AnyJob>;
}

export interface ScheduledRun {
  readonly kind: JobKind;
  readonly cron: string;
  readonly last: Date | null;
  readonly next: Date | null;
}

export interface Scheduler {
  /** Queues what fell due since its last run. Answers the runs to remember, and how many jobs it queued. */
  queueDue(state: ScheduleState | null): Promise<{ runs: Map<JobKind, Date>; queued: number }>;
  /** For `job.schedule_list`: each recurring job with its last and its next run. */
  list(): Promise<ScheduledRun[]>;
}

export function createScheduler(parts: SchedulerParts): Scheduler {
  const { app, admin, organizationIds, jobs, clock, log, definitions } = parts;
  /** The kinds whose schedule stands still. Each is logged once, and not every minute. */
  const skipped = new Set<JobKind>();

  /** The expression in force. One that cannot be read is logged, and the time of table.ts holds. */
  function cronOf(schedule: Schedule, overrides: ReadonlyMap<string, string>) {
    const changed = overrides.get(schedule.kind);
    if (changed !== undefined) {
      try {
        return { text: changed, cron: parseCron(changed) };
      } catch {
        log.error({ kind: schedule.kind }, 'The schedule that was set cannot be read');
      }
    }
    return { text: schedule.cron, cron: parseCron(schedule.cron) };
  }

  async function queue(schedule: Schedule, due: Date): Promise<number> {
    const { kind, each, platform } = schedule;
    const now = clock.now();
    const add = (trx: Trx, orgId: string | null, target: Target) =>
      jobs.add(trx, {
        kind,
        payload: orgId === null ? target.payload : { ...target.payload, org_id: orgId },
        run_at: now,
        key: `${kind}:${target.id}`,
        queue: target.queue ?? null,
      });
    if (each === undefined) {
      const targets: readonly Target[] =
        platform === undefined
          ? [{ id: 'platform', payload: {} }]
          : await admin.transaction({ kind: 'job', app: 'admin' }, (trx) => platform(trx, due));
      await app.transaction({ kind: 'job', app: 'app' }, async (trx) => {
        for (const target of targets) await add(trx, null, target);
      });
      return targets.length;
    }
    const own = definitions.get(kind)?.targets;
    let queued = 0;
    for (const orgId of await organizationIds()) {
      queued += await app.transaction({ kind: 'job', app: 'app', orgId }, async (trx) => {
        const targets =
          own === undefined
            ? await each(trx, { orgId, now: due })
            : (await own(trx, { orgId, now: due })).map((payload) => ({
                id: [orgId, ...Object.values(payload)].join(':'),
                payload,
              }));
        for (const target of targets) await add(trx, orgId, target);
        return targets.length;
      });
    }
    return queued;
  }

  return {
    async queueDue(state) {
      const now = clock.now();
      const overrides = await readOverrides(admin);
      const runs = new Map(state?.runs);
      let queued = 0;
      for (const schedule of schedules) {
        const { kind } = schedule;
        if (!definitions.has(kind)) {
          if (!skipped.has(kind))
            log.warn({ kind }, 'Nobody has built this kind, so its schedule is not queued');
          skipped.add(kind);
          continue;
        }
        const last = runs.get(kind);
        if (last === undefined) {
          // The first time it is seen. Its next time is its first run.
          runs.set(kind, new Date(now.getTime() - 60_000));
        }
        const due = lastDue(cronOf(schedule, overrides).cron, runs.get(kind) ?? now, now);
        if (due === null) continue;
        try {
          queued += await queue(schedule, due);
          runs.set(kind, due);
        } catch (error) {
          log.error({ error, kind }, 'A schedule could not be queued. The next minute tries again');
        }
      }
      return { runs, queued };
    },

    async list() {
      const now = clock.now();
      const [state, overrides] = await Promise.all([readState(admin), readOverrides(admin)]);
      const minutely = { kind: minuteJob, cron: '* * * * *' } as const;
      return [minutely, ...schedules].map((schedule) => {
        const { text, cron } = cronOf(schedule, overrides);
        const last = schedule.kind === minuteJob ? state?.sweptAt : state?.runs.get(schedule.kind);
        return { kind: schedule.kind, cron: text, last: last ?? null, next: nextDue(cron, now) };
      });
    },
  };
}
