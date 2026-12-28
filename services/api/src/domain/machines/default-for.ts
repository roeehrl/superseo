/**
 * `answer_by` and `default_action` of a record that is proposed or asked: the columns that its handler
 * writes with it. Chapter 21 section 26. The wait is the organization's setting of that moment.
 *
 *   await call.trx.insertInto('plan_items').values({ ...item, ...(await waits.planItem(call, item)) })
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import {
  type CampaignFacts,
  type DecisionConditions,
  decisionConditions,
  type PlanItemFacts,
  type RevisionFacts,
} from './conditions.ts';
import { inOrgOf } from './in-org.ts';

export interface Waits<Action extends string> {
  readonly answer_by: Date;
  readonly default_action: Action | 'wait';
}

export interface OpenQuestionWaits {
  readonly asked_at: string;
  readonly answer_by: string;
  readonly default_action: 'write_without';
  readonly defaulted_at: null;
}

/** When a record that is asked now is decided, by the wait that the organization set. */
export async function answerBy(call: Pick<PortCall<Trx>, 'trx' | 'clock' | 'orgId'>): Promise<Date> {
  if (call.orgId === null) throw new Error('A decision waits in an organization');
  const settings = await call.trx
    .selectFrom('org_settings')
    .select('default_wait_hours')
    .where('org_id', '=', call.orgId)
    .executeTakeFirstOrThrow();
  return new Date(call.clock.now().getTime() + settings.default_wait_hours * 3_600_000);
}

export function createWaits(conditions: DecisionConditions = decisionConditions) {
  const waits = async <Action extends string>(
    call: PortCall<Trx>,
    action: Action,
    holds: boolean,
  ): Promise<Waits<Action>> => ({
    answer_by: await answerBy(call),
    default_action: holds ? action : 'wait',
  });
  return {
    planItem: async (call: PortCall<Trx>, item: PlanItemFacts) =>
      waits(call, 'accept', await conditions.planItem(inOrgOf(call), item)),
    campaign: async (call: PortCall<Trx>, campaign: CampaignFacts) =>
      waits(call, 'accept', await conditions.campaign(inOrgOf(call), campaign)),
    /** An audience is decided by itself where no campaign that waits names it, and it costs nothing. */
    audience: async (call: PortCall<Trx>, audience: { readonly product_id: string }) =>
      waits(
        call,
        'accept',
        await conditions.campaign(inOrgOf(call), { ...audience, audience_id: null, venues: [] }),
      ),
    revision: async (call: PortCall<Trx>, revision: RevisionFacts) =>
      waits(call, 'accept', await conditions.revision(inOrgOf(call), revision)),
    /** A lesson of a person or of their coding agent is not the platform's own recommendation (16 §7.3). */
    lesson: async (call: PortCall<Trx>, lesson: { readonly rests_on_outside_text: boolean }) =>
      waits(
        call,
        'apply',
        !lesson.rests_on_outside_text && ['platform_agent', 'job'].includes(call.caller.kind),
      ),
    /** For a set that is already stored: it is compared with the version before it. */
    promptSet: async (
      call: PortCall<Trx>,
      set: {
        id: string;
        product_id: string;
        version: number;
        created_via_login_id: string | null;
        created_by_agent?: boolean;
      },
    ) => waits(call, 'release', await conditions.promptSet(inOrgOf(call), set)),
    /** The fields of one entry of `product_profile.questions`, which is JSON. */
    async question(call: PortCall<Trx>): Promise<OpenQuestionWaits> {
      return {
        asked_at: call.clock.now().toISOString(),
        answer_by: (await answerBy(call)).toISOString(),
        default_action: 'write_without',
        defaulted_at: null,
      };
    },
  };
}

export const waits = createWaits();
