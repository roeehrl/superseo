/**
 * When the jobs on the clock run: the times they begin with, the ones that `job.schedule_set` put in their
 * place, and what the worker wrote down of its last runs. Chapter 25 section 5, the setting in chapter 27
 * section 18. The worker reads the setting again every minute.
 */
import { type JobKind, job } from '@superseo/api-contract/manifest/jobs';
import type { AdminData, Wire } from '@superseo/api-contract/ops';
import { clockSchedules, minuteSchedule } from '@superseo/api-contract/ops/admin/job';
import { json, type Trx } from '@superseo/db';
import { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { nextRun, parseCron } from './cron.ts';
import { readSetting, writeSetting } from './settings.ts';

export type ScheduleShown = Wire<AdminData<'job.schedule_set'>>;

const minute = 60_000;
/** `{ "<job kind>": "<cron expression in UTC>" }`: only the kinds that somebody changed. */
export const schedulesKey = 'job.schedules';
/** The worker alone writes it. */
const stateKey = 'worker.schedule';

const changedSchema = z.record(z.string(), z.string());
const stateSchema = z.object({
  swept_at: z.iso.datetime().optional(),
  runs: z.record(z.string(), z.iso.datetime()).default({}),
});

export async function readChanged(trx: Trx): Promise<Readonly<Record<string, string>>> {
  return changedSchema.parse((await readSetting(trx, schedulesKey))?.value ?? {});
}

/** Writes the time of one kind. Null takes it out, and the first one holds again. Answers the id of the row. */
export async function writeChanged(ctx: WriteContext, kind: JobKind, cron: string | null): Promise<string> {
  const { [kind]: _, ...others } = await readChanged(ctx.trx);
  return writeSetting(ctx, schedulesKey, json(cron === null ? others : { ...others, [kind]: cron }));
}

export async function readSchedules(ctx: ReadContext): Promise<ScheduleShown[]> {
  const changed = await readChanged(ctx.trx);
  const parsed = stateSchema.safeParse((await readSetting(ctx.trx, stateKey))?.value ?? {});
  const state = parsed.success ? parsed.data : stateSchema.parse({});
  const soon = new Date(Math.floor(ctx.now.getTime() / minute) * minute + minute);

  const show = (
    { kind, cron: first_cron, for_each }: { kind: JobKind; cron: string; for_each: string | null },
    can_change: boolean,
    last: string | undefined,
  ): ScheduleShown => {
    const { does, schedule } = job(kind);
    const cron = can_change ? (changed[kind] ?? first_cron) : first_cron;
    // A time that passed since the last run, while the worker was away or before it was set, is made up for.
    const next = nextRun(parseCron(cron), last === undefined ? ctx.now : new Date(last));
    return {
      kind,
      does,
      runs: schedule,
      for_each,
      cron,
      first_cron,
      is_changed: cron !== first_cron,
      can_change,
      last_run_at: last === undefined ? null : new Date(last),
      next_run_at: next !== null && next < soon ? soon : next,
    };
  };
  const all = [
    show({ ...minuteSchedule, for_each: null }, false, state.swept_at),
    ...clockSchedules.map((entry) => show(entry, true, state.runs[entry.kind])),
  ];
  const next = ({ next_run_at }: ScheduleShown) =>
    next_run_at === null ? Number.POSITIVE_INFINITY : new Date(next_run_at).getTime();
  return all.sort((a, b) => next(a) - next(b) || a.kind.localeCompare(b.kind, 'en'));
}
