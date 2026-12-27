/**
 * Learning screens end to end over the sample world:
 * Insights, Revision, Knowledge, and Lessons.
 * Chapter 18a sections 12.3–12.6, §14 rows 11, 12, 14, 21, and 39.
 */
import { sampleIds } from '../../../packages/testing/src/world/sample/index.ts';
import { endsWell, expect, people, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('reads Insights, Revision, Knowledge, and Lessons over the sample world', async ({ open, platform }) => {
  const viewer = await open(people.sam, { at: '/insights' });
  await expect(viewer.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(viewer.getByTestId('filter-state')).toBeVisible();
  await viewer.close();

  const page = await open(people.dana, { at: '/insights' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('mechanism-checks')).toBeVisible();
  await expect(page.getByTestId('earlier-insights')).toBeVisible();
  await expect(page.getByTestId('next-readings')).toBeVisible();

  await page.goto(new URL(`/revisions/${sampleIds.revisions.move_effort}`, page.url()).href);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('diff')).toBeVisible();
  await expect(page.getByTestId('checks')).toBeVisible();
  await expect(page.getByTestId('default')).toBeVisible();

  await page.goto(new URL('/knowledge', page.url()).href);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('changed-lately')).toBeVisible();
  await expect(page.getByTestId('own-say')).toBeVisible();

  await page.goto(new URL('/lessons', page.url()).href);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('lesson-steps')).toBeVisible();
  await expect(page.getByTestId('shared-record')).toBeVisible();

  await endsWell(platform, {
    operations: [],
    events: [],
    tasks: [],
    secrets: [],
  });
});
