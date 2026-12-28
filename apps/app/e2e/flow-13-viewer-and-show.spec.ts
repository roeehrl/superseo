/**
 * Flow 13 (Sam Viewer walks every addressable main screen) and Parity Check 6
 * (built-app `superseo_gui_show` sweep across every `can_be_shown` main screen).
 * Chapter 26 section 11, chapter 18a, chapter 18b section 4.6.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page, Request } from '@playwright/test';
import { mainScreenManifest } from '../../../packages/api-contract/src/screens/index.ts';
import { createFakeMcpClient } from '../../../packages/testing/src/fakes/mcp-client.ts';
import { createTestIds } from '../../../packages/testing/src/ids.ts';
import { tokenOf } from '../../../packages/testing/src/world/index.ts';
import { sampleIds } from '../../../packages/testing/src/world/sample/index.ts';
import { endsWell, expect, origins, type Platform, people, test } from './support/index.ts';

function readMainScreenList(): readonly { name: string; shell: string; registers_view: boolean }[] {
  const path = fileURLToPath(new URL('../src/screens/list.generated.ts', import.meta.url));
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('  {"name":'))
    .map(
      (line) =>
        JSON.parse(line.trim().replace(/,$/, '')) as {
          name: string;
          shell: string;
          registers_view: boolean;
        },
    );
}

test.describe.configure({ timeout: 360_000 });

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

/** Static `ActButton` and mutating action anchors that a Viewer must never be able to trigger. */
const mutatingAnchors = new Set<string>([
  'accept',
  'accept-flag',
  'account-pause',
  'account-remove',
  'account-resume',
  'account-save',
  'account-standing-check',
  'act-submit',
  'add-account-submit',
  'add-lead-submit',
  'add-phrase-act',
  'add-source-act',
  'add-submit',
  'add-suppression-submit',
  'agents-pause',
  'agents-resume',
  'approval-expiry-save',
  'approve',
  'approve-and-send',
  'approve-now',
  'approve-only',
  'approver-rule-save',
  'archive',
  'asset-remove',
  'backup-person-save',
  'billing-cancel',
  'billing-price-consent',
  'billing-save-card',
  'budget-submit',
  'case-save',
  'check-all',
  'check-draft',
  'check-gates',
  'check-now',
  'check-one',
  'clear-say',
  'close-review',
  'close-thread',
  'code-source-save',
  'collect-now',
  'confirm-campaign',
  'confirm-fact',
  'confirm-merge',
  'confirm-profile-act',
  'create-sequence-submit',
  'data-delete-button',
  'decline',
  'decline-send',
  'default-wait-submit',
  'delete',
  'delete-org-button',
  'directive-submit',
  'discard',
  'discard-campaign',
  'dismiss-btn',
  'dispute-submit',
  'dnc-add',
  'dnc-add-submit',
  'edit-script-save',
  'edit-sequence-submit',
  'editor-save',
  'enroll-runner-submit',
  'enroll-submit',
  'escalate-send',
  'exp-save',
  'export-schedule-add',
  'export-start',
  'export-trace',
  'export-traces',
  'find-leads-submit',
  'finish-campaign',
  'give',
  'hand-back',
  'import-leads-submit',
  'import-suppression-submit',
  'indexnow-submit',
  'install-submit',
  'invite-send',
  'labels-submit',
  'lead-close',
  'lead-delete',
  'lead-note-submit',
  'lead-reopen',
  'lead-snooze',
  'learn',
  'level-save',
  'lift-suppression-submit',
  'listen-save',
  'mark-posted',
  'merge-leads-submit',
  'merge-submit',
  'mint-submit',
  'new-sequence',
  'org-save',
  'outbound-pause',
  'outbound-resume',
  'override-save',
  'override-submit',
  'paid-collect-submit',
  'pause',
  'pause-all-agents',
  'pause-campaign',
  'pause-card-pause-all',
  'pause-card-resume-all',
  'pause-mailbox-submit',
  'pause-sequence',
  'person-add-submit',
  'person-save-submit',
  'pin',
  'posted',
  'profile-confirm',
  'propose-fact',
  'propose-fact-act',
  'propose-item-act',
  'propose-standing',
  'propose-standing-submit',
  'qualify-lead',
  'query-run',
  'query-save',
  'queue-btn',
  'record-submit',
  'register-submit',
  'reject',
  'reject-fact-act',
  'reject-revision-act',
  'reject-submit',
  'release-next-set',
  'release-set',
  'remove',
  'remove-phrase-act',
  'remove-source',
  'remove-submit',
  'renew',
  'renew-send',
  'reopen',
  'replan',
  'reply-draft-submit',
  'reply-save',
  'report-send',
  'report-submit',
  'request-approval',
  'rerun-prompt',
  'resume',
  'resume-all-agents',
  'resume-campaign',
  'resume-sequence',
  'retire-link',
  'retry-run',
  'revise-item-act',
  'rollback-submit',
  'route-override-clear',
  'route-override-submit',
  'run-audit',
  'run-stop',
  'runner-enroll',
  'runner-revoke',
  'runner-save',
  'sample-now',
  'save-audience-act',
  'save-budget',
  'save-campaign-act',
  'save-credential',
  'save-draft',
  'save-group',
  'save-insight-submit',
  'save-names',
  'save-note',
  'save-note-act',
  'save-page',
  'save-page-set',
  'save-path',
  'save-product',
  'save-profile',
  'save-reply',
  'save-schedule',
  'save-settings',
  'save-source',
  'schedule-save',
  'send-back',
  'send-retry',
  'settings-general-save',
  'settings-mailbox-submit',
  'signin-switch',
  'source-add',
  'start-export',
  'start-sequence-submit',
  'stop-run',
  'stop-sequence',
  'stop-session',
  'submit-add-prompt',
  'submit-trial',
  'take-over',
  'term-save',
  'tighten',
  'tighten-send',
  'trace-dest-clear',
  'trace-dest-save',
  'trace-export-button',
  'undo',
  'veto-submit',
  'webhook-save',
  'withdraw',
]);

async function sampleVenueId(platform: Platform): Promise<string> {
  const venue = await platform.app.owner.transaction(
    { kind: 'job', app: 'app' },
    async (trx) =>
      (await trx.selectFrom('venues').select('id').where('name', '=', 'Hacker News').executeTakeFirst()) ??
      (await trx.selectFrom('venues').select('id').orderBy('name').executeTakeFirstOrThrow()),
    { readOnly: true },
  );
  return venue.id;
}

function productKeyFor(screenName: string): string {
  if (screenName === 'ProductStores') return 'pad';
  if (screenName === 'ProductOpenSource') return 'hopsesh';
  return 'mrfix';
}

function draftIdFor(screenName: string): string {
  if (screenName === 'Brief' || screenName === 'PhonePostByHand') return sampleIds.drafts.show_hn_brief;
  return sampleIds.drafts.linkedin_post;
}

function paramsForScreen(
  screen: (typeof mainScreenManifest)['screens'][number],
  venueId: string,
  { includeOptionalPath = false }: { includeOptionalPath?: boolean } = {},
): Record<string, string> {
  const values: Readonly<Record<string, string>> = {
    approval: sampleIds.approvals.linkedin_post,
    draft: draftIdFor(screen.name),
    standing: sampleIds.standing.hopsesh_bluesky,
    product: productKeyFor(screen.name),
    lead: sampleIds.leads.vindfang,
    sequence: sampleIds.sequences.nordic,
    revision: sampleIds.revisions.move_effort,
    run: sampleIds.runs.answers_moved,
    venue: venueId,
    session: sampleIds.sessions.console_read,
    thread: sampleIds.mailThreads.vindfang,
  };
  const params: Record<string, string> = {};
  for (const param of screen.params) {
    const isRequired = 'required' in param && param.required === true;
    if (isRequired || (includeOptionalPath && param.in === 'path')) {
      const value = values[param.name];
      if (value === undefined) throw new Error(`Missing sample value for ${screen.name}.${param.name}`);
      params[param.name] = value;
    }
  }
  return params;
}

function resolveAddress(address: string, params: Readonly<Record<string, string>>): string {
  return address.replaceAll(/\[(\w+)\]/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`Missing path param ${name} for ${address}`);
    return value;
  });
}

function isLongLivedStream(request: Request): boolean {
  const type = request.resourceType();
  if (type === 'eventsource' || type === 'websocket') return true;
  if ((request.headers().accept ?? '').includes('text/event-stream')) return true;
  return /\/v1\/(?:stream|chat-runs\/[^/]+\/stream|browser-sessions\/[^/]+\/live)(?:\?|$)/.test(
    request.url(),
  );
}

function isTrackedApiRequest(request: Request): boolean {
  const type = request.resourceType();
  if (type !== 'fetch' && type !== 'xhr') return false;
  if (request.method() === 'OPTIONS') return false;
  return !isLongLivedStream(request);
}

/** Tracks non-stream API requests because open SSE `/live` streams prevent Playwright `networkidle` from ever settling. */
function trackInFlightReads(page: Page): Set<Request> {
  const inFlight = new Set<Request>();
  page.on('request', (request) => {
    if (isTrackedApiRequest(request)) inFlight.add(request);
  });
  page.on('requestfinished', (request) => {
    inFlight.delete(request);
  });
  page.on('requestfailed', (request) => {
    inFlight.delete(request);
  });
  return inFlight;
}

async function waitForReadsToSettle(
  page: Page,
  inFlight: Set<Request>,
  { timeoutMs = 2_000 } = {},
): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline && !page.isClosed()) {
    if (inFlight.size > 0) {
      const remaining = Math.max(1, Math.ceil(deadline - performance.now()));
      await new Promise<void>((resolve) => {
        const timeout = AbortSignal.timeout(remaining);
        const done = () => {
          if (inFlight.size === 0 || page.isClosed() || timeout.aborted) {
            page.off('requestfinished', done);
            page.off('requestfailed', done);
            page.off('close', done);
            timeout.removeEventListener('abort', done);
            resolve();
          }
        };
        page.on('requestfinished', done);
        page.on('requestfailed', done);
        page.on('close', done);
        timeout.addEventListener('abort', done, { once: true });
      });
      if (performance.now() >= deadline) return;
      continue;
    }
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    if (inFlight.size === 0) return;
  }
}

async function assertNoEnabledMutatingControls(page: Page, screenName: string): Promise<void> {
  const enabled = await page.evaluate(
    (anchors) => {
      const blocked = new Set(anchors);
      const hits: string[] = [];
      for (const el of document.querySelectorAll('button[data-testid], [role="button"][data-testid]')) {
        const id = el.getAttribute('data-testid');
        if (id === null || !blocked.has(id)) continue;
        const style = window.getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          rect.width === 0 ||
          rect.height === 0
        ) {
          continue;
        }
        const isDisabled = el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true';
        if (!isDisabled) hits.push(id);
      }
      return hits;
    },
    [...mutatingAnchors],
  );
  expect(enabled, `enabled mutating controls for Viewer on ${screenName}`).toEqual([]);
}

test('Flow 13: Sam Viewer walks every addressable main screen read-only and API writes are refused', async ({
  open,
  platform,
  problems,
}) => {
  const venueId = await sampleVenueId(platform);

  // Spot-check direct Viewer API write calls are all refused with reason 'role'.
  const writeChecks = [
    ['fact.confirm', { fact_id: sampleIds.facts.reviews_a_set }],
    ['draft.save', { draft_id: sampleIds.drafts.linkedin_post, body: 'Viewer edit attempt' }],
    ['approval.give', { approval_id: sampleIds.approvals.linkedin_post, fingerprint: '000000000000' }],
    [
      'standing.give',
      { standing_approval_id: sampleIds.standing.hopsesh_bluesky, fingerprint: '000000000000' },
    ],
    ['product.pause', { product_id: sampleIds.products.mrfix, reason: 'Viewer pause attempt' }],
    ['org.agents_pause', { reason: 'Viewer pause attempt' }],
    ['settings.approver_rule_set', { approver_rule: 'any_member' }],
  ] as const;
  for (const [operation, input] of writeChecks) {
    const refusal = await platform.app.as.viewer.refused(operation, input);
    expect(refusal.reason, `${operation} refusal reason`).toBe('role');
  }

  const desktopScreens = mainScreenManifest.screens.filter((screen) => screen.shell === 'desktop');
  const phoneScreens = mainScreenManifest.screens.filter((screen) => screen.shell === 'phone');

  // Walk every desktop screen as Sam Viewer.
  const desktop = await open(people.sam, { at: '/today' });
  const desktopReads = trackInFlightReads(desktop);
  for (const screen of desktopScreens) {
    const params = paramsForScreen(screen, venueId);
    const path = resolveAddress(screen.address, params);
    desktopReads.clear();
    await desktop.goto(path);
    await expect(
      desktop.getByRole('heading', { level: 1 }).first(),
      `h1 visible on ${screen.name} (${path})`,
    ).toBeVisible();
    await waitForReadsToSettle(desktop, desktopReads);
    await assertNoEnabledMutatingControls(desktop, screen.name);
    expect(problems.heard, `errors after visiting ${screen.name} (${path})`).toEqual([]);
  }
  await desktop.close();

  // Walk every phone screen at 390x844 as Sam Viewer.
  const phone = await open(people.sam, { phone: true, at: '/today' });
  const phoneReads = trackInFlightReads(phone);
  for (const screen of phoneScreens) {
    const params = paramsForScreen(screen, venueId, { includeOptionalPath: screen.name === 'PhoneApproval' });
    const path = resolveAddress(screen.address, params);
    phoneReads.clear();
    await phone.goto(path);
    await expect(
      phone.getByRole('heading', { level: 1 }).first(),
      `h1 visible on ${screen.name} (${path})`,
    ).toBeVisible();
    await waitForReadsToSettle(phone, phoneReads);
    await assertNoEnabledMutatingControls(phone, screen.name);
    expect(problems.heard, `errors after visiting ${screen.name} (${path})`).toEqual([]);
  }
  await phone.close();

  await endsWell(platform, {
    operations: [],
    events: [],
    tasks: [],
    secrets: [],
  });
});

test('Parity Check 6 (main): coding agent sweeps every can_be_shown screen via superseo_gui_show over /mcp', async ({
  open,
  platform,
  problems,
}) => {
  const venueId = await sampleVenueId(platform);
  const mainScreenList = readMainScreenList();
  const showableScreens = mainScreenManifest.screens.filter((screen) => screen.can_be_shown);
  const phoneManifestScreens = mainScreenManifest.screens.filter((screen) => screen.shell === 'phone');
  const phoneListScreens = mainScreenList.filter((screen) => screen.shell === 'phone');
  expect(showableScreens.filter((screen) => screen.shell === 'desktop')).toHaveLength(60);
  expect(
    mainScreenManifest.screens.filter((screen) => screen.shell === 'phone' && screen.can_be_shown),
  ).toHaveLength(0);
  expect(phoneManifestScreens).toHaveLength(8);
  expect(phoneListScreens).toHaveLength(8);
  for (const screen of phoneManifestScreens) {
    expect(screen.can_be_shown, `${screen.name}.can_be_shown`).toBe(false);
  }
  for (const screen of phoneListScreens) {
    expect(screen.registers_view, `${screen.name}.registers_view`).toBe(false);
  }

  const page = await open(people.dana, { at: '/today' });
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

  const agent = createFakeMcpClient({
    url: `${origins.api}/mcp`,
    fetch: platform.fetch,
    clock: platform.app.clock,
    ids: createTestIds(901),
    openBrowser: () => Promise.reject(new Error('No browser sign-in expected for pre-issued token')),
  });
  agent.useToken(tokenOf(people.dana.identityId, 'operate'));

  // Wait until the open tab has finished `gui.view_register` and answers `superseo_gui_show`.
  await expect
    .poll(
      async () => {
        const res = await agent.callTool('superseo_gui_show', { screen: 'Main', params: {} });
        const content = res.structuredContent as GuiShowAnswer | undefined;
        return content?.data?.shown;
      },
      { timeout: 15_000 },
    )
    .toBe(true);

  for (const screen of showableScreens) {
    const params = paramsForScreen(screen, venueId);
    const res = await agent.callTool('superseo_gui_show', { screen: screen.name, params });
    expect(res.isError, `superseo_gui_show ${screen.name} isError`).not.toBe(true);
    const content = res.structuredContent as GuiShowAnswer | undefined;
    const data = content?.data;
    expect(data?.shown, `superseo_gui_show ${screen.name} shown (${String(data?.text ?? '')})`).toBe(true);
    const link = content?.show?.link;
    expect(link, `superseo_gui_show ${screen.name} link`).toBeDefined();
    const expectedPath = new URL(String(link)).pathname;
    await expect
      .poll(() => new URL(page.url()).pathname, {
        message: `URL pathname after superseo_gui_show ${screen.name}`,
      })
      .toBe(expectedPath);
    await expect(
      page.getByRole('heading', { level: 1 }).first(),
      `h1 visible after superseo_gui_show ${screen.name}`,
    ).toBeVisible();
    expect(problems.heard, `errors after superseo_gui_show ${screen.name}`).toEqual([]);
  }

  await page.close();
  await endsWell(platform, {
    operations: ['gui.link_set', 'gui.intent_send'],
    events: [],
    tasks: [],
    secrets: [],
  });
});
