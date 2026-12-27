/**
 * Starts the Auditor on each source of a product that is audited for one engine: every 28 days, after a release and
 * after a change of a listing. Chapter 09 section 5.1, chapter 22 section 6. A person's own audit is
 * `source.audit_start`. What an Auditor returns is recorded when its run ends (../agent_reading_jobs/consumer.ts).
 *
 * A source is audited once a day at most. An audit that began before the release that asks for this one has not seen
 * it, so the work waits until the day is over, and is not left out. An audit whose run ended and whose result was not
 * recorded then is recorded first.
 */
import { enginesOf, recordAuditRun, runningAudit } from '@superseo/api/sources';
import { RefusedError } from '@superseo/api-contract/ops';
import { auditEngineSchema } from '@superseo/api-contract/ops/main/source';
import { sql } from 'kysely';
import { z } from 'zod';
import { startInCall } from '../agent_runs/index.ts';
import { defineJob, GiveUpError, type Later, later } from '../define.ts';

const minute = 60_000;
const day = 24 * 60 * minute;

export default defineJob({
  kind: 'run.audit',
  payload: z.object({ org_id: z.uuid(), product_id: z.uuid(), engine: auditEngineSchema }),
  async run(ctx, { org_id, product_id, engine }) {
    await ctx.inOrg(org_id, async (call) => {
      const { rows } = await sql<{ run_id: string }>`
        select a.run_id from audits a join runs r on r.org_id = a.org_id and r.id = a.run_id
        where a.org_id = ${org_id} and a.product_id = ${product_id} and a.engine = ${engine}
          and a.finished_at is null and r.state in ('done', 'failed', 'stopped', 'stopped_budget')
        order by a.started_at`.execute(call.trx);
      for (const { run_id } of rows) {
        if ((await recordAuditRun(call, ctx.ports.machines, run_id)) === null)
          ctx.log.error({ org_id, run_id }, 'An audit could not be recorded');
      }
    });
    const kinds = Object.keys(enginesOf).filter((kind) => enginesOf[kind]?.includes(engine));
    try {
      // All of them start or none does: a second try would take the audits of the first for those of somebody else.
      return await ctx.inOrg(org_id, async (call): Promise<Later | undefined> => {
        const { trx, clock } = call;
        const now = clock.now();
        const sources = await trx
          .selectFrom('product_sources as s')
          .innerJoin('products as p', (join) =>
            join.onRef('p.org_id', '=', 's.org_id').onRef('p.id', '=', 's.product_id'),
          )
          .select('s.id')
          .where('s.org_id', '=', org_id)
          .where('s.product_id', '=', product_id)
          .where('s.kind', 'in', kinds)
          .where('s.removed_at', 'is', null)
          .where('p.state', 'not in', ['registered', 'archived'])
          .orderBy('s.created_at')
          .orderBy('s.id')
          .forUpdate('s')
          .execute();
        const keyOf = (sourceId: string) => `${ctx.kind}:${sourceId}:${engine}:${ctx.jobId}`;
        let free = 0;
        for (const { id } of sources) {
          const { rows } = await sql<{ is_own: boolean; at: Date }>`
            select r.trigger_detail ->> 'key' is not distinct from ${keyOf(id)} as is_own, a.started_at as at
            from audits a left join runs r on r.org_id = a.org_id and r.id = a.run_id
            where a.org_id = ${org_id} and a.source_id = ${id} and a.engine = ${engine}
            order by a.started_at desc limit 1`.execute(trx);
          const [last] = rows;
          if (last?.is_own) return undefined;
          if (last !== undefined) free = Math.max(free, last.at.getTime() + day);
          // One that the supervisor started has its row only when it ends.
          if ((await runningAudit(trx, org_id, id, engine)) !== undefined) {
            free = Math.max(free, now.getTime() + 30 * minute);
          }
        }
        if (free > now.getTime()) return later(new Date(free), 'It was audited within the last day');
        for (const { id } of sources) {
          const { run_id } = await startInCall(call, ctx.agents, {
            agent_type: 'auditor',
            brief: { source_id: id, engine },
            product_id,
            trigger: 'schedule',
            key: keyOf(id),
          });
          await trx
            .insertInto('audits')
            .values({ org_id, product_id, source_id: id, engine, run_id, started_at: now })
            .execute();
        }
        return undefined;
      });
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      const { reason } = error.refusal;
      const at = ctx.clock.now().getTime();
      if (reason === 'switch') return later(new Date(at + 10 * minute), error.message);
      // The next audit by the schedule is four weeks away, and the budget has room again before that.
      if (reason === 'budget') return later(new Date(at + day), error.message);
      throw new GiveUpError(error.message);
    }
  },
});
