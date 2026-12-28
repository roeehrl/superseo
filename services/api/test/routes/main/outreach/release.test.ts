import { createTestApp, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildLeadFact, buildSuppression } from '@superseo/testing/builders/outreach';
import { buildCampaign } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { asJob } from '../../../../src/domain/machines/call.ts';
import { deskFor, finishReading, messageMayLeave } from '../../../../src/domain/release/index.ts';
import { hashOf } from '../../../../src/pipeline/canonical.ts';
import {
  complete,
  dayMs,
  mailbox,
  mailVenue,
  missing,
  noteDraft,
  optOut,
  org_id,
  sequence,
  started,
  studio,
} from './world.ts';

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

const day = (days: number) => new Date(app.clock.now().getTime() + days * dayMs);
const preview = (sequence_id: string) => app.as.member.ok('outreach.sequence_preview', { sequence_id });
const start = (sequence_id: string, input: object = {}) =>
  app.as.member.call('outreach.sequence_start', { sequence_id, ...input });
const refusedStart = (sequence_id: string, input: object = {}) =>
  app.as.member.refused('outreach.sequence_start', { sequence_id, ...input });
const asked = async (sequence_id: string, input: object = {}) => {
  const answer = await start(sequence_id, input);
  if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
  return answer.approval.id;
};
type Table = Parameters<TestApp['find']>[0];
const set = (table: Table, id: string, values: object) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable(table as 'sequences')
      .set(values)
      .where('id', '=', id)
      .execute(),
  );
const messagesOf = (sequence_id: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('sequence_messages')
      .selectAll()
      .where('sequence_id', '=', sequence_id)
      .orderBy('scheduled_at')
      .execute(),
  );
const eventsOf = async (id: string) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);
const asWorker = <Result>(work: (desk: ReturnType<typeof deskFor>) => Promise<Result>) => {
  const { api } = app.main;
  return asJob(
    { database: api.database, clock: app.clock, ids: api.ids, jobs: api.ports.jobs },
    { server: 'main', orgId: org_id, jobKind: 'release.second_reader' },
    (call) => work(deskFor(call, api.ports.machines, api.config.hard)),
  );
};

describe('outreach.sequence_preview', () => {
  test('shows the plan, every message with its checks, the payload and its fingerprint', async () => {
    const { id, studios, mailbox: from } = await complete(app, pad);
    const shown = await preview(id);
    expect(shown).toMatchObject({
      state: 'draft',
      people_count: 2,
      message_count: 4,
      problems: [],
      may_start: true,
      plan: { cap_per_day: 5, mailbox_cap: 5, people_not_placed: 0 },
      expect: { replies: { least: 0, most: 1 }, based_on: 'vendor' },
      payload: {
        sequence_id: id,
        mailbox: { id: from.id, address: from.address },
        cap_per_day: 5,
        opt_out_line: optOut,
        people: studios.map((one) => ({
          person_id: one.person.id,
          address: one.person.email,
          lead: { id: one.lead.id },
          fact: { id: one.fact.id, claim: one.fact.claim },
        })),
      },
    });
    expect(shown.plan.days.reduce((sum, { sends }) => sum + sends, 0)).toBe(4);
    expect(shown.messages.every((one) => one.checks.length > 0 && one.planned_at !== null)).toBe(true);
    expect(shown.messages[0]?.body).toMatch(
      new RegExp(`${optOut} https://api\\.superseo\\.example/u/[\\w-]{32}$`),
    );
    expect(shown.lines_check?.state).toBe('pass');
    expect(shown.fingerprint).toMatch(/^[0-9a-f]{4} [0-9a-f]{4} [0-9a-f]{4}$/);
    // Every email lies in the morning of a working day, and the second at least four days after the first.
    for (const { planned_at } of shown.messages) {
      const at = new Date(planned_at ?? '');
      expect([0, 6]).not.toContain(at.getUTCDay());
      expect(at.getUTCHours()).toBeGreaterThanOrEqual(6);
      expect(at.getUTCHours()).toBeLessThan(12);
    }
    const mine = shown.messages.filter((one) => one.enrollment_id === studios[0]?.enrollment_id);
    const [first = 0, second = 0] = mine.map((one) => Date.parse(one.planned_at ?? ''));
    expect(second - first).toBeGreaterThanOrEqual(4 * dayMs);
    // It ends a week after the last email, and the same is shown again.
    const last = Date.parse(shown.plan.last_at ?? '');
    const end = Date.parse(shown.plan.not_after ?? '');
    expect(end - last).toBeGreaterThanOrEqual(7 * dayMs);
    expect(end - last).toBeLessThan(8 * dayMs);
    expect(await preview(id)).toEqual(shown);
  });

  test('names everything that is missing from an empty draft', async () => {
    const { id } = await app.as.member.ok('outreach.sequence_create', {
      product_id: pad,
      lead_kind: 'buyer',
      mailbox_id: null,
    });
    expect(await preview(id)).toMatchObject({
      may_start: false,
      payload: null,
      fingerprint: null,
      messages: [],
      problems: ['Choose the mailbox that it is sent from.', 'Write its first email.'],
    });
  });

  test('leaves the days that another sequence of the mailbox has planned', async () => {
    const first = await started(app, pad, { input: { cap_per_day: 2 }, mailbox: { cap_today: 2 } });
    const { id } = await app.as.member.ok('outreach.sequence_create', {
      product_id: pad,
      lead_kind: 'buyer',
      name: 'Second',
      mailbox_id: first.mailbox.id,
      cap_per_day: 2,
      steps: [{ subject: 'A question', body: `Hi {{first_name}}. ${optOut}` }],
    });
    await app.as.member.ok('outreach.sequence_enroll', {
      sequence_id: id,
      lead_id: (await studio(app, pad)).lead.id,
    });
    const taken = (await preview(first.id)).plan.days.map((one) => one.day);
    const { plan } = await preview(id);
    expect(plan.days).toHaveLength(1);
    expect(taken).not.toContain(plan.days[0]?.day);
  });

  test('counts from the own replies once three sequences have finished', async () => {
    const product = (await buildProduct(app.build, { org_id, key: 'counted' })).id;
    for (let index = 0; index < 3; index += 1) {
      const { id, studios } = await started(app, product);
      await set('sequences', id, { state: 'finished' });
      await set('sequence_enrollments', studios[0]?.enrollment_id ?? '', { state: 'replied', step_sent: 1 });
      await set('sequence_enrollments', studios[1]?.enrollment_id ?? '', { state: 'done', step_sent: 2 });
    }
    const agent = await app.platformAgent('supervisor', { productId: product });
    const { id } = await complete(app, product);
    const shown = await agent.ok('outreach.sequence_preview', { sequence_id: id });
    expect(shown.expect).toEqual({
      replies: { least: 1, most: 1 },
      interested: 0,
      based_on: 'own',
      sequences: 3,
    });
  });

  test('is not for an agent of another product', async () => {
    const { id } = await complete(app, pad, { people: 1 });
    const agent = await app.platformAgent('supervisor', { productId: other });
    expect((await agent.refused('outreach.sequence_preview', { sequence_id: id })).reason).toBe('scope');
  });
});

describe('outreach.sequence_start', () => {
  test('waits for a person, and with the yes freezes every message and runs', async () => {
    const { id, studios } = await complete(app, pad);
    const shown = await preview(id);
    const approval_id = await asked(id, { fingerprint: shown.fingerprint, note: 'Eight studios first' });
    expect(await app.find('sequences', id)).toMatchObject({ state: 'waiting_for_approval', approval_id });
    const approval = await app.find('approvals', approval_id);
    expect(approval).toMatchObject({
      operation: 'outreach.sequence_start',
      record_kind: 'sequence',
      record_id: id,
      sends_total: 4,
      standing_kind: 'email_first',
      asked_note: 'Eight studios first',
      payload: shown.payload,
    });
    // The same again is the same request.
    expect(await asked(id)).toBe(approval_id);

    await app.approve(approval_id);
    expect(await app.runApproved(approval_id)).toMatchObject({
      status: 'ok',
      data: { sequence_id: id, state: 'running', approval_id, people: 2, messages: 4 },
    });
    const row = await app.find('sequences', id);
    expect(row).toMatchObject({ state: 'running', approval_id, started_at: app.clock.now() });
    expect(row?.payload_hash?.toString('hex')).toBe(approval?.payload_hash);
    expect(row?.not_after?.toISOString()).toBe(shown.payload?.not_after);
    const messages = await messagesOf(id);
    expect(messages).toHaveLength(4);
    for (const message of messages) {
      const approved = shown.payload?.messages.find(
        (one) => one.enrollment_id === message.enrollment_id && one.position === message.position,
      );
      expect(message.message_hash?.equals(hashOf(approved))).toBe(true);
      expect(message.frozen_at).toEqual(app.clock.now());
      expect(message.scheduled_at).not.toBeNull();
      const leave = await asWorker((desk) =>
        messageMayLeave(desk, { approval_id, message: approved as never, to: approved?.to ?? '' }),
      );
      expect(leave.outcome).not.toBe('never');
    }
    for (const { enrollment_id, lead } of studios) {
      const first = messages.find((one) => one.enrollment_id === enrollment_id && one.position === 1);
      expect(await app.find('sequence_enrollments', enrollment_id)).toMatchObject({
        state: 'scheduled',
        next_send_at: first?.scheduled_at,
      });
      expect((await app.find('leads', lead.id))?.stage).toBe('in_sequence');
      expect(await eventsOf(lead.id)).toContain('lead.in_sequence');
    }
    expect(await eventsOf(id)).toContain('sequence.started');
    expect((await refusedStart(id)).reason).toBe('state');
    // What was released stays to be read.
    expect(await preview(id)).toMatchObject({
      state: 'running',
      may_start: false,
      fingerprint: shown.fingerprint,
      payload: shown.payload,
    });
  });

  test('a person taken out meanwhile is left out, and any other change needs a new yes', async () => {
    const one = await complete(app, pad);
    const approval_id = await asked(one.id);
    await app.as.member.ok('outreach.sequence_remove', { person_id: one.studios[0]?.person.id ?? '' });
    await app.approve(approval_id);
    expect(await app.runApproved(approval_id)).toMatchObject({
      status: 'ok',
      data: { people: 1, messages: 2 },
    });

    const two = await complete(app, pad);
    const id = await asked(two.id);
    await set('sequences', two.id, { opt_out_line: 'Changed past the approval.' });
    await app.approve(id);
    expect(await app.runApproved(id)).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
    expect((await app.find('sequences', two.id))?.state).toBe('waiting_for_approval');
  });

  test('a change while it waits withdraws the request, and the draft can be asked for again', async () => {
    const { id } = await complete(app, pad);
    const first = await asked(id);
    await app.as.member.ok('outreach.sequence_update', { sequence_id: id, cap_per_day: 4 });
    expect(await app.find('sequences', id)).toMatchObject({ state: 'draft', approval_id: null });
    expect(await app.find('approvals', first)).toMatchObject({ state: 'cancelled' });
    const second = await asked(id);
    expect(second).not.toBe(first);
    expect((await app.find('sequences', id))?.approval_id).toBe(second);
  });

  test('a plan that moved replaces the request that waits', async () => {
    const { id, studios } = await complete(app, pad);
    const first = await asked(id);
    await app.as.member.ok('outreach.sequence_remove', { person_id: studios[0]?.person.id ?? '' });
    const second = await asked(id);
    expect(await app.find('approvals', first)).toMatchObject({ state: 'cancelled' });
    expect(await app.find('sequences', id)).toMatchObject({
      state: 'waiting_for_approval',
      approval_id: second,
    });
  });

  test('refuses what a person could not let out either, and names it', async () => {
    const listed = await complete(app, pad);
    await buildSuppression(app.build, { org_id, value: listed.studios[0]?.person.email ?? '' });
    expect(await refusedStart(listed.id)).toMatchObject({ reason: 'guardrail', field: 'do_not_contact' });

    const old = await complete(app, pad);
    await set('lead_facts', old.studios[0]?.fact.id ?? '', { read_at: day(-91) });
    const said = await refusedStart(old.id);
    expect(said).toMatchObject({ reason: 'guardrail', field: 'fact_sheet' });
    expect(said.next?.text).toContain('91 days ago');

    const gone = await complete(app, pad);
    await set('lead_facts', gone.studios[0]?.fact.id ?? '', { removed_at: day(0) });
    expect((await refusedStart(gone.id)).next?.text).toContain('taken away');

    const silent = await complete(app, pad);
    await set('mailboxes', silent.mailbox.id, { state: 'paused_itself' });
    expect(await refusedStart(silent.id)).toMatchObject({
      reason: 'state',
      next: { operation: 'outreach.mailbox_get' },
    });

    const short = await complete(app, pad, { input: { not_after: day(3).toISOString() } });
    expect((await refusedStart(short.id)).next?.text).toContain('does not fit the dates');

    const past = await complete(app, pad, { input: { not_after: day(30).toISOString() } });
    await set('sequences', past.id, { not_after: day(-1) });
    expect((await refusedStart(past.id)).next?.text).toContain('last day has passed');

    // Without a line of its own the platform's stands before the link, and that is a way out.
    const plain = await complete(app, pad, { input: { opt_out_line: undefined } });
    expect((await preview(plain.id)).may_start).toBe(true);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('sequence_messages')
        .set({ opt_out_token_id: null })
        .where('sequence_id', '=', plain.id)
        .execute(),
    );
    expect((await preview(plain.id)).may_start).toBe(false);
    expect(await refusedStart(plain.id)).toMatchObject({ reason: 'guardrail', field: 'rulebook' });

    const empty = await complete(app, pad, { people: 0 });
    expect((await refusedStart(empty.id)).next?.operation).toBe('outreach.sequence_enroll');
    const over = await sequence(app, pad, { state: 'stopped' });
    expect((await refusedStart(over.id)).next?.operation).toBe('outreach.sequence_create');
    expect((await refusedStart(missing)).reason).toBe('not_found');
  });

  test('refuses a fingerprint of another plan, and has an old check of the mailbox made again', async () => {
    const { id, mailbox: from } = await complete(app, pad, { mailbox: { checked_at: day(-2) } });
    expect((await refusedStart(id, { fingerprint: '0000 0000 0000' })).field).toBe('fingerprint');
    await asked(id);
    expect(app.fakes.jobs.of('mail.check_sending').at(-1)).toMatchObject({
      payload: { mailbox_id: from.id },
      key: `mail.check_sending:${from.id}`,
    });
  });

  test('looks at every person again, and refuses with who may not be written to', async () => {
    const cases: [string, 'leads' | 'lead_people', object, string, RegExp][] = [
      ['closed', 'leads', { stage: 'closed', closed_reason: 'declined' }, 'state', /closed/],
      ['answered', 'leads', { stage: 'in_conversation' }, 'state', /in conversation/],
      ['of another kind', 'leads', { kind: 'partner' }, 'state', /partner/],
      ['written to', 'lead_people', { last_written_at: day(-5) }, 'state', /was written to/],
      ['taken out', 'lead_people', { removed_at: day(0) }, 'state', /taken out/],
      ['with a bad address', 'lead_people', { email_check: 'bad' }, 'state', /check/],
    ];
    for (const [what, table, values, reason, text] of cases) {
      const { id, studios } = await complete(app, pad);
      const [one] = studios;
      await set(table, (table === 'leads' ? one?.lead.id : one?.person.id) ?? '', values);
      const answer = await refusedStart(id);
      expect(answer, what).toMatchObject({ reason, next: { operation: 'outreach.sequence_remove' } });
      expect(answer.next?.text, what).toMatch(text);
      expect((await preview(id)).may_start, what).toBe(false);
    }
  });

  test('a person who may not be written to by the time of the yes stops the start', async () => {
    const { id, studios } = await complete(app, pad);
    const approval_id = await asked(id);
    await set('leads', studios[0]?.lead.id ?? '', {
      stage: 'closed',
      closed_reason: 'declined',
    });
    await app.approve(approval_id);
    const done = await app.runApproved(approval_id);
    expect(done).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
    expect((await app.find('sequences', id))?.state).toBe('waiting_for_approval');
    expect((await messagesOf(id)).every((one) => one.message_hash === null)).toBe(true);
  });

  test('every fact by which a lead qualified has to be read in the last 90 days', async () => {
    const { id, studios } = await complete(app, pad);
    const [one] = studios;
    const second = await buildLeadFact(app.build, {
      org_id,
      lead_id: one?.lead.id ?? '',
      claim: 'It hires a developer',
      used_for: 'signal',
      read_at: day(-90),
    });
    expect((await preview(id)).may_start).toBe(true);
    await set('lead_facts', second.id, { read_at: day(-91) });
    const said = await refusedStart(id);
    expect(said).toMatchObject({ field: 'fact_sheet', next: { operation: 'lead.refresh' } });
    expect(said.next?.text).toContain('It hires a developer');
    expect(said.next?.text).toContain(one?.lead.name);
    // One that the page says no more is no reason that the sequence rests on.
    await set('lead_facts', second.id, { changed_at: day(0) });
    expect((await preview(id)).may_start).toBe(true);
  });

  test('without a sentence of their own a person is shown with the fact by which the lead qualified', async () => {
    const { id } = await complete(app, pad, {
      people: 0,
      input: { steps: [{ subject: 'A question', body: 'Hi {{first_name}}. Would an editor help?' }] },
    });
    const one = await studio(app, pad);
    await app.as.member.ok('outreach.sequence_enroll', { sequence_id: id, lead_id: one.lead.id });
    expect((await preview(id)).payload?.people).toMatchObject([
      { person_id: one.person.id, fact: { id: one.fact.id, claim: one.fact.claim } },
    ]);
    await set('lead_facts', one.fact.id, { removed_at: day(0) });
    const said = await refusedStart(id);
    expect(said).toMatchObject({ field: 'fact_sheet' });
    expect(said.next?.text).toContain('No public fact');
    // Somebody whom the team knows needs none.
    await set('lead_people', one.person.id, { known_contact_at: day(-10) });
    expect((await preview(id)).may_start).toBe(true);
  });

  test('mail to an editor always waits for a person', async () => {
    const { id } = await complete(app, pad, { lead_kind: 'editor' });
    expect(await app.find('approvals', await asked(id))).toMatchObject({ standing_kind: null });
  });
});

describe('a start under a standing approval', () => {
  /** A campaign whose first emails to founders were allowed once, and a sequence that is inside of that. */
  async function covered(given: { standing?: object | null } = {}) {
    const product_id = (await buildProduct(app.build, { org_id, key: `covered-${app.build.next()}` })).id;
    const rule = { traits: ['makes sites'], roles: ['Founder'], disqualifiers: [] };
    const audience = await buildAudience(app.build, { org_id, product_id, ...rule });
    const campaign = await buildCampaign(app.build, { org_id, product_id, audience_id: audience.id });
    const from = await mailbox(app, {
      checked_at: app.clock.now(),
      opt_out_host: 'mail.codonic.example',
    });
    const give = (values: object = {}) =>
      buildStandingApproval(app.build, {
        org_id,
        product_id,
        venue_id: email,
        mailbox_id: from.id,
        kind: 'email_first',
        state: 'active',
        starts_at: app.clock.now(),
        given_at: app.clock.now(),
        given_by: people.dana.membershipId,
        examples: json([missing, missing, missing]),
        caps: { per_day: 5 },
        scope: {
          campaign: campaign.id,
          lead_kind: 'buyer',
          audience_rule: { audience_id: audience.id, ...rule },
        },
        ...values,
      } as never);
    const standing_id = given.standing === null ? '' : (await give(given.standing)).id;
    const { id } = await app.as.member.ok('outreach.sequence_create', {
      product_id,
      campaign_id: campaign.id,
      lead_kind: 'buyer',
      mailbox_id: from.id,
      cap_per_day: 2,
      opt_out_line: optOut,
      steps: [
        {
          subject: 'A question',
          body: 'Hi {{first_name}},\n\n{{personal_line}}\n\nI am the maker, and I ask: would an HTML editor help?',
        },
        { body: 'Did you see my note? I am the maker.', wait_days: 4 },
      ],
    });
    const humans = [];
    for (const line of ['The ferry timetable is lovely.', 'Your museum archive loads in a blink.']) {
      const one = await studio(
        app,
        product_id,
        { campaign_id: campaign.id, audience_id: audience.id },
        { role: 'Founder' },
      );
      await app.as.member.ok('outreach.sequence_enroll', {
        sequence_id: id,
        lead_id: one.lead.id,
        personal_line: line,
        lead_fact_id: one.fact.id,
      });
      humans.push(one);
    }
    const draft_id = (await app.find('sequences', id))?.text_draft_id ?? '';
    return {
      id,
      standing: { id: standing_id },
      give,
      humans,
      draft_id,
      product_id,
      campaign,
      audience,
      mailbox: from,
    };
  }
  const versionsOf = (draft_id: string) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('draft_versions')
        .selectAll()
        .where('draft_id', '=', draft_id)
        .orderBy('version')
        .execute(),
    );
  /** What `draft.run_checks` leaves behind. */
  const checked = async (draft_id: string, failed?: string) => {
    const version = (await versionsOf(draft_id)).at(-1)?.id ?? '';
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('guardrail_checks')
        .set({ result: 'pass' })
        .where('draft_version_id', '=', version)
        .where('result', '=', 'pending')
        .execute(),
    );
    if (failed !== undefined) {
      await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('guardrail_checks')
          .set({ result: 'fail' })
          .where('draft_version_id', '=', version)
          .where('check_key', '=', failed)
          .execute(),
      );
    }
    await set('drafts', draft_id, { state: 'ready' });
    return version;
  };

  const letGo = (approval_id: string) =>
    app.main.api.pipeline.runApproved(
      { kind: 'job', server: 'main', channel: null, orgId: org_id, jobKind: 'release.second_reader' },
      approval_id,
    );

  test('keeps the whole text as a draft whose checks run, one version for each change', async () => {
    const { id, draft_id, humans } = await covered();
    const versions = await versionsOf(draft_id);
    expect(versions).toHaveLength(2);
    expect(versions[1]).toMatchObject({
      author_kind: 'person',
      fields: {
        email_2: expect.stringContaining(
          `Did you see my note? I am the maker.\n\n${optOut} https://mail.codonic.example/u/`,
        ),
        personal_lines: ['Your museum archive loads in a blink.'],
      },
    });
    expect(versions[1]?.body).toContain('The ferry timetable is lovely.');
    expect(app.fakes.jobs.of('draft.run_checks').map(({ payload }) => payload.draft_version_id)).toContain(
      versions[1]?.id,
    );
    // The same text is no new version.
    await app.as.member.ok('outreach.sequence_update', { sequence_id: id, name: 'Another name' });
    expect(await versionsOf(draft_id)).toHaveLength(2);
    await app.as.member.ok('outreach.sequence_remove', { person_id: humans[1]?.person.id ?? '' });
    expect(await versionsOf(draft_id)).toHaveLength(3);
  });

  test('asks for a moment while the checks are under way, and refuses a text that failed one', async () => {
    const { id, draft_id } = await covered();
    expect((await refusedStart(id)).next?.text).toContain('Ask once it ran');
    await checked(draft_id, 'fact_sheet');
    expect(await refusedStart(id)).toMatchObject({ reason: 'guardrail', field: 'fact_sheet' });
  });

  test('is released with the word of the second reader, and no person is asked', async () => {
    const { id, standing, draft_id, humans } = await covered();
    const draft_version_id = await checked(draft_id);
    expect((await start(id)).status).toBe('pending_approval');
    // Nobody was told, so it is a draft still.
    expect((await app.find('sequences', id))?.state).toBe('draft');
    expect(app.fakes.jobs.of('release.second_reader').at(-1)?.payload).toMatchObject({ draft_version_id });
    const { released } = await asWorker((desk) =>
      finishReading(desk, { draft_version_id, standing_approval_id: standing.id }, { said: 'agreed' }),
    );
    expect(released).toHaveLength(1);
    const approval_id = released[0] ?? '';
    expect((await letGo(approval_id)).status).toMatch(/ok|released/);
    expect(await app.find('approvals', approval_id)).toMatchObject({
      kind: 'standing',
      standing_approval_id: standing.id,
      sends_total: 4,
    });
    expect(await app.find('sequences', id)).toMatchObject({ state: 'running', approval_id });
    // Nobody read it before, so it says of each person why they fit (chapter 18a section 11.6).
    const shown = await app.as.viewer.ok('outreach.sequence_get', { sequence_id: id });
    expect(shown.people_in_it).toHaveLength(2);
    for (const { lead, fact } of humans) {
      const one = shown.people_in_it.find((person) => person.lead.id === lead.id);
      expect(one?.fit_summary).toBe(lead.fit_summary);
      expect(one?.qualified_by).toEqual([
        {
          id: fact.id,
          claim: fact.claim,
          criterion: fact.criterion,
          source_url: fact.source_url,
          read_at: fact.read_at.toISOString(),
        },
      ]);
    }
  });

  test('its hold lies between the release and the first email', async () => {
    const { id, standing, draft_id, humans } = await covered({ standing: { hold_minutes: 180 } });
    const draft_version_id = await checked(draft_id);
    await asked(id);
    const { released } = await asWorker((desk) =>
      finishReading(desk, { draft_version_id, standing_approval_id: standing.id }, { said: 'agreed' }),
    );
    const leaves_at = app.clock.now().getTime() + 180 * 60_000;
    const done = await letGo(released[0] ?? '');
    if (done.status !== 'ok') throw new Error(JSON.stringify(done));
    const { first_at } = done.data as { first_at: string };
    expect(Date.parse(first_at)).toBeGreaterThanOrEqual(leaves_at);
    const messages = await messagesOf(id);
    expect(messages).toHaveLength(4);
    for (const { scheduled_at, enrollment_id } of messages) {
      expect(scheduled_at?.getTime()).toBeGreaterThanOrEqual(leaves_at);
      const row = await app.find('sequence_enrollments', enrollment_id);
      expect(row?.next_send_at?.getTime()).toBeGreaterThanOrEqual(leaves_at);
    }
    expect(humans).toHaveLength(2);
  });

  test('a sequence that was written before it was given is released under it too', async () => {
    const { id, draft_id, give } = await covered({ standing: null });
    expect(draft_id).not.toBe('');
    const version = await checked(draft_id);
    const { id: standing_approval_id } = await give();
    expect((await start(id)).status).toBe('pending_approval');
    expect(app.fakes.jobs.of('release.second_reader').at(-1)?.payload).toMatchObject({
      draft_version_id: version,
    });
    const { released } = await asWorker((desk) =>
      finishReading(desk, { draft_version_id: version, standing_approval_id }, { said: 'agreed' }),
    );
    expect(released).toHaveLength(1);
  });

  test('one that was asked for before its checks ran is judged anew once it was given', async () => {
    const { id, draft_id, give } = await covered({ standing: null });
    // Without a standing approval nobody waits for the checks of a model: a person reads it.
    const first = await asked(id);
    expect(await app.find('approvals', first)).toMatchObject({ state: 'pending', draft_version_id: null });
    expect(await asked(id)).toBe(first);
    await checked(draft_id);
    await give();
    const second = await asked(id);
    expect(second).not.toBe(first);
    expect(await app.find('approvals', first)).toMatchObject({ state: 'cancelled' });
    expect((await app.find('approvals', second))?.draft_version_id).not.toBeNull();
  });

  test('a wave ends by itself no later than what releases it', async () => {
    const ends_at = day(12);
    const { id } = await covered({ standing: { ends_at } });
    const { plan, may_start } = await preview(id);
    expect(plan.not_after).toBe(ends_at.toISOString());
    expect(plan.people_not_placed).toBe(0);
    expect(may_start).toBe(true);
    // An end that a person chose stands, and then a person approves it.
    const not_after = day(30).toISOString();
    await app.as.member.ok('outreach.sequence_update', { sequence_id: id, not_after });
    expect((await preview(id)).plan.not_after).toBe(not_after);

    const short = await covered({ standing: { ends_at: day(3) } });
    const { problems } = await preview(short.id);
    expect(problems.join(' ')).toContain('when the standing approval for first emails ends');
    expect(problems.join(' ')).toContain(short.humans[0]?.person.name);
  });

  test('one person less needs no new check when the text stays, and no new yes', async () => {
    const { id, draft_id, humans } = await covered();
    await checked(draft_id);
    const waits = await asked(id);
    const add = (value: string) =>
      app.as.member.ok('suppression.add', { kind: 'address', value, reason: 'Asked on the phone' });
    // While the second reader reads, the request goes on without them.
    await add(humans[1]?.person.email ?? '');
    expect((await app.find('approvals', waits))?.state).toBe('pending');
    expect(await versionsOf(draft_id)).toHaveLength(2);

    // Of a draft that nobody asked for yet, the text without them is kept and checked at once.
    const next = await covered();
    await checked(next.draft_id);
    await add(next.humans[1]?.person.email ?? '');
    const versions = await versionsOf(next.draft_id);
    expect(versions).toHaveLength(3);
    expect(app.fakes.jobs.of('draft.run_checks').map(({ payload }) => payload.draft_version_id)).toContain(
      versions[2]?.id,
    );
    await checked(next.draft_id);
    expect((await start(next.id)).status).toBe('pending_approval');
  });

  test('a note to one founder is released under it, and one outside of the rule waits for a person', async () => {
    const { product_id, campaign, audience, mailbox: from, standing } = await covered();
    const lead = { campaign_id: campaign.id, audience_id: audience.id };
    const values = { mailbox_id: from.id, campaign_id: campaign.id };
    const inside = await noteDraft(app, product_id, email, values, { role: 'Founder' }, lead);
    const send = async (draft_version_id: string) => {
      const answer = await app.as.member.call('outreach.note_send', { draft_version_id });
      if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
      return answer.approval.id;
    };
    await send(inside.version.id);
    expect(app.fakes.jobs.of('release.second_reader').at(-1)?.payload).toMatchObject({
      draft_version_id: inside.version.id,
    });
    const { released } = await asWorker((desk) =>
      finishReading(
        desk,
        { draft_version_id: inside.version.id, standing_approval_id: standing.id },
        { said: 'agreed' },
      ),
    );
    expect(released).toHaveLength(1);
    const approval_id = released[0] ?? '';
    expect((await letGo(approval_id)).status).toMatch(/ok|released/);
    expect(await app.find('approvals', approval_id)).toMatchObject({
      kind: 'standing',
      standing_approval_id: standing.id,
      operation: 'outreach.note_send',
    });
    expect(app.fakes.jobs.of('send.approved').at(-1)?.payload).toMatchObject({ approval_id });

    const outside = await noteDraft(app, product_id, email, values, { role: 'Intern' }, lead);
    const reads = app.fakes.jobs.of('release.second_reader').length;
    const waits = await send(outside.version.id);
    expect(app.fakes.jobs.of('release.second_reader')).toHaveLength(reads);
    expect(await app.find('approvals', waits)).toMatchObject({ kind: 'item', state: 'pending' });
  });

  test('a change while the second reader reads withdraws what it reads', async () => {
    const { id, draft_id } = await covered();
    await checked(draft_id);
    const answer = await start(id);
    if (answer.status !== 'pending_approval') throw new Error(answer.status);
    await app.as.member.ok('outreach.sequence_update', {
      sequence_id: id,
      opt_out_line: 'Say no and I stop.',
    });
    expect((await app.find('approvals', answer.approval.id))?.state).toBe('cancelled');
    expect((await app.find('drafts', draft_id))?.state).toBe('drafting');
  });
});

describe('outreach.sequence_pause and outreach.sequence_resume', () => {
  const resume = (sequence_id: string) => app.as.member.ok('outreach.sequence_resume', { sequence_id });
  const refusedResume = (sequence_id: string) =>
    app.as.member.refused('outreach.sequence_resume', { sequence_id });
  const pause = (sequence_id: string) => app.as.member.ok('outreach.sequence_pause', { sequence_id });

  test('a pause keeps everybody in their place, and twice is once', async () => {
    const { id, studios } = await started(app, pad);
    expect(await pause(id)).toMatchObject({ id, state: 'paused' });
    expect(await app.find('sequences', id)).toMatchObject({ paused_by: people.lin.membershipId });
    expect(await app.find('sequence_enrollments', studios[0]?.enrollment_id ?? '')).toMatchObject({
      state: 'scheduled',
    });
    const before = (await app.events()).length;
    expect((await pause(id)).state).toBe('paused');
    expect(await app.events()).toHaveLength(before);
    const draft = await sequence(app, pad);
    expect((await app.as.member.refused('outreach.sequence_pause', { sequence_id: draft.id })).reason).toBe(
      'state',
    );
  });

  test('no campaign that stands still, no archived product and no fact that is gone is written for', async () => {
    const audience = await buildAudience(app.build, { org_id, product_id: other });
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id: other,
      audience_id: audience.id,
      state: 'active',
    });
    const input = { campaign_id: campaign.id, not_after: day(40).toISOString() };
    const draft = await complete(app, other, { input });
    const waits = await complete(app, other, { input });
    const approval_id = await asked(waits.id);
    const { id, studios } = await started(app, other, { input });
    await pause(id);

    await set('campaigns', campaign.id, { state: 'paused', paused_at: day(0) });
    expect(await refusedStart(draft.id)).toMatchObject({ next: { operation: 'campaign.resume' } });
    expect((await preview(draft.id)).problems[0]).toContain('is paused');
    expect(await refusedResume(id)).toMatchObject({ next: { operation: 'campaign.resume' } });
    await app.approve(approval_id);
    expect(await app.runApproved(approval_id)).toMatchObject({ status: 'refused' });
    expect((await app.find('sequences', waits.id))?.state).toBe('waiting_for_approval');
    await set('campaigns', campaign.id, { state: 'finished', paused_at: null, finished_at: day(0) });
    expect((await refusedResume(id)).next?.text).toContain('is finished');
    await set('campaigns', campaign.id, { state: 'active', finished_at: null });

    await set('products', other, { state: 'archived' });
    expect((await refusedResume(id)).next?.text).toContain('product is archived');
    await set('products', other, { state: 'registered' });

    const fact = studios[0]?.fact.id ?? '';
    await set('lead_facts', fact, { changed_at: day(0) });
    expect(await refusedResume(id)).toMatchObject({ reason: 'guardrail', field: 'fact_sheet' });
    await set('lead_facts', fact, { changed_at: null });
    expect((await resume(id)).sequence.state).toBe('running');
  });

  test('a resume goes on under the same approval, from now and with nothing caught up', async () => {
    const { id, approval_id, studios } = await started(app, pad, {
      input: { not_after: day(40).toISOString() },
    });
    const planned = (await messagesOf(id)).map((one) => one.scheduled_at?.getTime() ?? 0);
    await pause(id);
    await set('sequence_enrollments', studios[0]?.enrollment_id ?? '', {
      state: 'held',
      held_reason: 'sequence_stopped_itself',
    });
    app.clock.advance(7 * dayMs);
    const needs = await app.as.member.call('outreach.sequence_resume', { sequence_id: id });
    expect(needs.status).toBe('needs_confirm');
    const answer = await resume(id);
    expect(answer).toMatchObject({ sequence: { state: 'running' }, messages_planned: 4 });
    const now = app.clock.now().getTime();
    const messages = await messagesOf(id);
    expect(messages.every((one) => (one.scheduled_at?.getTime() ?? 0) > now)).toBe(true);
    expect(messages.map((one) => one.scheduled_at?.getTime())).not.toEqual(planned);
    expect(await app.find('sequence_enrollments', studios[0]?.enrollment_id ?? '')).toMatchObject({
      state: 'scheduled',
      held_reason: null,
    });
    expect(await app.find('sequences', id)).toMatchObject({ state: 'running', approval_id });
    expect(await eventsOf(id)).toContain('sequence.resumed');
  });

  test('goes on after it paused itself, with everybody who was held', async () => {
    const { id, studios, approval_id } = await started(app, pad, {
      input: { not_after: day(40).toISOString() },
    });
    const enrollment_id = studios[0]?.enrollment_id ?? '';
    await set('sequences', id, {
      state: 'paused_itself',
      paused_at: day(0),
      state_reason: 'Three unsubscribed.',
    });
    await set('sequence_enrollments', enrollment_id, {
      state: 'held',
      held_reason: 'sequence_stopped_itself',
    });
    expect((await resume(id)).sequence).toMatchObject({ state: 'running' });
    expect(await app.find('sequences', id)).toMatchObject({
      state: 'running',
      state_reason: null,
      paused_at: null,
      approval_id,
    });
    expect(await app.find('sequence_enrollments', enrollment_id)).toMatchObject({
      state: 'scheduled',
      held_reason: null,
    });
    expect((await eventsOf(id)).at(-1)).toBe('sequence.resumed');
  });

  test('an email that is tried again stays in the plan, and leaves no sooner than its next try', async () => {
    const { id } = await started(app, pad, { input: { not_after: day(40).toISOString() } });
    const [first] = await messagesOf(id);
    const next_try_at = day(3);
    await set('sequence_messages', first?.id ?? '', { state: 'retrying', attempts: 1, next_try_at });
    await pause(id);
    const answer = await resume(id);
    expect(answer.messages_planned).toBe(4);
    expect(await app.find('sequence_messages', first?.id ?? '')).toMatchObject({
      state: 'retrying',
      next_try_at,
    });
    expect((await app.find('sequence_enrollments', first?.enrollment_id ?? ''))?.next_send_at).toEqual(
      next_try_at,
    );

    // A new text and a new yes hold for it too.
    const steps = [{ subject: 'Another question', body: 'Hi {{first_name}},\n\n{{personal_line}}\n\nOK?' }];
    await app.as.member.ok('outreach.sequence_update', { sequence_id: id, steps });
    const again = await asked(id);
    const approved = (await app.find('approvals', again))?.payload as { messages: object[] };
    expect(approved.messages).toHaveLength(2);
    await app.approve(again);
    expect((await app.runApproved(again)).status).toBe('ok');
    const row = await app.find('sequence_messages', first?.id ?? '');
    expect(row).toMatchObject({ state: 'retrying', next_try_at, subject: 'Another question' });
    expect(row?.message_hash).not.toBeNull();
  });

  test('is refused while the mailbox stands, after the dates, and without its approval', async () => {
    const still = await started(app, pad);
    await set('sequences', still.id, { state: 'paused_itself', paused_at: day(0) });
    await set('mailboxes', still.mailbox.id, { state: 'paused_itself' });
    expect((await refusedResume(still.id)).next?.text).toContain('still not sending');

    const late = await started(app, pad, { input: { not_after: day(12).toISOString() } });
    await pause(late.id);
    await set('sequences', late.id, { not_after: day(2) });
    expect((await refusedResume(late.id)).next?.text).toContain('no longer fit');
    await set('sequences', late.id, { not_after: day(-1), not_before: null });
    expect((await refusedResume(late.id)).reason).toBe('expired');

    const void_ = await started(app, pad);
    await pause(void_.id);
    await set('sequences', void_.id, { payload_hash: Buffer.alloc(32, 9) });
    expect((await refusedResume(void_.id)).next?.operation).toBe('outreach.sequence_stop');

    const runs = await started(app, pad);
    expect((await refusedResume(runs.id)).reason).toBe('state');
  });

  test('an agent of another product pauses, resumes and stops nothing', async () => {
    const { id } = await started(app, pad);
    const agent = await app.platformAgent('orchestrator', { productId: other });
    for (const operation of ['outreach.sequence_pause', 'outreach.sequence_stop'] as const) {
      expect((await agent.call(operation, { sequence_id: id }, { confirm: true })).status).toBe('refused');
    }
    expect((await app.find('sequences', id))?.state).toBe('running');
  });
});

describe('outreach.sequence_stop and outreach.sequence_delete', () => {
  test('a stop ends it for everybody and withdraws what was approved', async () => {
    const { id, approval_id, studios } = await started(app, pad);
    expect(await app.as.member.ok('outreach.sequence_stop', { sequence_id: id })).toMatchObject({
      sequence: { id, state: 'stopped' },
      people_stopped: 2,
      messages_cancelled: 4,
    });
    expect(await app.find('approvals', approval_id)).toMatchObject({ state: 'cancelled' });
    expect(await app.find('sequence_enrollments', studios[0]?.enrollment_id ?? '')).toMatchObject({
      state: 'stopped',
      stopped_reason: 'sequence_stopped',
      next_send_at: null,
    });
    expect((await messagesOf(id)).map((one) => one.state)).toEqual(Array(4).fill('cancelled'));
    expect(await eventsOf(id)).toContain('sequence.stopped');
    const stop = (sequence_id: string) => app.as.member.refused('outreach.sequence_stop', { sequence_id });
    expect((await stop(id)).reason).toBe('state');
    expect((await stop((await sequence(app, pad)).id)).reason).toBe('state');
  });

  test('a change of the text in a running one withdraws the approval, and what was sent stays sent', async () => {
    const { id, approval_id } = await started(app, pad);
    const steps = [{ subject: 'Another question', body: 'Hi {{first_name}},\n\n{{personal_line}}\n\nOK?' }];
    expect(await app.as.member.ok('outreach.sequence_update', { sequence_id: id, steps })).toMatchObject({
      needs_new_approval: true,
      sequence: { state: 'draft' },
    });
    expect((await app.find('approvals', approval_id))?.state).toBe('cancelled');
    expect((await messagesOf(id)).every((one) => one.message_hash === null)).toBe(true);
    const next = await asked(id);
    await app.approve(next);
    expect((await app.runApproved(next)).status).toBe('ok');
  });

  test('a delete is for a draft that was never released', async () => {
    const { id, studios, name } = await complete(app, pad);
    expect(await app.as.member.ok('outreach.sequence_delete', { sequence_id: id })).toEqual({
      sequence_id: id,
      name,
    });
    expect(await app.find('sequences', id)).toBeUndefined();
    expect(await app.find('leads', studios[0]?.lead.id ?? '')).toBeDefined();

    const refused = (sequence_id: string) =>
      app.as.member.refused('outreach.sequence_delete', { sequence_id });
    const waits = await complete(app, pad);
    await asked(waits.id);
    expect((await refused(waits.id)).next?.operation).toBe('approval.cancel');
    const back = await started(app, pad);
    await app.as.member.ok('outreach.sequence_update', { sequence_id: back.id, opt_out_line: 'Say no.' });
    expect((await refused(back.id)).next?.text).toContain('released once');
  });
});
