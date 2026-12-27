/** What the payment provider can sell has to fit the answers about plans: chapter 20 section 3, D47. */
import { describe, expect, it } from 'vitest';
import planContracts, { planSchema } from '../src/ops/admin/plan.ts';
import billingContracts, { offeredPlanSchema } from '../src/ops/main/billing.ts';

const { operations: plan } = planContracts;
const { operations: billing } = billingContracts;

/** The provider takes a hyphen, a digit in front and up to 64 characters. A plan here has none of these. */
const soldKeys = ['team-2', '2x', 'a'.repeat(64)];
const free = { amount_cents: 0, currency: 'USD', per: 'month', tax: null };
const sold = {
  key: 'solo',
  name: 'Solo',
  prices: [{ ...free, amount_cents: 1900, tax: 'added' }],
  is_offered: false,
  is_sold: true,
  limits: [],
  starting_level: planSchema.shape.starting_level.options[0],
  organizations: 0,
  changed_by: null,
  changed_at: null,
};

describe('a plan that the provider sells under a key that no plan here can have', () => {
  it.each(soldKeys)('is in the list of plans and among the changes that wait: %s', (key) => {
    const { output } = plan['plan.list'];
    expect(output.safeParse({ plans: [sold, { ...sold, key }] }).error).toBeUndefined();

    const { payment, plan_waits } = billing['billing.get'].output.shape;
    const next = { key, name: 'Team', per: 'month', on: '2027-02-01' };
    expect(payment.shape.pending_change.safeParse(next).error).toBeUndefined();
    expect(plan_waits.safeParse({ key, name: 'Team' }).error).toBeUndefined();
  });
  it.each(soldKeys)('cannot be asked for, saved or assigned: %s', (key) => {
    expect(plan['plan.save'].input.shape.key.safeParse(key).success).toBe(false);
    expect(plan['plan.assign'].input.shape.plan.safeParse(key).success).toBe(false);
    expect(billing['billing.plan_change'].input.shape.plan.safeParse(key).success).toBe(false);
  });
});

describe('a price of 0', () => {
  it('fits wherever a price is shown, and one below it does not', () => {
    const offered = (amount_cents: number) =>
      offeredPlanSchema.safeParse({
        key: 'solo',
        name: 'Solo',
        prices: [{ ...free, amount_cents }],
        limits: [],
      }).success;
    expect(offered(0)).toBe(true);
    expect(offered(-1)).toBe(false);
  });
});
