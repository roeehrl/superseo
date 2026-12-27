/** What asks the platform to look at an organization's sending. Chapter 23 section 18, chapter 27 section 18. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createWorld, idOf, jobCaller, type World } from '../machines/world.fixture.ts';

let world: World;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(() => world?.close());
beforeEach(async () => {
  await world.clear('abuse_flags');
});
afterEach(() => world.reset());

const sender = (words: string, values: Record<string, unknown> = {}) =>
  world.insert('mailboxes', {
    id: idOf(words),
    state: 'sending',
    cap_today: 20,
    ramp_started_at: world.at(-30 * 86_400_000),
    ...values,
  });
const stop = (id: string, signal: string) =>
  world.as(jobCaller('mail.sync'), 'mail.sync', (call) =>
    world.machines.transition(call, {
      table: 'mailboxes',
      id,
      from: ['ramping', 'sending'],
      to: 'paused_itself',
      set: { state_reason: 'A level was passed' },
      event: 'mailbox.paused_itself',
      params: { signal },
    }),
  );
const failChecks = (id: string) =>
  world.as(jobCaller('mail.check_sending'), 'mail.check_sending', (call) =>
    world.machines.transition(call, {
      table: 'mailboxes',
      id,
      to: 'checks_failing',
      set: { state_reason: 'DKIM fails' },
    }),
  );
const day = (mailbox_id: string, values: Record<string, unknown>) =>
  world.insert('mail_health', { id: undefined, mailbox_id, day: '2027-01-12', sent: 0, ...values });
const flags = () =>
  world.query<{ kind: string; mailbox_id: string | null; counts: object; level_passed: object }>(
    'select kind, mailbox_id, counts, level_passed from abuse_flags order by kind, mailbox_id',
  );

describe('a mailbox that stops itself', () => {
  it('says which level was passed, and by how many', async () => {
    const id = await sender('one');
    await day(id, { sent: 40, hard_bounces: 4 });
    await stop(id, 'hard_bounce');
    expect(await flags()).toMatchObject([
      { kind: 'bounces', mailbox_id: id, counts: { hard_bounces_day: 4 } },
    ]);
  });

  it('at the limit of its provider is a flag on the volume', async () => {
    const id = await sender('one');
    await day(id, { sent: 20 });
    await stop(id, 'provider_limit');
    expect(await flags()).toEqual([
      {
        kind: 'outbound_volume',
        mailbox_id: id,
        counts: { sent_today: 20 },
        level_passed: { cap_today: 20 },
      },
    ]);
  });

  it('is looked at with the second that is stopped at the same time', async () => {
    const [one, two] = [await sender('one'), await sender('two')];
    await stop(one, 'google_spam_rate');
    expect(await flags()).toEqual([]);
    await failChecks(two);
    expect(await flags()).toEqual([
      {
        kind: 'mailboxes_paused',
        mailbox_id: null,
        counts: { mailboxes_stopped: 2, mailboxes: 2 },
        level_passed: { mailboxes_stopped: 2 },
      },
    ]);
  });

  it('is not joined by one that never sent and is still being set up', async () => {
    const [one, two] = [
      await sender('one'),
      await sender('two', { state: 'connecting', ramp_started_at: null }),
    ];
    await stop(one, 'google_spam_rate');
    await failChecks(two);
    expect(await flags()).toEqual([]);
  });
});
