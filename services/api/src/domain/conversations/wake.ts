/** What a handler queues so that the Orchestrator or a supervisor takes its next turn soon. Chapter 22 section 1.2. */
import { pausedBy } from '@superseo/agents';
import { runLimits } from '@superseo/api-contract/manifest/agents';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { runDeps } from '../runs/index.ts';
import { type FoundAgent, readLiveAgents } from './agents.ts';

/** The supervisors build their queues an hour after the Orchestrator's daily turn. Chapter 22 section 2. */
const soonMs = 3_600_000;

/**
 * Queues a turn of the agent that reads what was just written to it, 30 seconds from now, so that several at once
 * make one turn. None where its daily turn comes within the hour, and none under a pause: what was written stands,
 * and the first turn after the pause reads it. Answers when the turn begins that reads it.
 */
export async function queueTurn(ctx: WriteContext, agent: FoundAgent): Promise<Date | null> {
  const { orgId, now } = ctx;
  const productId = agent.product_id;
  if ((await pausedBy(ctx.trx, { orgId, productId, agentId: agent.id }, ctx.hard.agents)) !== null) {
    return null;
  }
  const daily = agent.next_turn_at;
  if (daily !== null && daily > now && daily.getTime() - now.getTime() <= soonMs) return daily;
  const run_at = new Date(now.getTime() + runLimits.wake_delay_seconds * 1000);
  await ctx.enqueue(
    productId === null
      ? { kind: 'run.orchestrator_turn', key: `run.orchestrator_turn:${orgId}`, run_at }
      : {
          kind: 'run.supervisor_turn',
          payload: { product_id: productId },
          key: `run.supervisor_turn:${productId}`,
          queue: `supervisor:${productId}`,
          run_at,
        },
  );
  return run_at;
}

/** After the pause of one agent: a turn for the events that came meanwhile and stayed behind its cursor. */
export async function wakeForUnread(ctx: WriteContext, agent: FoundAgent): Promise<void> {
  if (agent.kind === 'custom') return;
  const { catalog } = await runDeps(ctx);
  const names = Object.keys(catalog.all.find(({ key }) => key === agent.kind)?.turn?.rules ?? {});
  if (names.length === 0) return;
  const { event_cursor: cursor } = await ctx.trx
    .selectFrom('agents')
    .select('event_cursor')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', agent.id)
    .executeTakeFirstOrThrow();
  let unread = ctx.trx
    .selectFrom('events')
    .select('number')
    .where('org_id', '=', ctx.orgId)
    .where('number', '>', cursor)
    .where('name', 'in', names);
  if (agent.product_id !== null) unread = unread.where('product_id', '=', agent.product_id);
  const event = await unread.orderBy('number').limit(1).executeTakeFirst();
  if (event === undefined) return;
  await ctx.trx
    .updateTable('agents')
    .set({ wake_at: ctx.now })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', agent.id)
    .execute();
  await ctx.enqueue({
    kind: 'run.trigger',
    payload: { event_number: Number(event.number) },
    key: `wake:${agent.id}`,
    run_at: ctx.now,
  });
}

/**
 * After a pause: a turn for what was written to the agent and that no turn of it has read. For a supervisor these are
 * directives that were set or ended, for the Orchestrator the questions that are open. Neither is an event that a
 * rule of theirs names, and a turn that was queued just before the pause did not begin under it.
 */
export async function wakeForWords(ctx: WriteContext, agent: FoundAgent): Promise<void> {
  if (agent.kind === 'custom') return;
  const written =
    agent.kind === 'orchestrator'
      ? sql`d.kind = 'escalation' and d.replaced_at is null and (d.expires_at is null or d.expires_at > ${ctx.now})
          and d.created_at >= turned.at`
      : sql`d.kind <> 'escalation' and d.product_id = ${agent.product_id}
          and greatest(d.created_at, d.replaced_at) >= turned.at`;
  const { rows } = await sql<{ is_unread: boolean }>`
    with turned as (
      select coalesce(max(coalesce(r.started_at, ${ctx.now})), '-infinity') as at from runs r
      where r.org_id = ${ctx.orgId} and r.agent_id = ${agent.id} and r.trigger_detail->>'kind' = 'turn'
        and r.state in ('queued', 'running', 'waiting', 'done')
    )
    select exists (select from agent_directives d, turned where d.org_id = ${ctx.orgId} and ${written}) as is_unread`.execute(
    ctx.trx,
  );
  if (rows[0]?.is_unread === true) await queueTurn(ctx, agent);
}

/** The same when a wider pause is lifted: for the supervisor of one product, or for every agent with null. */
export async function wakeForWordsOf(ctx: WriteContext, productId: string | null): Promise<void> {
  for (const agent of await readLiveAgents(ctx, productId)) await wakeForWords(ctx, agent);
}
