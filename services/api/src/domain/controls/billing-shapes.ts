/**
 * What is held of the paid plan, and which plan follows from it (D47). NimerPay sells the plans, and SuperSEO keeps a
 * copy of the customer's state: `organizations.billing_state`. The plan follows from that copy, by the clock, and from
 * nothing else. Beside it are what an owner approved, `organizations.billing_change`, and what is sold, the setting
 * `billing.catalogue`.
 *
 * Pure, and it imports the contract alone: the notices of the provider, the operations and the jobs all read it.
 * Whoever writes one of the three parses it first, so that every moment is held in one way and two copies can be
 * compared.
 */
import {
  billingChangeStateSchema,
  currencySchema,
  planKeySchema,
  planPeriodSchema,
  planPriceSchema,
  priceAnswerSchema,
  soldPlanKeySchema,
  subscriptionStateSchema,
} from '@superseo/api-contract/ops/main/billing';
import { z } from 'zod';

/** The key of `platform_settings` with what is sold. */
export const billingCatalogueKey = 'billing.catalogue';

/** NimerPay writes a moment as `…+00:00` with six decimals. Held, each is UTC with three. */
const moment = z.iso.datetime({ offset: true }).transform((text) => new Date(text).toISOString());

/** The two systems of the payment provider. `sandbox`: test money. */
export const billingSystemSchema = z.enum(['sandbox', 'live']);
export type BillingSystem = z.output<typeof billingSystemSchema>;

const money = z.object({ amount_cents: z.int(), currency: currencySchema });

// ---------------------------------------------------------------------------------------- the customer's state

/** A plan that was given: by a subscription for as long as it lasts, or by hand in the provider's console. */
const planGrantSchema = z.object({
  id: z.string(),
  /** The key of the plan, out of the grant's own field. */
  plan: z.string().min(1),
  expires_at: moment.nullable(),
  issued_at: moment,
  source_kind: z.string().nullable(),
  source_id: z.string().nullable(),
  trial: z.boolean(),
});
export type PlanGrant = z.output<typeof planGrantSchema>;

const subscriptionSchema = z.object({
  id: z.string(),
  /** The item of the catalogue, which is the key of the plan. */
  item_key: z.string(),
  /** Null: a trial, which has no price and ends by itself. */
  per: planPeriodSchema.nullable(),
  state: subscriptionStateSchema,
  period_start: moment,
  period_end: moment,
  renews_at: moment.nullable(),
  /** Until when it gives access. This decides, and never `state`: an unpaid plan goes on for some weeks. */
  access_until: moment.nullable(),
  cancel_at_period_end: z.boolean(),
  resumes_at: moment.nullable(),
  ended_at: moment.nullable(),
  ended_reason: z.string().nullable(),
});

/** What only a reading has, and no event. `price` and `unpaid` are before a tax that is added. */
const moreSchema = z.object({
  /** The `version` of the state that it was read with. */
  of_version: z.int(),
  seller: z.string().nullable(),
  has_card: z.boolean(),
  price: money.extend({ tax: planPriceSchema.shape.tax }).nullable(),
  pending_change: z.object({ plan: z.string(), per: planPeriodSchema.nullable() }).nullable(),
  /** Of a period, with its tax. */
  price_change: money
    .extend({ effective_at: moment, needs_consent: z.boolean(), answer: priceAnswerSchema.nullable() })
    .nullable(),
  /** Only while the subscription is `past_due`: a bill is open before each ordinary charge too. */
  unpaid: money
    .extend({
      next_try_at: moment.nullable(),
      access_ends_at: moment.nullable(),
      is_being_tried: z.boolean(),
    })
    .nullable(),
  read_at: moment,
});

/** `organizations.billing_state`. Null there: the organization never was a customer. */
export const billingStateSchema = z.object({
  environment: billingSystemSchema,
  customer_id: z.string().min(1),
  /** The provider raises it with each change. A lower one is older. */
  version: z.int(),
  /** The provider deleted this customer. The copy stays, so that an older state that comes late is known as one. */
  deleted: z.boolean(),
  /** `heldPlan` of this copy when it was kept. `app.assign_plan` lets the main role onto this plan and no other. */
  gives: z.string().min(1).nullable(),
  /**
   * The plan that the organization was put on because of the provider. It differs from `gives` while a plan is paid for
   * that nobody saved, and it stays when another customer or the other system takes the place of this one.
   */
  applied: z.string().min(1).nullable(),
  access_until: moment.nullable(),
  subscription: subscriptionSchema.nullable(),
  /** Those that give a plan, the newest first. */
  grants: z.array(planGrantSchema),
  kept_at: moment,
  /** Null: no reading was kept for this customer yet. */
  more: moreSchema.nullable(),
});
export type BillingState = z.output<typeof billingStateSchema>;

/** The plan that somebody pays for, and that the platform gave for it. */
export const isPaid = (state: BillingState | null): state is BillingState & { applied: string } =>
  state !== null && state.applied !== null;

/** A grant as the provider answers it. */
interface GivenGrant {
  readonly id: string;
  readonly kind: string;
  readonly details: Readonly<Record<string, unknown>>;
  readonly expires_at: string | null;
  readonly issued_at: string;
  readonly source: Readonly<Record<string, unknown>>;
  readonly trial?: boolean | undefined;
}

const textOr = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** Of all that a customer was given, what gives a plan, in the order in which it came. */
export function planGrantsOf(grants: readonly GivenGrant[]): PlanGrant[] {
  return grants.flatMap(({ id, kind, details, expires_at, issued_at, source, trial }) => {
    if (kind !== 'plan' || typeof details.plan !== 'string' || details.plan === '') return [];
    const source_kind = textOr(source.kind);
    const source_id = textOr(source.id);
    return [
      planGrantSchema.parse({
        id,
        plan: details.plan,
        expires_at,
        issued_at,
        source_kind,
        source_id,
        trial: trial ?? false,
      }),
    ];
  });
}

/**
 * The plan that holds at `now`. A grant of a subscription has no end of its own, so it is over with the access of that
 * subscription: the provider takes it back some minutes later. While a plan changes there can be two. Then that of the
 * subscription wins, and else the newest. Null: none.
 */
export function heldPlan(
  state: {
    readonly subscription: { readonly id: string; readonly access_until: string | null } | null;
    /** The newest first, as the provider gives them. */
    readonly grants: readonly Pick<PlanGrant, 'plan' | 'expires_at' | 'source_kind' | 'source_id'>[];
  },
  now: Date,
): string | null {
  const { subscription } = state;
  const isPast = (at: string | null): boolean => at !== null && Date.parse(at) <= now.getTime();
  const isOfSubscription = (grant: {
    readonly source_kind: string | null;
    readonly source_id: string | null;
  }) => subscription !== null && grant.source_kind === 'subscription' && grant.source_id === subscription.id;
  const holding = state.grants.filter(
    (grant) =>
      !isPast(grant.expires_at) && !(isOfSubscription(grant) && isPast(subscription?.access_until ?? null)),
  );
  return (holding.find(isOfSubscription) ?? holding[0])?.plan ?? null;
}

// --------------------------------------------------------------------------------- what an owner approved and waits

/** `organizations.billing_change`. Null there: nothing waits, and nothing was refused. */
export const billingChangeSchema = z
  .object({
    approval_id: z.uuid(),
    /** `pay`: the owner pays for it on the provider's page. `resume` and `end`: `billing.apply` asks for it. */
    does: z.enum(['pay', 'resume', 'end']),
    /** Which provider system this approval was created under (`sandbox` or `live`). */
    environment: billingSystemSchema.optional(),
    /** The plan as it was approved. Null: the paid plan ends. */
    to: z.object({ key: planKeySchema, name: z.string(), per: planPeriodSchema }).nullable(),
    /** An agent asked for it. The provider has to be told that one talked with the buyer. */
    by_agent: z.boolean(),
    state: billingChangeStateSchema,
    at: moment,
    /**
     * Which key the write at the provider has. The provider keeps the outcome of a key for ever, so one that broke off
     * there needs another.
     */
    key_number: z.int().min(1),
    /** Why it was refused, or what came of the last try to pay, in our words. */
    note: z.string().nullable(),
  })
  .refine(({ does, to }) => (does === 'end') === (to === null), {
    error: 'An end has no plan, and everything else has one',
  })
  .refine(({ does, state }) => state === 'refused' || (state === 'to_pay') === (does === 'pay'), {
    // No job carries out a purchase, so one that was `waiting` would refuse every other change for ever.
    error: 'A plan that is bought waits for a payment, and everything else for the provider',
  });
export type BillingChange = z.output<typeof billingChangeSchema>;

// -------------------------------------------------------------------------------------------------- what is sold

const soldPlanSchema = z.object({
  /** The key of the item, which is that of `plan.save`. */
  key: soldPlanKeySchema,
  names: z.record(z.string(), z.string()),
  /** Taken off sale. Whoever has it keeps it. */
  archived: z.boolean(),
  /** The plan that its grant gives. Anything but its own key is a fault of the file that is sent there. */
  gives: z.string().nullable(),
  /** Those that are sold now, one for each seller and period. */
  prices: z.array(planPriceSchema.extend({ id: z.string().min(1), seller: z.string().min(1) })),
});
export type SoldPlan = z.output<typeof soldPlanSchema>;

/** The setting `billing.catalogue`. Without it nothing was ever sold. */
export const billingCatalogueSchema = z.object({
  /** The system of the platform's key, and so the one that is in use: every call names it. */
  environment: billingSystemSchema,
  /** Which product of the provider the platform's key is of. A key of another one knows none of our customers. */
  product: z.string().min(1),
  version: z.int(),
  read_at: moment,
  /** Where anybody cancels a purchase without signing in. */
  cancel_url: z.url({ protocol: /^https$/ }).refine(
    (value) => {
      const parsed = new URL(value);
      return parsed.username === '' && parsed.password === '';
    },
    { error: 'cancel_url must not contain userinfo' },
  ),
  plans: z.array(soldPlanSchema),
});
export type BillingCatalogue = z.output<typeof billingCatalogueSchema>;

/**
 * The copy that is of a customer in the system in use, or null for an organization that is no customer there. A copy of
 * the other system, or of a customer who was deleted, names nobody there: whoever bought with test money begins anew
 * once the platform sells for real. So the system that is asked is always `environment` of the catalogue, and this says
 * whether there is somebody to ask for.
 */
export const customerIn = (
  catalogue: Pick<BillingCatalogue, 'environment'> | null,
  state: BillingState | null,
): BillingState | null =>
  catalogue === null || state === null || state.deleted || state.environment !== catalogue.environment
    ? null
    : state;
