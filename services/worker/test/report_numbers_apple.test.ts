/**
 * The analytics reports of the App Store, chapter 11 sections 4.1, 4.3 and 12 and chapter 15 section 7.4, from the
 * operation to what people read.
 */
import { buildLink } from '@superseo/testing/builders/draft';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { type AppleFile, app_id, apple, refused } from './report_numbers/apple.ts';
import { appleCredential, createWorld, day, hour, org_id, type World } from './report_numbers/world.ts';

const kind = 'collect.appstore_reports';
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

const make = (values: object = {}) =>
  world.source({
    source: 'appstore_reports',
    target: app_id,
    provider: 'app_store_connect',
    credential: appleCredential(),
    values: { expires_after_days: 35, ...values },
  });

const at = (day: string, count: number, more: Record<string, string | number> = {}) => ({
  Date: day,
  Counts: count,
  ...more,
});
const view = { Event: 'Page view' };
const seen = { Event: 'Impression' };
const first = { 'Download Type': 'First-time download' };

/** Three days of files: the 9th is in the file of the 10th, and again, whole, in that of the 11th. */
const files: AppleFile[] = [
  {
    report: 'discovery',
    detail: 'Standard',
    made_on: '2027-01-10',
    rows: [at('2027-01-09', 40, seen), at('2027-01-09', 9, view)],
  },
  {
    report: 'discovery',
    detail: 'Standard',
    made_on: '2027-01-12',
    rows: [
      at('2027-01-09', 50, seen),
      at('2027-01-09', 6, { ...view, 'Source Type': 'Web referrer', Territory: 'DE' }),
      at('2027-01-09', 11, view),
      at('2027-01-09', 7, { Event: 'Tap' }),
      at('2027-01-11', 30, seen),
    ],
  },
  {
    report: 'downloads',
    detail: 'Standard',
    made_on: '2027-01-12',
    rows: [
      at('2027-01-10', 12, first),
      at('2027-01-10', 90, { 'Download Type': 'Auto-update' }),
      at('2027-01-11', 5, { 'Download Type': 'Redownload' }),
    ],
  },
  {
    report: 'downloads',
    detail: 'Detailed',
    made_on: '2027-01-12',
    rows: [
      at('2027-01-10', 6, { ...first, Campaign: 'ss-reddit', 'Page Title': 'Default product page' }),
      at('2027-01-10', 5, { ...first, 'Page Title': 'Default product page' }),
    ],
  },
  {
    report: 'sessions',
    detail: 'Standard',
    made_on: '2027-01-12',
    rows: [
      { Date: '2027-01-10', Sessions: 20, 'Unique Devices': 9 },
      { Date: '2027-01-10', Sessions: 8, 'Unique Devices': 6, 'App Download Date': '2027-01-03' },
      { Date: '2027-01-10', Sessions: 7, 'Unique Devices': 5, 'App Download Date': '2027-01-05' },
    ],
  },
];

it('reads every file that Apple has, from the operation to the numbers that people see', async () => {
  const { id, product_id } = await make();
  world.answer(apple({ request: 'running', files }));
  expect(await world.asPerson(kind, id)).toMatchObject([{ outcome: 'done' }]);

  // The newest file that has a day replaces the older one. Nothing is added up over two files.
  expect(await world.on(product_id, 'appstore.impressions', '2027-01-09')).toEqual({
    total: 50,
    'source=App Store search': 50,
    'territory=US': 50,
  });
  expect(await world.on(product_id, 'appstore.page_views', '2027-01-09')).toEqual({
    total: 17,
    'source=App Store search': 11,
    'source=Web referrer': 6,
    'territory=US': 11,
    'territory=DE': 6,
  });
  // The campaign and the page are in the detailed report alone. An update and a redownload are no first download.
  expect(await world.on(product_id, 'appstore.first_downloads', '2027-01-10')).toEqual({
    total: 12,
    'source=App Store search': 12,
    'territory=US': 12,
    'campaign=ss-reddit': 6,
    'page=Default product page': 11,
  });
  // The day is in the report and the metric is not: Apple left few people out. That is no zero.
  expect(await world.on(product_id, 'appstore.page_views', '2027-01-11')).toEqual({ total: 'withheld' });
  expect(await world.on(product_id, 'appstore.first_downloads', '2027-01-11')).toEqual({ total: 'withheld' });
  expect(await world.on(product_id, 'appstore.sessions', '2027-01-10')).toMatchObject({ total: 35 });
  expect(await world.on(product_id, 'appstore.kept_7d', '2027-01-10')).toMatchObject({ total: 6 });
  // A day of no file is missing.
  expect(await world.on(product_id, 'appstore.impressions', '2027-01-10')).toEqual({});

  // Discovery is complete after 3 days and downloads after 2.
  const open = (rows: Awaited<ReturnType<World['values']>>) =>
    Object.fromEntries(rows.filter(({ by }) => by === '').map((row) => [row.day, row.provisional]));
  expect(open(await world.values(product_id, 'appstore.impressions'))).toEqual({
    '2027-01-09': false,
    '2027-01-11': true,
  });
  expect(open(await world.values(product_id, 'appstore.first_downloads'))).toEqual({
    '2027-01-10': false,
    '2027-01-11': true,
  });

  const [run] = await world.runs(id);
  expect(run).toMatchObject({ state: 'ok', covered_from: '2027-01-09', covered_to: '2027-01-11' });
  expect(await world.raw(String(run?.raw_file_key))).not.toHaveLength(0);
  expect(await world.tasks(id)).toEqual([]);

  const { items } = await world.app.as.viewer.ok('metric.query', {
    metrics: ['appstore.first_downloads'],
    product_id,
  });
  expect(items[0]).toMatchObject({ value: 12 });
});

it('changes nothing when it runs twice, and withholds a split that Apple does not show any more', async () => {
  const { id, product_id } = await make();
  world.answer(apple({ request: 'running', files }));
  await world.collect(kind, id);
  const before = await world.count('metric_snapshots', product_id);
  expect(before).toBeGreaterThan(0);
  await world.collect(kind, id);
  expect(await world.count('metric_snapshots', product_id)).toBe(before);

  await world.app.clock.advance(day);
  const later: AppleFile[] = [
    {
      report: 'downloads',
      detail: 'Detailed',
      made_on: '2027-01-13',
      rows: [at('2027-01-10', 11, { ...first, 'Page Title': 'Default product page' })],
    },
    {
      report: 'downloads',
      detail: 'Standard',
      made_on: '2027-01-13',
      rows: [at('2027-01-10', 13, first), at('2027-01-11', 8, first)],
    },
  ];
  world.answer(apple({ request: 'running', files: [...files, ...later] }));
  await world.collect(kind, id);
  expect(await world.on(product_id, 'appstore.first_downloads', '2027-01-10')).toMatchObject({
    total: 13,
    'campaign=ss-reddit': 'withheld',
  });
  const settled = (await world.values(product_id, 'appstore.first_downloads')).filter(
    (row) => row.day === '2027-01-11' && row.by === '',
  );
  expect(settled).toMatchObject([{ value: 8, provisional: false }]);
  // The files of the last 5 days alone: none that is older is read again.
  await world.app.clock.advance(10 * day);
  await world.collect(kind, id);
  world.answer(apple({ request: 'running', files: [...files, ...later] }));
  await world.collect(kind, id);
  expect(world.asked.filter(({ url }) => url.pathname.endsWith('/segments'))).toEqual([]);
});

it('gives the installs that a link of ours brought', async () => {
  const { id, product_id } = await make();
  const link = await buildLink(world.app.build, {
    org_id,
    product_id,
    form: 'store_token',
    store: 'app_store',
    tag: 'ss-reddit',
  });
  world.answer(apple({ request: 'running', files }));
  await world.collect(kind, id);
  const { items } = await world.app.as.viewer.ok('link.stats', { product_id });
  expect(items.find((item) => item.link.id === link.id)).toMatchObject({ installs: { value: 6 } });
});

it('raises an alert and one task when the reports were never started, and says so on the source', async () => {
  const { id, product_id } = await make();
  world.answer(apple({ request: 'missing', files: [] }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'failed' }]);
  expect(world.alerts()).toContain('apple_reports_stopped');
  expect(await world.tasks(id)).toMatchObject([
    { kind: 'measure.repair', state: 'needs_person', reason: expect.stringContaining('role Admin') },
  ]);
  expect(await world.runs(id)).toMatchObject([
    { state: 'failed', error: expect.stringContaining('were never started') },
  ]);
  expect(await world.count('metric_snapshots', product_id)).toBe(0);
  await world.app.clock.advance(day);
  await world.collect(kind, id);
  expect(await world.tasks(id)).toHaveLength(1);

  // An admin started them. The task is done by that.
  world.answer(apple({ request: 'running', files }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
  expect(await world.tasks(id)).toMatchObject([{ state: 'done' }]);
});

it('reads what is left of a stopped request, and is late after the last file', async () => {
  const { id, product_id } = await make();
  world.answer(apple({ request: 'stopped', files }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
  expect(await world.on(product_id, 'appstore.first_downloads', '2027-01-10')).toMatchObject({ total: 12 });
  expect(world.alerts()).toContain('apple_reports_stopped');
  expect(await world.tasks(id)).toMatchObject([
    { state: 'needs_person', reason: expect.stringContaining('one-time snapshot') },
  ]);
  world.answer(apple({ request: 'stopped', files: [] }));
  await world.app.clock.advance(day);
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'failed' }]);
  expect((await world.runs(id)).at(-1)).toMatchObject({
    state: 'failed',
    error: expect.stringContaining('Apple stopped'),
  });
  expect(await world.tasks(id)).toHaveLength(1);
});

it('marks the days that passed Apple’s 35 days with nobody reading', async () => {
  const last = new Date('2026-11-20T09:00:00Z');
  const { id, product_id } = await make({ last_ok_at: last });
  world.answer(apple({ request: 'running', files }));
  await world.collect(kind, id);
  expect(await world.gaps(product_id)).toEqual([
    { subject: 'appstore_reports', starts_on: '2026-11-20', ends_on: '2026-12-08' },
  ]);
});

it('tells a refused key, a limit, a fault and nonsense apart', async () => {
  const { id, connection_id, product_id } = await make();
  // The limit has a moment at which it is over, and no try is used.
  const until = world.app.clock.now().getTime() + 2 * hour;
  world.answer((asked) => {
    return world.app.clock.now().getTime() < until
      ? refused(429, 'RATE_LIMIT_EXCEEDED', { 'retry-after': '7200' })
      : apple({ request: 'running', files })(asked);
  });
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'waits' }]);
  expect(await world.runs(id)).toMatchObject([{ state: 'queued' }]);
  await world.app.clock.advance(3 * hour);
  await world.mend();
  expect(await world.work(kind)).toMatchObject([{ outcome: 'done' }]);

  world.answer(() => ({ status: 503, json: {} }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'tried_again' }]);
  expect(await world.connection(connection_id)).toBe('degraded');

  await world.clear();
  const before = await world.count('metric_snapshots', product_id);
  world.answer((asked) =>
    asked.url.pathname.endsWith('/instances')
      ? { json: { data: [{ type: 'analyticsReportInstances', id: 'x', attributes: {} }], links: {} } }
      : apple({ request: 'running', files })(asked),
  );
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'tried_again' }]);
  const nonsense = (await world.runs(id)).at(-1);
  expect(nonsense).toMatchObject({ state: 'failed', raw_file_key: expect.any(String) });
  expect(await world.count('metric_snapshots', product_id)).toBe(before);

  await world.clear();
  world.answer(() => refused(401, 'NOT_AUTHORIZED'));
  await world.isRefused(kind, id, connection_id);
});

it('marks the days for which Apple made no report as a gap, when the reports come again', async () => {
  const { id, product_id } = await make();
  const one = (report: AppleFile['report'], made_on: string, on: string): AppleFile => ({
    report,
    detail: 'Standard',
    made_on,
    rows: [
      report === 'sessions'
        ? { Date: on, Sessions: 5, 'Unique Devices': 2 }
        : at(on, 5, report === 'discovery' ? seen : first),
    ],
  });
  const all = (made_on: string, on: string) =>
    (['discovery', 'downloads', 'sessions'] as const).map((report) => one(report, made_on, on));
  const before = all('2027-01-12', '2027-01-11');
  world.answer(apple({ request: 'running', files: before }));
  await world.collect(kind, id);

  // Files of the time before are left when it is found to be stopped, and are read.
  world.app.clock.set('2027-01-16T09:00:00Z');
  const left = [...before, ...all('2027-01-15', '2027-01-14')];
  world.answer(apple({ request: 'stopped', files: left }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
  expect(await world.gaps(product_id)).toEqual([]);

  // Started again, and Apple has nothing new yet. Then each report comes at its own time.
  world.app.clock.set('2027-01-25T09:00:00Z');
  world.answer(apple({ request: 'running', files: left }));
  await world.collect(kind, id);
  expect(await world.gaps(product_id)).toEqual([]);
  world.app.clock.set('2027-01-26T09:00:00Z');
  const again = [...left, one('downloads', '2027-01-26', '2027-01-25')];
  world.answer(apple({ request: 'running', files: again }));
  await world.collect(kind, id);
  const downloads = {
    subject: 'appstore.first_downloads',
    starts_on: '2027-01-15',
    ends_on: '2027-01-24',
  };
  expect(await world.gaps(product_id)).toEqual([downloads]);
  world.app.clock.set('2027-01-27T09:00:00Z');
  world.answer(apple({ request: 'running', files: [...again, ...all('2027-01-27', '2027-01-26')] }));
  await world.collect(kind, id);
  await world.collect(kind, id);
  const gaps = await world.gaps(product_id);
  expect(gaps.filter(({ subject }) => subject === downloads.subject)).toEqual([downloads]);
  expect(gaps.map(({ subject }) => subject).sort()).toEqual([
    'appstore.first_downloads',
    'appstore.impressions',
    'appstore.kept_7d',
    'appstore.page_views',
    'appstore.sessions',
  ]);
  expect(await world.settings(id)).toMatchObject({ reports_awaited: [] });
});

it('has one mark where every report lost the same days', async () => {
  const { id, product_id } = await make();
  const all = (made_on: string, on: string): AppleFile[] => [
    { report: 'discovery', detail: 'Standard', made_on, rows: [at(on, 5, seen)] },
    { report: 'downloads', detail: 'Standard', made_on, rows: [at(on, 5, first)] },
    {
      report: 'sessions',
      detail: 'Standard',
      made_on,
      rows: [{ Date: on, Sessions: 5, 'Unique Devices': 2 }],
    },
  ];
  const before = all('2027-01-12', '2027-01-11');
  world.answer(apple({ request: 'running', files: before }));
  await world.collect(kind, id);
  world.app.clock.set('2027-02-01T09:00:00Z');
  world.answer(apple({ request: 'stopped', files: [] }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'failed' }]);
  world.app.clock.set('2027-02-05T09:00:00Z');
  world.answer(apple({ request: 'running', files: [...before, ...all('2027-02-05', '2027-02-04')] }));
  await world.collect(kind, id);
  expect(await world.gaps(product_id)).toEqual([
    { subject: 'appstore_reports', starts_on: '2027-01-12', ends_on: '2027-02-03' },
  ]);
});
