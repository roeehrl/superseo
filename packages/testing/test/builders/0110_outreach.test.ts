/** Each builder of the tables of 0110_outreach.sql makes a row that the database takes. */
import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Build } from '../../src/builders/build.ts';
import {
  buildLead,
  buildLeadEvent,
  buildLeadFact,
  buildLeadPerson,
  buildMailbox,
  buildMailHealth,
  buildMailMessage,
  buildMailThread,
  buildOptOutToken,
  buildSequence,
  buildSequenceEnrollment,
  buildSequenceMessage,
  buildSequenceStep,
  buildSuppression,
} from '../../src/builders/outreach.ts';
import { buildProduct } from '../../src/builders/product.ts';
import { createTestClock } from '../../src/clock.ts';
import { codonic, people, seedWorld, tidewater } from '../../src/world/index.ts';

let database: TestDatabase;
let build: Build;

beforeAll(async () => {
  const clock = createTestClock();
  database = await createTestDatabase({ clock });
  ({ build } = await seedWorld(database.owner, clock));
});

afterAll(() => database?.drop());

/** A product, a mailbox with its connection, and a lead with one person. */
async function ground(org_id: string, owner_member_id: string) {
  const product = await buildProduct(build, { org_id });
  const connection = await build.row('connections', {
    org_id,
    provider: 'gmail',
    kind: 'mail',
    credential_kind: 'oauth',
    consent_expires_at: build.at(),
  });
  const mailbox = await buildMailbox(build, { org_id, owner_member_id, connection_id: connection.id });
  const lead = await buildLead(build, { org_id, product_id: product.id });
  const person = await buildLeadPerson(build, { org_id, lead_id: lead.id });
  return { product, connection, mailbox, lead, person };
}

describe('the builders of outreach', () => {
  it.each([
    [codonic.id, people.dana.membershipId],
    [tidewater.id, people.ravi.membershipId],
  ])('makes one row of each kind for %s', async (org_id, member) => {
    const { product, mailbox, lead, person } = await ground(org_id, member);
    const lead_id = lead.id;
    const mailbox_id = mailbox.id;
    expect(mailbox).toMatchObject({ org_id, state: 'connecting', domain: 'studio.example' });
    expect(lead).toMatchObject({ org_id, product_id: product.id, stage: 'found' });
    expect(person).toMatchObject({ org_id, lead_id, email_check: 'unchecked', removed_at: null });

    expect(await buildMailHealth(build, { org_id, mailbox_id })).toMatchObject({ org_id, mailbox_id });
    expect(await buildLeadFact(build, { org_id, lead_id })).toMatchObject({ lead_id, used_for: 'trait' });

    const sequence = await buildSequence(build, { org_id, product_id: product.id });
    expect(sequence).toMatchObject({ org_id, state: 'draft' });
    const sequence_id = sequence.id;
    const step = await buildSequenceStep(build, { org_id, sequence_id });
    expect(step).toMatchObject({ sequence_id, position: 1 });

    const thread = await buildMailThread(build, { org_id, mailbox_id, lead_id });
    expect(thread).toMatchObject({ mailbox_id, lead_id, state: 'awaiting_reply' });

    const enrollment = await buildSequenceEnrollment(build, {
      org_id,
      sequence_id,
      lead_id,
      lead_person_id: person.id,
    });
    expect(enrollment).toMatchObject({ sequence_id, state: 'scheduled', step_sent: 0 });
    expect(enrollment.address_hash).toHaveLength(32);
    expect(enrollment.address_hash).not.toEqual(Buffer.alloc(32));

    expect(await buildOptOutToken(build, { org_id, mailbox_id })).toMatchObject({
      mailbox_id,
      used_at: null,
    });
    expect(
      await buildSequenceMessage(build, {
        org_id,
        sequence_id,
        enrollment_id: enrollment.id,
        step_id: step.id,
      }),
    ).toMatchObject({ sequence_id, state: 'planned', frozen_at: null });
    expect(await buildMailMessage(build, { org_id, thread_id: thread.id })).toMatchObject({
      thread_id: thread.id,
      direction: 'inbound',
      reply_kind: null,
    });
    expect(await buildLeadEvent(build, { org_id, lead_id })).toMatchObject({ lead_id, kind: 'found' });
    expect(await buildSuppression(build, { org_id })).toMatchObject({
      org_id,
      kind: 'address',
      lifted_at: null,
    });
  });

  it('makes two of each beside each other, and the later states that need more columns', async () => {
    const org_id = codonic.id;
    const { product, mailbox, lead, person } = await ground(org_id, people.dana.membershipId);
    const lead_id = lead.id;
    const mailbox_id = mailbox.id;
    const product_id = product.id;

    await buildLead(build, { org_id, product_id });
    expect(await buildLead(build, { org_id, product_id, stage: 'closed' })).toMatchObject({
      closed_reason: 'no_reply',
    });
    await buildLeadPerson(build, { org_id, lead_id });
    await buildMailHealth(build, { org_id, mailbox_id });
    await buildMailHealth(build, { org_id, mailbox_id });
    await buildMailThread(build, { org_id, mailbox_id, lead_id });
    await buildMailThread(build, { org_id, mailbox_id, lead_id, state: 'closed' });
    await buildOptOutToken(build, { org_id, mailbox_id });
    await buildOptOutToken(build, { org_id, mailbox_id });
    await buildSuppression(build, { org_id });
    expect(await buildSuppression(build, { org_id, kind: 'domain', lifted_at: build.at() })).toMatchObject({
      kind: 'domain',
      lift_reason: 'Added by mistake',
    });
    await buildLeadEvent(build, { org_id, lead_id, kind: 'note' });
    expect(await buildLeadEvent(build, { org_id, lead_id, kind: 'outcome_recorded' })).toMatchObject({
      outcome_type: 'demo_booked',
    });

    // The release of a sequence points at an approval, a table of another area.
    const approval = await build.row('approvals', {
      org_id,
      product_id,
      kind: 'item',
      operation: 'outreach.sequence_start',
      payload: {},
      payload_hash: 'a'.repeat(64),
      asked_by_kind: 'person',
      expires_at: build.at(7 * 24 * 3_600_000),
      waits_because: 'no_standing',
    });
    for (const state of ['running', 'paused_itself', 'paused', 'finished'] as const) {
      expect(
        await buildSequence(build, {
          org_id,
          product_id,
          state,
          mailbox_id,
          approval_id: approval.id,
        }),
      ).toMatchObject({ state });
    }
    await buildSequence(build, { org_id, product_id, state: 'stopped' });

    const sequence_id = (await buildSequence(build, { org_id, product_id })).id;
    const step = await buildSequenceStep(build, { org_id, sequence_id });
    const second = await buildSequenceStep(build, { org_id, sequence_id, position: 2 });
    expect(second).toMatchObject({ subject: null, wait_days: 3 });
    const given = { org_id, sequence_id, lead_id, lead_person_id: person.id };
    const stopped = await buildSequenceEnrollment(build, { ...given, state: 'stopped' });
    expect(stopped).toMatchObject({ stopped_reason: 'removed' });
    const other = await buildLeadPerson(build, { org_id, lead_id });
    const held = await buildSequenceEnrollment(build, { ...given, lead_person_id: other.id, state: 'held' });
    const message = { org_id, sequence_id, enrollment_id: held.id };
    expect(await buildSequenceMessage(build, { ...message, step_id: step.id, state: 'sent' })).toMatchObject({
      state: 'sent',
      sent_at: build.at(),
    });
    expect(
      await buildSequenceMessage(build, { ...message, step_id: second.id, position: 2, state: 'bounced' }),
    ).toMatchObject({ subject: null, bounced_at: build.at() });
  });
});
