import { createHash } from 'node:crypto';
import { refuse } from '@superseo/api-contract/ops';
import contracts, { planChangeSchema, planEndSchema } from '@superseo/api-contract/ops/main/billing';
import { json } from '@superseo/db';
import { mainRoutes, person } from '../../declare.ts';
import { readLimits, withoutOwn } from '../../domain/controls/limits.ts';
import {
  changePlan,
  changeShownOf,
  endPlan,
  keepPortalRead,
  mayStartOwnPlan,
  paymentShownOf,
  planChangeOf,
  planEndOf,
  readBillingSnapshot,
} from '../../domain/controls/paid-plan.ts';
import {
  askNimerPay,
  dayInZone,
  pricesFor,
  sellerZone,
  taxIncludedFrom,
} from '../../domain/controls/payments.ts';
import { isOffered, limitRows, planNameOf, readOwnPlan, readPlans } from '../../domain/controls/plans.ts';

/** A billing change belongs to no product, and no standing approval covers one (28 section 2.2). */
const asked = <Payload>(orgId: string, payload: Payload, note: string | undefined) => ({
  payload,
  product_id: null,
  record: { kind: 'organization' as const, id: orgId },
  standing_kind: null,
  note: note ?? null,
});

const localePattern = /^[a-z]{2}(-[A-Z]{2})?$/;

export default mainRoutes(contracts, {
  'billing.get': {
    async run(ctx) {
      const plans = await readPlans(ctx);
      const own = await readOwnPlan(ctx, plans);
      const snapshot = await readBillingSnapshot(ctx);
      const { live, state, catalogue } = snapshot;
      const sub = live?.subscription ?? null;
      const more = live?.more ?? null;
      const seller = more?.seller ?? null;
      const zone = sellerZone(seller, snapshot.time_zone);
      const isCurrentPaid = live !== null && live.applied === own.key && sub?.item_key === own.key;
      const ownPer = isCurrentPaid && sub !== null ? sub.per : null;
      const ownPrices =
        isCurrentPaid && sub !== null && sub.per !== null && more?.price != null
          ? [
              {
                amount_cents: more.price.amount_cents,
                currency: more.price.currency,
                per: sub.per,
                tax: more.price.tax,
              },
            ]
          : pricesFor(catalogue, own.key, { seller });
      const livePlan = plans.find(({ key }) => key === own.key);
      const endsOn =
        isCurrentPaid && sub?.cancel_at_period_end
          ? dayInZone(sub.period_end, zone)
          : state?.applied === own.key
            ? snapshot.ends_on
            : null;
      const plan_waits =
        live !== null && live.gives !== null && live.gives !== live.applied
          ? { key: live.gives, name: planNameOf(plans, catalogue, live.gives) }
          : null;
      return {
        plan: {
          key: own.key,
          name: own.name,
          per: ownPer,
          prices: ownPrices,
          ends_on: endsOn,
          may_start: mayStartOwnPlan(snapshot, own.key, livePlan),
        },
        change: changeShownOf(snapshot, plans),
        limits: (await readLimits(ctx)).map(withoutOwn),
        other_plans: plans
          .filter((one) => isOffered(one, catalogue) && one.key !== own.key)
          .map(({ key, name, limits }) => ({
            key,
            name,
            prices: pricesFor(catalogue, key, { seller }),
            limits: limitRows(limits),
          })),
        plan_waits,
        payment: paymentShownOf(snapshot, plans),
        cancel_url: catalogue?.cancel_url ?? null,
        read_at: state?.kept_at ?? ctx.now.toISOString(),
      };
    },
  },

  'billing.invoice_list': {
    async run(ctx, input) {
      const snapshot = await readBillingSnapshot(ctx);
      const { billing_ref, live, state, catalogue, time_zone } = snapshot;
      if (billing_ref === null || catalogue === null) return { items: [], next_cursor: null };
      if (state !== null && state.environment !== catalogue.environment) {
        return { items: [], next_cursor: null };
      }
      const { invoices, next_cursor } = await askNimerPay(ctx, 'invoices', {
        system: catalogue.environment,
        customer: billing_ref,
        subscription: live?.subscription?.id ?? null,
        limit: input.limit ?? 50,
        cursor: input.cursor ?? null,
      });
      const zone = sellerZone(live?.more?.seller ?? null, time_zone);
      const priceTax = taxIncludedFrom(live?.more?.price?.tax ?? null);
      return {
        items: invoices.map((one) => ({
          id: one.id,
          number: one.number,
          state: one.state,
          made_at: one.made_at,
          paid_at: one.paid_at,
          period_from: one.period_from === null ? null : dayInZone(one.period_from, zone),
          period_to: one.period_to === null ? null : dayInZone(one.period_to, zone),
          amount_cents: one.amount_cents,
          tax_included: one.tax_included ?? priceTax,
          refunded_cents: one.refunded_cents,
          currency: one.currency,
        })),
        next_cursor,
      };
    },
  },

  // The address is a key that is shown once and may be stored nowhere, so no job could hand it over; a second call
  // makes another page and the same customer. When our transaction fails after the call, a page is left that nobody
  // has and that ends after 24 hours, and a customer whom `billing_ref` does not name: the next press finds the same
  // one, and the deletion of an organization asks without looking at `billing_ref`.
  'billing.portal_open': {
    async run(ctx, input) {
      if (ctx.caller.kind === 'person_agent' || ctx.caller.kind === 'platform_agent') {
        ctx.unchanged();
        return { url: ctx.connectors.billing_return, expires_at: null, opens: 'settings' as const };
      }
      const snapshot = await readBillingSnapshot(ctx);
      const { change, catalogue, live, billing_ref, name } = snapshot;
      const return_url = ctx.connectors.billing_return;

      if (
        input.part === undefined &&
        change !== null &&
        change.does === 'pay' &&
        change.state === 'to_pay' &&
        change.to !== null
      ) {
        if (catalogue === null) {
          throw refuse.state('on a plan with no payment', 'Nothing is offered to pay for yet.');
        }
        if (change.environment !== undefined && change.environment !== catalogue.environment) {
          throw refuse.state(
            'changed',
            'The payment environment changed after this approval. Ask again.',
            'billing.plan_change',
          );
        }
        const identity =
          ctx.who.identity_id === null
            ? undefined
            : await ctx.trx
                .selectFrom('identities')
                .select(['email', 'name', 'locale'])
                .where('id', '=', ctx.who.identity_id)
                .executeTakeFirst();
        if (identity === undefined) {
          throw new Error('The owner of the payment page has no identity');
        }
        const locale =
          identity.locale !== null && localePattern.test(identity.locale) ? identity.locale : undefined;
        const session = await askNimerPay(ctx, 'checkout_session', {
          system: catalogue.environment,
          organization: { id: ctx.orgId, name },
          contact_email: identity.email,
          payer: {
            email: identity.email,
            name: identity.name === '' ? identity.email : identity.name,
            ...(locale === undefined ? {} : { locale }),
          },
          plan: change.to.key,
          per: change.to.per,
          return_url,
          conversation: change.by_agent,
          approval_id: change.approval_id,
          key: ctx.ids.next(),
        });
        const setsContact = (billing_ref === null || live === null) && ctx.who.membership_id !== null;
        await ctx.trx
          .updateTable('organizations')
          .set({
            billing_ref: session.customer_id,
            ...(setsContact
              ? {
                  billing_contact: json({
                    membership_id: ctx.who.membership_id,
                    email_sha256: createHash('sha256').update(identity.email.toLowerCase()).digest('hex'),
                  }),
                }
              : {}),
          })
          .where('id', '=', ctx.orgId)
          .execute();
        await keepPortalRead(ctx, session.expires_at);
        ctx.record({ kind: 'organization', id: ctx.orgId, name });
        return { url: session.url, expires_at: session.expires_at, opens: 'checkout' as const };
      }

      if (catalogue === null || (billing_ref === null && live === null)) {
        throw refuse.state(
          'on a plan with no payment',
          'There are no card details to change.',
          'billing.plan_change',
        );
      }
      const session = await askNimerPay(ctx, 'portal_session', {
        system: catalogue.environment,
        organization_id: ctx.orgId,
        ...(input.part === undefined ? {} : { part: input.part }),
        return_url,
        key: ctx.ids.next(),
      });
      await keepPortalRead(ctx, session.expires_at);
      ctx.record({ kind: 'organization', id: ctx.orgId, name });
      return { url: session.url, expires_at: session.expires_at, opens: 'account' as const };
    },
  },

  'billing.plan_change': person({
    payload: planChangeSchema,
    request: async (ctx, { plan, per, note }) => asked(ctx.orgId, await planChangeOf(ctx, plan, per), note),
    run: (ctx, { payload, approval_id }) => changePlan(ctx, payload, approval_id),
  }),

  'billing.cancel': person({
    payload: planEndSchema,
    request: async (ctx, { note }) => asked(ctx.orgId, await planEndOf(ctx), note),
    run: (ctx, { payload, approval_id }) => endPlan(ctx, payload, approval_id),
  }),
});
