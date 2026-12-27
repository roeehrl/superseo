/**
 * Deletes the customer record at NimerPay after an organization is deleted here (D47, plan §4.4).
 * Uses `organization_id` (not `org_id`) so the job belongs to the platform and outlives the organization's rows.
 * The UTC day is part of each write key because NimerPay keeps a refusal under one key for ever.
 */
import { billingCatalogueKey, billingCatalogueSchema } from '@superseo/api/domain/controls/billing-shapes';
import { paymentProvider } from '@superseo/api/domain/controls/index';
import { ConnectorError } from '@superseo/connectors';
import { z } from 'zod';
import { defineJob } from '../define.ts';
import {
  customerReadAnswerSchema,
  isRunningSubscription,
  untilAnswered,
  waitsFor,
} from '../platform_upkeep_jobs/payments.ts';

const blockedCodes: ReadonlySet<string> = new Set(['payment_unresolved', 'disputed']);

export default defineJob({
  kind: 'billing.forget',
  payload: z.object({ organization_id: z.uuid() }),
  retry: untilAnswered,
  async run(ctx, { organization_id }) {
    const row = await ctx.asPlatform(({ trx }) =>
      trx
        .selectFrom('platform_settings')
        .select('value')
        .where('key', '=', billingCatalogueKey)
        .executeTakeFirst(),
    );
    if (row === undefined) return undefined;
    const catalogue = billingCatalogueSchema.parse(row.value);
    const system = catalogue.environment;
    const day = ctx.clock.now().toISOString().slice(0, 10);
    // Include the job attempt so retries after a cached refusal (payment_unresolved / disputed) get a fresh key.
    const attempt = ctx.attempt;
    const { host } = ctx.ports.connectors;

    try {
      await host.write(null, {
        provider: paymentProvider,
        connection_id: null,
        method: 'delete_customer',
        args: { system, organization_id },
        key: `customer.delete:${organization_id}:${day}:${attempt}`,
        signal: ctx.signal,
      });
      return undefined;
    } catch (error) {
      const wait = waitsFor(error, ctx.clock.now());
      if (wait !== null) return wait;

      if (error instanceof ConnectorError && error.code !== null && blockedCodes.has(error.code)) {
        // End any running subscription with its period so nothing more is charged while the payment/dispute clears.
        try {
          const { answer } = await host.read(null, {
            provider: paymentProvider,
            connection_id: null,
            method: 'customer',
            args: { system, organization_id },
            signal: ctx.signal,
          });
          const { customer } = customerReadAnswerSchema.parse(answer);
          const sub = customer?.subscription ?? null;
          if (sub !== null && isRunningSubscription(sub.state) && !sub.cancel_at_period_end) {
            try {
              await host.write(null, {
                provider: paymentProvider,
                connection_id: null,
                method: 'cancel_subscription',
                args: { system, subscription: sub.id, when: 'period_end' },
                key: `customer.cancel:${organization_id}:${day}:${attempt}`,
                signal: ctx.signal,
              });
            } catch (cancelError) {
              if (!(cancelError instanceof ConnectorError && cancelError.code === 'subscription_over')) {
                ctx.log.warn(
                  { organization_id, err: cancelError },
                  'Could not cancel the running subscription while forgetting a customer',
                );
              }
            }
          }
        } catch (readError) {
          ctx.log.warn(
            { organization_id, err: readError },
            'Could not read the customer while forgetting it',
          );
        }
      }
      throw error;
    }
  },
});
