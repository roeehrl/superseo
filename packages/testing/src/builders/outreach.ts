/**
 * Mailboxes, leads, sequences, mail and the do-not-contact list. Chapter 27 section 12, the states of chapter
 * 21 sections 10 to 13. A builder given a later state fills the columns that the state asks for.
 */
import { createHash } from 'node:crypto';
import type {
  LeadEvents,
  LeadFacts,
  LeadPeople,
  Leads,
  Mailboxes,
  MailHealth,
  MailMessages,
  MailThreads,
  OptOutTokens,
  SequenceEnrollments,
  SequenceMessages,
  SequenceSteps,
  Sequences,
  Suppression,
} from '@superseo/db';
import type { Build, Given } from './build.ts';

const DAY_MS = 24 * 3_600_000;

const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest();

/** The connection is a row of `connections` of the organization. Only a removed mailbox has none. */
export const buildMailbox = (
  build: Build,
  values: Given<Mailboxes, 'org_id' | 'owner_member_id' | 'connection_id'>,
) => {
  const { address = `mailbox${build.next()}@studio.example` } = values;
  return build.row('mailboxes', {
    address,
    domain: address.slice(address.indexOf('@') + 1),
    sender_name: 'Sample Sender',
    ...values,
  });
};

/** A mailbox has one row for a day, so each call takes an earlier day than the one before. */
export const buildMailHealth = (build: Build, values: Given<MailHealth, 'org_id' | 'mailbox_id'>) =>
  build.row('mail_health', {
    day: build
      .at(-build.next() * DAY_MS)
      .toISOString()
      .slice(0, 10),
    ...values,
  });

export const buildLead = (build: Build, values: Given<Leads, 'org_id' | 'product_id'>) => {
  const n = build.next();
  return build.row('leads', {
    kind: 'buyer',
    name: `Lead ${n}`,
    domain: `lead-${n}.example`,
    source: 'run',
    source_url: `https://lead-${n}.example/about`,
    ...(values.stage === 'closed' ? { closed_reason: 'no_reply' } : {}),
    ...values,
  });
};

/** A person with a published address, which a place in a sequence needs. */
export const buildLeadPerson = (build: Build, values: Given<LeadPeople, 'org_id' | 'lead_id'>) => {
  const n = build.next();
  return build.row('lead_people', {
    name: `Person ${n}`,
    email: `person${n}@lead.example`,
    email_source_url: 'https://lead.example/team',
    email_read_at: build.at(),
    ...values,
  });
};

export const buildLeadFact = (build: Build, values: Given<LeadFacts, 'org_id' | 'lead_id'>) =>
  build.row('lead_facts', {
    claim: `Claim ${build.next()}`,
    source_url: 'https://lead.example/news',
    read_at: build.at(),
    used_for: 'trait',
    ...values,
  });

/**
 * A draft of a sequence. A released state needs a `mailbox_id` and an `approval_id` from the caller: the hash,
 * the dates and the times of the state are filled in.
 */
export const buildSequence = (build: Build, values: Given<Sequences, 'org_id' | 'product_id'>) => {
  const { state = 'draft' } = values;
  const released =
    state === 'running' || state === 'paused_itself' || state === 'paused' || state === 'finished';
  return build.row('sequences', {
    name: `Sequence ${build.next()}`,
    lead_kind: 'buyer',
    cap_per_day: 12,
    ...(released
      ? { payload_hash: sha256('released'), started_at: build.at(), not_after: build.at(30 * DAY_MS) }
      : {}),
    ...(state === 'paused' || state === 'paused_itself' ? { paused_at: build.at() } : {}),
    ...(state === 'finished' ? { finished_at: build.at() } : {}),
    ...(state === 'stopped' ? { stopped_at: build.at() } : {}),
    ...values,
  });
};

/**
 * The first step. A sequence has one step at a position, so a later one is given its `position`, and has no
 * subject of its own.
 */
export const buildSequenceStep = (build: Build, values: Given<SequenceSteps, 'org_id' | 'sequence_id'>) => {
  const { position = 1 } = values;
  return build.row('sequence_steps', {
    position,
    ...(position === 1 ? { subject: `Subject ${build.next()}` } : { wait_days: 3 }),
    body: 'Hello, a short note about our product.',
    ...values,
  });
};

/** A conversation that the platform started and that nobody answered yet. */
export const buildMailThread = (
  build: Build,
  values: Given<MailThreads, 'org_id' | 'mailbox_id' | 'lead_id'>,
) => {
  const n = build.next();
  return build.row('mail_threads', {
    gmail_thread_id: `thread-${n}`,
    subject: `Subject ${n}`,
    last_message_at: build.at(),
    ...(values.state === 'closed' ? { closed_at: build.at() } : {}),
    ...values,
  });
};

/**
 * The person needs an address, and is in one sequence at a time while scheduled, waiting or held. The hash is
 * taken from the person by the database, whatever is given here.
 */
export const buildSequenceEnrollment = (
  build: Build,
  values: Given<SequenceEnrollments, 'org_id' | 'sequence_id' | 'lead_id' | 'lead_person_id'>,
) =>
  build.row('sequence_enrollments', {
    address_hash: Buffer.alloc(32),
    ...(values.state === 'held' ? { held_reason: 'out_of_office', held_until: build.at(7 * DAY_MS) } : {}),
    ...(values.state === 'stopped' ? { stopped_reason: 'removed' } : {}),
    ...values,
  });

export const buildOptOutToken = (build: Build, values: Given<OptOutTokens, 'org_id' | 'mailbox_id'>) => {
  const n = build.next();
  return build.row('opt_out_tokens', {
    token_hash: sha256(`opt-out-${n}`),
    address: `person${n}@lead.example`,
    ...values,
  });
};

/**
 * A planned message of the first step, not frozen yet. An enrollment has one message at a position. A sent or
 * bounced one is frozen and has what Gmail answered.
 */
export const buildSequenceMessage = (
  build: Build,
  values: Given<SequenceMessages, 'org_id' | 'sequence_id' | 'enrollment_id' | 'step_id'>,
) => {
  const { position = 1, state = 'planned' } = values;
  const n = build.next();
  const sent = state === 'sent' || state === 'bounced';
  return build.row('sequence_messages', {
    position,
    ...(position === 1 ? { subject: `Subject ${n}` } : {}),
    body: 'Hello, a short note about our product.',
    ...(sent || values.frozen_at ? { frozen_at: build.at(), message_hash: sha256(`message-${n}`) } : {}),
    ...(sent
      ? { sent_at: build.at(), gmail_message_id: `sent-${n}`, rfc_message_id: `<sent-${n}@mail.example>` }
      : {}),
    ...(state === 'bounced' ? { bounced_at: build.at() } : {}),
    ...values,
  });
};

/** A message that came in and is not sorted yet. */
export const buildMailMessage = (build: Build, values: Given<MailMessages, 'org_id' | 'thread_id'>) => {
  const n = build.next();
  return build.row('mail_messages', {
    gmail_message_id: `message-${n}`,
    direction: 'inbound',
    from_address: `person${n}@lead.example`,
    happened_at: build.at(),
    ...values,
  });
};

export const buildLeadEvent = (build: Build, values: Given<LeadEvents, 'org_id' | 'lead_id'>) =>
  build.row('lead_events', {
    kind: 'found',
    actor_kind: 'person',
    ...(values.kind === 'outcome_recorded'
      ? { outcome_type: 'demo_booked', outcome_on: build.at().toISOString().slice(0, 10) }
      : {}),
    ...(values.kind === 'note' ? { note: 'A note' } : {}),
    ...values,
  });

/** An entry that a person added and nobody lifted. */
export const buildSuppression = (build: Build, values: Given<Suppression, 'org_id'>) => {
  const n = build.next();
  return build.row('suppression', {
    kind: 'address',
    value: values.kind === 'domain' ? `domain-${n}.example` : `person${n}@lead.example`,
    reason: 'Asked not to be written to',
    source: 'person',
    ...(values.lifted_at ? { lift_reason: 'Added by mistake' } : {}),
    ...values,
  });
};
