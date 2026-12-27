import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildPlacement } from '@superseo/testing/builders/draft';
import { buildOrgLesson } from '@superseo/testing/builders/knowledge_agents';
import { buildInsight, buildRevision } from '@superseo/testing/builders/measurement';
import { buildCampaign, buildPlan, buildPlanItem, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct, buildProductProfile } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { decisionId, readDecisionId } from '../../../src/domain/releases/index.ts';
import { conforms } from '../../conforms.ts';

let app: TestApp;
const org_id = codonic.id;
const day = 86_400_000;
const at = (ms: number) => new Date(app.clock.now().getTime() + ms).toISOString();

beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

/** A product with a plan, whose decisions are its own. */
async function start() {
  const { id: product_id } = await buildProduct(app.build, { org_id });
  const { id: plan_id } = await buildPlan(app.build, { org_id, product_id });
  const item = (values: object = {}) => buildPlanItem(app.build, { org_id, product_id, plan_id, ...values });
  const list = (input: object = {}) => app.as.member.ok('decision.list', { product_id, ...input });
  return { product_id, item, list };
}

describe('decision.list', () => {
  test('says what happens at which time, and which operation decides', async () => {
    const { product_id, item, list } = await start();
    const soon = await item({ answer_by: app.build.at(day) });
    const forever = await item({ default_action: 'wait' });
    const audience = await buildAudience(app.build, {
      org_id,
      product_id,
      state: 'proposed',
      answer_by: app.build.at(2 * day),
      default_action: 'accept',
    });
    const answer = await list();
    expect(answer.items).toMatchObject([
      {
        id: `plan_item:${soon.id}`,
        state: 'waiting',
        record_kind: 'plan_item',
        record_id: soon.id,
        question_id: null,
        title: soon.title,
        product: { id: product_id },
        record_state: 'proposed',
        answer_by: at(day),
        default_action: 'accept',
        says: `If nobody answers by ${at(day)}, the platform accepts it.`,
        decided_by: 'plan.item_accept',
        operation: 'plan.item_accept',
        defaulted_at: null,
        can_undo: false,
      },
      { record_id: audience.id, decided_by: 'audience.confirm' },
      {
        record_id: forever.id,
        default_action: 'wait',
        says: 'It waits for a person. The platform never decides it by itself.',
      },
    ]);
    expect(answer).toMatchObject({ waiting: 3, decided_by_default: 0, next_cursor: null });
    expect(answer.default_wait_hours).toBeGreaterThan(0);
    expect(answer.items[0]?.asked_at).not.toBeNull();
  });

  test('says what was decided without a person, and whether it can be undone', async () => {
    const { item, list } = await start();
    const taken = { state: 'accepted', default_action: 'accept', answer_by: app.build.at(-day) };
    const lately = await item({ ...taken, defaulted_at: app.build.at(-day) });
    const before = await item({ ...taken, defaulted_at: app.build.at(-9 * day) });
    const waits = await item();
    const all = await list();
    expect(all.items.map(({ record_id }) => record_id)).toEqual([waits.id, lately.id, before.id]);
    const [, first] = all.items;
    expect(first).toMatchObject({
      state: 'decided_by_default',
      default_action: null,
      decided_by: null,
      defaulted_at: at(-day),
      operation: first?.can_undo ? 'decision.undo' : 'plan.item_withdraw',
    });
    expect(first?.says).toContain(`Nobody answered, so the platform accepted it at ${at(-day)}.`);
    const ids = async (input: object) => (await list(input)).items.map(({ record_id }) => record_id);
    expect(await ids({ state: 'waiting' })).toEqual([waits.id]);
    expect(await ids({ state: 'decided_by_default' })).toEqual([lately.id, before.id]);
    expect(await ids({ state: 'decided_by_default', defaulted_since: at(-2 * day) })).toEqual([lately.id]);
  });

  test('has each open question of a profile, by its own id', async () => {
    const { product_id, list } = await start();
    const profile = await buildProductProfile(app.build, {
      org_id,
      product_id,
      questions: json([
        { id: 'price:1', question: 'What does it cost?', answer_by: at(day) },
        { id: 'two', question: 'Who makes it?', answer_by: at(-day), defaulted_at: at(-day) },
      ]) as never,
    });
    const { items } = await list();
    expect(items).toMatchObject([
      {
        id: `product_profile:${profile.id}:price%3A1`,
        question_id: 'price:1',
        title: 'What does it cost?',
        default_action: 'write_without',
        operation: 'product.question_answer',
      },
      {
        question_id: 'two',
        state: 'decided_by_default',
        can_undo: false,
        operation: 'product.question_answer',
      },
    ]);
    expect(readDecisionId(items[0]?.id ?? '')).toEqual({
      record_kind: 'product_profile',
      record_id: profile.id,
      question_id: 'price:1',
    });
  });

  test('pages through both lists, and shows nothing twice', async () => {
    const { item, list } = await start();
    const taken = { state: 'accepted', default_action: 'accept', answer_by: app.build.at(-day) };
    const order = [
      await item({ answer_by: app.build.at(day) }),
      await item({ answer_by: app.build.at(2 * day) }),
      await item({ default_action: 'wait' }),
      await item({ ...taken, defaulted_at: app.build.at(-day) }),
      await item({ ...taken, defaulted_at: app.build.at(-2 * day) }),
    ].map(({ id }) => id);
    const first = await list({ limit: 2 });
    const second = await list({ limit: 2, cursor: first.next_cursor });
    const third = await list({ limit: 2, cursor: second.next_cursor });
    const seen = [first, second, third].flatMap(({ items }) => items.map(({ record_id }) => record_id));
    expect(seen).toEqual(order);
    expect(third.next_cursor).toBeNull();
    expect(await app.as.member.refused('decision.list', { cursor: 'nothing' })).toMatchObject({
      field: 'cursor',
    });
  });

  test('keeps an agent to its product', async () => {
    const mine = await start();
    const other = await start();
    const { id } = await mine.item();
    await other.item();
    const agent = app.platformAgent('supervisor', { productId: mine.product_id });
    const { items, waiting } = await agent.ok('decision.list', {});
    expect(items.map(({ record_id }) => record_id)).toEqual([id]);
    expect(waiting).toBe(1);
  });

  test('refuses an id that is of no decision', () => {
    const record_id = '00000000-0000-4000-8000-000000000001';
    expect(readDecisionId(decisionId({ record_kind: 'audience', record_id, question_id: null }))).toEqual({
      record_kind: 'audience',
      record_id,
      question_id: null,
    });
    expect(() => readDecisionId(`task:${record_id}`)).toThrow('decision.list');
    expect(() => readDecisionId('audience:7')).toThrow('decision.list');
  });
});

/** Decided by default a day ago. */
const taken = () => ({
  state: 'accepted',
  default_action: 'accept',
  answer_by: app.build.at(-day),
  defaulted_at: app.build.at(-day),
});

describe('decision.undo', () => {
  test('puts a plan item back before its question, and cancels its work', async () => {
    const { product_id, item, list } = await start();
    const { id } = await item(taken());
    const task = await buildTask(app.build, { org_id, product_id, plan_item_id: id, state: 'scheduled' });
    const answer = await app.as.member.ok('decision.undo', {
      decision_id: `plan_item:${id}`,
      reason: 'We do not want this one',
    });
    expect(answer).toMatchObject({
      id: `plan_item:${id}`,
      record_kind: 'plan_item',
      record_id: id,
      product_id,
      record_state: 'proposed',
      decided_by: 'plan.item_accept',
      cancelled_tasks: [{ id: task.id, title: task.title }],
      used_by: { count: 0, runs: [] },
    });
    expect(await app.find('plan_items', id)).toMatchObject({
      state: 'proposed',
      default_action: 'wait',
      defaulted_at: null,
    });
    expect((await app.find('tasks', task.id))?.state).toBe('cancelled');
    const names = (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);
    expect(names).toContain('decision.undone');
    expect((await app.audit('decision.undo')).at(-1)).toMatchObject({ reason: 'We do not want this one' });
    // It waits for a person now, and nobody decides it in their place.
    expect((await list()).items).toMatchObject([
      { record_id: id, state: 'waiting', default_action: 'wait', can_undo: false },
    ]);
    expect(await app.as.member.refused('decision.undo', { decision_id: `plan_item:${id}` })).toMatchObject({
      reason: 'state',
    });
  });

  test('keeps the reason with a revision', async () => {
    const { product_id } = await start();
    const { id: audience_id } = await buildAudience(app.build, { org_id, product_id });
    const { id: campaign_id } = await buildCampaign(app.build, { org_id, product_id, audience_id });
    const insight = await buildInsight(app.build, { org_id, product_id });
    const { id } = await buildRevision(app.build, {
      org_id,
      product_id,
      campaign_id,
      insight_ids: [insight.id],
      ...taken(),
    });
    await app.agent.operate.ok('decision.undo', {
      record_kind: 'revision',
      record_id: id,
      reason: 'The numbers were too few',
    });
    expect(await app.find('revisions', id)).toMatchObject({
      state: 'proposed',
      undo_reason: 'The numbers were too few',
      undone_at: app.clock.now(),
    });
  });

  test('puts an audience back, which no campaign works on', async () => {
    const { product_id } = await start();
    const { id } = await buildAudience(app.build, {
      org_id,
      product_id,
      ...taken(),
      state: 'confirmed',
      confirmed_at: app.build.at(-day),
    });
    const answer = await app.as.member.ok('decision.undo', { decision_id: `audience:${id}` });
    expect(answer).toMatchObject({ record_state: 'proposed', decided_by: 'audience.confirm' });
    expect((await app.find('audiences', id))?.confirmed_at).toBeNull();
  });

  test('takes a lesson out, and names the runs that used it', async () => {
    const { product_id } = await start();
    const layer = await app.build.row('instructions', { org_id, layer: 'product', product_id });
    const version = await app.build.row('instruction_versions', {
      org_id,
      instruction_id: layer.id,
      version: 1,
      state: 'current',
      items: json([{ id: 'one', text: 'Name one other option.' }]) as never,
      author_kind: 'lesson',
      made_current_at: app.build.at(-day),
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await trx
        .updateTable('instructions')
        .set({ current_version_id: version.id })
        .where('id', '=', layer.id)
        .execute();
    });
    const lesson = await buildOrgLesson(app.build, {
      org_id,
      product_id,
      state: 'applied',
      default_action: 'apply',
      answer_by: app.build.at(-day),
      defaulted_at: app.build.at(-day),
      applied_at: app.build.at(-day),
      expires_at: null,
      rests_on_outside_text: false,
      instruction_version_id: version.id,
    });
    const run = await app.build.row('runs', {
      org_id,
      product_id,
      agent_type: 'drafter',
      trigger: 'event',
      state: 'running',
      budget_micros: 1_000_000,
      max_steps: 40,
      instruction_version_ids: [version.id],
    });
    const answer = await app.as.member.ok('decision.undo', { decision_id: `org_lesson:${lesson.id}` });
    expect(answer).toMatchObject({
      record_state: 'proposed',
      decided_by: 'lesson.accept',
      used_by: { count: 1, runs: [{ id: run.id, agent_type: 'drafter' }] },
    });
    expect((await app.find('instruction_versions', version.id))?.state).toBe('superseded');
  });

  test('refuses what can no longer be undone, and says what is left', async () => {
    const { product_id, item } = await start();
    const { id } = await item(taken());
    const task = await buildTask(app.build, { org_id, product_id, plan_item_id: id, state: 'scheduled' });
    const { id: venue_id } = await buildVenue(app.build);
    await buildPlacement(app.build, { org_id, product_id, venue_id, task_id: task.id });
    const undo = (decision_id: string) => app.as.member.refused('decision.undo', { decision_id });
    expect(await undo(`plan_item:${id}`)).toMatchObject({
      reason: 'state',
      next: { operation: 'plan.item_withdraw' },
    });
    expect((await app.find('plan_items', id))?.state).toBe('accepted');
    const { id: byPerson } = await item({ state: 'accepted' });
    expect(await undo(`plan_item:${byPerson}`)).toMatchObject({ reason: 'state' });
    const profile = await buildProductProfile(app.build, { org_id, product_id });
    expect(await undo(`product_profile:${profile.id}:one`)).toMatchObject({
      reason: 'state',
      next: { operation: 'product.question_answer' },
    });
  });

  test('refuses half a decision, two at once, and one of another product', async () => {
    const { item } = await start();
    const { id } = await item(taken());
    const undo = (input: object) => app.as.member.refused('decision.undo', input);
    expect(await undo({})).toMatchObject({ field: 'decision_id' });
    expect(await undo({ record_id: id })).toMatchObject({ field: 'decision_id' });
    expect(await undo({ decision_id: `plan_item:${id}`, record_id: id })).toMatchObject({
      field: 'decision_id',
    });
    expect(await undo({ decision_id: 'plan_item:00000000-0000-4000-8000-000000000001' })).toMatchObject({
      reason: 'not_found',
    });
    expect(await app.other.refused('decision.undo', { decision_id: `plan_item:${id}` })).toMatchObject({
      reason: 'not_found',
    });
  });
});

conforms('main', 'decision', () => app, {
  'decision.list': () => ({}),
  'decision.undo': async () => ({ decision_id: `plan_item:${(await (await start()).item(taken())).id}` }),
});
