/**
 * Measuring and assets end to end over the sample world:
 * Numbers, NumberLineage, ProductNumbers, and ProductAssets.
 * Chapter 18a sections 9.5, 9.6, 12.1, and 12.2.
 */
import { endsWell, expect, people, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('reads Numbers, traces NumberLineage, opens ProductNumbers and ProductAssets, and keeps viewer read-only', async ({
  open,
  platform,
}) => {
  const viewer = await open(people.sam, { at: '/numbers' });
  await expect(viewer.getByTestId('matrix')).toBeVisible();
  await expect(viewer.getByTestId('rule')).toBeVisible();
  await viewer.close();

  const page = await open(people.dana, { at: '/numbers' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('matrix')).toBeVisible();
  await expect(page.getByTestId('collectors')).toBeVisible();
  await expect(page.getByTestId('rule')).toBeVisible();

  await page.goto(new URL('/numbers/lineage?metric=play.installs&product=pad&window=28d', page.url()).href);
  await expect(page.getByTestId('path')).toBeVisible();
  await expect(page.getByTestId('rows')).toBeVisible();
  await expect(page.getByTestId('meaning')).toBeVisible();

  await page.goto(new URL('/p/pad/numbers', page.url()).href);
  await expect(page.getByTestId('collectors')).toBeVisible();
  await expect(page.getByTestId('gaps')).toBeVisible();

  await page.goto(new URL('/p/pad/assets', page.url()).href);
  await expect(page.getByTestId('capture-plan')).toBeVisible();
  await expect(page.getByTestId('where-used')).toBeVisible();
  await expect(page.getByTestId('needs-work')).toBeVisible();

  await endsWell(platform, {
    operations: [],
    events: [],
    tasks: [],
    secrets: [],
  });
});
