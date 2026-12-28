/**
 * The numbers of the products: the sources, what their collectors did day by day, and 100 days of values with a
 * rise, a dip over the holidays and a gap that says why it is one. Chapter 15 section 3, chapter 27 section 13.
 */
import {
  buildAnnotation,
  buildCollectorRun,
  buildMechanismCheck,
  buildMetricSnapshot,
  buildMetricSource,
  buildReading,
} from '../../builders/measurement.ts';
import { fixedId } from '../../ids.ts';
import { codonic, people } from '../index.ts';
import { connections, placements, products, runs, tasks } from './ids.ts';
import type { Kit } from './kit.ts';

/** How many days of numbers each product has. */
export const daysOfNumbers = 100;

interface Shape {
  /** The sum, or the last reading, of the 28 days that end `lag` days ago, and of the 28 before them. */
  readonly now: number;
  readonly before: number;
  /** How many days the source is behind. */
  readonly lag: number;
  /** The days that the source has not brought: a gap. */
  readonly missing?: readonly number[];
  /** What the holidays did to it: 1 is nothing. */
  readonly holidays?: number;
}

/** The first and the last day of the holidays, as days before today. */
export const holidays = { from: 20, to: 11 } as const;

/** Whole numbers by the day, oldest first, whose sums are those of the shape. */
export function byDay(kit: Kit, shape: Shape): readonly { readonly ago: number; readonly value: number }[] {
  const { now, before, lag, missing = [], holidays: held = 0.55 } = shape;
  const weightOf = (ago: number) => {
    const weekday = kit.at(-ago * 86_400_000).getUTCDay();
    const isWeekend = weekday === 0 || weekday === 6;
    const isHoliday = ago <= holidays.from && ago >= holidays.to;
    // A small wave that is the same in every database, so that no day looks like the next.
    return (isWeekend ? 0.62 : 1) * (isHoliday ? held : 1) * (1 + 0.14 * Math.sin(ago * 2.3));
  };
  const days: { ago: number; value: number }[] = [];
  const block = (from: number, to: number, total: number) => {
    const own = Array.from({ length: from - to + 1 }, (_, n) => from - n).filter(
      (ago) => !missing.includes(ago),
    );
    const all = own.reduce((sum, ago) => sum + weightOf(ago), 0);
    let [given, run] = [0, 0];
    for (const ago of own) {
      run += (weightOf(ago) / all) * total;
      const value = Math.round(run) - given;
      given += value;
      days.push({ ago, value });
    }
  };
  const oldest = lag + 56;
  block(daysOfNumbers, oldest, Math.round(((before * 0.86) / 28) * (daysOfNumbers - oldest + 1)));
  block(lag + 55, lag + 28, before);
  block(lag + 27, lag, now);
  return days;
}

interface Source {
  readonly key: string;
  readonly product_id: string;
  readonly org_id?: string;
  readonly source: string;
  readonly connection_id?: string;
  readonly target?: string;
  readonly at: string;
  readonly zone?: string;
  readonly lag: number;
  readonly numbers: Readonly<Record<string, Omit<Shape, 'lag'>>>;
  /** The days whose collector failed, and why. */
  readonly failed?: { readonly days: readonly number[]; readonly why: string };
  readonly values?: Partial<Parameters<typeof buildMetricSource>[1]>;
}

export async function seedSource(kit: Kit, given: Source): Promise<void> {
  const { org_id = codonic.id, product_id, source, at, lag, zone = 'UTC' } = given;
  const id = fixedId('metric_source', given.key);
  await buildMetricSource(kit, {
    id,
    org_id,
    product_id,
    source,
    connection_id: given.connection_id ?? null,
    target: given.target ?? '',
    last_ok_at: kit.moment(0, at),
    next_run_at: kit.ahead(1, at),
    schedule: { every: 'day', at },
    created_at: kit.moment(daysOfNumbers, '10:00'),
    ...given.values,
  });
  const failed = new Set(given.failed?.days);
  const runOf = (ago: number) => fixedId('collector_run', `${given.key} ${ago}`);
  for (let ago = 34; ago >= 0; ago -= 1) {
    const isFailed = failed.has(ago);
    const started_at = kit.moment(ago, at);
    await buildCollectorRun(kit, {
      id: runOf(ago),
      org_id,
      product_id,
      metric_source_id: id,
      state: isFailed ? 'failed' : 'ok',
      ...(isFailed ? { error: given.failed?.why ?? 'The source did not answer', attempt: 3 } : {}),
      started_at,
      ended_at: new Date(started_at.getTime() + 41_000),
      covered_from: kit.day(ago + lag + 2),
      covered_to: kit.day(ago + lag),
      rows_read: isFailed ? 0 : 3 * Object.keys(given.numbers).length,
      created_at: started_at,
    });
  }
  // What is older than the first run that is kept came with one run that went back over the months.
  await buildCollectorRun(kit, {
    id: runOf(35),
    org_id,
    product_id,
    metric_source_id: id,
    state: 'ok',
    started_at: kit.moment(35, at),
    ended_at: kit.moment(35, at),
    covered_from: kit.day(daysOfNumbers),
    covered_to: kit.day(35 + lag),
    rows_read: (daysOfNumbers - 35) * Object.keys(given.numbers).length,
    created_at: kit.moment(35, at),
  });
  for (const [metric_key, shape] of Object.entries(given.numbers)) {
    for (const { ago, value } of byDay(kit, { ...shape, lag })) {
      const read = Math.min(Math.max(ago - lag, 0), 35);
      await buildMetricSnapshot(kit.later, {
        org_id,
        product_id,
        metric_key,
        source,
        day: kit.day(ago),
        time_zone: zone,
        value,
        provisional: ago < lag + 3,
        fetched_at: new Date(Math.max(kit.moment(read, at).getTime(), kit.oldest.getTime())),
        collector_run_id: runOf(read),
        raw_row: daysOfNumbers - ago,
      });
    }
  }
}

/** A number that is read again and again, such as a count of stars: its last reading is what counts. */
async function readings(
  kit: Kit,
  of: { key: string; product_id: string; source: string; metric: string; org_id?: string },
  from: number,
  to: number,
  digits = 0,
): Promise<void> {
  for (let ago = daysOfNumbers; ago >= 0; ago -= 1) {
    const share = (daysOfNumbers - ago) / daysOfNumbers;
    // Slow first, and most of it at the end.
    const value = from + (to - from) * share ** 2.4;
    await buildMetricSnapshot(kit.later, {
      org_id: of.org_id ?? codonic.id,
      product_id: of.product_id,
      metric_key: of.metric,
      source: of.source,
      day: kit.day(ago),
      time_zone: 'UTC',
      value: value.toFixed(digits),
      fetched_at: new Date(Math.max(kit.moment(ago, '04:10').getTime(), kit.oldest.getTime())),
      collector_run_id: fixedId('collector_run', `${of.key} ${Math.min(ago, 35)}`),
    });
  }
}

/** The same total, by the names of one dimension: where installs came from, or which site sent a visitor. */
async function split(
  kit: Kit,
  of: { key: string; product_id: string; source: string; metric: string; dimension: string; lag: number },
  shares: Readonly<Record<string, number>>,
  latestOnly = false,
): Promise<void> {
  for (const [name, total] of Object.entries(shares)) {
    const days = latestOnly
      ? [{ ago: of.lag, value: total }]
      : byDay(kit, { now: total, before: Math.round(total * 0.9), lag: of.lag });
    for (const { ago, value } of days) {
      await buildMetricSnapshot(kit.later, {
        org_id: codonic.id,
        product_id: of.product_id,
        metric_key: of.metric,
        source: of.source,
        day: kit.day(ago),
        time_zone: 'UTC',
        dimensions: { [of.dimension]: name },
        value,
        fetched_at: new Date(
          Math.max(kit.moment(Math.max(ago - of.lag, 0), '04:10').getTime(), kit.oldest.getTime()),
        ),
        collector_run_id: fixedId('collector_run', `${of.key} ${Math.min(Math.max(ago - of.lag, 0), 35)}`),
      });
    }
  }
}

const lateFile = [16, 15, 14] as const;

export async function seedNumbers(kit: Kit): Promise<void> {
  const { mrfix, pad, hopsesh } = products;
  const google = { source: 'search_console', at: '05:40', zone: 'America/Los_Angeles', lag: 3 } as const;
  const search = async (
    product_id: string,
    key: string,
    target: string,
    [clicks, clicksBefore, shown, shownBefore, branded]: readonly [number, number, number, number, number],
    place: readonly [number, number],
  ) => {
    await seedSource(kit, {
      ...google,
      key,
      product_id,
      target,
      connection_id: connections.search_console,
      numbers: {
        'search.clicks': { now: clicks, before: clicksBefore },
        'search.impressions': { now: shown, before: shownBefore },
        'search.clicks_branded': { now: branded, before: Math.round(branded * 0.82) },
        'search.clicks_unbranded': {
          now: clicks - branded,
          before: clicksBefore - Math.round(branded * 0.82),
        },
        'search.ai_impressions': { now: Math.round(shown * 0.13), before: Math.round(shownBefore * 0.1) },
        'search.ai_clicks': { now: Math.round(clicks * 0.1), before: Math.round(clicksBefore * 0.08) },
      },
    });
    for (const { ago, value } of byDay(kit, { now: 28, before: 28, lag: google.lag, holidays: 1 })) {
      const share = (daysOfNumbers - ago) / daysOfNumbers;
      await buildMetricSnapshot(kit.later, {
        org_id: codonic.id,
        product_id,
        metric_key: 'search.position',
        source: 'search_console',
        day: kit.day(ago),
        time_zone: google.zone,
        value: (place[0] + (place[1] - place[0]) * share + value * 0.2).toFixed(1),
        fetched_at: new Date(
          Math.max(kit.moment(Math.max(ago - 3, 0), google.at).getTime(), kit.oldest.getTime()),
        ),
        collector_run_id: fixedId('collector_run', `${key} ${Math.min(Math.max(ago - 3, 0), 35)}`),
      });
    }
  };
  await search(
    mrfix,
    'mrfix_search',
    'sc-domain:mrfix.codonic.dev',
    [940, 862, 31_200, 25_570, 272],
    [19, 14],
  );
  await search(pad, 'pad_search', 'sc-domain:pad.codonic.dev', [610, 541, 18_400, 16_900, 148], [16, 12]);
  await search(
    hopsesh,
    'hopsesh_search',
    'sc-domain:hopsesh.codonic.dev',
    [290, 240, 9_700, 8_100, 61],
    [22, 17],
  );
  await seedSource(kit, {
    key: 'mrfix_bing',
    product_id: mrfix,
    source: 'bing_webmaster',
    connection_id: connections.bing,
    target: 'https://mrfix.codonic.dev/',
    at: '06:10',
    lag: 4,
    failed: { days: [0], why: 'Bing refused the key: ErrorCode 3, InvalidApiKey' },
    values: { state: 'at_risk', state_reason: 'Bing refuses the key', last_ok_at: kit.moment(1, '06:10') },
    numbers: { 'bing.clicks': { now: 61, before: 52 }, 'bing.impressions': { now: 2_900, before: 2_540 } },
  });
  await seedSource(kit, {
    key: 'mrfix_visits',
    product_id: mrfix,
    source: 'analytics',
    connection_id: connections.analytics,
    target: 'properties/401002003',
    at: '05:48',
    lag: 1,
    numbers: {
      'site.sessions': { now: 1_479, before: 1_214 },
      'site.sessions_ai': { now: 46, before: 27 },
      'site.key_events': { now: 14, before: 11 },
    },
  });
  await seedSource(kit, {
    key: 'pad_apple',
    product_id: pad,
    source: 'appstore_reports',
    connection_id: connections.app_store,
    target: '6480012345',
    at: '06:10',
    zone: 'America/Los_Angeles',
    lag: 2,
    numbers: {
      'appstore.impressions': { now: 26_100, before: 25_090, holidays: 1.25 },
      'appstore.page_views': { now: 3_020, before: 2_870, holidays: 1.25 },
      'appstore.first_downloads': { now: 388, before: 360, holidays: 1.3 },
      'appstore.sessions': { now: 6_410, before: 5_720 },
    },
  });
  const play = { key: 'pad_play', product_id: pad, source: 'play_reports' } as const;
  await seedSource(kit, {
    ...play,
    connection_id: connections.google_play,
    target: 'dev.codonic.pad',
    at: '06:25',
    lag: 2,
    // The holes of the line: Google posted the file of three days with nothing in it.
    failed: { days: [14, 13, 12], why: 'The report file of these days is not there yet' },
    values: { state: 'late', state_reason: 'Three days of the report file did not come' },
    numbers: {
      'play.listing_visitors': { now: 1_930, before: 1_840, missing: lateFile, holidays: 1.2 },
      'play.installs': { now: 224, before: 207, missing: lateFile, holidays: 1.2 },
    },
  });
  await split(
    kit,
    {
      key: 'pad_apple',
      product_id: pad,
      source: 'appstore_reports',
      metric: 'appstore.first_downloads',
      dimension: 'source',
      lag: 2,
    },
    { 'App Store Search': 218, 'App Store Browse': 54, 'Web Referrer': 116 },
  );
  await readings(kit, { ...play, metric: 'store.rating', source: 'google_play' }, 4.1, 4.3, 1);
  await readings(kit, { ...play, metric: 'store.reviews', source: 'google_play' }, 96, 148);
  const traffic = { key: 'hopsesh_traffic', product_id: hopsesh, source: 'github_traffic' } as const;
  const github = { connection_id: connections.github, target: 'codonic/hopsesh', at: '04:15' } as const;
  await seedSource(kit, {
    ...traffic,
    ...github,
    lag: 1,
    numbers: {
      'github.clones': { now: 742, before: 590, holidays: 0.7 },
      'github.views': { now: 2_710, before: 2_290, holidays: 0.7 },
    },
  });
  await readings(kit, { ...traffic, metric: 'github.cloners' }, 74, 212);
  await readings(kit, { ...traffic, metric: 'github.visitors' }, 290, 610);
  await split(
    kit,
    { ...traffic, metric: 'github.referrers', dimension: 'referrer', lag: 0 },
    {
      'dev.to': 214,
      'bsky.app': 96,
      'news.ycombinator.com': 58,
      'lists.example': 61,
      'mastodon.example': 41,
      'reddit.com': 27,
    },
    true,
  );
  await split(
    kit,
    { ...traffic, metric: 'github.paths', dimension: 'path', lag: 0 },
    {
      '/codonic/hopsesh': 1_020,
      '/codonic/hopsesh/releases': 212,
      '/codonic/hopsesh/blob/main/docs/install.md': 148,
      '/codonic/hopsesh/issues': 100,
    },
    true,
  );
  const repository = { key: 'hopsesh_repository', product_id: hopsesh, source: 'github_repository' } as const;
  await seedSource(kit, {
    ...repository,
    ...github,
    lag: 0,
    numbers: { 'github.release_downloads': { now: 148, before: 0 } },
  });
  await readings(kit, { ...repository, metric: 'github.stars' }, 2, 23);
  await readings(kit, { ...repository, metric: 'github.forks' }, 0, 3);
  await seedSource(kit, {
    key: 'hopsesh_packages',
    product_id: hopsesh,
    source: 'package_downloads',
    target: 'codonic/tap/hopsesh',
    at: '04:20',
    lag: 1,
    numbers: { 'pkg.downloads': { now: 60, before: 51 } },
  });
  await seedSource(kit, {
    key: 'pad_keywords',
    product_id: pad,
    source: 'keyword_data',
    at: '03:00',
    lag: 1,
    numbers: {},
    values: { is_on: false, is_paid: true, last_ok_at: null, next_run_at: null },
  });
  await seedMarks(kit);
}

/** What stands beside the numbers: the marks on the lines, the readings that were made of them, the first checks. */
async function seedMarks(kit: Kit): Promise<void> {
  const org_id = codonic.id;
  const { day } = kit;
  const mark = (values: Partial<Parameters<typeof buildAnnotation>[1]> & { kind: string }) =>
    buildAnnotation(kit, { org_id, source: 'platform', created_at: kit.moment(2, '10:00'), ...values });
  await mark({
    kind: 'holiday',
    starts_on: day(holidays.from),
    ends_on: day(holidays.to),
    source: 'person',
    created_by: people.dana.membershipId,
    note: 'Studios closed for the holidays',
  });
  await mark({
    kind: 'gap',
    product_id: products.pad,
    subject: 'play_reports',
    starts_on: day(lateFile[0]),
    ends_on: day(lateFile[2]),
    note: 'Google posted the report file of these three days with nothing in it',
  });
  await mark({
    kind: 'page_live',
    product_id: products.mrfix,
    subject: 'https://mrfix.codonic.dev/guides/plan-set-qa',
    starts_on: day(41),
    ends_on: day(41),
    note: 'The guide to QA on a plan set went live',
  });
  await mark({
    kind: 'page_refreshed',
    product_id: products.mrfix,
    subject: 'https://mrfix.codonic.dev/compare/draftline',
    starts_on: day(4),
    ends_on: day(4),
    note: 'Two confirmed facts were added',
  });
  await mark({
    kind: 'test_running',
    product_id: products.pad,
    subject: 'google_play',
    starts_on: day(11),
    ends_on: null,
    note: 'Experiment A shows half of the visitors two new first screenshots',
  });
  await mark({
    kind: 'release',
    product_id: products.pad,
    starts_on: day(30),
    ends_on: day(30),
    source: 'person',
    created_by: people.lin.membershipId,
    note: 'Pad 2.4',
  });
  await mark({
    kind: 'release',
    product_id: products.hopsesh,
    starts_on: day(40),
    ends_on: day(40),
    note: 'hopsesh 0.8.2',
  });
  await mark({
    org_id: null,
    kind: 'core_update',
    subject: 'google',
    source: 'search_status',
    starts_on: day(6),
    ends_on: null,
    note: 'A core update of Google is rolling out',
  });

  // The blocks of 28 days that are read a week after they end. Only MrFix is old enough for three.
  for (const [n, start] of [92, 64, 36].entries()) {
    await buildReading(kit, {
      id: fixedId('reading', `mrfix ${n}`),
      org_id,
      product_id: products.mrfix,
      block_start: day(start),
      state: n === 0 ? 'read_again' : 'read',
      run_id: n === 2 ? runs.weekly_analyst : null,
      read_at: kit.moment(start - 34, '05:40'),
      ...(n === 0 ? { read_again_at: kit.moment(start - 41, '05:40') } : {}),
      created_at: kit.moment(start - 27, '05:00'),
    });
  }
  await buildReading(kit, {
    id: fixedId('reading', 'pad'),
    org_id,
    product_id: products.pad,
    block_start: day(36),
    state: 'read',
    read_at: kit.moment(2, '05:44'),
    missing_metrics: ['play.installs'],
    created_at: kit.moment(9, '05:00'),
  });
  await buildReading(kit, {
    id: fixedId('reading', 'hopsesh'),
    org_id,
    product_id: products.hopsesh,
    block_start: day(30),
    created_at: kit.moment(3, '05:00'),
  });
  const checks = [
    ['mrfix', { task_id: tasks.qa_guide }, 'search.indexed', 'The guide is in Google’s index', 'fired'],
    [
      'hopsesh',
      { placement_id: placements.bluesky_reply },
      'placement.clicked',
      'Somebody used the link of the reply',
      'fired',
    ],
    ['pad', { placement_id: placements.reddit_answer }, 'placement.live', 'The answer is still up', 'fired'],
    [
      'hopsesh',
      { placement_id: placements.devto },
      'placement.clicked',
      'The article brought ten readers in a week',
      'did_not_fire',
    ],
    [
      'mrfix',
      { task_id: tasks.linkedin_post },
      'placement.clicked',
      'Somebody used the link of the post',
      'unknown',
    ],
  ] as const;
  for (const [product, of, check_key, description, result] of checks) {
    await buildMechanismCheck(kit, {
      org_id,
      product_id: products[product],
      ...of,
      check_key,
      description,
      result,
      due_by: result === 'unknown' ? day(-7) : day(1),
      ...(result === 'unknown' ? {} : { checked_at: kit.moment(1, '06:00') }),
      created_at: kit.moment(8, '06:00'),
    });
  }
}
