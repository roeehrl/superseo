/**
 * `billing` of the main registry: The plan and its invoices. NimerPay sells the plans (D47), on its own page and to
 * the owner in person: nothing here starts a paid plan or changes one. Invoices stay there. What `billing.get`
 * answers is our copy of the customer's state, `organizations.billing_state`, so it asks nobody.
 */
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

/**
 * The key of a plan as the payment provider sells it, for answers alone. It takes keys there that no plan here can
 * have, such as "team-2", and one of those may not make a whole answer fail.
 */
export const soldPlanKeySchema = z.string().min(1);

/** ISO 4217, in capitals. */
export const currencySchema = z.string().regex(/^[A-Z]{3}$/, { error: 'Three capitals, such as "USD"' });

/** How often a paid plan is charged. */
export const planPeriodSchema = z.enum(['month', 'year']);

/** What a plan costs with one seller. */
export const planPriceSchema = z.strictObject({
  /** The payment provider sells a plan for 0 too. */
  amount_cents: z.int().min(0),
  currency: currencySchema,
  per: planPeriodSchema,
  /** `added`: a tax comes on top of the amount. Null: the seller does not say. */
  tax: z.enum(['included', 'added']).nullable(),
});

/**
 * Whether a tax is in the sum beside it. False: it comes on top. Null: it is not known, and may come on top. A sum is
 * worded by this field alone.
 */
const taxIncludedSchema = z.boolean().nullable();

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

/** None: the plan has no price, as Internal. The country that is chosen on the payment page decides between more. */
const pricesSchema = z.array(planPriceSchema);

export const offeredPlanSchema = z.strictObject({
  key: planKeySchema,
  name: z.string(),
  prices: pricesSchema,
  limits: z.array(planLimitValueSchema),
});

export const nextInvoiceSchema = z.strictObject({
  /** The day on which it is made. */
  on: dateSchema,
  amount_cents: z.int(),
  currency: currencySchema,
  tax_included: taxIncludedSchema,
});

/** One payment, or a bill of a period that is not paid. Its document is on the page of `billing.portal_open`. */
export const invoiceSchema = z.strictObject({
  /** The payment provider's own id, of the payment or of the bill. */
  id: z.string(),
  /** Of the document. Null: none was made yet, or none is made because nothing was paid. */
  number: z.string().nullable(),
  state: z.enum(['open', 'paid', 'partly_refunded', 'refunded', 'uncollectible']),
  made_at: timestampSchema,
  paid_at: timestampSchema.nullable(),
  period_from: dateSchema.nullable(),
  period_to: dateSchema.nullable(),
  amount_cents: z.int(),
  tax_included: taxIncludedSchema,
  /** What was given back of it. A refund that the bank sent back is none. */
  refunded_cents: z.int().min(0),
  currency: currencySchema,
});

/** A plan as a request names it, with what it costs. */
export const namedPlanSchema = z.strictObject({
  key: planKeySchema,
  name: z.string(),
  /** Null: nothing is charged for it. */
  per: planPeriodSchema.nullable(),
  /** One where the seller is known, and one for each seller where it is not. */
  prices: pricesSchema,
});

/** What the owner approves: the plan, the price and every limit, before and after. */
export const planChangeSchema = z.strictObject({
  changes: z.literal('plan'),
  /**
   * `pay`: after the yes the owner pays for it on the payment provider's page, and has it then. `resume`: the plan was
   * cancelled and goes on, with no page and no charge.
   */
  does: z.enum(['pay', 'resume']),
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
  /** The last day that is paid for. Null: it ends at once. */
  ends_on: dateSchema.nullable(),
  /** The last bill is not paid, so nothing is paid for that could run to its end. */
  at_once: z.boolean(),
  what: z.string(),
});

/**
 * Of `organizations.billing_change`. `to_pay`: approved, and the owner has to pay for it on the page of
 * `billing.portal_open`. `waiting`: approved, and on its way to the payment provider.
 */
export const billingChangeStateSchema = z.enum(['to_pay', 'waiting', 'refused']);

/** The words of the payment provider for how a paid plan stands. It says nothing about access: `access_ends_on` does. */
export const subscriptionStateSchema = z.enum([
  'trialing',
  'active',
  'past_due',
  'paused',
  'canceled',
  'ended',
]);

/** What a customer said to a higher price. Without a yes the old one stays. */
export const priceAnswerSchema = z.enum(['agreed', 'declined', 'no_answer']);

const requestNote = z.string().trim().min(1).max(1000).optional();

export default mainContracts('billing', {
  'billing.get': operation({
    input: z.strictObject({}),
    output: z.strictObject({
      plan: namedPlanSchema.extend({
        /** The last day of a paid plan that was cancelled. */
        ends_on: dateSchema.nullable(),
        /** The owner may ask for this same plan: nobody pays for it yet, or it ends and may go on. */
        may_start: z.boolean(),
      }),
      /** What the owner approved and has not happened yet. */
      change: z
        .strictObject({
          changes: z.enum(['plan', 'end']),
          /** Null: the paid plan ends. */
          to: namedPlanSchema.nullable(),
          /** `refused`: nothing changed, and `note` says why. The owner may ask again. */
          state: billingChangeStateSchema,
          at: timestampSchema,
          /** Of `to_pay`: until when it can be paid for. After that the owner asks again. */
          until: timestampSchema.nullable(),
          /** Why it was refused, or what came of the last try to pay. */
          note: z.string().nullable(),
        })
        .nullable(),
      limits: z.array(limitUseSchema),
      /** Plans that the owner may ask to change to, without the one it is on. */
      other_plans: z.array(offeredPlanSchema),
      /** Paid for and not given yet, because the platform has not saved it. Until then it keeps `plan`. */
      plan_waits: z.strictObject({ key: soldPlanKeySchema, name: z.string() }).nullable(),
      payment: z.strictObject({
        /** `none`: the organization has no paid plan and never had one, or is no customer any more. */
        state: z.enum(['none', ...subscriptionStateSchema.options]),
        /** Test money: it was bought in the payment provider's sandbox. */
        is_test: z.boolean(),
        next_invoice: nextInvoiceSchema.nullable(),
        period_ends_on: dateSchema.nullable(),
        /** True: the paid plan ends with the period. Null: none runs. */
        ends_with_period: z.boolean().nullable(),
        /** Until when the plan holds as it is paid for now. It decides, whatever `state` says. */
        access_ends_on: dateSchema.nullable(),
        /** True: a card is missing, or the one that is there was refused. */
        needs_card: z.boolean().nullable(),
        /** The bill of a period that a try to charge has failed for. */
        unpaid: z
          .strictObject({
            amount_cents: z.int(),
            currency: currencySchema,
            tax_included: taxIncludedSchema,
            /** Null: no other try follows. */
            next_try_on: dateSchema.nullable(),
            /** The card is being charged now, and nobody knows yet how it ends. */
            is_being_tried: z.boolean(),
          })
          .nullable(),
        /** The smaller plan that begins with the next period. */
        pending_change: z
          .strictObject({
            key: soldPlanKeySchema,
            name: z.string(),
            per: planPeriodSchema,
            on: dateSchema,
          })
          .nullable(),
        /** A higher price that the customer was told of. */
        price_change: z
          .strictObject({
            amount_cents: z.int(),
            currency: currencySchema,
            tax_included: taxIncludedSchema,
            /** The first renewal that can cost more. */
            on: dateSchema,
            /** It holds only when the owner agrees, on the page of `billing.portal_open` with the part `plan`. */
            needs_consent: z.boolean(),
            /** Null: none was given yet, or none is needed. */
            answer: priceAnswerSchema.nullable(),
          })
          .nullable(),
      }),
      /** Where anybody cancels a purchase without signing in. Null: nothing is sold yet. */
      cancel_url: z.url({ protocol: /^https$/ }).nullable(),
      /** When the copy was kept. Now, where there is none. */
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
    input: z.strictObject({
      /**
       * The part of the customer's own page. Left out: the page to pay on, where an approved change is `to_pay`, and
       * else the first page of the customer's own.
       */
      part: z.enum(['plan', 'cards', 'details', 'documents', 'withdraw']).optional(),
    }),
    output: z.strictObject({
      /**
       * Whoever has it is on the page, so open it at once and keep it nowhere. An agent gets the address of the
       * settings, where the owner presses the button: it may not be on the page itself.
       */
      url: shownOnce(z.url()),
      /** Null: the address of the settings does not end. */
      expires_at: timestampSchema.nullable(),
      /** `checkout`: the page to pay on. `account`: the customer's own page. `settings`: ours, for an agent. */
      opens: z.enum(['checkout', 'account', 'settings']),
    }),
    show: { result: { screen: 'Settings', params: { section: 'billing' } } },
  }),
  'billing.plan_change': operation({
    input: z.strictObject({
      /** The key of one of `other_plans` of `billing.get`, or of its own plan where `may_start` is true. */
      plan: planKeySchema,
      /** Left out: the only one that the plan is sold for. */
      per: planPeriodSchema.optional(),
      note: requestNote,
    }),
    /**
     * Approved. `to_pay`: nothing changed yet, and the owner pays for it through `billing.portal_open`. `waiting`: the
     * plan goes on, and the payment provider is being told. `change` of `billing.get` says how it goes.
     */
    output: z.strictObject({
      ...planChangeSchema.shape,
      state: billingChangeStateSchema.extract(['to_pay', 'waiting']),
    }),
    show: { result: { screen: 'Settings', params: { section: 'billing' } } },
  }),
  'billing.cancel': operation({
    input: z.strictObject({ note: requestNote }),
    /** Approved, and on its way to the payment provider. Then `plan.ends_on` of `billing.get` has the day. */
    output: z.strictObject({ ...planEndSchema.shape, state: z.literal('waiting') }),
    show: { result: { screen: 'Settings', params: { section: 'billing' } } },
  }),
});
