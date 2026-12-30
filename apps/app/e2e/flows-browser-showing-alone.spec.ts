/**
 * End-to-end tests for Flows 8, 9, 14, 15, and 16 of docs/design/26-testing.md section 11:
 *   - Flow 8: screen-only collection with NumberLineage, released signed-in browser write, unattended TOTP code
 *     entry through the broker protocol with zero secret leakage, and SMS hand-off answered on a 390x844 phone.
 *   - Flow 9: coding agent showing work over /mcp (typing hold, idle move + mark, and Stop pausing showing while
 *     MCP reads and calls keep succeeding).
 *   - Flow 14: phone approval at 390x844 with a bearer session opened from a needs_you push notice.
 *   - Flow 15: three days alone (+72h stepped clock) with standing approvals, defaulted decisions, a removed post
 *     pausing one standing approval while other products continue, stop escalations (+1h, +4h backup, +24h owners),
 *     runway.low firing once (<2d), and Omar snoozing further nudges with "Leave it until".
 *   - Flow 16: weekly review on Dana's review_day opened from the digest link, undoing a decision without re-default,
 *     renewing a standing approval, giving the proposed one (releasing its first waiting item), closing the review,
 *     and verifying coding-agent allowances and refusals.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { newIdentityKey, newSealingKey } from '../../../packages/browser-protocol/src/index.ts';
import * as blueskyRecordings from '../../../packages/connectors/test/bluesky.recordings.ts';
import * as mastodonRecordings from '../../../packages/connectors/test/mastodon.recordings.ts';
import {
  buildBrowserProfile,
  buildConnection,
  buildConnectionSecret,
  buildRunner,
} from '../../../packages/testing/src/builders/connections_browser.ts';
import {
  buildApproval,
  buildDraft,
  buildPlacement,
  buildStandingApproval,
} from '../../../packages/testing/src/builders/draft.ts';
import { buildMetricSource } from '../../../packages/testing/src/builders/measurement.ts';
import { buildMailbox } from '../../../packages/testing/src/builders/outreach.ts';
import { buildPlan, buildPlanItem, buildTask } from '../../../packages/testing/src/builders/plans.ts';
import { buildProduct, buildProductSource } from '../../../packages/testing/src/builders/product.ts';
import { buildDevice, buildNotificationSchedule } from '../../../packages/testing/src/builders/tenancy.ts';
import { buildAccount, buildVenue } from '../../../packages/testing/src/builders/venue.ts';
import { createFakeBroker } from '../../../packages/testing/src/fakes/browser-broker.ts';
import { createFakeMcpClient } from '../../../packages/testing/src/fakes/mcp-client.ts';
import { tokenOf } from '../../../packages/testing/src/world/index.ts';
import { sampleIds } from '../../../packages/testing/src/world/sample/index.ts';
import { createBrowserPlugin } from '../../../services/api/src/browser/plugin.ts';
import { payloadHash } from '../../../services/api/src/domain/release/payload.ts';
import { computeRunway, readRunway } from '../../../services/api/src/domain/runway/index.ts';
import {
  authenticatorCode,
  readAuthenticatorSecret,
  sealTo,
} from '../../../services/api/src/domain/secrets/broker/index.ts';
import { readMasterKeys } from '../../../services/api/src/domain/secrets/keys.ts';
import { setPlatformSecret } from '../../../services/api/src/domain/secrets/platform.ts';
import { jobCall } from '../../../services/api/src/hub/index.ts';
import { testKeys } from '../../../services/api/src/testing.ts';
import { createPlaces } from '../../../services/api/test/routes/main/approval/world.ts';
import { createCloudPlace } from '../../../services/broker/src/place/cloud.ts';
import { json } from '../../../services/db/src/index.ts';
import { connectProvider } from '../../../services/worker/src/testing.ts';
import { oneWeek, question } from './shots/WeeklyReview.ts';
import {
  apiOf,
  codonic,
  days,
  endsWell,
  expect,
  hours,
  minutes,
  origins,
  type Platform,
  people,
  sizes,
  staff,
  test,
} from './support/index.ts';
import { createProblems } from './support/problems.ts';

const hard = { outbound: true, agents: true, mcp: true };

async function waitUntil(check: () => unknown | Promise<unknown>, label: string): Promise<void> {
  await expect
    .poll(async () => Boolean(await check()), { message: `Timed out waiting for: ${label}`, timeout: 15_000 })
    .toBe(true);
}

async function queryRows<Row = Record<string, unknown>>(
  platform: Platform,
  text: string,
  values: readonly unknown[] = [],
): Promise<Row[]> {
  const result = await platform.app.database.pool('superseo_owner').query(text, [...values]);
  return result.rows as Row[];
}

async function runOrgComputeRunway(platform: Platform) {
  const { services } = platform.worker.worker;
  return services.app.transaction({ kind: 'job', app: 'app', orgId: codonic.id }, async (trx) => {
    const call = jobCall({
      trx,
      jobKind: 'runway.compute',
      orgId: codonic.id,
      ...services,
    });
    await computeRunway(call, hard);
    return readRunway(trx, codonic.id);
  });
}

type AuditedTable =
  'events' | 'audit_log' | 'model_calls' | 'recordings' | 'browser_sessions' | 'handoffs' | 'vault_entries';

async function noLeakInRows(
  platform: Platform,
  secrets: readonly string[],
  tables: readonly AuditedTable[],
): Promise<void> {
  const rows: string[] = [];
  for (const table of tables) {
    const found = await queryRows<{ raw: string }>(
      platform,
      `select row_to_json(t)::text as raw from ${table} t`,
    );
    rows.push(...found.map((row) => row.raw));
  }
  for (const secret of secrets) {
    const hits = rows.filter((raw) => raw.includes(secret));
    expect(hits, `rows containing secret in ${tables.join(', ')}`).toHaveLength(0);
  }
}

async function flushBroker(platform: Platform, rounds = 10): Promise<void> {
  for (let round = 0; round < rounds; round += 1) {
    await platform.app.main.api.redis.ping();
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

async function workConsoleThrough(platform: Platform): Promise<void> {
  for (let round = 0; round < 60; round += 1) {
    await platform.settle();
    await flushBroker(platform);
    await waitUntil(async () => {
      await flushBroker(platform, 3);
      const busy = await queryRows<{ count: string }>(
        platform,
        `select count(*)::text as count from browser_sessions
          where state in ('queued', 'closing')`,
      );
      return Number(busy[0]?.count ?? 0) === 0;
    }, 'console browser sessions settled');
    const pending = (await platform.worker.queued()).filter(
      ({ kind }) => kind === 'collect.console_screen' || kind === 'run.trigger',
    );
    if (pending.length === 0) return;
    // Step below timing.beat_ms (10s) and flush I/O so the connected broker keeps its lease alive.
    for (let step = 0; step < 6; step += 1) {
      await platform.advance(10_000, 10_000);
      await flushBroker(platform);
    }
  }
}

const cloudKeys = { identity: newIdentityKey(), sealing: newSealingKey() };
const flow8BrokerKeys = [{ identity: cloudKeys.identity.public_key, sealing: cloudKeys.sealing.public_key }];
const flow8BrowserHook = {
  asked: [] as Array<Record<string, unknown>>,
  reset() {
    this.asked.length = 0;
  },
  handle(asked: Record<string, unknown>): Record<string, unknown> {
    this.asked.push(asked);
    if (asked.command === 'frame') {
      return {
        url: 'https://search.google.com/search-console/ai',
        at: '2027-01-12T09:00:00.000Z',
        width: 1280,
        height: 800,
        content_type: 'image/jpeg',
        base64: '/9j/4AAQ',
      };
    }
    if (asked.command === 'read') {
      return {
        url: 'https://search.google.com/search-console/ai',
        title: 'Search Console',
        tree: 'document "AI features"',
        element_count: 1,
        is_cut: false,
        tabs: 1,
        wall: null,
        step: this.asked.length,
      };
    }
    const askedArgs =
      typeof asked.args === 'object' && asked.args !== null ? (asked.args as Record<string, unknown>) : {};
    return {
      outcome: 'done',
      url: typeof askedArgs.address === 'string' ? askedArgs.address : 'https://forum.example/new',
      step: this.asked.length,
    };
  },
};

test.describe('Flow 8: browser collection, released write, unattended TOTP, and SMS phone hand-off', () => {
  test.use({
    platformOptions: {
      plugins: [createBrowserPlugin({ brokerKeys: flow8BrokerKeys })],
      ports: {
        browser: {
          command: async (_call: unknown, session: unknown) =>
            flow8BrowserHook.handle(session as Record<string, unknown>),
          fetch: async ({ url }: { url: string }) => ({
            url,
            status: 200,
            content_type: 'text/html; charset=utf-8',
            bytes: 28,
            redirects: 0,
            text: '<html><body>ok</body></html>',
          }),
          platform_hosts: ['superseo.example'],
          sealing_keys: [cloudKeys.sealing.public_key],
          tellRunner: async () => true,
        } as never,
      },
    },
  });

  test('collects a weekly screen-only number, writes after release, enters TOTP unattended, and answers SMS on phone', async ({
    open,
    platform,
  }) => {
    flow8BrowserHook.reset();
    const { app, worker } = platform;
    const { build } = app;
    const dayOf = (offset: number) =>
      new Date(app.clock.now().getTime() + offset * days(1)).toISOString().slice(0, 10);

    // Real broker socket dials into startPlatform's main HTTP server so the keeper has a live cloud broker
    // for Part 1 (console_screen captures) as well as Parts 2–4 (Chromium broker isolation is proven separately
    // by scripts/broker-tests.sh).
    const port = (app.main.http.server.address() as AddressInfo).port;
    const broker = createFakeBroker({
      dialer: 'broker',
      origin: `http://127.0.0.1:${port}`,
      clock: app.clock,
      newId: () => crypto.randomUUID(),
      identity: cloudKeys.identity,
      sealing: cloudKeys.sealing,
    });
    void broker.run();
    await waitUntil(() => broker.isUp, 'cloud fake broker connected');

    try {
      // 1. Weekly screen-only number collection with lineage on NumberLineage.
      await build.row('feature_switches', {
        key: 'cloud_signed_in',
        org_id: codonic.id,
        is_on: true,
        reason: 'Flow 8 test',
      });
      const product = await buildProduct(build, { org_id: codonic.id, key: 'pad-browser', name: 'Pad' });
      await buildProductSource(build, {
        org_id: codonic.id,
        product_id: product.id,
        kind: 'site',
        url: 'https://pad.example/',
      } as never);
      const consoleVenue = await buildVenue(build, {
        network: 'console-search-flow8',
        name: 'Search Console',
        url: 'https://search.google.com/',
        hosts: ['search.google.com'],
        browser_rule: json({ hosts: [], max_pages_a_minute: 60 }) as never,
      });
      const consoleAccount = await buildAccount(build, {
        org_id: codonic.id,
        venue_id: consoleVenue.id,
        owner_id: people.dana.membershipId,
        label: 'Search Console account',
      });
      const consoleProfile = await buildBrowserProfile(build, {
        org_id: codonic.id,
        account_id: consoleAccount.id,
        state: 'signing_in',
        signed_in_at: null,
        signed_in_origins: ['https://search.google.com'],
        file_key: null,
        wrapped_key: null,
      });
      await app.database.api.transaction({ kind: 'job', app: 'app', orgId: codonic.id }, async (trx) => {
        const call = jobCall({
          trx,
          jobKind: 'collect.console_screen',
          orgId: codonic.id,
          clock: app.clock,
          ids: app.main.api.ids,
          jobs: app.main.api.ports.jobs,
        });
        const fileKey = `${codonic.id}/${consoleProfile.id}`;
        const wrappedKey = await app.main.api.ports.secrets.seal(
          call,
          { table: 'browser_profiles', id: consoleProfile.id },
          Buffer.alloc(32, 7),
        );
        await trx
          .updateTable('browser_profiles')
          .set({
            state: 'ready',
            signed_in_at: build.at(-minutes(5)),
            file_key: fileKey,
            wrapped_key: wrappedKey,
          })
          .where('org_id', '=', codonic.id)
          .where('id', '=', consoleProfile.id)
          .execute();
      });
      const consoleSource = await buildMetricSource(build, {
        org_id: codonic.id,
        product_id: product.id,
        source: 'console_screen',
        target: 'search-console-weekly',
        settings: json({ account_id: consoleAccount.id }) as never,
      } as never);

      const screenReplies: Record<string, unknown> = {
        'AI features of Google Search': {
          day: dayOf(-2),
          groups: [{ group: 'drawing-app', impressions: 420, share_percent: { from: 20, to: 40 } }],
        },
        'Open Manual actions': { day: dayOf(0), manual_actions: [], security_issues: [] },
        'Open the Links report': { day: dayOf(-2), links: [] },
      };
      for (const provider of [platform.fakes.model.anthropic, platform.fakes.model.gemini]) {
        provider.script('operator.act', (request) => {
          const prompt = JSON.stringify([request.system, request.messages]);
          const matched = Object.keys(screenReplies).find((needle) => prompt.includes(needle));
          const value = matched === undefined ? undefined : screenReplies[matched];
          return {
            output: {
              outcome: value === undefined ? 'goal_not_met' : 'goal_met',
              value: value === undefined ? null : JSON.stringify(value),
              url: value === undefined ? null : 'https://search.google.com/search-console/ai',
              evidence: { passage: null, screenshot_file_id: null },
              why: value === undefined ? 'Not on this screen' : 'Read from screen',
              handoff_reason: null,
            },
          };
        });
      }

      await worker.add(
        'collect.console_screen',
        { org_id: codonic.id, metric_source_id: consoleSource.id, account_id: consoleAccount.id },
        { key: `collect.console_screen:${consoleSource.id}`, queue: `account:${consoleAccount.id}` },
      );
      await workConsoleThrough(platform);

      const snapshots = await queryRows<{ metric_key: string; text_value: string | null }>(
        platform,
        `select metric_key, text_value from metric_snapshots
          where product_id = $1 and metric_key = 'search.ai_groups'`,
        [product.id],
      );
      expect(snapshots).toEqual([{ metric_key: 'search.ai_groups', text_value: '20-40%' }]);

      const desktop = await open(people.dana, {
        at: `/numbers/lineage?metric=search.ai_groups&product=${product.key}&window=28d`,
      });
      await expect(desktop.getByTestId('lineage-hero')).toBeVisible();
      await expect(desktop.getByTestId('path')).toBeVisible();
      await expect(desktop.getByTestId('collector-runs')).toContainText('Browser');
      await desktop.close();

      // 2. Signed-in browser write after release matching exact payload.
      const forumOrigin = 'https://forum.example';
      const postAddress = `${forumOrigin}/new`;
      const forumVenue = await buildVenue(build, {
        network: 'forum-flow8',
        name: 'Forum',
        url: `${forumOrigin}/`,
        hosts: ['forum.example'],
        browser_rule: json({ may_write: true, search_fields: ['Search'] }) as never,
      });
      const forumAccount = await buildAccount(build, {
        org_id: codonic.id,
        venue_id: forumVenue.id,
        owner_id: people.dana.membershipId,
        label: 'Forum account',
      });
      const forumProfile = await buildBrowserProfile(build, {
        org_id: codonic.id,
        account_id: forumAccount.id,
        state: 'signing_in',
        signed_in_at: null,
        signed_in_origins: [forumOrigin],
        file_key: null,
        wrapped_key: null,
      });
      await app.database.api.transaction({ kind: 'job', app: 'app', orgId: codonic.id }, async (trx) => {
        const call = jobCall({
          trx,
          jobKind: 'collect.console_screen',
          orgId: codonic.id,
          clock: app.clock,
          ids: app.main.api.ids,
          jobs: app.main.api.ports.jobs,
        });
        const fileKey = `${codonic.id}/${forumProfile.id}`;
        const wrappedKey = await app.main.api.ports.secrets.seal(
          call,
          { table: 'browser_profiles', id: forumProfile.id },
          Buffer.alloc(32, 9),
        );
        await trx
          .updateTable('browser_profiles')
          .set({
            state: 'ready',
            revision: 1,
            signed_in_at: build.at(-minutes(5)),
            file_key: fileKey,
            wrapped_key: wrappedKey,
          })
          .where('org_id', '=', codonic.id)
          .where('id', '=', forumProfile.id)
          .execute();
      });
      const writeTask = await buildTask(build, {
        org_id: codonic.id,
        product_id: product.id,
        venue_id: forumVenue.id,
        account_id: forumAccount.id,
        kind: 'communities.community_post',
        state: 'preparing',
        route: 'browser',
      });

      const opened = await app.as.member.ok('browser.session_open', {
        task_id: writeTask.id,
        account_id: forumAccount.id,
      });
      await waitUntil(async () => {
        await flushBroker(platform, 1);
        return (await app.find('browser_sessions', opened.id))?.state === 'running';
      }, 'session running');

      const exactFields = [{ name: 'Title', value: 'Pad 2 exact browser payload' }];
      const pending = await app.as.member.call('browser.act', {
        session_id: opened.id,
        address: postAddress,
        fields: exactFields,
        control: 'Post',
      });
      expect(pending.status).toBe('pending_approval');
      if (pending.status !== 'pending_approval')
        throw new Error('Expected pending_approval for signed-in write');
      expect(flow8BrowserHook.asked.filter((one) => one.command === 'act')).toHaveLength(0);
      await waitUntil(async () => {
        await flushBroker(platform, 1);
        return (await app.find('browser_sessions', opened.id))?.state === 'finished';
      }, 'initial session closed for approval');

      await app.as.owner.ok('approval.give', {
        approval_id: pending.approval.id,
        fingerprint: pending.approval.fingerprint,
      });
      const approvedSession = await app.as.member.ok('browser.session_open', {
        task_id: writeTask.id,
        account_id: forumAccount.id,
        approval_id: pending.approval.id,
      });
      await waitUntil(async () => {
        await flushBroker(platform, 1);
        return (await app.find('browser_sessions', approvedSession.id))?.state === 'running';
      }, 'approved session running');
      const acted = await app.as.member.ok('browser.act', {
        session_id: approvedSession.id,
        address: postAddress,
        fields: exactFields,
        control: 'Post',
      });
      expect(acted).toMatchObject({ state: 'done', approval_id: pending.approval.id });
      const actCall = flow8BrowserHook.asked.find((one) => one.command === 'act');
      expect(actCall).toMatchObject({
        command: 'act',
        args: {
          address: postAddress,
          fields: exactFields,
          control: 'Post',
        },
      });

      // 3. Unattended TOTP authenticator code entry via sealed vault entry and real broker reports.
      const totpSeed = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
      const computedCode = authenticatorCode(readAuthenticatorSecret(totpSeed), app.clock.now()).code;
      const sealedSeed = Buffer.from(
        await sealTo(cloudKeys.sealing.public_key, totpSeed, {
          org_id: codonic.id,
          account_id: forumAccount.id,
          kind: 'totp_seed',
          origin: forumOrigin,
        }),
      ).toString('base64');
      await app.as.owner.ok('browser.vault_set', {
        account_id: forumAccount.id,
        kind: 'totp_seed',
        label: 'Forum authenticator',
        origin: forumOrigin,
        at: { place: 'cloud' },
        sealed: sealedSeed,
      });
      const listed = await app.as.owner.ok('browser.vault_list', { account_id: forumAccount.id });
      expect(JSON.stringify(listed)).toContain('Forum authenticator');
      expect(JSON.stringify(listed)).not.toContain(totpSeed);

      await app.as.owner.ok('account.code_source_set', {
        account_id: forumAccount.id,
        code_source: 'authenticator',
      });

      const codeSource = await broker.report('code_source', {
        session_id: approvedSession.id,
        origin: forumOrigin,
        asks_for: 'authenticator_code',
        asked_at: app.clock.now().toISOString(),
        tries: 0,
      });
      expect(codeSource.from).toBe('authenticator');
      await broker.report('code_entered', {
        session_id: approvedSession.id,
        origin: forumOrigin,
        source: 'authenticator',
        at: app.clock.now().toISOString(),
      });
      expect((await app.find('browser_sessions', approvedSession.id))?.codes_from_authenticator).toBe(1);

      const codeEvents = (await app.events(codonic.id)).filter(
        (event) => event.name === 'browser.code_entered',
      );
      expect(codeEvents.length).toBeGreaterThan(0);
      expect(JSON.stringify(codeEvents)).not.toContain(totpSeed);
      expect(JSON.stringify(codeEvents)).not.toContain(computedCode);

      // 4. SMS hand-off answered on 390x844 phone (phone: true) and closed.
      const smsRefused = await broker.report('code_source', {
        session_id: approvedSession.id,
        origin: forumOrigin,
        asks_for: 'sms_code',
        asked_at: app.clock.now().toISOString(),
        tries: 0,
      });
      expect(smsRefused).toEqual({ from: 'nobody', reason: 'sms_code' });

      const { handoff_id } = await broker.report('hand_off', {
        session_id: approvedSession.id,
        reason: 'sms_code',
        detail: 'Forum sent an SMS code to Dana Reyes',
        origin: forumOrigin,
      });
      await platform.settle();

      const smsCode = '739412';
      const phone = await open(people.dana, { phone: true, at: `/sessions/${approvedSession.id}` });
      expect(phone.viewportSize()).toEqual(sizes.phone);
      await expect(phone.getByTestId('live-view')).toBeVisible();
      await broker.show(approvedSession.id);
      await phone.getByTestId('take-over').click();
      await expect(phone.getByTestId('code-input')).toBeVisible();
      await phone.getByTestId('code-input').fill(smsCode);
      await phone.getByTestId('code-send').click();
      await expect(phone.getByTestId('code-input')).toHaveValue('');
      await expect(phone.getByTestId('code-cleared')).toBeVisible();
      await phone.getByTestId('hand-back').click();
      await expect(phone.getByTestId('handoff-returned')).toBeVisible();
      expect(await app.find('handoffs', handoff_id)).toMatchObject({ state: 'returned' });

      await app.as.member.ok('browser.session_close', { session_id: approvedSession.id, goal_met: true });
      await waitUntil(
        async () => (await app.find('browser_sessions', approvedSession.id))?.state === 'finished',
        'session finished',
      );

      const allSecrets = [totpSeed, computedCode, smsCode];
      await noLeakInRows(platform, allSecrets, [
        'events',
        'audit_log',
        'model_calls',
        'recordings',
        'browser_sessions',
        'handoffs',
        'vault_entries',
      ]);

      await endsWell(platform, {
        operations: [
          'browser.session_open',
          'approval.give',
          'browser.act',
          'browser.vault_set',
          'account.code_source_set',
          'browser.handoff_take',
          'browser.handoff_return',
          'browser.session_close',
        ],
        events: ['browser.code_entered', 'handoff.opened', 'handoff.taken', 'handoff.returned'],
        tasks: ['operator.act'],
        secrets: allSecrets,
      });
    } finally {
      await broker.stop();
    }
  });
});

test.describe('Flow 9: agent showing work respects typing hold, idle move, marks, and Stop', () => {
  test.use({ platformOptions: { sample: true } });

  test('holds while Dana types, moves and marks when idle, and pauses showing without stopping MCP work', async ({
    open,
    platform,
  }) => {
    const { app } = platform;
    for (const provider of [platform.fakes.model.anthropic, platform.fakes.model.gemini]) {
      provider.script('chat.reply', { text: 'Three approvals wait in your queue.' });
    }

    const page = await open(people.dana, { at: `/chats/${sampleIds.threads.clash_dispute}` });
    const composer = page.getByTestId('composer-text');
    await expect(composer).toBeVisible();
    await waitUntil(
      async () => (await app.as.owner.ok('gui.view_list', {})).views.length > 0,
      'tab registered in gui.view_list',
    );

    const mcpToken = tokenOf(people.dana.identityId, 'operate');
    const client = createFakeMcpClient({
      url: `${origins.api}/mcp`,
      clock: app.clock,
      ids: app.main.api.ids,
      fetch: platform.fetch,
      openBrowser: () => Promise.reject(new Error('No interactive OAuth browser needed')),
    });
    client.useToken(mcpToken);

    // Hold while Dana focuses and types in the composer.
    await composer.focus();
    await composer.fill('Drafting my reply before moving');
    const heldAnswer = await client.callTool('superseo_gui_show', {
      screen: 'Approvals',
      params: {},
    });
    expect(heldAnswer.structuredContent).toMatchObject({
      data: { shown: false, answer: 'held' },
    });
    await expect(page).toHaveURL(new RegExp(`/chats/${sampleIds.threads.clash_dispute}`));
    await expect(page.getByTestId('agent-bar')).toBeVisible();

    // Once Dana becomes idle (clears input and blurs focusout), the next show navigates and marks.
    await composer.fill('');
    await composer.blur();
    await platform.advance(2_000, 2_000);

    const shownAnswer = await client.callTool('superseo_gui_show', {
      screen: 'Approvals',
      params: {},
    });
    expect(shownAnswer.structuredContent).toMatchObject({ data: { shown: true, answer: 'ok' } });
    await expect(page).toHaveURL(/\/approvals/);

    const markAnswer = await client.callTool('superseo_gui_mark', {
      marks: [{ shape: 'outline', anchor: { testid: 'tab-pending' }, text: 'Waiting items' }],
    });
    expect(markAnswer.structuredContent).toMatchObject({ data: { shown: true, answer: 'ok' } });
    await expect(page.getByText('Waiting items', { exact: true })).toBeVisible();

    // Stop pauses showing only; MCP reads and calls continue to succeed (D43).
    await page.getByTestId('agent-stop').click();
    await expect(page.getByTestId('agent-resume')).toBeVisible();
    await platform.advance(2_000, 2_000);

    const stoppedShow = await client.callTool('superseo_gui_show', {
      screen: 'Leads',
      params: {},
    });
    expect(stoppedShow.structuredContent).toMatchObject({
      data: { shown: false, answer: 'stopped' },
    });
    await expect(page).toHaveURL(/\/approvals/);

    const overview = await client.callTool('superseo_overview', {});
    expect(overview.isError).not.toBe(true);
    expect(overview.structuredContent).toMatchObject({ status: 'ok' });

    const ask = await client.callTool('superseo_ask', {
      message: 'Summarize what waits right now.',
      seconds: 0,
    });
    expect(ask.isError).not.toBe(true);
    expect(ask.structuredContent).toMatchObject({ status: 'ok' });
    await platform.settle();

    await endsWell(platform, {
      operations: ['gui.link_set', 'gui.intent_send', 'gui.showing_stop'],
      events: ['gui.link_set', 'gui.intent_send'],
      tasks: ['chat.reply'],
      secrets: [mcpToken],
    });
  });
});

test.describe('Flow 14: phone approval at 390x844 reached from needs_you push', () => {
  test.use({ platformOptions: { sample: true } });

  test('shows payload before confirm under a bearer session and marks the notice acted with Dana', async ({
    chromium,
    platform,
  }) => {
    const { app, worker } = platform;
    const places = await createPlaces(app);
    const waiting = await places.waiting({ send_at: app.build.at(days(2)).toISOString() });
    const draftVersion = waiting.version;

    for (const provider of [platform.fakes.model.anthropic, platform.fakes.model.gemini]) {
      provider.script('reviewer.second', {
        output: { answer: 'agree', reason: 'Looks accurate.', words: [] },
      });
      provider.script('guard.claims', { output: { claims: [] } });
      provider.script('reviewer.check', { output: { result: 'pass', flags: [] } });
    }
    await worker.add('draft.run_checks', { org_id: codonic.id, draft_version_id: waiting.version.id });

    const { services } = worker.worker;
    await services.app.transaction({ kind: 'job', app: 'app', orgId: codonic.id }, (trx) =>
      jobCall({ trx, jobKind: 'sweep.timers', orgId: codonic.id, ...services }).emit({
        name: 'approval.requested',
        record: { kind: 'approval', id: waiting.id },
        product_id: places.product.id,
        state_after: 'pending',
      }),
    );
    await platform.settle();
    await platform.advance(minutes(1), minutes(1));

    const push = platform.fakes.push.sent.find(
      ({ message }) => message.event === 'approval.requested' && message.category === 'approval',
    );
    expect(push).toBeDefined();
    expect(push?.message.urgent).toBe(false);
    const noticeId = push?.message.notification_id ?? '';
    expect(noticeId).not.toBe('');

    const targetUrl = new URL(push?.message.url ?? `${origins.app}/approvals/${waiting.id}`);
    const bearerSession = await platform.session(people.dana, { phone: true });
    // Note: on react-native-web, packages/screens/src/platform/web/unlock.ts sets unlocker.needed = false
    // (real biometric device unlock lives in packages/screens/src/platform/native/unlock.ts on native builds).
    const bearerProblems = createProblems();
    const context = await chromium.newContext({
      baseURL: origins.app,
      viewport: { ...sizes.phone },
      hasTouch: true,
      locale: 'en-GB',
      timezoneId: 'UTC',
    });
    await bearerProblems.watch(context);
    await context.clock.setFixedTime(app.clock.now());
    const stopTime = platform.onTime((now) => context.clock.setFixedTime(now));
    context.once('close', stopTime);
    await context.route(`${apiOf.app}/**`, (route) =>
      route.continue({
        headers: { ...route.request().headers(), authorization: `Bearer ${bearerSession}` },
      }),
    );

    try {
      const phone = await context.newPage();
      await phone.goto(`${targetUrl.pathname}${targetUrl.search}`);

      await expect(phone.getByTestId('fingerprint')).toBeVisible();
      if (draftVersion.body) await expect(phone.getByText(draftVersion.body)).toBeVisible();
      await phone.getByTestId('approve').click();
      await expect(phone.getByTestId('confirm')).toBeVisible();
      expect(await app.find('approvals', waiting.id)).toMatchObject({ state: 'pending' });
      await phone.getByTestId('confirm-yes').click();
      await expect(phone.getByTestId('approved')).toBeVisible();

      expect(await app.find('approvals', waiting.id)).toMatchObject({
        state: 'approved',
        decided_by: people.dana.membershipId,
      });
      await platform.settle();
      expect(await app.find('notifications', noticeId)).toMatchObject({
        state: 'acted',
        acted_by: people.dana.membershipId,
      });
    } finally {
      await context.close();
      expect(bearerProblems.heard, 'errors on bearer phone context').toEqual([]);
    }

    await endsWell(platform, {
      operations: ['approval.give'],
      events: ['notice.sent', 'approval.approved', 'notice.acted'],
      tasks: ['reviewer.check'],
      secrets: [bearerSession],
    });
  });
});

let flow15RemovedAtNetwork = false;
const deferredCronSchedules = {
  'research.scan': '0 0 1 6 *',
  'research.verify': '0 0 1 6 *',
  'billing.catalogue': '0 0 1 6 *',
  'collect.search_status': '0 0 1 6 *',
  'connector.health_check': '0 0 1 6 *',
  'run.analyst_daily': '0 0 1 6 *',
  'placement.read_replies': '0 0 1 6 *',
};
const mastodonProfile = {
  ...mastodonRecordings.mina,
  username: 'hopsesh',
  acct: 'hopsesh',
  display_name: 'hopsesh',
  url: 'https://mastodon.example/@hopsesh',
};
const socialOutsideFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  if (url.hostname === 'mastodon.example') {
    if (
      url.pathname === '/api/v1/accounts/verify_credentials' ||
      url.pathname === `/api/v1/accounts/${mastodonProfile.id}`
    ) {
      return Response.json(mastodonProfile);
    }
    if (url.pathname === '/api/v2/search') {
      return Response.json({ accounts: [], statuses: [], hashtags: [] });
    }
    if (
      url.pathname === '/api/v1/notifications' ||
      url.pathname === `/api/v1/accounts/${mastodonProfile.id}/statuses`
    ) {
      return Response.json([]);
    }
    if (request.method === 'POST' && url.pathname === '/api/v1/statuses') {
      return Response.json({ id: '12345', url: 'https://mastodon.example/@hopsesh/12345' });
    }
    if (url.pathname === '/api/v1/statuses/12345') {
      if (flow15RemovedAtNetwork) return Response.json({ error: 'Record not found' }, { status: 404 });
      return Response.json(
        mastodonRecordings.status(mastodonProfile, '12345', {
          content: '<p>ok</p>',
          at: '2027-01-12T09:00:00.000Z',
        }),
      );
    }
    if (url.pathname === '/api/v1/statuses/12345/context') {
      return Response.json({ ancestors: [], descendants: [] });
    }
  }
  if (url.hostname === 'bsky.social' || url.hostname === 'public.api.bsky.app') {
    if (url.pathname === '/xrpc/com.atproto.server.getSession') {
      return Response.json(blueskyRecordings.session());
    }
    if (request.method === 'POST' && url.pathname === '/xrpc/com.atproto.repo.createRecord') {
      return Response.json(blueskyRecordings.ref(blueskyRecordings.mina, '3mcbbbbbbbb2b'));
    }
    if (url.pathname === '/xrpc/com.atproto.repo.listRecords') return Response.json({ records: [] });
    if (url.pathname === '/xrpc/app.bsky.notification.listNotifications') {
      return Response.json({ notifications: [] });
    }
    if (url.pathname === '/xrpc/app.bsky.feed.searchPosts') return Response.json({ posts: [] });
    if (url.pathname === '/xrpc/app.bsky.feed.getPosts') {
      return Response.json({
        posts: [
          blueskyRecordings.view(blueskyRecordings.mina, '3mcbbbbbbbb2b', {
            text: 'ok',
            at: '2027-01-12T09:00:00.000Z',
          }),
        ],
      });
    }
    if (url.pathname === '/xrpc/app.bsky.feed.getPostThread') {
      return Response.json({
        thread: {
          $type: 'app.bsky.feed.defs#threadViewPost',
          post: blueskyRecordings.view(blueskyRecordings.mina, '3mcbbbbbbbb2b', {
            text: 'ok',
            at: '2027-01-12T09:00:00.000Z',
          }),
          replies: [],
        },
      });
    }
    if (url.pathname === '/xrpc/app.bsky.feed.getAuthorFeed') return Response.json({ feed: [] });
    if (url.pathname === '/xrpc/app.bsky.actor.getProfile') {
      return Response.json({
        did: blueskyRecordings.mina.did,
        handle: blueskyRecordings.mina.handle,
        displayName: 'Mina',
        followersCount: 10,
        followsCount: 2,
        postsCount: 5,
        labels: [],
        createdAt: '2024-03-01T08:00:00.000Z',
      });
    }
  }
  return Response.json({ error: `Unmocked ${request.method} ${url.href}` }, { status: 404 });
};

test.describe('Flow 15: three days alone (+72h stepped clock)', () => {
  test.use({
    platformOptions: {
      outside: socialOutsideFetch,
      ports: {
        browser: {
          fetch: async ({ url }: { url: string }) => ({
            url,
            status: 200,
            content_type: 'text/html; charset=utf-8',
            bytes: 28,
            redirects: 0,
            text: '<html><body>ok</body></html>',
          }),
          platform_hosts: ['superseo.example'],
        } as never,
      },
    },
  });

  test('runs standing approvals, defaults a plan item, trips removed, escalates stops, fires runway.low once, and stops nudges on snooze', async ({
    open,
    platform,
  }) => {
    flow15RemovedAtNetwork = false;
    const { app, worker } = platform;
    const { build } = app;
    const plantedSecret = 'sseo_flow15_connector_secret_981234';
    for (const provider of [platform.fakes.model.anthropic, platform.fakes.model.gemini]) {
      provider.script('researcher.search', {
        output: { searches: [], open: [], passages: [], is_done: true },
      });
      provider.script('researcher.report', {
        output: {
          has_rules: false,
          entry: {},
          is_stricter: false,
          quotes: [],
          why: 'No rules page changed.',
        },
      });
    }
    await queryRows(
      platform,
      `insert into platform_settings (key, value) values ('job.schedules', $1::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [JSON.stringify(deferredCronSchedules)],
    );

    await queryRows(platform, 'update org_settings set backup_person_id = $1 where org_id = $2', [
      people.omar.membershipId,
      codonic.id,
    ]);
    await buildDevice(build, {
      identity_id: people.dana.identityId,
      push_address: 'phone-of-dana-flow15',
      push_on: true,
    });
    await buildDevice(build, {
      identity_id: people.omar.identityId,
      push_address: 'phone-of-omar-flow15',
      push_on: true,
    });
    await buildDevice(build, {
      identity_id: people.lin.identityId,
      push_address: 'phone-of-lin-flow15',
      push_on: true,
    });

    const mastodonVenue = await buildVenue(build, {
      network: 'mastodon',
      name: 'Mastodon',
      url: 'https://mastodon.example',
      text_tier: 'draft_ok',
      verify_state: 'verified',
      post_route: 'api',
      reply_route: 'api',
    });
    const blueskyVenue = await buildVenue(build, {
      network: 'bluesky',
      name: 'Bluesky',
      url: 'https://bluesky.example',
      text_tier: 'draft_ok',
      verify_state: 'verified',
      post_route: 'api',
      reply_route: 'api',
    });

    const productA = await buildProduct(build, { org_id: codonic.id, key: 'hopsesh-a', name: 'hopsesh' });
    const productB = await buildProduct(build, { org_id: codonic.id, key: 'pad-b', name: 'Pad' });

    const mastodonAccount = await buildAccount(build, {
      org_id: codonic.id,
      venue_id: mastodonVenue.id,
      handle: '@hopsesh@mastodon.example',
      label: 'hopsesh Mastodon',
      owner_id: people.lin.membershipId,
      standing: 'good',
      first_used_at: build.at(-days(30)),
    });
    const blueskyAccount = await buildAccount(build, {
      org_id: codonic.id,
      venue_id: blueskyVenue.id,
      handle: '@pad.codonic.dev',
      label: 'Pad Bluesky',
      owner_id: people.dana.membershipId,
      standing: 'good',
      first_used_at: build.at(-days(30)),
    });

    const mConnId = await connectProvider(app, {
      org_id: codonic.id,
      provider: 'mastodon',
      credential: { access_token: plantedSecret },
      values: {
        host: 'mastodon.example',
        external_id: mastodonProfile.id,
        external_name: '@hopsesh@mastodon.example',
        scopes: ['read', 'write:statuses'],
        can_write: true,
      },
    });
    const bConnId = await connectProvider(app, {
      org_id: codonic.id,
      provider: 'bluesky',
      credential: blueskyRecordings.credential,
      values: {
        external_id: blueskyRecordings.mina.did,
        external_name: `@${blueskyRecordings.mina.handle}`,
        can_write: true,
      },
    });
    await queryRows(platform, 'update accounts set connection_id = $1 where id = $2', [
      mConnId,
      mastodonAccount.id,
    ]);
    await queryRows(platform, 'update accounts set connection_id = $1 where id = $2', [
      bConnId,
      blueskyAccount.id,
    ]);

    for (const provider of [platform.fakes.model.anthropic, platform.fakes.model.gemini]) {
      provider.script('reviewer.second', {
        output: { answer: 'agree', reason: 'Inside scope.', words: [] },
      });
    }

    const examplesFor = async (productId: string, venueId: string, label: string) => {
      const items = [];
      for (const n of [1, 2, 3]) {
        const example = await buildDraft(build, {
          org_id: codonic.id,
          product_id: productId,
          venue_id: venueId,
          body: `${label} approved example ${n}`,
          text_kind: 'weekly_note',
        });
        items.push({ draft_version_id: example.version.id, checks: [] });
      }
      return json(items) as never;
    };
    const standingA = await buildStandingApproval(build, {
      org_id: codonic.id,
      product_id: productA.id,
      kind: 'post_api',
      venue_id: mastodonVenue.id,
      account_id: mastodonAccount.id,
      scope: { text_kinds: ['weekly_note'], campaign: null },
      caps: { per_day: 2, per_week: 5 },
      budget_cents: 500,
      state: 'active',
      given_by: people.dana.membershipId,
      given_at: build.at(-days(5)),
      starts_at: build.at(-days(5)),
      ends_at: build.at(days(20)),
      examples: await examplesFor(productA.id, mastodonVenue.id, 'hopsesh'),
    });
    const standingB = await buildStandingApproval(build, {
      org_id: codonic.id,
      product_id: productB.id,
      kind: 'post_api',
      venue_id: blueskyVenue.id,
      account_id: blueskyAccount.id,
      scope: { text_kinds: ['weekly_note'], campaign: null },
      caps: { per_day: 2, per_week: 5 },
      budget_cents: 500,
      state: 'active',
      given_by: people.dana.membershipId,
      given_at: build.at(-days(5)),
      starts_at: build.at(-days(5)),
      // Drops under 2 days away during the 72h run.
      ends_at: build.at(hours(56)),
      examples: await examplesFor(productB.id, blueskyVenue.id, 'Pad'),
    });

    const draftA = await buildDraft(build, {
      org_id: codonic.id,
      product_id: productA.id,
      venue_id: mastodonVenue.id,
      body: 'hopsesh weekly note on Mastodon',
      text_kind: 'weekly_note',
    });
    const draftB = await buildDraft(build, {
      org_id: codonic.id,
      product_id: productB.id,
      venue_id: blueskyVenue.id,
      body: 'Pad weekly note on Bluesky',
      text_kind: 'weekly_note',
    });
    const unapprovedDraft = await buildDraft(build, {
      org_id: codonic.id,
      product_id: productB.id,
      venue_id: blueskyVenue.id,
      body: 'Needs an individual yes',
      text_kind: 'launch_post',
    });
    const unapproved = await buildApproval(build, {
      org_id: codonic.id,
      product_id: productB.id,
      draft_version_id: unapprovedDraft.version.id,
      venue_id: blueskyVenue.id,
      account_id: blueskyAccount.id,
      route: 'api',
      text_kind: 'launch_post',
      waits_because: 'no_standing',
      state: 'pending',
    });

    // Proposed plan item that passes answer_by (+24h) and is accepted with defaulted_at.
    const plan = await buildPlan(build, { org_id: codonic.id, product_id: productA.id });
    const planItem = await buildPlanItem(build, {
      org_id: codonic.id,
      product_id: productA.id,
      plan_id: plan.id,
      title: 'Publish setup guide',
      state: 'proposed',
      answer_by: build.at(hours(24)),
      default_action: 'accept',
    });

    // Release day-1 items under both standing approvals (with zero human/agent calls afterwards).
    const payloadA = {
      draft_version_id: draftA.version.id,
      venue_id: mastodonVenue.id,
      account_id: mastodonAccount.id,
    };
    const approvalA = await buildApproval(build, {
      org_id: codonic.id,
      product_id: productA.id,
      kind: 'standing',
      standing_approval_id: standingA.id,
      draft_version_id: draftA.version.id,
      venue_id: mastodonVenue.id,
      account_id: mastodonAccount.id,
      route: 'api',
      text_kind: 'weekly_note',
      waits_because: null,
      payload: json(payloadA) as never,
      payload_hash: payloadHash(payloadA),
      state: 'approved',
      second_reader: 'agreed',
      leaves_at: build.at(minutes(15)),
      use_by: build.at(days(7)),
    });
    // Release item under standingB via the real approval.request + second reader job so reviewer.second runs
    // with a distinct provider, writes model_calls, and releases a valid TextPayload.
    await queryRows(platform, "update draft_versions set author_provider = 'anthropic' where id = $1", [
      draftB.version.id,
    ]);
    const approvalBRes = await app.as.owner.call('approval.request', {
      draft_version_id: draftB.version.id,
      venue_id: blueskyVenue.id,
      account_id: blueskyAccount.id,
      route: 'api',
    });
    expect(approvalBRes.status).toBe('pending_approval');
    if (approvalBRes.status !== 'pending_approval') {
      throw new Error('Expected draftB to wait for the second reader under standingB');
    }
    const approvalBId = approvalBRes.approval.id;
    await platform.settle();
    const releasedB = await queryRows<{ id: string; kind: string }>(
      platform,
      `select id, kind from approvals where org_id = $1 and draft_version_id = $2 and kind = 'standing'`,
      [codonic.id, draftB.version.id],
    );
    expect(releasedB.length).toBeGreaterThan(0);
    expect((await app.find('approvals', approvalBId))?.state).toBe('cancelled');

    // Record live placement for day-1 Mastodon post so placement.check_live sees its removal.
    const placementA = await buildPlacement(build, {
      org_id: codonic.id,
      product_id: productA.id,
      venue_id: mastodonVenue.id,
      account_id: mastodonAccount.id,
      approval_id: approvalA.id,
      state: 'live',
      live_verified_at: build.at(minutes(15)),
      verified_by: 'api',
      provider_ref: '12345',
      url: 'https://mastodon.example/@hopsesh/12345',
      next_check_at: build.at(hours(2)),
    });
    await queryRows(platform, "update approvals set state = 'used', used_at = $1 where id = $2", [
      build.at(minutes(15)),
      approvalA.id,
    ]);
    await queryRows(
      platform,
      `insert into events (org_id, at, name, record_kind, record_id, product_id, caller_kind, params)
       values ($1, $2, 'standing.released', 'approval', $3, $4, 'job', '{}'::jsonb)`,
      [codonic.id, build.at(minutes(15)), approvalA.id, productA.id],
    );

    const runwayStart = await runOrgComputeRunway(platform);
    const startUntil = runwayStart.runs_alone_until;

    // Advance +72h in 1-hour steps with zero human or coding-agent calls.
    flow15RemovedAtNetwork = true;
    for (let hourPassed = 1; hourPassed <= 72; hourPassed += 1) {
      await platform.advance(hours(1), hours(1));
      if (hourPassed === 2 || hourPassed === 27) {
        await worker.add('placement.check_live', { org_id: codonic.id, placement_id: placementA.id });
        await platform.settle();
      }
      if (hourPassed === 12 || hourPassed === 28 || hourPassed === 60) {
        await runOrgComputeRunway(platform);
      }
    }

    // Items inside active standing approvals left; unapproved item stayed waiting.
    expect((await app.find('approvals', approvalA.id))?.kind).toBe('standing');
    expect(releasedB[0]?.kind).toBe('standing');
    expect(await app.find('approvals', unapproved.id)).toMatchObject({ state: 'pending' });

    // Proposed plan item passed answer_by and was accepted with defaulted_at.
    const defaultedItem = await app.find('plan_items', planItem.id);
    expect(defaultedItem?.state).toBe('accepted');
    expect(defaultedItem?.defaulted_at).not.toBeNull();

    // Trip removed paused standingA while standingB was never tripped (it ran cleanly to its 56h ends_at).
    expect(await app.find('standing_approvals', standingA.id)).toMatchObject({
      state: 'paused',
      trip: 'removed',
    });
    expect(await app.find('standing_approvals', standingB.id)).toMatchObject({ state: 'ended', trip: null });

    // Stop notice sent at once, nudged at +1h/+4h, escalated to backup (Omar) at +4h and owners (Dana) at +24h.
    const notices = await queryRows<{
      id: string;
      event: string;
      urgency: string;
      record_id: string;
      told_backup_at: Date | null;
      told_owners_at: Date | null;
      nudge_count: number;
    }>(
      platform,
      `select id, event, urgency, record_id, told_backup_at, told_owners_at, nudge_count
         from notifications where org_id = $1`,
      [codonic.id],
    );
    const pauseNotice = notices.find((n) => n.event === 'standing.paused' && n.record_id === standingA.id);
    expect(pauseNotice).toMatchObject({ urgency: 'stop' });
    expect(pauseNotice?.told_backup_at).not.toBeNull();
    expect(pauseNotice?.told_owners_at).not.toBeNull();
    expect((pauseNotice?.nudge_count ?? 0) >= 2).toBe(true);

    // runway.low fired once for the stream under 2 days with its own stop notice.
    const runwayLowEvents = (await app.events(codonic.id)).filter((e) => e.name === 'runway.low');
    expect(runwayLowEvents).toHaveLength(1);
    expect(notices.filter((n) => n.event === 'runway.low' && n.urgency === 'stop')).toHaveLength(1);

    const runwayAfter = await runOrgComputeRunway(platform);
    expect(runwayAfter.runs_alone_until).not.toEqual(startUntil);

    // Omar snoozes the first stop notice in UI with "Leave it until" -> zero further mail/push nudges.
    const omarPage = await open(people.omar, { at: '/notifications' });
    const noticeRow = omarPage.getByTestId(`notification-${pauseNotice?.id ?? ''}`);
    await expect(noticeRow).toBeVisible();
    await noticeRow.getByRole('button', { name: 'Leave it until' }).click();
    const snoozeUntil = new Date(app.clock.now().getTime() + days(5)).toISOString().slice(0, 10);
    await noticeRow.getByLabel('Leave it until').fill(snoozeUntil);
    await noticeRow.getByRole('button', { name: 'Leave it', exact: true }).click();
    await expect(noticeRow).toContainText(/Left by Omar Haddad until/);

    const pushBefore = platform.fakes.push.sent.filter(
      ({ message }) => message.notification_id === pauseNotice?.id,
    ).length;
    const mailBefore = platform.fakes.mail.sent.filter(({ subject }) =>
      subject.includes('paused itself'),
    ).length;

    await platform.advance(hours(26), hours(1));

    const pushAfter = platform.fakes.push.sent.filter(
      ({ message }) => message.notification_id === pauseNotice?.id,
    ).length;
    const mailAfter = platform.fakes.mail.sent.filter(({ subject }) =>
      subject.includes('paused itself'),
    ).length;
    expect(pushAfter).toBe(pushBefore);
    expect(mailAfter).toBe(mailBefore);

    await endsWell(platform, {
      operations: ['notification.snooze'],
      events: [
        'standing.released',
        'runway.low',
        'decision.defaulted',
        'placement.removed',
        'standing.paused',
        'notice.escalated',
        'notice.snoozed',
      ],
      tasks: ['reviewer.second'],
      secrets: [plantedSecret],
    });
  });
});

test.describe('Flow 16: weekly review on review_day and coding-agent rules', () => {
  test.use({ platformOptions: { outside: socialOutsideFetch } });

  test('opens from digest, undoes without re-default, renews, gives and releases first item, closes, and checks agent rules', async ({
    open,
    platform,
  }) => {
    flow15RemovedAtNetwork = false;
    await queryRows(
      platform,
      `insert into platform_settings (key, value) values ('job.schedules', $1::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [JSON.stringify(deferredCronSchedules)],
    );
    const world = await oneWeek(platform);
    const { app } = platform;
    const { working, proposed, bluesky, product, decided, text } = world;
    const agentToken = tokenOf(people.dana.identityId, 'operate');
    // Sample placements from oneWeek have no live network accounts; clear their polling timers.
    await queryRows(
      platform,
      'update placements set next_check_at = null, replies_until = null where org_id = $1',
      [codonic.id],
    );

    const bConnId = await connectProvider(app, {
      org_id: codonic.id,
      provider: 'bluesky',
      credential: blueskyRecordings.credential,
      values: {
        external_id: blueskyRecordings.mina.did,
        external_name: `@${blueskyRecordings.mina.handle}`,
        can_write: true,
      },
    });
    await queryRows(platform, 'update accounts set connection_id = $1 where id = $2', [
      bConnId,
      bluesky.account.id,
    ]);

    for (const provider of [platform.fakes.model.anthropic, platform.fakes.model.gemini]) {
      provider.script('reviewer.second', {
        output: { answer: 'agree', reason: 'Inside the changelog scope.', words: [] },
      });
    }

    // Put a waiting platform-written item inside the proposed standing approval scope so giving releases it.
    const { version: waitingVersion } = await text(bluesky, {
      title: 'hopsesh 0.10 changelog',
      body: 'hopsesh 0.10 is out with faster local resume.',
      text_kind: 'changelog',
    });
    await queryRows(platform, "update draft_versions set author_provider = 'anthropic' where id = $1", [
      waitingVersion.id,
    ]);
    const waitingRes = await app.as.owner.call('approval.request', {
      draft_version_id: waitingVersion.id,
      venue_id: bluesky.place.id,
      account_id: bluesky.account.id,
      route: 'api',
    });
    expect(waitingRes.status).toBe('pending_approval');
    if (waitingRes.status !== 'pending_approval') {
      throw new Error('Expected waitingVersion to wait for a standing approval');
    }
    const waitingRequestId = waitingRes.approval.id;

    // Reuse the plan created by oneWeek(platform) for a second defaulted plan item so decision.undo is allowed.
    const [plan] = await queryRows<{ id: string }>(
      platform,
      'select id from plans where org_id = $1 and product_id = $2',
      [codonic.id, product.id],
    );
    if (plan === undefined) throw new Error('Expected oneWeek(platform) to create the product plan');
    const agentDecided = await buildPlanItem(app.build, {
      org_id: codonic.id,
      product_id: product.id,
      plan_id: plan.id,
      title: 'Add installation FAQ section',
      state: 'accepted',
      defaulted_at: new Date('2027-01-08T10:00:00Z'),
    });

    // Set Tuesday (today) as Dana's review_day with digest due in 5 minutes (10:05 Berlin = 09:05 UTC).
    await buildNotificationSchedule(app.build, {
      org_id: codonic.id,
      membership_id: people.dana.membershipId,
      review_day: 'tuesday',
      digest_at: '10:05',
      digest_on: true,
    });
    const runwayBefore = await runOrgComputeRunway(platform);
    const untilBefore = runwayBefore.runs_alone_until;

    await platform.advance(minutes(10), minutes(5));
    const digest = platform.fakes.mail
      .to(people.dana.email)
      .find((mail) => mail.subject.includes('weekly review'));
    expect(digest).toBeDefined();
    const reviewLink = digest?.text.match(/Start the review, about 15 minutes:\n(https?:\/\/\S+)/)?.[1];
    expect(reviewLink).toBeDefined();
    const digestUrl = new URL(reviewLink ?? '');
    expect(digestUrl.pathname).toBe('/review');

    const page = await open(people.dana, { at: `${digestUrl.pathname}${digestUrl.search}` });
    await expect(page.getByTestId('went-out')).toBeVisible();
    await expect(page.getByTestId(`decided-plan_item:${decided.id}`)).toBeVisible();
    await expect(page.getByTestId(`standing-${working.id}`)).toBeVisible();
    await expect(page.getByTestId(`give-${proposed.id}`)).toBeVisible();
    await expect(page.getByTestId('question-windows')).toContainText(question);
    await expect(page.getByText('Answer the thread about brew logs in r/homebrewing')).toBeVisible();

    // Dana undoes one decision, and advancing past another wait window does NOT default it again.
    await page.getByTestId(`undo-plan_item:${decided.id}`).click();
    await expect(page.getByText('It is undone, and waits for a person again.')).toBeVisible();
    await platform.advance(hours(25), hours(1));
    expect(await app.find('plan_items', decided.id)).toMatchObject({
      state: 'proposed',
      defaulted_at: null,
      default_action: 'wait',
    });

    // Dana renews the ending-soon standing approval.
    await page.getByTestId(`renew-${working.id}`).click();
    await expect(page.getByTestId('confirm')).toBeVisible();
    await page.getByTestId('confirm-yes').click();
    await expect(page.getByText('It is renewed.')).toBeVisible();
    const renewed = await app.find('standing_approvals', working.id);
    expect(renewed?.ends_at.getTime()).toBeGreaterThan(new Date(working.ends_at).getTime());

    // Dana gives the proposed standing approval, and its first waiting item releases under it.
    await page.getByTestId(`give-${proposed.id}`).click();
    await page.getByTestId('give').click();
    await page.getByTestId('confirm-yes').click();
    await expect(page.getByTestId('state')).toHaveText('Active');
    await platform.settle();

    const releasedRows = await queryRows<{ kind: string; standing_approval_id: string | null }>(
      platform,
      `select kind, standing_approval_id from approvals
        where org_id = $1 and draft_version_id = $2 and kind = 'standing'`,
      [codonic.id, waitingVersion.id],
    );
    expect(releasedRows.length).toBeGreaterThan(0);
    expect(releasedRows[0]).toMatchObject({ kind: 'standing', standing_approval_id: proposed.id });
    expect((await app.find('approvals', waitingRequestId))?.state).toBe('cancelled');

    // Close the review and verify weekly_reviews counts and moved runs_alone_until.
    await page.goto('/review');
    await page.getByTestId('close-review').click();
    await expect(page.getByText('The review is closed.')).toBeVisible();
    const reviewRow = await queryRows<{
      went_out_count: number;
      decided_without_count: number;
      asked_count: number;
      closed_at: Date | null;
    }>(
      platform,
      `select went_out_count, decided_without_count, asked_count, closed_at
         from weekly_reviews where org_id = $1 and membership_id = $2
         order by week_start desc limit 1`,
      [codonic.id, people.dana.membershipId],
    );
    expect(reviewRow[0]?.closed_at).not.toBeNull();
    expect(reviewRow[0]?.went_out_count).toBeGreaterThan(0);
    const runwayAfter = await runOrgComputeRunway(platform);
    expect(runwayAfter.runs_alone_until?.getTime() ?? 0).toBeGreaterThan(untilBefore?.getTime() ?? 0);

    // Coding agent allowances and refusals (extend seeded token expiry past the +25h clock advance above).
    await queryRows(platform, 'update api_tokens set expires_at = $1 where org_id = $2', [
      app.build.at(days(30)),
      codonic.id,
    ]);
    await queryRows(platform, 'update mcp_logins set expires_at = $1 where org_id = $2', [
      app.build.at(days(30)),
      codonic.id,
    ]);
    const week = await app.agent.operate.ok('weekly.get', {});
    expect(week.counts.went_out).toBeGreaterThan(0);
    const closedByAgent = await app.agent.operate.ok('weekly.close', {});
    expect(closedByAgent.review).not.toBeNull();
    await app.agent.operate.ok('decision.undo', { decision_id: `plan_item:${agentDecided.id}` });

    expect(
      await app.agent.operate.refused('standing.renew', {
        standing_approval_id: working.id,
        ends_at: app.build.at(days(28)).toISOString(),
      }),
    ).toMatchObject({ reason: 'never' });
    expect(
      await app.agent.operate.refused('standing.give', {
        standing_approval_id: proposed.id,
        fingerprint: proposed.fingerprint,
      }),
    ).toMatchObject({ reason: 'never' });

    await endsWell(platform, {
      operations: ['decision.undo', 'standing.renew', 'standing.give', 'weekly.close'],
      events: ['decision.undone', 'standing.renewed', 'standing.given', 'standing.released'],
      tasks: ['reviewer.second'],
      secrets: [agentToken],
    });
  });
});

const plantedMailboxState: { answer: { found: boolean; code: string | null; arrived_at: string | null } } = {
  answer: { found: false, code: null, arrived_at: null },
};

const silentBrokerLog = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function secretKeyMaterial(valueOrPath: string): string[] {
  const raw = existsSync(valueOrPath) ? readFileSync(valueOrPath, 'utf8').trim() : valueOrPath.trim();
  const decoded = Buffer.from(raw, 'base64');
  const hex = decoded.length === 32 && decoded.toString('base64') === raw ? [decoded.toString('hex')] : [];
  return [raw, ...hex];
}

test.describe('Planted secrets: unified 26 §13 sweep', () => {
  test.use({
    platformOptions: {
      plugins: [createBrowserPlugin({ brokerKeys: flow8BrokerKeys })],
      ports: {
        browser: {
          command: async (_call: unknown, session: unknown) =>
            flow8BrowserHook.handle(session as Record<string, unknown>),
          fetch: async ({ url }: { url: string }) => ({
            url,
            status: 200,
            content_type: 'text/html; charset=utf-8',
            bytes: 28,
            redirects: 0,
            text: '<html><body>ok</body></html>',
          }),
          platform_hosts: ['superseo.example'],
          sealing_keys: [cloudKeys.sealing.public_key],
          tellRunner: async () => true,
        } as never,
        connectors: {
          host: {
            read: async () => ({ answer: { ...plantedMailboxState.answer } }),
          },
        } as never,
      },
    },
  });

  test('plants unique markers across every 26 §13 store and finds zero hits across DB dump, logs, traces, exports, and recordings', async ({
    platform,
  }) => {
    const { app } = platform;
    const { build } = app;
    const runnerKeys = { identity: newIdentityKey(), sealing: newSealingKey() };
    const tag = randomBytes(6).toString('hex');

    const cloudVaultMarker = `PLANTED_CLOUD_VAULT_${tag}`;
    const runnerVaultMarker = `PLANTED_RUNNER_VAULT_${tag}`;
    const totpSeedMarker = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXQ';
    const mailedCodeMarker = `849${tag.slice(0, 3).replace(/[^0-9]/g, '7')}`;
    const profileCookieMarker = `PLANTED_PROFILE_COOKIE_${tag}`;
    const connectionSecretMarker = `PLANTED_CONN_SECRET_${tag}`;
    const providerKeyMarker = `PLANTED_PROVIDER_KEY_${tag}`;

    const port = (app.main.http.server.address() as AddressInfo).port;
    const broker = createFakeBroker({
      dialer: 'broker',
      origin: `http://127.0.0.1:${port}`,
      clock: app.clock,
      newId: () => crypto.randomUUID(),
      identity: cloudKeys.identity,
      sealing: cloudKeys.sealing,
    });
    void broker.run();
    await waitUntil(() => broker.isUp, 'broker connected for planted-secrets sweep');

    const driverAnswers: unknown[] = [];
    try {
      await build.row('feature_switches', {
        key: 'cloud_signed_in',
        org_id: codonic.id,
        is_on: true,
        reason: 'Planted secrets test',
      });
      const product = await buildProduct(build, { org_id: codonic.id, key: 'sec-prod', name: 'SecProd' });
      const venueOrigin = 'https://forum-sec.example';
      const venue = await buildVenue(build, {
        network: 'forum-sec-26',
        name: 'SecForum',
        url: `${venueOrigin}/`,
        hosts: ['forum-sec.example'],
        browser_rule: json({ may_write: true, code_sender: 'noreply@forum-sec.example' }) as never,
      });
      const account = await buildAccount(build, {
        org_id: codonic.id,
        venue_id: venue.id,
        owner_id: people.dana.membershipId,
        label: 'SecForum account',
        runs_on: 'runner_first',
      });

      // 1. Enrolled fake runner + runner vault entry sealed to runner sealing key.
      const runner = await buildRunner(build, {
        org_id: codonic.id,
        label: 'SecRunner',
        state: 'enrolled',
        public_key: Buffer.from(runnerKeys.identity.public_key),
        sealing_key: Buffer.from(runnerKeys.sealing.public_key),
        online_since: app.clock.now(),
      });
      const sealedRunnerSecret = Buffer.from(
        await sealTo(runnerKeys.sealing.public_key, runnerVaultMarker, {
          org_id: codonic.id,
          account_id: account.id,
          kind: 'password',
          origin: venueOrigin,
        }),
      ).toString('base64');
      driverAnswers.push(
        await app.as.owner.ok('browser.vault_set', {
          account_id: account.id,
          kind: 'password',
          label: 'Runner password',
          origin: venueOrigin,
          at: { place: 'runner', runner_id: runner.id },
          sealed: sealedRunnerSecret,
        }),
      );

      // 2. Cloud vault entry sealed to cloud broker key.
      const sealedCloudSecret = Buffer.from(
        await sealTo(cloudKeys.sealing.public_key, cloudVaultMarker, {
          org_id: codonic.id,
          account_id: account.id,
          kind: 'password',
          origin: venueOrigin,
        }),
      ).toString('base64');
      driverAnswers.push(
        await app.as.owner.ok('browser.vault_set', {
          account_id: account.id,
          kind: 'password',
          label: 'Cloud password',
          origin: venueOrigin,
          at: { place: 'cloud' },
          sealed: sealedCloudSecret,
        }),
      );

      // 3. TOTP seed vault entry + computed code.
      const totpCode = authenticatorCode(readAuthenticatorSecret(totpSeedMarker), app.clock.now()).code;
      const sealedTotp = Buffer.from(
        await sealTo(cloudKeys.sealing.public_key, totpSeedMarker, {
          org_id: codonic.id,
          account_id: account.id,
          kind: 'totp_seed',
          origin: venueOrigin,
        }),
      ).toString('base64');
      driverAnswers.push(
        await app.as.owner.ok('browser.vault_set', {
          account_id: account.id,
          kind: 'totp_seed',
          label: 'SecForum TOTP',
          origin: venueOrigin,
          at: { place: 'cloud' },
          sealed: sealedTotp,
        }),
      );
      driverAnswers.push(
        await app.as.owner.ok('account.code_source_set', {
          account_id: account.id,
          code_source: 'authenticator',
        }),
      );

      // 4. Cloud profile cookie encrypted at rest in fake file store.
      const [existingProfile] = (await app.as.owner.ok('browser.profile_list', { account_id: account.id }))
        .items;
      const profile =
        existingProfile ??
        (await buildBrowserProfile(build, {
          org_id: codonic.id,
          account_id: account.id,
          state: 'signing_in',
          signed_in_at: null,
          signed_in_origins: [venueOrigin],
          file_key: null,
          wrapped_key: null,
        }));
      const profileDataKey = randomBytes(32);
      const profileIv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', profileDataKey, profileIv);
      const encryptedCookie = Buffer.concat([
        profileIv,
        cipher.update(JSON.stringify({ cookies: [{ name: 'sid', value: profileCookieMarker }] })),
        cipher.final(),
        cipher.getAuthTag(),
      ]);
      const profileFileKey = `${codonic.id}/${profile.id}`;
      await app.fakes.files.files.put({
        key: profileFileKey,
        body: encryptedCookie,
        content_type: 'application/octet-stream',
      });

      // 5. Connection secret sealed with app secrets port.
      const connection = await buildConnection(build, {
        org_id: codonic.id,
        provider: 'search_console',
        kind: 'source',
        credential_kind: 'oauth',
        state: 'healthy',
      });
      const connSecretId = crypto.randomUUID();
      await app.database.api.transaction({ kind: 'job', app: 'app', orgId: codonic.id }, async (trx) => {
        const call = jobCall({
          trx,
          jobKind: 'collect.console_screen',
          orgId: codonic.id,
          clock: app.clock,
          ids: app.main.api.ids,
          jobs: app.main.api.ports.jobs,
        });
        const wrappedProfileKey = await app.main.api.ports.secrets.seal(
          call,
          { table: 'browser_profiles', id: profile.id },
          profileDataKey,
        );
        await trx
          .updateTable('browser_profiles')
          .set({
            state: 'ready',
            signed_in_at: app.clock.now(),
            file_key: profileFileKey,
            wrapped_key: wrappedProfileKey,
          })
          .where('org_id', '=', codonic.id)
          .where('id', '=', profile.id)
          .execute();
        const sealedConn = await app.main.api.ports.secrets.seal(
          call,
          { table: 'connection_secrets', id: connSecretId },
          Buffer.from(connectionSecretMarker),
        );
        await buildConnectionSecret(build, {
          id: connSecretId,
          org_id: codonic.id,
          connection_id: connection.id,
          ciphertext: sealedConn,
        });
      });

      // 6. Platform provider key sealed with master keys (uses admin DB role for set_provider_key).
      const masterKeys = readMasterKeys(testKeys.MASTER_KEY_FILE);
      await app.database.admin.transaction({ kind: 'job', app: 'admin' }, async (trx) => {
        const call = jobCall({
          trx,
          jobKind: 'sweep.timers',
          orgId: null,
          clock: app.clock,
          ids: app.admin.api.ids,
          jobs: app.admin.api.ports.jobs,
        });
        await setPlatformSecret(
          { ...call, caller: { server: 'admin', kind: 'person', id: staff.owner.identityId } } as never,
          masterKeys,
          { table: 'provider_keys', key: 'anthropic' },
          providerKeyMarker,
        );
      });

      // 7. Mailed sign-in code returned via the connected mailbox code rule (never sent by platform mailer).
      const gmailConnection = await buildConnection(build, {
        org_id: codonic.id,
        provider: 'gmail',
        kind: 'mail',
        credential_kind: 'oauth',
        state: 'healthy',
      });
      await buildMailbox(build, {
        org_id: codonic.id,
        owner_member_id: people.dana.membershipId,
        connection_id: gmailConnection.id,
        address: people.dana.email,
        state: 'sending',
      });
      plantedMailboxState.answer = {
        found: true,
        code: mailedCodeMarker,
        arrived_at: app.clock.now().toISOString(),
      };

      // 8. Session secret (bearer token) + actual secret key contents (base64 & hex, never file paths).
      const sessionSecretMarker = await platform.session(people.dana, { phone: true });
      const signingKeyMarkers = [
        ...secretKeyMaterial(testKeys.MASTER_KEY_FILE),
        ...secretKeyMaterial(testKeys.PASS_SIGNING_KEY_FILE),
        Buffer.from(cloudKeys.sealing.private_key).toString('base64'),
        Buffer.from(cloudKeys.sealing.private_key).toString('hex'),
        Buffer.from(runnerKeys.sealing.private_key).toString('base64'),
        Buffer.from(runnerKeys.sealing.private_key).toString('hex'),
        Buffer.from(runnerKeys.identity.private_key).toString('base64'),
        Buffer.from(runnerKeys.identity.private_key).toString('hex'),
      ];

      const cloudPlace = createCloudPlace({
        identity: cloudKeys.identity,
        sealing: cloudKeys.sealing,
        pass_keys: [],
        profiles: '/tmp/profiles-unused',
        release: 'test',
        log: silentBrokerLog,
      });

      // Exercise browser session, real broker TOTP computation, mailbox code rule decryption,
      // cloud profile decryption, recording row, vault/account/connection reads, and org export.
      const task = await buildTask(build, {
        org_id: codonic.id,
        product_id: product.id,
        venue_id: venue.id,
        account_id: account.id,
        kind: 'communities.community_post',
        state: 'preparing',
        route: 'browser',
      });
      const opened = await app.as.member.ok('browser.session_open', {
        task_id: task.id,
        account_id: account.id,
      });
      driverAnswers.push(opened);
      await waitUntil(async () => {
        await flushBroker(platform, 1);
        return (await app.find('browser_sessions', opened.id))?.state === 'running';
      }, 'planted-secret browser session running');

      const sessionOpen = broker.askedFor('session_open').at(-1);
      if (sessionOpen === undefined) throw new Error('broker did not receive session_open');

      // Real broker profile key + AES-256-GCM cookie decryption.
      const decryptedProfileKey = await cloudPlace.profile(sessionOpen)?.key();
      if (decryptedProfileKey === undefined) throw new Error('broker did not receive profile key');
      const storedProfile = app.fakes.files.kept.get(profileFileKey);
      if (storedProfile === undefined) throw new Error('encrypted profile blob missing from fake storage');
      const profileIvOut = storedProfile.body.subarray(0, 12);
      const profileTagOut = storedProfile.body.subarray(storedProfile.body.length - 16);
      const profileCipherOut = storedProfile.body.subarray(12, storedProfile.body.length - 16);
      const decipher = createDecipheriv('aes-256-gcm', decryptedProfileKey, profileIvOut);
      decipher.setAuthTag(profileTagOut);
      const decryptedProfile = Buffer.concat([decipher.update(profileCipherOut), decipher.final()]).toString(
        'utf8',
      );
      expect(decryptedProfile).toContain(profileCookieMarker);

      // Real broker vault decryption + TOTP computation.
      const authSource = await broker.report('code_source', {
        session_id: opened.id,
        origin: venueOrigin,
        asks_for: 'authenticator_code',
        asked_at: app.clock.now().toISOString(),
        tries: 0,
      });
      if (authSource.from !== 'authenticator') {
        throw new Error(`expected authenticator code source, got ${authSource.from}`);
      }
      const totpVaultEntry = cloudPlace
        .vault(sessionOpen)
        .find((entry) => entry.id === authSource.vault_entry_id);
      if (totpVaultEntry === undefined) throw new Error('broker did not receive totp_seed vault entry');
      const brokerTotpCode = authenticatorCode(
        readAuthenticatorSecret(await totpVaultEntry.open()),
        app.clock.now(),
      ).code;
      expect(brokerTotpCode).toBe(totpCode);
      await broker.report('code_entered', {
        session_id: opened.id,
        origin: venueOrigin,
        source: 'authenticator',
        at: app.clock.now().toISOString(),
      });

      // Real mailbox code rule + broker mailedCode decryption.
      await app.as.owner.ok('account.code_source_set', {
        account_id: account.id,
        code_source: 'mailbox_rule',
      });
      const mailSource = await broker.report('code_source', {
        session_id: opened.id,
        origin: venueOrigin,
        asks_for: 'mail_code',
        asked_at: app.clock.now().toISOString(),
        tries: 0,
      });
      if (mailSource.from !== 'mailbox') {
        throw new Error(`expected mailbox code source, got ${mailSource.from}`);
      }
      expect(cloudPlace.mailedCode(mailSource.sealed_code, opened.id)).toBe(mailedCodeMarker);
      await broker.report('code_entered', {
        session_id: opened.id,
        origin: venueOrigin,
        source: 'mailbox_rule',
        at: new Date(app.clock.now().getTime() + 1_000).toISOString(),
      });
      await app.as.member.ok('browser.session_close', { session_id: opened.id, goal_met: true });
      await waitUntil(
        async () => (await app.find('browser_sessions', opened.id))?.state === 'finished',
        'planted-secret browser session closed',
      );
      const [sessionRecording] = await queryRows<{ file_key: string | null }>(
        platform,
        'select file_key from recordings where session_id = $1',
        [opened.id],
      );
      const recordingKey = sessionRecording?.file_key ?? `recordings/sec-${tag}`;
      if (!app.fakes.files.kept.has(recordingKey)) {
        await app.fakes.files.files.put({
          key: recordingKey,
          body: Buffer.from('opaque-recording-bytes'),
          content_type: 'video/webm',
        });
      }

      driverAnswers.push(await app.as.owner.ok('browser.vault_list', { account_id: account.id }));
      driverAnswers.push(await app.as.owner.ok('account.get', { account_id: account.id }));
      driverAnswers.push(
        await app.as.owner.ok('org.export_start', {
          records: [
            'products',
            'plan_items',
            'runs',
            'run_steps',
            'model_calls',
            'org_lessons',
            'drafts',
            'approvals',
          ],
          format: 'jsonl',
        }),
      );
      await platform.settle();

      const markers = [
        cloudVaultMarker,
        runnerVaultMarker,
        totpSeedMarker,
        totpCode,
        mailedCodeMarker,
        profileCookieMarker,
        connectionSecretMarker,
        providerKeyMarker,
        sessionSecretMarker,
        ...signingKeyMarkers,
      ];

      // Full DB dump across every table in public schema.
      const tables = await queryRows<{ tablename: string }>(
        platform,
        `select tablename from pg_tables where schemaname = 'public' order by tablename`,
      );
      const dbChunks: string[] = [];
      for (const { tablename } of tables) {
        const safe = tablename.replace(/[^a-zA-Z0-9_]/g, '');
        const rows = await queryRows<{ raw: string }>(
          platform,
          `select row_to_json(t)::text as raw from "${safe}" t`,
        );
        dbChunks.push(...rows.map((r) => r.raw));
      }

      // Logs, traces (model requests + run/audit/event rows already inside dbChunks), exports, recordings, driver answers.
      const fileChunks = [...app.fakes.files.kept.values()].flatMap((file) => [
        file.body.toString('utf8'),
        file.body.toString('base64'),
      ]);
      const haystack = [
        ...dbChunks,
        ...platform.log,
        ...Object.values(platform.fakes.model).flatMap((p) => p.requests.map((r) => JSON.stringify(r))),
        ...driverAnswers.map((a) => JSON.stringify(a)),
        ...platform.fakes.mail.sent.map((m) => JSON.stringify(m)),
        ...platform.fakes.push.sent.map((p) => JSON.stringify(p)),
        ...fileChunks,
      ];
      for (const marker of markers) {
        const hits = haystack.filter((chunk) => chunk.includes(marker));
        expect(hits, 'planted secret leaked into dump/logs/traces/exports/recordings').toHaveLength(0);
      }
    } finally {
      plantedMailboxState.answer = { found: false, code: null, arrived_at: null };
      await broker.stop();
    }
  });
});
