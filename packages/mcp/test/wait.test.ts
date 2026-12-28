import { refuse } from '@superseo/api-contract/ops';
import { expect, test } from 'vitest';
import { connect, createPlatform } from './host.ts';

const run = '0b8f8a52-6f0c-4b8e-9a55-1f2c3d4e5f60';
const product = '2b8f8a52-6f0c-4b8e-9a55-1f2c3d4e5f61';
const leaves_at = '2027-01-12T09:30:00.000Z';

function running() {
  const platform = createPlatform();
  let state = 'running';
  platform.answers({ 'run.get': () => ({ id: run, state }) });
  const becomes = (next: string, name: string) => () => {
    state = next;
    platform.emit({ name, record: { kind: 'run', id: run } });
  };
  return { platform, becomes };
}

test('a wait ends as soon as the run is done, with its progress', async () => {
  const { platform, becomes } = running();
  platform.later(4000, becomes('waiting', 'run.waiting'));
  platform.later(9000, becomes('done', 'run.done'));
  const { use } = await connect(platform);
  const told: (string | undefined)[] = [];
  const startedAt = platform.clock.now().getTime();
  const { answer, isError } = await use('superseo_wait', { kind: 'run', id: run }, (message) =>
    told.push(message),
  );
  expect(isError).toBe(false);
  expect(answer.data).toMatchObject({ state: 'done', settled: true, record: { id: run } });
  expect(answer.data.progress).toEqual(['run.waiting', 'run.done']);
  expect(answer.show.result).toEqual({ screen: 'RunDetail', params: { run } });
  expect(told).toContain('run.waiting');
  expect(platform.clock.now().getTime() - startedAt).toBeLessThan(15_000);
});

test('a wait holds 50 seconds at most, and says how to go on', async () => {
  const { platform, becomes } = running();
  platform.later(70_000, becomes('done', 'run.done'));
  const { use } = await connect(platform);
  const startedAt = platform.clock.now().getTime();
  const first = await use('superseo_wait', { kind: 'run', id: run });
  expect(platform.clock.now().getTime() - startedAt).toBe(50_000);
  expect(first.isError).toBe(false);
  expect(first.answer.data).toMatchObject({ settled: false, state: 'running' });
  expect(first.answer.data.text).toContain('Still waiting');
  expect(first.answer.show.while.screen).toBe('RunDetail');
  const { cursor } = first.answer.data;
  const second = await use('superseo_wait', { kind: 'run', id: run, cursor });
  expect(second.answer.data).toMatchObject({ settled: true, state: 'done' });
  // A held wait leaves room for the other calls of the login.
  expect(platform.calls.length).toBeLessThan(40);
});

test('a change without a word from the hub is found all the same', async () => {
  const { platform } = running();
  let state = 'running';
  platform.answers({ 'run.get': () => ({ id: run, state }) });
  platform.later(15_000, () => {
    state = 'failed';
  });
  const { use } = await connect(platform);
  const { answer } = await use('superseo_wait', { kind: 'run', id: run });
  expect(answer.data).toMatchObject({ settled: true, state: 'failed' });
});

test('an event of another record wakes nobody up for good', async () => {
  const { platform } = running();
  for (let second = 1; second < 50; second += 1) {
    platform.later(second * 1000, () => {
      platform.emit({ name: 'run.done', record: { kind: 'run', id: `other-${second}` } });
    });
  }
  const { use } = await connect(platform);
  const { answer } = await use('superseo_wait', { kind: 'run', id: run });
  expect(answer.data).toMatchObject({ settled: false, progress: [] });
  expect(platform.calls.length).toBeLessThan(40);
});

test('an approval has settled when a person decided, and ends when it left', async () => {
  const platform = createPlatform();
  platform.answers({ 'approval.get': { approval: { id: 'a', kind: 'item', state: 'approved' } } });
  const { use } = await connect(platform);
  const decided = await use('superseo_wait', { kind: 'approval', id: 'a' });
  expect(decided.answer.data).toMatchObject({ settled: true, state: 'approved' });
  const left = await use('superseo_wait', { kind: 'approval', id: 'a', until: 'end', seconds: 5 });
  expect(left.answer.data).toMatchObject({ settled: false, state: 'approved' });
});

test.each([
  ['the approval itself', (state: string) => ({ id: 'a', kind: 'standing', state, leaves_at })],
  ['the approval inside', (state: string) => ({ approval: { id: 'a', kind: 'standing', state, leaves_at } })],
])('an item that was released by itself has settled when it left: %s', async (_name, held) => {
  const platform = createPlatform();
  let state = 'approved';
  platform.answers({ 'approval.get': () => held(state) });
  const { use } = await connect(platform);
  const ask = (more: object = {}) => use('superseo_wait', { kind: 'approval', id: 'a', ...more });
  const waits = await ask({ seconds: 5 });
  expect(waits.answer.data).toMatchObject({ settled: false, state: 'approved' });
  expect(waits.answer.data.text).toContain(`It leaves at ${leaves_at}. approval.cancel stops it.`);
  platform.later(3000, () => {
    state = 'used';
    platform.emit({ name: 'approval.used', record: { kind: 'approval', id: 'a' } });
  });
  expect((await ask()).answer.data).toMatchObject({ settled: true, state: 'used' });
  for (const end of ['cancelled', 'expired', 'void']) {
    state = end;
    expect((await ask({ seconds: 0 })).answer.data.settled, end).toBe(true);
  }
});

test('a hand-off is over when none of its session is open', async () => {
  const platform = createPlatform();
  platform.answers({ 'browser.session_get': { state: 'handoff', handoff: { state: 'open' } } });
  const { use } = await connect(platform);
  const open = await use('superseo_wait', { kind: 'handoff', id: 's', seconds: 1 });
  expect(open.answer.data).toMatchObject({ settled: false, state: 'open' });
  platform.answers({ 'browser.session_get': { state: 'running', handoff: null } });
  const over = await use('superseo_wait', { kind: 'handoff', id: 's', seconds: 1 });
  expect(over.answer.data.settled).toBe(true);
});

test('a record of another organization is refused, and the place is free again', async () => {
  const platform = createPlatform();
  platform.answers({
    'run.get': () => {
      throw refuse.notFound('run');
    },
  });
  const { use } = await connect(platform);
  for (let time = 0; time < 6; time += 1) {
    const { isError, answer } = await use('superseo_wait', { kind: 'run', id: run });
    expect(isError).toBe(true);
    expect(answer.refusal.reason).toBe('not_found');
  }
});

test('a fifth wait at once is refused', async () => {
  const full = () => Promise.reject(refuse.limit('4 calls of this login are held open already.'));
  const platform = createPlatform({ hub: { watch: full, follow: full } });
  const { use } = await connect(platform);
  expect((await use('superseo_wait', { kind: 'run', id: run })).answer.refusal.reason).toBe('limit');
  expect((await use('superseo_watch', { cursor: 1 })).answer.refusal.reason).toBe('limit');
  expect(platform.logged).toEqual([
    { tool: 'superseo_wait', outcome: 'refused' },
    { tool: 'superseo_watch', outcome: 'refused' },
  ]);
});

test('a watch goes on from its cursor and misses nothing', async () => {
  const platform = createPlatform();
  const { use } = await connect(platform);
  const { cursor } = (await use('superseo_watch', { seconds: 0 })).answer.data;
  platform.emit({ name: 'run.started', record: { kind: 'run', id: run } });
  platform.emit({ name: 'run.done', record: { kind: 'run', id: run }, product_id: product });
  platform.emit({ name: 'approval.requested', record: { kind: 'approval', id: 'a' } });
  const seen = (told: { answer: { data: { events: { name: string }[] } } }) =>
    told.answer.data.events.map((event) => event.name);
  const next = await use('superseo_watch', { cursor });
  expect(seen(next)).toEqual(['run.done', 'approval.requested']);
  expect(seen(await use('superseo_watch', { cursor, everything: true }))).toHaveLength(3);
  expect(seen(await use('superseo_watch', { cursor, names: ['approval.*'] }))).toEqual([
    'approval.requested',
  ]);
  expect(seen(await use('superseo_watch', { cursor, product_id: product }))).toEqual(['run.done']);
  const one = await use('superseo_watch', { cursor, limit: 1 });
  expect(one.answer.data.more).toBe(true);
  expect(seen(await use('superseo_watch', { cursor: one.answer.data.cursor, limit: 1 }))).toEqual([
    'approval.requested',
  ]);
});

test('a watch holds until something happens', async () => {
  const platform = createPlatform();
  platform.later(7000, () => {
    platform.emit({ name: 'handoff.opened', record: { kind: 'handoff', id: 'h' } });
  });
  const { use } = await connect(platform);
  const told = await use('superseo_watch', { cursor: 100 });
  expect(told.answer.data.events).toHaveLength(1);
  const quiet = await use('superseo_watch', { cursor: 101, seconds: 3 });
  expect(quiet.answer.data).toMatchObject({ events: [], cursor: 101 });
});

test('a cursor that is too old is told to read the state again', async () => {
  const { use } = await connect(createPlatform());
  const { answer, isError } = await use('superseo_watch', { cursor: 5000 });
  expect(isError).toBe(false);
  expect(answer.data).toEqual({
    missed: true,
    events: [],
    cursor: 100,
    text: 'missed: read the state again',
  });
});

test('the admin server watches the platform, or the one customer that was named', async () => {
  const asked: (string | null)[] = [];
  const platform = createPlatform({ server: 'admin', level: 'read_only' });
  const { watch, follow } = platform.host.hub;
  const host = {
    ...platform,
    host: {
      ...platform.host,
      hub: {
        follow,
        watch: (orgId: string | null, request: Parameters<typeof watch>[1]) => {
          asked.push(orgId);
          return watch(orgId, request);
        },
      },
    },
  };
  platform.emit({ name: 'pause.started', record: { kind: 'pause', id: 'p' } });
  const { use } = await connect(host);
  expect((await use('superseoadmin_watch', { cursor: 100 })).answer.data.events).toHaveLength(1);
  await use('superseoadmin_watch', { cursor: 100, org_id: product });
  expect(asked).toEqual([null, product]);
  platform.answers({ 'approval.get': { state: 'rejected' } });
  expect((await use('superseoadmin_wait', { kind: 'approval', id: 'a' })).answer.data.settled).toBe(true);
  // A job of a customer is named with the customer, for their access log.
  platform.answers({ 'job.get': { state: 'failed' } });
  await use('superseoadmin_wait', { kind: 'job', id: '7', org_id: product });
  await use('superseoadmin_wait', { kind: 'job', id: '8' });
  expect(platform.calls.filter(({ operation }) => operation === 'job.get').map(({ input }) => input)).toEqual(
    [{ job_id: '7', org_id: product }, { job_id: '8' }],
  );
});
