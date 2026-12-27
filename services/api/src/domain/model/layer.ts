/** The model layer of a program: the providers, their keys, the budgets' events and the shadow samples. */
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import { createImageReader, createModelLayer, createProviders, type ModelLayer } from '@superseo/llm';
import { jobCall } from '../../hub/write.ts';
import { laterPort, type Parts } from '../../wiring/define.ts';
import type { Secrets } from '../secrets/secrets.ts';

/** The caller of what the layer writes by itself, beside the call it serves. */
const layerJob: JobKind = 'run.step';

export function createLayer(parts: Parts): ModelLayer {
  const { database, clock, ids, log, ports } = parts;
  const secrets = laterPort(parts, 'secrets') as Secrets;
  return createModelLayer({
    database,
    platform: parts.platform ?? null,
    providers:
      parts.providers ??
      createProviders({
        keys: {
          // Marks the key as used, so it takes a transaction of its own.
          read: (provider) =>
            database.transaction({ kind: 'job', app: 'app' }, (trx) =>
              secrets.openProviderKey(
                jobCall({ trx, jobKind: layerJob, orgId: null, clock, ids, jobs: ports.jobs }),
                provider,
              ),
            ),
        },
        images: createImageReader({
          database,
          platform: parts.platform ?? null,
          files: laterPort(parts, 'files'),
        }),
        clock,
        fetch: parts.fetch,
      }),
    clock,
    ids,
    hooks: {
      async budgetCrossed(trx, crossing) {
        const { orgId, budgetId, passed } = crossing;
        const { product_id } = await trx
          .selectFrom('budgets')
          .select('product_id')
          .where('org_id', '=', orgId)
          .where('id', '=', budgetId)
          .executeTakeFirstOrThrow();
        const call = jobCall({ trx, jobKind: layerJob, orgId, clock, ids, jobs: ports.jobs });
        await call.emit({
          name: passed === 'warned' ? 'budget.warned' : 'budget.spent',
          record: { kind: 'budget', id: budgetId },
          product_id,
          params: {
            subject: crossing.subject,
            period: crossing.period,
            period_start: crossing.periodStart,
            amount_micros: crossing.amountMicros,
            spent_micros: crossing.spentMicros,
          },
        });
      },
      alert(alert) {
        const { kind, ...about } = alert;
        const say = kind === 'shadow' ? log.warn : log.error;
        say({ alert: `model_${kind}`, ...about }, 'The model layer needs a person of the platform');
      },
      queueShadow: (trx, { org_id, ...payload }) =>
        ports.jobs.add(trx, {
          kind: 'eval.shadow',
          payload: { org_id, ...payload },
          run_at: null,
          key: `eval.shadow:${payload.shadow_run_id}:${payload.model_call_id}`,
          queue: null,
        }),
    },
  });
}
