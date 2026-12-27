/** `mail.sync` and `mail.full_check` over the real adapter of Gmail: chapter 14 sections 4 and 8, chapter 21 section 11. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildSequenceEnrollment } from '@superseo/testing/builders/outreach';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { mailVenue } from '../../api/test/routes/main/outreach/world.ts';
import { answerDraft, reply } from '../../api/test/routes/main/thread/world.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';
import { createGmail, deliveryReport, type FakeGmail, json, refusal } from './mailbox_reading/gmail.ts';
import {
  answers,
  eventsOf,
  find,
  messagesOf,
  minute,
  openWorld,
  org_id,
  overWaits,
  query,
  type Row,
  setGoogleApp,
  sync,
  type World,
  writtenTo,
} from './mailbox_reading/world.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let app: TestApp;
let worker: TestWorker;
let gmail: FakeGmail;
let world: World;

beforeAll(async () => {
  app = await createTestApp({ outside: (input, init) => gmail.reach(input, init) });
  gmail = createGmail(app.clock);
  worker = await createTestWorker(app);
  await setGoogleApp(app);
});
afterAll(async () => {
  await worker?.close();
  await app?.close();
});
beforeEach(async () => {
  await worker.pool.query('delete from graphile_worker._private_jobs');
  app.fakes.providers.anthropic.reset();
  world = await openWorld(app, gmail);
});

const box = () => find(app, 'mailboxes', world.mailbox.id);
const done = [{ outcome: 'done' }];
const sorterRuns = () =>
  query(app, sql<Row>`select * from runs where agent_type = 'sorter' and product_id = ${world.product.id}`);
const listed = (email: string) =>
  query(app, sql<Row>`select * from suppression where org_id = ${org_id} and value = ${email}`);
const health = () =>
  query(app, sql<Row>`select * from mail_health where mailbox_id = ${world.mailbox.id} order by day`);
const filesOf = (ids: readonly unknown[]) =>
  query(app, sql<Row>`select id, kind, state from files where id = any(${ids})`);
/** Everything a second run could change. */
const snapshot = async (threadId: string, leadId: string) => ({
  messages: await messagesOf(app, threadId),
  thread: await find(app, 'mail_threads', threadId),
  lead: await find(app, 'leads', leadId),
  places: await query(app, sql`select * from sequence_enrollments where lead_id = ${leadId} order by id`),
  lines: await query(app, sql`select * from lead_events where lead_id = ${leadId} order by id`),
  events: (await app.events()).length,
  // The cap is noted by the first run after a row began.
  health: await query(
    app,
    sql`select id, day, sent, automatic_replies, updated_at = created_at from mail_health where mailbox_id = ${world.mailbox.id} order by day`,
  ),
  runs: (await sorterRuns()).map(({ id }) => id),
});

describe('what somebody wrote', () => {
  test('is stored, stops them and their colleague, and goes to the Sorter', async () => {
    const to = await writtenTo(app, gmail, world, { colleague: true });
    const colleague = await buildSequenceEnrollment(app.build, {
      org_id,
      sequence_id: world.of.id,
      lead_id: to.lead.id,
      lead_person_id: String(to.colleague?.id),
      state: 'scheduled',
    });
    app.clock.advance(minute);
    const mail = answers(gmail, to, { text: 'Could you send the details of the second one?' });
    expect(await sync(worker, world)).toMatchObject(done);

    const [sent, got, ...more] = await messagesOf(app, to.thread.id);
    expect(more).toEqual([]);
    expect(sent?.direction).toBe('outbound');
    expect(got).toMatchObject({
      gmail_message_id: mail.id,
      direction: 'inbound',
      from_address: to.email,
      happened_at: mail.at,
      headers: { 'message-id': `<${mail.id}@mail.example>`, 'in-reply-to': to.mail_id },
    });
    expect(await filesOf([got?.body_file_id])).toHaveLength(1);
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({
      state: 'replied',
      next_send_at: null,
    });
    expect(await find(app, 'sequence_enrollments', colleague.id)).toMatchObject({
      state: 'stopped',
      stopped_reason: 'colleague_replied',
    });
    const planned = await query(
      app,
      sql<Row>`select state from sequence_messages where enrollment_id = ${to.enrollment.id} and state = 'planned'`,
    );
    expect(planned).toEqual([]);
    expect(await find(app, 'mail_threads', to.thread.id)).toMatchObject({ last_message_at: mail.at });
    expect(await sorterRuns()).toMatchObject([
      { trigger: 'rule', trigger_detail: { key: `mail.sync:sort:${got?.id}`, kind: 'job' } },
    ]);
    expect(await box()).toMatchObject({ sync_history_id: gmail.point(), last_synced_at: app.clock.now() });
  });

  test('gets its kind from the Sorter, and the thread asks for an answer', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(gmail, to, { text: 'Could you send the details of the second one?' });
    app.fakes.providers.anthropic.script('sorter.classify', {
      output: {
        kind: 'interested',
        detail: 'asks_question',
        between: [],
        confidence: 0.95,
        words: {
          quote: 'send the details of the second one',
          from: 'reply',
          source: `thread:${to.thread.id}`,
          read_at: app.clock.now().toISOString(),
        },
        return_date: null,
        later_date: null,
        named_colleague: null,
        is_complaint: false,
        is_hostile: false,
      },
    });
    await sync(worker, world);
    const [run] = await sorterRuns();
    expect(run).toMatchObject({ state: 'done' });
    expect((await messagesOf(app, to.thread.id)).at(-1)).toMatchObject({
      reply_kind: 'interested',
      sorted_by: 'model',
      sorted_run_id: run?.id,
    });
    expect(await find(app, 'mail_threads', to.thread.id)).toMatchObject({ state: 'needs_answer' });
    expect(await find(app, 'leads', to.lead.id)).toMatchObject({ stage: 'replied' });
    expect(await eventsOf(app, to.thread.id)).toContain('thread.reply_sorted');
  });

  test('is read once: a second run, and one from an old point, change nothing', async () => {
    const to = await writtenTo(app, gmail, world);
    const { sync_history_id } = await box();
    app.clock.advance(minute);
    answers(gmail, to);
    await sync(worker, world);
    const before = await snapshot(to.thread.id, to.lead.id);
    await sync(worker, world);
    expect(await snapshot(to.thread.id, to.lead.id)).toEqual(before);
    // The run was cut after the mails and before the point.
    await query(
      app,
      sql`update mailboxes set sync_history_id = ${String(sync_history_id)} where id = ${world.mailbox.id}`,
    );
    await sync(worker, world);
    expect(await snapshot(to.thread.id, to.lead.id)).toEqual(before);
    expect((await box()).sync_history_id).toBe(gmail.point());
  });

  test.each(['handled', 'closed'])('opens a thread that is %s again', async (state) => {
    const to = await writtenTo(app, gmail, world, {
      thread: { state, ...(state === 'closed' ? { closed_at: app.clock.now() } : {}) },
    });
    app.clock.advance(minute);
    answers(gmail, to);
    await sync(worker, world);
    expect(await find(app, 'mail_threads', to.thread.id)).toMatchObject({ state: 'needs_reading' });
    expect(await eventsOf(app, to.thread.id)).toContain('thread.reopened');
  });

  describe('while an answer waits', () => {
    let venue: string | undefined;
    async function waiting() {
      const to = await writtenTo(app, gmail, world, {
        thread: { state: 'needs_answer', reply_kind: 'interested' },
      });
      await reply(app, to, 'What is it?', { reply_kind: 'interested', sorted_at: app.clock.now() });
      venue ??= (await mailVenue(app)).id;
      const { draft } = await answerDraft(app, world.product.id, venue, to);
      const asked = await app.as.member.call('thread.reply_send', { thread_id: to.thread.id });
      if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
      app.clock.advance(minute);
      return { to, approval_id: asked.approval.id, draft_id: draft.id };
    }
    const states = async ({ to, approval_id }: { to: { thread: { id: string } }; approval_id: string }) => [
      (await find(app, 'mail_threads', to.thread.id)).state,
      (await find(app, 'approvals', approval_id)).state,
    ];

    test('for a yes, it is taken back', async () => {
      const one = await waiting();
      expect(await states(one)).toEqual(['answer_waiting', 'pending']);
      answers(gmail, one.to, { text: 'One more thing: what does it cost?' });
      await sync(worker, world);
      expect(await states(one)).toEqual(['needs_answer', 'cancelled']);
    });

    test('for a yes and the member writes by hand, it is dropped', async () => {
      const one = await waiting();
      answers(gmail, one.to, { from: world.address, labels: ['SENT'], text: 'Hi Ada' });
      await sync(worker, world);
      expect(await states(one)).toEqual(['awaiting_reply', 'cancelled']);
      expect(await find(app, 'drafts', one.draft_id)).toMatchObject({ state: 'discarded' });
    });

    test('and is leaving, it is let go, and the reply is stored all the same', async () => {
      const one = await waiting();
      await app.approve(one.approval_id);
      await query(app, sql`update approvals set sending_since = app.now() where id = ${one.approval_id}`);
      answers(gmail, one.to, { text: 'One more thing' });
      expect(await sync(worker, world)).toMatchObject(done);
      expect(await states(one)).toEqual(['answer_waiting', 'approved']);
      expect((await messagesOf(app, one.to.thread.id)).at(-1)).toMatchObject({ direction: 'inbound' });
    });
  });

  test('from somebody new at the lead writes them down, and from our own domain does not', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(gmail, to, { from: 'Eli Berg <eli@press.example>' });
    answers(gmail, to, { from: `Omar <omar@${world.mailbox.domain}>` });
    await sync(worker, world);
    const names = await query(
      app,
      sql<Row>`select name, email from lead_people where lead_id = ${to.lead.id} order by name`,
    );
    expect(names).toEqual([
      { name: 'Ada Holm', email: to.email },
      { name: 'Eli Berg', email: 'eli@press.example' },
    ]);
  });

  test('is read by a person while no agent may run, and the person is stopped all the same', async () => {
    const to = await writtenTo(app, gmail, world);
    await query(
      app,
      sql`update org_settings set agents_paused = true, agents_paused_at = app.now() where org_id = ${org_id}`,
    );
    try {
      app.clock.advance(minute);
      answers(gmail, to);
      expect(await sync(worker, world)).toMatchObject(done);
    } finally {
      await query(
        app,
        sql`update org_settings set agents_paused = false, agents_paused_at = null where org_id = ${org_id}`,
      );
    }
    expect(await sorterRuns()).toEqual([]);
    expect(await find(app, 'mail_threads', to.thread.id)).toMatchObject({ state: 'needs_reading' });
    const [, got] = await messagesOf(app, to.thread.id);
    expect(got).toMatchObject({ reply_kind: null, sorted_by: null, sorted_at: app.clock.now() });
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({ state: 'replied' });
  });

  test('goes to a person when the run on it failed', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(gmail, to);
    await sync(worker, world);
    const [run] = await sorterRuns();
    await query(
      app,
      sql`update runs set state = 'failed', finished_at = app.now(), started_at = coalesce(started_at, app.now()) where id = ${String(run?.id)}`,
    );
    await query(
      app,
      sql`update mail_messages set reply_kind = null, sorted_at = null, sorted_by = null
      where thread_id = ${to.thread.id}`,
    );
    await sync(worker, world);
    expect(await find(app, 'mail_threads', to.thread.id)).toMatchObject({ state: 'needs_reading' });
    expect(await sorterRuns()).toHaveLength(1);
  });
});

describe('what a rule settles', () => {
  test('an opt-out puts the address on the list at once, with no run', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(gmail, to, { text: 'Please unsubscribe me.' });
    await sync(worker, world);
    const [, got] = await messagesOf(app, to.thread.id);
    expect(got).toMatchObject({ reply_kind: 'unsubscribe', sorted_by: 'header_rule' });
    expect(await listed(to.email)).toHaveLength(1);
    expect((await app.events()).map(({ name }) => name)).toContain('lead.suppressed');
    expect((await find(app, 'sequence_enrollments', to.enrollment.id)).state).not.toBe('waiting');
    expect(await sorterRuns()).toEqual([]);
  });

  test('a long one is applied at once too, and the Sorter reads it for its marks', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(gmail, to, {
      text: `Please unsubscribe me. ${'We talked about this at length before. '.repeat(9)}`,
    });
    await sync(worker, world);
    expect(await listed(to.email)).toHaveLength(1);
    expect(await sorterRuns()).toHaveLength(1);
  });

  test('a refusal for good that says nothing of the address stops the person, and lists nobody', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(gmail, to, deliveryReport(to.email, { status: '5.3.4', said: '552 5.3.4 Message too big' }));
    await sync(worker, world);
    expect((await messagesOf(app, to.thread.id)).at(-1)).toMatchObject({
      reply_kind: 'bounce',
      reply_detail: null,
    });
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({
      state: 'stopped',
      stopped_reason: 'bounce',
    });
    expect(await listed(to.email)).toEqual([]);
  });

  test('an address that does not exist is a hard bounce', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(gmail, to, deliveryReport(to.email, { status: '5.1.1', said: '550 5.1.1 No such user' }));
    await sync(worker, world);
    const [, got] = await messagesOf(app, to.thread.id);
    expect(got).toMatchObject({
      reply_kind: 'bounce',
      reply_detail: 'hard',
      sorted_by: 'header_rule',
      headers: { 'content-type': 'multipart/report; report-type=delivery-status' },
    });
    expect(await listed(to.email)).toHaveLength(1);
    const health = await query(
      app,
      sql<Row>`select * from mail_health where mailbox_id = ${world.mailbox.id}`,
    );
    expect(health).toMatchObject([{ hard_bounces: 1, cap: (await box()).cap_today }]);
    expect(await sorterRuns()).toEqual([]);
  });

  test('a policy block that names spam pauses the mailbox, and nobody loses their place', async () => {
    const other = await writtenTo(app, gmail, world);
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(
      gmail,
      to,
      deliveryReport(to.email, { status: '5.7.1', said: '550 5.7.1 Message rejected as spam' }),
    );
    await sync(worker, world);
    expect(await box()).toMatchObject({ state: 'paused_itself' });
    expect(await eventsOf(app, world.mailbox.id)).toContain('mailbox.paused_itself');
    expect(await find(app, 'sequence_enrollments', other.enrollment.id)).toMatchObject({
      state: 'held',
      step_sent: 1,
    });
    expect(await listed(to.email)).toEqual([]);
  });

  test('a server that is still trying, or that delivered, stops nobody', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(gmail, to, deliveryReport(to.email, { status: '4.4.1', action: 'delayed' }));
    await sync(worker, world);
    const [, got] = await messagesOf(app, to.thread.id);
    expect(got).toMatchObject({
      reply_kind: 'bounce',
      reply_detail: 'soft',
      sort_words: 'delayed: 4.4.1',
      sorted_by: 'header_rule',
      sorted_at: app.clock.now(),
    });
    app.clock.advance(minute);
    answers(gmail, to, deliveryReport(to.email, { status: '2.0.0', action: 'delivered' }));
    await sync(worker, world);
    expect(await messagesOf(app, to.thread.id)).toHaveLength(3);
    // The mail is under way, or it arrived: nobody answered, nothing came back and no number says so.
    expect(await find(app, 'mail_threads', to.thread.id)).toMatchObject({ state: 'awaiting_reply' });
    expect(await listed(to.email)).toEqual([]);
    expect(await health()).toEqual([]);
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({ state: 'waiting' });
    expect(await eventsOf(app, to.thread.id)).not.toContain('thread.reply_sorted');
  });

  test('a question that holds the word unsubscribe suppresses nobody: they are stopped, and the Sorter reads', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(gmail, to, {
      text: `Interested! Does your product let our readers unsubscribe with one click? Can you send a demo? ${'We send a letter to forty thousand people every week. '.repeat(4)}`,
    });
    await sync(worker, world);
    expect(await listed(to.email)).toEqual([]);
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({ state: 'replied' });
    expect((await messagesOf(app, to.thread.id)).at(-1)?.sorted_by).not.toBe('header_rule');
    expect(await sorterRuns()).toHaveLength(1);
  });

  const tasksOn = (record_id: string) =>
    query(app, sql<Row>`select * from tasks where record_id = ${record_id} order by created_at`);

  test('an automatic reply that names a successor keeps the name and the address', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(gmail, to, {
      auto: 'auto-replied',
      text: 'I have left, write to Mia Lund, mia@press.example',
    });
    await sync(worker, world);
    expect((await messagesOf(app, to.thread.id)).at(-1)).toMatchObject({
      reply_kind: 'out_of_office',
      reply_detail: 'left_or_new_address',
      named_colleague: 'Mia Lund <mia@press.example>',
    });
    expect(await listed(to.email)).toMatchObject([{ source: 'address_changed' }]);
    expect(await tasksOn(to.thread.id)).toEqual([]);
  });

  test('one whose successor no rule can read becomes a task, once', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    const text = 'I have left the company. Please contact the front desk.';
    answers(gmail, to, { auto: 'auto-replied', text });
    await sync(worker, world);
    answers(gmail, to, { auto: 'auto-replied', text });
    await sync(worker, world);
    expect(await tasksOn(to.thread.id)).toMatchObject([
      { kind: 'outreach.unsorted', title: 'Add the person they named', state: 'needs_person' },
    ]);
  });

  test('a refusal that names spam counts as a policy block and as a complaint', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    const refused = { status: '5.7.1', said: '550 5.7.1 Message rejected as spam' };
    answers(gmail, to, deliveryReport(to.email, refused));
    await sync(worker, world);
    expect(await health()).toMatchObject([{ policy_blocks: 1, complaints: 1, hard_bounces: 0 }]);
    const other = await writtenTo(app, gmail, world);
    answers(gmail, other, deliveryReport(other.email, refused));
    await sync(worker, world);
    expect(await health()).toMatchObject([{ policy_blocks: 2, complaints: 2 }]);
  });

  test('an automatic reply is no reply: the person is not counted as one who answered', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(gmail, to, { auto: 'auto-replied', text: 'I am away until 25 January 2027.' });
    await sync(worker, world);
    const [, got] = await messagesOf(app, to.thread.id);
    expect(got).toMatchObject({ reply_kind: 'out_of_office', sorted_by: 'header_rule' });
    expect((await find(app, 'sequence_enrollments', to.enrollment.id)).state).not.toBe('replied');
    expect(await sorterRuns()).toEqual([]);
  });
});

test('a complaint that a provider passes on puts the person on the list, and not the provider', async () => {
  const to = await writtenTo(app, gmail, world);
  app.clock.advance(minute);
  answers(gmail, to, {
    from: 'feedback@isp.example',
    text: 'This is an abuse report.',
    parts: [{ mimeType: 'message/feedback-report', text: 'Feedback-Type: abuse\r\nVersion: 1\r\n' }],
  });
  await sync(worker, world);
  expect((await messagesOf(app, to.thread.id)).at(-1)).toMatchObject({
    reply_kind: 'unsubscribe',
    is_complaint: true,
    from_address: null,
  });
  expect(await listed(to.email)).toHaveLength(1);
  expect(await listed('feedback@isp.example')).toEqual([]);
});

describe('mail that is not ours', () => {
  test('is looked at by three headers, and nothing of it is kept', async () => {
    const to = await writtenTo(app, gmail, world);
    await sync(worker, world);
    gmail.asked();
    app.clock.advance(minute);
    const secret = gmail.put({
      from: 'bank@bank.example',
      text: 'Your statement',
      answers: '<x@bank.example>',
    });
    await sync(worker, world);
    const asked = gmail.asked();
    expect(asked).toContain(`/messages/${secret.id}`);
    expect(asked).not.toContain(`/messages/${secret.id} in full`);
    const rows = await query(app, sql`select 1 from mail_messages where gmail_message_id = ${secret.id}`);
    expect(rows).toEqual([]);
    expect(await messagesOf(app, to.thread.id)).toHaveLength(1);
    expect((await box()).sync_history_id).toBe(gmail.point());
  });

  test('is opened when it answers a mail of ours from another thread', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    const mail = gmail.put({ from: `Ada <${to.email}>`, answers: to.mail_id, text: 'From my other mailbox' });
    await sync(worker, world);
    expect((await messagesOf(app, to.thread.id)).map(({ gmail_message_id }) => gmail_message_id)).toEqual([
      to.gmail_thread_id,
      mail.id,
    ]);
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({ state: 'replied' });
  });
});

describe('an answer straight from Gmail', () => {
  const byHand = (to: Awaited<ReturnType<typeof writtenTo>>) =>
    answers(gmail, to, { from: world.address, labels: ['SENT'], headers: { To: to.email }, text: 'Hi Ada' });

  test('marks the thread, and stops the sequence for that person', async () => {
    const to = await writtenTo(app, gmail, world, { thread: { state: 'needs_answer' } });
    app.clock.advance(minute);
    const mail = byHand(to);
    await sync(worker, world);
    expect(await find(app, 'mail_threads', to.thread.id)).toMatchObject({
      state: 'awaiting_reply',
      answered_by_hand_at: mail.at,
    });
    expect(await eventsOf(app, to.thread.id)).toContain('thread.answered_by_hand');
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({
      state: 'stopped',
      stopped_reason: 'answered_by_hand',
    });
    const before = await snapshot(to.thread.id, to.lead.id);
    await sync(worker, world, 'mail.full_check');
    expect(await snapshot(to.thread.id, to.lead.id)).toEqual(before);
  });

  test('is told from a mail that the platform sent and has not written down yet', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    const mail = byHand(to);
    const answer = { state: 'done', answer: { message_id: mail.id, thread_id: mail.threadId } };
    await query(
      app,
      sql`insert into idempotency_keys (org_id, app, caller, operation, key, body_hash, answer)
        values (${org_id}, 'app', ${`connector:${world.connection_id}`}, 'send', ${mail.id}, '\\x00', ${JSON.stringify(answer)}::jsonb)`,
    );
    await sync(worker, world);
    expect(await messagesOf(app, to.thread.id)).toHaveLength(1);
    expect(await find(app, 'mail_threads', to.thread.id)).toMatchObject({ answered_by_hand_at: null });
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({ state: 'waiting' });
  });
});

describe('a send whose answer nobody heard', () => {
  /** A write of the connector host that began and was not answered. */
  const begun = (key: string) =>
    query(
      app,
      sql`insert into idempotency_keys (org_id, app, caller, operation, key, body_hash, answer)
        values (${org_id}, 'app', ${`connector:${world.connection_id}`}, 'send', ${key}, '\\x00',
          '{"state":"started"}'::jsonb)`,
    );
  const nextMail = async (enrollment_id: string) =>
    (
      await query<{ id: string; body: string }>(
        app,
        sql`select id, body from sequence_messages where enrollment_id = ${enrollment_id} order by position desc limit 1`,
      )
    )[0];
  const handWritten = (to: Awaited<ReturnType<typeof writtenTo>>, text: string) =>
    answers(gmail, to, { from: world.address, labels: ['SENT'], headers: { To: to.email }, text });

  test('to somebody else does not hide what the member wrote by hand', async () => {
    const other = await writtenTo(app, gmail, world);
    const to = await writtenTo(app, gmail, world);
    const theirs = await nextMail(other.enrollment.id);
    await begun(`${crypto.randomUUID()}:${theirs?.id}`);
    app.clock.advance(minute);
    const mail = handWritten(to, 'Hi Ada, I saw your talk. Shall we speak on Friday?');
    await sync(worker, world);
    expect(await find(app, 'mail_threads', to.thread.id)).toMatchObject({ answered_by_hand_at: mail.at });
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({
      state: 'stopped',
      stopped_reason: 'answered_by_hand',
    });
  });

  test('to them is told from a mail by hand by its words', async () => {
    const to = await writtenTo(app, gmail, world);
    const ours = await nextMail(to.enrollment.id);
    await begun(`${crypto.randomUUID()}:${ours?.id}`);
    app.clock.advance(minute);
    handWritten(to, `${String(ours?.body).replaceAll('\n', '\r\n')}\r\n`);
    await sync(worker, world);
    expect(await messagesOf(app, to.thread.id)).toHaveLength(1);
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({ state: 'waiting' });
    handWritten(to, 'Never mind the last one, Ada.');
    await sync(worker, world);
    expect(await messagesOf(app, to.thread.id)).toHaveLength(2);
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({ state: 'stopped' });
  });
});

describe('a mail that the platform cannot settle', () => {
  const odd = "pat.o'brien@press.example";
  const isListed = async (email: string) => (await listed(email)).length;

  test('from an address with an apostrophe is applied, and the mails after it are read', async () => {
    await query(app, sql`delete from suppression where value = ${odd}`);
    const to = await writtenTo(app, gmail, world);
    const other = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(gmail, to, { from: `Pat O'Brien <${odd}>`, text: 'Please unsubscribe me.' });
    answers(gmail, other, { text: 'Tell me more' });
    expect(await sync(worker, world)).toMatchObject(done);
    expect(await isListed(odd)).toBe(1);
    expect(await isListed(to.email)).toBe(1);
    expect((await find(app, 'sequence_enrollments', to.enrollment.id)).state).toBe('stopped');
    expect(await messagesOf(app, to.thread.id)).toHaveLength(2);
    expect(await messagesOf(app, other.thread.id)).toHaveLength(2);
    expect(await box()).toMatchObject({
      sync_history_id: gmail.point(),
      last_synced_at: app.clock.now(),
    });
  });

  test('about a dead address with an apostrophe counts, lists it and stops them', async () => {
    const to = await writtenTo(app, gmail, world);
    const dead = `o'hara@${to.email.split('@')[1]}`;
    await query(app, sql`update lead_people set email = ${dead} where id = ${to.person.id}`);
    app.clock.advance(minute);
    answers(gmail, to, deliveryReport(dead, { status: '5.1.1', said: '550 5.1.1 No such user' }));
    expect(await sync(worker, world)).toMatchObject(done);
    expect(await listed(dead)).toMatchObject([{ source: 'hard_bounce' }]);
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({
      state: 'stopped',
      stopped_reason: 'bounce',
    });
    expect(await find(app, 'lead_people', to.person.id)).toMatchObject({ email_check: 'bad' });
    expect(await health()).toMatchObject([{ hard_bounces: 1, soft_bounces: 0 }]);
  });

  test('is read again for a day, while the others go on and whoever wrote it is stopped', async () => {
    const to = await writtenTo(app, gmail, world);
    const other = await writtenTo(app, gmail, world);
    const { sync_history_id } = await box();
    app.clock.advance(minute);
    const bad = answers(gmail, to, { text: 'Please unsubscribe me.' });
    answers(gmail, other, { text: 'Tell me more' });
    // The database refuses this one mail, as a value it cannot hold would make it do.
    const refuseIt = sql.raw(`'${bad.id}'`);
    await query(
      app,
      sql`alter table mail_messages add constraint test_refuses check (gmail_message_id <> ${refuseIt}) not valid`,
    );
    try {
      expect(await sync(worker, world)).toMatchObject(done);
      expect(await messagesOf(app, to.thread.id)).toHaveLength(1);
      expect(await messagesOf(app, other.thread.id)).toHaveLength(2);
      expect(await isListed(to.email)).toBe(1);
      expect((await find(app, 'sequence_enrollments', to.enrollment.id)).state).toBe('stopped');
      expect(await find(app, 'mail_threads', to.thread.id)).toMatchObject({ state: 'needs_reading' });
      // The mailbox was read, and goes on sending. The point waits for the one mail.
      expect(await box()).toMatchObject({ sync_history_id, last_synced_at: app.clock.now() });
      app.clock.advance(25 * 60 * minute);
      expect(await sync(worker, world)).toMatchObject(done);
      expect(await box()).toMatchObject({ sync_history_id: gmail.point() });
    } finally {
      await query(app, sql`alter table mail_messages drop constraint test_refuses`);
    }
    // The nightly check finds it once it can be written down.
    expect(await sync(worker, world, 'mail.full_check')).toMatchObject(done);
    expect((await messagesOf(app, to.thread.id)).at(-1)).toMatchObject({
      gmail_message_id: bad.id,
      reply_kind: 'unsubscribe',
    });
  });

  test('because Gmail’s answer about it makes no sense stops whoever answered', async () => {
    const to = await writtenTo(app, gmail, world);
    const other = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    const bad = answers(gmail, to);
    answers(gmail, other);
    gmail.state.trouble = (path) => (path === `/messages/${bad.id}` ? json({ id: 7 }) : null);
    expect(await sync(worker, world)).toMatchObject(done);
    expect(await messagesOf(app, other.thread.id)).toHaveLength(2);
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({ state: 'replied' });
    expect(await find(app, 'mail_threads', to.thread.id)).toMatchObject({ state: 'needs_reading' });
  });
});

describe('the point of the last reading', () => {
  test('is taken at once from a mailbox that was just connected', async () => {
    world = await openWorld(app, gmail, { sync_history_id: null, last_synced_at: null });
    gmail.put({});
    expect(await sync(worker, world)).toMatchObject(done);
    expect(gmail.asked().filter((path) => path.startsWith('/messages'))).toEqual([]);
    expect(await box()).toMatchObject({ sync_history_id: gmail.point(), last_synced_at: app.clock.now() });
  });

  test('that is too old for Gmail makes a full check, and finds what came in elsewhere', async () => {
    const to = await writtenTo(app, gmail, world);
    const other = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    const inThread = answers(gmail, to);
    gmail.put({ from: 'news@shop.example' });
    const elsewhere = gmail.put({ from: `Ada <${other.email}>`, answers: other.mail_id });
    gmail.state.oldest = Number(gmail.point());
    gmail.state.pageSize = 1;
    await query(app, sql`update mailboxes set sync_history_id = '5' where id = ${world.mailbox.id}`);
    expect(await sync(worker, world)).toMatchObject(done);
    expect((await messagesOf(app, to.thread.id)).at(-1)?.gmail_message_id).toBe(inThread.id);
    expect((await messagesOf(app, other.thread.id)).at(-1)?.gmail_message_id).toBe(elsewhere.id);
    expect((await box()).sync_history_id).toBe(gmail.point());
  });
});

describe('when Gmail does not answer as it should', () => {
  test('a limit is waited for, without using up a try, and the point stands', async () => {
    const to = await writtenTo(app, gmail, world);
    const before = await box();
    app.clock.advance(minute);
    answers(gmail, to);
    gmail.state.trouble = () =>
      json({ error: { code: 429, message: 'slow' } }, 429, { 'retry-after': '1800' });
    expect(await sync(worker, world)).toMatchObject([{ outcome: 'waits' }]);
    expect(await box()).toMatchObject({
      sync_history_id: before.sync_history_id,
      last_synced_at: before.last_synced_at,
      state: 'sending',
    });
    gmail.state.trouble = null;
    app.clock.advance(31 * minute);
    await worker.work();
    expect(await messagesOf(app, to.thread.id)).toHaveLength(2);
  });

  test('a credential refused twice loses the access: sending stops and everybody keeps their place', async () => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    gmail.state.trouble = () => refusal(401, 'authError');
    expect(await sync(worker, world)).toMatchObject([{ outcome: 'waits' }]);
    expect(await box()).toMatchObject({ state: 'sending' });
    app.clock.advance(6 * minute);
    expect((await worker.work()).filter(({ kind }) => kind === 'mail.sync')).toMatchObject([
      { outcome: 'failed' },
    ]);
    expect(await box()).toMatchObject({ state: 'reconnect_needed', state_before: 'sending' });
    expect(await eventsOf(app, world.mailbox.id)).toContain('mailbox.access_lost');
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({
      state: 'held',
      step_sent: 1,
    });
    // Nothing is asked of a mailbox whose access is gone.
    gmail.asked();
    expect(await sync(worker, world)).toMatchObject(done);
    expect(gmail.asked()).toEqual([]);
  });

  test.each([
    ['a provider that is down', () => refusal(503, 'backendError')],
    ['a connection that breaks', () => new TypeError('fetch failed')],
  ])('%s is tried again, and the next try reads what is missing', async (_, trouble) => {
    const to = await writtenTo(app, gmail, world);
    app.clock.advance(minute);
    answers(gmail, to);
    gmail.state.trouble = trouble;
    expect(await overWaits(app, sync(worker, world))).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await box()).toMatchObject({ state: 'sending' });
    gmail.state.trouble = null;
    app.clock.advance(10 * minute);
    await worker.work();
    expect(await messagesOf(app, to.thread.id)).toHaveLength(2);
  });

  test('an answer without sense fails the run, and leaves the point and the reading as they were', async () => {
    const before = await box();
    app.clock.advance(minute);
    gmail.state.trouble = (path) => (path === '/history' ? json({ historyId: 'x y' }) : null);
    expect(await sync(worker, world)).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await box()).toMatchObject({
      sync_history_id: before.sync_history_id,
      last_synced_at: before.last_synced_at,
    });
  });
});

describe('mail.full_check', () => {
  test('finds what the changes missed in every open thread, and leaves the point alone', async () => {
    const to = await writtenTo(app, gmail, world);
    const closed = await writtenTo(app, gmail, world, {
      thread: { state: 'closed', closed_at: app.clock.now() },
    });
    const { sync_history_id } = await box();
    app.clock.advance(minute);
    const mail = answers(gmail, to);
    answers(gmail, closed);
    expect(await sync(worker, world, 'mail.full_check')).toMatchObject(done);
    expect((await messagesOf(app, to.thread.id)).at(-1)?.gmail_message_id).toBe(mail.id);
    expect(await messagesOf(app, closed.thread.id)).toHaveLength(1);
    expect(await box()).toMatchObject({ sync_history_id, last_full_check_at: app.clock.now() });
  });

  test('goes past a thread that the person deleted', async () => {
    const to = await writtenTo(app, gmail, world);
    gmail.drop(to.gmail_thread_id);
    expect(await sync(worker, world, 'mail.full_check')).toMatchObject(done);
    expect(await box()).toMatchObject({ last_full_check_at: app.clock.now() });
  });

  test('completes the Message-ID of a mail of ours, by which answers are found', async () => {
    const to = await writtenTo(app, gmail, world);
    await query(app, sql`update mail_messages set headers = '{}' where thread_id = ${to.thread.id}`);
    await sync(worker, world, 'mail.full_check');
    expect(await messagesOf(app, to.thread.id)).toMatchObject([{ headers: { 'message-id': to.mail_id } }]);
  });
});

test('the sweep of the schedule reads each mailbox that has access', async () => {
  await query(app, sql`update mailboxes set last_synced_at = null where id = ${world.mailbox.id}`);
  await worker.tick();
  expect((await box()).last_synced_at).not.toBeNull();
});
