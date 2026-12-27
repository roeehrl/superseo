/** Public counts of packages. Chapter 04 section 5, chapter 12 section 4.2, chapter 15 sections 4.2 and 7.5. */
import { buildInstallPath } from '@superseo/testing/builders/stores_oss';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { type Answers, createWorld, day, hour, org_id, type World } from './report_numbers/world.ts';

const kind = 'collect.package_downloads';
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

type Days = readonly (readonly [string, number])[];
interface Registries {
  readonly npm?: Readonly<Record<string, Days>>;
  readonly pypi?: Readonly<Record<string, Days>>;
  readonly crates?: Readonly<Record<string, Days>>;
  /** By the list of Homebrew and the period: the name and the count as it writes it. */
  readonly brew?: Readonly<Record<string, readonly (readonly [string, string])[]>>;
}
const nothing = { status: 404, json: { error: 'not found' } };

function registries({ npm = {}, pypi = {}, crates = {}, brew = {} }: Registries): Answers {
  return ({ url }) => {
    const path = decodeURIComponent(url.pathname);
    if (url.host === 'api.npmjs.org') {
      if (path === '/downloads/point/last-day') {
        return { json: { downloads: 9_000_000, start: '2027-01-11', end: '2027-01-11' } };
      }
      const [, start = '', end = '', name = ''] =
        /^\/downloads\/range\/([\d-]+):([\d-]+)\/(.+)$/.exec(path) ?? [];
      const days = npm[name];
      if (days === undefined) return { status: 404, json: { error: `package ${name} not found` } };
      // npm gives each day of the range, and 0 where it has nothing, also before the package was there.
      const all = new Map(days);
      const downloads: { day: string; downloads: number }[] = [];
      for (let at = Date.parse(start); at <= Date.parse(end); at += day) {
        const on = new Date(at).toISOString().slice(0, 10);
        downloads.push({ day: on, downloads: all.get(on) ?? 0 });
      }
      return { json: { start, end, package: name, downloads } };
    }
    if (url.host === 'pypistats.org') {
      const [, name = ''] = /^\/api\/packages\/(.+)\/overall$/.exec(path) ?? [];
      const days = pypi[name];
      if (days === undefined) return nothing;
      const data = days.map(([date, downloads]) => ({ category: 'without_mirrors', date, downloads }));
      return { json: { data, package: name, type: 'overall_downloads' } };
    }
    if (url.host === 'crates.io') {
      const [, name = ''] = /^\/api\/v1\/crates\/(.+)\/downloads$/.exec(path) ?? [];
      const days = crates[name];
      if (days === undefined) return { status: 404, json: { errors: [{ detail: 'Not Found' }] } };
      const version_downloads = days.map(([date, downloads]) => ({ version: 1, date, downloads }));
      return { json: { version_downloads, meta: { extra_downloads: [] } } };
    }
    if (url.host !== 'formulae.brew.sh') return undefined;
    const [, list = '', period = ''] =
      /^\/api\/analytics\/(install|cask-install)\/(\w+)\.json$/.exec(path) ?? [];
    const word = list === 'install' ? 'formula' : 'cask';
    const items = (brew[`${list} ${period}`] ?? []).map(([name, count]) => ({
      number: 1,
      [word]: name,
      count,
      percent: '0.01',
    }));
    return {
      json: {
        category: `${word}_install`,
        total_items: items.length,
        start_date: '2026-12-13',
        end_date: '2027-01-11',
        total_count: 100,
        items,
      },
    };
  };
}
const make = (target: string, product_id?: string) =>
  world.source({ source: 'package_downloads', target, ...(product_id === undefined ? {} : { product_id }) });
const path = (product_id: string, values: object) =>
  buildInstallPath(world.app.build, { org_id, product_id, state: 'live', ...values } as never);

const brew = {
  'install 30d': [
    ['acme/tap/tool', '1,064'],
    ['acme/tap/tool --HEAD', '2'],
  ],
  'install 90d': [['acme/tap/tool', '2,000']],
  'install 365d': [['acme/tap/tool', '9,000']],
  'cask-install 30d': [['tool-app', '12']],
} as const;

it('reads each registry of the product, and keeps each package and each registry apart', async () => {
  const { id, product_id } = await make('');
  await path(product_id, { kind: 'npm', name: '@acme/tool', install_line: 'npm i -g @acme/tool' });
  await path(product_id, { kind: 'pypi', name: 'acme-tool', install_line: 'pip install acme-tool' });
  await path(product_id, { kind: 'crates', name: 'acme_tool', install_line: 'cargo install acme_tool' });
  await path(product_id, { kind: 'homebrew_tap', name: 'acme/tap/tool', install_line: 'brew install tool' });
  await path(product_id, {
    kind: 'homebrew_core',
    name: 'tool-app',
    install_line: 'brew install --cask tool-app',
  });
  await path(product_id, { kind: 'crates', name: 'planned_one', state: 'planned' });
  world.answer(
    registries({
      npm: {
        '@acme/tool': [
          ['2027-01-09', 12],
          ['2027-01-10', 0],
        ],
      },
      pypi: {
        'acme-tool': [
          ['2027-01-08', 7],
          ['2027-01-10', 31],
        ],
      },
      crates: { acme_tool: [['2027-01-10', 8]] },
      brew,
    }),
  );
  expect(await world.asPerson(kind, id)).toMatchObject([{ outcome: 'done' }]);

  const rows = await world.values(product_id, 'pkg.downloads');
  const shown = rows.map((row) => [row.source, row.subject, row.day, row.by, row.value]);
  expect(shown).toHaveLength(12);
  expect(shown).toEqual(
    expect.arrayContaining([
      // A day that the registry says is zero is zero, and one that it left out is not there. npm begins with the first
      // download.
      ['npm', '@acme/tool', '2027-01-09', '', 12],
      ['npm', '@acme/tool', '2027-01-10', '', 0],
      ['npm', '@acme/tool', '2027-01-11', '', 0],
      ['pypi', 'acme-tool', '2027-01-08', '', 7],
      ['pypi', 'acme-tool', '2027-01-10', '', 31],
      ['crates', 'acme_tool', '2027-01-10', '', 8],
      ['homebrew', 'acme/tap/tool', '2027-01-11', 'period=30d', 1066],
      ['homebrew', 'acme/tap/tool', '2027-01-11', 'period=90d', 2000],
      ['homebrew', 'acme/tap/tool', '2027-01-11', 'period=365d', 9000],
      ['homebrew', 'acme/tap/tool', '2027-01-11', '', 'withheld'],
      ['homebrew', 'cask:tool-app', '2027-01-11', 'period=30d', 12],
      ['homebrew', 'cask:tool-app', '2027-01-11', '', 'withheld'],
    ]),
  );
  const [run] = await world.runs(id);
  expect(run).toMatchObject({
    state: 'ok',
    rows_read: 12,
    covered_from: '2027-01-08',
    covered_to: '2027-01-11',
  });
  expect(await world.raw(String(run?.raw_file_key))).not.toHaveLength(0);
  expect(world.asked.filter(({ url }) => url.href.includes('planned_one'))).toEqual([]);
  expect(await world.settings(id)).toMatchObject({ no_public_count: [] });
  const { items } = await world.app.as.viewer.ok('metric.query', { metrics: ['pkg.downloads'], product_id });
  expect(items.length).toBeGreaterThan(0);

  const before = await world.count('metric_snapshots', product_id);
  await world.collect(kind, id);
  expect(await world.count('metric_snapshots', product_id)).toBe(before);
});

it('takes one request in a second at the most', async () => {
  const { id, product_id } = await make('');
  const names = ['one', 'two', 'three'];
  const before = world.app.fakes.rates.taken.length;
  for (const name of names) await path(product_id, { kind: 'crates', name });
  world.answer(registries({ crates: Object.fromEntries(names.map((name) => [name, [['2027-01-10', 8]]])) }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
  // Each request takes from the one bucket of all organizations, 30 in a minute and never two at once.
  const taken = world.app.fakes.rates.taken.slice(before);
  expect(world.asked).toHaveLength(3);
  expect(taken).toEqual(
    world.asked.map(() => ({ limit: 'package_registries.calls', amount: 30, who: 'app:package_registries' })),
  );
  // Where other organizations fill it, the run comes back when there is room, and uses up no try.
  await world.app.clock.advance(day);
  world.app.fakes.rates.stopUntil(new Date(world.app.clock.now().getTime() + hour));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'waits' }]);
  world.app.fakes.rates.stopUntil(null);
  await world.app.clock.advance(2 * hour);
  expect(await world.work(kind)).toMatchObject([{ outcome: 'done' }]);
});

it('has no public count of what a registry does not list, and makes up none', async () => {
  const { id, product_id } = await make('');
  await path(product_id, { kind: 'npm', name: 'missing-one' });
  await path(product_id, { kind: 'scoop_bucket', name: 'extras/tool' });
  await path(product_id, {
    kind: 'homebrew_tap',
    name: 'acme/tap/small',
    install_line: 'brew install small',
  });
  world.answer(registries({ brew }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
  expect(await world.count('metric_snapshots', product_id)).toBe(0);
  const { no_public_count } = await world.settings(id);
  expect([...(no_public_count as string[])].sort()).toEqual(['acme/tap/small', 'extras/tool', 'missing-one']);
});

it('reads the package that the target names, in each form', async () => {
  const crate = await make('crates:acme_tool');
  world.answer(registries({ crates: { acme_tool: [['2027-01-10', 8]] } }));
  await world.collect(kind, crate.id);
  expect(await world.on(crate.product_id, 'pkg.downloads', '2027-01-10')).toEqual({ total: 8 });

  const app = await make('cask:tool-app');
  world.answer(registries({ brew }));
  await world.collect(kind, app.id);
  expect(await world.on(app.product_id, 'pkg.downloads', '2027-01-11')).toEqual({
    'period=30d': 12,
    total: 'withheld',
  });

  // The name alone, which an install path has with its registry.
  const named = await make('acme-tool');
  await path(named.product_id, { kind: 'pypi', name: 'acme-tool' });
  await path(named.product_id, { kind: 'npm', name: 'other' });
  world.answer(registries({ pypi: { 'acme-tool': [['2027-01-10', 3]] } }));
  await world.collect(kind, named.id);
  expect(await world.on(named.product_id, 'pkg.downloads', '2027-01-10')).toEqual({ total: 3 });
  expect(world.asked).toHaveLength(1);

  // The path that names the source, whatever the target says.
  const linked = await make('anything');
  await path(linked.product_id, { kind: 'pypi', name: 'acme-tool', metric_source_id: linked.id });
  await world.collect(kind, linked.id);
  expect(await world.on(linked.product_id, 'pkg.downloads', '2027-01-10')).toEqual({ total: 3 });
});

it('gives up when nothing says which registry it is', async () => {
  const { id } = await make('tool');
  world.answer(() => undefined);
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'failed' }]);
  expect(await world.runs(id)).toMatchObject([
    { state: 'failed', error: expect.stringContaining('which registry') },
  ]);
  expect(world.asked).toEqual([]);
});

it('takes a corrected day, and marks the days that a registry forgot as a gap', async () => {
  const { id, product_id } = await make('pypi:acme-tool');
  world.answer(
    registries({
      pypi: {
        'acme-tool': [
          ['2027-01-09', 20],
          ['2027-01-10', 31],
        ],
      },
    }),
  );
  await world.collect(kind, id);
  await world.app.clock.advance(6 * day);
  world.answer(
    registries({
      pypi: {
        'acme-tool': [
          ['2027-01-10', 33],
          ['2027-01-11', 4],
        ],
      },
    }),
  );
  await world.collect(kind, id);
  expect(await world.on(product_id, 'pkg.downloads', '2027-01-10')).toEqual({ total: 33 });
  expect(await world.on(product_id, 'pkg.downloads', '2027-01-09')).toEqual({ total: 20 });
  expect(await world.gaps(product_id)).toEqual([]);

  world.answer(
    registries({
      pypi: {
        'acme-tool': [
          ['2027-01-15', 5],
          ['2027-01-16', 6],
        ],
      },
    }),
  );
  await world.collect(kind, id);
  const gap = [{ subject: 'acme-tool', starts_on: '2027-01-12', ends_on: '2027-01-14' }];
  expect(await world.gaps(product_id)).toEqual(gap);
  await world.collect(kind, id);
  expect(await world.gaps(product_id)).toEqual(gap);
});

it('tries a registry that is down again, waits for a limit, and keeps nothing of a nonsense answer', async () => {
  const { id, product_id } = await make('pypi:acme-tool');
  world.answer(() => ({ status: 503, json: {} }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'tried_again' }]);
  await world.clear();
  world.answer(() => ({ json: { data: 'no list' } }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'tried_again' }]);
  expect((await world.runs(id)).at(-1)).toMatchObject({
    state: 'failed',
    error: expect.stringContaining('not as expected'),
  });
  await world.clear();
  world.answer(() => ({ status: 429, headers: { 'retry-after': '7200' }, json: {} }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'waits' }]);
  expect(await world.count('metric_snapshots', product_id)).toBe(0);
});

const ranges = (name: string) =>
  world.asked.flatMap(({ url }) => {
    const [, from, to, asked] =
      /^\/downloads\/range\/([\d-]+):([\d-]+)\/(.+)$/.exec(decodeURIComponent(url.pathname)) ?? [];
    return asked === name ? [`${from}:${to}`] : [];
  });

it('takes everything that npm has the first time, for each package, and a year from then on', async () => {
  const { id, product_id } = await make('');
  await path(product_id, { kind: 'npm', name: 'old-tool' });
  const npm = {
    'old-tool': [
      ['2019-03-01', 5],
      ['2027-01-11', 7],
    ],
    'new-tool': [['2024-05-05', 2]],
    'never-fetched': [],
  } as const;
  world.answer(registries({ npm }));
  await world.collect(kind, id);
  expect(ranges('old-tool')[0]).toBe('2015-01-10:2016-01-09');
  const totals = await world.values(product_id, 'pkg.downloads');
  expect(totals[0]).toMatchObject({ day: '2019-03-01', value: 5 });
  expect(totals.at(-1)).toMatchObject({ day: '2027-01-11', value: 7 });

  // Another package later has its own first time.
  await path(product_id, { kind: 'npm', name: 'new-tool' });
  await path(product_id, { kind: 'npm', name: 'never-fetched' });
  world.answer(registries({ npm }));
  await world.collect(kind, id);
  expect(ranges('old-tool')).toEqual(['2026-01-12:2027-01-11']);
  expect(ranges('new-tool')[0]).toBe('2015-01-10:2016-01-09');
  const rows = await world.values(product_id, 'pkg.downloads');
  const of = (name: string) => rows.filter(({ subject }) => subject === name);
  expect(of('new-tool')[0]).toMatchObject({ day: '2024-05-05', value: 2 });
  expect(of('never-fetched')).toMatchObject([{ day: '2027-01-11', value: 0 }]);
  // No day before a package was there comes with a later run either.
  await world.collect(kind, id);
  expect(await world.count('metric_snapshots', product_id)).toBe(rows.length);
  expect(await world.gaps(product_id)).toEqual([]);
});

it('keeps what the others gave when one registry is down, and fails for that one', async () => {
  const { id, product_id } = await make('');
  await path(product_id, { kind: 'npm', name: 'tool' });
  await path(product_id, { kind: 'pypi', name: 'acme-tool' });
  await path(product_id, { kind: 'pypi', name: 'second' });
  await path(product_id, { kind: 'homebrew_tap', name: 'acme/tap/tool', install_line: 'brew install tool' });
  const all = registries({
    npm: { tool: [['2027-01-10', 12]] },
    pypi: { 'acme-tool': [['2027-01-10', 3]], second: [['2027-01-10', 4]] },
    brew,
  });
  world.answer((asked) => (asked.url.host === 'pypistats.org' ? { status: 503, json: {} } : all(asked)));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'tried_again' }]);
  // A registry that is down is not asked for the next package.
  const atPypi = world.asked.filter(({ url }) => url.host === 'pypistats.org');
  expect(new Set(atPypi.map(({ url }) => url.href)).size).toBe(1);
  const sources = async () => [
    ...new Set((await world.values(product_id, 'pkg.downloads')).map(({ source }) => source)),
  ];
  expect((await sources()).sort()).toEqual(['homebrew', 'npm']);
  const run = (await world.runs(id)).at(-1);
  expect(run).toMatchObject({
    state: 'failed',
    rows_read: 6,
    covered_from: '2027-01-10',
    error: expect.stringMatching(/^Not read: PyPI: .+ The counts of the other registries were kept$/),
  });
  expect(await world.raw(String(run?.raw_file_key))).not.toHaveLength(0);

  // One that names the time at which it takes calls again is waited for.
  await world.clear();
  world.answer((asked) =>
    asked.url.host === 'pypistats.org'
      ? { status: 429, headers: { 'retry-after': '7200' }, json: {} }
      : all(asked),
  );
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'waits' }]);
  world.answer(all);
  await world.app.clock.advance(3 * hour);
  expect(await world.work(kind)).toMatchObject([{ outcome: 'done' }]);
  expect((await sources()).sort()).toEqual(['homebrew', 'npm', 'pypi']);
});

it('tells of a name that no package can have, and reads the others', async () => {
  const { id, product_id } = await make('');
  await path(product_id, { kind: 'npm', name: 'good' });
  await path(product_id, { kind: 'npm', name: 'Not a name!' });
  await path(product_id, { kind: 'homebrew_tap', name: 'acme/tap', install_line: 'brew install tool' });
  await path(product_id, { kind: 'homebrew_tap', name: 'acme/tap/tool', install_line: 'brew install tool' });
  world.answer(registries({ npm: { good: [['2027-01-10', 12]] }, brew }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
  const read = await world.values(product_id, 'pkg.downloads');
  expect([...new Set(read.map(({ subject }) => subject))].sort()).toEqual(['acme/tap/tool', 'good']);
  expect(await world.settings(id)).toMatchObject({
    misnamed: [
      { registry: 'npm', name: 'Not a name!' },
      { registry: 'homebrew', name: 'acme/tap' },
    ],
  });
  const [task] = await world.tasks(id);
  expect(task).toMatchObject({
    kind: 'measure.repair',
    state: 'needs_person',
    reason: expect.stringContaining(
      '"acme/tap" is no name that Homebrew knows. Homebrew names a formula or a cask of a tap `owner/tap/name`',
    ),
  });
  await world.inOrg(
    sql`delete from install_paths where product_id = ${product_id} and name in ('acme/tap', 'Not a name!')`,
  );
  await world.collect(kind, id);
  expect(await world.tasks(id)).toMatchObject([{ state: 'done' }]);

  const alone = await make('homebrew:acme/tap');
  expect(await world.collect(kind, alone.id)).toMatchObject([{ outcome: 'failed' }]);
  expect(await world.runs(alone.id)).toMatchObject([
    { state: 'failed', error: expect.stringContaining('is no name that Homebrew knows') },
  ]);
  expect(await world.tasks(alone.id)).toHaveLength(1);
});

it('gives nobody rolling counts that were added up as the number of a day', async () => {
  const { id, product_id } = await make('homebrew:acme/tap/tool');
  world.answer(registries({ brew }));
  await world.collect(kind, id);
  const { items } = await world.app.as.viewer.ok('metric.query', { metrics: ['pkg.downloads'], product_id });
  for (const { value } of items) expect([null, 1066]).toContain(value);
});
