/**
 * Works out again what the calls of a model cost since the day from which a corrected price holds. Chapter 22
 * section 16.7: the tokens of each call are kept, so the ledger can be computed again.
 *
 * One day of one organization is one transaction. What is right already is left alone, so a second run changes
 * nothing. The budgets are read from the ledger, and follow by themselves.
 */
import type { Database, Trx } from '@superseo/db';
import { recomputeCosts } from '@superseo/llm';
import { sql } from 'kysely';
import { z } from 'zod';
import { defineJob, GiveUpError } from '../define.ts';

const dayMs = 86_400_000;

interface Model {
  readonly provider: string;
  readonly model: string;
}

/** The days, in UTC as the prices have them, on which this ledger has a call of the model. */
async function daysOf(trx: Trx, orgId: string | null, { provider, model }: Model, from: Date, until: Date) {
  const { rows } = await sql<{ day: string }>`
    select distinct (created_at at time zone 'UTC')::date::text as day from model_calls
    where org_id is not distinct from ${orgId}::uuid and provider = ${provider} and model = ${model}
      and created_at >= ${from} and created_at < ${until}
    order by day`.execute(trx);
  return rows.map(({ day }) => new Date(`${day}T00:00:00Z`));
}

/** A step shows what its calls cost together, so it is added up again with them. */
const addUpSteps = (trx: Trx, orgId: string, { provider, model }: Model, from: Date, until: Date) =>
  sql`
    update run_steps s set cost_micros = again.cost
    from (
      select c.run_step_id, sum(c.cost_micros)::bigint as cost from model_calls c
      where c.org_id = ${orgId}::uuid and c.run_step_id in (
        select changed.run_step_id from model_calls changed
        where changed.org_id = ${orgId}::uuid and changed.provider = ${provider} and changed.model = ${model}
          and changed.created_at >= ${from} and changed.created_at < ${until})
      group by c.run_step_id
    ) again
    where s.org_id = ${orgId}::uuid and s.id = again.run_step_id and s.cost_micros <> again.cost`.execute(
    trx,
  );

/** A run shows what all its calls cost, as the engine keeps it, so it is added up again too. */
const addUpRuns = (trx: Trx, orgId: string, { provider, model }: Model, from: Date, until: Date) =>
  sql`
    update runs r set spent_micros = again.cost
    from (
      select c.run_id, sum(c.cost_micros)::bigint as cost from model_calls c
      where c.org_id = ${orgId}::uuid and c.run_id in (
        select changed.run_id from model_calls changed
        where changed.org_id = ${orgId}::uuid and changed.provider = ${provider} and changed.model = ${model}
          and changed.created_at >= ${from} and changed.created_at < ${until})
      group by c.run_id
    ) again
    where r.org_id = ${orgId}::uuid and r.id = again.run_id and r.spent_micros <> again.cost`.execute(trx);

export default defineJob({
  kind: 'price.recompute',
  payload: z.object({ model_id: z.uuid(), starts_on: z.iso.date() }),
  async run(ctx, { model_id, starts_on }) {
    const found: Model | undefined = await ctx.asPlatform(({ trx }) =>
      trx
        .selectFrom('models')
        .innerJoin('ai_providers', 'ai_providers.id', 'models.provider_id')
        .select(['models.key as model', 'ai_providers.key as provider'])
        .where('models.id', '=', model_id)
        .executeTakeFirst(),
    );
    if (found === undefined) throw new GiveUpError(`There is no model ${model_id}`);
    const from = new Date(`${starts_on}T00:00:00Z`);
    // A call of this very moment is among them. What comes later is priced as it should be.
    const until = new Date(ctx.now.getTime() + 1);
    const sum = { calls: 0, changed: 0, difference_micros: 0 };

    async function ledger(database: Database, orgId: string | null): Promise<void> {
      const caller =
        orgId === null
          ? ({ kind: 'job', app: 'admin' } as const)
          : ({ kind: 'job', app: 'app', orgId } as const);
      const model = found as Model;
      for (const day of await database.transaction(caller, (trx) => daysOf(trx, orgId, model, from, until))) {
        ctx.signal.throwIfAborted();
        const end = new Date(Math.min(day.getTime() + dayMs, until.getTime()));
        const done = await database.transaction(caller, async (trx) => {
          const again = await recomputeCosts(trx, { ...model, from: day, until: end, orgId });
          if (orgId !== null && again.changed > 0) {
            await addUpSteps(trx, orgId, model, day, end);
            await addUpRuns(trx, orgId, model, day, end);
          }
          return again;
        });
        sum.calls += done.calls;
        sum.changed += done.changed;
        sum.difference_micros += done.differenceMicros;
      }
    }
    for (const orgId of await ctx.organizationIds()) await ledger(ctx.app, orgId);
    // The platform's own calls are no organization's to see, and only the admin app writes them.
    await ledger(ctx.admin, null);
    ctx.log.info({ ...found, starts_on, ...sum }, 'The costs were computed again');
  },
});
