/** `lesson.grade`, `lesson.share` and what follows from the end of a run. Chapters 16 sections 7.3 and 9, 21. */
import { createHmac } from 'node:crypto';
import { codonic, people } from '@superseo/api/testing';
import { buildPlacement } from '@superseo/testing/builders/draft';
import {
  buildInstruction,
  buildInstructionVersion,
  buildKnowledgeItem,
  buildKnowledgeSupport,
  buildOrgLesson,
  buildRun,
} from '@superseo/testing/builders/knowledge_agents';
import { buildInsight, buildMechanismCheck, buildReading } from '@superseo/testing/builders/measurement';
import { buildLead } from '@superseo/testing/builders/outreach';
import { buildFact, buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { asJob } from '../src/api.ts';
import { createWorld, day, stored, type World } from './research/world.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const org_id = codonic.id;
let world: World;
beforeAll(async () => {
  world = await createWorld();
  const layer = await buildInstruction(world.app.build, { org_id, layer: 'organization' } as never);
  const version = await buildInstructionVersion(world.app.build, {
    instruction_id: layer.id,
    org_id,
    state: 'current',
  } as never);
  await world.rows(sql`update instructions set current_version_id = ${version.id} where id = ${layer.id}`);
});
afterAll(() => world.close());
const settings = (values: { lesson_review?: string; share_lessons?: boolean }) =>
  world.rows(sql`update org_settings set lesson_review = ${values.lesson_review ?? 'review'},
    share_lessons = ${values.share_lessons ?? true} where org_id = ${org_id}`);
beforeEach(async () => {
  await world.reset();
  await settings({});
  await world.rows(sql`delete from learning_proposals where org_id is null`);
});

const run = async (kind: 'lesson.grade' | 'lesson.share', org_lesson_id: string) => {
  await world.worker.add(kind, { org_id, org_lesson_id });
  return (await world.drive(world.worker.work())).filter((end) => end.kind === kind);
};
const lessonOf = (id: string) => world.app.find('org_lessons', id);
const change = (values: object = {}) =>
  stored({
    layer: 'organization',
    product_id: null,
    campaign_id: null,
    agent_type: null,
    do: 'add',
    item_id: null,
    text: 'Name one other option.',
    before: null,
    ...values,
  });

describe('lesson.grade', () => {
  const kind = 'lesson.grade';
  async function proposed(values: object = {}) {
    const { id: product_id } = await buildProduct(world.app.build, { org_id });
    const insight = await buildInsight(world.app.build, {
      org_id,
      product_id,
      confidence: 'measured',
      sentence: 'Answers with one other option were kept',
    });
    return buildOrgLesson(world.app.build, {
      org_id,
      statement: 'Answers that name one other option are kept',
      evidence: stored([{ kind: 'insight', id: insight.id }]),
      change: change(),
      ...values,
    });
  }
  const byDefault = { default_action: 'apply', rests_on_outside_text: false, expires_at: null };
  const grades = (supports: boolean) =>
    world.script('eval.grade', { output: { supports, reason: 'Three of three were kept.' } });

  test('keeps the answer on the lesson, which waits for a person in review', async () => {
    const lesson = await proposed(byDefault);
    grades(true);
    expect(await run(kind, lesson.id)).toMatchObject([{ outcome: 'done' }]);
    expect(await lessonOf(lesson.id)).toMatchObject({
      state: 'proposed',
      graded_at: world.app.clock.now(),
      grade_supports: true,
      grade_reason: 'Three of three were kept.',
    });
    expect(world.told('eval.grade')[0]).toContain('Answers with one other option were kept');
    // A second run finds the grade and asks nobody.
    await run(kind, lesson.id);
    expect(world.asked('eval.grade')).toHaveLength(1);
  });

  test('under auto one that is supported is applied through its operation', async () => {
    await settings({ lesson_review: 'auto' });
    const lesson = await proposed(byDefault);
    grades(true);
    await run(kind, lesson.id);
    expect(await lessonOf(lesson.id)).toMatchObject({ state: 'applied' });
    expect(await world.events(lesson.id)).toEqual([{ name: 'lesson.applied', org_id }]);
  });

  test('under auto a lesson proposed by a member waits for a person', async () => {
    await settings({ lesson_review: 'auto' });
    const lesson = await proposed({ ...byDefault, proposed_by: people.dana.membershipId });
    grades(true);
    await run(kind, lesson.id);
    expect(await lessonOf(lesson.id)).toMatchObject({ state: 'proposed', grade_supports: true });
  });

  test('one that is not supported, or rests on text from outside, waits also under auto', async () => {
    await settings({ lesson_review: 'auto' });
    const [weak, outside] = [
      await proposed(byDefault),
      await proposed({ ...byDefault, default_action: 'wait', rests_on_outside_text: true }),
    ];
    grades(false);
    await run(kind, weak.id);
    expect(await lessonOf(weak.id)).toMatchObject({ state: 'proposed', grade_supports: false });
    grades(true);
    await run(kind, outside.id);
    expect(await lessonOf(outside.id)).toMatchObject({ state: 'proposed', grade_supports: true });
  });

  test('without an answer it asks again, until the lesson is decided', async () => {
    const lesson = await proposed();
    world.fail('eval.grade', 'overloaded', { times: Number.POSITIVE_INFINITY });
    expect(await run(kind, lesson.id)).toMatchObject([{ outcome: 'waits' }]);
    expect(await lessonOf(lesson.id)).toMatchObject({ grade_supports: null, graded_at: null });
    await world.app.as.member.ok('lesson.reject', { id: lesson.id, reason: 'Not true for us' });
    await world.app.clock.advance(61 * 60_000);
    const asked = world.asked('eval.grade').length;
    const ends = await world.drive(world.worker.work());
    expect(ends.filter((end) => end.kind === kind)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked('eval.grade')).toHaveLength(asked);
  });

  test('begins with lesson.propose', async () => {
    const { id: product_id } = await buildProduct(world.app.build, { org_id });
    const insight = await buildInsight(world.app.build, { org_id, product_id, confidence: 'measured' });
    const { id } = await world.app.as.member.ok('lesson.propose', {
      product_id,
      statement: 'Short answers are kept',
      insight_ids: [insight.id],
      evidence: [],
      change: 'Answer in few words.',
    });
    await world.handOver(kind);
    grades(true);
    await world.drive(world.worker.work());
    expect(await lessonOf(id)).toMatchObject({ grade_supports: true, state: 'proposed' });
  });
});

describe('lesson.share', () => {
  const kind = 'lesson.share';
  const claim = 'Answers in communities that name one other option stay up.';
  async function held(values: object = {}) {
    const { id: product_id } = await buildProduct(world.app.build, {
      org_id,
      type: 'store_app',
      name: 'Quillfox',
    });
    const venue = await buildVenue(world.app.build, { network: 'reddit', community: `quill${product_id}` });
    const placement = await buildPlacement(world.app.build, { org_id, product_id, venue_id: venue.id });
    const check = await buildMechanismCheck(world.app.build, {
      org_id,
      product_id,
      placement_id: placement.id,
      check_key: 'community.kept',
      result: 'fired',
    });
    const reading = await buildReading(world.app.build, { org_id, product_id, state: 'read' });
    const insight = await buildInsight(world.app.build, {
      org_id,
      product_id,
      confidence: 'measured',
      surface: 'communities',
      reading_id: reading.id,
    });
    const item = await buildKnowledgeItem(world.app.build, { state: 'live' });
    const lesson = await buildOrgLesson(world.app.build, {
      org_id,
      product_id,
      state: 'applied',
      statement: 'Quillfox answers at r/quill are kept',
      evidence: stored([
        { kind: 'check', id: check.id },
        { kind: 'insight', id: insight.id },
      ]),
      change: change({ layer: 'product', product_id }),
      knowledge_item_id: item.id,
      prediction_held: true,
      prediction_checked_at: world.app.clock.now(),
      ...values,
    });
    return { lesson, item, product_id, placement, insight };
  }
  const answers = (sentence: string | null, choice = 'no', confidence = 0.95) => {
    world.script('orchestrator.generalize', { output: { claim: sentence } });
    world.script('decide.judge', { output: { choice, reason: 'It fits thousands.', confidence } });
  };
  const platform = () =>
    world.rows(
      sql<{
        id: string;
        kind: string;
        state: string;
        origin: string;
        origin_run_id: string | null;
        shared_ref: string;
        diff: { record: Record<string, unknown> };
        evidence: unknown[];
      }>`select * from learning_proposals where org_id is null order by created_at`,
    );
  const support = (id: string) =>
    world.rows(sql<{ org_hash: Buffer; direction: string }>`
      select org_hash, direction from knowledge_support where item_id = ${id}`);
  const stays = async (id: string) => {
    expect(await lessonOf(id)).toMatchObject({ state: 'applied', shared_at: null, shared_payload: null });
    expect(await platform()).toEqual([]);
  };

  test('leaves as the closed record with one checked sentence, and names nobody', async () => {
    const { lesson, item, product_id } = await held();
    answers(claim);
    expect(await run(kind, lesson.id)).toMatchObject([{ outcome: 'done' }]);
    const left = await lessonOf(lesson.id);
    expect(left).toMatchObject({
      state: 'waiting_review',
      shared_at: world.app.clock.now(),
      shared_payload: { claim, place: 'reddit', mechanism: 'community.kept', held_for: 'two' },
    });
    expect(await world.events(lesson.id)).toEqual([{ name: 'lesson.shared', org_id }]);
    const [row, ...more] = await platform();
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      kind: 'lesson_record',
      state: 'proposed',
      origin: 'lesson',
      origin_run_id: null,
      shared_ref: left?.shared_ref,
      evidence: [],
      diff: {
        changes: [],
        record: {
          claim,
          surface: 'communities',
          product_type: 'store_app',
          place: 'reddit',
          mechanism: 'community.kept',
          direction: 'helped',
          evidence_class: 'measured',
          size: 'under_10',
          held_for: 'two_readings',
          relates_to: item.id,
        },
      },
    });
    expect(await world.events(row?.id ?? '')).toEqual([{ name: 'proposal.proposed', org_id: null }]);
    for (const word of [org_id, codonic.name, 'Quillfox', product_id, lesson.id]) {
      expect(JSON.stringify(row)).not.toContain(word);
    }
    const [counted] = await support(item.id);
    expect(counted?.direction).toBe('supports');
    expect(counted?.org_hash.toString('hex')).not.toContain(org_id.replaceAll('-', ''));
    // A second run finds it gone out.
    await run(kind, lesson.id);
    expect(await platform()).toHaveLength(1);
    expect(await support(item.id)).toHaveLength(1);
    expect(world.asked('orchestrator.generalize')).toHaveLength(1);
    // The organization sees word for word what left.
    const shown = await world.app.as.viewer.ok('lesson.shared_get', { lesson_id: lesson.id });
    expect(shown).toMatchObject({ status: 'left', is_exact: true, record: { claim } });
  });

  test('a try that ended between the two halves hands in the record that left', async () => {
    const { lesson } = await held();
    answers(claim);
    await run(kind, lesson.id);
    await world.rows(sql`delete from learning_proposals where org_id is null`);
    await run(kind, lesson.id);
    expect(await platform()).toMatchObject([
      { shared_ref: (await lessonOf(lesson.id))?.shared_ref, diff: { record: { claim } } },
    ]);
    expect(world.asked('orchestrator.generalize')).toHaveLength(1);
  });

  test.each([
    ['a product', 'Quillfox answers stay up.'],
    ['a number', 'Answers stay up in 9 of 10 cases.'],
    ['an address', 'Answers that link to example.com stay up.'],
    ['a quote', 'Answers that say "try another" stay up.'],
    ['a member', `Answers by ${people.lin.name} stay up.`],
    ['a lead', 'Answers to Brightmoor Tiles stay up.'],
    ['a fact', 'It works because plans are checked against the printed scale of the drawing.'],
  ])('a sentence with %s does not leave', async (_, sentence) => {
    const { lesson, product_id } = await held();
    await buildLead(world.app.build, { org_id, product_id, name: 'Brightmoor Tiles' });
    await buildFact(world.app.build, {
      org_id,
      product_id,
      state: 'confirmed',
      statement: 'Plans are checked against the printed scale of the drawing',
    });
    answers(sentence);
    expect(await run(kind, lesson.id)).toMatchObject([{ outcome: 'done' }]);
    await stays(lesson.id);
    expect(world.asked('orchestrator.generalize')).toHaveLength(2);
    expect(world.asked('decide.judge')).toEqual([]);
  });

  let places = 0;
  test.each([
    ['the owner of the repository', 'Pull requests of zorblatt-labs with a test are merged.', false],
    ['the name of the repository', 'Pull requests to quillbits with a test are merged.', false],
    ['the public network alone', 'Pull requests on GitHub with a test are merged.', true],
    ['a community of the organization', 'Answers in the Harbour Makers forum stay up.', false],
    ['a community as the network writes it', 'Answers in r/somewhere stay up.', false],
    ['an account', 'Answers by @somebody stay up.', false],
    ['a channel', 'Answers in #general stay up.', false],
  ])('%s: whether the sentence leaves', async (_, sentence, leaves) => {
    places += 1;
    const community = `Harbour Makers ${places}`;
    const { lesson, product_id } = await held();
    await buildProductSource(world.app.build, {
      org_id,
      product_id,
      kind: 'repository',
      url: 'https://github.com/zorblatt-labs/quillbits',
    });
    const venue = await buildVenue(world.app.build, { network: 'forum', community });
    await buildPlacement(world.app.build, { org_id, product_id, venue_id: venue.id });
    answers(sentence.replace('Harbour Makers', community));
    await run(kind, lesson.id);
    if (leaves) expect(await lessonOf(lesson.id)).toMatchObject({ state: 'waiting_review' });
    else await stays(lesson.id);
  });

  test('a record that did not reach the platform before sharing was turned off is taken back', async () => {
    const { lesson } = await held();
    answers(claim);
    await run(kind, lesson.id);
    await world.rows(sql`delete from learning_proposals where org_id is null`);
    await settings({ share_lessons: false });
    await run(kind, lesson.id);
    expect(await platform()).toEqual([]);
    expect(await lessonOf(lesson.id)).toMatchObject({
      state: 'applied',
      shared_payload: null,
      shared_ref: null,
      shared_at: null,
    });
  });

  test('one that reached the platform stays there when sharing is turned off', async () => {
    const { lesson } = await held();
    answers(claim);
    await run(kind, lesson.id);
    await settings({ share_lessons: false });
    await run(kind, lesson.id);
    expect(await platform()).toHaveLength(1);
    expect(await lessonOf(lesson.id)).toMatchObject({ state: 'waiting_review' });
  });

  test('an organization is counted by a key that is none of the secrets of the server', async () => {
    const { lesson, item } = await held();
    answers(claim);
    await run(kind, lesson.id);
    const [setting] = await world.rows(sql<{ value: { salt: string } }>`
      select value from platform_settings where key = 'knowledge.support_salt'`);
    const salt = Buffer.from(setting?.value.salt ?? '', 'base64');
    expect(salt).toHaveLength(32);
    const [counted] = await support(item.id);
    const expected = createHmac('sha256', salt).update(`knowledge_support ${item.id} ${org_id}`).digest();
    expect(counted?.org_hash.equals(expected)).toBe(true);
    // The next lesson finds the same key.
    const next = await held({ knowledge_item_id: item.id });
    await run(kind, next.lesson.id);
    expect(await support(item.id)).toHaveLength(1);
  });

  test('skips knowledge_support when product_types excludes the shared lesson product_type', async () => {
    const mismatched = await buildKnowledgeItem(world.app.build, {
      state: 'live',
      product_types: ['open_source'],
    });
    const matched = await buildKnowledgeItem(world.app.build, {
      state: 'live',
      product_types: ['store_app'],
    });
    const universal = await buildKnowledgeItem(world.app.build, {
      state: 'live',
      product_types: [],
    });
    const first = await held({ knowledge_item_id: mismatched.id });
    const second = await held({ knowledge_item_id: matched.id });
    const third = await held({ knowledge_item_id: universal.id });
    answers(claim);
    await run(kind, first.lesson.id);
    await run(kind, second.lesson.id);
    await run(kind, third.lesson.id);
    expect(await support(mismatched.id)).toEqual([]);
    expect(await support(matched.id)).toHaveLength(1);
    expect(await support(universal.id)).toHaveLength(1);
  });

  test('a review that nobody ended in 90 days gives the lesson back to its organization', async () => {
    const { lesson } = await held();
    const other = await held();
    answers(claim);
    await run(kind, lesson.id);
    await run(kind, other.lesson.id);
    const ref = (await lessonOf(lesson.id))?.shared_ref;
    await world.rows(sql`update learning_proposals set expires_at = ${new Date(world.app.clock.now().getTime() - 1)}
      where shared_ref = ${ref}`);
    await world.worker.add('sweep.timers');
    await world.drive(world.worker.work());
    await world.worker.add('event.dispatch');
    await world.drive(world.worker.work());
    expect(await platform()).toContainEqual(expect.objectContaining({ shared_ref: ref, state: 'expired' }));
    expect(await lessonOf(lesson.id)).toMatchObject({ state: 'applied', platform_decision: null });
    expect(await lessonOf(other.lesson.id)).toMatchObject({ state: 'waiting_review' });
    expect((await world.events(lesson.id)).map(({ name }) => name)).toEqual([
      'lesson.shared',
      'lesson.review_done',
    ]);
  });

  test('stays where nothing general is left, or where the judge is not sure', async () => {
    const { lesson } = await held();
    const withheld = async (reason: string) =>
      expect(await lessonOf(lesson.id)).toMatchObject({
        withheld_reason: reason,
        withheld_at: world.app.clock.now(),
      });
    answers(null);
    await run(kind, lesson.id);
    await stays(lesson.id);
    await withheld('nothing_general');
    // The one sentence that comes back names the community.
    answers('Answers at r/quill are kept.');
    await run(kind, lesson.id);
    await stays(lesson.id);
    await withheld('names');
    for (const [choice, confidence] of [
      ['yes', 0.9],
      ['unsure', 0.9],
      ['no', 0.4],
    ] as const) {
      answers(claim, choice, confidence);
      await run(kind, lesson.id);
      await stays(lesson.id);
      await withheld('could_identify');
    }
    // A later reading has it judged again, and what kept it back is gone.
    answers(claim);
    await run(kind, lesson.id);
    expect(await lessonOf(lesson.id)).toMatchObject({
      state: 'waiting_review',
      withheld_reason: null,
      withheld_at: null,
    });
  });

  test('nothing leaves while sharing is off, also when it is turned off meanwhile', async () => {
    const { lesson } = await held();
    await settings({ share_lessons: false });
    answers(claim);
    await run(kind, lesson.id);
    await stays(lesson.id);
    expect(world.asked('orchestrator.generalize')).toEqual([]);

    await settings({ share_lessons: true });
    const off = new Promise<void>((resolve) => {
      world.script('decide.judge', () => {
        void settings({ share_lessons: false }).then(() => resolve());
        return { output: { choice: 'no', reason: 'x', confidence: 0.9 }, takesMs: 5_000 };
      });
    });
    await run(kind, lesson.id);
    await off;
    await stays(lesson.id);
  });

  test('one that did not hold, or whose record is not whole, stays', async () => {
    const failed = await held({ prediction_held: false });
    const bare = await held({ evidence: stored([]) });
    answers(claim);
    for (const { lesson } of [failed, bare]) {
      await run(kind, lesson.id);
      await stays(lesson.id);
    }
    expect(await lessonOf(bare.lesson.id)).toMatchObject({ withheld_reason: 'not_whole' });
    expect(world.asked('orchestrator.generalize')).toEqual([]);
  });

  test('results of several organizations against an item have it read again', async () => {
    const { lesson, item, product_id, placement, insight } = await held();
    await world.rows(sql`delete from mechanism_checks where product_id = ${product_id}`);
    await world.rows(
      sql`update placements set removed_at = ${world.app.clock.now()} where id = ${placement.id}`,
    );
    await world.rows(
      sql`update org_lessons set evidence = ${stored([
        { kind: 'placement', id: placement.id },
        { kind: 'insight', id: insight.id },
      ])} where id = ${lesson.id}`,
    );
    for (let n = 0; n < 2; n += 1) {
      await buildKnowledgeSupport(world.app.build, { item_id: item.id, direction: 'contradicts' });
    }
    answers('Naming one other option made no difference in communities.');
    await world.worker.add(kind, { org_id, org_lesson_id: lesson.id });
    const ends = await world.drive(world.worker.work());
    expect((await support(item.id)).filter(({ direction }) => direction === 'contradicts')).toHaveLength(3);
    expect(ends.filter((end) => end.kind === 'research.verify')).toHaveLength(1);
  });

  test('begins with the reading at which its prediction held', async () => {
    const { lesson, product_id } = await held();
    const old = await held({
      product_id,
      prediction_checked_at: new Date(world.app.clock.now().getTime() - 9 * day),
    });
    const analyst = await buildRun(world.app.build, {
      org_id,
      product_id,
      agent_type: 'analyst',
      state: 'done',
      created_at: new Date(world.app.clock.now().getTime() - 60_000),
    });
    answers(claim);
    await emit('run.done', analyst.id, product_id);
    expect(await dispatch()).toMatchObject([{ kind, outcome: 'done' }]);
    expect(await lessonOf(lesson.id)).toMatchObject({ state: 'waiting_review' });
    expect(await lessonOf(old.lesson.id)).toMatchObject({ state: 'applied' });
    await settings({ share_lessons: false });
    await held({ product_id });
    await emit('run.done', analyst.id, product_id);
    expect(await dispatch()).toEqual([]);
  });
});

const emit = (name: string, id: string, product_id: string) => {
  const { database, ids, ports } = world.app.main.api;
  return asJob(
    { database, clock: world.app.clock, ids, jobs: ports.jobs },
    { server: 'main', orgId: org_id, jobKind: 'event.dispatch' },
    (call) => call.emit({ name, record: { kind: 'run', id }, product_id } as never),
  );
};
/** The dispatcher runs by itself in the worker, and by its job here. Answers what it led to. */
const dispatch = async () => {
  await world.worker.add('event.dispatch');
  return (await world.drive(world.worker.work())).filter((end) => end.kind === 'lesson.share');
};

describe('the end of a Learner’s run', () => {
  const learner = async (state: string, values: object = {}) => {
    const { id: product_id } = await buildProduct(world.app.build, { org_id, state: 'learning' });
    const made = await buildRun(world.app.build, {
      org_id,
      product_id,
      agent_type: 'learner',
      state,
      ...values,
    } as never);
    return { product_id, id: made.id };
  };

  test.each([
    ['run.failed', 'failed'],
    ['run.stopped', 'stopped'],
    ['run.stopped_budget', 'stopped_budget'],
    ['run.done', 'done'],
  ])('%s leaves a product that is still learning registered, with the reason', async (name, state) => {
    const { product_id, id } = await learner(state);
    await emit(name, id, product_id);
    await dispatch();
    expect(await world.app.find('products', product_id)).toMatchObject({
      state: 'registered',
      state_reason: expect.stringContaining('No source'),
    });
    expect(
      (await world.events(product_id)).filter(({ name: event }) => event === 'product.learning_failed'),
    ).toHaveLength(1);
    // The end of the run comes twice.
    await world.rows(sql`update events set published_at = null where record_id = ${id}`);
    await dispatch();
    expect(
      (await world.events(product_id)).filter(({ name: event }) => event === 'product.learning_failed'),
    ).toHaveLength(1);
  });

  test('a product that another run learns now, or that has its profile, stays as it is', async () => {
    const { product_id, id } = await learner('failed');
    await buildRun(world.app.build, { org_id, product_id, agent_type: 'learner', state: 'running' });
    await emit('run.failed', id, product_id);
    const ready = await learner('failed');
    await world.rows(sql`update products set state = 'profile_proposed' where id = ${ready.product_id}`);
    await emit('run.failed', ready.id, ready.product_id);
    await dispatch();
    expect(await world.app.find('products', product_id)).toMatchObject({ state: 'learning' });
    expect(await world.app.find('products', ready.product_id)).toMatchObject({ state: 'profile_proposed' });
  });
});
