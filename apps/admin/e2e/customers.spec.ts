/** The platform's owner sets what one organization may use and see, and decides on its deletion. 18b section 5.2. */
import { codonic, endsWell, expect, staff, test, tidewater } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('a limit, a level and a switch of one organization are set, with a note', async ({ open, platform }) => {
  const page = await open(staff.owner, { at: '/customers' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('2 organizations use the platform.');
  await page.getByTestId(`org-${codonic.id}`).getByRole('link', { name: codonic.name, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/customers/${codonic.id}$`));
  await expect(page.getByTestId('one-organization')).toContainText('Dana Reyes');

  await page.getByTestId('change-products').click();
  await page.getByTestId('limit-value').fill('7');
  await page.getByTestId('limit-reason').fill('Two more are coming');
  await page.getByTestId('limit-set').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByText('The limit holds from now on.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('limit-products')).toContainText('Two more are coming');

  await page.getByTestId('change-evaluations').click();
  await page.getByTestId('subject-level').getByRole('combobox').selectOption({ label: 'Summaries' });
  await page.getByTestId('subject-reason').fill('To see the placeholder');
  await page.getByTestId('subject-set').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByText('What it sees changes at its next read.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('level-evaluations')).toContainText('Set for this subject');

  await page.getByTestId('set-cloud_signed_in').click();
  await page.getByTestId('switch-reason').fill('The runner is off at night');
  await page.getByTestId('switch-act').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('switched')).toBeVisible();

  await page.getByTestId('note-text').fill('Asked for seven products');
  await page.getByTestId('note-add').click();
  await expect(page.getByTestId('notes')).toContainText('Asked for seven products');
  await expect(page.getByTestId('changes')).toContainText('plan.limit_set');

  await endsWell(platform, {
    operations: ['plan.limit_set', 'level.override_set', 'switch.set', 'customer.note_add'],
    events: [],
    tasks: [],
    secrets: [],
  });
});

test('a request to delete an organization waits for the owner, who refuses it', async ({
  open,
  platform,
}) => {
  const at = `/customers/${tidewater.id}`;
  // An admin reads the request and cannot decide it.
  const admin = await open(staff.admin, { at });
  const row = admin.getByTestId('requests').getByRole('listitem').filter({ hasText: 'customer.delete' });
  await row.getByRole('button', { name: /^Read it/ }).click();
  await expect(admin.getByTestId('what-happens')).toBeVisible();
  await expect(admin.getByTestId('request-approve')).toBeDisabled();
  await admin.close();

  const page = await open(staff.owner, { at });
  await page
    .getByTestId('requests')
    .getByRole('button', { name: /^Read it/ })
    .click();
  await page.getByTestId('request-reason').fill('The walls are not proved yet');
  await page.getByTestId('request-reject').click();
  await expect(page.getByText('It is rejected, and nothing runs.')).toBeVisible();
  await expect(page.getByTestId('one-request')).toContainText('The walls are not proved yet');
  await page.keyboard.press('Escape');
  expect(await platform.app.find('organizations', tidewater.id)).toMatchObject({ name: tidewater.name });

  await endsWell(platform, {
    operations: ['approval.reject'],
    events: [],
    tasks: [],
    secrets: [],
    orgId: tidewater.id,
  });
});
