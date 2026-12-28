/** Platform admin main path across Support, Records, Runners, and AI. Chapter 18b sections 5.4-5.6, 5.8. */
import { endsWell, expect, staff, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('owner reads support, records, runners, and AI screens cleanly', async ({ open, platform }) => {
  const support = await open(staff.owner, { at: '/support' });
  await expect(support.getByTestId('rules')).toBeVisible();
  await expect(support.getByRole('heading', { level: 1 })).toBeVisible();
  await support.close();

  const records = await open(staff.owner, { at: '/records' });
  await expect(records.getByRole('heading', { level: 1 })).toContainText(
    'Every change is on record, with both identities.',
  );
  await records.close();

  const runners = await open(staff.owner, { at: '/runners' });
  await expect(runners.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(runners.getByTestId('runner-policy')).toBeVisible();
  await runners.close();

  const ai = await open(staff.owner, { at: '/ai' });
  await expect(ai.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(ai.getByTestId('spend')).toBeVisible();
  await ai.close();

  await endsWell(platform, {
    operations: [],
    events: [],
    tasks: [],
    secrets: [],
    orgId: null,
  });
});
