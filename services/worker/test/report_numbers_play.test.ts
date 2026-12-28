/** The monthly files and the vitals of Google Play. Chapter 11 sections 2 row 4, 4.3 and 7, chapter 15 section 7.4. */
import { buildLink } from '@superseo/testing/builders/draft';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { app, bucket, googleError, type PlayFile, play, vitals } from './report_numbers/google.ts';
import { createWorld, day, hour, org_id, playCredential, type World } from './report_numbers/world.ts';

let world: World;

beforeAll(async () => {
  world = await createWorld();
});
beforeEach(async () => {
  await world.reset();
});
afterAll(async () => {
  await world.close();
});

const make = (source: string, more: { product_id?: string; bucket?: string } = { bucket }) =>
  world.source({
    source,
    target: app,
    provider: 'google_play',
    credential: playCredential(more.bucket ?? null),
    ...(more.product_id === undefined ? {} : { product_id: more.product_id }),
  });

const december: PlayFile = {
  month: '2026-12',
  breakdown: 'country',
  generation: '1',
  rows: [['2026-12-30', 'US', 100, 10]],
};
const january: PlayFile = {
  month: '2027-01',
  breakdown: 'country',
  generation: '1',
  rows: [
    ['2027-01-04', 'US', 40, 4],
    ['2027-01-04', 'Other', 9, 2],
    ['2027-01-08', 'US', 30, 3],
  ],
};
const sources: PlayFile = {
  month: '2027-01',
  breakdown: 'traffic_source',
  generation: '1',
  rows: [
    ['2027-01-04', 'Google Play search', 'notes', '', '', 20, 3],
    ['2027-01-04', 'Google Play search', 'Other', '', '', 9, 1],
    ['2027-01-04', 'Third-party referrals', '', 'reddit', 'launch', 20, 2],
  ],
};

describe('collect.play_reports', () => {
  const kind = 'collect.play_reports';

  it('reads every month from the operation on, with its splits, and "Other" stays "Other"', async () => {
    const { id, product_id } = await make('play_reports');
    world.answer(play([december, january, sources]));
    expect(await world.asPerson(kind, id)).toMatchObject([{ outcome: 'done' }]);
    // The total is that of one file: the two files say the same people twice.
    expect(await world.on(product_id, 'play.installs', '2027-01-04')).toEqual({
      total: 6,
      'country=US': 4,
      'country=Other': 2,
      'traffic_source=Google Play search': 4,
      'traffic_source=Third-party referrals': 2,
      'search_term=notes': 3,
      'search_term=Other': 1,
      'utm_source=reddit': 2,
      'utm_campaign=launch': 2,
    });
    expect(await world.on(product_id, 'play.listing_visitors', '2026-12-30')).toEqual({
      total: 100,
      'country=US': 100,
    });
    const totals = (await world.values(product_id, 'play.installs')).filter(({ by }) => by === '');
    expect(totals).toMatchObject([
      { day: '2026-12-30', provisional: false, time_zone: 'America/Los_Angeles', source: 'play_reports' },
      { day: '2027-01-04', provisional: false, subject: app },
      { day: '2027-01-08', provisional: true },
    ]);
    const { items } = await world.app.as.viewer.ok('metric.query', {
      metrics: ['play.installs', 'store.page_to_install'],
      product_id,
    });
    expect(items).toMatchObject([
      { metric: 'play.installs', value: 19 },
      { metric: 'store.page_to_install' },
    ]);
  });

  it('gives the installs that a link of ours brought', async () => {
    const { id, product_id } = await make('play_reports');
    const link = await buildLink(world.app.build, {
      org_id,
      product_id,
      form: 'store_token',
      store: 'google_play',
      tag: 'reddit',
    });
    world.answer(play([january, sources]));
    await world.collect(kind, id);
    const { items } = await world.app.as.viewer.ok('link.stats', { product_id });
    expect(items.find((item) => item.link.id === link.id)).toMatchObject({ installs: { value: 2 } });
  });

  it('reads a file again only when it was written anew, and a corrected day takes the place of the old', async () => {
    const { id, product_id } = await make('play_reports');
    world.answer(play([december, january, sources]));
    await world.collect(kind, id);
    const before = await world.count('metric_snapshots', product_id);
    world.asked.length = 0;
    await world.collect(kind, id);
    expect(await world.count('metric_snapshots', product_id)).toBe(before);
    expect(world.asked.filter(({ url }) => url.searchParams.get('alt') === 'media')).toEqual([]);

    const corrected: PlayFile = {
      ...sources,
      generation: '2',
      rows: [
        ['2027-01-04', 'Google Play search', 'notes', '', '', 21, 4],
        ['2027-01-04', 'Third-party referrals', '', 'bluesky', 'launch', 20, 2],
      ],
    };
    world.answer(play([december, january, corrected]));
    await world.collect(kind, id);
    expect(world.asked.filter(({ url }) => url.searchParams.get('alt') === 'media')).toHaveLength(1);
    expect(await world.on(product_id, 'play.installs', '2027-01-04')).toMatchObject({
      total: 6,
      'search_term=notes': 4,
      'search_term=Other': 'withheld',
      'utm_source=reddit': 'withheld',
      'utm_source=bluesky': 2,
    });

    // Its last days are final after a week, though nobody wrote the file anew.
    await world.app.clock.advance(4 * day);
    await world.collect(kind, id);
    const rows = await world.values(product_id, 'play.installs');
    expect(rows.filter(({ provisional }) => provisional)).toEqual([]);
  });

  it('says that the right to the reports is missing, and does not try again', async () => {
    const { id, connection_id } = await make('play_reports', {});
    world.answer(play([january]));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'failed' }]);
    expect(await world.runs(id)).toMatchObject([
      { state: 'failed', error: expect.stringContaining('monthly reports') },
    ]);
    expect(connection_id).not.toBeNull();
  });

  it('waits for a limit, tries a fault again, and keeps a file that nobody can read', async () => {
    const { id, product_id } = await make('play_reports');
    const until = world.app.clock.now().getTime() + 2 * hour;
    world.answer((asked) =>
      asked.url.host === 'storage.googleapis.com' && world.app.clock.now().getTime() < until
        ? googleError(429, 'RESOURCE_EXHAUSTED', 'Quota exceeded', { 'retry-after': '7200' })
        : play([january])(asked),
    );
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'waits' }]);
    await world.app.clock.advance(3 * hour);
    await world.mend();
    expect(await world.work(kind)).toMatchObject([{ outcome: 'done' }]);

    const before = await world.count('metric_snapshots', product_id);
    world.answer(play([{ ...january, generation: '2', rows: [['no day', 'US', 1, 1]] }]));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'tried_again' }]);
    const run = (await world.runs(id)).at(-1);
    expect(run).toMatchObject({ state: 'failed' });
    expect(await world.raw(String(run?.raw_file_key))).not.toHaveLength(0);
    expect(await world.count('metric_snapshots', product_id)).toBe(before);
  });
});

describe('collect.android_vitals', () => {
  const kind = 'collect.android_vitals';
  const crash = (day28: string | null, day7: string | null = day28) => ({
    userPerceivedCrashRate: '0.004',
    userPerceivedCrashRate7dUserWeighted: day7,
    userPerceivedCrashRate28dUserWeighted: day28,
    distinctUsers: '1000',
  });
  const anr = {
    userPerceivedAnrRate28dUserWeighted: '0.0011',
    userPerceivedAnrRate7dUserWeighted: '0.0010',
    distinctUsers: '1000',
  };
  const answer = (crashes: Record<string, string | null>) =>
    world.answer(vitals({ crashRateMetricSet: crashes, anrRateMetricSet: anr }));

  it('tells before a gate and above it, and closes the finding when the rate is under it again', async () => {
    const { id, product_id } = await make('android_vitals');
    answer(crash('0.0080', '0.0120'));
    expect(await world.asPerson(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.findings(product_id)).toMatchObject([
      { check: 'vitals_crash', result: 'warn', state: 'open', what: expect.stringContaining('1.20%') },
      { check: 'vitals_not_responding', result: 'pass', what: expect.stringContaining('0.47%') },
    ]);
    answer(crash('0.0131'));
    await world.collect(kind, id);
    expect(await world.findings(product_id)).toMatchObject([
      {
        result: 'fail',
        severity: 'serious',
        state: 'open',
        what: expect.stringContaining('No work on the listing will help until it is fixed'),
        address: `https://play.google.com/store/apps/details?id=${app}`,
      },
      { result: 'pass' },
    ]);
    await world.collect(kind, id);
    expect(await world.count('audit_findings', product_id)).toBe(2);
    answer(crash('0.0100', '0.0050'));
    await world.collect(kind, id);
    expect((await world.findings(product_id))[0]).toMatchObject({ result: 'pass', state: 'fixed' });
    answer(crash('0.0200'));
    await world.collect(kind, id);
    expect((await world.findings(product_id))[0]).toMatchObject({ result: 'fail', state: 'open' });

    // The figures with their users are on the source. No metric of chapter 15 is made up for them.
    expect(await world.settings(id)).toMatchObject({
      vitals: {
        crash: {
          available_to: '2027-01-10',
          rows: [{ date: '2027-01-10', users: 1000, metrics: { user_perceived_crash_rate_28d: 0.02 } }],
        },
        memory: { rows: [] },
      },
    });
    expect(await world.count('metric_snapshots', product_id)).toBe(0);
  });

  it('has the days and the rows of the vitals on its run', async () => {
    const { id } = await make('android_vitals');
    answer(crash('0.0080'));
    await world.collect(kind, id);
    expect(await world.runs(id)).toMatchObject([
      { state: 'ok', rows_read: 2, covered_from: '2027-01-10', covered_to: '2027-01-10' },
    ]);
  });

  it('starts the Planner once with what failed, and once more when it gets worse', async () => {
    const { id, product_id } = await make('android_vitals');
    const setState = (state: string) =>
      world.inOrg(sql`update products set state = ${state} where id = ${product_id}`);
    const endRuns = () =>
      world.inOrg(
        sql`update runs set state = 'done', finished_at = created_at where product_id = ${product_id}`,
      );
    const daily = async () => {
      await world.app.clock.advance(day);
      expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
      return world.planners(product_id);
    };
    // Nothing is planned while its sources are read. The finding waits for the first day on which something can be.
    answer(crash('0.0080', '0.0120'));
    expect(await daily()).toEqual([]);
    await setState('planned');
    expect(await daily()).toMatchObject([{ findings: [expect.stringContaining('1.20%')] }]);
    await endRuns();
    expect(await daily()).toHaveLength(1);
    // Above the gate itself.
    answer(crash('0.0131'));
    const planners = await daily();
    expect(planners).toHaveLength(2);
    expect(planners[1]?.findings).toEqual([
      expect.stringContaining('No work on the listing will help until it is fixed'),
    ]);
    await endRuns();
    expect(await daily()).toHaveLength(2);
    // It is mended, and fails again later.
    answer(crash('0.0050'));
    expect(await daily()).toHaveLength(2);
    answer(crash('0.0131'));
    expect(await daily()).toHaveLength(3);
  }, 30_000);

  it('is unknown under the threshold of Google, and never zero', async () => {
    const { id, product_id } = await make('android_vitals');
    world.answer(vitals({ crashRateMetricSet: crash(null) }));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.findings(product_id)).toMatchObject([
      { result: 'could_not_check', state: 'open' },
      { result: 'could_not_check' },
    ]);
  });

  it('gives up on an account without the right, and says so on the run', async () => {
    const { id, connection_id } = await make('android_vitals');
    world.answer((asked) =>
      asked.url.host === 'oauth2.googleapis.com'
        ? vitals({})(asked)
        : googleError(403, 'PERMISSION_DENIED', 'The caller does not have permission'),
    );
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'failed' }]);
    expect(await world.runs(id)).toMatchObject([{ state: 'failed', error: expect.any(String) }]);
    expect(connection_id).not.toBeNull();
  });
});
