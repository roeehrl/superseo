/** The pause of a campaign, the way back, and its two ends. Chapter 21 section 5, chapter 19 sections 17 and 22. */
import { refuse } from '@superseo/api-contract/ops';
import type { ReadContext, WriteContext } from '../../context.ts';
import { findProduct, mustBeInUse, some } from '../products/index.ts';
import { actOf } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { aboutCampaign, type CampaignRow, findCampaign } from './campaigns.ts';
import { insightsActed, openRevisionStates } from './decide-revision.ts';
import {
  campaignPaused,
  endTasks,
  holdTasks,
  openWork,
  pauseSequences,
  releaseTasks,
  resumeSequences,
  stopSequences,
} from './held-work.ts';
import { findRevision, type RevisionRow } from './revisions.ts';

async function heldCampaign(ctx: WriteContext, id: string): Promise<CampaignRow> {
  const campaign = await findCampaign(ctx, id, true);
  mustBeInUse(await findProduct(ctx, campaign.product_id));
  return campaign;
}

const isOver = ({ state }: CampaignRow): boolean => state === 'finished' || state === 'discarded';
const over = ({ state }: CampaignRow) => refuse.state(state, 'It is read only.', 'campaign.get');
const unconfirmed = () =>
  refuse.state('proposed', 'It has not begun. Confirm it, or discard it.', 'campaign.confirm');

/** Approvals that were given stay valid until their own time runs out, and are checked again as they leave. */
export async function pauseCampaign(ctx: WriteContext, id: string) {
  const campaign = await heldCampaign(ctx, id);
  if (isOver(campaign)) throw over(campaign);
  if (campaign.state === 'proposed') throw unconfirmed();
  ctx.record(aboutCampaign(campaign));
  if (campaign.state === 'paused') {
    ctx.unchanged();
    return { tasks: 0, sequences: 0 };
  }
  const sequences = await pauseSequences(ctx, campaign.id);
  const tasks = await holdTasks(ctx, { campaign_id: campaign.id }, campaignPaused);
  await ctx.transition({ table: 'campaigns', id: campaign.id, from: ['active'], to: 'paused' });
  ctx.audit({ details: { tasks_held: tasks, sequences_paused: sequences } });
  return { tasks, sequences };
}

/** Lets go what the pause held, and nothing that waits for something else or that a person paused themselves. */
export async function resumeCampaign(ctx: WriteContext, id: string) {
  const campaign = await heldCampaign(ctx, id);
  if (isOver(campaign)) throw over(campaign);
  if (campaign.state === 'proposed') throw unconfirmed();
  ctx.record(aboutCampaign(campaign));
  if (campaign.state === 'active') {
    ctx.unchanged();
    return { tasks: 0, sequences: 0, still_paused: [] };
  }
  const { resumed, still_paused } = await resumeSequences(ctx, campaign.id);
  const tasks = await releaseTasks(ctx, { campaign_id: campaign.id }, campaignPaused);
  await ctx.transition({ table: 'campaigns', id: campaign.id, from: ['paused'], to: 'active' });
  ctx.audit({
    details: {
      tasks_released: tasks,
      sequences_resumed: resumed,
      sequences_still_paused: still_paused.map((one) => one.id),
    },
  });
  return { tasks, sequences: resumed, still_paused };
}

/** The supervisor ends a campaign once every item of it is done. A person ends it when they like. */
async function everythingIsDone(ctx: ReadContext, campaign: CampaignRow): Promise<void> {
  const item = await ctx.trx
    .selectFrom('plan_items')
    .select('title')
    .where('org_id', '=', ctx.orgId)
    .where('campaign_id', '=', campaign.id)
    .where('state', 'not in', ['done', 'withdrawn'])
    .orderBy('created_at')
    .limit(1)
    .executeTakeFirst();
  if (item !== undefined) {
    throw refuse.state(campaign.state, `Its plan item "${item.title}" is not done.`, 'plan.item_close');
  }
  const task = await ctx.trx
    .selectFrom('tasks')
    .select('title')
    .where('org_id', '=', ctx.orgId)
    .where('campaign_id', '=', campaign.id)
    .where('state', 'in', ['scheduled', 'preparing', 'needs_person', 'held', 'sending'])
    .orderBy('created_at')
    .limit(1)
    .executeTakeFirst();
  if (task !== undefined) {
    throw refuse.state(campaign.state, `Its task "${task.title}" is still open.`, 'task.get');
  }
}

/** The machine refuses it while a sequence runs. */
export async function finishCampaign(ctx: WriteContext, id: string): Promise<void> {
  const campaign = await heldCampaign(ctx, id);
  if (isOver(campaign)) throw over(campaign);
  if (campaign.state === 'proposed') throw unconfirmed();
  if (ctx.caller.kind === 'platform_agent') await everythingIsDone(ctx, campaign);
  const reason = 'Its campaign was finished';
  const ended = await endTasks(ctx, { campaign_id: campaign.id }, reason);
  const others = await cancelAbout(actOf(ctx.port), { campaign_id: campaign.id }, { reason });
  await ctx.transition({ table: 'campaigns', id: campaign.id, from: ['active', 'paused'], to: 'finished' });
  ctx.record(aboutCampaign(campaign));
  ctx.audit({
    details: { tasks_cancelled: ended.tasks, requests_withdrawn: ended.requests + others.length },
  });
}

/** The open revision that asks for the discard of this campaign. */
async function revisionThatDiscards(
  ctx: ReadContext,
  id: string,
  campaign: CampaignRow,
  lock: boolean,
): Promise<RevisionRow> {
  const revision = await findRevision(ctx, id, lock);
  if (revision.campaign_id !== campaign.id) throw refuse.notFound('revision');
  if (!openRevisionStates.includes(revision.state)) {
    throw refuse.state(revision.state.replaceAll('_', ' '), 'It was decided already.', 'revision.get');
  }
  if (!revision.discards_campaign) {
    throw refuse.state(
      revision.state.replaceAll('_', ' '),
      'It changes the campaign and does not discard it.',
      'revision.accept',
    );
  }
  return revision;
}

interface Discard {
  readonly campaign_id: string;
  readonly revision_id?: string | undefined;
}

/** What the discard would end, for its question. */
export async function discardWords(ctx: ReadContext, input: Discard): Promise<string> {
  const campaign = await findCampaign(ctx, input.campaign_id);
  mustBeInUse(await findProduct(ctx, campaign.product_id));
  if (isOver(campaign)) throw over(campaign);
  const revision =
    input.revision_id === undefined
      ? null
      : await revisionThatDiscards(ctx, input.revision_id, campaign, false);
  const { tasks, requests, sequences } = await openWork(ctx, campaign.id);
  const ends = [
    ...(tasks === 0 ? [] : [`${some(tasks, 'open task', 'open tasks')} cancelled`]),
    ...(requests === 0 ? [] : [`${some(requests, 'request', 'requests')} withdrawn`]),
    ...(sequences === 0 ? [] : [`${some(sequences, 'sequence', 'sequences')} stopped`]),
  ];
  return [
    `The campaign "${campaign.name}" is discarded for good.`,
    ends.length === 0 ? 'Nothing of it is open.' : `With it: ${ends.join(', ')}.`,
    'Its placements and its numbers stay.',
    ...(revision === null ? [] : [`The revision "${revision.subject}" is accepted with it.`]),
  ].join(' ');
}

export async function discardCampaign(ctx: WriteContext, input: Discard): Promise<void> {
  const campaign = await heldCampaign(ctx, input.campaign_id);
  if (isOver(campaign)) throw over(campaign);
  const revision =
    input.revision_id === undefined
      ? null
      : await revisionThatDiscards(ctx, input.revision_id, campaign, true);
  const reason = 'Its campaign was discarded';
  // The sequences go first: one whose approval is withdrawn under it would only pause itself.
  const sequences = await stopSequences(ctx, campaign.id, reason);
  const ended = await endTasks(ctx, { campaign_id: campaign.id }, reason);
  const others = await cancelAbout(actOf(ctx.port), { campaign_id: campaign.id }, { reason });
  if (revision !== null) {
    await ctx.transition({
      table: 'revisions',
      id: revision.id,
      from: openRevisionStates,
      to: 'accepted',
    });
    await insightsActed(ctx, revision);
  }
  await ctx.transition({
    table: 'campaigns',
    id: campaign.id,
    from: ['proposed', 'active', 'paused'],
    to: 'discarded',
  });
  ctx.record(aboutCampaign(campaign));
  ctx.show({ campaign: campaign.id });
  ctx.audit({
    details: {
      tasks_cancelled: ended.tasks,
      requests_withdrawn: ended.requests + others.length,
      sequences_stopped: sequences,
      ...(revision === null ? {} : { revision_id: revision.id }),
    },
  });
}
