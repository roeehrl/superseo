/**
 * Asks NimerPay to cancel a paid plan at period end, or to take that cancellation back, after an owner approved it.
 * Chapter 20 section 3, D47. Starting or changing to another plan happens on NimerPay's page alone.
 *
 * The write uses the approval's key (`<approval_id>`, or `<approval_id>:<n>` when NimerPay keeps a broken key as
 * `idempotency_in_progress` or `internal_error`, up to four keys). After the write succeeds, the customer is read and
 * kept so `keepCustomer` updates the copy and clears `billing_change`.
 */
import {
  billingToAsk,
  nextBillingKey,
  paymentProvider,
  refuseBilling,
} from '@superseo/api/domain/controls/index';
import { ConnectorError, type ConnectorErrorKind } from '@superseo/connectors';
import { sql } from 'kysely';
import { z } from 'zod';
import { defineJob, later } from '../define.ts';
import { isBrokenKeyError, syncCustomer, untilAnswered, waitsFor } from '../platform_upkeep_jobs/payments.ts';

const minute = 60_000;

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
const whereToLook = {
  payer: 'Look at your invoices before you ask again.',
  firstTime: 'Look whether your card was charged before you ask again.',
};

const alreadyDoneCodes: ReadonlySet<string> = new Set(['subscription_over', 'not_canceling']);

export default defineJob({
  kind: 'billing.apply',
  payload: z.object({ org_id: z.uuid(), approval_id: z.uuid() }),
  retry: untilAnswered,
  async run(ctx, { org_id, approval_id }) {
    const asked = await ctx.inOrg(org_id, (call) => billingToAsk(call, approval_id));
    if (asked === null) return undefined;

    try {
      await ctx.ports.connectors.host.write(org_id, {
        connection_id: null,
        provider: paymentProvider,
        method: asked.method,
        args: asked.args,
        key: asked.key,
        signal: ctx.signal,
      });
    } catch (error) {
      if (isBrokenKeyError(error)) {
        const read = await syncCustomer(ctx, org_id);
        if (read.state === 'waits') return read.until;
        const still = await ctx.inOrg(org_id, (call) => billingToAsk(call, approval_id));
        if (still === null) return undefined;
        const next = await ctx.inOrg(org_id, (call) => nextBillingKey(call, approval_id));
        if (next === null) {
          await ctx.inOrg(org_id, (call) =>
            refuseBilling(call, approval_id, `${notConfirmed} ${whereToLook.payer}`),
          );
          ctx.log.error(
            {
              approval_id,
              method: asked.method,
              code: error instanceof ConnectorError ? error.code : undefined,
            },
            'The payment provider kept four write keys as broken',
          );
          return undefined;
        }
        return later(
          new Date(ctx.clock.now().getTime() + minute),
          'Retrying with a new write key after the payment provider kept the previous one broken',
        );
      }

      const wait = waitsFor(error, ctx.clock.now());
      if (wait !== null) return wait;

      if (error instanceof ConnectorError && error.code !== null && alreadyDoneCodes.has(error.code)) {
        const read = await syncCustomer(ctx, org_id);
        if (read.state === 'waits') return read.until;
        const still = await ctx.inOrg(org_id, (call) => billingToAsk(call, approval_id));
        if (still === null) return undefined;
        await ctx.inOrg(org_id, (call) => refuseBilling(call, approval_id, refusals.invalid as string));
        ctx.log.warn(
          { approval_id, method: asked.method, code: error.code },
          'The payment provider refused a change of a plan',
        );
        return undefined;
      }

      const note = error instanceof ConnectorError ? refusals[error.kind] : undefined;
      if (note === undefined) throw error;
      await ctx.inOrg(org_id, (call) => refuseBilling(call, approval_id, note));
      ctx.log.warn({ approval_id, method: asked.method }, 'The payment provider refused a change of a plan');
      return undefined;
    }

    const read = await syncCustomer(ctx, org_id);
    if (read.state === 'waits') return read.until;
    // The write succeeded: if a simultaneous change on NimerPay's page kept `billing_change` waiting, clear it.
    await ctx.inOrg(org_id, (call) =>
      sql`
        update organizations
        set billing_change = null
        where id = ${org_id}
          and billing_change ->> 'approval_id' = ${approval_id}
          and billing_change ->> 'state' = 'waiting'`.execute(call.trx),
    );
    ctx.log.info({ approval_id, method: asked.method }, 'A paid plan change was applied');
    return undefined;
  },
  async gaveUp(ctx, { org_id, approval_id }) {
    await ctx.inOrg(org_id, async (call) => {
      if ((await billingToAsk(call, approval_id)) === null) return;
      const { billing_ref } = await call.trx
        .selectFrom('organizations')
        .select('billing_ref')
        .where('id', '=', org_id)
        .executeTakeFirstOrThrow();
      const look = billing_ref === null ? whereToLook.firstTime : whereToLook.payer;
      await refuseBilling(call, approval_id, `${notConfirmed} ${look}`);
      if (billing_ref === null) return;
      await call.enqueue({
        kind: 'billing.read',
        payload: { org_id },
        key: `billing.read:${org_id}`,
      });
    });
  },
});
