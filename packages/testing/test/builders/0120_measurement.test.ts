import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Build } from '../../src/builders/build.ts';
import {
  buildAnnotation,
  buildCollectorRun,
  buildInsight,
  buildLinkClick,
  buildMechanismCheck,
  buildMetricDef,
  buildMetricSnapshot,
  buildMetricSource,
  buildReading,
  buildRevision,
  buildSample,
} from '../../src/builders/measurement.ts';
import { buildCampaign, buildTask } from '../../src/builders/plans.ts';
import { buildAudience, buildProduct } from '../../src/builders/product.ts';
import { buildVenue } from '../../src/builders/venue.ts';
import { createTestClock } from '../../src/clock.ts';
import { codonic, seedWorld, tidewater } from '../../src/world/index.ts';

let db: TestDatabase;
let build: Build;
let metric_key: string;

beforeAll(async () => {
  const clock = createTestClock();
  db = await createTestDatabase({ clock });
  ({ build } = await seedWorld(db.owner, clock));
  metric_key = (await buildMetricDef(build)).key;
});

afterAll(() => db?.drop());

/** The records of other areas that these rows belong to, made as plain rows. */
async function ground(org_id: string) {
  const product_id = (await buildProduct(build, { org_id })).id;
  const ids = { org_id, product_id };
  const audience_id = (await buildAudience(build, ids)).id;
  const campaign_id = (await buildCampaign(build, { ...ids, audience_id })).id;
  const task_id = (await buildTask(build, ids)).id;
  const venue_id = (await buildVenue(build)).id;
  const set = await build.row('prompt_sets', { ...ids, version: 1 });
  const prompt = await build.row('prompts', {
    ...ids,
    text: 'Which tool keeps notes?',
    kind: 'best_of',
    origin: 'person',
  });
  const round = await build.row('sample_rounds', {
    ...ids,
    prompt_set_id: set.id,
    set_version: 1,
    trigger: 'schedule',
    opens_at: build.at(),
  });
  const query = await build.row('tracked_queries', { ...ids, text: 'note tool', engine: 'google' });
  const link = await build.row('links', {
    ...ids,
    form: 'tagged',
    tag: `tag-${build.next()}`,
    destination: 'Home',
    url: 'https://product.example/',
  });
  const placement = await build.row('placements', {
    ...ids,
    venue_id,
    route: 'api',
    url: `https://place.example/post/${build.next()}`,
    posted_by_kind: 'platform',
    posted_at: build.at(),
  });
  return {
    ids,
    campaign_id,
    task_id,
    placement_id: placement.id,
    link_id: link.id,
    tracked_query_id: query.id,
    answer: { prompt_id: prompt.id, round_id: round.id },
  };
}

describe('the builders of measurement', () => {
  it('makes a metric definition', async () => {
    expect(await buildMetricDef(build)).toMatchObject({ surface: 'search', unit: 'count', floor: null });
  });

  it.each([codonic.id, tidewater.id])('makes one row of each kind for %s', async (org_id) => {
    const made = await ground(org_id);
    const { ids, campaign_id, task_id, placement_id, link_id, tracked_query_id, answer } = made;

    const source = await buildMetricSource(build, ids);
    expect(source).toMatchObject({ ...ids, state: 'ok', is_on: true });
    expect(await buildCollectorRun(build, { ...ids, metric_source_id: source.id })).toMatchObject({
      ...ids,
      state: 'queued',
      ended_at: null,
    });
    expect(await buildMetricSnapshot(build, { ...ids, metric_key })).toMatchObject({
      ...ids,
      metric_key,
      metric_def_key: metric_key,
      withheld: false,
    });
    expect(await buildSample(build, { ...ids, ...answer })).toMatchObject({
      ...ids,
      ...answer,
      kind: 'ai_answer',
      state: 'planned',
    });
    expect(await buildSample(build, { ...ids, kind: 'web_rank', tracked_query_id })).toMatchObject({
      tracked_query_id,
      run_no: null,
    });
    expect(await buildLinkClick(build, { ...ids, link_id })).toMatchObject({ ...ids, link_id, clicks: 0 });
    expect(await buildAnnotation(build, ids)).toMatchObject({ ...ids, kind: 'release', ends_on: null });
    expect(await buildMechanismCheck(build, { ...ids, task_id })).toMatchObject({
      task_id,
      result: 'unknown',
    });
    expect(await buildMechanismCheck(build, { ...ids, placement_id })).toMatchObject({ placement_id });
    expect(await buildReading(build, ids)).toMatchObject({ ...ids, state: 'due', read_at: null });
    const insight = await buildInsight(build, ids);
    expect(insight).toMatchObject({ ...ids, state: 'new', confidence: 'fact' });
    expect(await buildRevision(build, { ...ids, campaign_id, insight_ids: [insight.id] })).toMatchObject({
      ...ids,
      campaign_id,
      insight_ids: [insight.id],
      state: 'proposed',
      default_action: 'accept',
    });
  });

  it('makes two of each beside each other, and the later states that need more columns', async () => {
    const { ids, campaign_id, task_id, link_id, tracked_query_id, answer } = await ground(codonic.id);
    const source = await buildMetricSource(build, ids);
    await buildMetricSource(build, ids);
    const run = { ...ids, metric_source_id: source.id };

    for (const state of ['running', 'ok', 'failed'] as const) {
      expect(await buildCollectorRun(build, { ...run, state })).toMatchObject({ state });
    }
    expect(await buildMetricSnapshot(build, { ...ids, metric_key, withheld: true })).toMatchObject({
      value: null,
    });
    expect(await buildMetricSnapshot(build, { ...ids, metric_key, text_value: 'A friend' })).toMatchObject({
      value: null,
    });
    await buildSample(build, { ...ids, ...answer });
    await buildSample(build, { ...ids, ...answer });
    for (const state of ['ok', 'retrying', 'failed'] as const) {
      expect(await buildSample(build, { ...ids, ...answer, state })).toMatchObject({ state });
    }
    expect(
      await buildSample(build, { ...ids, kind: 'store_rank', tracked_query_id, state: 'ok' }),
    ).toMatchObject({ asked_at: build.at() });
    await buildLinkClick(build, { ...ids, link_id });
    await buildLinkClick(build, { ...ids, link_id });
    await buildAnnotation(build, { org_id: null });
    expect(await buildAnnotation(build, { org_id: null })).toMatchObject({ org_id: null });
    await buildMechanismCheck(build, { ...ids, task_id });
    expect(await buildMechanismCheck(build, { ...ids, task_id, result: 'fired' })).toMatchObject({
      checked_at: build.at(),
    });
    await buildReading(build, ids);
    for (const state of ['read', 'read_again'] as const) {
      expect(await buildReading(build, { ...ids, state })).toMatchObject({ state, read_at: build.at() });
    }
    for (const state of ['disputed', 'dismissed', 'acted', 'superseded'] as const) {
      expect(await buildInsight(build, { ...ids, state })).toMatchObject({ state });
    }
    const insight_ids = [(await buildInsight(build, ids)).id];
    const revision = { ...ids, campaign_id, insight_ids };
    await buildRevision(build, revision);
    for (const state of ['in_discussion', 'accepted', 'applied', 'rejected', 'expired'] as const) {
      expect(await buildRevision(build, { ...revision, state })).toMatchObject({ state });
    }
    expect(await buildRevision(build, { ...revision, origin: 'person' })).toMatchObject({
      default_action: 'wait',
    });
    expect(await buildRevision(build, { ...revision, discards_campaign: true })).toMatchObject({
      default_action: 'wait',
    });
  });
});
