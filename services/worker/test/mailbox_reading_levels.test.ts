/**
 * The levels at which sending pauses: chapter 23 section 18. Each cell that the reading of a mailbox raises is here as
 * that section asks for it: the signal arrives at the mail provider, it is read, and the next send does not happen.
 */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { firstLevels, sendingLevelsKey } from '../../api/src/domain/controls/levels.ts';
import { mailVenue } from '../../api/test/routes/main/outreach/world.ts';
import { connectProvider, createTestWorker, type TestWorker } from '../src/testing.ts';
import { deliveryReport, type FakeMail, json, refusal } from './mailbox_reading/gmail.ts';
import { day, find, minute, org_id, query, type Row, setGoogleApp } from './mailbox_reading/world.ts';
import { createSendingGmail, type SendingGmail } from './sequence_mail/outside.ts';
import { at, type Open, openSequence, places, sendTo, timeOf } from './sequence_mail/world.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const start = new Date('2027-01-12T09:00:00Z');
let app: TestApp;
let worker: TestWorker;
let gmail: SendingGmail;

beforeAll(async () => {
  app = await createTestApp({ outside: (input, init) => gmail.reach(input, init) });
  gmail = createSendingGmail(app.clock);
  worker = await createTestWorker(app);
  await setGoogleApp(app);
  await mailVenue(app);
});
afterAll(async () => {
  await worker?.close();
  await app?.close();
});
beforeEach(async () => {
  await worker.pool.query('delete from graphile_worker._private_jobs');
  await query(app, sql`update mailboxes set state = 'removed', connection_id = null`);
  await query(
    app,
    sql`update connections set state = 'removed', removed_at = app.now() where provider = 'google_postmaster'`,
  );
  await query(app, sql`delete from abuse_flags`);
  app.clock.set(start);
});

/** Mail goes out to so many people, and one more waits for the next send. */
async function sentTo(count: number, given: { mailbox?: object } = {}) {
  const open = await openSequence(app, gmail, { people: count + 1, ...given });
  // The cap of a day and the space between two sends are another test's.
  const to: { id: string; email: string; mail: { threadId: string; id: string } }[] = [];
  for (let turn = 0; turn < count; turn += 1) {
    const next = (await places(app, open)).find(({ state }) => state === 'scheduled');
    const id = String(next?.id);
    await at(app, open, await timeOf(app, id));
    expect(await sendTo(app, worker, open, id)).toMatchObject([{ outcome: 'done' }]);
    const mail = gmail.sending.sent.at(-1);
    if (mail === undefined) throw new Error('Nothing left');
    to.push({ id, email: mail.to, mail });
  }
  expect(gmail.sending.sent).toHaveLength(count);
  return { open, to };
}
type Sent = Awaited<ReturnType<typeof sentTo>>['to'][number];

const comes = (to: Sent, given: Parameters<SendingGmail['put']>[0]): FakeMail =>
  gmail.put({
    threadId: to.mail.threadId,
    from: `Ada <${to.email}>`,
    answers: String(gmail.state.mails.find(({ id }) => id === to.mail.id)?.headers['Message-ID']),
    ...given,
  });
const bounces = (to: Sent) =>
  comes(to, deliveryReport(to.email, { status: '5.1.1', said: '550 5.1.1 No such user' }));
const complains = (to: Sent) =>
  comes(to, {
    from: 'feedback@isp.example',
    text: 'This is an abuse report.',
    parts: [{ mimeType: 'message/feedback-report', text: 'Feedback-Type: abuse\r\nVersion: 1\r\n' }],
  });
const optsOut = (to: Sent) => comes(to, { text: 'Unsubscribe' });

async function read(open: Open) {
  app.clock.advance(minute);
  const mailbox_id = open.mailbox.id;
  await worker.add(
    'mail.sync',
    { org_id, mailbox_id },
    { key: `mail.sync:${mailbox_id}`, queue: `mailbox:${mailbox_id}` },
  );
  expect((await worker.work()).filter(({ kind }) => kind === 'mail.sync')).toMatchObject([
    { outcome: 'done' },
  ]);
}

/** Whether the mail that is due next leaves. Its time is reached, and nothing else holds it. */
async function nextLeaves(open: Open): Promise<boolean> {
  const before = gmail.sending.sent.length;
  const waiting = (await places(app, open)).filter(
    ({ step_sent, state }) => step_sent === 0 && state !== 'stopped',
  );
  const one = waiting.at(-1);
  if (one === undefined) throw new Error('Somebody has to be left');
  const due = (await timeOf(app, one.id)) ?? app.clock.now();
  await at(app, open, due);
  await sendTo(app, worker, open, one.id);
  return gmail.sending.sent.length > before;
}
const mailbox = (open: Open) => find(app, 'mailboxes', open.mailbox.id);
const sequence = (open: Open) => find(app, 'sequences', open.id);
/** What the mailbox did on an earlier day. */
const earlier = (
  open: Open,
  days: number,
  counts: { sent?: number; hard_bounces?: number; complaints?: number },
) =>
  query(
    app,
    sql`insert into mail_health (org_id, mailbox_id, day, sent, hard_bounces, complaints)
      values (${org_id}, ${open.mailbox.id}, ${new Date(app.clock.now().getTime() - days * day).toISOString().slice(0, 10)},
        ${counts.sent ?? 0}, ${counts.hard_bounces ?? 0}, ${counts.complaints ?? 0})`,
  );

async function pausedMailbox(open: Open, signal: string) {
  expect(await mailbox(open)).toMatchObject({ state: 'paused_itself' });
  expect(((await mailbox(open)).pause_history as Row[]).at(-1)).toMatchObject({ signal });
  expect(await nextLeaves(open)).toBe(false);
  const tasks = await query(app, sql<Row>`select kind from tasks where record_id = ${open.mailbox.id}`);
  expect(tasks).toEqual([{ kind: 'outreach.reconnect' }]);
}

describe('a hard bounce', () => {
  test('is a warning for the first in a day: the next mail leaves', async () => {
    const { open, to } = await sentTo(1);
    bounces(to[0] as Sent);
    await read(open);
    expect(await mailbox(open)).not.toMatchObject({ state: 'paused_itself' });
    expect(await nextLeaves(open)).toBe(true);
  });

  test('pauses the mailbox with the second in a day', async () => {
    const { open, to } = await sentTo(2);
    for (const one of to) bounces(one);
    await read(open);
    await pausedMailbox(open, 'hard_bounce');
  });

  test('pauses the mailbox with the third in 7 days', async () => {
    const { open, to } = await sentTo(1);
    await earlier(open, 6, { sent: 10, hard_bounces: 1 });
    await earlier(open, 3, { sent: 10, hard_bounces: 1 });
    bounces(to[0] as Sent);
    await read(open);
    await pausedMailbox(open, 'hard_bounce');
  });

  test('of a day that is longer ago than that is not counted', async () => {
    const { open, to } = await sentTo(1);
    await earlier(open, 8, { sent: 10, hard_bounces: 1 });
    await earlier(open, 7, { sent: 10, hard_bounces: 1 });
    bounces(to[0] as Sent);
    await read(open);
    expect(await nextLeaves(open)).toBe(true);
  });

  test('pauses the mailbox over 2% of 7 days, once 100 were sent', async () => {
    // With the usual counts 3 in 7 days comes first: the line of 2% is met alone where that count is higher.
    const { hard_bounce } = firstLevels;
    const alone = {
      ...hard_bounce,
      pause_in_day: 9,
      pause_in_days: { ...hard_bounce.pause_in_days, count: 9 },
    };
    await query(
      app,
      sql`insert into platform_settings (key, value) values (${sendingLevelsKey}, ${JSON.stringify({ hard_bounce: alone })}::jsonb)`,
    );
    try {
      const { open, to } = await sentTo(2);
      await earlier(open, 2, { sent: 99, hard_bounces: 1 });
      bounces(to[0] as Sent);
      await read(open);
      expect(await mailbox(open)).not.toMatchObject({ state: 'paused_itself' });
      bounces(to[1] as Sent);
      await read(open);
      await pausedMailbox(open, 'hard_bounce');
    } finally {
      await query(app, sql`delete from platform_settings where key = ${sendingLevelsKey}`);
    }
  });
});

test('the first policy block pauses the mailbox at once', async () => {
  const { open, to } = await sentTo(1);
  const [one] = to as [Sent];
  comes(one, deliveryReport(one.email, { status: '5.7.26', said: '550 5.7.26 Unauthenticated mail' }));
  await read(open);
  await pausedMailbox(open, 'policy_block');
});

describe('a complaint', () => {
  test('pauses the sequence it came from with the first, and the mailbox goes on', async () => {
    const { open, to } = await sentTo(1);
    complains(to[0] as Sent);
    await read(open);
    expect(await sequence(open)).toMatchObject({ state: 'paused_itself' });
    expect(await mailbox(open)).not.toMatchObject({ state: 'paused_itself' });
    expect(await nextLeaves(open)).toBe(false);
  });

  test('pauses the mailbox with the second in 30 days', async () => {
    const { open, to } = await sentTo(1);
    await earlier(open, 29, { complaints: 1 });
    complains(to[0] as Sent);
    await read(open);
    await pausedMailbox(open, 'complaint');
  });

  test('that a refusal for spam was is one of the two', async () => {
    const { open, to } = await sentTo(2);
    const [one, two] = to as [Sent, Sent];
    comes(one, deliveryReport(one.email, { status: '5.7.1', said: '550 5.7.1 Message rejected as spam' }));
    await read(open);
    expect(await sequence(open)).toMatchObject({ state: 'paused_itself' });
    // Its person looked at the block and went on. The complaint after it is the second in 30 days.
    await query(app, sql`update mailboxes set state = 'ramping' where id = ${open.mailbox.id}`);
    complains(two);
    await read(open);
    expect(await mailbox(open)).toMatchObject({ state: 'paused_itself' });
    expect(((await mailbox(open)).pause_history as Row[]).at(-1)).toMatchObject({ signal: 'complaint' });
  });
});

describe('unsubscribes in one sequence', () => {
  test('are a warning at two, and pause the sequence at three', async () => {
    const { open, to } = await sentTo(3);
    for (const one of to.slice(0, 2)) optsOut(one);
    await read(open);
    expect(await sequence(open)).toMatchObject({ state: 'running' });
    optsOut(to[2] as Sent);
    await read(open);
    expect(await sequence(open)).toMatchObject({ state: 'paused_itself' });
    expect(await mailbox(open)).not.toMatchObject({ state: 'paused_itself' });
    expect(await nextLeaves(open)).toBe(false);
  });

  test('at two let the next mail leave', async () => {
    const { open, to } = await sentTo(2);
    for (const one of to) optsOut(one);
    await read(open);
    expect(await nextLeaves(open)).toBe(true);
  });
});

describe('the spam rate that Google reports', () => {
  async function reported(open: Open, floatValue: number) {
    await connectProvider(app, {
      org_id,
      provider: 'google_postmaster',
      credential: { access_token: 'the-access-token', refresh_token: 'the-refresh-token' },
      values: { kind: 'numbers', external_name: open.address },
    });
    const of = new Date(app.clock.now().getTime() - 2 * day);
    gmail.state.postmaster = (domain) =>
      json({
        domainStats: [
          {
            name: `domains/${domain}/domainStats/x`,
            metric: 'spam_rate',
            date: { year: of.getUTCFullYear(), month: of.getUTCMonth() + 1, day: of.getUTCDate() },
            value: { floatValue },
          },
        ],
      });
    const mailbox_id = open.mailbox.id;
    await worker.add('collect.google_postmaster', { org_id, mailbox_id }, { queue: `mailbox:${mailbox_id}` });
    expect((await worker.work()).filter(({ kind }) => kind === 'collect.google_postmaster')).toMatchObject([
      { outcome: 'done' },
    ]);
  }

  test('is a warning at 0.1%', async () => {
    const { open } = await sentTo(1);
    await reported(open, 0.001);
    expect(await nextLeaves(open)).toBe(true);
  });
  test('pauses the mailbox at 0.3%', async () => {
    const { open } = await sentTo(1);
    await reported(open, 0.003);
    await pausedMailbox(open, 'google_spam_rate');
  });
});

test('access that is lost lets nothing leave until a person reconnects', async () => {
  const { open } = await sentTo(1);
  gmail.state.trouble = () => refusal(401, 'authError');
  const mailbox_id = open.mailbox.id;
  await worker.add(
    'mail.sync',
    { org_id, mailbox_id },
    { key: `mail.sync:${mailbox_id}`, queue: `mailbox:${mailbox_id}` },
  );
  await worker.work();
  app.clock.advance(6 * minute);
  await worker.work();
  expect(await mailbox(open)).toMatchObject({ state: 'reconnect_needed' });
  expect(await nextLeaves(open)).toBe(false);
});

test('two mailboxes of an organization at level 3 at once are flagged for the platform’s team, as counts', async () => {
  const flags = () =>
    query(
      app,
      sql<Row>`select kind, counts from abuse_flags where org_id = ${org_id} and kind = 'mailboxes_paused'`,
    );
  const one = await sentTo(2);
  for (const to of one.to) bounces(to);
  await read(one.open);
  expect(await flags()).toEqual([]);
  // The other mailbox stands at the same Gmail after the first one was read.
  const two = await sentTo(2);
  for (const to of two.to) bounces(to);
  await read(two.open);
  expect(await flags()).toMatchObject([{ counts: { mailboxes_stopped: 2 } }]);
});
