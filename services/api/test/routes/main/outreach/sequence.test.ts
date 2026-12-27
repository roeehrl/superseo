import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildApproval, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildRun, buildRunStep } from '@superseo/testing/builders/knowledge_agents';
import {
  buildLeadEvent,
  buildLeadFact,
  buildMailMessage,
  buildMailThread,
  buildSequence,
} from '@superseo/testing/builders/outreach';
import { buildCampaign } from '@superseo/testing/builders/plans';
import { buildAudience, buildFact, buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { dayMs, mailbox, missing, org_id, person, sequence, type World } from './world.ts';

let app: TestApp;
let pad: string;
let other: string;
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
});
afterAll(() => app.close());

const now = () => app.clock.now();
const later = (days: number) => new Date(now().getTime() + days * dayMs);
const steps = [
  { subject: 'A question for {{lead_name}}', body: 'Hi {{first_name}},\n\nWe make a text editor.' },
  { body: 'Did you see my note?', wait_days: 4 },
];
const campaign = async (product_id: string, name = 'Launch') => {
  const audience = await buildAudience(app.build, { org_id, product_id });
  return buildCampaign(app.build, { org_id, product_id, audience_id: audience.id, name });
};
const update = (id: string, input: object) =>
  app.as.member.ok('outreach.sequence_update', { sequence_id: id, ...input });
const refused = (id: string, input: object) =>
  app.as.member.refused('outreach.sequence_update', { sequence_id: id, ...input });
const message = (id: string | undefined) => app.find('sequence_messages', id ?? '');

describe('outreach.sequence_create', () => {
  test('makes a draft with its steps, dates, cap and who wrote it', async () => {
    const { id: mailbox_id, address } = await mailbox(app);
    const fact = await buildFact(app.build, { org_id, product_id: pad, state: 'confirmed' });
    const { id: campaign_id } = await campaign(pad);
    const made = await app.as.member.ok('outreach.sequence_create', {
      product_id: pad,
      campaign_id,
      lead_kind: 'editor',
      mailbox_id,
      cap_per_day: 7,
      not_before: later(1).toISOString(),
      not_after: later(20).toISOString(),
      sending_hours: { days: [2, 3], from: '09:30', to: '15:00' },
      opt_out_line: 'Tell me and I will not write again.',
      steps,
      language: 'en',
      facts_used: [{ claim: 'It is a text editor.', fact_id: fact.id }],
      claims_left_out: [{ claim: 'It is the fastest.', why: 'No fact holds it.' }],
      note: 'Short, as they get many.',
    });
    expect(made).toMatchObject({
      name: 'Launch: Editors',
      product_id: pad,
      campaign: { id: campaign_id, name: 'Launch' },
      mailbox: { id: mailbox_id, address, state: 'sending' },
      state: 'draft',
      cap_per_day: 7,
      not_before: later(1).toISOString(),
      not_after: later(20).toISOString(),
      sending_hours: { days: [2, 3], from: '09:30', to: '15:00' },
      opt_out_line: 'Tell me and I will not write again.',
      language: 'en',
      facts_used: [{ fact_id: fact.id }],
      claims_left_out: [{ why: 'No fact holds it.' }],
      note: 'Short, as they get many.',
      steps: 2,
      step_texts: [
        { position: 1, subject: 'A question for {{lead_name}}', wait_days: 0, author_kind: 'person' },
        { position: 2, subject: null, wait_days: 4, words: 5, suggested_body: null },
      ],
      people: { all: 0 },
      people_in_it: [],
      release: null,
      created: { by: { name: 'Lin Wei' } },
    });
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'sequence.created',
      record_id: made.id,
      product_id: pad,
    });
  });

  test('takes the one mailbox there is with its cap, and none when there are several', async () => {
    const own = await createTestApp();
    try {
      const product_id = (await buildProduct(own.build, { org_id, key: 'pad' })).id;
      const make = () => own.as.member.ok('outreach.sequence_create', { product_id, lead_kind: 'buyer' });
      expect(await make()).toMatchObject({ name: 'Buyers', mailbox: null, cap_per_day: 5 });
      await mailbox(own, { state: 'removed' });
      const { id } = await mailbox(own, { cap_today: 12 });
      expect(await make()).toMatchObject({ mailbox: { id }, cap_per_day: 12 });
      await mailbox(own);
      expect((await make()).mailbox).toBeNull();
    } finally {
      await own.close();
    }
  });

  test('names the agent that saved it, and the provider of the run that wrote it', async () => {
    const run = await buildRun(app.build, { org_id, product_id: pad });
    await buildRunStep(app.build, { org_id, run_id: run.id, seq: 1, kind: 'model_call', provider: 'gemini' });
    const agent = app.platformAgent('supervisor', { productId: pad });
    const made = await agent.ok('outreach.sequence_create', {
      product_id: pad,
      lead_kind: 'buyer',
      steps,
      run_id: run.id,
    });
    expect(made.step_texts).toMatchObject([{ author_kind: 'platform_agent' }, {}]);
    const rows = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('sequence_steps').select('author_provider').where('sequence_id', '=', made.id).execute(),
    );
    expect(rows).toEqual([{ author_provider: 'gemini' }, { author_provider: 'gemini' }]);
    expect(await app.find('sequences', made.id)).toMatchObject({ created_run_id: run.id, created_by: null });
    const input = { product_id: pad, lead_kind: 'buyer' as const };
    const theirs = await buildRun(app.build, { org_id, product_id: other });
    expect(await agent.refused('outreach.sequence_create', { ...input, run_id: theirs.id })).toMatchObject({
      reason: 'not_found',
    });
    expect(await agent.refused('outreach.sequence_create', { ...input, run_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    expect(
      await agent.refused('outreach.sequence_create', { product_id: other, lead_kind: 'buyer' }),
    ).toMatchObject({ reason: 'scope' });
  });

  test('refuses records that are not there or are of another product', async () => {
    const input = { product_id: pad, lead_kind: 'buyer' as const };
    const foreign = await buildFact(app.build, { org_id, product_id: other, state: 'confirmed' });
    const removed = await mailbox(app, { state: 'removed' });
    const archived = await buildProduct(app.build, { org_id, key: 'old', state: 'archived' });
    for (const [given, reason] of [
      [{ product_id: missing }, 'not_found'],
      [{ product_id: archived.id }, 'state'],
      [{ campaign_id: missing }, 'not_found'],
      [{ campaign_id: (await campaign(other)).id }, 'invalid'],
      [{ mailbox_id: missing }, 'not_found'],
      [{ mailbox_id: removed.id }, 'state'],
      [{ facts_used: [{ claim: 'x', fact_id: foreign.id }] }, 'not_found'],
      [{ not_after: later(-1).toISOString() }, 'invalid'],
      [{ not_before: later(3).toISOString(), not_after: later(2).toISOString() }, 'invalid'],
    ] as const) {
      expect(
        await app.as.member.refused('outreach.sequence_create', { ...input, ...given }),
        JSON.stringify(given),
      ).toMatchObject({ reason });
    }
  });

  test('refuses steps that cannot be sent', async () => {
    const first = { subject: 'Hello', body: 'Hi' };
    for (const given of [
      [{ ...first, position: 2 }],
      [first, { ...first, position: 1 }],
      [{ ...first, wait_days: 2 }],
      [first, { subject: 'Another', body: 'Hi', wait_days: 2 }],
      [{ ...first, body: 'Hi {{company}}' }],
      [{ ...first, subject: '{{personal_line}}' }],
      [first, { body: '{{personal_line}}', wait_days: 2 }],
    ]) {
      expect(
        await app.as.member.refused('outreach.sequence_create', {
          product_id: pad,
          lead_kind: 'buyer',
          steps: given,
        }),
        JSON.stringify(given),
      ).toMatchObject({ reason: 'invalid', field: 'steps' });
    }
  });
});

describe('outreach.sequence_update in Draft', () => {
  test('changes the text and writes the message of each person again', async () => {
    const of = await sequence(app, pad);
    const ann = await person(app, pad, of, { name: 'Ann Berg', line: 'Your piece on editors was good.' });
    const answer = await update(of.id, {
      opt_out_line: 'Say no and I stop.',
      steps: [
        { subject: 'For {{lead_name}}', body: 'Hi {{first_name}},\n\n{{personal_line}}\n\nWe make Pad.' },
        { body: 'Still there, {{first_name}}?', wait_days: 5 },
      ],
    });
    expect(answer).toMatchObject({ needs_new_approval: false, sequence: { state: 'draft', steps: 2 } });
    expect(await message(ann.messages[0]?.id)).toMatchObject({
      subject: `For ${ann.lead.name}`,
      body: 'Hi Ann,\n\nYour piece on editors was good.\n\nWe make Pad.\n\nSay no and I stop.',
      variable_line: 'Your piece on editors was good.',
    });
    expect(await message(ann.messages[1]?.id)).toMatchObject({
      subject: null,
      body: 'Still there, Ann?\n\nSay no and I stop.',
    });
    // Without a tag, the sentence stands after the greeting.
    await update(of.id, { steps: [{ subject: 'Pad', body: 'Hi {{first_name}},\n\nWe make Pad.' }] });
    expect((await message(ann.messages[0]?.id))?.body).toBe(
      'Hi Ann,\n\nYour piece on editors was good.\n\nWe make Pad.\n\nSay no and I stop.',
    );
    expect(await message(ann.messages[1]?.id)).toBeUndefined();
    const { sequence: longer } = await update(of.id, {
      steps: [
        { subject: 'Pad', body: 'Hi.' },
        { body: 'Again.', wait_days: 2 },
      ],
    });
    expect(longer.step_texts.map(({ planned }) => planned)).toEqual([1, 1]);
  });

  test('keeps what an agent had written beside the words of the person who wrote over it', async () => {
    const of = await sequence(app, pad);
    const [first, second] = of.steps;
    const { sequence: shown } = await update(of.id, {
      steps: [
        { subject: first?.subject, body: 'Hi, this is my own text.' },
        { body: second?.body, wait_days: 3 },
      ],
    });
    expect(shown.step_texts).toMatchObject([
      { author_kind: 'person', suggested_body: first?.body },
      { author_kind: 'platform_agent', suggested_body: null },
    ]);
    const again = await update(of.id, {
      steps: [{ subject: first?.subject, body: 'Hi, better words.' }],
    });
    expect(again.sequence.step_texts).toMatchObject([{ suggested_body: first?.body }]);
  });

  test('changes the cap, the dates, the hours and the mailbox', async () => {
    const of = await sequence(app, pad);
    const { id: mailbox_id } = await mailbox(app);
    const given = {
      cap_per_day: 20,
      not_before: later(1).toISOString(),
      not_after: later(9).toISOString(),
      sending_hours: { days: [1, 2], from: '08:00', to: '12:00' },
      note: 'For the spring',
    };
    const { sequence: shown } = await update(of.id, { ...given, mailbox_id });
    expect(shown).toMatchObject({ ...given, mailbox: { id: mailbox_id } });
    const { sequence: cleared } = await update(of.id, {
      mailbox_id: null,
      not_after: null,
      sending_hours: null,
    });
    expect(cleared).toMatchObject({ mailbox: null, not_after: null, sending_hours: null });
  });

  test('says when nothing changed, and refuses when nothing is given', async () => {
    const of = await sequence(app, pad);
    const before = (await app.events()).length;
    expect(await update(of.id, { name: of.name })).toMatchObject({ needs_new_approval: false });
    expect(await app.events()).toHaveLength(before);
    expect(await refused(of.id, {})).toMatchObject({ reason: 'invalid' });
  });

  test('refuses to take away a step that somebody has, and what it does not know', async () => {
    const of = await sequence(app, pad);
    await person(app, pad, of, { enrollment: { state: 'waiting', step_sent: 2 } });
    expect(await refused(of.id, { steps: [{ subject: 'One', body: 'Hi' }] })).toMatchObject({
      reason: 'invalid',
      field: 'steps',
    });
    expect(await refused(of.id, { mailbox_id: missing })).toMatchObject({ reason: 'not_found' });
    expect(await refused(of.id, { not_after: later(-1).toISOString() })).toMatchObject({
      reason: 'invalid',
      field: 'not_after',
    });
    expect(await refused(missing, { name: 'x' })).toMatchObject({ reason: 'not_found' });
    const agent = app.platformAgent('supervisor', { productId: pad });
    const theirs = await sequence(app, other);
    expect(
      await agent.refused('outreach.sequence_update', { sequence_id: theirs.id, name: 'x' }),
    ).toMatchObject({ reason: 'scope' });
  });
});

describe('outreach.sequence_update after Draft', () => {
  const running = async (values: object = {}) =>
    sequence(app, pad, { state: 'running', mailbox_id: (await mailbox(app)).id, ...values });
  const state = async (of: World) => (await app.find('sequences', of.id))?.state;

  test('withdraws the request of one that waits for its approval', async () => {
    const of = await sequence(app, pad, {
      state: 'waiting_for_approval',
      mailbox_id: (await mailbox(app)).id,
    });
    const answer = await update(of.id, { name: 'Another name' });
    expect(answer).toMatchObject({
      needs_new_approval: true,
      sequence: { state: 'draft', name: 'Another name', release: null },
    });
    expect((await app.find('approvals', of.approval?.id ?? ''))?.state).toBe('cancelled');
    expect((await app.events()).map(({ name }) => name)).toContain('sequence.returned');
    expect(await app.find('sequences', of.id)).toMatchObject({ approval_id: null, payload_hash: null });
  });

  test('takes less of a running one in place', async () => {
    const of = await running();
    const end = later(10).toISOString();
    const answer = await update(of.id, {
      cap_per_day: 3,
      not_after: end,
      not_before: later(1).toISOString(),
      name: 'Slower',
    });
    expect(answer).toMatchObject({
      needs_new_approval: false,
      sequence: { state: 'running', cap_per_day: 3, not_after: end, release: { state: 'approved' } },
    });
  });

  test('sends a running one back to Draft for anything more', async () => {
    const { id: elsewhere } = await mailbox(app);
    for (const given of [
      { cap_per_day: 13 },
      { not_after: later(40).toISOString() },
      { not_after: null },
      { mailbox_id: elsewhere },
      { opt_out_line: 'No more, just say so.' },
      { sending_hours: { days: [6, 7], from: '08:00', to: '20:00' } },
      {
        steps: [
          { subject: 'New', body: 'New words' },
          { body: 'More', wait_days: 1 },
        ],
      },
    ]) {
      const of = await running();
      const sent = await person(app, pad, of, {
        frozen: true,
        enrollment: { state: 'waiting', step_sent: 1 },
      });
      const before = await message(sent.messages[0]?.id);
      expect(await update(of.id, given), JSON.stringify(given)).toMatchObject({
        needs_new_approval: true,
        sequence: { state: 'draft', release: null },
      });
      expect(await message(sent.messages[0]?.id)).toMatchObject({ state: 'sent', body: before?.body });
      expect(await message(sent.messages[1]?.id)).toMatchObject({
        state: 'planned',
        frozen_at: null,
        message_hash: null,
      });
    }
    const early = await running({ not_before: later(5) });
    expect((await update(early.id, { not_before: null })).needs_new_approval).toBe(true);
  });

  test('takes less of a paused one and refuses more', async () => {
    for (const held of ['paused', 'paused_itself']) {
      const of = await running({ state: held });
      expect(await update(of.id, { cap_per_day: 2 })).toMatchObject({
        needs_new_approval: false,
        sequence: { state: held, cap_per_day: 2 },
      });
      expect(await refused(of.id, { cap_per_day: 9 })).toMatchObject({ reason: 'state' });
      expect(await refused(of.id, { steps: [{ subject: 'New', body: 'New' }] })).toMatchObject({
        reason: 'state',
      });
      expect(await state(of)).toBe(held);
    }
  });

  test('refuses one that has ended', async () => {
    for (const ended of ['stopped', 'finished']) {
      const mailbox_id = (await mailbox(app)).id;
      const row = await sequence(app, pad, {
        state: ended,
        mailbox_id,
        started_at: now(),
        not_after: later(1),
        ...(ended === 'finished' ? { finished_at: now() } : {}),
      });
      expect(await refused(row.id, { name: 'x' })).toMatchObject({ reason: 'state' });
    }
  });
});

describe('outreach.sequence_get', () => {
  test('gives the people, the results, the days and the release', async () => {
    const { id: mailbox_id } = await mailbox(app);
    const of = await sequence(app, pad, { state: 'running', mailbox_id, started_at: later(-1) });
    const ann = await person(app, pad, of, {
      line: 'Your piece was good.',
      enrollment: { state: 'waiting', step_sent: 1 },
    });
    await person(app, pad, of, {
      name: 'Bo Dahl',
      enrollment: { state: 'held', held_reason: 'mailbox_stopped', held_until: null },
    });
    const fact = await buildLeadFact(app.build, { org_id, lead_id: ann.lead.id });
    const thread = await buildMailThread(app.build, { org_id, mailbox_id, lead_id: ann.lead.id });
    await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await trx
        .updateTable('sequence_messages')
        .set({ lead_fact_id: fact.id })
        .where('id', '=', ann.messages[0]?.id ?? '')
        .execute();
      await trx.updateTable('mail_threads').set({ sequence_id: of.id }).where('id', '=', thread.id).execute();
      await trx
        .updateTable('sequence_enrollments')
        .set({ thread_id: thread.id })
        .where('id', '=', ann.enrollment.id)
        .execute();
    });
    await buildMailMessage(app.build, {
      org_id,
      thread_id: thread.id,
      reply_kind: 'interested',
      happened_at: later(1),
      sort_words: 'Words of the other side',
    });
    await buildLeadEvent(app.build, { org_id, lead_id: ann.lead.id, kind: 'outcome_recorded' });
    const shown = await app.as.viewer.ok('outreach.sequence_get', { sequence_id: of.id });
    expect(shown).toMatchObject({
      state: 'running',
      people: { all: 2, written_to: 1, by_state: { waiting: 1, held: 1, scheduled: 0 } },
      messages: { sent: 1, planned: 3, bounced: 0 },
      replied: 1,
      release: {
        approval_id: of.approval?.id,
        kind: 'item',
        state: 'approved',
        approved: { by: { name: 'Dana Reyes' } },
        sends_most: 4,
      },
      results: {
        replies: { interested: 1, not_now: 0 },
        replies_not_sorted: 0,
        complaints: 0,
        outcomes: [{ type: 'demo_booked', count: 1, last_on: '2027-01-12' }],
      },
      step_texts: [
        { sent: 1, replies: 1, planned: 1 },
        { sent: 0, replies: 0, planned: 2 },
      ],
      days: [{ day: '2027-01-12', sent: 1, planned: 0 }],
    });
    expect(shown.people_in_it).toMatchObject([
      {
        person_id: ann.person.id,
        name: 'Ann Berg',
        lead: { id: ann.lead.id },
        state: 'waiting',
        step_sent: 1,
        first_sent_at: now().toISOString(),
        personal_line: 'Your piece was good.',
        lead_fact: { id: fact.id },
        held: null,
        thread_id: thread.id,
      },
      { name: 'Bo Dahl', state: 'held', held: { reason: 'mailbox_stopped', until: null }, lead_fact: null },
    ]);
    // What the other side wrote is read in its thread.
    expect(JSON.stringify(shown)).not.toContain('Words of the other side');
  });

  test('refuses one of another product to an agent, and one that is not there', async () => {
    const theirs = await sequence(app, other);
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect(await agent.refused('outreach.sequence_get', { sequence_id: theirs.id })).toMatchObject({
      reason: 'scope',
    });
    expect(await app.as.viewer.refused('outreach.sequence_get', { sequence_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('outreach.sequence_list', () => {
  test('lists the newest first in pages, filters, and counts the states', async () => {
    const product_id = (await buildProduct(app.build, { org_id, key: 'listed' })).id;
    const { id: mailbox_id } = await mailbox(app);
    const { id: campaign_id } = await campaign(product_id);
    const make = (minutes: number, values: object = {}) =>
      buildSequence(app.build, {
        org_id,
        product_id,
        created_at: new Date(now().getTime() + minutes * 60_000),
        ...values,
      });
    const first = await make(1, { mailbox_id });
    const second = await make(2, { state: 'stopped' });
    const third = await make(3, { campaign_id });
    const list = async (input: object) =>
      app.as.viewer.ok('outreach.sequence_list', { product_id, ...input });
    const ids = async (input: object) => (await list(input)).items.map(({ id }) => id);
    const page = await list({ limit: 2 });
    expect(page.items.map(({ id }) => id)).toEqual([third.id, second.id]);
    expect(page.by_state).toMatchObject({ draft: 2, stopped: 1, running: 0 });
    expect(await ids({ limit: 2, cursor: page.next_cursor })).toEqual([first.id]);
    expect(await ids({ mailbox_id })).toEqual([first.id]);
    expect(await ids({ campaign_id })).toEqual([third.id]);
    const stopped = await list({ states: ['stopped'] });
    expect(stopped.items.map(({ id }) => id)).toEqual([second.id]);
    // The counts are those of the tabs, so the state itself is no filter of theirs.
    expect(stopped.by_state).toMatchObject({ draft: 2, stopped: 1 });
  });

  test('gives an agent of one product no other', async () => {
    await sequence(app, other);
    await sequence(app, pad);
    const agent = app.platformAgent('supervisor', { productId: pad });
    const { items } = await agent.ok('outreach.sequence_list', { limit: 100 });
    expect(items.length).toBeGreaterThan(0);
    expect(items.every(({ product_id }) => product_id === pad)).toBe(true);
  });
});

describe('what stands around a sequence', () => {
  const listed = async (id: string) =>
    (await app.as.viewer.ok('outreach.sequence_list', { product_id: pad, limit: 200 })).items.find(
      (one) => one.id === id,
    );

  test('names its audience: that of its campaign, or the one that all its people have', async () => {
    const { id: campaign_id, audience_id } = await campaign(pad);
    const planned = await sequence(app, pad, { campaign_id });
    expect((await listed(planned.id))?.audience).toMatchObject({ id: audience_id });
    const free = await sequence(app, pad);
    expect((await listed(free.id))?.audience).toBeNull();
    const [first, second] = [await person(app, pad, free), await person(app, pad, free)];
    const own = await buildAudience(app.build, { org_id, product_id: pad, name: 'Small studios' });
    const belongs = (lead_id: string, audience: string | null) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('leads').set({ audience_id: audience }).where('id', '=', lead_id).execute(),
      );
    await belongs(first.lead.id, own.id);
    expect((await listed(free.id))?.audience).toBeNull();
    await belongs(second.lead.id, own.id);
    expect((await listed(free.id))?.audience).toEqual({ id: own.id, name: 'Small studios' });
  });

  test('says what agents cost to prepare it, and of a run for more leads only its part', async () => {
    const wrote = await buildRun(app.build, {
      org_id,
      product_id: pad,
      agent_type: 'outreach',
      spent_micros: 100_000,
    });
    const found = await buildRun(app.build, {
      org_id,
      product_id: pad,
      agent_type: 'outreach',
      spent_micros: 80_000,
    });
    const turn = await buildRun(app.build, {
      org_id,
      product_id: pad,
      agent_type: 'supervisor',
      spent_micros: 999_999,
    });
    const of = await sequence(app, pad, { created_run_id: wrote.id });
    const byHand = await sequence(app, pad);
    const get = (id: string) => app.as.viewer.ok('outreach.sequence_get', { sequence_id: id });
    expect((await get(byHand.id)).prepared_cost_micros).toBeNull();
    const inside = await person(app, pad, of);
    const others = [
      await person(app, pad, byHand),
      await person(app, pad, byHand),
      await person(app, pad, byHand),
    ];
    for (const { lead } of [inside, ...others]) {
      const line = { org_id, lead_id: lead.id, actor_kind: 'agent', run_id: turn.id } as const;
      const details = { run_id: found.id };
      await buildLeadEvent(app.build, { ...line, kind: 'found', details, run_id: found.id });
      await buildLeadEvent(app.build, { ...line, kind: 'qualified', details });
    }
    // The whole run that wrote it, and a quarter of the one that found four leads. The supervisor's turn is none.
    expect((await get(of.id)).prepared_cost_micros).toBe(120_000);
    expect((await get(byHand.id)).prepared_cost_micros).toBe(60_000);
  });

  test('marks and counts who entered under a standing approval', async () => {
    const venue = await buildVenue(app.build, { network: 'email', name: 'Mail to buyers' });
    const from = await mailbox(app);
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id: pad,
      venue_id: venue.id,
      kind: 'email_first',
      mailbox_id: from.id,
      scope: { campaign: null, lead_kind: 'buyer' },
    });
    const alone = await sequence(app, pad, { state: 'running', mailbox_id: from.id });
    const yes = await sequence(app, pad, { state: 'running', mailbox_id: from.id });
    const approval = await buildApproval(app.build, {
      org_id,
      product_id: pad,
      operation: 'outreach.sequence_start',
      record_kind: 'sequence',
      record_id: alone.id,
      mailbox_id: from.id,
      kind: 'standing',
      standing_approval_id: standing.id,
      waits_because: null,
      expires_at: null,
      second_reader: 'agreed',
      state: 'approved',
      leaves_at: now(),
      use_by: later(20),
      sends_total: 4,
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('sequences').set({ approval_id: approval.id }).where('id', '=', alone.id).execute(),
    );
    const entered = await person(app, pad, alone);
    const before = await person(app, pad, alone, {
      enrollment: {
        state: 'stopped',
        stopped_reason: 'removed',
        next_send_at: null,
        state_changed_at: later(-1),
      },
    });
    await person(app, pad, yes);
    const get = (id: string) => app.as.viewer.ok('outreach.sequence_get', { sequence_id: id });
    const shown = await get(alone.id);
    expect(shown.release).toMatchObject({ kind: 'standing', people_entered: 1 });
    const markOf = (id: string) =>
      shown.people_in_it.find((one) => one.person_id === id)?.standing_approval_id;
    expect(markOf(entered.person.id)).toBe(standing.id);
    expect(markOf(before.person.id)).toBeNull();
    expect(await get(yes.id)).toMatchObject({
      release: { kind: 'item', people_entered: 0 },
      people_in_it: [{ standing_approval_id: null }],
    });
  });
});
