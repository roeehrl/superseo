/** The runs of the Outreach agent that find leads, read one again and write an answer. Chapter 14 section 5, chapter 22 section 11. */
import { startRun } from '@superseo/agents/runs';
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { findAudience } from '../products/index.ts';
import { budgetItWouldGet, startedBy } from '../runs/engine.ts';
import { endedStates, readRequests } from '../runs/rows.ts';
import { dataOf } from '../sources/index.ts';

/** The run of the Outreach agent that has not ended and whose brief holds these values. */
export async function openRunOn(
  ctx: ReadContext,
  brief: Readonly<Record<string, unknown>>,
): Promise<string | null> {
  const { rows } = await sql<{ id: string }>`
    select id from runs where org_id = ${ctx.orgId} and agent_type = 'outreach'
      and state <> all(${[...endedStates]}::text[]) order by created_at desc, id desc`.execute(ctx.trx);
  const asked = await readRequests(
    ctx,
    rows.map(({ id }) => id),
  );
  const mode = 'writes' in brief ? 'write' : 'lead_id' in brief ? 'qualify' : 'find';
  for (const { id } of rows) {
    const request = asked.get(id);
    const given = request?.brief as Readonly<Record<string, unknown>> | undefined;
    if (request?.mode !== mode || given === undefined) continue;
    if (Object.entries(brief).every(([key, value]) => given[key] === value)) return id;
  }
  return null;
}

/** The run that a call names, which has to be one of its product and of the agent that does this work. */
export async function checkRun(
  ctx: ReadContext,
  runId: string,
  productId: string,
  agentType?: 'outreach' | 'sorter',
): Promise<void> {
  const run = await ctx.trx
    .selectFrom('runs')
    .select(['product_id', 'agent_type'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', runId)
    .executeTakeFirst();
  if (run === undefined) throw refuse.notFound('run');
  if (run.product_id !== null && run.product_id !== productId) {
    throw refuse.invalid('run_id', 'This run worked for another product.');
  }
  if (agentType !== undefined && run.agent_type !== agentType) {
    throw refuse.invalid('run_id', `Name a run of the agent ${agentType}.`);
  }
}

/** The audience that a find run was sent out for. A lead that it adds belongs to it. */
export async function audienceOfRun(ctx: ReadContext, runId: string): Promise<string | null> {
  const brief = (await readRequests(ctx, [runId])).get(runId)?.brief as { audience_id?: unknown } | undefined;
  return typeof brief?.audience_id === 'string' ? brief.audience_id : null;
}

/** The campaign, which has to be one of the product. */
export async function campaignOf(ctx: ReadContext, id: string, productId: string) {
  const campaign = await ctx.trx
    .selectFrom('campaigns')
    .select(['id', 'product_id', 'audience_id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (campaign === undefined) throw refuse.notFound('campaign');
  if (campaign.product_id !== productId) {
    throw refuse.invalid('campaign_id', 'This campaign belongs to another product.');
  }
  return campaign;
}

export async function checkAudience(ctx: ReadContext, id: string, productId: string) {
  const audience = await findAudience(ctx, id);
  if (audience.product_id !== productId) {
    throw refuse.invalid('audience_id', 'This audience belongs to another product.');
  }
  return audience;
}

/** Whom a run looks for: the one that is named, that of the campaign, or the only confirmed one. */
export async function audienceToRead(
  ctx: ReadContext,
  given: {
    readonly product_id: string;
    readonly audience_id?: string | null;
    readonly campaign_id?: string | null;
  },
) {
  const campaign =
    given.campaign_id == null ? null : await campaignOf(ctx, given.campaign_id, given.product_id);
  if (campaign !== null && ['finished', 'discarded'].includes(campaign.state)) {
    throw refuse.state(campaign.state, 'Its work is over. Name another campaign.', 'campaign.list');
  }
  let id = given.audience_id ?? campaign?.audience_id ?? null;
  if (id === null) {
    const confirmed = await ctx.trx
      .selectFrom('audiences')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', given.product_id)
      .where('state', '=', 'confirmed')
      .limit(2)
      .execute();
    if (confirmed.length > 1) {
      throw refuse.invalid('audience_id', 'This product has more than one confirmed audience. Name one.');
    }
    id = confirmed[0]?.id ?? null;
  }
  if (id === null) {
    throw refuse.state(
      'without a confirmed audience',
      'Say first who the product is for.',
      'audience.confirm',
    );
  }
  const audience = await checkAudience(ctx, id, given.product_id);
  if (audience.state !== 'confirmed') {
    throw refuse.state(
      'proposed',
      `The audience "${audience.name}" is not confirmed yet.`,
      'audience.confirm',
    );
  }
  return audience;
}

interface Outing {
  readonly product_id: string;
  readonly campaign_id: string | null;
  readonly mode: 'find' | 'qualify' | 'write';
  readonly brief: Readonly<Record<string, unknown>>;
}

/** The budget of the run that a call would start, which a limit on spending is about. */
export const costOfOutreach = (ctx: ReadContext, given: Outing): Promise<number> =>
  budgetItWouldGet(ctx, (port, deps) =>
    startRun(port, deps, {
      orgId: ctx.orgId,
      agent: { type: 'outreach' },
      productId: given.product_id,
      campaignId: given.campaign_id,
      parentRunId: null,
      trigger: ctx.caller.kind === 'platform_agent' ? 'parent' : 'person',
      brief: given.brief,
      mode: given.mode,
      becomes: null,
      venueId: null,
      budgetMicros: null,
      startedBy: startedBy(ctx),
    }),
  );

/**
 * Starts it as this caller, inside the budgets and the pauses that hold for every run. An empty id: a limit on
 * spending makes the start wait. The call around it waits for the same reason before it runs (`costOfOutreach`),
 * so this is the trial of the pipeline, whose answer nobody reads.
 */
export async function startOutreach(ctx: WriteContext, given: Outing): Promise<string> {
  const { campaign_id, product_id, mode, brief } = given;
  const answer = await ctx.call('run.start', {
    agent_type: 'outreach',
    product_id,
    mode,
    brief,
    ...(campaign_id === null ? {} : { campaign_id }),
  });
  return answer.status === 'pending_approval' ? '' : dataOf(answer).run_id;
}
