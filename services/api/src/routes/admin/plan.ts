import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/admin/plan';
import { adminRoutes } from '../../declare.ts';
import { sayLimitSet, sayPlanAssign, setLimit, setPlan } from '../../domain/controls/customer-plan.ts';
import { isSoldPlan, readCatalogue } from '../../domain/controls/payments.ts';
import { savePlan, showPlans } from '../../domain/controls/plans.ts';

export default adminRoutes(contracts, {
  'plan.list': {
    async run(ctx) {
      return { plans: await showPlans(ctx) };
    },
  },

  'plan.save': {
    async run(ctx, input) {
      // The setting level.default keeps the level of every other plan under this word.
      if (input.key === 'default') throw refuse.invalid('key', 'No plan can be named "default".');
      if (input.is_offered) {
        const catalogue = await readCatalogue(ctx.trx);
        if (!isSoldPlan(catalogue, input.key)) {
          throw refuse.invalid(
            'is_offered',
            `NimerPay does not sell ${input.key}. Put it into billing/catalogue.yaml and send it first.`,
          );
        }
      }
      return savePlan(ctx, input);
    },
  },

  'plan.assign': {
    would: (ctx, input) => sayPlanAssign(ctx, input.plan),
    run: (ctx, input) => setPlan(ctx, input),
  },

  'plan.limit_set': {
    would: (ctx, input) => sayLimitSet(ctx, input.key, input.value),
    run: (ctx, input) => setLimit(ctx, input),
  },
});
