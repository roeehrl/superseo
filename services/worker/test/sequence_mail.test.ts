/** `send.sequence_message` over the real adapter of Gmail: chapter 14 sections 4.3 and 6, chapter 21 section 12. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildCampaign } from '@superseo/testing/builders/plans';
import { buildAudience } from '@superseo/testing/builders/product';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { mailVenue } from '../../api/test/routes/main/outreach/world.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';
import { deliveryReport } from './mailbox_reading/gmail.ts';
import {
  day,
  eventsOf,
  find,
  minute,
  org_id,
  query,
  type Row,
  setGoogleApp,
} from './mailbox_reading/world.ts';
import { createSendingGmail, refusal, type SendingGmail } from './sequence_mail/outside.ts';
import {
  at,
  healthOf,
  hear,
  mailsOf,
  type Open,
  openSequence,
  overWaits,
  places,
  sendTo,
  timeOf,
} from './sequence_mail/world.ts';

const hour = 60 * minute;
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
    sql`update sequences set state = 'finished', finished_at = app.now()
      where state in ('running', 'paused', 'paused_itself')`,
  );
  app.clock.set(start);
});

const sequenceRow = (open: Open) => find(app, 'sequences', open.id);
const enrollment = (id: string) => find(app, 'sequence_enrollments', id);
const approval = (open: Open) => find(app, 'approvals', open.approval_id);
/** Sends the first mail to the first person at their time. */
async function firstSent(open: Open) {
  const [first] = await places(app, open);
  const id = String(first?.id);
  await at(app, open, await timeOf(app, id));
  expect(await sendTo(app, worker, open, id)).toMatchObject([{ outcome: 'done' }]);
  expect(gmail.sending.sent).toHaveLength(1);
  return id;
}
const snapshot = async (open: Open, id: string) => ({
  sequence: await sequenceRow(open),
  person: await enrollment(id),
  mails: await mailsOf(app, id),
  approval: await approval(open),
  health: await healthOf(app, open),
  sent: gmail.sending.sent.length,
  lines: await query(app, sql`select id from lead_events where sequence_id = ${open.id} order by id`),
  events: (await app.events()).length,
});

describe('a mail that is due', () => {
  test('leaves by the sweep, from the start that a person approved, and only once', async () => {
    const open = await openSequence(app, gmail);
    const [first, second] = await places(app, open);
    if (first === undefined || second === undefined) throw new Error('It has two people');
    await at(app, open, first.next_send_at);
    const ends = await worker.tick();
    expect(ends.filter(({ kind }) => kind === 'send.sequence_message')).toMatchObject([{ outcome: 'done' }]);

    const [mail, ...more] = gmail.sending.sent;
    expect(more).toEqual([]);
    const [one, two] = await mailsOf(app, first.id);
    const person = await find(app, 'lead_people', String(first.lead_person_id));
    expect(mail).toMatchObject({ to: person.email, subject: one?.subject });
    expect(mail?.headers.From).toBe(`"Dana Lee" <${open.address}>`);
    expect(mail?.headers).not.toHaveProperty('In-Reply-To');
    expect(mail?.text.replaceAll('\r\n', '\n').trim()).toBe(String(one?.body).trim());
    expect(one).toMatchObject({ state: 'sent', gmail_message_id: mail?.id, sent_at: app.clock.now() });
    expect(one?.rfc_message_id).toBeTruthy();

    const after = await enrollment(first.id);
    expect(after).toMatchObject({ state: 'waiting', step_sent: 1, thread_id: expect.any(String) });
    expect((after.next_send_at as Date).getTime()).toBeGreaterThanOrEqual(
      app.clock.now().getTime() + 4 * day,
    );
    expect(two?.scheduled_at).toEqual(after.next_send_at);
    expect(await approval(open)).toMatchObject({ state: 'approved', sends_done: 1, sending_since: null });
    expect(await healthOf(app, open)).toEqual([{ day: '2027-01-12', sent: 1, planned: 2, cap: 5 }]);
    expect(await find(app, 'mailboxes', open.mailbox.id)).toMatchObject({
      ramp_started_at: app.clock.now(),
      ramp_week_started_at: app.clock.now(),
    });
    expect(
      await query(
        app,
        sql`select kind, happened_at from lead_events
        where sequence_id = ${open.id} and lead_id = ${String(first.lead_id)} and kind = 'message_sent'`,
      ),
    ).toEqual([{ kind: 'message_sent', happened_at: app.clock.now() }]);
    // Nothing else would look at who waits.
    const next = (await worker.queued('send.sequence_message')).find(({ key }) => key?.endsWith(first.id));
    expect(next).toMatchObject({ run_at: after.next_send_at, queue: `mailbox:${open.mailbox.id}` });

    const before = await snapshot(open, first.id);
    expect(await sendTo(app, worker, open, first.id)).toMatchObject([{ outcome: 'waits' }]);
    expect(await snapshot(open, first.id)).toEqual(before);
    expect(await enrollment(second.id)).toMatchObject({ state: 'scheduled' });
  });

  test('goes on in the same thread as a reply, and the sequence finishes after the last answer could come', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const id = await firstSent(open);
    const [first] = gmail.sending.sent;
    await at(app, open, await timeOf(app, id));
    const later = await timeOf(app, id);
    await at(app, open, later);
    expect(await sendTo(app, worker, open, id)).toMatchObject([{ outcome: 'done' }]);
    const [, second] = gmail.sending.sent;
    const [one, two] = await mailsOf(app, id);
    expect(second).toMatchObject({ threadId: first?.threadId, subject: `Re: ${first?.subject}` });
    expect(second?.headers['In-Reply-To']).toBe(one?.rfc_message_id);
    expect(second?.headers.References).toBe(one?.rfc_message_id);
    expect(two).toMatchObject({ state: 'sent' });
    expect(await enrollment(id)).toMatchObject({
      state: 'waiting',
      step_sent: 2,
      next_send_at: new Date(Number(gmail.state.mails.at(-1)?.at) + 14 * day),
    });
    expect(await approval(open)).toMatchObject({ state: 'used', sends_done: 2 });
    expect(await sequenceRow(open)).toMatchObject({ state: 'running' });

    // Its last day comes before the 14 days are over, and who had every mail is done.
    const { not_after } = await sequenceRow(open);
    await at(app, open, not_after as Date);
    await worker.work();
    expect(await enrollment(id)).toMatchObject({ state: 'done', next_send_at: null });
    expect(await sequenceRow(open)).toMatchObject({ state: 'finished', finished_at: app.clock.now() });
    expect((await eventsOf(app, open.id)).filter((name) => name === 'sequence.finished')).toHaveLength(1);
    expect(gmail.sending.sent).toHaveLength(2);
  });

  test('is done when 14 days passed without an answer', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const id = await firstSent(open);
    await at(app, open, await timeOf(app, id));
    await sendTo(app, worker, open, id);
    await query(
      app,
      sql`update sequences set not_after = ${new Date('2027-04-01T00:00:00Z')} where id = ${open.id}`,
    );
    await at(app, open, await timeOf(app, id));
    await sendTo(app, worker, open, id);
    expect(await enrollment(id)).toMatchObject({ state: 'done' });
    expect(await sequenceRow(open)).toMatchObject({ state: 'finished' });
  });
});

describe('what keeps it back at the moment of the send', () => {
  test('an answer that is read right before the next step', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const id = await firstSent(open);
    await at(app, open, await timeOf(app, id));
    const [first] = gmail.sending.sent;
    gmail.put({ threadId: String(first?.threadId), from: `Mia <${first?.to}>`, text: 'Yes, tell me more.' });
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toHaveLength(1);
    expect(await enrollment(id)).toMatchObject({ state: 'replied' });
    expect((await mailsOf(app, id)).map(({ state }) => state)).toEqual(['sent', 'cancelled']);
    expect(await sequenceRow(open)).toMatchObject({ state: 'finished' });
    // Nothing more leaves under what was approved, although its last date has not come (19 section 9 step 14).
    expect(await approval(open)).toMatchObject({ state: 'used', sends_done: 1, sends_total: 2 });
    expect((await eventsOf(app, open.approval_id)).filter((name) => name === 'approval.used')).toHaveLength(
      1,
    );
  });

  test('the do-not-contact list, with everything after it', async () => {
    const open = await openSequence(app, gmail);
    const [first, second] = await places(app, open);
    const id = String(first?.id);
    const person = await find(app, 'lead_people', String(first?.lead_person_id));
    await app.build.row('suppression', {
      org_id,
      kind: 'address',
      value: String(person.email),
      source: 'person',
    });
    await at(app, open, await timeOf(app, id));
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toEqual([]);
    expect(await enrollment(id)).toMatchObject({ state: 'stopped', stopped_reason: 'suppressed' });
    expect((await mailsOf(app, id)).map(({ state }) => state)).toEqual(['skipped', 'cancelled']);
    expect(await enrollment(String(second?.id))).toMatchObject({ state: 'scheduled' });
    expect(await approval(open)).toMatchObject({ state: 'approved', sending_since: null });
  });

  test('a text that is not the approved one, as an alarm', async () => {
    const open = await openSequence(app, gmail);
    const [first] = await places(app, open);
    const id = String(first?.id);
    await query(
      app,
      sql`update sequence_messages set body = 'Another text' where enrollment_id = ${id} and position = 1`,
    );
    await at(app, open, await timeOf(app, id));
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toEqual([]);
    expect((await mailsOf(app, id))[0]).toMatchObject({
      state: 'skipped',
      state_reason: expect.stringContaining('not what was approved'),
    });
    expect(await enrollment(id)).toMatchObject({ state: 'stopped' });
    expect(await approval(open)).toMatchObject({ state: 'void' });
    expect(await sequenceRow(open)).toMatchObject({ state: 'paused_itself' });
    expect(
      await query(
        app,
        sql`select kind from security_events where record_id = ${open.approval_id} and kind = 'approval_hash_mismatch'`,
      ),
    ).toHaveLength(1);
  });

  test('a sequence that a person paused, and a person who is held', async () => {
    const open = await openSequence(app, gmail);
    const [first] = await places(app, open);
    const id = String(first?.id);
    await app.as.member.ok('outreach.sequence_pause', { sequence_id: open.id });
    await at(app, open, await timeOf(app, id));
    const before = await snapshot(open, id);
    expect(await sendTo(app, worker, open, id)).toMatchObject([{ outcome: 'done' }]);
    expect(await snapshot(open, id)).toEqual(before);
    await query(
      app,
      sql`update sequences set state = 'running', paused_at = null, paused_by = null where id = ${open.id}`,
    );
    await query(
      app,
      sql`update sequence_enrollments set state = 'held', held_reason = 'out_of_office',
      held_until = ${new Date('2027-01-20T00:00:00Z')} where id = ${id}`,
    );
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toEqual([]);
    expect(await enrollment(id)).toMatchObject({ state: 'held' });
  });

  test('the organization’s own pause of what leaves, and it goes on afterwards', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const [first] = await places(app, open);
    const id = String(first?.id);
    await app.as.owner.ok('org.outbound_pause', {} as never);
    await at(app, open, await timeOf(app, id));
    expect(await sendTo(app, worker, open, id)).toMatchObject([{ outcome: 'waits' }]);
    expect(gmail.sending.sent).toEqual([]);
    await app.as.owner.ok('org.outbound_resume', {} as never);
    await at(app, open, new Date(app.clock.now().getTime() + 2 * minute));
    expect(await sendTo(app, worker, open, id)).toMatchObject([{ outcome: 'done' }]);
    expect(gmail.sending.sent).toHaveLength(1);
  });

  test('a mailbox that stopped or that nobody read for hours', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const [first] = await places(app, open);
    const id = String(first?.id);
    await at(app, open, await timeOf(app, id));
    await query(
      app,
      sql`update mailboxes set last_synced_at = ${new Date(app.clock.now().getTime() - 25 * hour)}
      where id = ${open.mailbox.id}`,
    );
    expect((await sendTo(app, worker, open, id))[0]).toMatchObject({ outcome: 'waits' });
    expect(gmail.sending.sent).toEqual([]);
    // It was read meanwhile, by the job that this one queued.
    expect(await find(app, 'mailboxes', open.mailbox.id)).toMatchObject({ last_synced_at: app.clock.now() });
    expect(await timeOf(app, id)).toEqual(new Date(app.clock.now().getTime() + 10 * minute));
    await query(app, sql`update mailboxes set state = 'paused' where id = ${open.mailbox.id}`);
    await at(app, open, await timeOf(app, id));
    expect(await sendTo(app, worker, open, id)).toMatchObject([{ outcome: 'waits' }]);
    expect(gmail.sending.sent).toEqual([]);
  });
});

describe('the pace', () => {
  test('keeps uneven minutes between two mails of a mailbox', async () => {
    const open = await openSequence(app, gmail);
    const id = await firstSent(open);
    const other = String((await places(app, open)).find((one) => one.id !== id)?.id);
    const now = app.clock.now().getTime();
    await query(
      app,
      sql`update sequence_enrollments set next_send_at = ${app.clock.now()} where id = ${other}`,
    );
    expect(await sendTo(app, worker, open, other)).toMatchObject([{ outcome: 'waits' }]);
    const moved = (await timeOf(app, other)).getTime() - now;
    expect(moved).toBeGreaterThanOrEqual(3 * minute);
    expect(moved).toBeLessThanOrEqual(8 * minute);
    expect((await mailsOf(app, other))[0]?.scheduled_at).toEqual(await timeOf(app, other));
    await at(app, open, await timeOf(app, other));
    await sendTo(app, worker, open, other);
    expect(gmail.sending.sent).toHaveLength(2);
  });

  test('moves what does not fit under the cap to the next sending day', async () => {
    const open = await openSequence(app, gmail, { mailbox: { cap_today: 5 } });
    const id = await firstSent(open);
    const other = String((await places(app, open)).find((one) => one.id !== id)?.id);
    await query(app, sql`update mailboxes set cap_today = 1 where id = ${open.mailbox.id}`);
    await query(
      app,
      sql`update sequence_enrollments set next_send_at = ${app.clock.now()} where id = ${other}`,
    );
    await at(app, open, new Date(app.clock.now().getTime() + 20 * minute));
    await sendTo(app, worker, open, other);
    expect(gmail.sending.sent).toHaveLength(1);
    const next = await timeOf(app, other);
    expect(next.toISOString().slice(0, 13)).toBe('2027-01-13T07');
  });

  test('counts the new people of a day for each sequence', async () => {
    const open = await openSequence(app, gmail);
    const id = await firstSent(open);
    const other = String((await places(app, open)).find((one) => one.id !== id)?.id);
    await query(app, sql`update sequences set cap_per_day = 1 where id = ${open.id}`);
    await query(
      app,
      sql`update sequence_enrollments set next_send_at = ${app.clock.now()} where id = ${other}`,
    );
    await at(app, open, new Date(app.clock.now().getTime() + 20 * minute));
    await sendTo(app, worker, open, other);
    expect(gmail.sending.sent).toHaveLength(1);
    expect((await timeOf(app, other)).toISOString().slice(0, 10)).toBe('2027-01-13');
  });

  test('lets a follow-up go before a new person', async () => {
    const open = await openSequence(app, gmail);
    const id = await firstSent(open);
    const other = String((await places(app, open)).find((one) => one.id !== id)?.id);
    const due = await timeOf(app, id);
    await query(app, sql`update sequence_enrollments set next_send_at = ${due} where id = ${other}`);
    await query(app, sql`update sequence_enrollments set state = 'scheduled' where id = ${id}`);
    await at(app, open, due);
    // The follow-up is in the queue too, since the send before it queued it.
    await sendTo(app, worker, open, other);
    expect(gmail.sending.sent.map(({ subject }) => /^Re: /.test(subject))).toEqual([false, true]);
    expect(await enrollment(other)).toMatchObject({ state: 'scheduled', step_sent: 0 });
    expect((await timeOf(app, other)).getTime()).toBeGreaterThan(due.getTime());
  });

  test('what a paused campaign holds takes nothing of the cap from the rest', async () => {
    const open = await openSequence(app, gmail);
    const id = await firstSent(open);
    const product_id = open.product.id;
    const other = String((await places(app, open)).find((one) => one.id !== id)?.id);
    const due = await timeOf(app, id);
    const audience = await buildAudience(app.build, { org_id, product_id });
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id,
      audience_id: audience.id,
      state: 'active',
    });
    // The follow-up is of a sequence of its own, whose campaign is paused.
    const [held] = await query<{ id: string }>(
      app,
      sql`insert into sequences (org_id, product_id, campaign_id, mailbox_id, name, state, lead_kind, cap_per_day, not_after,
          approval_id, payload_hash, started_at)
        select org_id, product_id, ${campaign.id}, mailbox_id, 'Held', state, lead_kind, cap_per_day, not_after,
          approval_id, payload_hash, started_at from sequences where id = ${open.id} returning id`,
    );
    await query(app, sql`update sequence_enrollments set sequence_id = ${held?.id} where id = ${id}`);
    await query(app, sql`update mailboxes set cap_today = 1 where id = ${open.mailbox.id}`);
    await query(app, sql`update sequence_enrollments set next_send_at = ${due} where id = ${other}`);
    await at(app, open, due);
    await sendTo(app, worker, open, other);
    // While it runs, the follow-up of today has the one place.
    expect(gmail.sending.sent.filter(({ subject }) => !/^Re: /.test(subject))).toHaveLength(1);
    await query(app, sql`update campaigns set state = 'paused' where id = ${campaign.id}`);
    await query(
      app,
      sql`update sequence_enrollments set state = 'scheduled', next_send_at = ${due} where id = ${id}`,
    );
    await at(app, open, await timeOf(app, other));
    await sendTo(app, worker, open, other);
    expect(await enrollment(other)).toMatchObject({ state: 'waiting', step_sent: 1 });
  });

  test('stays inside the hours of the reader', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const [first] = await places(app, open);
    const id = String(first?.id);
    await query(
      app,
      sql`update lead_people set timezone = 'America/New_York' where id = ${String(first?.lead_person_id)}`,
    );
    await query(app, sql`update sequence_enrollments set next_send_at = ${start} where id = ${id}`);
    await at(app, open, start);
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toEqual([]);
    // 08:00 in New York.
    expect((await timeOf(app, id)).toISOString().slice(0, 14)).toBe('2027-01-12T13:');
    await at(app, open, await timeOf(app, id));
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toHaveLength(1);
  });

  test('drops what no longer fits before the last day, and says so', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const [first] = await places(app, open);
    const id = String(first?.id);
    const evening = new Date('2027-01-12T14:00:00Z');
    await query(
      app,
      sql`update sequences set not_after = ${new Date('2027-01-12T20:00:00Z')} where id = ${open.id}`,
    );
    await query(app, sql`update sequence_enrollments set next_send_at = ${evening} where id = ${id}`);
    await at(app, open, evening);
    await sendTo(app, worker, open, id);
    expect(await enrollment(id)).toMatchObject({ state: 'stopped', stopped_reason: 'not_after' });
    expect((await mailsOf(app, id)).map(({ state, state_reason }) => [state, state_reason])).toEqual([
      ['cancelled', 'The last day of the sequence came first'],
      ['cancelled', 'The last day of the sequence came first'],
    ]);
    expect(await sequenceRow(open)).toMatchObject({ state: 'finished' });
  });

  test('ends everybody when the last day passed', async () => {
    const open = await openSequence(app, gmail);
    const [first, second] = await places(app, open);
    const last = new Date('2027-01-13T09:00:00Z');
    await query(app, sql`update sequences set not_after = ${last} where id = ${open.id}`);
    await query(
      app,
      sql`update sequence_messages set state = 'retrying', next_try_at = ${last}
      where enrollment_id = ${String(second?.id)} and position = 1`,
    );
    await at(app, open, last);
    await sendTo(app, worker, open, String(first?.id));
    for (const one of await places(app, open)) {
      expect(one).toMatchObject({ state: 'stopped', stopped_reason: 'not_after' });
    }
    expect((await mailsOf(app, String(second?.id))).map(({ state }) => state)).toEqual([
      'skipped',
      'cancelled',
    ]);
    expect(await sequenceRow(open)).toMatchObject({ state: 'finished' });
    expect(gmail.sending.sent).toEqual([]);
  });
});

describe('what Gmail answers', () => {
  const one = async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const [first] = await places(app, open);
    const id = String(first?.id);
    await at(app, open, await timeOf(app, id));
    return { open, id };
  };

  test('a mail whose answer was lost is looked up and not sent again', async () => {
    const { open, id } = await one();
    gmail.sending.trouble = 'cut';
    await sendTo(app, worker, open, id);
    expect((await mailsOf(app, id))[0]).toMatchObject({ state: 'retrying', attempts: 1 });
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toHaveLength(1);
    expect((await mailsOf(app, id))[0]).toMatchObject({
      state: 'sent',
      gmail_message_id: gmail.sending.sent[0]?.id,
      state_reason: null,
    });
    expect(await healthOf(app, open)).toMatchObject([{ sent: 1 }]);
    expect(await approval(open)).toMatchObject({ sends_done: 1, sending_since: null });
  });

  test('a mail that left while its person was stopped is written down, and nothing follows', async () => {
    const { open, id } = await one();
    gmail.sending.trouble = 'cut';
    await sendTo(app, worker, open, id);
    const { lead_person_id } = await enrollment(id);
    await app.as.member.ok('outreach.sequence_remove', {
      sequence_id: open.id,
      person_id: String(lead_person_id),
    });
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toHaveLength(1);
    expect(await enrollment(id)).toMatchObject({ state: 'stopped', step_sent: 1 });
    expect(await healthOf(app, open)).toMatchObject([{ sent: 1 }]);
  });

  test('a refusal that passes is tried three times more, each time later, and then skipped', async () => {
    const { open, id } = await one();
    gmail.sending.trouble = () => refusal(503, 'backendError');
    const waits: number[] = [];
    for (let turn = 0; turn < 4; turn += 1) {
      const from = app.clock.now().getTime();
      await sendTo(app, worker, open, id);
      const [mail] = await mailsOf(app, id);
      expect(mail).toMatchObject({ state: 'retrying', attempts: turn + 1 });
      expect(await enrollment(id)).toMatchObject({ state: 'scheduled' });
      const next = mail?.next_try_at as Date;
      waits.push(next.getTime() - from);
      await at(app, open, next);
    }
    expect(waits[0]).toBeGreaterThanOrEqual(hour);
    expect(waits[1]).toBeGreaterThanOrEqual(8 * hour);
    expect(waits[2]).toBeGreaterThanOrEqual(24 * hour);
    gmail.sending.trouble = null;
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toEqual([]);
    expect((await mailsOf(app, id)).map(({ state }) => state)).toEqual(['skipped', 'cancelled']);
    const person = await enrollment(id);
    expect(person).toMatchObject({ state: 'stopped', stopped_reason: 'bounce' });
    expect(await find(app, 'lead_people', String(person.lead_person_id))).toMatchObject({
      email_check: 'risky',
    });
    expect(await sequenceRow(open)).toMatchObject({ state: 'finished' });
  });

  test('its own limit pauses the mailbox for a day', async () => {
    const { open, id } = await one();
    gmail.sending.trouble = () => refusal(429, 'User-rate limit exceeded: mail sending quota');
    await sendTo(app, worker, open, id);
    const mailbox = await find(app, 'mailboxes', open.mailbox.id);
    expect(mailbox).toMatchObject({
      state: 'paused_itself',
      resume_not_before: new Date(app.clock.now().getTime() + 24 * hour),
    });
    const [mail] = await mailsOf(app, id);
    expect((mailbox.pause_history as Row[]).at(-1)).toMatchObject({
      signal: 'provider_limit',
      message_ids: [mail?.id],
      people_held: 1,
    });
    expect(mail).toMatchObject({ state: 'planned' });
    expect(await enrollment(id)).toMatchObject({ state: 'held', held_reason: 'mailbox_stopped' });
    expect(await sequenceRow(open)).toMatchObject({ state: 'paused_itself' });
    expect(await eventsOf(app, open.mailbox.id)).toContain('mailbox.paused_itself');
    expect(
      await app.as.owner.refused('outreach.mailbox_resume', { mailbox_id: open.mailbox.id }),
    ).toMatchObject({
      reason: 'limit',
    });
  });

  test('a rule of the account pauses the mailbox and names the mail', async () => {
    const { open, id } = await one();
    gmail.sending.trouble = () => refusal(403, 'domainPolicy');
    await sendTo(app, worker, open, id);
    const [mail] = await mailsOf(app, id);
    const mailbox = await find(app, 'mailboxes', open.mailbox.id);
    expect(mailbox).toMatchObject({ state: 'paused_itself', resume_not_before: null });
    expect((mailbox.pause_history as Row[]).at(-1)).toMatchObject({
      signal: 'policy_block',
      message_ids: [mail?.id],
    });
    expect(mail).toMatchObject({ state: 'planned' });
  });

  test('a rate limit waits without a try, at the time that Gmail names', async () => {
    const { open, id } = await one();
    gmail.sending.trouble = () => refusal(429, 'rateLimitExceeded');
    expect(await sendTo(app, worker, open, id)).toMatchObject([{ outcome: 'waits' }]);
    expect((await mailsOf(app, id))[0]).toMatchObject({ state: 'planned', attempts: 0 });
    expect((await timeOf(app, id)).getTime()).toBeGreaterThan(app.clock.now().getTime());
    expect(await approval(open)).toMatchObject({ sending_since: null });
  });

  test('a refused credential loses the mailbox, and everybody keeps their place', async () => {
    const { open, id } = await one();
    gmail.sending.trouble = () => refusal(401, 'authError');
    await sendTo(app, worker, open, id);
    await at(app, open, await timeOf(app, id));
    gmail.state.trouble = () => refusal(401, 'authError');
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toEqual([]);
    expect(await find(app, 'mailboxes', open.mailbox.id)).toMatchObject({ state: 'reconnect_needed' });
    expect(await enrollment(id)).toMatchObject({ state: 'held', held_reason: 'mailbox_stopped' });
    expect((await mailsOf(app, id))[0]).toMatchObject({ state: 'planned' });
  });

  test('an address that Gmail does not take ends the person, and a task tells somebody', async () => {
    const { open, id } = await one();
    gmail.sending.trouble = () => refusal(400, 'invalidArgument');
    await sendTo(app, worker, open, id);
    expect((await mailsOf(app, id))[0]).toMatchObject({ state: 'skipped' });
    expect(await enrollment(id)).toMatchObject({ state: 'stopped' });
    expect(
      await query(
        app,
        sql`select kind from tasks where product_id = ${open.product.id} and kind = 'outreach.unsorted'`,
      ),
    ).toHaveLength(1);
  });

  test('an answer without its form fails, and after the last try the mail moves a day with the reason', async () => {
    const { open, id } = await one();
    // Every try falls into the hours of that morning.
    await at(app, open, new Date('2027-01-13T07:15:00Z'));
    gmail.sending.trouble = () => Response.json({ nothing: true });
    let last = await sendTo(app, worker, open, id);
    for (let turn = 0; last[0]?.outcome === 'tried_again' && turn < 10; turn += 1) {
      app.clock.set(last[0].next as Date);
      last = await sendTo(app, worker, open, id);
    }
    expect(last).toMatchObject([{ outcome: 'failed' }]);
    const [mail] = await mailsOf(app, id);
    expect(mail).toMatchObject({ state: 'planned', state_reason: expect.any(String) });
    expect((await timeOf(app, id)).getTime()).toBeGreaterThan(app.clock.now().getTime() + 20 * hour);
  });
});

describe('a mail whose try was cut', () => {
  /** The first mail is at Gmail, and nobody heard the answer. */
  const cut = async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const id = String((await places(app, open))[0]?.id);
    await at(app, open, await timeOf(app, id));
    gmail.sending.trouble = 'cut';
    await sendTo(app, worker, open, id);
    expect((await mailsOf(app, id))[0]).toMatchObject({ state: 'retrying', attempts: 1 });
    return { open, id };
  };
  /** A person writes another text, and it is approved. */
  const release = async (open: Open) => {
    const steps = await query<{ position: number; subject: string | null; body: string; wait_days: number }>(
      app,
      sql`select position, subject, body, wait_days from sequence_steps where sequence_id = ${open.id} order by position`,
    );
    await app.as.member.ok('outreach.sequence_update', {
      sequence_id: open.id,
      steps: steps.map((step) => ({ ...step, body: `${step.body}\n\nThis line is new.` })),
    });
    expect(await sequenceRow(open)).toMatchObject({ state: 'draft', approval_id: null });
    const asked = await app.as.member.call('outreach.sequence_start', { sequence_id: open.id });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    await app.approve(asked.approval.id);
    expect(await app.runApproved(asked.approval.id)).toMatchObject({ status: 'ok' });
    return asked.approval.id;
  };

  test('is not sent again under the approval of another text', async () => {
    const { open, id } = await cut();
    const [had] = gmail.sending.sent;
    const second = await release(open);
    expect((await mailsOf(app, id))[0]).toMatchObject({ state: 'retrying' });
    await at(app, open, await timeOf(app, id));
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toHaveLength(1);
    const [first] = await mailsOf(app, id);
    expect(first).toMatchObject({ state: 'sent', gmail_message_id: had?.id });
    // The row says what they have, and not what a later draft made of it.
    expect(String(first?.body).trim()).toBe(had?.text.replaceAll('\r\n', '\n').trim());
    expect(await enrollment(id)).toMatchObject({ state: 'waiting', step_sent: 1 });
    expect(await healthOf(app, open)).toMatchObject([{ sent: 1 }]);
    // The next step goes on in that thread, with the text that was approved last.
    await at(app, open, await timeOf(app, id));
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toHaveLength(2);
    expect(gmail.sending.sent[1]).toMatchObject({ threadId: had?.threadId, subject: `Re: ${had?.subject}` });
    expect(gmail.sending.sent[1]?.text).toContain('This line is new.');
    expect(await find(app, 'approvals', second)).toMatchObject({ state: 'approved', sending_since: null });
  });

  test('that did not leave goes out once with the new text', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const id = String((await places(app, open))[0]?.id);
    await at(app, open, await timeOf(app, id));
    gmail.sending.trouble = () => new TypeError('fetch failed');
    await sendTo(app, worker, open, id);
    gmail.sending.trouble = null;
    expect((await mailsOf(app, id))[0]).toMatchObject({ state: 'retrying' });
    await release(open);
    await at(app, open, await timeOf(app, id));
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toHaveLength(1);
    expect(gmail.sending.sent[0]?.text).toContain('This line is new.');
  });

  test('from a mailbox that is gone ends the person, because nobody can say whether they have it', async () => {
    const { open, id } = await cut();
    const other = await app.build.row('mailboxes', {
      ...(
        await query<Row>(
          app,
          sql`select org_id, owner_member_id, sender_name from mailboxes where id = ${open.mailbox.id}`,
        )
      )[0],
      address: `other-${open.address}`,
      domain: 'other.example',
      state: 'removed',
    } as never);
    // The write was begun under an approval whose mailbox was removed since.
    await query(
      app,
      sql`update approvals set payload = jsonb_set(payload, '{mailbox,id}', to_jsonb(${other.id}::text)) where id = ${open.approval_id}`,
    );
    await at(app, open, await timeOf(app, id));
    await sendTo(app, worker, open, id);
    expect(gmail.sending.sent).toHaveLength(1);
    expect((await mailsOf(app, id))[0]).toMatchObject({
      state: 'skipped',
      state_reason: expect.stringContaining('Nobody knows'),
    });
    expect(await enrollment(id)).toMatchObject({ state: 'stopped' });
  });
});

describe('a mail that is tried again while its person ends', () => {
  const searches = () => gmail.state.asked.length;
  const refused = async (people = 1) => {
    const open = await openSequence(app, gmail, { people });
    const [first] = await places(app, open);
    const id = String(first?.id);
    await at(app, open, await timeOf(app, id));
    gmail.sending.trouble = () => refusal(503, 'backendError');
    await sendTo(app, worker, open, id);
    gmail.sending.trouble = null;
    expect((await mailsOf(app, id)).map(({ state }) => state)).toEqual(['retrying', 'planned']);
    // Whoever else is in it keeps it running, and is written to another day.
    await query(
      app,
      sql`update sequence_enrollments set next_send_at = next_send_at + interval '3 days'
        where sequence_id = ${open.id} and id <> ${id}`,
    );
    return { open, id, person_id: String(first?.lead_person_id) };
  };
  /** The sweep of each minute, from the time of the next try on. */
  const minutes = async (open: Open, id: string, count: number) => {
    const [mail] = await mailsOf(app, id);
    await at(app, open, mail?.next_try_at as Date);
    const ran: unknown[] = [];
    for (let turn = 0; turn < count; turn += 1) {
      ran.push(
        ...(await overWaits(app, worker.tick())).filter(({ kind }) => kind === 'send.sequence_message'),
      );
      await at(app, open, new Date(app.clock.now().getTime() + minute));
    }
    return ran;
  };
  const ends: [string, (open: Open, id: string, person_id: string) => Promise<unknown>, string, string][] = [
    [
      'a removal',
      (open, _id, person_id) =>
        app.as.member.ok('outreach.sequence_remove', { sequence_id: open.id, person_id }),
      'stopped',
      'A person took them out of the sequence',
    ],
    [
      'an entry on the do-not-contact list',
      async (_open, _id, person_id) => {
        const { email } = await find(app, 'lead_people', person_id);
        return app.as.member.ok('suppression.add', {
          kind: 'address',
          value: String(email),
          reason: 'They asked',
        });
      },
      'stopped',
      'This person is on the do-not-contact list',
    ],
    [
      'a reply',
      (_open, id) =>
        query(
          app,
          sql`with one as (update sequence_enrollments set state = 'replied' where id = ${id} returning id)
            update sequence_messages set state = 'cancelled' where enrollment_id = ${id} and state = 'planned'`,
        ),
      'replied',
      'They replied',
    ],
  ];
  test.each(ends)('%s ends the mail, and the sweep asks for it no more', async (_name, end, state, why) => {
    const { open, id, person_id } = await refused(2);
    await end(open, id, person_id);
    expect(await enrollment(id)).toMatchObject({ state });
    expect(await minutes(open, id, 4)).toHaveLength(1);
    expect((await mailsOf(app, id)).map((mail) => [mail.state, mail.next_try_at])).toEqual([
      ['skipped', null],
      ['cancelled', null],
    ]);
    expect((await mailsOf(app, id))[0]).toMatchObject({ state_reason: why });
    expect(gmail.sending.sent).toEqual([]);
  });

  test('somebody who is away keeps the mail, and nobody asks for it each minute', async () => {
    const { open, id } = await refused();
    const back = new Date('2027-01-20T09:00:00Z');
    await query(
      app,
      sql`update sequence_enrollments set state = 'held', held_reason = 'out_of_office', held_until = ${back} where id = ${id}`,
    );
    const before = searches();
    expect(await minutes(open, id, 4)).toHaveLength(1);
    expect(searches() - before).toBeLessThanOrEqual(4 * 4);
    expect((await mailsOf(app, id))[0]).toMatchObject({ state: 'retrying', next_try_at: back });
    await at(app, open, back);
    await overWaits(app, worker.tick());
    expect(gmail.sending.sent).toHaveLength(1);
  });
});

describe('a mail that came back for now', () => {
  const full = { status: '4.2.2', said: '452 4.2.2 The mailbox is full' };
  /** The server of the last mail gives it back an hour later. */
  const comesBack = async (open: Open, given: Partial<Parameters<typeof deliveryReport>[1]> = {}) => {
    const mail = gmail.sending.sent.at(-1);
    await at(app, open, new Date(app.clock.now().getTime() + 5 * minute));
    gmail.put({
      threadId: String(mail?.threadId),
      answers: String(gmail.state.mails.find(({ id }) => id === mail?.id)?.headers['Message-ID']),
      ...deliveryReport(String(mail?.to), { ...full, ...given }),
    });
    await hear(app, worker, open);
  };
  /** What the sweep does at the time that stands on the person. */
  const goOn = async (open: Open, id: string) => {
    await at(app, open, await timeOf(app, id));
    await overWaits(app, worker.tick());
  };
  const personOf = async (id: string) =>
    find(app, 'lead_people', String((await enrollment(id)).lead_person_id));

  test('is sent again as the first mail that it is, and the next step waits from there', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const id = await firstSent(open);
    const step2 = await timeOf(app, id);
    await comesBack(open);
    const [planned] = await mailsOf(app, id);
    expect(planned).toMatchObject({ state: 'sent', next_try_at: await timeOf(app, id) });
    expect(Number(planned?.next_try_at)).toBeGreaterThanOrEqual(app.clock.now().getTime() + hour);
    expect(await timeOf(app, id)).not.toEqual(step2);
    await goOn(open, id);
    const [first, second, ...more] = gmail.sending.sent;
    expect(more).toEqual([]);
    expect(second).toMatchObject({ to: first?.to, subject: first?.subject, text: first?.text });
    expect(second?.headers).not.toHaveProperty('In-Reply-To');
    expect((await mailsOf(app, id))[0]).toMatchObject({
      state: 'sent',
      gmail_message_id: second?.id,
      sent_at: app.clock.now(),
      next_try_at: null,
    });
    expect((await timeOf(app, id)).getTime()).toBeGreaterThanOrEqual(app.clock.now().getTime() + 4 * day);
    // It was approved as one mail, and the approval still has the next step to send.
    expect(await approval(open)).toMatchObject({ state: 'approved', sends_done: 1 });
    expect((await healthOf(app, open)).reduce((sum, { sent }) => sum + Number(sent), 0)).toBe(2);
    await goOn(open, id);
    expect(gmail.sending.sent[2]).toMatchObject({
      threadId: second?.threadId,
      subject: `Re: ${first?.subject}`,
    });
    expect(await approval(open)).toMatchObject({ state: 'used', sends_done: 2 });
  });

  test('is tried three times, and then its person is stopped and the address is risky', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const id = await firstSent(open);
    for (let turn = 1; turn <= 3; turn += 1) {
      await comesBack(open);
      expect(await enrollment(id)).toMatchObject({ state: 'waiting' });
      await goOn(open, id);
      expect(gmail.sending.sent).toHaveLength(turn + 1);
    }
    await comesBack(open);
    expect(gmail.sending.sent).toHaveLength(4);
    expect(await enrollment(id)).toMatchObject({ state: 'stopped', stopped_reason: 'bounce' });
    const { email, email_check } = await personOf(id);
    expect(email_check).toBe('risky');
    expect(await query(app, sql`select id from suppression where value = ${String(email)}`)).toEqual([]);
    expect(await sequenceRow(open)).toMatchObject({ state: 'finished' });
    expect(await approval(open)).toMatchObject({ state: 'used', sends_done: 1 });
  });

  test('a later step is sent again in its thread, also after the last one closed the approval', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const id = await firstSent(open);
    const [one] = await mailsOf(app, id);
    await goOn(open, id);
    expect(await approval(open)).toMatchObject({ state: 'used' });
    await comesBack(open);
    await goOn(open, id);
    expect(gmail.sending.sent).toHaveLength(3);
    const [, second, third] = gmail.sending.sent;
    expect(third).toMatchObject({ threadId: second?.threadId, subject: second?.subject, text: second?.text });
    // It answers the mail that they have, and not the report about it.
    expect(third?.headers['In-Reply-To']).toBe(one?.rfc_message_id);
    expect(await enrollment(id)).toMatchObject({ state: 'waiting', step_sent: 2 });
  });

  test('a server that is still trying has given nothing back', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const id = await firstSent(open);
    const next = await timeOf(app, id);
    await comesBack(open, { action: 'delayed', status: '4.4.1' });
    await sendTo(app, worker, open, id);
    expect(await timeOf(app, id)).toEqual(next);
    expect((await mailsOf(app, id))[0]).toMatchObject({ state: 'sent', next_try_at: null });
  });

  test('one whose answer is lost when it is sent again leaves once', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const id = await firstSent(open);
    await comesBack(open);
    gmail.sending.trouble = 'cut';
    await goOn(open, id);
    expect(gmail.sending.sent).toHaveLength(2);
    expect((await mailsOf(app, id))[0]).toMatchObject({ state: 'sent', attempts: 1 });
    await goOn(open, id);
    expect(gmail.sending.sent).toHaveLength(2);
    expect((await mailsOf(app, id))[0]).toMatchObject({
      gmail_message_id: gmail.sending.sent[1]?.id,
      attempts: 0,
      next_try_at: null,
    });
    expect((await healthOf(app, open)).reduce((sum, { sent }) => sum + Number(sent), 0)).toBe(2);
  });

  test('Gmail that takes it no more ends it after three tries', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const id = await firstSent(open);
    await comesBack(open);
    gmail.sending.trouble = () => refusal(503, 'backendError');
    for (let turn = 0; turn < 5; turn += 1) {
      if ((await enrollment(id)).state === 'waiting') await goOn(open, id);
    }
    expect(gmail.sending.sent).toHaveLength(1);
    expect(await enrollment(id)).toMatchObject({ state: 'stopped', stopped_reason: 'bounce' });
    expect(await personOf(id)).toMatchObject({ email_check: 'risky' });
  });

  test('a pause of its product holds it, and the list ends it', async () => {
    const open = await openSequence(app, gmail, { people: 1 });
    const id = await firstSent(open);
    await comesBack(open);
    const paused = (is: boolean) =>
      query(
        app,
        sql`update products set paused = ${is}, paused_at = app.now() where id = ${open.product.id}`,
      );
    await paused(true);
    await goOn(open, id);
    expect(gmail.sending.sent).toHaveLength(1);
    expect((await timeOf(app, id)).getTime()).toBeGreaterThan(app.clock.now().getTime());
    await paused(false);
    await app.build.row('suppression', {
      org_id,
      kind: 'address',
      value: String((await personOf(id)).email),
      source: 'person',
    });
    await goOn(open, id);
    expect(gmail.sending.sent).toHaveLength(1);
    expect(await enrollment(id)).toMatchObject({ state: 'stopped', stopped_reason: 'suppressed' });
  });
});
