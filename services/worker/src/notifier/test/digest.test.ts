/** The digest: once a day at each person's own time, and the weekly review's email on their day. 28 section 8.3. */
import { buildNotificationPref, buildNotificationSchedule } from '@superseo/testing/builders/tenancy';
import { people } from '@superseo/testing/world';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createNotifierWorld, day, hour, minute, type NotifierWorld, type PersonName } from './world.ts';

vi.setConfig({ testTimeout: 60_000 });

let world: NotifierWorld;
beforeEach(async () => {
  world = await createNotifierWorld();
});
afterEach(() => world.close());

const digests = (name: PersonName) =>
  world.mail.to(people[name].email).filter(({ key }) => key.startsWith('digest-'));
const schedule = (name: PersonName, values: object) =>
  buildNotificationSchedule(world.build, {
    org_id: world.org_id,
    membership_id: people[name].membershipId,
    ...values,
  });
const until = (text: string) => world.clock.advanceTo(new Date(`${text}Z`));
/** Something decided without a person: it is told to the approvers. */
async function decidedAlone(name: string) {
  const { build, org_id, product } = world;
  const { id } = await build.row('audiences', {
    org_id,
    product_id: product.id,
    name,
    state: 'confirmed',
    confirmed_at: world.clock.now(),
    defaulted_at: world.clock.now(),
  });
  await world.inOrg((call) =>
    call.emit({
      name: 'decision.defaulted',
      record: { kind: 'audience', id },
      product_id: product.id,
      state_after: 'confirmed',
    }),
  );
  await world.worker.work();
}

it('is at 07:00 of the organization until a person sets a time, and then in their own zone', async () => {
  await schedule('omar', { digest_at: '18:30', time_zone: 'Asia/Kolkata' });
  await decidedAlone('Android developers');
  expect(world.mail.sent).toHaveLength(0);
  until('2027-01-12T12:59');
  await world.tick();
  expect(digests('omar')).toHaveLength(0);
  until('2027-01-12T13:00');
  await world.tick();
  expect(digests('omar')).toHaveLength(1);
  expect(digests('omar')[0]?.text).toContain('Android developers');
  until('2027-01-13T05:59');
  await world.tick();
  expect(digests('dana')).toHaveLength(0);
  until('2027-01-13T06:00');
  await world.tick();
  expect(digests('dana')).toHaveLength(1);
  expect(digests('dana')[0]?.text).toContain('Android developers');
});

it('is at 07:00 in the zone of the person’s profile, where no schedule names one', async () => {
  await world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('identities')
      .set({ time_zone: 'America/New_York' })
      .where('id', '=', people.omar.identityId)
      .execute(),
  );
  await decidedAlone('Android developers');
  // In New York it is still night when the notice comes, so 07:00 is the same day.
  until('2027-01-12T11:59');
  await world.tick();
  expect(digests('omar')).toHaveLength(0);
  until('2027-01-12T12:00');
  await world.tick();
  expect([digests('dana').length, digests('omar').length]).toEqual([0, 1]);
  until('2027-01-13T06:00');
  await world.tick();
  expect([digests('dana').length, digests('omar').length]).toEqual([1, 1]);
});

it('is late and not lost when the minute of its time failed', async () => {
  await decidedAlone('Android developers');
  const grant = (words: string) =>
    world.worker.pool.query(`${words} superseo_api`.replace('$', 'select on notification_schedules'));
  until('2027-01-13T05:59');
  await world.tick();
  await grant('revoke $ from');
  until('2027-01-13T06:00');
  await world.tick();
  expect(digests('dana')).toHaveLength(0);
  await grant('grant $ to');
  await world.pass(3 * minute, minute);
  expect(digests('dana')).toHaveLength(1);
  await world.pass(3 * hour);
  expect(digests('dana')).toHaveLength(1);
});

it('is one mail however often its job runs, and tells what is over only once', async () => {
  await decidedAlone('Android developers');
  until('2027-01-13T06:00');
  await world.tick();
  for (let n = 0; n < 2; n += 1) {
    await world.worker.add('notify.digest', {
      org_id: world.org_id,
      membership_id: people.dana.membershipId,
    });
    await world.worker.work();
  }
  expect(digests('dana')).toHaveLength(1);
  until('2027-01-14T06:00');
  await world.tick();
  expect(digests('dana')).toHaveLength(1);
});

it('is not sent when there is nothing to tell, or when it is switched off', async () => {
  until('2027-01-13T06:00');
  await world.tick();
  expect(world.mail.sent).toHaveLength(0);
  await schedule('dana', { digest_on: false });
  await decidedAlone('Android developers');
  until('2027-01-14T06:00');
  await world.tick();
  expect(digests('dana')).toHaveLength(0);
  expect(digests('omar')).toHaveLength(1);
});

it('leaves out what a person switched off', async () => {
  await buildNotificationPref(world.build, {
    org_id: world.org_id,
    membership_id: people.dana.membershipId,
    event: 'decision.defaulted',
    channel: 'email',
    is_on: false,
  });
  await decidedAlone('Android developers');
  until('2027-01-13T06:00');
  await world.tick();
  expect(digests('dana')).toHaveLength(0);
  expect(digests('omar')).toHaveLength(1);
});

it('lists the open stops first, and who left one until when', async () => {
  const version = await world.draft();
  await world.supervisor.call('approval.request', world.post(version), { confirm: true });
  await world.dispatch();
  await world.loseConnection('dana');
  const stop = (await world.notices()).find(({ urgency }) => urgency === 'stop');
  await world.set('notifications', stop?.id ?? '', {
    state: 'snoozed',
    snoozed_until: new Date(world.clock.now().getTime() + 5 * day),
    snoozed_by: people.dana.membershipId,
  });
  until('2027-01-13T06:00');
  await world.tick();
  const text = digests('dana')[0]?.text ?? '';
  expect(text).toContain('17 Jan');
  expect(text).toContain(people.dana.name);
  const [first, second] = [text.indexOf('Search figures'), text.indexOf('waits for your yes')];
  expect(first).toBeGreaterThan(0);
  expect(second).toBeGreaterThan(first);
});

it('counts what went out by itself', async () => {
  const { id } = await world.standing();
  const version = await world.draft();
  await world.supervisor.call('approval.request', world.post(version), { confirm: true });
  const { finishReading } = await import('@superseo/api/release');
  const done = await world.asWorker((desk) =>
    finishReading(desk, { draft_version_id: version.id, standing_approval_id: id }, { said: 'agreed' }),
  );
  expect(done.released).toHaveLength(1);
  await world.set('approvals', done.released[0] ?? '', {
    state: 'used',
    used_at: world.clock.now(),
  });
  await world.dispatch();
  until('2027-01-13T06:00');
  await world.tick();
  expect(digests('dana')[0]?.text).toMatch(/WENT OUT BY ITSELF {2}1/);
});

it('is the email of the weekly review on the day of the person, also with nothing to tell', async () => {
  await schedule('omar', { review_day: 'wednesday' });
  until('2027-01-13T06:00');
  await world.tick();
  expect(digests('omar')).toHaveLength(1);
  expect(digests('omar')[0]?.text).toContain('/review');
  expect(digests('dana')).toHaveLength(0);
  until('2027-01-18T06:00');
  await world.tick();
  expect(digests('dana')).toHaveLength(1);
  expect(digests('dana')[0]?.subject).toBe(digests('omar')[0]?.subject);
});

it('waits for the mail service, and is sent once when it is back', async () => {
  await decidedAlone('Android developers');
  world.mail.fail('retry', 4);
  until('2027-01-13T06:00');
  await world.tick();
  expect(digests('dana')).toHaveLength(0);
  await world.pass(hour, 10 * minute);
  expect(digests('dana')).toHaveLength(1);
});
