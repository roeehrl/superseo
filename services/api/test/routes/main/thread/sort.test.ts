import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildApproval, buildDraft } from '@superseo/testing/builders/draft';
import { buildRun, buildRunStep } from '@superseo/testing/builders/knowledge_agents';
import {
  buildMailHealth,
  buildMailMessage,
  buildSequenceEnrollment,
  buildSequenceMessage,
} from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { missing } from '../outreach/world.ts';
import { answeredAlone, reply, running, type Written, written } from './world.ts';

let app: TestApp;
let pad: string;
let world: Awaited<ReturnType<typeof running>>;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
});
// The levels count for a mailbox and a sequence, so each test has its own.
beforeEach(async () => {
  world = await running(app, pad);
});
afterAll(() => app.close());

/** As the Sorter's result is stored: by the supervisor of the product. */
const sorter = () => app.platformAgent('supervisor', { productId: pad });
const hours = (count: number) => new Date(app.clock.now().getTime() + count * 3_600_000);
const health = async (mailbox_id = world.from.id) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('mail_health').selectAll().where('mailbox_id', '=', mailbox_id).orderBy('day').execute(),
  );
const eventsOf = async (id: string) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);
const timeline = async (one: Written) =>
  (await app.as.viewer.ok('lead.get', { lead_id: one.lead.id })).events;
/** A run of the Sorter. Its trace says whether it was asked one closed question more. */
async function sortingRun(wasAsked: boolean, values: object = {}) {
  const run = await buildRun(app.build, { org_id, product_id: pad, agent_type: 'sorter', ...values });
  await buildRunStep(app.build, {
    org_id,
    run_id: run.id,
    state: 'done',
    task: wasAsked ? 'decide.judge' : 'sorter.classify',
  });
  return run.id;
}
/** The first reply of somebody, sorted at once. */
async function sorted(kind: string | null, more: object = {}, given: Parameters<typeof written>[3] = {}) {
  const one = await written(app, pad, world, given);
  const message = await reply(app, one, 'Their words');
  const answer = await (await sorter()).ok('thread.kind_set', {
    thread_id: one.thread.id,
    message_id: message.id,
    kind,
    confidence: 0.95,
    words: 'Their words',
    ...more,
  } as never);
  return { one, message, answer: answer as Extract<typeof answer, object> };
}

describe('a person replied', () => {
  test('nobody at the lead gets a further step, the lead is at Replied, and the thread wants an answer', async () => {
    const one = await written(app, pad, world, { colleague: true });
    const place = await buildSequenceEnrollment(app.build, {
      org_id,
      sequence_id: world.of.id,
      lead_id: one.lead.id,
      lead_person_id: one.colleague?.id ?? '',
      state: 'scheduled',
      next_send_at: app.clock.now(),
    });
    await buildSequenceMessage(app.build, {
      org_id,
      sequence_id: world.of.id,
      enrollment_id: place.id,
      step_id: world.of.steps[0]?.id ?? '',
    });
    const message = await reply(app, one, 'What does it cost?');
    const answer = await (await sorter()).ok('thread.kind_set', {
      thread_id: one.thread.id,
      message_id: message.id,
      kind: 'interested',
      detail: 'asks_question',
      confidence: 0.93,
      words: 'What does it cost?',
      return_date: null,
      later_date: null,
      named_colleague: null,
      is_complaint: false,
      is_hostile: false,
    });
    expect(answer).toMatchObject({
      message_id: message.id,
      kind: 'interested',
      detail: 'asks_question',
      changed: true,
      thread: { state: 'needs_answer', reply: { confidence: 0.93, sorted_by: 'model' } },
      did: {
        do_not_contact: [],
        people_stopped: 2,
        messages_cancelled: 2,
        held_until: null,
        lead_stage: 'replied',
        sequence_paused: false,
        mailbox_paused: false,
      },
    });
    expect(await app.find('sequence_enrollments', one.enrollment.id)).toMatchObject({ state: 'replied' });
    expect(await app.find('sequence_enrollments', place.id)).toMatchObject({
      state: 'stopped',
      stopped_reason: 'colleague_replied',
    });
    expect(await app.find('mail_messages', message.id)).toMatchObject({
      sort_words: 'What does it cost?',
      sorted_at: app.clock.now(),
      sorted_by_member_id: null,
    });
    expect(await eventsOf(one.thread.id)).toEqual(['thread.reply_sorted']);
    expect(await eventsOf(one.lead.id)).toContain('lead.replied');
    expect(
      (await timeline(one)).map(({ kind, reply_kind, to_stage }) => [kind, reply_kind, to_stage]),
    ).toEqual(
      expect.arrayContaining([
        ['stage_changed', null, 'replied'],
        ['reply_received', 'interested', null],
      ]),
    );
    expect(await health()).toMatchObject([{ replies_from_people: 1, unsubscribes: 0 }]);
  });

  test('a decline is handled with nobody’s help', async () => {
    const { one, answer } = await sorted('not_now', { detail: 'later', later_date: '2027-06-01' });
    expect(answer).toMatchObject({
      thread: { state: 'handled', reply: { later_date: '2027-06-01' } },
      did: { people_stopped: 1, lead_stage: 'replied' },
    });
    expect((await app.find('mail_threads', one.thread.id))?.reply_kind).toBe('not_now');
  });

  test.each([
    ['no kind', null, {}],
    ['a kind it is not sure of', 'interested', { detail: 'names_terms', confidence: 0.6 }],
  ])(
    '%s makes the thread wait for a reading, and the sequence is stopped all the same',
    async (_w, kind, more) => {
      const { one, answer } = await sorted(kind, more);
      expect(answer).toMatchObject({
        kind: null,
        detail: null,
        thread: { state: 'needs_reading' },
        did: { people_stopped: 1 },
      });
      expect(await eventsOf(one.thread.id)).toEqual(['thread.needs_reading']);
      // The person picks it.
      const picked = await app.as.member.ok('thread.kind_set', {
        thread_id: one.thread.id,
        kind: 'interested',
      });
      expect(picked).toMatchObject({
        kind: 'interested',
        thread: {
          state: 'needs_answer',
          reply: { sorted_by: 'person', confidence: null, sorted: { by: { name: 'Lin Wei' } } },
        },
        did: { people_stopped: 0 },
      });
      expect(await eventsOf(one.thread.id)).toEqual(['thread.needs_reading', 'thread.reply_sorted']);
      expect((await health()).at(-1)).toMatchObject({ replies_from_people: 1 });
    },
  );

  test('the answer to one closed question more holds, though the Sorter was not sure before', async () => {
    const unsure = { detail: null, confidence: 0.5 };
    const asked = await sorted('not_now', { ...unsure, run_id: await sortingRun(true) });
    expect(asked.answer).toMatchObject({ kind: 'not_now', thread: { state: 'handled' } });
  });

  test.each([
    ['without a run', 'interested', false, null],
    ['by a run that asked nothing more', 'not_now', true, null],
    ['with a kind that was not in the question', 'bounce', true, null],
  ])('under 0.7 a kind %s stays empty, with no detail too', async (what, kind, hasRun, detail) => {
    const run_id = hasRun ? await sortingRun(what.startsWith('with a kind')) : undefined;
    const { one, answer } = await sorted(kind, { detail, confidence: 0.69, run_id });
    expect(answer).toMatchObject({ kind: null, thread: { state: 'needs_reading' } });
    expect(answer.did).toMatchObject({ do_not_contact: [], held_until: null, sequence_paused: false });
    expect(await app.find('mail_messages', answer.message_id)).toMatchObject({ reply_kind: null });
    expect(await eventsOf(one.thread.id)).toEqual(['thread.needs_reading']);
  });

  test('keeps the run of the Sorter that sorted it, and refuses any other', async () => {
    const run_id = await sortingRun(false);
    const { one, message } = await sorted('interested', { run_id });
    expect((await app.find('mail_messages', message.id))?.sorted_run_id).toBe(run_id);
    const other = (await buildProduct(app.build, { org_id })).id;
    const refused = async (id: string) =>
      (await sorter()).refused('thread.kind_set', {
        thread_id: one.thread.id,
        kind: 'not_now',
        run_id: id,
      });
    expect(await refused(missing)).toMatchObject({ reason: 'not_found' });
    expect(await refused(await sortingRun(false, { product_id: other }))).toMatchObject({
      reason: 'not_found',
    });
    expect(await refused(await sortingRun(false, { agent_type: 'supervisor' }))).toMatchObject({
      reason: 'invalid',
      field: 'run_id',
    });
    expect((await app.find('mail_messages', message.id))?.reply_kind).toBe('interested');
  });

  test('what a person picked stays, whatever the Sorter says later', async () => {
    const { one, message } = await sorted('interested', { detail: 'wants_to_go_on' });
    const run = (await app.find('mail_messages', message.id))?.sorted_run_id;
    expect(run).not.toBeNull();
    const corrected = await app.as.member.ok('thread.kind_set', {
      thread_id: one.thread.id,
      kind: 'not_now',
    });
    expect(corrected).toMatchObject({ changed: true, kind: 'not_now', thread: { state: 'handled' } });
    expect(await app.find('mail_messages', message.id)).toMatchObject({
      sorted_by: 'person',
      sorted_by_member_id: people.lin.membershipId,
      sorted_run_id: run,
      sort_words: 'Their words',
    });
    const events = (await app.events()).length;
    const late = await (await sorter()).ok('thread.kind_set', {
      thread_id: one.thread.id,
      message_id: message.id,
      kind: 'interested',
      confidence: 1,
    });
    expect(late).toMatchObject({ changed: false, kind: 'not_now', thread: { state: 'handled' } });
    expect(await app.events()).toHaveLength(events);
    // One line on the timeline, with the kind as it is now.
    const lines = (await timeline(one)).filter(({ kind }) => kind === 'reply_received');
    expect(lines.map(({ reply_kind }) => reply_kind)).toEqual(['not_now']);
    // And back to where an answer is wanted.
    expect(
      await app.as.member.ok('thread.kind_set', { thread_id: one.thread.id, kind: 'interested' }),
    ).toMatchObject({ thread: { state: 'needs_answer' } });
  });

  test('the same result twice does nothing the second time', async () => {
    const { one, message } = await sorted('unsubscribe', { detail: 'asks_to_stop' });
    const events = (await app.events()).length;
    const again = await (await sorter()).ok('thread.kind_set', {
      thread_id: one.thread.id,
      message_id: message.id,
      kind: 'unsubscribe',
      detail: 'asks_to_stop',
      confidence: 0.95,
    });
    expect(again.changed).toBe(false);
    expect(await app.events()).toHaveLength(events);
    expect(await health()).toMatchObject([{ unsubscribes: 1, replies_from_people: 1 }]);
  });
});

describe('an opt-out', () => {
  test('puts the address and the one who answered on the list, however sure the Sorter is', async () => {
    const one = await written(app, pad, world);
    const message = await reply(app, one, 'Stop', { from_address: 'ada.private@home.example' });
    const answer = await (await sorter()).ok('thread.kind_set', {
      thread_id: one.thread.id,
      message_id: message.id,
      kind: 'unsubscribe',
      detail: 'asks_to_stop',
      confidence: 0.4,
    });
    expect(answer.did).toMatchObject({
      do_not_contact: [one.email, 'ada.private@home.example'],
      people_stopped: 1,
      messages_cancelled: 1,
      sequence_paused: false,
    });
    expect(answer.thread).toMatchObject({
      state: 'handled',
      done: { do_not_contact: true, place: 'stopped' },
    });
    expect(await app.find('sequence_enrollments', one.enrollment.id)).toMatchObject({
      stopped_reason: 'unsubscribe',
    });
    const { items } = await app.as.member.ok('suppression.list', { limit: 200 });
    expect(items.find(({ value }) => value === one.email)).toMatchObject({ source: 'reply' });
  });

  test('the third one pauses the sequence, and holds whoever is left in it', async () => {
    const left = await written(app, pad, world);
    await sorted('unsubscribe');
    await sorted('unsubscribe');
    expect((await app.find('sequences', world.of.id))?.state).toBe('running');
    const { answer } = await sorted('unsubscribe');
    expect(answer.did).toMatchObject({ sequence_paused: true, mailbox_paused: false });
    expect(await app.find('sequences', world.of.id)).toMatchObject({
      state: 'paused_itself',
      state_reason: expect.stringContaining('3 people unsubscribed'),
    });
    expect(await eventsOf(world.of.id)).toContain('sequence.paused_itself');
    expect(await app.find('sequence_enrollments', left.enrollment.id)).toMatchObject({
      state: 'held',
      held_reason: 'sequence_stopped_itself',
    });
  });

  test('a complaint pauses its sequence at once, and the standing approval that sent the mail', async () => {
    const one = await written(app, pad, world);
    const { standing } = await answeredAlone(app, pad, world.from.id, one.thread.id);
    const message = await reply(app, one, 'This is spam');
    const answer = await (await sorter()).ok('thread.kind_set', {
      thread_id: one.thread.id,
      message_id: message.id,
      kind: 'unsubscribe',
      detail: 'complaint',
      confidence: 0.99,
    });
    expect(answer).toMatchObject({
      thread: { reply: { is_complaint: true } },
      did: { sequence_paused: true, standing_approvals_paused: [standing.id] },
    });
    expect(await app.find('standing_approvals', standing.id)).toMatchObject({ state: 'paused' });
    expect(await health()).toMatchObject([{ complaints: 1, unsubscribes: 1 }]);
    const { items } = await app.as.member.ok('suppression.list', { limit: 200 });
    expect(items.find(({ value }) => value === one.email)).toMatchObject({ source: 'complaint' });
    // The second in seven days stops the mailbox.
    const { answer: second } = await sorted('unsubscribe', { detail: 'complaint' });
    expect(second.did.mailbox_paused).toBe(true);
    expect((await app.find('mailboxes', world.from.id))?.state).toBe('paused_itself');
    // The platform is asked to look, with counts alone.
    const flags = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('abuse_flags')
        .select(['kind', 'counts', 'level_passed', 'state'])
        .where('mailbox_id', '=', world.from.id)
        .execute(),
    );
    expect(flags).toEqual([
      {
        kind: 'complaints',
        counts: { complaints_days: 2 },
        level_passed: { complaints_days: 2 },
        state: 'open',
      },
    ]);
  });

  test('anger without an opt-out waits for a reading', async () => {
    const { answer } = await sorted(null, { is_hostile: true });
    expect(answer).toMatchObject({
      thread: { state: 'needs_reading', reply: { is_hostile: true } },
      did: { do_not_contact: [], sequence_paused: false },
    });
  });

  test.each(['not_now', 'interested', null, 'out_of_office'] as const)(
    'a complaint with kind %s suppresses both the lead email and reply sender without holding',
    async (kind) => {
      const one = await written(app, pad, world);
      const message = await reply(app, one, 'I will report you for spam', {
        from_address: 'angry.alias@home.example',
      });
      const answer = await (await sorter()).ok('thread.kind_set', {
        thread_id: one.thread.id,
        message_id: message.id,
        kind,
        is_complaint: true,
        confidence: 0.95,
      } as never);
      expect(answer.did).toMatchObject({
        do_not_contact: [one.email, 'angry.alias@home.example'],
        held_until: null,
        sequence_paused: true,
      });
      expect(await app.find('sequence_enrollments', one.enrollment.id)).toMatchObject({
        stopped_reason: 'suppressed',
      });
      const { items } = await app.as.member.ok('suppression.list', { limit: 200 });
      expect(items.find(({ value }) => value === one.email)).toMatchObject({ source: 'complaint' });
      expect(items.find(({ value }) => value === 'angry.alias@home.example')).toMatchObject({
        source: 'complaint',
      });
    },
  );
});

describe('a bounce', () => {
  const report = {
    headers: JSON.stringify({ 'Content-Type': 'multipart/report; report-type=delivery-status' }),
  };
  async function bounced(detail: string, given: { one?: Written; at?: Date } = {}) {
    const one = given.one ?? (await written(app, pad, world));
    const message = await reply(app, one, 'Not delivered', {
      ...report,
      from_address: 'mailer-daemon@mail.example',
      ...(given.at === undefined ? {} : { happened_at: given.at }),
    });
    const answer = await (await sorter()).ok('thread.kind_set', {
      thread_id: one.thread.id,
      message_id: message.id,
      kind: 'bounce',
      detail: detail as 'hard',
      confidence: 1,
      words: '5.1.1',
    });
    return { one, answer };
  }

  test('a hard one closes the address for good and marks the send', async () => {
    const { one, answer } = await bounced('hard');
    expect(answer).toMatchObject({
      thread: { state: 'handled', reply: { sorted_by: 'header_rule' } },
      did: {
        do_not_contact: [one.email],
        people_stopped: 1,
        lead_stage: 'in_sequence',
        mailbox_paused: false,
      },
    });
    expect(await app.find('sequence_messages', one.messages[0]?.id ?? '')).toMatchObject({
      state: 'bounced',
      bounced_at: app.clock.now(),
    });
    expect(await app.find('lead_people', one.person.id)).toMatchObject({ email_check: 'bad' });
    expect(await app.find('sequence_enrollments', one.enrollment.id)).toMatchObject({
      state: 'stopped',
      stopped_reason: 'bounce',
    });
    expect(await health()).toMatchObject([{ hard_bounces: 1, replies_from_people: 0 }]);
  });

  test('the second hard one in a day pauses the mailbox with everything that sends from it', async () => {
    const left = await written(app, pad, world);
    const first = await bounced('hard');
    const { one, answer } = await bounced('hard');
    expect(answer.did.mailbox_paused).toBe(true);
    const row = await app.find('mailboxes', world.from.id);
    expect(row).toMatchObject({
      state: 'paused_itself',
      state_reason: expect.stringContaining('2 addresses'),
    });
    const [pause] = (row?.pause_history ?? []) as { message_ids: string[] }[];
    expect(pause).toMatchObject({ signal: 'hard_bounce', by: null, people_held: 1 });
    expect([...(pause?.message_ids ?? [])].sort()).toEqual(
      [first.one.messages[0]?.id, one.messages[0]?.id].sort(),
    );
    expect(await app.find('sequence_enrollments', left.enrollment.id)).toMatchObject({
      state: 'held',
      held_reason: 'mailbox_stopped',
    });
    expect((await app.find('sequences', world.of.id))?.state).toBe('paused_itself');
    expect(await eventsOf(world.from.id)).toContain('mailbox.paused_itself');
    // The screen of the mailbox reads what was written.
    const shown = await app.as.viewer.ok('outreach.mailbox_get', { mailbox_id: world.from.id });
    expect(JSON.stringify(shown)).toContain('2 addresses');
  });

  test('a policy block pauses the mailbox, and the address is not to blame', async () => {
    const { one, answer } = await bounced('policy_block');
    const told = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('provider_notices')
        .select(['provider', 'kind', 'org_id', 'state'])
        .where('mailbox_id', '=', world.from.id)
        .execute(),
    );
    expect(told).toEqual([{ provider: 'gmail', kind: 'policy_block', org_id, state: 'new' }]);
    expect(answer.did).toMatchObject({ mailbox_paused: true, do_not_contact: [] });
    expect(await app.find('lead_people', one.person.id)).toMatchObject({ email_check: 'unchecked' });
    expect(await health()).toMatchObject([{ policy_blocks: 1 }]);
  });

  test('a soft one is tried again, and after the third in three days the address is left alone', async () => {
    const { one, answer } = await bounced('soft', { at: hours(-40) });
    expect(answer.did).toMatchObject({ people_stopped: 0, do_not_contact: [] });
    await bounced('soft', { one, at: hours(-20) });
    expect((await app.find('sequence_enrollments', one.enrollment.id))?.state).toBe('waiting');
    const { answer: third } = await bounced('soft', { one, at: hours(-1) });
    expect(third.did).toMatchObject({ people_stopped: 1, messages_cancelled: 1, do_not_contact: [] });
    expect(await app.find('lead_people', one.person.id)).toMatchObject({ email_check: 'risky' });
    expect((await health()).reduce((all, { soft_bounces }) => all + soft_bounces, 0)).toBe(3);
  });

  test('a correction counts it as what it is', async () => {
    await buildMailHealth(app.build, { org_id, mailbox_id: world.from.id, day: '2027-01-12', sent: 7 });
    const { one } = await bounced('soft');
    await app.as.member.ok('thread.kind_set', { thread_id: one.thread.id, kind: 'interested' });
    expect(await health()).toMatchObject([{ sent: 7, soft_bounces: 0, replies_from_people: 1 }]);
  });
});

describe('an automatic answer', () => {
  test.each([
    ['until they are back', '2027-01-20', '2027-01-20T00:00:00.000Z'],
    ['for seven days when no date is given', null, '2027-01-19T09:00:00.000Z'],
    ['for seven days when the date has passed', '2027-01-02', '2027-01-19T09:00:00.000Z'],
  ])('holds the place %s', async (_what, return_date, until) => {
    const { one, answer } = await sorted('out_of_office', { detail: 'away', return_date });
    expect(answer).toMatchObject({
      thread: { state: 'awaiting_reply', reply: { reply_kind: 'out_of_office' } },
      did: { held_until: until, people_stopped: 0, lead_stage: 'in_sequence' },
    });
    expect(await app.find('sequence_enrollments', one.enrollment.id)).toMatchObject({
      state: 'held',
      held_reason: 'out_of_office',
      held_until: new Date(until),
    });
    expect(await eventsOf(one.thread.id)).toEqual(['thread.reply_sorted']);
    expect(await health()).toMatchObject([{ automatic_replies: 1, replies_from_people: 0 }]);
  });

  test('a second note moves the day, and whoever had the last step is not held', async () => {
    const { one } = await sorted('out_of_office', { detail: 'away' });
    const next = await reply(app, one, 'Back later', { happened_at: hours(0.5) });
    await (await sorter()).ok('thread.kind_set', {
      thread_id: one.thread.id,
      message_id: next.id,
      kind: 'out_of_office',
      detail: 'away',
      return_date: '2027-02-01',
    });
    expect(await app.find('sequence_enrollments', one.enrollment.id)).toMatchObject({
      held_until: new Date('2027-02-01T00:00:00Z'),
    });
    const last = await sorted('out_of_office', { detail: 'away' }, { step_sent: 2 });
    expect(last.answer.did.held_until).toBeNull();
    expect(await app.find('sequence_enrollments', last.one.enrollment.id)).toMatchObject({
      state: 'waiting',
    });
  });

  test('an acknowledgement changes nothing', async () => {
    const { one, answer } = await sorted('out_of_office', { detail: 'automatic_acknowledgement' });
    expect(answer.did).toMatchObject({ held_until: null, people_stopped: 0 });
    expect(await app.find('sequence_enrollments', one.enrollment.id)).toMatchObject({ state: 'waiting' });
  });

  test('somebody who left is not written to again at the old address', async () => {
    const { one, answer } = await sorted('out_of_office', {
      detail: 'left_or_new_address',
      named_colleague: 'Ola Vik',
    });
    expect(answer).toMatchObject({
      thread: { reply: { named_colleague: 'Ola Vik' } },
      did: { do_not_contact: [one.email], people_stopped: 1 },
    });
    const { items } = await app.as.member.ok('suppression.list', { limit: 200 });
    expect(items.find(({ value }) => value === one.email)).toMatchObject({ source: 'address_changed' });
  });

  test('does not take a question off the list that still waits', async () => {
    const { one } = await sorted('interested', { detail: 'asks_question' });
    const away = await reply(app, one, 'I am away', { happened_at: hours(0.5) });
    const answer = await (await sorter()).ok('thread.kind_set', {
      thread_id: one.thread.id,
      message_id: away.id,
      kind: 'out_of_office',
      detail: 'away',
    });
    expect(answer.thread.state).toBe('needs_answer');
  });
});

describe('where the thread stands', () => {
  test.each([
    ['an away note', 'out_of_office', 'away'],
    ['a bounce', 'bounce', 'soft'],
  ])(
    'a question still wants an answer when %s that came after it was sorted first',
    async (_what, kind, detail) => {
      const one = await written(app, pad, world);
      const question = await reply(app, one, 'What does it cost?', { happened_at: hours(-2) });
      const note = await reply(app, one, 'I am away', { happened_at: hours(-1) });
      const agent = await sorter();
      await agent.ok('thread.kind_set', {
        thread_id: one.thread.id,
        message_id: note.id,
        kind,
        detail,
      } as never);
      const answer = await agent.ok('thread.kind_set', {
        thread_id: one.thread.id,
        message_id: question.id,
        kind: 'interested',
        detail: 'asks_question',
      });
      expect(answer.thread.state).toBe('needs_answer');
      // The newest message gives the thread its kind, as in the other order.
      expect((await app.find('mail_threads', one.thread.id))?.reply_kind).toBe(kind);
    },
  );

  test('a later message that nobody sorted yet says where the thread stands', async () => {
    const one = await written(app, pad, world);
    const first = await reply(app, one, 'Yes', { happened_at: hours(-2) });
    await reply(app, one, 'Or rather no', { happened_at: hours(-1) });
    const answer = await (await sorter()).ok('thread.kind_set', {
      thread_id: one.thread.id,
      message_id: first.id,
      kind: 'interested',
    });
    expect(answer.thread.state).toBe('awaiting_reply');
  });

  test('an answer that leaves at this moment is not called back', async () => {
    const { one, message } = await sorted('interested', { detail: 'asks_question' });
    const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad });
    const request = await buildApproval(app.build, {
      org_id,
      product_id: pad,
      operation: 'thread.reply_send',
      record_kind: 'mail_thread',
      record_id: one.thread.id,
      draft_version_id: version.id,
      state: 'approved',
      decided_at: app.build.at(),
      decided_channel: 'app',
      decided_by: people.dana.membershipId,
      decided_session_id: missing,
      use_by: app.build.at(3_600_000),
      sending_since: app.clock.now(),
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('mail_threads')
        .set({ state: 'answer_waiting', draft_id: draft.id, approval_id: request.id })
        .where('id', '=', one.thread.id)
        .execute(),
    );
    expect(
      await app.as.member.refused('thread.kind_set', {
        thread_id: one.thread.id,
        message_id: message.id,
        kind: 'not_now',
      }),
    ).toMatchObject({ reason: 'state', next: { operation: 'thread.get' } });
    expect((await app.find('mail_messages', message.id))?.reply_kind).toBe('interested');

    const next = await reply(app, one, 'And for two?', { happened_at: hours(0.5) });
    const answer = await (await sorter()).ok('thread.kind_set', {
      thread_id: one.thread.id,
      message_id: next.id,
      kind: 'interested',
      detail: 'asks_question',
    });
    expect(answer).toMatchObject({ kind: 'interested', thread: { state: 'answer_waiting' } });
    expect((await app.find('approvals', request.id))?.state).toBe('approved');
    expect((await app.find('drafts', draft.id))?.state).toBe(draft.state);
  });

  test('an answer that waits is withdrawn when the message it answers is no longer the last', async () => {
    const { one } = await sorted('interested', { detail: 'asks_question' });
    const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad });
    const request = await buildApproval(app.build, {
      org_id,
      product_id: pad,
      operation: 'thread.reply_send',
      record_kind: 'mail_thread',
      record_id: one.thread.id,
      draft_version_id: version.id,
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('mail_threads')
        .set({ state: 'answer_waiting', draft_id: draft.id, approval_id: request.id })
        .where('id', '=', one.thread.id)
        .execute(),
    );
    const next = await reply(app, one, 'Never mind, we bought another one', { happened_at: hours(0.5) });
    const answer = await (await sorter()).ok('thread.kind_set', {
      thread_id: one.thread.id,
      message_id: next.id,
      kind: 'not_now',
      detail: 'declines',
      confidence: 0.9,
    });
    expect(answer.thread.state).toBe('handled');
    expect(await app.find('approvals', request.id)).toMatchObject({
      state: 'cancelled',
      cancel_reason: 'A new message arrived',
    });
  });

  test('an older message, and one in a closed thread, move nothing', async () => {
    const one = await written(app, pad, world);
    const old = await reply(app, one, 'Yes', { happened_at: hours(-2) });
    await buildMailMessage(app.build, {
      org_id,
      thread_id: one.thread.id,
      direction: 'outbound',
      happened_at: hours(-1),
    });
    const first = await (await sorter()).ok('thread.kind_set', {
      thread_id: one.thread.id,
      message_id: old.id,
      kind: 'interested',
    });
    expect(first).toMatchObject({ changed: true, thread: { state: 'awaiting_reply' } });
    const closed = await written(app, pad, world, { thread: { state: 'closed', closed_at: hours(-1) } });
    await reply(app, closed, 'Yes');
    expect(
      await app.as.member.ok('thread.kind_set', { thread_id: closed.thread.id, kind: 'interested' }),
    ).toMatchObject({ kind: 'interested', thread: { state: 'closed' } });
  });

  test('refuses what cannot be sorted', async () => {
    const one = await written(app, pad, world);
    const refused = (input: object) =>
      app.as.member.refused('thread.kind_set', { thread_id: one.thread.id, kind: 'interested', ...input });
    expect(await refused({})).toMatchObject({ reason: 'state' });
    await reply(app, one, 'Yes');
    expect(await refused({ kind: null })).toMatchObject({ field: 'kind' });
    expect(await refused({ detail: 'hard' })).toMatchObject({ field: 'detail' });
    expect(await refused({ message_id: missing })).toMatchObject({ reason: 'not_found' });
    const ours = (await app.as.viewer.ok('thread.get', { thread_id: one.thread.id })).messages[0]?.id;
    expect(await refused({ message_id: ours })).toMatchObject({ field: 'message_id' });
    expect(await refused({ thread_id: missing })).toMatchObject({ reason: 'not_found' });
    expect(
      (
        await (
          await sorter()
        ).refused('thread.kind_set', {
          thread_id: one.thread.id,
          kind: null,
          detail: 'hard',
        })
      ).field,
    ).toBe('detail');
    const foreign = await app.platformAgent('supervisor', {
      productId: (await buildProduct(app.build, { org_id })).id,
    });
    expect(
      (await foreign.refused('thread.kind_set', { thread_id: one.thread.id, kind: 'interested' })).reason,
    ).toBe('scope');
  });
});
