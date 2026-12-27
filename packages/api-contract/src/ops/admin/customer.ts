/** `customer` of the admin registry: The organizations, as the platform sees them: no content */
import { z } from 'zod';
import { loginLevelSchema, mainRoleSchema } from '../../manifest/access.ts';
import { agentTypeSchema } from '../../manifest/agents.ts';
import { observabilityLevelSchema } from '../../manifest/guardrails.ts';
import { productStateSchema } from '../../manifest/machines/product.ts';
import { standingApprovalStateSchema, standingTrips } from '../../manifest/machines/standing_approval.ts';
import { standingKindSchema } from '../../manifest/standing-kinds.ts';
import { idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { planKeySchema } from '../main/billing.ts';
import { emailAddressSchema } from '../main/member.ts';
import { organizationDeletionSchema } from '../main/org.ts';
import { productTypeSchema } from '../main/product.ts';
import { languageSchema } from '../main/task.ts';
import { outboundCountsSchema, platformStopStateSchema } from './abuse.ts';
import { ceilingSchema } from './level.ts';
import { customerPlanSchema } from './plan.ts';
import { switchStateSchema } from './switch.ts';

const count = z.int().min(0);

/** `suspended`: the switch abuse.suspend is on for it. */
export const customerStateSchema = z.enum(['active', 'suspended']);

/** What is counted for the health of an organization. Each is a number, and leads to a screen. */
export const customerSignSchema = z.enum([
  'suspended',
  'sending_stopped',
  'abuse_flags',
  'mailboxes_paused_themselves',
  'connections_failing',
  'runners_offline',
  'standing_approvals_paused',
]);

/** Health as counts. `look`: at least one sign is there. */
export const customerHealthSchema = z.strictObject({
  state: z.enum(['ok', 'look']),
  signs: z.array(z.strictObject({ sign: customerSignSchema, count: count.min(1) })),
});

export const customerPersonSchema = z.strictObject({
  membership_id: idSchema,
  name: z.string(),
  role: mainRoleSchema,
});

/** One organization in the list. Chapter 18b section 5.2. */
export const customerSchema = z.strictObject({
  id: idSchema,
  name: z.string(),
  state: customerStateSchema,
  plan: z.strictObject({ key: planKeySchema, name: z.string() }),
  created_at: timestampSchema,
  people: z.strictObject({
    count,
    /** The first ones, by role and then by when they joined. */
    first: z.array(customerPersonSchema),
  }),
  products: z.strictObject({ count, limit: count.nullable() }),
  model_spend_today: z.strictObject({
    spent_micros: microsSchema,
    /** The organization's own budget of a day. Null: it set none. */
    budget_micros: microsSchema.nullable(),
    /** What its plan allows in a day. Null: no limit. */
    limit_micros: microsSchema.nullable(),
  }),
  ceiling: observabilityLevelSchema,
  runners: z.strictObject({ enrolled: count, online: count }),
  health: customerHealthSchema,
  runs_alone_until: timestampSchema.nullable(),
  /** Requests of the admin registry that name it and wait for the platform owner. */
  requests_waiting: count,
});

/** The platform's own note about an organization. No route of the main app returns one. */
export const customerNoteSchema = z.strictObject({
  id: idSchema,
  org_id: idSchema,
  note: z.string(),
  by: z.string(),
  at: timestampSchema,
});

/** Dates and counts: never a scope's words, an example draft or what left (28 section 2). */
const runningAloneSchema = z.strictObject({
  until: timestampSchema.nullable(),
  first_stop_at: timestampSchema.nullable(),
  /** How many days are counted below. */
  days: count,
  standing_approvals: z.strictObject({
    by_state: z.array(z.strictObject({ state: standingApprovalStateSchema, count })),
    /** Of those that are active or paused. */
    by_kind: z.array(z.strictObject({ kind: standingKindSchema, active: count, paused: count })),
    paused_themselves: z.array(
      z.strictObject({ trip: z.enum(standingTrips.map(({ key }) => key)), count: count.min(1) }),
    ),
  }),
  released_standing: count,
  held_for_person: count,
  decided_by_default: count,
  /** Always shown beside it (15 section 7.9): how many of the decisions taken by default were taken back. */
  decided_by_default_undone: count,
});

export const customerDetailSchema = customerSchema.extend({
  time_zone: z.string(),
  suspended: platformStopStateSchema.nullable(),
  sending_stopped: platformStopStateSchema.nullable(),
  /** Every member who is active, in the order of the list. */
  members: z.array(customerPersonSchema),
  invitations_open: count,
  product_list: z.array(
    z.strictObject({
      id: idSchema,
      name: z.string(),
      type: productTypeSchema.nullable(),
      state: productStateSchema,
      is_paused: z.boolean(),
    }),
  ),
  agents: z.strictObject({
    by_type: z.array(z.strictObject({ type: agentTypeSchema, count, paused: count })),
    logins: z.array(z.strictObject({ level: loginLevelSchema, count })),
    runs_today: count,
    /** Approval requests that wait for a person of the organization. */
    items_waiting: count,
  }),
  sent: z.strictObject({
    days: count,
    counts: outboundCountsSchema,
    mailboxes: count,
    mailboxes_paused_themselves: count,
  }),
  /** Numbers of what the platform cannot open (24 section 3). */
  behind_walls: z.strictObject({
    mail_threads: count,
    mail_messages: count,
    repositories: count,
    chats: count,
    chat_messages: count,
    browser_profiles: count,
    browser_profiles_signed_out: count,
    recordings: count,
    vault_entries: count,
  }),
  running_alone: runningAloneSchema,
  /** The plan with every limit and its use now. */
  limits: customerPlanSchema,
  /** Since when it has this plan. */
  plan_since: timestampSchema,
  /** Whether it has or had a paid plan at the payment provider. One that only looked at the payment page has none. */
  billing_connected: z.boolean(),
  level: ceilingSchema,
  /** Each switch as it holds for this organization: its own row where it has one, and that for everyone. */
  switches: z.array(switchStateSchema),
  /** The newest first, 50 at the most. */
  notes: z.array(customerNoteSchema),
  notes_count: count,
});

const showOrg = { result: { screen: 'AdminCustomers', params: { org: 'input.org_id' } } } as const;

export default adminContracts('customer', {
  'customer.list': operation({
    input: z.strictObject({
      ...pageFields,
      plan: planKeySchema.optional(),
      state: customerStateSchema.optional(),
    }),
    output: pageOf(customerSchema).extend({
      /** Of all that the caller may see, whatever the filter. */
      totals: z.strictObject({
        organizations: count,
        suspended: count,
        /** Open invitations of `customer.invite`: the first owner has not come yet. */
        owner_invitations: count,
      }),
      read_at: timestampSchema,
    }),
    show: { result: { screen: 'AdminCustomers', params: { plan: 'input.plan', state: 'input.state' } } },
  }),
  'customer.get': operation({
    input: z.strictObject({ org_id: idSchema }),
    output: customerDetailSchema,
    show: showOrg,
  }),
  'customer.note_add': operation({
    input: z.strictObject({ org_id: idSchema, note: z.string().trim().min(1).max(4000) }),
    output: customerNoteSchema,
    show: showOrg,
  }),
  'customer.invite': operation({
    input: z
      .strictObject({
        /** The first owner. The mail goes to this address, and only a sign-in with it takes the place. */
        email: emailAddressSchema,
        /** Of the new organization. Left out only with `org_id`. */
        name: z.string().trim().min(1).max(120).optional(),
        /** Left out: UTC. The owner changes it in the settings. */
        time_zone: z.string().max(100).optional(),
        default_language: languageSchema.optional(),
        /** Left out: Internal. */
        plan: planKeySchema.optional(),
        /**
         * An organization that was made this way and whose first owner never came: invites again, to the same
         * address or to another one. The links that were sent before stop working.
         */
        org_id: idSchema.optional(),
      })
      .refine((input) => (input.org_id === undefined) !== (input.name === undefined), {
        error: 'Give the name of a new organization, or the org_id of one whose first owner never came',
      })
      .refine(
        ({ org_id, time_zone, default_language, plan }) =>
          org_id === undefined ||
          (time_zone === undefined && default_language === undefined && plan === undefined),
        { error: 'With org_id give the address alone: the organization is there already' },
      ),
    output: z.strictObject({
      org_id: idSchema,
      name: z.string(),
      plan: planKeySchema,
      time_zone: z.string(),
      default_language: z.string(),
      invitation: z.strictObject({
        id: idSchema,
        email: z.string(),
        sent_at: timestampSchema,
        expires_at: timestampSchema,
      }),
    }),
    show: { result: { screen: 'AdminCustomers', params: { org: 'data.org_id' } } },
  }),
  'customer.delete': operation({
    input: z.strictObject({ org_id: idSchema, reason: typedReasonSchema }),
    /** The answer after the yes: the deletion is queued. */
    output: z.strictObject({ state: z.literal('deleting'), ...organizationDeletionSchema.shape }),
    show: showOrg,
  }),
});
