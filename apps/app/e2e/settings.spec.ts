/** Main-path flow through Settings, Data, and Notifications against the real API over the sample world. */
import { endsWell, expect, people, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('an owner reviews Settings, updates approval expiry, inspects Data and Notifications', async ({
  open,
  platform,
}) => {
  const page = await open(people.dana, { at: '/settings' });
  await expect(page.getByRole('heading', { level: 1 })).toContainText('people work here');
  await expect(page.getByTestId('billing')).toBeVisible();
  await expect(page.getByTestId('approver-rule')).toBeVisible();

  await page.getByTestId('approval-expiry-input').fill('10');
  await page.getByTestId('approval-expiry-save').click();
  await expect(page.getByText('Approval request wait is updated.')).toBeVisible();

  await page.goto('/settings/data');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ask your own data');
  await expect(page.getByTestId('kept-card')).toBeVisible();

  await page.goto('/settings/notifications');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Only a stop may wake you');
  await expect(page.getByTestId('schedule')).toBeVisible();
  await expect(page.getByTestId('backup-person')).toBeVisible();

  await endsWell(platform, {
    operations: ['settings.approval_expiry_set'],
    events: [],
    tasks: [],
    secrets: [],
  });
});
