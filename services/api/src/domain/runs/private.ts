/**
 * Runs that work in a private chat. A chat thread belongs to one person until it is shared (chapter 27), and
 * the runs it started, with their retries and copies, hold what was said in it. Everybody of the organization
 * sees that such a run exists, what it costs and how it ends. Only who may read the thread sees more.
 */
import { refuse } from '@superseo/api-contract/ops';
import { type RawBuilder, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';

/** The threads that a platform agent answers in: its own run's, and those above it. */
async function ownThreads(ctx: ReadContext): Promise<string[]> {
  const { caller, orgId, trx } = ctx;
  if (caller.kind !== 'platform_agent') return [];
  const { rows } = await sql<{ thread_id: string }>`
    with recursive line as (
      select id, parent_run_id, source_run_id, trigger_detail from runs
        where org_id = ${orgId} and id = ${caller.runId}
      union
      select r.id, r.parent_run_id, r.source_run_id, r.trigger_detail from runs r
        join line l on r.id in (l.parent_run_id, l.source_run_id)
        where r.org_id = ${orgId}
    )
    select trigger_detail->>'thread_id' as thread_id from line where trigger_detail ? 'thread_id'`.execute(
    trx,
  );
  return rows.map((row) => row.thread_id);
}

/** Whether the run `r` of the query around it works in a chat that the caller may not read. */
export async function isPrivateRun(ctx: ReadContext): Promise<RawBuilder<boolean>> {
  // A job shows nothing to anybody.
  if (ctx.caller.kind === 'job') return sql<boolean>`false`;
  const own = await ownThreads(ctx);
  return sql<boolean>`exists (
    with recursive line as (
      select r.id as id, r.parent_run_id as parent_run_id, r.source_run_id as source_run_id,
        r.trigger_detail->>'thread_id' as thread_id
      union
      select a.id, a.parent_run_id, a.source_run_id, a.trigger_detail->>'thread_id'
        from runs a join line l on a.id in (l.parent_run_id, l.source_run_id)
        where a.org_id = ${ctx.orgId}
    )
    select 1 from line where line.thread_id is not null
      and not (line.thread_id = any(${own}::text[]))
      and not exists (select 1 from chat_threads t where t.org_id = ${ctx.orgId} and t.id::text = line.thread_id)
  )`;
}

export interface FoundRun {
  readonly id: string;
  readonly product_id: string | null;
  readonly agent_type: string;
  readonly state: string;
  readonly is_private: boolean;
}

/** The run that a call names. Another organization's is not found, and another product's is out of scope. */
export async function findRun(ctx: ReadContext, runId: string): Promise<FoundRun> {
  const hidden = await isPrivateRun(ctx);
  const { rows } = await sql<FoundRun>`
    select r.id, r.product_id, r.agent_type, r.state, ${hidden} as is_private from runs r
      where r.org_id = ${ctx.orgId} and r.id = ${runId}`.execute(ctx.trx);
  const [run] = rows;
  if (run === undefined) throw refuse.notFound('run');
  ctx.inScope(run.product_id);
  return run;
}

/** For what would give away the content of the run: a copy goes on with it, and an export carries it. */
export async function findOpenRun(ctx: ReadContext, runId: string): Promise<FoundRun> {
  const run = await findRun(ctx, runId);
  if (run.is_private) {
    throw refuse.state('private', 'It works in a private chat of another person, who can do this.');
  }
  return run;
}
