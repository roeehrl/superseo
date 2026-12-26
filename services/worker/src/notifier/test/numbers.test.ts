/** The notifier's health, as the metrics store reads it. Chapter 25 sections 9 and 9.1. */
import { people } from '@superseo/testing/world';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderNumbers } from '../../health/monitor.ts';
import { createNotifierWorld, day, hour, minute, type NotifierWorld } from './world.ts';

vi.setConfig({ testTimeout: 60_000 });

let world: NotifierWorld;
beforeEach(async () => {
  world = await createNotifierWorld();
});
afterEach(() => world.close());

/** The value of a line of the metrics about this organization, or undefined where there is none. */
async function read() {
  const numbers = await world.worker.worker.monitor.numbers();
  const text = renderNumbers(numbers, world.clock.now(), 'test');
  return (name: string, labels: Readonly<Record<string, string>> = {}): number | undefined => {
    const inside = Object.entries({ organization: world.org_id, ...labels })
      .map(([label, value]) => `${label}="${value}"`)
      .join(',');
    const start = `superseo_worker_${name}{${inside}} `;
    const line = text.split('\n').find((one) => one.startsWith(start));
    return line === undefined ? undefined : Number(line.slice(start.length));
  };
}

it('says how fast a stop reached somebody, and which channel failed', async () => {
  await world.phone('lin');
  world.mail.fail('for good');
  await world.loseConnection('lin');
  const of = await read();
  expect(of('notice_first_delivery_seconds', { urgency: 'stop', of: 'longest' })).toBe(0);
  expect(of('notice_first_delivery_seconds', { urgency: 'fyi', of: 'longest' })).toBeUndefined();
  const channel = (name: string, outcome: string) =>
    of('notice_deliveries', { urgency: 'stop', channel: name, outcome });
  expect([channel('push', 'delivered'), channel('push', 'failed')]).toEqual([1, 0]);
  expect([channel('email', 'delivered'), channel('email', 'failed')]).toEqual([0, 1]);
  expect(of('notice_delivered_share', { urgency: 'stop', channel: 'push' })).toBe(1);
  expect(of('notice_delivered_share', { urgency: 'stop', channel: 'email' })).toBe(0);
});

it('counts the first delivery from the event, and not from the notice', async () => {
  await world.phone('lin');
  world.push.down();
  world.mail.fail('retry', 1);
  await world.loseConnection('lin');
  world.push.up();
  await world.pass(4 * minute, minute);
  const seconds = (await read())('notice_first_delivery_seconds', { urgency: 'stop', of: 'longest' });
  expect(seconds).toBeGreaterThanOrEqual(60);
  expect(seconds).toBeLessThanOrEqual(240);
});

it('counts the open stops, the nudges, who was passed on to, and the hours to an act', async () => {
  await world.loseConnection('lin');
  await world.pass(5 * hour, hour);
  let of = await read();
  expect(of('open_stop_notices')).toBe(1);
  expect(of('oldest_open_stop_seconds')).toBe(5 * 3600);
  expect(of('notice_nudges', { urgency: 'stop' })).toBe(2);
  expect(of('notice_escalations', { urgency: 'stop', to: 'owners' })).toBe(0);
  // After 4 hours.
  expect(of('notice_escalations', { urgency: 'stop', to: 'backup' })).toBe(1);
  await world.pass(20 * hour, hour);
  of = await read();
  expect(of('notice_escalations', { urgency: 'stop', to: 'owners' })).toBe(1);

  const [notice] = await world.notices();
  await world.set('notifications', notice?.id ?? '', {
    state: 'snoozed',
    snoozed_until: new Date(world.clock.now().getTime() + 5 * day),
    snoozed_by: people.lin.membershipId,
  });
  of = await read();
  expect(of('snoozed_notices', { urgency: 'stop' })).toBe(1);
  expect([of('open_stop_notices'), of('oldest_open_stop_seconds')]).toEqual([0, 0]);

  await world.set('notifications', notice?.id ?? '', {
    state: 'acted',
    next_nudge_at: null,
    acted_at: new Date(world.clock.now().getTime() + 5 * hour),
    acted_by: people.lin.membershipId,
  });
  world.clock.advance(6 * hour);
  of = await read();
  expect(of('notice_act_hours', { urgency: 'stop', of: 'average' })).toBe(30);
  expect(of('snoozed_notices', { urgency: 'stop' })).toBe(0);
});

it('tells of a digest that is late, and not of one that nobody waits for', async () => {
  await world.loseConnection('lin');
  const { id: audience } = await world.build.row('audiences', {
    org_id: world.org_id,
    product_id: world.product.id,
    name: 'Android developers',
    state: 'confirmed',
    confirmed_at: world.clock.now(),
    defaulted_at: world.clock.now(),
  });
  await world.inOrg((call) =>
    call.emit({
      name: 'decision.defaulted',
      record: { kind: 'audience', id: audience },
      product_id: world.product.id,
      state_after: 'confirmed',
    }),
  );
  await world.worker.work();
  expect((await read())('digest_late_seconds')).toBe(0);
  // Its time is 07:00 in Berlin, and no sweep comes.
  world.clock.advanceTo(new Date('2027-01-13T07:10:00Z'));
  expect((await read())('digest_late_seconds')).toBe(70 * 60);
  await world.tick();
  expect((await read())('digest_late_seconds')).toBe(0);
});

it('tells when runway.compute last finished', async () => {
  await world.worker.add('runway.compute', { org_id: world.org_id });
  await world.worker.work();
  expect((await read())('runway_age_seconds')).toBe(0);
  world.clock.advance(27 * hour);
  expect((await read())('runway_age_seconds')).toBe(27 * 3600);
  await world.worker.add('runway.compute', { org_id: world.org_id });
  await world.worker.work();
  expect((await read())('runway_age_seconds')).toBe(0);
});
