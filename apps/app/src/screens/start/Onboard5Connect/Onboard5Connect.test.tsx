import type { DataOf } from '@superseo/screens/define';
import {
  type Answers,
  away,
  fixedId,
  needsConfirm,
  ok,
  personOf,
  refused,
  signedInJustNow,
} from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

type ProductRow = DataOf<'main', 'product.list'>['items'][number];
type CatalogData = DataOf<'main', 'connection.catalog'>;
type Connection = DataOf<'main', 'connection.list'>['items'][number];
type Account = DataOf<'main', 'account.list'>['items'][number];
type Standing = DataOf<'main', 'standing.list'>['items'][number];

const productId = fixedId('product', 'hopsesh');
const accountId = fixedId('account', 'bluesky');
const standingId = fixedId('standing_approval', 'bluesky');
const connId = fixedId('connection', 'github');
const venueId = fixedId('venue', 'bluesky');
const at = '2027-01-12T09:00:00.000Z';

const hopsesh: ProductRow = {
  id: productId,
  key: 'hopsesh',
  name: 'hopsesh',
  type: 'open_source',
  one_line: 'Continue coding-agent sessions.',
  state: 'planned',
  state_reason: null,
  state_changed_at: at,
  onboarding: null,
  paused: false,
  paused_by: null,
  paused_at: null,
  waits: { tasks: 0, approvals: 0, handoffs: 0, questions: 0, decisions: 0, total: 0 },
  created_at: at,
};

const githubProvider: CatalogData['providers'][number] = {
  provider: 'github',
  name: 'GitHub',
  kind: 'source',
  gives: {
    reads: ['Repository'],
    writes: [{ what: 'Pull requests', route: 'pull_request', when: null }],
    gaps: null,
  },
  asks: {
    credential: 'app_installation',
    steps: 'Install app',
    scopes: ['contents:read'],
    how: 'app_install',
    fields: [],
    needs_host: false,
  },
  limits: [],
  connections: [{ id: connId, label: 'Codonic GitHub', state: 'healthy' }],
  unavailable: null,
  dated_changes: [],
};

const catalog: CatalogData = {
  providers: [githubProvider],
};

const connection: Connection = {
  id: connId,
  provider: 'github',
  provider_name: 'GitHub',
  host: null,
  kind: 'source',
  label: 'Codonic GitHub',
  owner: null,
  state: 'healthy',
  state_at: at,
  needs: null,
  second_try_at: null,
  switched_off: false,
  external_name: 'codonic',
  access: { credential: 'app_installation', scopes: ['contents:read'], can_write: true, set_at: at },
  used_for: [],
  used_names: [],
  product_ids: [productId],
  last_checked_at: at,
  last_ok_at: at,
  last_used_at: null,
  last_used_by: null,
  lapse: null,
  consent_expires_at: null,
  slowed_until: null,
  quota: null,
  read_budget: null,
  connected: null,
  reconnected: null,
  paused: null,
};

const account: Account = {
  id: accountId,
  venue_id: venueId,
  place: { id: venueId, name: 'Bluesky', network: 'bluesky', community: null },
  handle: 'hopsesh.codonic.dev',
  label: 'hopsesh',
  note: '',
  owner: null,
  owner_id: null,
  is_brand_account: true,
  connection_id: null,
  created_on: '2026-12-01',
  age_days: 42,
  karma: null,
  standing: 'good',
  standing_reason: null,
  standing_at: at,
  activity_read_at: null,
  promotional_share: null,
  promotional_limit: { percent: 10, is_under: true, days: 30, is_over: false },
  pacing: {
    day: { used: 0, most: 2, left: 2 },
    week: { used: 0, most: 6, left: 6 },
    gap_minutes: 60,
    last_post_at: null,
    is_halved: false,
    young_until: null,
    next_free_at: at,
    held_by: [],
  },
  stopped: null,
  paused: null,
  over_pace_at: null,
  unchanged_suggestion_at: null,
  route: { post: 'api', reply: 'api' },
  posts_as_you: [],
  runs_on: 'runner_first',
  code_source: 'none',
  sign_ins: [],
  first_used_at: null,
  added: { by: null, at },
  removed: null,
};

const standing: Standing = {
  id: standingId,
  state: 'proposed',
  kind: 'post_api',
  product_id: productId,
  product: { id: productId, name: 'hopsesh' },
  venue_id: venueId,
  place: { id: venueId, name: 'Bluesky', network: 'bluesky', community: null },
  text_tier: 'draft_ok',
  account_id: accountId,
  account: { id: accountId, handle: 'hopsesh.codonic.dev', label: 'hopsesh' },
  mailbox_id: null,
  mailbox: null,
  route: 'api',
  campaign_id: null,
  campaign: null,
  text_kind: 'weekly_note',
  scope: { text_kinds: ['weekly_note'] },
  sentence: 'Weekly notes on Bluesky, at most 4 a week.',
  scope_hash: 'sha256:scope1',
  fingerprint: 'sha256:fp1',
  caps: { per_day: 1, per_week: 4 },
  caps_count: 'items',
  used: { today: 0, this_week: 0 },
  budget_cents: 100,
  spent_cents: 0,
  starts_at: null,
  ends_at: '2027-02-09T09:00:00.000Z',
  ends_soon: false,
  hold_minutes: 60,
  proposed: { kind: 'platform_agent', by: null, run_id: null, at, reason: 'Starter proposal' },
  given_at: null,
  given_by: null,
  declined_at: null,
  declined_by: null,
  decline_reason: null,
  tightened_at: null,
  tightened_by: null,
  renewed_at: null,
  renewed_by: null,
  resumed_at: null,
  resumed_by: null,
  paused: null,
  ended: null,
  went_out: { count: 0, last_at: null },
  leaves_later: 0,
  held: 0,
  stopped_by: null,
  no_longer_possible: null,
  left_until: null,
  notice: null,
  may_approve: { allowed: true, why: null },
  created_at: at,
};

const answers = (more: Answers<'main'> = {}): Answers<'main'> => ({
  'product.list': ok({ items: [hopsesh], next_cursor: null }),
  'connection.catalog': ok(catalog),
  'connection.list': ok({ items: [connection], next_cursor: null }),
  'plan.get': ok({
    product_id: productId,
    product_state: 'planned',
    plan: null,
    no_plan: null,
    is_paused: false,
    planner_run: null,
    items: [],
    earlier_items: [],
    counts: {
      by_state: { proposed: 0, accepted: 2, running: 0, done: 0, disputed: 0, withdrawn: 0 },
      by_surface: [],
    },
    totals: { weekly_minutes: 0, once_minutes: 0, by_hand_minutes: 0, cost_cents: 0 },
    left_out: [],
    rests_on: [],
  }),
  'runner.list': ok({ items: [], next_cursor: null }),
  'account.list': ok({ items: [account], next_cursor: null }),
  'standing.list': ok({
    items: [standing],
    next_cursor: null,
    counts: { proposed: 1, active: 0, paused: 0, ended: 0, declined: 0 },
    approver: { rule: 'any_member', members: [] },
    choices: null,
  }),
  'standing.get': ok({
    ...standing,
    covers: 'Weekly notes',
    never_covers: ['First post'],
    cap_ceiling: null,
    examples: [
      {
        id: fixedId('draft_version', 'ex1'),
        draft_id: fixedId('draft', 'ex1'),
        version: 1,
        title: 'Example weekly note',
        language: 'en',
        body: 'Released v0.8.2 with improved path rewriting.',
        fields: null,
        to: null,
        subject: null,
        answers: null,
        checks: [{ check: 'mechanical', stands: 'pass' }],
        second_reader: null,
      },
    ],
    place_rule: null,
    runs_alone: null,
    trips: [],
    approved_like_it: [],
    history: [],
    approver: { rule: 'any_member', members: [] },
  }),
  'queue.runway_get': ok({
    time_zone: 'UTC',
    runs_alone_until: null,
    first_stop_at: null,
    first_stop: null,
    products: [],
  }),
  'queue.calendar': ok({
    from: '2027-01-12',
    to: '2027-02-15',
    today: '2027-01-12',
    time_zone: 'UTC',
    days: [],
  }),
  'standing.decline': ok({ ...standing, state: 'declined' }),
  'runner.enroll_start': ok({
    runner: {
      id: fixedId('runner', 'mac'),
      label: 'Mac mini',
      health: 'enrolling',
      gets_work: false,
      no_work: { reason: 'enrolling', text: 'Waiting for code.' },
      image_kind: null,
      version: null,
      newest_version: null,
      is_current: null,
      update_channel: 'stable',
      release: {
        digest: null,
        signing_key_id: null,
        signature_ok: null,
        released_at: null,
        installed_at: null,
      },
      last_update: null,
      last_seen_at: null,
      online_since: null,
      offline_since: null,
      round_trip_ms: null,
      reported: {},
      key_fingerprint: null,
      enrolled_at: null,
      enrolled: null,
      code_expires_at: '2027-01-12T10:00:00.000Z',
      revoked: null,
      online_percent_7d: 100,
      holds: { profiles: 0, vault_entries: 0, recordings: 0 },
      sessions_live: 0,
      sessions_waiting: 0,
    },
    code: 'ONE-TIME-CODE-123',
    expires_at: '2027-01-12T10:00:00.000Z',
  }),
  'account.code_source_set': (input, { confirm }) =>
    confirm ? ok({ ...account, code_source: input.code_source }) : needsConfirm('Set code source?'),
  ...more,
});

conformsToList('Onboard5Connect', {
  params: { product: 'hopsesh' },
  answers: answers(),
});

describe('Onboard5Connect', () => {
  it('renders connection cards, runner, code sources, starter standing approvals with examples, and Finish link', async () => {
    await renderScreen('Onboard5Connect', {
      params: { product: 'hopsesh' },
      answers: answers(),
    });
    expect(page.getByTestId('connection-github').textContent).toContain('GitHub');
    expect(page.getByTestId('connection-github').textContent).toContain('Connected');
    expect(page.getByTestId('runner')).not.toBeNull();
    expect(page.getByTestId(`code-source-${accountId}`).textContent).toContain('hopsesh.codonic.dev');
    expect(page.getByTestId(`standing-${standingId}`).textContent).toContain('Example weekly note');
    expect(page.getByTestId('ready').textContent).toContain('2 accepted items');
    expect(page.getByRole('link', { name: 'Finish and open hopsesh' }).getAttribute('href')).toBe(
      '/p/hopsesh',
    );
  });

  it('asks for DANGER confirmation before setting code source', async () => {
    const drawn = await renderScreen('Onboard5Connect', {
      params: { product: 'hopsesh' },
      person: 'admin',
      answers: answers(),
    });
    await drawn.press('Authenticator');
    await drawn.press('Set code source');
    await drawn.settle();
    expect(drawn.api.callsOf('account.code_source_set')[0]?.confirm).not.toBe(true);
    expect(within(page.getByTestId('confirm')).getByText('Set code source?')).not.toBeNull();
  });

  it('disables admin controls for a member', async () => {
    await renderScreen('Onboard5Connect', {
      params: { product: 'hopsesh' },
      person: 'member',
      answers: answers(),
    });
    expect(page.getByTestId('runner-enroll').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId(`code-source-save-${accountId}`).getAttribute('aria-disabled')).toBe('true');
  });

  it('clears only the succeeded provider secrets and keeps secrets on refusal', async () => {
    const keyCatalog: CatalogData = {
      providers: [
        {
          ...githubProvider,
          provider: 'keyword_data',
          name: 'Keyword data',
          asks: {
            credential: 'api_key',
            steps: 'Paste API key',
            scopes: [],
            how: 'values',
            fields: [{ name: 'api_key', label: 'API key', secret: true, required: true }],
            needs_host: false,
          },
          connections: [],
        },
        {
          ...githubProvider,
          provider: 'mastodon',
          name: 'Mastodon',
          asks: {
            credential: 'api_key',
            steps: 'Paste token',
            scopes: [],
            how: 'values',
            fields: [{ name: 'token', label: 'Access token', secret: true, required: true }],
            needs_host: true,
          },
          connections: [],
        },
      ],
    };
    const drawn = await renderScreen('Onboard5Connect', {
      params: { product: 'hopsesh' },
      person: 'admin',
      answers: answers({
        'connection.catalog': ok(keyCatalog),
        'connection.list': ok({ items: [], next_cursor: null }),
        'connection.connect': (input) =>
          input.provider === 'keyword_data'
            ? ok({
                connection: { ...connection, provider: 'keyword_data', provider_name: 'Keyword data' },
                consent: null,
              })
            : refused('invalid', 'Bad token for Mastodon'),
      }),
    });

    await drawn.user.type(page.getByTestId('connect-field-keyword_data-api_key'), 'secret-a');
    await drawn.user.type(page.getByTestId('connect-host-mastodon'), 'social.example');
    await drawn.user.type(page.getByTestId('connect-field-mastodon-token'), 'secret-m');

    await drawn.press('Connect Keyword data');
    await drawn.settle();
    expect((page.getByTestId('connect-field-keyword_data-api_key') as HTMLInputElement).value).toBe('');
    expect((page.getByTestId('connect-field-mastodon-token') as HTMLInputElement).value).toBe('secret-m');

    await drawn.press('Continue on your server');
    await drawn.settle();
    expect(page.getByText('Bad token for Mastodon')).not.toBeNull();
    expect((page.getByTestId('connect-field-mastodon-token') as HTMLInputElement).value).toBe('secret-m');
  });

  it('shows connections.outside, existing.needs, detail.outside, and unavailable note', async () => {
    await renderScreen('Onboard5Connect', {
      params: { product: 'hopsesh' },
      answers: answers({
        'connection.catalog': ok({
          providers: [
            ...catalog.providers,
            {
              ...githubProvider,
              provider: 'bluesky',
              name: 'Bluesky',
              unavailable: 'App not enabled by platform.',
              connections: [],
            },
          ],
        }),
        'connection.list': ok(
          {
            items: [{ ...connection, state: 'degraded', needs: 'reconnect' }],
            next_cursor: null,
          },
          {
            outside: [
              {
                from: 'GitHub',
                source: connId,
                read_at: at,
                text: 'Token revoked by organization admin.',
              },
            ],
          },
        ),
        'standing.get': ok(
          {
            ...standing,
            covers: 'Weekly notes',
            never_covers: ['First post'],
            cap_ceiling: null,
            examples: [
              {
                id: fixedId('draft_version', 'ex1'),
                draft_id: fixedId('draft', 'ex1'),
                version: 1,
                title: 'Reply example',
                language: 'en',
                body: 'Happy to help!',
                fields: null,
                to: null,
                subject: null,
                answers: {
                  what: 'post',
                  source: 'post-1',
                  url: null,
                  record: null,
                  stars: null,
                  app_version: null,
                },
                checks: [{ check: 'mechanical', stands: 'pass' }],
                second_reader: null,
              },
            ],
            place_rule: null,
            runs_alone: null,
            trips: [],
            approved_like_it: [],
            history: [],
            approver: { rule: 'any_member', members: [] },
          },
          {
            outside: [{ from: 'Bluesky', source: 'post-1', read_at: at, text: 'External post text' }],
          },
        ),
      }),
    });
    expect(page.getByTestId('connection-github').textContent).toContain(
      'Reconnect this provider to resume work.',
    );
    expect(page.getByTestId('connection-github').textContent).toContain(
      'Token revoked by organization admin.',
    );
    expect(page.getByTestId('connection-bluesky').textContent).toContain('App not enabled by platform.');
    expect(page.getByTestId(`standing-${standingId}`).textContent).toContain('External post text');
    expect(page.getByTestId(`standing-${standingId}`).textContent).toContain('1 of 1 checks passed');
  });

  it('does not show 0 of N connected or Needs you when connection.list fails, nor 0 accepted when plan.get fails', async () => {
    await renderScreen('Onboard5Connect', {
      params: { product: 'hopsesh' },
      answers: answers({
        'connection.list': away,
        'plan.get': refused('role', 'Plan withheld'),
      }),
    });
    expect(page.queryByText(/0 of 1 connected/)).toBeNull();
    expect(page.queryByText('Needs you')).toBeNull();
    expect(page.queryByText(/0 accepted items/)).toBeNull();
    expect(page.getByText('Plan withheld')).not.toBeNull();
  });

  it('enrolls runner, gates standing.decline on may_approve, shows vault hint for authenticator, and confirms code_source_set', async () => {
    const drawn = await renderScreen('Onboard5Connect', {
      params: { product: 'hopsesh' },
      person: personOf('main', 'admin', signedInJustNow),
      answers: answers({
        'standing.list': ok({
          items: [{ ...standing, may_approve: { allowed: false, why: 'Admins only' } }],
          next_cursor: null,
          counts: { proposed: 1, active: 0, paused: 0, ended: 0, declined: 0 },
          approver: { rule: 'admins', members: [] },
          choices: null,
        }),
      }),
    });
    expect(page.getByTestId(`standing-decline-${standingId}`).getAttribute('aria-disabled')).toBe('true');

    await drawn.user.type(page.getByTestId('runner-label'), 'Mac mini');
    await drawn.press('Make a code');
    await drawn.settle();
    expect(page.getByText('ONE-TIME-CODE-123')).not.toBeNull();
    expect(JSON.stringify(drawn.anchors.read())).not.toContain('ONE-TIME-CODE-123');
    expect(JSON.stringify(drawn.anchors.all().map((a) => a.label))).not.toContain('ONE-TIME-CODE-123');
    for (const el of document.querySelectorAll('[aria-label]')) {
      expect(el.getAttribute('aria-label')).not.toContain('ONE-TIME-CODE-123');
    }
    await drawn.user.click(within(page.getByTestId('runner')).getByRole('button', { name: 'Close' }));
    await drawn.settle();
    expect(page.queryByText('ONE-TIME-CODE-123')).toBeNull();

    await drawn.press('Authenticator');
    expect(page.getByText(/write-only authenticator secret/)).not.toBeNull();
    await drawn.press('Set code source');
    await drawn.settle();
    await within(page.getByTestId('confirm')).getByTestId('confirm-yes').click();
    await drawn.settle();
    expect(drawn.api.callsOf('account.code_source_set').some((c) => c.confirm === true)).toBe(true);
  });

  it('handles products refused state without claiming not found', async () => {
    await renderScreen('Onboard5Connect', {
      params: { product: 'hopsesh' },
      answers: answers({ 'product.list': refused('role', 'Products denied') }),
    });
    expect(page.getByText('Products denied')).not.toBeNull();
    expect(page.queryByText('This product could not be found.')).toBeNull();
  });

  it('reconnects degraded connections via connection.reconnect', async () => {
    const brokenConn: Connection = { ...connection, state: 'lost', needs: 'reconnect' };
    const drawn = await renderScreen('Onboard5Connect', {
      params: { product: 'hopsesh' },
      person: personOf('main', 'admin', signedInJustNow),
      answers: answers({
        'connection.list': ok({ items: [brokenConn], next_cursor: null }),
        'connection.reconnect': ok({ connection: brokenConn, consent: null }),
      }),
    });
    await drawn.user.click(page.getByTestId('reconnect-btn-github'));
    await drawn.settle();
    expect(drawn.api.callsOf('connection.reconnect')[0]?.input).toEqual({ connection_id: connId });
  });
});
