/**
 * The public counts of a package at npm, PyPI, crates.io and Homebrew. Daily. Chapter 04 section 5, chapter 12 section
 * 4.2, chapter 15 sections 4.2 and 7.5. They are counts of downloads and never of users.
 *
 * Every registry forgets, so its whole window is read each day and a day that it corrected takes the place of the one
 * before. A package that a registry does not list has "no public count", and nothing is estimated. All registries
 * share one pace, that of crates.io: one request in a second at the most.
 */
import { sql } from 'kysely';
import type { z } from 'zod';
import { addDays } from '../api.ts';
import {
  annotate,
  type CollectorRun,
  collectNumbers,
  UnreadableError,
  writePoints,
} from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { GiveUpError, type JobDefinition } from '../define.ts';
import {
  type Counted,
  dailyPoints,
  dailyShape,
  homebrewPoints,
  homebrewShape,
  lostDays,
  type PackageToRead,
  packagesOf,
} from '../report_numbers_jobs/packages.ts';
import { createOwnRaw } from '../report_numbers_jobs/raw.ts';
import { openRunOf, putSettings } from '../search_numbers_jobs/rows.ts';

const kind = 'collect.package_downloads';
const provider = 'package_registries';
/** npm has every day since 2015. The longest time that a count of this source is told over is a year. */
const npmDays = 365;

interface Answer {
  readonly counted: readonly Counted[];
  readonly without_count: readonly string[];
  readonly raw_file_key: string;
}

/** What the run brought, for its row: the frame counts only the values that it writes itself. */
const written = new WeakMap<
  JobContext,
  { readonly run_id: string; readonly org_id: string; readonly days: readonly string[] }
>();

const collect = collectNumbers<Answer>({
  kind,
  async read(run) {
    const packages = await run.ctx.inOrg(run.org_id, (call) => packagesOf(call, run.source));
    if (packages === null) {
      throw new GiveUpError(
        'Nothing says which registry to read. Name this source in an install path of the product, or give its target as npm:name, pypi:name, crates:name, homebrew:owner/tap/name or cask:name',
      );
    }
    const raw = createOwnRaw(run, provider, 'counts');
    const ask = async <Read>(method: string, args: unknown, shape: z.ZodType<Read>): Promise<Read> => {
      const { answer } = await run.ctx.ports.connectors.host.read(run.org_id, {
        provider,
        connection_id: null,
        method,
        args,
        keep_raw: true,
        onRaw: (file) => {
          files.push(file);
        },
        signal: run.ctx.signal,
      });
      const read = shape.safeParse(answer);
      if (!read.success) throw new UnreadableError(`The answer of ${method} has another form than expected`);
      return read.data;
    };
    const files: { key: string; bytes: number }[] = [];
    try {
      const { counted, without } = await readAll(packages.read, run, ask);
      return { counted, without_count: [...packages.without_count, ...without], raw_file_key: raw.key };
    } finally {
      for (const file of files) await raw.take(file);
      await raw.finish();
    }
  },
  // Each registry is a source of its own, and the frame writes the values of one alone.
  points: () => [],
  async also(call, { counted, without_count, raw_file_key }, run) {
    const run_id = await openRunOf(call, run.source.id);
    if (run_id === null) return;
    for (const { registry, points } of counted) {
      const name = String(points[0]?.dimensions?.package ?? '');
      const lost =
        registry === 'homebrew' ? null : lostDays(await lastKept(call, run, registry, name), points);
      if (lost !== null) {
        await annotate(call, {
          product_id: run.product_id,
          kind: 'gap',
          subject: name,
          starts_on: lost.from,
          ends_on: lost.to,
          source: kind,
          note: 'Nobody read these days before the registry forgot them',
        });
      }
      await writePoints(
        call,
        {
          product_id: run.product_id,
          kind,
          provider: registry,
          time_zone: 'UTC',
          run: { id: run_id, raw_file_key },
        },
        points,
      );
    }
    await putSettings(call, run.source.id, { no_public_count: without_count });
    const days = counted.flatMap(({ points }) => points.map(({ day }) => day));
    written.set(run.ctx, { run_id, org_id: run.org_id, days });
  },
}) as unknown as JobDefinition<{ org_id: string; metric_source_id: string }>;

async function readAll(
  packages: readonly PackageToRead[],
  run: CollectorRun,
  ask: <Read>(method: string, args: unknown, shape: z.ZodType<Read>) => Promise<Read>,
): Promise<{ counted: Counted[]; without: string[] }> {
  const counted: Counted[] = [];
  const without: string[] = [];
  const { to } = run.days;
  for (const { registry, name } of packages) {
    if (registry === 'homebrew') continue;
    const range = registry === 'npm' ? { since: addDays(to, -npmDays), until: addDays(to, -1) } : {};
    const found = await ask(registry, { package: name, ...range }, dailyShape);
    if (!found.found) without.push(name);
    else if (found.days.length > 0) counted.push({ registry, points: dailyPoints(name, found.days) });
  }
  const brewed = packages.filter(({ registry }) => registry === 'homebrew');
  if (brewed.length > 0) {
    const asked = brewed.map(({ name, is_cask }) => ({ name, kind: is_cask ? 'cask' : 'formula' }));
    const { points, unlisted } = homebrewPoints(await ask('homebrew', { packages: asked }, homebrewShape));
    without.push(...unlisted);
    if (points.length > 0) counted.push({ registry: 'homebrew', points });
  }
  return { counted, without };
}

type Call = Parameters<typeof annotate>[0];

async function lastKept(
  { trx, orgId }: Call,
  { product_id }: CollectorRun,
  registry: string,
  name: string,
): Promise<string | null> {
  const { rows } = await sql<{ day: string | null }>`
    select max(day)::text as day from metric_snapshots
    where org_id = ${orgId} and product_id = ${product_id} and metric_key = 'pkg.downloads'
      and source = ${registry} and dimensions ->> 'package' = ${name}`.execute(trx);
  return rows[0]?.day ?? null;
}

export default {
  ...collect,
  async run(ctx, payload) {
    const end = await collect.run(ctx, payload);
    const found = written.get(ctx);
    if (found !== undefined) {
      const { run_id, org_id, days } = found;
      const sorted = [...days].sort();
      await ctx.inOrg(org_id, ({ trx }) =>
        trx
          .updateTable('collector_runs')
          .set({
            rows_read: days.length,
            covered_from: sorted[0] ?? null,
            covered_to: sorted.at(-1) ?? null,
          })
          .where('org_id', '=', org_id)
          .where('id', '=', run_id)
          .execute(),
      );
    }
    return end;
  },
} satisfies JobDefinition<{ org_id: string; metric_source_id: string }>;
