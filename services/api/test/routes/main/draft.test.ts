import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import {
  buildApproval,
  buildDraft,
  buildLink,
  buildStandingApproval,
} from '@superseo/testing/builders/draft';
import { buildKnowledgeItem, buildRun, buildRunStep } from '@superseo/testing/builders/knowledge_agents';
import {
  buildLead,
  buildLeadFact,
  buildLeadPerson,
  buildMailbox,
  buildMailThread,
} from '@superseo/testing/builders/outreach';
import { buildPlan, buildPlanItem, buildTask } from '@superseo/testing/builders/plans';
import {
  buildFact,
  buildNeverSay,
  buildProduct,
  buildProductProfile,
} from '@superseo/testing/builders/product';
import { buildSitePage } from '@superseo/testing/builders/search_answers';
import { buildAsset, buildStoreReview } from '@superseo/testing/builders/stores_oss';
import {
  buildAccount,
  buildOpportunity,
  buildOrgVenueOverride,
  buildVenue,
} from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { actOf } from '../../../src/domain/release/desk.ts';
import { offerByHand } from '../../../src/domain/tasks_drafts/offer-by-hand.ts';
import { conforms } from '../../conforms.ts';
import { asJob } from './source/world.ts';

let app: TestApp;
let pad: string;
let other: string;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
const day = 86_400_000;

beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
});
afterAll(() => app.close());

/** An array for a jsonb column. */
const listed = (value: readonly unknown[]) => json(value) as never;
const update = (table: 'drafts' | 'draft_versions', id: string, set: object) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.updateTable(table).set(set).where('id', '=', id).execute(),
  );
const setCheck = (versionId: string, key: string, set: object) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('guardrail_checks')
      .set(set)
      .where('draft_version_id', '=', versionId)
      .where('check_key', '=', key)
      .execute(),
  );
const secondVersion = (draft_id: string, values: object = {}) =>
  app.build.row('draft_versions', {
    org_id,
    draft_id,
    version: 2,
    author_kind: 'person',
    author_id: people.lin.membershipId,
    body: 'My own words.',
    ...values,
  });

const decidedBy = (decided_by: string) => ({
  decided_by,
  decided_at: app.build.at(),
  decided_channel: 'app',
  decided_session_id: missing,
});

describe('draft.list', () => {
  test('filters, leaves out what was dropped, and goes on where the page before ended', async () => {
    const product_id = (await buildProduct(app.build, { org_id })).id;
    const one = await buildDraft(app.build, { org_id, product_id });
    const two = await buildDraft(app.build, { org_id, product_id });
    const dropped = await buildDraft(app.build, { org_id, product_id });
    const task = await buildTask(app.build, { org_id, product_id });
    await update('drafts', two.draft.id, { task_id: task.id, kind: 'brief', state: 'flagged' });
    await update('drafts', dropped.draft.id, { state: 'discarded', discarded_at: app.build.at() });
    const list = async (filter: object) =>
      (await app.as.viewer.ok('draft.list', { product_id, ...filter })).items.map(({ id }) => id);
    expect((await list({})).toSorted()).toEqual([one.draft.id, two.draft.id].toSorted());
    for (const filter of [
      { venue_id: two.draft.venue_id },
      { task_id: task.id },
      { kind: 'brief' },
      { states: ['flagged'] },
    ])
      expect(await list(filter), JSON.stringify(filter)).toEqual([two.draft.id]);
    expect(await list({ states: ['discarded'] })).toEqual([dropped.draft.id]);
    expect(await app.as.viewer.refused('draft.list', { product_id, campaign_id: missing })).toMatchObject({
      reason: 'not_found',
    });

    const first = await app.as.viewer.ok('draft.list', { product_id, limit: 1 });
    const next = await app.as.viewer.ok('draft.list', {
      product_id,
      limit: 1,
      cursor: first.next_cursor ?? '',
    });
    expect([...first.items, ...next.items].map(({ id }) => id).toSorted()).toEqual(
      [one.draft.id, two.draft.id].toSorted(),
    );
    expect(next.next_cursor).toBeNull();
  });

  test('names the newest version, its writer and the request that waits', async () => {
    const venue = await buildVenue(app.build, { name: 'The feed' });
    const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad, venue_id: venue.id });
    const find = async () =>
      (await app.as.viewer.ok('draft.list', { venue_id: venue.id })).items.find(({ id }) => id === draft.id);
    expect(await find()).toMatchObject({
      state: 'ready',
      venue: { name: 'The feed' },
      version: 1,
      version_id: version.id,
      check_state: 'passed',
      author: { id: null, name: 'The drafter' },
      waiting_approval_id: null,
    });
    const mine = await secondVersion(draft.id);
    const request = await buildApproval(app.build, { org_id, product_id: pad, draft_version_id: version.id });
    expect(await find()).toMatchObject({
      version: 2,
      version_id: mine.id,
      check_state: 'checking',
      author: { name: 'Lin Wei' },
      waiting_approval_id: request.id,
    });
  });

  test('an agent of one product sees the drafts of that product', async () => {
    const mine = await buildDraft(app.build, { org_id, product_id: pad });
    const theirs = await buildDraft(app.build, { org_id, product_id: other });
    const agent = app.platformAgent('supervisor', { productId: pad });
    const ids = (await agent.ok('draft.list', { limit: 200 })).items.map(({ id }) => id);
    expect(ids).toContain(mine.draft.id);
    expect(ids).not.toContain(theirs.draft.id);
    for (const input of [{ draft_id: theirs.draft.id }, { draft_version_id: theirs.version.id }])
      expect(await agent.refused('draft.get', input)).toMatchObject({ reason: 'scope' });
    expect(
      await agent.refused('draft.check', { draft_id: theirs.draft.id, body: 'Some words.' }),
    ).toMatchObject({ reason: 'scope' });
  });
});

describe('draft.get', () => {
  test('gives each version with its writer, what it rests on and its eight checks', async () => {
    const fact = await buildFact(app.build, { org_id, product_id: pad });
    const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad, body: 'A note.' });
    const run = await buildRun(app.build, { org_id, product_id: pad, agent_type: 'drafter' });
    await update('draft_versions', version.id, {
      run_id: run.id,
      author_provider: 'anthropic',
      note: 'Kept it short.',
      facts_used: listed([{ claim: 'It opens 2 GB.', fact_id: fact.id }]),
      claims_left_out: listed([{ claim: 'It is free.', why: 'No fact says so.' }]),
      open_slots: listed([{ slot: 'link', after: 'A note.' }]),
      has_disclosure: true,
    });
    const flag = {
      id: 'flag-1',
      flag: 'too_many_links',
      words: 'https://a.example',
      text: 'The place takes one link.',
      rule: { id: 'links_max', version: '3' },
      level: 'warn',
      can_override: true,
      accepted: {
        by: people.lin.membershipId,
        via_login_id: null,
        at: app.build.at().toISOString(),
        reason: 'Both are needed.',
      },
    };
    await setCheck(version.id, 'rulebook', { result: 'warn', flags: listed([flag]), ran_at: app.build.at() });
    await setCheck(version.id, 'reviewer', {
      result: 'not_run',
      not_run_reason: 'No model answered.',
      not_run_since: app.build.at(),
      retry_at: app.build.at(300_000),
    });
    const mine = await secondVersion(draft.id);
    const whole = await app.as.viewer.ok('draft.get', { draft_id: draft.id });
    expect(whole).toMatchObject({
      id: draft.id,
      version: 2,
      current_version: 2,
      sent_back_note: null,
      requests: [],
      review_rounds: 0,
      discarded: null,
    });
    const [first, second] = whole.versions;
    expect(first).toMatchObject({
      id: version.id,
      version: 1,
      is_current: false,
      author_kind: 'platform_agent',
      author: { id: null, name: 'The drafter' },
      author_provider: 'anthropic',
      body: 'A note.',
      brief: null,
      note: 'Kept it short.',
      facts_used: [{ claim: 'It opens 2 GB.', fact_id: fact.id, lead_fact_id: null }],
      claims_left_out: [{ claim: 'It is free.', why: 'No fact says so.', question_id: null }],
      open_slots: [{ slot: 'link', after: 'A note.' }],
      has_disclosure: true,
      check_state: 'passed',
    });
    expect(first?.checks.map(({ key }) => key)).toEqual([
      'text_tier',
      'fact_sheet',
      'never_say',
      'mechanical',
      'rulebook',
      'pacing',
      'near_duplicate',
      'reviewer',
    ]);
    expect(first?.checks[4]).toMatchObject({
      state: 'warn',
      problems: [
        {
          id: 'flag-1',
          words: 'https://a.example',
          rule: 'links_max',
          reason: 'The place takes one link.',
          accepted: { by: { name: 'Lin Wei' }, reason: 'Both are needed.' },
        },
      ],
    });
    expect(first?.checks[7]).toMatchObject({ state: 'not_run', why: 'No model answered.' });
    expect(first?.checks[7]?.retry_at).not.toBeNull();
    expect(second).toMatchObject({ id: mine.id, is_current: true, author: { name: 'Lin Wei' } });
    expect(second?.checks.every(({ state }) => state === 'pending')).toBe(true);
    expect(await app.as.viewer.ok('draft.get', { draft_version_id: version.id })).toEqual(whole);
  });

  test('gives a brief, the lead of a note, and the version that waits before a newer one', async () => {
    const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad });
    const lead = await buildLead(app.build, { org_id, product_id: pad });
    const person = await buildLeadPerson(app.build, { org_id, lead_id: lead.id });
    await update('drafts', draft.id, { state: 'sent_back', lead_person_id: person.id });
    await secondVersion(draft.id, { body: null, brief: { structure: ['Say what it does.'] } });
    await buildApproval(app.build, {
      org_id,
      product_id: pad,
      draft_version_id: version.id,
      state: 'sent_back',
      ...decidedBy(people.omar.membershipId),
      decision_note: 'Name the price.',
    });
    const back = await app.as.viewer.ok('draft.get', { draft_id: draft.id });
    expect(back).toMatchObject({
      lead_id: lead.id,
      lead_person_id: person.id,
      current_version: 2,
      sent_back_note: 'Name the price.',
      requests: [{ state: 'sent_back', decided: { by: { name: 'Omar Haddad' }, note: 'Name the price.' } }],
    });
    expect(back.versions[1]?.brief).toEqual({ structure: ['Say what it does.'] });
    expect(back.versions[1]?.knowledge_item_id).toBeNull();
    await buildApproval(app.build, {
      org_id,
      product_id: pad,
      draft_version_id: version.id,
      created_at: app.build.at(1),
    });
    expect(await app.as.viewer.ok('draft.get', { draft_id: draft.id })).toMatchObject({ current_version: 1 });
  });

  test('refuses what is not there, and one id too many or too few', async () => {
    const refused = (input: object) => app.as.viewer.refused('draft.get', input);
    expect(await refused({ draft_id: missing })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ draft_version_id: missing })).toMatchObject({ reason: 'not_found' });
    expect(await refused({})).toMatchObject({ reason: 'invalid' });
    expect(await refused({ draft_id: missing, draft_version_id: missing })).toMatchObject({
      reason: 'invalid',
    });
  });
});

describe('draft.summary', () => {
  test('counts how the drafts of a role fared, and what stopped them', async () => {
    const product_id = (await buildProduct(app.build, { org_id })).id;
    const make = () => buildDraft(app.build, { org_id, product_id });
    const decided = decidedBy(people.dana.membershipId);
    const ask = (draft_version_id: string, values: object) =>
      buildApproval(app.build, { org_id, product_id, draft_version_id, ...values });

    const written = await make();
    await ask(written.version.id, { state: 'approved', use_by: app.build.at(day), ...decided });
    const edited = await make();
    await ask(edited.version.id, { state: 'sent_back', decision_note: 'Too long.', ...decided });
    const mine = await secondVersion(edited.draft.id);
    await ask(mine.id, { state: 'approved', use_by: app.build.at(day), ...decided });
    const released = await make();
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id,
      venue_id: released.draft.venue_id,
      state: 'active',
      starts_at: app.build.at(),
      given_by: people.dana.membershipId,
      given_at: app.build.at(),
      examples: listed([1, 2, 3]),
    });
    await ask(released.version.id, {
      kind: 'standing',
      standing_approval_id: standing.id,
      state: 'approved',
      leaves_at: app.build.at(3_600_000),
      use_by: app.build.at(day),
      waits_because: null,
      expires_at: null,
      second_reader: 'agreed',
    });
    const stopped = await make();
    await setCheck(stopped.version.id, 'rulebook', { result: 'fail' });
    await setCheck(stopped.version.id, 'never_say', { result: 'fail' });
    await ask(stopped.version.id, {
      waits_because: 'second_reader',
      second_reader: 'disagreed',
      second_reader_reason: 'It answers another question.',
    });
    // It failed once, and passed when it was run again. That it stopped the draft stays true.
    for (const result of ['fail', 'pending', 'pass'])
      await setCheck(written.version.id, 'fact_sheet', { result });
    const old = await make();
    await update('drafts', old.draft.id, { created_at: app.build.at(-28 * day) });
    const reviewed = await make();
    await update('draft_versions', reviewed.version.id, { author_agent_type: 'outreach' });
    const own = await make();
    await update('draft_versions', own.version.id, {
      author_kind: 'person',
      author_id: people.lin.membershipId,
      author_agent_type: null,
    });

    const summary = await app.as.viewer.ok('draft.summary', { product_id, role: 'drafter' });
    expect(summary).toMatchObject({
      role: 'drafter',
      from: '2026-12-16',
      to: '2027-01-12',
      drafts: 4,
      approved_as_written: 1,
      edited: 1,
      sent_back: 1,
      released_under_standing: 1,
      second_reader: { read: 2, stopped: 1 },
    });
    expect(summary.checks.map(({ stopped }) => stopped)).toEqual([0, 1, 1, 0, 1, 0, 0, 0]);
    expect(await app.as.viewer.ok('draft.summary', { product_id })).toMatchObject({ role: null, drafts: 5 });
    expect(await app.as.viewer.ok('draft.summary', { product_id, days: 60 })).toMatchObject({ drafts: 6 });
    expect(
      await app.platformAgent('supervisor', { productId: pad }).ok('draft.summary', { role: 'outreach' }),
    ).toMatchObject({ drafts: 0 });
  });
});

describe('draft.check', () => {
  const place = () =>
    buildVenue(app.build, { text_tier: 'draft_ok', verify_state: 'verified', post_route: 'by_hand' });

  test('says what code finds, and keeps nothing', async () => {
    const venue = await place();
    await buildNeverSay(app.build, {
      org_id,
      product_id: pad,
      kind: 'phrase',
      value: 'game changer',
      state: 'confirmed',
    });
    const versions = () =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.selectFrom('draft_versions').select('id').execute(),
      );
    const before = await versions();
    const found = await app.as.member.ok('draft.check', {
      product_id: pad,
      venue_id: venue.id,
      body: 'Pad is a game changer.',
    });
    expect(found.passes).toBe(false);
    expect(found.problems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ check: 'never_say', words: 'game changer', id: null, level: 'fail' }),
      ]),
    );
    expect(found.checks.map(({ check }) => check)).toEqual([
      'text_tier',
      'fact_sheet',
      'never_say',
      'mechanical',
      'rulebook',
      'pacing',
      'near_duplicate',
    ]);
    expect(found.checks.find(({ check }) => check === 'never_say')).toMatchObject({
      state: 'fail',
      coverage: 'all',
    });
    expect(found.checks.find(({ check }) => check === 'rulebook')?.coverage).toBe('code_part');
    expect(await versions()).toEqual(before);
  });

  test('says of each problem whether it stops the text or only warns', async () => {
    const venue = await place();
    const { problems } = await app.as.member.ok('draft.check', {
      product_id: pad,
      venue_id: venue.id,
      body: 'See https://strange.example/page for\u200b more.',
    });
    const levels = new Map(problems.map(({ flag, level }) => [flag, level]));
    expect(levels.get('hidden_text')).toBe('fail');
    expect(levels.get('link_hosts')).toBe('warn');
  });

  test('reads a person’s own words for a place that takes no text from an agent', async () => {
    const venue = await buildVenue(app.build, { text_tier: 'brief_only', verify_state: 'verified' });
    const input = { product_id: pad, venue_id: venue.id, body: 'I made an editor for big files.' };
    const mine = await app.as.member.ok('draft.check', input);
    expect(mine.problems.filter(({ check }) => check === 'text_tier')).toEqual([]);
    const agents = await app.agent.operate.ok('draft.check', input);
    expect(agents.problems).toEqual(
      expect.arrayContaining([expect.objectContaining({ check: 'text_tier', flag: 'brief_only_prose' })]),
    );
  });

  test('takes the place and the product from the draft or the task', async () => {
    const venue = await place();
    const { draft } = await buildDraft(app.build, { org_id, product_id: pad, venue_id: venue.id });
    const found = await buildOpportunity(app.build, { org_id, product_id: pad, venue_id: venue.id });
    const task = await buildTask(app.build, {
      org_id,
      product_id: pad,
      venue_id: venue.id,
      opportunity_id: found.id,
    });
    const elsewhere = await place();
    for (const input of [
      { draft_id: draft.id },
      { task_id: task.id },
      { draft_id: draft.id, venue_id: elsewhere.id },
    ])
      expect((await app.as.member.ok('draft.check', { ...input, body: 'Some words.' })).checks).toHaveLength(
        7,
      );
  });

  test('refuses a text that names no place, no product or nothing at all', async () => {
    const venue = await place();
    const { draft } = await buildDraft(app.build, { org_id, product_id: pad });
    const bare = await buildTask(app.build, { org_id, product_id: pad });
    const body = 'Some words.';
    for (const [input, refusal] of [
      [
        { product_id: pad, venue_id: venue.id },
        { reason: 'invalid', field: 'body' },
      ],
      [
        { venue_id: venue.id, body },
        { reason: 'invalid', field: 'product_id' },
      ],
      [
        { product_id: pad, body },
        { reason: 'invalid', field: 'venue_id' },
      ],
      [
        { task_id: bare.id, body },
        { reason: 'invalid', field: 'venue_id' },
      ],
      [
        { draft_id: draft.id, product_id: other, body },
        { reason: 'invalid', field: 'product_id' },
      ],
      [{ draft_id: missing, body }, { reason: 'not_found' }],
      [{ task_id: missing, body }, { reason: 'not_found' }],
      [{ product_id: pad, venue_id: missing, body }, { reason: 'not_found' }],
      [{ product_id: missing, venue_id: venue.id, body }, { reason: 'not_found' }],
    ] as const)
      expect(await app.as.member.refused('draft.check', input), JSON.stringify(input)).toMatchObject(refusal);
  });
});

const eventsOf = async (id: string) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);
const versionsOf = async (draft_id: string) => (await app.as.viewer.ok('draft.get', { draft_id })).versions;
/** A place that takes a drafted text, by hand unless the test says otherwise. */
const place = async (values: object = {}) =>
  (await buildVenue(app.build, { text_tier: 'draft_ok', verify_state: 'verified', ...values })).id;
const taskOf = async (values: object = {}) =>
  buildTask(app.build, {
    org_id,
    product_id: pad,
    kind: 'communities.community_post',
    state: 'preparing',
    venue_id: await place(),
    route: 'api',
    ...values,
  });
const supervisor = (productId = pad) => app.platformAgent('supervisor', { productId });
/** What the job of the checks does at its end: the draft takes its state, and its task goes on with it. */
const settled = (
  { id, version_id }: { readonly id: string; readonly version_id: string | null },
  to: 'ready' | 'flagged',
  check_state = to === 'ready' ? 'passed' : 'flagged',
) =>
  asJob(app, 'send.labels', async (call, machines) => {
    await call.trx
      .updateTable('draft_versions')
      .set({ check_state })
      .where('id', '=', version_id ?? '')
      .execute();
    await machines.transition(call, { table: 'drafts', id, to });
    await offerByHand(actOf(call), id);
  });
const text = { title: 'A small release', body: 'We made the export faster. I make this tool.' };

describe('draft.save, the first version', () => {
  test('of a person has them as its author, and its checks are queued', async () => {
    const venue_id = await place({ post_route: 'api' });
    const saved = await app.as.member.ok('draft.save', {
      product_id: pad,
      venue_id,
      ...text,
      language: 'en',
    });
    expect(saved).toMatchObject({
      product_id: pad,
      venue_id,
      state: 'drafting',
      title: text.title,
      language: 'en',
      route: 'api',
      kind: 'text',
      version: 1,
      check_state: 'checking',
      author: { id: people.lin.membershipId, name: 'Lin Wei' },
    });
    expect(saved.versions).toMatchObject([
      { version: 1, author_kind: 'person', body: text.body, facts_used: [], has_disclosure: null },
    ]);
    expect(saved.versions[0]?.checks).toHaveLength(8);
    expect(await eventsOf(saved.id)).toEqual(['draft.version_saved']);
    expect(app.fakes.jobs.of('draft.run_checks').map(({ payload }) => payload)).toContainEqual({
      org_id,
      draft_version_id: saved.version_id,
    });
  });

  test("shows the draft and its version, and keeps an agent's login beside its person", async () => {
    const answer = await app.agent.operate.call('draft.save', {
      product_id: pad,
      venue_id: await place(),
      ...text,
    });
    if (answer.status !== 'ok') throw new Error(JSON.stringify(answer));
    expect(answer.show).toMatchObject({
      result: { screen: 'Draft', params: { draft: answer.data.id, version: '1' } },
    });
    const [version] = answer.data.versions;
    expect(version).toMatchObject({ author_kind: 'person_agent' });
    expect((await app.find('draft_versions', version?.id ?? ''))?.author_via_login_id).not.toBeNull();
  });

  test('of a run names the agent, the run and the provider that wrote it, and what it rests on', async () => {
    const task = await taskOf({ language: 'de' });
    const fact = await buildFact(app.build, { org_id, product_id: pad, statement: 'It opens 2 GB.' });
    await buildProductProfile(app.build, {
      org_id,
      product_id: pad,
      questions: listed([{ id: 'q1', question: 'Is it free?', claim: 'It is free.' }]),
    });
    const run = await buildRun(app.build, { org_id, product_id: pad, agent_type: 'drafter' });
    const step = (values: object) =>
      buildRunStep(app.build, { org_id, run_id: run.id, state: 'done', ...values });
    await step({ seq: 1, task: 'drafter.write', provider: 'gemini' });
    await step({ seq: 2, task: 'other', provider: 'anthropic' });
    const saved = await supervisor().ok('draft.save', {
      product_id: pad,
      run_id: run.id,
      task_id: task.id,
      draft_id: null,
      kind: 'text',
      ...text,
      fields: {},
      facts_used: [fact.id, { claim: 'Files of 2 GB open.', fact_id: fact.id }],
      claims_left_out: [{ claim: 'It is free.', why: 'No fact says so.' }],
      has_disclosure: true,
      open_slots: [{ slot: 'link', after: 'faster.' }],
      note: 'Kept it short.',
    });
    expect(saved).toMatchObject({
      task_id: task.id,
      venue_id: task.venue_id,
      text_kind: 'community_post',
      language: 'de',
      route: 'api',
    });
    expect(saved.versions).toMatchObject([
      {
        author_kind: 'platform_agent',
        author_agent_type: 'drafter',
        author_provider: 'gemini',
        run_id: run.id,
        fields: null,
        facts_used: [
          { claim: 'It opens 2 GB.', fact_id: fact.id },
          { claim: 'Files of 2 GB open.', fact_id: fact.id },
        ],
        claims_left_out: [{ claim: 'It is free.', why: 'No fact says so.', question_id: 'q1' }],
        open_slots: [{ slot: 'link', after: 'faster.' }],
        has_disclosure: true,
        note: 'Kept it short.',
      },
    ]);
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'preparing' });
  });

  test('by hand and a brief give the task to the person once the checks are through', async () => {
    const hand = await taskOf({ route: 'by_hand' });
    const typed = await supervisor().ok('draft.save', { task_id: hand.id, ...text });
    const short = await taskOf({ venue_id: await place({ text_tier: 'brief_only' }) });
    const saved = await supervisor().ok('draft.save', {
      task_id: short.id,
      kind: 'brief',
      brief: { structure: ['Say what you made.'], timing: 'Before noon.' },
      facts_used: [],
    });
    expect(saved).toMatchObject({
      kind: 'brief',
      versions: [{ body: null, brief: { timing: 'Before noon.' } }],
    });
    const api = await taskOf();
    const sent = await supervisor().ok('draft.save', { task_id: api.id, ...text });
    // Nobody is asked while a check runs, or after a text failed for the first time.
    for (const { id } of [hand, short])
      expect(await app.find('tasks', id)).toMatchObject({ state: 'preparing' });
    await settled(typed, 'flagged');
    expect(await app.find('tasks', hand.id)).toMatchObject({ state: 'preparing' });

    await update('drafts', typed.id, { state: 'drafting' });
    for (const draft of [typed, saved, sent]) await settled(draft, 'ready');
    for (const { id } of [hand, short]) {
      expect(await app.find('tasks', id)).toMatchObject({
        state: 'needs_person',
        queue_group: 'post_by_hand',
      });
      expect(await eventsOf(id)).toEqual(['task.needs_person']);
    }
    expect(await app.find('tasks', api.id)).toMatchObject({ state: 'preparing' });
  });

  test('of a reply on the own repository tells the maintainer, who writes it over and then says yes', async () => {
    const venue_id = await place({ text_tier: 'assisted_draft', post_route: 'api', network: 'github' });
    const task = await taskOf({ kind: 'oss.issue_reply', venue_id });
    const draft = await supervisor().ok('draft.save', { task_id: task.id, ...text });
    expect(await eventsOf(task.id)).toEqual([]);
    await settled(draft, 'ready');
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'needs_person', queue_group: 'unblock' });
    expect(await eventsOf(task.id)).toEqual(['task.needs_person', 'issue_reply.prepared']);
    expect((await app.events()).findLast(({ name }) => name === 'issue_reply.prepared')).toMatchObject({
      record_kind: 'task',
      params: { draft_id: draft.id },
    });

    // The words of the maintainer need no second telling.
    const own = await app.as.member.ok('draft.save', { draft_id: draft.id, ...text, body: 'Set the flag.' });
    await settled(own, 'ready');
    expect(await eventsOf(task.id)).toEqual(['task.needs_person', 'issue_reply.prepared']);
  });

  test('after two rounds a text by hand waits for the person with its flags, until they accept them', async () => {
    const hand = await taskOf({ route: 'by_hand' });
    const { draft, version } = await flagged(flagOf('one', 'link_hosts'));
    await update('drafts', draft.id, {
      task_id: hand.id,
      route: 'by_hand',
      state: 'drafting',
      review_rounds: 2,
    });
    // A check that could not run is no round.
    await settled({ id: draft.id, version_id: version.id }, 'flagged', 'not_run');
    expect(await app.find('tasks', hand.id)).toMatchObject({ state: 'preparing' });
    await update('drafts', draft.id, { state: 'drafting' });
    await settled({ id: draft.id, version_id: version.id }, 'flagged');
    expect(await app.find('tasks', hand.id)).toMatchObject({
      state: 'needs_person',
      queue_group: 'unblock',
    });
    await app.as.member.ok('draft.check_override', accept(version.id));
    expect(await app.find('tasks', hand.id)).toMatchObject({
      state: 'needs_person',
      queue_group: 'post_by_hand',
    });
  });

  test('a flag that is accepted lets a text by hand go to the person', async () => {
    const hand = await taskOf({ route: 'by_hand' });
    const { draft, version } = await flagged(flagOf('one', 'link_hosts'));
    await update('drafts', draft.id, { task_id: hand.id, route: 'by_hand' });
    await app.as.member.ok('draft.check_override', accept(version.id));
    expect(await app.find('tasks', hand.id)).toMatchObject({
      state: 'needs_person',
      queue_group: 'post_by_hand',
    });
  });

  test('takes a brief of points alone, and no prose under any name', async () => {
    const venue_id = await place({ text_tier: 'brief_only' });
    const save = { product_id: pad, venue_id, kind: 'brief' as const };
    const whole = {
      structure: ['Say what you made.', 'Say who it is for.'],
      timing: 'Before noon.',
      do_not: ['No link in the title.'],
      gates: ['The release is out.'],
      why: 'The place asks for your own words.',
    };
    expect(await app.as.member.ok('draft.save', { ...save, brief: whole })).toMatchObject({
      versions: [{ brief: whole, knowledge_item_id: null }],
    });
    const knowledge = await buildKnowledgeItem(app.build, {});
    const withKnowledge = await app.as.member.ok('draft.save', {
      ...save,
      brief: { ...whole, knowledge_item_id: knowledge.id },
    });
    expect(withKnowledge.versions[0]?.knowledge_item_id).toBe(knowledge.id);
    expect(
      await app.as.member.refused('draft.save', {
        ...save,
        brief: { ...whole, knowledge_item_id: missing },
      }),
    ).toMatchObject({ reason: 'not_found' });
    const plan = await buildPlan(app.build, { org_id, product_id: pad });
    const item = await buildPlanItem(app.build, {
      org_id,
      product_id: pad,
      plan_id: plan.id,
      knowledge_item_ids: [knowledge.id],
    });
    const linkedTask = await buildTask(app.build, {
      org_id,
      product_id: pad,
      plan_item_id: item.id,
      venue_id,
      route: 'by_hand',
      text_tier: 'brief_only',
    });
    const inherited = await app.as.member.ok('draft.save', {
      ...save,
      task_id: linkedTask.id,
      brief: whole,
    });
    expect(inherited.versions[0]?.knowledge_item_id).toBe(knowledge.id);
    expect(
      await app.as.member.refused('draft.save', {
        ...save,
        brief: { knowledge_item_id: knowledge.id },
      }),
    ).toMatchObject({ reason: 'invalid' });
    for (const brief of [
      { ...whole, body: text.body },
      { text: text.body },
      { structure: ['I made this.\n\nIt opens big files, and here is how it began.'] },
      { structure: ['word '.repeat(200)] },
      { structure: [{ heading: 'Start', words: text.body }] },
      {},
    ])
      expect(
        await app.as.member.refused('draft.save', { ...save, brief }),
        JSON.stringify(brief),
      ).toMatchObject({ reason: 'invalid' });
  });

  test('refuses prose where the place is Brief only, whoever wrote it, and keeps none of it', async () => {
    const venue_id = await place({ text_tier: 'brief_only' });
    for (const caller of [app.as.member, supervisor()])
      expect(await caller.refused('draft.save', { product_id: pad, venue_id, ...text })).toMatchObject({
        reason: 'guardrail',
      });
    expect((await app.as.viewer.ok('draft.list', { venue_id })).items).toEqual([]);
  });

  test('refuses a place that is paused, a task that is closed, and a product that is archived', async () => {
    const paused = await place();
    await buildOrgVenueOverride(app.build, { org_id, venue_id: paused, paused_at: app.build.at() });
    expect(
      await app.as.member.refused('draft.save', { product_id: pad, venue_id: paused, ...text }),
    ).toMatchObject({ reason: 'switch', next: { operation: 'venue.override_set' } });
    for (const [state, operation] of [
      ['skipped', 'task.reopen'],
      ['done', 'task.create'],
      ['sending', 'task.get'],
    ] as const) {
      const task = await taskOf({ state });
      expect(await app.as.member.refused('draft.save', { task_id: task.id, ...text }), state).toMatchObject({
        reason: 'state',
        next: { operation },
      });
    }
    const archived = await buildProduct(app.build, { org_id, state: 'archived' });
    expect(
      await app.as.member.refused('draft.save', {
        product_id: archived.id,
        venue_id: await place(),
        ...text,
      }),
    ).toMatchObject({ reason: 'state' });
  });

  test('says what is missing, and what does not fit together', async () => {
    const venue_id = await place();
    const task = await taskOf();
    const brief = { structure: ['One.'] };
    for (const [input, field] of [
      [{ venue_id, ...text }, 'product_id'],
      [{ product_id: pad, ...text }, 'venue_id'],
      [{ product_id: pad, venue_id, title: 'Alone' }, 'body'],
      [{ product_id: pad, venue_id, body: '  ', fields: {} }, 'body'],
      [{ product_id: pad, venue_id, body: 'Words.', brief }, 'brief'],
      [{ product_id: pad, venue_id, kind: 'brief' as const }, 'brief'],
      [{ product_id: pad, venue_id, kind: 'text' as const, brief }, 'brief'],
      [{ task_id: task.id, product_id: other, ...text }, 'product_id'],
      [{ task_id: task.id, venue_id, ...text }, 'venue_id'],
      [{ product_id: pad, venue_id, ...text, run_id: missing }, 'run_id'],
      [{ product_id: pad, venue_id, ...text, mailbox_id: missing }, 'mailbox_id'],
      [
        { product_id: pad, venue_id, ...text, facts_used: [{ claim: 'They grew.', lead_fact_id: missing }] },
        'facts_used',
      ],
    ] as const)
      expect(await app.as.member.refused('draft.save', input), JSON.stringify(input)).toMatchObject({
        reason: 'invalid',
        field,
      });
  });

  test('finds every record that it names, in this product alone', async () => {
    const venue_id = await place();
    const fact = await buildFact(app.build, { org_id, product_id: other });
    const asset = await buildAsset(app.build, { org_id, product_id: other });
    const link = await buildLink(app.build, { org_id, product_id: other });
    const base = { product_id: pad, venue_id, ...text };
    for (const more of [
      { facts_used: [fact.id] },
      { asset_ids: [asset.id] },
      { link_id: link.id },
      { account_id: missing },
      { campaign_id: missing },
      { task_id: missing },
      { draft_id: missing },
      { venue_id: missing },
      { lead_id: missing },
      { mail_thread_id: missing },
      { change_set: [{ path: 'a.md', before: null, after: 'A', page_set_id: missing }] },
    ])
      expect(
        await app.as.member.refused('draft.save', { ...base, ...more }),
        JSON.stringify(more),
      ).toMatchObject({
        reason: 'not_found',
      });
    expect(await supervisor().refused('draft.save', { ...base, run_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    const empty = await buildAsset(app.build, { org_id, product_id: pad, state: 'missing' });
    expect(await app.as.member.refused('draft.save', { ...base, asset_ids: [empty.id] })).toMatchObject({
      reason: 'state',
    });
    const retired = await buildLink(app.build, { org_id, product_id: pad, retired_at: app.build.at() });
    expect(await app.as.member.refused('draft.save', { ...base, link_id: retired.id })).toMatchObject({
      reason: 'state',
    });
    expect(await supervisor().refused('draft.save', { ...base, product_id: other })).toMatchObject({
      reason: 'scope',
    });
  });

  test('takes the place from the store of its task, and ties a reply to its review', async () => {
    const venue_id = await place({ network: 'google_play', community: null });
    const review = await buildStoreReview(app.build, { org_id, product_id: pad, store: 'google_play' });
    const task = await taskOf({
      kind: 'stores.review_reply',
      venue_id: null,
      record_kind: 'store_review',
      record_id: review.id,
    });
    const saved = await supervisor().ok('draft.save', { task_id: task.id, body: 'Thank you. It is fixed.' });
    expect(saved).toMatchObject({ venue_id, text_kind: 'review_reply' });
    expect(await app.find('store_reviews', review.id)).toMatchObject({ draft_id: saved.id });
  });

  test('keeps the files of a pull request, for the one place that takes them', async () => {
    const venue_id = await place({ network: 'own_site', community: null, post_route: 'pull_request' });
    const task = await taskOf({ kind: 'search.page_new', venue_id: null, route: 'pull_request' });
    const change_set = [{ path: 'docs/export.md', before: null, after: '# Export', url: '/docs/export' }];
    const saved = await supervisor().ok('draft.save', { task_id: task.id, title: 'Add a page', change_set });
    expect(saved).toMatchObject({ venue_id, route: 'pull_request', versions: [{ change_set, body: null }] });
    await buildSitePage(app.build, { org_id, product_id: pad, repo_path: 'docs/kept.md', left_alone: true });
    const kept = [{ path: 'docs/kept.md', before: 'a', after: 'b' }];
    expect(await supervisor().refused('draft.save', { draft_id: saved.id, change_set: kept })).toMatchObject({
      reason: 'state',
      next: { operation: 'source.page_update' },
    });
  });
});

describe('draft.save, a mail', () => {
  let venue_id: string;
  let mailbox_id: string;
  const mailbox = async () => {
    const connection = await buildConnection(app.build, { org_id, provider: 'google_gmail' });
    return (
      await buildMailbox(app.build, {
        org_id,
        owner_member_id: people.dana.membershipId,
        connection_id: connection.id,
      })
    ).id;
  };
  beforeAll(async () => {
    await place({ network: 'email', community: null });
    venue_id = await place({ network: 'email', community: 'buyer' });
  });
  const mail = { kind: 'text' as const, text_kind: 'follow_up', body: 'Did the export work for you?' };

  test('needs a mailbox that writes', async () => {
    const lead = await buildLead(app.build, { org_id, product_id: pad });
    await buildLeadPerson(app.build, { org_id, lead_id: lead.id });
    expect(await app.as.member.refused('draft.save', { lead_id: lead.id, ...mail })).toMatchObject({
      reason: 'state',
      next: { operation: 'outreach.mailbox_list' },
    });
  });

  test('goes to the first person of the lead, from the only mailbox, by the rules for its kind', async () => {
    mailbox_id = await mailbox();
    const lead = await buildLead(app.build, { org_id, product_id: pad });
    await buildLeadPerson(app.build, { org_id, lead_id: lead.id });
    const first = await buildLeadPerson(app.build, { org_id, lead_id: lead.id, is_primary: true });
    const fact = await buildLeadFact(app.build, { org_id, lead_id: lead.id });
    const facts_used = [{ claim: 'You moved the archive.', lead_fact_id: fact.id }];
    const saved = await supervisor().ok('draft.save', {
      product_id: pad,
      lead_id: lead.id,
      ...mail,
      facts_used,
    });
    expect(saved).toMatchObject({
      venue_id,
      mailbox_id,
      account_id: null,
      lead_id: lead.id,
      lead_person_id: first.id,
      text_kind: 'follow_up',
      route: 'api',
      versions: [{ facts_used: [{ lead_fact_id: fact.id, fact_id: null }] }],
    });
    expect(
      await app.as.member.refused('draft.save', { lead_id: lead.id, ...mail, account_id: missing }),
    ).toMatchObject({ reason: 'invalid', field: 'account_id' });
    expect(
      await app.as.member.refused('draft.save', { draft_id: saved.id, body: 'x', account_id: missing }),
    ).toMatchObject({ reason: 'invalid', field: 'account_id' });
    expect(
      await app.as.member.ok('draft.save', { draft_id: saved.id, lead_id: lead.id, body: 'And now?' }),
    ).toMatchObject({ version: 2 });
    const nobody = await buildLead(app.build, { org_id, product_id: pad });
    const silent = await buildLeadPerson(app.build, {
      org_id,
      lead_id: nobody.id,
      email: null,
      email_source_url: null,
      email_read_at: null,
    });
    expect(await app.as.member.refused('draft.save', { lead_person_id: silent.id, ...mail })).toMatchObject({
      reason: 'invalid',
      field: 'lead_person_id',
    });
    expect(
      await app.as.member.refused('draft.save', { lead_id: nobody.id, lead_person_id: first.id, ...mail }),
    ).toMatchObject({ reason: 'invalid', field: 'lead_person_id' });
    const strange = await buildLeadFact(app.build, { org_id, lead_id: nobody.id });
    expect(
      await app.as.member.refused('draft.save', {
        lead_id: lead.id,
        ...mail,
        facts_used: [{ claim: 'x', lead_fact_id: strange.id }],
      }),
    ).toMatchObject({ reason: 'not_found' });
  });

  test('answers a thread from its own mailbox, and asks which one where there are more', async () => {
    const second = await mailbox();
    const lead = await buildLead(app.build, { org_id, product_id: pad });
    const person = await buildLeadPerson(app.build, { org_id, lead_id: lead.id, is_primary: true });
    expect(await app.as.member.refused('draft.save', { lead_id: lead.id, ...mail })).toMatchObject({
      reason: 'invalid',
      field: 'mailbox_id',
    });
    const thread = await buildMailThread(app.build, {
      org_id,
      mailbox_id: second,
      lead_id: lead.id,
      lead_person_id: person.id,
    });
    const answer = { mail_thread_id: thread.id, body: 'Yes, it does.' };
    expect(await app.as.member.ok('draft.save', answer)).toMatchObject({
      mail_thread_id: thread.id,
      mailbox_id: second,
      lead_person_id: person.id,
      text_kind: 'email_answer',
    });
    expect(await app.as.member.refused('draft.save', { ...answer, mailbox_id })).toMatchObject({
      reason: 'invalid',
      field: 'mailbox_id',
    });
    // It wrote to this person last.
    expect(await app.as.member.ok('draft.save', { lead_id: lead.id, ...mail })).toMatchObject({
      mailbox_id: second,
    });
  });
});

describe('draft.save, a later version', () => {
  test('goes back to its checks from each state in which its text is judged', async () => {
    for (const [state, more] of [
      ['flagged', {}],
      ['ready', {}],
      ['sent_back', {}],
      ['stale', { stale_reason: 'A fact was retired', stale_at: app.build.at() }],
    ] as const) {
      const { draft } = await buildDraft(app.build, { org_id, product_id: pad, venue_id: await place() });
      await update('drafts', draft.id, { state, ...more });
      const saved = await app.as.member.ok('draft.save', { draft_id: draft.id, body: 'My own words.' });
      expect(saved, state).toMatchObject({
        state: 'drafting',
        version: 2,
        stale_reason: null,
        title: 'A note',
      });
      expect(await eventsOf(draft.id)).toEqual(['draft.version_saved']);
    }
  });

  test('takes over what the call leaves out, and nothing of the note', async () => {
    const fact = await buildFact(app.build, { org_id, product_id: pad });
    const { id: draft_id } = await app.as.member.ok('draft.save', {
      product_id: pad,
      venue_id: await place(),
      ...text,
      fields: { tagline: 'Fast export' },
      language: 'en',
      note: 'First try.',
      facts_used: [fact.id],
      open_slots: [{ slot: 'link' }],
      has_disclosure: true,
    });
    await app.as.member.ok('draft.save', { draft_id, title: 'Another title', open_slots: [] });
    const [, second] = await versionsOf(draft_id);
    expect(second).toMatchObject({
      body: text.body,
      fields: { tagline: 'Fast export' },
      language: 'en',
      note: null,
      facts_used: [{ fact_id: fact.id }],
      open_slots: [],
      has_disclosure: null,
    });
    await app.as.member.ok('draft.save', { draft_id, fields: null, language: null });
    expect(await app.find('drafts', draft_id)).toMatchObject({
      title: 'Another title',
      fields: null,
      language: null,
    });
    expect(await eventsOf(draft_id)).toHaveLength(3);
    expect(await app.as.member.refused('draft.save', { draft_id, body: null })).toMatchObject({
      reason: 'invalid',
      field: 'body',
    });
  });

  test('leaves an open request bound to its version, and what it describes alone', async () => {
    const { draft, version } = await buildDraft(app.build, {
      org_id,
      product_id: pad,
      venue_id: await place(),
    });
    const request = await buildApproval(app.build, { org_id, product_id: pad, draft_version_id: version.id });
    for (const state of ['waiting_approval', 'approved']) {
      await update('drafts', draft.id, { state });
      const saved = await app.as.member.ok('draft.save', { draft_id: draft.id, body: `Words, ${state}.` });
      expect(saved, state).toMatchObject({ state, current_version: 1 });
      expect(await app.find('approvals', request.id)).toMatchObject({
        state: 'pending',
        draft_version_id: version.id,
      });
      expect(
        await app.as.member.refused('draft.save', { draft_id: draft.id, title: 'Another title' }),
      ).toMatchObject({ reason: 'state', next: { operation: 'approval.cancel' } });
      await app.as.member.ok('draft.save', { draft_id: draft.id, title: 'A note', body: 'The same title.' });
    }
    expect(await eventsOf(draft.id)).toEqual(Array(4).fill('draft.version_saved'));
  });

  test('is saved on the open draft of the task that is named', async () => {
    const task = await taskOf();
    const first = await app.as.member.ok('draft.save', { task_id: task.id, ...text });
    const second = await app.as.member.ok('draft.save', { task_id: task.id, body: 'Shorter.' });
    expect(second).toMatchObject({ id: first.id, version: 2 });
    await app.as.member.ok('draft.discard', { draft_id: first.id });
    const third = await app.as.member.ok('draft.save', { task_id: task.id, ...text });
    expect(third.id).not.toBe(first.id);
  });

  test('may change the account, to one of the same network', async () => {
    const venue_id = await place({ network: 'mastodon', community: null });
    const { draft } = await buildDraft(app.build, { org_id, product_id: pad, venue_id });
    const own = await buildAccount(app.build, { org_id, venue_id });
    const save = (account_id: string) => ({ draft_id: draft.id, body: 'Words.', account_id });
    expect(await app.as.member.ok('draft.save', save(own.id))).toMatchObject({ account_id: own.id });
    const elsewhere = await place({ network: 'bluesky', community: null });
    const foreign = await buildAccount(app.build, { org_id, venue_id: elsewhere });
    expect(await app.as.member.refused('draft.save', save(foreign.id))).toMatchObject({
      reason: 'invalid',
      field: 'account_id',
    });
    const paused = await buildAccount(app.build, { org_id, venue_id, paused_at: app.build.at() });
    expect(await app.as.member.refused('draft.save', save(paused.id))).toMatchObject({
      reason: 'switch',
      next: { operation: 'account.resume' },
    });
  });

  test('counts the rounds between the Reviewer and the Drafter, two at most', async () => {
    const { draft } = await buildDraft(app.build, { org_id, product_id: pad, venue_id: await place() });
    const again = async () => {
      await update('drafts', draft.id, { state: 'flagged' });
      await supervisor().ok('draft.save', { draft_id: draft.id, body: `Try ${app.build.next()}.` });
      return (await app.find('drafts', draft.id))?.review_rounds;
    };
    expect([await again(), await again(), await again()]).toEqual([1, 2, 2]);
    await update('drafts', draft.id, { state: 'flagged', review_rounds: 0 });
    await app.as.member.ok('draft.save', { draft_id: draft.id, body: 'Mine.' });
    expect((await app.find('drafts', draft.id))?.review_rounds).toBe(0);
  });

  test('refuses a draft that is over, of another product, or for something else', async () => {
    const { draft } = await buildDraft(app.build, { org_id, product_id: pad, venue_id: await place() });
    const save = (more: object) => ({ draft_id: draft.id, body: 'Words.', ...more });
    for (const [more, field] of [
      [{ product_id: other }, 'product_id'],
      [{ venue_id: await place() }, 'venue_id'],
      [{ task_id: (await taskOf()).id }, 'task_id'],
      [{ lead_id: missing }, 'lead_id'],
      [{ body: undefined, brief: { timing: 'Now.' } }, 'kind'],
    ] as const)
      expect(await app.as.member.refused('draft.save', save(more)), field).toMatchObject({
        reason: 'invalid',
        field,
      });
    expect(await supervisor(other).refused('draft.save', save({}))).toMatchObject({ reason: 'scope' });
    for (const set of [
      { state: 'sent', sent_at: app.build.at() },
      { state: 'discarded', sent_at: null, discarded_at: app.build.at() },
    ]) {
      await update('drafts', draft.id, set);
      expect(await app.as.member.refused('draft.save', save({}))).toMatchObject({ reason: 'state' });
    }
  });
});

describe('draft.recheck', () => {
  test('runs the checks of the newest version again', async () => {
    const { draft, version } = await buildDraft(app.build, {
      org_id,
      product_id: pad,
      venue_id: await place(),
    });
    await update('drafts', draft.id, {
      state: 'stale',
      stale_reason: 'The rules of the place changed',
      stale_at: app.build.at(),
    });
    expect(await app.as.member.ok('draft.recheck', { draft_id: draft.id })).toMatchObject({
      state: 'drafting',
      version: 1,
      check_state: 'checking',
      stale_reason: null,
    });
    const queued = () =>
      app.fakes.jobs.of('draft.run_checks').filter(({ payload }) => payload.draft_version_id === version.id)
        .length;
    expect(queued()).toBe(1);
    // While they run, there is nothing to start.
    await app.as.member.ok('draft.recheck', { draft_id: draft.id });
    expect(queued()).toBe(1);
    expect(await eventsOf(draft.id)).toEqual(['draft.version_saved']);
  });

  test('refuses while a request holds the text, and once it is over', async () => {
    const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad });
    await buildApproval(app.build, { org_id, product_id: pad, draft_version_id: version.id });
    for (const [set, operation] of [
      [{ state: 'waiting_approval' }, 'approval.cancel'],
      [{ state: 'approved' }, 'approval.cancel'],
      [{ state: 'sent', sent_at: app.build.at() }, 'draft.get'],
    ] as const) {
      await update('drafts', draft.id, set);
      expect(await app.as.member.refused('draft.recheck', { draft_id: draft.id })).toMatchObject({
        reason: 'state',
        next: { operation },
      });
    }
  });

  test('checks a newer version than the one that waits, and leaves the request alone', async () => {
    const { draft, version } = await buildDraft(app.build, {
      org_id,
      product_id: pad,
      venue_id: await place(),
    });
    const request = await buildApproval(app.build, { org_id, product_id: pad, draft_version_id: version.id });
    await update('drafts', draft.id, { state: 'waiting_approval' });
    const newer = await secondVersion(draft.id, { check_state: 'flagged' });
    expect(await app.as.member.ok('draft.recheck', { draft_id: draft.id })).toMatchObject({
      state: 'waiting_approval',
      waiting_approval_id: request.id,
      version: 2,
      check_state: 'checking',
    });
    const queued = () =>
      app.fakes.jobs
        .of('draft.run_checks')
        .map(({ payload }) => payload.draft_version_id)
        .filter((id) => id === newer.id || id === version.id);
    expect(queued()).toEqual([newer.id]);
    expect(await app.find('approvals', request.id)).toMatchObject({ state: 'pending' });
    await app.as.member.ok('draft.recheck', { draft_id: draft.id });
    expect(queued()).toEqual([newer.id]);
  });
});

const flagOf = (id: string, flag: string, more: object = {}) => ({
  id,
  flag,
  words: 'https://a.example',
  text: 'It goes to a host that is not yours.',
  rule: { id: flag, version: '1' },
  level: 'fail',
  can_override: true,
  ...more,
});
/** A flagged draft whose check `mechanical` found these. */
const flagged = async (...flags: object[]) => {
  const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad });
  await update('drafts', draft.id, { state: 'flagged' });
  await update('draft_versions', version.id, { check_state: 'flagged' });
  await setCheck(version.id, 'mechanical', { result: 'fail', flags: listed(flags), ran_at: app.build.at() });
  return { draft, version };
};
const accept = (draft_version_id: string, flag_id = 'one') => ({
  draft_version_id,
  check: 'mechanical' as const,
  flag_id,
  reason: 'It is our own partner page.',
});

describe('draft.check_override', () => {
  test('says what it would do, and with the last flag the draft is ready', async () => {
    const { draft, version } = await flagged(flagOf('one', 'link_hosts'), flagOf('two', 'link_hosts'));
    const asked = await app.as.member.call('draft.check_override', accept(version.id));
    expect(asked).toMatchObject({ status: 'needs_confirm' });
    if (asked.status !== 'needs_confirm') return;
    expect(asked.would.what).toContain('Its other flags stay.');
    expect(asked.would.what).toContain("it waits for a person's yes");

    const once = await app.as.member.ok('draft.check_override', accept(version.id));
    expect(once.state).toBe('flagged');
    expect(once.versions[0]?.checks.find(({ key }) => key === 'mechanical')).toMatchObject({
      state: 'fail',
      problems: [
        { id: 'one', accepted: { by: { name: 'Lin Wei' }, reason: 'It is our own partner page.' } },
        { id: 'two', accepted: null },
      ],
    });
    expect(await app.as.member.ok('draft.check_override', accept(version.id, 'two'))).toMatchObject({
      state: 'ready',
      check_state: 'passed',
    });
    expect(await eventsOf(draft.id)).toEqual(['draft.ready']);
    expect((await app.audit('draft.check_override')).at(-1)).toMatchObject({
      reason: 'It is our own partner page.',
      details: { check: 'mechanical', flag_id: 'two', draft_ready: true },
    });
  });

  test('refuses the same before and after the confirmation', async () => {
    const { draft, version } = await flagged(flagOf('one', 'link_hosts'), flagOf('hard', 'invented_proof'));
    const both = async (input: ReturnType<typeof accept>) => {
      const asked = await app.as.member.call('draft.check_override', input);
      const refusal = await app.as.member.refused('draft.check_override', input);
      expect(asked).toMatchObject({ status: 'refused', refusal });
      return refusal;
    };
    expect(await both(accept(version.id, 'none'))).toMatchObject({ reason: 'not_found' });
    expect(await both(accept(version.id, 'hard'))).toMatchObject({
      reason: 'guardrail',
      next: { operation: 'draft.save' },
    });
    await app.as.member.ok('draft.check_override', accept(version.id));
    expect(await both(accept(version.id))).toMatchObject({ reason: 'guardrail' });
    await setCheck(version.id, 'mechanical', { result: 'pending' });
    expect(await both(accept(version.id))).toMatchObject({ reason: 'guardrail' });
    await secondVersion(draft.id);
    expect(await both(accept(version.id))).toMatchObject({ reason: 'state' });
    await update('drafts', draft.id, { state: 'discarded', discarded_at: app.build.at() });
    expect(await both(accept(version.id))).toMatchObject({ reason: 'state' });
    expect(await both(accept(missing))).toMatchObject({ reason: 'not_found' });
  });
});

describe('draft.discard', () => {
  test('withdraws the open request, and says who dropped it', async () => {
    const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad });
    await update('drafts', draft.id, { state: 'waiting_approval' });
    const request = await buildApproval(app.build, { org_id, product_id: pad, draft_version_id: version.id });
    expect(await app.as.member.ok('draft.discard', { draft_id: draft.id })).toMatchObject({
      state: 'discarded',
      discarded: { by: { name: 'Lin Wei' }, at: app.build.at().toISOString() },
      waiting_approval_id: null,
      requests: [{ id: request.id, state: 'cancelled' }],
    });
    expect(await eventsOf(draft.id)).toEqual(['draft.discarded']);
    expect(await eventsOf(request.id)).toEqual(['approval.cancelled']);
  });

  test('has the texts that were near to it checked again', async () => {
    const { draft } = await buildDraft(app.build, { org_id, product_id: pad });
    const near = await buildDraft(app.build, { org_id, product_id: pad });
    await update('drafts', near.draft.id, { state: 'flagged' });
    await setCheck(near.version.id, 'near_duplicate', {
      result: 'fail',
      evidence: json({ close: [{ kind: 'draft', id: draft.id }] }),
      ran_at: app.build.at(),
    });
    await app.as.member.ok('draft.discard', { draft_id: draft.id });
    expect(app.fakes.jobs.of('draft.run_checks').map(({ payload }) => payload.draft_version_id)).toContain(
      near.version.id,
    );
  });

  test('refuses what went out, what is leaving, and what was dropped already', async () => {
    const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad });
    const refused = () => app.as.member.refused('draft.discard', { draft_id: draft.id });
    const request = await buildApproval(app.build, {
      org_id,
      product_id: pad,
      draft_version_id: version.id,
      state: 'approved',
      ...decidedBy(people.lin.membershipId),
      leaves_at: app.build.at(),
      use_by: app.build.at(day),
    });
    await update('drafts', draft.id, { state: 'approved' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('approvals')
        .set({ sending_since: app.build.at() })
        .where('id', '=', request.id)
        .execute(),
    );
    expect(await refused()).toMatchObject({ reason: 'state', next: { operation: 'approval.get' } });
    await update('drafts', draft.id, { state: 'sent', sent_at: app.build.at() });
    expect(await refused()).toMatchObject({ reason: 'state' });
    await update('drafts', draft.id, { state: 'discarded', sent_at: null, discarded_at: app.build.at() });
    expect(await refused()).toMatchObject({ reason: 'state' });
  });
});

conforms('main', 'draft', () => app, {
  'draft.list': () => ({}),
  'draft.get': async (app) => ({
    draft_id: (await buildDraft(app.build, { org_id, product_id: pad })).draft.id,
  }),
  'draft.summary': () => ({}),
  'draft.check': async (app) => ({
    draft_id: (await buildDraft(app.build, { org_id, product_id: pad })).draft.id,
    body: 'Some words of my own.',
  }),
  'draft.save': async () => ({ product_id: pad, venue_id: await place(), ...text }),
  'draft.recheck': async (app) => ({
    draft_id: (await buildDraft(app.build, { org_id, product_id: pad })).draft.id,
  }),
  'draft.check_override': async () => accept((await flagged(flagOf('one', 'link_hosts'))).version.id),
  'draft.discard': async (app) => ({
    draft_id: (await buildDraft(app.build, { org_id, product_id: pad })).draft.id,
  }),
});

describe('the cost of a version', () => {
  test('is that of the run that wrote it, and a person has none', async () => {
    const product_id = (await buildProduct(app.build, { org_id })).id;
    const { draft, version } = await buildDraft(app.build, { org_id, product_id });
    const run = await buildRun(app.build, { org_id, product_id, agent_type: 'drafter', spent_micros: 4_100 });
    await update('draft_versions', version.id, { run_id: run.id });
    await secondVersion(draft.id);
    const { versions } = await app.as.viewer.ok('draft.get', { draft_id: draft.id });
    expect(versions.map(({ cost_micros }) => cost_micros)).toEqual([4_100, null]);
  });
});
