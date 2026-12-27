import { isJobKind } from '@superseo/api-contract/manifest/jobs';
import { jobQueues, queueOfKind } from '@superseo/api-contract/ops/admin/job';
import contracts, { workerSilence } from '@superseo/api-contract/ops/admin/worker';
import { adminRoutes } from '../../declare.ts';
import { mayKnow, orgNames } from '../../domain/fleet/names.ts';
import { lastSweep, readWorkerRecords, workerHealth } from '../../domain/fleet/workers.ts';

export default adminRoutes(contracts, {
  'worker.list': {
    async run(ctx) {
      const records = await readWorkerRecords(ctx.trx, ctx.now);
      const orgs = await orgNames(
        ctx,
        records.flatMap(({ running }) => running.map(({ org_id }) => org_id)),
      );
      return {
        // What ended by kind is counted into `job.stats`, over all workers.
        workers: records.map(({ ended: _, ...record }) => {
          const served = new Set(record.kinds.map((kind) => queueOfKind(kind)));
          return {
            ...record,
            health: workerHealth(record, ctx.now),
            queues: jobQueues.map(({ key }) => key).filter((queue) => served.has(queue)),
            kinds: record.kinds.filter(isJobKind),
            running: record.running.map((one) => ({
              ...one,
              org_id: mayKnow(ctx, one.org_id) ? one.org_id : null,
              org_name: orgs.get(one.org_id ?? '') ?? null,
            })),
          };
        }),
        silence: workerSilence,
        last_sweep_at: await lastSweep(ctx.trx),
      };
    },
  },
});
