import { refuse } from '@superseo/api-contract/ops';
import contracts, { planChangeSchema, planEndSchema } from '@superseo/api-contract/ops/main/billing';
import type { ReadContext } from '../../context.ts';
import { mainRoutes, person } from '../../declare.ts';
import { readLimits, withoutOwn } from '../../domain/controls/limits.ts';
import {
  changePlan,
  endPlan,
  mayStartAgain,
  planChangeOf,
  planEndOf,
  readAfterPortal,
  readPlanAhead,
} from '../../domain/controls/paid-plan.ts';
import { askPayments, paymentCustomer, type Subscription } from '../../domain/controls/payments.ts';
import { isOffered, limitRows, readOwnPlan, readPlans } from '../../domain/controls/plans.ts';

const nothingThere = {
  next_invoice: null,
  period_ends_on: null,
  ends_with_period: null,
  needs_card: null,
} as const;

/**
 * The plan and its limits are our own, and are shown whatever is wrong at the provider: it is away, its
 * answer makes no sense, or the platform has no key for it.
 */
const askNow = (ctx: ReadContext, customer: string): Promise<Subscription | null> =>
  askPayments(ctx, 'subscription.get', { customer }).catch(() => null);

/** A billing change belongs to no product, and no standing approval covers one (28 section 2.2). */
const asked = <Payload>(orgId: string, payload: Payload, note: string | undefined) => ({
  payload,
  product_id: null,
  record: { kind: 'organization' as const, id: orgId },
  standing_kind: null,
  note: note ?? null,
});

export default mainRoutes(contracts, {
  'billing.get': {
    async run(ctx) {
      const plans = await readPlans(ctx);
      const { payment_ref: _ref, ...own } = await readOwnPlan(ctx, plans);
      const customer = await paymentCustomer(ctx);
      const { ends_on, change } = await readPlanAhead(ctx);
      const paid = customer === null ? null : await askNow(ctx, customer);
      const live = plans.find(({ key }) => key === own.key);
      return {
        plan: {
          ...own,
          ends_on,
          may_start:
            change?.state !== 'waiting' &&
            live !== undefined &&
            isOffered(live) &&
            mayStartAgain(customer, ends_on, paid),
        },
        change,
        limits: (await readLimits(ctx)).map(withoutOwn),
        other_plans: plans
          .filter((one) => isOffered(one) && one.key !== own.key)
          .map(({ key, name, price, limits }) => ({ key, name, price, limits: limitRows(limits) })),
        payment:
          paid === null
            ? { state: customer === null ? ('none' as const) : ('not_reachable' as const), ...nothingThere }
            : { state: 'connected' as const, ...paid },
        read_at: ctx.now,
      };
    },
  },

  'billing.invoice_list': {
    async run(ctx, input) {
      const customer = await paymentCustomer(ctx);
      if (customer === null) return { items: [], next_cursor: null };
      const { invoices, next_cursor } = await askPayments(ctx, 'invoice.list', {
        customer,
        limit: input.limit,
        cursor: input.cursor ?? null,
      });
      return { items: invoices, next_cursor };
    },
  },

  // The link works for minutes, so the provider is asked while the owner waits. It makes nothing there that a
  // second call would double.
  'billing.portal_open': {
    async run(ctx) {
      const { name } = await ctx.trx
        .selectFrom('organizations')
        .select('name')
        .where('id', '=', ctx.orgId)
        .executeTakeFirstOrThrow();
      const customer = await paymentCustomer(ctx);
      if (customer === null) {
        throw refuse.state('on a plan with no payment', 'There are no card details to change.');
      }
      const page = await askPayments(ctx, 'portal.open', { customer });
      await readAfterPortal(ctx, page.expires_at);
      ctx.record({ kind: 'organization', id: ctx.orgId, name });
      return page;
    },
  },

  'billing.plan_change': person({
    payload: planChangeSchema,
    request: async (ctx, { plan, note }) => asked(ctx.orgId, await planChangeOf(ctx, plan), note),
    run: (ctx, { payload, approval_id }) => changePlan(ctx, payload, approval_id),
  }),

  'billing.cancel': person({
    payload: planEndSchema,
    request: async (ctx, { note }) => asked(ctx.orgId, await planEndOf(ctx), note),
    run: (ctx, { payload, approval_id }) => endPlan(ctx, payload, approval_id),
  }),
});
