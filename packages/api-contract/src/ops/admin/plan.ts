/** `plan` of the admin registry: Plans and their limits */
import { z } from 'zod';
import { planLimitSchema, planLimits } from '../../manifest/access.ts';
import { observabilityLevelSchema } from '../../manifest/guardrails.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { typedReasonSchema } from '../fields.ts';
import { limitUseSchema, offeredPlanSchema, planKeySchema, planPriceSchema } from '../main/billing.ts';

/** One plan, with who is on it. */
export const planSchema = offeredPlanSchema.extend({
  /** Whether an owner may ask to change to it. */
  is_offered: z.boolean(),
  /** The price's id at the payment provider. */
  payment_ref: z.string().nullable(),
  /** The ceiling a new organization on this plan starts with (16 section 13). */
  starting_level: observabilityLevelSchema,
  /** Those on it, among the organizations that the caller may see. */
  organizations: z.int(),
  changed_by: z.string().nullable(),
  /** Null: it was never saved, and has no limits. */
  changed_at: timestampSchema.nullable(),
});

/** One limit of one organization, as the platform sees it. */
export const customerLimitSchema = limitUseSchema.extend({
  /** Who gave the organization its own limit, when and why. Null: it has its plan's. */
  own: z
    .strictObject({ set_by: z.string().nullable(), set_at: timestampSchema, reason: z.string() })
    .nullable(),
});

/** The plan of one organization, with every limit and what is used of it. */
export const customerPlanSchema = z.strictObject({
  org_id: idSchema,
  org_name: z.string(),
  plan: z.strictObject({ key: planKeySchema, name: z.string(), price: planPriceSchema.nullable() }),
  limits: z.array(customerLimitSchema),
});

const showOrg = { result: { screen: 'AdminCustomers', params: { org: 'input.org_id' } } } as const;
const limitValue = z.int().min(0).max(Number.MAX_SAFE_INTEGER).nullable();

export default adminContracts('plan', {
  'plan.list': operation({
    input: z.strictObject({}),
    output: z.strictObject({ plans: z.array(planSchema) }),
    show: { result: { screen: 'AdminCustomers' } },
  }),
  'plan.save': operation({
    /** The whole plan. Saving a key that exists replaces what the plan was. */
    input: z.strictObject({
      key: planKeySchema,
      name: z.string().trim().min(1).max(60),
      /** Every limit, in its unit: a count, millionths of a dollar or bytes. Null: no limit. */
      limits: z.strictObject(
        Object.fromEntries(planLimits.map(({ key }) => [key, limitValue])) as {
          [Key in (typeof planLimits)[number]['key']]: typeof limitValue;
        },
      ),
      price: planPriceSchema.nullable(),
      is_offered: z.boolean().default(false),
      payment_ref: z.string().trim().min(1).max(200).nullable().default(null),
    }),
    output: planSchema,
    show: { result: { screen: 'AdminCustomers' } },
  }),
  'plan.assign': operation({
    /** The plan it is on already gives it that plan's limits as they are now. */
    input: z.strictObject({ org_id: idSchema, plan: planKeySchema, reason: typedReasonSchema }),
    output: customerPlanSchema,
    show: showOrg,
  }),
  'plan.limit_set': operation({
    input: z.strictObject({
      org_id: idSchema,
      key: planLimitSchema,
      /** In the unit of the limit. Null: no limit. `plan`: its own limit goes, and the plan's holds again. */
      value: z.union([limitValue, z.literal('plan')]),
      reason: typedReasonSchema,
    }),
    output: z.strictObject({ org_id: idSchema, org_name: z.string(), limit: customerLimitSchema }),
    show: showOrg,
  }),
});
