/** `billing` of the main registry: The plan and its invoices. Invoices stay at the payment provider. */
import { z } from 'zod';
import { planLimitSchema } from '../../manifest/access.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { pageFields, pageOf } from '../fields.ts';
import { shownOnce } from '../tags.ts';

/** `organizations.plan`. */
export const planKeySchema = z
  .string()
  .max(40)
  .regex(/^[a-z][a-z0-9_]*$/, { error: 'Small letters, digits and underscores, such as "team"' });

/** ISO 4217, in capitals. */
export const currencySchema = z.string().regex(/^[A-Z]{3}$/, { error: 'Three capitals, such as "USD"' });

/** What a plan costs. A plan without one, such as Internal, has no invoice. */
export const planPriceSchema = z.strictObject({
  amount_cents: z.int().min(1),
  currency: currencySchema,
  per: z.enum(['month', 'year']),
});

/** One limit as a plan sets it. The value is in the unit of the limit. Null: no limit. */
export const planLimitValueSchema = z.strictObject({
  key: planLimitSchema,
  name: z.string(),
  counts: z.string(),
  unit: z.enum(['count', 'micros', 'bytes']),
  value: z.int().nullable(),
});

/** One limit of one organization, with the use against it now. */
export const limitUseSchema = planLimitValueSchema.extend({
  /** What the plan gives. It differs from `value` where the organization was given its own. */
  plan_value: z.int().nullable(),
  set_by: z.enum(['plan', 'own']),
  used: z.int(),
  /** `reached`: one more is refused. `over`: the limit was lowered under what is there already. */
  state: z.enum(['open', 'reached', 'over']),
});

export const offeredPlanSchema = z.strictObject({
  key: planKeySchema,
  name: z.string(),
  price: planPriceSchema.nullable(),
  limits: z.array(planLimitValueSchema),
});

export const nextInvoiceSchema = z.strictObject({
  /** The day on which it is made. */
  on: dateSchema,
  amount_cents: z.int(),
  currency: currencySchema,
});

export const invoiceSchema = z.strictObject({
  /** The payment provider's own id. */
  id: z.string(),
  number: z.string().nullable(),
  state: z.enum(['draft', 'open', 'paid', 'void', 'uncollectible']),
  issued_on: dateSchema,
  due_on: dateSchema.nullable(),
  paid_on: dateSchema.nullable(),
  period_from: dateSchema.nullable(),
  period_to: dateSchema.nullable(),
  amount_cents: z.int(),
  currency: currencySchema,
  /** The file, at the payment provider: a person follows it, so it is a page of the web. Null: it has none yet. */
  file_url: z.url({ protocol: /^https$/ }).nullable(),
});

/** A plan as a request names it, with its price. */
const namedPlanSchema = z.strictObject({
  key: planKeySchema,
  name: z.string(),
  price: planPriceSchema.nullable(),
});

/** What the owner approves: the plan, the price and every limit, before and after. */
export const planChangeSchema = z.strictObject({
  changes: z.literal('plan'),
  org_id: idSchema,
  organization: z.string(),
  before: namedPlanSchema,
  after: namedPlanSchema,
  /** The limits in force. One that the organization was given of its own stays as it is. */
  limits: z.array(
    z.strictObject({
      key: planLimitSchema,
      name: z.string(),
      unit: z.enum(['count', 'micros', 'bytes']),
      before: z.int().nullable(),
      after: z.int().nullable(),
    }),
  ),
  what: z.string(),
});

/** What the owner approves: the plan and the price that end, and when. After it there is no price. */
export const planEndSchema = z.strictObject({
  changes: z.literal('end'),
  org_id: idSchema,
  organization: z.string(),
  before: namedPlanSchema,
  after: z.null(),
  /** The last day that is paid for. Null: the payment provider names none. */
  ends_on: dateSchema.nullable(),
  what: z.string(),
});

/** Of `organizations.billing_change`. */
const billingChangeStateSchema = z.enum(['waiting', 'refused']);

const requestNote = z.string().trim().min(1).max(1000).optional();

export default mainContracts('billing', {
  'billing.get': operation({
    input: z.strictObject({}),
    output: z.strictObject({
      plan: z.strictObject({
        key: planKeySchema,
        name: z.string(),
        /** What it was when the plan was assigned: a plan that is saved again changes nothing here. */
        price: planPriceSchema.nullable(),
        /** The last day of a paid plan that was cancelled. */
        ends_on: dateSchema.nullable(),
        /** The owner may ask for this same plan: nobody pays for it yet, or it ends and may go on. */
        may_start: z.boolean(),
      }),
      /** What the owner approved and the payment provider has not carried out. */
      change: z
        .strictObject({
          changes: z.enum(['plan', 'end']),
          /** Null: the paid plan ends. */
          to: namedPlanSchema.nullable(),
          /** `refused`: nothing changed, and `note` says why. The owner may ask again. */
          state: billingChangeStateSchema,
          at: timestampSchema,
          note: z.string().nullable(),
        })
        .nullable(),
      limits: z.array(limitUseSchema),
      /** Plans that the owner may ask to change to, without the one it is on. */
      other_plans: z.array(offeredPlanSchema),
      payment: z.strictObject({
        /**
         * `none`: the organization is no customer of the payment provider, because it never paid.
         * `not_reachable`: the provider gave no answer now, so what comes from it is null.
         */
        state: z.enum(['none', 'connected', 'not_reachable']),
        next_invoice: nextInvoiceSchema.nullable(),
        period_ends_on: dateSchema.nullable(),
        /** True: the paid plan ends with the period. */
        ends_with_period: z.boolean().nullable(),
        /** True: there is no card yet. The owner types it on the page of `billing.portal_open`. */
        needs_card: z.boolean().nullable(),
      }),
      read_at: timestampSchema,
    }),
    show: { result: { screen: 'Settings', params: { section: 'billing' } } },
  }),
  'billing.invoice_list': operation({
    input: z.strictObject({ ...pageFields }),
    /** The newest first. The cursor is the payment provider's. */
    output: pageOf(invoiceSchema),
    show: { result: { screen: 'Settings', params: { section: 'billing' } } },
  }),
  'billing.portal_open': operation({
    input: z.strictObject({}),
    output: z.strictObject({
      /** Whoever has it is on the page, so it works for minutes: open it at once and keep it nowhere. */
      url: shownOnce(z.url()),
      expires_at: timestampSchema,
    }),
    show: { result: { screen: 'Settings', params: { section: 'billing' } } },
  }),
  'billing.plan_change': operation({
    input: z.strictObject({
      /** The key of one of `other_plans` of `billing.get`, or of its own plan where `may_start` is true. */
      plan: planKeySchema,
      note: requestNote,
    }),
    /** Approved, and on its way to the payment provider. `change` of `billing.get` says how it goes. */
    output: z.strictObject({ ...planChangeSchema.shape, state: z.literal('waiting') }),
    show: { result: { screen: 'Settings', params: { section: 'billing' } } },
  }),
  'billing.cancel': operation({
    input: z.strictObject({ note: requestNote }),
    /** Approved, and on its way to the payment provider. Then `plan.ends_on` of `billing.get` has the day. */
    output: z.strictObject({ ...planEndSchema.shape, state: z.literal('waiting') }),
    show: { result: { screen: 'Settings', params: { section: 'billing' } } },
  }),
});
