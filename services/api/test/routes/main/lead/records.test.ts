import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildApproval } from '@superseo/testing/builders/draft';
import {
  buildLead,
  buildLeadEvent,
  buildLeadFact,
  buildLeadPerson,
  buildMailThread,
  buildSuppression,
} from '@superseo/testing/builders/outreach';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { complete, mailVenue, missing, person, started, studio, withOptOutHost } from '../outreach/world.ts';
import { answerDraft, asking, running } from '../thread/world.ts';
import { idsUnder, linesOf } from './world.ts';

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
const human = (lead_id: string, values: object) => buildLeadPerson(app.build, { org_id, lead_id, ...values });
const merge = (lead_id: string, other_lead_id: string) =>
  app.as.member.ok('lead.merge', { lead_id, other_lead_id });
const sending = {
  state: 'approved',
  decided_at: new Date('2027-01-12T08:00:00Z'),
  decided_channel: 'app',
  decided_by: people.dana.membershipId,
  decided_session_id: missing,
  use_by: new Date('2027-02-12T08:00:00Z'),
  sending_since: new Date('2027-01-12T08:59:00Z'),
} as const;

describe('lead.merge', () => {
  test('keeps both histories, and one row for whoever was in both', async () => {
    const kept = await lead({ name: 'Fjord', stage: 'qualified', domain: null, fit_summary: 'Ours' });
    const goes = await lead({
      name: 'Fjord AS',
      stage: 'replied',
      domain: 'fjord.example',
      country: 'NO',
      fit_summary: 'Theirs',
      next_step: 'Call',
      next_step_due: '2027-01-20',
    });
    const mia = await human(kept.id, { name: 'Mia Berg', email: 'mia@fjord.example', is_primary: true });
    const twin = await human(goes.id, {
      name: 'M. Berg',
      email: 'MIA@fjord.example',
      role: 'Founder',
      is_primary: true,
    });
    const bare = await human(kept.id, { name: 'Bo Lie', email: null, email_source_url: null });
    const full = await human(goes.id, { name: 'bo lie', email: 'bo@fjord.example' });
    const cy = await human(goes.id, { name: 'Cy', email: 'cy@fjord.example' });
    const fact = await buildLeadFact(app.build, { org_id, lead_id: goes.id });
    const line = await buildLeadEvent(app.build, { org_id, lead_id: goes.id, kind: 'note', note: 'Old' });
    const thread = await buildMailThread(app.build, {
      org_id,
      mailbox_id: world.from.id,
      lead_id: goes.id,
      lead_person_id: twin.id,
    });
    const task = await buildTask(app.build, {
      org_id,
      product_id: pad,
      record_kind: 'lead',
      record_id: goes.id,
    });
    const child = await lead({ referred_from_lead_id: goes.id });

    expect(await merge(kept.id, goes.id)).toMatchObject({
      merged_lead_id: goes.id,
      moved: { people: 1, facts: 1, threads: 1, events: 1 },
      people_joined: 2,
      lead: {
        id: kept.id,
        name: 'Fjord',
        stage: 'replied',
        domain: 'fjord.example',
        country: 'NO',
        fit: { summary: 'Ours' },
        next_step: { text: 'Call', due: '2027-01-20' },
      },
    });
    expect(await app.find('leads', goes.id)).toBeUndefined();
    expect(await app.find('lead_people', mia.id)).toMatchObject({
      is_primary: true,
      role: 'Founder',
      removed_at: null,
    });
    expect((await app.find('lead_people', twin.id))?.removed_at).toEqual(app.clock.now());
    // The row with the address stays, whichever record it was in.
    expect((await app.find('lead_people', bare.id))?.removed_at).toEqual(app.clock.now());
    expect(await app.find('lead_people', full.id)).toMatchObject({ removed_at: null, lead_id: kept.id });
    expect(await app.find('lead_people', cy.id)).toMatchObject({ removed_at: null, lead_id: kept.id });
    expect((await app.find('lead_facts', fact.id))?.lead_id).toBe(kept.id);
    expect(await app.find('mail_threads', thread.id)).toMatchObject({
      lead_id: kept.id,
      lead_person_id: mia.id,
    });
    expect((await app.find('tasks', task.id))?.record_id).toBe(kept.id);
    expect((await app.find('leads', child.id))?.referred_from_lead_id).toBe(kept.id);
    const lines = await linesOf(app, kept.id);
    expect(lines.map(({ id }) => id)).toContain(line.id);
    expect(lines.find(({ kind }) => kind === 'merged')).toMatchObject({
      note: 'Joined with the record Fjord AS',
      from_stage: 'qualified',
      to_stage: 'replied',
      details: { merged_lead_id: goes.id },
    });
  });

  test('an open record says where a closed one stands, and nobody becomes first twice', async () => {
    const closed = await lead({ stage: 'closed', closed_reason: 'no_reply' });
    const open = await lead({ stage: 'found', referred_from_lead_id: closed.id });
    const only = await human(open.id, { name: 'Di', is_primary: true });
    const { lead: joined } = await merge(closed.id, open.id);
    expect(joined).toMatchObject({ stage: 'found', closed: null });
    expect((await app.find('lead_people', only.id))?.is_primary).toBe(true);
    expect((await app.find('leads', closed.id))?.referred_from_lead_id).toBeNull();
  });

  const closed = (closed_reason: string, more: object = {}) => ({ stage: 'closed', closed_reason, ...more });
  test.each([
    ['a decline', closed('declined', { closed_note: 'No' }), { stage: 'found' }, 'closed', 'declined'],
    ['a decline', { stage: 'in_sequence' }, closed('declined'), 'closed', 'declined'],
    ['a wrong person', { stage: 'qualified' }, closed('wrong_person'), 'closed', 'wrong_person'],
    ['a decline and another end', closed('no_reply'), closed('declined'), 'closed', 'declined'],
    ['a decline and a talk', closed('declined'), { stage: 'in_conversation' }, 'in_conversation', null],
    ['a decline and a reply', { stage: 'replied' }, closed('declined'), 'replied', null],
    ['no reply', closed('no_reply'), { stage: 'in_sequence' }, 'in_sequence', null],
  ])('%s: %j with %j', async (_what, one, two, stage, reason) => {
    const kept = await lead(one);
    const goes = await lead(two);
    const done = await merge(kept.id, goes.id);
    expect(done.lead.stage).toBe(stage);
    expect(done.lead.closed?.reason ?? null).toBe(reason);
  });

  test.each([
    ['replied', { stage: 'replied' }, 'stage_set'],
    ['declined', { stage: 'closed', closed_reason: 'declined' }, 'stage_set'],
    ['is on the do-not-contact list', { stage: 'qualified', domain: 'merged-no.example' }, 'suppressed'],
  ])('nobody gets the next step when the other record %s', async (_what, values, stopped_reason) => {
    if ('domain' in values) {
      await buildSuppression(app.build, { org_id, kind: 'domain', value: String(values.domain) });
    }
    const one = await person(app, pad, world.of, {
      email: `m-${stopped_reason}-${values.stage}@joined.example`,
    });
    const goes = await lead(values);
    expect(await merge(one.lead.id, goes.id)).toMatchObject({ people_stopped: 1, messages_cancelled: 2 });
    expect(await app.find('sequence_enrollments', one.enrollment.id)).toMatchObject({
      state: 'stopped',
      stopped_reason,
    });
  });

  test('nobody is stopped where the two are before a reply', async () => {
    const one = await person(app, pad, world.of, { email: 'goes-on@joined.example' });
    expect(await merge(one.lead.id, (await lead({ stage: 'qualified' })).id)).toMatchObject({
      people_stopped: 0,
      messages_cancelled: 0,
    });
    expect((await app.find('sequence_enrollments', one.enrollment.id))?.state).toBe('scheduled');
  });

  test('somebody in a sequence keeps their place, and a request that names the record is withdrawn', async () => {
    const own = await complete(app, pad);
    const [first] = own.studios;
    const asked = await app.as.member.call('outreach.sequence_start', { sequence_id: own.id });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    const kept = await lead();
    const twin = await human(kept.id, { name: 'Mia', email: first?.person.email, is_primary: true });
    await merge(kept.id, first?.lead.id ?? '');
    expect((await app.find('approvals', asked.approval.id))?.state).toBe('cancelled');
    expect((await app.find('sequences', own.id))?.state).toBe('draft');
    expect(await app.find('sequence_enrollments', first?.enrollment_id ?? '')).toMatchObject({
      state: 'scheduled',
      lead_id: kept.id,
      lead_person_id: first?.person.id,
    });
    expect(await app.find('lead_people', first?.person.id ?? '')).toMatchObject({
      removed_at: null,
      is_primary: true,
    });
    expect((await app.find('lead_people', twin.id))?.removed_at).toEqual(app.clock.now());
  });

  test('refuses one lead twice, and leads of two products', async () => {
    const { id } = await lead();
    const strange = await buildLead(app.build, { org_id, product_id: other });
    for (const other_lead_id of [id, strange.id]) {
      expect(await app.as.member.refused('lead.merge', { lead_id: id, other_lead_id })).toMatchObject({
        reason: 'invalid',
        field: 'other_lead_id',
      });
    }
    expect(await app.as.member.refused('lead.merge', { lead_id: id, other_lead_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('lead.delete', () => {
  test('says what goes, and takes the lead with its conversations and files', async () => {
    const one = await asking(app, pad, world);
    const { draft } = await answerDraft(app, pad, email, one);
    const asked = await app.as.member.call('thread.reply_send', { thread_id: one.thread.id });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    const entry = await buildSuppression(app.build, { org_id, value: one.email });
    const task = await buildTask(app.build, {
      org_id,
      product_id: pad,
      state: 'needs_person',
      record_kind: 'mail_thread',
      record_id: one.thread.id,
    });
    const lead_id = one.lead.id;
    const would = await app.as.member.call('lead.delete', { lead_id }, { confirm: false });
    expect(would).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: `Deletes ${one.lead.name} with 1 person, 1 conversation, 1 email that had not left, and its facts and history. It cannot be undone. 1 do-not-contact entry stays.`,
      },
    });
    expect(await app.find('leads', lead_id)).toBeDefined();

    expect(await app.as.member.ok('lead.delete', { lead_id, reason: 'They asked for it' })).toEqual({
      lead_id,
      name: one.lead.name,
      people: 1,
      threads: 1,
      people_stopped: 1,
      messages_cancelled: 1,
      do_not_contact_kept: 1,
    });
    expect(await app.find('leads', lead_id)).toBeUndefined();
    expect(await idsUnder(app, 'mail_threads', lead_id)).toEqual([]);
    expect((await app.find('approvals', asked.approval.id))?.state).toBe('cancelled');
    expect((await app.find('drafts', draft.id))?.state).toBe('discarded');
    expect((await app.find('files', one.message.body_file_id ?? ''))?.state).toBe('deleted');
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'cancelled' });
    expect((await app.find('suppression', entry.id))?.lifted_at).toBeNull();
    expect((await app.audit('lead.delete')).at(-1)).toMatchObject({ reason: 'They asked for it' });
  });

  test('a sequence goes on for the others', async () => {
    const own = await started(app, pad);
    const [first, second] = own.studios;
    await app.as.member.ok('lead.delete', { lead_id: first?.lead.id ?? '' });
    expect((await app.find('sequences', own.id))?.state).toBe('running');
    expect((await app.find('sequence_enrollments', second?.enrollment_id ?? ''))?.state).toBe('scheduled');
  });

  test('waits while an email to it leaves', async () => {
    const one = await studio(app, pad);
    await buildApproval(app.build, {
      org_id,
      product_id: pad,
      operation: 'outreach.note_send',
      record_kind: 'lead_person',
      record_id: one.person.id,
      ...sending,
    });
    const refused = await app.as.member.refused('lead.delete', { lead_id: one.lead.id });
    expect(refused).toMatchObject({ reason: 'state' });
    const kept = await lead();
    expect(
      await app.as.member.refused('lead.merge', { lead_id: kept.id, other_lead_id: one.lead.id }),
    ).toMatchObject({ reason: 'state' });
    expect(await person(app, pad, world.of, { email: 'ed@stays.example' })).toBeDefined();
  });
});
