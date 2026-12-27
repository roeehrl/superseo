/** A provider refused its key, and a person connects it again. Chapter 21 section 16, chapter 24 section 8. */
import { buildConnection } from '../../../packages/testing/src/builders/connections_browser.ts';
import { buildProduct, buildProductSource } from '../../../packages/testing/src/builders/product.ts';
import { codonic, endsWell, expect, people, test } from './support/index.ts';

const key = 'made-up-bing-key-9f3c2b7a41d8';
const account = '258cad36b9eee22f1cfdeb4c239d26bb';

/** Bing with one verified site, for whoever has the key. */
const bing: typeof fetch = async (target) => {
  const url = new URL(target instanceof Request ? target.url : String(target));
  const isKnown = url.hostname === 'ssl.bing.com' && url.searchParams.get('apikey') === key;
  if (!isKnown) return Response.json({ ErrorCode: 3, Message: 'ERROR!!! InvalidApiKey' }, { status: 400 });
  return Response.json({
    d: url.pathname.endsWith('/GetUserSites')
      ? [{ AuthenticationCode: account.toUpperCase(), IsVerified: true, Url: 'https://mrfix.example/' }]
      : [],
  });
};
test.use({ platformOptions: { outside: bing } });

test('an admin gives a new key, and the connection is healthy again', async ({ open, platform }) => {
  const { build } = platform.app;
  const common = {
    org_id: codonic.id,
    owner_id: people.dana.membershipId,
    connected_by: people.dana.membershipId,
  };
  const lost = await buildConnection(build, {
    ...common,
    provider: 'bing_webmaster',
    kind: 'numbers',
    credential_kind: 'api_key',
    label: 'Bing Webmaster Tools',
    external_id: account,
    external_name: 'mrfix.example',
    state: 'lost',
  });
  const linkedin = await buildConnection(build, {
    ...common,
    provider: 'linkedin',
    kind: 'network',
    label: 'LinkedIn',
    external_id: 'dana',
    external_name: 'Dana Reyes',
    scopes: ['w_member_social'],
    can_write: true,
    access_ends_at: build.at(20 * 24 * 3_600_000),
    state: 'healthy',
  });
  const github = await buildConnection(build, {
    ...common,
    credential_kind: 'app_installation',
    label: 'GitHub App',
    external_id: '4711',
    external_name: 'codonic',
    scopes: ['contents:write', 'pull_requests:write'],
    can_write: true,
    state: 'healthy',
  });
  const product = await buildProduct(build, { org_id: codonic.id, key: 'mrfix', name: 'MrFix' });
  await buildProductSource(build, { org_id: codonic.id, product_id: product.id, connection_id: github.id });

  // Lin is a member: the page is theirs to read, and the repair is not.
  const lin = await open(people.lin, { at: '/connections' });
  await expect(lin.getByTestId('save-credential')).toBeDisabled();
  await expect(lin.getByTestId('repair')).toContainText('Needs an admin');
  await lin.close();

  const page = await open(people.dana, { at: '/connections' });
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText(
    '2 of 3 connections are healthy. Bing Webmaster Tools needs you. LinkedIn lapses first, on Mon 1 Feb.',
  );
  await expect(page.getByTestId(`connection-${linkedin.id}`)).toBeVisible();

  await page.getByTestId('field-api_key').fill('a-key-that-is-wrong');
  await page.getByTestId('save-credential').click();
  await expect(page.getByTestId('repair')).toContainText(/key/i);
  await expect(title).toContainText('needs you');

  await page.getByTestId('field-api_key').fill(key);
  await page.getByTestId('save-credential').click();
  await expect(title).toHaveText('All 3 connections are healthy. LinkedIn lapses first, on Mon 1 Feb.');
  expect(await platform.app.find('connections', lost.id)).toMatchObject({ state: 'healthy' });

  await page.getByRole('link', { name: 'Manage Bing Webmaster Tools' }).click();
  await expect(page.getByTestId('one-connection')).toContainText('mrfix.example');
  await page.getByTestId('remove').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByText(/^Bing Webmaster Tools is removed/)).toBeVisible();
  await expect(title).toHaveText('All 2 connections are healthy. LinkedIn lapses first, on Mon 1 Feb.');

  await endsWell(platform, {
    operations: ['connection.reconnect', 'connection.disconnect'],
    events: ['connection.healthy', 'connection.removed'],
    tasks: [],
    secrets: [key],
  });
});
