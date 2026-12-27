/**
 * A page that needs hands and eyes: an Operator works one session towards one goal, and the job reads what it
 * found. Chapter 22 section 14, chapter 20 rows of `browser`. It is for a number that exists only on a console's
 * screen, a read as the signed-in user, and what an approved item writes through a browser.
 */

import { RefusedError } from '@superseo/api-contract/ops';
import { z } from 'zod';
import { runOf, startOnce } from '../agent_runs/index.ts';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import type { SessionToWork } from './session.ts';
import { dataOf } from './session.ts';

const foundSchema = z.object({
  outcome: z.enum(['goal_met', 'goal_not_met', 'needs_person']),
  value: z.string().nullable(),
  url: z.string().nullable(),
  evidence: z.object({ passage: z.unknown(), screenshot_file_id: z.string().nullable() }),
  why: z.string(),
  handoff_reason: z.string().nullable(),
});
export type OperatorFound = z.output<typeof foundSchema>;

export type OperatorRead =
  | { readonly found: OperatorFound; readonly run_id: string }
  /** It did not start or did not come to an end. The sentence is for the record that asked. */
  | { readonly refused: string; readonly run_id: string | null }
  | Later;

const looksAgainAfterMs = 60_000;
const endStates: ReadonlySet<string> = new Set(['done', 'failed', 'stopped_budget', 'stopped']);

export interface OperatorToAsk extends SessionToWork {
  readonly product_id: string;
  /** What an approved item writes, to the character. */
  readonly payload?: Readonly<Record<string, unknown>>;
}

/** Starts one run under `key`, waits for it without standing still, and answers what it recorded. */
export async function readWithOperator(ctx: JobContext, asked: OperatorToAsk): Promise<OperatorRead> {
  const { org_id, key, goal } = asked;
  const wait = () =>
    later(new Date(ctx.clock.now().getTime() + looksAgainAfterMs), 'An Operator works on it');
  const before = await ctx.inOrg(org_id, (call) => runOf(call, key));
  if (before !== null) {
    return endStates.has(before.state) ? readEnd(ctx, org_id, before.id) : wait();
  }
  let session_id: string;
  try {
    const opened = await ctx.routes.asSystem(
      { org_id, kind: ctx.kind, key: `${key}:session` },
      'browser.session_open',
      {
        goal,
        product_id: asked.product_id,
        account_id: asked.account_id,
        ...(asked.venue_id == null ? {} : { venue_id: asked.venue_id }),
        ...(asked.task_id == null ? {} : { task_id: asked.task_id }),
        ...(asked.approval_id == null ? {} : { approval_id: asked.approval_id }),
      },
    );
    session_id = dataOf(opened).id;
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    if (error.refusal.reason !== 'switch') return { refused: error.message, run_id: null };
    return later(new Date(ctx.clock.now().getTime() + 10 * looksAgainAfterMs), error.message);
  }
  const started = await startOnce(ctx, {
    agent_type: 'operator',
    org_id,
    product_id: asked.product_id,
    ...(asked.venue_id == null ? {} : { venue_id: asked.venue_id }),
    mode: asked.account_id === null ? 'open_web' : 'signed_in',
    trigger: 'schedule',
    key,
    brief: {
      session_id,
      goal,
      ...(asked.task_id == null ? {} : { task_id: asked.task_id }),
      ...(asked.venue_id == null ? {} : { venue_id: asked.venue_id }),
      ...(asked.approval_id == null ? {} : { approval_id: asked.approval_id }),
      ...(asked.payload === undefined ? {} : { payload: asked.payload }),
    },
  });
  if ('run_id' in started) return wait();
  await ctx.routes.asSystem({ org_id, kind: ctx.kind }, 'browser.session_close', {
    session_id,
    note: 'No Operator started for it',
  });
  return 'waits' in started ? started.waits : { refused: started.refused, run_id: null };
}

async function readEnd(ctx: JobContext, orgId: string, run_id: string): Promise<OperatorRead> {
  const { run, result } = await ctx.inOrg(orgId, async ({ trx }) => ({
    run: await trx
      .selectFrom('runs')
      .select(['state', 'state_reason'])
      .where('org_id', '=', orgId)
      .where('id', '=', run_id)
      .executeTakeFirstOrThrow(),
    result: await trx
      .selectFrom('run_content')
      .select('content')
      .where('org_id', '=', orgId)
      .where('run_id', '=', run_id)
      .where('direction', '=', 'output')
      .where('kind', '=', 'result')
      .where('is_shadow', '=', false)
      .orderBy('created_at', 'desc')
      .limit(1)
      .executeTakeFirst(),
  }));
  const found = z.object({ value: foundSchema }).safeParse(result?.content);
  if (found.success) return { found: found.data.value, run_id };
  return {
    refused: run.state_reason ?? `The Operator's run ended as ${run.state} and found nothing.`,
    run_id,
  };
}
