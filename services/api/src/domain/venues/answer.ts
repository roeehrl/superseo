/** `venue.opportunity_queue`: a conversation becomes a task. Chapter 13 sections 5.1 and 5.4, chapter 21 section 25.1. */
import { type TextTier, textTier } from '@superseo/api-contract/manifest/guardrails';
import type { TaskKind } from '@superseo/api-contract/manifest/task-kinds';
import { type InputOf, RefusedError, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/venue';
import type { ActsOn } from '@superseo/api-contract/ports';
import { type JsonArray, json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { readPlace } from '../release/place.ts';
import { zoneOf } from '../release/slots.ts';
import { localTime } from '../release/zone.ts';
import { runOfProduct } from '../runs/of-product.ts';
import { assertAccount, assertFree, createTask } from '../tasks_drafts/create.ts';
import { changedTask } from '../tasks_drafts/tasks.ts';
import { findEntry, isSame, selfPromotionOf } from './entry.ts';
import {
  type Conversation,
  findOpportunity,
  freshnessOf,
  reasonsShape,
  risksShape,
  shownFrom,
} from './opportunities.ts';
import { type Held, heldFor, placeOf } from './override.ts';
import { accountsOn, paceLeft } from './pacing.ts';
import { works } from './sources.ts';
import { findTie } from './ties.ts';

type Asked = InputOf<(typeof contracts)['operations']['venue.opportunity_queue']>;

interface Plan {
  readonly held: Held;
  readonly account_id: string | null;
  readonly route: 'api' | 'browser' | 'by_hand';
  readonly text_tier: TextTier;
}

/** The account that is named, or the one that the product uses there. One that was removed since is none. */
async function accountFor(
  ctx: ReadContext,
  row: Conversation,
  given: string | undefined,
): Promise<string | null> {
  if (given !== undefined) return given;
  const tie = await findTie(ctx, row.product_id, row.venue_id);
  if (tie?.account_id == null) return null;
  const account = await ctx.trx
    .selectFrom('accounts')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', tie.account_id)
    .where('removed_at', 'is', null)
    .executeTakeFirst();
  return account?.id ?? null;
}

/** By hand is the route whenever what another one needs is not there (13 section 5.4). */
async function routeFor(ctx: ReadContext, held: Held, accountId: string | null): Promise<Plan['route']> {
  if (accountId === null) return 'by_hand';
  const wanted = heldFor(held, accountId).reply_route;
  if (wanted === 'browser') {
    const profile = await ctx.trx
      .selectFrom('browser_profiles')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('account_id', '=', accountId)
      .where('state', '=', 'ready')
      .limit(1)
      .executeTakeFirst();
    return profile === undefined ? 'by_hand' : 'browser';
  }
  if (wanted !== 'api') return 'by_hand';
  const connection = await ctx.trx
    .selectFrom('accounts')
    .innerJoin('connections', (join) =>
      join
        .onRef('connections.org_id', '=', 'accounts.org_id')
        .onRef('connections.id', '=', 'accounts.connection_id'),
    )
    .select('connections.state')
    .where('accounts.org_id', '=', ctx.orgId)
    .where('accounts.id', '=', accountId)
    .executeTakeFirst();
  return connection !== undefined && works(connection.state) ? 'api' : 'by_hand';
}

/** When every limit has room again. `never`: one of them is nothing. Null: there is room now. */
async function slotFor(
  ctx: ReadContext,
  held: Held,
  accountId: string | null,
): Promise<Date | 'never' | null> {
  const accounts = (await accountsOn(ctx, held.entry.network)).filter(({ id }) => id === accountId);
  const left = await paceLeft(ctx, held, accounts);
  if (left === null) return null;
  const [account] = left.accounts;
  const { community, community_links } = account ?? left;
  const beside = account === undefined ? [] : [account.per_day, account.per_week, account.posts_as_you];
  // The answer is not written yet, so it may carry a link or none, whichever has room first.
  const slots = [community, ...(community_links === null ? [] : [community_links])].map((place) => {
    const caps = [place, ...beside].filter((cap) => cap !== null);
    if (caps.some(({ most }) => most === 0)) return null;
    return Math.max(
      ...[...caps.map(({ free_at }) => free_at), account?.gap_until ?? null].map((at) =>
        at === null ? 0 : Date.parse(at),
      ),
    );
  });
  const open = slots.filter((slot) => slot !== null);
  if (open.length === 0) return 'never';
  const first = Math.min(...open);
  return first === 0 ? null : new Date(first);
}

/** What the caller says of the answer. The route and the tier are the Listener's, as it read the conversation. */
type Given = Pick<Partial<Asked>, 'account_id' | 'route' | 'text_tier'>;

const stricterTier = (a: TextTier, b: TextTier): TextTier =>
  textTier(b).strictness > textTier(a).strictness ? b : a;

/** How it would be answered. Throws the refusal that says why it cannot be. */
async function planAnswer(ctx: ReadContext, row: Conversation, given: Given = {}): Promise<Plan> {
  await assertFree(ctx, row);
  if (freshnessOf(row, ctx.now) === 'stale')
    throw refuse.state('over', 'The conversation grew too old for an answer.', 'venue.opportunity_dismiss');
  const entry = await findEntry(ctx, row.venue_id);
  const held = await placeOf(ctx, entry);
  const tie = await findTie(ctx, row.product_id, entry.id);
  if (tie?.state === 'closed')
    throw refuse.state('closed', `${entry.name} is closed for this product.`, 'venue.product_set');
  if (held.is_paused || tie?.state === 'paused')
    throw refuse.paused(
      // What is to be opened again is named: for a community it can be the whole site.
      held.pause_of === null || held.pause_of.id === entry.id
        ? `${entry.name} is paused.`
        : `${held.pause_of.name} is paused, and ${entry.name} with it.`,
      { operation: held.is_paused ? 'venue.override_set' : 'venue.product_set' },
    );
  if (held.routes.reply_route === 'none')
    throw refuse.state('closed to answers', `${entry.name} takes no answer from the platform or by hand.`);
  if (given.route === 'none')
    throw refuse.state(
      'closed to answers',
      'The run that read the conversation says that nobody may answer.',
    );
  if (selfPromotionOf(entry) === 'banned' && row.origin !== 'reply' && row.origin !== 'own')
    throw refuse.guardrail('rulebook', `${entry.name} bans self-promotion.`);
  const account_id = await accountFor(ctx, row, given.account_id);
  if (account_id !== null)
    await assertAccount(ctx, account_id, await readPlace(ctx.trx, ctx.orgId, entry.id), {
      answers: true,
      promotes: false,
    });
  // A reply under one's own placement belongs to that placement, and no limit counts it (13 section 5.5).
  if (row.origin !== 'reply') {
    const slot = await slotFor(ctx, held, account_id);
    if (slot === 'never') throw refuse.limit(`The pacing of ${entry.name} leaves no room for an answer.`);
    if (slot !== null && row.stale_at !== null && slot >= row.stale_at)
      throw refuse.limit(
        `There is no room in the pacing of ${entry.name} before the conversation is too old.`,
        slot,
      );
  }
  // Compute route and tier from per-account autopost before falling back to stricter caller readings, so
  // base venue values passed by the Listener never suppress "Posts as you" (D60, 13 section 5.13).
  const computedRoute = await routeFor(ctx, held, account_id);
  const usesAutopost =
    computedRoute === 'browser' &&
    held.entry.verify_state !== 'unverified' &&
    account_id !== null &&
    held.posts_as.has(account_id);
  const route = usesAutopost ? 'browser' : given.route === 'by_hand' ? 'by_hand' : computedRoute;
  const baseTier = route === 'browser' ? heldFor(held, account_id).text_tier : held.text_tier;
  return {
    held,
    account_id,
    route,
    text_tier: usesAutopost
      ? baseTier
      : given.text_tier == null
        ? baseTier
        : stricterTier(baseTier, given.text_tier),
  };
}

/** Why it cannot be queued now, in a sentence. Null: it can. */
export async function whyNotQueued(ctx: ReadContext, id: string): Promise<string | null> {
  // Outside the `try`: that the caller may not see it is no reason against queueing.
  const row = await findOpportunity(ctx, id);
  try {
    await planAnswer(ctx, row);
    return null;
  } catch (error) {
    if (error instanceof RefusedError) return error.message;
    throw error;
  }
}

const scoreFields = [
  'run_id',
  'kind',
  'fit',
  'reasons',
  'risks',
  'missing_fact',
  'route',
  'text_tier',
] as const;

/**
 * The run of an agent whose request for this conversation, with this score, a person said yes to. The request runs
 * as that person, and the score in it stays the platform's. Undefined: there is no such request.
 */
async function askedByAgent(ctx: ReadContext, asked: Asked): Promise<{ run_id: string | null } | undefined> {
  const requests = await ctx.trx
    .selectFrom('approvals')
    .select(['payload', 'asked_run_id as run_id'])
    .where('org_id', '=', ctx.orgId)
    .where('operation', '=', 'venue.opportunity_queue')
    .where('asked_by_kind', '=', 'platform_agent')
    .where('state', 'in', ['approved', 'used'])
    .where(sql<string>`payload ->> 'opportunity_id'`, '=', asked.opportunity_id)
    .execute();
  return requests.find(({ payload }) => {
    const stored = payload as Record<string, unknown>;
    return scoreFields.every((field) => isSame(stored[field] ?? null, asked[field] ?? null));
  });
}

/**
 * The score is what the platform's own run gave. The supervisor queues by it, and a person as they like. Answers
 * the run of the agent that gives it.
 */
async function checkScore(ctx: ReadContext, row: Conversation, asked: Asked): Promise<string | null> {
  let run_id = ctx.who.run_id;
  if (ctx.caller.kind !== 'platform_agent') {
    const given = scoreFields.find((field) => asked[field] !== undefined);
    if (given === undefined) return null;
    const request = await askedByAgent(ctx, asked);
    if (request === undefined)
      throw refuse.invalid(given, 'The platform gives the score. Queue the conversation without it.');
    ({ run_id } = request);
  }
  const fit = asked.fit ?? (row.fit === null ? null : Number(row.fit));
  if (fit === null) throw refuse.state('not scored', 'Without a score only a person queues it.');
  if (fit < shownFrom)
    throw refuse.state(
      'a weak fit',
      `Its fit is ${Math.round(fit * 100)}, and under ${shownFrom * 100} only a person queues it.`,
    );
  const blocking = (asked.risks ?? risksShape.parse(row.risks)).find(({ is_blocking }) => is_blocking);
  if (blocking !== undefined)
    throw refuse.state('at risk', `Only a person queues it, because of this: ${blocking.risk}`);
  if (asked.run_id !== undefined) await runOfProduct(ctx, asked.run_id, row.product_id);
  return asked.run_id ?? run_id;
}

async function keepScore(
  ctx: WriteContext,
  row: Conversation,
  asked: Asked,
  plan: Plan,
  scored_run_id: string | null,
): Promise<void> {
  await ctx.trx
    .updateTable('opportunities')
    .set({
      route: plan.route,
      text_tier: plan.text_tier,
      ...(asked.kind === undefined || (row.origin === 'own' && row.kind === 'issue')
        ? {}
        : { kind: asked.kind }),
      ...(asked.fit === undefined
        ? {}
        : {
            fit: asked.fit.toFixed(2),
            scored_at: ctx.now,
            scored_run_id,
          }),
      ...(asked.reasons === undefined ? {} : { reasons: json(asked.reasons as unknown as JsonArray) }),
      ...(asked.missing_fact === undefined ? {} : { missing_fact: asked.missing_fact }),
      ...(asked.risks === undefined ? {} : { risks: json(asked.risks as unknown as JsonArray) }),
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.id)
    .execute();
}

/** The one campaign of the product that runs in the language of the conversation. Of several a person chooses. */
async function campaignFor(ctx: ReadContext, row: Conversation): Promise<string | undefined> {
  if (row.language === null) return undefined;
  const rows = await ctx.trx
    .selectFrom('campaigns')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', row.product_id)
    .where('state', '=', 'active')
    .where('language', '=', row.language)
    .limit(2)
    .execute();
  return rows.length === 1 ? rows[0]?.id : undefined;
}

function taskKindOf(row: Conversation, route: Plan['route']): TaskKind {
  if (row.origin === 'reply' || row.kind === 'reply') return 'communities.thread_reply';
  // An issue is answered through the API as the member. Where that cannot be, it is a conversation like others.
  return row.kind === 'issue' && route === 'api' ? 'oss.issue_reply' : 'communities.community_reply';
}

/**
 * What it is about, for the row "Queue a found conversation at or above the bar" of the autonomy table (28 section
 * 3) and for the breakpoints: the place, and the account that would answer there, also where it is left out.
 */
export async function queueActsOn(ctx: ReadContext, asked: Asked): Promise<ActsOn> {
  const row = await findOpportunity(ctx, asked.opportunity_id);
  return {
    product_id: row.product_id,
    venue_id: row.venue_id,
    account_id: await accountFor(ctx, row, asked.account_id),
    record: { kind: 'opportunity', id: row.id },
  };
}

/**
 * Answers the task that was made. It is made here and not by a call of `task.create`: that is one act under one
 * row of the autonomy table, and the step was taken for this call already.
 */
export async function queueConversation(ctx: WriteContext, asked: Asked) {
  const row = await findOpportunity(ctx, asked.opportunity_id, true);
  const scoredBy = await checkScore(ctx, row, asked);
  const plan = await planAnswer(ctx, row, asked);
  await keepScore(ctx, row, asked, plan, scoredBy);
  const { name } = plan.held.entry;
  const reason = asked.why ?? asked.reasons?.[0]?.reason ?? reasonsShape.parse(row.reasons)[0]?.reason;
  const campaign_id = await campaignFor(ctx, row);
  const id = await createTask(ctx, {
    product_id: row.product_id,
    opportunity_id: row.id,
    kind: taskKindOf(row, plan.route),
    why: reason ?? `A member picked this conversation on ${name}.`,
    route: plan.route,
    text_tier: plan.text_tier,
    gates: [],
    ...(plan.account_id === null ? {} : { account_id: plan.account_id }),
    ...(campaign_id === undefined ? {} : { campaign_id }),
    ...(row.stale_at === null
      ? {}
      : { due_date: localTime(row.stale_at, await zoneOf(ctx.trx, ctx.orgId)).date }),
  });
  ctx.record({
    kind: 'opportunity',
    id: row.id,
    name: `A conversation on ${name}`,
    product_id: row.product_id,
  });
  ctx.audit({ details: { task_id: id, route: plan.route, fit: asked.fit ?? row.fit } });
  return changedTask(ctx, id);
}
