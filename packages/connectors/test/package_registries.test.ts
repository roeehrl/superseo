import type { RateLimit } from '@superseo/api-contract/ports';
import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/package_registries/index.ts';

type Asked = [url: string, json: unknown, status?: number];

const recording = (name: string, ...asked: Asked[]): Recording => ({
  provider: 'package_registries',
  name,
  origin: 'written',
  recorded_at: null,
  source:
    'https://github.com/npm/registry/blob/main/docs/download-counts.md, https://pypistats.org/api/, https://crates.io/data-access, https://formulae.brew.sh/docs/api/',
  exchanges: asked.map(([url, json, status = 200]) => ({
    request: { method: 'GET', url },
    response: { status, headers: { 'content-type': 'application/json' }, json },
  })),
});

const npmRange = 'https://api.npmjs.org/downloads/range';
const npm = (range: string, name: string, days: [string, number][]): Asked => [
  `${npmRange}/${range}/${name}`,
  {
    start: range.split(':')[0],
    end: range.split(':')[1],
    package: name,
    downloads: days.map(([day, downloads]) => ({ downloads, day })),
  },
];
/** The last day that npm has counted. */
const counted = (end: string): Asked => [
  'https://api.npmjs.org/downloads/point/last-day',
  { downloads: 9_000_000_000, start: end, end },
];
const pypi = 'https://pypistats.org/api/packages';
const crates = 'https://crates.io/api/v1/crates';
const brew = 'https://formulae.brew.sh/api';
const analytics = (path: string, period: string, category: string, items: unknown[]): Asked => [
  `${brew}/analytics/${path}/${period}.json`,
  {
    category,
    total_items: items.length,
    start_date: '2026-12-13',
    end_date: '2027-01-12',
    total_count: 35579695,
    items,
  },
];
const formula = (name: string, count: string) => ({ number: 1, formula: name, count, percent: '0.01' });
const cask = (name: string, count: string) => ({ number: 1, cask: name, count, percent: '0.01' });

const check = recording(
  'one question to each registry',
  [
    'https://api.npmjs.org/downloads/point/last-week/npm',
    { downloads: 5_000_000, start: '2027-01-05', end: '2027-01-11', package: 'npm' },
  ],
  [`${pypi}/pip/recent`, { data: { last_day: 9, last_month: 200, last_week: 50 }, package: 'pip' }],
  [`${crates}/serde?include=`, { crate: { id: 'serde', name: 'serde', downloads: 2_000_000_000 } }],
  [`${brew}/formula/wget.json`, { name: 'wget', full_name: 'wget', tap: 'homebrew/core' }],
);

describeConnector(connector, {
  credential: null,
  check: { recording: check, works: ['npm.read', 'pypi.read', 'crates.read', 'homebrew.read'] },
  reads: {
    npm: {
      args: { package: '@acme/tool', since: '2027-01-09', until: '2027-01-10' },
      recording: recording(
        'two days of a scoped package',
        counted('2027-01-11'),
        npm('2027-01-09:2027-01-10', '@acme/tool', [
          ['2027-01-09', 12],
          ['2027-01-10', 0],
        ]),
      ),
      answer: {
        found: true,
        package: '@acme/tool',
        days: [
          { day: '2027-01-09', downloads: 12 },
          { day: '2027-01-10', downloads: 0 },
        ],
      },
      needs: ['downloads', 'downloads.0.day', 'downloads.0.downloads'],
    },
    pypi: {
      args: { package: 'Acme_Tool', since: '2027-01-09' },
      recording: recording('180 days, cut down', [
        `${pypi}/acme-tool/overall?mirrors=false`,
        {
          data: [
            { category: 'without_mirrors', date: '2027-01-10', downloads: 31 },
            { category: 'without_mirrors', date: '2027-01-08', downloads: 7 },
            { category: 'without_mirrors', date: '2027-01-09', downloads: 20 },
          ],
          package: 'acme-tool',
          type: 'overall_downloads',
        },
      ]),
      answer: {
        found: true,
        package: 'acme-tool',
        days: [
          { day: '2027-01-09', downloads: 20 },
          { day: '2027-01-10', downloads: 31 },
        ],
      },
      needs: ['data', 'data.0.date', 'data.0.downloads'],
    },
    crates: {
      args: { package: 'acme_tool' },
      recording: recording('versions and the rest, added by day', [
        `${crates}/acme_tool/downloads`,
        {
          version_downloads: [
            { version: 11, downloads: 5, date: '2027-01-10' },
            // Today, which is not over.
            { version: 12, downloads: 1, date: '2027-01-12' },
            { version: 12, downloads: 3, date: '2027-01-10' },
            { version: 12, downloads: 4, date: '2027-01-09' },
          ],
          meta: { extra_downloads: [{ date: '2027-01-10', downloads: 2 }] },
        },
      ]),
      answer: {
        found: true,
        package: 'acme_tool',
        days: [
          { day: '2027-01-09', downloads: 4 },
          { day: '2027-01-10', downloads: 10 },
        ],
      },
      needs: ['version_downloads', 'meta', 'meta.extra_downloads'],
    },
    homebrew: {
      args: {
        packages: [{ name: 'acme/tap/tool' }, { name: 'unlisted' }, { name: 'tool-app', kind: 'cask' }],
        periods: ['90d', '30d'],
      },
      recording: recording(
        'a formula of a tap, one that is not listed and a cask',
        analytics('install', '30d', 'formula_install', [
          formula('ca-certificates', '657,433'),
          formula('acme/tap/tool', '1,064'),
          formula('acme/tap/tool --HEAD', '2'),
        ]),
        analytics('install', '90d', 'formula_install', [formula('acme/tap/tool', '2,000')]),
        analytics('cask-install', '30d', 'cask_install', [cask('tool-app', '12')]),
        analytics('cask-install', '90d', 'cask_install', [cask('tool-app', '40')]),
      ),
      answer: {
        periods: ['formula', 'cask'].flatMap((kind) =>
          ['30d', '90d'].map((period) => ({
            kind,
            period,
            start_date: '2026-12-13',
            end_date: '2027-01-12',
          })),
        ),
        packages: [
          { name: 'acme/tap/tool', kind: 'formula', installs: { '30d': 1066, '90d': 2000 } },
          { name: 'unlisted', kind: 'formula', installs: { '30d': null, '90d': null } },
          { name: 'tool-app', kind: 'cask', installs: { '30d': 12, '90d': 40 } },
        ],
      },
      needs: ['start_date', 'items', 'items.0.cask', 'items.0.count'],
    },
  },
  writes: {},
});

function on(recorded: Recording) {
  const clock = createTestClock();
  const played = replay(recorded);
  const taken: RateLimit[] = [];
  const made = createContext(
    {
      fetch: played.fetch,
      rates: {
        take: async (limit) => {
          taken.push(limit);
          return { ok: true };
        },
      },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000' },
  );
  return { ...made, played, taken, run: <Result>(work: Promise<Result>) => drive(clock, work) };
}
const reads = connector.reads;

describe('npm', () => {
  const args = { package: 'tool', since: '2014-06-01', until: '2016-03-01' };

  test('a long range is read a year at a time, from the first day npm has, at its pace', async () => {
    const { context, run, played, taken } = on(
      recording(
        'two requests',
        counted('2027-01-11'),
        npm('2015-01-10:2016-01-09', 'tool', [['2015-01-10', 1]]),
        npm('2016-01-10:2016-03-01', 'tool', [['2016-03-01', 2]]),
      ),
    );
    expect(await run(reads.npm.run(context, reads.npm.args.parse(args)))).toMatchObject({
      days: [
        { day: '2015-01-10', downloads: 1 },
        { day: '2016-03-01', downloads: 2 },
      ],
    });
    expect(played.left()).toEqual([]);
    expect(taken).toHaveLength(3);
    expect(taken[0]).toMatchObject({ amount: 30, per_ms: 60_000, burst: 1 });
  });

  test('a day that npm has not counted yet is left out, and is no 0', async () => {
    const { context, run, played } = on(
      recording(
        'yesterday is not there yet',
        counted('2027-01-10'),
        npm('2027-01-09:2027-01-10', 'tool', [
          ['2027-01-09', 12],
          ['2027-01-10', 0],
        ]),
      ),
    );
    const asked = { package: 'tool', since: '2027-01-09', until: '2027-01-13' };
    expect(await run(reads.npm.run(context, reads.npm.args.parse(asked)))).toEqual({
      found: true,
      package: 'tool',
      days: [
        { day: '2027-01-09', downloads: 12 },
        { day: '2027-01-10', downloads: 0 },
      ],
    });
    expect(played.left()).toEqual([]);
  });

  test('where nothing that was asked for is counted yet, no day is answered', async () => {
    const { context, run } = on(
      recording(
        'asked too early',
        counted('2027-01-10'),
        npm('2027-01-10:2027-01-10', 'tool', [['2027-01-10', 8]]),
      ),
    );
    const asked = { package: 'tool', since: '2027-01-11', until: '2027-01-12' };
    expect(await run(reads.npm.run(context, reads.npm.args.parse(asked)))).toEqual({
      found: true,
      package: 'tool',
      days: [],
    });
  });

  test('a range that ends before it begins is refused', () => {
    expect(reads.npm.args.safeParse({ ...args, until: '2014-01-01' }).success).toBe(false);
  });
});

describe('a package that has no number is not found, and nothing is estimated', () => {
  test.each([
    [
      'npm',
      `${npmRange}/2027-01-01:2027-01-02/none`,
      { package: 'none', since: '2027-01-01', until: '2027-01-02' },
    ],
    ['pypi', `${pypi}/none/overall?mirrors=false`, { package: 'none' }],
    ['crates', `${crates}/none/downloads`, { package: 'none' }],
  ] as const)('at %s', async (registry, url, args) => {
    const { context, run } = on(
      recording('not there', counted('2027-01-11'), [url, { error: 'package none not found' }, 404]),
    );
    const operation = reads[registry];
    expect(await run(operation.run(context, operation.args.parse(args) as never))).toEqual({
      found: false,
      package: 'none',
    });
  });
});

test.each([
  ['npm', { package: '../etc', since: '2027-01-01', until: '2027-01-02' }],
  ['pypi', { package: 'a/b' }],
  ['crates', { package: 'a?b' }],
  ['homebrew', { packages: [{ name: 'a/b' }] }],
] as const)('%s refuses a name that is none', (registry, args) => {
  expect(reads[registry].args.safeParse(args).success).toBe(false);
});
