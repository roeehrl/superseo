/**
 * Reads an organization's customer from NimerPay, keeps the copy of its state (plus price, card, unpaid bill,
 * pending/price changes, declined plan-change note, and billing contact), and fails loudly when NimerPay sells a
 * plan that has not been saved in the admin app. Decision D47, chapter 20 section 3.
 */
import { unsavedPlanMessage } from '@superseo/api/domain/controls/index';
import { z } from 'zod';
import { defineJob, GiveUpError } from '../define.ts';
import { syncCustomer, untilAnswered } from '../platform_upkeep_jobs/payments.ts';

export default defineJob({
  kind: 'billing.read',
  payload: z.object({ org_id: z.uuid() }),
  retry: untilAnswered,
  async run(ctx, { org_id }) {
    const result = await syncCustomer(ctx, org_id);
    if (result.state === 'waits') return result.until;
    if (result.state === 'ok' && result.kept.unsaved !== null) {
      throw new GiveUpError(unsavedPlanMessage(result.kept.unsaved, result.kept.unsaved_reason ?? 'missing'));
    }
    return undefined;
  },
});
