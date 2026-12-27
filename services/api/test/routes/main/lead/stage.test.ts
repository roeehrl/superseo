import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildLead, buildSuppression } from '@superseo/testing/builders/outreach';
import { buildCampaign } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { mailVenue, missing, noteDraft, person, started, withOptOutHost } from '../outreach/world.ts';
import { answerDraft, asking, running } from '../thread/world.ts';
import { eventsOf, linesOf } from './world.ts';

let app: TestApp;
let pad: string;
let other: string;
let email: string;
let world: Awaited<ReturnType<typeof running>>;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp();
  withOptOutHost(app);
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
  email = (await mailVenue(app)).id;
  world = await running(app, pad);
});
afterAll(() => app.close());

const lead = (values: object = {}) => buildLead(app.build, { org_id, product_id: pad, ...values });
const stored = (id: string) => app.find('leads', id);
const lastLine = async (id: string) => (await linesOf(app, id)).at(-1);

/** Somebody who asked a question, whose answer waits for a yes. */
async function answerWaiting(values: object = {}) {
  const one = await asking(app, pad, world, values);
  const { draft } = await answerDraft(app, pad, email, one);
  const asked = await app.as.member.call('thread.reply_send', { thread_id: one.thread.id });
  if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
  return { ...one, draft, approval_id: asked.approval.id };
}

describe('lead.close', () => {
  test('stops the people, withdraws what waits and closes the conversations', async () => {
    const one = await answerWaiting();
    const colleague = await person(app, pad, world.of, { email: 'bo@closing.example' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      const lead_id = one.lead.id;
      await trx
        .updateTable('sequence_enrollments')
        .set({ lead_id })
        .where('id', '=', colleague.enrollment.id)
        .execute();
      await trx.updateTable('lead_people').set({ lead_id }).where('id', '=', colleague.person.id).execute();
      await trx
        .updateTable('leads')
        .set({ snoozed_until: app.build.at(3_600_000), conversation_step: 'pilot' })
        .where('id', '=', lead_id)
        .execute();
    });
    const done = await app.as.member.ok('lead.close', {
      lead_id: one.lead.id,
      reason: 'no_decision',
      note: 'They went quiet',
    });
    expect(done).toMatchObject({
      people_stopped: 2,
      threads_closed: 1,
      lead: {
        stage: 'closed',
        closed: { reason: 'no_decision', note: 'They went quiet' },
        snoozed_until: null,
      },
    });
    expect(done.messages_cancelled).toBeGreaterThan(1);
    expect(await app.find('sequence_enrollments', colleague.enrollment.id)).toMatchObject({
      state: 'stopped',
      stopped_reason: 'stage_set',
    });
    expect((await app.find('approvals', one.approval_id))?.state).toBe('cancelled');
    expect((await app.find('drafts', one.draft.id))?.state).toBe('discarded');
    expect((await app.find('mail_threads', one.thread.id))?.state).toBe('closed');
    expect((await stored(one.lead.id))?.conversation_step).toBeNull();
    expect(await lastLine(one.lead.id)).toMatchObject({
      kind: 'closed',
      to_stage: 'closed',
      note: 'They went quiet',
      actor_kind: 'person',
      done_by: people.lin.membershipId,
      details: { reason: 'no_decision' },
    });
    expect(await eventsOf(app, one.lead.id)).toContain('lead.closed');
    expect(await eventsOf(app, one.thread.id)).toContain('thread.closed');
  });

  test('withdraws a single note to one of its people', async () => {
    const note = await noteDraft(app, pad, email);
    const asked = await app.as.member.call('outreach.note_send', { draft_version_id: note.version.id });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    await app.as.member.ok('lead.close', { lead_id: note.lead.id, reason: 'does_not_fit' });
    expect((await app.find('approvals', asked.approval.id))?.state).toBe('cancelled');
  });

  test('takes a released sequence on for the others', async () => {
    const own = await started(app, pad);
    const [first, second] = own.studios;
    await app.as.member.ok('lead.close', { lead_id: first?.lead.id ?? '', reason: 'does_not_fit' });
    expect((await app.find('sequences', own.id))?.state).toBe('running');
    expect((await app.find('sequence_enrollments', second?.enrollment_id ?? ''))?.state).toBe('scheduled');
  });

  test('an agent leaves the conversation of a decline, so that a short thanks may still go', async () => {
    const one = await asking(app, pad, world, { reply_kind: 'not_now', reply_detail: 'declines' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('mail_threads').set({ state: 'handled' }).where('id', '=', one.thread.id).execute(),
    );
    const agent = await app.platformAgent('supervisor', { productId: pad });
    expect(
      await agent.ok('lead.close', { lead_id: one.lead.id, reason: 'declined', note: '' }),
    ).toMatchObject({
      threads_closed: 0,
      lead: { stage: 'closed', closed: { reason: 'declined', note: null } },
    });
    expect((await app.find('mail_threads', one.thread.id))?.state).toBe('handled');
    expect((await lastLine(one.lead.id))?.actor_kind).toBe('agent');
    // Said once more it changes nothing, and an agent does not correct why it was closed.
    await agent.ok('lead.close', { lead_id: one.lead.id, reason: 'no_reply' });
    expect((await stored(one.lead.id))?.closed_reason).toBe('declined');
    await app.as.member.ok('lead.close', {
      lead_id: one.lead.id,
      reason: 'wrong_person',
      note: 'She said so',
    });
    expect(await stored(one.lead.id)).toMatchObject({
      closed_reason: 'wrong_person',
      closed_note: 'She said so',
    });
  });

  test.each(['in_sequence', 'replied', 'in_conversation'] as const)(
    'an agent that finds a lead at %s does not fit leaves it there, with a note for a person',
    async (stage) => {
      const one = await person(app, pad, world.of, { email: `fit-${stage}@stages.example` });
      const lead_id = one.lead.id;
      await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('leads').set({ stage }).where('id', '=', lead_id).execute(),
      );
      const agent = await app.platformAgent('supervisor', { productId: pad });
      const input = { lead_id, reason: 'does_not_fit' as const, note: 'They were bought' };
      expect(await agent.ok('lead.close', input)).toMatchObject({
        people_stopped: 0,
        messages_cancelled: 0,
        threads_closed: 0,
        lead: { stage, closed: null },
      });
      expect(await lastLine(lead_id)).toMatchObject({
        kind: 'note',
        note: 'They were bought',
        actor_kind: 'agent',
        details: { reason: 'does_not_fit' },
      });
      expect((await app.find('sequence_enrollments', one.enrollment.id))?.state).toBe('scheduled');
      // A person closes it all the same.
      expect((await app.as.member.ok('lead.close', input)).lead.stage).toBe('closed');
    },
  );

  test('an agent closes one that does not fit before anything was sent', async () => {
    const agent = await app.platformAgent('supervisor', { productId: pad });
    for (const stage of ['found', 'qualified'] as const) {
      const { id } = await lead({ stage });
      const done = await agent.ok('lead.close', { lead_id: id, reason: 'does_not_fit' });
      expect(done.lead.stage).toBe('closed');
    }
  });

  test('leaves a lead that was won to a person', async () => {
    const { id } = await lead({ stage: 'won' });
    expect(await app.as.member.refused('lead.close', { lead_id: id, reason: 'lost' })).toMatchObject({
      reason: 'state',
      next: { operation: 'lead.stage_set' },
    });
    expect(await app.as.member.refused('lead.close', { lead_id: missing, reason: 'lost' })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('an agent of one product closes no lead of another', async () => {
    const { id } = await lead();
    const agent = await app.platformAgent('supervisor', { productId: other });
    expect((await agent.call('lead.close', { lead_id: id, reason: 'lost' })).status).toBe('refused');
    expect((await stored(id))?.stage).toBe('found');
  });
});

describe('lead.reopen', () => {
  test('puts it back at Qualified, awake and without its reason', async () => {
    const { id } = await lead({
      stage: 'closed',
      closed_reason: 'no_reply',
      closed_note: 'Twice',
      snoozed_until: app.build.at(3_600_000),
    });
    expect(await app.as.member.ok('lead.reopen', { lead_id: id, note: 'They called' })).toMatchObject({
      stage: 'qualified',
      closed: null,
      snoozed_until: null,
    });
    expect(await lastLine(id)).toMatchObject({
      kind: 'reopened',
      from_stage: 'closed',
      to_stage: 'qualified',
      note: 'They called',
    });
    expect(await eventsOf(app, id)).toContain('lead.reopened');
    expect(await app.as.member.refused('lead.reopen', { lead_id: id })).toMatchObject({ reason: 'state' });
  });

  test('refuses one on the do-not-contact list', async () => {
    const { id } = await lead({ stage: 'closed', closed_reason: 'declined', domain: 'never.example' });
    await buildSuppression(app.build, { org_id, kind: 'domain', value: 'never.example' });
    expect(await app.as.member.refused('lead.reopen', { lead_id: id })).toMatchObject({
      reason: 'guardrail',
      field: 'do_not_contact',
    });
  });
});

describe('lead.snooze', () => {
  test('sleeps for 90 days, or until the morning of a day where the organization is', async () => {
    const { id } = await lead({ stage: 'replied' });
    const first = await app.as.member.ok('lead.snooze', { lead_id: id });
    expect(first).toMatchObject({
      stage: 'replied',
      snoozed_until: new Date(app.clock.now().getTime() + 90 * 86_400_000).toISOString(),
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('organizations').set({ time_zone: 'Europe/Oslo' }).where('id', '=', org_id).execute(),
    );
    const until = { lead_id: id, until: '2027-03-01', note: 'After their launch' };
    expect(await app.as.member.ok('lead.snooze', until)).toMatchObject({
      snoozed_until: '2027-02-28T23:00:00.000Z',
    });
    expect(await lastLine(id)).toMatchObject({
      kind: 'snoozed',
      note: 'After their launch',
      details: { until: '2027-02-28T23:00:00.000Z' },
    });
    const count = (await linesOf(app, id)).length;
    await app.as.member.ok('lead.snooze', until);
    expect(await linesOf(app, id)).toHaveLength(count);
    expect((await eventsOf(app, id)).filter((name) => name === 'lead.snoozed')).toHaveLength(2);
    expect(await app.as.member.refused('lead.snooze', { lead_id: id, until: '2027-01-12' })).toMatchObject({
      reason: 'invalid',
      field: 'until',
    });
  });
});

describe('lead.snooze and its sequence', () => {
  test('nobody gets the next step while the lead sleeps, however often it is said', async () => {
    const one = await person(app, pad, world.of, { email: 'fy@stages.example' });
    const input = { lead_id: one.lead.id, until: '2027-03-01' };
    expect(await app.as.member.ok('lead.snooze', input)).toMatchObject({
      people_stopped: 1,
      messages_cancelled: 2,
      stage: 'found',
    });
    expect(await app.find('sequence_enrollments', one.enrollment.id)).toMatchObject({
      state: 'stopped',
      stopped_reason: 'stage_set',
    });
    // Somebody was put into a sequence since, and the day is the same.
    const late = await person(app, pad, world.of, { email: 'gy@stages.example' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      const lead_id = one.lead.id;
      await trx
        .updateTable('sequence_enrollments')
        .set({ lead_id })
        .where('id', '=', late.enrollment.id)
        .execute();
      await trx.updateTable('lead_people').set({ lead_id }).where('id', '=', late.person.id).execute();
    });
    expect(await app.as.member.ok('lead.snooze', input)).toMatchObject({ people_stopped: 1 });
    expect(await app.as.member.ok('lead.snooze', input)).toMatchObject({ people_stopped: 0 });
  });
});

describe('lead.stage_set', () => {
  const set = (lead_id: string, input: object) =>
    app.as.member.ok('lead.stage_set', { lead_id, stage: 'in_conversation', ...input });

  test('stops any sequence of the lead, and says so in the event of the stage', async () => {
    const one = await person(app, pad, world.of, { email: 'cy@stages.example' });
    const id = one.lead.id;
    expect(await set(id, { stage: 'qualified', note: 'By hand' })).toMatchObject({
      people_stopped: 1,
      messages_cancelled: 2,
      lead: { stage: 'qualified' },
    });
    expect(await app.find('sequence_enrollments', one.enrollment.id)).toMatchObject({
      state: 'stopped',
      stopped_reason: 'stage_set',
    });
    expect(await lastLine(id)).toMatchObject({
      kind: 'stage_changed',
      from_stage: 'found',
      to_stage: 'qualified',
      note: 'By hand',
    });
    await set(id, { stage: 'replied' });
    expect(await eventsOf(app, id)).toEqual(['lead.stage_changed', 'lead.stage_changed']);
    await set(id, { conversation_step: 'discovery_held' });
    expect((await eventsOf(app, id)).at(-1)).toBe('lead.in_conversation');
    expect(await stored(id)).toMatchObject({ stage: 'in_conversation', conversation_step: 'discovery_held' });
  });

  test('moves the step of a conversation, and forgets it with the stage', async () => {
    const { id } = await lead({ stage: 'in_conversation' });
    await set(id, { conversation_step: 'pilot' });
    const count = (await linesOf(app, id)).length;
    expect(await lastLine(id)).toMatchObject({ details: { step: 'pilot' } });
    await set(id, { conversation_step: 'pilot' });
    await set(id, {});
    expect(await linesOf(app, id)).toHaveLength(count);
    expect((await stored(id))?.conversation_step).toBe('pilot');
    await set(id, { stage: 'won' });
    expect((await stored(id))?.conversation_step).toBeNull();
  });

  test('closes with a reason, and with it the conversations', async () => {
    const one = await answerWaiting();
    const closed = await set(one.lead.id, {
      stage: 'closed',
      closed_reason: 'lost',
      note: 'To another tool',
    });
    expect(closed.lead.closed).toEqual({ reason: 'lost', note: 'To another tool' });
    expect((await app.find('mail_threads', one.thread.id))?.state).toBe('closed');
    await set(one.lead.id, { stage: 'closed', closed_reason: 'no_decision' });
    expect((await stored(one.lead.id))?.closed_reason).toBe('no_decision');
    await set(one.lead.id, { stage: 'in_conversation' });
    expect(await stored(one.lead.id)).toMatchObject({ closed_reason: null, closed_note: null });
  });

  test('refuses what does not belong to the stage or the kind', async () => {
    const buyer = (await lead()).id;
    const editor = (await lead({ kind: 'editor' })).id;
    const cases: [object, string][] = [
      [{ lead_id: buyer, stage: 'closed' }, 'closed_reason'],
      [{ lead_id: buyer, stage: 'replied', closed_reason: 'lost' }, 'closed_reason'],
      [{ lead_id: buyer, stage: 'replied', conversation_step: 'pilot' }, 'conversation_step'],
      [{ lead_id: buyer, stage: 'in_conversation', conversation_step: 'own_use' }, 'conversation_step'],
      [{ lead_id: editor, stage: 'in_conversation', conversation_step: 'pilot' }, 'conversation_step'],
    ];
    for (const [input, field] of cases) {
      expect(
        await app.as.member.refused('lead.stage_set', input as never),
        JSON.stringify(input),
      ).toMatchObject({
        reason: 'invalid',
        field,
      });
    }
  });

  test('the supervisor follows a reply into the conversation, and sets no other stage', async () => {
    const agent = await app.platformAgent('supervisor', { productId: pad });
    const replied = (await lead({ stage: 'replied' })).id;
    await agent.ok('lead.stage_set', { lead_id: replied, stage: 'in_conversation' });
    expect((await agent.call('lead.stage_set', { lead_id: replied, stage: 'won' })).status).toBe('refused');
    expect((await stored(replied))?.stage).toBe('in_conversation');
  });
});

describe('lead.outcome_record', () => {
  const record = (lead_id: string, input: object) =>
    app.as.member.ok('lead.outcome_record', { lead_id, type: 'customer', ...input });

  test('a customer wins a buyer, once, and stops what had not left', async () => {
    const one = await person(app, pad, world.of, { email: 'di@won.example' });
    const id = one.lead.id;
    await set(id, 'replied');
    const won = await record(id, {
      on: '2027-01-10',
      note: 'Two seats',
      reference_permission: 'named_in_mail',
    });
    expect(won).toMatchObject({
      is_goal: true,
      was_there: false,
      lead: { stage: 'won' },
      event: {
        kind: 'outcome_recorded',
        outcome: { type: 'customer', on: '2027-01-10' },
        note: 'Two seats',
        by: { name: 'Lin Wei' },
      },
    });
    expect(await stored(id)).toMatchObject({
      reference_permission: 'named_in_mail',
      reference_permission_at: app.clock.now(),
    });
    expect((await app.find('sequence_enrollments', one.enrollment.id))?.state).toBe('stopped');
    expect(await eventsOf(app, id)).toEqual(['lead.in_conversation', 'lead.won']);
    expect(await record(id, { on: '2027-01-10' })).toMatchObject({
      was_there: true,
      event: { id: won.event.id },
    });
    expect(await record(id, { on: '2027-01-11' })).toMatchObject({
      was_there: false,
      lead: { stage: 'won' },
    });
  });

  const set = (id: string, stage: string) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('leads').set({ stage }).where('id', '=', id).execute(),
    );

  test('a meeting starts a conversation, and other outcomes move nothing', async () => {
    const { id } = await lead({ stage: 'replied' });
    expect(await record(id, { type: 'trial_started' })).toMatchObject({
      is_goal: false,
      lead: { stage: 'replied' },
      event: { outcome: { on: '2027-01-12' } },
    });
    expect(await record(id, { type: 'demo_booked' })).toMatchObject({ lead: { stage: 'in_conversation' } });
    expect((await eventsOf(app, id)).at(-1)).toBe('lead.in_conversation');
  });

  test.each(['found', 'qualified', 'in_sequence'] as const)(
    'a meeting with a lead at %s stops what had not left',
    async (stage) => {
      const agent = await app.platformAgent('supervisor', { productId: pad });
      for (const by of ['person', 'agent'] as const) {
        const one = await person(app, pad, world.of, { email: `${by}-${stage}@met.example` });
        await set(one.lead.id, stage);
        const input = { lead_id: one.lead.id, type: 'demo_booked' as const };
        const done =
          by === 'person' ? await record(one.lead.id, input) : await agent.ok('lead.outcome_record', input);
        // The stage past a reply that nobody wrote is set by a person.
        expect(done.lead.stage).toBe(by === 'person' ? 'in_conversation' : stage);
        expect((await app.find('sequence_enrollments', one.enrollment.id))?.state).toBe('stopped');
      }
    },
  );

  test('wins from any stage, by the goal of the campaign or else of the kind', async () => {
    const whom = await buildAudience(app.build, { org_id, product_id: pad });
    const about = { org_id, product_id: pad, audience_id: whom.id };
    const campaign = await buildCampaign(app.build, { ...about, goal: 'Demo booked' });
    const named = (await lead({ campaign_id: campaign.id, stage: 'replied' })).id;
    expect(await record(named, { type: 'customer' })).toMatchObject({ is_goal: false });
    expect(await record(named, { type: 'demo_booked' })).toMatchObject({
      is_goal: true,
      lead: { stage: 'won' },
    });
    const editors = await buildAudience(app.build, { org_id, product_id: pad });
    const free = await buildCampaign(app.build, {
      ...about,
      audience_id: editors.id,
      goal: 'Ten studios by May',
    });
    const editor = (await lead({ campaign_id: free.id, kind: 'editor' })).id;
    expect(await record(editor, { type: 'coverage_published' })).toMatchObject({
      is_goal: true,
      lead: { stage: 'won' },
    });
    expect((await linesOf(app, editor)).map(({ kind }) => kind)).toEqual([
      'outcome_recorded',
      'stage_changed',
    ]);
    const maintainer = (await lead({ kind: 'maintainer' })).id;
    expect((await record(maintainer, { type: 'customer' })).is_goal).toBe(false);
  });

  test('refuses a day to come, and an agent that says a lead was won', async () => {
    const { id } = await lead({ stage: 'replied' });
    expect(
      await app.as.member.refused('lead.outcome_record', { lead_id: id, type: 'customer', on: '2027-01-13' }),
    ).toMatchObject({ reason: 'invalid', field: 'on' });
    const agent = await app.platformAgent('supervisor', { productId: pad });
    for (const input of [
      { type: 'customer' as const },
      { type: 'trial_started' as const, reference_permission: 'logo' as const },
    ]) {
      expect((await agent.call('lead.outcome_record', { lead_id: id, ...input })).status).toBe('refused');
    }
    expect((await agent.ok('lead.outcome_record', { lead_id: id, type: 'demo_booked' })).lead.stage).toBe(
      'in_conversation',
    );
  });
});

describe('lead.note_add', () => {
  test('puts the note on the timeline', async () => {
    const { id } = await lead();
    const { event } = await app.as.member.ok('lead.note_add', { lead_id: id, note: ' She likes print. ' });
    expect(event).toMatchObject({ kind: 'note', note: 'She likes print.', by: { name: 'Lin Wei' } });
    expect((await app.as.member.ok('lead.get', { lead_id: id })).events.at(-1)?.id).toBe(event.id);
    expect(JSON.stringify(await app.audit('lead.note_add'))).not.toContain('print');
  });
});
