/**
 * The public download and install counts of npm, PyPI, crates.io and Homebrew. Chapters 04 section 3, 12
 * section 4.2 and 15 section 7. They are read with no credential, and nothing is written: a formula of the
 * project's own tap goes out as a pull request at its repository, and publishing to a registry is the
 * customer's own release.
 *
 * Each registry remembers for a while of its own: npm from 10 January 2015, PyPI 180 days, crates.io 90
 * days, Homebrew rolling counts of 30, 90 and 365 days. A package that a registry has no number for is
 * answered as not found, and nothing is estimated. A day that a registry has not finished counting is left
 * out, and is never answered as 0 or as a part of itself.
 *
 * https://github.com/npm/registry/blob/main/docs/download-counts.md, https://pypistats.org/api/,
 * https://crates.io/data-access and https://formulae.brew.sh/docs/api/
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, read } from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';

const provider = 'package_registries';

export interface DayCount {
  readonly day: string;
  readonly downloads: number;
}
/** `days` has only days that are counted to their end. One that was asked for and is not there is not known. */
export type DailyDownloads =
  | { readonly found: false; readonly package: string }
  | { readonly found: true; readonly package: string; readonly days: readonly DayCount[] };

const count = z.int().nonnegative();

/** Null for a package the registry does not have, or has no number for. */
async function orNull<Answer>(work: () => Promise<Answer>): Promise<Answer | null> {
  try {
    return await work();
  } catch (error) {
    if (isConnectorError(error, 'not_found')) return null;
    throw error;
  }
}

async function get<Answer>(context: ConnectorContext, url: string, answer: z.ZodType<Answer>) {
  const { body } = await context.http.send({ url, answer });
  return body;
}

// ------------------------------------------------------------------------------------------------------- npm

const firstNpmDay = '2015-01-10';
/** One request gives 18 months and cuts off a longer range without saying so. */
const npmSpanDays = 365;
const npmName = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[A-Za-z0-9~-][A-Za-z0-9._~-]*$/;

const npmLastDay = z.object({ end: z.iso.date() });
const npmRange = z.object({ downloads: z.array(z.object({ day: z.iso.date(), downloads: count })) });

const dayAfter = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const npmArgs = z
  .strictObject({
    package: z.string().max(214).regex(npmName),
    /** The first and the last day, both read. */
    since: z.iso.date(),
    until: z.iso.date(),
  })
  .refine(({ since, until }) => since <= until, { error: 'since is after until', path: ['since'] });

async function npm(context: ConnectorContext, args: z.infer<typeof npmArgs>): Promise<DailyDownloads> {
  const { package: name } = args;
  // npm writes 0 for a day that it has not counted yet, and tells which day is the last one it has.
  const { end: counted } = await get(context, 'https://api.npmjs.org/downloads/point/last-day', npmLastDay);
  const [until = counted] = [args.until, counted].sort();
  const asked = args.since < firstNpmDay ? firstNpmDay : args.since;
  // With nothing counted yet of what was asked, the last day still tells whether there is such a package.
  const [since = counted] = [asked, counted].sort();
  const days: DayCount[] = [];
  for (let from = since; from <= until; from = dayAfter(from, npmSpanDays)) {
    const end = dayAfter(from, npmSpanDays - 1);
    const [last] = [end, until].sort();
    const range = `${from}:${last}`;
    const body = await orNull(() =>
      get(context, `https://api.npmjs.org/downloads/range/${range}/${name}`, npmRange),
    );
    if (body === null) return { found: false, package: name };
    days.push(...body.downloads.filter(({ day }) => day >= asked));
  }
  return { found: true, package: name, days };
}

// ------------------------------------------------------------------------------------------------------ PyPI

const pypiOverall = z.object({ data: z.array(z.object({ date: z.iso.date(), downloads: count })) });

/** Without the mirrors, which only copy. */
async function pypi(context: ConnectorContext, name: string, since?: string): Promise<DailyDownloads> {
  const body = await orNull(() =>
    get(context, `https://pypistats.org/api/packages/${name}/overall?mirrors=false`, pypiOverall),
  );
  if (body === null) return { found: false, package: name };
  const days = body.data
    .filter(({ date }) => since === undefined || date >= since)
    .map(({ date, downloads }) => ({ day: date, downloads }))
    .sort((a, b) => a.day.localeCompare(b.day));
  return { found: true, package: name, days };
}

// ------------------------------------------------------------------------------------------------- crates.io

const dated = z.object({ date: z.iso.date(), downloads: count });
/** The versions that are fetched most come one by one, and all others together. */
const crateDownloads = z.object({
  version_downloads: z.array(dated),
  meta: z.object({ extra_downloads: z.array(dated) }),
});

async function crates(context: ConnectorContext, name: string, since?: string): Promise<DailyDownloads> {
  const body = await orNull(() =>
    get(context, `https://crates.io/api/v1/crates/${name}/downloads`, crateDownloads),
  );
  if (body === null) return { found: false, package: name };
  // Today is counted while it runs.
  const today = context.clock.now().toISOString().slice(0, 10);
  const byDay = new Map<string, number>();
  for (const { date, downloads } of [...body.version_downloads, ...body.meta.extra_downloads]) {
    if (date >= today || (since !== undefined && date < since)) continue;
    byDay.set(date, (byDay.get(date) ?? 0) + downloads);
  }
  const days = [...byDay]
    .map(([day, downloads]) => ({ day, downloads }))
    .sort((a, b) => a.day.localeCompare(b.day));
  return { found: true, package: name, days };
}

// -------------------------------------------------------------------------------------------------- Homebrew

const periods = ['30d', '90d', '365d'] as const;
type Period = (typeof periods)[number];
/** A formula or a cask of a tap is named with it: `owner/tap/name`. */
const brewName = z
  .string()
  .max(200)
  .regex(/^(?:[\w.-]+\/[\w.-]+\/)?[\w.@+-]+$/);

/** The counts are written with commas, as a person reads them. */
const written = z.string().regex(/^\d[\d,]*$/);
const analytics = {
  formula: {
    path: 'install',
    answer: z.object({
      start_date: z.iso.date(),
      end_date: z.iso.date(),
      items: z.array(z.object({ formula: z.string(), count: written })),
    }),
  },
  cask: {
    path: 'cask-install',
    answer: z.object({
      start_date: z.iso.date(),
      end_date: z.iso.date(),
      items: z.array(z.object({ cask: z.string(), count: written })),
    }),
  },
} as const;
type BrewKind = keyof typeof analytics;

export interface HomebrewInstalls {
  /** The days each count covers, for each file that was read. */
  readonly periods: readonly { kind: BrewKind; period: Period; start_date: string; end_date: string }[];
  readonly packages: readonly {
    readonly name: string;
    readonly kind: BrewKind;
    /** Install operations, not people. Null: the file does not list it, which is not a count of 0. */
    readonly installs: Readonly<Partial<Record<Period, number | null>>>;
  }[];
}

const brewArgs = z.strictObject({
  packages: z
    .array(z.strictObject({ name: brewName, kind: z.enum(['formula', 'cask']).default('formula') }))
    .min(1)
    .max(100),
  periods: z
    .array(z.enum(periods))
    .min(1)
    .default([...periods]),
});

/** One file holds every package, so it is read once for all that are asked for. */
async function homebrew(
  context: ConnectorContext,
  args: z.infer<typeof brewArgs>,
): Promise<HomebrewInstalls> {
  const covered: HomebrewInstalls['periods'][number][] = [];
  const installs = args.packages.map(() => ({}) as Partial<Record<Period, number | null>>);
  for (const kind of ['formula', 'cask'] as const) {
    if (!args.packages.some((asked) => asked.kind === kind)) continue;
    const { path, answer } = analytics[kind];
    for (const period of periods.filter((one) => args.periods.includes(one))) {
      const url = `https://formulae.brew.sh/api/analytics/${path}/${period}.json`;
      const body = await get<z.infer<typeof analytics.formula.answer | typeof analytics.cask.answer>>(
        context,
        url,
        answer,
      );
      covered.push({ kind, period, start_date: body.start_date, end_date: body.end_date });
      const listed = new Map<string, number>();
      for (const item of body.items) {
        // A formula that was built with options is listed with them after its name.
        const [name = ''] = ('formula' in item ? item.formula : item.cask).split(' ');
        const key = name.toLowerCase();
        listed.set(key, (listed.get(key) ?? 0) + Number(item.count.replaceAll(',', '')));
      }
      args.packages.forEach((asked, at) => {
        const found = installs[at];
        if (asked.kind === kind && found !== undefined) {
          found[period] = listed.get(asked.name.toLowerCase()) ?? null;
        }
      });
    }
  }
  return {
    periods: covered,
    packages: args.packages.map(({ name, kind }, at) => ({ name, kind, installs: installs[at] ?? {} })),
  };
}

// ----------------------------------------------------------------------------------------------- the adapter

export default defineConnector({
  provider,
  hosts: ['api.npmjs.org', 'pypistats.org', 'crates.io', 'formulae.brew.sh'],
  capabilities: ['npm.read', 'pypi.read', 'crates.read', 'homebrew.read'],
  // One pace for all four, from the strictest: crates.io takes one request a second, and PyPI's statistics
  // 30 a minute. All organizations share it, since they all come from the platform's address.
  limits: [{ name: 'calls', scope: 'app', amount: 30, per_ms: 60_000, burst: 1 }],
  credential_place: 'none',
  connect: { kind: 'none' },
  /** A small question to each, about a package that will not go away. */
  async check(context) {
    await get(context, 'https://api.npmjs.org/downloads/point/last-week/npm', z.object({ downloads: count }));
    await get(
      context,
      'https://pypistats.org/api/packages/pip/recent',
      z.object({ data: z.object({ last_day: count }) }),
    );
    await get(
      context,
      'https://crates.io/api/v1/crates/serde?include=',
      z.object({ crate: z.object({ downloads: count }) }),
    );
    await get(context, 'https://formulae.brew.sh/api/formula/wget.json', z.object({ name: z.string() }));
    const works = { state: 'works' } as const;
    return {
      capabilities: { 'npm.read': works, 'pypi.read': works, 'crates.read': works, 'homebrew.read': works },
      quota_used: null,
    };
  },
  reads: {
    npm: read({ args: npmArgs, capability: 'npm.read', run: npm }),
    pypi: read({
      args: z.strictObject({
        package: z
          .string()
          .max(100)
          .regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/)
          // The name as the index writes it.
          .transform((given) => given.toLowerCase().replace(/[._-]+/g, '-')),
        since: z.iso.date().optional(),
      }),
      capability: 'pypi.read',
      run: (context, args) => pypi(context, args.package, args.since),
    }),
    crates: read({
      args: z.strictObject({
        package: z
          .string()
          .max(64)
          .regex(/^[A-Za-z0-9_-]+$/),
        since: z.iso.date().optional(),
      }),
      capability: 'crates.read',
      run: (context, args) => crates(context, args.package, args.since),
    }),
    homebrew: read({ args: brewArgs, capability: 'homebrew.read', run: homebrew }),
  },
  writes: {},
});
