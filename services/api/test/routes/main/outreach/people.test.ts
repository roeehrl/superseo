import { createTestApp, type TestApp } from '@superseo/api/testing';
import {
  buildLeadPerson,
  buildSequenceEnrollment,
  buildSuppression,
} from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  complete,
  dayMs,
  mailbox,
  mailVenue,
  missing,
  noteDraft,
  optOut,
  org_id,
  person,
  sequence,
  started,
  studio,
  withOptOutHost,
} from './world.ts';

let app: TestApp;
let pad: string;
let other: string;
let email: string;
beforeAll(async () => {
  app = await createTestApp();
  withOptOutHost(app);
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
  email = (await mailVenue(app)).id;
});
afterAll(() => app.close());

const enroll = (sequence_id: string, input: object) =>
  app.as.member.ok('outreach.sequence_enroll', { sequence_id, ...input });
const refused = (sequence_id: string, input: object) =>
  app.as.member.refused('outreach.sequence_enroll', { sequence_id, ...input });
const messagesOf = (enrollment_id: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('sequence_messages')
      .selectAll()
      .where('enrollment_id', '=', enrollment_id)
      .orderBy('position')
      .execute(),
  );
const ago = (days: number) => new Date(app.clock.now().getTime() - days * dayMs);

describe('outreach.sequence_enroll', () => {
  test('puts the first person of a lead in, with every email written for them', async () => {
    const of = await sequence(app, pad, { opt_out_line: optOut });
    const to = await studio(app, pad);
    await buildLeadPerson(app.build, { org_id, lead_id: to.lead.id, name: 'Second' });
    const line = 'The ferry timetable you built is a lovely detail.';
    const answer = await enroll(of.id, {
      lead_id: to.lead.id,
      personal_line: line,
      lead_fact_id: to.fact.id,
    });
    expect(answer).toMatchObject({
      sequence_id: of.id,
      left_out: [],
      people_in_it: 1,
      added: [{ person: { id: to.person.id }, lead: { id: to.lead.id, name: to.lead.name }, was_in: false }],
    });
    const messages = await messagesOf(answer.added[0]?.enrollment_id ?? '');
    expect(messages).toMatchObject([
      {
        position: 1,
        state: 'planned',
        subject: `A note for ${to.lead.name}`,
        variable_line: line,
        lead_fact_id: to.fact.id,
        line_author_kind: 'person',
        suggested_line: null,
      },
      { position: 2, state: 'planned', subject: null, body: `One more thing.\n\n${optOut}` },
    ]);
    expect(messages[0]?.body).toContain(line);
    expect((await app.find('leads', to.lead.id))?.stage).toBe('qualified');
  });

  test('an own link to opt out stands in every email of a mailbox that has a host for it', async () => {
    const from = await mailbox(app, { opt_out_host: 'mail.codonic.example' });
    const of = await sequence(app, pad, { mailbox_id: from.id, opt_out_line: 'Stop these emails:' });
    const to = await studio(app, pad);
    const { added } = await enroll(of.id, { lead_id: to.lead.id });
    const id = added[0]?.enrollment_id ?? '';
    const [first, second] = await messagesOf(id);
    const link = /https:\/\/mail\.codonic\.example\/u\/[\w-]{32}$/.exec(first?.body ?? '')?.[0];
    expect(link).toBeDefined();
    expect(second?.body.endsWith(`Stop these emails: ${link}`)).toBe(true);
    expect(first?.opt_out_token_id).toBe(second?.opt_out_token_id);
    expect(await app.find('opt_out_tokens', first?.opt_out_token_id ?? '')).toMatchObject({
      address: to.person.email,
      mailbox_id: from.id,
    });
    // Another text keeps the link that the person may have by now.
    await app.as.member.ok('outreach.sequence_update', { sequence_id: of.id, opt_out_line: 'No more?' });
    const [again] = await messagesOf(id);
    expect(again?.body.endsWith(`No more? ${link}`)).toBe(true);
    expect(again?.opt_out_token_id).toBe(first?.opt_out_token_id);
  });

  test('a second call writes the sentence of somebody who is in it, and keeps what an agent had written', async () => {
    const of = await sequence(app, pad);
    const to = await studio(app, pad);
    const supervisor = await app.platformAgent('supervisor', { productId: pad });
    await supervisor.ok('outreach.sequence_enroll', {
      sequence_id: of.id,
      lead_id: to.lead.id,
      personal_line: 'Written by the agent.',
      lead_fact_id: to.fact.id,
    });
    const { added, people_in_it } = await enroll(of.id, {
      person_id: to.person.id,
      personal_line: 'Written by a person.',
      lead_fact_id: to.fact.id,
    });
    expect(added).toMatchObject([{ was_in: true }]);
    expect(people_in_it).toBe(1);
    expect((await messagesOf(added[0]?.enrollment_id ?? ''))[0]).toMatchObject({
      variable_line: 'Written by a person.',
      suggested_line: 'Written by the agent.',
    });
    expect((await refused(of.id, { person_id: to.person.id })).reason).toBe('limit');
  });

  test('a list puts in whoever can be, and says why of everybody else', async () => {
    const of = await sequence(app, pad);
    const [good, blocked, unread] = [
      await studio(app, pad),
      await studio(app, pad),
      await studio(app, pad, { stage: 'found' }),
    ];
    await buildSuppression(app.build, { org_id, value: blocked.person.email ?? '' });
    const answer = await enroll(of.id, {
      people: [
        { lead_id: good.lead.id },
        { lead_id: blocked.lead.id },
        { person_id: unread.person.id },
        { lead_id: missing },
        {},
      ],
    });
    expect(answer.added.map(({ person }) => person.id)).toEqual([good.person.id]);
    expect(answer.left_out.map(({ why }) => why)).toEqual([
      expect.stringContaining('do-not-contact list'),
      expect.stringContaining('qualified'),
      expect.any(String),
      'Neither a lead nor a person was named.',
    ]);
    const none = await app.as.member.call('outreach.sequence_enroll', {
      sequence_id: of.id,
      people: [{ lead_id: blocked.lead.id }],
    });
    expect(none).toMatchObject({ status: 'ok', data: { added: [], people_in_it: 1 } });
  });

  test('refuses what does not belong in it, and says what', async () => {
    const of = await sequence(app, pad);
    const cases: [string, Promise<{ lead: { id: string } }>, string, RegExp][] = [
      ['another product', studio(app, other), 'invalid', /another product/],
      ['another kind', studio(app, pad, { kind: 'editor' }), 'invalid', /editor/],
      ['not qualified', studio(app, pad, { stage: 'found' }), 'state', /qualified/],
      ['in conversation', studio(app, pad, { stage: 'in_conversation' }), 'state', /qualified/],
      ['no address', studio(app, pad, {}, { email: null, email_source_url: null }), 'invalid', /address/],
      ['no source', studio(app, pad, {}, { email_source_url: null }), 'invalid', /published/],
      ['a bad address', studio(app, pad, {}, { email_check: 'bad' }), 'invalid', /check/],
      ['written to', studio(app, pad, {}, { last_written_at: ago(89) }), 'limit', /was written to/],
    ];
    for (const [what, made, reason, text] of cases) {
      const answer = await refused(of.id, { lead_id: (await made).lead.id });
      expect(answer.reason, what).toBe(reason);
      expect(answer.next?.text, what).toMatch(text);
    }
    const long = await studio(app, pad, {}, { last_written_at: ago(91) });
    expect((await enroll(of.id, { lead_id: long.lead.id })).added).toHaveLength(1);
    const known = await studio(app, pad, {}, { email_source_url: null, known_contact_at: ago(400) });
    expect((await enroll(of.id, { lead_id: known.lead.id })).added).toHaveLength(1);
  });

  test('refuses a third person of a lead, an address that is in another sequence, and one with a note on its way', async () => {
    const of = await sequence(app, pad);
    const { lead, person: first } = await studio(app, pad);
    await enroll(of.id, { person_id: first.id });
    const more = async (values: object = {}) =>
      buildLeadPerson(app.build, { org_id, lead_id: lead.id, ...values });
    await enroll(of.id, { person_id: (await more()).id });
    expect((await refused(of.id, { person_id: (await more()).id })).next?.text).toContain('the most');

    const second = await sequence(app, other);
    const same = await studio(app, other, {}, { email: first.email });
    const taken = await refused(second.id, { lead_id: same.lead.id });
    expect(taken.reason).toBe('limit');
    expect(taken.next?.text).toContain('one at a time');
    // An agent of one product is not told the name of a sequence of another.
    const agent = await app.platformAgent('supervisor', { productId: other });
    const said = await agent.refused('outreach.sequence_enroll', {
      sequence_id: second.id,
      lead_id: same.lead.id,
    });
    expect(said.next?.text).not.toContain(of.name);

    const note = await noteDraft(app, pad, email);
    await app.as.member.call('outreach.note_send', { draft_version_id: note.version.id });
    expect((await refused(of.id, { lead_id: note.lead.id })).next?.text).toContain('on its way');
  });

  test('refuses a fact of another lead, a sentence without a text for it, and a call that names nobody', async () => {
    const of = await sequence(app, pad);
    const [one, two] = [await studio(app, pad), await studio(app, pad)];
    const line = { personal_line: 'A sentence.' };
    expect((await refused(of.id, { lead_id: one.lead.id, ...line, lead_fact_id: two.fact.id })).reason).toBe(
      'not_found',
    );
    expect((await refused(of.id, { lead_id: one.lead.id, lead_fact_id: one.fact.id })).field).toBe(
      'personal_line',
    );
    // The sentence is written from one public fact, so it names it.
    expect(await refused(of.id, { lead_id: one.lead.id, ...line })).toMatchObject({
      reason: 'invalid',
      field: 'lead_fact_id',
    });
    const empty = await app.as.member.ok('outreach.sequence_create', { product_id: pad, lead_kind: 'buyer' });
    expect(
      (await refused(empty.id, { lead_id: one.lead.id, ...line, lead_fact_id: one.fact.id })).field,
    ).toBe('personal_line');
    expect((await refused(of.id, {})).field).toBe('people');
    expect((await refused(of.id, { lead_id: one.lead.id, people: [{ lead_id: two.lead.id }] })).field).toBe(
      'people',
    );
    expect((await refused(of.id, { lead_id: missing })).reason).toBe('not_found');
    expect((await refused(missing, { lead_id: one.lead.id })).reason).toBe('not_found');
  });

  test('counts whoever it wrote to, also after their emails ended', async () => {
    const of = await sequence(app, pad);
    const { lead, person: next } = await studio(app, pad);
    for (const step_sent of [1, 2]) {
      const human = await buildLeadPerson(app.build, { org_id, lead_id: lead.id });
      await buildSequenceEnrollment(app.build, {
        org_id,
        sequence_id: of.id,
        lead_id: lead.id,
        lead_person_id: human.id,
        state: 'done',
        step_sent,
      });
    }
    expect(await refused(of.id, { person_id: next.id })).toMatchObject({ reason: 'limit' });
    // Somebody who was taken out before anything was sent takes no place.
    const second = await sequence(app, pad);
    const human = await buildLeadPerson(app.build, { org_id, lead_id: lead.id });
    await buildSequenceEnrollment(app.build, {
      org_id,
      sequence_id: second.id,
      lead_id: lead.id,
      lead_person_id: human.id,
      state: 'stopped',
      stopped_reason: 'removed',
      step_sent: 0,
    });
    expect((await enroll(second.id, { person_id: next.id })).people_in_it).toBe(1);
  });

  test('without a host of its own, the link to opt out is at the host of the platform', async () => {
    const of = await sequence(app, pad, { mailbox_id: (await mailbox(app)).id });
    const to = await studio(app, pad);
    const { added } = await enroll(of.id, { lead_id: to.lead.id });
    const messages = await messagesOf(added[0]?.enrollment_id ?? '');
    for (const { body, opt_out_token_id } of messages) {
      expect(body).toMatch(/\n\nUnsubscribe with one click: https:\/\/api\.superseo\.example\/u\/[\w-]{32}$/);
      expect(opt_out_token_id).not.toBeNull();
    }
    expect(messages).toHaveLength(2);
  });

  test('is for a draft: nobody joins one that waits or runs', async () => {
    const { lead } = await studio(app, pad);
    const waits = await sequence(app, pad, { state: 'waiting_for_approval' });
    const runs = await sequence(app, pad, { state: 'running', mailbox_id: (await mailbox(app)).id });
    expect(await refused(waits.id, { lead_id: lead.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'approval.cancel' },
    });
    expect((await refused(runs.id, { lead_id: lead.id })).next?.operation).toBe('outreach.sequence_create');
  });

  test('an agent of one product reaches no sequence and no lead of another', async () => {
    const agent = await app.platformAgent('supervisor', { productId: pad });
    const theirs = await sequence(app, other);
    const [mine, foreign] = [await studio(app, pad), await studio(app, other)];
    expect(
      (await agent.refused('outreach.sequence_enroll', { sequence_id: theirs.id, lead_id: mine.lead.id }))
        .reason,
    ).toBe('scope');
    const of = await sequence(app, pad);
    expect(
      (await agent.refused('outreach.sequence_enroll', { sequence_id: of.id, lead_id: foreign.lead.id }))
        .reason,
    ).toBe('scope');
  });
});

describe('outreach.sequence_remove', () => {
  const remove = (person_id: string, input: object = {}) =>
    app.as.member.ok('outreach.sequence_remove', { person_id, ...input });

  test('takes somebody out of a draft without a trace, so that they can be added again', async () => {
    const { id, studios } = await complete(app, pad, { people: 1 });
    const [{ lead, person: human, enrollment_id } = {} as never] = studios;
    expect(await remove(human.id)).toEqual({
      sequence_id: id,
      person_id: human.id,
      removed: true,
      messages_cancelled: 2,
    });
    expect(await app.find('sequence_enrollments', enrollment_id)).toBeUndefined();
    expect((await enroll(id, { lead_id: lead.id })).people_in_it).toBe(1);
  });

  test('ends the emails to somebody in a sequence that runs, and the others go on', async () => {
    const { id, studios } = await started(app, pad);
    const [first, second] = studios;
    const answer = await remove(first?.person.id ?? '', { sequence_id: id });
    expect(answer).toMatchObject({ removed: true, messages_cancelled: 2 });
    expect(await app.find('sequence_enrollments', first?.enrollment_id ?? '')).toMatchObject({
      state: 'stopped',
      stopped_reason: 'removed',
    });
    expect(await app.find('sequence_enrollments', second?.enrollment_id ?? '')).toMatchObject({
      state: 'scheduled',
    });
    expect((await app.find('sequences', id))?.state).toBe('running');
  });

  test('withdraws the request of a sequence that nobody is left in, and no other', async () => {
    const { id, studios } = await complete(app, pad);
    const asked = await app.as.member.call('outreach.sequence_start', { sequence_id: id });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    const [first, second] = studios;
    await remove(first?.person.id ?? '');
    expect((await app.find('approvals', asked.approval.id))?.state).toBe('pending');
    await remove(second?.person.id ?? '');
    expect((await app.find('approvals', asked.approval.id))?.state).toBe('cancelled');
    expect(await app.find('sequences', id)).toMatchObject({ state: 'draft', approval_id: null });
  });

  test('changes nothing for a person who is in none, and finds no person of another product', async () => {
    const { person: human } = await studio(app, pad);
    expect(await remove(human.id)).toEqual({
      sequence_id: null,
      person_id: human.id,
      removed: false,
      messages_cancelled: 0,
    });
    const agent = await app.platformAgent('supervisor', { productId: other });
    expect((await agent.call('outreach.sequence_remove', { person_id: human.id })).status).toBe('refused');
    expect((await app.as.member.refused('outreach.sequence_remove', { person_id: missing })).reason).toBe(
      'not_found',
    );
    const of = await sequence(app, pad);
    const ended = await person(app, pad, of, {
      enrollment: { state: 'stopped', stopped_reason: 'removed', next_send_at: null },
    });
    expect((await remove(ended.person.id, { sequence_id: of.id })).removed).toBe(false);
  });
});
