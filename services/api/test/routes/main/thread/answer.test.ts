import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildApproval, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildLeadPerson, buildSuppression } from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { asJob } from '../../../../src/domain/machines/call.ts';
import { deskFor, finishReading } from '../../../../src/domain/release/index.ts';
import { eventsOf } from '../lead/world.ts';
import { mailVenue, missing, noteVersion } from '../outreach/world.ts';
import { answerDraft, asking, reply, running, written } from './world.ts';

let app: TestApp;
let pad: string;
let other: string;
let email: string;
let world: Awaited<ReturnType<typeof running>>;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
  email = (await mailVenue(app)).id;
  world = await running(app, pad);
});
afterAll(() => app.close());

const body = 'It is free for one person. A team pays per seat.';
const stateOf = async (id: string) => (await app.find('mail_threads', id))?.state;
const move = (id: string, state: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('mail_threads')
      .set({ state, closed_at: state === 'closed' ? app.clock.now() : null })
      .where('id', '=', id)
      .execute(),
  );
const send = (thread_id: string, input: object = {}) =>
  app.as.member.call('thread.reply_send', { thread_id, ...input });
async function ask(thread_id: string, input: object = {}): Promise<string> {
  const answer = await send(thread_id, input);
  if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
  return answer.approval.id;
}
/** Somebody who asked a question, with an answer that passed its checks. */
async function answered(values: object = {}, given: Parameters<typeof answerDraft>[4] = {}) {
  const one = await asking(app, pad, world, values);
  return { ...one, ...(await answerDraft(app, pad, email, one, given)) };
}

describe('thread.reply_draft', () => {
  test('saves a text as the answer of the thread, and the next one as its next version', async () => {
    const one = await asking(app, pad, world);
    const thread_id = one.thread.id;
    const first = await app.as.member.ok('thread.reply_draft', { thread_id, body, language: 'en' });
    expect(first).toMatchObject({
      run: null,
      requests_withdrawn: 0,
      thread: { id: thread_id, state: 'needs_answer', answer: { draft_id: first.draft_id, version: 1 } },
    });
    expect(await app.find('drafts', first.draft_id ?? '')).toMatchObject({
      title: 'Re: A note',
      text_kind: 'email_answer',
      mail_thread_id: thread_id,
      lead_person_id: one.person.id,
      mailbox_id: world.from.id,
      venue_id: email,
      product_id: pad,
    });
    expect(await app.find('draft_versions', first.draft_version_id ?? '')).toMatchObject({
      body,
      version: 1,
    });
    const second = await app.as.member.ok('thread.reply_draft', { thread_id, body: 'It is free.' });
    expect(second.draft_id).toBe(first.draft_id);
    expect(second.thread.answer).toMatchObject({ version: 2, version_id: second.draft_version_id });
  });

  test('a new text takes back the request for the one before', async () => {
    const one = await answered();
    const approval_id = await ask(one.thread.id);
    const saved = await app.as.member.ok('thread.reply_draft', { thread_id: one.thread.id, body });
    expect(saved).toMatchObject({
      draft_id: one.draft.id,
      requests_withdrawn: 1,
      thread: { state: 'needs_answer' },
    });
    expect((await app.find('approvals', approval_id))?.state).toBe('cancelled');
  });

  test('no agent touches an answer that a person said yes to, and nobody one that is leaving', async () => {
    const one = await answered();
    const approval_id = await ask(one.thread.id);
    await app.approve(approval_id);
    const agent = await app.platformAgent('supervisor', { productId: pad });
    const input = { thread_id: one.thread.id, body };
    expect((await agent.call('thread.reply_draft', input)).status).toBe('refused');
    expect((await app.find('approvals', approval_id))?.state).toBe('approved');
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('approvals')
        .set({ sending_since: app.clock.now() })
        .where('id', '=', approval_id)
        .execute(),
    );
    expect(await app.as.member.refused('thread.reply_draft', input)).toMatchObject({ reason: 'state' });
    expect(await app.as.member.refused('thread.close', { thread_id: one.thread.id })).toMatchObject({
      reason: 'state',
    });
  });

  test('starts a new draft after one that was sent', async () => {
    const one = await answered({}, { draft: { state: 'sent', sent_at: app.clock.now() } });
    const saved = await app.as.member.ok('thread.reply_draft', { thread_id: one.thread.id, body });
    expect(saved.draft_id).not.toBe(one.draft.id);
  });

  test('without a text it sends the Outreach agent out once', async () => {
    const one = await asking(app, pad, world);
    const input = { thread_id: one.thread.id, note: 'Keep it short' };
    const first = await app.as.member.ok('thread.reply_draft', input);
    expect(first).toMatchObject({ draft_id: null, draft_version_id: null, run: { was_running: false } });
    expect(await app.find('runs', first.run?.run_id ?? '')).toMatchObject({
      agent_type: 'outreach',
      product_id: pad,
      trigger: 'person',
    });
    expect((await app.as.member.ok('thread.reply_draft', input)).run).toEqual({
      run_id: first.run?.run_id,
      was_running: true,
    });
    const another = await asking(app, pad, world);
    const next = await app.as.member.ok('thread.reply_draft', { thread_id: another.thread.id });
    expect(next.run?.run_id).not.toBe(first.run?.run_id);
  });

  test('refuses a thread in which nothing is to be answered', async () => {
    const refused = async (thread_id: string) =>
      app.as.member.refused('thread.reply_draft', { thread_id, body });
    const silent = await written(app, pad, world);
    expect(await refused(silent.thread.id)).toMatchObject({ reason: 'state' });
    const one = await asking(app, pad, world);
    for (const [state, operation] of [
      ['closed', undefined],
      ['needs_reading', 'thread.kind_set'],
      ['handled', 'thread.get'],
    ] as const) {
      await move(one.thread.id, state);
      const answer = await refused(one.thread.id);
      expect(answer.reason, state).toBe('state');
      if (operation !== undefined) expect(answer.next?.operation, state).toBe(operation);
    }
    const optedOut = await asking(app, pad, world, { reply_kind: 'unsubscribe', reply_detail: null });
    const listed = await asking(app, pad, world);
    await buildSuppression(app.build, { org_id, value: listed.email });
    for (const { thread } of [optedOut, listed]) {
      expect(await refused(thread.id)).toMatchObject({ reason: 'guardrail', field: 'do_not_contact' });
    }
    expect(await refused(missing)).toMatchObject({ reason: 'not_found' });
  });

  test('no agent drafts an answer to terms before a person decides', async () => {
    const one = await asking(app, pad, world, { reply_detail: 'names_terms' });
    const agent = await app.platformAgent('supervisor', { productId: pad });
    const input = { thread_id: one.thread.id, body };
    expect((await agent.call('thread.reply_draft', input)).status).toBe('refused');
    await app.as.member.ok('thread.reply_draft', input);
    await agent.ok('thread.reply_draft', { ...input, body: 'Shorter.' });
    const stranger = await app.platformAgent('supervisor', { productId: other });
    expect((await stranger.call('thread.reply_draft', input)).status).toBe('refused');
  });
});

describe('thread.reply_send', () => {
  test('asks for this text to whoever wrote, and with the yes hands it to the sender', async () => {
    const one = await answered({ from_address: 'Ada@home.example' });
    const thread_id = one.thread.id;
    const approval_id = await ask(thread_id, { note: 'She asked today' });
    expect(await app.find('approvals', approval_id)).toMatchObject({
      operation: 'thread.reply_send',
      standing_kind: 'email_answer',
      record_kind: 'mail_thread',
      record_id: thread_id,
      asked_note: 'She asked today',
      sends_total: 1,
      payload: {
        draft_version_id: one.version.id,
        thread_id,
        answers_message_id: one.message.id,
        mailbox: { id: world.from.id },
        person: { id: one.person.id },
        lead: { id: one.lead.id },
        to: 'ada@home.example',
        subject: 'Re: A note',
        body: one.version.body,
      },
    });
    expect(await stateOf(thread_id)).toBe('answer_waiting');
    expect(await ask(thread_id), 'asked again it is the same request').toBe(approval_id);
    expect(app.fakes.jobs.of('send.approved')).toHaveLength(0);

    await app.approve(approval_id);
    expect(await app.runApproved(approval_id)).toMatchObject({
      status: 'ok',
      data: { approval_id, thread_id, draft_id: one.draft.id, to: 'ada@home.example' },
    });
    expect(app.fakes.jobs.of('send.approved').at(-1)).toMatchObject({
      payload: { approval_id },
      key: `send.approved:${approval_id}`,
      queue: `mailbox:${world.from.id}`,
    });
    expect(await app.find('mail_threads', thread_id)).toMatchObject({ state: 'answer_waiting', approval_id });
  });

  test('takes the newest version of the answer of this thread, and no other', async () => {
    const one = await answered();
    const second = await noteVersion(app, one.draft, 2);
    const strange = await answered();
    const refused = (input: object) =>
      app.as.member.refused('thread.reply_send', { thread_id: one.thread.id, ...input });
    expect(await refused({ draft_version_id: one.version.id })).toMatchObject({ reason: 'state' });
    expect(await refused({ draft_version_id: strange.version.id })).toMatchObject({
      reason: 'invalid',
      field: 'draft_version_id',
    });
    expect(await refused({ draft_id: strange.draft.id })).toMatchObject({
      reason: 'invalid',
      field: 'draft_id',
    });
    const approval_id = await ask(one.thread.id, { draft_id: one.draft.id, draft_version_id: second.id });
    expect((await app.find('approvals', approval_id))?.draft_version_id).toBe(second.id);
    const bare = await asking(app, pad, world);
    expect(await app.as.member.refused('thread.reply_send', { thread_id: bare.thread.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'thread.reply_draft' },
    });
  });

  test('refuses an answer to what they wrote before', async () => {
    const one = await answered();
    app.clock.advance(60_000);
    await reply(app, one, 'And for ten people?', {
      created_at: app.clock.now(),
      happened_at: app.clock.now(),
    });
    expect(await app.as.member.refused('thread.reply_send', { thread_id: one.thread.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'thread.reply_draft' },
    });
  });

  test('a message that arrives before the yes takes the request back and makes the draft stale', async () => {
    const one = await answered();
    const approval_id = await ask(one.thread.id);
    app.clock.advance(60_000);
    const message = await reply(app, one, 'And for ten people?', {
      created_at: app.clock.now(),
      happened_at: app.clock.now(),
    });
    await app.job('mail.sync').ok('thread.kind_set', {
      thread_id: one.thread.id,
      message_id: message.id,
      kind: 'interested',
      detail: 'asks_question',
      confidence: 0.95,
    });
    expect((await app.find('approvals', approval_id))?.state).toBe('cancelled');
    expect(await stateOf(one.thread.id)).toBe('needs_answer');
    expect(await app.find('drafts', one.draft.id)).toMatchObject({
      state: 'stale',
      stale_reason: 'A new message arrived in the thread',
    });
    expect(await eventsOf(app, one.draft.id)).toContain('draft.stale');
  });

  test('a person who corrects the kind of a reply does not spoil its answer', async () => {
    const one = await answered();
    await app.as.member.ok('thread.kind_set', {
      thread_id: one.thread.id,
      kind: 'interested',
      detail: 'wants_to_go_on',
    });
    expect((await app.find('drafts', one.draft.id))?.state).toBe('ready');
  });

  test('a short thanks to a Not now can be asked for, though the thread needed nobody', async () => {
    const one = await answered({ reply_kind: 'not_now', reply_detail: 'declines' });
    await move(one.thread.id, 'handled');
    await ask(one.thread.id);
    expect(await stateOf(one.thread.id)).toBe('answer_waiting');
  });

  test('refuses once the person was taken out, and an agent of another product', async () => {
    const one = await answered();
    const agent = await app.platformAgent('supervisor', { productId: other });
    expect((await agent.call('thread.reply_send', { thread_id: one.thread.id })).status).toBe('refused');
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('lead_people')
        .set({ removed_at: app.clock.now() })
        .where('id', '=', one.person.id)
        .execute(),
    );
    expect(await app.as.member.refused('thread.reply_send', { thread_id: one.thread.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'lead.person_add' },
    });
  });

  test('is asked again before it leaves: a yes to an answer that was overtaken sends nothing', async () => {
    const one = await answered();
    const approval_id = await ask(one.thread.id);
    await app.approve(approval_id);
    app.clock.advance(60_000);
    await reply(app, one, 'Wait.', { created_at: app.clock.now(), happened_at: app.clock.now() });
    const queued = app.fakes.jobs.of('send.approved').length;
    expect((await app.runApproved(approval_id)).status).toBe('refused');
    expect(app.fakes.jobs.of('send.approved')).toHaveLength(queued);
  });
});

describe('thread.close', () => {
  test('takes it off the list with the answer that was not sent, once', async () => {
    const one = await answered();
    const approval_id = await ask(one.thread.id);
    const input = { thread_id: one.thread.id };
    expect(await app.as.member.ok('thread.close', input)).toMatchObject({
      requests_withdrawn: 1,
      draft_discarded: true,
      thread: {
        state: 'closed',
        answer: null,
        closed: { by: { name: 'Lin Wei' } },
        lead: { stage: 'in_sequence' },
      },
    });
    expect((await app.find('approvals', approval_id))?.state).toBe('cancelled');
    expect((await app.find('drafts', one.draft.id))?.state).toBe('discarded');
    expect(await eventsOf(app, one.thread.id)).toContain('thread.closed');
    expect(await app.as.member.ok('thread.close', input)).toMatchObject({
      requests_withdrawn: 0,
      draft_discarded: false,
    });
    expect((await eventsOf(app, one.thread.id)).filter((name) => name === 'thread.closed')).toHaveLength(1);
  });

  test('not interested: the lead is closed with it', async () => {
    for (const [detail, reason] of [
      ['declines', 'declined'],
      ['wrong_person', 'wrong_person'],
    ] as const) {
      const one = await asking(app, pad, world);
      const thread_id = one.thread.id;
      await app.as.member.ok('thread.kind_set', { thread_id, kind: 'not_now', detail });
      expect((await app.as.member.ok('thread.close', { thread_id })).thread.lead.stage).toBe('closed');
      expect((await app.find('leads', one.lead.id))?.closed_reason).toBe(reason);
    }
    const later = await asking(app, pad, world, { reply_kind: 'not_now', reply_detail: 'later' });
    await app.as.member.ok('thread.close', { thread_id: later.thread.id });
    expect((await app.find('leads', later.lead.id))?.stage).not.toBe('closed');
  });

  test('a request of an older draft of the thread goes too', async () => {
    const one = await asking(app, pad, world);
    const request = await buildApproval(app.build, {
      org_id,
      product_id: pad,
      operation: 'thread.reply_send',
      record_kind: 'mail_thread',
      record_id: one.thread.id,
    });
    expect((await app.as.member.ok('thread.close', { thread_id: one.thread.id })).requests_withdrawn).toBe(1);
    expect((await app.find('approvals', request.id))?.state).toBe('cancelled');
  });
});

describe('the breakpoint for a new person', () => {
  const set = (breakpoints: object) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('org_settings')
        .set({ breakpoints: JSON.stringify(breakpoints) as never })
        .where('org_id', '=', org_id)
        .execute(),
    );
  const writtenAt = (id: string, last_written_at: Date | null) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('lead_people').set({ last_written_at }).where('id', '=', id).execute(),
    );
  const whyItWaits = async (thread_id: string) => {
    const answer = await app.agent.operate.call('thread.reply_send', { thread_id });
    if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
    return (await app.find('approvals', answer.approval.id))?.breakpoint;
  };

  test('looks at whom the answer goes to, and never at a text that is only written', async () => {
    await set({ new_person: { set_by: null, set_at: '2027-01-12T09:00:00.000Z' } });
    try {
      // Nobody has written to the colleague yet, and no answer goes there.
      const known = await written(app, pad, world, { thread: { state: 'needs_answer' }, colleague: true });
      await writtenAt(known.person.id, app.build.at(-60_000));
      await reply(app, known, 'What does it cost?');
      const draft = { thread_id: known.thread.id, body, language: 'en' };
      expect((await app.agent.operate.call('thread.reply_draft', draft)).status).toBe('ok');

      const answers = await answered();
      await buildLeadPerson(app.build, { org_id, lead_id: answers.lead.id, name: 'Bo Lie' });
      await writtenAt(answers.person.id, app.build.at(-60_000));
      expect(await whyItWaits(answers.thread.id)).toBeNull();

      const unknown = await answered();
      await writtenAt(unknown.person.id, null);
      expect(await whyItWaits(unknown.thread.id)).toBe('new_person');
    } finally {
      await set({});
    }
  });
});

describe('thread.reply_send under a standing approval', () => {
  /** A product of its own that may answer questions by itself, unless `isGiven` is false. */
  async function alone(values: object = {}, isGiven = true) {
    const product = (await buildProduct(app.build, { org_id })).id;
    const own = await running(app, product);
    const one = await asking(app, product, own, { sort_confidence: '0.9', ...values });
    const { version, draft } = await answerDraft(app, product, email, one);
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id: product,
      venue_id: email,
      kind: 'email_answer',
      mailbox_id: own.from.id,
      caps: { per_day: 5 },
      scope: { campaign: null, reply_details: ['asks_question'] },
      examples: JSON.stringify([{}, {}, {}]),
      ...(isGiven
        ? {
            state: 'active',
            given_by: people.dana.membershipId,
            given_at: app.build.at(),
            starts_at: app.build.at(),
          }
        : {}),
    });
    const agent = await app.platformAgent('supervisor', { productId: product });
    const release = () => agent.call('thread.reply_send', { thread_id: one.thread.id });
    return { ...one, version, draft, standing, own, release };
  }
  /** What the job of the second reader does with its answer. */
  const readAgain = (draft_version_id: string, standing_approval_id: string) => {
    const { api } = app.main;
    return asJob(
      { database: api.database, clock: app.clock, ids: api.ids, jobs: api.ports.jobs },
      { server: 'main', orgId: org_id, jobKind: 'release.second_reader' },
      (call) =>
        finishReading(
          deskFor(call, api.ports.machines, api.config.hard),
          { draft_version_id, standing_approval_id },
          { said: 'agreed' },
        ),
    );
  };

  test('an answer inside it is released once the second reader agreed, and names what it left under', async () => {
    const one = await alone();
    const asked = await one.release();
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    expect(await app.find('approvals', asked.approval.id)).toMatchObject({
      waits_because: 'second_reader',
      second_reader: 'not_run',
      held_under_id: one.standing.id,
    });
    const { released } = await readAgain(one.version.id, one.standing.id);
    expect(released).toHaveLength(1);
    const [approval_id = ''] = released;
    expect(await app.runApproved(approval_id)).toMatchObject({
      status: 'ok',
      data: { approval_id, thread_id: one.thread.id, draft_version_id: one.version.id, to: one.email },
    });
    expect(app.fakes.jobs.of('send.approved').at(-1)).toMatchObject({
      key: `send.approved:${approval_id}`,
      queue: `mailbox:${one.own.from.id}`,
    });
    expect(await app.find('mail_threads', one.thread.id)).toMatchObject({
      state: 'answer_waiting',
      approval_id,
    });
    expect((await app.find('drafts', one.draft.id))?.state).toBe('approved');
    // Whoever asks for it once more is told the same. Both queue the job under one key, so it leaves once.
    expect(await one.release()).toMatchObject({
      status: 'released',
      released_under: { approval_id, standing_approval_id: one.standing.id },
    });
    const keys = app.fakes.jobs.of('send.approved').filter(({ payload }) => {
      return (payload as { approval_id: string }).approval_id === approval_id;
    });
    expect(new Set(keys.map(({ key }) => key)).size).toBe(1);
  });

  test.each([
    ['nobody gave one', {}, false, 'no_standing'],
    ['the detail of the reply is not in it', { reply_detail: 'wants_to_go_on' }, true, 'no_standing'],
    ['the Sorter was not sure', { sort_confidence: '0.69' }, true, 'no_standing'],
    ['the reply is hostile', { is_hostile: true }, true, 'never_standing'],
    ['the reply is a complaint', { is_complaint: true }, true, 'never_standing'],
  ])('waits for a person where %s', async (_what, values, isGiven, waits_because) => {
    const one = await alone(values, isGiven);
    const asked = await one.release();
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    expect(await app.find('approvals', asked.approval.id)).toMatchObject({ state: 'pending', waits_because });
    expect((await readAgain(one.version.id, one.standing.id)).released).toEqual([]);
    expect((await one.release()).status).toBe('pending_approval');
  });
});

describe('the answer that was drafted', () => {
  test('says what the run that wrote it cost', async () => {
    const one = await answered();
    const run = await buildRun(app.build, {
      org_id,
      product_id: pad,
      agent_type: 'outreach',
      spent_micros: 12_300,
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('draft_versions')
        .set({ run_id: run.id })
        .where('draft_id', '=', one.draft.id)
        .execute(),
    );
    const { answer } = await app.as.viewer.ok('thread.get', { thread_id: one.thread.id });
    expect(answer?.cost_micros).toBe(12_300);
    await app.as.member.ok('thread.reply_draft', { thread_id: one.thread.id, body });
    const { answer: own } = await app.as.viewer.ok('thread.get', { thread_id: one.thread.id });
    expect(own).toMatchObject({ version: 2, cost_micros: null });
  });
});
