/**
 * Reads what NimerPay sells and at which price, and keeps `platform_settings` `billing.catalogue` (D47, plan §4.3).
 * Refuses to switch from live to sandbox or to another product while any live customer copy exists. When the system
 * changes, queues `billing.read` for every organization with a `billing_ref`.
 */
import { keepCatalogue, paymentProvider } from '@superseo/api/domain/controls/index';
import { nimerpayAnswers } from '@superseo/api/domain/controls/payments';
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { waitsFor } from '../platform_upkeep_jobs/payments.ts';

export default defineJob({
  kind: 'billing.catalogue',
  payload: z.object({}),
  async run(ctx) {
    const { host } = ctx.ports.connectors;
    const to = { provider: paymentProvider, connection_id: null, args: {}, signal: ctx.signal } as const;
    let rawProduct: unknown;
    let rawCatalogue: unknown;
    try {
      ({ answer: rawProduct } = await host.read(null, { ...to, method: 'product' }));
      ({ answer: rawCatalogue } = await host.read(null, { ...to, method: 'catalogue' }));
    } catch (error) {
      const wait = waitsFor(error, ctx.clock.now());
      if (wait !== null) return wait;
      throw error;
    }
    const product = nimerpayAnswers.product.parse(rawProduct);
    const catalogue = nimerpayAnswers.catalogue.parse(rawCatalogue);
    const saved = await ctx.asPlatform((call) => keepCatalogue(call, { product, catalogue }));
    ctx.log.info(saved, 'The billing catalogue was read');
    return undefined;
  },
});
