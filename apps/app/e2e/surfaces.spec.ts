/**
 * S9 screens end to end over the sample world: stores, open source, communities, and opportunities.
 * Chapter 18a sections 10.6 to 10.8 and 11.1.
 */
import { endsWell, expect, people, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('a person reads Pad stores, hopsesh open source and communities, and opportunities', async ({
  open,
  platform,
}) => {
  const viewer = await open(people.sam, { at: '/p/pad/stores' });
  await expect(viewer.getByTestId('listing-app_store')).toBeVisible();
  await viewer.goto(new URL('/opportunities', viewer.url()).href);
  await expect(viewer.getByRole('heading', { level: 1 })).toBeVisible();
  await viewer.close();

  const page = await open(people.dana, { at: '/p/pad/stores' });
  await expect(page.getByTestId('listing-app_store')).toBeVisible();
  await expect(page.getByTestId('listing-google_play')).toBeVisible();

  await page.goto(new URL('/p/hopsesh/oss', page.url()).href);
  await expect(page.getByTestId('stars')).toBeVisible();
  await expect(page.getByTestId('traffic')).toBeVisible();

  await page.goto(new URL('/p/hopsesh/communities', page.url()).href);
  await expect(page.getByTestId('map')).toBeVisible();

  await page.goto(new URL('/opportunities', page.url()).href);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await endsWell(platform, {
    operations: [],
    events: [],
    tasks: [],
    secrets: [],
  });
});
