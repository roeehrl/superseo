import type { DataOf } from '@superseo/screens/define';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  refused,
  stuck,
} from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const now = '2027-01-12T09:00:00.000Z';
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };
const omar = { id: fixedId('membership', 'omar'), name: 'Omar Ali', via: null };
const sessionId = fixedId('session', 'console');
const handoffId = fixedId('handoff', 'sms');
const recordingId = fixedId('recording', 'console');
const taskId = fixedId('task', 'console');
const runId = fixedId('run', 'console');
const accountId = fixedId('account', 'google_play');
const productId = fixedId('product', 'pad');

type SessionFull = DataOf<'main', 'browser.session_get'>;
type RecordingFull = DataOf<'main', 'browser.recording_get'>;
type TaskFull = DataOf<'main', 'task.get'>;

const baseHandoff: NonNullable<SessionFull['handoff']> = {
  id: handoffId,
  session_id: sessionId,
  reason: 'sms_code',
  detail: 'Google asks for a code that it sent by SMS',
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
};

const sessionOf = (more: Partial<SessionFull> = {}): SessionFull => ({
  id: sessionId,
  kind: 'signed_in',
  state: 'handoff',
  product_id: productId,
  task: { id: taskId, title: 'Read Play Console' },
  account: { id: accountId, handle: 'play@codonic.dev', label: 'Play Console' },
  goal: 'Read the numbers Play Console shows only on screen',
  place: 'runner',
  runner: { id: fixedId('runner', 'office'), label: 'Mac mini, office', offline_since: null },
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
  step_count: 2,
  blocked_count: 1,
  cost_micros: 60_000,
  recording: { id: recordingId, state: 'recording', duration_ms: null, kept_until: null },
  handoff: baseHandoff,
  allow_list: ['play.google.com', 'accounts.google.com'],
  approval_id: null,
  run_id: runId,
  code_source: 'authenticator',
  deadline_at: '2027-01-12T10:00:00.000Z',
  last_progress_at: now,
  hands: 'nobody',
  opened: { by: dana, at: '2027-01-12T08:30:00.000Z' },
  closed: null,
  challenge_count: 1,
  codes_entered: { from_authenticator: 1, from_mailbox: 0 },
  actions: [
    {
      n: 1,
      at: '2027-01-12T08:31:00.000Z',
      by: 'broker',
      what: 'code_from_authenticator',
      address: 'https://accounts.google.com',
      outcome: 'done',
      reason: null,
      cost_micros: 0,
      frame: null,
      text: null,
    },
    {
      n: 2,
      at: '2027-01-12T08:32:00.000Z',
      by: 'agent',
      what: 'open',
      address: 'https://support.google.com',
      outcome: 'blocked',
      reason: 'Not on the allow list',
      cost_micros: 4_500,
      frame: '000012',
      text: null,
    },
  ],
  gaps: [{ from: '2027-01-12T08:31:00.000Z', until: '2027-01-12T08:31:10.000Z', why: 'code' }],
  ...more,
});

const frameData: DataOf<'main', 'browser.frame_get'> = {
  session_id: sessionId,
  url: 'https://accounts.google.com/signin/challenge',
  at: now,
  width: 1280,
  height: 720,
  content_type: 'image/png',
  base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
};

const recordingData: RecordingFull = {
  id: recordingId,
  session_id: sessionId,
  place: 'cloud',
  runner: null,
  state: 'stored',
  duration_ms: 9 * 60_000,
  size_bytes: 18_000_000,
  kept_until: '2027-02-11T09:00:00.000Z',
  started_at: '2027-01-12T08:30:00.000Z',
  ended_at: '2027-01-12T08:39:00.000Z',
  deleted_at: null,
  deleted_by: null,
  is_kept: true,
  kind: 'signed_in',
  goal: 'Read Play Console',
  product_id: productId,
  task: { id: taskId, title: 'Read Play Console' },
  account: { id: accountId, handle: 'play@codonic.dev', label: 'Play Console' },
  actions: sessionOf().actions,
  gaps: sessionOf().gaps,
  holds: [
    {
      handoff_id: handoffId,
      reason: 'sms_code',
      state: 'open',
      from: '2027-01-12T08:48:00.000Z',
      taken_by: null,
      taken_at: null,
      until: null,
    },
  ],
  frames: [{ frame: '000012', n: 2, at: '2027-01-12T08:32:00.000Z', offset_ms: 120_000 }],
  link: 'https://files.codonic.dev/recordings/console',
  link_expires_at: '2027-01-12T09:15:00.000Z',
  content_type: 'video/mp4',
};

const taskData: TaskFull = {
  id: taskId,
  product_id: productId,
  campaign_id: null,
  plan_item_id: null,
  opportunity_id: null,
  after_task_id: null,
  kind: 'stores.console_read',
  engine: 'stores',
  title: 'Read Play Console',
  reason: 'Collect screen-only metrics',
  state: 'needs_person',
  group: 'unblock',
  route: 'browser',
  text_tier: null,
  language: 'en',
  venue_id: null,
  venue: null,
  account_id: accountId,
  url: null,
  record: null,
  draft_id: null,
  minutes: 2,
  due_date: '2027-01-12',
  due_time: null,
  window_ends_at: null,
  moved: null,
  owner: dana,
  owner_id: dana.id,
  needs_person_at: now,
  remind_at: null,
  held_reason: null,
  gates_unmet: 0,
  completed_at: null,
  created_at: now,
  updated_at: now,
  note: null,
  gates: [],
  gates_checked_at: null,
  place: null,
  draft: null,
  opportunity: null,
  steps: [],
  after: [],
  handoff_tries: 1,
  closed_reason: null,
  proof: null,
  created: { by: dana, at: now },
  completed: null,
  history: [],
};

const answers: Answers<'main'> = {
  'browser.session_get': ok(sessionOf()),
  'browser.frame_get': ok(frameData),
  'browser.recording_get': ok(recordingData),
  'task.get': ok(taskData),
};

const draw = (more: Answers<'main'> = {}, person: 'owner' | 'admin' | 'member' | 'viewer' = 'owner') =>
  renderScreen('BrowserSession', {
    params: { session: sessionId },
    person,
    answers: { ...answers, ...more },
  });

const click = async (drawn: Awaited<ReturnType<typeof draw>>, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
const type = (drawn: Awaited<ReturnType<typeof draw>>, anchor: string, text: string) =>
  drawn.user.type(page.getByTestId(anchor), text);

conformsToList('BrowserSession', { params: { session: sessionId }, answers });

describe('BrowserSession page', () => {
  it('renders handoff prompt, marks, D62 broker step wording, and never exposes frames to anchors', async () => {
    const drawn = await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'play.google.com is asking for a step. This one is yours.',
    );
    expect(page.getByTestId('take-over')).not.toBeNull();
    expect(page.getByTestId('task')).not.toBeNull();
    expect(page.getByTestId('sites')).not.toBeNull();
    expect(page.getByTestId('step-1')).not.toBeNull();
    expect(page.getByTestId('step-2')).not.toBeNull();
    expect(page.getByText('A code was entered from the authenticator')).not.toBeNull();
    expect(JSON.stringify(drawn.anchors.read())).not.toContain(frameData.base64);
    expect(page.getByRole('link', { name: 'Accounts and browser' }).getAttribute('href')).toBe('/accounts');
  });

  it('handles loading, gone/refused, refresh failure and offline states', async () => {
    const loading = await draw({ 'browser.session_get': stuck });
    expect(page.queryByTestId('take-over')).toBeNull();
    loading.unmount();

    const gone = await draw({ 'browser.session_get': refused('not_found', 'Session not found.') });
    expect(page.getByText(/^This browser session is not here/)).not.toBeNull();
    gone.unmount();

    const bad = await draw({ 'browser.frame_get': broken });
    expect(page.getByTestId('fault')).not.toBeNull();
    bad.api.answer({ 'browser.session_get': away });
    await bad.event('session.running', { kind: 'browser_session', id: sessionId });
    expect(page.getAllByText(/^Could not refresh/)).not.toHaveLength(0);
    bad.platform.setOnline(false);
    await bad.settle();
    expect(page.getByTestId('take-over').getAttribute('aria-disabled')).toBe('true');
  });

  it('takes over (holding session), hands back with was_sent when asked, assigns, and stops', async () => {
    const drawn = await draw({
      'browser.handoff_take': ok({ ...baseHandoff, state: 'taken', taken_by: dana, taken_at: now }),
      'browser.handoff_return': ok({ ...baseHandoff, state: 'returned', ended_at: now }),
      'browser.handoff_assign': ok({ ...baseHandoff, assigned_to: omar }),
      'browser.session_close': ok(sessionOf({ state: 'closing', ends_as: 'stopped' })),
    });
    drawn.api.answer({
      'browser.session_get': ok(
        sessionOf({
          hands: 'person',
          asks_whether_sent: true,
          handoff: { ...baseHandoff, state: 'taken', taken_by: dana, taken_at: now },
        }),
      ),
    });
    await click(drawn, 'take-over');
    expect(drawn.api.callsOf('browser.handoff_take')).toMatchObject([{ input: { handoff_id: handoffId } }]);
    expect(drawn.engine.holds.has('session')).toBe(true);

    await click(drawn, 'assign-handoff');
    await type(drawn, 'assign-member-id', omar.id);
    await click(drawn, 'assign-submit');
    expect(drawn.api.callsOf('browser.handoff_assign')).toMatchObject([
      { input: { handoff_id: handoffId, membership_id: omar.id } },
    ]);

    await click(drawn, 'hand-back');
    expect(page.getByTestId('hand-back-modal')).not.toBeNull();
    await click(drawn, 'was-sent-submit');
    expect(drawn.api.callsOf('browser.handoff_return')).toMatchObject([
      { input: { handoff_id: handoffId, was_sent: true } },
    ]);

    await click(drawn, 'stop-session');
    expect(drawn.api.callsOf('browser.session_close')).toMatchObject([{ input: { session_id: sessionId } }]);
  });

  it('supports browser.read, DANGER browser.act confirm-before-send, browser.handoff_open, replay and reopen', async () => {
    const drawn = await draw({
      'browser.session_get': ok(sessionOf({ state: 'running', hands: 'agent', handoff: null })),
      'browser.read': ok({
        session_id: sessionId,
        url: 'https://play.google.com',
        step: 3,
        element_count: 14,
        is_cut: false,
        tabs: 1,
        wall: null,
      }),
      'browser.act': [
        needsConfirm('Press Submit on https://play.google.com.'),
        ok({
          state: 'done',
          session_id: sessionId,
          approval_id: null,
          leaves_at: null,
          url: 'https://play.google.com',
          step: 4,
          handoff_id: null,
          placement_id: null,
        }),
      ],
      'browser.handoff_open': ok(baseHandoff),
    });
    await click(drawn, 'read-submit');
    expect(drawn.api.callsOf('browser.read')).toMatchObject([{ input: { session_id: sessionId } }]);

    await click(drawn, 'act-submit');
    expect(drawn.api.callsOf('browser.act').map((c) => c.confirm)).toEqual([false]);
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('browser.act').map((c) => c.confirm)).toEqual([false, true]);

    await click(drawn, 'open-handoff');
    await click(drawn, 'open-handoff-submit');
    expect(drawn.api.callsOf('browser.handoff_open')).toMatchObject([
      { input: { session_id: sessionId, reason: 'sign_in' } },
    ]);

    await click(drawn, 'replay-recording');
    expect(drawn.api.callsOf('browser.recording_get')).toMatchObject([
      { input: { recording_id: recordingId } },
    ]);
    drawn.unmount();

    const finished = await draw({
      'browser.session_get': ok(sessionOf({ state: 'finished', hands: 'nobody', handoff: null })),
      'browser.session_open': ok(sessionOf({ id: fixedId('session', 'new'), state: 'queued' })),
    });
    await click(finished, 'open-another-session');
    expect(finished.api.callsOf('browser.session_open')).toMatchObject([
      { input: { product_id: productId, task_id: taskId, account_id: accountId } },
    ]);
  });
});
