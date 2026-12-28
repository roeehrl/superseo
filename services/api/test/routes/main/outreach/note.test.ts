import { createHash } from 'node:crypto';
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildMailMessage, buildMailThread, buildSuppression } from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { dayMs, mailVenue, missing, noteDraft, noteVersion, org_id, sequence } from './world.ts';

let app: TestApp;
let pad: string;
let other: string;
let email: string;
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
  email = (await mailVenue(app)).id;
});
afterAll(() => app.close());

const send = (draft_version_id: string, input: object = {}) =>
  app.as.member.call('outreach.note_send', { draft_version_id, ...input });
const refused = (draft_version_id: string) =>
  app.as.member.refused('outreach.note_send', { draft_version_id });
const asked = async (id: string, input: object = {}) => {
  const answer = await send(id, input);
  if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
  return answer;
};
const ownLink = /\n\nUnsubscribe with one click: https:\/\/api\.superseo\.example\/u\/([\w-]{32})$/;
const tokenOf = (token_hash: Buffer) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('opt_out_tokens')
      .select(['address', 'mailbox_id'])
      .where('token_hash', '=', token_hash)
      .execute(),
  );
const ago = (days: number) => new Date(app.clock.now().getTime() - days * dayMs);

describe('outreach.note_send', () => {
  test('asks for exactly this email to this person, and with the yes hands it to the sender', async () => {
    const { draft, version, person, lead, mailbox } = await noteDraft(app, pad, email);
    const { approval } = await asked(version.id, { note: 'She asked for tools in her talk' });
    expect(await app.find('approvals', approval.id)).toMatchObject({
      operation: 'outreach.note_send',
      standing_kind: 'email_first',
      record_kind: 'lead_person',
      record_id: person.id,
      draft_version_id: version.id,
      asked_note: 'She asked for tools in her talk',
      sends_total: 1,
      payload: {
        draft_version_id: version.id,
        mailbox: { id: mailbox.id, address: mailbox.address },
        person: { id: person.id },
        lead: { id: lead.id },
        to: person.email,
        subject: 'A question',
        body: expect.stringMatching(ownLink),
        thread_id: null,
      },
    });
    // The text is the draft, and only the link of this one recipient stands behind it.
    const held = await app.find('approvals', approval.id);
    const body = String((held?.payload as { body?: string } | undefined)?.body);
    expect(body.startsWith(`${version.body}\n\n`)).toBe(true);
    const token = createHash('sha256')
      .update(ownLink.exec(body)?.[1] ?? '')
      .digest();
    expect(await tokenOf(token)).toEqual([{ address: person.email, mailbox_id: mailbox.id }]);
    expect((await app.find('drafts', draft.id))?.state).toBe('waiting_approval');
    expect((await asked(version.id)).approval.id).toBe(approval.id);
    expect(app.fakes.jobs.of('send.approved')).toHaveLength(0);

    await app.approve(approval.id);
    expect(await app.runApproved(approval.id)).toMatchObject({
      status: 'ok',
      data: {
        approval_id: approval.id,
        draft_id: draft.id,
        person: { id: person.id },
        mailbox_id: mailbox.id,
        leaves_at: app.clock.now().toISOString(),
      },
    });
    expect(app.fakes.jobs.of('send.approved').at(-1)).toMatchObject({
      payload: { approval_id: approval.id },
      key: `send.approved:${approval.id}`,
      queue: `mailbox:${mailbox.id}`,
    });
    expect((await app.find('drafts', draft.id))?.state).toBe('approved');
  });

  test('refuses a person whom nobody may write to', async () => {
    const cases: [string, object, object, string, RegExp][] = [
      ['a maintainer', {}, { kind: 'maintainer' }, 'guardrail', /never by email/],
      ['not qualified', {}, { stage: 'found' }, 'state', /qualified/],
      ['closed', {}, { stage: 'closed', closed_reason: 'declined' }, 'state', /closed/],
      ['written to', { last_written_at: ago(10) }, {}, 'limit', /was written to/],
      ['taken out', { removed_at: ago(1) }, {}, 'invalid', /taken out/],
    ];
    for (const [what, human, lead, reason, text] of cases) {
      const { version } = await noteDraft(app, pad, email, {}, human, lead);
      const answer = await refused(version.id);
      expect(answer.reason, what).toBe(reason);
      expect(answer.next?.text, what).toMatch(text);
    }
    const listed = await noteDraft(app, pad, email);
    await buildSuppression(app.build, { org_id, value: listed.person.email ?? '' });
    expect(await refused(listed.version.id)).toMatchObject({ reason: 'guardrail', field: 'do_not_contact' });
    const busy = await noteDraft(app, pad, email);
    await app.as.member.ok('outreach.sequence_enroll', {
      sequence_id: (await sequence(app, pad)).id,
      person_id: busy.person.id,
    });
    expect((await refused(busy.version.id)).next?.text).toContain('one at a time');
  });

  test('somebody who opts out after the yes gets nothing', async () => {
    const { version, person } = await noteDraft(app, pad, email);
    const { approval } = await asked(version.id);
    await app.approve(approval.id);
    await buildSuppression(app.build, { org_id, value: person.email ?? '' });
    const before = app.fakes.jobs.of('send.approved').length;
    expect((await app.runApproved(approval.id)).status).toBe('refused');
    expect(app.fakes.jobs.of('send.approved')).toHaveLength(before);
  });

  test('what was approved for one address does not go to another', async () => {
    const { version, person } = await noteDraft(app, pad, email);
    const { approval } = await asked(version.id);
    await app.approve(approval.id);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('lead_people')
        .set({ email: 'new@elsewhere.example' })
        .where('id', '=', person.id)
        .execute(),
    );
    expect(await app.runApproved(approval.id)).toMatchObject({
      status: 'refused',
      refusal: { reason: 'state' },
    });
  });

  test('has the checks of its mailbox made again just before it leaves', async () => {
    const checks = (id: string) =>
      app.fakes.jobs.of('mail.check_sending').filter(({ payload }) => payload.mailbox_id === id);
    const old = await noteDraft(app, pad, email);
    const recent = await noteDraft(app, pad, email);
    for (const [id, checked_at] of [
      [old.mailbox.id, ago(2)],
      [recent.mailbox.id, ago(1 / 48)],
    ] as const) {
      await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('mailboxes').set({ checked_at }).where('id', '=', id).execute(),
      );
    }
    await asked(old.version.id);
    const { approval } = await asked(recent.version.id);
    expect(checks(old.mailbox.id)).toHaveLength(1);
    expect(checks(recent.mailbox.id)).toHaveLength(0);
    // The yes comes hours later. What was fresh when it was asked for is not fresh any more.
    await app.clock.advance(3 * 3_600_000);
    await app.approve(approval.id);
    await app.runApproved(approval.id);
    expect(checks(recent.mailbox.id)).toHaveLength(1);
    const kinds = app.fakes.jobs.added
      .filter(({ queue }) => queue === `mailbox:${recent.mailbox.id}`)
      .map(({ kind }) => kind);
    expect(kinds).toEqual(['mail.check_sending', 'send.approved']);
  });

  test('goes on in a thread that nobody answered, and points to the answer where somebody did', async () => {
    const made = await noteDraft(app, pad, email, {}, { last_written_at: ago(10) });
    const { lead, person, mailbox, draft, version } = made;
    const thread = await buildMailThread(app.build, {
      org_id,
      lead_id: lead.id,
      lead_person_id: person.id,
      mailbox_id: mailbox.id,
      subject: 'A question',
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('drafts')
        .set({ mail_thread_id: thread.id, title: '' })
        .where('id', '=', draft.id)
        .execute(),
    );
    const { approval } = await asked(version.id);
    expect((await app.find('approvals', approval.id))?.payload).toMatchObject({
      thread_id: thread.id,
      subject: 'A question',
    });
    await buildMailMessage(app.build, {
      org_id,
      thread_id: thread.id,
      direction: 'inbound',
      from_address: person.email ?? '',
    });
    expect((await refused(version.id)).next?.operation).toBe('thread.reply_send');

    const foreign = await noteDraft(app, pad, email, { mail_thread_id: thread.id });
    expect((await refused(foreign.version.id)).field).toBe('draft_version_id');
  });

  test('takes the newest version of a draft that is an email, with a subject', async () => {
    const { draft, version } = await noteDraft(app, pad, email);
    await noteVersion(app, draft, 2);
    expect(await refused(version.id)).toMatchObject({ reason: 'state', next: { operation: 'draft.get' } });
    const post = await noteDraft(app, pad, email, { lead_person_id: null });
    expect((await refused(post.version.id)).next?.text).toContain('no email');
    const bare = await noteDraft(app, pad, email, { title: '' });
    expect((await refused(bare.version.id)).next?.text).toContain('subject');
    expect((await refused(missing)).reason).toBe('not_found');
  });

  test('a check that failed keeps it here, and an editor always waits for a person', async () => {
    const { version } = await noteDraft(app, pad, email);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('guardrail_checks')
        .set({ result: 'fail' })
        .where('draft_version_id', '=', version.id)
        .where('check_key', '=', 'never_say')
        .execute(),
    );
    expect(await refused(version.id)).toMatchObject({ reason: 'guardrail', field: 'never_say' });
    const editor = await noteDraft(app, pad, email, {}, {}, { kind: 'editor' });
    const { approval } = await asked(editor.version.id);
    expect((await app.find('approvals', approval.id))?.standing_kind).toBeNull();
  });

  test('an agent of another product does not send it', async () => {
    const { version } = await noteDraft(app, pad, email);
    const agent = await app.platformAgent('supervisor', { productId: other });
    expect((await agent.refused('outreach.note_send', { draft_version_id: version.id })).reason).toBe(
      'scope',
    );
  });
});
