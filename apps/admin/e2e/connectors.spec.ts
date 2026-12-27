/** The platform's owner sets the key of an app, shares its quota and turns it off. Chapter 18b section 5.7. */
import { codonic, endsWell, expect, staff, test, tidewater } from './support/index.ts';

const secret = 'a-made-up-client-secret-7d41';

/** Google, which knows the client and not the grant that the check asks with. */
const googleTakesIt: typeof fetch = async () => Response.json({ error: 'invalid_grant' }, { status: 400 });
test.use({ platformOptions: { outside: googleTakesIt } });

test('an app gets its key, a quota near its end is shared, and the app is turned off for all', async ({
  open,
  platform,
}) => {
  const pool = platform.app.database.pool('superseo_owner');
  const { rows } = await pool.query("select id from provider_apps where provider = 'google' and host = ''");
  const google: string = rows[0].id;
  const use = [
    {
      name: 'YouTube',
      used: 8_500,
      limit: 10_000,
      unit: 'units today',
      resets_at: '2027-01-13T08:00:00.000Z',
      top: [
        { org_id: codonic.id, used: 5_000 },
        { org_id: tidewater.id, used: 3_500 },
      ],
    },
  ];
  const nearItsEnd = () =>
    pool.query('select app.record_provider_app_quota($1, $2::jsonb)', [google, JSON.stringify(use)]);
  await nearItsEnd();

  // Support reads all of it and changes nothing.
  const support = await open(staff.support, { at: `/connectors?connector=${google}` });
  await expect(support.getByTestId('one-connector')).toBeVisible();
  await expect(support.getByTestId('save-key')).toBeDisabled();
  await support.close();

  const page = await open(staff.owner, { at: '/connectors' });
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    '0 of 1 provider apps that are ready answer.',
  );
  const row = page.getByTestId(`connector-${google}`);
  await expect(row).toContainText('Most of it: Codonic (5,000) and Tidewater (3,500)');
  await row.getByRole('link', { name: 'Manage Google OAuth client' }).click();

  await page.getByTestId('key-client_id').fill('the-client');
  await page.getByTestId('key-client_secret').fill(secret);
  await page.getByTestId('save-key').click();
  await expect(page.getByText('The key is saved. A check runs with it.')).toBeVisible();
  await expect(page.getByTestId('key-client_secret')).toHaveValue('');
  await expect(row).toContainText('Set 12 Jan 2027');
  // The page tells of the check that runs with a new key without a press.
  await platform.settle();
  await platform.advance(60_000);
  await expect(row).toContainText('Answering');

  // The check counted what was called, which in this test is nothing.
  await nearItsEnd();
  await page.reload();
  await page.getByRole('button', { name: 'Give Codonic a share' }).click();
  await page.getByTestId(`share-${codonic.id}`).fill('60');
  await page.getByTestId('save-shares').click();
  await expect(page.getByText('The shares hold from now on.')).toBeVisible();

  await page.getByTestId('switch-reason').fill('Google asks for a review');
  await page.getByTestId('turn-off').click();
  await expect(page.getByTestId('confirm')).toContainText('Nothing uses Google OAuth client');
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByText('It is off. What needs it waits.')).toBeVisible();
  await expect(row).toContainText('Off');
  expect(await platform.app.find('provider_apps', google)).toMatchObject({ is_enabled: false });

  await endsWell(platform, {
    operations: ['connector.key_set', 'connector.quota_set', 'connector.disable'],
    events: [],
    tasks: [],
    secrets: [secret],
    orgId: null,
  });
});
