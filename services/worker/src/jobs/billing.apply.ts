/**
 * Asks the payment provider for the change of the paid plan that an owner approved. Chapter 20 section 3, chapter
 * 18b section 3.4. The id of the approval is the key of the write, so one yes is one change there however often
 * this runs. Our part, the plan and its limits, follows only when the provider has done its own.
 */
import {
  billingToAsk,
  paymentProvider,
  refuseBilling,
  settleBilling,
} from '@superseo/api/domain/controls/index';
import { ConnectorError, type ConnectorErrorKind } from '@superseo/connectors';
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { untilAnswered, waitsFor } from '../platform_upkeep_jobs/payments.ts';

/** The provider will say the same again, so the owner is told and decides. In our words: 18b section 3.4. */
const refusals: Partial<Record<ConnectorErrorKind, string>> = {
  invalid: 'The payment provider did not accept this change. Your plan and what you pay stay as they were.',
  forbidden: 'The payment provider does not allow this change. Your plan and what you pay stay as they were.',
  not_found:
    'The payment provider does not know this customer or this price. Your plan and what you pay stay as they were.',
};
/** An earlier try may have arrived although the last one did not, so this does not say that nothing was done. */
const notConfirmed =
  'The payment provider did not confirm this change in two weeks of tries. Your plan here stays as it was.';
/** Who never paid has no invoices here, also when a customer was made there. */
const whereToLook = {
  payer: 'Look at your invoices before you ask again.',
  firstTime: 'Look whether your card was charged before you ask again.',
};

export default defineJob({
  kind: 'billing.apply',
  payload: z.object({ org_id: z.uuid(), approval_id: z.uuid() }),
  // An open outcome may be a plan that is paid for, and the same key makes asking again harmless. So the change
  // stays on its way for as long as the end of a period does.
  retry: untilAnswered,
  async run(ctx, { org_id, approval_id }) {
    const asked = await ctx.inOrg(org_id, (call) => billingToAsk(call, approval_id));
    if (asked === null) return;
    let answer: unknown;
    try {
      ({ answer } = await ctx.ports.connectors.host.write(org_id, {
        connection_id: null,
        provider: paymentProvider,
        method: asked.method,
        args: asked.args,
        key: approval_id,
        signal: ctx.signal,
      }));
    } catch (error) {
      const wait = waitsFor(error, ctx.clock.now());
      if (wait !== null) return wait;
      const note = error instanceof ConnectorError ? refusals[error.kind] : undefined;
      if (note === undefined) throw error;
      await ctx.inOrg(org_id, (call) => refuseBilling(call, approval_id, note));
      ctx.log.warn({ approval_id, method: asked.method }, 'The payment provider refused a change of a plan');
      return;
    }
    await ctx.inOrg(org_id, (call) => settleBilling(call, approval_id, answer));
    ctx.log.info({ approval_id, method: asked.method }, 'A paid plan was changed');
  },
  async gaveUp(ctx, { org_id, approval_id }) {
    await ctx.inOrg(org_id, async (call) => {
      // Null: the change was settled, or there is another one since.
      if ((await billingToAsk(call, approval_id)) === null) return;
      const { billing_ref } = await call.trx
        .selectFrom('organizations')
        .select('billing_ref')
        .where('id', '=', org_id)
        .executeTakeFirstOrThrow();
      const look = billing_ref === null ? whereToLook.firstTime : whereToLook.payer;
      await refuseBilling(call, approval_id, `${notConfirmed} ${look}`);
      if (billing_ref === null) return;
      // What stands at the provider now is what the next request is measured by.
      await call.enqueue({ kind: 'billing.read', key: `billing.read:${org_id}` });
    });
  },
});
