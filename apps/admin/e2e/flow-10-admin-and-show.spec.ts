/**
 * Flow 10 (Admin evaluation gate, `kill.outbound` stopping outbound sends, and `support.view_as_start`
 * recorded in customer AccessLog) and Parity Check 6 (built-app `superseoadmin_gui_show` sweep across
 * every `can_be_shown` admin screen).
 * Chapter 26 section 11 flow 10, chapter 18b sections 4.6, 5.1, 5.4, 5.9.
 */
import { adminScreenManifest } from '../../../packages/api-contract/src/screens/index.ts';
import { createFakeMcpClient } from '../../../packages/testing/src/fakes/mcp-client.ts';
import { createTestIds } from '../../../packages/testing/src/ids.ts';
import { tokenOf } from '../../../packages/testing/src/world/index.ts';
import { sampleIds } from '../../../packages/testing/src/world/sample/index.ts';
import { codonic, endsWell, expect, minutes, origins, people, staff, test } from './support/index.ts';

test.describe.configure({ timeout: 180_000 });

test.use({ platformOptions: { sample: true } });

interface GuiShowAnswer {
  readonly data?: {
    readonly shown?: boolean;
    readonly answer?: string;
    readonly text?: string;
  };
  readonly show?: {
    readonly link?: string;
  };
}

test('Flow 10: eval gate blocks model.route_set, kill.outbound holds sends, and view_as logs in AccessLog', async ({
  open,
  platform,
}) => {
  // 1. Staff attempts `model.route_set` without a passing evaluation run ID -> refused by the evaluation gate.
  const live = await platform.app.staff.admin.ok('model.route_get', { task: 'reviewer.check' });
  const draftPairs = [...live.route.pairs].reverse().map((pair) => ({
    provider: pair.provider as 'anthropic' | 'gemini',
    ...(pair.tier === null ? { model: pair.model } : { tier: pair.tier }),
    settings: pair.settings,
  }));
  const draft = await platform.app.staff.admin.ok('model.route_draft_save', {
    task: 'reviewer.check',
    kind: live.route.kind,
    pairs: draftPairs,
    rules: [],
    note: 'Flow 10 evaluation gate verification',
  });
  const routeRefusal = await platform.app.staff.admin.refused('model.route_set', {
    task: 'reviewer.check',
    version: draft.version,
  });
  expect(routeRefusal.reason).toBe('state');
  expect((routeRefusal.next?.text ?? '').toLowerCase()).toMatch(/evaluation|shadow|pair/);

  const routePage = await open(staff.admin, {
    at: `/ai/routes?task=reviewer.check&version=${draft.version}`,
  });
  await expect(routePage.getByTestId('route-editor')).toBeVisible();
  await expect(routePage.getByTestId('promote-route')).toBeDisabled();
  await routePage.close();

  // 2. Staff owner turns on `kill.outbound`; a due approved send in Codonic does not leave at the fake network.
  const ops = await open(staff.owner, { at: '/operations' });
  await ops.getByTestId('open-kill.outbound').click();
  await ops.getByTestId('reason-kill.outbound').fill('Flow 10 outbound hold check');
  await ops.getByTestId('set-kill.outbound').click();
  await expect(ops.getByTestId('confirm')).toBeVisible();
  await ops.getByTestId('confirm-yes').click();
  await expect(ops.getByTestId('switched')).toContainText('It is stopped.');

  const approvalId = sampleIds.approvals.approved_waiting;
  const dueAt = new Date(platform.app.clock.now().getTime() - minutes(1));
  await platform.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.updateTable('approvals').set({ leaves_at: dueAt }).where('id', '=', approvalId).execute(),
  );
  await platform.worker.pool.query('select app.queue_job($1, $2, null, $3, $4)', [
    'send.approved',
    { org_id: codonic.id, approval_id: approvalId },
    platform.app.clock.now(),
    'flow-10-kill-outbound',
  ]);
  await platform.settle();

  expect(platform.app.fakes.connectors.asked, 'fake network calls while kill.outbound is on').toHaveLength(0);
  const heldApproval = await platform.app.find('approvals', approvalId);
  expect(heldApproval).toMatchObject({ state: 'approved', sends_done: 0, sending_since: null });

  // Turn `kill.outbound` back off cleanly.
  await ops.getByTestId('open-kill.outbound').click();
  await ops.getByTestId('reason-kill.outbound').fill('Flow 10 hold check finished');
  await ops.getByTestId('set-kill.outbound').click();
  await ops.getByTestId('confirm-yes').click();
  await expect(ops.getByTestId('switched')).toContainText('It goes on.');
  await ops.close();

  // 3. Platform owner ends the seeded open session and starts `support.view_as_start` with a reason.
  const viewAsReason = 'Flow 10 ticket verification for Codonic';
  const supportPage = await open(staff.owner, { at: '/support' });
  await expect(supportPage.getByTestId('rules')).toBeVisible();
  await supportPage.getByTestId('end-session').click();
  await expect(supportPage.getByTestId('start-submit')).toBeVisible();

  await supportPage.getByTestId('start-org').getByRole('combobox').selectOption({ label: codonic.name });
  await supportPage.getByTestId('start-reason').fill(viewAsReason);
  await supportPage.getByTestId('start-submit').click();
  await expect(supportPage.getByTestId('confirm')).toContainText(codonic.name);
  await supportPage.getByTestId('confirm-yes').click();
  await expect(supportPage.getByText(viewAsReason).first()).toBeVisible();
  await supportPage.close();

  // Verify Codonic's `org.access_list` and customer AccessLog screen record the session, reason, and staff member.
  const access = await platform.app.as.owner.ok('org.access_list', {
    kind: 'support_session',
    limit: 20,
  });
  const logged = access.support_sessions.find((session) => session.reason === viewAsReason);
  expect(logged, 'support session present in org.access_list').toBeDefined();
  expect(logged).toMatchObject({
    name: staff.owner.name,
    reason: viewAsReason,
    is_open: true,
  });

  const accessLog = await open(people.dana, { app: 'app', at: '/settings/access-log' });
  await expect(accessLog.getByTestId(`support-${String(logged?.id)}`)).toContainText(viewAsReason);
  await expect(accessLog.getByTestId(`support-${String(logged?.id)}`)).toContainText(staff.owner.name);
  await accessLog.close();

  await endsWell(platform, {
    operations: ['model.route_draft_save', 'kill.outbound'],
    events: ['pause.started', 'pause.ended'],
    tasks: [],
    secrets: [],
    orgId: null,
  });
  await endsWell(platform, {
    operations: ['support.view_as_end', 'support.view_as_start'],
    events: [],
    tasks: [],
    secrets: [],
    orgId: codonic.id,
  });
});

test('Parity Check 6 (admin): coding agent sweeps every can_be_shown screen via superseoadmin_gui_show over /mcp', async ({
  open,
  platform,
  problems,
}) => {
  const showableScreens = adminScreenManifest.screens.filter((screen) => screen.can_be_shown);

  const page = await open(staff.owner, { at: '/operations' });
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

  const agent = createFakeMcpClient({
    url: `${origins.adminApi}/mcp`,
    fetch: platform.fetch,
    clock: platform.app.clock,
    ids: createTestIds(902),
    openBrowser: () => Promise.reject(new Error('No browser sign-in expected for pre-issued token')),
  });
  agent.useToken(tokenOf(staff.owner.identityId, 'administer'));

  // Wait until the admin tab has finished `gui.view_register` and answers `superseoadmin_gui_show`.
  await expect
    .poll(
      async () => {
        const res = await agent.callTool('superseoadmin_gui_show', { screen: 'AdminOperations', params: {} });
        const content = res.structuredContent as GuiShowAnswer | undefined;
        return content?.data?.shown;
      },
      { timeout: 15_000 },
    )
    .toBe(true);

  for (const screen of showableScreens) {
    const params = screen.name === 'AdminCustomers' ? { org: codonic.id } : {};
    const res = await agent.callTool('superseoadmin_gui_show', { screen: screen.name, params });
    expect(res.isError, `superseoadmin_gui_show ${screen.name} isError`).not.toBe(true);
    const content = res.structuredContent as GuiShowAnswer | undefined;
    const data = content?.data;
    expect(data?.shown, `superseoadmin_gui_show ${screen.name} shown (${String(data?.text ?? '')})`).toBe(
      true,
    );
    const link = content?.show?.link;
    expect(link, `superseoadmin_gui_show ${screen.name} link`).toBeDefined();
    const expectedPath = new URL(String(link)).pathname;
    await expect
      .poll(() => new URL(page.url()).pathname, {
        message: `URL pathname after superseoadmin_gui_show ${screen.name}`,
      })
      .toBe(expectedPath);
    await expect(
      page.getByRole('heading', { level: 1 }).first(),
      `h1 visible after superseoadmin_gui_show ${screen.name}`,
    ).toBeVisible();
    expect(problems.heard, `errors after superseoadmin_gui_show ${screen.name}`).toEqual([]);
  }

  await page.close();
  await endsWell(platform, {
    operations: ['gui.link_set', 'gui.intent_send'],
    events: [],
    tasks: [],
    secrets: [],
    orgId: null,
  });
});
