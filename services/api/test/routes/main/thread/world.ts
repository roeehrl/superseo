/** A conversation that a released sequence started, and what came back in it. */
import { randomUUID } from 'node:crypto';
import { people, type TestApp } from '@superseo/api/testing';
import type { Drafts, MailMessages, MailThreads } from '@superseo/db';
import { buildApproval, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildFile } from '@superseo/testing/builders/mcp_events_platform';
import { buildLeadPerson, buildMailMessage, buildMailThread } from '@superseo/testing/builders/outreach';
import { buildVenue } from '@superseo/testing/builders/venue';
import type { Insertable } from 'kysely';
import { mailbox, noteVersion, org_id, person, sequence, type World } from '../outreach/world.ts';

/** A released sequence of the product with its mailbox. */
export async function running(app: TestApp, product_id: string) {
  const from = await mailbox(app);
  const of = await sequence(app, product_id, { state: 'running', mailbox_id: from.id });
  return { from, of };
}

let made = 0;
/** Somebody who had the first of two steps, in a thread that waits for their reply. */
export async function written(
  app: TestApp,
  product_id: string,
  { from, of }: { from: { id: string }; of: World },
  given: { thread?: Partial<Insertable<MailThreads>>; colleague?: boolean; step_sent?: number } = {},
) {
  made += 1;
  const email = `ada${made}@press-${made}.example`;
  const step_sent = given.step_sent ?? 1;
  const {
    lead,
    person: human,
    enrollment,
    messages,
  } = await person(app, product_id, of, {
    name: 'Ada Holm',
    email,
    enrollment: { state: 'waiting', step_sent, next_send_at: null },
  });
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.updateTable('leads').set({ stage: 'in_sequence' }).where('id', '=', lead.id).execute(),
  );
  const thread = await buildMailThread(app.build, {
    org_id,
    mailbox_id: from.id,
    lead_id: lead.id,
    lead_person_id: human.id,
    sequence_id: of.id,
    subject: 'A note',
    ...given.thread,
  });
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('sequence_enrollments')
      .set({ thread_id: thread.id })
      .where('id', '=', enrollment.id)
      .execute(),
  );
  const hour = 3_600_000;
  await buildMailMessage(app.build, {
    org_id,
    thread_id: thread.id,
    direction: 'outbound',
    from_address: null,
    sequence_message_id: messages[step_sent - 1]?.id ?? null,
    happened_at: new Date(app.clock.now().getTime() - 5 * hour),
  });
  const colleague =
    given.colleague === true
      ? await buildLeadPerson(app.build, { org_id, lead_id: lead.id, name: 'Bo Lie' })
      : null;
  return { lead, person: human, email, enrollment, messages, thread, colleague };
}
export type Written = Awaited<ReturnType<typeof written>>;

/** A message from them, with its text in a file. The newest comes last. */
export async function reply(
  app: TestApp,
  to: Pick<Written, 'thread' | 'email'>,
  text: string | null,
  values: Partial<Insertable<MailMessages>> = {},
) {
  let body_file_id: string | null = null;
  if (text !== null) {
    const r2_key = `org/${org_id}/mail/${randomUUID()}`;
    await app.fakes.files.files.put({ key: r2_key, body: Buffer.from(text), content_type: 'text/plain' });
    body_file_id = (
      await buildFile(app.build, {
        org_id,
        kind: 'capture',
        state: 'ready',
        size_bytes: text.length,
        ready_at: app.build.at(),
        r2_key,
      })
    ).id;
  }
  return buildMailMessage(app.build, {
    org_id,
    thread_id: to.thread.id,
    from_address: to.email,
    body_file_id,
    ...values,
  });
}

/** An answer in the thread that a standing approval let go two hours ago. */
export async function answeredAlone(app: TestApp, product_id: string, mailbox_id: string, thread_id: string) {
  const [held] = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('venues').select('id').where('network', '=', 'email').limit(1).execute(),
  );
  const venue = held ?? (await buildVenue(app.build, { network: 'email' }));
  const standing = await buildStandingApproval(app.build, {
    org_id,
    product_id,
    venue_id: venue.id,
    kind: 'email_answer',
    mailbox_id,
    scope: { campaign: null, reply_details: ['asks_question'] },
    state: 'active',
    given_by: people.dana.membershipId,
    given_at: app.build.at(),
    starts_at: app.build.at(),
    examples: JSON.stringify([{}, {}, {}]),
  });
  const used_at = new Date(app.clock.now().getTime() - 2 * 3_600_000);
  const request = await buildApproval(app.build, {
    org_id,
    product_id,
    kind: 'standing',
    operation: 'thread.reply_send',
    record_kind: 'mail_thread',
    record_id: thread_id,
    standing_approval_id: standing.id,
    second_reader: 'agreed',
    waits_because: null,
    expires_at: null,
    leaves_at: used_at,
    state: 'used',
    use_by: app.build.at(3_600_000),
    used_at,
    sends_done: 1,
  });
  return { standing, request, used_at };
}

/** The answer of a thread, whose checks passed: the draft of the thread, with `versions` versions. */
export async function answerDraft(
  app: TestApp,
  product_id: string,
  venue_id: string,
  to: Pick<Written, 'thread' | 'person'>,
  given: { draft?: Partial<Insertable<Drafts>>; versions?: number } = {},
) {
  const { thread } = to;
  const draft = await app.build.row('drafts', {
    org_id,
    product_id,
    venue_id,
    state: 'ready',
    route: 'api',
    text_kind: 'email_answer',
    title: 'Re: A note',
    mailbox_id: thread.mailbox_id,
    mail_thread_id: thread.id,
    lead_person_id: to.person.id,
    ...given.draft,
  });
  let version = await noteVersion(app, draft);
  for (let number = 2; number <= (given.versions ?? 1); number += 1) {
    version = await noteVersion(app, draft, number);
  }
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.updateTable('mail_threads').set({ draft_id: draft.id }).where('id', '=', thread.id).execute(),
  );
  return { draft, version };
}

/** Somebody who asked a question, and nobody has answered it. */
export async function asking(
  app: TestApp,
  product_id: string,
  world: Awaited<ReturnType<typeof running>>,
  values: Partial<Insertable<MailMessages>> = {},
) {
  const one = await written(app, product_id, world, {
    thread: { state: 'needs_answer', reply_kind: values.reply_kind ?? 'interested' },
  });
  const message = await reply(app, one, 'What does it cost?', {
    reply_kind: 'interested',
    reply_detail: 'asks_question',
    sorted_by: 'model',
    sorted_at: app.clock.now(),
    ...values,
  });
  return { ...one, message };
}
