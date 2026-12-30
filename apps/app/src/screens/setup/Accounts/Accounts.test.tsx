import type { DataOf } from '@superseo/screens/define';
import type { Person } from '@superseo/screens/session';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  personOf,
  refused,
  signedInJustNow,
  stuck,
} from '@superseo/screens/testing';
import { screen as page, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const now = '2027-01-12T09:00:00.000Z';
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };
const playId = fixedId('account', 'google_play');
const redditId = fixedId('account', 'reddit');
const venuePlay = fixedId('venue', 'google_play');
const venueReddit = fixedId('venue', 'reddit');
const venueTiktok = fixedId('venue', 'tiktok');
const venueInstagram = fixedId('venue', 'instagram');
const runnerId = fixedId('runner', 'office');
const sessionHandoffId = fixedId('session', 'console');
const sessionDoneId = fixedId('session', 'reddit_done');
const recordingId = fixedId('recording', 'reddit_done');
const profileId = fixedId('profile', 'play_cloud');
const vaultPassId = fixedId('vault', 'play_pass');
const vaultTotpId = fixedId('vault', 'play_totp');

// Real X25519 public key matching `readSealingKey(new Uint8Array(32).fill(7))`.
const testPubKeyBase64 = 'E75P6uryBMf9M1j8nAByGIHRdCeBKCJ+xnTzf3/pe20=';

type AccountRow = DataOf<'main', 'account.list'>['items'][number];
type AccountFull = DataOf<'main', 'account.get'>;
type SessionRow = DataOf<'main', 'browser.session_list'>['items'][number];
type SessionFull = DataOf<'main', 'browser.session_get'>;
type RecordingRow = DataOf<'main', 'browser.recording_list'>['items'][number];
type RecordingFull = DataOf<'main', 'browser.recording_get'>;
type ProfileRow = DataOf<'main', 'browser.profile_list'>['items'][number];
type VaultRow = DataOf<'main', 'browser.vault_list'>['items'][number];
type RunnerRow = DataOf<'main', 'runner.list'>['items'][number];
type RunnerFull = DataOf<'main', 'runner.get'>;
type VenueRow = DataOf<'main', 'venue.list'>['items'][number];

const makeVenue = (id: string, name: string, network: string, community: string | null = null): VenueRow => ({
  id,
  name,
  network,
  community,
  url: null,
  is_network: community === null,
  listen_route: 'none',
  post_route: 'by_hand',
  reply_route: 'by_hand',
  text_tier: 'assisted_draft',
  rulebook: {
    listen_route: 'none',
    post_route: 'by_hand',
    reply_route: 'by_hand',
    text_tier: 'assisted_draft',
  },
  self_promotion: null,
  rules: [],
  pacing: {
    account_per_day: 1,
    account_per_week: 3,
    minutes_after_last_post: 30,
    community: null,
    promotional_share: null,
    brand_share_percent: null,
    listing_change: null,
    open_pull_requests_most: null,
    messages_most: null,
    days_between_messages: null,
    is_stated: false,
  },
  account_gates: {},
  verification: {
    state: 'verified',
    last_verified_at: now,
    every_days: 90,
    next_at: null,
    due_at: null,
    provisional_since: null,
  },
  override: null,
  is_paused: false,
  pause_of: null,
  posts_as_you: null,
  posts_as: [],
  changes: [],
  waiting_for_reading: [],
  ties: [],
});

const playAccount: AccountRow = {
  id: playId,
  venue_id: venuePlay,
  place: { id: venuePlay, name: 'Google Play', network: 'google_play', community: null },
  handle: 'play@codonic.dev',
  label: 'Play Console',
  note: '',
  owner: dana,
  owner_id: dana.id,
  is_brand_account: true,
  connection_id: null,
  created_on: '2025-01-01',
  age_days: 740,
  karma: null,
  standing: 'good',
  standing_reason: null,
  standing_at: now,
  activity_read_at: now,
  promotional_share: 0.12,
  promotional_limit: { percent: 30, is_under: true, days: 30, is_over: false },
  pacing: {
    day: { used: 1, most: 3, left: 2 },
    week: { used: 3, most: 10, left: 7 },
    gap_minutes: 60,
    last_post_at: null,
    is_halved: false,
    young_until: null,
    next_free_at: now,
    held_by: [],
  },
  stopped: null,
  paused: null,
  over_pace_at: null,
  unchanged_suggestion_at: null,
  route: { post: 'browser', reply: 'browser' },
  posts_as_you: [],
  runs_on: 'runner_first',
  code_source: 'authenticator',
  sign_ins: [
    {
      id: profileId,
      place: 'cloud',
      runner: null,
      state: 'ready',
      state_reason: null,
      signed_in_at: '2027-01-04T09:00:00.000Z',
      last_used_at: '2027-01-10T09:00:00.000Z',
      sign_in_ends_at: '2027-02-01T09:00:00.000Z',
      session_id: null,
      last_28_days: { sessions: 10, challenged: 4, challenged_percent: 40, codes_entered: 3 },
      suggestion: 'runner_only',
    },
  ],
  first_used_at: '2026-12-01T09:00:00.000Z',
  added: { by: dana, at: '2026-11-01T09:00:00.000Z' },
  removed: null,
};

const redditAccount: AccountRow = {
  ...playAccount,
  id: redditId,
  handle: 'u/dana-reyes',
  label: 'Personal account',
  code_source: 'none',
  sign_ins: [],
  paused: { by: dana, at: now },
};

const sessionHandoff: SessionRow = {
  id: sessionHandoffId,
  kind: 'signed_in',
  state: 'handoff',
  product_id: fixedId('product', 'pad'),
  task: { id: fixedId('task', 'console'), title: 'Read Play Console' },
  account: { id: playId, handle: 'play@codonic.dev', label: 'Play Console' },
  goal: 'Read the numbers Play Console shows only on screen',
  place: 'runner',
  runner: { id: runnerId, label: 'Mac mini, office', offline_since: null },
  runner_offline_since: null,
  waits_for: null,
  start_after: null,
  queued_at: '2027-01-12T08:30:00.000Z',
  running_at: '2027-01-12T08:31:00.000Z',
  ended_at: null,
  duration_ms: null,
  ends_as: null,
  end_reason: null,
  needs_fresh_sign_in: false,
  step_count: 13,
  blocked_count: 1,
  cost_micros: 60_000,
  recording: { id: recordingId, state: 'recording', duration_ms: null, kept_until: null },
  handoff: {
    id: fixedId('handoff', 'sms'),
    session_id: sessionHandoffId,
    reason: 'sms_code',
    detail: 'Google asks for an SMS code',
    origin: 'https://accounts.google.com',
    state: 'open',
    try_number: 1,
    tries_most: 3,
    opened_at: '2027-01-12T08:48:00.000Z',
    lapses_at: '2027-01-12T09:48:00.000Z',
    reminded_at: [],
    assigned_to: dana,
    assigned_by: null,
    assigned_at: null,
    taken_by: null,
    taken_at: null,
    ended_at: null,
  },
};

const sessionDone: SessionRow = {
  ...sessionHandoff,
  id: sessionDoneId,
  state: 'finished',
  ends_as: 'finished',
  end_reason: 'goal_met',
  handoff: null,
};

const sessionFull: SessionFull = {
  ...sessionHandoff,
  allow_list: ['play.google.com', 'accounts.google.com'],
  approval_id: null,
  run_id: null,
  code_source: 'authenticator',
  deadline_at: '2027-01-12T10:00:00.000Z',
  last_progress_at: now,
  hands: 'nobody',
  opened: { by: dana, at: '2027-01-12T08:30:00.000Z' },
  closed: null,
  challenge_count: 1,
  codes_entered: { from_authenticator: 1, from_mailbox: 0 },
  actions: [],
  gaps: [],
};

const recordingRow: RecordingRow = {
  id: recordingId,
  session_id: sessionDoneId,
  place: 'cloud',
  runner: null,
  state: 'stored',
  duration_ms: 9 * 60_000,
  size_bytes: 18_000_000,
  kept_until: '2027-02-11T09:00:00.000Z',
  started_at: '2027-01-12T08:00:00.000Z',
  ended_at: '2027-01-12T08:09:00.000Z',
  deleted_at: null,
  deleted_by: null,
  is_kept: true,
  kind: 'signed_in',
  goal: 'Read r/ipad',
  product_id: fixedId('product', 'pad'),
  task: null,
  account: { id: playId, handle: 'play@codonic.dev', label: 'Play Console' },
};

const recordingFull: RecordingFull = {
  ...recordingRow,
  actions: [
    {
      n: 1,
      at: '2027-01-12T08:01:00.000Z',
      by: 'broker',
      what: 'code_from_authenticator',
      address: 'https://accounts.google.com',
      outcome: 'done',
      reason: null,
      cost_micros: 0,
      frame: null,
      text: null,
    },
  ],
  gaps: [],
  holds: [],
  frames: [],
  link: 'https://files.codonic.dev/recordings/1',
  link_expires_at: '2027-01-12T09:15:00.000Z',
  content_type: 'video/mp4',
};

const profileRow: ProfileRow = {
  id: profileId,
  account: { id: playId, handle: 'play@codonic.dev', label: 'Play Console' },
  place: 'cloud',
  runner: null,
  state: 'ready',
  state_reason: null,
  state_at: now,
  signed_in_origins: ['https://play.google.com'],
  signed_in_at: '2027-01-04T09:00:00.000Z',
  signed_in_by: dana,
  last_used_at: '2027-01-10T09:00:00.000Z',
  kept_alive_at: '2027-01-11T04:00:00.000Z',
  sign_in_ends_at: '2027-02-01T09:00:00.000Z',
  runs_on: 'runner_first',
  session_id: null,
  last_28_days: { sessions: 10, challenged: 4, challenged_percent: 40, codes_entered: 3 },
  suggestion: 'runner_only',
};

const vaultPass: VaultRow = {
  id: vaultPassId,
  account_id: playId,
  kind: 'password',
  label: 'Google sign-in',
  origin: 'https://accounts.google.com',
  place: 'cloud',
  runner: null,
  set_by: dana,
  set_at: '2027-01-04T09:00:00.000Z',
  last_used_at: '2027-01-11T08:00:00.000Z',
};

const vaultTotp: VaultRow = {
  ...vaultPass,
  id: vaultTotpId,
  kind: 'totp_seed',
  label: 'Google authenticator',
};

const runnerRow: RunnerRow = {
  id: runnerId,
  label: 'Mac mini, office',
  health: 'online',
  gets_work: true,
  no_work: null,
  image_kind: 'vm',
  version: '0.9.4',
  newest_version: '0.9.4',
  is_current: true,
  update_channel: 'stable',
  release: {
    digest: null,
    signing_key_id: null,
    signature_ok: true,
    released_at: null,
    installed_at: null,
  },
  last_update: null,
  last_seen_at: now,
  online_since: '2027-01-09T07:45:00.000Z',
  offline_since: null,
  round_trip_ms: 38,
  reported: {},
  key_fingerprint: 'aa:bb:cc',
  enrolled_at: '2026-12-14T10:12:00.000Z',
  enrolled: { by: dana, at: '2026-12-14T10:12:00.000Z' },
  code_expires_at: null,
  revoked: null,
  online_percent_7d: 98,
  holds: { profiles: 2, vault_entries: 2, recordings: 3 },
  sessions_live: 1,
  sessions_waiting: 0,
};

const runnerFull: RunnerFull = {
  ...runnerRow,
  accounts: [
    {
      account_id: playId,
      handle: 'play@codonic.dev',
      label: 'Play Console',
      profile_id: profileId,
      state: 'ready',
      signed_in_at: '2027-01-04T09:00:00.000Z',
      last_used_at: now,
      sign_in_ends_at: '2027-02-01T09:00:00.000Z',
      sessions_28d: 6,
      challenged_28d: 1,
    },
  ],
  queue: [],
  off_7d: [{ from: '2027-01-09T02:10:00.000Z', until: '2027-01-09T07:45:00.000Z' }],
};

const accountFullOf = (row: AccountRow): AccountFull => ({
  ...row,
  has_mailbox: true,
  has_code_sender: true,
  code_source_set: { by: dana, at: '2027-01-04T09:00:00.000Z' },
  codes_28_days: {
    from_authenticator: row.id === playId ? 3 : 0,
    from_mailbox: 0,
    handoffs: row.id === playId ? [{ reason: 'sms_code', count: 1 }] : [],
  },
  sessions: row.id === playId ? [sessionHandoff] : [],
  placements: [],
  history: [
    {
      at: '2027-01-04T09:00:00.000Z',
      what: 'Sign-in code source set to authenticator',
      by: dana,
      reported: null,
    },
  ],
});

const settingsData: DataOf<'main', 'settings.get'> = {
  general: {
    time_zone: 'UTC',
    default_language: 'en',
    other_languages: [],
    reminder_times: [],
    lesson_review: 'review',
    share_lessons: false,
  },
  approver_rule: 'admins',
  approval_expiry_days: 7,
  default_wait_hours: 24,
  backup_person: null,
  signin_from_vault: true,
  kept: [],
  level: { ceiling: 'read', own: null, subjects: [] },
  autonomy: [],
  breakpoints: [],
  route_overrides: [],
};

const danaMember: DataOf<'main', 'member.list'>['items'][number] = {
  membership_id: dana.id,
  name: 'Dana Reyes',
  email: 'dana@codonic.dev',
  role: 'owner',
  state: 'active',
  is_disabled: false,
  is_you: true,
  approves: 'everything',
  signs_in_with: 'google',
  last_sign_in_at: now,
  last_active_at: now,
  joined_at: '2026-01-01T00:00:00.000Z',
};

const answers: Answers<'main'> = {
  'account.list': ok({ items: [playAccount, redditAccount], next_cursor: null }),
  'venue.list': ok({
    items: [
      makeVenue(venuePlay, 'Google Play', 'google_play'),
      makeVenue(venueReddit, 'Reddit', 'reddit'),
      makeVenue(venueTiktok, 'TikTok', 'tiktok'),
      makeVenue(venueInstagram, 'Instagram', 'instagram'),
    ],
    next_cursor: null,
    requests: [],
  }),
  'member.list': ok({ items: [danaMember], invitations: [], next_cursor: null }),
  'account.get': ({ account_id }) => {
    const found = [playAccount, redditAccount].find((a) => a.id === account_id);
    return found === undefined ? refused('not_found', 'There is no such account.') : ok(accountFullOf(found));
  },
  'browser.session_list': ({ sessions }) => {
    const all = [sessionHandoff, sessionDone];
    const items =
      sessions === 'needs_you'
        ? all.filter((s) => s.state === 'handoff')
        : sessions === 'finished'
          ? all.filter((s) => s.state === 'finished')
          : all;
    return ok({ items, next_cursor: null });
  },
  'browser.session_get': ok(sessionFull),
  'browser.recording_list': ok({ items: [recordingRow], next_cursor: null }),
  'browser.recording_get': ok(recordingFull),
  'browser.profile_list': ok({ items: [profileRow], next_cursor: null }),
  'browser.vault_list': ({ seal_for }) =>
    ok({
      items: [vaultPass, vaultTotp],
      next_cursor: null,
      seal_to: seal_for === undefined ? null : { key_id: '0123456789abcdef', public_key: testPubKeyBase64 },
    }),
  'runner.list': ok({ items: [runnerRow], next_cursor: null }),
  'runner.get': ({ runner_id }) =>
    runner_id === runnerId ? ok(runnerFull) : refused('not_found', 'There is no such runner.'),
  'settings.get': ok(settingsData),
  'event.list': ok({
    missed: false,
    text: null,
    events: [
      {
        number: 10,
        at: '2027-01-12T05:23:00.000Z',
        name: 'browser.code_entered',
        record: { kind: 'browser_session', id: sessionHandoffId },
        product_id: fixedId('product', 'pad'),
        state_before: null,
        state_after: null,
        by: null,
        operation: null,
        params: { source: 'authenticator' },
        placeholder: null,
      },
    ],
    cursor: 10,
    newest: 10,
    more: false,
  }),
};

const draw = (
  more: Answers<'main'> = {},
  params: {
    account?: string;
    sessions?: 'needs_you' | 'running' | 'finished' | 'stopped';
    runner?: string;
  } = {},
  person: 'owner' | 'admin' | 'member' | 'viewer' | Person = 'owner',
) => renderScreen('Accounts', { params, person, answers: { ...answers, ...more } });

const click = async (drawn: Awaited<ReturnType<typeof draw>>, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
const type = (drawn: Awaited<ReturnType<typeof draw>>, anchor: string, text: string) =>
  drawn.user.type(page.getByTestId(anchor), text);

conformsToList('Accounts', { answers });

describe('Accounts page', () => {
  it('renders headline, KPIs, marks, challenge suggestion and links', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'One sign-in code went in by itself. One session waits for you.',
    );
    expect(page.getByTestId(`account-${playId}`)).not.toBeNull();
    expect(page.getByTestId(`session-${sessionHandoffId}`)).not.toBeNull();
    expect(page.getByTestId(`profile-${profileId}`)).not.toBeNull();
    expect(page.getByTestId(`runner-${runnerId}`)).not.toBeNull();
    expect(page.getByTestId(`codes-${playId}`)).not.toBeNull();
    expect(page.getByText('Suggested: Runner only')).not.toBeNull();
    expect(page.getByRole('link', { name: 'Access log' }).getAttribute('href')).toBe('/settings/access-log');
  });

  it('handles loading, empty, part, refused, refresh failure and offline states', async () => {
    const loading = await draw({
      'account.list': stuck,
      'browser.session_list': stuck,
      'runner.list': stuck,
      'event.list': stuck,
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Accounts and browser');
    loading.unmount();

    const empty = await draw({
      'account.list': ok({ items: [], next_cursor: null }),
      'browser.session_list': ok({ items: [], next_cursor: null }),
      'browser.recording_list': ok({ items: [], next_cursor: null }),
      'browser.profile_list': ok({ items: [], next_cursor: null }),
      'browser.vault_list': ok({ items: [], next_cursor: null, seal_to: null }),
      'runner.list': ok({ items: [], next_cursor: null }),
      'event.list': ok({ missed: false, text: null, events: [], cursor: 0, newest: 0, more: false }),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('No accounts are added yet.');
    expect(page.getByText('Add the first account you want to post or read from.')).not.toBeNull();
    expect(
      page.getByText('No accounts yet. Add an account above to configure sign-in codes.'),
    ).not.toBeNull();
    expect(page.getByText('/ 0')).not.toBeNull();
    expect(page.getByText('How accounts sign in')).not.toBeNull();
    empty.unmount();

    const bad = await draw({
      'browser.recording_list': broken,
      'event.list': refused('limit', 'Rate limited right now.'),
      'account.list': {
        ...ok({ items: [playAccount], next_cursor: null }),
        part: { n: 1, of: 2, narrow: 'Pick a network.' },
      },
    });
    expect(page.getByText('Part 1 of 2. Pick a network.')).not.toBeNull();
    expect(page.getByText('Rate limited right now.')).not.toBeNull();
    expect(page.getByTestId('fault')).not.toBeNull();
    bad.platform.setOnline(false);
    await bad.settle();
    expect(page.getByTestId('signin-switch').getAttribute('aria-disabled')).toBe('true');
    bad.unmount();

    const live = await draw();
    live.api.answer({ 'browser.recording_list': away });
    await live.event('session.finished', { kind: 'browser_session', id: sessionHandoffId });
    expect(page.getAllByText(/^Could not refresh/)).not.toHaveLength(0);
    live.unmount();
  });

  it('filters sessions via URL params and opens session & recording previews', async () => {
    const drawn = await draw();
    await drawn.press('Needs you');
    expect(drawn.address()).toBe('/accounts?sessions=needs_you');
    expect(page.getByTestId(`session-${sessionHandoffId}`)).not.toBeNull();
    expect(page.queryByTestId(`session-${sessionDoneId}`)).toBeNull();
    await click(drawn, `inspect-session-${sessionHandoffId}`);
    expect(page.getByTestId('session-inspect-modal')).not.toBeNull();
    await drawn.press('Close');
    await click(drawn, `replay-recording-${recordingId}`);
    expect(page.getByTestId('recording-replay-modal')).not.toBeNull();
    expect(drawn.api.callsOf('browser.recording_get')).toMatchObject([
      { input: { recording_id: recordingId } },
    ]);
  });
});

describe('Account drawer and D62 acts', () => {
  it('updates account details, preserves dirty edits on live event, and runs standing check/pause/resume/remove', async () => {
    const drawn = await draw(
      {
        'account.update': ok(playAccount),
        'account.standing_check': ok({
          account_id: playId,
          standing: 'good',
          standing_at: now,
          asked_at: now,
          last_read_at: now,
        }),
        'account.pause': ok({
          ...playAccount,
          paused: { by: dana, at: now },
          tasks_held: 0,
          sessions_stopped: 0,
        }),
        'account.resume': [
          needsConfirm('Resume work for play@codonic.dev.'),
          ok({ ...playAccount, tasks_released: 1 }),
        ],
        'account.remove': [
          needsConfirm('Remove play@codonic.dev and its profiles.'),
          ok({
            ...playAccount,
            removed: { by: dana, at: now },
            ended: { tasks: 0, requests: 0, standing_approvals: 0, sign_ins: 1, vault_entries: 2 },
            on_runners: [],
          }),
        ],
      },
      { account: playId },
    );
    expect(page.getByTestId('account-drawer')).not.toBeNull();
    await type(drawn, 'account-label', ' updated');
    drawn.api.answer({ 'account.get': ok({ ...accountFullOf(playAccount), label: 'Changed elsewhere' }) });
    await drawn.event('session.running', { kind: 'browser_session', id: sessionHandoffId });
    expect(page.getByTestId('changed-while-editing')).not.toBeNull();
    expect((page.getByTestId('account-label') as HTMLInputElement).value).toBe('Play Console updated');

    await click(drawn, 'account-save');
    expect(drawn.api.callsOf('account.update')).toMatchObject([
      { input: { account_id: playId, label: 'Play Console updated' } },
    ]);
    await click(drawn, 'account-standing-check');
    expect(drawn.api.callsOf('account.standing_check')).toMatchObject([{ input: { account_id: playId } }]);
    await click(drawn, 'account-pause');
    expect(drawn.api.callsOf('account.pause')).toMatchObject([{ input: { account_id: playId } }]);
    await click(drawn, 'account-remove');
    expect(drawn.api.callsOf('account.remove').map((c) => c.confirm)).toEqual([false]);
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('account.remove').map((c) => c.confirm)).toEqual([false, true]);
    expect(drawn.address()).toBe('/accounts');
  });

  it('requires DANGER confirmation for account.resume and account.code_source_set and disables authenticator without totp_seed', async () => {
    const drawn = await draw(
      {
        'account.resume': [
          needsConfirm('Resume work for u/dana-reyes.'),
          ok({ ...redditAccount, paused: null, tasks_released: 0 }),
        ],
        'account.code_source_set': [
          needsConfirm('Broker will read codes from the mailbox rule.'),
          ok({ ...redditAccount, code_source: 'mailbox_rule' }),
        ],
      },
      { account: redditId },
    );
    expect(page.getByTestId('code-source-authenticator').getAttribute('aria-disabled')).toBe('true');
    expect(
      within(page.getByTestId('account-drawer')).getAllByText(/Add an authenticator secret/).length,
    ).toBeGreaterThanOrEqual(1);
    await click(drawn, 'account-resume');
    expect(drawn.api.callsOf('account.resume').map((c) => c.confirm)).toEqual([false]);
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('account.resume').map((c) => c.confirm)).toEqual([false, true]);

    await click(drawn, 'code-source-mailbox_rule');
    await click(drawn, 'code-source-save');
    expect(drawn.api.callsOf('account.code_source_set').map((c) => c.confirm)).toEqual([false]);
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('account.code_source_set')).toMatchObject([
      { input: { account_id: redditId, code_source: 'mailbox_rule' }, confirm: false },
      { input: { account_id: redditId, code_source: 'mailbox_rule' }, confirm: true },
    ]);
  });

  it('adds an account, reports standing, opens sign-in, and shows gone state', async () => {
    const gone = await draw({}, { account: fixedId('account', 'missing') });
    expect(page.getByText(/^This account is not here/)).not.toBeNull();
    gone.unmount();

    const drawn = await draw({
      'account.add': ok(playAccount),
      'account.standing_report': ok({ ...playAccount, standing_approvals_paused: [], tasks_held: 0 }),
      'browser.session_open': ok(sessionFull),
    });
    await click(drawn, 'add-account');
    await type(drawn, 'add-account-venue-search', 'tik');
    await drawn.user.selectOptions(page.getByLabelText('Network or community'), venueTiktok);
    await type(drawn, 'add-account-handle', '@codonic');
    await click(drawn, 'add-account-submit');
    expect(drawn.api.callsOf('account.add')).toMatchObject([
      { input: { venue_id: venueTiktok, handle: '@codonic', runs_on: 'runner_first' } },
    ]);
  });
});

describe('Vault, sign-in switch, profiles and runners', () => {
  const freshOwner = personOf('main', 'owner', signedInJustNow);

  it('asks for a fresh sign-in before runner.enroll_start when sign-in is stale', async () => {
    const drawn = await draw({
      'runner.enroll_start': ok({
        runner: runnerRow,
        code: 'NEVER-SHOWN',
        expires_at: '2027-01-12T09:10:00.000Z',
      }),
    });
    await drawn.press('Enroll a runner');
    expect(page.getByText('Enter a runner name first.')).not.toBeNull();
    await type(drawn, 'enroll-runner-label', 'Desk Mini');
    await click(drawn, 'enroll-runner-submit');
    expect(drawn.address()).toBe(`/sign-in?${new URLSearchParams({ fresh: 'true', next: '/accounts' })}`);
  });

  it('seals vault secrets client-side and never leaks plaintext', async () => {
    const plain = 'super-secret-value-42';
    const drawn = await draw(
      {
        'browser.vault_set': ok(vaultPass),
        'browser.vault_remove': [
          needsConfirm('Delete Google sign-in.'),
          ok({ vault_entry_id: vaultPassId, account_id: playId, label: 'Google sign-in', on_runner: null }),
        ],
        'settings.signin_switch_set': [
          needsConfirm('Turn off platform sign-in.'),
          ok({ signin_from_vault: false }),
        ],
        'browser.profile_reset': [
          needsConfirm('Delete cookies for play@codonic.dev.'),
          ok({ ...profileRow, state: 'needs_sign_in', on_runner: null, task_id: null }),
        ],
        'browser.recording_delete': [
          needsConfirm('Delete recording.'),
          ok({ ...recordingRow, state: 'deleted', is_kept: false, on_runner: null }),
        ],
      },
      {},
      freshOwner,
    );
    await drawn.press('Store a secret');
    await type(drawn, 'vault-label', 'Login');
    await type(drawn, 'vault-origin', 'https://accounts.google.com');
    await type(drawn, 'vault-secret', plain);
    expect(JSON.stringify(drawn.anchors.read())).not.toContain(plain);
    await click(drawn, 'vault-submit');
    await waitFor(() => expect(drawn.api.callsOf('browser.vault_set')).toHaveLength(1));
    const calls = drawn.api.callsOf('browser.vault_set');
    const firstCall = calls[0];
    expect(firstCall).toBeDefined();
    const sealed = (firstCall?.input as { sealed: string } | undefined)?.sealed ?? '';
    expect(sealed.length).toBeGreaterThan(0);
    expect(sealed).not.toContain(plain);
    expect(document.body.innerHTML).not.toContain(plain);

    await click(drawn, 'signin-switch');
    expect(drawn.api.callsOf('settings.signin_switch_set').map((c) => c.confirm)).toEqual([false]);
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('settings.signin_switch_set')).toMatchObject([
      { input: { signin_from_vault: false }, confirm: false },
      { input: { signin_from_vault: false }, confirm: true },
    ]);

    await click(drawn, `remove-vault-${vaultPassId}`);
    expect(drawn.api.callsOf('browser.vault_remove').map((c) => c.confirm)).toEqual([false]);
    await click(drawn, 'confirm-yes');

    await click(drawn, `reset-profile-${profileId}`);
    expect(drawn.api.callsOf('browser.profile_reset').map((c) => c.confirm)).toEqual([false]);
    await click(drawn, 'confirm-yes');

    await click(drawn, `delete-recording-${recordingId}`);
    expect(drawn.api.callsOf('browser.recording_delete').map((c) => c.confirm)).toEqual([false]);
    await click(drawn, 'confirm-yes');
  });

  it('enrols a runner with a one-time code, renames it, and revokes after DANGER confirm', async () => {
    const code = 'ENROLL-ONCE-9981';
    const drawn = await draw(
      {
        'runner.enroll_start': ok({ runner: runnerRow, code, expires_at: '2027-01-12T09:10:00.000Z' }),
        'runner.update': ok({ ...runnerRow, label: 'Office Mini' }),
        'runner.revoke': [
          needsConfirm('Revoke Mac mini, office.'),
          ok({
            runner: { ...runnerRow, health: 'revoked' },
            signed_out: [],
            sessions_ended: 0,
            recordings_lost: 1,
          }),
        ],
      },
      {},
      freshOwner,
    );
    await drawn.press('Enroll a runner');
    await type(drawn, 'enroll-runner-label', 'Desk Mini');
    await click(drawn, 'enroll-runner-submit');
    expect(page.getByText(code)).not.toBeNull();
    expect(JSON.stringify(drawn.anchors.read())).not.toContain(code);
    expect(JSON.stringify(drawn.anchors.all().map((a) => a.label))).not.toContain(code);
    await drawn.press('Done');
    expect(page.queryByText(code)).toBeNull();
    drawn.unmount();

    const drawer = await draw(
      {
        'runner.update': ok({ ...runnerRow, label: 'Office Mini' }),
        'runner.revoke': [
          needsConfirm('Revoke Mac mini, office.'),
          ok({
            runner: { ...runnerRow, health: 'revoked' },
            signed_out: [],
            sessions_ended: 0,
            recordings_lost: 1,
          }),
        ],
      },
      { runner: runnerId },
    );
    await drawer.user.clear(page.getByTestId('runner-label'));
    await type(drawer, 'runner-label', 'Office Mini');
    await click(drawer, 'runner-save');
    expect(drawer.api.callsOf('runner.update')).toMatchObject([
      { input: { runner_id: runnerId, label: 'Office Mini' } },
    ]);
    await click(drawer, 'runner-revoke');
    expect(drawer.api.callsOf('runner.revoke').map((c) => c.confirm)).toEqual([false]);
    await click(drawer, 'confirm-yes');
    expect(drawer.api.callsOf('runner.revoke').map((c) => c.confirm)).toEqual([false, true]);
    expect(page.getByText(/can no longer be reached/)).not.toBeNull();
  });

  it('redirects to fresh sign-in before browser.vault_set when sign-in is stale', async () => {
    const drawn = await draw({ 'browser.vault_set': ok(vaultPass) });
    await drawn.press('Store a secret');
    await type(drawn, 'vault-label', 'Login');
    await type(drawn, 'vault-origin', 'https://accounts.google.com');
    await type(drawn, 'vault-secret', 'secret-value');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    await click(drawn, 'vault-submit');
    // VaultModal holds dirty, so LeaveDialog asks before redirecting to fresh sign-in.
    expect(page.getByTestId('leave')).not.toBeNull();
    expect(drawn.api.callsOf('browser.vault_set')).toHaveLength(0);
    await drawn.press('Leave without saving');
    await waitFor(() =>
      expect(drawn.address()).toBe(`/sign-in?${new URLSearchParams({ fresh: 'true', next: '/accounts' })}`),
    );
  });

  it('guards VaultModal for runner_only accounts, off runners, invalid origin, and keyRead errors', async () => {
    const runnerOnlyAccount: AccountRow = { ...playAccount, runs_on: 'runner_only' };
    const offRunner: RunnerRow = { ...runnerRow, health: 'off', last_seen_at: '2027-01-12T07:00:00.000Z' };
    const noOnline = await draw(
      {
        'account.list': ok({ items: [runnerOnlyAccount], next_cursor: null }),
        'runner.list': ok({ items: [offRunner], next_cursor: null }),
      },
      {},
      freshOwner,
    );
    await noOnline.press('Store a secret');
    expect(
      page.getAllByText('No online runner is available for this runner-only account.').length,
    ).toBeGreaterThanOrEqual(1);
    expect(page.getByTestId('vault-submit').getAttribute('aria-disabled')).toBe('true');
    noOnline.unmount();

    const keyFail = await draw({ 'browser.vault_list': broken }, {}, freshOwner);
    await keyFail.press('Store a secret');
    expect(page.getByText('Could not load the sealing key for this place.')).not.toBeNull();
    expect(page.getByTestId('vault-submit').getAttribute('aria-disabled')).toBe('true');
    await type(keyFail, 'vault-origin', 'https://accounts.google.com/path');
    expect(
      page.getAllByText(
        'Enter a pure http or https origin with no path, such as https://accounts.google.com.',
      ).length,
    ).toBeGreaterThanOrEqual(1);
    keyFail.unmount();
  });
});

describe('S15 regression checks for Accounts', () => {
  it('keeps waitingCount nonzero when session filter is finished, and handles missed events', async () => {
    const drawn = await draw(
      {
        'event.list': ok({
          missed: true,
          text: 'Older events expired.',
          events: [],
          cursor: 0,
          newest: 100,
          more: false,
        }),
      },
      { sessions: 'finished' },
    );
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('One browser session waits for you.');
    expect(
      page.getByText(
        'Events older than 14 days have aged out. The 14-day total cannot be read from this cursor.',
      ),
    ).not.toBeNull();
    drawn.unmount();
  });

  it('finds offline runner when cloud sign-in precedes offline runner sign-in', async () => {
    const firstSignIn = playAccount.sign_ins[0];
    if (firstSignIn === undefined) throw new Error('Expected sign_in fixture');
    const offlineAccount: AccountRow = {
      ...playAccount,
      sign_ins: [
        {
          ...firstSignIn,
          place: 'cloud',
          runner: null,
        },
        {
          ...firstSignIn,
          id: fixedId('profile', 'play_runner'),
          place: 'runner',
          runner: {
            id: runnerId,
            label: 'Mac mini, office',
            offline_since: '2027-01-12T06:00:00.000Z',
          },
        },
      ],
    };
    await draw({ 'account.list': ok({ items: [offlineAccount], next_cursor: null }) });
    expect(page.getByText(/^In the cloud: runner offline since /)).not.toBeNull();
  });

  it('submits standing_report, opens sign-in session, and does not leak dialog hold on CodeSourceCard', async () => {
    const drawn = await draw(
      {
        'account.standing_report': ok({ ...playAccount, standing_approvals_paused: [], tasks_held: 0 }),
        'browser.session_open': ok(sessionFull),
      },
      { account: playId },
    );
    expect(drawn.engine.holds.has('dialog')).toBe(false);
    await click(drawn, 'code-source-none');
    expect(drawn.engine.holds.has('dialog')).toBe(false);
    expect(drawn.engine.holds.has('dirty')).toBe(true);

    await type(drawn, 'report-note', 'Warning banner appeared');
    await click(drawn, 'report-submit');
    expect(drawn.api.callsOf('account.standing_report')).toMatchObject([
      { input: { account_id: playId, saw: 'warning', note: 'Warning banner appeared' } },
    ]);

    await click(drawn, 'sign-in-cloud');
    expect(drawn.api.callsOf('browser.session_open')).toMatchObject([
      { input: { account_id: playId, sign_in_at: { place: 'cloud' } } },
    ]);
  });

  it('localizes waits_for, handoff reason, action.what and action.outcome', async () => {
    const queuedSession: SessionRow = {
      ...sessionHandoff,
      state: 'queued',
      waits_for: 'cloud_slot',
    };
    const drawn = await draw(
      {
        'browser.session_list': ok({ items: [queuedSession], next_cursor: null }),
        'account.get': ok({
          ...accountFullOf(playAccount),
          codes_28_days: {
            from_authenticator: 1,
            from_mailbox: 0,
            handoffs: [{ reason: 'sms_code', count: 2 }],
          },
        }),
      },
      { account: playId },
    );
    expect(page.getByText(/Waiting for a cloud browser slot|a cloud browser slot/)).not.toBeNull();
    expect(page.getByText('SMS code: 2')).not.toBeNull();
    await click(drawn, `replay-recording-${recordingId}`);
    expect(page.getByText(/A code was entered from the authenticator|Opened a page/)).not.toBeNull();
  });

  it('shows unattended 2FA checklist in AccountDrawer, packs username with password, and validates TOTP keys', async () => {
    const freshOwner = personOf('main', 'owner', signedInJustNow);
    const actualRedditAccount: AccountRow = {
      ...redditAccount,
      venue_id: venueReddit,
      place: { id: venueReddit, name: 'Reddit', network: 'reddit', community: null },
    };
    const drawn = await draw(
      {
        'account.list': ok({ items: [playAccount, actualRedditAccount], next_cursor: null }),
        'account.get': ok(accountFullOf(actualRedditAccount)),
        'account.code_source_set': ok({ ...actualRedditAccount, code_source: 'authenticator' }),
        'browser.vault_set': ok(vaultPass),
        'browser.vault_list': ok({
          items: [],
          next_cursor: null,
          seal_to: { key_id: 'key-1', public_key: testPubKeyBase64 },
        }),
      },
      { account: redditId },
      freshOwner,
    );
    expect(page.getByText('Unattended cloud sign-in & 2FA')).not.toBeNull();
    await click(drawn, 'account-store-totp');
    expect(page.getByText('Using a passkey? Add an Authenticator app as backup')).not.toBeNull();
    expect((page.getByTestId('vault-origin') as HTMLInputElement).value).toBe('https://www.reddit.com');
    await type(drawn, 'vault-label', 'Reddit TOTP');
    await type(drawn, 'vault-secret', 'bad!');
    expect(page.getByTestId('vault-submit').getAttribute('aria-disabled')).toBe('true');
    await drawn.user.clear(page.getByTestId('vault-secret'));
    await type(drawn, 'vault-secret', 'JBSWY3DPEHPK3PXP');
    expect(page.getByText('Valid 6-digit authenticator key (30s).')).not.toBeNull();
    expect(page.getByTestId('vault-submit').getAttribute('aria-disabled')).not.toBe('true');
    await click(drawn, 'vault-submit');
    await waitFor(() => expect(drawn.api.callsOf('browser.vault_set')).toHaveLength(1));
    expect(drawn.api.callsOf('browser.vault_set')[0]?.input).toMatchObject({
      account_id: redditId,
      kind: 'totp_seed',
      origin: 'https://www.reddit.com',
    });

    await click(drawn, 'account-store-password');
    await type(drawn, 'vault-label', 'Reddit Login');
    await type(drawn, 'vault-username', 'u/codonic');
    await type(drawn, 'vault-secret', 'my-password-123');
    expect(JSON.stringify(drawn.anchors.read())).not.toContain('my-password-123');
    await click(drawn, 'vault-submit');
    await waitFor(() => expect(drawn.api.callsOf('browser.vault_set')).toHaveLength(2));
    expect(document.body.innerHTML).not.toContain('my-password-123');
    expect(drawn.api.callsOf('browser.vault_set')[1]?.input).toMatchObject({
      account_id: redditId,
      kind: 'password',
      origin: 'https://www.reddit.com',
    });
  });

  it('supports Google SSO batch sealing across multiple accounts and auto-enables authenticator codes', async () => {
    const freshOwner = personOf('main', 'owner', signedInJustNow);
    const actualRedditAccount: AccountRow = {
      ...redditAccount,
      venue_id: venueReddit,
      place: { id: venueReddit, name: 'Reddit', network: 'reddit', community: null },
      code_source: 'none',
    };
    const drawn = await draw(
      {
        'account.list': ok({ items: [playAccount, actualRedditAccount], next_cursor: null }),
        'account.get': ok(accountFullOf(actualRedditAccount)),
        'account.code_source_set': ok({ ...actualRedditAccount, code_source: 'authenticator' }),
        'browser.vault_set': ok(vaultPass),
        'browser.vault_list': ok({
          items: [],
          next_cursor: null,
          seal_to: { key_id: 'key-1', public_key: testPubKeyBase64 },
        }),
      },
      { account: redditId },
      freshOwner,
    );
    await click(drawn, 'account-store-google-sso');
    expect((page.getByTestId('vault-origin') as HTMLInputElement).value).toBe('https://accounts.google.com');
    expect((page.getByTestId('vault-label') as HTMLInputElement).value).toBe('Google SSO');
    await click(drawn, 'vault-accounts-all');
    await type(drawn, 'vault-secret', 'google-pass-123');
    // Google email is required in Google SSO password mode.
    expect(page.getByTestId('vault-submit').getAttribute('aria-disabled')).toBe('true');
    await type(drawn, 'vault-username', 'owner@codonic.example');
    expect(page.getByTestId('vault-submit').getAttribute('aria-disabled')).not.toBe('true');
    await click(drawn, 'vault-submit');
    await waitFor(() => expect(drawn.api.callsOf('browser.vault_set')).toHaveLength(2));
    expect(drawn.api.callsOf('browser.vault_set').map((call) => call.input)).toEqual([
      expect.objectContaining({
        account_id: playId,
        kind: 'password',
        origin: 'https://accounts.google.com',
      }),
      expect.objectContaining({
        account_id: redditId,
        kind: 'password',
        origin: 'https://accounts.google.com',
      }),
    ]);

    // Store authenticator secret in Google SSO mode across both accounts and auto-enable code_source.
    await click(drawn, 'account-store-totp');
    await click(drawn, 'vault-method-google-sso');
    await click(drawn, 'vault-accounts-all');
    await type(drawn, 'vault-secret', 'JBSWY3DPEHPK3PXP');
    await click(drawn, 'vault-submit');
    await waitFor(() => expect(drawn.api.callsOf('browser.vault_set')).toHaveLength(4));
    expect(
      drawn.api
        .callsOf('browser.vault_set')
        .slice(2)
        .map((call) => call.input),
    ).toEqual([
      expect.objectContaining({
        account_id: playId,
        kind: 'totp_seed',
        origin: 'https://accounts.google.com',
      }),
      expect.objectContaining({
        account_id: redditId,
        kind: 'totp_seed',
        origin: 'https://accounts.google.com',
      }),
    ]);
    expect(drawn.api.callsOf('account.code_source_set')).toEqual([
      expect.objectContaining({
        input: { account_id: redditId, code_source: 'authenticator' },
        confirm: true,
      }),
    ]);
  });
});
