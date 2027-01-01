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
import { act, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type {
  Job,
  JobDetail,
  JobList,
  Notifier,
  QueueStats,
  Schedule,
  Stats,
  SwitchState,
  Worker,
  Workers,
} from './parts/operations.ts';

const codonic = fixedId('organization', 'codonic');
const tidewater = fixedId('organization', 'tidewater');
const other = fixedId('organization', 'other');
const notice = fixedId('notification', 'unreached');
const seen = fixedId('notification', 'seen');
const now = '2027-01-12T09:00:00.000Z';

const queueOf = (queue: QueueStats['queue'], more: Partial<QueueStats> = {}): QueueStats => ({
  queue,
  about: `What ${queue} holds`,
  waiting: 0,
  running: 0,
  retrying: 0,
  failed: 0,
  scheduled: 0,
  oldest_waiting_since: null,
  alert: { warn_minutes: 10, page_minutes: 60 },
  over: null,
  ended: { done: 40, failed: 0 },
  points: [
    { at: '2027-01-12T08:00:00.000Z', waiting: 2, running: 1, failed: 0, oldest_waited_seconds: 30 },
    { at: '2027-01-12T08:30:00.000Z', waiting: 5, running: 1, failed: 0, oldest_waited_seconds: 60 },
  ],
  ...more,
});
const queues = [
  queueOf('mail', {
    waiting: 3,
    running: 1,
    retrying: 1,
    failed: 2,
    oldest_waiting_since: '2027-01-12T08:48:00.000Z',
    over: 'warn',
    ended: { done: 120, failed: 2 },
  }),
  queueOf('export', { alert: null, ended: null, points: [] }),
];
const statsOf = (more: Partial<Stats> = {}): Stats => ({
  range: '24h',
  from: '2027-01-11T09:00:00.000Z',
  until: now,
  point_minutes: 30,
  total: {
    alert: { waiting: 500, for_minutes: 15 },
    waiting: 3,
    is_over: false,
    ended: { done: 160, failed: 2 },
    points: [
      { at: '2027-01-12T08:00:00.000Z', waiting: 4 },
      { at: '2027-01-12T08:30:00.000Z', waiting: 7 },
    ],
  },
  queues,
  ...more,
});

const jobOf = (id: string, more: Partial<Job> = {}): Job => ({
  id,
  kind: 'mail.sync',
  queue: 'mail',
  org_id: codonic,
  org_name: 'Codonic',
  state: 'failed',
  tries: 5,
  most_tries: 5,
  error: 'The provider answered 503',
  queued_at: '2027-01-12T07:00:00.000Z',
  due_at: '2027-01-12T07:00:00.000Z',
  started_at: null,
  looked_at: null,
  ...more,
});
const failed = jobOf('41');
const retrying = jobOf('42', {
  kind: 'collect.site_crawl',
  org_id: tidewater,
  org_name: 'Tidewater',
  state: 'retrying',
  tries: 2,
  due_at: '2027-01-12T09:05:00.000Z',
});
const ofPlatform = jobOf('43', {
  kind: 'retention.purge',
  queue: 'other',
  org_id: null,
  org_name: null,
  error: null,
  looked_at: { by: 'Ada Berg', at: '2027-01-12T08:00:00.000Z', note: 'The disk was full' },
});
const all = [failed, retrying, ofPlatform];
const detailOf = (job: Job, more: Partial<JobDetail> = {}): JobDetail => ({
  ...job,
  does: 'Reads the new messages of one mailbox',
  retry: 'Five times, each wait longer',
  cannot_retry: null,
  ...more,
});

const unreached: Notifier['reached_nobody'][number] = {
  notification_id: notice,
  org_id: codonic,
  org_name: 'Codonic',
  event: 'mailbox.paused_itself',
  at: '2027-01-12T06:10:00.000Z',
  channels_failed: ['push', 'email'],
  looked_at: null,
};
const looked = {
  ...unreached,
  notification_id: seen,
  org_id: tidewater,
  org_name: 'Tidewater',
  channels_failed: [],
  looked_at: { by: 'Ada Berg', at: '2027-01-12T08:20:00.000Z', note: 'Called the owner' },
} satisfies typeof unreached;
const notifier: Notifier = {
  oldest_unsent_since: '2027-01-12T08:59:00.000Z',
  sends: [
    { channel: 'push', sent: 14, failed: 1 },
    { channel: 'email', sent: 9, failed: 0 },
  ],
  notices: {
    sent: { stop: 2, needs_you: 11, fyi: 20 },
    nudged: 4,
    to_backup: 1,
    to_owners: 1,
    not_acted: [
      { urgency: 'stop', open: 1, oldest_at: '2027-01-12T06:10:00.000Z' },
      { urgency: 'needs_you', open: 5, oldest_at: null },
    ],
    snoozed: 2,
  },
  reached_nobody: [unreached, looked],
};
const listOf = (items: Job[], more: Partial<JobList> = {}) =>
  ok({
    items,
    next_cursor: null,
    queues: queues.map(({ ended: _ended, points: _points, ...queue }) => queue),
    notifier,
    ...more,
  } satisfies JobList);

const switchOf = (key: SwitchState['key'], more: Partial<SwitchState> = {}): SwitchState => ({
  key,
  name: key === 'kill.outbound' ? 'All outbound sending' : key === 'kill.browser' ? 'Browser work' : 'Agents',
  does: 'Stops it',
  on_means: 'stopped',
  org_id: null,
  org_name: null,
  mailbox_id: null,
  is_on: false,
  hard_off: false,
  reason: '',
  set_by: null,
  set_at: null,
  ...more,
});
const outbound = switchOf('kill.outbound', {
  set_at: '2027-01-02T10:00:00.000Z',
  set_by: 'Ada Berg',
  reason: 'A drill',
});
const browser = switchOf('kill.browser');
const agentsOfTidewater = switchOf('kill.org_agents', {
  org_id: tidewater,
  org_name: 'Tidewater',
  is_on: true,
  set_at: '2027-01-11T10:00:00.000Z',
  set_by: 'Ada Berg',
  reason: 'It asked for it',
});
const killsOf = (...switches: SwitchState[]) => ok({ switches });

const worker: Worker = {
  id: 'worker-1',
  release: '2027.01.2',
  health: 'well',
  started_at: '2027-01-11T09:00:00.000Z',
  heartbeat_at: '2027-01-12T08:59:40.000Z',
  concurrency: 8,
  queues: ['mail', 'export'],
  kinds: ['mail.sync'],
  running: [
    {
      job_id: '50',
      kind: 'mail.sync',
      org_id: codonic,
      org_name: 'Codonic',
      since: '2027-01-12T08:59:00.000Z',
    },
  ],
  jobs_done: 812,
  tries_failed: 7,
  jobs_failed: 2,
};
const workersOf = (...workers: Worker[]) =>
  ok({
    workers,
    silence: { late_after_minutes: 2, silent_after_minutes: 10 },
    last_sweep_at: '2027-01-12T08:59:00.000Z',
  } satisfies Workers);

const scheduleOf = (kind: Schedule['kind'], more: Partial<Schedule> = {}): Schedule => ({
  kind,
  does: 'Deletes what is past its time',
  runs: 'Each night',
  for_each: null,
  cron: '10 2 * * *',
  first_cron: '10 2 * * *',
  is_changed: false,
  can_change: true,
  last_run_at: '2027-01-12T02:10:00.000Z',
  next_run_at: '2027-01-13T02:10:00.000Z',
  ...more,
});
const purge = scheduleOf('retention.purge');
const moved = scheduleOf('run.audit', { cron: '0 4 * * *', first_cron: '0 3 * * *', is_changed: true });
const minute = scheduleOf('sweep.timers', { cron: '* * * * *', can_change: false, last_run_at: null });

const answers: Answers<'admin'> = {
  'job.stats': ({ range }) => ok(statsOf({ range: range ?? '24h' })),
  'job.list': listOf(all),
  'job.get': ({ job_id }) => {
    const found = all.find(({ id }) => id === job_id);
    return found === undefined ? refused('not_found', 'There is no such job.') : ok(detailOf(found));
  },
  'kill.list': killsOf(outbound, browser, agentsOfTidewater),
  'worker.list': workersOf(worker),
  'job.schedule_list': ok({ schedules: [purge, moved, minute] }),
};
const draw = (
  more: Answers<'admin'> = {},
  options: Omit<NonNullable<Parameters<typeof renderScreen<'AdminOperations'>>[1]>, 'answers'> = {},
) => renderScreen('AdminOperations', { ...options, answers: { ...answers, ...more } });
const part = (anchor: string) => within(page.getByTestId(anchor));
const title = () => page.getByRole('heading', { level: 1 }).textContent;
const isOff = (anchor: string) => page.getByTestId(anchor).getAttribute('aria-disabled') === 'true';
const quiet: Answers<'admin'> = {
  'job.stats': ok(statsOf({ queues: [queueOf('mail'), queueOf('runs')] })),
  'job.list': listOf([], { notifier: { ...notifier, reached_nobody: [], oldest_unsent_since: null } }),
  'kill.list': killsOf(outbound, browser),
};
type Drawn = Awaited<ReturnType<typeof draw>>;
const press = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
const type = (drawn: Drawn, anchor: string, text: string) => drawn.user.type(page.getByTestId(anchor), text);

conformsToList('AdminOperations', { params: {}, answers });

describe('the page', () => {
  it.each<[Answers<'admin'>, string]>([
    [{}, 'All 2 queues are draining.'],
    [{ 'kill.list': killsOf({ ...outbound, is_on: true }, browser) }, 'All outbound sending is stopped.'],
    [{ 'kill.list': killsOf(outbound, { ...browser, hard_off: true }) }, 'Browser work is stopped.'],
    [{ 'kill.list': killsOf(agentsOfTidewater) }, 'The agents of one organization are stopped.'],
    [{ 'worker.list': workersOf({ ...worker, health: 'silent' }) }, 'No worker is running.'],
    [
      { 'job.stats': ok(statsOf({ queues: [queueOf('mail', { over: 'page' }), queueOf('runs')] })) },
      'One queue is over its alert line: mail.',
    ],
    [
      { 'job.list': listOf([], { notifier: { ...notifier, reached_nobody: [unreached, looked] } }) },
      'One stop notice reached nobody.',
    ],
  ])('says in its title what matters most', async (more, said) => {
    await draw({ ...quiet, ...more });
    expect(title()).toBe(said);
  });

  it('has the state of the platform in one line', async () => {
    const drawn = await draw();
    const board = page.getByTestId('board').textContent;
    for (const said of [
      'Outbound sending on',
      'Browser work on',
      'Agents of 1 organization stopped',
      '1 of 8 slots busy',
      '1 job retrying',
      'release 2027.01.2',
    ])
      expect(board).toContain(said);
    drawn.unmount();
    await draw({ 'worker.list': workersOf(), 'kill.list': killsOf({ ...outbound, is_on: true }, browser) });
    expect(part('board').getByText('Outbound sending stopped')).not.toBeNull();
    expect(part('board').getByText('Agents running')).not.toBeNull();
    expect(part('board').getByText('No worker')).not.toBeNull();
  });

  it('has the figures of the time shown, and each queue against its line', async () => {
    await draw();
    expect(page.getByTestId('figure-done').textContent).toContain('160');
    expect(page.getByTestId('figure-gave-up').textContent).toContain('of 162');
    expect(page.getByTestId('figure-waiting').textContent).toContain('The oldest has waited 12 min');
    const mail = part('queue-mail');
    expect(mail.getByText('Over its warning line')).not.toBeNull();
    expect(mail.getByText(/^Warns at 10 min/)).not.toBeNull();
    expect(mail.getByText('120')).not.toBeNull();
    expect(page.getByTestId('queue-export').textContent).toContain('not counted');
    expect(page.getByTestId('queue-export').textContent).toContain('No alert line');
  });

  it('says that nothing was counted, and shows no zero, where no worker ran', async () => {
    await draw({
      'job.stats': ok(statsOf({ total: { ...statsOf().total, ended: null, points: [] } })),
      'worker.list': workersOf(),
    });
    expect(page.getByTestId('figure-done').textContent).toContain('No worker counted any job');
    expect(page.getByText('No worker ran in this time, so nothing was counted.')).not.toBeNull();
    expect(page.getByTestId('no-worker')).not.toBeNull();
  });

  it('puts the notices that reached nobody over the failed jobs', async () => {
    await draw();
    const [pinned, jobs] = [page.getByTestId('reached-nobody'), page.getByTestId('jobs')];
    expect(pinned.compareDocumentPosition(jobs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(part(`notice-${notice}`).getByText(/failed: push and email$/)).not.toBeNull();
    expect(part(`notice-${seen}`).getByText(/by Ada Berg · Called the owner$/)).not.toBeNull();
    expect(page.queryByTestId(`look-${seen}`)).toBeNull();
  });

  it('has the notices, the workers and the clock', async () => {
    await draw();
    const notices = page.getByTestId('notices').textContent;
    expect(notices).toContain('33');
    expect(notices).toContain('1 went on to every owner');
    expect(page.getByTestId('worker-worker-1').textContent).toContain('1 of 8 slots busy');
    expect(page.getByTestId('worker-worker-1').textContent).toContain('Codonic, since 08:59');
    expect(page.getByTestId('schedule-run.audit').textContent).toContain('Changed by hand');
    expect(page.getByTestId('schedule-sweep.timers').textContent).toContain('Fixed');
    expect(page.queryByTestId('change-sweep.timers')).toBeNull();
  });

  it('links to the customer, the audit log and Abuse', async () => {
    await draw();
    const href = (name: string, within_ = page as Pick<typeof page, 'getByRole'>) =>
      within_.getByRole('link', { name }).getAttribute('href');
    expect(href('Codonic', part('job-41'))).toBe(`/customers/${codonic}`);
    expect(href('Every change of a switch')).toBe('/records?group=kill');
    expect(href('Every retry, mark and cancellation is in the audit log')).toBe('/records?group=job');
    expect(href('Stop one mailbox or one organization’s sending')).toBe('/abuse');
  });

  it('keeps the range, the state, the queue and the organization in the address', async () => {
    const drawn = await draw({}, { params: { state: 'failed', org: tidewater } });
    expect(drawn.api.callsOf('job.list')).toMatchObject([
      { input: { limit: 25, state: 'failed', org_id: tidewater } },
    ]);
    await press(drawn, 'range-1h');
    expect(drawn.address()).toContain('range=1h');
    expect(drawn.api.callsOf('job.stats').at(-1)).toMatchObject({ input: { range: '1h' } });
    await press(drawn, 'state-retrying');
    expect(drawn.api.callsOf('job.list').at(-1)).toMatchObject({
      input: { state: 'retrying', org_id: tidewater },
    });
    expect(part('queue-mail').getByRole('link', { name: 'mail' }).getAttribute('href')).toContain('range=1h');
  });
});

describe('its states', () => {
  it('waits for the first answer with its name as the title', async () => {
    const drawn = await draw({ 'job.stats': stuck, 'job.list': stuck });
    expect(title()).toBe('Operations');
    expect(page.queryByTestId('figure-done')).toBeNull();
    drawn.api.answer({ 'job.stats': ok(statsOf()), 'job.list': listOf(all) });
    await drawn.settle();
    expect(page.getByTestId('job-41')).not.toBeNull();
  });

  it('says that no job failed, and another sentence where a filter hides them', async () => {
    const drawn = await draw(quiet);
    expect(page.getByText('No job failed, and none is being tried again.')).not.toBeNull();
    drawn.unmount();
    await draw(quiet, { params: { queue: 'mail' } });
    expect(page.getByText(/^No failed or retrying job fits these filters\./)).not.toBeNull();
  });

  it('says how much of a long list it shows', async () => {
    await draw({
      'job.list': ok(listOf(all).data, { part: { n: 3, of: 90, narrow: 'Choose a queue.' } }),
    });
    expect(page.getByTestId('part').textContent).toContain('90');
  });

  it('says why it was refused, and why nothing came', async () => {
    const drawn = await draw({ 'job.list': refused('invalid', 'There is no such queue.') });
    expect(page.getByText('There is no such queue.')).not.toBeNull();
    drawn.unmount();
    await draw({ 'worker.list': broken });
    expect(page.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
  });

  it('keeps the last reading when Refresh finds no connection', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'job.list': away });
    await press(drawn, 'refresh');
    expect(drawn.api.callsOf('job.stats')).toHaveLength(2);
    expect(drawn.api.callsOf('worker.list')).toHaveLength(2);
    expect(page.getByTestId('not-refreshed').textContent).toContain('09:00');
    expect(page.getByTestId('job-41')).not.toBeNull();
  });

  it('can be read without a connection, and changes nothing then', async () => {
    const drawn = await draw();
    await act(async () => drawn.platform.setOnline(false));
    await drawn.settle();
    expect(page.getByTestId('job-42')).not.toBeNull();
    expect(isOff('retry-42')).toBe(true);
  });

  it('reads the switches again when the stream tells of a pause', async () => {
    const drawn = await draw(quiet);
    drawn.api.answer({ 'kill.list': killsOf({ ...outbound, is_on: true }, browser) });
    await drawn.event('pause.started');
    await drawn.pass(300);
    expect(title()).toBe('All outbound sending is stopped.');
  });
});

describe('a job', () => {
  it('is tried again now from its row, for the organization it belongs to', async () => {
    const drawn = await draw({ 'job.retry': ok({ ...retrying, state: 'waiting' }) });
    drawn.api.answer({ 'job.list': listOf([failed]) });
    await press(drawn, 'retry-42');
    expect(drawn.api.callsOf('job.retry')).toMatchObject([{ input: { org_id: tidewater, job_id: '42' } }]);
    expect(page.queryByTestId('job-42')).toBeNull();
    // The answer outlives the row.
    expect(page.getByText(/^It is queued again\./)).not.toBeNull();
  });

  it('opens with what it does, and can be tried again once it gave up', async () => {
    const drawn = await draw({ 'job.retry': ok({ ...failed, state: 'waiting' }) });
    await press(drawn, 'open-41');
    expect(drawn.api.callsOf('job.get')).toMatchObject([{ input: { org_id: codonic, job_id: '41' } }]);
    const one = part('one-job');
    expect(one.getByText('Reads the new messages of one mailbox')).not.toBeNull();
    expect(one.getByText('5 of 5')).not.toBeNull();
    drawn.api.answer({ 'job.get': ok(detailOf({ ...failed, state: 'waiting' })) });
    await press(drawn, 'retry');
    expect(page.getByTestId('retried')).not.toBeNull();
    expect(page.queryByTestId('retry')).toBeNull();
  });

  it('keeps the retry receipt when the worker removes the job before the refresh', async () => {
    const drawn = await draw({ 'job.retry': ok({ ...failed, state: 'waiting' }) });
    await press(drawn, 'open-41');
    drawn.api.answer({ 'job.get': refused('not_found', 'There is no such job.') });
    await press(drawn, 'retry');
    await drawn.settle();
    expect(page.getByTestId('retried').textContent).toContain('already left the queue');
    expect(page.queryByTestId('retry')).toBeNull();
  });

  it('says what helps instead where a second run would do nothing', async () => {
    const drawn = await draw({
      'job.get': ok(detailOf(failed, { cannot_retry: 'The owner asks for the export again.' })),
    });
    await press(drawn, 'open-41');
    expect(part('cannot-retry').getByText('The owner asks for the export again.')).not.toBeNull();
    expect(page.queryByTestId('retry')).toBeNull();
  });

  it('is marked as looked at with a note, and one of the platform names no organization', async () => {
    const drawn = await draw({
      'job.ack': ok({ job: ofPlatform, notice: null }),
    });
    await press(drawn, 'open-43');
    expect(part('looked-at').getByText('The disk was full')).not.toBeNull();
    expect(isOff('ack-act')).toBe(true);
    await type(drawn, 'ack-note', 'Cleaned up');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    await press(drawn, 'ack-act');
    const [call] = drawn.api.callsOf('job.ack');
    expect(call?.input).toEqual({ job_id: '43', note: 'Cleaned up' });
    expect(page.getByText('Marked as looked at.')).not.toBeNull();
  });

  it('is cancelled only after the question, and is gone then', async () => {
    const drawn = await draw({
      'job.cancel': [
        needsConfirm('collect.site_crawl would be gone.'),
        ok({
          job_id: '42',
          kind: 'collect.site_crawl',
          org_id: tidewater,
          org_name: 'Tidewater',
          was: 'retrying',
          cancelled_at: now,
        }),
      ],
    });
    await press(drawn, 'open-42');
    await press(drawn, 'cancel-act');
    expect(page.getByTestId('confirm').textContent).toContain('would be gone');
    expect(drawn.api.callsOf('job.cancel').map(({ confirm }) => confirm)).toEqual([false]);
    await press(drawn, 'confirm-yes');
    const calls = drawn.api.callsOf('job.cancel');
    expect(calls.map(({ confirm }) => confirm)).toEqual([false, true]);
    // An empty reason is none.
    expect(calls[1]?.input).toEqual({ org_id: tidewater, job_id: '42' });
    expect(page.queryByTestId('one-job')).toBeNull();
    expect(page.getByText('The job collect.site_crawl was cancelled.')).not.toBeNull();
  });

  it('is cancelled with a reason, and dismissing the question sends nothing confirmed', async () => {
    const drawn = await draw({
      'job.cancel': [
        needsConfirm('collect.site_crawl would be gone.'),
        needsConfirm('collect.site_crawl would be gone.'),
        ok({
          job_id: '42',
          kind: 'collect.site_crawl',
          org_id: tidewater,
          org_name: 'Tidewater',
          was: 'retrying',
          cancelled_at: now,
        }),
      ],
    });
    await press(drawn, 'open-42');
    await type(drawn, 'cancel-reason', 'Replaced by a newer run');
    await press(drawn, 'cancel-act');
    expect(page.getByTestId('confirm').textContent).toContain('would be gone');
    await drawn.user.click(part('confirm').getByRole('button', { name: 'Cancel' }));
    await drawn.settle();
    expect(page.queryByTestId('confirm')).toBeNull();
    expect(drawn.api.callsOf('job.cancel').map(({ confirm }) => confirm)).toEqual([false]);
    await press(drawn, 'cancel-act');
    await press(drawn, 'confirm-yes');
    const calls = drawn.api.callsOf('job.cancel');
    expect(calls.map(({ confirm }) => confirm)).toEqual([false, false, true]);
    expect(calls[2]?.input).toEqual({
      org_id: tidewater,
      job_id: '42',
      reason: 'Replaced by a newer run',
    });
  });

  it('shows why job.retry, job.ack and job.cancel were refused', async () => {
    const drawn = await draw({
      'job.retry': refused('state', 'The job already finished.'),
      'job.ack': refused('state', 'The job is no longer failed.'),
      'job.cancel': refused('state', 'The job already started.'),
    });
    await press(drawn, 'retry-42');
    expect(page.getByText('The job already finished.')).not.toBeNull();
    await press(drawn, 'open-41');
    await type(drawn, 'ack-note', 'Checked');
    await press(drawn, 'ack-act');
    expect(page.getByText('The job is no longer failed.')).not.toBeNull();
    await press(drawn, 'open-42');
    await press(drawn, 'cancel-act');
    expect(page.getByText('The job already started.')).not.toBeNull();
  });

  it('says that it is gone when it was done meanwhile', async () => {
    const drawn = await draw({ 'job.get': refused('not_found', 'There is no such job.') });
    await press(drawn, 'open-41');
    expect(page.getByText(/^There is no such job\. It is done/)).not.toBeNull();
  });
});

describe('a notice that reached nobody', () => {
  it('stays until somebody says what was done about it', async () => {
    const drawn = await draw({
      'job.ack': ok({ job: null, notice: { ...unreached, looked_at: looked.looked_at } }),
    });
    await press(drawn, `look-${notice}`);
    await type(drawn, 'notice-note', 'Called the owner');
    drawn.api.answer({
      'job.list': listOf(all, {
        notifier: { ...notifier, reached_nobody: [{ ...unreached, looked_at: looked.looked_at }] },
      }),
    });
    await press(drawn, 'notice-act');
    expect(drawn.api.callsOf('job.ack')[0]?.input).toEqual({
      org_id: codonic,
      notification_id: notice,
      note: 'Called the owner',
    });
    expect(page.queryByTestId(`look-${notice}`)).toBeNull();
    expect(part(`notice-${notice}`).getByText(/Called the owner$/)).not.toBeNull();
  });
});

describe('the switches', () => {
  it.each([
    ['kill.outbound', outbound, 'Codonic and Tidewater would send nothing.'],
    ['kill.browser', browser, 'Two sessions would close.'],
  ] as const)('stop %s only after a reason and the yes', async (operation, state, what) => {
    const drawn = await draw({ [operation]: [needsConfirm(what), ok({ ...state, is_on: true })] });
    await press(drawn, `open-${operation}`);
    expect(isOff(`set-${operation}`)).toBe(true);
    await type(drawn, `reason-${operation}`, 'A bad release');
    await press(drawn, `set-${operation}`);
    expect(page.getByTestId('confirm').textContent).toContain(what);
    expect(drawn.api.callsOf(operation).map(({ confirm }) => confirm)).toEqual([false]);
    drawn.api.answer({ 'kill.list': killsOf({ ...state, is_on: true }) });
    await press(drawn, 'confirm-yes');
    const calls = drawn.api.callsOf(operation);
    expect(calls.map(({ confirm }) => confirm)).toEqual([false, true]);
    expect(calls[1]?.input).toEqual({ on: true, reason: 'A bad release' });
    expect(page.getByTestId('switched').textContent).toContain('It is stopped.');
    expect(part(`switch-${operation}`).getByText('Stopped')).not.toBeNull();
  });

  it('let the agents of one organization go on', async () => {
    const drawn = await draw({
      'kill.org_agents': [
        needsConfirm('Its agents would start again.'),
        ok({ ...agentsOfTidewater, is_on: false }),
      ],
    });
    const place = `kill.org_agents-${tidewater}`;
    expect(part(`switch-${place}`).getByText('Reason: It asked for it')).not.toBeNull();
    await press(drawn, `open-${place}`);
    await type(drawn, `reason-agents-${tidewater}`, 'It is done');
    await press(drawn, `set-agents-${tidewater}`);
    expect(drawn.api.callsOf('kill.org_agents').map(({ confirm }) => confirm)).toEqual([false]);
    await press(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('kill.org_agents')[1]?.input).toEqual({
      org_id: tidewater,
      on: false,
      reason: 'It is done',
    });
    expect(page.getByTestId('switched').textContent).toContain('It goes on.');
  });

  it('stop the agents of an organization that the page does not name, by its id', async () => {
    const drawn = await draw({
      ...quiet,
      'worker.list': workersOf(),
      'kill.org_agents': [
        needsConfirm('Its agents would stop.'),
        ok({ ...agentsOfTidewater, org_id: other, org_name: 'Fernhollow' }),
      ],
    });
    await press(drawn, 'open-agents');
    await type(drawn, 'agents-organization-id', other);
    await type(drawn, 'reason-agents-new', 'It asked for it');
    await press(drawn, 'set-agents-new');
    await press(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('kill.org_agents')[1]?.input).toEqual({
      org_id: other,
      on: true,
      reason: 'It asked for it',
    });
  });

  it('say why the server refused, and keep what was typed', async () => {
    const drawn = await draw({ 'kill.outbound': refused('state', 'It is stopped already.') });
    await press(drawn, 'open-kill.outbound');
    await type(drawn, 'reason-kill.outbound', 'A bad release');
    await press(drawn, 'set-kill.outbound');
    expect(page.getByText('It is stopped already.')).not.toBeNull();
    expect((page.getByTestId('reason-kill.outbound') as HTMLInputElement).value).toBe('A bad release');
  });

  it('show one that only the ops tool sets, with nothing to press', async () => {
    const readOnly = switchOf('read_only', { name: 'Read only', does: 'Refuses every change' });
    await draw({ 'kill.list': killsOf(outbound, browser, readOnly) });
    const one = part('switch-read_only');
    expect(one.getByText('Refuses every change')).not.toBeNull();
    expect(one.getByText('Only the ops tool on the server changes it.')).not.toBeNull();
    expect(one.queryByRole('button')).toBeNull();
    // It is no organization's stop.
    expect(page.getByText('The agents of every organization run.')).not.toBeNull();
  });

  it('say that the settings of the server hold one off', async () => {
    await draw({ 'kill.list': killsOf({ ...outbound, hard_off: true }, browser) });
    expect(part('switch-kill.outbound').getByText('Stopped')).not.toBeNull();
    expect(part('switch-kill.outbound').queryByText('Running')).toBeNull();
    expect(part('hard-kill.outbound').getByText('Off in the settings of the server')).not.toBeNull();
  });
});

describe('a time on the clock', () => {
  it('is changed, and says when it runs next', async () => {
    const after = { ...purge, cron: '10 3 * * *', is_changed: true, next_run_at: '2027-01-13T03:10:00.000Z' };
    const drawn = await draw({ 'job.schedule_set': ok(after) });
    await press(drawn, 'change-retention.purge');
    expect(isOff('schedule-save')).toBe(true);
    await drawn.user.clear(page.getByTestId('schedule-cron'));
    await type(drawn, 'schedule-cron', '10 3 * * *');
    drawn.api.answer({ 'job.schedule_list': ok({ schedules: [after, moved, minute] }) });
    await press(drawn, 'schedule-save');
    expect(drawn.api.callsOf('job.schedule_set')[0]?.input).toEqual({
      kind: 'retention.purge',
      cron: '10 3 * * *',
    });
    expect(page.getByText('The next run has changed.')).not.toBeNull();
    expect(page.getByTestId('schedule-next').textContent).toContain('03:10');
  });

  it('goes back to its first time', async () => {
    const drawn = await draw({ 'job.schedule_set': ok({ ...moved, cron: '0 3 * * *', is_changed: false }) });
    await press(drawn, 'change-run.audit');
    await press(drawn, 'schedule-back');
    expect(drawn.api.callsOf('job.schedule_set')[0]?.input).toEqual({ kind: 'run.audit', cron: null });
  });

  it('keeps what is typed when somebody else changed it meanwhile', async () => {
    const drawn = await draw();
    await press(drawn, 'change-retention.purge');
    await drawn.user.clear(page.getByTestId('schedule-cron'));
    await type(drawn, 'schedule-cron', '30 5 * * *');
    drawn.api.answer({
      'job.schedule_list': ok({ schedules: [{ ...purge, cron: '20 4 * * *' }, moved, minute] }),
    });
    await press(drawn, 'refresh');
    expect((page.getByTestId('schedule-cron') as HTMLInputElement).value).toBe('30 5 * * *');
    const note = part('changed-while-editing');
    expect(note.getByText('When it runs')).not.toBeNull();
    expect(note.getByText('20 4 * * *')).not.toBeNull();
    expect(note.getByText('30 5 * * *')).not.toBeNull();
    expect(note.getByRole('button', { name: 'Keep mine' })).not.toBeNull();
    await drawn.user.click(note.getByRole('button', { name: 'Take theirs' }));
    await drawn.settle();
    expect((page.getByTestId('schedule-cron') as HTMLInputElement).value).toBe('20 4 * * *');
    expect(page.queryByTestId('changed-while-editing')).toBeNull();
  });

  it('says what is wrong with a time', async () => {
    const drawn = await draw({
      'job.schedule_set': refused('invalid', 'That is no time.', { field: 'cron' }),
    });
    await press(drawn, 'change-retention.purge');
    await type(drawn, 'schedule-cron', ' x');
    await press(drawn, 'schedule-save');
    expect(page.getByText('That is no time.')).not.toBeNull();
  });
});

describe('who may do what', () => {
  it.each([
    ['support', [true, true, true, true]],
    ['scoped', [false, true, true, true]],
    ['admin', [false, true, false, true]],
    ['owner', [false, false, false, false]],
  ] as const)('lets %s press what their role reaches', async (person, [retry, stop, cancel, browserOff]) => {
    const drawn = await draw({}, { person });
    expect(isOff('retry-42')).toBe(retry);
    expect(isOff('open-kill.outbound')).toBe(stop);
    expect(isOff('open-kill.browser')).toBe(browserOff);
    await press(drawn, 'open-42');
    expect(isOff('cancel-act')).toBe(cancel);
  });

  it('leaves a job of the platform to an admin', async () => {
    const drawn = await draw({ 'job.get': ok(detailOf(ofPlatform)) }, { person: 'scoped' });
    await press(drawn, 'open-43');
    expect(isOff('retry')).toBe(true);
    expect(page.getByText('Needs an admin: this job is the platform’s own')).not.toBeNull();
  });
});
