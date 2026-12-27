/**
 * What the platform asks its payment provider, NimerPay (D47). Invoices stay there and are read from there
 * (27 section 19): the organization keeps its copy of the state (`organizations.billing_state`), what an owner
 * approved (`organizations.billing_change`), who gets NimerPay's mail (`organizations.billing_contact`), and
 * whether it is or was a customer (`organizations.billing_ref`). The connector holds the credential.
 */
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import {
  currencySchema,
  type planPeriodSchema,
  type planPriceSchema,
} from '@superseo/api-contract/ops/main/billing';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import {
  type BillingCatalogue,
  type BillingState,
  billingCatalogueKey,
  billingCatalogueSchema,
  billingStateSchema,
  billingSystemSchema,
  type SoldPlan,
} from './billing-shapes.ts';

export const paymentProvider = 'nimerpay';

export type PlanPrice = z.output<typeof planPriceSchema>;
export type PlanPeriod = z.output<typeof planPeriodSchema>;

// ------------------------------------------------------------------------------- the provider's catalogue & state

/** The seller's time zone, so that our page and the provider's mail name the same day. */
export function sellerZone(seller: string | null, fallback: string): string {
  if (seller === 'il-dealer') return 'Asia/Jerusalem';
  if (seller === 'us-llc') return 'America/New_York';
  return fallback;
}

/** A moment as a YYYY-MM-DD day in `zone`. */
export function dayInZone(at: string | Date, zone: string): string {
  const date = typeof at === 'string' ? new Date(at) : at;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** The copy of what NimerPay sells now. Null: nothing was read yet. */
export async function readCatalogue(trx: Trx): Promise<BillingCatalogue | null> {
  const row = await trx
    .selectFrom('platform_settings')
    .select('value')
    .where('key', '=', billingCatalogueKey)
    .executeTakeFirst();
  if (row === undefined) return null;
  return billingCatalogueSchema.parse(row.value);
}

/** The held copy of one organization's customer state. Null: never a customer. */
export async function readBillingState(trx: Trx, orgId: string): Promise<BillingState | null> {
  const { billing_state } = await trx
    .selectFrom('organizations')
    .select('billing_state')
    .where('id', '=', orgId)
    .executeTakeFirstOrThrow();
  return billingStateSchema.nullable().parse(billing_state);
}

/** The organization's id at the provider. Null: it never was a customer there. */
export async function paymentCustomer(ctx: ReadContext): Promise<string | null> {
  const { billing_ref } = await ctx.trx
    .selectFrom('organizations')
    .select('billing_ref')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return billing_ref;
}

/** A sold price without the provider's own `id` and `seller`, so it fits the strict API contract. */
export const priceOf = ({ amount_cents, currency, per, tax }: PlanPrice): PlanPrice => ({
  amount_cents,
  currency,
  per,
  tax,
});

/** The plan as NimerPay sells it now, or null where it is not in the held catalogue. */
export const soldPlanOf = (catalogue: BillingCatalogue | null, key: string): SoldPlan | null =>
  catalogue?.plans.find((plan) => plan.key === key) ?? null;

/** Whether NimerPay sells this plan right now with its own key as the grant and at least one price. */
export function isSoldPlan(catalogue: BillingCatalogue | null, key: string): boolean {
  const sold = soldPlanOf(catalogue, key);
  return sold !== null && !sold.archived && sold.gives === key && sold.prices.length > 0;
}

/** Whether tax is included for a sum from this tax flag. */
export const taxIncludedFrom = (tax: 'included' | 'added' | null): boolean | null =>
  tax === 'included' ? true : tax === 'added' ? false : null;

/** Whether tax is included in a price from the held catalogue, found by its provider price id. */
export function taxIncludedOf(catalogue: BillingCatalogue | null, priceId: string | null): boolean | null {
  if (catalogue === null || priceId === null) return null;
  for (const plan of catalogue.plans) {
    const found = plan.prices.find((one) => one.id === priceId);
    if (found !== undefined) return taxIncludedFrom(found.tax);
  }
  return null;
}

/** The prices of an active sold plan, narrowed by `per` and `seller` when known. */
export function pricesFor(
  catalogue: BillingCatalogue | null,
  key: string,
  options: { readonly per?: PlanPeriod | null; readonly seller?: string | null } = {},
): PlanPrice[] {
  const sold = soldPlanOf(catalogue, key);
  if (sold === null || sold.archived) return [];
  const { per = null, seller = null } = options;
  return sold.prices
    .filter((one) => (per === null || one.per === per) && (seller === null || one.seller === seller))
    .map(priceOf);
}

// ------------------------------------------------------------------------------- the adapter's answers

const instant = z.iso.datetime({ offset: true }).transform((text) => new Date(text).toISOString());
const httpsUrl = z.url({ protocol: /^https$/ });

export const nimerpayAnswers = {
  product: z.object({
    environment: billingSystemSchema,
    slug: z.string().min(1),
    name: z.string().min(1),
    default_locale: z.string(),
    locales: z.array(z.string()),
    customers_are: z.string(),
    cancel_url: httpsUrl,
  }),
  catalogue: z.object({
    environment: billingSystemSchema,
    version: z.int(),
    plans: billingCatalogueSchema.shape.plans,
  }),
  invoices: z.object({
    environment: billingSystemSchema,
    invoices: z.array(
      z.object({
        id: z.string().min(1),
        number: z.string().nullable(),
        state: z.enum(['open', 'paid', 'partly_refunded', 'refunded', 'uncollectible']),
        made_at: instant,
        paid_at: instant.nullable(),
        period_from: instant.nullable(),
        period_to: instant.nullable(),
        amount_cents: z.int(),
        tax_included: z.literal(true).nullable(),
        refunded_cents: z.int().min(0),
        currency: currencySchema,
      }),
    ),
    next_cursor: z.string().nullable(),
  }),
  checkout_session: z.object({
    environment: billingSystemSchema,
    id: z.string().min(1),
    url: httpsUrl,
    customer_id: z.string().min(1),
    expires_at: instant,
  }),
  portal_session: z.object({
    environment: billingSystemSchema,
    url: httpsUrl,
    customer_id: z.string().min(1),
    expires_at: instant,
  }),
} as const;

export type NimerPayReadMethod = keyof typeof nimerpayAnswers;

/** Refuses with `limit` while the provider cannot be asked: what a connection says of itself helps nobody here. */
export async function askNimerPay<Method extends NimerPayReadMethod>(
  ctx: ReadContext,
  method: Method,
  args: Readonly<Record<string, unknown>>,
): Promise<z.output<(typeof nimerpayAnswers)[Method]>> {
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
  return nimerpayAnswers[method].parse(answer) as z.output<(typeof nimerpayAnswers)[Method]>;
}
