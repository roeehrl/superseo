/**
 * The public counts of a package at npm, PyPI, crates.io and Homebrew. Daily. Chapter 04 section 5, chapter 12 section
 * 4.2, chapter 15 sections 4.2 and 7.5. They are counts of downloads and never of users.
 *
 * PyPI, crates.io and Homebrew forget, so their whole window is read each day, and npm is read from its first day on once.
 * A day that a registry corrected takes the place of the one before. Each registry is read by itself: what one gave is
 * kept where another fails, and the run then fails for that one, by its name. A package that a registry does not list has "no public count", and nothing is estimated. All registries
 * share one pace, that of crates.io: one request in a second at the most.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import { ConnectorError, isConnectorError } from '@superseo/connectors';
import type { Trx } from '@superseo/db';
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
import { GiveUpError } from '../define.ts';
import { askForRepair, repaired } from '../report_numbers_jobs/attention.ts';
import {
  type Counted,
  dailyPoints,
  dailyShape,
  fromFirstDownload,
  homebrewPoints,
  homebrewShape,
  isBrewName,
  type KeptSpan,
  lostDays,
  npmSince,
  type PackageToRead,
  packagesOf,
  type Registry,
} from '../report_numbers_jobs/packages.ts';
import { createOwnRaw } from '../report_numbers_jobs/raw.ts';
import { afterRun, createBrought } from '../report_numbers_jobs/run_row.ts';
import { openRunOf, putSettings } from '../search_numbers_jobs/rows.ts';

const kind = 'collect.package_downloads';
const provider = 'package_registries';

const names = {
  npm: 'npm',
  pypi: 'PyPI',
  crates: 'crates.io',
  homebrew: 'Homebrew',
} as const satisfies Record<Registry, string>;
const forms = {
  npm: 'npm names a package `name` or `@scope/name`',
  pypi: 'PyPI names a project by letters, digits, dots, dashes and underscores',
  crates: 'crates.io names a crate by letters, digits, dashes and underscores',
  homebrew: 'Homebrew names a formula or a cask of a tap `owner/tap/name`, and one of its own lists `name`',
} as const satisfies Record<Registry, string>;

type Ask = <Read>(method: string, args: unknown, shape: z.ZodType<Read>) => Promise<Read>;
interface Failed {
  readonly registry: Registry;
  readonly error: ConnectorError | UnreadableError;
}
interface Read {
  readonly counted: readonly Counted[];
  readonly without_count: readonly string[];
  /** Names that no package of their registry can have. */
  readonly misnamed: readonly PackageToRead[];
  readonly failed: readonly Failed[];
}
interface Answer extends Read {
  readonly raw_file_key: string;
}

const brought = createBrought();

const collect = collectNumbers<Answer>({
  kind,
  keeps_repair: true,
  async read(run) {
    const { packages, kept } = await run.ctx.inOrg(run.org_id, async (call) => ({
      packages: await packagesOf(call, run.source),
      kept: await keptSpans(call, run, 'npm'),
    }));
    if (packages === null) {
      throw new GiveUpError(
        'Nothing says which registry to read. Name this source in an install path of the product, or give its target as npm:name, pypi:name, crates:name, homebrew:owner/tap/name or cask:name',
      );
    }
    const raw = createOwnRaw(run, provider, 'counts');
    const files: { key: string; bytes: number }[] = [];
    const ask: Ask = async (method, args, shape) => {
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
    let found: Read;
    try {
      found = await readAll(packages.read, kept, run.days.to, ask);
    } finally {
      for (const file of files) await raw.take(file);
      await raw.finish();
    }
    const answer: Answer = {
      ...found,
      without_count: [...packages.without_count, ...found.without_count],
      raw_file_key: raw.key,
    };
    const { failed, misnamed, counted } = answer;
    const isNothingElse = misnamed.length > 0 && counted.length === 0 && answer.without_count.length === 0;
    if (failed.length === 0 && !isNothingElse) return answer;
    // What was read is kept, and the run fails for the rest alone. A second try writes nothing twice.
    await run.ctx.inOrg(run.org_id, (call) => keep(call, answer, run));
    throw failed.length === 0
      ? new GiveUpError(misnamed.map(tellName).join('. '))
      : failureOf(failed, counted);
  },
  // Each registry is a source of its own, and the frame writes the values of one alone.
  points: () => [],
  also: keep,
});

const tellName = ({ registry, name }: PackageToRead): string =>
  `"${name}" is no name that ${names[registry]} knows. ${forms[registry]}`;

/** The registries that failed, by their names. One that says when to come back decides when the next try is. */
function failureOf(failed: readonly Failed[], counted: readonly Counted[]): Error {
  const [first] = failed;
  const { error } =
    failed.find((one) => isConnectorError(one.error) && one.error.retry_at !== null) ?? (first as Failed);
  const said = failed.map(({ registry, error: { message } }) => `${names[registry]}: ${message}`).join('. ');
  const rest = counted.length === 0 ? '' : '. The counts of the other registries were kept';
  const message = `Not read: ${said}${rest}`;
  if (!isConnectorError(error)) return new UnreadableError(message);
  return new ConnectorError(error.kind, message, {
    provider,
    ...(error.retry_at === null ? {} : { retry_at: error.retry_at }),
  });
}

/** Everything that a registry gave, in one transaction. */
async function keep(
  call: Call,
  { counted, without_count, misnamed, raw_file_key }: Answer,
  run: CollectorRun,
) {
  const run_id = await openRunOf(call, run.source.id);
  if (run_id === null) return;
  for (const { registry, points } of counted) {
    const name = String(points[0]?.dimensions?.package ?? '');
    const lost =
      registry === 'homebrew'
        ? null
        : lostDays((await keptSpans(call, run, registry)).get(name)?.last ?? null, points);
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
  await putSettings(call, run.source.id, {
    no_public_count: without_count,
    misnamed: misnamed.map(({ registry, name }) => ({ registry, name })),
  });
  if (misnamed.length === 0) await repaired(call, run);
  else {
    await askForRepair(call, run, {
      title: 'Correct the name of a package',
      reason: `${misnamed.map(tellName).join('. ')}. Until it is corrected in the install path or the target of this source, its count is not read.`,
    });
  }
  const days = counted.flatMap(({ points }) => points.map(({ day }) => day));
  brought.say(run.ctx, { org_id: run.org_id, run_id, days });
}

/** Each registry by itself: one that is down, or one bad name, takes nothing from the others. */
async function readAll(
  packages: readonly PackageToRead[],
  kept: ReadonlyMap<string, KeptSpan>,
  today: string,
  ask: Ask,
): Promise<Read> {
  const counted: Counted[] = [];
  const without_count: string[] = [];
  const misnamed: PackageToRead[] = [];
  const failed: Failed[] = [];
  /** False: the registry takes no more now. */
  const attempt = async (one: PackageToRead, work: () => Promise<void>): Promise<boolean> => {
    try {
      await work();
      return true;
    } catch (error) {
      if (isConnectorError(error, 'invalid')) {
        misnamed.push(one);
        return true;
      }
      const isTold =
        error instanceof UnreadableError || (isConnectorError(error) && error.kind !== 'cancelled');
      if (!isTold) throw error;
      failed.push({ registry: one.registry, error });
      return !(isConnectorError(error) && error.may_pass);
    }
  };
  for (const registry of ['npm', 'pypi', 'crates'] as const) {
    for (const one of packages.filter((each) => each.registry === registry)) {
      const { name } = one;
      const goesOn = await attempt(one, async () => {
        const range =
          registry === 'npm'
            ? { since: npmSince(kept.get(name) ?? null, today), until: addDays(today, -1) }
            : {};
        const found = await ask(registry, { package: name, ...range }, dailyShape);
        if (!found.found) {
          without_count.push(name);
          return;
        }
        const days = registry === 'npm' && !kept.has(name) ? fromFirstDownload(found.days) : found.days;
        if (days.length > 0) counted.push({ registry, points: dailyPoints(name, days) });
      });
      if (!goesOn) break;
    }
  }
  const brewed = packages.filter(({ registry }) => registry === 'homebrew');
  misnamed.push(...brewed.filter(({ name }) => !isBrewName(name)));
  const [first, ...more] = brewed.filter(({ name }) => isBrewName(name));
  if (first !== undefined) {
    // Its files hold every package, so all are asked for at once.
    await attempt(first, async () => {
      const asked = [first, ...more].map(({ name, is_cask }) => ({
        name,
        kind: is_cask ? 'cask' : 'formula',
      }));
      const { points, unlisted } = homebrewPoints(await ask('homebrew', { packages: asked }, homebrewShape));
      without_count.push(...unlisted);
      if (points.length > 0) counted.push({ registry: 'homebrew', points });
    });
  }
  return { counted, without_count, misnamed, failed };
}

type Call = PortCall<Trx>;

/** The first and the last day that are kept of each package of a registry. */
async function keptSpans(
  { trx, orgId }: Call,
  { product_id }: CollectorRun,
  registry: Registry,
): Promise<ReadonlyMap<string, KeptSpan>> {
  const { rows } = await sql<{ name: string; first: string; last: string }>`
    select dimensions ->> 'package' as name, min(day)::text as first, max(day)::text as last
    from metric_snapshots
    where org_id = ${orgId} and product_id = ${product_id} and metric_key = 'pkg.downloads'
      and source = ${registry} and dimensions ? 'package'
    group by 1`.execute(trx);
  return new Map(rows.map(({ name, first, last }) => [name, { first, last }]));
}

export default afterRun(collect, brought);
