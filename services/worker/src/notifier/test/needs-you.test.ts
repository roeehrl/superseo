/** A yes that is asked: push, the email within 48 hours, one nudge, quiet hours, one message a turn. 28 section 8.1. */
import { buildNotificationSchedule } from '@superseo/testing/builders/tenancy';
import { people } from '@superseo/testing/world';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNotifierWorld, day, hour, minute, type NotifierWorld } from './world.ts';

vi.setConfig({ testTimeout: 120_000 });

let world: NotifierWorld;
beforeEach(async () => {
  world = await createNotifierWorld();
  await world.phone('dana');
});
afterEach(() => world.close());

const from = (ms: number) => new Date(world.clock.now().getTime() + ms);
/** A campaign that waits for a yes until its time. */
async function propose(ms: number, name = 'A page about shortcuts', run_id: string | null = null) {
  const { build, org_id, product } = world;
  const about = { org_id, product_id: product.id };
  const audience = await build.row('audiences', {
    ...about,
    name: `Readers of ${name}`,
    state: 'confirmed',
    confirmed_at: world.clock.now(),
  });
  const { id } = await build.row('campaigns', {
    ...about,
    audience_id: audience.id,
    name,
    brief: `What ${name} is for`,
    state: 'proposed',
    answer_by: from(ms),
    default_action: 'accept',
  });
  const number = await world.inOrg((call) =>
    call.emit({
      name: 'campaign.proposed',
      record: { kind: 'campaign', id },
      product_id: product.id,
      state_after: 'proposed',
    }),
  );
  if (run_id !== null)
    await world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('events')
        .set({ run_id })
        .where('org_id', '=', org_id)
        .where('number', '=', number)
        .execute(),
    );
  await world.worker.work();
  return id;
}
/** A turn of the supervisor that is at work. */
const startTurn = () =>
  world.build.row('runs', {
    org_id: world.org_id,
    product_id: world.product.id,
    agent_type: 'supervisor',
    trigger: 'event',
    state: 'running',
    budget_micros: 1,
    max_steps: 1,
  });
const mails = () => world.mail.to(people.dana.email).filter(({ key }) => key.startsWith('notice-'));

it('is a push at once, a line in each digest and a nudge 24 hours before it ends', async () => {
  const start = world.clock.now().getTime();
  await propose(4 * day);
  expect(world.push.sent).toHaveLength(1);
  expect(world.push.sent[0]?.message.urgent).toBe(false);
  expect(mails()).toHaveLength(0);
  const at: { push: number[]; mail: number[] } = { push: [], mail: [] };
  let seen = { push: 1, mail: 0 };
  while (world.clock.now().getTime() < start + 4 * day - hour) {
    await world.pass(hour, hour);
    const now = { push: world.push.sent.length, mail: mails().length };
    const hours = (world.clock.now().getTime() - start) / hour;
    if (now.push > seen.push) at.push.push(hours);
    if (now.mail > seen.mail) at.mail.push(hours);
    seen = now;
  }
  // The digests told it, so there is no first email at 48 hours before the end. The nudge comes by both.
  expect(at).toEqual({ push: [72], mail: [72] });
  const digests = world.mail.to(people.dana.email).filter(({ key }) => key.startsWith('digest-'));
  expect(digests.length).toBeGreaterThanOrEqual(3);
  for (const { text } of digests) expect(text).toContain('A page about shortcuts');
});

it('is mailed 48 hours before its end to a person without a digest', async () => {
  await buildNotificationSchedule(world.build, {
    org_id: world.org_id,
    membership_id: people.dana.membershipId,
    digest_on: false,
  });
  await propose(4 * day);
  await world.pass(47 * hour, 47 * hour);
  expect(mails()).toHaveLength(0);
  await world.pass(hour, hour);
  expect(mails()).toHaveLength(1);
  expect(mails()[0]?.text).toContain('A page about shortcuts');
});

it('is mailed at once when it ends within 48 hours, and is nudged once', async () => {
  await propose(47 * hour);
  expect(world.push.sent).toHaveLength(1);
  expect(mails()).toHaveLength(1);
  await world.pass(23 * hour, 23 * hour);
  expect(world.push.sent).toHaveLength(2);
  expect(mails()).toHaveLength(2);
  await world.pass(23 * hour, hour);
  expect(world.push.sent).toHaveLength(2);
  expect(mails()).toHaveLength(2);
});

describe('its nudge', () => {
  const change = (id: string, set: object, name: 'campaign.revised' | null) =>
    world.set('campaigns', id, set).then(async () => {
      if (name === null) return;
      await world.inOrg((call) => call.emit({ name, record: { kind: 'campaign', id } }));
      await world.worker.work();
    });

  it.each([
    ['its event told of it', 'campaign.revised'],
    ['no event told of it', null],
  ] as const)('is dropped when it is no longer decided without the person, and %s', async (_name, event) => {
    const id = await propose(40 * hour);
    expect(world.push.sent).toHaveLength(1);
    await change(id, { default_action: 'wait' }, event);
    if (event !== null)
      expect(await world.notices()).toMatchObject([{ state: 'sent', next_nudge_at: null, ends_at: null }]);
    await world.pass(41 * hour, hour);
    expect(world.push.sent).toHaveLength(1);
    expect(await world.notices()).toMatchObject([{ state: 'sent', nudge_count: 0, next_nudge_at: null }]);
  });

  it('moves with the time of the decision', async () => {
    const id = await propose(40 * hour);
    const ends = from(90 * hour);
    await change(id, { answer_by: ends }, null);
    await world.pass(65 * hour, hour);
    expect(world.push.sent).toHaveLength(1);
    expect(await world.notices()).toMatchObject([
      { ends_at: ends, next_nudge_at: new Date(ends.getTime() - day) },
    ]);
    await world.pass(hour);
    expect(world.push.sent).toHaveLength(2);
  });

  it('is dropped while quiet hours hold it, when the person answered with a discussion', async () => {
    const id = await propose(40 * hour);
    await world.pass(15 * hour, hour);
    // It is 01:00 in Berlin when the nudge is due.
    await buildNotificationSchedule(world.build, {
      org_id: world.org_id,
      membership_id: people.dana.membershipId,
      quiet_from: '22:00',
      quiet_until: '07:00',
      time_zone: 'Europe/Berlin',
    });
    await world.pass(2 * hour, hour);
    expect(await world.notices()).toMatchObject([{ state: 'nudged' }]);
    expect(world.push.sent).toHaveLength(1);
    await change(id, { default_action: 'wait' }, 'campaign.revised');
    await world.pass(10 * hour, hour);
    expect(world.push.sent).toHaveLength(1);
  });
});

describe('quiet hours', () => {
  beforeEach(async () => {
    // It is 10:00 in Berlin.
    await buildNotificationSchedule(world.build, {
      org_id: world.org_id,
      membership_id: people.dana.membershipId,
      quiet_from: '09:00',
      quiet_until: '12:30',
      time_zone: 'Europe/Berlin',
    });
  });

  it('hold it until they end', async () => {
    await propose(47 * hour);
    expect(world.push.sent).toHaveLength(0);
    expect(mails()).toHaveLength(0);
    await world.pass(2 * hour, hour);
    expect(world.push.sent).toHaveLength(0);
    await world.pass(30 * minute);
    expect(world.push.sent).toHaveLength(1);
    expect(mails()).toHaveLength(1);
  });

  it('drop what someone acted on, or what ended, while it was held', async () => {
    const id = await propose(47 * hour);
    await world.set('campaigns', id, { state: 'active' });
    await propose(hour, 'Another page');
    await world.pass(3 * hour, hour);
    expect(world.push.sent).toHaveLength(0);
    expect(mails()).toHaveLength(0);
  });
});

it('is one push and one email for all that one turn asked', async () => {
  const run = await startTurn();
  for (const title of ['First page', 'Second page', 'Third page']) await propose(40 * hour, title, run.id);
  expect(world.push.sent).toHaveLength(0);
  await world.set('runs', run.id, { state: 'done', finished_at: world.clock.now() });
  await world.pass(minute, minute);
  expect(world.push.sent).toHaveLength(1);
  expect(world.push.sent[0]?.message).toMatchObject({ notification_id: null });
  expect(world.push.sent[0]?.message.body).toContain('3');
  expect(mails()).toHaveLength(1);
  for (const title of ['First page', 'Second page', 'Third page']) expect(mails()[0]?.text).toContain(title);
});

it('waits 10 minutes at most for the turn to end', async () => {
  const run = await startTurn();
  await propose(40 * hour, 'First page', run.id);
  await world.pass(9 * minute, minute);
  expect(world.push.sent).toHaveLength(0);
  await world.pass(minute, minute);
  expect(world.push.sent).toHaveLength(1);
});

it('is marked with who acted, and not nudged, when a person gives the yes', async () => {
  const version = await world.draft({ text: 'The exact words that go out.' });
  const asked = await world.supervisor.call('approval.request', world.post(version), { confirm: true });
  const { approval } = asked as { approval?: { id: string; fingerprint: string } };
  if (approval === undefined) throw new Error(`It is ${asked.status}`);
  await world.dispatch();
  await world.pass(10 * minute, 10 * minute);
  const [notice] = await world.notices();
  expect(notice).toMatchObject({ event: 'approval.requested', state: 'sent' });
  expect(world.push.sent.at(-1)?.message).toMatchObject({
    category: 'approval',
    notification_id: notice?.id,
  });
  const { id: approval_id, fingerprint } = approval;
  await world.owner.ok('approval.give', { approval_id, fingerprint });
  await world.dispatch();
  expect((await world.notices())[0]).toMatchObject({
    state: 'acted',
    acted_by: people.dana.membershipId,
    next_nudge_at: null,
  });
});
