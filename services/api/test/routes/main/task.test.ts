import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildApproval, buildDraft, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildMetricSnapshot, buildMetricSource } from '@superseo/testing/builders/measurement';
import {
  buildLead,
  buildLeadPerson,
  buildMailbox,
  buildMailThread,
} from '@superseo/testing/builders/outreach';
import { buildCampaign, buildPlan, buildPlanItem, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience, buildFact, buildProduct } from '@superseo/testing/builders/product';
import { buildAudit, buildAuditFinding, buildSitePage } from '@superseo/testing/builders/search_answers';
import { buildAsset, buildInstallPath, buildStoreExperiment } from '@superseo/testing/builders/stores_oss';
import {
  buildAccount,
  buildOpportunity,
  buildOrgVenueOverride,
  buildVenue,
} from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
let pad: string;
let other: string;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
const today = '2027-01-12';
const day = 86_400_000;
/** An array for a jsonb column. */
const listed = (value: readonly unknown[]) => json(value) as never;

beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
});
afterAll(() => app.close());

const asked = () => ({
  product_id: pad,
  kind: 'communities.community_post' as const,
  title: 'Post the weekly note',
  why: 'The place asks for it each week.',
});
const personGate = (says = 'The account may post here.') => ({ key: 'person' as const, says });
const planItem = async (values: object = {}, product_id = pad) => {
  const plan = await planOf(product_id);
  return buildPlanItem(app.build, { org_id, product_id, plan_id: plan, state: 'accepted', ...values });
};
const plans = new Map<string, string>();
const planOf = async (product_id: string) => {
  const known = plans.get(product_id);
  if (known !== undefined) return known;
  const { id } = await buildPlan(app.build, { org_id, product_id });
  plans.set(product_id, id);
  return id;
};
/** A yes that a person gave in the app. */
const decidedBy = (decided_by: string) => ({
  decided_by,
  decided_at: app.build.at(),
  decided_channel: 'app',
  decided_session_id: missing,
});
const undecided = {
  decided_by: null,
  decided_at: null,
  decided_channel: null,
  decided_session_id: null,
};
/** A mail thread with a lead of the product. */
const threadOf = async (product_id: string, values: object = {}) => {
  const lead = await buildLead(app.build, { org_id, product_id });
  const person = await buildLeadPerson(app.build, { org_id, lead_id: lead.id, is_primary: true });
  const connection = await buildConnection(app.build, { org_id, provider: 'google_gmail' });
  const mailbox = await buildMailbox(app.build, {
    org_id,
    owner_member_id: people.dana.membershipId,
    connection_id: connection.id,
  });
  const thread = await buildMailThread(app.build, {
    org_id,
    mailbox_id: mailbox.id,
    lead_id: lead.id,
    lead_person_id: person.id,
    ...values,
  });
  return thread.id;
};
const gateOn = (kind: 'fact' | 'asset' | 'connection', id: string) => ({
  key: { fact: 'fact_confirmed', asset: 'asset_ready', connection: 'connection_works' }[kind],
  says: 'It is there.',
  record: { kind, id },
});
const eventsOf = async (id: string) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);

describe('task.create', () => {
  test('gives the place of an entry its row, which is read before anything is sent', async () => {
    const venue = await buildVenue(app.build, { network: 'saashub', directory_kind: 'software_directory' });
    await app.as.member.ok('task.create', {
      ...asked(),
      kind: 'communities.directory_submission' as const,
      title: 'Hand in the listing',
      venue_id: venue.id,
    });
    const listings = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('venue_listings').selectAll().where('venue_id', '=', venue.id).execute(),
    );
    expect(listings).toMatchObject([{ kind: 'directory', state: 'absent', product_id: pad, org_id }]);
  });

  test('queues the finding that it is about, once for as long as the task is to be done', async () => {
    const audit = await buildAudit(app.build, { org_id, product_id: pad });
    const finding = await buildAuditFinding(app.build, { org_id, product_id: pad, audit_id: audit.id });
    const about = {
      ...asked(),
      kind: 'search.site_fix' as const,
      record: { kind: 'audit_finding', id: finding.id },
    };
    const supervisor = await app.platformAgent('supervisor', { productId: pad });
    const first = await supervisor.ok('task.create', { ...about, title: 'Name one canonical address' });
    expect(await app.find('audit_findings', finding.id)).toMatchObject({
      state: 'task_queued',
      task_id: first.id,
    });
    await supervisor.ok('task.create', { ...about, title: 'Look at the template too' });
    expect(await app.find('audit_findings', finding.id)).toMatchObject({ task_id: first.id });

    await app.as.member.ok('task.cancel', { task_id: first.id, reason: 'The page goes away' });
    const next = await supervisor.ok('task.create', { ...about, title: 'Name the address after all' });
    expect(await app.find('audit_findings', finding.id)).toMatchObject({
      state: 'task_queued',
      task_id: next.id,
    });
  });

  test('a person asks for one', async () => {
    const task = await app.as.member.ok('task.create', {
      ...asked(),
      due_date: '2027-01-15',
      due_time: '14:30',
      minutes: 10,
      note: 'Name the new release.',
      owner_id: people.dana.membershipId,
    });
    expect(task).toMatchObject({
      product_id: pad,
      state: 'scheduled',
      engine: 'communities',
      reason: 'The place asks for it each week.',
      group: null,
      due_date: '2027-01-15',
      due_time: '14:30',
      minutes: 10,
      note: 'Name the new release.',
      owner: { id: people.dana.membershipId, name: 'Dana Reyes' },
      gates: [],
      gates_unmet: 0,
      moved: null,
    });
    expect(await eventsOf(task.id)).toEqual(['task.created']);
    expect(await app.find('tasks', task.id)).toMatchObject({
      created_by: people.lin.membershipId,
      created_via_login_id: null,
    });
  });

  test('needs a kind, a title and a reason, and only what it does not have from elsewhere', async () => {
    const { kind, title, why, product_id } = asked();
    for (const [input, field] of [
      [{ product_id, title, why }, 'kind'],
      [{ product_id, kind, why }, 'title'],
      [{ product_id, kind, title }, 'why'],
    ] as const) {
      expect(await app.as.member.refused('task.create', input)).toMatchObject({ reason: 'invalid', field });
    }
  });

  test('takes over its plan item, and starts it', async () => {
    const venue = await buildVenue(app.build, { post_route: 'by_hand', text_tier: 'assisted_draft' });
    const item = await planItem({
      title: 'Write to the forum',
      reasoning: 'It asks about files.',
      venue_id: venue.id,
      route: 'by_hand',
      text_tier: 'brief_only',
      effort_minutes: 25,
    });
    const task = await app.platformAgent('supervisor', { productId: pad }).ok('task.create', {
      product_id: pad,
      kind: 'communities.community_post',
      plan_item_id: item.id,
    });
    expect(task).toMatchObject({
      title: 'Write to the forum',
      reason: 'It asks about files.',
      plan_item_id: item.id,
      venue: { id: venue.id, name: venue.name },
      route: 'by_hand',
      text_tier: 'brief_only',
      minutes: 25,
    });
    expect(await app.find('plan_items', item.id)).toMatchObject({ state: 'running' });
    expect(await eventsOf(item.id)).toEqual(['plan_item.started']);
    await app.as.member.ok('task.create', { ...asked(), plan_item_id: item.id });
    expect(await eventsOf(item.id)).toEqual(['plan_item.started']);
  });

  test('refuses an item that waits for its yes, is disputed, withdrawn, done or of another product', async () => {
    for (const state of ['proposed', 'disputed', 'withdrawn', 'done']) {
      const item = await planItem({ state });
      const refusal = await app.as.member.refused('task.create', { ...asked(), plan_item_id: item.id });
      expect(refusal, state).toMatchObject({ reason: 'state' });
      if (state === 'proposed') expect(refusal.next).toMatchObject({ operation: 'plan.item_accept' });
    }
    const item = await planItem({}, other);
    expect(await app.as.member.refused('task.create', { ...asked(), plan_item_id: item.id })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('copies the gates of the item, and holds the task while one is not met', async () => {
    const open = await planItem({ gates: json([{ gate: 'The list takes it.', opens: '' }]) });
    const free = await app.as.member.ok('task.create', { ...asked(), plan_item_id: open.id });
    expect(free).toMatchObject({ state: 'scheduled', gates_unmet: 0 });
    expect(free.gates).toMatchObject([{ says: 'The list takes it.', state: 'met' }]);

    const later = await planItem({
      gate_state: 'blocked_until',
      blocked_until: '2027-02-01',
      gates: json([{ gate: 'The project is 30 days old.', opens: '2027-02-01' }]),
    });
    const held = await app.as.member.ok('task.create', { ...asked(), plan_item_id: later.id });
    expect(held).toMatchObject({
      state: 'held',
      held_reason: 'A gate is not met: The project is 30 days old.',
      due_date: '2027-02-01',
      gates: [{ key: 'date', opens_on: '2027-02-01', state: 'not_met' }],
    });
    expect(await eventsOf(held.id)).toEqual(['task.created', 'task.held']);

    for (const [values, gate] of [
      [
        { gate_state: 'blocked_until', blocked_until: '2027-01-20' },
        { key: 'date', opens_on: '2027-01-20' },
      ],
      [
        { gate_state: 'blocked_on', blocked_on: 'A licence is missing' },
        { key: 'person', says: 'A licence is missing', state: 'unknown' },
      ],
      [{ gate_state: 'unknown' }, { key: 'person', state: 'unknown' }],
    ] as const) {
      const item = await planItem(values);
      const task = await app.as.member.ok('task.create', { ...asked(), plan_item_id: item.id });
      expect(task).toMatchObject({ state: 'held', gates: [gate] });
    }
  });

  test('answers a conversation, which is then queued', async () => {
    const venue = await buildVenue(app.build, {
      name: 'The forum',
      reply_route: 'api',
      text_tier: 'draft_ok',
      verify_state: 'verified',
    });
    const found = await buildOpportunity(app.build, {
      org_id,
      product_id: pad,
      venue_id: venue.id,
      title: 'Which editor opens big files?',
      language: 'en',
      stale_at: app.build.at(2 * day),
    });
    const task = await app.as.member.ok('task.create', {
      product_id: pad,
      opportunity_id: found.id,
      why: 'The question is what the product does.',
    });
    expect(task).toMatchObject({
      kind: 'communities.community_reply',
      title: 'Answer a conversation in The forum',
      route: 'api',
      text_tier: 'draft_ok',
      language: 'en',
      url: found.url,
      window_ends_at: '2027-01-14T09:00:00.000Z',
    });
    expect(await app.find('opportunities', found.id)).toMatchObject({ state: 'queued', task_id: task.id });
    expect(await eventsOf(found.id)).toEqual(['opportunity.queued']);
    const again = { product_id: pad, opportunity_id: found.id, why: 'Once more.' };
    expect(await app.as.member.refused('task.create', again)).toMatchObject({ reason: 'state' });
  });

  test('refuses a conversation that is closed, too old, due too late, or whose place takes no answer', async () => {
    const venue = await buildVenue(app.build);
    const shut = await buildVenue(app.build, { reply_route: 'none' });
    const conversation = (values: object) =>
      buildOpportunity(app.build, { org_id, product_id: pad, venue_id: venue.id, ...values });
    const ask = (opportunity_id: string, more: object = {}) =>
      app.as.member.refused('task.create', { product_id: pad, opportunity_id, why: 'It fits.', ...more });
    expect(await ask((await conversation({ state: 'dismissed' })).id)).toMatchObject({ reason: 'state' });
    expect(await ask((await conversation({ stale_at: app.build.at(-1) })).id)).toMatchObject({
      reason: 'state',
    });
    const closing = await conversation({ stale_at: app.build.at(day) });
    expect(await ask(closing.id, { due_date: '2027-01-20' })).toMatchObject({ field: 'due_date' });
    expect(await ask((await conversation({ venue_id: shut.id })).id)).toMatchObject({ reason: 'state' });
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id, standing: 'limited' });
    expect(await ask((await conversation({})).id, { account_id: account.id })).toMatchObject({
      reason: 'state',
    });
  });

  test('takes the shape that the platform asks a person with, and asks once', async () => {
    const run = await buildRun(app.build, { org_id, product_id: pad, agent_type: 'auditor' });
    const input = {
      product_id: pad,
      kind: 'other' as const,
      group: 'unblock' as const,
      title: 'Could not finish: the Auditor',
      why: 'The run failed twice.',
      record: { kind: 'run', id: run.id },
    };
    const task = await app.platformAgent('supervisor', { productId: pad }).ok('task.create', input);
    expect(task).toMatchObject({
      kind: 'communities.venue_review',
      state: 'needs_person',
      group: 'unblock',
      record: input.record,
      needs_person_at: '2027-01-12T09:00:00.000Z',
    });
    expect(await eventsOf(task.id)).toEqual(['task.created', 'task.needs_person']);
    const same = await app.platformAgent('supervisor', { productId: pad }).ok('task.create', input);
    expect(same.id).toBe(task.id);
  });

  test('gives work without a kind that of the record it is about', async () => {
    const ask = (record?: { kind: string; id: string }) =>
      app.as.member.ok('task.create', {
        ...asked(),
        kind: 'other',
        group: 'unblock',
        ...(record === undefined ? {} : { record }),
      });
    const run = await buildRun(app.build, { org_id, product_id: pad });
    const worked = await buildTask(app.build, {
      org_id,
      product_id: pad,
      kind: 'search.guide_new',
      run_id: run.id,
    });
    const { draft } = await buildDraft(app.build, { org_id, product_id: pad });
    expect(await ask({ kind: 'run', id: run.id })).toMatchObject({ kind: 'search.guide_new' });
    expect(await ask({ kind: 'task', id: worked.id })).toMatchObject({ kind: 'search.guide_new' });
    expect(await ask({ kind: 'mail_thread', id: await threadOf(pad) })).toMatchObject({
      kind: 'outreach.unsorted',
    });
    expect(await ask({ kind: 'draft', id: draft.id })).toMatchObject({ kind: 'communities.venue_review' });
    expect(await ask()).toMatchObject({ kind: 'communities.venue_review' });
  });

  test('is about a record that is there, for its own product', async () => {
    const ask = (record: { kind: string; id: string }) =>
      app.as.member.refused('task.create', { ...asked(), record });
    const theirs = (await buildProduct(app.build, { org_id: tidewater.id })).id;
    const run = await buildRun(app.build, { org_id, product_id: other });
    const strange = await buildRun(app.build, { org_id: tidewater.id, product_id: theirs });
    for (const record of [
      { kind: 'run', id: missing },
      { kind: 'run', id: run.id },
      { kind: 'run', id: strange.id },
      { kind: 'mail_thread', id: await threadOf(other) },
      { kind: 'product', id: other },
      { kind: 'venue', id: missing },
    ])
      expect(await ask(record), JSON.stringify(record)).toMatchObject({ reason: 'not_found' });
    expect(await ask({ kind: 'nothing_known', id: run.id })).toMatchObject({
      reason: 'invalid',
      field: 'record',
    });
    const wide = await buildRun(app.build, { org_id, product_id: null });
    for (const record of [
      { kind: 'run', id: wide.id },
      { kind: 'mail_thread', id: await threadOf(pad) },
      { kind: 'product', id: pad },
      { kind: 'venue', id: (await buildVenue(app.build)).id },
    ])
      expect(await app.as.member.ok('task.create', { ...asked(), record })).toMatchObject({ record });
  });

  test('is not due before the task that it follows', async () => {
    const first = await buildTask(app.build, { org_id, product_id: pad, due_date: '2027-01-20' });
    const after = { ...asked(), after_task_id: first.id };
    const early = await app.as.member.refused('task.create', { ...after, due_date: '2027-01-19' });
    expect(early).toMatchObject({ reason: 'invalid', field: 'due_date' });
    expect(early.next?.text).toContain('2027-01-20');
    expect(await app.as.member.ok('task.create', after)).toMatchObject({ due_date: '2027-01-20' });
    const done = await buildTask(app.build, {
      org_id,
      product_id: pad,
      state: 'done',
      due_date: '2027-01-20',
    });
    expect(await app.as.member.ok('task.create', { ...asked(), after_task_id: done.id })).toMatchObject({
      due_date: today,
    });
  });

  test('asks no person for work that a gate still holds, and does once it opens', async () => {
    const venue = await buildVenue(app.build, { network: 'product_hunt', community: 'makers' });
    const launch = await app.as.member.ok('task.create', {
      ...asked(),
      kind: 'communities.launch_post',
      venue_id: venue.id,
      group: 'post_by_hand',
    });
    expect(launch).toMatchObject({ state: 'held', needs_person_at: null });
    expect(await eventsOf(launch.id)).toEqual(['task.created', 'task.held']);

    const task = await app.as.member.ok('task.create', {
      ...asked(),
      group: 'approve',
      gates: [personGate()],
    });
    expect(task).toMatchObject({ state: 'held' });
    const answers = [{ gate_id: task.gates[0]?.id ?? '', met: true }];
    expect(await app.as.member.ok('task.gate_check', { task_id: task.id, answers })).toMatchObject({
      state: 'needs_person',
      group: 'approve',
      needs_person_at: '2027-01-12T09:00:00.000Z',
    });
    expect(await eventsOf(task.id)).toEqual([
      'task.created',
      'task.held',
      'task.released',
      'task.needs_person',
    ]);
  });

  test('takes no account that may not do this now', async () => {
    const venue = await buildVenue(app.build);
    const account = async (standing: string) =>
      (await buildAccount(app.build, { org_id, venue_id: venue.id, standing })).id;
    const restricted = await account('restricted');
    const limited = await account('limited');
    for (const [kind, account_id] of [
      ['communities.community_post', restricted],
      ['communities.launch_post', restricted],
      ['communities.thread_reply', restricted],
      ['communities.thread_reply', limited],
      ['communities.community_reply', limited],
    ] as const)
      expect(
        await app.as.member.refused('task.create', { ...asked(), kind, account_id }),
        `${kind} ${account_id}`,
      ).toMatchObject({ reason: 'state' });
    await app.as.member.ok('task.create', { ...asked(), account_id: limited });
    await app.as.member.ok('task.create', {
      ...asked(),
      kind: 'communities.take_part',
      account_id: restricted,
    });
  });

  test('goes out as the place, the organization and the switch for posting as a person say', async () => {
    const venue = await buildVenue(app.build, {
      post_route: 'api',
      text_tier: 'draft_ok',
      verify_state: 'verified',
    });
    const make = (more: object = {}) =>
      app.as.member.ok('task.create', { ...asked(), venue_id: venue.id, ...more });
    expect(await make()).toMatchObject({ route: 'api', text_tier: 'draft_ok' });
    expect(await make({ text_tier: 'brief_only' })).toMatchObject({ text_tier: 'brief_only' });
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id });
    await buildOrgVenueOverride(app.build, {
      org_id,
      venue_id: venue.id,
      post_route: 'by_hand',
      text_tier: 'brief_only',
      autopost: { [account.id]: { by: people.dana.membershipId, at: app.build.at().toISOString() } },
    });
    expect(await make()).toMatchObject({ route: 'by_hand', text_tier: 'brief_only' });
    expect(await make({ account_id: account.id })).toMatchObject({ route: 'browser', text_tier: 'draft_ok' });
  });

  test('refuses what does not fit', async () => {
    const venue = await buildVenue(app.build);
    const elsewhere = await buildVenue(app.build);
    const account = (values: object) =>
      buildAccount(app.build, { org_id, venue_id: venue.id, ...values }).then(({ id }) => id);
    const audience_id = (await buildAudience(app.build, { org_id, product_id: pad })).id;
    const over = await buildCampaign(app.build, { org_id, product_id: pad, audience_id, state: 'finished' });
    const skipped = await buildTask(app.build, { org_id, product_id: pad, state: 'skipped' });
    const archived = await buildProduct(app.build, { org_id, state: 'archived' });
    const cases: [object, object][] = [
      [{ product_id: missing }, { reason: 'not_found' }],
      [{ product_id: archived.id }, { reason: 'state' }],
      [{ venue_id: missing }, { reason: 'not_found' }],
      [{ account_id: missing }, { reason: 'not_found' }],
      [{ account_id: await account({ removed_at: app.build.at() }) }, { reason: 'not_found' }],
      [{ account_id: await account({ paused_at: app.build.at() }) }, { reason: 'switch' }],
      [
        { account_id: await account({}), venue_id: elsewhere.id },
        { reason: 'invalid', field: 'account_id' },
      ],
      [{ campaign_id: missing }, { reason: 'not_found' }],
      [{ campaign_id: over.id }, { reason: 'state' }],
      [{ after_task_id: missing }, { reason: 'not_found' }],
      [{ after_task_id: skipped.id }, { reason: 'state' }],
      [{ plan_item_id: missing }, { reason: 'not_found' }],
      [{ opportunity_id: missing }, { reason: 'not_found' }],
      [{ owner_id: missing }, { reason: 'not_found' }],
      [{ owner_id: people.ravi.membershipId }, { reason: 'not_found' }],
      [{ owner_id: people.sam.membershipId }, { reason: 'invalid', field: 'owner_id' }],
      [{ route: 'pull_request' }, { reason: 'invalid', field: 'route' }],
      [
        { kind: 'search.connect', group: 'approve' },
        { reason: 'invalid', field: 'group' },
      ],
      [{ due_date: '2027-01-11' }, { reason: 'invalid', field: 'due_date' }],
      [
        {
          due_date: '2027-01-13',
          gates: [{ key: 'date', says: 'It is old enough.', opens_on: '2027-01-20' }],
        },
        { reason: 'invalid', field: 'due_date' },
      ],
      [{ gates: [{ key: 'date', says: 'No day.' }] }, { reason: 'invalid', field: 'gates.0' }],
      [{ gates: [{ key: 'account_age', says: 'No days.' }] }, { reason: 'invalid', field: 'gates.0' }],
      [{ gates: [{ key: 'fact_confirmed', says: 'No fact.' }] }, { reason: 'invalid', field: 'gates.0' }],
      [{ gates: [await gateOn('fact', missing)] }, { reason: 'not_found' }],
      [
        { gates: [await gateOn('fact', (await buildFact(app.build, { org_id, product_id: other })).id)] },
        { reason: 'not_found' },
      ],
      [
        { gates: [await gateOn('asset', (await buildAsset(app.build, { org_id, product_id: other })).id)] },
        { reason: 'not_found' },
      ],
      [{ gates: [await gateOn('connection', missing)] }, { reason: 'not_found' }],
      // A gate of another key says what it is about too.
      [
        {
          gates: [
            {
              key: 'date',
              says: 'It is old enough.',
              opens_on: '2027-01-12',
              record: {
                kind: 'fact',
                id: (await buildFact(app.build, { org_id, product_id: other })).id,
              },
            },
          ],
        },
        { reason: 'not_found' },
      ],
    ];
    for (const [more, refusal] of cases) {
      expect(
        await app.as.member.refused('task.create', { ...asked(), ...more }),
        JSON.stringify(more),
      ).toMatchObject(refusal);
    }
  });

  test('a launch that is near waits until the rules of its place were read again', async () => {
    const launch = async (values: object, due_date = today) => {
      const venue = await buildVenue(app.build, values);
      const input = { ...asked(), kind: 'communities.launch_post' as const, venue_id: venue.id, due_date };
      return { venue, task: await app.as.member.ok('task.create', input) };
    };
    const old = await launch({
      verify_state: 'verified',
      last_verified_at: new Date('2026-12-01T00:00:00Z'),
    });
    expect(old.task).toMatchObject({
      state: 'held',
      held_reason: 'the rules of its place are read again before the launch',
    });
    expect(app.fakes.jobs.of('research.verify').at(-1)).toMatchObject({
      payload: { venue_id: old.venue.id, trigger: 'launch' },
    });
    const queued = app.fakes.jobs.of('research.verify').length;
    const fresh = await launch({ verify_state: 'verified', last_verified_at: app.clock.now() });
    const far = await launch({ verify_state: 'unverified' }, '2027-02-19');
    for (const { task } of [fresh, far]) expect(task).toMatchObject({ state: 'scheduled' });
    expect(app.fakes.jobs.of('research.verify')).toHaveLength(queued);
  });

  test('a launch has the gates of its place, whatever the plan says', async () => {
    const venue = await buildVenue(app.build, { network: 'hacker_news', text_tier: 'brief_only' });
    const launch = { ...asked(), kind: 'communities.launch_post' as const };
    const show = await app.as.member.ok('task.create', { ...launch, venue_id: venue.id });
    expect(show).toMatchObject({ state: 'held', gates_unmet: 4, text_tier: 'brief_only' });
    expect(show.gates.map(({ key, state }) => [key, state])).toEqual([
      ['release_tagged', 'unknown'],
      ['demo_recorded', 'not_met'],
      ['install_tested', 'unknown'],
      ['account_may_post', 'unknown'],
    ]);
    const hunt = await buildVenue(app.build, { network: 'product_hunt' });
    const { gates } = await app.as.member.ok('task.create', { ...launch, venue_id: hunt.id });
    expect(gates[0]).toMatchObject({ key: 'account_age', value: '7', state: 'unknown' });
    expect(gates).toHaveLength(5);
  });
});

describe('task.gate_check', () => {
  const gated = (gates: object[], more: object = {}) =>
    app.as.member.ok('task.create', { ...asked(), gates: gates as never, ...more });
  const check = (task_id: string, answers: { gate_id: string; met: boolean; note?: string }[] = []) =>
    app.as.member.ok('task.gate_check', { task_id, answers });

  test('a person answers what only a person can see, and the task goes on', async () => {
    const task = await gated([personGate()]);
    const gate_id = task.gates[0]?.id ?? '';
    const no = await check(task.id, [{ gate_id, met: false, note: 'It says to wait.' }]);
    expect(no).toMatchObject({
      state: 'held',
      gates: [{ state: 'not_met', evidence: 'It says to wait.', answered_by: people.lin.membershipId }],
    });
    const yes = await check(task.id, [{ gate_id, met: true }]);
    expect(yes).toMatchObject({ state: 'scheduled', held_reason: null, gates_unmet: 0 });
    expect(yes.gates_checked_at).toBe('2027-01-12T09:00:00.000Z');
    expect((await eventsOf(task.id)).at(-1)).toBe('task.released');
    expect(await check(task.id)).toMatchObject({ state: 'scheduled', gates: [{ state: 'met' }] });
    await check(task.id, [{ gate_id, met: false }]);
    expect((await eventsOf(task.id)).at(-1)).toBe('task.held');
  });

  test('names the next gate when the first is met', async () => {
    const task = await gated([personGate('One.'), personGate('Two.')]);
    const next = await check(task.id, [{ gate_id: task.gates[0]?.id ?? '', met: true }]);
    expect(next).toMatchObject({ state: 'held', held_reason: 'A gate is not met: Two.' });
  });

  test('leaves a task held that something else holds', async () => {
    const task = await gated([personGate()]);
    const row = await buildTask(app.build, {
      org_id,
      product_id: pad,
      state: 'held',
      held_reason: 'The budget is spent.',
      gates: listed(task.gates),
    });
    const after = await check(row.id, [{ gate_id: task.gates[0]?.id ?? '', met: true }]);
    expect(after).toMatchObject({ state: 'held', held_reason: 'The budget is spent.', gates_unmet: 0 });
  });

  test('leaves a task with the person who has it', async () => {
    const { gates } = await gated([personGate()]);
    const { id } = await waiting({ gates: listed(gates) });
    expect(await check(id)).toMatchObject({ state: 'needs_person', gates_unmet: 1 });
  });

  test('refuses a closed task, one without gates, and answers that are not the person’s to give', async () => {
    const closed = await buildTask(app.build, { org_id, product_id: pad, state: 'done' });
    const free = await buildTask(app.build, { org_id, product_id: pad });
    const task = await gated([{ key: 'date', says: 'It is time.', opens_on: '2027-01-20' }, personGate()]);
    const [date, person] = task.gates.map(({ id }) => id);
    const refused = (task_id: string, gate_id?: string) =>
      app.as.member.refused('task.gate_check', {
        task_id,
        ...(gate_id === undefined ? {} : { answers: [{ gate_id, met: true }] }),
      });
    expect(await refused(closed.id)).toMatchObject({ reason: 'state' });
    expect(await refused(free.id)).toMatchObject({ reason: 'state' });
    expect(await refused(missing)).toMatchObject({ reason: 'not_found' });
    expect(await refused(task.id, missing)).toMatchObject({ reason: 'not_found' });
    expect(await refused(task.id, date)).toMatchObject({ reason: 'invalid', field: 'answers' });
    expect(
      await app.job('queue.daily').refused('task.gate_check', {
        task_id: task.id,
        answers: [{ gate_id: person ?? '', met: true }],
      }),
    ).toMatchObject({ reason: 'role' });
  });

  /** Makes a task with one gate for a product of its own, and reads the gate again after each step. */
  const reads = async (
    gate: object | ((product_id: string) => Promise<object>),
    steps: readonly [((product_id: string) => Promise<unknown>) | null, string][],
    more: object = {},
  ) => {
    const product_id = (await buildProduct(app.build, { org_id })).id;
    const given = typeof gate === 'function' ? await gate(product_id) : gate;
    const task = await gated([{ says: 'It holds.', ...given }], { product_id, ...more });
    for (const [step, state] of steps) {
      await step?.(product_id);
      expect((await check(task.id)).gates[0]?.state).toBe(state);
    }
  };
  const update = (
    table: 'facts' | 'assets' | 'connections' | 'store_experiments' | 'tasks' | 'site_pages',
    id: string,
    set: object,
  ) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable(table).set(set).where('id', '=', id).execute(),
    );

  test('reads the release from what the collector stored', async () => {
    const download = (dimensions: object) => (product_id: string) =>
      buildMetricSnapshot(app.build, {
        org_id,
        product_id,
        metric_key: 'github.release_downloads',
        dimensions: json(dimensions),
      } as never);
    await reads({ key: 'release_tagged', value: 'v2.0.0' }, [
      [null, 'unknown'],
      [
        (product_id) =>
          buildMetricSource(app.build, {
            org_id,
            product_id,
            source: 'github_repository',
            last_ok_at: app.build.at(),
          }),
        'not_met',
      ],
      [download({ release: 'v1.0.0', file: 'a.zip' }), 'not_met'],
      [download({ release: 'v2.0.0', prerelease: true, file: 'b.zip' }), 'not_met'],
      [download({ release: 'v2.0.0', file: 'c.zip' }), 'met'],
    ]);
  });

  test('an older release says nothing about one that has no tag yet, until a person names it', async () => {
    const product_id = (await buildProduct(app.build, { org_id })).id;
    const out = (release: string) =>
      buildMetricSnapshot(app.build, {
        org_id,
        product_id,
        metric_key: 'github.release_downloads',
        dimensions: json({ release, file: `${release}.zip` }),
      } as never);
    await out('v1.0.0');
    const task = await gated([{ key: 'release_tagged', says: 'It is out.' }, personGate()], { product_id });
    expect(task.gates[0]).toMatchObject({
      state: 'unknown',
      evidence: 'Nobody named the tag of the release yet.',
    });
    const [release, person] = task.gates.map(({ id }) => id);
    const name = (gate_id = '', tag = 'v2.0.0') => ({ task_id: task.id, answers: [{ gate_id, tag }] });
    expect((await app.as.member.ok('task.gate_check', name(release))).gates[0]).toMatchObject({
      value: 'v2.0.0',
      state: 'unknown',
    });
    await out('v2.0.0');
    expect((await check(task.id)).gates[0]).toMatchObject({ state: 'met' });
    expect(await app.as.member.refused('task.gate_check', name(person))).toMatchObject({
      reason: 'invalid',
      field: 'answers',
    });
    for (const answer of [{}, { met: true, tag: 'v2.0.0' }])
      expect(
        await app.as.member.refused('task.gate_check', {
          task_id: task.id,
          answers: [{ gate_id: release ?? '', ...answer }],
        }),
      ).toMatchObject({ reason: 'invalid' });
  });

  test('takes the tag from the release notes of its campaign, for both gates on it', async () => {
    const product_id = (await buildProduct(app.build, { org_id })).id;
    const audience_id = (await buildAudience(app.build, { org_id, product_id })).id;
    const campaign = await buildCampaign(app.build, { org_id, product_id, audience_id });
    const { draft } = await buildDraft(app.build, { org_id, product_id });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('drafts')
        .set({ campaign_id: campaign.id, release_tag: 'v3.0.0' })
        .where('id', '=', draft.id)
        .execute(),
    );
    const systems = (tag: string | null) =>
      listed(
        ['macos', 'linux', 'windows'].map((system) => ({
          system,
          result: 'passed',
          output: null,
          ...(tag === null ? {} : { tag }),
        })),
      );
    await buildMetricSnapshot(app.build, {
      org_id,
      product_id,
      metric_key: 'github.release_downloads',
      dimensions: json({ release: 'v3.0.0', file: 'a.zip' }),
    } as never);
    const path = (tested_systems: never) =>
      buildInstallPath(app.build, { org_id, product_id, state: 'live', tested_systems });
    // A test that does not say on which release it ran does not count.
    await path(systems(null));
    const task = await gated(
      [
        { key: 'release_tagged', says: 'It is out.' },
        { key: 'install_tested', says: 'It installs.' },
      ],
      { product_id, campaign_id: campaign.id },
    );
    expect(task.gates.map(({ state }) => state)).toEqual(['met', 'not_met']);
    await path(systems('v3.0.0'));
    expect(await check(task.id)).toMatchObject({ gates_unmet: 0, state: 'scheduled' });
  });

  test('reads the demo and its link', async () => {
    const demo = (values: object) => (product_id: string) =>
      buildAsset(app.build, { org_id, product_id, kind: 'demo_recording', ...values });
    await reads({ key: 'demo_recorded' }, [
      [demo({ state: 'needs_update' }), 'not_met'],
      [demo({}), 'not_met'],
      [demo({ demo_check_result: 'fail' }), 'failed'],
      [demo({ demo_check_result: 'pass' }), 'not_met'],
      [demo({ demo_check_result: 'pass', where_used: json(['README.md']) }), 'met'],
    ]);
  });

  test('reads the last test of the install line', async () => {
    const path =
      (systems: [string, string][], tag = 'v2.0.0') =>
      (product_id: string) =>
        buildInstallPath(app.build, {
          org_id,
          product_id,
          state: 'live',
          tested_systems: listed(systems.map(([system, result]) => ({ system, result, tag }))),
        });
    const all: [string, string][] = [
      ['macos', 'passed'],
      ['linux', 'passed'],
      ['windows', 'passed'],
    ];
    await reads({ key: 'install_tested', value: 'v2.0.0' }, [
      [null, 'not_met'],
      [path(all, 'v1.0.0'), 'not_met'],
      [path(all.slice(1)), 'not_met'],
      [path(all), 'met'],
      [path([...all.slice(1), ['macos', 'failed']]), 'failed'],
    ]);
    await reads({ key: 'install_tested', value: 'v2.0.0' }, [
      [path(all), 'met'],
      [
        async (product_id) => {
          await buildInstallPath(app.build, {
            org_id,
            product_id,
            name: 'broken-path',
            state: 'broken',
            install_line: 'brew install pad-broken',
            tested_systems: JSON.stringify([{ system: 'linux', result: 'failed', tag: 'v2.0.0' }]),
          });
        },
        'failed',
      ],
    ]);
  });

  test('reads the age of the account', async () => {
    const venue = await buildVenue(app.build);
    const account = async (created_on: string | null) =>
      (await buildAccount(app.build, { org_id, venue_id: venue.id, created_on })).id;
    const gate = { key: 'account_age', value: '30' };
    await reads(gate, [[null, 'unknown']]);
    await reads(gate, [[null, 'unknown']], { account_id: await account(null) });
    await reads(gate, [[null, 'not_met']], { account_id: await account('2027-01-01') });
    await reads(gate, [[null, 'met']], { account_id: await account('2026-12-13') });
  });

  test('reads the experiments and the changes of a listing', async () => {
    let experiment = '';
    let stopping = '';
    await reads({ key: 'no_experiment_running' }, [
      [null, 'met'],
      [
        async (product_id) => {
          experiment = (await buildStoreExperiment(app.build, { org_id, product_id, state: 'running' })).id;
        },
        'not_met',
      ],
      [
        // The store shows its variant until the task of stopping it is done.
        async (product_id) => {
          const stop = await buildTask(app.build, { org_id, product_id, state: 'needs_person' });
          stopping = stop.id;
          await update('store_experiments', experiment, {
            state: 'stopped',
            stopped_at: app.build.at(),
            task_id: stop.id,
          });
        },
        'not_met',
      ],
      [() => update('tasks', stopping, { state: 'done', completed_at: app.build.at() }), 'met'],
      [
        (product_id) =>
          buildTask(app.build, { org_id, product_id, kind: 'stores.listing_change', state: 'done' }),
        'not_met',
      ],
    ]);
  });

  test('makes no change of a page that is to be left alone, and says what came of the labels', async () => {
    const product_id = (await buildProduct(app.build, { org_id })).id;
    const page = await buildSitePage(app.build, { org_id, product_id, left_alone: true });
    const work = {
      ...asked(),
      product_id,
      kind: 'search.site_fix',
      record: { kind: 'site_page', id: page.id },
    } as const;
    expect(await app.as.member.refused('task.create', { ...work, route: 'pull_request' })).toMatchObject({
      reason: 'state',
      next: { operation: 'source.page_update' },
    });
    await update('site_pages', page.id, { left_alone: false });
    const { id } = await app.as.member.ok('task.create', { ...work, route: 'pull_request' });
    expect(await app.as.viewer.ok('task.get', { task_id: id })).not.toHaveProperty('labels');
    const issue = { number: 4, add: ['good first issue'], remove: [], labels: null, error: 'It is closed.' };
    await update('tasks', id, {
      label_changes: json({ source_id: page.id, issues: [issue] }),
      labels_state: 'refused',
      labels_asked_at: app.build.at(),
    });
    expect((await app.as.viewer.ok('task.get', { task_id: id })).labels).toEqual({
      state: 'refused',
      issues: [issue],
    });
  });

  test('an experiment holds the changes of its own store and language, and no others', async () => {
    const product_id = (await buildProduct(app.build, { org_id })).id;
    const play = (await buildVenue(app.build, { network: 'google_play' })).id;
    const apple = (await buildVenue(app.build, { network: 'app_store' })).id;
    await buildStoreExperiment(app.build, {
      org_id,
      product_id,
      store: 'google_play',
      locale: 'en-US',
      state: 'running',
    });
    const change = async (venue_id: string, language?: string) =>
      (
        await app.as.member.ok('task.create', {
          ...asked(),
          product_id,
          kind: 'stores.listing_change',
          venue_id,
          ...(language === undefined ? {} : { language }),
          gates: [{ key: 'no_experiment_running', says: 'Nothing else is judged.' }],
        })
      ).state;
    expect(await change(play, 'en-US')).toBe('held');
    expect(await change(play, 'en')).toBe('held');
    expect(await change(play)).toBe('held');
    expect(await change(play, 'de-DE')).toBe('scheduled');
    expect(await change(apple, 'en-US')).toBe('scheduled');
    // A change that was made is judged on its own listing too.
    await buildTask(app.build, {
      org_id,
      product_id,
      kind: 'stores.listing_change',
      state: 'done',
      venue_id: apple,
      language: 'en-US',
    });
    expect(await change(apple, 'en-US')).toBe('held');
    expect(await change(apple, 'de-DE')).toBe('scheduled');
  });

  test('reads the fact, the connection and the asset it is about', async () => {
    let id = '';
    await reads(
      async (product_id) => {
        id = (await buildFact(app.build, { org_id, product_id, state: 'proposed' })).id;
        return { key: 'fact_confirmed', record: { kind: 'fact', id } };
      },
      [
        [null, 'not_met'],
        [() => update('facts', id, { state: 'confirmed', confirmed_at: app.build.at() }), 'met'],
        [() => update('facts', id, { valid_until: '2027-01-11' }), 'not_met'],
      ],
    );
    await reads(async () => {
      id = (await buildConnection(app.build, { org_id, state: 'connecting' })).id;
      return { key: 'connection_works', record: { kind: 'connection', id } };
    }, [
      [null, 'not_met'],
      [() => update('connections', id, { state: 'healthy', connected_at: app.build.at() }), 'met'],
    ]);
    await reads(
      async (product_id) => {
        id = (await buildAsset(app.build, { org_id, product_id })).id;
        return { key: 'asset_ready', record: { kind: 'asset', id } };
      },
      [
        [null, 'not_met'],
        [() => update('assets', id, { demo_check_result: 'fail' }), 'failed'],
        [() => update('assets', id, { demo_check_result: 'pass' }), 'met'],
      ],
    );
    // A record that was there when the task was made may be gone later.
    await reads(
      async (product_id) => {
        id = (await buildAsset(app.build, { org_id, product_id })).id;
        return gateOn('asset', id);
      },
      [
        [
          () =>
            app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
              trx.deleteFrom('assets').where('id', '=', id).execute(),
            ),
          'unknown',
        ],
      ],
    );
  });
});

describe('task.update', () => {
  test('records selected test folder totals without changing proof, owner notes or gates', async () => {
    const { id: task_id } = await buildTask(app.build, {
      org_id,
      product_id: pad,
      kind: 'communities.venue_review',
      state: 'held',
      note: 'Keep me',
    });
    const folder_totals = { bytes: 1234, files: 2 };
    const changed = await app.as.member.ok('task.update', { task_id, folder_totals });
    expect(changed).toMatchObject({
      folder_measurement: { ...folder_totals, at: app.clock.now().toISOString() },
      note: 'Keep me',
      state: 'held',
    });
    const read = await app.as.member.ok('task.get', { task_id });
    expect(read.proof).toBeNull();
    const other = await buildTask(app.build, { org_id, product_id: pad });
    expect((await app.as.member.refused('task.update', { task_id: other.id, folder_totals })).reason).toBe(
      'invalid',
    );
  });
  test('moves the date with its reason, and has the dates of the platform counted again', async () => {
    const { id } = await buildTask(app.build, { org_id, product_id: pad });
    const before = app.fakes.jobs.of('runway.compute').length;
    const task = await app.as.member.ok('task.update', {
      task_id: id,
      due_date: '2027-01-14',
      due_time: '08:00',
      reason: 'The release comes first.',
    });
    expect(task).toMatchObject({
      due_date: '2027-01-14',
      due_time: '08:00',
      moved: { from: today, at: '2027-01-12T09:00:00.000Z', reason: 'The release comes first.' },
    });
    expect(app.fakes.jobs.of('runway.compute').length).toBeGreaterThan(before);
    expect((await app.audit('task.update')).at(-1)).toMatchObject({ reason: 'The release comes first.' });
    expect(await app.as.member.ok('task.update', { task_id: id, due_time: null })).toMatchObject({
      due_time: null,
      moved: { from: today },
    });
  });

  test('changes the owner and the note, and nothing when all is as asked', async () => {
    const { id } = await buildTask(app.build, { org_id, product_id: pad });
    const input = { task_id: id, owner_id: people.lin.membershipId, note: 'Ask Ravi first.' };
    expect(await app.as.member.ok('task.update', input)).toMatchObject({
      owner: { name: 'Lin Wei' },
      note: 'Ask Ravi first.',
      moved: null,
    });
    const events = (await app.events()).length;
    await app.as.member.ok('task.update', input);
    expect(await app.events()).toHaveLength(events);
    expect(await app.as.member.ok('task.update', { task_id: id, owner_id: null, note: '' })).toMatchObject({
      owner_id: null,
      note: null,
    });
  });

  test('refuses a day before a gate opens, past its window, or before the task it follows', async () => {
    const gate = { key: 'date' as const, says: 'The project is old enough.', opens_on: '2027-01-20' };
    const gated = await app.as.member.ok('task.create', { ...asked(), gates: [gate] });
    const closing = await buildTask(app.build, {
      org_id,
      product_id: pad,
      window_ends_at: app.build.at(2 * day),
    });
    const first = await buildTask(app.build, { org_id, product_id: pad, due_date: '2027-01-18' });
    const second = await buildTask(app.build, {
      org_id,
      product_id: pad,
      due_date: '2027-01-19',
      after_task_id: first.id,
    });
    const move = (task_id: string, due_date: string) =>
      app.as.member.refused('task.update', { task_id, due_date });
    const early = await move(gated.id, '2027-01-19');
    expect(early).toMatchObject({ reason: 'invalid', field: 'due_date' });
    expect(early.next?.text).toContain('The project is old enough.');
    expect(await move(closing.id, '2027-01-15')).toMatchObject({ reason: 'limit' });
    expect(await move(second.id, '2027-01-17')).toMatchObject({ reason: 'invalid', field: 'due_date' });
    expect(await move(first.id, '2027-01-11')).toMatchObject({ reason: 'invalid', field: 'due_date' });
  });

  test('refuses a task that is over or on its way, and an owner who is no member', async () => {
    for (const state of ['done', 'skipped', 'not_posted', 'cancelled', 'sending']) {
      const { id } = await buildTask(app.build, { org_id, product_id: pad, state });
      expect(await app.as.member.refused('task.update', { task_id: id, note: 'x' })).toMatchObject({
        reason: 'state',
      });
    }
    const { id } = await buildTask(app.build, { org_id, product_id: pad });
    expect(await app.as.member.refused('task.update', { task_id: id, owner_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('the supervisor holds a task, and a member does not', async () => {
    const { id } = await buildTask(app.build, { org_id, product_id: pad });
    const input = { task_id: id, hold: 'The launch post was not made.' };
    expect(await app.as.member.refused('task.update', input)).toMatchObject({ reason: 'state' });
    expect(await app.platformAgent('supervisor', { productId: pad }).ok('task.update', input)).toMatchObject({
      state: 'held',
      held_reason: 'The launch post was not made.',
    });
    expect((await eventsOf(id)).at(-1)).toBe('task.held');
  });

  test('a hold on a task that a gate holds outlasts the gate', async () => {
    const task = await app.as.member.ok('task.create', { ...asked(), gates: [personGate()] });
    const hold = 'The budget is spent.';
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect(await agent.ok('task.update', { task_id: task.id, hold })).toMatchObject({
      state: 'held',
      held_reason: hold,
    });
    const answers = [{ gate_id: task.gates[0]?.id ?? '', met: true }];
    expect(await app.as.member.ok('task.gate_check', { task_id: task.id, answers })).toMatchObject({
      state: 'held',
      held_reason: hold,
      gates_unmet: 0,
    });
  });

  test('takes along what follows it, and leaves the rest of the plan', async () => {
    const make = (values: object) => buildTask(app.build, { org_id, product_id: pad, ...values });
    const launch = await make({
      kind: 'communities.launch_post',
      title: 'Show it',
      due_date: '2027-01-14',
    });
    const post = await make({ after_task_id: launch.id, due_date: '2027-01-15', title: 'Tell the list' });
    const last = await make({ after_task_id: post.id, due_date: '2027-01-16' });
    const over = await make({ after_task_id: launch.id, due_date: '2027-01-15', state: 'skipped' });
    const free = await make({ due_date: '2027-01-15' });
    await app.as.member.ok('task.update', { task_id: launch.id, due_date: '2027-01-18', reason });
    expect(await app.find('tasks', post.id)).toMatchObject({
      due_date: '2027-01-19',
      moved_from: '2027-01-15',
      moved_reason: 'It follows "Show it", which moved',
    });
    // What follows another task moves only as far as it has to.
    expect(await app.find('tasks', last.id)).toMatchObject({ due_date: '2027-01-20' });
    expect(await app.find('tasks', over.id)).toMatchObject({ due_date: '2027-01-15' });
    expect(await app.find('tasks', free.id)).toMatchObject({ due_date: '2027-01-15' });
    expect((await app.audit('task.update')).at(-1)?.details).toMatchObject({
      moved_with_it: [post.id, last.id],
    });
    // Earlier again: the others keep their days, which still come after it.
    await app.as.member.ok('task.update', { task_id: launch.id, due_date: '2027-01-14', reason });
    expect(await app.find('tasks', post.id)).toMatchObject({ due_date: '2027-01-19' });

    const plain = await make({ due_date: '2027-01-14' });
    const near = await make({ after_task_id: plain.id, due_date: '2027-01-15' });
    const far = await make({ after_task_id: plain.id, due_date: '2027-01-30' });
    await app.as.member.ok('task.update', { task_id: plain.id, due_date: '2027-01-18' });
    expect(await app.find('tasks', near.id)).toMatchObject({ due_date: '2027-01-19' });
    expect(await app.find('tasks', far.id)).toMatchObject({ due_date: '2027-01-30' });
  });

  test('does not move past the window of a task that follows it', async () => {
    const first = await buildTask(app.build, { org_id, product_id: pad, due_date: '2027-01-13' });
    await buildTask(app.build, {
      org_id,
      product_id: pad,
      title: 'Answer them',
      due_date: '2027-01-13',
      after_task_id: first.id,
      window_ends_at: app.build.at(2 * day),
    });
    const refusal = await app.as.member.refused('task.update', { task_id: first.id, due_date: '2027-01-20' });
    expect(refusal).toMatchObject({ reason: 'limit' });
    expect(refusal.next?.text).toContain('Answer them');
    expect(await app.find('tasks', first.id)).toMatchObject({ due_date: '2027-01-13' });
  });
});

describe('task.list and task.get', () => {
  test('filters, and goes on where the page before ended', async () => {
    const product_id = (await buildProduct(app.build, { org_id })).id;
    const audience_id = (await buildAudience(app.build, { org_id, product_id })).id;
    const campaign = await buildCampaign(app.build, { org_id, product_id, audience_id });
    const item = await planItem({}, product_id);
    const venue = await buildVenue(app.build);
    const make = (values: object = {}) =>
      buildTask(app.build, { org_id, product_id, ...values }).then(({ id }) => id);
    const plain = await make();
    const rich = await make({
      campaign_id: campaign.id,
      plan_item_id: item.id,
      venue_id: venue.id,
      owner_id: people.dana.membershipId,
      kind: 'communities.community_post',
      state: 'held',
      due_date: '2027-01-20',
    });
    const list = async (filter: object) =>
      (await app.as.viewer.ok('task.list', { product_id, ...filter })).items.map(({ id }) => id);
    expect((await list({})).toSorted()).toEqual([plain, rich].toSorted());
    for (const filter of [
      { campaign_id: campaign.id },
      { plan_item_id: item.id },
      { venue_id: venue.id },
      { owner_id: people.dana.membershipId },
      { engine: 'communities' },
      { kind: 'communities.community_post' },
      { states: ['held'] },
      { due_from: '2027-01-13' },
    ])
      expect(await list(filter), JSON.stringify(filter)).toEqual([rich]);
    expect(await list({ due_to: today })).toEqual([plain]);

    const first = await app.as.viewer.ok('task.list', { product_id, limit: 1 });
    const second = await app.as.viewer.ok('task.list', {
      product_id,
      limit: 1,
      cursor: first.next_cursor ?? '',
    });
    expect([...first.items, ...second.items].map(({ id }) => id).toSorted()).toEqual(
      [plain, rich].toSorted(),
    );
    expect(second.next_cursor).toBeNull();
  });

  test('an agent of one product sees the tasks of that product', async () => {
    const mine = await buildTask(app.build, { org_id, product_id: pad });
    const theirs = await buildTask(app.build, { org_id, product_id: other });
    const agent = app.platformAgent('supervisor', { productId: pad });
    const ids = (await agent.ok('task.list', { limit: 200 })).items.map(({ id }) => id);
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(theirs.id);
    for (const [name, input] of [
      ['task.get', {}],
      ['task.update', { note: 'x' }],
    ] as const)
      expect(await agent.refused(name, { task_id: theirs.id, ...input })).toMatchObject({ reason: 'scope' });
  });

  test('gives the reason, the draft, the rules of the place, the conversation and the history', async () => {
    const venue = await buildVenue(app.build, {
      name: 'The forum',
      url: 'https://forum.example',
      text_tier: 'assisted_draft',
      tier_reason: 'It asks for your own words.',
      reply_route: 'by_hand',
      self_promotion: 'limited',
      disclosure_maker: { required: true, how: 'Say that you made it.' },
      disclosure_ai: { required: false },
      rules: listed([
        'No links in the title.',
        { text: 'One post a week.', source_url: 'https://forum.example/r' },
      ]),
      links_max: 1,
    });
    const found = await buildOpportunity(app.build, {
      org_id,
      product_id: pad,
      venue_id: venue.id,
      title: 'Which editor?',
      extract: 'Mine is slow with big files.',
      author_handle: 'someone',
      fit: '0.825',
    });
    const made = await app.agent.operate.ok('task.create', {
      product_id: pad,
      opportunity_id: found.id,
      why: 'It asks what the product does.',
      gates: [personGate()],
    });
    const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad, venue_id: venue.id });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('drafts').set({ task_id: made.id }).where('id', '=', draft.id).execute(),
    );
    const answer = await app.as.viewer.call('task.get', { task_id: made.id });
    if (answer.status !== 'ok') throw new Error(answer.status);
    expect(answer.data).toMatchObject({
      id: made.id,
      reason: 'It asks what the product does.',
      draft_id: draft.id,
      draft: { id: draft.id, kind: 'text', state: 'ready', version: version.version, check_state: 'passed' },
      place: {
        name: 'The forum',
        text_tier: 'assisted_draft',
        tier_reason: 'It asks for your own words.',
        reply_route: 'by_hand',
        self_promotion: 'limited',
        disclosure: { maker: 'Say that you made it.', ai: 'It is not required.' },
        rules: [
          { text: 'No links in the title.', source_url: null },
          { text: 'One post a week.', source_url: 'https://forum.example/r' },
        ],
        links_max: 1,
        paused: false,
      },
      opportunity: { id: found.id, url: found.url, state: 'queued', fit: 83 },
      created: { by: { name: 'Dana Reyes', via: "Dana's coding agent" } },
      completed: null,
      closed_reason: null,
      history: [
        { what: 'task.held', from: 'scheduled', to: 'held', by: { name: 'Dana Reyes' } },
        { what: 'task.created', from: null, to: 'scheduled' },
      ],
    });
    expect(JSON.stringify(answer.data)).not.toContain('Mine is slow');
    expect(answer.outside).toMatchObject([
      { from: 'someone', source: found.url, text: 'Which editor?\n\nMine is slow with big files.' },
    ]);
  });

  test('says how a task ended', async () => {
    const done = await buildTask(app.build, {
      org_id,
      product_id: pad,
      state: 'done',
      completed_by: people.lin.membershipId,
      proof: { url: 'https://place.example/1' },
    });
    expect(await app.as.viewer.ok('task.get', { task_id: done.id })).toMatchObject({
      completed: { by: { name: 'Lin Wei' } },
      proof: { url: 'https://place.example/1' },
      place: null,
      draft: null,
      opportunity: null,
    });
    const cancelled = await buildTask(app.build, { org_id, product_id: pad, state: 'cancelled' });
    expect(await app.as.viewer.ok('task.get', { task_id: cancelled.id })).toMatchObject({
      closed_reason: 'The plan changed',
      completed: null,
    });
  });

  test('says how each task gets out, or got out', async () => {
    const product_id = (await buildProduct(app.build, { org_id })).id;
    const make = (values: object) => buildTask(app.build, { org_id, product_id, route: 'api', ...values });
    const under = await buildStandingApproval(app.build, {
      org_id,
      product_id,
      venue_id: (await buildVenue(app.build)).id,
      state: 'active',
      starts_at: app.build.at(),
      given_by: people.dana.membershipId,
      given_at: app.build.at(),
      examples: listed([1, 2, 3]),
    });
    const yes = async (task_id: string, values: object) =>
      buildApproval(app.build, {
        org_id,
        product_id,
        task_id,
        ...decidedBy(people.dana.membershipId),
        use_by: app.build.at(day),
        ...values,
      });
    const alone = {
      kind: 'standing',
      standing_approval_id: under.id,
      leaves_at: app.build.at(3_600_000),
      waits_because: null,
      expires_at: null,
      second_reader: 'agreed',
      ...undecided,
    };
    const asks = await make({});
    const leaving = await make({ state: 'sending' });
    await yes(leaving.id, { ...alone, state: 'approved' });
    const left = await make({ state: 'done' });
    await yes(left.id, { ...alone, state: 'used', used_at: app.build.at() });
    const given = await make({ state: 'done' });
    await yes(given.id, { state: 'used', used_at: app.build.at() });
    const hand = await make({ route: 'by_hand' });
    const none = await make({ route: null });
    const dropped = await make({ state: 'skipped' });
    const { items } = await app.as.viewer.ok('task.list', { product_id });
    const how = new Map(items.map(({ id, leaves }) => [id, leaves]));
    const is = (what: string, standing_approval_id: string | null = null) => ({
      how: what,
      standing_approval_id,
    });
    expect(how.get(asks.id)).toEqual(is('needs_yes'));
    expect(how.get(leaving.id)).toEqual(is('by_itself', under.id));
    expect(how.get(left.id)).toEqual(is('by_itself', under.id));
    expect(how.get(given.id)).toEqual(is('approved'));
    expect(how.get(hand.id)).toEqual(is('by_hand'));
    expect(how.get(none.id)).toEqual(is('nothing'));
    expect(how.get(dropped.id)).toBeNull();
  });

  test('gives a post by hand its steps, and what the agents do after it', async () => {
    const venue = await buildVenue(app.build, {
      name: 'The forum',
      url: 'https://forum.example/submit',
      disclosure_maker: { required: true, how: 'Say that you made it.' },
    });
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id, handle: 'dana_makes' });
    const values = { org_id, product_id: pad, kind: 'communities.community_post', venue_id: venue.id };
    const task = await buildTask(app.build, { ...values, route: 'by_hand', account_id: account.id });
    await buildTask(app.build, { org_id, product_id: pad, title: 'Tell the list', after_task_id: task.id });
    const whole = await app.as.viewer.ok('task.get', { task_id: task.id });
    expect(whole.steps).toEqual([
      { says: 'Open The forum.', url: 'https://forum.example/submit' },
      { says: 'Sign in as dana_makes.', url: null },
      { says: 'Write it in your own words, from the points and the facts of the brief.', url: null },
      { says: 'Say that you make the product. The place says: Say that you made it.', url: null },
      { says: 'Post it, copy its address, and record it here with "I posted it".', url: null },
    ]);
    expect(whole.after).toHaveLength(3);
    expect(whole.after[1]).toContain('14 days');
    expect(whole.after[2]).toContain('Tell the list');
    const itself = await buildTask(app.build, { ...values, route: 'api' });
    expect((await app.as.viewer.ok('task.get', { task_id: itself.id })).steps).toEqual([]);

    const experiment = await buildTask(app.build, {
      org_id,
      product_id: pad,
      kind: 'stores.listing_experiment',
      route: 'by_hand',
    });
    const store = await app.as.viewer.ok('task.get', { task_id: experiment.id });
    expect(store.steps.at(-1)?.says).toContain('the day you started it');
    expect(store.after).toHaveLength(2);
  });

  test('shows nothing to another organization', async () => {
    const theirs = await buildProduct(app.build, { org_id: tidewater.id });
    const { id } = await buildTask(app.build, { org_id, product_id: pad });
    expect(await app.other.refused('task.get', { task_id: id })).toMatchObject({ reason: 'not_found' });
    expect((await app.other.ok('task.list', { product_id: theirs.id })).items).toEqual([]);
  });
});

/** A task that is in the queue of a person. */
const waiting = (values: object = {}) =>
  buildTask(app.build, { org_id, product_id: pad, state: 'needs_person', ...values });
/** A task whose text waits for a yes. */
const asking = async (values: object = {}) => {
  const task = await waiting({ queue_group: 'approve', ...values });
  const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad });
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('drafts')
      .set({ task_id: task.id, state: 'waiting_approval' })
      .where('id', '=', draft.id)
      .execute(),
  );
  const request = await buildApproval(app.build, {
    org_id,
    product_id: pad,
    task_id: task.id,
    draft_version_id: version.id,
  });
  return { task, draft, request };
};
const reason = 'The place is quiet this week.';

/** The yes of a person for the start of one experiment. */
const startOf = (experimentId: string) => ({
  org_id,
  product_id: pad,
  operation: 'store.experiment_start',
  record_kind: 'store_experiment',
  record_id: experimentId,
  state: 'approved',
  ...decidedBy(people.dana.membershipId),
  use_by: app.build.at(day),
});

describe('task.skip', () => {
  test('keeps the reason and who gave it, and withdraws the open request', async () => {
    const { task, draft, request } = await asking();
    expect(await app.as.member.ok('task.skip', { task_id: task.id, reason })).toMatchObject({
      state: 'skipped',
      completed_at: null,
    });
    expect(await app.find('tasks', task.id)).toMatchObject({
      skip_reason: reason,
      completed_by: people.lin.membershipId,
      completed_via_login_id: null,
    });
    expect(await app.find('approvals', request.id)).toMatchObject({ state: 'cancelled' });
    expect(await app.find('drafts', draft.id)).toMatchObject({ state: 'ready' });
    expect(await eventsOf(task.id)).toEqual(['task.skipped']);
    expect(await eventsOf(request.id)).toEqual(['approval.cancelled']);
    expect((await app.audit('task.skip')).at(-1)).toMatchObject({
      reason,
      details: { requests_withdrawn: 1, tasks_held: 0 },
    });
  });

  test('needs a reason, and a task that waits for a person', async () => {
    const { id: task_id } = await waiting();
    expect(await app.as.member.refused('task.skip', { task_id, reason: '  ' })).toMatchObject({
      reason: 'invalid',
      field: 'reason',
    });
    for (const [state, operation] of [
      ['scheduled', 'task.update'],
      ['held', 'task.update'],
      ['skipped', 'task.reopen'],
    ] as const) {
      const task = await buildTask(app.build, { org_id, product_id: pad, state });
      expect(await app.as.member.refused('task.skip', { task_id: task.id, reason }), state).toMatchObject({
        reason: 'state',
        next: { operation },
      });
    }
  });

  test('of a launch post holds the posts that speak of it, and nothing else', async () => {
    const launch = await waiting({ kind: 'communities.launch_post' });
    const make = (values: object) => buildTask(app.build, { org_id, product_id: pad, ...values });
    const next = await make({ after_task_id: launch.id });
    const going = await make({ after_task_id: launch.id, state: 'preparing' });
    const past = await make({ after_task_id: launch.id, state: 'done' });
    const free = await make({});
    await app.as.member.ok('task.skip', { task_id: launch.id, reason });
    for (const { id } of [next, going]) {
      expect(await app.find('tasks', id)).toMatchObject({
        state: 'held',
        held_reason: 'the launch post was not made',
      });
      expect(await eventsOf(id)).toEqual(['task.held']);
    }
    expect(await app.find('tasks', past.id)).toMatchObject({ state: 'done' });
    expect(await app.find('tasks', free.id)).toMatchObject({ state: 'scheduled' });

    const plain = await waiting();
    const after = await make({ after_task_id: plain.id });
    await app.as.member.ok('task.skip', { task_id: plain.id, reason });
    expect(await app.find('tasks', after.id)).toMatchObject({ state: 'scheduled' });
  });
});

describe('task.cancel', () => {
  test('closes every open state but what is on its way, and withdraws the request', async () => {
    for (const state of ['scheduled', 'preparing', 'held', 'needs_person']) {
      const task = await buildTask(app.build, { org_id, product_id: pad, state });
      await app.as.member.ok('task.cancel', { task_id: task.id, reason });
      expect(await app.find('tasks', task.id), state).toMatchObject({
        state: 'cancelled',
        cancel_reason: reason,
        completed_by: people.lin.membershipId,
      });
      expect(await eventsOf(task.id)).toEqual(['task.cancelled']);
    }
    const { task, draft, request } = await asking();
    await app.agent.operate.ok('task.cancel', { task_id: task.id, reason });
    expect(await app.find('approvals', request.id)).toMatchObject({ state: 'cancelled' });
    expect(await app.find('drafts', draft.id)).toMatchObject({ state: 'ready' });
    expect((await app.find('tasks', task.id))?.completed_via_login_id).not.toBeNull();
  });

  test('refuses one that is on its way, and one that is over', async () => {
    const sending = await buildTask(app.build, { org_id, product_id: pad, state: 'sending' });
    expect(await app.as.member.refused('task.cancel', { task_id: sending.id, reason })).toMatchObject({
      reason: 'state',
      next: { operation: 'approval.cancel' },
    });
    for (const state of ['done', 'cancelled', 'skipped']) {
      const task = await buildTask(app.build, { org_id, product_id: pad, state });
      expect(await app.as.member.refused('task.cancel', { task_id: task.id, reason }), state).toMatchObject({
        reason: 'state',
      });
    }
  });

  test('the supervisor cancels the tasks of its product alone', async () => {
    const agent = app.platformAgent('supervisor', { productId: pad });
    const mine = await buildTask(app.build, { org_id, product_id: pad });
    const theirs = await buildTask(app.build, { org_id, product_id: other });
    await agent.ok('task.cancel', { task_id: mine.id, reason });
    expect(await agent.refused('task.cancel', { task_id: theirs.id, reason })).toMatchObject({
      reason: 'scope',
    });
  });
});

describe('task.snooze', () => {
  test('sets when it comes back, and takes it back', async () => {
    const { id: task_id } = await waiting();
    const until = app.build.at(day).toISOString();
    expect(await app.as.member.ok('task.snooze', { task_id, until })).toMatchObject({
      state: 'needs_person',
      remind_at: until,
    });
    expect(await eventsOf(task_id)).toEqual(['task.snooze']);
    const before = (await app.audit('task.snooze')).length;
    await app.as.member.ok('task.snooze', { task_id, until });
    expect(await eventsOf(task_id)).toEqual(['task.snooze']);
    expect((await app.audit('task.snooze')).length).toBe(before + 1);
    expect(await app.as.member.ok('task.snooze', { task_id, until: null })).toMatchObject({
      remind_at: null,
    });
  });

  test('refuses a time that has passed, one after its window, and a task that does not wait', async () => {
    const { id: task_id } = await waiting({ window_ends_at: app.build.at(day) });
    for (const at of [-1, day, 2 * day])
      expect(
        await app.as.member.refused('task.snooze', { task_id, until: app.build.at(at).toISOString() }),
      ).toMatchObject({ reason: 'invalid', field: 'until' });
    const { id } = await buildTask(app.build, { org_id, product_id: pad });
    expect(
      await app.as.member.refused('task.snooze', { task_id: id, until: app.build.at(day).toISOString() }),
    ).toMatchObject({ reason: 'state' });
  });
});

describe('task.complete', () => {
  test('closes a task without a post, with the words of the person when they gave any', async () => {
    const list = await waiting({ kind: 'outreach.list_review', queue_group: 'unblock' });
    expect(await app.as.member.refused('task.complete', { task_id: list.id })).toMatchObject({
      reason: 'invalid',
      field: 'proof',
    });
    const read = { answer: 'I read all 40, and removed two who work for a customer.' };
    expect(await app.as.member.ok('task.complete', { task_id: list.id, proof: read })).toMatchObject({
      state: 'done',
      completed_at: app.build.at().toISOString(),
    });
    expect(await app.find('tasks', list.id)).toMatchObject({
      proof: read,
      completed_by: people.lin.membershipId,
    });
    expect(await eventsOf(list.id)).toEqual(['task.done']);

    const enter = await waiting({ kind: 'measure.enter', queue_group: 'unblock' });
    const proof = { answer: 'It was 412 in December.' };
    await app.as.member.ok('task.complete', { task_id: enter.id, proof });
    expect(await app.find('tasks', enter.id)).toMatchObject({ proof });
  });

  test('does not close a task whose request is open or was approved', async () => {
    const { task, request } = await asking({ kind: 'measure.enter' });
    const input = { task_id: task.id, proof: { answer: 'Done.' } };
    expect(await app.as.member.refused('task.complete', input)).toMatchObject({
      reason: 'state',
      next: { operation: 'approval.give' },
    });
    const set = (values: object) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('approvals').set(values).where('id', '=', request.id).execute(),
      );
    await set({
      state: 'approved',
      ...decidedBy(people.dana.membershipId),
      use_by: app.build.at(day),
    });
    expect(await app.as.member.refused('task.complete', input)).toMatchObject({ reason: 'state' });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'needs_person' });
  });

  test('takes a pull request that was merged, and a question about a post', async () => {
    const merged = await waiting({ kind: 'oss.registry_listing', route: 'pull_request' });
    const asks = await waiting({
      kind: 'communities.community_post',
      queue_group: 'unblock',
      record_kind: 'account',
      record_id: missing,
    });
    for (const { id: task_id } of [merged, asks])
      expect(await app.as.member.ok('task.complete', { task_id })).toMatchObject({ state: 'done' });
  });

  test('sends a post, a mail and a prompt set to where they are closed', async () => {
    for (const [values, operation] of [
      [{ kind: 'communities.community_post', route: 'by_hand' }, 'placement.record'],
      [{ kind: 'communities.take_part', route: 'by_hand' }, 'placement.record'],
      [{ kind: 'oss.registry_listing', route: 'by_hand' }, 'placement.record'],
      [{ kind: 'outreach.reply', route: 'api' }, 'placement.record'],
      [{ kind: 'answers.prompt_set_release' }, 'sample.set_release'],
    ] as const) {
      const { id: task_id } = await waiting({ queue_group: 'post_by_hand', ...values });
      expect(await app.as.member.refused('task.complete', { task_id }), values.kind).toMatchObject({
        reason: 'state',
        next: { operation },
      });
    }
    const { id } = await buildTask(app.build, { org_id, product_id: pad, kind: 'measure.enter' });
    expect(await app.as.member.refused('task.complete', { task_id: id })).toMatchObject({ reason: 'state' });
  });

  test('needs the labels that the maintainer accepts', async () => {
    const { id: task_id } = await waiting({ kind: 'oss.first_issues', queue_group: 'unblock' });
    for (const input of [{ task_id }, { task_id, proof: { answer: 'All good.' } }])
      expect(await app.as.member.refused('task.complete', input)).toMatchObject({
        reason: 'invalid',
        field: 'proof',
      });
    const proof = { issues: [{ number: 12, add: ['good first issue'], remove: [] }] };
    await app.as.member.ok('task.complete', { task_id, proof });
    expect(await app.find('tasks', task_id)).toMatchObject({ proof });

    const { id } = await waiting({ kind: 'measure.enter', queue_group: 'unblock' });
    expect(await app.as.member.refused('task.complete', { task_id: id, proof })).toMatchObject({
      reason: 'invalid',
      field: 'proof',
    });
  });

  test('starts the experiment on the day that the person says', async () => {
    const task = await waiting({
      kind: 'stores.listing_experiment',
      route: 'by_hand',
      created_at: app.build.at(-3 * day),
    });
    const { id } = await buildStoreExperiment(app.build, {
      org_id,
      product_id: pad,
      store: 'google_play',
      state: 'waiting_release',
      task_id: task.id,
    });
    await buildApproval(app.build, startOf(id));
    const complete = (started_on: string) => ({ task_id: task.id, proof: { started_on } });
    for (const input of [{ task_id: task.id }, complete('2027-01-13'), complete('2027-01-08')])
      expect(await app.as.member.refused('task.complete', input)).toMatchObject({
        reason: 'invalid',
        field: 'proof',
      });
    await app.as.member.ok('task.complete', complete('2027-01-10'));
    expect(await app.find('store_experiments', id)).toMatchObject({
      state: 'running',
      started_at: new Date('2027-01-10T00:00:00Z'),
      read_after: '2027-01-24',
    });
    expect(await eventsOf(id)).toEqual(['experiment.started']);
    expect(await app.find('tasks', task.id)).toMatchObject({
      state: 'done',
      proof: { started_on: '2027-01-10' },
    });
  });

  test('starts no experiment that nobody said yes to, nor one that the platform starts itself', async () => {
    let made = 0;
    const make = async (route: string, store: string) => {
      const task = await waiting({ kind: 'stores.listing_experiment', route });
      const { id } = await buildStoreExperiment(app.build, {
        org_id,
        product_id: pad,
        store,
        locale: ['de-DE', 'fr-FR', 'es-ES'][made++] ?? 'it-IT',
        state: 'waiting_release',
        task_id: task.id,
      });
      return { id, input: { task_id: task.id, proof: { started_on: today } } };
    };
    const refusal = { reason: 'state' };
    const none = await make('by_hand', 'google_play');
    expect(await app.as.member.refused('task.complete', none.input)).toMatchObject(refusal);
    const pending = await make('by_hand', 'google_play');
    await buildApproval(app.build, {
      ...startOf(pending.id),
      state: 'pending',
      ...undecided,
      use_by: null,
    });
    expect(await app.as.member.refused('task.complete', pending.input)).toMatchObject(refusal);
    const itself = await make('api', 'app_store');
    await buildApproval(app.build, startOf(itself.id));
    expect(await app.as.member.refused('task.complete', itself.input)).toMatchObject(refusal);
    for (const { id } of [none, pending, itself])
      expect(await app.find('store_experiments', id)).toMatchObject({ state: 'waiting_release' });
  });

  test('refuses an experiment that is not there or does not wait, unless something about it was asked', async () => {
    const values = { kind: 'stores.listing_experiment', route: 'by_hand' };
    const proof = { started_on: today };
    const none = await waiting(values);
    expect(await app.as.member.refused('task.complete', { task_id: none.id, proof })).toMatchObject({
      reason: 'not_found',
    });
    const experiment = await buildStoreExperiment(app.build, { org_id, product_id: pad, state: 'running' });
    const about = { ...values, record_kind: 'store_experiment', record_id: experiment.id };
    const runs = await waiting(about);
    expect(await app.as.member.refused('task.complete', { task_id: runs.id, proof })).toMatchObject({
      reason: 'state',
      next: { operation: 'store.experiment_get' },
    });
    const asks = await waiting({ ...about, queue_group: 'unblock' });
    await app.as.member.ok('task.complete', { task_id: asks.id, proof: { answer: 'I looked at it.' } });
    expect(await app.find('store_experiments', experiment.id)).toMatchObject({ state: 'running' });
  });
});

describe('task.reopen', () => {
  const closed = (values: object = {}) =>
    buildTask(app.build, { org_id, product_id: pad, state: 'skipped', ...values });

  test('takes a skipped task and one that nobody posted back into the plan, from today on', async () => {
    const skipped = await closed({
      queue_group: 'approve',
      due_date: '2027-01-04',
      completed_by: people.lin.membershipId,
      handoff_tries: 3,
    });
    expect(await app.as.member.ok('task.reopen', { task_id: skipped.id })).toMatchObject({
      state: 'scheduled',
      group: null,
      due_date: today,
      moved: { from: '2027-01-04' },
    });
    expect(await app.find('tasks', skipped.id)).toMatchObject({
      skip_reason: null,
      completed_by: null,
      handoff_tries: 0,
    });
    expect(await eventsOf(skipped.id)).toEqual(['task.reopened']);

    const late = await closed({ state: 'not_posted', due_date: '2027-01-20' });
    expect(await app.as.member.ok('task.reopen', { task_id: late.id })).toMatchObject({
      due_date: '2027-01-20',
      moved: null,
    });
    expect((await app.find('tasks', late.id))?.not_posted_reason).toBeNull();
  });

  test('is held again while a gate of it is not met', async () => {
    const gates = listed([
      {
        id: missing,
        key: 'person',
        says: 'The account may post here.',
        state: 'unknown',
        needs: 'You look, and answer.',
        opens_on: null,
        value: null,
        record: null,
        evidence: null,
        checked_at: null,
        answered_by: null,
      },
    ]);
    const { id: task_id } = await closed({ gates });
    expect(await app.as.member.ok('task.reopen', { task_id })).toMatchObject({
      state: 'held',
      held_reason: 'A gate is not met: The account may post here.',
    });
    expect(await eventsOf(task_id)).toEqual(['task.reopened', 'task.held']);
  });

  test('refuses what is open or over, a window that passed, and what is not wanted any more', async () => {
    const refused = async (values: object) =>
      app.as.member.refused('task.reopen', { task_id: (await closed(values)).id });
    for (const state of ['done', 'cancelled'])
      expect(await refused({ state })).toMatchObject({ reason: 'state', next: { operation: 'task.create' } });
    expect(await refused({ state: 'scheduled' })).toMatchObject({ reason: 'state' });
    expect(await refused({ window_ends_at: app.build.at(-1) })).toMatchObject({ reason: 'state' });
    const { id: venue_id } = await buildVenue(app.build);
    for (const state of ['dismissed', 'expired', 'answered']) {
      const { id } = await buildOpportunity(app.build, { org_id, product_id: pad, venue_id, state });
      expect(await refused({ opportunity_id: id }), state).toMatchObject({ reason: 'state' });
    }
    const item = await planItem({ state: 'withdrawn' });
    expect(await refused({ plan_item_id: item.id })).toMatchObject({ reason: 'state' });
    const audience_id = (await buildAudience(app.build, { org_id, product_id: pad })).id;
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id: pad,
      audience_id,
      state: 'finished',
    });
    expect(await refused({ campaign_id: campaign.id })).toMatchObject({ reason: 'state' });
    const launch = await closed({ kind: 'communities.launch_post' });
    expect(await refused({ after_task_id: launch.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'task.reopen' },
    });
    const archived = await buildProduct(app.build, { org_id, state: 'archived' });
    expect(await refused({ product_id: archived.id })).toMatchObject({ reason: 'state' });
  });

  test('refuses one whose mail conversation is closed', async () => {
    const about = async (state: string) =>
      (
        await closed({
          kind: 'outreach.unsorted',
          record_kind: 'mail_thread',
          record_id: await threadOf(pad, { state }),
        })
      ).id;
    expect(await app.as.member.refused('task.reopen', { task_id: await about('closed') })).toMatchObject({
      reason: 'state',
      next: { operation: 'task.create' },
    });
    await app.as.member.ok('task.reopen', { task_id: await about('needs_answer') });
  });

  test('refuses one whose plan item waits for its yes, and comes after the task that it follows', async () => {
    const item = await planItem({ state: 'proposed' });
    const waits = await closed({ plan_item_id: item.id });
    expect(await app.as.member.refused('task.reopen', { task_id: waits.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'plan.item_accept' },
    });
    const first = await buildTask(app.build, { org_id, product_id: pad, due_date: '2027-01-20' });
    const second = await closed({ after_task_id: first.id, due_date: '2027-01-15' });
    expect(await app.as.member.ok('task.reopen', { task_id: second.id })).toMatchObject({
      due_date: '2027-01-20',
    });
  });

  test('refuses a task whose gate opens after its window', async () => {
    const gates = listed([
      {
        id: missing,
        key: 'date',
        says: 'It opens.',
        state: 'not_met',
        needs: 'The day comes.',
        opens_on: '2027-01-20',
        value: null,
        record: null,
        evidence: null,
        checked_at: null,
        answered_by: null,
      },
    ]);
    const { id: task_id } = await closed({ gates, window_ends_at: app.build.at(3 * day) });
    expect(await app.as.member.refused('task.reopen', { task_id })).toMatchObject({ reason: 'state' });
    const { id } = await closed({ gates });
    expect(await app.as.member.ok('task.reopen', { task_id: id })).toMatchObject({
      state: 'held',
      due_date: '2027-01-20',
    });
  });

  test('refuses a conversation that another task answers by now', async () => {
    const { id: opportunity_id } = await buildOpportunity(app.build, {
      org_id,
      product_id: pad,
      venue_id: (await buildVenue(app.build)).id,
      state: 'queued',
    });
    const { id: task_id } = await closed({ opportunity_id });
    await buildTask(app.build, { org_id, product_id: pad, opportunity_id });
    expect(await app.as.member.refused('task.reopen', { task_id })).toMatchObject({
      reason: 'state',
      next: { operation: 'task.get' },
    });
  });
});

conforms('main', 'task', () => app, {
  'task.list': () => ({}),
  'task.get': async (app) => ({ task_id: (await buildTask(app.build, { org_id, product_id: pad })).id }),
  'task.create': async () => {
    const { id } = await buildFact(app.build, { org_id, product_id: pad });
    const record = { kind: 'fact' as const, id };
    return {
      ...asked(),
      gates: [{ key: 'date' as const, says: 'It is old enough.', opens_on: '2027-01-12', record }],
    };
  },
  'task.update': async (app) => ({
    task_id: (await buildTask(app.build, { org_id, product_id: pad })).id,
    due_date: '2027-01-15',
  }),
  'task.gate_check': async (app) => ({
    task_id: (
      await buildTask(app.build, {
        org_id,
        product_id: pad,
        gates: listed([
          {
            id: missing,
            key: 'date',
            says: 'It opens.',
            state: 'unknown',
            needs: 'The day comes.',
            opens_on: today,
            value: null,
            record: null,
            evidence: null,
            checked_at: null,
            answered_by: null,
          },
        ]),
      })
    ).id,
  }),
  'task.skip': async () => ({ task_id: (await waiting()).id, reason }),
  'task.snooze': async (app) => ({
    task_id: (await waiting()).id,
    until: app.build.at(day).toISOString(),
  }),
  'task.complete': async () => ({
    task_id: (await waiting({ kind: 'measure.enter', queue_group: 'unblock' })).id,
    proof: { answer: 'It is in the sheet.' },
  }),
  'task.reopen': async (app) => ({
    task_id: (await buildTask(app.build, { org_id, product_id: pad, state: 'skipped' })).id,
  }),
  'task.cancel': async () => ({ task_id: (await waiting()).id, reason }),
});
