/**
 * How a revision that was accepted reaches its campaign, and how one that was undone leaves it again. Chapter 21
 * section 19, chapter 19 section 17.
 *
 *   revisionToApply      the accepted revision, or the undone one whose change is taken back
 *   beforeOf, storeBefore     what the campaign said before the change, kept for an undo
 *   returnCampaign       the campaign says again what it said before
 *   reportNotApplied     the supervisor could not apply it: the reason stays, and a task asks a person
 */
import { refuse } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import { z } from 'zod';
import type { WriteContext } from '../../context.ts';
import { raiseTask } from '../machines/raise-task.ts';
import { isSame } from '../venues/entry.ts';
import { aboutCampaign, type CampaignRow, venuesOf } from './campaigns.ts';
import { campaignPaused, endTasks, releaseTasks, unblocksRevision } from './held-work.ts';
import { aboutRevision, findRevision, type RevisionRow } from './revisions.ts';

/** The fields that a revision can change. A campaign that was confirmed keeps its audience. */
const changeable = ['name', 'short_name', 'brief', 'language', 'goal', 'kind', 'venues'] as const;
export type Changeable = (typeof changeable)[number];

const storedSchema = z.strictObject({
  fields: z.array(z.strictObject({ field: z.enum(changeable), from: z.unknown(), to: z.unknown() })),
  /** The items that joined the campaign with it, each with the audience it had. */
  items: z.array(z.strictObject({ id: z.uuid(), audience_id: z.uuid().nullable() })),
});
type Before = z.output<typeof storedSchema>;

const saidBy = (row: CampaignRow, field: Changeable): unknown =>
  field === 'venues' ? venuesOf(row) : row[field];

export const isUndone = (revision: RevisionRow): boolean =>
  revision.undone_at !== null && revision.state !== 'accepted' && revision.state !== 'applied';

/** The revision that a change of the campaign names. */
export async function revisionToApply(
  ctx: WriteContext,
  id: string,
  campaignId: string,
): Promise<RevisionRow> {
  const revision = await findRevision(ctx, id, true);
  // The answer shows the campaign.
  ctx.show({ campaign: campaignId });
  if (revision.campaign_id !== campaignId) throw refuse.notFound('revision');
  if (isUndone(revision)) return revision;
  if (revision.state !== 'accepted') {
    throw refuse.state(
      revision.state,
      revision.state === 'applied'
        ? 'The revision was applied already.'
        : 'Only a revision that was accepted is applied.',
      revision.state === 'proposed' || revision.state === 'in_discussion' ? 'revision.accept' : undefined,
    );
  }
  if (revision.discards_campaign) {
    throw refuse.state('accepted', 'This revision ends the campaign.', 'campaign.discard');
  }
  return revision;
}

export const beforeOf = (
  held: CampaignRow,
  wanted: Readonly<Record<Changeable, unknown>>,
  items: Before['items'],
): Before => ({
  fields: changeable
    .filter((field) => !isSame(saidBy(held, field), wanted[field]))
    .map((field) => ({ field, from: saidBy(held, field), to: wanted[field] })),
  items,
});

/** The revision is applied, and the task that asked a person about it is over. */
export async function markApplied(ctx: WriteContext, revision: RevisionRow, before: Before): Promise<void> {
  await ctx.transition({
    table: 'revisions',
    id: revision.id,
    from: ['accepted'],
    to: 'applied',
    set: { applied_at: ctx.now, not_applied_reason: null, restores: json(before) },
  });
  if (revision.not_applied_reason !== null) {
    await endTasks(ctx, { unblocks_revision_id: revision.id }, 'The revision was applied');
  }
}

/** Two campaigns of a product never share a short name, and another one may have taken it meanwhile. */
async function isTaken(ctx: WriteContext, held: CampaignRow, shortName: unknown): Promise<boolean> {
  if (typeof shortName !== 'string') return false;
  const other = await ctx.trx
    .selectFrom('campaigns')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', held.product_id)
    .where('short_name', '=', shortName)
    .where('id', '!=', held.id)
    .executeTakeFirst();
  return other !== undefined;
}

/**
 * Takes back what the undone revision changed. What somebody changed after it stays: their change is newer than what
 * was undone.
 */
export async function returnCampaign(
  ctx: WriteContext,
  held: CampaignRow,
  revision: RevisionRow,
): Promise<void> {
  ctx.record(aboutCampaign(held));
  const before = revision.restores === null ? null : storedSchema.parse(revision.restores);
  if (before === null) {
    ctx.unchanged();
    return;
  }
  const back: Partial<Record<Changeable, unknown>> = {};
  for (const { field, from, to } of before.fields) {
    if (!isSame(saidBy(held, field), to)) continue;
    if (field === 'short_name' && (await isTaken(ctx, held, from))) continue;
    back[field] = field === 'venues' ? json(from as object) : from;
  }
  const restored = Object.keys(back);
  if (restored.length > 0) {
    await ctx.trx
      .updateTable('campaigns')
      .set(back as Partial<CampaignRow>)
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', held.id)
      .execute();
  }
  let left = 0;
  for (const { id, audience_id } of before.items) {
    const item = await ctx.trx
      .updateTable('plan_items')
      .set({ campaign_id: null, audience_id })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', id)
      .where('campaign_id', '=', held.id)
      .where('state', 'not in', ['done', 'withdrawn'])
      .returning('id')
      .executeTakeFirst();
    if (item === undefined) continue;
    left += 1;
    await ctx.trx
      .updateTable('tasks')
      .set({ campaign_id: null })
      .where('org_id', '=', ctx.orgId)
      .where('plan_item_id', '=', id)
      .where('campaign_id', '=', held.id)
      .where('state', 'in', ['scheduled', 'preparing', 'needs_person', 'held'])
      .execute();
    // The pause of a campaign holds nothing that is no longer of it.
    await releaseTasks(ctx, { plan_item_id: id }, campaignPaused);
  }
  await ctx.trx
    .updateTable('revisions')
    .set({ restores: null })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', revision.id)
    .execute();
  if (restored.length > 0 || left > 0) {
    await ctx.emit({
      name: 'campaign.revised',
      record: { kind: 'campaign', id: held.id },
      product_id: held.product_id,
      state_before: held.state,
      state_after: held.state,
      params: { revision_id: revision.id },
    });
  }
  ctx.audit({ details: { revision_id: revision.id, restored, plan_items_left: left } });
}

/** It stays accepted, with the reason on its page, and a person is asked once. */
export async function reportNotApplied(
  ctx: WriteContext,
  revision: RevisionRow,
  reason: string,
): Promise<void> {
  if (revision.state !== 'accepted') {
    throw refuse.state(revision.state, 'It was undone, so nothing of it is applied.', 'revision.get');
  }
  ctx.record(aboutRevision(revision));
  if (revision.not_applied_reason === reason) {
    ctx.unchanged();
    return;
  }
  await ctx.trx
    .updateTable('revisions')
    .set({ not_applied_reason: reason })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', revision.id)
    .execute();
  await raiseTask(ctx.port, {
    product_id: revision.product_id,
    campaign_id: revision.campaign_id,
    kind: unblocksRevision,
    title: `A revision could not be applied: ${revision.subject}`,
    reason,
    record: { kind: 'revision', id: revision.id },
  });
  ctx.audit({ reason });
}
