/**
 * What a failed call to NimerPay means for the billing jobs, and the customer reading shared by `billing.read`,
 * `billing.period_end`, and `billing.apply`. Decision D47, chapter 20 section 3, chapter 26 section 10.
 */
import {
  type BillingCatalogue,
  type BillingState,
  billingChangeSchema,
  billingSystemSchema,
} from '@superseo/api/domain/controls/billing-shapes';
import {
  contactToSet,
  dropCustomer,
  type KeepCustomerResult,
  keepContact,
  keepCustomer,
  paymentProvider,
  toRead,
} from '@superseo/api/domain/controls/index';
import { isRunningSubscription } from '@superseo/api/domain/controls/paid-plan';
import { writeEvent } from '@superseo/api/hub';
import {
  currencySchema,
  planPeriodSchema,
  priceAnswerSchema,
  subscriptionStateSchema,
} from '@superseo/api-contract/ops/main/billing';
import { ConnectorError, type ConnectorErrorKind } from '@superseo/connectors';
import { type JsonObject, json } from '@superseo/db';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { type RetryRule, usual } from '../retry.ts';

const day = 86_400_000;
/** For what may not be left as it is because nobody answered for a night: the usual waits, then two weeks. */
export const untilAnswered: RetryRule = {
  waits: [...usual.waits, ...Array.from({ length: 14 }, () => day)],
};

/** Nothing failed: the provider or the platform's team asks for a wait. A provider that is down uses up a try. */
const waiting: ReadonlySet<ConnectorErrorKind> = new Set([
  'rate_limited',
  'quota_spent',
  'in_progress',
  'connector_off',
]);
const waitsMs = 10 * 60_000;

/** When to ask again without using up a try, or null. */
export function waitsFor(error: unknown, now: Date): Later | null {
  if (!(error instanceof ConnectorError) || !waiting.has(error.kind)) return null;
  // NimerPay keeps a broken key as `idempotency_in_progress` for ever; callers rotate the key instead of waiting.
  if (error.code === 'idempotency_in_progress') return null;
  const { retry_at, message } = error;
  return later(retry_at !== null && retry_at > now ? retry_at : new Date(now.getTime() + waitsMs), message);
}

/** True when NimerPay kept the write key as broken (`idempotency_in_progress` or `internal_error`). */
export const isBrokenKeyError = (error: unknown): boolean =>
  error instanceof ConnectorError &&
  (error.code === 'idempotency_in_progress' || error.code === 'internal_error');

const instant = z.iso.datetime({ offset: true }).transform((text) => new Date(text).toISOString());

const customerSubscriptionSchema = z.object({
  id: z.string().min(1),
  item_key: z.string().min(1),
  interval: planPeriodSchema.nullable(),
  state: subscriptionStateSchema,
  period_start: instant,
  period_end: instant,
  renews_at: instant.nullable(),
  access_until: instant.nullable(),
  cancel_at_period_end: z.boolean(),
  resumes_at: instant.nullable(),
  ended_at: instant.nullable(),
  ended_reason: z.string().nullable(),
});

const customerGrantSchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  details: z.record(z.string(), z.unknown()),
  expires_at: instant.nullable(),
  issued_at: instant,
  source: z.record(z.string(), z.unknown()),
  trial: z.boolean().default(false),
});

export const customerReadAnswerSchema = z.object({
  environment: billingSystemSchema,
  customer: z
    .object({
      customer_id: z.string().min(1),
      external_id: z.string().min(1),
      version: z.int(),
      access_until: instant.nullable(),
      subscription: customerSubscriptionSchema.nullable(),
      grants: z.array(customerGrantSchema),
      seller: z.string().nullable(),
      has_card: z.boolean(),
      contact_email: z.string().nullable(),
    })
    .nullable(),
});
export type CustomerReadAnswer = z.output<typeof customerReadAnswerSchema>;
export type CustomerRead = NonNullable<CustomerReadAnswer['customer']>;

const moneySchema = z.object({ amount_cents: z.int(), currency: currencySchema });

export const subscriptionAnswerSchema = z.object({
  environment: billingSystemSchema,
  id: z.string().min(1),
  item_key: z.string().min(1),
  per: planPeriodSchema.nullable(),
  state: subscriptionStateSchema,
  price: moneySchema.nullable(),
  price_id: z.string().nullable(),
  seller: z.string(),
  pending_change: z.object({ plan: z.string().min(1), per: planPeriodSchema }).nullable(),
  price_change: moneySchema
    .extend({
      effective_at: instant,
      needs_consent: z.boolean(),
      answer: priceAnswerSchema.nullable(),
    })
    .nullable(),
  unpaid: moneySchema
    .extend({
      next_try_at: instant.nullable(),
      access_ends_at: instant.nullable(),
      is_being_tried: z.boolean(),
    })
    .nullable(),
  bills: z.array(
    z.object({
      id: z.string().min(1),
      kind: z.string(),
      item_key: z.string(),
      state: z.string(),
      is_being_tried: z.boolean(),
      payment_id: z.string().nullable(),
      period_from: instant,
      period_to: instant,
      amount_cents: z.int(),
      currency: currencySchema,
      made_at: instant,
    }),
  ),
});
export type SubscriptionAnswer = z.output<typeof subscriptionAnswerSchema>;

const declinedChangeNote =
  'The payment did not go through. Nothing was charged. Open the payment page and try again.';
const checkingChangeNote = 'The payment is being checked.';

function priceTaxOf(catalogue: BillingCatalogue, priceId: string | null): 'included' | 'added' | null {
  if (priceId === null) return null;
  for (const plan of catalogue.plans) {
    const found = plan.prices.find((one) => one.id === priceId);
    if (found !== undefined) return found.tax;
  }
  return null;
}

function moreOf(
  catalogue: BillingCatalogue,
  customer: CustomerRead,
  subscription: SubscriptionAnswer | null,
  now: Date,
): NonNullable<BillingState['more']> {
  const read_at = now.toISOString();
  if (subscription === null) {
    return {
      of_version: customer.version,
      seller: customer.seller,
      has_card: customer.has_card,
      price: null,
      pending_change: null,
      price_change: null,
      unpaid: null,
      read_at,
    };
  }
  const tax = priceTaxOf(catalogue, subscription.price_id);
  return {
    of_version: customer.version,
    seller: subscription.seller,
    has_card: customer.has_card,
    price: subscription.price === null ? null : { ...subscription.price, tax },
    pending_change: subscription.pending_change,
    price_change: subscription.price_change,
    unpaid: subscription.unpaid,
    read_at,
  };
}

/** Finds the note for a declined or pending plan change bill when `billing_change` is `to_pay`. */
function changeNoteOf(
  change: { readonly at: string; readonly to: { readonly key: string } | null },
  subscription: SubscriptionAnswer,
): string | undefined {
  const targetKey = change.to?.key;
  if (targetKey === undefined) return undefined;
  const approvedAt = Date.parse(change.at);
  const matching = subscription.bills
    .filter(
      (bill) =>
        bill.kind === 'change' && bill.item_key === targetKey && Date.parse(bill.made_at) >= approvedAt,
    )
    .sort((a, b) => Date.parse(b.made_at) - Date.parse(a.made_at));
  const newest = matching[0];
  if (newest === undefined) return undefined;
  if (newest.state === 'void') return declinedChangeNote;
  if (newest.state === 'open') return checkingChangeNote;
  return undefined;
}

export type SyncCustomerResult =
  | { readonly state: 'no_catalogue' }
  | { readonly state: 'waits'; readonly until: Later }
  | { readonly state: 'dropped' }
  | {
      readonly state: 'ok';
      readonly environment: 'sandbox' | 'live';
      readonly customer: CustomerRead;
      readonly subscription: SubscriptionAnswer | null;
      readonly kept: KeepCustomerResult;
    };

/**
 * Reads an organization's customer (and its subscription, when present) from NimerPay, keeps the copy and any
 * declined/checking plan-change note, and syncs the billing contact when an owner changed. Shared by `billing.read`,
 * `billing.period_end`, and `billing.apply`.
 */
export async function syncCustomer(
  ctx: Pick<JobContext, 'inOrg' | 'ports' | 'clock' | 'signal' | 'log'>,
  orgId: string,
): Promise<SyncCustomerResult> {
  const target = await ctx.inOrg(orgId, (call) => toRead(call));
  if (target === null) return { state: 'no_catalogue' };

  const { host } = ctx.ports.connectors;
  let customerAnswer: CustomerReadAnswer;
  try {
    const { answer } = await host.read(orgId, {
      provider: paymentProvider,
      connection_id: null,
      method: 'customer',
      args: { system: target.system, organization_id: orgId },
      signal: ctx.signal,
    });
    customerAnswer = customerReadAnswerSchema.parse(answer);
  } catch (error) {
    const until = waitsFor(error, ctx.clock.now());
    if (until !== null) return { state: 'waits', until };
    throw error;
  }

  const { environment, customer } = customerAnswer;
  if (customer === null) {
    await ctx.inOrg(orgId, async (call) => {
      await dropCustomer(call, {
        from: 'read',
        environment: target.system,
        expected: { customer_id: target.customer_id, version: target.version },
      });
      // Also clear any `to_pay` approval created in the previous environment when there is no customer yet in this one.
      await call.trx
        .updateTable('organizations')
        .set({ billing_change: null })
        .where('id', '=', orgId)
        .where((eb) =>
          eb.and([
            eb('billing_change', 'is not', null),
            eb(eb.fn<string>('jsonb_extract_path_text', ['billing_change', eb.val('does')]), '=', 'pay'),
            eb.or([
              eb(
                eb.fn<string>('jsonb_extract_path_text', ['billing_change', eb.val('environment')]),
                'is',
                null,
              ),
              eb(
                eb.fn<string>('jsonb_extract_path_text', ['billing_change', eb.val('environment')]),
                '!=',
                target.system,
              ),
            ]),
          ]),
        )
        .execute();
    });
    return { state: 'dropped' };
  }

  let subscription: SubscriptionAnswer | null = null;
  if (customer.subscription !== null) {
    try {
      const { answer } = await host.read(orgId, {
        provider: paymentProvider,
        connection_id: null,
        method: 'subscription',
        args: { system: target.system, subscription: customer.subscription.id },
        signal: ctx.signal,
      });
      subscription = subscriptionAnswerSchema.parse(answer);
    } catch (error) {
      const until = waitsFor(error, ctx.clock.now());
      if (until !== null) return { state: 'waits', until };
      throw error;
    }
  }

  const more = moreOf(target.catalogue, customer, subscription, ctx.clock.now());
  const { kept, targetContact } = await ctx.inOrg(orgId, async (call) => {
    const kept = await keepCustomer(call, { ...customer, environment }, 'read', more);
    if (subscription !== null) {
      const org = await call.trx
        .selectFrom('organizations')
        .select('billing_change')
        .where('id', '=', orgId)
        .executeTakeFirst();
      const change = billingChangeSchema.nullable().parse(org?.billing_change ?? null);
      if (change !== null && change.does === 'pay' && change.state === 'to_pay') {
        const note = changeNoteOf(change, subscription);
        if (note !== undefined && note !== change.note) {
          await call.trx
            .updateTable('organizations')
            .set({ billing_change: json({ ...change, note } as unknown as JsonObject) })
            .where('id', '=', orgId)
            .execute();
          await writeEvent(
            {
              trx: call.trx,
              caller: call.caller,
              operation: null,
              orgId,
              jobs: {
                add: (_trx, { kind, payload, run_at, key, queue }) =>
                  call.enqueue({
                    kind,
                    payload,
                    ...(run_at == null ? {} : { run_at }),
                    ...(key == null ? {} : { key }),
                    ...(queue == null ? {} : { queue }),
                  }),
              },
            },
            { name: 'billing.portal_open', record: { kind: 'organization', id: orgId } },
          );
        }
      }
    }
    const targetContact = await contactToSet(call, { email: customer.contact_email });
    return { kept, targetContact };
  });

  if (targetContact !== null) {
    const maxContactKeys = 4;
    for (let keyNumber = 1; keyNumber <= maxContactKeys; keyNumber += 1) {
      const key =
        keyNumber === 1
          ? `contact:${orgId}:${customer.version}`
          : `contact:${orgId}:${customer.version}:${keyNumber}`;
      try {
        await host.write(orgId, {
          provider: paymentProvider,
          connection_id: null,
          method: 'update_customer',
          args: {
            system: environment,
            organization_id: orgId,
            email: targetContact.email,
            ...(targetContact.locale === null ? {} : { locale: targetContact.locale }),
          },
          key,
          signal: ctx.signal,
        });
        break;
      } catch (error) {
        if (isBrokenKeyError(error) && keyNumber < maxContactKeys) {
          ctx.log.warn(
            { org_id: orgId, key, code: error instanceof ConnectorError ? error.code : undefined },
            'Rotating billing contact write key after NimerPay kept the previous key broken',
          );
          continue;
        }
        const until = waitsFor(error, ctx.clock.now());
        if (until !== null) return { state: 'waits', until };
        throw error;
      }
    }
    await ctx.inOrg(orgId, (call) => keepContact(call, targetContact));
  }

  return { state: 'ok', environment, customer, subscription, kept };
}

export { isRunningSubscription };
