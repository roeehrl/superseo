/** The steps of a conversation, the goal of a campaign, and the day a snooze ends. Chapter 14 section 3.3. */
import { type LeadState, leadStateSchema } from '@superseo/api-contract/manifest/machines/lead';
import { refuse } from '@superseo/api-contract/ops';
import {
  type ConversationStep,
  type LeadKind,
  type LeadOutcomeType,
  leadOutcomeTypeSchema,
} from '@superseo/api-contract/ops/main/lead';
import type { ReadContext } from '../../context.ts';
import { localTime, momentOf } from '../release/zone.ts';
import type { LeadRow } from './shared.ts';

const stepsOf: Readonly<Partial<Record<LeadKind, readonly ConversationStep[]>>> = {
  buyer: ['discovery_held', 'evaluation', 'pilot', 'security_commercial_review'],
  partner: ['in_conversation', 'own_use', 'first_client', 'active'],
};

/** Refuses a step of another kind of lead, and one outside a conversation. */
export function checkStep(kind: string, stage: LeadState, step: ConversationStep | null | undefined): void {
  if (step == null) return;
  if (stage !== 'in_conversation') {
    throw refuse.invalid('conversation_step', 'Only a lead In conversation has a step.');
  }
  const steps = stepsOf[kind as LeadKind];
  if (steps === undefined) {
    throw refuse.invalid('conversation_step', 'Only a buyer and a partner have steps.');
  }
  if (!steps.includes(step)) {
    throw refuse.invalid('conversation_step', `The steps of a ${kind} are ${steps.join(', ')}.`);
  }
}

/** What each kind of lead is approached for, where its campaign names no goal. Chapter 14 sections 3.2 and 3.3. */
const usualGoal: Readonly<Record<LeadKind, LeadOutcomeType | null>> = {
  buyer: 'customer',
  partner: 'partner_active',
  editor: 'coverage_published',
  creator: 'video_published',
  reviewer: 'review_published',
  curator: 'listing_placed',
  maintainer: null,
  contributor: null,
};

/** The outcome that makes this lead Won: the goal of its campaign when that names one, or else that of its kind. */
export async function goalOf(ctx: ReadContext, lead: LeadRow): Promise<LeadOutcomeType | null> {
  const campaign =
    lead.campaign_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('campaigns')
          .select('goal')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', lead.campaign_id)
          .executeTakeFirst();
  const named = leadOutcomeTypeSchema.safeParse(
    campaign?.goal
      ?.trim()
      .toLowerCase()
      .replaceAll(/[\s-]+/g, '_'),
  );
  return named.success ? named.data : usualGoal[lead.kind as LeadKind];
}

async function zoneOfOrganization(ctx: ReadContext): Promise<string> {
  const { time_zone } = await ctx.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return time_zone;
}

/** Today where the organization is. */
export const todayOf = async (ctx: ReadContext): Promise<string> =>
  localTime(ctx.now, await zoneOfOrganization(ctx)).date;

/** The first moment of a day where the organization is. A day that has begun is refused. */
export async function dayToCome(ctx: ReadContext, date: string, field: string): Promise<Date> {
  const at = momentOf({ date, minutes: 0 }, await zoneOfOrganization(ctx));
  if (at <= ctx.now) throw refuse.invalid(field, 'Give a day that is still to come.');
  return at;
}

const heldNo: ReadonlySet<string | null> = new Set(['declined', 'wrong_person']);
/** Nobody had answered in these. */
const beforeReply: ReadonlySet<LeadState> = new Set(['found', 'qualified', 'in_sequence']);

/**
 * Where two records of one lead stand together, and which of the two says why it is closed. Somebody who declined did
 * so for the other record too, unless they went on talking there.
 */
export function stageOfBoth(kept: LeadRow, other: LeadRow): { stage: LeadState; closedBy: LeadRow | null } {
  const pair = [kept, other];
  const open = pair.filter(({ stage }) => stage !== 'closed');
  const closed = pair.filter(({ stage }) => stage === 'closed');
  const no = closed.find(({ closed_reason }) => heldNo.has(closed_reason)) ?? null;
  const [only] = open;
  if (only === undefined) return { stage: 'closed', closedBy: no ?? kept };
  if (no !== null && beforeReply.has(only.stage as LeadState)) return { stage: 'closed', closedBy: no };
  return { stage: furtherStage(kept.stage as LeadState, other.stage as LeadState), closedBy: null };
}

/** How far a lead has come. Closed is no distance: whichever of two records is open says where it stands. */
export function furtherStage(one: LeadState, other: LeadState): LeadState {
  if (one === 'closed') return other;
  if (other === 'closed') return one;
  const order = leadStateSchema.options;
  return order.indexOf(other) > order.indexOf(one) ? other : one;
}
