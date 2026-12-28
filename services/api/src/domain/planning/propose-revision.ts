/** Proposes a change of a campaign. Chapter 21 section 19, chapter 15 section 12.3. */
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/revision';
import type { RevisionDiff } from '@superseo/api-contract/ops/main/revision';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { waits } from '../machines/index.ts';
import { findProduct, mustBeInUse } from '../products/index.ts';
import { findCampaign } from './campaigns.ts';
import { present } from './names.ts';
import { changedLately, judgedDays, lineTargetsOf } from './revision-checks.ts';
import { aboutRevision } from './revisions.ts';
import { runOf } from './run.ts';
import { sameWords } from './waiting.ts';

type ProposeInput = InputOf<(typeof contracts)['operations']['revision.propose']>;

/** The Analyst proposes so many for one campaign and one reading at the most (15 §12.3). */
const mostOfOneReading = 3;

/** Each insight belongs to the product, and still says something. */
async function insightsOf(ctx: ReadContext, asked: readonly string[], productId: string): Promise<string[]> {
  const ids = present(asked);
  const rows = await ctx.trx
    .selectFrom('insights')
    .select(['id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('id', 'in', ids)
    .execute();
  if (rows.length < ids.length) throw refuse.notFound('insight');
  const past = rows.find(({ state }) => state === 'superseded' || state === 'dismissed');
  if (past !== undefined) {
    throw refuse.state(
      past.state,
      `The insight ${past.id} no longer holds. Rest the change on one that does.`,
    );
  }
  return ids;
}

async function checkDiff(ctx: ReadContext, diff: RevisionDiff, campaign: { id: string; product_id: string }) {
  const lines = [...diff.added, ...diff.removed, ...diff.changed];
  const seenTargets = new Set<string>();
  for (const line of lines) {
    for (const target of lineTargetsOf(line)) {
      if (seenTargets.has(target)) {
        throw refuse.invalid('diff', 'Change only one thing on a page or listing in a single revision.');
      }
      seenTargets.add(target);
    }
  }
  const venues = present(lines.map(({ venue_id }) => venue_id));
  const tasks = present(lines.map(({ task_id }) => task_id));
  const facts = present(lines.flatMap(({ fact_ids }) => fact_ids));
  if (venues.length > 0) {
    const rows = await ctx.trx.selectFrom('venues').select('id').where('id', 'in', venues).execute();
    if (rows.length < venues.length) throw refuse.notFound('venue');
  }
  if (tasks.length > 0) {
    const rows = await ctx.trx
      .selectFrom('tasks')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('campaign_id', '=', campaign.id)
      .where('id', 'in', tasks)
      .execute();
    if (rows.length < tasks.length) throw refuse.notFound('task');
  }
  if (facts.length > 0) {
    const rows = await ctx.trx
      .selectFrom('facts')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', facts)
      .where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', campaign.product_id)]))
      .execute();
    if (rows.length < facts.length) throw refuse.notFound('fact');
  }
}

const originOf = (ctx: WriteContext): 'platform' | 'person' | 'coding_agent' =>
  ctx.who.membership_id === null ? 'platform' : ctx.who.login_id === null ? 'person' : 'coding_agent';

/**
 * Whether a person answered on this subject since something about it was last agreed: they undid a default, opened a
 * discussion or said no. A new proposal may come, and it waits for them (21 section 26, 22 section 3).
 */
async function wasAnswered(ctx: ReadContext, campaignId: string, subject: string): Promise<boolean> {
  const rows = await ctx.trx
    .selectFrom('revisions as r')
    .select([
      'r.subject',
      'r.state',
      'r.undone_at',
      sql<boolean>`exists (select from events e where e.org_id = r.org_id and e.record_kind = 'revision'
        and e.record_id = r.id and e.name = 'revision.discussed')`.as('was_discussed'),
    ])
    .where('r.org_id', '=', ctx.orgId)
    .where('r.campaign_id', '=', campaignId)
    .orderBy('r.created_at', 'desc')
    .orderBy('r.id', 'desc')
    .execute();
  for (const { subject: held, state, undone_at, was_discussed } of rows) {
    if (sameWords(held) !== sameWords(subject)) continue;
    if (state === 'accepted' || state === 'applied') return false;
    if (state === 'rejected' || state === 'in_discussion' || undone_at !== null || was_discussed) return true;
  }
  return false;
}

/** Answers the id of the revision. */
export async function proposeRevision(ctx: WriteContext, input: ProposeInput): Promise<string> {
  const { subject, diff, discards_campaign, reasoning, expected_effect, risk } = input;
  const campaign = await findCampaign(ctx, input.campaign_id, true);
  if (input.product_id !== undefined && input.product_id !== campaign.product_id) {
    throw refuse.notFound('campaign');
  }
  const product = await findProduct(ctx, campaign.product_id);
  mustBeInUse(product);
  if (campaign.state === 'proposed') {
    throw refuse.state('proposed', 'It waits for its yes. Change the proposal itself.', 'campaign.save');
  }
  if (campaign.state !== 'active' && campaign.state !== 'paused') {
    throw refuse.state(campaign.state, 'Nothing about it changes any more.');
  }
  if (diff.added.length + diff.removed.length + diff.changed.length === 0 && !discards_campaign) {
    throw refuse.invalid('diff', 'Say what would be added, removed or changed.');
  }
  await checkDiff(ctx, diff, campaign);
  const insight_ids = await insightsOf(ctx, input.insight_ids, product.id);
  const runId = await runOf(ctx, input.run_id, product.id);
  const readingId = input.reading_id ?? null;
  if (readingId !== null) {
    const reading = await ctx.trx
      .selectFrom('readings')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', product.id)
      .where('id', '=', readingId)
      .executeTakeFirst();
    if (reading === undefined) throw refuse.notFound('reading');
  }

  const about = { id: null, product_id: product.id, campaign_id: campaign.id, subject, diff };
  const [lately] = await changedLately(ctx, about);
  if (lately !== undefined && !discards_campaign) {
    throw refuse.state(
      'accepted',
      `The revision ${lately.id} changed "${subject}" on ${lately.at.toISOString().slice(0, 10)}. A change is judged for ${judgedDays} days, and nothing else changes there meanwhile.`,
      'revision.get',
    );
  }

  const open = await ctx.trx
    .selectFrom('revisions')
    .select(['id', 'subject'])
    .where('org_id', '=', ctx.orgId)
    .where('campaign_id', '=', campaign.id)
    .where('state', 'in', ['proposed', 'in_discussion'])
    .forUpdate()
    .execute();
  const replaced = open.find((one) => sameWords(one.subject) === sameWords(subject));
  const origin = originOf(ctx);
  if (origin === 'platform' && readingId !== null) {
    const { count } = await ctx.trx
      .selectFrom('revisions')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('org_id', '=', ctx.orgId)
      .where('campaign_id', '=', campaign.id)
      .where('reading_id', '=', readingId)
      .where('origin', '=', 'platform')
      .where('state', '!=', 'expired')
      .$if(replaced !== undefined, (query) => query.where('id', '!=', replaced?.id ?? ''))
      .executeTakeFirstOrThrow();
    if (Number(count) >= mostOfOneReading) {
      throw refuse.limit(`One reading proposes ${mostOfOneReading} revisions of a campaign at the most.`);
    }
  }
  const isAnswered = await wasAnswered(ctx, campaign.id, subject);
  // One is open for each subject, so the older one goes before the newer one is there.
  if (replaced !== undefined) {
    await ctx.transition({
      table: 'revisions',
      id: replaced.id,
      from: ['proposed', 'in_discussion'],
      to: 'expired',
      set: { default_action: 'wait' },
    });
  }
  const id = ctx.ids.next();
  await ctx.trx
    .insertInto('revisions')
    .values({
      id,
      org_id: ctx.orgId,
      product_id: product.id,
      campaign_id: campaign.id,
      reading_id: readingId,
      subject,
      insight_ids,
      diff: json(diff),
      reasoning,
      expected_effect,
      risk,
      discards_campaign,
      origin,
      proposed_by: ctx.who.membership_id,
      proposed_via_login_id: ctx.who.login_id,
      run_id: runId,
      replaces_id: replaced?.id ?? null,
      ...(await waits.revision(ctx.port, { discards_campaign, origin, insight_ids })),
      ...(isAnswered ? { default_action: 'wait' } : {}),
    })
    .execute();
  await ctx.trx
    .updateTable('insights')
    .set({ revision_id: id })
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', insight_ids)
    .execute();
  await ctx.created({ table: 'revisions', id, state: 'proposed', product_id: product.id });
  ctx.record(aboutRevision({ id, subject, product_id: product.id }));
  ctx.show({ revision: id });
  return id;
}
