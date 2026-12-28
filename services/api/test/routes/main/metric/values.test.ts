/** The numbers: `metric.get`, `metric.query`, `metric.lineage`, `metric.list` and `metric.annotation_list`. */
import { createTestApp, people, type TestApp } from '@superseo/api/testing';
import { orgFileKey } from '@superseo/api-contract/ports';
import {
  buildApproval,
  buildLink,
  buildPlacement,
  buildStandingApproval,
} from '@superseo/testing/builders/draft';
import {
  buildAnnotation,
  buildLinkClick,
  buildMetricSnapshot,
  buildMetricSource,
  buildSample,
} from '@superseo/testing/builders/measurement';
import { buildLead, buildLeadEvent } from '@superseo/testing/builders/outreach';
import { buildAgentTrial, buildTrackedQuery } from '@superseo/testing/builders/search_answers';
import { buildStoreExperiment } from '@superseo/testing/builders/stores_oss';
import { buildOpportunity, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  addDays,
  answers,
  before,
  daysOf,
  fill,
  oldProduct,
  org_id,
  prompts,
  run,
  searchConsole,
  today,
  window,
} from './world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const yesterday = window.to;
const get = (metric: string, product_id: string, more: object = {}) =>
  app.as.viewer.ok('metric.get', { metric, product_id, ...more });
const clicks = { metric_key: 'search.clicks', source: 'search_console' };
const impressions = { metric_key: 'search.impressions', source: 'search_console' };

describe('metric.list', () => {
  test('gives the catalog in its order, in pages, and one surface or some keys alone', async () => {
    const first = await app.as.viewer.ok('metric.list', { limit: 2 });
    expect(first.items.map(({ key }) => key)).toEqual(['search.clicks', 'search.impressions']);
    const second = await app.as.viewer.ok('metric.list', { limit: 2, cursor: first.next_cursor ?? '' });
    expect(second.items.map(({ key }) => key)).toEqual(['search.ctr', 'search.position']);
    expect(second.items[0]).toMatchObject({
      unit: 'rate',
      aggregation: 'ratio',
      floor: 100,
      sources: [{ source: 'search_console', name: 'Google Search Console', collector: 'search_console' }],
    });
    const stores = await app.as.viewer.ok('metric.list', { surface: 'stores', limit: 200 });
    expect(new Set(stores.items.map(({ surface }) => surface))).toEqual(new Set(['stores']));
    expect(stores.next_cursor).toBeNull();
    const some = await app.as.viewer.ok('metric.list', { metrics: ['outcome.demo_booked', 'cws.users'] });
    expect(some.items.map(({ key }) => key)).toEqual(['cws.users', 'outcome.*']);
  });

  test('refuses a key that no metric has, and a cursor of its own making', async () => {
    await expect(app.as.viewer.refused('metric.list', { metrics: ['search.love'] })).resolves.toMatchObject({
      reason: 'invalid',
    });
    await app.as.viewer.refused('metric.list', { cursor: 'nothing' });
  });
});

describe('a count', () => {
  test('is added up over 28 days and compared with the 28 before, with its source and its last day', async () => {
    const product = await oldProduct(app);
    const { source } = await searchConsole(app, product.id);
    const done = await run(app, source, { state: 'ok', covered_from: before.from, covered_to: yesterday });
    const by = { ...clicks, product_id: product.id, collector_run_id: done.id };
    await fill(app, daysOf(before), { ...by, value: 10 });
    await fill(app, daysOf(window), { ...by, value: 20 });
    const value = await get('search.clicks', product.id);
    expect(value).toMatchObject({
      window,
      previous_window: before,
      value: 560,
      previous: 280,
      difference: 280,
      percent_change: 1,
      change: 'up',
      state: 'ok',
      source: 'Google Search Console',
      last_day: yesterday,
      days_covered: 28,
      is_provisional: false,
    });
    expect(value.parts).toMatchObject([{ source: 'search_console', value: 560, previous: 280 }]);
    // The reference alone gives the same value.
    expect(await app.as.viewer.ok('metric.get', { lineage: value.lineage })).toEqual(value);
  });

  test('is compared with as many days as its source covers, and marks the days that may change', async () => {
    const product = await oldProduct(app);
    const by = { ...clicks, product_id: product.id };
    await fill(app, daysOf(before), { ...by, value: 10 });
    await fill(app, daysOf({ from: window.from, to: '2027-01-08' }), { ...by, value: 10 });
    await fill(app, ['2027-01-09'], { ...by, value: 10, provisional: true });
    expect(await get('search.clicks', product.id)).toMatchObject({
      value: 260,
      previous: 260,
      previous_window: { from: before.from, to: '2026-12-12' },
      change: 'within',
      last_day: '2027-01-09',
      days_covered: 26,
      is_provisional: true,
      parts: [{ provisional_days: 1 }],
    });
  });

  test('says no percentage and no change under 30, and compares nothing with days before its source began', async () => {
    const small = await oldProduct(app);
    await fill(app, [before.from], { ...clicks, product_id: small.id, value: 14 });
    await fill(app, [yesterday], { ...clicks, product_id: small.id, value: 23 });
    expect(await get('search.clicks', small.id)).toMatchObject({
      value: 23,
      difference: 9,
      percent_change: null,
      change: 'too_few',
    });
    const young = await oldProduct(app);
    await fill(app, daysOf({ from: '2026-12-10', to: yesterday }), {
      ...clicks,
      product_id: young.id,
      value: 10,
    });
    expect(await get('search.clicks', young.id)).toMatchObject({
      value: 280,
      previous: null,
      difference: null,
      change: 'not_compared',
      not_compared_because: 'no_earlier_data',
    });
  });

  test('is not compared across a gap or a break in what the source means', async () => {
    const product = await oldProduct(app);
    await fill(app, daysOf({ from: before.from, to: yesterday }), {
      ...clicks,
      product_id: product.id,
      value: 10,
    });
    const mark = { org_id, product_id: product.id, source: 'platform', ends_on: '2026-12-20' };
    await buildAnnotation(app.build, {
      ...mark,
      kind: 'gap',
      starts_on: '2026-12-18',
      subject: 'bing.clicks',
    });
    expect(await get('search.clicks', product.id)).toMatchObject({ change: 'within' });
    await buildAnnotation(app.build, {
      ...mark,
      kind: 'gap',
      starts_on: '2026-12-18',
      subject: 'search_console',
    });
    expect(await get('search.clicks', product.id)).toMatchObject({
      value: 280,
      difference: null,
      change: 'not_compared',
      not_compared_because: 'gap',
    });
  });

  test('never makes a zero of what the store withheld', async () => {
    const product = await oldProduct(app);
    const by = { metric_key: 'appstore.first_downloads', source: 'appstore_reports', product_id: product.id };
    await fill(app, ['2027-01-05', '2027-01-06'], { ...by, withheld: true });
    expect(await get('appstore.first_downloads', product.id)).toMatchObject({
      value: null,
      state: 'withheld',
      state_text: 'Under 5. The store withholds the value',
    });
    await fill(app, ['2027-01-07'], { ...by, value: 12 });
    expect(await get('appstore.first_downloads', product.id)).toMatchObject({
      value: 12,
      state: 'ok',
      state_text: '2 days withheld by the source and not counted',
      parts: [{ withheld_days: 2 }],
    });
  });

  test('takes the total of a source and not the sum of its splits, and the split where it is asked for', async () => {
    const product = await oldProduct(app);
    await searchConsole(app, product.id);
    const by = { ...clicks, product_id: product.id, day: yesterday };
    await buildMetricSnapshot(app.build, { org_id, ...by, value: 100 });
    await buildMetricSnapshot(app.build, { org_id, ...by, value: 60, dimensions: { country: 'de' } });
    await buildMetricSnapshot(app.build, { org_id, ...by, value: 30, dimensions: { country: 'us' } });
    expect(await get('search.clicks', product.id)).toMatchObject({ value: 100, dimensions: {} });
    expect(await get('search.clicks', product.id, { dimensions: { country: 'us' } })).toMatchObject({
      value: 30,
      dimensions: { country: 'us' },
    });
    const split = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      metrics: ['search.clicks'],
      by: 'country',
    });
    expect(split.items.map(({ dimensions, value }) => [dimensions.country, value])).toEqual([
      ['de', 60],
      ['us', 30],
    ]);
    const [germany] = split.items;
    expect(await app.as.viewer.ok('metric.get', { lineage: germany?.lineage ?? '' })).toMatchObject({
      value: 60,
    });
    const none = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      metrics: ['search.clicks'],
      by: 'device',
    });
    expect(none.items).toMatchObject([{ value: null, state: 'no_data' }]);
  });
});

describe('a running total', () => {
  test('says what it grew by, and a new release counts from nothing', async () => {
    const product = await oldProduct(app);
    const by = { metric_key: 'github.release_downloads', source: 'github', product_id: product.id };
    const of = (release: string, day: string, value: number) =>
      buildMetricSnapshot(app.build, { org_id, ...by, day, value, dimensions: { release } });
    await of('v1', '2026-11-10', 100);
    await of('v1', '2026-12-14', 150);
    await of('v1', yesterday, 180);
    await of('v2', '2027-01-04', 5);
    await of('v2', yesterday, 25);
    expect(await get('github.release_downloads', product.id)).toMatchObject({ value: 55, previous: 50 });
  });
});

describe('a last reading', () => {
  test('is not added up over days, and today counts for the window that ended yesterday', async () => {
    const product = await oldProduct(app);
    const by = { metric_key: 'github.stars', source: 'github', product_id: product.id };
    await fill(app, ['2026-12-10'], { ...by, value: 17 });
    await fill(app, ['2027-01-02'], { ...by, value: 20 });
    await fill(app, [today], { ...by, value: 23 });
    expect(await get('github.stars', product.id)).toMatchObject({
      value: 23,
      previous: 17,
      difference: 6,
      change: 'too_few',
      last_day: today,
    });
    expect(await get('github.stars', product.id, { window: 'prev' })).toMatchObject({ value: 17 });
  });

  test('is the same number under its reference on every later day', async () => {
    const product = await oldProduct(app);
    const by = { metric_key: 'github.stars', source: 'github', product_id: product.id };
    await fill(app, ['2026-12-10'], { ...by, value: 100 });
    await fill(app, [today], { ...by, value: 200 });
    const read = await get('github.stars', product.id);
    expect(read).toMatchObject({ value: 200, last_day: today });
    const insight = await app.as.member.ok('insight.save', {
      product_id: product.id,
      surface: 'oss',
      kind: 'change',
      sentence: 'Stars went from {before} to {now}.',
      slots: [
        { slot: 'before', lineage: read.lineage, value: 'before' },
        { slot: 'now', lineage: read.lineage, value: 'now' },
      ],
      evidence: [read.lineage],
      confidence: 'possible',
      confidence_reason: 'It rests on one source.',
    });
    const start = app.clock.now();
    try {
      app.clock.set(new Date(start.getTime() + 24 * 3_600_000));
      await fill(app, ['2027-01-13'], { ...by, value: 230 });
      expect(await app.as.viewer.ok('metric.get', { lineage: read.lineage })).toEqual(read);
      expect(await app.as.viewer.ok('metric.lineage', { lineage: read.lineage })).toMatchObject({
        value: { value: 200 },
      });
      expect(await app.as.viewer.ok('insight.get', { insight_id: insight.id })).toMatchObject({
        sentence: 'Stars went from 100 to 200.',
        slots: [
          { number: 100, was_revised: false },
          { number: 200, was_revised: false },
        ],
        evidence_opened: [{ value: { value: 200 } }],
      });
      expect(await get('github.stars', product.id)).toMatchObject({ value: 230 });
    } finally {
      app.clock.set(start);
    }
    // A reading of a day that is not the next one belongs to another window.
    const forged = read.lineage.replace(`read_to=${today}`, 'read_to=2027-02-01');
    expect(forged).not.toBe(read.lineage);
    expect(await app.as.viewer.refused('metric.get', { lineage: forged })).toMatchObject({
      reason: 'invalid',
      field: 'lineage',
    });
  });

  test('has one value for each store when it cannot be added up, and asks which one is meant', async () => {
    const product = await oldProduct(app);
    const by = { metric_key: 'store.rating', source: 'store', product_id: product.id, day: yesterday };
    await buildMetricSnapshot(app.build, { org_id, ...by, value: 4.5, dimensions: { store: 'app_store' } });
    await buildMetricSnapshot(app.build, { org_id, ...by, value: 3.9, dimensions: { store: 'google_play' } });
    const all = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      metrics: ['store.rating'],
    });
    expect(all.items.map(({ value }) => value)).toEqual([4.5, 3.9]);
    await expect(
      app.as.viewer.refused('metric.get', { metric: 'store.rating', product_id: product.id }),
    ).resolves.toMatchObject({ reason: 'invalid' });
    expect(await get('store.rating', product.id, { dimensions: { store: 'google_play' } })).toMatchObject({
      value: 3.9,
    });
  });
});

describe('a rate', () => {
  test('is made of its two counts, with a range from 100 and the counts alone under it', async () => {
    const product = await oldProduct(app);
    const by = { product_id: product.id };
    await fill(app, [before.from], { ...clicks, ...by, value: 9 });
    await fill(app, [before.from], { ...impressions, ...by, value: 38 });
    await fill(app, [yesterday], { ...clicks, ...by, value: 50 });
    await fill(app, [yesterday], { ...impressions, ...by, value: 1_000 });
    const now = await get('search.ctr', product.id);
    expect(now).toMatchObject({ value: 0.05, count: 50, base: 1_000, change: 'too_few', previous: null });
    expect(now.low).toBeCloseTo(0.0399, 3);
    expect(now.high).toBeCloseTo(0.0626, 3);
    expect(await get('search.ctr', product.id, { window: 'prev' })).toMatchObject({
      value: null,
      count: 9,
      base: 38,
      state: 'under_floor',
      state_text: 'Under 100 in its base, so no rate is shown',
    });
  });

  test('changes only when the range of the difference leaves out zero', async () => {
    const product = await oldProduct(app);
    const by = { product_id: product.id };
    await fill(app, [before.from, yesterday], { ...impressions, ...by, value: 1_000 });
    await fill(app, [before.from], { ...clicks, ...by, value: 50 });
    await fill(app, [yesterday], { ...clicks, ...by, value: 90 });
    const value = await get('search.ctr', product.id);
    expect(value).toMatchObject({ change: 'up' });
    expect(value.difference).toBeCloseTo(0.04);
    expect(value.difference_low).toBeGreaterThan(0);
  });

  test('weighs a position by its impressions', async () => {
    const product = await oldProduct(app);
    const by = { product_id: product.id };
    const position = { metric_key: 'search.position', source: 'search_console', ...by };
    await fill(app, ['2027-01-10'], { ...position, value: 10 });
    await fill(app, [yesterday], { ...position, value: 4 });
    await fill(app, ['2027-01-10'], { ...impressions, ...by, value: 100 });
    await fill(app, [yesterday], { ...impressions, ...by, value: 300 });
    expect(await get('search.position', product.id)).toMatchObject({ value: 5.5, base: 400 });
  });

  test('says that a position moved only when its days say so', async () => {
    const put = async (was: (n: number) => number, is: (n: number) => number, days = 28) => {
      const product = await oldProduct(app);
      const by = { source: 'search_console', product_id: product.id };
      for (const [all, of] of [
        [daysOf(before), was],
        [daysOf(window), is],
      ] as const) {
        for (const [n, day] of all.slice(0, days).entries()) {
          await fill(app, [day], { ...by, metric_key: 'search.position', value: of(n) });
          await fill(app, [day], { ...by, metric_key: 'search.impressions', value: 50 });
        }
      }
      return get('search.position', product.id);
    };
    const better = await put(
      (n) => 9 + (n % 3),
      (n) => 5 + (n % 3),
    );
    expect(better).toMatchObject({ change: 'down' });
    expect(better.difference_high).toBeLessThan(0);
    expect(better.difference_low).toBeLessThan(better.difference ?? 0);
    expect(
      await put(
        (n) => 5 + (n % 10),
        (n) => 5 + ((n + 3) % 10),
      ),
    ).toMatchObject({ change: 'within' });
    // 200 impressions are enough for a position. Four days are not enough for a change of it.
    expect(
      await put(
        () => 9,
        () => 5,
        4,
      ),
    ).toMatchObject({ value: 5, previous: 9, change: 'too_few' });
  });

  test('over two stores says that it is two definitions', async () => {
    const product = await oldProduct(app);
    const put = (metric_key: string, source: string, value: number) =>
      fill(app, [yesterday], { metric_key, source, value, product_id: product.id });
    await put('appstore.first_downloads', 'appstore_reports', 30);
    await put('appstore.page_views', 'appstore_reports', 300);
    await put('play.installs', 'play_reports', 30);
    await put('play.listing_visitors', 'play_reports', 100);
    expect(await get('store.page_to_install', product.id)).toMatchObject({
      value: 0.15,
      count: 60,
      base: 400,
      state_text: 'Two stores, two definitions',
      parts: [{ value: 0.1 }, { value: 0.3 }],
    });
    expect(
      await get('store.page_to_install', product.id, { dimensions: { store: 'google_play' } }),
    ).toMatchObject({ value: 0.3 });
  });
});

describe('a number that is not there says why', () => {
  test('not connected, turned off, late or no data yet', async () => {
    const product = await oldProduct(app);
    const stateOf = async () => (await get('search.clicks', product.id)).state;
    expect(await stateOf()).toBe('not_connected');
    const source = { org_id, product_id: product.id, source: 'search_console' };
    await buildMetricSource(app.build, { ...source, is_on: false });
    expect(await stateOf()).toBe('turned_off');
    await buildMetricSource(app.build, source);
    expect(await stateOf()).toBe('no_data');
    await buildMetricSource(app.build, { ...source, state: 'late', state_reason: 'It did not answer' });
    expect(await stateOf()).toBe('late');
    await fill(app, ['2027-01-03'], { ...clicks, product_id: product.id, value: 40 });
    expect(await get('search.clicks', product.id)).toMatchObject({
      value: 40,
      state: 'late',
      state_text: 'The source did not answer since its last day, 2027-01-03',
    });
  });
});

describe('the platform counts its own records', () => {
  test('visits come from Analytics or from the short link, and are never both', async () => {
    const product = await oldProduct(app);
    const link = await buildLink(app.build, { org_id, product_id: product.id, form: 'short' });
    await buildLinkClick(app.build, {
      org_id,
      product_id: product.id,
      link_id: link.id,
      day: yesterday,
      clicks: 12,
      clicks_automatic: 2,
    });
    expect(await get('placement.visits', product.id)).toMatchObject({
      value: 10,
      source: "The platform's own records",
    });
    await fill(app, [yesterday], {
      metric_key: 'placement.visits',
      source: 'analytics',
      product_id: product.id,
      value: 8,
    });
    expect(await get('placement.visits', product.id)).toMatchObject({
      value: 8,
      source: 'Google Analytics',
      beside: [{ name: 'short_link_clicks', value: 10 }],
    });
  });

  test('adds the clicks of short links that Analytics says nothing of', async () => {
    const product = await oldProduct(app);
    const by = { org_id, product_id: product.id };
    const [short, tagged] = [
      await buildLink(app.build, { ...by, form: 'short' }),
      await buildLink(app.build, { ...by, form: 'tagged' }),
    ];
    const clicked = (link_id: string, clicks_: number) =>
      buildLinkClick(app.build, { ...by, link_id, day: yesterday, clicks: clicks_, clicks_automatic: 0 });
    await clicked(short.id, 10);
    const counted = (tag: string, value: number) =>
      buildMetricSnapshot(app.build, {
        ...by,
        metric_key: 'placement.visits',
        source: 'analytics',
        day: yesterday,
        dimensions: { tag },
        value,
      });
    await counted(tagged.tag, 8);
    expect(await get('placement.visits', product.id)).toMatchObject({
      value: 18,
      parts: [
        { source: 'analytics', value: 8 },
        { source: 'platform', value: 10 },
      ],
      beside: [],
    });
    const { items } = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      metrics: ['placement.visits'],
      by: 'tag',
    });
    expect(new Map(items.map(({ dimensions, value }) => [dimensions.tag, value]))).toEqual(
      new Map([
        [tagged.tag, 8],
        [short.tag, 10],
      ]),
    );
    // The clicks of a link that Analytics does count are the same visits.
    const both = await buildLink(app.build, { ...by, form: 'short' });
    await clicked(both.id, 5);
    await counted(both.tag, 4);
    expect(await get('placement.visits', product.id)).toMatchObject({
      value: 22,
      beside: [{ name: 'short_link_clicks', value: 5 }],
    });
  });

  test('says of a split that it does not have that it has none, and not that it is zero', async () => {
    const product = await oldProduct(app);
    const unknown = await get('ops.released_standing', product.id, { dimensions: { weather: 'rain' } });
    expect(unknown).toMatchObject({ value: null, state_text: 'This number is not split by weather' });
    const by = async (key: string) =>
      (
        await app.as.viewer.ok('metric.query', {
          product_id: product.id,
          metrics: ['ops.released_standing', 'conversations.started'],
          by: key,
        })
      ).items;
    expect(await by('weather')).toMatchObject([{ value: null }, { value: null }]);
    expect(await by('kind')).toMatchObject([
      { metric: 'conversations.started', value: null },
      { metric: 'ops.released_standing', value: 0, state: 'ok' },
    ]);
    expect(await get('conversations.started', product.id, { dimensions: { through: 'mail' } })).toMatchObject(
      { value: 0, state: 'ok' },
    );
  });

  test('counts who answered once under a placement and once in a mail thread', async () => {
    const product = await oldProduct(app);
    const by = { org_id, product_id: product.id };
    const venue = await buildVenue(app.build);
    const placement = await buildPlacement(app.build, { ...by, venue_id: venue.id });
    const reply = (author_handle: string, more = {}) =>
      buildOpportunity(app.build, {
        ...by,
        venue_id: venue.id,
        placement_id: placement.id,
        origin: 'reply',
        author_handle,
        posted_at: new Date('2027-01-05T10:00:00Z'),
        ...more,
      });
    await reply('ann');
    await reply('ann');
    await reply('ben');
    await reply('mod', { reply_kind: 'moderator_note' });
    const lead = await buildLead(app.build, by);
    const event = {
      org_id,
      lead_id: lead.id,
      kind: 'reply_received',
      happened_at: new Date('2027-01-06T10:00:00Z'),
    };
    await buildLeadEvent(app.build, { ...event, reply_kind: 'out_of_office' });
    await buildLeadEvent(app.build, { ...event, reply_kind: 'interested' });
    await buildLeadEvent(app.build, { ...event, reply_kind: 'interested' });
    expect(await get('conversations.started', product.id)).toMatchObject({
      value: 3,
      previous: 0,
      state: 'ok',
    });
    expect(await get('conversations.started', product.id, { dimensions: { through: 'mail' } })).toMatchObject(
      { value: 1 },
    );
    const quiet = await oldProduct(app);
    expect(await get('conversations.started', quiet.id)).toMatchObject({ value: 0, state: 'ok' });
  });

  test('adds an outcome of a lead to one that a person entered, and names each type', async () => {
    const product = await oldProduct(app);
    const lead = await buildLead(app.build, { org_id, product_id: product.id });
    await buildLeadEvent(app.build, {
      org_id,
      lead_id: lead.id,
      kind: 'outcome_recorded',
      outcome_type: 'demo_booked',
      outcome_on: '2027-01-08',
      happened_at: new Date('2027-01-11T10:00:00Z'),
      actor_kind: 'person',
      done_by: people.dana.membershipId,
      note: 'She called back',
    });
    await fill(app, ['2027-01-09'], {
      metric_key: 'outcome.demo_booked',
      source: 'person',
      product_id: product.id,
      value: 2,
    });
    expect(await get('outcome.demo_booked', product.id)).toMatchObject({
      value: 3,
      name: 'Demo booked',
      source: `Entered by ${people.dana.name}, 11 Jan`,
    });
    const all = await app.as.viewer.ok('metric.query', { product_id: product.id, surface: 'measure' });
    expect(all.items.map(({ metric }) => metric)).toContain('outcome.demo_booked');
    const named = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      metrics: ['outcome.*'],
    });
    expect(named.items).toMatchObject([{ metric: 'outcome.demo_booked', value: 3 }]);
  });

  test('knows how long requests waited, with those that nobody answered beside it', async () => {
    const product = await oldProduct(app);
    const by = { org_id, product_id: product.id, created_at: new Date('2027-01-05T08:00:00Z') };
    const answered = (hours: number) =>
      buildApproval(app.build, {
        ...by,
        state: 'sent_back',
        decision_note: 'Shorter',
        decided_by: people.dana.membershipId,
        decided_channel: 'app',
        decided_session_id: org_id,
        decided_at: new Date(Date.parse('2027-01-05T08:00:00Z') + hours * 3_600_000),
      });
    await answered(2);
    await answered(6);
    await answered(30);
    await buildApproval(app.build, { ...by, state: 'expired', expired_at: new Date('2027-01-08T08:00:00Z') });
    expect(await get('ops.request_wait_hours', product.id)).toMatchObject({
      value: 6,
      count: 3,
      beside: [
        { name: 'expired', value: 1 },
        { name: 'withdrawn', value: 0 },
      ],
    });
  });

  test('counts what left under a standing approval, for a product and for the whole organization', async () => {
    const product = await oldProduct(app);
    const venue = await buildVenue(app.build);
    const by = { org_id, product_id: product.id };
    const standing = await buildStandingApproval(app.build, { ...by, venue_id: venue.id });
    await buildApproval(app.build, {
      ...by,
      kind: 'standing',
      standing_approval_id: standing.id,
      waits_because: null,
      state: 'used',
      second_reader: 'agreed',
      leaves_at: new Date('2027-01-07T08:00:00Z'),
      use_by: new Date('2027-01-08T08:00:00Z'),
      used_at: new Date('2027-01-07T08:00:00Z'),
    });
    expect(await get('ops.released_standing', product.id)).toMatchObject({ value: 1, previous: 0 });
    const whole = await app.as.viewer.ok('metric.get', { metric: 'ops.released_standing' });
    expect(whole.product_id).toBeNull();
    expect(whole.value).toBeGreaterThanOrEqual(1);
  });

  test('shows a place that was read, and leaves out one that Search Console contradicts', async () => {
    const product = await oldProduct(app);
    const query = await buildTrackedQuery(app.build, { org_id, product_id: product.id, text: 'drum plugin' });
    const place = (position: number, day: string, more = {}) =>
      buildSample(app.build, {
        org_id,
        product_id: product.id,
        kind: 'web_rank',
        tracked_query_id: query.id,
        state: 'ok',
        position,
        confirmed: true,
        asked_at: new Date(`${day}T10:00:00Z`),
        sampled_at: new Date(`${day}T10:00:00Z`),
        ...more,
      });
    await place(7, '2026-12-10');
    await place(5, '2027-01-05');
    await place(2, '2027-01-09', { flagged: true });
    const { items } = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      metrics: ['search.rank'],
    });
    expect(items).toMatchObject([
      { value: 5, previous: 7, dimensions: { query: 'drum plugin' }, is_provisional: false },
    ]);
  });

  test('says that a place changed once both readings were seen on two days', async () => {
    const product = await oldProduct(app);
    const changeOf = async (was: number, is: number, more: object = {}) => {
      const text = `query ${app.build.next()}`;
      const query = await buildTrackedQuery(app.build, { org_id, product_id: product.id, text });
      for (const [position, day, rest] of [
        [was, '2026-12-10', {}],
        [is, '2027-01-05', more],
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
          ...rest,
        });
      }
      const { items } = await app.as.viewer.ok('metric.query', {
        product_id: product.id,
        metrics: ['search.rank'],
        dimensions: { query: text },
      });
      return items[0]?.change;
    };
    expect(await changeOf(9, 4)).toBe('down');
    expect(await changeOf(4, 9)).toBe('up');
    expect(await changeOf(4, 4)).toBe('within');
    expect(await changeOf(9, 4, { confirmed: false })).toBeNull();
    // Nothing is concluded from below the first page. Into it is a change.
    expect(await changeOf(40, 25)).toBeNull();
    expect(await changeOf(14, 8)).toBe('down');
  });

  test('writes trials as so many of so many', async () => {
    const product = await oldProduct(app);
    const trial = (agent: string, result: string, day: string) =>
      buildAgentTrial(app.build, {
        org_id,
        product_id: product.id,
        agent,
        result,
        started_at: new Date(`${day}T09:00:00Z`),
        finished_at: new Date(`${day}T10:00:00Z`),
      });
    await trial('a', 'stopped', '2027-01-04');
    await trial('a', 'succeeded', '2027-01-06');
    await trial('b', 'stopped', '2027-01-06');
    expect(await get('agents.completed', product.id)).toMatchObject({ value: 1, count: 1, base: 2 });
  });
});

describe('shares of AI answers', () => {
  test('are counts under 10 needs, and a share with its range from 10', async () => {
    const few = await oldProduct(app);
    await answers(app, few.id, await prompts(app, few.id, 2), '2027-01-05', () => 4);
    expect(await get('answers.named', few.id)).toMatchObject({
      value: null,
      count: 32,
      base: 64,
      low: null,
      state: 'under_floor',
    });

    const product = await oldProduct(app);
    const asked = await prompts(app, product.id, 10);
    await answers(app, product.id, asked, '2026-12-01', (need) => (need % 2 === 0 ? 1 : 2));
    await answers(app, product.id, asked, '2027-01-05', (need) => (need % 2 === 0 ? 5 : 6));
    const value = await get('answers.named', product.id);
    expect(value).toMatchObject({ count: 220, base: 320, value: 0.6875, change: 'up', state: 'ok' });
    expect(value.low).toBeLessThan(0.6875);
    expect(value.high).toBeGreaterThan(0.6875);
    expect(value.difference).toBeCloseTo(0.5);
    expect(value.parts).toHaveLength(4);
    // The draw has a fixed seed, so the same answers always have the same range.
    expect(await get('answers.named', product.id)).toEqual(value);

    const engine = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      metrics: ['answers.named'],
      by: 'engine',
    });
    expect(engine.items.map(({ dimensions }) => dimensions.engine)).toEqual([
      'chatgpt',
      'claude',
      'gemini',
      'perplexity',
    ]);
    const one = await get('answers.named', product.id, {
      dimensions: { engine: 'chatgpt', prompt: asked[0]?.id ?? '' },
    });
    expect(one).toMatchObject({ count: 5, base: 8, value: 0.625 });

    // AI Overviews are part of a results page: apart, and never in the figure over the assistants.
    await answers(app, product.id, asked, '2027-01-06', () => 0, ['ai_overviews']);
    expect(await get('answers.named', product.id)).toMatchObject({ base: 320 });
    expect(await get('answers.named', product.id, { dimensions: { engine: 'ai_overviews' } })).toMatchObject({
      count: 0,
      base: 80,
      value: 0,
    });

    // A new model starts a new baseline for its engine.
    await buildAnnotation(app.build, {
      org_id: null,
      kind: 'engine_release',
      subject: 'chatgpt',
      starts_on: '2026-12-28',
    });
    expect(await get('answers.named', product.id)).toMatchObject({
      change: 'not_compared',
      not_compared_because: 'engine_release',
    });
  }, 60_000);

  test('auto-splits cloud and runner answers instead of pooling them', async () => {
    const { buildPromptSet, buildSampleRound } = await import('@superseo/testing/builders/search_answers');
    const product = await oldProduct(app);
    const asked = await prompts(app, product.id, 1);
    const set = await buildPromptSet(app.build, {
      org_id,
      product_id: product.id,
      setting: { set: app.build.next() },
    });
    const round = await buildSampleRound(app.build, {
      org_id,
      product_id: product.id,
      prompt_set_id: set.id,
    });
    const at = new Date('2027-01-05T10:00:00Z');
    for (const [place, hits] of [
      ['cloud', 6],
      ['runner', 2],
    ] as const) {
      for (let i = 0; i < 8; i += 1) {
        await app.build.row('samples', {
          org_id,
          product_id: product.id,
          kind: 'ai_answer',
          state: 'ok',
          engine: 'chatgpt',
          interface: 'consumer',
          prompt_id: asked[0]?.id ?? '',
          round_id: round.id,
          run_no: i + 1 + (place === 'runner' ? 8 : 0),
          in_headline: true,
          named: i < hits,
          named_first: false,
          reader_version: 'v1',
          setting: { country: 'US', place },
          asked_at: at,
          sampled_at: at,
        });
      }
    }
    const read = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      metrics: ['answers.named'],
    });
    expect(read.items).toHaveLength(2);
    expect(read.items.map((item) => [item.dimensions.place, item.count, item.base])).toEqual([
      ['cloud', 6, 8],
      ['runner', 2, 8],
    ]);
  });
});

describe('metric.query', () => {
  test('gives what there is, by product and catalog, and the second page goes on after the first', async () => {
    const product = await oldProduct(app);
    await fill(app, [yesterday], { ...clicks, product_id: product.id, value: 40 });
    await fill(app, [yesterday], { ...impressions, product_id: product.id, value: 400 });
    const all = await app.as.viewer.ok('metric.query', { product_id: product.id, surface: 'search' });
    expect(all.items.map(({ metric }) => metric)).toEqual([
      'search.clicks',
      'search.impressions',
      'search.ctr',
      'search.position',
    ]);
    const first = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      surface: 'search',
      limit: 3,
    });
    const second = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      surface: 'search',
      limit: 3,
      cursor: first.next_cursor ?? '',
    });
    expect([...first.items, ...second.items]).toEqual(all.items);
    expect(second.next_cursor).toBeNull();
    expect(all).toMatchObject({ window, previous_window: before });
  });

  test('draws days or weeks, and leaves out a day with no value', async () => {
    const product = await oldProduct(app);
    await fill(app, [window.from, '2026-12-16', yesterday], { ...clicks, product_id: product.id, value: 40 });
    const ask = async (series: 'day' | 'week') =>
      (
        await app.as.viewer.ok('metric.query', {
          product_id: product.id,
          metrics: ['search.clicks'],
          series,
          compare: 'none',
        })
      ).items[0];
    expect((await ask('day'))?.series?.map(({ day }) => day)).toEqual([window.from, '2026-12-16', yesterday]);
    const weeks = await ask('week');
    expect(weeks?.series?.map(({ day, value }) => [day, value])).toEqual([
      [window.from, 80],
      [addDays(window.from, 21), 40],
    ]);
    expect(weeks).toMatchObject({ previous: null, previous_window: null, change: null });
  });

  test('takes two dates, and refuses a window that ends before it begins or is too long', async () => {
    const product = await oldProduct(app);
    await fill(app, ['2027-01-04', '2027-01-05'], { ...clicks, product_id: product.id, value: 40 });
    const { items } = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      metrics: ['search.clicks'],
      window: '2027-01-05_2027-01-06',
    });
    expect(items).toMatchObject([{ value: 40, previous_window: { from: '2027-01-03', to: '2027-01-03' } }]);
    for (const wrong of ['2027-01-06_2027-01-05', '2020-01-01_2027-01-05', '2027-02-30_2027-03-02', '7d']) {
      await expect(app.as.viewer.refused('metric.query', { window: wrong })).resolves.toMatchObject({
        reason: 'invalid',
      });
    }
  });

  test('shows no result of a listing test before its date, to anybody', async () => {
    const product = await oldProduct(app);
    const by = { org_id, product_id: product.id };
    const early = await buildStoreExperiment(app.build, { ...by, state: 'running' });
    const value = {
      metric_key: 'play.listing_ctr',
      source: 'play_console_screen',
      product_id: product.id,
      value: 0.3,
      dimensions: { experiment: early.id, variant: 'a' },
    };
    await fill(app, [yesterday], value);
    const ask = async () =>
      (
        await app.as.owner.ok('metric.query', {
          product_id: product.id,
          metrics: ['play.listing_ctr'],
          by: 'variant',
        })
      ).items.map((item) => item.value);
    expect(await ask()).toEqual([null]);
    const ripe = await buildStoreExperiment(app.build, { ...by, state: 'ended', locale: 'de-DE' });
    await fill(app, [yesterday], { ...value, dimensions: { experiment: ripe.id, variant: 'b' } });
    expect(await ask()).toEqual([0.3]);
  });

  test('gives an agent of one product the numbers of that product alone', async () => {
    const [mine, other] = [await oldProduct(app), await oldProduct(app)];
    await fill(app, [yesterday], { ...clicks, product_id: mine.id, value: 40 });
    await fill(app, [yesterday], { ...clicks, product_id: other.id, value: 41 });
    const analyst = await app.platformAgent('analyst', { productId: mine.id });
    const { items } = await analyst.ok('metric.query', { metrics: ['search.clicks'] });
    expect(items.map(({ product_id }) => product_id)).toEqual([mine.id]);
    const { lineage } = await get('search.clicks', other.id);
    await analyst.refused('metric.get', { lineage });
  });
});

describe('metric.lineage', () => {
  test('opens a value down to the rows of the raw file', async () => {
    const product = await oldProduct(app);
    const { source } = await searchConsole(app, product.id, {
      next_run_at: new Date('2027-01-13T04:00:00Z'),
    });
    const key = orgFileKey(org_id, 'raw', `lineage-${product.id}`);
    const part = `${key}/1`;
    const put = (name: string, body: unknown) =>
      app.fakes.files.files.put({
        key: name,
        body: Buffer.from(JSON.stringify(body)),
        content_type: 'application/json',
      });
    await put(part, {
      request: { method: 'POST', url: 'https://searchconsole.example/query' },
      response: { status: 200, headers: {}, json: { rows: [{ keys: ['2027-01-10'], clicks: 41 }] } },
    });
    await put(key, {
      provider: 'google_search_console',
      method: 'search_rows',
      taken_at: '2027-01-12T04:00:00.000Z',
      parts: [part],
    });
    const done = await run(app, source, {
      state: 'ok',
      covered_from: '2027-01-08',
      covered_to: yesterday,
      rows_read: 4,
      raw_file_key: key,
      raw_file_bytes: 300,
    });
    const by = { org_id, ...clicks, product_id: product.id, collector_run_id: done.id };
    const old = await buildMetricSnapshot(app.build, {
      ...by,
      day: '2027-01-10',
      value: 38,
      provisional: true,
    });
    await buildMetricSnapshot(app.build, {
      ...by,
      day: '2027-01-10',
      value: 41,
      supersedes: old.id,
      raw_row: 1,
    });
    await buildMetricSnapshot(app.build, { ...by, day: yesterday, value: 9, provisional: true });
    await buildAnnotation(app.build, {
      org_id,
      product_id: product.id,
      kind: 'page_live',
      starts_on: '2027-01-02',
    });
    await buildAnnotation(app.build, {
      org_id,
      product_id: product.id,
      kind: 'page_live',
      starts_on: '2027-01-02',
      subject: 'https://pad.dev/another',
    });
    const { lineage } = await get('search.clicks', product.id);
    const answer = await app.as.viewer.call('metric.lineage', { lineage });
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        value: { value: 50, lineage },
        definition: { key: 'search.clicks' },
        parts: [
          {
            source: 'search_console',
            time_zone: 'UTC',
            superseded: 1,
            days: [
              { day: '2027-01-10', value: 41, raw_row: 1, run_id: done.id },
              { day: yesterday, value: 9, is_provisional: true },
            ],
          },
        ],
        runs: [{ id: done.id, rows_read: 4, state: 'ok' }],
        runs_in_window: 1,
        raw: [
          {
            run_id: done.id,
            size_bytes: 300,
            rows_shown: 1,
            files: [{ link: expect.stringContaining('http') }],
          },
        ],
        freshness: { last_day: yesterday, final_to: '2027-01-10' },
        corrections: [
          { day: '2027-01-10', old: 38, new: 41, why: 'The source revised a day that was not final yet' },
        ],
        marks: [{ kind: 'page_live', subject: '' }],
      },
      outside: [{ from: 'raw_file', text: '{"keys":["2027-01-10"],"clicks":41}' }],
    });
    const { data } = answer as { data: { steps: { text: string; count: number | null }[] } };
    expect(data.steps).toEqual([
      { text: 'Read the rows that the sources sent', count: 4 },
      { text: 'Kept the current values of this product and window', count: 2 },
      { text: 'Added them up', count: null },
      { text: 'Marked the days that the source may still revise as provisional', count: 1 },
    ]);
    expect(answer).toMatchObject({
      show: { result: { screen: 'NumberLineage', params: { metric: 'search.clicks' } } },
    });
  });

  test('says that a raw file was removed, and still has the values', async () => {
    const product = await oldProduct(app);
    const { source } = await searchConsole(app, product.id);
    const done = await run(app, source, {
      state: 'ok',
      covered_from: yesterday,
      covered_to: yesterday,
      raw_file_key: orgFileKey(org_id, 'raw', `gone-${product.id}`),
      raw_file_deleted_at: app.clock.now(),
    });
    await fill(app, [yesterday], { ...clicks, product_id: product.id, value: 40, collector_run_id: done.id });
    const data = await app.as.viewer.ok('metric.lineage', {
      metric: 'search.clicks',
      product_id: product.id,
    });
    expect(data.raw).toMatchObject([{ files: [], rows_shown: 0, deleted_at: expect.any(String) }]);
    expect(data.value.value).toBe(40);
  });

  test('names the records behind a number of the platform and the answers behind a share', async () => {
    const product = await oldProduct(app);
    const lead = await buildLead(app.build, { org_id, product_id: product.id });
    const event = await buildLeadEvent(app.build, { org_id, lead_id: lead.id, kind: 'outcome_recorded' });
    const outcome = await app.as.viewer.ok('metric.lineage', {
      metric: 'outcome.demo_booked',
      product_id: product.id,
      window: `2027-01-01_${today}`,
    });
    expect(outcome.records).toMatchObject([{ kind: 'lead_event', id: event.id, value: 1 }]);
    await answers(app, product.id, await prompts(app, product.id, 1), '2027-01-05', () => 3, ['claude']);
    const share = await app.as.viewer.ok('metric.lineage', {
      metric: 'answers.named',
      product_id: product.id,
    });
    expect(share.records).toHaveLength(8);
    expect(share.records.filter(({ value }) => value === 1)).toHaveLength(3);
  });

  test('keeps answer lineage cells split by country and place, and includes pass-1 matches in answers.named', async () => {
    const { buildPromptSet, buildSampleRound } = await import('@superseo/testing/builders/search_answers');
    const product = await oldProduct(app);
    const [promptRow] = await prompts(app, product.id, 1);
    const promptId = promptRow?.id ?? '';
    const set = await buildPromptSet(app.build, {
      org_id,
      product_id: product.id,
      setting: { set: app.build.next() },
    });
    const round = await buildSampleRound(app.build, {
      org_id,
      product_id: product.id,
      prompt_set_id: set.id,
    });
    const day = new Date('2027-01-05T12:00:00Z');
    const makeSample = (place: string, country: string, named: boolean, pass2: boolean) =>
      buildSample(app.build, {
        org_id,
        product_id: product.id,
        prompt_id: promptId,
        round_id: round.id,
        kind: 'ai_answer',
        engine: 'claude',
        state: 'ok',
        in_headline: true,
        interface: 'consumer',
        setting: JSON.stringify({ country, place, language: 'en' }),
        sampled_at: day,
        named,
        named_first: pass2 ? named : null,
        reader_version: pass2 ? 'v1' : null,
      });

    // 4 cloud + 4 runner on the same prompt/engine/country: each place cell is thin (< 6), never merged into 8.
    const thinProduct = await oldProduct(app);
    const [thinPromptRow] = await prompts(app, thinProduct.id, 1);
    const thinPrompt = thinPromptRow?.id ?? '';
    const thinSet = await buildPromptSet(app.build, {
      org_id,
      product_id: thinProduct.id,
      setting: { set: app.build.next() },
    });
    const thinRound = await buildSampleRound(app.build, {
      org_id,
      product_id: thinProduct.id,
      prompt_set_id: thinSet.id,
    });
    for (const place of ['cloud', 'runner']) {
      for (let i = 0; i < 4; i += 1) {
        await buildSample(app.build, {
          org_id,
          product_id: thinProduct.id,
          prompt_id: thinPrompt,
          round_id: thinRound.id,
          kind: 'ai_answer',
          engine: 'claude',
          state: 'ok',
          in_headline: true,
          interface: 'consumer',
          setting: JSON.stringify({ country: 'US', place, language: 'en' }),
          sampled_at: day,
          named: true,
          named_first: true,
          reader_version: 'v1',
        });
      }
    }
    // Without place, metric.lineage refuses to pool cloud and runner.
    await expect(
      app.as.viewer.refused('metric.lineage', { metric: 'answers.named', product_id: thinProduct.id }),
    ).resolves.toMatchObject({ reason: 'invalid', field: 'dimensions' });
    // Each place cell has only 4 runs (< 6), so neither returns samples.
    for (const place of ['cloud', 'runner']) {
      const thinLineage = await app.as.viewer.ok('metric.lineage', {
        metric: 'answers.named',
        product_id: thinProduct.id,
        dimensions: { country: 'US', place },
      });
      expect(thinLineage.records).toEqual([]);
    }

    // 6 cloud (2 without pass 2) + 6 runner (different country DE): querying US/cloud returns only those 6.
    for (let i = 0; i < 6; i += 1) await makeSample('cloud', 'US', i < 3, i < 4);
    for (let i = 0; i < 6; i += 1) await makeSample('runner', 'DE', i < 5, true);

    const cloudNamed = await app.as.viewer.ok('metric.lineage', {
      metric: 'answers.named',
      product_id: product.id,
      dimensions: { country: 'US', place: 'cloud' },
    });
    expect(cloudNamed.records).toHaveLength(6);
    expect(cloudNamed.records.filter(({ value }) => value === 1)).toHaveLength(3);
    expect(
      cloudNamed.records.every(
        ({ dimensions }) => dimensions.country === 'US' && dimensions.place === 'cloud',
      ),
    ).toBe(true);

    // answers.named_first requires pass 2, leaving only 4 cloud samples (thin < 6).
    const cloudFirst = await app.as.viewer.ok('metric.lineage', {
      metric: 'answers.named_first',
      product_id: product.id,
      dimensions: { country: 'US', place: 'cloud' },
    });
    expect(cloudFirst.records).toEqual([]);

    const runnerNamed = await app.as.viewer.ok('metric.lineage', {
      metric: 'answers.named',
      product_id: product.id,
      dimensions: { country: 'DE', place: 'runner' },
    });
    expect(runnerNamed.records).toHaveLength(6);
    expect(
      runnerNamed.records.every(
        ({ dimensions }) => dimensions.country === 'DE' && dimensions.place === 'runner',
      ),
    ).toBe(true);
  });

  test('refuses a reference that is none, one that comes with a window, and a number of no product', async () => {
    const product = await oldProduct(app);
    const { lineage } = await get('search.clicks', product.id);
    for (const input of [
      { lineage: 'search.clicks' },
      { lineage, window: '28d' as const },
      {},
      { metric: 'search.clicks' },
      { metric: 'search.love', product_id: product.id },
    ]) {
      await expect(app.as.viewer.refused('metric.lineage', input)).resolves.toMatchObject({
        reason: 'invalid',
      });
    }
    const another = await oldProduct(app);
    await expect(
      app.as.viewer.refused('metric.lineage', { lineage, product_id: another.id }),
    ).resolves.toMatchObject({ reason: 'not_found' });
    await expect(app.other.refused('metric.lineage', { lineage })).resolves.toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('metric.annotation_list', () => {
  test('gives the marks of a product, a subject, a kind and a period, with those on everything', async () => {
    const [mine, other] = [await oldProduct(app), await oldProduct(app)];
    const mark = (values: object) =>
      buildAnnotation(app.build, { org_id, product_id: mine.id, kind: 'mark_test', ...values });
    const old = await mark({ starts_on: '2026-12-01', ends_on: '2026-12-05' });
    const running = await mark({ starts_on: '2026-12-02' });
    const onPage = await mark({ starts_on: '2027-01-03', subject: 'https://pad.dev/a' });
    const wide = await mark({ product_id: null, starts_on: '2027-01-04' });
    await mark({ product_id: other.id, starts_on: '2027-01-04' });
    const outside = await buildAnnotation(app.build, {
      org_id: null,
      kind: 'mark_test',
      subject: '',
      starts_on: '2027-01-05',
    });
    const ids = async (input: object) =>
      (
        await app.as.viewer.ok('metric.annotation_list', {
          product_id: mine.id,
          kinds: ['mark_test'],
          ...input,
        })
      ).items.map(({ id }) => id);
    expect(await ids({})).toEqual([outside.id, wide.id, onPage.id, running.id, old.id]);
    expect(await ids({ from: '2026-12-10', to: '2027-01-03' })).toEqual([onPage.id, running.id]);
    expect(await ids({ subject: 'https://pad.dev/b' })).toEqual([outside.id, wide.id, running.id, old.id]);
    const first = await app.as.viewer.ok('metric.annotation_list', {
      product_id: mine.id,
      kinds: ['mark_test'],
      limit: 2,
    });
    expect(first.items[0]).toMatchObject({ is_platform: true, product_id: null });
    expect(await ids({ cursor: first.next_cursor })).toEqual([onPage.id, running.id, old.id]);
    await app.as.viewer.refused('metric.annotation_list', { from: '2027-01-03', to: '2027-01-01' });
  });
});
