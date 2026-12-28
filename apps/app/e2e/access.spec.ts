/** The way in: with Google, with a link by mail, with an invitation, and the way in of a coding agent. */
import { createHash } from 'node:crypto';
import { codonic, endsWell, expect, origins, people, pickAccount, test } from './support/index.ts';

const linkIn = (text: string | undefined): string => {
  const found = /https:\/\/\S+token=\S+/.exec(text ?? '')?.[0];
  if (found === undefined) throw new Error('The mail has no link');
  return found;
};
const tokenIn = (link: string) => new URL(link).searchParams.get('token') ?? '';

test('a person who turned back at Google signs in with it, and lands where they were going', async ({
  open,
  platform,
}) => {
  const page = await open(null, { at: '/settings/operations?group=draft' });
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await page.getByRole('button', { name: /Google/ }).click();
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page.getByTestId('sign-in-failed')).toBeVisible();
  await page.getByRole('button', { name: /Google/ }).click();
  await pickAccount(page, people.dana);
  await expect(page).toHaveURL(`${origins.app}/settings/operations?group=draft`);
  await expect(page.getByTestId('group-draft')).toBeVisible();
  await endsWell(platform, { operations: [], events: [], tasks: [], secrets: [] });
});

test('a link of an email needs a press, and works once', async ({ open, platform }) => {
  const page = await open(null, { at: '/sign-in' });
  await page.getByRole('textbox').fill(people.lin.email);
  await page.getByRole('textbox').press('Enter');
  await expect(page.getByTestId('link-sent')).toBeVisible();
  await platform.settle();
  const link = linkIn(platform.fakes.mail.sent.at(-1)?.text);
  await page.goto(link);
  // The token is out of the address before anything was pressed.
  await expect(page).toHaveURL(`${origins.app}/sign-in/link`);
  await page.getByTestId('finish').click();
  await expect(page.getByRole('navigation').first()).toBeVisible();
  await expect(page).not.toHaveURL(/sign-in/);

  const again = await open(null, { at: new URL(link).pathname + new URL(link).search });
  await again.getByTestId('finish').click();
  // It is another browser too, and that is said first. Nothing changed in the meantime.
  await expect(again.getByRole('heading', { level: 1 })).toHaveText(
    'This link does not work in this browser',
  );
  await expect(again.getByTestId('link-refused')).toHaveText(
    'It is a link of another browser. Nobody was signed in. Open the link in the browser that asked for it, or ask for a new one here.',
  );

  // Used, in the browser that asked for it. The server forgot that it asked, and may say so.
  await page.goto(link);
  await page.getByTestId('finish').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    /^This link (no longer works|does not work in this browser)$/,
  );
  await endsWell(platform, { operations: [], events: [], tasks: [], secrets: [tokenIn(link)] });
});

test('an invited person opens the mail, signs in and joins', async ({ open, platform }) => {
  const ida = { email: 'ida@newcomer.example', name: 'Ida Berg' };
  platform.fakes.googlePage.add({ sub: 'google ida', hd: 'newcomer.example', ...ida });
  await platform.app.as.owner.ok('member.invite', { email: ida.email, role: 'member' });
  await platform.settle();
  const link = linkIn(platform.fakes.mail.sent.at(-1)?.text);
  const page = await open(null, { at: new URL(link).pathname + new URL(link).search });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Codonic invites you');
  await expect(page.getByTestId('invitation')).toContainText(ida.email);
  // Somebody else is told whose it is, and by the real answer of the server.
  const other = await open(people.sam, { at: new URL(link).pathname + new URL(link).search });
  await other.getByRole('button', { name: /Join/ }).click();
  await expect(other.getByTestId('accept-refused')).toHaveText(
    `This invitation is for another addressSign in with ${ida.email} to accept this invitation.`,
  );
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await page.getByRole('link', { name: ida.email }).click();
  await page.getByRole('button', { name: /Join/ }).click();
  await expect(page).not.toHaveURL(/sign-in/);
  await endsWell(platform, {
    operations: ['member.invite', 'member.invite_accept'],
    events: [],
    tasks: [],
    secrets: [tokenIn(link)],
  });
});

test('an admin reads the catalog and the log, and exports the log', async ({ open, platform }) => {
  await platform.app.agent.operate.ok('product.list', {});
  const page = await open(people.dana, { at: '/settings/operations' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    /^\d+ operations\. A coding agent can call \d+ of them\.$/,
  );
  await page.getByRole('searchbox').fill('autonomy_set');
  await page.getByTestId('operation-settings.autonomy_set').getByRole('button').first().click();
  await expect(page.getByTestId('operation')).toContainText('POST /v1/settings/autonomy_set');
  await page.getByTestId('operation').getByRole('button', { name: 'Close' }).click();

  await page.getByRole('link', { name: 'Who called what' }).click();
  await expect(page).toHaveURL(`${origins.app}/settings/access-log`);
  await expect(page.getByTestId('calls')).toContainText('product.list');

  await page.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('button', { name: 'Start the export' }).click();
  await expect(page.getByText('The export is being made. It is listed on Data.')).toBeVisible();
  await page.getByTestId('export-dialog').getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Read it again' }).click();
  // The export itself is a change, and so it is a row of the log.
  await expect(page.getByTestId('changes')).toContainText('org.export_start');

  await page.getByRole('searchbox', { name: 'Operation' }).fill('product.li');
  await page.getByRole('button', { name: 'product.list' }).click();
  await expect(page.getByTestId('no-rows')).toBeVisible();
  await expect(page.getByTestId('calls')).toContainText('product.list');
  await endsWell(platform, { operations: ['org.export_start'], events: [], tasks: [], secrets: [] });
});

test('a member reads the calls of their own logins, and nobody else’s', async ({ open, platform }) => {
  // The login is that of the owner.
  await platform.app.agent.operate.ok('product.list', {});
  const page = await open(people.lin, { at: '/settings/access-log' });
  await expect(page.getByTestId('needs-admin')).toContainText('The full log needs an admin.');
  await expect(page.getByTestId('calls')).toContainText('No agent login of yours called in this range.');
  await expect(page.getByTestId('changes')).toHaveCount(0);
  await endsWell(platform, { operations: [], events: [], tasks: [], secrets: [] });
});

test('a person approves a coding agent on the page of the API', async ({ open, platform }) => {
  const callback = 'http://127.0.0.1:53682/callback';
  const registered = await platform.fetch(`${origins.api}/oauth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Example Agent', redirect_uris: [callback] }),
  });
  const { client_id } = (await registered.json()) as { client_id: string };
  const address = new URL(`${origins.api}/oauth/authorize`);
  for (const [name, value] of Object.entries({
    response_type: 'code',
    client_id,
    redirect_uri: callback,
    code_challenge: createHash('sha256').update('v'.repeat(64)).digest('base64url'),
    code_challenge_method: 'S256',
    state: 'state-1',
    scope: 'superseo.operate',
    resource: `${origins.api}/mcp`,
  }))
    address.searchParams.set(name, value);
  const page = await open(people.dana, { at: '/settings/operations' });
  await page.goto(address.href);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'A coding agent wants to work in Codonic as you.',
  );
  await expect(page.getByText('30 days', { exact: true })).toBeVisible();
  await expect(page.getByText('anyone can give a client any name')).toBeVisible();
  // Nothing listens on the port here. That the browser goes there with the code is what the page promises.
  const back = page.waitForRequest((request) => request.url().startsWith(callback));
  await page.getByRole('button', { name: /Approve at Operate/ }).click();
  const code = new URL((await back).url()).searchParams.get('code') ?? '';
  expect(code).not.toBe('');
  await endsWell(platform, {
    operations: ['mcp.login_approve'],
    events: ['login.approved'],
    tasks: [],
    secrets: [code],
    orgId: codonic.id,
  });
});
