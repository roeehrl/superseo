/** The records that the tests of outreach and of the do-not-contact list start from. */

import { codonic, people, type TestApp } from '@superseo/api/testing';
import { guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import type {
  Drafts,
  LeadFacts,
  LeadPeople,
  Leads,
  Mailboxes,
  SequenceEnrollments,
  Sequences,
} from '@superseo/db';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildApproval } from '@superseo/testing/builders/draft';
import {
  buildLead,
  buildLeadFact,
  buildLeadPerson,
  buildMailbox,
  buildSequence,
  buildSequenceEnrollment,
  buildSequenceMessage,
  buildSequenceStep,
} from '@superseo/testing/builders/outreach';
import { buildVenue } from '@superseo/testing/builders/venue';
import type { Insertable } from 'kysely';
import type { OptOutHost } from '../../../../src/domain/outreach/index.ts';

export const org_id = codonic.id;
export const missing = '00000000-0000-4000-8000-000000000001';
export const dayMs = 24 * 3_600_000;

/** Where `/u/:token` answers: the host of the main API, as the connectors port is to say it. */
export const platformHost = 'api.superseo.example';
/** Gives the port that address where the program does not yet. The tests are about what comes after. */
export function withOptOutHost(app: TestApp): void {
  const port: object & Partial<OptOutHost> = app.main.api.ports.connectors as object;
  if (port.opt_out_host === undefined) Object.assign(port, { opt_out_host: platformHost });
}

/** A mailbox of Dana's that sends, unless the values say something else. */
export async function mailbox(app: TestApp, values: Partial<Insertable<Mailboxes>> = {}) {
  const connection = await buildConnection(app.build, {
    org_id,
    provider: 'gmail',
    kind: 'mail',
    state: 'healthy',
  });
  return buildMailbox(app.build, {
    org_id,
    connection_id: connection.id,
    owner_member_id: people.dana.membershipId,
    state: 'sending',
    last_synced_at: app.clock.now(),
    ...values,
  });
}

const approved = {
  state: 'approved',
  decided_at: new Date('2027-01-12T08:00:00Z'),
  decided_channel: 'app',
  decided_by: people.dana.membershipId,
  decided_session_id: '00000000-0000-4000-8000-0000000000aa',
  use_by: new Date('2027-02-12T08:00:00Z'),
} as const;

/** A sequence with two steps. In a state after its release it has the approval that released it. */
export async function sequence(
  app: TestApp,
  product_id: string,
  values: Partial<Insertable<Sequences>> = {},
) {
  const { state = 'draft' } = values;
  const row = await buildSequence(app.build, { org_id, product_id });
  const steps = [
    await buildSequenceStep(app.build, {
      org_id,
      sequence_id: row.id,
      subject: 'A note for {{lead_name}}',
      body: 'Hi {{first_name}},\n\nWe make a text editor.',
    }),
    await buildSequenceStep(app.build, { org_id, sequence_id: row.id, position: 2, body: 'One more thing.' }),
  ];
  const approval =
    state === 'draft'
      ? null
      : await buildApproval(app.build, {
          org_id,
          product_id,
          operation: 'outreach.sequence_start',
          record_kind: 'sequence',
          record_id: row.id,
          sends_total: 4,
          ...(state === 'waiting_for_approval' ? {} : approved),
        });
  const isReleased = ['running', 'paused', 'paused_itself'].includes(state);
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('sequences')
      .set({
        approval_id: approval?.id ?? null,
        payload_hash: approval === null ? null : Buffer.alloc(32, 7),
        ...(isReleased
          ? { started_at: app.clock.now(), not_after: new Date(app.clock.now().getTime() + 30 * dayMs) }
          : {}),
        ...(state === 'paused' || state === 'paused_itself' ? { paused_at: app.clock.now() } : {}),
        ...(state === 'stopped' ? { stopped_at: app.clock.now() } : {}),
        ...values,
      })
      .where('id', '=', row.id)
      .execute(),
  );
  return { id: row.id, name: row.name, steps, approval };
}
export type World = Awaited<ReturnType<typeof sequence>>;

/** Somebody in a sequence, with a message for each step that has not left. */
export async function person(
  app: TestApp,
  product_id: string,
  of: World,
  given: {
    name?: string;
    email?: string;
    line?: string;
    frozen?: boolean;
    enrollment?: Partial<Insertable<SequenceEnrollments>>;
  } = {},
) {
  const lead = await buildLead(app.build, { org_id, product_id });
  const human = await buildLeadPerson(app.build, {
    org_id,
    lead_id: lead.id,
    name: given.name ?? 'Ann Berg',
    ...(given.email === undefined ? {} : { email: given.email }),
  });
  const enrollment = await buildSequenceEnrollment(app.build, {
    org_id,
    sequence_id: of.id,
    lead_id: lead.id,
    lead_person_id: human.id,
    state: 'scheduled',
    next_send_at: app.clock.now(),
    ...given.enrollment,
  });
  const messages = [];
  for (const step of of.steps) {
    const isSent = step.position <= (given.enrollment?.step_sent ?? 0);
    messages.push(
      await buildSequenceMessage(app.build, {
        org_id,
        sequence_id: of.id,
        enrollment_id: enrollment.id,
        step_id: step.id,
        position: step.position,
        state: isSent ? 'sent' : 'planned',
        ...(given.frozen === true ? { frozen_at: app.clock.now() } : {}),
        ...(step.position === 1 && given.line !== undefined ? { variable_line: given.line } : {}),
      }),
    );
  }
  return { lead, person: human, enrollment, messages };
}

const text = [
  {
    subject: 'A question for {{lead_name}}',
    body: 'Hi {{first_name}},\n\n{{personal_line}}\n\nWe make a text editor that saves one plain HTML file. Would that help your studio?',
  },
  { body: 'Did you see my note, {{first_name}}? One line back is enough.', wait_days: 4 },
];
export const optOut = 'Reply "no" and I will not write again.';

/** The place of the rulebook where the pacing of mail stands. The seed has none, so each test file makes one. */
export const mailVenue = (app: TestApp) =>
  buildVenue(app.build, {
    network: 'email',
    name: 'Email',
    text_tier: 'draft_ok',
    verify_state: 'verified',
    post_route: 'api',
    reply_route: 'api',
  });

let made = 0;
/** A qualified studio with one person and a fact about it. */
export async function studio(
  app: TestApp,
  product_id: string,
  values: Partial<Insertable<Leads>> = {},
  human: Partial<Insertable<LeadPeople>> = {},
  fact: Partial<Insertable<LeadFacts>> = {},
) {
  made += 1;
  const lead = await buildLead(app.build, {
    org_id,
    product_id,
    name: `Studio ${made}`,
    stage: 'qualified',
    ...values,
  });
  const known = await buildLeadPerson(app.build, {
    org_id,
    lead_id: lead.id,
    name: `Mia ${made} Berg`,
    is_primary: true,
    email: `mia@studio-${made}.example`,
    ...human,
  });
  const read = await buildLeadFact(app.build, {
    org_id,
    lead_id: lead.id,
    claim: `It built the site number ${made}`,
    read_at: app.clock.now(),
    ...fact,
  });
  return { lead, person: known, fact: read };
}

const lines = [
  'The shop you built for the bakery in Porto loads faster than any I tried this week.',
  'Your talk about print styles in Ghent made me rewrite my own invoices.',
  'I read how you moved forty museum pages to static files last spring.',
  'The colour picker on the ferry timetable is a lovely detail.',
];

/** A draft that can be released: a mailbox that sends, two steps, and people with a sentence each. */
export async function complete(
  app: TestApp,
  product_id: string,
  given: {
    people?: number;
    lead_kind?: string;
    input?: object;
    mailbox?: Partial<Insertable<Mailboxes>>;
  } = {},
) {
  withOptOutHost(app);
  const from = await mailbox(app, { checked_at: app.clock.now(), ...given.mailbox });
  const { id, name } = await app.as.member.ok('outreach.sequence_create', {
    product_id,
    lead_kind: (given.lead_kind ?? 'buyer') as 'buyer',
    name: 'Studios',
    mailbox_id: from.id,
    cap_per_day: 5,
    steps: text,
    opt_out_line: optOut,
    ...given.input,
  });
  const studios = [];
  for (let index = 0; index < (given.people ?? 2); index += 1) {
    const one = await studio(app, product_id, { kind: given.lead_kind ?? 'buyer' });
    const { added } = await app.as.member.ok('outreach.sequence_enroll', {
      sequence_id: id,
      lead_id: one.lead.id,
      personal_line: lines[index % lines.length] ?? '',
      lead_fact_id: one.fact.id,
    });
    studios.push({ ...one, enrollment_id: added[0]?.enrollment_id ?? '' });
  }
  return { id, name, mailbox: from, studios };
}

/** The same after a person said yes. */
export async function started(app: TestApp, product_id: string, given: Parameters<typeof complete>[2] = {}) {
  const made = await complete(app, product_id, given);
  const asked = await app.as.member.call('outreach.sequence_start', { sequence_id: made.id });
  if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
  await app.approve(asked.approval.id);
  const done = await app.runApproved(asked.approval.id);
  if (done.status !== 'ok') throw new Error(JSON.stringify(done));
  return { ...made, approval_id: asked.approval.id };
}

/** A note as a draft that passed its checks, to a person of a qualified lead. */
export async function noteDraft(
  app: TestApp,
  product_id: string,
  venue_id: string,
  values: Partial<Insertable<Drafts>> = {},
  human: Partial<Insertable<LeadPeople>> = {},
  lead: Partial<Insertable<Leads>> = {},
) {
  const to = await studio(app, product_id, lead, human);
  const from = await mailbox(app);
  const draft = await app.build.row('drafts', {
    org_id,
    product_id,
    venue_id,
    state: 'ready',
    route: 'api',
    text_kind: 'first_email',
    title: 'A question',
    mailbox_id: from.id,
    lead_person_id: to.person.id,
    ...values,
  });
  const version = await noteVersion(app, draft);
  return { ...to, mailbox: from, draft, version };
}

let versions = 0;
export async function noteVersion(app: TestApp, draft: { id: string; product_id: string }, version = 1) {
  versions += 1;
  const row = await app.build.row('draft_versions', {
    org_id,
    draft_id: draft.id,
    version,
    author_kind: 'platform_agent',
    author_agent_type: 'outreach',
    check_state: 'passed',
    body: `Hi Mia,\n\nWould a plain HTML editor help with number ${versions}?\n\n${optOut}`,
  });
  for (const { key } of guardrailChecks) {
    await app.build.row('guardrail_checks', {
      org_id,
      product_id: draft.product_id,
      draft_version_id: row.id,
      check_key: key,
      result: 'pass',
    });
  }
  return row;
}
