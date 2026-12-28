/**
 * What a run brought, on its row, where not every value of it passes through `points`: the figures of the vitals are
 * no days of a metric, and the counts of packages are of several sources. The frame counts its own points alone.
 * Chapter 15 sections 3 and 6: `collector_runs` has the days that a run covered and the rows that it read.
 */
import type { JobContext } from '../context.ts';
import type { JobDefinition } from '../define.ts';

export interface Brought {
  readonly org_id: string;
  readonly run_id: string;
  /** One for each row that was read. */
  readonly days: readonly string[];
}

export interface Payload {
  readonly org_id: string;
  readonly metric_source_id: string;
}

export function createBrought() {
  const all = new WeakMap<JobContext, Brought>();
  return {
    /** Said during a run, also by one that fails after a part of it was kept. */
    say(ctx: JobContext, brought: Brought): void {
      all.set(ctx, brought);
    },
    /** Called when the run is over. */
    async write(ctx: JobContext): Promise<void> {
      const brought = all.get(ctx);
      if (brought === undefined) return;
      all.delete(ctx);
      const { org_id, run_id, days } = brought;
      const sorted = [...days].sort();
      await ctx.inOrg(org_id, ({ trx }) =>
        trx
          .updateTable('collector_runs')
          .set({
            rows_read: days.length,
            covered_from: sorted[0] ?? null,
            covered_to: sorted.at(-1) ?? null,
          })
          .where('org_id', '=', org_id)
          .where('id', '=', run_id)
          // One that waits is not over, and its next beginning takes the row over.
          .where('state', 'in', ['ok', 'failed'])
          .execute(),
      );
    },
  };
}

/** The job of the frame with something of its own after it. `after` runs when the run was good. */
export function afterRun(
  job: unknown,
  brought: ReturnType<typeof createBrought>,
  after?: (ctx: JobContext, payload: Payload) => Promise<void>,
): JobDefinition<Payload> {
  const collect = job as JobDefinition<Payload>;
  return {
    ...collect,
    async run(ctx, payload) {
      let end: Awaited<ReturnType<typeof collect.run>>;
      try {
        end = await collect.run(ctx, payload);
      } finally {
        await brought.write(ctx);
      }
      if (end === undefined) await after?.(ctx, payload);
      return end;
    },
  };
}
