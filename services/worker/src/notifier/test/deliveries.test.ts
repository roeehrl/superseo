/** What becomes of a delivery: bounces, phones that are gone, services that are down, and the alarm. */
import { people } from '@superseo/testing/world';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNotifierWorld, hour, minute, type NotifierWorld } from './world.ts';

vi.setConfig({ testTimeout: 60_000 });

let world: NotifierWorld;
beforeEach(async () => {
  world = await createNotifierWorld();
});
afterEach(() => world.close());

const rowsOf = async (channel: string) => (await world.deliveries()).filter((row) => row.channel === channel);
/** What the route /hooks/resend writes for a report. */
async function report(message_id: string | undefined, failed_reason: string): Promise<void> {
  const row = (await world.deliveries()).find((one) => one.provider_message_id === message_id);
  await world.set('notification_deliveries', row?.id ?? '', { failed_reason });
}
const devicesOf = (name: 'lin' | 'dana') =>
  world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('devices').selectAll().where('identity_id', '=', people[name].identityId).execute(),
  );

describe('a stop', () => {
  it('reaches a person without a device by email, and raises no alarm', async () => {
    await world.loseConnection('lin');
    await world.pass(5 * minute, 5 * minute);
    expect(await rowsOf('push')).toMatchObject([{ failed_reason: 'no_device', sent_at: null }]);
    expect(await rowsOf('email')).toMatchObject([{ failed_reason: null }]);
    expect(world.mail.sent).toHaveLength(1);
    expect(world.pages).toEqual([]);
  });

  it('that no push and no email carried to anyone is an alarm after 5 minutes, without its text', async () => {
    world.mail.fail('for good', 100);
    await world.loseConnection('lin');
    await world.pass(4 * minute, 4 * minute);
    expect(world.pages).toEqual([]);
    await world.pass(minute, minute);
    expect(world.pages).toMatchObject([
      { kind: 'stop_reached_nobody', organization: 'Codonic', event: 'connection.lost' },
    ]);
    expect(JSON.stringify(world.pages)).not.toContain('Search figures');
    await world.pass(30 * minute, 10 * minute);
    expect(world.pages).toHaveLength(1);
    // The nudge after an hour reaches nobody either.
    await world.pass(hour, 5 * minute);
    expect(world.pages).toHaveLength(2);
  });

  it('is no alarm when someone acted before it reached anybody', async () => {
    world.mail.fail('for good', 100);
    const id = await world.loseConnection('lin');
    await world.moveConnection(id, 'healthy');
    await world.pass(10 * minute, 5 * minute);
    expect(world.pages).toEqual([]);
  });

  it('is mailed when the mail service is back, once', async () => {
    world.mail.fail('retry', 2);
    await world.phone('lin');
    await world.loseConnection('lin');
    expect(world.mail.sent).toHaveLength(0);
    await world.pass(10 * minute, minute);
    expect(world.mail.sent).toHaveLength(1);
    expect(await rowsOf('email')).toMatchObject([{ failed_reason: null }]);
  });

  it('goes by push from the next step on where mail bounces, and the address is not mailed again', async () => {
    await world.loseConnection('lin');
    await world.phone('lin');
    await report(world.mail.sent[0]?.message_id, 'hard_bounce');
    await world.pass(hour, 5 * minute);
    expect(world.pushed()).toEqual(['lin']);
    expect(world.mail.sent).toHaveLength(1);
    expect((await rowsOf('email')).map(({ failed_reason }) => failed_reason)).toEqual([
      'hard_bounce',
      'address_fails',
    ]);
  });
});

describe('a push', () => {
  it('that the service refuses removes the device, and the others stay', async () => {
    await world.phone('lin');
    await world.phone('lin', { push_address: 'an-old-phone' });
    world.push.answers('an-old-phone', 'refused');
    await world.loseConnection('lin');
    expect((await devicesOf('lin')).map(({ push_address }) => push_address)).toEqual(['phone-of-lin']);
    expect((await devicesOf('lin'))[0]?.last_push_at).toEqual(world.clock.now());
    expect(await rowsOf('push')).toMatchObject([{ failed_reason: null }]);
  });

  it('that Expo took and the phone refused removes the device some minutes later', async () => {
    await world.phone('lin');
    world.push.receipt('phone-of-lin', 'refused');
    await world.loseConnection('lin');
    expect(await devicesOf('lin')).toHaveLength(1);
    await world.pass(5 * minute, minute);
    expect(await devicesOf('lin')).toHaveLength(0);
    expect(await rowsOf('push')).toMatchObject([{ failed_reason: 'not_sent' }]);
    expect(world.pages).toEqual([]);
  });

  it('is tried again while the service is down, and not to a phone that has it', async () => {
    await world.phone('lin');
    world.push.down();
    await world.loseConnection('lin');
    expect(world.push.sent).toHaveLength(0);
    world.push.up();
    await world.pass(5 * minute, minute);
    expect(world.pushed()).toEqual(['lin']);
  });

  it('is not sent to a device that was switched off', async () => {
    await world.phone('lin', { push_on: false });
    await world.loseConnection('lin');
    expect(world.push.sent).toHaveLength(0);
  });

  it('as a test goes to the own devices of the person who asked', async () => {
    await world.phone('lin');
    await world.phone('dana');
    await world.worker.add('notify.send', {
      org_id: world.org_id,
      membership_id: people.lin.membershipId,
    });
    await world.worker.work();
    expect(world.pushed()).toEqual(['lin']);
    expect(world.push.sent[0]?.message).toMatchObject({ notification_id: null, tag: 'test' });
  });
});

it('sends no email to a person who left the organization', async () => {
  world.mail.fail('retry', 1);
  await world.loseConnection('lin');
  await world.set('memberships', people.lin.membershipId, {
    state: 'removed',
    removed_at: world.clock.now(),
  });
  await world.pass(5 * minute, minute);
  expect(world.mail.to(people.lin.email)).toHaveLength(0);
  expect(await rowsOf('email')).toMatchObject([{ failed_reason: 'left' }]);
});

it('mails an invitation to the staff, unless it was taken back', async () => {
  const invite = async (email: string, more: object = {}) => {
    const { id } = await world.build.row('platform_staff', { email, role: 'support', ...more });
    await world.worker.add('notify.system_mail', { staff_id: id });
    return world.worker.work();
  };
  expect(await invite('new@superseo.example')).toMatchObject([{ outcome: 'done' }]);
  expect(world.mail.to('new@superseo.example')).toHaveLength(1);
  await invite('gone@superseo.example', { state: 'removed', removed_at: world.clock.now() });
  expect(world.mail.to('gone@superseo.example')).toHaveLength(0);
});

it('mails an invitation, and gives up on one that the mail service refuses', async () => {
  const { buildInvitation } = await import('@superseo/testing/builders/tenancy');
  const invite = async (email: string) => {
    const { id } = await buildInvitation(world.build, { org_id: world.org_id, email });
    await world.worker.add('notify.system_mail', { org_id: world.org_id, invitation_id: id });
    return world.worker.work();
  };
  expect(await invite('new@codonic.dev')).toMatchObject([{ kind: 'notify.system_mail', outcome: 'done' }]);
  expect(world.mail.to('new@codonic.dev')).toMatchObject([{ kind: 'invitation' }]);
  world.mail.fail('for good');
  expect((await invite('odd@codonic.dev'))[0]?.outcome).not.toBe('done');
  expect(world.mail.to('odd@codonic.dev')).toHaveLength(0);
});
