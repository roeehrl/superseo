/**
 * How many jobs were done, and how many failed for good, over time. A job that is done leaves the queue without a
 * trace, so the workers count: each record of a worker says what ended by kind since it started, and the difference
 * to its record before is added here. One row of `platform_settings` for each hour in UTC, kept for 8 days:
 *
 *   job.ended.2027-01-12T09  {"40": {"mail.sync": [done, failed]}}
 *
 * The inner keys are the minutes at which 5 minutes began, as the samples of the depth have them (depths.ts). They
 * are there without a job too: a worker that ran and did nothing is not the same as no worker.
 */
import { type JobQueueKey, jobQueues, queueOfKind } from '@superseo/api-contract/ops/admin/job';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { readSetting } from './settings.ts';

const slotLasts = 5 * 60_000;
const keptFor = 8 * 24 * 60 * 60_000;
const prefix = 'job.ended.';
const keyOf = (at: Date): string => `${prefix}${at.toISOString().slice(0, 13)}`;

const count = z.number().int().nonnegative();
const kindsSchema = z.record(z.string(), z.tuple([count, count]));
const hourSchema = z.record(z.string(), kindsSchema);
export type EndedByKind = Readonly<Record<string, readonly [done: number, failed: number]>>;

/** Adds what ended between two records of one worker. The caller holds the row of the records. */
export async function countEnded(
  trx: Trx,
  before: EndedByKind,
  after: EndedByKind,
  now: Date,
): Promise<void> {
  const key = keyOf(now);
  const row = await readSetting(trx, key);
  const hour = hourSchema.parse(row?.value ?? {});
  const slot = new Date(Math.floor(now.getTime() / slotLasts) * slotLasts).toISOString().slice(14, 16);
  const kinds = { ...hour[slot] };
  let isNew = hour[slot] === undefined;
  for (const [kind, [done, failed]] of Object.entries(after)) {
    const [doneBefore, failedBefore] = before[kind] ?? [0, 0];
    const more = [Math.max(0, done - doneBefore), Math.max(0, failed - failedBefore)] as const;
    if (more[0] + more[1] === 0) continue;
    const [sumDone, sumFailed] = kinds[kind] ?? [0, 0];
    kinds[kind] = [sumDone + more[0], sumFailed + more[1]];
    isNew = true;
  }
  if (!isNew) return;
  const value = json({ ...hour, [slot]: kinds } as JsonObject);
  await trx
    .insertInto('platform_settings')
    .values({ key, value, changed_at: now })
    .onConflict((conflict) => conflict.column('key').doUpdateSet({ value, changed_at: now }))
    .execute();
  if (row !== undefined) return;
  await trx
    .deleteFrom('platform_settings')
    .where('key', 'like', `${prefix}%`)
    .where('key', '<', keyOf(new Date(now.getTime() - keptFor)))
    .execute();
}

interface Ended {
  readonly done: number;
  readonly failed: number;
}

/** What ended from a moment on, over all organizations. Null: no worker counted in that time. */
export async function readEnded(
  ctx: ReadContext,
  from: Date,
): Promise<{ total: Ended; queues: ReadonlyMap<JobQueueKey, Ended> } | null> {
  const rows = await ctx.trx
    .selectFrom('platform_settings')
    .select(['key', 'value'])
    .where('key', 'like', `${prefix}%`)
    .where('key', '>=', keyOf(from))
    .execute();
  const slots = rows.flatMap(({ key, value }) =>
    Object.entries(hourSchema.parse(value))
      .filter(
        ([slot]) => Date.parse(`${key.slice(prefix.length)}:${slot}:00.000Z`) > from.getTime() - slotLasts,
      )
      .map(([, kinds]) => kinds),
  );
  if (slots.length === 0) return null;
  const all = slots.flatMap((kinds) => Object.entries(kinds));
  const sum = (entries: typeof all): Ended =>
    entries.reduce(
      (total, [, [done, failed]]) => ({ done: total.done + done, failed: total.failed + failed }),
      { done: 0, failed: 0 },
    );
  return {
    total: sum(all),
    queues: new Map(
      jobQueues.map(({ key }) => [key, sum(all.filter(([kind]) => queueOfKind(kind) === key))]),
    ),
  };
}
