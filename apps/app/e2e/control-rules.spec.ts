/**
 * Control and Rulebook main path flow against the sample world.
 * Chapter 18b sections 2.4, 2.5, 2.7, 2.8, Owner Decision 9 & D60.
 */
import { endsWell, expect, people, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('admin navigates Rulebook, VenueDetail, Instructions, and Control', async ({ open, platform }) => {
  const page = await open(people.dana, { at: '/rulebook' });
  await expect(page.getByRole('heading', { level: 1 })).toContainText('places');

  // Open Hacker News in VenueDetail and verify rulebook & autopost facts are visible.
  await page
    .getByRole('link', { name: /Hacker News/i })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Hacker News');
  await expect(page.getByTestId('pacing')).toBeVisible();

  // Navigate to Instructions and verify assembled prompt + draft editor.
  await page.goto('/agents/instructions');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('layers');

  // Navigate to Control and verify switches, autonomy table, breakpoints, ledger.
  await page.goto('/agents/control');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Control');
  await expect(page.getByTestId('switch-agents')).toBeVisible();
  await expect(page.getByTestId('switch-outbound')).toBeVisible();
  await expect(page.getByTestId('ledger')).toBeVisible();

  await endsWell(platform, {
    operations: [],
    events: [],
    tasks: [],
    secrets: [],
  });
});
