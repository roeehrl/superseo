/** Staff reviews routes, edits a draft route, and checks evaluations/shadow run. Chapter 18b sections 5.9–5.10. */
import { endsWell, expect, staff, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('staff opens AI routes, saves a route draft, and inspects evaluations and shadow run', async ({
  open,
  platform,
}) => {
  const support = await open(staff.support, { at: '/ai/routes' });
  await expect(support.getByTestId('task-drafter.write')).toBeVisible();
  await expect(support.getByTestId('save-draft')).toBeDisabled();
  await support.close();

  const page = await open(staff.admin, { at: '/ai/routes?task=drafter.write' });
  await expect(page.getByTestId('route-editor')).toBeVisible();
  await page.getByTestId('draft-note').fill('E2E draft verification');
  await page.getByTestId('save-draft').click();
  await expect(page.getByText(/Saved draft version/)).toBeVisible();

  await page.goto('/ai/evaluations?task=drafter.write');
  await expect(page.getByTestId('suites-card')).toBeVisible();
  await expect(page.getByTestId('suite-drafter.write')).toBeVisible();
  await expect(page.getByTestId('shadow')).toBeVisible();

  await endsWell(platform, {
    operations: ['model.route_draft_save'],
    events: [],
    tasks: [],
    secrets: [],
    orgId: null,
  });
});
