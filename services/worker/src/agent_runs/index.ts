/**
 * What the jobs share that start an agent, and the jobs of the platform that act in many organizations. Chapter 21
 * section 15, chapter 22 sections 1.2 and 1.6.
 */

import { type RunDeps, startRun } from '@superseo/agents/runs';
import type { AgentTypeKey } from '@superseo/api-contract/manifest/agents';
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';

export interface AgentToStart {
  readonly agent_type: AgentTypeKey;
  /** What the type's own schema of a brief takes (`packages/agents/src/types/<key>`). */
  readonly brief: unknown;
  readonly org_id: string;
  /** Null for a type that works across products. */
  readonly product_id: string | null;
  readonly campaign_id?: string | null;
  /** For a type whose reach is one venue. */
  readonly venue_id?: string | null;
  /** For a type with modes. */
  readonly mode?: string | null;
  readonly trigger: 'schedule' | 'event' | 'person' | 'rule';
  /**
   * The same for every try of the same work, and another one for the next: a kind, the record and the day. A run
   * of the organization that has it is the answer, and no second one starts.
   */
  readonly key: string;
}

export type StartedOnce =
  | { readonly run_id: string; readonly is_new: boolean }
  /** A pause or a switch holds it. Give it back to the runner. */
  | { readonly waits: Later }
  /** The budget is spent, or the brief does not fit: the sentence for the record that asked. */
  | { readonly refused: string };

/** How long work that a pause holds waits before it is looked at again. */
const looksAgainAfterMs = 10 * 60_000;

/** The run that was started under a key, or null. */
export async function runOf(
  { trx, orgId }: Pick<PortCall<Trx>, 'trx' | 'orgId'>,
  key: string,
): Promise<{ readonly id: string; readonly state: string } | null> {
  const row = await trx
    .selectFrom('runs')
    .select(['id', 'state'])
    .where('org_id', '=', orgId)
    .where(sql<string>`trigger_detail ->> 'key'`, '=', key)
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row ?? null;
}

/** Starts one run in the transaction of the call, or finds the one that the same key started. */
export async function startInCall(
  call: PortCall<Trx>,
  deps: RunDeps,
  asked: Omit<AgentToStart, 'org_id'>,
): Promise<{ readonly run_id: string; readonly is_new: boolean }> {
  const { trx, orgId } = call;
  if (orgId === null) throw new Error('A run belongs to an organization');
  await sql`select pg_advisory_xact_lock(hashtextextended(${`${orgId}:${asked.key}`}, 0))`.execute(trx);
  const before = await runOf(call, asked.key);
  if (before !== null) return { run_id: before.id, is_new: false };
  const { runId } = await startRun(call, deps, {
    orgId,
    agent: { type: asked.agent_type },
    productId: asked.product_id,
    campaignId: asked.campaign_id ?? null,
    venueId: asked.venue_id ?? null,
    mode: asked.mode ?? null,
    trigger: asked.trigger,
    triggerDetail: { key: asked.key },
    brief: asked.brief,
  });
  const { budget_micros } = await trx
    .selectFrom('runs')
    .select('budget_micros')
    .where('org_id', '=', orgId)
    .where('id', '=', runId)
    .executeTakeFirstOrThrow();
  // A run with nothing to spend would end before its first step.
  if (Number(budget_micros) === 0) throw refuse.budget('The budget for agents is used up.');
  return { run_id: runId, is_new: true };
}

/** Starts one run in a transaction of its own. Every refusal is an answer here, and undoes the start. */
export async function startOnce(ctx: JobContext, asked: AgentToStart): Promise<StartedOnce> {
  try {
    return await ctx.inOrg(asked.org_id, (call) => startInCall(call, ctx.agents, asked));
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    if (error.refusal.reason === 'switch') {
      return { waits: later(new Date(ctx.clock.now().getTime() + looksAgainAfterMs), error.message) };
    }
    return { refused: error.message };
  }
}

/**
 * Works in every organization, one transaction for each. One that fails holds up no other: it is logged, and the
 * job fails at the end so that it is tried again. So `work` has to find its work done.
 */
export async function eachOrganization(
  ctx: JobContext,
  work: (call: PortCall<Trx>, orgId: string) => Promise<void>,
): Promise<void> {
  const failed: unknown[] = [];
  const all = await ctx.organizationIds();
  for (const orgId of all) {
    if (ctx.signal.aborted) return;
    try {
      await ctx.inOrg(orgId, (call) => work(call, orgId));
    } catch (error) {
      ctx.log.error({ org_id: orgId, error: String(error) }, 'It failed in one organization');
      failed.push(error);
    }
  }
  if (failed.length > 0) {
    throw new Error(`It failed in ${failed.length} of ${all.length} organizations`, { cause: failed[0] });
  }
}

/**
 * Queues a job in each organization for what `find` answers there. The key gets the kind and the organization in
 * front, so the same work of two organizations is two jobs, and work that waits already is queued once.
 */
export const fanOut = (
  ctx: JobContext,
  kind: Parameters<PortCall<Trx>['enqueue']>[0]['kind'],
  find: (
    call: PortCall<Trx>,
    orgId: string,
  ) => Promise<
    readonly {
      readonly id: string;
      readonly payload: Readonly<Record<string, unknown>>;
      readonly queue?: string;
    }[]
  >,
): Promise<void> =>
  eachOrganization(ctx, async (call, orgId) => {
    for (const { id, payload, queue } of await find(call, orgId)) {
      await call.enqueue({
        kind,
        payload,
        key: `${kind}:${orgId}:${id}`,
        ...(queue === undefined ? {} : { queue }),
      });
    }
  });
