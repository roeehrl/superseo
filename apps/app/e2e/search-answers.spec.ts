/** Main path across Search, AI answers, Prompts, Sources, and Agent readiness. Chapter 18a section 10. */
import { endsWell, expect, sampleIds, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('opens search, AI answers, prompts, sources, and agent readiness over sample data', async ({
  open,
  platform,
}) => {
  await open('/p/mrfix/search');
  await expect(platform.page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(platform.page.getByText('Speed, as visitors felt it')).toBeVisible();

  await open('/p/mrfix/answers');
  await expect(platform.page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(platform.page.getByTestId('sample-now')).toBeVisible();

  await open(`/p/mrfix/answers/prompts/${sampleIds.prompts.shortlist}`);
  await expect(platform.page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(platform.page.getByTestId('grid')).toBeVisible();

  await open('/p/mrfix/answers/sources');
  await expect(platform.page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(platform.page.getByTestId('export-sources')).toBeVisible();

  await open('/p/hopsesh/answers/readiness');
  await expect(platform.page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(platform.page.getByTestId('start-trial')).toBeVisible();

  await endsWell(platform);
});
