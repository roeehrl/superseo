/**
 * The last day of a cancelled plan is over: the payment provider is asked once more, and then the organization is on
 * the plan with no price. Chapter 20 section 3. An owner who took the end back on the provider's own page keeps
 * the plan.
 */
import {
  endPaidPeriod,
  paymentAnswers,
  paymentProvider,
  readPeriodEnd,
} from '@superseo/api/domain/controls/index';
import { z } from 'zod';
import { defineJob, later } from '../define.ts';
import { waitsFor } from '../platform_upkeep_jobs/payments.ts';
import { usual } from '../retry.ts';

const day = 86_400_000;
const runs = 'The period that is paid for is not over';

export default defineJob({
  kind: 'billing.period_end',
  payload: z.object({ org_id: z.uuid() }),
  // Until the provider answers, the plan goes on and nobody pays for it, so this does not end after one night.
  retry: { waits: [...usual.waits, ...Array.from({ length: 14 }, () => day)] },
  async run(ctx, { org_id }) {
    const end = await ctx.inOrg(org_id, readPeriodEnd);
    if (end.state === 'none') return;
    if (end.state === 'running') return later(end.until, runs);
    let answer: unknown;
    try {
      ({ answer } = await ctx.ports.connectors.host.read(org_id, {
        provider: paymentProvider,
        connection_id: null,
        method: 'subscription.get',
        args: { customer: end.customer },
        signal: ctx.signal,
      }));
    } catch (error) {
      const wait = waitsFor(error, ctx.clock.now());
      if (wait === null) throw error;
      return wait;
    }
    const paid = paymentAnswers['subscription.get'].parse(answer);
    const again = await ctx.inOrg(org_id, (call) => endPaidPeriod(call, paid));
    ctx.log.info({ again }, 'The end of a paid plan');
    return again === null ? undefined : later(again, runs);
  },
});
