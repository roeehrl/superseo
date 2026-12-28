/** The admin app before the same platform as the main one. */
import { buildOf } from '../../../app/e2e/support/platform.ts';
import { deployedHeaders } from '../../../app/e2e/support/web-headers.ts';
import { apiOf, expect, origins, people, signInWithGoogle, staff, test } from './index.ts';

const host = (origin: string) => new URL(origin).host;

test('one of the staff signs in with Google and the admin app opens', async ({ page }) => {
  await page.goto('/sign-in');
  await signInWithGoogle(page, staff.owner, { app: 'admin', next: '/' });
  await expect(page).toHaveURL(`${origins.admin}/`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await page.context().cookies(apiOf.admin)).toMatchObject([
    { name: '__Host-superseo_admin_session', httpOnly: true, secure: true },
  ]);
});

test('a session of one app is none in the other', async ({ open }) => {
  const admin = await open(staff.owner);
  await expect(admin.getByRole('heading', { level: 1 })).toBeVisible();
  expect(new URL(admin.url()).origin).toBe(origins.admin);

  const main = await open(people.dana, { app: 'app' });
  await expect(main).toHaveURL(`${origins.app}/today`);
  await main.goto(`${origins.admin}/`);
  await expect(main).toHaveURL(new RegExp(`^${origins.admin}/sign-in`));
});

test('the headers of infra/web reach the browser, and hold for the admin app', async ({ page, problems }) => {
  const response = await page.goto('/sign-in');
  const sent = deployedHeaders([buildOf('admin'), host(apiOf.admin), host(origins.files)]);
  expect(sent.size).toBe(7);
  for (const [name, value] of sent) expect(response?.headers()[name], name).toBe(value);
  expect(problems.heard).toEqual([]);
});
