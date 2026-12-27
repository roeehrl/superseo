/**
 * Which packages a source of counts reads, and how the answers of the registries become values. Chapter 12 sections 3
 * and 4.2, chapter 15 section 7.5.
 *
 * What a source reads follows from the install paths that name it, or else from its target: the name of an install path
 * or a name with its registry, `npm:@acme/tool`. A source with neither reads each path of the product that works.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import { addDays } from '../api.ts';
import type { CollectorRun, Point } from '../collecting/index.ts';

/** The words of the registries in the sources of `pkg.downloads`. */
export type Registry = 'npm' | 'pypi' | 'crates' | 'homebrew';
export type DailyRegistry = Exclude<Registry, 'homebrew'>;

export interface PackageToRead {
  readonly registry: Registry;
  readonly name: string;
  /** Homebrew keeps the counts of casks in files of their own. */
  readonly is_cask: boolean;
}
export interface Packages {
  readonly read: readonly PackageToRead[];
  /** Install paths whose registry publishes no count, such as Scoop and winget. */
  readonly without_count: readonly string[];
}

/** Each kind of install path. Null: nobody publishes a count of it. */
const registryOf: Readonly<Record<string, Registry | null>> = {
  npm: 'npm',
  pypi: 'pypi',
  crates: 'crates',
  homebrew_tap: 'homebrew',
  homebrew_core: 'homebrew',
};
const named = /^(npm|pypi|crates|homebrew|cask):(.+)$/;

const keyOf = ({ registry, name, is_cask }: PackageToRead): string => `${registry} ${is_cask} ${name}`;

/** Null: nothing says which registry the target is in. */
export async function packagesOf(
  { trx, orgId }: PortCall<Trx>,
  { id, product_id, target }: CollectorRun['source'],
): Promise<Packages | null> {
  const said = named.exec(target);
  if (said !== null) {
    const [, word, name = ''] = said;
    const is_cask = word === 'cask';
    return {
      read: [{ registry: is_cask ? 'homebrew' : (word as Registry), name, is_cask }],
      without_count: [],
    };
  }
  const paths = await trx
    .selectFrom('install_paths')
    .select(['kind', 'name', 'install_line', 'state', 'metric_source_id'])
    .where('org_id', '=', orgId)
    .where('product_id', '=', product_id)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const linked = paths.filter(({ metric_source_id }) => metric_source_id === id);
  const chosen =
    linked.length > 0
      ? linked
      : target !== ''
        ? paths.filter(({ name }) => name === target)
        : // A path that is only planned may have a name that is somebody else's at the registry.
          paths.filter(({ state }) => state === 'live' || state === 'broken');
  if (chosen.length === 0) return null;
  const read = new Map<string, PackageToRead>();
  const without_count: string[] = [];
  for (const { kind, name, install_line } of chosen) {
    const registry = registryOf[kind] ?? null;
    if (registry === null) {
      without_count.push(name);
      continue;
    }
    const one = { registry, name, is_cask: registry === 'homebrew' && /\s--cask\b/.test(install_line) };
    read.set(keyOf(one), one);
  }
  return { read: [...read.values()], without_count };
}

export const dailyShape = z.discriminatedUnion('found', [
  z.object({ found: z.literal(false) }),
  z.object({
    found: z.literal(true),
    days: z.array(z.object({ day: z.iso.date(), downloads: z.number() })),
  }),
]);
const periods = ['30d', '90d', '365d'] as const;
export const homebrewShape = z.object({
  periods: z.array(
    z.object({ kind: z.enum(['formula', 'cask']), period: z.enum(periods), end_date: z.iso.date() }),
  ),
  packages: z.array(
    z.object({
      name: z.string(),
      kind: z.enum(['formula', 'cask']),
      installs: z.record(z.string(), z.number().nullable()),
    }),
  ),
});

const metric = 'pkg.downloads';

export interface Counted {
  readonly registry: Registry;
  readonly points: readonly Point[];
}

/** A day that the registry left out is not known, and is left out here too. */
export const dailyPoints = (name: string, days: readonly { day: string; downloads: number }[]): Point[] =>
  days.map(({ day, downloads }) => ({ metric, day, dimensions: { package: name }, value: downloads }));

/**
 * Homebrew gives no count of a day: only what the last 30, 90 and 365 days add up to, each day anew. So each is a
 * reading with its period, and the count of the day itself is withheld: rolling counts are never added up over days.
 */
export function homebrewPoints(answer: z.infer<typeof homebrewShape>): {
  points: Point[];
  unlisted: string[];
} {
  const points: Point[] = [];
  const unlisted: string[] = [];
  for (const { name, kind, installs } of answer.packages) {
    const read = answer.periods.flatMap((one) => {
      const value = installs[one.period] ?? null;
      return one.kind === kind && value !== null ? [{ ...one, value }] : [];
    });
    if (read.length === 0) unlisted.push(name);
    const own = kind === 'cask' ? `cask:${name}` : name;
    for (const { period, end_date, value } of read) {
      points.push({ metric, day: end_date, dimensions: { package: own, period }, value });
    }
    for (const day of new Set(read.map(({ end_date }) => end_date))) {
      points.push({ metric, day, dimensions: { package: own }, withheld: true });
    }
  }
  return { points, unlisted };
}

/** The days between the last that is kept and the first that the registry still has. Null: none is lost. */
export function lostDays(
  lastKept: string | null,
  points: readonly Point[],
): { readonly from: string; readonly to: string } | null {
  const [first] = points.map(({ day }) => day).sort();
  if (lastKept === null || first === undefined) return null;
  const from = addDays(lastKept, 1);
  const to = addDays(first, -1);
  return from > to ? null : { from, to };
}
