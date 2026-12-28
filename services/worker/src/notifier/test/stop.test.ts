/** A stop: at once, after 1 and 4 hours, once a day, the backup person and every owner. Chapter 28 section 8.2. */
import { buildNotificationPref, buildNotificationSchedule } from '@superseo/testing/builders/tenancy';
import { people } from '@superseo/testing/world';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNotifierWorld, day, hour, minute, type NotifierWorld } from './world.ts';

vi.setConfig({ testTimeout: 120_000 });

let world: NotifierWorld;
beforeEach(async () => {
  world = await createNotifierWorld();
  for (const name of ['dana', 'omar', 'lin', 'sam'] as const) await world.phone(name);
});
afterEach(() => world.close());

/** At which hour after the start each push of a person came. */
function timer() {
  const start = world.clock.now().getTime();
  const seen: Record<string, number[]> = {};
  let read = world.pushed().length;
  return async (ms: number, step = hour) => {
    for (let gone = 0; gone < ms; gone += step) {
      await world.pass(step, step);
      for (const name of world.pushed().slice(read)) {
        seen[name] = [...(seen[name] ?? []), (world.clock.now().getTime() - start) / hour];
      }
      read = world.pushed().length;
    }
    return seen;
  };
}

it('is told at once on every channel to the person it belongs to, once', async () => {
  await world.loseConnection('lin');
  expect(world.pushed()).toEqual(['lin']);
  expect(world.push.sent[0]?.message).toMatchObject({
    urgent: true,
    category: null,
    event: 'connection.lost',
  });
  expect(world.mail.sent).toMatchObject([{ to: people.lin.email, kind: 'notice' }]);
  const [notice] = await world.notices();
  expect(notice).toMatchObject({ state: 'sent', urgency: 'stop', belongs_to: people.lin.membershipId });
  const rows = await world.deliveries();
  expect(rows.map(({ channel }) => channel).sort()).toEqual(['email', 'in_app', 'push']);
  expect(rows.every(({ sent_at }) => sent_at !== null)).toBe(true);

  for (const channel of ['push', 'email'] as const) {
    await world.worker.add('notify.send', {
      org_id: world.org_id,
      notification_id: notice?.id,
      membership_id: people.lin.membershipId,
      channel,
    });
  }
  await world.worker.work();
  expect(world.push.sent).toHaveLength(1);
  expect(world.mail.sent).toHaveLength(1);
});

it('is nudged after 1 and 4 hours and then once a day, and goes to the backup person and the owners', async () => {
  await world.loseConnection('lin');
  const run = timer();
  const seen = await run(3 * day);
  expect(seen.lin).toEqual([1, 4, 24, 48, 72]);
  expect(seen.omar).toEqual([4, 24, 48, 72]);
  expect(seen.dana).toEqual([24, 48, 72]);
  expect(seen.sam).toBeUndefined();
  const mails = world.mail.to(people.omar.email).filter(({ subject }) => !subject.includes('digest'));
  expect(mails[0]?.text).toContain(people.lin.name);
  expect(await world.events('notice.escalated')).toHaveLength(2);
  expect(world.pages).toEqual([]);
});

it('skips the backup person where none is set, and still tells the owners', async () => {
  await world.change('org_settings', { backup_person_id: null });
  await world.loseConnection('lin');
  const seen = await timer()(25 * hour);
  expect(seen).toEqual({ lin: [1, 4, 24], dana: [24] });
});

it('is one nudge when the sweep comes late, and the next has its own time', async () => {
  await world.loseConnection('lin');
  world.clock.advance(3 * hour + 30 * minute);
  await world.tick();
  expect(world.pushed()).toEqual(['lin', 'lin']);
  const seen = await timer()(hour, 30 * minute);
  expect(seen.lin).toEqual([0.5]);
});

it('ends when someone acts, and nobody is nudged any more', async () => {
  const id = await world.loseConnection('lin');
  world.clock.advance(30 * minute);
  await world.moveConnection(id, 'healthy');
  expect((await world.notices())[0]).toMatchObject({ state: 'closed', next_nudge_at: null });
  await world.pass(5 * hour);
  expect(world.push.sent).toHaveLength(1);
});

it('is one open notice for each event and record, and a new one after it ended', async () => {
  const id = await world.loseConnection('lin');
  await world.moveConnection(id, 'lost');
  expect(await world.notices()).toHaveLength(1);
  world.clock.advance(minute);
  await world.moveConnection(id, 'healthy');
  await world.moveConnection(id, 'lost');
  expect((await world.notices()).map(({ state }) => state)).toEqual(['closed', 'sent']);
});

it('is not held by quiet hours', async () => {
  await buildNotificationSchedule(world.build, {
    org_id: world.org_id,
    membership_id: people.lin.membershipId,
    quiet_from: '00:00',
    quiet_until: '23:59',
  });
  await world.loseConnection('lin');
  expect(world.push.sent).toHaveLength(1);
  expect(world.mail.sent).toHaveLength(1);
});

describe('a person who switched channels off', () => {
  const off = (channel: string) =>
    buildNotificationPref(world.build, {
      org_id: world.org_id,
      membership_id: people.lin.membershipId,
      event: 'connection.lost',
      channel,
      is_on: false,
    });

  it('gets the others', async () => {
    await off('email');
    await world.loseConnection('lin');
    expect(world.push.sent).toHaveLength(1);
    expect(world.mail.sent).toHaveLength(0);
  });

  it('cannot switch off the last one of a stop', async () => {
    for (const channel of ['email', 'push', 'in_app']) await off(channel);
    await world.loseConnection('lin');
    expect(world.push.sent).toHaveLength(1);
    expect(world.mail.sent).toHaveLength(1);
  });
});

describe('"Leave it until"', () => {
  async function leaveIt(until: Date): Promise<string> {
    const [notice] = await world.notices();
    const id = notice?.id ?? '';
    await world.set('notifications', id, {
      state: 'snoozed',
      snoozed_until: until,
      snoozed_by: people.lin.membershipId,
    });
    return id;
  }

  it('is still until its date, and then the nudges start again from there', async () => {
    await world.loseConnection('lin');
    await leaveIt(new Date(world.clock.now().getTime() + 2 * day));
    const seen = await timer()(2 * day + 25 * hour);
    expect(seen.lin).toEqual([48, 49, 52, 72]);
    expect(seen.omar).toEqual([52, 72]);
    expect(seen.dana).toEqual([72]);
  });

  it('ends early when the thing is settled', async () => {
    const connection = await world.loseConnection('lin');
    const id = await leaveIt(new Date(world.clock.now().getTime() + 2 * day));
    await world.moveConnection(connection, 'healthy');
    await world.pass(2 * day + hour, 6 * hour);
    expect(await world.app.find('notifications', id)).toMatchObject({ state: 'closed' });
    expect(world.push.sent).toHaveLength(1);
  });
});
