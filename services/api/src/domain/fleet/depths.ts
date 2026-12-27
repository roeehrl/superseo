/**
 * The depth of the queues over time. A job that is done leaves the queue, so its history is the samples that the
 * database takes at every sweep: one row of `platform_settings` for each UTC day (migration 0211).
 */
import { depthAlert, type JobQueueKey, jobQueues, queueOfKind } from '@superseo/api-contract/ops/admin/job';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';

const minute = 60_000;
const day = 24 * 60 * minute;
const prefix = 'job.depths.';

/** How far back a range goes, and how many minutes one of its points stands for. */
export const jobRanges = {
  '1h': { lasts: 60 * minute, point_minutes: 5 },
  '24h': { lasts: day, point_minutes: 15 },
  '7d': { lasts: 7 * day, point_minutes: 120 },
} as const;
export type JobRange = keyof typeof jobRanges;

const count = z.number().int().nonnegative();
const sampleSchema = z.object({
  n: count,
  /** Waiting, running, failed, and for how many seconds the oldest waiting one was due. */
  kinds: z.record(z.string(), z.tuple([count, count, count, count])),
});
const daySchema = z.record(z.string(), sampleSchema);

export interface QueueSample {
  readonly at: Date;
  readonly total: number;
  readonly queues: ReadonlyMap<JobQueueKey, Depth>;
}
interface Depth {
  waiting: number;
  running: number;
  failed: number;
  oldest_waited_seconds: number;
}
const none: Depth = { waiting: 0, running: 0, failed: 0, oldest_waited_seconds: 0 };

function byQueue(kinds: z.output<typeof sampleSchema>['kinds']): ReadonlyMap<JobQueueKey, Depth> {
  const queues = new Map<JobQueueKey, Depth>();
  for (const [kind, [waiting, running, failed, oldest]] of Object.entries(kinds)) {
    const queue = queueOfKind(kind);
    const sum = queues.get(queue) ?? none;
    queues.set(queue, {
      waiting: sum.waiting + waiting,
      running: sum.running + running,
      failed: sum.failed + failed,
      oldest_waited_seconds: Math.max(sum.oldest_waited_seconds, oldest),
    });
  }
  return queues;
}

/** The samples from a moment on, the oldest first. A sample has the moment at which its 5 minutes began. */
export async function readSamples(ctx: ReadContext, from: Date): Promise<QueueSample[]> {
  const rows = await ctx.trx
    .selectFrom('platform_settings')
    .select(['key', 'value'])
    .where('key', 'like', `${prefix}%`)
    .where('key', '>=', `${prefix}${from.toISOString().slice(0, 10)}`)
    .execute();
  return rows
    .flatMap(({ key, value }) =>
      Object.entries(daySchema.parse(value)).map(([slot, sample]) => ({
        at: new Date(`${key.slice(prefix.length)}T${slot}:00.000Z`),
        total: sample.n,
        queues: byQueue(sample.kinds),
      })),
    )
    .filter(({ at }) => at >= from)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

type DepthPoint = Depth & { at: Date };

/** One point for each stretch of so many minutes that has a sample: the one with the most waiting jobs. */
function thin(samples: readonly DepthPoint[], pointMinutes: number): DepthPoint[] {
  const points = new Map<number, DepthPoint>();
  for (const sample of samples) {
    const at = Math.floor(sample.at.getTime() / (pointMinutes * minute)) * pointMinutes * minute;
    const known = points.get(at);
    if (known === undefined || sample.waiting > known.waiting)
      points.set(at, { ...sample, at: new Date(at) });
  }
  return [...points.values()];
}

export function pointsOf(
  samples: readonly QueueSample[],
  pointMinutes: number,
): { total: { at: Date; waiting: number }[]; queues: ReadonlyMap<JobQueueKey, DepthPoint[]> } {
  const total = thin(
    samples.map(({ at, total: waiting }) => ({ ...none, at, waiting })),
    pointMinutes,
  );
  return {
    total: total.map(({ at, waiting }) => ({ at, waiting })),
    queues: new Map(
      jobQueues.map(({ key }) => [
        key,
        thin(
          samples.map(({ at, queues }) => ({ ...(queues.get(key) ?? none), at })),
          pointMinutes,
        ),
      ]),
    ),
  };
}

/** More than the line is waiting now, and was at each sample of the last 15 minutes. */
export function isTooDeep(waiting: number, samples: readonly QueueSample[], now: Date): boolean {
  const from = now.getTime() - (depthAlert.for_minutes + 5) * minute;
  const recent = samples.filter(({ at }) => at.getTime() > from);
  const covered =
    recent[0] !== undefined && now.getTime() - recent[0].at.getTime() >= depthAlert.for_minutes * minute;
  return waiting > depthAlert.waiting && covered && recent.every(({ total }) => total > depthAlert.waiting);
}
