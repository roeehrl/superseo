/**
 * What the schedule remembers, in two rows of `platform_settings`: when each run was last queued, which the
 * worker writes, and the times that `job.schedule_set` put in place of those of table.ts.
 */
import { isJobKind, type JobKind } from '@superseo/api-contract/manifest/jobs';
import { type Database, json, type Trx } from '@superseo/db';
import { z } from 'zod';
import type { Behind } from '../api.ts';

/** `{ "<job kind>": "<cron expression, UTC>" }`. Written by `job.schedule_set`. */
export const scheduleOverridesKey = 'job.schedules';
/** `{ "swept_at": ..., "behind": [...], "runs": { "<job kind>": ... } }`. Written by the worker alone. */
export const scheduleStateKey = 'worker.schedule';

const stateSchema = z.object({
  swept_at: z.iso.datetime(),
  behind: z
    .array(
      z.object({
        timer: z.string(),
        org_id: z.string().nullable(),
        record_id: z.string().nullable(),
        since: z.iso.datetime(),
      }),
    )
    .default([]),
  runs: z.record(z.string(), z.iso.datetime()),
});
const overridesSchema = z.record(z.string(), z.string());

export interface ScheduleState {
  /** When the sweep last finished what was due. */
  readonly sweptAt: Date;
  /** What a sweep could not do of the times that no record holds, and from when it is still open. */
  readonly behind: readonly Behind[];
  readonly runs: ReadonlyMap<JobKind, Date>;
}

const caller = { kind: 'job', app: 'admin' } as const;

const read = async (trx: Trx, key: string): Promise<unknown> =>
  (await trx.selectFrom('platform_settings').select('value').where('key', '=', key).executeTakeFirst())
    ?.value;

export function readState(admin: Database): Promise<ScheduleState | null> {
  return admin.transaction(
    caller,
    async (trx) => {
      const parsed = stateSchema.safeParse(await read(trx, scheduleStateKey));
      if (!parsed.success) return null;
      const runs = Object.entries(parsed.data.runs).flatMap(([kind, at]) =>
        isJobKind(kind) ? [[kind, new Date(at)] as const] : [],
      );
      const { swept_at, behind } = parsed.data;
      return {
        sweptAt: new Date(swept_at),
        behind: behind.map((one) => ({ ...one, since: new Date(one.since) })),
        runs: new Map(runs),
      };
    },
    { readOnly: true },
  );
}

export async function writeState(
  admin: Database,
  { sweptAt, behind, runs }: ScheduleState,
  now: Date,
): Promise<void> {
  const value = json({
    swept_at: sweptAt.toISOString(),
    behind: behind.map((one) => ({ ...one, since: one.since.toISOString() })),
    runs: Object.fromEntries([...runs].map(([kind, at]) => [kind, at.toISOString()])),
  });
  await admin.transaction(caller, (trx) =>
    trx
      .insertInto('platform_settings')
      .values({ key: scheduleStateKey, value, changed_at: now })
      .onConflict((conflict) => conflict.column('key').doUpdateSet({ value, changed_at: now }))
      .execute(),
  );
}

export async function readOverrides(admin: Database): Promise<ReadonlyMap<string, string>> {
  const value = await admin.transaction(caller, (trx) => read(trx, scheduleOverridesKey), { readOnly: true });
  return new Map(Object.entries(overridesSchema.catch({}).parse(value ?? {})));
}
