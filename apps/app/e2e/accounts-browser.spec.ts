/** Accounts and BrowserSession main path over the sample world. Chapter 18b sections 3.2 and 3.3. */
import { sampleIds } from '../../../packages/testing/src/world/sample/index.ts';
import { endsWell, expect, people, test } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('an admin inspects accounts and opens a held browser session', async ({ open, platform }) => {
  const page = await open(people.dana, { at: '/accounts' });
  await expect(page.getByTestId(`account-${sampleIds.accounts.google_play_codonic}`)).toBeVisible();
  await expect(page.getByTestId(`session-${sampleIds.sessions.console_read}`)).toBeVisible();
  await expect(page.getByTestId(`runner-${sampleIds.runners.office}`)).toBeVisible();

  await page
    .getByTestId(`session-${sampleIds.sessions.console_read}`)
    .getByRole('link', { name: /Open/ })
    .click();
  await expect(page.getByTestId('take-over')).toBeVisible();
  await expect(page.getByTestId('sites')).toContainText('play.google.com');
  await expect(page.getByTestId('step-1')).toBeVisible();

  await page.getByTestId('take-over').click();
  await expect(page.getByTestId('hand-back')).toBeVisible();
  await page.getByTestId('hand-back').click();
  await expect(page.getByText('Handed back. The Operator goes on.')).toBeVisible();

  await endsWell(platform, {
    operations: ['browser.handoff_take', 'browser.handoff_return'],
    events: ['handoff.taken', 'handoff.returned'],
    tasks: [],
    secrets: [],
  });
});
