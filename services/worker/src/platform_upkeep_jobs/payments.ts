/**
 * What a failed call to the payment provider means for the jobs that make one, and the end of the paid plan of an
 * organization that is deleted. Chapter 26 section 10, chapter 20 section 3.
 */
import { paymentAnswers, paymentProvider } from '@superseo/api/domain/controls/index';
import { ConnectorError, type ConnectorErrorKind, isConnectorError } from '@superseo/connectors';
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
  const { retry_at, message } = error;
  return later(retry_at !== null && retry_at > now ? retry_at : new Date(now.getTime() + waitsMs), message);
}

export interface EndOfPlan {
  /** `over`: nobody pays from now on. `ended`: it was so only just now. */
  readonly state: 'over' | 'ended';
}
/** The change of the plan, or the provider, that has to be done first. */
export interface PlanWaits {
  readonly state: 'waits';
  readonly for: 'billing_change' | 'payment_provider';
  readonly until: Later;
}

/**
 * Has the payment provider end the paid plan with the period that runs, before the organization goes with the only
 * record of its customer: after that nobody could, and the card would be charged on. The id of the approval of the
 * deletion is the key.
 */
export async function endPaidPlan(
  ctx: Pick<JobContext, 'inOrg' | 'ports' | 'clock' | 'signal' | 'log'>,
  { org_id, approval_id }: { readonly org_id: string; readonly approval_id: string },
): Promise<EndOfPlan | PlanWaits> {
  const held = await ctx.inOrg(org_id, ({ trx }) =>
    trx
      .selectFrom('organizations')
      .select(['billing_ref', 'billing_change'])
      .where('id', '=', org_id)
      .executeTakeFirstOrThrow(),
  );
  const { state } = (held.billing_change ?? {}) as { readonly state?: string };
  if (state === 'waiting') {
    // It may start a plan at any moment, for a customer that nobody here knows of yet.
    const until = new Date(ctx.clock.now().getTime() + waitsMs);
    return {
      state: 'waits',
      for: 'billing_change',
      until: later(until, 'A change of the paid plan is on its way to the payment provider'),
    };
  }
  const customer = held.billing_ref;
  if (customer === null) return { state: 'over' };
  const to = { provider: paymentProvider, connection_id: null, signal: ctx.signal } as const;
  const { host } = ctx.ports.connectors;
  try {
    const { answer } = await host.read(org_id, { ...to, method: 'subscription.get', args: { customer } });
    const paid = paymentAnswers['subscription.get'].parse(answer);
    const goesOn = !paid.ends_with_period && (paid.period_ends_on !== null || paid.next_invoice !== null);
    if (!goesOn) return { state: 'over' };
    const { repeated } = await host.write(org_id, {
      ...to,
      method: 'subscription.end',
      args: { customer },
      key: approval_id,
    });
    return { state: repeated ? 'over' : 'ended' };
  } catch (error) {
    if (isConnectorError(error, 'not_found')) {
      ctx.log.warn(
        { approval_id },
        'The payment provider does not know the customer of a deleted organization',
      );
      return { state: 'over' };
    }
    const until = waitsFor(error, ctx.clock.now());
    if (until === null) throw error;
    return { state: 'waits', for: 'payment_provider', until };
  }
}
