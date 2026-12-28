/** `insight.save`, and what `insight.list` and `insight.get` show of it. */
import { createTestApp, people, type TestApp } from '@superseo/api/testing';
import type { MainInput } from '@superseo/api-contract/ops';
import { buildOrgLesson, buildRun } from '@superseo/testing/builders/knowledge_agents';
import {
  buildAnnotation,
  buildInsight,
  buildMechanismCheck,
  buildMetricSnapshot,
  buildReading,
  buildSample,
} from '@superseo/testing/builders/measurement';
import { buildCampaign, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience } from '@superseo/testing/builders/product';
import { buildTrackedQuery } from '@superseo/testing/builders/search_answers';
import { buildStoreExperiment } from '@superseo/testing/builders/stores_oss';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { answers, before, daysOf, fill, oldProduct, org_id, prompts, window } from '../metric/world.ts';
import { agentWith } from '../source/world.ts';
import { grown, supervised, words } from './world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const save = (input: object) => app.as.member.ok('insight.save', input as MainInput<'insight.save'>);
const refused = (input: object) => app.as.member.refused('insight.save', input);
const setState = (id: string, values: object) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('insights')
      .set(values as never)
      .where('id', '=', id)
      .execute(),
  );
const invalid = (field: string) => ({ reason: 'invalid', field });
/** A number of a third source that fell in the same window. */
const fall = async (product_id: string) => {
  const by = { product_id, metric_key: 'github.views', source: 'github' };
  await fill(app, daysOf(before), { ...by, value: 40 });
  await fill(app, daysOf(window), { ...by, value: 10 });
  return (await app.as.viewer.ok('metric.get', { metric: 'github.views', product_id })).lineage;
};

describe('a sentence', () => {
  test('takes its numbers from the stored values, and says when a source revised one', async () => {
    const { product, clicks } = await grown(app);
    const made = await save({ ...words(clicks), product_id: product.id });
    expect(made).toMatchObject({
      sentence: 'Clicks went from 280 to 560 in 28 days.',
      state: 'new',
      confidence: 'possible',
      slots: [
        { slot: 'before', number: 280, text: '280', was_revised: false },
        { slot: 'now', number: 560, text: '560', was_revised: false },
      ],
      evidence: [clicks],
    });
    expect((await app.events()).filter(({ name }) => name === 'insight.saved').at(-1)).toMatchObject({
      product_id: product.id,
    });
    const old = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('metric_snapshots')
        .select('id')
        .where('product_id', '=', product.id)
        .where('metric_key', '=', 'search.clicks')
        .where('day', '=', window.to)
        .executeTakeFirstOrThrow(),
    );
    await buildMetricSnapshot(app.build, {
      org_id,
      product_id: product.id,
      metric_key: 'search.clicks',
      source: 'search_console',
      day: window.to,
      value: 25,
      supersedes: old.id,
    });
    const now = await app.as.viewer.ok('insight.get', { insight_id: made.id });
    expect(now).toMatchObject({
      sentence: 'Clicks went from 280 to 565 in 28 days.',
      slots: [{ was_revised: false }, { was_revised: true, number: 565 }],
      other_explanations: ['The season'],
      evidence_opened: [{ kind: 'value', value: { metric: 'search.clicks', value: 565 } }],
      reading: null,
      disputed: null,
    });
  });

  test('says a difference with its sign and a share in points', async () => {
    const product = await oldProduct(app);
    const by = { product_id: product.id, source: 'search_console' };
    await fill(app, [before.from, window.to], { ...by, metric_key: 'search.impressions', value: 1_000 });
    await fill(app, [before.from], { ...by, metric_key: 'search.clicks', value: 100 });
    await fill(app, [window.to], { ...by, metric_key: 'search.clicks', value: 180 });
    const { lineage } = await app.as.viewer.ok('metric.get', {
      metric: 'search.ctr',
      product_id: product.id,
    });
    const made = await save({
      ...words(lineage),
      product_id: product.id,
      sentence: 'The rate is {rate}, {more}.',
      slots: [
        { slot: 'rate', lineage, value: 'now' },
        { slot: 'more', lineage, value: 'difference' },
      ],
    });
    expect(made.sentence).toBe('The rate is 18%, +8 points.');
  });

  test('formats before slot with previous window counts when below 100 base', async () => {
    const product = await oldProduct(app);
    const asked = await prompts(app, product.id, 1);
    await answers(app, product.id, asked, '2026-12-01', () => 2, ['chatgpt']);
    await answers(app, product.id, asked, '2027-01-05', () => 6, ['chatgpt']);
    const { lineage } = await app.as.viewer.ok('metric.get', {
      metric: 'answers.named',
      product_id: product.id,
      dimensions: { engine: 'chatgpt', prompt: asked[0]?.id ?? '' },
    });
    const made = await save({
      ...words(lineage),
      product_id: product.id,
      surface: 'answers',
      kind: 'no_change',
      confidence: 'possible',
      sentence: 'It moved from {before} to {now}.',
      slots: [
        { slot: 'before', lineage, value: 'before' },
        { slot: 'now', lineage, value: 'now' },
      ],
      evidence: [lineage],
    });
    expect(made.sentence).toBe('It moved from 2 of 8 to 6 of 8.');
    // Single-prompt answer move must not earn `measured` confidence (requires >= 10 pooled needs).
    await expect(
      refused({
        ...words(lineage),
        product_id: product.id,
        surface: 'answers',
        kind: 'change',
        confidence: 'measured',
        sentence: 'It moved from {before} to {now}.',
        slots: [
          { slot: 'before', lineage, value: 'before' },
          { slot: 'now', lineage, value: 'now' },
        ],
        evidence: [lineage],
      }),
    ).resolves.toMatchObject(invalid('confidence'));
  });

  test('and every other text of it take a number from a slot, which is read again too', async () => {
    const { product, clicks, sessions } = await grown(app);
    const made = await save({
      ...words(clicks),
      product_id: product.id,
      slots: [
        ...words(clicks).slots,
        { slot: 'more', lineage: clicks, value: 'difference' },
        { slot: 'visits', lineage: sessions, value: 'now' },
        { slot: 'visits_before', lineage: sessions, value: 'before' },
      ],
      mechanism: 'The page brought {more} clicks.',
      confidence_reason: 'Analytics counted {visits} visits in 28 days.',
      other_explanations: ['The season', 'Visits were at {visits_before} already'],
    });
    expect(made).toMatchObject({
      mechanism: 'The page brought +280 clicks.',
      confidence_reason: 'Analytics counted 1,680 visits in 28 days.',
    });
    expect(made.slots.map(({ slot }) => slot)).toEqual(['before', 'now', 'more', 'visits', 'visits_before']);
    expect(await app.as.viewer.ok('insight.get', { insight_id: made.id })).toMatchObject({
      other_explanations: ['The season', 'Visits were at 840 already'],
    });
  });

  test('is refused with a typed number, with slots that do not fit, and with a rank of an engine', async () => {
    const { product, clicks } = await grown(app);
    const good = { ...words(clicks), product_id: product.id };
    const wrong = [
      [{ sentence: 'Clicks went from {before} to {now}, twice 280.' }, 'sentence'],
      [{ mechanism: 'The 3 new pages were found.' }, 'mechanism'],
      [{ confidence_reason: 'It rests on 1 source.' }, 'confidence_reason'],
      [{ other_explanations: ['The season', 'A sale of 20 percent'] }, 'other_explanations'],
      [{ mechanism: 'Clicks came to {somewhere}.' }, 'slots'],
      [{ kind: 'spotted' }, 'kind'],
      [{ surface: 'site' }, 'surface'],
      [{ sentence: 'Clicks went to {now}.' }, 'slots'],
      [{ slots: [...good.slots, good.slots[0]] }, 'slots'],
      [{ slots: [{ slot: 'before', lineage: 'search.clicks', value: 'now' }, good.slots[1]] }, 'evidence'],
      [{ product_id: undefined }, 'product_id'],
    ] as const;
    for (const [change, field] of wrong) {
      await expect(refused({ ...good, ...change })).resolves.toMatchObject(invalid(field));
    }
    const asked = await prompts(app, product.id, 1);
    await answers(app, product.id, asked, '2027-01-05', () => 4, ['claude']);
    const { lineage } = await app.as.viewer.ok('metric.get', {
      metric: 'answers.named',
      product_id: product.id,
      dimensions: { engine: 'claude', prompt: asked[0]?.id ?? '' },
    });
    await expect(
      refused({
        ...good,
        surface: 'answers',
        kind: 'no_change',
        sentence: 'It ranks first in {now} of the answers.',
        slots: [{ slot: 'now', lineage, value: 'now' }],
        evidence: [lineage],
      }),
    ).resolves.toMatchObject(invalid('sentence'));
  });
});

describe('evidence', () => {
  test('has to be there, of this product, looked at, and not the work of the platform', async () => {
    const { product, clicks } = await grown(app);
    const other = await grown(app);
    const good = { ...words(clicks), product_id: product.id };
    const task = await buildTask(app.build, { org_id, product_id: product.id });
    const check = await buildMechanismCheck(app.build, { org_id, product_id: product.id, task_id: task.id });
    const running = await buildStoreExperiment(app.build, {
      org_id,
      product_id: product.id,
      state: 'running',
    });
    const work = await app.as.viewer.ok('metric.get', {
      metric: 'ops.released_standing',
      product_id: product.id,
    });
    const no = async (reference: string) => refused({ ...good, evidence: [reference] });
    await expect(no('nothing at all')).resolves.toMatchObject(invalid('evidence'));
    await expect(no(`check:${check.id}`)).resolves.toMatchObject(invalid('evidence'));
    await expect(no(`check:${product.id}`)).resolves.toMatchObject({ reason: 'not_found' });
    await expect(no(`experiment:${running.id}`)).resolves.toMatchObject({ reason: 'state' });
    await expect(no(`experiment:${product.id}`)).resolves.toMatchObject({ reason: 'not_found' });
    await expect(no(other.clicks)).resolves.toMatchObject({ reason: 'not_found' });
    await expect(no(work.lineage)).resolves.toMatchObject(invalid('evidence'));
  });

  test('without a value is only for an insight that says that a number is missing', async () => {
    const product = await oldProduct(app);
    const { lineage } = await app.as.viewer.ok('metric.get', {
      metric: 'site.sessions',
      product_id: product.id,
    });
    const said = {
      product_id: product.id,
      surface: 'measure',
      sentence: 'Nobody counts the sessions of the site.',
      slots: [],
      evidence: [lineage],
      confidence: 'too_few_to_tell',
      confidence_reason: 'There is no number.',
    };
    await expect(refused({ ...said, kind: 'no_change' })).resolves.toMatchObject(invalid('evidence'));
    expect(await save({ ...said, kind: 'missing_number' })).toMatchObject({
      kind: 'missing_number',
      rung: expect.any(String),
    });
  });
});

describe('confidence', () => {
  test('is what the evidence allows: one source, two that agree, two changes, an outside event', async () => {
    const { product, clicks, sessions } = await grown(app);
    const good = { ...words(clicks), product_id: product.id, surface: 'measure' };
    await expect(refused({ ...good, confidence: 'likely' })).resolves.toMatchObject(invalid('confidence'));
    const both = { ...good, evidence: [clicks, sessions], confidence: 'likely' };
    expect(await save(both)).toMatchObject({ confidence: 'likely' });
    await expect(refused({ ...both, confidence: 'measured' })).resolves.toMatchObject(invalid('confidence'));
    const mark = (kind: string, more: object = {}) =>
      buildAnnotation(app.build, {
        org_id,
        product_id: product.id,
        kind,
        starts_on: '2026-12-20',
        ends_on: '2026-12-20',
        ...more,
      });
    await mark('page_live');
    expect(await save(both)).toMatchObject({ confidence: 'likely' });
    // That one names no page, so it is on every page. One more change on a page makes two there.
    await mark('page_refreshed', { subject: 'https://pad.dev/a' });
    await mark('release', { starts_on: '2026-12-01', ends_on: '2026-12-01' });
    await expect(refused(both)).resolves.toMatchObject(invalid('confidence'));
    const apart = await grown(app);
    const onPages = { ...good, product_id: apart.product.id, ...words(apart.clicks) };
    // One change on each page, and one before the window, are not two on one subject.
    const pages = { ...onPages, evidence: [apart.clicks, apart.sessions], confidence: 'likely' };
    for (const subject of ['https://pad.dev/a', 'https://pad.dev/b']) {
      await mark('page_refreshed', { product_id: apart.product.id, subject });
    }
    await mark('release', { product_id: apart.product.id, starts_on: '2026-12-01', ends_on: '2026-12-01' });
    expect(await save(pages)).toMatchObject({ confidence: 'likely' });
    const bundle_id = '00000000-0000-4000-8000-0000000000b1';
    // Two that went live together are one change.
    const onA = { product_id: apart.product.id, subject: 'https://pad.dev/c', bundle_id };
    await mark('page_live', onA);
    await mark('pages_merged', onA);
    expect(await save(pages)).toMatchObject({ confidence: 'likely' });
    await mark('page_live', { product_id: apart.product.id, subject: 'https://pad.dev/a' });
    await expect(refused(pages)).resolves.toMatchObject(invalid('confidence'));
    await mark('release');
    await expect(refused(both)).resolves.toMatchObject(invalid('confidence'));
    expect(await save({ ...both, confidence: 'possible' })).toMatchObject({ confidence: 'possible' });

    const second = await grown(app);
    await buildAnnotation(app.build, {
      org_id,
      product_id: second.product.id,
      kind: 'outside_event',
      starts_on: '2026-12-20',
    });
    await expect(
      refused({
        ...words(second.clicks),
        product_id: second.product.id,
        surface: 'measure',
        evidence: [second.clicks, second.sessions],
        confidence: 'likely',
      }),
    ).resolves.toMatchObject(invalid('confidence'));
  });

  test.each(['launch', 'press', 'holiday', 'spam_update'])(
    'is possible at most beside an outside event that a person calls a %s',
    async (kind) => {
      const { product, clicks, sessions } = await grown(app);
      const both = { ...words(clicks), product_id: product.id, evidence: [clicks, sessions] };
      expect(await save({ ...both, confidence: 'likely' })).toMatchObject({ confidence: 'likely' });
      await app.as.member.ok('metric.annotation_add', {
        product_id: product.id,
        kind,
        starts_on: '2026-12-20',
      });
      expect(await refused({ ...both, confidence: 'likely' })).toMatchObject(invalid('confidence'));
      expect(await save(both)).toMatchObject({ confidence: 'possible' });
    },
  );

  test('counts the changes of the page that it speaks of, and not those of another', async () => {
    const product = await oldProduct(app);
    const page = 'https://pad.dev/a';
    const numberOf = async (metric_key: string, source: string) => {
      const by = { product_id: product.id, metric_key, source, dimensions: { page } };
      await fill(app, daysOf(before), { ...by, value: 10 });
      await fill(app, daysOf(window), { ...by, value: 20 });
      const read = { metric: metric_key, product_id: product.id, dimensions: { page } };
      const value = await app.as.viewer.ok('metric.get', read);
      expect(value).toMatchObject({ change: 'up' });
      return value.lineage;
    };
    const clicks = await numberOf('search.clicks', 'search_console');
    const sessions = await numberOf('site.sessions', 'analytics');
    const likely = {
      ...words(clicks),
      product_id: product.id,
      evidence: [clicks, sessions],
      confidence: 'likely',
    };
    const mark = (kind: string, subject: string) =>
      buildAnnotation(app.build, {
        org_id,
        product_id: product.id,
        kind,
        subject,
        starts_on: '2026-12-20',
        ends_on: '2026-12-20',
      });
    for (const kind of ['page_live', 'page_refreshed']) await mark(kind, 'https://pad.dev/b');
    expect(await save(likely)).toMatchObject({ confidence: 'likely' });
    for (const kind of ['page_live', 'page_refreshed']) await mark(kind, page);
    expect(await refused(likely)).toMatchObject(invalid('confidence'));
  });

  test('is likely only from two ways of collecting, in one window', async () => {
    const { product, clicks, impressions, sessions } = await grown(app);
    const likely = { ...words(clicks), product_id: product.id, confidence: 'likely' };
    // Two numbers of one collector are one source.
    expect(await refused({ ...likely, evidence: [clicks, impressions] })).toMatchObject(
      invalid('confidence'),
    );
    // The same rise in another window says nothing about this one.
    const { lineage: later } = await app.as.viewer.ok('metric.get', {
      metric: 'site.sessions',
      product_id: product.id,
      window: '2026-12-16_2027-01-11',
    });
    expect(await refused({ ...likely, evidence: [clicks, later] })).toMatchObject(invalid('confidence'));
    expect(await save({ ...likely, evidence: [clicks, sessions] })).toMatchObject({ confidence: 'likely' });
    // Two that agree beside what the insight says do not make that likely.
    const other = await fall(product.id);
    expect(await refused({ ...likely, evidence: [clicks, sessions, other] })).toMatchObject(
      invalid('confidence'),
    );
  });

  test('knows that a better place is a lower one', async () => {
    const { product, clicks } = await grown(app);
    const query = await buildTrackedQuery(app.build, { org_id, product_id: product.id, text: 'open logs' });
    for (const [position, day] of [
      [9, '2026-12-08'],
      [4, '2027-01-05'],
    ] as const) {
      const at = new Date(`${day}T10:00:00Z`);
      await buildSample(app.build, {
        org_id,
        product_id: product.id,
        kind: 'web_rank',
        tracked_query_id: query.id,
        state: 'ok',
        position,
        confirmed: true,
        asked_at: at,
        sampled_at: at,
      });
    }
    const { items } = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      metrics: ['search.rank'],
    });
    const place = items[0]?.lineage ?? '';
    expect(items[0]).toMatchObject({ change: 'down' });
    const both = { ...words(clicks), product_id: product.id, evidence: [clicks, place] };
    expect(await save({ ...both, confidence: 'likely' })).toMatchObject({ confidence: 'likely' });
    expect(
      await save({
        ...both,
        sentence: 'The place moved from {before} to {now}.',
        slots: words(place).slots,
      }),
    ).toMatchObject({ kind: 'change' });
  });

  test('of a measured pair covers the number of that pair, and of a test the test alone', async () => {
    const { product, clicks } = await grown(app);
    const asked = await prompts(app, product.id, 10);
    await answers(app, product.id, asked, '2026-12-01', (need) => 1 + (need % 2));
    await answers(app, product.id, asked, '2027-01-05', (need) => 5 + (need % 2));
    const { lineage: named } = await app.as.viewer.ok('metric.get', {
      metric: 'answers.named',
      product_id: product.id,
    });
    const good = {
      ...words(named),
      product_id: product.id,
      surface: 'answers',
      sentence: 'It is named in {now} of the answers, from {before}.',
      confidence: 'measured',
    };
    expect(await save(good)).toMatchObject({ confidence: 'measured' });
    // Clicks are not measured because the answers beside them are.
    const beside = { ...words(clicks), product_id: product.id, evidence: [clicks, named] };
    expect(await refused({ ...beside, confidence: 'measured' })).toMatchObject(invalid('confidence'));
    const read = await buildStoreExperiment(app.build, {
      org_id,
      product_id: product.id,
      state: 'read',
      read_after: '2027-01-10',
      result: { words: 'The second icon performs better' },
    } as never);
    const tested = { ...beside, evidence: [clicks, `experiment:${read.id}`], confidence: 'measured' };
    for (const kind of ['change', 'test']) {
      expect(await refused({ ...tested, kind })).toMatchObject(invalid('confidence'));
    }
    // A check says that the page was found, and nothing of what the clicks did.
    const task = await buildTask(app.build, { org_id, product_id: product.id });
    const check = await buildMechanismCheck(app.build, {
      org_id,
      product_id: product.id,
      task_id: task.id,
      result: 'fired',
    });
    expect(
      await refused({
        ...beside,
        kind: 'mechanism',
        evidence: [clicks, `check:${check.id}`],
        confidence: 'fact',
      }),
    ).toMatchObject(invalid('confidence'));
  });

  test('of a check that fired is a fact, and of a test that was read on its date is measured', async () => {
    const product = await oldProduct(app);
    const task = await buildTask(app.build, { org_id, product_id: product.id });
    const by = { org_id, product_id: product.id };
    const check = await buildMechanismCheck(app.build, { ...by, task_id: task.id, result: 'fired' });
    const base = { product_id: product.id, slots: [], confidence_reason: 'It was looked at.' };
    const fact = await save({
      ...base,
      surface: 'search',
      kind: 'mechanism',
      sentence: 'The page is in the index.',
      evidence: [`check:${check.id}`],
      confidence: 'fact',
    });
    expect(fact).toMatchObject({ confidence: 'fact', rung: null });
    expect(await app.as.viewer.ok('insight.get', { insight_id: fact.id })).toMatchObject({
      evidence_opened: [{ kind: 'check', check: { id: check.id, result: 'fired' } }],
    });
    const read = await buildStoreExperiment(app.build, {
      ...by,
      state: 'read',
      read_after: '2027-01-10',
      result: { words: 'The second icon performs better' },
    } as never);
    const measured = await save({
      ...base,
      surface: 'stores',
      kind: 'test',
      sentence: 'The second icon won.',
      evidence: [`experiment:${read.id}`],
      confidence: 'measured',
    });
    const answer = await app.as.viewer.call('insight.get', { insight_id: measured.id });
    expect(answer).toMatchObject({
      data: { evidence_opened: [{ kind: 'experiment', experiment: { id: read.id, has_result: true } }] },
      outside: [{ from: 'store_console', text: expect.stringContaining('performs better') }],
    });
  });

  test('allows no change that no number shows', async () => {
    const product = await oldProduct(app);
    await fill(app, [before.from, window.to], {
      product_id: product.id,
      metric_key: 'search.clicks',
      source: 'search_console',
      value: 200,
    });
    const { lineage } = await app.as.viewer.ok('metric.get', {
      metric: 'search.clicks',
      product_id: product.id,
    });
    const input = { ...words(lineage), product_id: product.id };
    await expect(refused(input)).resolves.toMatchObject(invalid('kind'));
    expect(await save({ ...input, kind: 'no_change' })).toMatchObject({ kind: 'no_change' });
    expect(await save({ ...input, confidence: 'too_few_to_tell' })).toMatchObject({ kind: 'change' });
    // No other name for it, and no test beside it, lets a difference inside the range be a change.
    const read = await buildStoreExperiment(app.build, {
      org_id,
      product_id: product.id,
      state: 'read',
      read_after: '2027-01-10',
      result: { words: 'The second icon performs better' },
    } as never);
    for (const more of [
      { kind: 'answer_moved' },
      { kind: 'source_lost' },
      { kind: 'mechanism' },
      { kind: 'test', evidence: [lineage, `experiment:${read.id}`] },
      { evidence: [lineage, `experiment:${read.id}`] },
      { kind: 'answer_moved', slots: [], sentence: 'The clicks moved.' },
    ]) {
      expect(await refused({ ...input, ...more })).toMatchObject(invalid('kind'));
    }
  });
});

test('no search number is judged during a ranking update or in the week after it', async () => {
  const { product, clicks, sessions } = await grown(app);
  const input = { ...words(clicks), product_id: product.id };
  const mark = await buildAnnotation(app.build, {
    org_id: null,
    kind: 'core_update',
    starts_on: '2027-01-02',
  });
  const set = (values: object) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('annotations')
        .set(values as never)
        .where('id', '=', mark.id)
        .execute(),
    );
  try {
    await expect(refused(input)).resolves.toMatchObject({ reason: 'state' });
    await set({ ends_on: '2027-01-08' });
    await expect(refused(input)).resolves.toMatchObject({ reason: 'state' });
    // The numbers decide it: another word on top of them lets nothing through, and nor does another kind.
    for (const more of [
      { surface: 'measure' },
      { kind: 'no_change' },
      { kind: 'test' },
      { kind: 'answer_moved', surface: 'answers' },
      { kind: 'mechanism', evidence: [sessions, clicks] },
    ]) {
      await expect(refused({ ...input, ...more })).resolves.toMatchObject({ reason: 'state' });
    }
    // What judges no change of search is no verdict on it: another number, or a page that was found.
    expect(await save({ ...words(sessions), product_id: product.id, surface: 'measure' })).toMatchObject({
      surface: 'measure',
    });
    expect(
      await save({
        ...input,
        kind: 'mechanism',
        sentence: 'The page is found, and got {now} clicks in 28 days.',
        slots: [{ slot: 'now', lineage: clicks, value: 'now' }],
      }),
    ).toMatchObject({ kind: 'mechanism' });
    await set({ ends_on: '2027-01-04' });
    expect(await save(input)).toMatchObject({ surface: 'search' });
  } finally {
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.deleteFrom('annotations').where('id', '=', mark.id).execute(),
    );
  }
});

describe('what an insight belongs to', () => {
  test('its first insight marks a reading as read, and one of a later run as read again', async () => {
    const { product, clicks } = await grown(app);
    const by = { org_id, product_id: product.id };
    const reading = await buildReading(app.build, { ...by, block_start: '2026-12-08' });
    const { own, child, caller } = await supervised(app, product.id);
    const save = (given: object) => caller.ok('insight.save', given as MainInput<'insight.save'>);
    const [one, two] = [await child(), await child()];
    const input = { ...words(clicks), product_id: product.id, reading_id: reading.id };
    const made = await save({ ...input, run_id: one.id });
    expect(made).toMatchObject({ reading_id: reading.id, saved_by: { id: null, name: 'The analyst' } });
    expect(await app.find('readings', reading.id)).toMatchObject({ state: 'read', run_id: one.id });
    await save({ ...input, run_id: one.id });
    expect(await app.find('readings', reading.id)).toMatchObject({ state: 'read' });
    await save({ ...input, run_id: two.id });
    expect(await app.find('readings', reading.id)).toMatchObject({
      state: 'read_again',
      read_again_run_id: two.id,
    });
    expect(await app.as.viewer.ok('insight.get', { insight_id: made.id })).toMatchObject({
      reading: { id: reading.id, state: 'read_again' },
      run_id: one.id,
    });
    const { reading_id: _, ...bare } = input;
    expect(await save(bare)).toMatchObject({ saved_by: { id: null, name: 'The supervisor' } });
    // It speaks for nobody else's run.
    const other = await buildRun(app.build, by);
    expect(await caller.refused('insight.save', { ...bare, run_id: other.id })).toMatchObject(
      invalid('run_id'),
    );
    expect(own.id).not.toBe(other.id);
  });

  test('a block is not read before the sources have settled', async () => {
    const { product, clicks } = await grown(app);
    const by = { org_id, product_id: product.id };
    const input = { ...words(clicks), product_id: product.id };
    const early = await buildReading(app.build, { ...by, block_start: '2026-12-15' });
    expect(early).toMatchObject({ block_end: '2027-01-11', due_on: '2027-01-18' });
    expect(await refused({ ...input, reading_id: early.id })).toMatchObject({ reason: 'state' });
    expect(await app.find('readings', early.id)).toMatchObject({ state: 'due', read_at: null });
    const due = await buildReading(app.build, { ...by, block_start: '2026-12-09', block_end: '2027-01-05' });
    expect(due).toMatchObject({ due_on: '2027-01-12' });
    await save({ ...input, reading_id: due.id });
    expect(await app.find('readings', due.id)).toMatchObject({ state: 'read' });
  });

  test('a person who saves one is named, with the agent that did it for them, and never as a run', async () => {
    const { product, clicks } = await grown(app);
    const input = { ...words(clicks), product_id: product.id };
    const made = await save(input);
    expect(made.saved_by).toMatchObject({ name: people.lin.name, via: null });
    const { own } = await supervised(app, product.id);
    expect(await refused({ ...input, run_id: own.id })).toMatchObject(invalid('run_id'));
    const agent = app.agent.operate;
    expect(await agent.refused('insight.save', { ...input, run_id: own.id })).toMatchObject(
      invalid('run_id'),
    );
    await app.as.member.ok('insight.dispute', { insight_id: made.id, objection: 'It was the season.' });
    // Who answers an objection is who says it now.
    const kept = await agent.ok('insight.save', {
      ...input,
      answers_id: made.id,
    } as MainInput<'insight.save'>);
    expect(kept).toMatchObject({ id: made.id, saved_by: { name: people.dana.name } });
    expect(kept.saved_by?.via).toBeTruthy();
  });

  test('a campaign, a reading and a run have to be of the product', async () => {
    const { product, clicks } = await grown(app);
    const other = await oldProduct(app);
    const by = { org_id, product_id: other.id };
    const audience = await buildAudience(app.build, by);
    const campaign = await buildCampaign(app.build, { ...by, audience_id: audience.id });
    const input = { ...words(clicks), product_id: product.id };
    for (const wrong of [
      { campaign_id: campaign.id },
      { reading_id: (await buildReading(app.build, by)).id },
      { replaces_id: product.id },
    ]) {
      await expect(refused({ ...input, ...wrong })).resolves.toMatchObject({ reason: 'not_found' });
    }
    const { caller, child } = await supervised(app, product.id);
    const elsewhere = await child({ product_id: other.id });
    expect(await caller.refused('insight.save', { ...input, run_id: elsewhere.id })).toMatchObject({
      reason: 'not_found',
    });
    const archived = await oldProduct(app, { state: 'archived' });
    await expect(refused({ ...input, product_id: archived.id })).resolves.toMatchObject({ reason: 'state' });
  });

  test('an answer keeps a disputed insight, and a new one takes the place of an old', async () => {
    const { product, clicks } = await grown(app);
    const input = { ...words(clicks), product_id: product.id };
    const made = await save(input);
    await expect(refused({ ...input, answers_id: made.id })).resolves.toMatchObject({ reason: 'state' });
    await setState(made.id, {
      state: 'disputed',
      objection: 'It was the season',
      disputed_at: app.clock.now(),
    });
    await expect(refused({ ...input, answers_id: made.id, replaces_id: made.id })).resolves.toMatchObject(
      invalid('replaces_id'),
    );
    const kept = await save({ ...input, answers_id: made.id, confidence_reason: 'The season is flat.' });
    expect(kept).toMatchObject({ id: made.id, state: 'new', confidence_reason: 'The season is flat.' });
    const next = await save({ ...input, replaces_id: made.id });
    expect(await app.as.viewer.ok('insight.get', { insight_id: made.id })).toMatchObject({
      state: 'superseded',
      superseded_by: next.id,
      superseded_at: expect.any(String),
    });
    await expect(refused({ ...input, replaces_id: made.id })).resolves.toMatchObject({ reason: 'state' });
  });
});

describe('insight.list', () => {
  test('filters, pages, and shows an agent its own product alone', async () => {
    const { product, clicks, sessions } = await grown(app);
    const first = await save({ ...words(clicks), product_id: product.id });
    const second = await save({
      ...words(sessions),
      product_id: product.id,
      surface: 'measure',
      kind: 'no_change',
    });
    const ids = async (more: object) =>
      (await app.as.viewer.ok('insight.list', { product_id: product.id, ...more })).items
        .map(({ id }) => id)
        .toSorted();
    const both = [first.id, second.id].toSorted();
    expect(await ids({})).toEqual(both);
    expect(await ids({ surface: 'measure' })).toEqual([second.id]);
    expect(await ids({ kinds: ['change'] })).toEqual([first.id]);
    expect(await ids({ metric: 'site.sessions' })).toEqual([second.id]);
    expect(await ids({ states: ['dismissed'] })).toEqual([]);
    expect(await ids({ confidence: ['possible'] })).toEqual(both);
    for (const wrong of [{ reading_id: product.id }, { campaign_id: product.id }]) {
      expect(await app.as.viewer.refused('insight.list', wrong)).toMatchObject({ reason: 'not_found' });
    }
    const page = await app.as.viewer.ok('insight.list', { product_id: product.id, limit: 1 });
    const rest = await ids({ limit: 1, cursor: page.next_cursor });
    expect([...page.items.map(({ id }) => id), ...rest].toSorted()).toEqual(both);

    const other = await oldProduct(app);
    const hidden = await buildInsight(app.build, { org_id, product_id: other.id });
    const agent = await agentWith(app, product.id, 'insight.list');
    const seen = await agent.ok('insight.list', {});
    expect(seen.items.map(({ id }) => id).toSorted()).toEqual(both);
    const reader = await agentWith(app, product.id, 'insight.get');
    await expect(reader.refused('insight.get', { insight_id: hidden.id })).resolves.toMatchObject({
      reason: 'scope',
    });
  });
});

describe('the check of what a lesson predicted', () => {
  const later = (days: number) => new Date(app.clock.now().getTime() + days * 86_400_000);
  /** A lesson that is applied for months, and readings of closed blocks since. */
  async function applied(values: object = {}) {
    const { product, clicks } = await grown(app);
    const { child, caller } = await supervised(app, product.id);
    const lesson = await buildOrgLesson(app.build, {
      org_id,
      product_id: product.id,
      state: 'applied',
      applied_at: later(-120),
      statement: `Name the problem first ${product.id}`,
      ...values,
    });
    const block = (block_start: string) =>
      buildReading(app.build, { org_id, product_id: product.id, block_start });
    const [first, second, old] = [
      await block('2026-11-09'),
      await block('2026-12-07'),
      await block('2026-07-01'),
    ];
    const run = await child();
    const input = (reading_id: string | null, held: boolean, lesson_id = lesson.id) =>
      ({
        ...words(clicks),
        product_id: product.id,
        run_id: run.id,
        reading_id,
        checks_lesson: { lesson_id, held },
      }) as MainInput<'insight.save'>;
    const tasks = async () =>
      (await app.as.member.ok('task.list', { product_id: product.id })).items.filter(
        ({ kind }) => kind === 'knowledge.lesson_rollback',
      );
    const prediction = async () =>
      (await app.as.viewer.ok('lesson.get', { lesson_id: lesson.id })).prediction;
    return { product, lesson, caller, input, tasks, prediction, readings: { first, second, old } };
  }

  test('is kept with its reading, and a second failure puts the lesson up for rollback', async () => {
    const { caller, input, tasks, prediction, readings, lesson } = await applied();
    expect(await prediction()).toMatchObject({ held: null, checked_at: null, failures: 0 });
    await caller.ok('insight.save', input(readings.first.id, false));
    expect(await prediction()).toMatchObject({
      held: false,
      checked_at: app.clock.now().toISOString(),
      failures: 1,
      reading: { reading_id: readings.first.id },
      is_up_for_rollback: false,
    });
    // The same reading says it again, and it is no second failure.
    await caller.ok('insight.save', input(readings.first.id, false));
    expect(await prediction()).toMatchObject({ failures: 1 });
    expect(await tasks()).toEqual([]);
    await caller.ok('insight.save', input(readings.second.id, false));
    expect(await prediction()).toMatchObject({ failures: 2, is_up_for_rollback: true });
    const [task, ...others] = await tasks();
    expect(others).toEqual([]);
    expect(task).toMatchObject({ state: 'needs_person', group: 'unblock' });
    expect(await app.find('org_lessons', lesson.id)).toMatchObject({ state: 'applied' });
    // The person decides, and the task ends with it.
    await app.as.member.ok('lesson.rollback', { id: lesson.id, reason: 'It did not hold twice' });
    expect(await app.find('tasks', task?.id ?? '')).toMatchObject({ state: 'done' });
  });

  test('that held is one step towards sharing it', async () => {
    const { caller, input, prediction, readings, lesson } = await applied();
    await caller.ok('insight.save', input(readings.first.id, true));
    expect(await prediction()).toMatchObject({ held: true, failures: 0 });
    const shared = await app.as.viewer.ok('lesson.shared_get', { lesson_id: lesson.id });
    expect(shared).toMatchObject({ status: 'would_leave', why: expect.stringContaining('It has held') });
  });

  test('is refused where it says nothing of that lesson', async () => {
    const { caller, input, readings, lesson, prediction } = await applied();
    const other = await applied({ state: 'proposed', applied_at: null });
    expect(await caller.refused('insight.save', input(null, true))).toMatchObject(invalid('reading_id'));
    expect(await caller.refused('insight.save', input(readings.old.id, true))).toMatchObject(
      invalid('checks_lesson'),
    );
    expect(
      await caller.refused('insight.save', input(readings.first.id, true, other.lesson.id)),
    ).toMatchObject({ reason: 'not_found' });
    expect(
      await other.caller.refused('insight.save', other.input(other.readings.first.id, true)),
    ).toMatchObject({ reason: 'state' });
    const { run_id: _, ...typed } = input(readings.first.id, true);
    expect(await refused(typed)).toMatchObject(invalid('checks_lesson'));
    expect(
      await caller.refused('insight.save', {
        ...input(readings.first.id, true),
        confidence: 'too_few_to_tell',
      }),
    ).toMatchObject(invalid('checks_lesson'));
    expect(await prediction()).toMatchObject({ held: null });
    expect(lesson.state).toBe('applied');
  });
});
