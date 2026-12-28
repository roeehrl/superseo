/**
 * Runs at `access_until` of every paid plan (D47, plan §4.3): reads the customer from NimerPay and keeps the copy.
 * A plan that renewed has a future `access_until`, and `keepCustomer` queues the next `billing.period_end`. One whose
 * access ended becomes `internal` by the clock even at an equal `version`. While NimerPay's background job has not yet
 * flipped the subscription out of a running state, looks again every 10 minutes until 24 hours after `access_until`.
 */
import { toRead, unsavedPlanMessage } from '@superseo/api/domain/controls/index';
import { z } from 'zod';
import { defineJob, GiveUpError, later } from '../define.ts';
import { isRunningSubscription, syncCustomer, untilAnswered } from '../platform_upkeep_jobs/payments.ts';

const minute = 60_000;
const hour = 60 * minute;
const stillRunning = 'The payment provider has not ended the subscription yet';

export default defineJob({
  kind: 'billing.period_end',
  payload: z.object({ org_id: z.uuid() }),
  retry: untilAnswered,
  async run(ctx, { org_id }) {
    const target = await ctx.inOrg(org_id, (call) => toRead(call));
    if (target === null) return undefined;
    const nowMs = ctx.clock.now().getTime();
    if (target.access_until !== null && Date.parse(target.access_until) > nowMs) {
      return later(new Date(target.access_until), 'The access period is not over yet');
    }

    const result = await syncCustomer(ctx, org_id);
    if (result.state === 'waits') return result.until;
    if (result.state === 'no_catalogue' || result.state === 'dropped') return undefined;

    if (result.kept.unsaved !== null) {
      throw new GiveUpError(unsavedPlanMessage(result.kept.unsaved, result.kept.unsaved_reason ?? 'missing'));
    }

    const accessUntil = result.customer.access_until ?? result.customer.subscription?.access_until ?? null;
    const afterMs = ctx.clock.now().getTime();
    if (accessUntil !== null && Date.parse(accessUntil) > afterMs) {
      // Renewed or extended: `keepCustomer` already queued the next `billing.period_end`.
      return undefined;
    }

    const sub = result.customer.subscription;
    if (
      sub !== null &&
      isRunningSubscription(sub.state) &&
      accessUntil !== null &&
      afterMs < Date.parse(accessUntil) + 24 * hour
    ) {
      return later(new Date(afterMs + 10 * minute), stillRunning);
    }
    return undefined;
  },
});
