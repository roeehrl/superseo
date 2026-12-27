/**
 * One product end to end over the sample world: overview, profile & facts, plan, and campaign.
 * Chapter 18a sections 9.1 to 9.4.
 */
import { sampleIds } from '../../../packages/testing/src/world/sample/index.ts';
import { endsWell, expect, people, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('a person reads MrFix across overview, profile, plan and campaign, and viewer cannot write', async ({
  open,
  platform,
}) => {
  const viewer = await open(people.sam, { at: '/p/mrfix' });
  await expect(viewer.getByTestId('rose')).toBeVisible();
  await expect(viewer.getByTestId('pause')).toBeDisabled();
  await viewer.goto(new URL('/p/mrfix/campaigns', viewer.url()).href);
  await expect(viewer.getByTestId('new-campaign')).toBeDisabled();
  await viewer.close();

  const page = await open(people.dana, { at: '/p/mrfix' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('rose')).toBeVisible();
  await expect(page.getByTestId('runs-alone').first()).toBeVisible();
  await expect(page.getByTestId('funnel')).toBeVisible();

  await page.goto(new URL('/p/mrfix/profile', page.url()).href);
  await expect(page.getByTestId('two-lists')).toBeVisible();
  await expect(page.getByTestId('fact-sheet')).toBeVisible();
  await expect(page.getByTestId('never-say')).toBeVisible();
  await expect(page.getByTestId('audiences')).toBeVisible();
  await expect(page.getByTestId('sources')).toBeVisible();

  await page.goto(new URL('/p/mrfix/plan', page.url()).href);
  await expect(page.getByTestId('record')).toBeVisible();
  await expect(page.getByTestId('state-filter')).toBeVisible();

  await page.goto(new URL(`/p/mrfix/campaigns/${sampleIds.campaigns.small_studios}`, page.url()).href);
  await expect(page.getByTestId('campaign-switcher')).toBeVisible();
  await expect(page.getByTestId('venues')).toBeVisible();
  await expect(page.getByTestId('tasks')).toBeVisible();
  await expect(page.getByTestId('audience')).toBeVisible();
  await expect(page.getByTestId('revisions')).toBeVisible();
  await expect(page.getByTestId('results')).toBeVisible();

  await endsWell(platform, {
    operations: [],
    events: [],
    tasks: [],
    secrets: [],
  });
});
