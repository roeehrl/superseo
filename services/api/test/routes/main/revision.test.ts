import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildAgent, buildChatThread, buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildInsight, buildReading, buildRevision } from '@superseo/testing/builders/measurement';
import { buildCampaign, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience, buildFact, buildProduct } from '@superseo/testing/builders/product';
import { buildOrgVenueOverride, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
const day = 86_400_000;
const refusedAs = (state: string, operation?: string) => ({
  reason: 'state',
  next: {
    text: expect.stringContaining(`It is ${state}. `),
    ...(operation === undefined ? {} : { operation }),
  },
});
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const line = (more: Record<string, unknown> = {}) => ({ what: 'The brief', from: 'Old', to: 'New', ...more });
const diffOf = (parts: Record<string, unknown[]> = { changed: [line()] }) => ({
  added: [],
  removed: [],
  changed: [],
  ...parts,
});
const whole = (parts: Record<string, object[]>) => {
  const empty = {
    from: null,
    to: null,
    part: 'setting',
    venue_id: null,
    task_id: null,
    fact_ids: [],
    route: null,
    text_tier: null,
    due_date: null,
    minutes: null,
  };
  const all = Object.entries(parts).map(([part, lines]) => [
    part,
    lines.map((one) => ({ ...empty, ...one })),
  ]);
  return json(diffOf(Object.fromEntries(all))) as never;
};
/** An active campaign, with an insight about its product. */
async function world(values: Record<string, unknown> = {}) {
  const { id: product_id, key } = await buildProduct(app.build, { org_id, state: 'planned' });
  const make = async (more: Record<string, unknown> = {}) => {
    const audience = await buildAudience(app.build, { org_id, product_id, state: 'confirmed' });
    return buildCampaign(app.build, {
      org_id,
      product_id,
      audience_id: audience.id,
      state: 'active',
      ...more,
    });
  };
  const campaign = await make(values);
  const insight = await buildInsight(app.build, { org_id, product_id });
  const of = { org_id, product_id, campaign_id: campaign.id, insight_ids: [insight.id] };
  const revision = async (more: Record<string, unknown> = {}) => {
    await app.clock.advance(1000);
    return buildRevision(app.build, { ...of, diff: whole({ changed: [line()] }), ...more });
  };
  const input = (more: Record<string, unknown> = {}) =>
    ({
      campaign_id: campaign.id,
      subject: 'The brief',
      insight_ids: [insight.id],
      reasoning: 'People ask for prices',
      diff: diffOf(),
      expected_effect: 'More answers',
      risk: 'Fewer words on features',
      ...more,
    }) as never;
  return { product_id, key, campaign, insight, revision, input, make };
}

conforms('main', 'revision', () => app, {
  'revision.list': async () => ({ product_id: (await (await world()).revision()).product_id }),
  'revision.get': async () => ({ revision_id: (await (await world()).revision()).id }),
  'revision.propose': async () => (await world()).input(),
  'revision.accept': async () => ({ revision_id: (await (await world()).revision()).id }),
  'revision.reject': async () => ({
    revision_id: (await (await world()).revision()).id,
    reason: 'The numbers are too small',
  }),
  'revision.discuss': async () => {
    const { product_id, revision } = await world();
    await buildAgent(app.build, { org_id, product_id });
    return { revision_id: (await revision()).id };
  },
});
const eventsOf = async (id: string) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);

describe('revision.list', () => {
  test('filters, in pages, the newest first', async () => {
    const { product_id, campaign, insight, revision, make } = await world();
    const reading = await buildReading(app.build, { org_id, product_id });
    const first = await revision({
      reading_id: reading.id,
      state: 'rejected',
      decided_by: people.lin.membershipId,
    });
    const other = await make();
    const second = await buildInsight(app.build, { org_id, product_id });
    const last = await revision({ campaign_id: other.id, insight_ids: [second.id] });
    const page = await app.as.viewer.ok('revision.list', { product_id, limit: 1 });
    expect(page.items).toMatchObject([
      {
        id: last.id,
        campaign: { id: other.id, state: 'active' },
        default_action: 'accept',
        changes: { added: 0, removed: 0, changed: 1 },
        proposed: { by: null, is_persons: false },
      },
    ]);
    const rest = await app.as.viewer.ok('revision.list', { product_id, cursor: page.next_cursor ?? '' });
    expect(rest).toMatchObject({
      items: [
        {
          id: first.id,
          state: 'rejected',
          decided: { by: { name: 'Lin Wei' } },
          rejected_reason: 'Not for us',
          answer_by: null,
        },
      ],
      next_cursor: null,
    });
    const ids = async (input: object) =>
      (await app.as.viewer.ok('revision.list', input as never)).items.map(({ id }) => id);
    expect(await ids({ campaign_id: campaign.id })).toEqual([first.id]);
    expect(await ids({ reading_id: reading.id })).toEqual([first.id]);
    expect(await ids({ insight_id: second.id })).toEqual([last.id]);
    expect(await ids({ insight_id: insight.id })).toEqual([first.id]);
    expect(await ids({ product_id, states: ['proposed'] })).toEqual([last.id]);
    await (await world()).revision();
    const agent = app.platformAgent('supervisor', { productId: product_id });
    const seen = await agent.ok('revision.list', { limit: 200 });
    expect(new Set(seen.items.map((one) => one.product_id))).toEqual(new Set([product_id]));
  });

  test('says why one waits for a person', async () => {
    const { product_id, revision, make } = await world();
    const disputed = await buildInsight(app.build, { org_id, product_id, state: 'disputed' });
    const because = async (more: Record<string, unknown>) => {
      const { id } = await revision({ campaign_id: (await make()).id, default_action: 'wait', ...more });
      return (await app.as.viewer.ok('revision.get', { revision_id: id })).waits_because;
    };
    expect(await because({ discards_campaign: true })).toEqual(['discards_campaign']);
    expect(await because({ origin: 'person' })).toEqual(['not_ours']);
    expect(await because({ insight_ids: [disputed.id] })).toEqual(['insight_disputed']);
    expect(await because({ state: 'in_discussion' })).toEqual(['in_discussion']);
    expect(await because({})).toEqual(['answered']);
  });
});

describe('revision.get', () => {
  test('shows the diff, the insights, and what changes in the queue', async () => {
    const { key, product_id, campaign, insight, revision } = await world();
    const venue = await buildVenue(app.build, {});
    const task = (more: Record<string, unknown>) =>
      buildTask(app.build, { org_id, product_id, campaign_id: campaign.id, ...more });
    const drop = await task({ minutes: 30, title: 'The old post' });
    const move = await task({ minutes: 10, due_date: '2027-01-20' });
    const reading = await buildReading(app.build, { org_id, product_id });
    const row = await revision({
      reading_id: reading.id,
      diff: whole({
        added: [
          {
            what: 'A weekly answer',
            to: 'Each Monday',
            part: 'task',
            venue_id: venue.id,
            route: 'by_hand',
            due_date: '2027-02-01',
            minutes: 15,
          },
          line(),
        ],
        removed: [{ what: 'The post', from: 'Weekly', part: 'task', task_id: drop.id }],
        changed: [{ what: 'The date', part: 'task', task_id: move.id, due_date: '2027-02-10', minutes: 20 }],
      }),
    });
    const made = await task({ record_kind: 'revision', record_id: row.id });
    const thread = await buildChatThread(app.build, {
      org_id,
      owner_identity_id: people.lin.identityId,
      anchor_kind: 'revision',
      anchor_id: row.id,
      is_shared: true,
    });
    expect(await app.as.viewer.call('revision.get', { revision_id: row.id })).toMatchObject({
      show: { result: { screen: 'Revision', params: { product: key, revision: row.id } } },
      data: {
        campaign: { id: campaign.id },
        insights: [{ id: insight.id, sentence: insight.sentence, confidence: 'fact' }],
        reading: { id: reading.id, block_start: reading.block_start },
        changes: { added: 2, removed: 1, changed: 1 },
        queue: {
          added: [
            {
              task_id: null,
              title: 'A weekly answer',
              venue: { id: venue.id },
              route: 'by_hand',
              due_date: '2027-02-01',
              minutes: 15,
            },
          ],
          removed: [{ task_id: drop.id, title: 'The old post', state: 'scheduled', minutes: 30 }],
          moved: [{ task_id: move.id, due_date: '2027-02-10', due_date_now: '2027-01-20', minutes: 20 }],
          made: [{ task_id: made.id }],
          minutes: 15 - 30 + 10,
        },
        thread_id: thread.id,
        replaced_by_id: null,
        undone: null,
      },
    });
    expect(await app.as.viewer.refused('revision.get', { revision_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    const agent = app.platformAgent('supervisor', { productId: (await world()).product_id });
    expect(await agent.refused('revision.get', { revision_id: row.id })).toMatchObject({ reason: 'scope' });
  });

  test('looks again at the place, the budget, the facts and the 28 days, until it is decided', async () => {
    const { product_id, revision, campaign } = await world();
    const venue = await buildVenue(app.build, {
      post_route: 'by_hand',
      text_tier: 'assisted_draft',
      verify_state: 'verified',
    });
    const fact = await buildFact(app.build, { org_id, product_id, state: 'proposed' });
    const row = await revision({
      subject: 'https://pad.example/pricing',
      diff: whole({
        added: [
          line({
            part: 'place',
            venue_id: venue.id,
            route: 'api',
            text_tier: 'draft_ok',
            fact_ids: [fact.id],
          }),
        ],
      }),
    });
    const get = () => app.as.viewer.ok('revision.get', { revision_id: row.id });
    const failing = async () =>
      Object.fromEntries(
        (await get()).checks.map(({ check, missing: lacks }) => [check, lacks.map(({ says }) => says)]),
      );
    expect(await failing()).toEqual({
      rulebook: [
        `${venue.name} takes no work by the route api.`,
        expect.stringContaining(`${venue.name} allows `),
      ],
      one_change: [],
      budget: [],
      fact_sheet: [expect.stringContaining(fact.statement)],
    });
    await buildOrgVenueOverride(app.build, {
      org_id,
      venue_id: venue.id,
      paused_at: app.build.at(),
      paused_by: people.lin.membershipId,
    });
    expect((await failing()).rulebook).toContain(`Your organization paused ${venue.name}.`);
    const audience = await buildAudience(app.build, { org_id, product_id });
    const second = await buildCampaign(app.build, {
      org_id,
      product_id,
      audience_id: audience.id,
      state: 'active',
    });
    const before = await revision({
      campaign_id: second.id,
      subject: 'https://pad.example/pricing',
      state: 'applied',
    });
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .insertInto('budgets')
        .values({
          org_id,
          subject: 'campaign',
          campaign_id: campaign.id,
          period: 'month',
          amount_micros: 0,
        })
        .execute(),
    );
    const { checks } = await get();
    expect(checks.find(({ check }) => check === 'one_change')).toMatchObject({
      passed: false,
      missing: [{ record: { kind: 'revision', id: before.id } }],
    });
    expect(checks.find(({ check }) => check === 'budget')).toMatchObject({ passed: false, looked_at: 1 });
    const decided = await revision({ state: 'accepted', subject: 'Something', defaulted_at: app.build.at() });
    expect(await app.as.viewer.ok('revision.get', { revision_id: decided.id })).toMatchObject({
      checks: [],
      decided: null,
      can_undo: true,
    });
  });
});

describe('revision.propose', () => {
  test("a person's own waits for a person, and its insights name it", async () => {
    const { input, insight, key, product_id } = await world();
    const answer = await app.as.member.call('revision.propose', input());
    expect(answer).toMatchObject({
      show: { result: { screen: 'Revision', params: { product: key } } },
      data: {
        state: 'proposed',
        origin: 'person',
        default_action: 'wait',
        waits_because: ['not_ours'],
        risk: 'Fewer words on features',
        diff: { changed: [{ what: 'The brief', from: 'Old', to: 'New', part: 'setting', fact_ids: [] }] },
        proposed: { by: { name: 'Lin Wei' }, is_persons: true },
      },
    });
    const { id } = (answer as { data: { id: string } }).data;
    expect(await app.find('insights', insight.id)).toMatchObject({ revision_id: id });
    expect((await app.events()).findLast(({ record_id }) => record_id === id)).toMatchObject({
      name: 'revision.proposed',
      product_id,
    });
    const agents = await world();
    expect(await app.agent.operate.ok('revision.propose', agents.input())).toMatchObject({
      origin: 'coding_agent',
      default_action: 'wait',
    });
  });

  test("the Analyst's is accepted by default, unless it ends the campaign or rests on a dispute", async () => {
    const { input, product_id, make } = await world();
    const run = await buildRun(app.build, { org_id, product_id, agent_type: 'analyst', state: 'running' });
    const reading = await buildReading(app.build, { org_id, product_id });
    const agent = app.platformAgent('supervisor', { productId: product_id });
    const propose = (more: Record<string, unknown> = {}) =>
      input({ product_id, run_id: run.id, reading_id: reading.id, ...more });
    expect(await agent.ok('revision.propose', propose())).toMatchObject({
      origin: 'platform',
      default_action: 'accept',
      waits_because: [],
      reading_id: reading.id,
      proposed: { by: { name: 'The analyst' }, run_id: run.id, is_persons: false },
    });
    expect(
      await agent.ok(
        'revision.propose',
        propose({ subject: 'The end', discards_campaign: true, diff: diffOf({}) }),
      ),
    ).toMatchObject({ default_action: 'wait', waits_because: ['discards_campaign'] });
    const disputed = await buildInsight(app.build, { org_id, product_id, state: 'disputed' });
    expect(
      await agent.ok('revision.propose', propose({ subject: 'Third', insight_ids: [disputed.id] })),
    ).toMatchObject({ default_action: 'wait', waits_because: ['insight_disputed'] });
    expect(await agent.refused('revision.propose', propose({ subject: 'Fourth' }))).toMatchObject({
      reason: 'limit',
    });
    // The one that takes the place of an older one is no fourth, and another campaign has its own three.
    await agent.ok('revision.propose', propose({ subject: 'third', insight_ids: [disputed.id] }));
    await agent.ok('revision.propose', propose({ subject: 'Fourth', campaign_id: (await make()).id }));
  });

  test('takes the place of an open one on the same subject', async () => {
    const { input, revision } = await world();
    const old = await revision({ subject: 'The brief' });
    const made = await app.as.member.ok('revision.propose', input({ subject: 'the  brief.' }));
    expect(made).toMatchObject({ replaces_id: old.id });
    expect(await app.as.viewer.ok('revision.get', { revision_id: old.id })).toMatchObject({
      state: 'expired',
      replaced_by_id: made.id,
      checks: [],
    });
    expect((await app.events()).findLast(({ record_id }) => record_id === old.id)?.name).toBe(
      'revision.expired',
    );
  });

  test('waits for a person who undid, discussed or rejected one on the same subject', async () => {
    const subject = 'The brief';
    const answers: Record<string, (one: Awaited<ReturnType<typeof world>>) => Promise<unknown>> = {
      async undone({ revision }) {
        const { id } = await revision({ subject });
        await app.clock.advance(25 * 3_600_000);
        await app.job('decision.default').ok('revision.accept', { id });
        await app.as.member.ok('decision.undo', { record_kind: 'revision', record_id: id });
      },
      async discussed({ product_id, revision }) {
        await buildAgent(app.build, { org_id, product_id });
        await app.as.member.ok('revision.discuss', { revision_id: (await revision({ subject })).id });
      },
      async rejected({ revision }) {
        await app.as.member.ok('revision.reject', {
          revision_id: (await revision({ subject })).id,
          reason: 'No',
        });
      },
    };
    for (const [answer, give] of Object.entries(answers)) {
      const one = await world();
      await give(one);
      const agent = app.platformAgent('supervisor', { productId: one.product_id });
      // Also the one after the next: a newer proposal is no answer of the person.
      for (const _again of [1, 2]) {
        await app.clock.advance(1000);
        expect(await agent.ok('revision.propose', one.input()), answer).toMatchObject({
          origin: 'platform',
          default_action: 'wait',
          waits_because: ['answered'],
        });
      }
      expect(await agent.ok('revision.propose', one.input({ subject: 'Another' })), answer).toMatchObject({
        default_action: 'accept',
      });
    }
  });

  test('changes one thing once in 28 days, and a page once whatever the campaign', async () => {
    const { input, revision, make } = await world();
    const other = await make();
    await revision({ subject: 'The brief', state: 'applied' });
    await revision({ subject: 'https://pad.example/pricing', state: 'accepted', campaign_id: other.id });
    const applied = refusedAs('accepted', 'revision.get');
    expect(await app.as.member.refused('revision.propose', input())).toMatchObject(applied);
    expect(
      await app.as.member.refused('revision.propose', input({ subject: 'https://pad.example/pricing' })),
    ).toMatchObject(applied);
    for (const subject of ['App Store listing, English', '/pricing', 'The README']) {
      await revision({ subject, state: 'applied', campaign_id: other.id });
      expect(await app.as.member.refused('revision.propose', input({ subject })), subject).toMatchObject(
        applied,
      );
    }
    // A setting is the campaign's own.
    await app.as.member.ok('revision.propose', input({ campaign_id: (await make()).id }));
    await revision({ subject: 'The goal', state: 'accepted', decided_at: app.build.at(-28 * day) });
    await app.as.member.ok('revision.propose', input({ subject: 'The goal' }));

    // A differently worded subject targeting the same URL or place in the diff is still blocked.
    await revision({
      subject: 'Update pricing copy',
      diff: json(
        diffOf({ changed: [line({ what: 'Edit headline on https://pad.example/plans' })] }),
      ) as never,
      state: 'accepted',
      campaign_id: other.id,
    });
    expect(
      await app.as.member.refused(
        'revision.propose',
        input({
          subject: 'Adjust plans CTA',
          diff: diffOf({ changed: [line({ what: 'Change button on https://pad.example/plans/' })] }),
        }),
      ),
    ).toMatchObject(applied);
    // Two changes on the same page/place in a single diff are refused.
    const venue = await buildVenue(app.build);
    expect(
      await app.as.member.refused(
        'revision.propose',
        input({
          subject: 'Double edit',
          diff: diffOf({
            changed: [
              line({ what: 'Edit one', part: 'place', venue_id: venue.id }),
              line({ what: 'Edit two', part: 'place', venue_id: venue.id }),
            ],
          }),
        }),
      ),
    ).toMatchObject({ reason: 'invalid', field: 'diff' });
  });

  test('refuses what it cannot rest on or change', async () => {
    const { input, product_id, make } = await world();
    const theirs = await world();
    const refused = (more: Record<string, unknown>) => app.as.member.refused('revision.propose', input(more));
    expect(await refused({ insight_ids: [] })).toMatchObject({ reason: 'invalid' });
    expect(await refused({ diff: diffOf({}) })).toMatchObject({ reason: 'invalid', field: 'diff' });
    expect(await refused({ run_id: missing })).toMatchObject({ field: 'run_id' });
    for (const state of ['superseded', 'dismissed']) {
      const past = await buildInsight(app.build, { org_id, product_id, state });
      expect(await refused({ insight_ids: [past.id] })).toMatchObject(refusedAs(state));
    }
    const task = await buildTask(app.build, { org_id, product_id });
    const fact = await buildFact(app.build, { org_id, product_id: theirs.product_id });
    const reading = await buildReading(app.build, { org_id, product_id: theirs.product_id });
    for (const more of [
      { insight_ids: [theirs.insight.id] },
      { product_id: theirs.product_id },
      { reading_id: reading.id },
      { diff: diffOf({ added: [line({ venue_id: missing })] }) },
      { diff: diffOf({ removed: [line({ task_id: task.id })] }) },
      { diff: diffOf({ added: [line({ fact_ids: [fact.id] })] }) },
    ]) {
      expect(await refused(more), JSON.stringify(more)).toMatchObject({ reason: 'not_found' });
    }
    for (const [state, operation] of [['proposed', 'campaign.save'], ['finished'], ['discarded']] as const) {
      const { id } = await make({ state });
      expect(await refused({ campaign_id: id })).toMatchObject(refusedAs(state, operation));
    }
    await app.as.member.ok('revision.propose', input({ campaign_id: (await make({ state: 'paused' })).id }));
    const agent = app.platformAgent('supervisor', { productId: product_id });
    expect(await agent.refused('revision.propose', theirs.input())).toMatchObject({ reason: 'scope' });
  });
});

describe('revision.accept', () => {
  test('is a yes, and its insights were acted on', async () => {
    const { insight, product_id, revision } = await world();
    const read = await buildInsight(app.build, { org_id, product_id, state: 'disputed' });
    const { id: revision_id } = await revision({ insight_ids: [insight.id, read.id] });
    expect(await app.as.member.ok('revision.accept', { revision_id })).toMatchObject({
      state: 'accepted',
      decided: { by: { name: 'Lin Wei' } },
    });
    expect(await app.find('insights', insight.id)).toMatchObject({ state: 'acted' });
    expect(await app.find('insights', read.id)).toMatchObject({ state: 'disputed' });
    expect(await eventsOf(revision_id)).toEqual(['revision.accepted']);
    expect(await app.as.member.refused('revision.accept', { revision_id })).toMatchObject(
      refusedAs('accepted', 'revision.propose'),
    );
  });

  test('is given by default by the job, which names it by its id, and not once it is discussed', async () => {
    const { revision, make } = await world();
    const { id } = await revision();
    const talked = await revision({
      campaign_id: (await make()).id,
      state: 'in_discussion',
      default_action: 'wait',
    });
    const job = app.job('decision.default');
    expect(await job.refused('revision.accept', { id })).toMatchObject(refusedAs('proposed'));
    await app.clock.advance(25 * 3_600_000);
    expect(await job.ok('revision.accept', { id })).toMatchObject({ state: 'accepted' });
    expect(await app.find('revisions', id)).toMatchObject({ decided_by: null });
    expect((await job.call('revision.accept', { id: talked.id })).status).toBe('refused');
    expect(await app.as.member.refused('revision.accept', {})).toMatchObject({ reason: 'invalid' });
    expect(await app.as.member.refused('revision.accept', { id, revision_id: id })).toMatchObject({
      reason: 'invalid',
    });
  });

  test('leaves the discard of a campaign to campaign.discard', async () => {
    const { revision } = await world();
    const { id: revision_id } = await revision({ discards_campaign: true, default_action: 'wait' });
    expect(await app.as.member.refused('revision.accept', { revision_id })).toMatchObject(
      refusedAs('proposed', 'campaign.discard'),
    );
  });

  test('is refused for a campaign that ended, a subject that is being judged, and an old one', async () => {
    const { revision, make } = await world();
    const ended = await revision({ campaign_id: (await make({ state: 'finished' })).id });
    expect(await app.as.member.refused('revision.accept', { revision_id: ended.id })).toMatchObject(
      refusedAs('finished', 'campaign.get'),
    );
    const first = await revision({ subject: 'The price page' });
    await app.as.member.ok('revision.accept', { revision_id: first.id });
    const until = new Date(app.clock.now().getTime() + 28 * day).toISOString();
    const second = await revision({ subject: 'The price page' });
    expect(await app.as.member.refused('revision.accept', { revision_id: second.id })).toMatchObject({
      reason: 'limit',
      next: {
        text: expect.stringContaining(first.id),
        retry_at: until,
      },
    });
    const { revision: another } = await world();
    const expired = await another({ state: 'expired' });
    expect(await app.as.member.refused('revision.accept', { revision_id: expired.id })).toMatchObject(
      refusedAs('expired', 'revision.propose'),
    );
    expect(await app.as.member.refused('revision.accept', { revision_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('revision.reject', () => {
  test('keeps the reason, and changes nothing else', async () => {
    const { insight, revision } = await world();
    const { id: revision_id } = await revision({ state: 'in_discussion', default_action: 'wait' });
    const input = { revision_id, reason: 'The numbers are too small' };
    expect(await app.as.member.ok('revision.reject', input)).toMatchObject({
      state: 'rejected',
      rejected_reason: 'The numbers are too small',
      decided: { by: { name: 'Lin Wei' } },
    });
    expect(await app.find('insights', insight.id)).toMatchObject({ state: 'new' });
    expect(await eventsOf(revision_id)).toEqual(['revision.rejected']);
    expect((await app.audit('revision.reject')).at(-1)).toMatchObject({ reason: input.reason });
    expect(await app.as.member.refused('revision.reject', input)).toMatchObject(refusedAs('rejected'));
    expect(await app.as.member.refused('revision.reject', { revision_id, reason: ' ' })).toMatchObject({
      reason: 'invalid',
    });
  });
});

describe('revision.discuss', () => {
  test('opens a chat of the person, once, and nothing is decided by default any more', async () => {
    const { product_id, revision } = await world();
    await buildAgent(app.build, { org_id, product_id });
    const { id: revision_id } = await revision();
    const first = await app.as.member.ok('revision.discuss', { revision_id });
    expect(first).toMatchObject({
      state: 'in_discussion',
      default_action: 'wait',
      thread_id: expect.any(String),
    });
    expect(await app.find('chat_threads', first.thread_id ?? '')).toMatchObject({
      anchor_kind: 'revision',
      anchor_id: revision_id,
    });
    expect(await app.as.member.ok('revision.discuss', { revision_id })).toMatchObject({
      thread_id: first.thread_id,
    });
    // A chat is its owner's, so another person gets one of their own.
    const others = await app.as.owner.ok('revision.discuss', { revision_id });
    expect(others.thread_id).not.toBe(first.thread_id);
    expect(others.thread_id).not.toBeNull();
    // A newer one that somebody shared is not the caller's.
    await app.clock.advance(1000);
    const shared = await buildChatThread(app.build, {
      org_id,
      product_id,
      owner_identity_id: people.dana.identityId,
      anchor_kind: 'revision',
      anchor_id: revision_id,
      is_shared: true,
    });
    // The page of the revision shows it, being the newest, and the answer to the caller does not.
    expect((await app.as.member.ok('revision.get', { revision_id })).thread_id).toBe(shared.id);
    expect(await app.as.member.ok('revision.discuss', { revision_id })).toMatchObject({
      thread_id: first.thread_id,
    });
    expect(await eventsOf(revision_id)).toContain('revision.discussed');
    await app.as.member.ok('revision.accept', { revision_id });
    expect(await app.as.member.refused('revision.discuss', { revision_id })).toMatchObject(
      refusedAs('accepted'),
    );
  });
});
