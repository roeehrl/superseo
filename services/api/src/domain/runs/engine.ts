/** What a handler gives the run engine so that its own transaction starts, copies or stops a run. */
import { createCatalog } from '@superseo/agents';
import { loadDefinitions } from '@superseo/agents/load';
import type { RunDeps, StartRun } from '@superseo/agents/runs';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';

let catalog: Promise<RunDeps['catalog']> | undefined;

const knownTypes = () => {
  catalog ??= loadDefinitions().then(createCatalog);
  return catalog;
};

/**
 * The parts of the engine for `startRun`, `retryRun`, `replayRun`, `forkRun` and `stopRuns`, whose first
 * argument is `ctx.port`. The machines are those of the context, so that an event counts to the call.
 */
export async function runDeps(ctx: WriteContext): Promise<RunDeps> {
  return {
    machines: {
      created: (_call, made) => ctx.created(made as Parameters<WriteContext['created']>[0]),
      transition: (_call, change) => ctx.transition(change),
    },
    catalog: await knownTypes(),
    agentsOn: ctx.hard.agents,
  };
}

/** Whose name stands on a new run. */
export const startedBy = (ctx: ReadContext): NonNullable<StartRun['startedBy']> => ({
  membershipId: ctx.who.membership_id,
  loginId: ctx.who.login_id,
});

/**
 * The budget that a run would get, for the breakpoint `spend_over`: chapter 23 section 15. The engine alone knows
 * it, because it is the smallest of the type's own, what was asked, what the parent has left and what is left
 * today. So the run is made and undone, with no event and no job.
 */
export async function budgetItWouldGet(
  ctx: ReadContext,
  make: (port: ReadContext['port'], deps: RunDeps) => Promise<{ readonly runId: string }>,
): Promise<number> {
  const deps: RunDeps = {
    machines: {
      created: async () => null,
      transition: async () => {
        throw new Error('A run that is only tried changes no state');
      },
    },
    catalog: await knownTypes(),
    agentsOn: ctx.hard.agents,
  };
  const place = sql.ref(`tried_${ctx.ids.next().replaceAll('-', '')}`);
  await sql`savepoint ${place}`.execute(ctx.trx);
  try {
    const { runId } = await make({ ...ctx.port, enqueue: async () => {} }, deps);
    const { budget_micros } = await ctx.trx
      .selectFrom('runs')
      .select('budget_micros')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', runId)
      .executeTakeFirstOrThrow();
    return Number(budget_micros);
  } finally {
    await sql`rollback to savepoint ${place}`.execute(ctx.trx);
  }
}
