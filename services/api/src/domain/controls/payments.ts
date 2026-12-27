/**
 * What the platform asks its payment provider, NimerPay (D47). Invoices stay there and are read from there
 * (27 section 19): the organization keeps its customer id alone, `organizations.billing_ref`. The connector
 * holds the credential.
 */
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import { invoiceSchema, nextInvoiceSchema } from '@superseo/api-contract/ops/main/billing';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';

export const paymentProvider = 'nimerpay';

/** The paid plan as it stands there. */
const subscriptionSchema = z.object({
  next_invoice: nextInvoiceSchema.nullable(),
  period_ends_on: z.iso.date().nullable(),
  ends_with_period: z.boolean(),
  /** The provider has no way to charge the customer until a card is typed on its page. */
  needs_card: z.boolean(),
});
export type Subscription = z.output<typeof subscriptionSchema>;

/** No period runs and no invoice comes: the customer is known there and pays for nothing. */
export const subscriptionIsOver = ({ period_ends_on, next_invoice }: Subscription): boolean =>
  period_ends_on === null && next_invoice === null;

/** The reads of the connector, each with what it answers. Each takes `customer`. */
export const paymentAnswers = {
  /** One that pays for nothing is answered too, with no period and no invoice. */
  'subscription.get': subscriptionSchema,
  /** Takes `limit` and `cursor` too, and answers the newest first. */
  'invoice.list': z.object({ invoices: z.array(invoiceSchema), next_cursor: z.string().nullable() }),
  /** A page of the provider that is the customer's alone, and works for a short time. */
  'portal.open': z.object({ url: z.url({ protocol: /^https$/ }), expires_at: z.iso.datetime() }),
} as const;
type PaymentMethod = keyof typeof paymentAnswers;

/**
 * The writes of the connector, each with what it answers. The job `billing.apply` alone calls them, through the
 * host's `write`, whose key is the id of the approval: one yes is one change there, however often it is tried.
 */
export const paymentWrites = {
  /**
   * Puts the customer on a price from now on, also one whose plan was about to end. Takes `customer`, `price`, the
   * provider's id of it, and `organization` with its id and name. A `customer` of null is made a customer first.
   */
  'subscription.change': subscriptionSchema.extend({ customer: z.string().min(1) }),
  /** Ends the paid plan of `customer` with the period that runs. */
  'subscription.end': subscriptionSchema.extend({ ends_with_period: z.literal(true) }),
} as const;
export type PaymentWrite = keyof typeof paymentWrites;

/** The organization's id at the provider. Null: it never paid. */
export async function paymentCustomer(ctx: ReadContext): Promise<string | null> {
  const { billing_ref } = await ctx.trx
    .selectFrom('organizations')
    .select('billing_ref')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return billing_ref;
}

/** Refuses with `limit` while the provider cannot be asked: what a connection says of itself helps nobody here. */
export async function askPayments<Method extends PaymentMethod>(
  ctx: ReadContext,
  method: Method,
  args: { readonly customer: string } & Readonly<Record<string, unknown>>,
): Promise<z.output<(typeof paymentAnswers)[Method]>> {
  let answer: unknown;
  try {
    answer = await ctx.connectors.call(ctx.port, {
      provider: paymentProvider,
      connection_id: null,
      method,
      args,
    });
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    if (error.refusal.reason === 'invalid' && typeof args.cursor === 'string') {
      throw refuse.invalid('cursor', 'Give next_cursor of the page before, as it came.');
    }
    const retryAt = error.refusal.next?.retry_at;
    throw refuse.limit(
      'The payment provider gives no answer now. Try again in a few minutes.',
      retryAt === undefined ? undefined : new Date(retryAt),
    );
  }
  return paymentAnswers[method].parse(answer) as z.output<(typeof paymentAnswers)[Method]>;
}
