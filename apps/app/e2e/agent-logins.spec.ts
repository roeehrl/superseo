/** A person watches a coding agent, ends its login, and makes a token for a script. Chapter 24 sections 4 and 5. */
import { endsWell, expect, origins, people, test } from './support/index.ts';

test('a login that a person ends works no more, and a token works until it is revoked', async ({
  open,
  platform,
  problems,
}) => {
  // The menu counts from operations of other groups, and a release for development answers 501 for one it has not.
  problems.allow(/status of 501/);
  const { app } = platform;
  await app.agent.administer.ok('product.list', {});
  const page = await open(people.dana, { at: '/settings/agent-logins' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('3 coding agents work in Codonic as you.');
  // The level of the login, as the server counts it.
  await expect(page.getByTestId('level-administer')).toContainText('This login');

  await page.getByRole('button', { name: 'End the login' }).first().click();
  await expect(page.getByText('The login has ended. The next call of the agent is refused.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('2 coding agents work in Codonic as you.');
  await expect(page.getByText('Dana Reyes ended it.')).toBeVisible();

  await page.getByRole('button', { name: 'New token' }).click();
  await page.getByTestId('token-label').fill('Weekly export');
  await page.getByRole('button', { name: 'Make the token' }).click();
  const shown = page.getByTestId('new-token').getByText(/^sseo_pat_/);
  await expect(shown).toBeVisible();
  const token = (await shown.innerText()).trim();
  await page.getByRole('button', { name: 'I have copied it' }).click();
  await expect(page.getByText(token)).toHaveCount(0);

  const ask = async () =>
    (
      await platform.fetch(`${origins.api}/v1/product/list`, {
        headers: { authorization: `Bearer ${token}` },
      })
    ).status;
  expect(await ask()).toBe(200);
  await page.getByRole('button', { name: 'Revoke Weekly export' }).click();
  await expect(page.getByText(/^The token is revoked/)).toBeVisible();
  expect(await ask()).toBe(401);

  await endsWell(platform, {
    operations: ['mcp.login_end', 'mcp.token_create', 'mcp.token_revoke'],
    events: ['login.ended'],
    tasks: [],
    secrets: [token],
  });
});
