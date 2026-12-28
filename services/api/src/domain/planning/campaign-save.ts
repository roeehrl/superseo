/**
 * Makes and changes a campaign, and confirms it. Chapter 21 section 5. An active campaign is changed by a person, or
 * by the supervisor as an accepted revision says (21 section 19). The supervisor also adds items of the plan that were
 * agreed (22 section 3).
 */
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/campaign';
import { json } from '@superseo/db';
import type { ReadContext, WriteContext } from '../../context.ts';
import { waits } from '../machines/index.ts';
import { findAudience, findProduct, keyOfName, mustBeInUse } from '../products/index.ts';
import { dataOf } from '../sources/index.ts';
import { isSame } from '../venues/entry.ts';
import { findEntry, findTie } from '../venues/index.ts';
import {
  beforeOf,
  isUndone,
  markApplied,
  reportNotApplied,
  returnCampaign,
  revisionToApply,
} from './apply-revision.ts';
import { aboutCampaign, type CampaignRow, findCampaign, type UsedVenue, venuesOf } from './campaigns.ts';
import { campaignPaused, holdTasks } from './held-work.ts';
import { present } from './names.ts';
import { runOf } from './run.ts';
import { wasUndone } from './waiting.ts';

type SaveInput = InputOf<(typeof contracts)['operations']['campaign.save']>;
const ended: readonly string[] = ['finished', 'discarded'];

/** The audiences of the product that no open campaign works on. */
async function freeAudiences(ctx: ReadContext, productId: string) {
  return ctx.trx
    .selectFrom('audiences as a')
    .select(['a.id', 'a.name'])
    .where('a.org_id', '=', ctx.orgId)
    .where('a.product_id', '=', productId)
    .where('a.state', '!=', 'removed')
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('campaigns as c')
            .select('c.id')
            .whereRef('c.org_id', '=', 'a.org_id')
            .whereRef('c.audience_id', '=', 'a.id')
            .where('c.state', 'not in', [...ended]),
        ),
      ),
    )
    .orderBy('a.created_at')
    .limit(2)
    .execute();
}

async function audienceFor(
  ctx: ReadContext,
  id: string | undefined,
  productId: string,
  except: string | null,
) {
  if (id === undefined) {
    const [only, ...more] = await freeAudiences(ctx, productId);
    if (only === undefined || more.length > 0) {
      throw refuse.invalid(
        'audience_id',
        only === undefined
          ? 'Every audience of the product has a campaign, or it has none. Add one with audience.save, and name it.'
          : 'The product has several audiences without a campaign. Name the one that this campaign is for.',
      );
    }
    return only.id;
  }
  const audience = await findAudience(ctx, id);
  if (audience.product_id !== productId) throw refuse.notFound('audience');
  const taken = await ctx.trx
    .selectFrom('campaigns')
    .select(['id', 'name', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('audience_id', '=', audience.id)
    .where('state', 'not in', [...ended])
    .$if(except !== null, (query) => query.where('id', '!=', except ?? ''))
    .executeTakeFirst();
  if (taken !== undefined) {
    throw refuse.state(
      taken.state,
      `The campaign "${taken.name}" (${taken.id}) is for this audience. A product has one campaign for an audience at a time.`,
      'campaign.save',
    );
  }
  return audience.id;
}

/** The word in the tagged links of a campaign. A link that was handed out keeps it, so no two campaigns share one. */
async function shortNameFor(
  ctx: ReadContext,
  productId: string,
  asked: string | undefined,
  name: string,
  except: string | null,
) {
  const rows = await ctx.trx
    .selectFrom('campaigns')
    .select('short_name')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('short_name', 'is not', null)
    .$if(except !== null, (query) => query.where('id', '!=', except ?? ''))
    .execute();
  const taken = new Set(rows.map(({ short_name }) => short_name));
  if (asked !== undefined) {
    if (taken.has(asked)) {
      throw refuse.invalid(
        'short_name',
        'Another campaign of the product carries this short name in its links.',
      );
    }
    return asked;
  }
  const wanted = keyOfName(name);
  if (!taken.has(wanted)) return wanted;
  let n = 2;
  while (taken.has(`${wanted}-${n}`)) n += 1;
  return `${wanted}-${n}`;
}

async function checkVenues(ctx: ReadContext, venues: readonly UsedVenue[], held: readonly UsedVenue[]) {
  const seen = new Set<string>();
  for (const one of venues) {
    if (seen.has(one.venue_id))
      throw refuse.invalid('venues', 'A place is named twice. A campaign has it once.');
    seen.add(one.venue_id);
    const entry = await findEntry(ctx, one.venue_id);
    if (one.account_id === null) continue;
    const account = await ctx.trx
      .selectFrom('accounts')
      .innerJoin('venues', 'venues.id', 'accounts.venue_id')
      .select(['accounts.handle', 'accounts.removed_at', 'venues.network'])
      .where('accounts.org_id', '=', ctx.orgId)
      .where('accounts.id', '=', one.account_id)
      .executeTakeFirst();
    const wasThere = held.some((old) => old.venue_id === one.venue_id && old.account_id === one.account_id);
    if (account === undefined || (account.removed_at !== null && !wasThere)) throw refuse.notFound('account');
    if (account.network !== entry.network) {
      throw refuse.invalid(
        'venues',
        `${account.handle} is an account on ${account.network}, and ${entry.name} is on ${entry.network}.`,
      );
    }
  }
}

interface Joined {
  readonly id: string;
  /** The one it had before. */
  readonly audience_id: string | null;
}

/** Items of the plan join the campaign, and work for its audience from then on. Answers those that are new to it. */
async function linkItems(
  ctx: WriteContext,
  campaign: CampaignRow,
  asked: readonly string[],
  mustBeAgreed = false,
): Promise<Joined[]> {
  const ids = present(asked);
  if (ids.length === 0) return [];
  const items = await ctx.trx
    .selectFrom('plan_items')
    .select(['id', 'title', 'state', 'campaign_id', 'audience_id'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', campaign.product_id)
    .where('id', 'in', ids)
    .forUpdate()
    .execute();
  if (items.length < ids.length) throw refuse.notFound('plan item');
  for (const { title, state, campaign_id, audience_id } of items) {
    if (state === 'withdrawn' || state === 'done') {
      throw refuse.state(state, `"${title}" is closed, and joins no campaign.`);
    }
    if (mustBeAgreed && state !== 'accepted' && state !== 'running') {
      throw refuse.state(
        state,
        `Nobody agreed to "${title}" yet, and only what was agreed joins a campaign that has begun.`,
        'plan.item_get',
      );
    }
    if (campaign_id !== null && campaign_id !== campaign.id) {
      throw refuse.invalid('plan_item_ids', `"${title}" belongs to another campaign.`);
    }
    if (audience_id !== null && audience_id !== campaign.audience_id) {
      throw refuse.invalid('plan_item_ids', `"${title}" is for another audience.`);
    }
  }
  const added = items.filter(({ campaign_id }) => campaign_id !== campaign.id);
  if (added.length === 0) return [];
  const joined = added.map(({ id }) => id);
  await ctx.trx
    .updateTable('plan_items')
    .set({ campaign_id: campaign.id, audience_id: campaign.audience_id })
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', joined)
    .execute();
  // Work that was made for an item before it had a campaign goes with it.
  await ctx.trx
    .updateTable('tasks')
    .set({ campaign_id: campaign.id })
    .where('org_id', '=', ctx.orgId)
    .where('plan_item_id', 'in', joined)
    .where('campaign_id', 'is', null)
    .execute();
  // What joins a campaign that is paused waits with it.
  if (campaign.state === 'paused') await holdTasks(ctx, { campaign_id: campaign.id }, campaignPaused);
  return added.map(({ id, audience_id }) => ({ id, audience_id }));
}

const namesOnly: readonly string[] = [
  'campaign_id',
  'product_id',
  'revision_id',
  'run_id',
  'not_applied_reason',
];

function mustSayNothingElse(input: SaveInput, why: string): void {
  const extra = Object.entries(input).find(([key, value]) => value !== undefined && !namesOnly.includes(key));
  if (extra !== undefined) throw refuse.invalid(extra[0], why);
}

async function makeCampaign(ctx: WriteContext, input: SaveInput): Promise<string> {
  const { product_id = '', name = '', venues = [] } = input;
  const product = await findProduct(ctx, product_id, true);
  mustBeInUse(product);
  if (input.revision_id !== undefined) {
    throw refuse.invalid(
      'revision_id',
      'A revision changes a campaign that is there. Name it with campaign_id.',
    );
  }
  const runId = await runOf(ctx, input.run_id, product.id);
  const audience_id = await audienceFor(ctx, input.audience_id, product.id, null);
  await checkVenues(ctx, venues, []);
  const campaign = await ctx.trx
    .insertInto('campaigns')
    .values({
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      product_id: product.id,
      audience_id,
      name,
      short_name: await shortNameFor(ctx, product.id, input.short_name, name, null),
      brief: input.brief ?? '',
      language: input.language ?? null,
      goal: input.goal ?? null,
      kind: input.kind ?? 'ongoing',
      venues: json(venues),
      ...(await waits.campaign(ctx.port, { product_id: product.id, audience_id, venues })),
      proposed_by: ctx.who.membership_id,
      proposed_via_login_id: ctx.who.login_id,
      proposed_run_id: runId,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  const items = await linkItems(ctx, campaign, input.plan_item_ids ?? []);
  await ctx.created({ table: 'campaigns', id: campaign.id, state: 'proposed', product_id: product.id });
  ctx.record(aboutCampaign(campaign));
  ctx.show({ campaign: campaign.id });
  ctx.audit({ details: { plan_items: items.length } });
  return campaign.id;
}

/** Answers the id of the campaign. */
export async function saveCampaign(ctx: WriteContext, input: SaveInput): Promise<string> {
  if (input.campaign_id === undefined) return makeCampaign(ctx, input);
  const held = await findCampaign(ctx, input.campaign_id, true);
  if (input.product_id !== undefined && input.product_id !== held.product_id) {
    throw refuse.invalid('product_id', 'A campaign keeps its product.');
  }
  const product = await findProduct(ctx, held.product_id, true);
  mustBeInUse(product);
  if (ended.includes(held.state)) {
    throw refuse.state(held.state, 'It is read only. A new campaign can take its audience.', 'campaign.save');
  }
  const isProposed = held.state === 'proposed';
  const runId = await runOf(ctx, input.run_id, product.id);
  const revision =
    input.revision_id === undefined ? null : await revisionToApply(ctx, input.revision_id, held.id);
  if (revision !== null && input.not_applied_reason !== undefined) {
    mustSayNothingElse(input, 'The campaign stays as it is where the revision cannot be applied.');
    await reportNotApplied(ctx, revision, input.not_applied_reason);
    return held.id;
  }
  if (revision !== null && isUndone(revision)) {
    mustSayNothingElse(input, 'The campaign says again what it said before. Name the undone revision alone.');
    await returnCampaign(ctx, held, revision);
    return held.id;
  }
  if (revision !== null && held.state !== 'active') {
    throw refuse.state(held.state, 'A revision is applied while the campaign is active.', 'campaign.resume');
  }

  const isNewAudience = input.audience_id !== undefined && input.audience_id !== held.audience_id;
  if (isNewAudience && !isProposed) {
    throw refuse.state(
      held.state,
      'A campaign keeps its audience once it is confirmed. Make another one for it.',
    );
  }
  const audience_id = isNewAudience
    ? await audienceFor(ctx, input.audience_id, product.id, held.id)
    : held.audience_id;
  const heldVenues = venuesOf(held);
  const venues = input.venues ?? heldVenues;
  if (input.venues !== undefined) await checkVenues(ctx, venues, heldVenues);
  const name = input.name ?? held.name;
  const wanted = {
    audience_id,
    name,
    short_name:
      input.short_name === undefined || input.short_name === held.short_name
        ? held.short_name
        : await shortNameFor(ctx, product.id, input.short_name, name, held.id),
    brief: input.brief ?? held.brief,
    language: input.language === undefined ? held.language : input.language,
    goal: input.goal === undefined ? held.goal : input.goal,
    kind: input.kind ?? held.kind,
    venues,
  };
  const changed = (Object.keys(wanted) as (keyof typeof wanted)[]).filter(
    (field) => !isSame(field === 'venues' ? heldVenues : held[field], wanted[field]),
  );
  // An item that was agreed joins the campaign of its audience (22 section 3). It changes nothing that the campaign says.
  const isExtension = changed.length === 0 && (input.plan_item_ids ?? []).length > 0;
  const isAgents = ctx.caller.kind === 'platform_agent';
  if (isAgents && !isProposed && revision === null && !isExtension) {
    throw refuse.state(
      held.state,
      'An agent changes a campaign that was confirmed only as an accepted revision says. Name it with revision_id, or propose one.',
      'revision.propose',
    );
  }
  if (isNewAudience) {
    // Its items work for the audience of their campaign, whichever that is.
    await ctx.trx
      .updateTable('plan_items')
      .set({ audience_id })
      .where('org_id', '=', ctx.orgId)
      .where('campaign_id', '=', held.id)
      .execute();
  }
  const items = await linkItems(
    ctx,
    { ...held, audience_id },
    input.plan_item_ids ?? [],
    isAgents && !isProposed,
  );
  ctx.record(aboutCampaign({ ...held, name }));
  if (changed.length === 0 && items.length === 0 && revision === null) {
    ctx.unchanged();
    return held.id;
  }
  const decided = isProposed
    ? {
        ...(await waits.campaign(ctx.port, { id: held.id, product_id: product.id, audience_id, venues })),
        // A person who took the default back decides themselves, whatever the campaign says now.
        ...((await wasUndone(ctx, 'campaign', held.id)) ? { default_action: 'wait' } : {}),
        proposed_run_id: runId ?? held.proposed_run_id,
      }
    : {};
  if (changed.length > 0 || isProposed) {
    await ctx.trx
      .updateTable('campaigns')
      .set({ ...wanted, venues: json(venues), ...decided })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', held.id)
      .execute();
  }
  if (!isProposed) {
    await ctx.emit({
      name: 'campaign.revised',
      record: { kind: 'campaign', id: held.id },
      product_id: product.id,
      state_before: held.state,
      state_after: held.state,
      params: revision === null ? {} : { revision_id: revision.id },
    });
  }
  if (revision !== null) await markApplied(ctx, revision, beforeOf(held, wanted, items));
  ctx.audit({ details: { changed, plan_items: items.length } });
  return held.id;
}

/**
 * The person's yes, or the default's. The audience is confirmed with it, because the person saw both together, and its
 * places become places that the product uses.
 */
export async function confirmCampaign(ctx: WriteContext, id: string): Promise<void> {
  // The product is locked first, as whoever changes its audiences does: in the other order two would wait for each other.
  const { product_id } = await findCampaign(ctx, id);
  const product = await findProduct(ctx, product_id, true);
  mustBeInUse(product);
  const campaign = await findCampaign(ctx, id, true);
  if (campaign.state !== 'proposed') {
    throw refuse.state(campaign.state, 'Only a campaign that is proposed is confirmed.');
  }
  const audience = await findAudience(ctx, campaign.audience_id, true);
  // By default the machine confirms both at one moment, by which an undo finds the audience again (21 section 26).
  const isDefault = ctx.caller.kind === 'job' && ctx.caller.jobKind === 'decision.default';
  if (audience.state !== 'confirmed' && !isDefault) {
    dataOf(await ctx.call('audience.confirm', { audience_id: audience.id }));
  }
  await ctx.transition({ table: 'campaigns', id: campaign.id, from: ['proposed'], to: 'active' });
  for (const { venue_id, account_id } of venuesOf(campaign)) {
    const tie = await findTie(ctx, product.id, venue_id);
    // One that a person paused or closed for the product stays so.
    if (tie !== undefined && tie.state !== 'watching') continue;
    // A place that is refused refuses the campaign: it would begin with a place it cannot use.
    dataOf(
      await ctx.call('venue.product_set', {
        product_id: product.id,
        venue_id,
        state: 'active',
        ...(account_id === null ? {} : { account_id }),
      }),
    );
  }
  ctx.record(aboutCampaign(campaign));
}
