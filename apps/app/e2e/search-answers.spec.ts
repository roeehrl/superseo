/** Main path across Search, AI answers, Prompts, Sources, and Agent readiness. Chapter 18a section 10. */
import { sampleIds } from '../../../packages/testing/src/world/sample/index.ts';
import { endsWell, expect, people, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('opens search, AI answers, prompts, sources, and agent readiness over sample data', async ({
  open,
  platform,
}) => {
  const page = await open(people.dana, { at: '/p/mrfix/search' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('Speed, as visitors felt it')).toBeVisible();

  await page.goto('/p/mrfix/answers');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('sample-now')).toBeVisible();

  await page.goto(`/p/mrfix/answers/prompts/${sampleIds.prompts.shortlist}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('grid')).toBeVisible();

  await page.goto('/p/mrfix/answers/sources');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('export-sources')).toBeVisible();

  await page.goto('/p/hopsesh/answers/readiness');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('start-trial')).toBeVisible();

  await endsWell(platform, { operations: [], events: [], tasks: [], secrets: [] });
});
