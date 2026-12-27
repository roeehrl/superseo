/**
 * NimerPay, the platform's own payment provider: what is sold, the paid plan of an organization, its invoices, and the
 * pages where its owner pays. Decision D47, chapter 20 section 3 (`billing`), chapter 27 section 19.
 *
 * NimerPay sells and SuperSEO listens: a plan is started or changed only by the customer, on NimerPay's page. From here
 * a plan can be ended with its period, that end can be taken back, the billing contact be kept right, and the customer
 * be deleted. What happens there is told by signed events: ./notices.ts.
 *
 * - The customer is the organization, by our own id: `ext:<organizations.id>`. No call makes one. The first page to pay
 *   on does.
 * - Every operation takes the `system` that it is about, `live` or `sandbox`, and answers the one that it asked as
 *   `environment`. `product` and `catalogue` ask that of the key.
 * - Every question goes through the client of NimerPay's SDK: ./client.ts.
 * - Money comes as `amount_cents`: whole cents or agorot. Whether its tax is in it is said at each sum.
 *
 * The key is the platform's, in `provider_apps` under `nimerpay`. No customer connects NimerPay, so there is no
 * connection either: the host reads and writes with `connection_id: null`.
 */
import { createHash } from 'node:crypto';
import type { NimerPay } from 'nimerpay-sdk/client';
import { DocumentIssued, PaymentSucceeded, RefundFailed, RefundSucceeded } from 'nimerpay-sdk/events';
import type { Environment } from 'nimerpay-sdk/keys';
import { z } from 'zod';
import {
  type CheckResult,
  type ConnectorContext,
  type Credential,
  defineConnector,
  type PlatformApp,
  read,
  write,
} from '../../core/adapter.ts';
import { ConnectorError, isConnectorError } from '../../core/errors.ts';
import { cursor } from '../../core/fields.ts';
import type { OutgoingRequest } from '../../core/http.ts';
import {
  ask,
  authorization,
  hostOf,
  hosts,
  isAllowedRedirectUrl,
  provider,
  readError,
  systemSchema,
} from './client.ts';
import { customerSchema, customerStateSchema, instant, intervalSchema, subscriptionStates } from './state.ts';

const reading = 'billing.read';
const changing = 'billing.write';

const id = z.string().min(1).max(200);
const organizationId = z.uuid();
const currency = z.string().regex(/^[A-Z]{3}$/);
const money = z.object({ amount_minor: z.int(), currency });
const pageFor = (credential: Credential) =>
  z.url({ protocol: /^https$/ }).refine((value) => isAllowedRedirectUrl(value, credential), {
    error: 'Unexpected NimerPay redirect origin or userinfo',
  });

/** Upper bound on pagination iterations while assembling invoices inside a database transaction. */
const maxEventPages = 25;

const byOurId = (organization: string): string => `ext:${organization}`;

/**
 * The key of a write, which is another one for each operation: NimerPay counts a key over all of them. It is the same at
 * every try. NimerPay keeps the answer to a key for ever, a refusal too, so a refusal whose cause is gone needs a new one.
 */
const step = (key: string, operation: string) => ({
  idempotency_key: createHash('sha256').update(`${operation}\n${key}`).digest('hex'),
});

// ------------------------------------------------------------------------------------------- what is sold

const productSchema = z.object({
  slug: z.string().min(1),
  name: z.string().min(1),
  default_locale: z.string(),
  locales: z.array(z.string()),
  customers_are: z.string(),
  cancel_url: z.url({ protocol: /^https$/ }),
});

/** Whose the key is. `given`: one that is not the platform's yet. */
async function product(context: ConnectorContext, given?: Credential) {
  const answer = productSchema.extend({ cancel_url: pageFor(given ?? context.app) });
  const { environment, data } = await ask(
    context,
    { answer, ...(given === undefined ? {} : { given }) },
    (pay) => pay.api.productsMe(),
  );
  return { environment, ...data };
}

/** The product of a credential that is good for selling plans to organizations. */
async function ourProduct(context: ConnectorContext, given?: Credential) {
  const found = await product(context, given);
  if (found.customers_are !== 'organisations') {
    // Whoever pays would become the contact of the whole organization.
    const text = `The product ${found.slug} sells to people. Put \`customers_are: organisations\` into billing/catalogue.yaml and send it`;
    throw new ConnectorError('app_refused', text, { provider });
  }
  return found;
}

const catalogueSchema = z.object({
  version: z.int(),
  items: z.array(
    z.object({
      key: z.string().min(1),
      kind: z.string(),
      names: z.record(z.string(), z.string()),
      archived: z.boolean(),
      grants: z.array(z.record(z.string(), z.unknown())),
      prices: z.array(
        z.object({
          id: z.string().min(1),
          seller: z.string().min(1),
          amount: money,
          every: intervalSchema.nullable(),
          tax: z.enum(['included', 'added']).nullable(),
          active: z.boolean(),
        }),
      ),
    }),
  ),
});
type Item = z.output<typeof catalogueSchema>['items'][number];

/** The own field of what a plan gives for as long as it lasts: the key of the plan that the organization then has. */
const givenBy = ({ grants }: Item): string | null => {
  const plan = grants.find(({ kind }) => kind === 'plan')?.plan;
  return typeof plan === 'string' ? plan : null;
};

const planOf = (item: Item) => ({
  key: item.key,
  names: item.names,
  archived: item.archived,
  gives: givenBy(item),
  prices: item.prices.flatMap(({ id, seller, amount, every, tax, active }) =>
    active && every !== null
      ? [{ id, seller, amount_cents: amount.amount_minor, currency: amount.currency, per: every, tax }]
      : [],
  ),
});

// ------------------------------------------------------------------------------------------- the paid plan

const billSchema = z.object({
  id: z.string().min(1),
  /** `period`, or `change` for what a move to another plan costs. */
  kind: z.string(),
  item_key: z.string(),
  /** `open` is no sign of trouble: NimerPay makes a bill before it charges it. */
  status: z.string(),
  waiting_for_provider: z.boolean(),
  payment_id: z.string().nullable(),
  period_start: instant,
  period_end: instant,
  amount_minor: z.int(),
  currency,
  created_at: instant,
  next_attempt_at: instant.nullable(),
  access_ends_at: instant.nullable(),
});
type Bill = z.output<typeof billSchema>;

const subscriptionDetailSchema = z.object({
  id: z.string().min(1),
  item_key: z.string().min(1),
  interval: intervalSchema.nullable(),
  state: z.enum(subscriptionStates),
  price: money.nullable(),
  price_id: z.string().nullable(),
  seller: z.string(),
  pending_change: z.object({ item_key: z.string().min(1), interval: intervalSchema }).nullable(),
  price_change: z
    .object({
      new_amount_minor: z.int(),
      currency,
      effective_at: instant,
      needs_consent: z.boolean(),
      answer: z.string().nullable(),
    })
    .nullable(),
  /** The latest twelve, the newest first. */
  invoices: z.array(billSchema),
});

const subscriptionAnswer = z.object({
  environment: systemSchema,
  id: z.string(),
  item_key: z.string(),
  per: intervalSchema.nullable(),
  state: z.enum(subscriptionStates),
  /** Of a period, as the seller states it: before a tax that is added. */
  price: z.object({ amount_cents: z.int(), currency }).nullable(),
  price_id: z.string().nullable(),
  seller: z.string(),
  /** The plan that it becomes when the period ends. */
  pending_change: z.object({ plan: z.string(), per: intervalSchema }).nullable(),
  /** A new price that the customer was told of, with its tax. */
  price_change: z
    .object({
      amount_cents: z.int(),
      currency,
      effective_at: instant,
      needs_consent: z.boolean(),
      answer: z.string().nullable(),
    })
    .nullable(),
  /** What is really owed, as the seller states it. */
  unpaid: z
    .object({
      amount_cents: z.int(),
      currency,
      next_try_at: instant.nullable(),
      access_ends_at: instant.nullable(),
      is_being_tried: z.boolean(),
    })
    .nullable(),
  bills: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      item_key: z.string(),
      state: z.string(),
      is_being_tried: z.boolean(),
      payment_id: z.string().nullable(),
      period_from: instant,
      period_to: instant,
      amount_cents: z.int(),
      currency,
      made_at: instant,
    }),
  ),
});
type Subscription = z.output<typeof subscriptionAnswer>;

/** An open bill alone says nothing bad. That a period is not paid is said by the state of the plan alone. */
const isOwed = (state: string, { status, kind }: Bill): boolean =>
  state === 'past_due' && status === 'open' && kind === 'period';

async function subscriptionBy(
  context: ConnectorContext,
  system: Environment,
  question: (pay: NimerPay) => Promise<unknown>,
): Promise<Subscription> {
  const { environment, data } = await ask(context, { system, answer: subscriptionDetailSchema }, question);
  const { price, pending_change, price_change, invoices, interval, ...same } = data;
  const owed = invoices.find((bill) => isOwed(data.state, bill));
  return {
    environment,
    ...same,
    per: interval,
    price: price && { amount_cents: price.amount_minor, currency: price.currency },
    pending_change: pending_change && { plan: pending_change.item_key, per: pending_change.interval },
    price_change: price_change && {
      amount_cents: price_change.new_amount_minor,
      currency: price_change.currency,
      effective_at: price_change.effective_at,
      needs_consent: price_change.needs_consent,
      answer: price_change.answer,
    },
    unpaid:
      owed === undefined
        ? null
        : {
            amount_cents: owed.amount_minor,
            currency: owed.currency,
            next_try_at: owed.next_attempt_at,
            access_ends_at: owed.access_ends_at,
            is_being_tried: owed.waiting_for_provider,
          },
    bills: invoices.map((bill) => ({
      id: bill.id,
      kind: bill.kind,
      item_key: bill.item_key,
      state: bill.status,
      is_being_tried: bill.waiting_for_provider,
      payment_id: bill.payment_id,
      period_from: bill.period_start,
      period_to: bill.period_end,
      amount_cents: bill.amount_minor,
      currency: bill.currency,
      made_at: bill.created_at,
    })),
  };
}

// --------------------------------------------------------------------------------------------- the invoices

const pageOf = <Payload extends z.ZodType>(payload: Payload) =>
  z.object({
    items: z.array(z.object({ occurred_at: instant, created_at: z.string(), payload })),
    next_cursor: z.string().min(1).nullable(),
  });
const paidSchema = pageOf(z.object({ payment_id: z.string().min(1), amount_minor: z.int(), currency }));
const documentsSchema = pageOf(
  z.object({
    payment_id: z.string().nullable(),
    refund_id: z.string().nullable(),
    number: z.string().nullable(),
  }),
);
const refundsSchema = pageOf(
  z.object({
    payment_id: z.string().min(1),
    refund_id: z.string().min(1),
    refund_amount_minor: z.int(),
  }),
);

interface PageOf<Payload> {
  readonly items: readonly { readonly payload: Payload }[];
  readonly next_cursor: string | null;
}

interface Invoice {
  /** That of the payment, or `inv_…` of a bill that was not paid. */
  readonly id: string;
  /** Null: no document was made of it yet. */
  readonly number: string | null;
  readonly state: 'open' | 'paid' | 'partly_refunded' | 'refunded' | 'uncollectible';
  readonly made_at: string;
  readonly paid_at: string | null;
  readonly period_from: string | null;
  readonly period_to: string | null;
  readonly amount_cents: number;
  /** Null: that of the price, which the catalogue says. */
  readonly tax_included: true | null;
  readonly refunded_cents: number;
  readonly currency: string;
}

/**
 * NimerPay has no list of invoices that a product may read, so it is put together from what a product is told: each
 * payment, the number of its document, what went back of it, and the bills of the plan for the periods and for what is
 * not paid. Events are kept there for good.
 */
async function invoicesOf(
  context: ConnectorContext,
  asked: {
    readonly system: Environment;
    readonly customer: string;
    readonly subscription: string | null;
    readonly limit: number;
    readonly cursor: string | null;
  },
) {
  const { system, customer: customer_id, limit, cursor } = asked;
  const { environment, data: paid } = await ask(context, { system, answer: paidSchema }, (pay) =>
    pay.api.eventsList({ type: PaymentSucceeded.TYPE, customer_id, limit, cursor }),
  );
  const plan =
    cursor === null && asked.subscription !== null
      ? await subscriptionBy(context, system, (pay) => pay.api.subscriptionsGet(asked.subscription ?? ''))
      : null;

  /** Everything of one kind from the oldest payment of this page on. */
  const oldest = paid.items.at(-1)?.created_at;
  async function sinceThen<Payload>(type: string, answer: z.ZodType<PageOf<Payload>>): Promise<Payload[]> {
    const found: Payload[] = [];
    if (oldest === undefined) return found;
    let at: string | null = null;
    for (let pageNumber = 0; pageNumber < maxEventPages; pageNumber += 1) {
      const query = { type, customer_id, since: oldest, limit: 200, cursor: at as string | null };
      const told: { data: PageOf<Payload> } = await ask(context, { system, answer }, (pay) =>
        pay.api.eventsList(query),
      );
      found.push(...told.data.items.map(({ payload }) => payload));
      const { next_cursor } = told.data;
      if (next_cursor === null || next_cursor === at) return found;
      at = next_cursor;
    }
    throw new ConnectorError(
      'unexpected_answer',
      `NimerPay returned more than ${maxEventPages} pages of ${type} events for one invoice page`,
      { provider },
    );
  }
  const documents = await sinceThen(DocumentIssued.TYPE, documentsSchema);
  const refunds = await sinceThen(RefundSucceeded.TYPE, refundsSchema);
  // One that had succeeded and that the bank sent back days later: the customer has paid after all.
  const cameBack = new Set((await sinceThen(RefundFailed.TYPE, refundsSchema)).map((one) => one.refund_id));

  const invoices = paid.items.map(({ occurred_at, payload }): Invoice => {
    const { payment_id, amount_minor } = payload;
    const bill = plan?.bills.find((one) => one.payment_id === payment_id);
    const refunded = refunds
      .filter((one) => one.payment_id === payment_id && !cameBack.has(one.refund_id))
      .reduce((sum, { refund_amount_minor }) => sum + refund_amount_minor, 0);
    const document = documents.find((one) => one.payment_id === payment_id && one.refund_id === null);
    return {
      id: payment_id,
      number: document?.number ?? null,
      state: refunded === 0 ? 'paid' : refunded < amount_minor ? 'partly_refunded' : 'refunded',
      made_at: occurred_at,
      paid_at: occurred_at,
      period_from: bill?.period_from ?? null,
      period_to: bill?.period_to ?? null,
      amount_cents: amount_minor,
      tax_included: true,
      refunded_cents: refunded,
      currency: payload.currency,
    };
  });
  const unpaid = (plan?.bills ?? []).flatMap((bill): Invoice[] => {
    const { state } = bill;
    const isListed = state === 'uncollectible' || (state === 'open' && plan?.state === 'past_due');
    if (bill.kind !== 'period' || !isListed) return [];
    return [
      {
        id: bill.id,
        number: null,
        state,
        made_at: bill.made_at,
        paid_at: null,
        period_from: bill.period_from,
        period_to: bill.period_to,
        amount_cents: bill.amount_cents,
        tax_included: null,
        refunded_cents: 0,
        currency: bill.currency,
      },
    ];
  });
  return { environment, invoices: [...unpaid, ...invoices], next_cursor: paid.next_cursor };
}

// ---------------------------------------------------------------------------------------------- the adapter

const authorize = (context: ConnectorContext, { headers }: OutgoingRequest) =>
  headers.set('authorization', authorization(context.app));

const paymentsApp: PlatformApp = {
  key: provider,
  hosts,
  app_host: hostOf,
  public_fields: ['api_host'],
  credential: {
    text: null,
    parts: [
      { name: 'api_key', required: true },
      // Signs the events, and a plan follows from an event alone: without it nothing that was paid for is given.
      { name: 'webhook_secret', required: true },
      { name: 'api_host', required: false },
    ],
  },
  authorize,
  readError,
  async check(context) {
    const { environment, slug, cancel_url } = await ourProduct(context);
    const note = `It is the ${environment} of NimerPay, product ${slug}. Customers cancel at ${cancel_url}`;
    const isTest = environment === 'sandbox' && context.deployment === 'production';
    return {
      quotas: [],
      note: isTest ? `${note}. Its money is test money, and this is the server for everybody` : note,
    };
  },
};

const ofOrganization = z.strictObject({ system: systemSchema, organization_id: organizationId });

export default defineConnector({
  provider,
  app: provider,
  platform_app: paymentsApp,
  hosts,
  app_host: hostOf,
  public_fields: ['api_host'],
  capabilities: [reading, changing],
  // A pace that no owner waits for, and that lets no organization hold up the others.
  limits: [
    { name: 'organization', scope: 'connection', amount: 60, per_ms: 60_000, burst: 20 },
    { name: 'app', scope: 'app', amount: 600, per_ms: 60_000, burst: 60 },
  ],
  credential_place: 'provider_apps',
  connect: {
    kind: 'key',
    fields: [
      { name: 'api_key', label: 'API key', secret: true, required: true },
      { name: 'webhook_secret', label: 'Secret of the webhook endpoint', secret: true, required: true },
      { name: 'api_host', label: 'Host of the API, when NimerPay has moved', secret: false, required: false },
    ],
    /** Tries a key. It is kept as the platform's own (`connector.key_set`), and in no connection. */
    async accept(context, { values }) {
      const { slug, name } = await ourProduct(context, values);
      return {
        credential: null,
        expires_at: null,
        ends_at: null,
        external_id: slug,
        external_name: name,
        scopes: [],
        can_write: true,
        resources: [],
      };
    },
  },
  authorize,
  readError,
  async check(context): Promise<CheckResult> {
    await ourProduct(context);
    return {
      capabilities: { [reading]: { state: 'works' }, [changing]: { state: 'works' } },
      quota_used: null,
    };
  },
  reads: {
    product: read({ args: z.strictObject({}), capability: reading, run: (context) => product(context) }),
    /** Every plan with the prices at which it is sold now, those that are taken off sale too. */
    catalogue: read({
      args: z.strictObject({}),
      capability: reading,
      async run(context) {
        const { environment, data } = await ask(context, { answer: catalogueSchema }, (pay) =>
          pay.api.catalogueGet({ include_archived: true }),
        );
        const plans = data.items.filter(({ kind }) => kind === 'plan').map(planOf);
        return { environment, version: data.version, plans };
      },
    }),
    /** The state as it is now. Null: NimerPay knows no such customer in this system. */
    customer: read({
      args: ofOrganization,
      capability: reading,
      async run(context, { system, organization_id }) {
        try {
          const { environment, data } = await ask(context, { system, answer: customerSchema }, (pay) =>
            pay.api.customersGet(byOurId(organization_id)),
          );
          const { id: customer_id, email, payment_methods, seller, ...state } = data;
          return {
            environment,
            customer: {
              ...customerStateSchema.parse({ ...state, customer_id }),
              seller,
              has_card: payment_methods.some(({ status }) => status === 'active'),
              /** To be compared, and nothing else: it is never kept, logged or shown. */
              contact_email: email,
            },
          };
        } catch (error) {
          if (isConnectorError(error, 'not_found') && error.code === 'not_found') {
            return { environment: system, customer: null };
          }
          throw error;
        }
      },
    }),
    subscription: read({
      args: z.strictObject({ system: systemSchema, subscription: id }),
      capability: reading,
      run: (context, { system, subscription }) =>
        subscriptionBy(context, system, (pay) => pay.api.subscriptionsGet(subscription)),
    }),
    invoices: read({
      args: z.strictObject({
        system: systemSchema,
        /** NimerPay's own id of the customer. */
        customer: id,
        /** The plan that they have or had last, for its periods and for what is not paid. */
        subscription: id.nullable(),
        limit: z.int().min(1).max(100).default(50),
        cursor,
      }),
      capability: reading,
      run: invoicesOf,
    }),
    /**
     * A page to pay for a plan on. The first one of an organization makes the customer, with `contact_email` as the
     * address that gets NimerPay's mail from then on. A repeated key answers the old page, which ends after 24 hours: give
     * each press a new one.
     */
    checkout_session: read({
      args: z.strictObject({
        system: systemSchema,
        organization: z.strictObject({ id: organizationId, name: z.string().min(1) }),
        contact_email: z.email(),
        payer: z.strictObject({
          email: z.email(),
          name: z.string().min(1),
          locale: z.string().optional(),
        }),
        plan: id,
        per: intervalSchema,
        return_url: z.url(),
        /** A chat, also one with an AI, talked with the buyer first. The law gives some buyers longer then. */
        conversation: z.boolean(),
        approval_id: z.uuid(),
        key: z.string().min(1),
      }),
      capability: reading,
      async run(
        context,
        { system, organization, contact_email, payer, plan, per, approval_id, key, ...more },
      ) {
        const answer = z.object({ id, url: pageFor(context.app), customer_id: id, expires_at: instant });
        const { environment, data } = await ask(context, { system, answer, is_private: true }, (pay) =>
          pay.api.checkoutSessionsCreate(
            {
              items: [{ key: plan, interval: per }],
              customer: { external_id: organization.id, email: contact_email, name: organization.name },
              payer,
              return_url: more.return_url,
              conversation: more.conversation,
              metadata: { approval_id },
            },
            step(key, 'checkout_session'),
          ),
        );
        return { environment, ...data };
      },
    }),
    /** The customer's own page for an hour: the plan, the cards, the contact, the documents. A new key for each press. */
    portal_session: read({
      args: z.strictObject({
        system: systemSchema,
        organization_id: organizationId,
        /** Where it opens. Left out: at its top. */
        part: z.enum(['plan', 'cards', 'details', 'documents', 'withdraw']).optional(),
        return_url: z.url(),
        key: z.string().min(1),
      }),
      capability: reading,
      async run(context, { system, organization_id, part, return_url, key }) {
        const answer = z.object({ url: pageFor(context.app), customer_id: id, expires_at: instant });
        const { environment, data } = await ask(context, { system, answer, is_private: true }, (pay) =>
          pay.api.checkoutPortalSessionsCreate(
            {
              external_id: organization_id,
              return_url,
              ...(part === undefined ? {} : { flow: part }),
              can_change_contact: true,
            },
            step(key, 'portal_session'),
          ),
        );
        return { environment, ...data };
      },
    }),
  },
  writes: {
    /** Nothing more is charged, and the plan goes on until its period ends. One whose last bill is not paid ends at once. */
    cancel_subscription: write({
      args: z.strictObject({ system: systemSchema, subscription: id, when: z.literal('period_end') }),
      answer: subscriptionAnswer,
      capability: changing,
      repeat: 'safe',
      run: (context, { system, subscription, when }, { key }) =>
        subscriptionBy(context, system, (pay) =>
          pay.api.subscriptionsCancel(
            subscription,
            { when, reason: 'requested' },
            step(key, 'cancel_subscription'),
          ),
        ),
    }),
    resume_subscription: write({
      args: z.strictObject({ system: systemSchema, subscription: id }),
      answer: subscriptionAnswer,
      capability: changing,
      repeat: 'safe',
      run: (context, { system, subscription }, { key }) =>
        subscriptionBy(context, system, (pay) =>
          pay.api.subscriptionsResume(subscription, step(key, 'resume_subscription')),
        ),
    }),
    /** Who gets NimerPay's mail. The name there is the organization's, and stays. */
    update_customer: write({
      args: ofOrganization.extend({ email: z.email(), locale: z.string().optional() }),
      answer: z.object({ environment: systemSchema, customer_id: id, version: z.int() }),
      capability: changing,
      repeat: 'safe',
      async run(context, { system, organization_id, email, locale }, { key }) {
        const answer = z.object({ id, version: z.int() });
        const { environment, data } = await ask(context, { system, answer }, (pay) =>
          pay.api.customersUpdate(
            byOurId(organization_id),
            { email, ...(locale === undefined ? {} : { locale }) },
            step(key, 'update_customer'),
          ),
        );
        return { environment, customer_id: data.id, version: data.version };
      },
    }),
    /** Ends the plan at once without a refund, and forgets the cards and the contact. Nulls: there never was a customer. */
    delete_customer: write({
      args: ofOrganization,
      answer: z.object({ environment: systemSchema, id: id.nullable(), deleted_at: instant.nullable() }),
      capability: changing,
      repeat: 'safe',
      async run(context, { system, organization_id }, { key }) {
        try {
          const answer = z.object({ id, deleted_at: instant });
          const { environment, data } = await ask(context, { system, answer }, (pay) =>
            pay.api.customersDelete(byOurId(organization_id), step(key, 'delete_customer')),
          );
          return { environment, ...data };
        } catch (error) {
          if (isConnectorError(error, 'not_found') && error.code === 'not_found') {
            return { environment: system, id: null, deleted_at: null };
          }
          throw error;
        }
      },
    }),
  },
});
